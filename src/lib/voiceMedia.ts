export type MicPermissionStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

export function getOrCreateAudioContext(): AudioContext | null {
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
    return sharedAudioCtx;
  }
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export async function unlockAudioPlayback(): Promise<boolean> {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

export async function queryMicPermission(): Promise<MicPermissionStatus> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    }
  } catch {
    // Safari / some mobile browsers throw for microphone permission query
  }
  return 'prompt';
}

/**
 * Requests microphone & sound playback permission cleanly.
 * When releaseImmediately is true (used on initial site entry), stops tracks right after
 * permission is granted so the browser's recording indicator does not stay on outside Voice Chat.
 */
export async function requestVoicePermissions(options?: {
  releaseImmediately?: boolean;
}): Promise<{ status: MicPermissionStatus; stream: MediaStream | null; error?: string }> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      status: 'unsupported',
      stream: null,
      error: 'Your browser does not support live microphone access.',
    };
  }

  void unlockAudioPlayback();

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    if (options?.releaseImmediately) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      return { status: 'granted', stream: null };
    }

    return { status: 'granted', stream };
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        status: 'denied',
        stream: null,
        error: 'Microphone permission was blocked. Allow microphone access in your browser settings to talk live.',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        status: 'denied',
        stream: null,
        error: 'No microphone was found on this device.',
      };
    }
    return {
      status: 'prompt',
      stream: null,
      error: 'Could not access your microphone right now. Please tap Allow Mic & Sound.',
    };
  }
}

export function stopMediaStream(stream: MediaStream | null) {
  if (!stream) return;
  stream.getTracks().forEach((t) => {
    try {
      t.stop();
    } catch {
      // ignore
    }
  });
}

/**
 * Lightweight client-side audio level meter using Web Audio AnalyserNode (~10-12 fps).
 * Used to drive speaking pulse rings & equalizer bars with zero server/API cost.
 */
export function attachAudioLevelMeter(
  stream: MediaStream,
  onLevel: (level: number) => void
): () => void {
  const ctx = getOrCreateAudioContext();
  if (!ctx || stream.getAudioTracks().length === 0) {
    onLevel(0);
    return () => {};
  }

  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timer: number | null = null;
  let closed = false;

  try {
    source = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    source.connect(analyser);

    const data = new Uint8Array(analyser.frequencyBinCount);
    timer = window.setInterval(() => {
      if (closed || !analyser) return;
      if (ctx.state === 'suspended') {
        onLevel(0);
        return;
      }
      analyser.getByteFrequencyData(data);
      let sum = 0;
      const count = Math.min(data.length, 32);
      for (let i = 0; i < count; i += 1) {
        sum += data[i];
      }
      const avg = sum / Math.max(1, count);
      const normalized = Math.min(1, Math.max(0, (avg - 8) / 85));
      onLevel(normalized);
    }, 90);
  } catch {
    onLevel(0);
  }

  return () => {
    closed = true;
    if (timer !== null) window.clearInterval(timer);
    try {
      source?.disconnect();
    } catch {
      // ignore
    }
    try {
      analyser?.disconnect();
    } catch {
      // ignore
    }
    onLevel(0);
  };
}

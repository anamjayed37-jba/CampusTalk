export type MicPermissionStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
];

export const DEFAULT_RTC_CONFIG: RTCConfiguration = {
  iceServers: DEFAULT_ICE_SERVERS,
  iceCandidatePoolSize: 6,
  bundlePolicy: 'max-bundle',
};

let cachedClientRtc: { config: RTCConfiguration; expiresAt: number } | null = null;

/**
 * Fetches 100% free no-key public STUN servers from /api/rtc-config,
 * cached for 10 minutes with instant local fallback.
 */
export async function fetchRtcConfig(): Promise<RTCConfiguration> {
  const now = Date.now();
  if (cachedClientRtc && cachedClientRtc.expiresAt > now) {
    return cachedClientRtc.config;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3_000);
  try {
    const resp = await fetch('/api/rtc-config', {
      method: 'GET',
      credentials: 'same-origin',
      signal: controller.signal,
    });
    if (resp.ok) {
      const json = (await resp.json()) as { iceServers?: RTCIceServer[] };
      if (Array.isArray(json.iceServers) && json.iceServers.length > 0) {
        const config: RTCConfiguration = {
          iceServers: json.iceServers,
          iceCandidatePoolSize: 6,
          bundlePolicy: 'max-bundle',
        };
        cachedClientRtc = { config, expiresAt: now + 10 * 60_000 };
        return config;
      }
    }
  } catch {
    // instant fallback to free public STUN list
  } finally {
    window.clearTimeout(timer);
  }
  return DEFAULT_RTC_CONFIG;
}

let inflightPermPromise: Promise<MediaStream> | null = null;

type AudioElementWithSink = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

type NavigatorWithAudioSession = Navigator & {
  audioSession?: {
    type?: 'auto' | 'playback' | 'transient' | 'transient-solo' | 'ambient' | 'play-and-record';
  };
  userAgentData?: {
    mobile?: boolean;
  };
};

/**
 * Returns true on phones/tablets so loudspeaker routing applies only on mobile,
 * while laptops/desktops keep their normal default audio output device.
 */
export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const nav = navigator as NavigatorWithAudioSession;
  if (typeof nav.userAgentData?.mobile === 'boolean') {
    if (nav.userAgentData.mobile) return true;
  }
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return true;
  }
  // iPadOS 13+ reports Macintosh with touch points
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) {
    return true;
  }
  return false;
}

/**
 * Configures mobile audio output cleanly for loudspeaker playback (avoiding earpiece/call-receiver mode),
 * and leaves laptop/desktop audio output strictly on the system default.
 */
export async function applyPreferredAudioOutput(audioEl: HTMLAudioElement | null): Promise<void> {
  if (!audioEl) return;
  audioEl.volume = 1;
  audioEl.playbackRate = 1;

  if (!isMobileDevice()) {
    return;
  }

  // Safari iOS 17+ AudioSession hint so speaker + mic play cleanly together without muted playback
  try {
    const nav = navigator as NavigatorWithAudioSession;
    if (nav.audioSession) {
      nav.audioSession.type = 'play-and-record';
    }
  } catch {
    // ignore unsupported browsers
  }

  // Android Chromium: route to main loudspeaker device when available instead of earpiece
  const sinkEl = audioEl as AudioElementWithSink;
  if (typeof sinkEl.setSinkId !== 'function' || !navigator.mediaDevices?.enumerateDevices) {
    return;
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices.filter((d) => d.kind === 'audiooutput' && d.deviceId);
    if (outputs.length === 0) return;

    const speaker =
      outputs.find((d) => /speakerphone|loudspeaker|speaker/i.test(d.label) && !/earpiece|receiver|handset/i.test(d.label)) ||
      outputs.find((d) => !/earpiece|receiver|handset/i.test(d.label) && d.deviceId !== 'default');

    if (speaker) {
      await sinkEl.setSinkId(speaker.deviceId);
    }
  } catch {
    // Some browsers disallow setSinkId on mobile; graceful fallback to default output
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
 * Requests clean mono voice microphone access with echo cancellation, noise suppression,
 * and auto-gain control so peer-to-peer speech sounds natural without distortion or remixing.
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

  if (isMobileDevice()) {
    try {
      const nav = navigator as NavigatorWithAudioSession;
      if (nav.audioSession) {
        nav.audioSession.type = 'play-and-record';
      }
    } catch {
      // ignore
    }
  }

  try {
    let stream: MediaStream;
    if (inflightPermPromise && options?.releaseImmediately) {
      const existing = await inflightPermPromise;
      return { status: existing.active ? 'granted' : 'prompt', stream: null };
    }
    const promise = navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: { ideal: true },
        noiseSuppression: { ideal: true },
        autoGainControl: { ideal: true },
        channelCount: { ideal: 1 },
      },
      video: false,
    });
    inflightPermPromise = promise;
    try {
      stream = await promise;
    } finally {
      if (inflightPermPromise === promise) inflightPermPromise = null;
    }

    if (options?.releaseImmediately) {
      stopMediaStream(stream);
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
 * Normalizes WebRTC Opus SDP to clean mono voice (disables stereo music remixing/phasing).
 */
export function preferCleanVoiceSdp(sdp?: string): string | undefined {
  if (!sdp) return sdp;
  const lines = sdp.split('\r\n');
  const opusPt = lines
    .map((line) => line.match(/^a=rtpmap:(\d+)\s+opus\/48000/i))
    .find(Boolean)?.[1];
  if (!opusPt) return sdp;

  const fmtpPrefix = `a=fmtp:${opusPt} `;
  return lines
    .map((line) => {
      if (!line.startsWith(fmtpPrefix)) return line;
      let next = line;
      if (/stereo=\d+/i.test(next)) {
        next = next.replace(/stereo=\d+/i, 'stereo=0');
      } else {
        next += ';stereo=0';
      }
      if (/sprop-stereo=\d+/i.test(next)) {
        next = next.replace(/sprop-stereo=\d+/i, 'sprop-stereo=0');
      } else {
        next += ';sprop-stereo=0';
      }
      if (/useinbandfec=\d+/i.test(next)) {
        next = next.replace(/useinbandfec=\d+/i, 'useinbandfec=1');
      } else {
        next += ';useinbandfec=1';
      }
      return next;
    })
    .join('\r\n');
}

/**
 * Reads live speaking levels directly from WebRTC RTCPeerConnection.getStats()
 * without touching Web Audio AudioContext or rerouting/remixing the voice streams.
 */
export function attachRtcAudioStatsMeter(
  pc: RTCPeerConnection,
  onLevels: (levels: { local: number; remote: number }) => void
): () => void {
  let closed = false;

  const poll = async () => {
    if (closed || pc.connectionState === 'closed') return;
    try {
      const stats = await pc.getStats();
      if (closed) return;
      let local = 0;
      let remote = 0;

      stats.forEach((report) => {
        if (report.type === 'media-source' && report.kind === 'audio') {
          const raw = Number((report as { audioLevel?: number }).audioLevel ?? 0);
          if (Number.isFinite(raw)) {
            local = Math.max(local, Math.min(1, raw * 2.2));
          }
        } else if (report.type === 'inbound-rtp' && report.kind === 'audio') {
          const raw = Number((report as { audioLevel?: number }).audioLevel ?? 0);
          if (Number.isFinite(raw)) {
            remote = Math.max(remote, Math.min(1, raw * 2.2));
          }
        }
      });

      onLevels({ local, remote });
    } catch {
      // ignore transient getStats errors
    }
  };

  const timer = window.setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void poll();
  }, 220);

  return () => {
    closed = true;
    window.clearInterval(timer);
    onLevels({ local: 0, remote: 0 });
  };
}

export interface VoiceRelayBridge {
  setMuted: (muted: boolean) => void;
  setSpeakerMuted: (muted: boolean) => void;
  updateLocalStream: (stream: MediaStream | null) => void;
  unlockAudio: () => void;
  stop: () => void;
}

const RELAY_SAMPLE_RATE = 16_000;
const RELAY_CHUNK_SAMPLES = 2_048; // ~128ms mono 16kHz PCM => 4 KB per frame

function downsampleToInt16(input: Float32Array, inputRate: number, outputRate: number): Int16Array {
  if (inputRate === outputRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputRate / outputRate;
  const newLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLen);
  for (let i = 0; i < newLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += input[j];
      count += 1;
    }
    const avg = count > 0 ? sum / count : 0;
    const s = Math.max(-1, Math.min(1, avg));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

/**
 * Fallback live audio bridge over same-origin WSS (/ws-voice).
 * Activates ONLY when direct WebRTC P2P is blocked by same-Wi-Fi AP isolation,
 * routers lacking NAT hairpinning, strict firewalls, or carrier CG-NAT.
 * Works identically across iOS Safari, Android Chrome, Desktop, and WebViews.
 */
export function createVoiceRelayBridge(params: {
  roomId: string;
  uid: string;
  localStream: MediaStream | null;
  initialMuted: boolean;
  initialSpeakerMuted: boolean;
  onStatusChange: (status: 'connecting' | 'connected' | 'disconnected') => void;
  onLevels: (levels: { local: number; remote: number }) => void;
  onAudioBlocked?: (blocked: boolean) => void;
}): VoiceRelayBridge {
  let closed = false;
  let currentStream = params.localStream;
  let muted = params.initialMuted;
  let speakerMuted = params.initialSpeakerMuted;
  let ws: WebSocket | null = null;
  let reconnectTimer: number | null = null;
  let reconnectAttempts = 0;
  let nextPlayTime = 0;
  let audioCtx: AudioContext | null = null;
  let micSource: MediaStreamAudioSourceNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let silentGain: GainNode | null = null;
  let pendingSamples: number[] = [];
  let localLevel = 0;
  let remoteLevel = 0;
  let lastLevelEmit = 0;
  let peerConnected = false;

  const ensureAudioContext = (): AudioContext | null => {
    if (closed) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      try {
        audioCtx = new Ctx();
      } catch {
        return null;
      }
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().then(
        () => {
          if (!closed) params.onAudioBlocked?.(audioCtx?.state === 'suspended');
        },
        () => {
          if (!closed) params.onAudioBlocked?.(true);
        }
      );
      params.onAudioBlocked?.(true);
    } else if (audioCtx.state === 'running') {
      params.onAudioBlocked?.(false);
    }
    return audioCtx;
  };

  const emitLevels = (force = false) => {
    const now = Date.now();
    if (!force && now - lastLevelEmit < 160) return;
    lastLevelEmit = now;
    params.onLevels({
      local: muted ? 0 : localLevel,
      remote: speakerMuted ? 0 : remoteLevel,
    });
    localLevel *= 0.65;
    remoteLevel *= 0.65;
  };

  const playPcmChunk = (buffer: ArrayBuffer) => {
    if (closed || speakerMuted || buffer.byteLength < 2) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const int16 = new Int16Array(buffer);
    if (int16.length === 0) return;

    const audioBuf = ctx.createBuffer(1, int16.length, RELAY_SAMPLE_RATE);
    const channel = audioBuf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < int16.length; i += 1) {
      const v = int16[i] / 32768;
      channel[i] = v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    remoteLevel = Math.max(remoteLevel, Math.min(1, peak * 2.4));
    emitLevels();

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(ctx.destination);
    const now = ctx.currentTime;
    // Small 100ms jitter buffer; reset if drifted behind or too far ahead
    if (nextPlayTime < now || nextPlayTime - now > 0.65) {
      nextPlayTime = now + 0.1;
    }
    src.start(nextPlayTime);
    nextPlayTime += audioBuf.duration;
  };

  const stopCaptureNodes = () => {
    try {
      processor?.disconnect();
      micSource?.disconnect();
      silentGain?.disconnect();
    } catch {
      // ignore
    }
    processor = null;
    micSource = null;
    silentGain = null;
    pendingSamples = [];
  };

  const startCapture = () => {
    if (!currentStream || processor) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      micSource = ctx.createMediaStreamSource(currentStream);
      processor = ctx.createScriptProcessor(4096, 1, 1);
      silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = (ev) => {
        if (closed || muted || !peerConnected || !ws || ws.readyState !== WebSocket.OPEN) {
          pendingSamples = [];
          return;
        }
        const activeTrack = currentStream?.getAudioTracks()[0];
        if (activeTrack && !activeTrack.enabled) {
          pendingSamples = [];
          return;
        }
        if (ws.bufferedAmount > 96 * 1024) return;
        const input = ev.inputBuffer.getChannelData(0);
        const down = downsampleToInt16(input, ctx.sampleRate, RELAY_SAMPLE_RATE);
        let peak = 0;
        for (let i = 0; i < down.length; i += 1) {
          const a = Math.abs(down[i]) / 32768;
          if (a > peak) peak = a;
          pendingSamples.push(down[i]);
        }
        localLevel = Math.max(localLevel, Math.min(1, peak * 2.4));
        emitLevels();

        while (pendingSamples.length >= RELAY_CHUNK_SAMPLES) {
          const slice = pendingSamples.splice(0, RELAY_CHUNK_SAMPLES);
          const packet = new Int16Array(slice);
          try {
            ws.send(packet.buffer);
          } catch {
            // ignore transient send error
          }
        }
      };

      micSource.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
    } catch {
      // Capture unavailable (receive-only fallback still works)
    }
  };

  const connect = () => {
    if (closed) return;
    params.onStatusChange('connecting');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws-voice?room=${encodeURIComponent(params.roomId)}&uid=${encodeURIComponent(params.uid)}`;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      params.onStatusChange('disconnected');
      return;
    }
    socket.binaryType = 'arraybuffer';
    ws = socket;

    socket.onopen = () => {
      if (closed) {
        socket.close();
        return;
      }
      reconnectAttempts = 0;
      startCapture();
      try {
        socket.send(JSON.stringify({ type: 'relay:ping' }));
      } catch {
        // ignore
      }
    };

    socket.onmessage = (ev) => {
      if (closed) return;
      if (typeof ev.data === 'string') {
        try {
          const msg = JSON.parse(ev.data) as { type?: string; peers?: number };
          if (msg.type === 'relay:status') {
            peerConnected = Number(msg.peers) >= 2;
            params.onStatusChange(peerConnected ? 'connected' : 'connecting');
          }
        } catch {
          // ignore malformed control frame
        }
        return;
      }
      if (ev.data instanceof ArrayBuffer) {
        playPcmChunk(ev.data);
      }
    };

    socket.onclose = () => {
      if (closed) return;
      peerConnected = false;
      params.onStatusChange('disconnected');
      if (reconnectAttempts < 4) {
        reconnectAttempts += 1;
        const delay = Math.min(4_000, 800 * reconnectAttempts);
        reconnectTimer = window.setTimeout(connect, delay);
      }
    };

    socket.onerror = () => {
      // handled cleanly by onclose
    };
  };

  connect();

  return {
    setMuted: (next: boolean) => {
      muted = next;
      if (next) {
        pendingSamples = [];
        localLevel = 0;
        emitLevels(true);
      }
    },
    setSpeakerMuted: (next: boolean) => {
      speakerMuted = next;
      if (next) {
        remoteLevel = 0;
        nextPlayTime = 0;
        emitLevels(true);
      } else {
        ensureAudioContext();
      }
    },
    updateLocalStream: (stream: MediaStream | null) => {
      currentStream = stream;
      stopCaptureNodes();
      if (stream && ws && ws.readyState === WebSocket.OPEN) {
        startCapture();
      }
    },
    unlockAudio: () => {
      const ctx = ensureAudioContext();
      if (ctx && ctx.state === 'running') {
        params.onAudioBlocked?.(false);
      }
    },
    stop: () => {
      closed = true;
      peerConnected = false;
      pendingSamples = [];
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws) {
        try {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onclose = null;
          ws.onerror = null;
          ws.close(1000, 'Done');
        } catch {
          // ignore
        }
        ws = null;
      }
      try {
        processor?.disconnect();
        micSource?.disconnect();
        silentGain?.disconnect();
      } catch {
        // ignore
      }
      processor = null;
      micSource = null;
      silentGain = null;
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
        audioCtx = null;
      }
      params.onLevels({ local: 0, remote: 0 });
    },
  };
}

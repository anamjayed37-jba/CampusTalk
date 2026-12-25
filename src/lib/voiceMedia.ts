export type MicPermissionStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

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
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: { ideal: true },
        noiseSuppression: { ideal: true },
        autoGainControl: { ideal: true },
        channelCount: { ideal: 1 },
      },
      video: false,
    });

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

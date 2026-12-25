import { getSessionToken } from './api';
import { getApiUrl, getVoiceRelayWsUrl } from './endpoints';
import {
  downsampleToInt16,
  RELAY_CHUNK_SAMPLES,
  RELAY_SAMPLE_RATE,
  upsampleInt16ToFloat32,
} from './voiceProtocol';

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
  const timer = window.setTimeout(() => controller.abort(), 7_000);
  const sessionToken = getSessionToken();
  try {
    const resp = await fetch(getApiUrl('/api/rtc-config'), {
      method: 'GET',
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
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
  onLevels: (levels: { local: number; remote: number; remotePackets: number }) => void
): () => void {
  let closed = false;

  const poll = async () => {
    if (closed || pc.connectionState === 'closed') return;
    try {
      const stats = await pc.getStats();
      if (closed) return;
      let local = 0;
      let remote = 0;
      let remotePackets = 0;

      stats.forEach((report) => {
        if (report.type === 'media-source' && report.kind === 'audio') {
          const raw = Number((report as { audioLevel?: number }).audioLevel ?? 0);
          if (Number.isFinite(raw)) {
            local = Math.max(local, Math.min(1, raw * 2.2));
          }
        } else if (report.type === 'inbound-rtp' && report.kind === 'audio') {
          const r = report as { audioLevel?: number; packetsReceived?: number };
          const raw = Number(r.audioLevel ?? 0);
          if (Number.isFinite(raw)) {
            remote = Math.max(remote, Math.min(1, raw * 2.2));
          }
          const pkts = Number(r.packetsReceived ?? 0);
          if (Number.isFinite(pkts)) {
            remotePackets = Math.max(remotePackets, pkts);
          }
        }
      });

      onLevels({ local, remote, remotePackets });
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
    onLevels({ local: 0, remote: 0, remotePackets: 0 });
  };
}

export interface VoiceRelayBridge {
  setMuted: (muted: boolean) => void;
  setSpeakerMuted: (muted: boolean) => void;
  updateLocalStream: (stream: MediaStream | null) => void;
  unlockAudio: () => void;
  stop: () => void;
}

let sharedVoiceAudioCtx: AudioContext | null = null;

/**
 * Creates or resumes a shared AudioContext synchronously inside a user gesture
 * (tap/click) so browsers (especially mobile Safari/Chrome) never leave relay
 * capture or playback stuck in a silent 'suspended' state.
 */
export function unlockSharedVoiceAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedVoiceAudioCtx || sharedVoiceAudioCtx.state === 'closed') {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    try {
      sharedVoiceAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedVoiceAudioCtx.state === 'suspended') {
    void sharedVoiceAudioCtx.resume().catch(() => {});
  }
  // Emit a 1-sample silent tick to firmly unlock iOS Safari audio output inside the gesture
  try {
    const buf = sharedVoiceAudioCtx.createBuffer(1, 1, sharedVoiceAudioCtx.sampleRate);
    const src = sharedVoiceAudioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(sharedVoiceAudioCtx.destination);
    src.start(0);
  } catch {
    // ignore
  }
  return sharedVoiceAudioCtx;
}

/**
 * Fallback live audio bridge over same-origin WSS (/ws-voice).
 * Activates automatically whenever direct WebRTC P2P is blocked or silent across
 * separate home Wi-Fi routers, mobile CG-NAT, strict firewalls, or AP isolation.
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
  let keepaliveTimer: number | null = null;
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

  const handleStateChange = () => {
    if (closed || !audioCtx) return;
    const isRunning = audioCtx.state === 'running';
    params.onAudioBlocked?.(!isRunning);
    if (isRunning && currentStream && !processor && ws && ws.readyState === WebSocket.OPEN) {
      startCapture();
    }
  };

  const ensureAudioContext = (): AudioContext | null => {
    if (closed) return null;
    if (!audioCtx || audioCtx.state === 'closed') {
      if (sharedVoiceAudioCtx && sharedVoiceAudioCtx.state !== 'closed') {
        audioCtx = sharedVoiceAudioCtx;
      } else {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return null;
        try {
          sharedVoiceAudioCtx = new Ctx();
          audioCtx = sharedVoiceAudioCtx;
        } catch {
          return null;
        }
      }
      audioCtx.addEventListener('statechange', handleStateChange);
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().then(
        () => {
          if (!closed) params.onAudioBlocked?.(audioCtx?.state !== 'running');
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

    const { samples, peak } = upsampleInt16ToFloat32(buffer, RELAY_SAMPLE_RATE, ctx.sampleRate);
    if (samples.length === 0) return;

    remoteLevel = Math.max(remoteLevel, Math.min(1, peak * 2.4));
    emitLevels();

    if (ctx.state !== 'running') return;

    try {
      const audioBuf = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      audioBuf.getChannelData(0).set(samples);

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
    } catch {
      // ignore transient decode/playback glitch
    }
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
    if (closed || !currentStream || processor) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const audioTrack = currentStream.getAudioTracks()[0];
    if (!audioTrack || audioTrack.readyState === 'ended') return;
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
        if (activeTrack && (!activeTrack.enabled || activeTrack.readyState === 'ended')) {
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

  const clearKeepalive = () => {
    if (keepaliveTimer !== null) {
      window.clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
  };

  const connect = () => {
    if (closed) return;
    clearKeepalive();
    params.onStatusChange('connecting');
    const url = getVoiceRelayWsUrl(params.roomId, params.uid);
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
      if (closed || ws !== socket) {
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
      keepaliveTimer = window.setInterval(() => {
        if (closed || ws !== socket || socket.readyState !== WebSocket.OPEN) return;
        try {
          socket.send(JSON.stringify({ type: 'relay:ping' }));
        } catch {
          // ignore
        }
      }, 18_000);
    };

    socket.onmessage = (ev) => {
      if (closed || ws !== socket) return;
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
      if (ws === socket) ws = null;
      clearKeepalive();
      if (closed) return;
      peerConnected = false;
      params.onStatusChange('disconnected');
      if (reconnectAttempts < 6) {
        reconnectAttempts += 1;
        const delay = Math.min(5_000, 700 * reconnectAttempts + Math.floor(Math.random() * 250));
        reconnectTimer = window.setTimeout(connect, delay);
      }
    };

    socket.onerror = () => {
      // handled cleanly by onclose
    };
  };

  ensureAudioContext();
  connect();

  return {
    setMuted: (next: boolean) => {
      muted = next;
      if (next) {
        pendingSamples = [];
        localLevel = 0;
        emitLevels(true);
      } else {
        const ctx = ensureAudioContext();
        if (ctx && ctx.state === 'running' && currentStream && !processor && ws && ws.readyState === WebSocket.OPEN) {
          startCapture();
        }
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
      const ctx = unlockSharedVoiceAudioContext() || ensureAudioContext();
      if (ctx) {
        if (!audioCtx || audioCtx !== ctx) {
          audioCtx?.removeEventListener('statechange', handleStateChange);
          audioCtx = ctx;
          audioCtx.addEventListener('statechange', handleStateChange);
        }
        const isRunning = ctx.state === 'running';
        params.onAudioBlocked?.(!isRunning);
        if (currentStream && !processor && ws && ws.readyState === WebSocket.OPEN) {
          startCapture();
        }
      }
    },
    stop: () => {
      closed = true;
      peerConnected = false;
      pendingSamples = [];
      clearKeepalive();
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
      stopCaptureNodes();
      if (audioCtx) {
        audioCtx.removeEventListener('statechange', handleStateChange);
        // Keep sharedVoiceAudioCtx alive across calls so user-gesture unlock persists!
        audioCtx = null;
      }
      params.onLevels({ local: 0, remote: 0 });
    },
  };
}

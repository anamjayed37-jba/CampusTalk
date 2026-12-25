import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  Clock,
  Loader2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  ShieldAlert,
  SkipForward,
  Sparkles,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { getChatVibeTheme, type ChatVibeId } from '../shared/chatActivities';
import {
  applyPreferredAudioOutput,
  attachRtcAudioStatsMeter,
  createVoiceRelayBridge,
  DEFAULT_RTC_CONFIG,
  fetchRtcConfig,
  preferCleanVoiceSdp,
  queryMicPermission,
  requestVoicePermissions,
  stopMediaStream,
  unlockSharedVoiceAudioContext,
  type MicPermissionStatus,
  type VoiceRelayBridge,
} from '../lib/voiceMedia';
import { isRelayRequestSignal, RELAY_SIGNAL_PAYLOAD } from '../lib/voiceProtocol';
import {
  ChatActivityMessageCard,
  ChatFunToolbar,
  FloatingReactionsOverlay,
  useParsedChatActivities,
  type BurstItem,
} from './ChatActivityCards';
import type { LivePresence, StrangerMessage, StrangerPartner, VoiceSignal } from '../types';

const VIBE_STORAGE_KEY = 'campustalk_chat_vibe';
const MAX_ICE_BATCH_CHARS = 9_500;

function loadSavedVibe(): ChatVibeId {
  try {
    const v = window.localStorage.getItem(VIBE_STORAGE_KEY);
    if (v === 'midnight' || v === 'aurora' || v === 'sakura' || v === 'sunset' || v === 'ocean') {
      return v;
    }
  } catch {
    // ignore storage errors
  }
  return 'midnight';
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export type VoiceSignalHandler = (roomId: string, signal: VoiceSignal) => void;

interface VoiceChatPanelProps {
  presence: LivePresence;
  myUid: string;
  roomId: string | null;
  isSearching: boolean;
  partner: StrangerPartner | null;
  sharedInterest: string;
  messages: StrangerMessage[];
  endedNotice: string;
  slangWarning: string;
  friendRequestSent: boolean;
  alreadyFriend: boolean;
  wsConnected?: boolean;
  actionError?: string;
  otherModeNotice?: string;
  onJumpToOtherMode?: () => void;
  micPermission: MicPermissionStatus;
  onMicPermissionChange: (next: MicPermissionStatus) => void;
  onRegisterSignalHandler: (handler: VoiceSignalHandler | null) => void;
  onSendSignal: (kind: VoiceSignal['kind'], payload: string, targetRoomId?: string) => void;
  onMediaState: (connectedRoomId: string | null) => void;
  onStartSearch: () => void;
  onCancelSearch: () => void;
  onSendActivity: (encoded: string) => void;
  onLeaveCall: () => void;
  onAddFriend: () => void;
  onBlockPartner: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  isSpeakerMuted: boolean;
  onToggleSpeakerMute: () => void;
  isHidden?: boolean;
}

function VoiceLevelBars({ level, active, colorClass }: { level: number; active: boolean; colorClass: string }) {
  const weights = [0.55, 1, 0.78, 0.92, 0.5];
  return (
    <div className="flex items-end justify-center gap-1 h-5" aria-hidden="true">
      {weights.map((w, idx) => {
        const h = active ? Math.max(4, Math.round(4 + level * w * 16)) : 4;
        return (
          <span
            key={idx}
            style={{ height: `${h}px` }}
            className={`w-1 rounded-full transition-[height] duration-100 ease-out ${
              active ? colorClass : 'bg-white/20'
            }`}
          />
        );
      })}
    </div>
  );
}

export const VoiceChatPanel: React.FC<VoiceChatPanelProps> = ({
  presence,
  myUid,
  roomId,
  isSearching,
  partner,
  sharedInterest,
  messages,
  endedNotice,
  slangWarning,
  friendRequestSent,
  alreadyFriend,
  wsConnected = true,
  actionError,
  otherModeNotice,
  onJumpToOtherMode,
  micPermission,
  onMicPermissionChange,
  onRegisterSignalHandler,
  onSendSignal,
  onMediaState,
  onStartSearch,
  onCancelSearch,
  onSendActivity,
  onLeaveCall,
  onAddFriend,
  onBlockPartner,
  isMuted,
  onToggleMute,
  isSpeakerMuted,
  onToggleSpeakerMute,
  isHidden = false,
}) => {
  const [vibeId, setVibeId] = useState<ChatVibeId>(loadSavedVibe);
  const [bursts, setBursts] = useState<BurstItem[]>([]);
  const [matchPop, setMatchPop] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState('');
  const [connState, setConnState] = useState<'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed'>('idle');
  const [partnerMuted, setPartnerMuted] = useState(false);
  const [localLevel, setLocalLevel] = useState(0);
  const [remoteLevel, setRemoteLevel] = useState(0);
  const [callSeconds, setCallSeconds] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [requestingPerm, setRequestingPerm] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const stopStatsMeterRef = useRef<(() => void) | null>(null);
  const relayBridgeRef = useRef<VoiceRelayBridge | null>(null);
  const activateRelayRef = useRef<((notifyPartner?: boolean) => void) | null>(null);
  // True only while the /ws-voice relay is really carrying audio to the partner
  const relayLiveRef = useRef(false);
  const p2pConnectedRef = useRef(false);
  const p2pAudioVerifiedRef = useRef(false);
  const relayForcedRef = useRef(false);
  const partnerRequestedRelayRef = useRef(false);
  const relayNotifiedRoomRef = useRef<string | null>(null);
  const makingOfferRef = useRef(false);
  const isPoliteRef = useRef(false);
  const iceRestartTriedRef = useRef(false);
  const stallTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const disconnectTimerRef = useRef<number | null>(null);
  const outgoingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const iceFlushTimerRef = useRef<number | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingSignalsRef = useRef<Array<{ roomId: string; signal: VoiceSignal }>>([]);
  const activeRoomIdRef = useRef<string | null>(null);
  const propRoomIdRef = useRef<string | null>(roomId);
  const isMutedRef = useRef(isMuted);
  const isSpeakerMutedRef = useRef(isSpeakerMuted);
  const onSendSignalRef = useRef(onSendSignal);
  const onMicPermissionChangeRef = useRef(onMicPermissionChange);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const prevPartnerUidRef = useRef<string | null>(null);
  const burstSeqRef = useRef(0);
  const offerSentForRoomRef = useRef<string | null>(null);
  const hasPromptedInVoiceRef = useRef(false);

  useEffect(() => {
    propRoomIdRef.current = roomId;
  }, [roomId]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);
  useEffect(() => {
    isSpeakerMutedRef.current = isSpeakerMuted;
  }, [isSpeakerMuted]);
  useEffect(() => {
    onSendSignalRef.current = onSendSignal;
  }, [onSendSignal]);
  useEffect(() => {
    onMicPermissionChangeRef.current = onMicPermissionChange;
  }, [onMicPermissionChange]);

  const parsed = useParsedChatActivities(messages);
  const vibe = getChatVibeTheme(vibeId);

  const triggerBurst = useCallback((emoji: string) => {
    const newItems: BurstItem[] = Array.from({ length: 4 }, (_, idx) => ({
      key: ++burstSeqRef.current,
      emoji,
      leftPct: 18 + Math.random() * 64 + (idx - 1.5) * 4,
      driftPx: (Math.random() - 0.5) * 44,
    }));
    setBursts((prev) => [...prev.slice(-14), ...newItems]);
    const keys = new Set(newItems.map((n) => n.key));
    window.setTimeout(() => {
      setBursts((prev) => prev.filter((item) => !keys.has(item.key)));
    }, 1750);
  }, []);

  useEffect(() => {
    for (const r of parsed.reactions) {
      if (!seenReactionIdsRef.current.has(r.id)) {
        seenReactionIdsRef.current.add(r.id);
        if (r.senderUid !== myUid) {
          triggerBurst(r.emoji);
        }
      }
    }
  }, [parsed.reactions, myUid, triggerBurst]);

  useEffect(() => {
    const nextUid = partner?.uid || null;
    if (nextUid && nextUid !== prevPartnerUidRef.current) {
      setMatchPop(partner?.nickname || 'Stranger');
      seenReactionIdsRef.current.clear();
      const t = window.setTimeout(() => setMatchPop(null), 2400);
      prevPartnerUidRef.current = nextUid;
      return () => window.clearTimeout(t);
    }
    prevPartnerUidRef.current = nextUid;
  }, [partner?.uid, partner?.nickname]);

  // Newest active game/prompt card always appears right under the voice controls (no endless scrolling)
  const activityMessages = useMemo(
    () =>
      messages
        .filter((m) => parsed.byMessageId.has(m.id) && !parsed.hiddenIds.has(m.id))
        .reverse(),
    [messages, parsed.byMessageId, parsed.hiddenIds]
  );

  // Request microphone & sound permissions ONLY when the user enters the Voice Chat section (skip if matched call already requests mic)
  useEffect(() => {
    if (isHidden || (roomId && partner)) return;
    let active = true;
    const ensureVoicePermissionOnEnter = async () => {
      const current = await queryMicPermission();
      if (!active) return;
      onMicPermissionChangeRef.current(current);
      if (current === 'prompt' && !hasPromptedInVoiceRef.current) {
        hasPromptedInVoiceRef.current = true;
        setRequestingPerm(true);
        const res = await requestVoicePermissions({ releaseImmediately: true });
        if (!active) return;
        setRequestingPerm(false);
        onMicPermissionChangeRef.current(res.status);
        if (res.error) setVoiceError(res.error);
      }
      if (remoteAudioRef.current) {
        void applyPreferredAudioOutput(remoteAudioRef.current);
      }
    };
    void ensureVoicePermissionOnEnter();
    return () => {
      active = false;
    };
  }, [isHidden, roomId, partner?.uid]);

  // Call duration timer
  useEffect(() => {
    if (!partner || connState !== 'connected') {
      if (!partner) setCallSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [partner, connState]);

  // Tell the realtime client whether this room's audio is up
  useEffect(() => {
    onMediaState(connState === 'connected' ? roomId : null);
  }, [connState, roomId, onMediaState]);

  // Sync local mic mute state onto active WebRTC track, relay bridge & notify partner
  useEffect(() => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !isMuted;
      });
    }
    relayBridgeRef.current?.setMuted(isMuted);
    if (activeRoomIdRef.current) {
      onSendSignalRef.current('mute', isMuted ? '1' : '0', activeRoomIdRef.current);
    }
    if (isMuted) setLocalLevel(0);
  }, [isMuted]);

  // Sync speaker mute onto remote audio element, relay bridge & keep mobile loudspeaker routing
  useEffect(() => {
    relayBridgeRef.current?.setSpeakerMuted(isSpeakerMuted);
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = relayLiveRef.current || isSpeakerMuted;
      remoteAudioRef.current.volume = 1;
      if (!isSpeakerMuted && remoteStreamRef.current) {
        void applyPreferredAudioOutput(remoteAudioRef.current).then(() => {
          remoteAudioRef.current?.play().then(
            () => setAutoplayBlocked(false),
            () => setAutoplayBlocked(true)
          );
        });
      }
    }
    if (isSpeakerMuted) setRemoteLevel(0);
  }, [isSpeakerMuted]);

  const clearConnectionTimers = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (disconnectTimerRef.current !== null) {
      window.clearTimeout(disconnectTimerRef.current);
      disconnectTimerRef.current = null;
    }
    if (iceFlushTimerRef.current !== null) {
      window.clearTimeout(iceFlushTimerRef.current);
      iceFlushTimerRef.current = null;
    }
  }, []);

  const stopRelayFallback = useCallback(() => {
    if (relayBridgeRef.current) {
      relayBridgeRef.current.stop();
      relayBridgeRef.current = null;
    }
    relayLiveRef.current = false;
  }, []);

  const cleanupPeer = useCallback(() => {
    clearConnectionTimers();
    stopRelayFallback();
    activeRoomIdRef.current = null;
    offerSentForRoomRef.current = null;
    activateRelayRef.current = null;
    p2pConnectedRef.current = false;
    p2pAudioVerifiedRef.current = false;
    relayForcedRef.current = false;
    partnerRequestedRelayRef.current = false;
    relayNotifiedRoomRef.current = null;
    makingOfferRef.current = false;
    iceRestartTriedRef.current = false;
    outgoingIceRef.current = [];
    pendingIceRef.current = [];
    pendingSignalsRef.current = [];

    if (stopStatsMeterRef.current) {
      stopStatsMeterRef.current();
      stopStatsMeterRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.onicegatheringstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    stopMediaStream(localStreamRef.current);
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    setLocalLevel(0);
    setRemoteLevel(0);
    setPartnerMuted(false);
    setAutoplayBlocked(false);
    setConnState('idle');
  }, [clearConnectionTimers, stopRelayFallback]);

  const flushOutgoingIce = useCallback((targetRoomId: string) => {
    if (iceFlushTimerRef.current !== null) {
      window.clearTimeout(iceFlushTimerRef.current);
      iceFlushTimerRef.current = null;
    }
    if (outgoingIceRef.current.length === 0 || activeRoomIdRef.current !== targetRoomId) {
      return;
    }
    const batch = outgoingIceRef.current.splice(0);
    let chunk: RTCIceCandidateInit[] = [];
    let chunkLen = 2; // "[]"
    const sendChunk = () => {
      if (chunk.length === 0) return;
      onSendSignalRef.current('ice', JSON.stringify(chunk), targetRoomId);
      chunk = [];
      chunkLen = 2;
    };
    for (const cand of batch) {
      const s = JSON.stringify(cand);
      if (chunk.length > 0 && chunkLen + s.length + 1 > MAX_ICE_BATCH_CHARS) {
        sendChunk();
      }
      chunk.push(cand);
      chunkLen += s.length + 1;
    }
    sendChunk();
  }, []);

  const queueOutgoingIce = useCallback(
    (targetRoomId: string, cand: RTCIceCandidateInit) => {
      outgoingIceRef.current.push(cand);
      if (iceFlushTimerRef.current === null) {
        iceFlushTimerRef.current = window.setTimeout(() => {
          flushOutgoingIce(targetRoomId);
        }, 120);
      }
    },
    [flushOutgoingIce]
  );

  const safeAddIceCandidates = useCallback(async (pc: RTCPeerConnection, list: RTCIceCandidateInit[]) => {
    for (const cand of list) {
      if (!cand || (!cand.candidate && cand.sdpMid == null && cand.sdpMLineIndex == null)) {
        continue;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale/incompatible candidate
      }
    }
  }, []);

  const processSingleSignal = useCallback(
    async (sigRoomId: string, signal: VoiceSignal) => {
      if (signal.senderUid === myUid) return;
      const expectedRoom = activeRoomIdRef.current || propRoomIdRef.current;
      if (expectedRoom && expectedRoom !== sigRoomId) return;

      if (signal.kind === 'mute') {
        setPartnerMuted(signal.payload === '1');
        if (signal.payload === '1') setRemoteLevel(0);
        return;
      }

      if (signal.kind === 'ice' && isRelayRequestSignal(signal.payload)) {
        partnerRequestedRelayRef.current = true;
        relayForcedRef.current = true;
        if (activateRelayRef.current && activeRoomIdRef.current === sigRoomId) {
          activateRelayRef.current(false);
        }
        return;
      }

      const pc = pcRef.current;
      if (!pc || activeRoomIdRef.current !== sigRoomId) {
        if (pendingSignalsRef.current.length < 100) {
          pendingSignalsRef.current.push({ roomId: sigRoomId, signal });
        }
        return;
      }

      try {
        if (signal.kind === 'offer') {
          const desc = JSON.parse(signal.payload) as RTCSessionDescriptionInit;
          const offerCollision = makingOfferRef.current || pc.signalingState !== 'stable';
          if (offerCollision && !isPoliteRef.current) {
            return;
          }
          if (offerCollision && pc.signalingState !== 'stable') {
            await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
          }
          await pc.setRemoteDescription(new RTCSessionDescription(desc));
          const queued = pendingIceRef.current.splice(0);
          await safeAddIceCandidates(pc, queued);
          const answer = await pc.createAnswer();
          const cleanAnswer: RTCSessionDescriptionInit = {
            type: answer.type,
            sdp: preferCleanVoiceSdp(answer.sdp),
          };
          await pc.setLocalDescription(cleanAnswer);
          onSendSignalRef.current('answer', JSON.stringify(cleanAnswer), sigRoomId);
        } else if (signal.kind === 'answer') {
          const desc = JSON.parse(signal.payload) as RTCSessionDescriptionInit;
          if (pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(desc));
            const queued = pendingIceRef.current.splice(0);
            await safeAddIceCandidates(pc, queued);
          }
        } else if (signal.kind === 'ice') {
          const parsedPayload = JSON.parse(signal.payload) as RTCIceCandidateInit | RTCIceCandidateInit[];
          const candidates = Array.isArray(parsedPayload) ? parsedPayload : [parsedPayload];
          if (pc.remoteDescription && pc.remoteDescription.type) {
            await safeAddIceCandidates(pc, candidates);
          } else {
            pendingIceRef.current.push(...candidates);
          }
        }
      } catch (err) {
        console.debug('WebRTC signal apply skipped:', err);
      }
    },
    [myUid, safeAddIceCandidates]
  );

  // Register synchronous lossless signal listener with AppShell
  useEffect(() => {
    onRegisterSignalHandler((sigRoomId, signal) => {
      void processSingleSignal(sigRoomId, signal);
    });
    return () => {
      onRegisterSignalHandler(null);
    };
  }, [onRegisterSignalHandler, processSingleSignal]);

  // Initialize P2P WebRTC connection with dynamic TURN/STUN, auto ICE restart & seamless WSS relay fallback
  useEffect(() => {
    if (!roomId || !partner) {
      cleanupPeer();
      return;
    }

    let cancelled = false;
    activeRoomIdRef.current = roomId;
    offerSentForRoomRef.current = null;
    p2pConnectedRef.current = false;
    p2pAudioVerifiedRef.current = false;
    relayForcedRef.current = partnerRequestedRelayRef.current;
    relayNotifiedRoomRef.current = null;
    makingOfferRef.current = false;
    iceRestartTriedRef.current = false;
    outgoingIceRef.current = [];
    pendingIceRef.current = [];
    setVoiceError('');
    setPartnerMuted(false);
    setCallSeconds(0);
    setConnState('connecting');

    const isInitiator = myUid < partner.uid;
    isPoliteRef.current = !isInitiator;

    const activateRelayFallback = (notifyPartner = true) => {
      if (cancelled || activeRoomIdRef.current !== roomId) return;
      if (!relayForcedRef.current && p2pAudioVerifiedRef.current) return;

      relayForcedRef.current = true;

      // Always invite the partner onto /ws-voice so neither side gets stuck alone at peers: 1
      if (notifyPartner && relayNotifiedRoomRef.current !== roomId) {
        relayNotifiedRoomRef.current = roomId;
        onSendSignalRef.current('ice', RELAY_SIGNAL_PAYLOAD, roomId);
      }

      if (relayBridgeRef.current) return;

      relayBridgeRef.current = createVoiceRelayBridge({
        roomId,
        uid: myUid,
        localStream: localStreamRef.current,
        initialMuted: isMutedRef.current,
        initialSpeakerMuted: isSpeakerMutedRef.current,
        onStatusChange: (status) => {
          if (cancelled || activeRoomIdRef.current !== roomId) return;
          // Silence the direct audio element only while the relay is live, so audio never
          // doubles and a missing relay (static hosting) never mutes a working P2P/TURN call
          relayLiveRef.current = status === 'connected';
          if (remoteAudioRef.current) {
            remoteAudioRef.current.muted = relayLiveRef.current || isSpeakerMutedRef.current;
          }
          if (!relayForcedRef.current && p2pAudioVerifiedRef.current) return;
          // A missing or dead relay must not mark a working direct/TURN call as reconnecting
          if (status !== 'connected' && p2pConnectedRef.current) {
            setConnState('connected');
            return;
          }
          if (status === 'connected') {
            setConnState('connected');
            setVoiceError('');
          } else if (status === 'connecting') {
            setConnState((prev) => (prev === 'connected' ? 'reconnecting' : 'connecting'));
          } else {
            setConnState((prev) => (prev === 'connected' ? 'reconnecting' : prev));
          }
        },
        onLevels: ({ local, remote }) => {
          if (cancelled || activeRoomIdRef.current !== roomId) return;
          if (!relayForcedRef.current && p2pAudioVerifiedRef.current) return;
          setLocalLevel(local);
          setRemoteLevel(remote);
        },
        onAudioBlocked: (blocked) => {
          if (cancelled || activeRoomIdRef.current !== roomId) return;
          setAutoplayBlocked(blocked);
        },
      });
    };
    activateRelayRef.current = activateRelayFallback;

    const sendOffer = async (pc: RTCPeerConnection, iceRestart = false) => {
      if (cancelled || activeRoomIdRef.current !== roomId) return;
      try {
        makingOfferRef.current = true;
        const offer = await pc.createOffer({ offerToReceiveAudio: true, iceRestart });
        if (cancelled || activeRoomIdRef.current !== roomId) return;
        const cleanOffer: RTCSessionDescriptionInit = {
          type: offer.type,
          sdp: preferCleanVoiceSdp(offer.sdp),
        };
        await pc.setLocalDescription(cleanOffer);
        onSendSignalRef.current('offer', JSON.stringify(cleanOffer), roomId);
      } catch (err) {
        console.debug('WebRTC offer error:', err);
      } finally {
        makingOfferRef.current = false;
      }
    };

    const startCall = async () => {
      // Fetch 100% free public STUN servers and request mic access in parallel for fastest possible call setup
      const [rtcConfig, perm] = await Promise.all([
        fetchRtcConfig().catch(() => DEFAULT_RTC_CONFIG),
        requestVoicePermissions({ releaseImmediately: false }),
      ]);
      if (cancelled || activeRoomIdRef.current !== roomId) {
        stopMediaStream(perm.stream);
        return;
      }

      onMicPermissionChangeRef.current(perm.status);

      const pc = new RTCPeerConnection(rtcConfig);
      pcRef.current = pc;

      if (perm.stream) {
        localStreamRef.current = perm.stream;
        perm.stream.getAudioTracks().forEach((track) => {
          track.enabled = !isMutedRef.current;
          pc.addTrack(track, perm.stream!);
        });
      } else {
        // Receive-only fallback if user denied mic so they can still hear & play games
        try {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        } catch {
          // ignore
        }
        if (perm.error) setVoiceError(perm.error);
      }

      // Use zero-interference WebRTC getStats() for speaking bars & real inbound RTP verification
      if (stopStatsMeterRef.current) stopStatsMeterRef.current();
      stopStatsMeterRef.current = attachRtcAudioStatsMeter(pc, ({ local, remote, remotePackets }) => {
        if (cancelled || activeRoomIdRef.current !== roomId) return;
        if (remotePackets > 0) {
          p2pAudioVerifiedRef.current = true;
        }
        if (relayLiveRef.current) return;
        // Packet counts are cumulative, so also require the link to be up right now
        if (p2pAudioVerifiedRef.current && p2pConnectedRef.current) setConnState('connected');
        setLocalLevel(isMutedRef.current ? 0 : local);
        setRemoteLevel(isSpeakerMutedRef.current ? 0 : remote);
      });

      pc.onicecandidate = (ev) => {
        if (cancelled || activeRoomIdRef.current !== roomId) return;
        if (ev.candidate) {
          queueOutgoingIce(roomId, ev.candidate.toJSON());
        } else {
          flushOutgoingIce(roomId);
        }
      };

      pc.onicegatheringstatechange = () => {
        if (cancelled || activeRoomIdRef.current !== roomId) return;
        if (pc.iceGatheringState === 'complete') {
          flushOutgoingIce(roomId);
        }
      };

      pc.ontrack = (ev) => {
        if (cancelled || activeRoomIdRef.current !== roomId) return;
        const stream = ev.streams[0] || new MediaStream([ev.track]);
        remoteStreamRef.current = stream;
        const el = remoteAudioRef.current;
        if (el) {
          if (el.srcObject !== stream) {
            el.srcObject = stream;
          }
          el.muted = relayLiveRef.current || isSpeakerMutedRef.current;
          el.volume = 1;
          void applyPreferredAudioOutput(el).then(() => {
            if (cancelled || activeRoomIdRef.current !== roomId) return;
            el.play().then(
              () => setAutoplayBlocked(false),
              () => setAutoplayBlocked(true)
            );
          });
        }
      };

      const updateState = () => {
        if (cancelled || activeRoomIdRef.current !== roomId) return;
        const conn = pc.connectionState;
        const ice = pc.iceConnectionState;

        if (conn === 'connected' || ice === 'connected' || ice === 'completed') {
          p2pConnectedRef.current = true;
          // A live relay keeps the call; otherwise use the direct/TURN path and drop any dead relay
          if (relayLiveRef.current) return;
          if (!relayForcedRef.current) stopRelayFallback();
          setConnState('connected');
          setVoiceError('');
          return;
        }

        if (conn === 'failed' || ice === 'failed') {
          p2pConnectedRef.current = false;
          if (!iceRestartTriedRef.current && isInitiator) {
            iceRestartTriedRef.current = true;
            setConnState('reconnecting');
            void sendOffer(pc, true);
          }
          activateRelayFallback(true);
          return;
        }

        if (conn === 'disconnected' || ice === 'disconnected') {
          p2pConnectedRef.current = false;
          if (!relayLiveRef.current) {
            setConnState('reconnecting');
          }
          if (disconnectTimerRef.current === null) {
            disconnectTimerRef.current = window.setTimeout(() => {
              disconnectTimerRef.current = null;
              if (cancelled || activeRoomIdRef.current !== roomId) return;
              if (p2pConnectedRef.current && p2pAudioVerifiedRef.current) return;
              if (!iceRestartTriedRef.current && isInitiator) {
                iceRestartTriedRef.current = true;
                void sendOffer(pc, true);
              }
              activateRelayFallback(true);
            }, 3_000);
          }
          return;
        }

        if (conn === 'connecting' || conn === 'new' || ice === 'checking' || ice === 'new') {
          if (!relayLiveRef.current && !p2pConnectedRef.current) {
            setConnState('connecting');
          }
        }
      };

      pc.onconnectionstatechange = updateState;
      pc.oniceconnectionstatechange = updateState;

      // Sync initial mute state
      onSendSignalRef.current('mute', isMutedRef.current ? '1' : '0', roomId);

      // Flush any signals that arrived before pc was created
      const buffered = pendingSignalsRef.current.splice(0);
      for (const item of buffered) {
        if (item.roomId === roomId) {
          await processSingleSignal(item.roomId, item.signal);
        }
      }

      // If partner already asked to switch to /ws-voice before our pc finished initializing, join right away
      if (partnerRequestedRelayRef.current) {
        activateRelayFallback(false);
      }

      // Deterministic caller creates the initial WebRTC SDP Offer
      if (isInitiator && offerSentForRoomRef.current !== roomId) {
        offerSentForRoomRef.current = roomId;
        await sendOffer(pc, false);
      }

      // Auto ICE-restart after 6s if direct P2P hasn't connected with real audio yet
      restartTimerRef.current = window.setTimeout(() => {
        restartTimerRef.current = null;
        if (cancelled || activeRoomIdRef.current !== roomId || p2pAudioVerifiedRef.current) return;
        if (!iceRestartTriedRef.current && isInitiator) {
          iceRestartTriedRef.current = true;
          void sendOffer(pc, true);
        }
      }, 6_000);

      // 100% free built-in WSS audio relay fallback if direct P2P has NO verified inbound audio after 9s
      // (works across separate homes, ISPs, mobile data CG-NAT, firewalls & same-Wi-Fi AP isolation)
      stallTimerRef.current = window.setTimeout(() => {
        stallTimerRef.current = null;
        if (cancelled || activeRoomIdRef.current !== roomId || p2pAudioVerifiedRef.current) return;
        activateRelayFallback(true);
      }, 9_000);
    };

    void startCall();

    // Keep trying to repair a dropped call: the caller restarts ICE up to 5 times per outage
    let repairAttempts = 0;
    const repairTimer = window.setInterval(() => {
      const pc = pcRef.current;
      if (cancelled || !pc || activeRoomIdRef.current !== roomId) return;
      if (pc.connectionState === 'connected') {
        repairAttempts = 0;
        return;
      }
      const broken = pc.connectionState === 'failed' || pc.connectionState === 'disconnected';
      // A restart offer still waiting for its answer stays "connecting", so count that too
      if (!isInitiator || relayLiveRef.current || (!broken && repairAttempts === 0) || repairAttempts >= 5) return;
      repairAttempts += 1;
      void sendOffer(pc, true);
    }, 8_000);

    return () => {
      cancelled = true;
      window.clearInterval(repairTimer);
      cleanupPeer();
    };
  }, [
    roomId,
    partner?.uid,
    myUid,
    cleanupPeer,
    clearConnectionTimers,
    flushOutgoingIce,
    processSingleSignal,
    queueOutgoingIce,
    stopRelayFallback,
  ]);

  // Automatically unlock Web Audio / audio element on the user's next tap while inside an active call
  useEffect(() => {
    if (!partner || !roomId) return;
    const unlockOnGesture = () => {
      unlockSharedVoiceAudioContext();
      relayBridgeRef.current?.unlockAudio();
      if (!relayLiveRef.current && remoteAudioRef.current && remoteStreamRef.current && !isSpeakerMutedRef.current) {
        remoteAudioRef.current.muted = false;
        void remoteAudioRef.current.play().then(
          () => setAutoplayBlocked(false),
          () => {}
        );
      }
    };
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('touchstart', unlockOnGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('touchstart', unlockOnGesture);
    };
  }, [partner?.uid, roomId]);

  const handleEnablePermissions = async () => {
    unlockSharedVoiceAudioContext();
    setRequestingPerm(true);
    setVoiceError('');
    try {
      const res = await requestVoicePermissions({ releaseImmediately: !partner });
      onMicPermissionChange(res.status);
      if (res.error) {
        setVoiceError(res.error);
      } else if (res.stream && pcRef.current && partner) {
        stopMediaStream(localStreamRef.current);
        localStreamRef.current = res.stream;
        relayBridgeRef.current?.updateLocalStream(res.stream);
        res.stream.getAudioTracks().forEach((track) => {
          track.enabled = !isMuted;
          const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'audio');
          if (sender) {
            void sender.replaceTrack(track);
          } else {
            pcRef.current?.addTrack(track, res.stream!);
          }
        });
        if (remoteAudioRef.current) {
          void applyPreferredAudioOutput(remoteAudioRef.current);
        }
      }
    } finally {
      setRequestingPerm(false);
    }
  };

  const handleManualAudioUnlock = async () => {
    unlockSharedVoiceAudioContext();
    relayBridgeRef.current?.unlockAudio();
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = relayBridgeRef.current ? true : isSpeakerMuted;
      remoteAudioRef.current.volume = 1;
      await applyPreferredAudioOutput(remoteAudioRef.current);
      if (!relayBridgeRef.current) {
        remoteAudioRef.current.play().then(
          () => setAutoplayBlocked(false),
          () => setAutoplayBlocked(true)
        );
      } else {
        setAutoplayBlocked(false);
      }
    }
  };

  const handleChangeVibe = (next: ChatVibeId) => {
    setVibeId(next);
    try {
      window.localStorage.setItem(VIBE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const handleStartWithPermission = async () => {
    unlockSharedVoiceAudioContext();
    if (micPermission === 'prompt') {
      setRequestingPerm(true);
      const res = await requestVoicePermissions({ releaseImmediately: true });
      onMicPermissionChange(res.status);
      setRequestingPerm(false);
      if (res.error) setVoiceError(res.error);
    }
    if (remoteAudioRef.current) {
      void applyPreferredAudioOutput(remoteAudioRef.current);
    }
    onStartSearch();
  };

  const partnerSubline = (() => {
    const parts: string[] = [];
    if (partner?.showUniversity && partner.university) parts.push(partner.university);
    if (partner?.showUniversity && partner.department) parts.push(partner.department);
    if (partner?.showInterests && sharedInterest) parts.push(`Shared: ${sharedInterest}`);
    return parts.length > 0 ? parts.join(' · ') : 'Anonymous student';
  })();

  const voiceWaiting = presence.voiceWaiting || 0;
  const connLabel =
    connState === 'connected'
      ? `Live voice · ${formatDuration(callSeconds)}`
      : connState === 'reconnecting'
        ? 'Reconnecting audio…'
        : connState === 'failed'
          ? 'Audio connection lost'
          : 'Connecting live voice…';

  return (
    <div className={isHidden ? 'hidden' : 'space-y-5'}>
      {/* Screen-reader-only audio element (avoids mobile Safari/WebView display:none autoplay suppression) */}
      <audio ref={remoteAudioRef} autoPlay playsInline preload="auto" className="sr-only" />

      {/* Header + Live Presence Counters */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white tracking-tight">
            Voice Chat
          </h1>
          <p className="text-sm text-[#a8b2ca] mt-1">
            Talk live 1-on-1 anonymously with direct peer-to-peer audio and play games together.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#c6d0e8] shrink-0">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] border border-white/10 tabular-nums">
            {wsConnected ? (
              <>
                <Users className="w-3.5 h-3.5 text-[#6ee7c2]" />
                <span className="font-bold text-white">{presence.onlineCount}</span>
                <span className="text-[#a8b2ca]">online</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-[#ff8eb2]" />
                <span className="font-bold text-[#ff9fbd]">Offline</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] border border-white/10 tabular-nums">
            <Clock className="w-3.5 h-3.5 text-[#b7a7ff]" />
            <span className="font-bold text-white">{wsConnected ? voiceWaiting : 0}</span>
            <span className="text-[#a8b2ca]">in queue</span>
          </div>
        </div>
      </div>

      {!wsConnected && (
        <div className="ct-pop-in px-4 py-2.5 rounded-2xl bg-[#ff8eb2]/12 border border-[#ff8eb2]/35 text-xs text-[#ffc4d6] flex items-center gap-2">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>You are offline — waiting for internet connection…</span>
        </div>
      )}

      {(actionError || voiceError) && (
        <div className="ct-pop-in px-4 py-2.5 rounded-2xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-xs text-[#ffc4d6] flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{actionError || voiceError}</span>
          </span>
          {micPermission !== 'granted' && (
            <button
              type="button"
              onClick={() => void handleEnablePermissions()}
              disabled={requestingPerm}
              className="px-3 py-1.5 rounded-lg bg-[#ff8eb2]/25 border border-[#ff8eb2]/45 text-white font-bold hover:bg-[#ff8eb2]/40 transition-colors cursor-pointer"
            >
              {requestingPerm ? 'Checking…' : 'Enable Mic'}
            </button>
          )}
        </div>
      )}

      {otherModeNotice && (
        <div className="ct-pop-in px-4 py-3 rounded-2xl bg-[#9278ff]/12 border border-[#9278ff]/35 text-xs text-[#e3dcff] flex flex-wrap items-center justify-between gap-2">
          <span>{otherModeNotice}</span>
          {onJumpToOtherMode && (
            <button
              onClick={onJumpToOtherMode}
              className="px-3 py-1.5 rounded-lg bg-[#9278ff]/25 border border-[#9278ff]/45 text-white font-bold hover:bg-[#9278ff]/40 transition-colors cursor-pointer"
            >
              Return to active chat
            </button>
          )}
        </div>
      )}

      {/* Main Voice Stage */}
      <div className="relative ct-card rounded-3xl overflow-hidden min-h-[500px] flex flex-col">
        {matchPop && (
          <div role="status" aria-live="polite" className="ct-popup-fade pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-2xl ct-glass-panel shadow-2xl border border-[#6ee7c2]/50 flex items-center gap-2 text-xs font-extrabold text-[#9ef3d5] whitespace-nowrap max-w-[calc(100%-2rem)]">
            <PhoneCall className="w-4 h-4 text-[#6ee7c2]" />
            <span>Voice connected with {matchPop}!</span>
          </div>
        )}

        {/* Idle State */}
        {!isSearching && !partner && (
          <div className={`ct-stage-swap flex-1 flex flex-col items-center justify-center p-8 sm:p-12 text-center ${vibe.stageClass}`}>
            <div className="relative mb-6">
              <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-[#9278ff]/30 via-[#54b8ff]/22 to-[#6ee7c2]/22 border border-white/15 flex items-center justify-center text-[#d5caff] shadow-xl">
                <Mic className="w-9 h-9" />
              </div>
            </div>
            <h2 className="font-display font-extrabold text-xl sm:text-2xl text-white mb-2">
              Ready for a live voice chat?
            </h2>
            <p className="text-sm text-[#a8b2ca] max-w-md leading-relaxed mb-3">
              Connect anonymously with another verified Bangladesh university student using direct browser-to-browser audio — zero recording, mute or skip anytime, and play live games while talking.
            </p>
            <p className="text-xs text-[#9ef3d5] mb-6 tabular-nums">
              {voiceWaiting > 0
                ? `${voiceWaiting} student${voiceWaiting === 1 ? '' : 's'} waiting for Voice Chat`
                : 'No Google API calls — direct peer-to-peer live voice.'}
            </p>

            {endedNotice && (
              <div className="ct-pop-in mb-5 px-4 py-2 rounded-xl bg-white/[0.06] border border-white/12 text-xs text-[#c6d0e8]">
                {endedNotice}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3">
              {micPermission !== 'granted' && micPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() => void handleEnablePermissions()}
                  disabled={requestingPerm}
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl text-sm font-bold text-[#e6eaff] bg-white/[0.07] border border-white/15 hover:bg-white/14 transition-colors cursor-pointer"
                >
                  {requestingPerm ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4 text-[#6ee7c2]" />}
                  <span>Allow Mic & Sound</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleStartWithPermission()}
                disabled={!wsConnected || requestingPerm}
                className="ct-btn-primary inline-flex items-center gap-2 px-7 py-3.5 rounded-2xl text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {wsConnected ? <PhoneCall className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
                <span>{wsConnected ? 'Start Voice Match' : 'Offline — reconnect first'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Searching State */}
        {isSearching && !partner && (
          <div className={`ct-stage-swap flex-1 flex flex-col items-center justify-center p-8 sm:p-12 text-center ${vibe.stageClass}`}>
            <div className="relative flex items-center justify-center mb-6">
              <span aria-hidden="true" className="ct-pulse-ring absolute w-28 h-28 rounded-full border border-[#6ee7c2]/45" />
              <div className="relative w-18 h-18 rounded-full bg-[#6ee7c2]/18 border border-[#6ee7c2]/50 flex items-center justify-center">
                <Mic className="w-8 h-8 text-[#9ef3d5] animate-pulse" />
              </div>
            </div>
            <h2 className="font-display font-extrabold text-xl text-white mb-2">
              Finding someone to talk with…
            </h2>
            <p className="text-sm text-[#a8b2ca] max-w-sm mb-3 leading-relaxed">
              Waiting for another verified student to join Voice Chat. Keep your mic ready.
            </p>
            <div className="text-xs text-[#9ef3d5] tabular-nums mb-6">
              {voiceWaiting} waiting in voice · {presence.onlineCount} online right now
            </div>
            <button
              type="button"
              onClick={onCancelSearch}
              className="px-5 py-2.5 rounded-xl text-xs font-bold text-[#e6eaff] bg-white/[0.06] border border-white/15 hover:bg-white/12 transition-colors cursor-pointer"
            >
              Stop searching
            </button>
          </div>
        )}

        {/* Matched Live Voice Call + Interactive Games */}
        {partner && (
          <div className="ct-stage-swap flex-1 flex flex-col min-h-0">
            {/* Call Header */}
            <div className="px-4 sm:px-5 py-3.5 bg-white/[0.045] border-b border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#6ee7c2] to-[#54b8ff] flex items-center justify-center text-[#090f1f] font-extrabold text-sm shrink-0 shadow-md">
                  {partner.nickname.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">{partner.nickname}</div>
                  <div className="text-[11px] text-[#a8b2ca] truncate">{partnerSubline}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {alreadyFriend ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#9ef3d5] bg-[#6ee7c2]/15 border border-[#6ee7c2]/30">
                    <Check className="w-3.5 h-3.5" />
                    <span>Friends</span>
                  </span>
                ) : friendRequestSent ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#c8baff] bg-[#9278ff]/15 border border-[#9278ff]/30">
                    Sent
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={onAddFriend}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-white bg-[#9278ff]/25 border border-[#9278ff]/40 hover:bg-[#9278ff]/40 transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Friend</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onBlockPartner}
                  title="Block this user"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#ff8eb2] bg-[#ff8eb2]/10 border border-[#ff8eb2]/25 hover:bg-[#ff8eb2]/20 transition-colors cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Block</span>
                </button>
              </div>
            </div>

            {/* Live Voice Arena + Games Feed */}
            <div className={`relative flex-1 overflow-y-auto ct-scroll p-4 sm:p-5 space-y-4 min-h-[280px] transition-colors duration-300 ${vibe.stageClass}`}>
              <FloatingReactionsOverlay bursts={bursts} />

              {/* Live Voice Speakers Card */}
              <div className="rounded-3xl bg-[#0a1226]/78 border border-white/12 p-5 sm:p-6 shadow-xl space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-2 font-bold tabular-nums ${
                      connState === 'connected'
                        ? 'text-[#6ee7c2]'
                        : connState === 'failed'
                          ? 'text-[#ff8eb2]'
                          : 'text-[#ffd27a]'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        connState === 'connected'
                          ? 'bg-[#6ee7c2]'
                          : connState === 'failed'
                            ? 'bg-[#ff8eb2]'
                            : 'bg-[#ffd27a] animate-pulse'
                      }`}
                    />
                    <span>{connLabel}</span>
                  </span>

                  {autoplayBlocked && (
                    <button
                      type="button"
                      onClick={() => void handleManualAudioUnlock()}
                      className="px-3 py-1 rounded-lg bg-[#6ee7c2]/20 border border-[#6ee7c2]/45 text-[#9ef3d5] font-bold cursor-pointer"
                    >
                      Tap to turn on sound
                    </button>
                  )}
                </div>

                {/* Two Live Speaker Avatars */}
                <div className="grid grid-cols-2 gap-4 sm:gap-6 items-center py-2">
                  {/* You */}
                  <div className="flex flex-col items-center gap-2.5">
                    <div className="relative">
                      <span
                        aria-hidden="true"
                        style={{
                          transform: `scale(${1 + localLevel * 0.28})`,
                          opacity: !isMuted && localLevel > 0.08 ? 0.65 : 0,
                        }}
                        className="pointer-events-none absolute -inset-2 rounded-full bg-[#9278ff]/40 transition-transform duration-100"
                      />
                      <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#9278ff] to-[#627eff] border-2 border-white/25 flex items-center justify-center text-white font-display font-extrabold text-xl shadow-lg">
                        You
                        {isMuted && (
                          <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#ff5f8d] border-2 border-[#0a1226] flex items-center justify-center text-white">
                            <MicOff className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                    </div>
                    <VoiceLevelBars
                      level={localLevel}
                      active={!isMuted && localLevel > 0.05}
                      colorClass="bg-[#b7a7ff]"
                    />
                    <div className="text-xs font-bold text-[#dce4f7]">
                      {isMuted ? 'Mic muted' : 'Speaking live'}
                    </div>
                  </div>

                  {/* Partner */}
                  <div className="flex flex-col items-center gap-2.5">
                    <div className="relative">
                      <span
                        aria-hidden="true"
                        style={{
                          transform: `scale(${1 + remoteLevel * 0.28})`,
                          opacity: !isSpeakerMuted && !partnerMuted && remoteLevel > 0.08 ? 0.65 : 0,
                        }}
                        className="pointer-events-none absolute -inset-2 rounded-full bg-[#6ee7c2]/40 transition-transform duration-100"
                      />
                      <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#6ee7c2] to-[#54b8ff] border-2 border-white/25 flex items-center justify-center text-[#090f1f] font-display font-extrabold text-2xl shadow-lg">
                        {partner.nickname.slice(0, 1).toUpperCase()}
                        {partnerMuted && (
                          <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#ff5f8d] border-2 border-[#0a1226] flex items-center justify-center text-white">
                            <MicOff className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                    </div>
                    <VoiceLevelBars
                      level={remoteLevel}
                      active={!isSpeakerMuted && !partnerMuted && remoteLevel > 0.05}
                      colorClass="bg-[#6ee7c2]"
                    />
                    <div className="text-xs font-bold text-[#dce4f7] truncate max-w-full">
                      {partnerMuted ? `${partner.nickname} muted` : partner.nickname}
                    </div>
                  </div>
                </div>

                {/* Primary Voice Action Controls */}
                <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      unlockSharedVoiceAudioContext();
                      relayBridgeRef.current?.unlockAudio();
                      onToggleMute();
                    }}
                    aria-pressed={isMuted}
                    aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                    className={`min-h-[48px] px-4 sm:px-5 rounded-2xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 border transition-all cursor-pointer ${
                      isMuted
                        ? 'bg-[#ff8eb2]/20 border-[#ff8eb2]/55 text-[#ffc4d6]'
                        : 'bg-[#9278ff]/25 border-[#9278ff]/55 text-white hover:bg-[#9278ff]/35'
                    }`}
                  >
                    {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    <span>{isMuted ? 'Unmute' : 'Mute'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      unlockSharedVoiceAudioContext();
                      relayBridgeRef.current?.unlockAudio();
                      onToggleSpeakerMute();
                    }}
                    aria-pressed={isSpeakerMuted}
                    aria-label={isSpeakerMuted ? 'Unmute sound' : 'Mute sound'}
                    className={`min-h-[48px] px-4 sm:px-5 rounded-2xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 border transition-all cursor-pointer ${
                      isSpeakerMuted
                        ? 'bg-[#ffd27a]/20 border-[#ffd27a]/55 text-[#ffe1a6]'
                        : 'bg-white/[0.08] border-white/15 text-white hover:bg-white/14'
                    }`}
                  >
                    {isSpeakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    <span>{isSpeakerMuted ? 'Sound Off' : 'Sound On'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onStartSearch}
                    title="Skip to next student"
                    className="min-h-[48px] px-4 sm:px-5 rounded-2xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 bg-white/[0.1] border border-white/18 text-white hover:bg-white/[0.18] transition-all cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4" />
                    <span>Skip</span>
                  </button>

                  <button
                    type="button"
                    onClick={onLeaveCall}
                    aria-label="End voice call"
                    className="min-h-[48px] px-4 sm:px-5 rounded-2xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 bg-[#ff4d7e]/20 border border-[#ff4d7e]/50 text-[#ffc4d6] hover:bg-[#ff4d7e]/35 transition-all cursor-pointer"
                  >
                    <PhoneOff className="w-4 h-4" />
                    <span>End</span>
                  </button>
                </div>
              </div>

              {/* Active Games & Custom Prompts Area (while talking!) */}
              {activityMessages.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/12 bg-white/[0.02] px-4 py-5 text-center text-xs text-[#a8b2ca]">
                  <Sparkles className="w-4 h-4 text-[#b7a7ff] inline mr-1.5" />
                  Use <b className="text-white">Games &amp; Fun</b> below to play Tic-Tac-Toe, RPS Duel, or drop your own Truth, Dare &amp; Trivia while you talk.
                </div>
              ) : (
                <div className="space-y-3">
                  {activityMessages.map((m) => {
                    const mine = m.senderUid === myUid;
                    const activity = parsed.byMessageId.get(m.id);
                    if (!activity) return null;
                    return (
                      <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <ChatActivityMessageCard
                          activity={activity}
                          myUid={myUid}
                          partnerUid={partner.uid}
                          senderLabel={mine ? 'You' : partner.nickname}
                          parsed={parsed}
                          onSendActivity={onSendActivity}
                          disabled={!wsConnected}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {slangWarning && (
              <div className="ct-pop-in px-4 py-2 bg-[#ff8eb2]/12 border-t border-[#ff8eb2]/30 flex items-center gap-2 text-xs text-[#ffc4d6] shrink-0">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{slangWarning}</span>
              </div>
            )}

            {/* Shared Games, Custom Prompts, Reactions & Vibe Toolbar */}
            <ChatFunToolbar
              myUid={myUid}
              partnerUid={partner.uid}
              vibeId={vibeId}
              onChangeVibe={handleChangeVibe}
              onSendActivity={onSendActivity}
              onTriggerLocalBurst={triggerBurst}
              allowGames
              allowPolls={false}
              disabled={!wsConnected}
            />
          </div>
        )}
      </div>
    </div>
  );
};

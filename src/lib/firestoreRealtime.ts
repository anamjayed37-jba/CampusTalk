import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  db,
  isFirestoreQuotaError,
  isFirestoreQuotaPaused,
  tripFirestoreQuotaPause,
} from './firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { getApiUrl, getPresenceWsUrl } from './endpoints';
import { checkSlang } from '../shared/slangFilter';
import type { LivePresence, PublicProfile, StrangerMessage, StrangerPartner, VoiceSignal } from '../types';

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

export type RealtimeMode = 'global' | 'voice' | 'interest';

export interface QueueDocData {
  uid: string;
  nickname: string;
  university: string;
  universityKey: string;
  department: string;
  interests: string[];
  showUniversityInGlobal: boolean;
  showInterestsInGlobal: boolean;
  mode: RealtimeMode;
  queueInterest: string;
  blockedUids: string[];
  lastPartnerUid: string;
  status: 'waiting' | 'matched';
  matchedRoomId: string;
  partnerUid: string;
  sharedInterest: string;
  updatedAt?: Timestamp | null;
}

export interface LiveRoomDoc {
  participants: string[];
  mode: RealtimeMode;
  sharedInterest: string;
  status: 'active' | 'ended';
  endedBy: string;
  endedReason: string;
  userAUid: string;
  userANick: string;
  userAUni: string;
  userADept: string;
  userAInterests: string[];
  userAShowUni: boolean;
  userAShowInt: boolean;
  userBUid: string;
  userBNick: string;
  userBUni: string;
  userBDept: string;
  userBInterests: string[];
  userBShowUni: boolean;
  userBShowInt: boolean;
  typingUid: string;
  typingUntil: number;
}

const PRESENCE_STALE_MS = 210_000;
const FIRESTORE_ONLY_STALE_MS = 16_000;
const FIRESTORE_ONLY_HEARTBEAT_MS = 10_000;
const WS_CONNECT_GRACE_MS = 3_000;
const BACKGROUND_CHAT_STALE_MS = 5 * 60 * 1000;
const QUEUE_STALE_MS = 210_000;
const HEARTBEAT_MS = 90_000;
const SWEEP_INTERVAL_MS = 1_500;
const REST_POLL_MS = 90_000;
const SDK_STALE_MS = 200_000;
const PARTNER_GRACE_MS = 10_000;
const PARTNER_CHECK_GAP_MS = 20_000;
// Records left behind by closed apps; far older than any live heartbeat
const ABANDONED_MS = 30 * 60_000;
const MIN_MANUAL_WRITE_GAP_MS = 15_000;
const MATCH_POLL_FAST_MS = 4_500;
const MATCH_POLL_BACKOFF_MS = 8_000;
const TYPING_THROTTLE_MS = 2_500;
const TAB_SYNC_CHANNEL = 'campustalk_tab_sync_v1';

// Prevents an unmounting client's async deleteDoc() from deleting a newly mounted client's livePresence doc
const latestClientSeqByUid = new Map<string, number>();

interface TabSyncMessage {
  type: 'tab:claim' | 'room:ended' | 'session:reset';
  uid: string;
  tabId: string;
  roomId?: string;
  ts: number;
}

function toMs(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && 'seconds' in (val as Record<string, unknown>)) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  return 0;
}

function interestsOverlap(a: string[], b: string[]): string {
  const setB = new Set(b.map((x) => x.toLowerCase()));
  for (const item of a) {
    if (setB.has(item.toLowerCase())) return item;
  }
  return '';
}

function canPairDocs(me: QueueDocData, other: QueueDocData): { ok: boolean; shared: string } {
  if (me.uid === other.uid) return { ok: false, shared: '' };
  if (other.status !== 'waiting' || me.status !== 'waiting') return { ok: false, shared: '' };
  if (me.mode !== other.mode) return { ok: false, shared: '' };
  if (me.blockedUids.includes(other.uid) || other.blockedUids.includes(me.uid)) {
    return { ok: false, shared: '' };
  }

  const shared = interestsOverlap(me.interests, other.interests);
  if (me.mode === 'global' || me.mode === 'voice') {
    const canShow =
      me.showInterestsInGlobal && other.showInterestsInGlobal ? shared : '';
    return { ok: true, shared: canShow };
  }

  // Interest Chat: match across ALL universities strictly on shared saved profile interests
  if (me.interests.length === 0 || other.interests.length === 0 || !shared) {
    return { ok: false, shared: '' };
  }
  return { ok: true, shared };
}

function extractPartnerFromRoom(room: LiveRoomDoc, myUid: string): StrangerPartner {
  const isA = room.userAUid === myUid;
  const showUni = isA ? room.userBShowUni : room.userAShowUni;
  const showInt = isA ? room.userBShowInt : room.userAShowInt;
  return {
    uid: isA ? room.userBUid : room.userAUid,
    nickname: isA ? room.userBNick : room.userANick,
    university: showUni ? (isA ? room.userBUni : room.userAUni) : '',
    department: showUni ? (isA ? room.userBDept : room.userADept) : '',
    interests: showInt ? (isA ? room.userBInterests : room.userAInterests) : [],
    showUniversity: showUni,
    showInterests: showInt,
  };
}

export interface FirestoreRealtimeCallbacks {
  onConnectionState?: (connected: boolean, error?: string) => void;
  onPresence: (presence: LivePresence) => void;
  onOnlineFriends: (uids: Set<string>) => void;
  onQueueJoined: (mode: RealtimeMode) => void;
  onQueueLeft: () => void;
  onMatchFound: (roomId: string, mode: RealtimeMode, partner: StrangerPartner, sharedInterest: string) => void;
  onMatchEnded: (reason: 'left' | 'disconnected' | 'self_offline') => void;
  onMessage: (msg: StrangerMessage) => void;
  onSignal?: (roomId: string, signal: VoiceSignal) => void;
  onTyping: (isTyping: boolean) => void;
  onSlangBlocked: (reason: string) => void;
  onSessionCleared?: () => void;
  onForumCounts?: (counts: Record<string, number>) => void;
}

export class FirestoreRealtimeClient {
  private profile: PublicProfile;
  private friendUids: Set<string>;
  private blockedUids: Set<string>;
  private cb: FirestoreRealtimeCallbacks;

  private active = false;
  private isOffline = false;
  private isBackground = false;
  private closeBeaconSent = false;
  private lastManualWriteAt = 0;
  private clientSeq = 0;
  private tabId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  private tabChannel: BroadcastChannel | null = null;
  private queueEpoch = 0;
  private roomEpoch = 0;
  private consecutiveWriteFailures = 0;
  private heartbeatTimer: number | null = null;
  private sweepTimer: number | null = null;
  private matchPollTimer: number | null = null;
  private restPollTimer: number | null = null;
  private presenceWs: WebSocket | null = null;
  private presenceWsConnected = false;
  private hasWsPresenceSnapshot = false;
  private presenceWsPingTimer: number | null = null;
  private presenceWsRetryTimer: number | null = null;
  private presenceWsRetries = 0;
  private httpBeatTimer: number | null = null;
  private httpBeatStartDelayTimer: number | null = null;
  private httpBeatUnavailable = false;
  private hasHttpPresenceSnapshot = false;
  private liveHttpOnlineUids = new Set<string>();
  private lastFirestoreHeartbeatAt = 0;
  private liveWsOnlineUids = new Set<string>();
  private liveWsOfflines = new Map<string, number>();
  private activeForumRoom: string | null = null;
  private watchedForumRooms: string[] = [];
  private forumCounts: Record<string, number> = {};
  private partnerOfflineTimer: number | null = null;
  private sdkSnapshotReceived = false;
  private lastSdkSnapshotAt = 0;
  private serverClockOffsetMs = 0;
  private hasPresenceBaseline = false;
  private latestPresenceEntries: Array<{
    uid: string;
    status?: string;
    queueMode?: string;
    isBackground?: boolean;
    lastMs: number;
  }> = [];
  private unsubPresence: (() => void) | null = null;
  private unsubMyQueue: (() => void) | null = null;
  private unsubRoom: (() => void) | null = null;
  private unsubRoomMsgs: (() => void) | null = null;
  private unsubRoomSignals: (() => void) | null = null;

  private currentQueueMode: RealtimeMode | null = null;
  private currentQueueInterest = '';
  private currentRoomId: string | null = null;
  private currentPartnerUid = '';
  private roomJoinedAt = 0;
  private partnerCheckedAt = 0;
  private clockCalibrated = false;
  // Room whose voice link is up right now; presence or database trouble must not end it
  private mediaRoomId: string | null = null;
  private lastPartnerUid = '';
  private lastMsgSentAt = 0;
  private lastTypingSentAt = 0;
  private lastTypingState = false;
  private lastPresenceMetaSig = '';
  private lastSentMutePayload: string | null = null;
  private matchPollCount = 0;
  private matchPollTimeout: number | null = null;
  private isPairing = false;
  private seenMsgIds = new Set<string>();
  private seenSignalIds = new Set<string>();
  private sentSignalIds = new Set<string>();

  constructor(
    profile: PublicProfile,
    friendUids: Set<string>,
    blockedUids: Set<string>,
    cb: FirestoreRealtimeCallbacks
  ) {
    this.profile = profile;
    this.friendUids = friendUids;
    this.blockedUids = blockedUids;
    this.cb = cb;
  }

  private postTabSync(type: TabSyncMessage['type'], roomId?: string) {
    try {
      this.tabChannel?.postMessage({
        type,
        uid: this.profile.uid,
        tabId: this.tabId,
        roomId,
        ts: Date.now(),
      } satisfies TabSyncMessage);
    } catch {
      // ignore BroadcastChannel errors on restricted WebViews
    }
  }

  private estimatedServerNow(): number {
    return Date.now() + this.serverClockOffsetMs;
  }

  private calibrateServerClock(serverMs: number) {
    if (!serverMs) return;
    this.clockCalibrated = true;
    const nextOffset = serverMs - Date.now();
    if (Math.abs(nextOffset - this.serverClockOffsetMs) > 3_000) {
      this.serverClockOffsetMs = nextOffset;
    }
  }

  private markOnline() {
    this.consecutiveWriteFailures = 0;
    if (this.isOffline) {
      this.isOffline = false;
    }
    this.cb.onConnectionState?.(true);
  }

  setMediaConnected(roomId: string | null) {
    this.mediaRoomId = roomId;
  }

  watchForumRooms(roomKeys: string[]) {
    this.watchedForumRooms = roomKeys.slice(0, 10);
    if (this.presenceWsConnected && this.watchedForumRooms.length > 0) {
      this.sendPresenceWsJson({ type: 'forum:watch', rooms: this.watchedForumRooms });
    }
  }

  enterForumRoom(roomKey: string | null) {
    const clean = roomKey ? roomKey.trim() : null;
    if (this.activeForumRoom === clean) return;
    this.activeForumRoom = clean;
    if (!this.presenceWsConnected) return;
    if (clean && !this.isBackground) {
      this.sendPresenceWsJson({ type: 'forum:enter', room: clean });
    } else {
      this.sendPresenceWsJson({ type: 'forum:leave' });
    }
  }

  private isCallAudioLive(): boolean {
    return Boolean(this.currentRoomId) && this.mediaRoomId === this.currentRoomId;
  }

  private goOffline() {
    if (this.isOffline) return;
    // Failed database writes alone must not cut a call whose audio is still flowing
    if (this.isCallAudioLive() && (typeof navigator === 'undefined' || navigator.onLine !== false)) return;
    this.isOffline = true;
    this.latestPresenceEntries = [];
    this.hasPresenceBaseline = false;
    this.cb.onConnectionState?.(
      false,
      'You are offline. Reconnecting automatically when internet returns…'
    );
    this.cb.onPresence({
      onlineCount: 0,
      waitingCount: 0,
      globalWaiting: 0,
      voiceWaiting: 0,
      interestWaiting: 0,
    });
    this.cb.onOnlineFriends(new Set());

    if (this.currentQueueMode) {
      this.stopQueueWatch();
      this.cb.onQueueLeft();
    }
    if (this.currentRoomId) {
      this.stopRoomWatch();
      this.currentRoomId = null;
      this.currentPartnerUid = '';
      this.cb.onMatchEnded('self_offline');
    }
  }

  private evaluatePresence() {
    if (!this.active) return;
    if (this.isOffline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      this.goOffline();
      return;
    }

    const now = this.estimatedServerNow();
    let online = 0;
    let globalWaiting = 0;
    let voiceWaiting = 0;
    let interestWaiting = 0;
    const onlineFriends = new Set<string>();
    const liveUids = new Set<string>();

    const hasServerLive =
      (this.presenceWsConnected && this.hasWsPresenceSnapshot) || this.hasHttpPresenceSnapshot;
    const serverLiveUids =
      this.presenceWsConnected && this.hasWsPresenceSnapshot
        ? this.liveWsOnlineUids
        : this.liveHttpOnlineUids;

    for (const data of this.latestPresenceEntries) {
      const uid = data.uid;
      if (!uid || liveUids.has(uid)) continue;
      const isSelf = uid === this.profile.uid;
      if (!isSelf) {
        const offlineAt = this.liveWsOfflines.get(uid);
        if (offlineAt) {
          // Skip immediately if the user's tab closed or mobile app was killed,
          // unless Firestore received a strictly newer heartbeat after that disconnect.
          if (!data.lastMs || data.lastMs <= offlineAt + 2_000) {
            continue;
          }
          this.liveWsOfflines.delete(uid);
        }
        const serverAlive = hasServerLive && serverLiveUids.has(uid);
        if (!serverAlive) {
          if (hasServerLive) {
            // Live server presence (WS or HTTP fallback) is authoritative:
            // only keep brand-new Firestore entries for 3s while their heartbeat connects.
            if (!data.lastMs || now - data.lastMs > WS_CONNECT_GRACE_MS) continue;
          } else {
            const isBgChat = Boolean(data.isBackground && data.status === 'chatting');
            const staleLimit = isBgChat ? BACKGROUND_CHAT_STALE_MS : FIRESTORE_ONLY_STALE_MS;
            if (data.lastMs > 0 && now - data.lastMs > staleLimit) continue;
          }
        }
      }
      liveUids.add(uid);
      online += 1;
      if (this.friendUids.has(uid)) {
        onlineFriends.add(uid);
      }
      // Strictly count actively heartbeating foreground searchers as waiting (never background/stale ghosts)
      const waitingLimit = hasServerLive ? PRESENCE_STALE_MS : FIRESTORE_ONLY_STALE_MS;
      const isFreshWaiting =
        data.status === 'waiting' &&
        !data.isBackground &&
        (data.lastMs === 0 || now - data.lastMs <= waitingLimit);
      if (isFreshWaiting) {
        if (data.queueMode === 'global') globalWaiting += 1;
        else if (data.queueMode === 'voice') voiceWaiting += 1;
        else if (data.queueMode === 'interest') interestWaiting += 1;
      }
    }

    // Count live server-connected users instantly even before their first Firestore snapshot arrives
    if (hasServerLive) {
      for (const uid of serverLiveUids) {
        if (!uid || liveUids.has(uid)) continue;
        liveUids.add(uid);
        online += 1;
        if (this.friendUids.has(uid)) {
          onlineFriends.add(uid);
        }
      }
    }

    // Ensure self is counted while verified online even before first resolved server write
    if (!liveUids.has(this.profile.uid)) {
      online += 1;
    }

    this.cb.onPresence({
      onlineCount: online,
      waitingCount: globalWaiting + voiceWaiting + interestWaiting,
      globalWaiting,
      voiceWaiting,
      interestWaiting,
    });
    this.cb.onOnlineFriends(onlineFriends);

    // Auto-exit active 1-on-1 chat immediately if partner's device truly went offline or closed the tab.
    // Minimized mobile tabs in an active chat stay connected while WebSocket or heartbeat stays alive.
    if (
      this.currentRoomId &&
      this.currentPartnerUid &&
      this.hasPresenceBaseline &&
      !this.isCallAudioLive() &&
      Date.now() - this.roomJoinedAt > PARTNER_GRACE_MS
    ) {
      const wsPartnerAlive = this.presenceWsConnected && this.liveWsOnlineUids.has(this.currentPartnerUid);
      if (!wsPartnerAlive) {
        const partnerEntry = this.latestPresenceEntries.find((e) => e.uid === this.currentPartnerUid);
        const partnerBgChat = Boolean(partnerEntry?.isBackground && partnerEntry?.status === 'chatting');
        const partnerLimit = partnerBgChat ? BACKGROUND_CHAT_STALE_MS : PRESENCE_STALE_MS;
        const partnerStale =
          !partnerEntry ||
          (partnerEntry.lastMs > 0 && now - partnerEntry.lastMs > partnerLimit);
        // The presence list holds only a limited sample of users, so a partner missing from it
        // may still be in the call. Confirm with the partner's own document before ending it.
        if (partnerStale && Date.now() - this.partnerCheckedAt >= PARTNER_CHECK_GAP_MS) {
          this.partnerCheckedAt = Date.now();
          void this.confirmPartnerGone(this.currentRoomId, this.currentPartnerUid);
        }
      }
    }
  }

  private async confirmPartnerGone(roomId: string, partnerUid: string) {
    if (isFirestoreQuotaPaused()) return;
    try {
      const snap = await getDocFromServer(doc(db, 'livePresence', partnerUid));
      if (!this.active || this.currentRoomId !== roomId || this.currentPartnerUid !== partnerUid) return;
      if (this.isCallAudioLive()) return;
      if (snap.exists()) {
        const data = snap.data() as { status?: string; isBackground?: boolean; lastSeenAt?: unknown };
        const lastMs = toMs(data.lastSeenAt);
        const staleAfter =
          data.isBackground && data.status === 'chatting' ? BACKGROUND_CHAT_STALE_MS : PRESENCE_STALE_MS;
        if (!lastMs || this.estimatedServerNow() - lastMs <= staleAfter) return;
      }
      void this.leaveRoom('disconnected', true);
    } catch (err) {
      // A failed read is not proof that the partner left
      if (isFirestoreQuotaError(err)) tripFirestoreQuotaPause();
    }
  }

  private clearPartnerOfflineTimer() {
    if (this.partnerOfflineTimer !== null) {
      window.clearTimeout(this.partnerOfflineTimer);
      this.partnerOfflineTimer = null;
    }
  }

  private sendPresenceWsJson(payload: Record<string, unknown>) {
    if (!this.presenceWs || this.presenceWs.readyState !== WebSocket.OPEN) return;
    try {
      this.presenceWs.send(JSON.stringify(payload));
    } catch {
      // ignore closed socket
    }
  }

  private startPresenceWsPing() {
    this.stopPresenceWsPing();
    this.sendPresenceWsJson({ type: 'ping' });
    this.presenceWsPingTimer = window.setInterval(() => {
      if (!this.active || !this.presenceWsConnected) {
        this.stopPresenceWsPing();
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      this.sendPresenceWsJson({ type: 'ping' });
    }, 1_000);
  }

  private stopPresenceWsPing() {
    if (this.presenceWsPingTimer !== null) {
      window.clearInterval(this.presenceWsPingTimer);
      this.presenceWsPingTimer = null;
    }
  }

  private sendHttpPresenceBeat(bye = false) {
    if (typeof window === 'undefined') return;
    if (!bye && (!this.active || (typeof navigator !== 'undefined' && navigator.onLine === false))) {
      return;
    }
    const url = getApiUrl('/api/presence/beat');
    try {
      const promise = fetch(url, {
        method: 'POST',
        keepalive: bye,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: this.profile.uid, bye }),
      });
      if (bye) {
        void promise.catch(() => {});
        return;
      }
      void promise
        .then((res) => {
          if (res.status === 404 || res.status === 405) {
            this.httpBeatUnavailable = true;
            this.stopHttpPresenceBeat();
            return null;
          }
          const ct = res.headers.get('content-type') || '';
          if (!res.ok || !ct.includes('application/json')) {
            if (!this.hasHttpPresenceSnapshot && !ct.includes('application/json')) {
              this.httpBeatUnavailable = true;
              this.stopHttpPresenceBeat();
            }
            return null;
          }
          return res.json();
        })
        .then((data: { onlineUids?: string[]; serverNow?: number } | null) => {
          if (!data || !this.active || this.presenceWsConnected) return;
          if (typeof data.serverNow === 'number' && data.serverNow > 0) {
            this.calibrateServerClock(data.serverNow);
          }
          if (Array.isArray(data.onlineUids)) {
            this.liveHttpOnlineUids = new Set(data.onlineUids);
            this.hasHttpPresenceSnapshot = true;
            this.evaluatePresence();
          }
        })
        .catch(() => {});
    } catch {
      // ignore offline/unload fetch errors
    }
  }

  private startHttpPresenceBeat() {
    if (
      this.httpBeatUnavailable ||
      this.httpBeatTimer !== null ||
      !this.active ||
      this.presenceWsConnected
    ) {
      return;
    }
    this.sendHttpPresenceBeat(false);
    this.httpBeatTimer = window.setInterval(() => {
      if (!this.active || this.presenceWsConnected || this.httpBeatUnavailable) {
        this.stopHttpPresenceBeat();
        return;
      }
      this.sendHttpPresenceBeat(false);
    }, 1_500);
  }

  private stopHttpPresenceBeat() {
    if (this.httpBeatStartDelayTimer !== null) {
      window.clearTimeout(this.httpBeatStartDelayTimer);
      this.httpBeatStartDelayTimer = null;
    }
    if (this.httpBeatTimer !== null) {
      window.clearInterval(this.httpBeatTimer);
      this.httpBeatTimer = null;
    }
    this.hasHttpPresenceSnapshot = false;
    this.liveHttpOnlineUids.clear();
  }

  private sendPresenceBye() {
    this.stopPresenceWsPing();
    const hadHttp = this.hasHttpPresenceSnapshot || this.httpBeatTimer !== null;
    this.stopHttpPresenceBeat();
    this.sendPresenceWsJson({ type: 'bye' });
    if (hadHttp) this.sendHttpPresenceBeat(true);
    if (this.presenceWs) {
      try {
        this.presenceWs.close(1000, 'Bye');
      } catch {
        // ignore
      }
      this.presenceWs = null;
    }
    this.presenceWsConnected = false;
    this.hasWsPresenceSnapshot = false;
  }

  private disconnectPresenceWs() {
    this.clearPartnerOfflineTimer();
    this.stopPresenceWsPing();
    this.stopHttpPresenceBeat();
    if (this.presenceWsRetryTimer !== null) {
      window.clearTimeout(this.presenceWsRetryTimer);
      this.presenceWsRetryTimer = null;
    }
    this.presenceWsConnected = false;
    this.hasWsPresenceSnapshot = false;
    this.liveWsOnlineUids.clear();
    if (this.presenceWs) {
      const sock = this.presenceWs;
      this.presenceWs = null;
      try {
        sock.onopen = null;
        sock.onmessage = null;
        sock.onclose = null;
        sock.onerror = null;
        if (sock.readyState === WebSocket.OPEN) {
          sock.send(JSON.stringify({ type: 'bye' }));
        }
        sock.close(1000, 'Done');
      } catch {
        // ignore
      }
    }
  }

  private connectPresenceWs() {
    if (!this.active || typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (
      this.presenceWs &&
      (this.presenceWs.readyState === WebSocket.OPEN ||
        this.presenceWs.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    if (this.httpBeatStartDelayTimer === null && this.httpBeatTimer === null) {
      this.httpBeatStartDelayTimer = window.setTimeout(() => {
        this.httpBeatStartDelayTimer = null;
        if (this.active && !this.presenceWsConnected) {
          this.startHttpPresenceBeat();
        }
      }, 2_000);
    }

    const url = getPresenceWsUrl(this.profile.uid);
    let sock: WebSocket;
    try {
      sock = new WebSocket(url);
    } catch {
      this.startHttpPresenceBeat();
      return;
    }
    this.presenceWs = sock;

    sock.onopen = () => {
      if (!this.active || this.presenceWs !== sock) {
        sock.close();
        return;
      }
      this.presenceWsConnected = true;
      this.presenceWsRetries = 0;
      this.stopHttpPresenceBeat();
      this.startPresenceWsPing();
      this.sendPresenceWsJson({ type: 'bg', bg: this.isBackground });
      if (this.watchedForumRooms.length > 0) {
        this.sendPresenceWsJson({ type: 'forum:watch', rooms: this.watchedForumRooms });
      }
      if (this.activeForumRoom && !this.isBackground) {
        this.sendPresenceWsJson({ type: 'forum:enter', room: this.activeForumRoom });
      }
    };

    sock.onmessage = (ev) => {
      if (!this.active || this.presenceWs !== sock || typeof ev.data !== 'string') return;
      let msg: {
        type?: string;
        onlineUids?: string[];
        recentOfflines?: Array<[string, number]>;
        online?: string;
        offline?: string;
        events?: Array<{ online?: string; offline?: string; at?: number }>;
        at?: number;
        serverNow?: number;
        room?: string;
        count?: number;
        counts?: Record<string, number>;
      };
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (typeof msg.serverNow === 'number' && msg.serverNow > 0) {
        this.calibrateServerClock(msg.serverNow);
      }
      if (msg.type === 'hb') {
        this.sendPresenceWsJson({ type: 'hb:ack' });
        return;
      }
      if (msg.type === 'pong') {
        return;
      }
      if (msg.type === 'forum:counts' && msg.counts && typeof msg.counts === 'object') {
        this.forumCounts = { ...this.forumCounts, ...msg.counts };
        this.cb.onForumCounts?.({ ...this.forumCounts });
        return;
      }
      if (msg.type === 'forum:count' && typeof msg.room === 'string' && typeof msg.count === 'number') {
        this.forumCounts = { ...this.forumCounts, [msg.room]: Math.max(0, msg.count) };
        this.cb.onForumCounts?.({ ...this.forumCounts });
        return;
      }
      if (msg.type === 'presence:snapshot') {
        this.liveWsOnlineUids = new Set(Array.isArray(msg.onlineUids) ? msg.onlineUids : []);
        this.hasWsPresenceSnapshot = true;
        this.liveWsOfflines.clear();
        if (Array.isArray(msg.recentOfflines)) {
          for (const entry of msg.recentOfflines) {
            if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'number') {
              this.liveWsOfflines.set(entry[0], entry[1]);
            }
          }
        }
        this.evaluatePresence();
        return;
      }
      const applyDelta = (item: { online?: string; offline?: string; at?: number }) => {
        if (item.online) {
          this.liveWsOnlineUids.add(item.online);
          this.liveWsOfflines.delete(item.online);
          if (item.online === this.currentPartnerUid) {
            this.clearPartnerOfflineTimer();
          }
        } else if (item.offline) {
          this.liveWsOnlineUids.delete(item.offline);
          this.liveWsOfflines.set(
            item.offline,
            typeof item.at === 'number' ? item.at : this.estimatedServerNow()
          );
          if (this.currentRoomId && item.offline === this.currentPartnerUid) {
            const targetPartner = item.offline;
            const targetRoom = this.currentRoomId;
            this.clearPartnerOfflineTimer();
            this.partnerOfflineTimer = window.setTimeout(() => {
              this.partnerOfflineTimer = null;
              if (
                !this.active ||
                this.currentRoomId !== targetRoom ||
                this.currentPartnerUid !== targetPartner ||
                this.liveWsOnlineUids.has(targetPartner) ||
                this.isCallAudioLive()
              ) {
                return;
              }
              void this.leaveRoom('disconnected', true);
            }, 4_500);
          }
        }
      };
      if (msg.type === 'presence:delta') {
        applyDelta(msg);
        this.evaluatePresence();
      } else if (msg.type === 'presence:deltas' && Array.isArray(msg.events)) {
        for (const evItem of msg.events) applyDelta(evItem);
        this.evaluatePresence();
      }
    };

    sock.onclose = () => {
      if (this.presenceWs === sock) {
        this.presenceWs = null;
      }
      this.stopPresenceWsPing();
      this.presenceWsConnected = false;
      this.hasWsPresenceSnapshot = false;
      if (!this.active) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      this.startHttpPresenceBeat();
      if (this.presenceWsRetryTimer === null) {
        this.presenceWsRetries += 1;
        // Stop retrying missing /ws-presence endpoints on static hosts (e.g. Cloudflare Pages)
        // until the network reconnects or the tab regains focus.
        if (this.presenceWsRetries >= 3 && !this.hasWsPresenceSnapshot) {
          return;
        }
        const delay = Math.min(10_000, 1_000 * this.presenceWsRetries);
        this.presenceWsRetryTimer = window.setTimeout(() => {
          this.presenceWsRetryTimer = null;
          this.connectPresenceWs();
        }, delay);
      }
    };

    sock.onerror = () => {
      // handled cleanly by onclose
    };
  }

  private applyPresenceEntries(
    entries: Array<{
      uid?: string;
      status?: string;
      queueMode?: string;
      isBackground?: boolean;
      lastMs: number;
    }>
  ) {
    if (this.isOffline) return;
    const normalized = entries
      .filter((e) => Boolean(e.uid))
      .map((e) => ({
        uid: e.uid!,
        status: e.status,
        queueMode: e.queueMode,
        isBackground: Boolean(e.isBackground),
        lastMs: e.lastMs,
      }));

    // Calibrate client clock offset from our own freshly resolved server timestamp
    const selfEntry = normalized.find((e) => e.uid === this.profile.uid && e.lastMs > 0);
    if (selfEntry) {
      this.calibrateServerClock(selfEntry.lastMs);
    }

    this.latestPresenceEntries = normalized;
    this.hasPresenceBaseline = true;

    // Remove abandoned records so they stop filling the limited presence list.
    // Only once our clock is matched to the server, so a wrong device clock deletes nothing.
    if (this.clockCalibrated) {
      const cutoff = this.estimatedServerNow() - ABANDONED_MS;
      normalized
        .filter((e) => e.uid !== this.profile.uid && e.lastMs > 0 && e.lastMs < cutoff)
        .slice(0, 10)
        .forEach((e) => {
          void deleteDoc(doc(db, 'livePresence', e.uid)).catch(() => {});
        });
    }
    this.evaluatePresence();
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.sdkSnapshotReceived = false;
    const nextSeq = (latestClientSeqByUid.get(this.profile.uid) || 0) + 1;
    this.clientSeq = nextSeq;
    latestClientSeqByUid.set(this.profile.uid, nextSeq);

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.tabChannel = new BroadcastChannel(TAB_SYNC_CHANNEL);
        this.tabChannel.onmessage = (ev: MessageEvent<TabSyncMessage>) => {
          const msg = ev.data;
          if (!msg || msg.uid !== this.profile.uid || msg.tabId === this.tabId) return;
          if (msg.type === 'session:reset') {
            this.cb.onSessionCleared?.();
            return;
          }
          if (msg.type === 'room:ended' && msg.roomId && this.currentRoomId === msg.roomId) {
            this.roomEpoch += 1;
            this.stopRoomWatch();
            this.currentRoomId = null;
            this.currentPartnerUid = '';
            this.cb.onMatchEnded('left');
            return;
          }
          if (msg.type === 'tab:claim') {
            // A fresher tab in this same browser took over — drop any stale search/room in the old background tab
            if (this.currentQueueMode) {
              this.queueEpoch += 1;
              this.stopQueueWatch();
              this.cb.onQueueLeft();
            }
            if (this.currentRoomId && this.isBackground) {
              this.roomEpoch += 1;
              this.stopRoomWatch();
              this.currentRoomId = null;
              this.currentPartnerUid = '';
              this.cb.onMatchEnded('left');
            }
          }
        };
        this.postTabSync('tab:claim');
      } catch {
        this.tabChannel = null;
      }
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.goOffline();
    } else {
      void this.writePresence();
      this.connectPresenceWs();
    }

    const hbJitter = Math.floor(Math.random() * 1500);
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.active || isFirestoreQuotaPaused()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.goOffline();
        return;
      }
      // Skip heartbeat writes when tab is hidden and not in an active chat/call
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden' &&
        !this.currentRoomId
      ) {
        return;
      }
      const hasServerLive =
        (this.presenceWsConnected && this.hasWsPresenceSnapshot) || this.hasHttpPresenceSnapshot;
      const targetInterval = hasServerLive ? HEARTBEAT_MS : FIRESTORE_ONLY_HEARTBEAT_MS;
      const now = Date.now();
      if (now - this.lastFirestoreHeartbeatAt >= targetInterval) {
        this.lastFirestoreHeartbeatAt = now;
        void this.writePresence();
      }
      // Keep active queue doc fresh so pairing only sees live searchers
      if (this.currentQueueMode && !this.currentRoomId && now - this.lastFirestoreHeartbeatAt < 2_000) {
        void updateDoc(doc(db, 'liveQueues', this.profile.uid), {
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }, FIRESTORE_ONLY_HEARTBEAT_MS + hbJitter);

    // Local sweep drops disconnected users once their heartbeat expires, with zero extra DB reads
    this.sweepTimer = window.setInterval(() => {
      this.evaluatePresence();
    }, SWEEP_INTERVAL_MS);

    // REST fallback runs ONLY when the live SDK snapshot listener genuinely stalls or errors
    this.restPollTimer = window.setInterval(() => {
      if (!this.active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.goOffline();
        return;
      }
      const sdkStale = !this.sdkSnapshotReceived || Date.now() - this.lastSdkSnapshotAt > SDK_STALE_MS;
      if (sdkStale || this.isOffline) {
        void this.writePresenceViaRest();
        void this.fetchPresenceViaRest();
      }
    }, REST_POLL_MS);

    this.isBackground = false;
    this.closeBeaconSent = false;

    const handleOffline = () => {
      if (!this.active) return;
      this.goOffline();
    };
    const handleOnline = () => {
      if (!this.active) return;
      this.consecutiveWriteFailures = 0;
      this.httpBeatUnavailable = false;
      this.presenceWsRetries = 0;
      void this.writePresence();
      this.connectPresenceWs();
      if (!this.sdkSnapshotReceived || Date.now() - this.lastSdkSnapshotAt > SDK_STALE_MS) {
        void this.fetchPresenceViaRest();
      }
      void this.syncRoomHealth();
    };
    const handleVisibilityChange = () => {
      if (!this.active) return;
      if (document.visibilityState === 'hidden') {
        this.isBackground = true;
        // Keep /ws-presence open when minimized (Recent Apps) so the user stays ONLINE until the app is actually killed!
        this.sendPresenceWsJson({ type: 'bg', bg: true });
        if (this.activeForumRoom) {
          this.sendPresenceWsJson({ type: 'forum:leave' });
        }
        if (this.currentRoomId) {
          if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            void this.writePresenceViaRest(true);
          }
        } else {
          if (this.currentQueueMode) {
            this.queueEpoch += 1;
            this.stopQueueWatch();
            this.cb.onQueueLeft();
          }
          // On static/Firestore-only hosts (e.g. Cloudflare Pages), remove presence immediately when hidden/locked.
          if (!this.presenceWsConnected && !this.hasHttpPresenceSnapshot) {
            this.sendQueueAndPresenceDeleteBeacon();
          } else if (this.currentQueueMode) {
            this.sendQueueDeleteBeacon();
          }
        }
        return;
      }
      this.isBackground = false;
      this.closeBeaconSent = false;
      this.connectPresenceWs();
      this.sendPresenceWsJson({ type: 'bg', bg: false });
      if (this.activeForumRoom) {
        this.sendPresenceWsJson({ type: 'forum:enter', room: this.activeForumRoom });
      }
      this.postTabSync('tab:claim');
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.goOffline();
        return;
      }
      const now = Date.now();
      if (!this.presenceWsConnected || now - this.lastManualWriteAt >= MIN_MANUAL_WRITE_GAP_MS) {
        this.lastManualWriteAt = now;
        this.lastFirestoreHeartbeatAt = now;
        void this.writePresence();
      }
      void this.syncRoomHealth();
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!this.active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      this.isBackground = false;
      this.closeBeaconSent = false;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.goOffline();
        return;
      }
      if (event.persisted) {
        // Restored from mobile browser back-forward cache (bfcache)!
        // Immediately drop any stale search & verify any open room against Firestore live state.
        if (this.currentQueueMode) {
          this.queueEpoch += 1;
          this.stopQueueWatch();
          this.cb.onQueueLeft();
        }
        this.postTabSync('tab:claim');
        void this.syncRoomHealth();
        void this.writePresence();
      }
    };
    const handleResume = () => {
      if (!this.active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      this.isBackground = false;
      this.closeBeaconSent = false;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.goOffline();
        return;
      }
      const now = Date.now();
      if (now - this.lastManualWriteAt < MIN_MANUAL_WRITE_GAP_MS) {
        return;
      }
      this.lastManualWriteAt = now;
      void this.writePresence();
      void this.syncRoomHealth();
    };
    const handlePageHide = (event: PageTransitionEvent) => {
      if (event.persisted) {
        this.isBackground = true;
        this.sendPresenceWsJson({ type: 'bg', bg: true });
        if (this.currentRoomId) {
          if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            void this.writePresenceViaRest(true);
          }
        } else if (this.currentQueueMode) {
          this.sendQueueDeleteBeacon();
        }
        return;
      }
      this.sendPresenceBye();
      this.sendCloseBeacon();
    };
    const handleBeforeUnload = () => {
      this.sendPresenceBye();
      this.sendCloseBeacon();
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    this.cleanupUnload = () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };

    const q = query(
      collection(db, 'livePresence'),
      where('status', 'in', ['online', 'waiting', 'chatting']),
      limit(60)
    );
    this.unsubPresence = onSnapshot(
      q,
      (snap) => {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          this.goOffline();
          return;
        }
        this.sdkSnapshotReceived = true;
        this.lastSdkSnapshotAt = Date.now();
        this.markOnline();

        const entries = snap.docs.map((d) => {
          const data = d.data() as {
            uid?: string;
            status?: string;
            queueMode?: string;
            isBackground?: boolean;
            lastSeenAt?: unknown;
          };
          return {
            uid: data.uid || d.id,
            status: data.status,
            queueMode: data.queueMode,
            isBackground: Boolean(data.isBackground),
            lastMs: toMs(data.lastSeenAt),
          };
        });
        this.applyPresenceEntries(entries);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          tripFirestoreQuotaPause();
          return;
        }
        console.error('Firestore presence error (switching to HTTPS REST fallback):', err);
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          this.goOffline();
          return;
        }
        void this.writePresenceViaRest();
        void this.fetchPresenceViaRest();
      }
    );
  }

  private cleanupUnload: (() => void) | null = null;

  updateMeta(profile: PublicProfile, friendUids: Set<string>, blockedUids: Set<string>) {
    const nextSig = `${profile.nickname.slice(0, 24)}:${this.currentRoomId ? 'c' : this.currentQueueMode ? 'w' : 'o'}`;
    const changed = nextSig !== this.lastPresenceMetaSig;
    this.profile = profile;
    this.friendUids = friendUids;
    this.blockedUids = blockedUids;
    if (this.active && !this.isOffline && changed) {
      this.lastPresenceMetaSig = nextSig;
      void this.writePresence();
    }
  }

  async syncRoomHealth() {
    const roomId = this.currentRoomId;
    if (!this.active || !roomId) return;
    try {
      const snap = await getDoc(doc(db, 'liveRooms', roomId));
      if (this.currentRoomId !== roomId) return;
      if (!snap.exists()) {
        this.roomEpoch += 1;
        this.stopRoomWatch();
        this.currentRoomId = null;
        this.currentPartnerUid = '';
        this.cb.onMatchEnded('disconnected');
        void this.writePresence();
        return;
      }
      const room = snap.data() as LiveRoomDoc;
      if (room.status === 'ended') {
        this.roomEpoch += 1;
        this.stopRoomWatch();
        this.currentRoomId = null;
        this.currentPartnerUid = '';
        this.cb.onMatchEnded(
          room.endedBy !== this.profile.uid && room.endedReason === 'disconnected'
            ? 'disconnected'
            : 'left'
        );
        void this.writePresence();
      }
    } catch {
      // ignore transient network glitches while returning from background
    }
  }

  private sendQueueDeleteBeacon() {
    const keyParam = `key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const uid = encodeURIComponent(this.profile.uid);
    try {
      void fetch(`${FIRESTORE_REST_BASE}/liveQueues/${uid}?${keyParam}`, {
        method: 'DELETE',
        keepalive: true,
      }).catch(() => {});
    } catch {
      // ignore unload errors
    }
  }

  private sendQueueAndPresenceDeleteBeacon() {
    const keyParam = `key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const uid = encodeURIComponent(this.profile.uid);
    try {
      void fetch(`${FIRESTORE_REST_BASE}/liveQueues/${uid}?${keyParam}`, {
        method: 'DELETE',
        keepalive: true,
      }).catch(() => {});
      void fetch(`${FIRESTORE_REST_BASE}/livePresence/${uid}?${keyParam}`, {
        method: 'DELETE',
        keepalive: true,
      }).catch(() => {});
    } catch {
      // ignore unload errors
    }
  }

  private sendCloseBeacon() {
    if (this.closeBeaconSent) return;
    this.closeBeaconSent = true;
    const keyParam = `key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    this.sendQueueAndPresenceDeleteBeacon();
    try {
      if (this.currentRoomId) {
        const roomDocPath = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/liveRooms/${this.currentRoomId}`;
        void fetch(`${FIRESTORE_REST_BASE}:commit?${keyParam}`, {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            writes: [
              {
                update: {
                  name: roomDocPath,
                  fields: {
                    status: { stringValue: 'ended' },
                    endedBy: { stringValue: this.profile.uid },
                    endedReason: { stringValue: 'disconnected' },
                  },
                },
                updateMask: {
                  fieldPaths: ['status', 'endedBy', 'endedReason'],
                },
                updateTransforms: [
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            ],
          }),
        }).catch(() => {});
      }
    } catch {
      // ignore unload network errors
    }
  }

  private async writePresenceViaRest(keepalive = false) {
    if (!this.active || isFirestoreQuotaPaused()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.goOffline();
      return;
    }
    const status = this.currentRoomId ? 'chatting' : this.currentQueueMode ? 'waiting' : 'online';
    const queueMode = this.currentQueueMode || 'none';
    const docPath = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/livePresence/${this.profile.uid}`;
    const controller = new AbortController();
    const timer = keepalive ? null : window.setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(`${FIRESTORE_REST_BASE}:commit?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
        method: 'POST',
        keepalive,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: docPath,
                fields: {
                  uid: { stringValue: this.profile.uid },
                  nickname: { stringValue: this.profile.nickname.slice(0, 24) },
                  status: { stringValue: status },
                  queueMode: { stringValue: queueMode },
                  isBackground: { booleanValue: this.isBackground },
                },
              },
              updateTransforms: [
                { fieldPath: 'lastSeenAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
        ...(keepalive ? {} : { signal: controller.signal }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { commitTime?: string };
        if (json.commitTime) {
          const serverMs = Date.parse(json.commitTime);
          if (!Number.isNaN(serverMs)) this.calibrateServerClock(serverMs);
        }
        this.markOnline();
      } else if (resp.status === 429) {
        tripFirestoreQuotaPause();
      } else if (!keepalive) {
        this.consecutiveWriteFailures += 1;
        if (this.consecutiveWriteFailures >= 3) this.goOffline();
      }
    } catch {
      if (!keepalive) {
        this.consecutiveWriteFailures += 1;
        if (this.consecutiveWriteFailures >= 3) this.goOffline();
      }
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  }

  private async fetchPresenceViaRest() {
    if (!this.active || isFirestoreQuotaPaused()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.goOffline();
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(`${FIRESTORE_REST_BASE}:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'livePresence' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'IN',
                value: {
                  arrayValue: {
                    values: [
                      { stringValue: 'online' },
                      { stringValue: 'waiting' },
                      { stringValue: 'chatting' },
                    ],
                  },
                },
              },
            },
            limit: 60,
          },
        }),
        signal: controller.signal,
      });
      if (resp.status === 429) {
        tripFirestoreQuotaPause();
        return;
      }
      if (!resp.ok) return;
      const rows = (await resp.json()) as Array<{
        readTime?: string;
        document?: {
          name?: string;
          fields?: Record<
            string,
            { stringValue?: string; timestampValue?: string; booleanValue?: boolean }
          >;
        };
      }>;
      const serverReadTime = rows.find((r) => r.readTime)?.readTime;
      if (serverReadTime) {
        const ms = Date.parse(serverReadTime);
        if (!Number.isNaN(ms)) this.calibrateServerClock(ms);
      }
      const entries = rows
        .filter((r) => r.document?.fields)
        .map((r) => {
          const f = r.document!.fields!;
          const docId = r.document!.name?.split('/').pop() || '';
          const tsStr = f.lastSeenAt?.timestampValue || '';
          const parsedTs = tsStr ? Date.parse(tsStr) : 0;
          return {
            uid: f.uid?.stringValue || docId,
            status: f.status?.stringValue || 'online',
            queueMode: f.queueMode?.stringValue || 'none',
            isBackground: f.isBackground?.booleanValue === true,
            lastMs: Number.isNaN(parsedTs) ? 0 : parsedTs,
          };
        });
      this.markOnline();
      this.applyPresenceEntries(entries);
    } catch {
      this.consecutiveWriteFailures += 1;
      if (this.consecutiveWriteFailures >= 3) this.goOffline();
    } finally {
      window.clearTimeout(timer);
    }
  }

  private async writePresence() {
    if (!this.active || isFirestoreQuotaPaused()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.goOffline();
      return;
    }
    const status = this.currentRoomId ? 'chatting' : this.currentQueueMode ? 'waiting' : 'online';
    const queueMode = this.currentQueueMode || 'none';
    try {
      await setDoc(doc(db, 'livePresence', this.profile.uid), {
        uid: this.profile.uid,
        nickname: this.profile.nickname.slice(0, 24),
        status,
        queueMode,
        isBackground: this.isBackground,
        lastSeenAt: serverTimestamp(),
      });
      this.markOnline();
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripFirestoreQuotaPause();
        return;
      }
      // Immediately retry over plain HTTPS REST if SDK write stalls/fails
      void this.writePresenceViaRest();
    }
  }

  async joinQueue(mode: RealtimeMode, interest: string) {
    if (!this.active) return;
    if (isFirestoreQuotaPaused()) {
      this.cb.onQueueLeft();
      return;
    }
    const myEpoch = ++this.queueEpoch;
    await this.leaveRoom('left', false);
    if (!this.active || this.queueEpoch !== myEpoch) return;
    this.stopQueueWatch();

    this.currentQueueMode = mode;
    this.currentQueueInterest = interest || '';
    this.cb.onQueueJoined(mode);
    void this.writePresence();

    const allInterests = Array.from(
      new Set([...(this.profile.interests || []), ...(this.profile.customInterests || [])])
    ).slice(0, 8);
    const isVoice = mode === 'voice';
    const isInterest = mode === 'interest';
    const voiceShowUni = Boolean(this.profile.showUniversityInVoice);
    const voiceShowDept = Boolean(this.profile.showDepartmentInVoice);
    const voiceShowInt = Boolean(this.profile.showInterestsInVoice);
    const showUni = isVoice
      ? voiceShowUni || voiceShowDept
      : Boolean(this.profile.showUniversityInGlobal);
    const showInt = isVoice
      ? voiceShowInt
      : isInterest
        ? true
        : Boolean(this.profile.showInterestsInGlobal);
    const effectiveUni = isVoice
      ? voiceShowUni
        ? this.profile.university.slice(0, 120)
        : ''
      : showUni
        ? this.profile.university.slice(0, 120)
        : '';
    const effectiveDept = isVoice
      ? voiceShowDept
        ? this.profile.department.slice(0, 100)
        : ''
      : showUni
        ? this.profile.department.slice(0, 100)
        : '';

    const myQueueDoc: Record<string, unknown> = {
      uid: this.profile.uid,
      nickname: this.profile.nickname.slice(0, 24),
      university: effectiveUni,
      universityKey: effectiveUni ? effectiveUni.trim().toLowerCase().slice(0, 120) : '',
      department: effectiveDept,
      interests: showInt ? allInterests : [],
      showUniversityInGlobal: showUni,
      showInterestsInGlobal: showInt,
      mode,
      queueInterest: this.currentQueueInterest.slice(0, 60),
      blockedUids: Array.from(this.blockedUids).slice(0, 200),
      lastPartnerUid: this.lastPartnerUid,
      status: 'waiting',
      matchedRoomId: '',
      partnerUid: '',
      sharedInterest: '',
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'liveQueues', this.profile.uid), myQueueDoc);
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripFirestoreQuotaPause();
        this.stopQueueWatch();
        this.cb.onQueueLeft();
        return;
      }
      console.error('Could not join Firestore queue:', err);
      return;
    }

    if (!this.active || this.queueEpoch !== myEpoch) {
      void deleteDoc(doc(db, 'liveQueues', this.profile.uid)).catch(() => {});
      return;
    }

    // Watch own queue doc in case another student matches with us
    this.unsubMyQueue = onSnapshot(doc(db, 'liveQueues', this.profile.uid), (snap) => {
      if (!this.active || this.queueEpoch !== myEpoch || !snap.exists()) return;
      const data = snap.data() as QueueDocData;
      if (data.status === 'matched' && data.matchedRoomId && !this.currentRoomId) {
        const roomId = data.matchedRoomId;
        this.queueEpoch += 1;
        this.stopQueueWatch();
        void deleteDoc(doc(db, 'liveQueues', this.profile.uid)).catch(() => {});
        void this.enterRoom(roomId);
      }
    });

    this.matchPollCount = 0;
    const scheduleNextPair = (fastContention = false) => {
      if (!this.active || !this.currentQueueMode || this.queueEpoch !== myEpoch || this.currentRoomId) {
        return;
      }
      const baseMs = fastContention
        ? 450
        : this.matchPollCount >= 4
          ? MATCH_POLL_BACKOFF_MS
          : MATCH_POLL_FAST_MS;
      const jitter = Math.floor(Math.random() * (fastContention ? 650 : 1100));
      this.matchPollTimeout = window.setTimeout(() => {
        if (!this.active || !this.currentQueueMode || this.queueEpoch !== myEpoch || this.currentRoomId) {
          return;
        }
        this.matchPollCount += 1;
        void this.tryPair(myEpoch).then((contended) => {
          scheduleNextPair(contended);
        });
      }, baseMs + jitter);
    };

    void this.tryPair(myEpoch).then((contended) => {
      scheduleNextPair(contended);
    });
  }

  private async tryPair(myEpoch: number): Promise<boolean> {
    if (
      !this.active ||
      isFirestoreQuotaPaused() ||
      !this.currentQueueMode ||
      this.queueEpoch !== myEpoch ||
      this.currentRoomId ||
      this.isPairing
    ) {
      return false;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return false;
    }
    this.isPairing = true;
    try {
      const isVoice = this.currentQueueMode === 'voice';
      const isInterest = this.currentQueueMode === 'interest';
      const voiceShowUni = Boolean(this.profile.showUniversityInVoice);
      const voiceShowDept = Boolean(this.profile.showDepartmentInVoice);
      const voiceShowInt = Boolean(this.profile.showInterestsInVoice);
      const showUni = isVoice
        ? voiceShowUni || voiceShowDept
        : Boolean(this.profile.showUniversityInGlobal);
      const showInt = isVoice
        ? voiceShowInt
        : isInterest
          ? true
          : Boolean(this.profile.showInterestsInGlobal);
      const effectiveUni = isVoice
        ? voiceShowUni
          ? this.profile.university.slice(0, 120)
          : ''
        : showUni
          ? this.profile.university.slice(0, 120)
          : '';
      const effectiveDept = isVoice
        ? voiceShowDept
          ? this.profile.department.slice(0, 100)
          : ''
        : showUni
          ? this.profile.department.slice(0, 100)
          : '';
      const me: QueueDocData = {
        uid: this.profile.uid,
        nickname: this.profile.nickname.slice(0, 24),
        university: effectiveUni,
        universityKey: effectiveUni ? effectiveUni.trim().toLowerCase().slice(0, 120) : '',
        department: effectiveDept,
        interests: showInt
          ? Array.from(new Set([...(this.profile.interests || []), ...(this.profile.customInterests || [])])).slice(0, 8)
          : [],
        showUniversityInGlobal: showUni,
        showInterestsInGlobal: showInt,
        mode: this.currentQueueMode,
        queueInterest: this.currentQueueInterest.slice(0, 60),
        blockedUids: Array.from(this.blockedUids).slice(0, 200),
        lastPartnerUid: this.lastPartnerUid,
        status: 'waiting',
        matchedRoomId: '',
        partnerUid: '',
        sharedInterest: '',
      };

      const q = query(
        collection(db, 'liveQueues'),
        where('mode', '==', me.mode),
        where('status', '==', 'waiting'),
        limit(50)
      );
      const snap = await getDocs(q);
      if (!this.active || this.queueEpoch !== myEpoch || this.currentRoomId) return false;

      const serverNow = this.estimatedServerNow();
      const candidates: QueueDocData[] = [];
      snap.docs.forEach((d) => {
        const data = d.data() as QueueDocData;
        if (data.uid === this.profile.uid || data.status !== 'waiting') return;
        const updatedMs = toMs(data.updatedAt);
        if (updatedMs > 0 && serverNow - updatedMs > QUEUE_STALE_MS) {
          // Abandoned searches would otherwise occupy the 15 results for good
          if (this.clockCalibrated && serverNow - updatedMs > ABANDONED_MS) {
            void deleteDoc(d.ref).catch(() => {});
          }
          return;
        }
        // Skip ghost queue entries whose presence is already gone/stale
        if (this.hasPresenceBaseline) {
          const p = this.latestPresenceEntries.find((e) => e.uid === data.uid);
          if (p && p.lastMs > 0 && serverNow - p.lastMs > PRESENCE_STALE_MS) return;
        }
        candidates.push(data);
      });

      // Shuffle candidates (Fisher-Yates) so dozens of concurrent searchers don't collide on the same doc
      for (let i = candidates.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }

      let chosen: { other: QueueDocData; shared: string } | null = null;
      let skipFallback: { other: QueueDocData; shared: string } | null = null;

      for (const other of candidates) {
        const check = canPairDocs(me, other);
        if (!check.ok) continue;
        if (me.lastPartnerUid && other.uid === me.lastPartnerUid) {
          if (!skipFallback) skipFallback = { other, shared: check.shared };
          continue;
        }
        chosen = { other, shared: check.shared };
        break;
      }

      const pick = chosen || (candidates.length === 1 ? skipFallback : null);
      if (!pick || !this.active || this.queueEpoch !== myEpoch || this.currentRoomId) return false;

      const roomId = `${[me.uid, pick.other.uid].sort().join('_')}_${Date.now()}`;
      const matched = await runTransaction(db, async (tx) => {
        const myRef = doc(db, 'liveQueues', me.uid);
        const otherRef = doc(db, 'liveQueues', pick.other.uid);
        const freshMe = await tx.get(myRef);
        const freshOther = await tx.get(otherRef);
        if (!freshMe.exists() || !freshOther.exists()) return false;
        const m = freshMe.data() as QueueDocData;
        const o = freshOther.data() as QueueDocData;
        if (m.status !== 'waiting' || o.status !== 'waiting') return false;
        const freshCheck = canPairDocs(m, o);
        if (!freshCheck.ok) return false;

        const roomRef = doc(db, 'liveRooms', roomId);
        const participants = [m.uid, o.uid].sort();
        const showUniM = Boolean(m.showUniversityInGlobal);
        const showIntM = m.mode === 'interest' ? true : Boolean(m.showInterestsInGlobal);
        const showUniO = Boolean(o.showUniversityInGlobal);
        const showIntO = o.mode === 'interest' ? true : Boolean(o.showInterestsInGlobal);

        tx.set(roomRef, {
          participants,
          mode: m.mode,
          sharedInterest: freshCheck.shared,
          status: 'active',
          endedBy: '',
          endedReason: '',
          userAUid: m.uid,
          userANick: m.nickname,
          userAUni: showUniM ? m.university : '',
          userADept: showUniM ? m.department : '',
          userAInterests: showIntM ? m.interests.slice(0, 8) : [],
          userAShowUni: showUniM,
          userAShowInt: showIntM,
          userBUid: o.uid,
          userBNick: o.nickname,
          userBUni: showUniO ? o.university : '',
          userBDept: showUniO ? o.department : '',
          userBInterests: showIntO ? o.interests.slice(0, 8) : [],
          userBShowUni: showUniO,
          userBShowInt: showIntO,
          typingUid: '',
          typingUntil: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.update(otherRef, {
          status: 'matched',
          matchedRoomId: roomId,
          partnerUid: m.uid,
          sharedInterest: freshCheck.shared,
          updatedAt: serverTimestamp(),
        });
        tx.delete(myRef);
        return true;
      });

      if (matched) {
        if (!this.active || this.queueEpoch !== myEpoch) {
          // User canceled or left mid-transaction — end the room immediately so partner isn't stuck!
          void updateDoc(doc(db, 'liveRooms', roomId), {
            status: 'ended',
            endedBy: this.profile.uid,
            endedReason: 'left',
            updatedAt: serverTimestamp(),
          }).catch(() => {});
          return false;
        }
        this.queueEpoch += 1;
        this.stopQueueWatch();
        void this.enterRoom(roomId);
      }
      return !matched;
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripFirestoreQuotaPause();
        this.stopQueueWatch();
        this.cb.onQueueLeft();
        return false;
      }
      // Contention with another matcher is harmless; retry quickly with jitter
      console.debug('Queue pairing retry:', err);
      return true;
    } finally {
      this.isPairing = false;
    }
  }

  private async enterRoom(roomId: string) {
    this.stopRoomWatch();
    const myRoomEpoch = ++this.roomEpoch;
    this.currentRoomId = roomId;
    this.seenMsgIds.clear();
    this.seenSignalIds.clear();
    this.sentSignalIds.clear();
    let enteredMode: RealtimeMode = 'global';

    try {
      const snap = await getDoc(doc(db, 'liveRooms', roomId));
      if (!this.active || this.roomEpoch !== myRoomEpoch || this.currentRoomId !== roomId) return;
      if (!snap.exists()) {
        this.currentRoomId = null;
        this.currentPartnerUid = '';
        return;
      }
      const room = snap.data() as LiveRoomDoc;
      // Never re-open a previously ended/cached room!
      if (room.status !== 'active') {
        this.currentRoomId = null;
        this.currentPartnerUid = '';
        void this.writePresence();
        return;
      }
      const partner = extractPartnerFromRoom(room, this.profile.uid);
      enteredMode = room.mode;
      this.currentPartnerUid = partner.uid;
      this.roomJoinedAt = Date.now();
      this.lastPartnerUid = partner.uid;
      this.cb.onMatchFound(roomId, room.mode, partner, room.sharedInterest || '');
      void this.writePresence();
    } catch (err) {
      console.error('Enter room failed:', err);
      if (this.roomEpoch === myRoomEpoch) {
        this.currentRoomId = null;
        this.currentPartnerUid = '';
      }
      return;
    }

    this.unsubRoom = onSnapshot(
      doc(db, 'liveRooms', roomId),
      (snap) => {
        if (!this.active || this.roomEpoch !== myRoomEpoch || !snap.exists()) return;
        const room = snap.data() as LiveRoomDoc;
        // Always exit immediately when the room becomes ended (even if ended from another tab of the same browser!)
        if (room.status === 'ended') {
          this.roomEpoch += 1;
          this.stopRoomWatch();
          this.currentRoomId = null;
          this.currentPartnerUid = '';
          this.cb.onMatchEnded(
            room.endedBy !== this.profile.uid && room.endedReason === 'disconnected'
              ? 'disconnected'
              : 'left'
          );
          void this.writePresence();
          return;
        }
        const isPartnerTyping =
          Boolean(room.typingUid) &&
          room.typingUid !== this.profile.uid &&
          Number(room.typingUntil) > Date.now();
        this.cb.onTyping(isPartnerTyping);
      },
      (err) => {
        console.error('Live room snapshot error:', err);
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          this.goOffline();
        }
      }
    );

    const msgQ = query(
      collection(db, `liveRooms/${roomId}/messages`),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    this.unsubRoomMsgs = onSnapshot(
      msgQ,
      (snap) => {
        if (!this.active || this.roomEpoch !== myRoomEpoch) return;
        snap.docs
          .slice()
          .reverse()
          .forEach((d) => {
            if (this.seenMsgIds.has(d.id)) return;
            this.seenMsgIds.add(d.id);
            const data = d.data() as {
              senderUid: string;
              senderNickname: string;
              text: string;
              createdAt?: unknown;
            };
            this.cb.onMessage({
              id: d.id,
              roomId,
              senderUid: data.senderUid,
              senderNickname: data.senderNickname,
              text: data.text,
              timestamp: toMs(data.createdAt) || Date.now(),
            });
          });
      },
      (err) => {
        console.error('Live room messages error:', err);
      }
    );

    if (enteredMode === 'voice') {
      const KIND_ORDER: Record<VoiceSignal['kind'], number> = {
        offer: 0,
        answer: 1,
        ice: 2,
        mute: 3,
      };
      const sigQ = query(
        collection(db, `liveRooms/${roomId}/signals`),
        orderBy('createdAt', 'desc'),
        limit(120)
      );
      this.unsubRoomSignals = onSnapshot(
        sigQ,
        (snap) => {
          if (!this.active || this.roomEpoch !== myRoomEpoch) return;
          const incoming: VoiceSignal[] = [];
          snap.docChanges().forEach((change) => {
            if (change.type !== 'added') return;
            const d = change.doc;
            if (this.seenSignalIds.has(d.id)) return;
            this.seenSignalIds.add(d.id);
            const data = d.data() as {
              senderUid: string;
              kind: VoiceSignal['kind'];
              payload: string;
              createdAt?: unknown;
            };
            if (!data || data.senderUid === this.profile.uid) return;
            incoming.push({
              id: d.id,
              senderUid: data.senderUid,
              kind: data.kind,
              payload: data.payload,
              createdAt: toMs(data.createdAt) || Date.now(),
            });
          });
          if (incoming.length > 1) {
            incoming.sort((a, b) => {
              if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
              return (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9);
            });
          }
          for (const sig of incoming) {
            this.cb.onSignal?.(roomId, sig);
          }
        },
        (err) => {
          if (isFirestoreQuotaError(err)) {
            tripFirestoreQuotaPause();
            return;
          }
          console.error('Live room signals error:', err);
        }
      );
    }
  }

  async sendSignal(kind: VoiceSignal['kind'], payload: string, targetRoomId?: string) {
    const roomId = targetRoomId || this.currentRoomId;
    if (!roomId || !payload) return;
    if (kind === 'mute') {
      if (this.lastSentMutePayload === `${roomId}:${payload}`) return;
      this.lastSentMutePayload = `${roomId}:${payload}`;
    }
    const trimmed = payload.slice(0, 12000);
    if (isFirestoreQuotaPaused()) return;
    const attemptWrite = async () => {
      const ref = await addDoc(collection(db, `liveRooms/${roomId}/signals`), {
        senderUid: this.profile.uid,
        kind,
        payload: trimmed,
        createdAt: serverTimestamp(),
      });
      if (this.currentRoomId === roomId) {
        this.sentSignalIds.add(ref.id);
      } else {
        void deleteDoc(ref).catch(() => {});
      }
    };
    try {
      await attemptWrite();
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripFirestoreQuotaPause();
        return;
      }
      if ((kind === 'offer' || kind === 'answer') && this.currentRoomId === roomId && !isFirestoreQuotaPaused()) {
        try {
          await new Promise((r) => window.setTimeout(r, 350));
          await attemptWrite();
          return;
        } catch (retryErr) {
          if (isFirestoreQuotaError(retryErr)) {
            tripFirestoreQuotaPause();
            return;
          }
        }
      }
      console.error('Send voice signal error:', err);
    }
  }

  async sendMessage(text: string) {
    if (!this.currentRoomId) return;
    const now = Date.now();
    if (now - this.lastMsgSentAt < 300) return;
    const clean = text.trim().slice(0, 800);
    if (!clean) return;
    const slang = checkSlang(clean);
    if (slang.blocked) {
      this.cb.onSlangBlocked(slang.reason || 'This message contains restricted language.');
      return;
    }
    if (isFirestoreQuotaPaused()) return;
    this.lastMsgSentAt = now;
    try {
      await addDoc(collection(db, `liveRooms/${this.currentRoomId}/messages`), {
        senderUid: this.profile.uid,
        senderNickname: this.profile.nickname.slice(0, 24),
        text: clean,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripFirestoreQuotaPause();
        return;
      }
      console.error('Send live message error:', err);
    }
  }

  async sendTyping(isTyping: boolean) {
    if (!this.currentRoomId) return;
    const now = Date.now();
    if (!isTyping && !this.lastTypingState) return;
    if (isTyping && this.lastTypingState && now - this.lastTypingSentAt < TYPING_THROTTLE_MS) return;
    this.lastTypingState = isTyping;
    this.lastTypingSentAt = now;
    try {
      await updateDoc(doc(db, 'liveRooms', this.currentRoomId), {
        typingUid: isTyping ? this.profile.uid : '',
        typingUntil: isTyping ? now + 3500 : 0,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore non-critical typing failure
    }
  }

  async cancelQueue() {
    this.queueEpoch += 1;
    this.stopQueueWatch();
    await deleteDoc(doc(db, 'liveQueues', this.profile.uid)).catch(() => {});
    this.cb.onQueueLeft();
    void this.writePresence();
  }

  async leaveRoom(reason: 'left' | 'disconnected' | 'blocked', notifyLocal = true) {
    const roomId = this.currentRoomId;
    const signalsToDelete = Array.from(this.sentSignalIds);
    this.sentSignalIds.clear();
    this.seenSignalIds.clear();
    this.lastSentMutePayload = null;
    this.lastTypingState = false;
    this.roomEpoch += 1;
    this.stopRoomWatch();
    this.currentRoomId = null;
    this.currentPartnerUid = '';
    if (roomId) {
      this.postTabSync('room:ended', roomId);
      await updateDoc(doc(db, 'liveRooms', roomId), {
        status: 'ended',
        endedBy: this.profile.uid,
        endedReason: reason === 'blocked' ? 'left' : reason,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      if (signalsToDelete.length > 0) {
        signalsToDelete.slice(0, 100).forEach((sigId) => {
          void deleteDoc(doc(db, `liveRooms/${roomId}/signals/${sigId}`)).catch(() => {});
        });
      }
    }
    if (notifyLocal) {
      this.cb.onMatchEnded(reason === 'disconnected' ? 'disconnected' : 'left');
    }
    if (!this.isOffline && this.active) {
      void this.writePresence();
    }
  }

  notifySessionReset() {
    this.postTabSync('session:reset');
  }

  private stopQueueWatch() {
    this.currentQueueMode = null;
    if (this.unsubMyQueue) {
      this.unsubMyQueue();
      this.unsubMyQueue = null;
    }
    if (this.matchPollTimer) {
      window.clearInterval(this.matchPollTimer);
      this.matchPollTimer = null;
    }
    if (this.matchPollTimeout) {
      window.clearTimeout(this.matchPollTimeout);
      this.matchPollTimeout = null;
    }
  }

  private stopRoomWatch() {
    if (this.unsubRoom) {
      this.unsubRoom();
      this.unsubRoom = null;
    }
    if (this.unsubRoomMsgs) {
      this.unsubRoomMsgs();
      this.unsubRoomMsgs = null;
    }
    if (this.unsubRoomSignals) {
      this.unsubRoomSignals();
      this.unsubRoomSignals = null;
    }
  }

  stop() {
    const isLatestForUid = latestClientSeqByUid.get(this.profile.uid) === this.clientSeq;
    this.active = false;
    this.queueEpoch += 1;
    this.roomEpoch += 1;
    if (this.cleanupUnload) {
      this.cleanupUnload();
      this.cleanupUnload = null;
    }
    if (this.tabChannel) {
      try {
        this.tabChannel.close();
      } catch {
        // ignore
      }
      this.tabChannel = null;
    }
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.sweepTimer) {
      window.clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    if (this.restPollTimer) {
      window.clearInterval(this.restPollTimer);
      this.restPollTimer = null;
    }
    this.disconnectPresenceWs();
    this.stopQueueWatch();
    void this.leaveRoom('disconnected', false);
    if (this.unsubPresence) {
      this.unsubPresence();
      this.unsubPresence = null;
    }
    if (isLatestForUid) {
      void deleteDoc(doc(db, 'liveQueues', this.profile.uid)).catch(() => {});
      void deleteDoc(doc(db, 'livePresence', this.profile.uid)).catch(() => {});
    }
  }
}

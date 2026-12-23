import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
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
import { db } from './firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { checkSlang } from '../shared/slangFilter';
import type { LivePresence, PublicProfile, StrangerMessage, StrangerPartner } from '../types';

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

export type RealtimeMode = 'global' | 'interest';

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

const PRESENCE_STALE_MS = 14_000;
const BACKGROUND_STALE_MS = 30 * 60 * 1000;
const HEARTBEAT_MS = 5_000;
const SWEEP_INTERVAL_MS = 2_000;
const REST_POLL_MS = 4_000;
const PARTNER_GRACE_MS = 6_000;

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
  if (me.mode === 'global') {
    const canShow =
      me.showInterestsInGlobal && other.showInterestsInGlobal ? shared : '';
    return { ok: true, shared: canShow };
  }

  // Interest Chat: STRICTLY same university + interest overlap
  if (!me.universityKey || !other.universityKey || me.universityKey !== other.universityKey) {
    return { ok: false, shared: '' };
  }
  const wantedA = me.queueInterest.toLowerCase();
  const wantedB = other.queueInterest.toLowerCase();
  const setA = new Set(me.interests.map((x) => x.toLowerCase()));
  const setB = new Set(other.interests.map((x) => x.toLowerCase()));

  if (wantedA && wantedA !== 'any interest' && !setB.has(wantedA) && wantedB !== wantedA) {
    return { ok: false, shared: '' };
  }
  if (wantedB && wantedB !== 'any interest' && !setA.has(wantedB) && wantedA !== wantedB) {
    return { ok: false, shared: '' };
  }
  if ((!wantedA || wantedA === 'any interest') && (!wantedB || wantedB === 'any interest')) {
    if (me.interests.length > 0 && other.interests.length > 0 && !shared) {
      return { ok: false, shared: '' };
    }
  }
  const effectiveShared =
    shared ||
    (wantedA && wantedA !== 'any interest' ? me.queueInterest : '') ||
    (wantedB && wantedB !== 'any interest' ? other.queueInterest : '');
  return { ok: true, shared: effectiveShared };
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
  onTyping: (isTyping: boolean) => void;
  onSlangBlocked: (reason: string) => void;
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
  private consecutiveWriteFailures = 0;
  private heartbeatTimer: number | null = null;
  private sweepTimer: number | null = null;
  private matchPollTimer: number | null = null;
  private restPollTimer: number | null = null;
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

  private currentQueueMode: RealtimeMode | null = null;
  private currentQueueInterest = '';
  private currentRoomId: string | null = null;
  private currentPartnerUid = '';
  private roomJoinedAt = 0;
  private lastPartnerUid = '';
  private isPairing = false;
  private seenMsgIds = new Set<string>();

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

  private estimatedServerNow(): number {
    return Date.now() + this.serverClockOffsetMs;
  }

  private calibrateServerClock(serverMs: number) {
    if (!serverMs) return;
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

  private goOffline() {
    if (this.isOffline) return;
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
    let interestWaiting = 0;
    const onlineFriends = new Set<string>();
    const liveUids = new Set<string>();

    for (const data of this.latestPresenceEntries) {
      const uid = data.uid;
      if (!uid || liveUids.has(uid)) continue;
      const isSelf = uid === this.profile.uid;
      const staleLimit = data.isBackground ? BACKGROUND_STALE_MS : PRESENCE_STALE_MS;
      if (!isSelf && data.lastMs > 0 && now - data.lastMs > staleLimit) continue;
      liveUids.add(uid);
      online += 1;
      if (this.friendUids.has(uid)) {
        onlineFriends.add(uid);
      }
      if (data.status === 'waiting') {
        if (data.queueMode === 'global') globalWaiting += 1;
        else if (data.queueMode === 'interest') interestWaiting += 1;
      }
    }

    // Ensure self is counted while verified online even before first resolved server write
    if (!liveUids.has(this.profile.uid)) {
      online += 1;
    }

    this.cb.onPresence({
      onlineCount: online,
      waitingCount: globalWaiting + interestWaiting,
      globalWaiting,
      interestWaiting,
    });
    this.cb.onOnlineFriends(onlineFriends);

    // Auto-exit active 1-on-1 chat immediately if partner's device truly went offline or closed the tab.
    // Minimized mobile tabs (isBackground === true) stay connected as long as within BACKGROUND_STALE_MS.
    if (
      this.currentRoomId &&
      this.currentPartnerUid &&
      this.hasPresenceBaseline &&
      Date.now() - this.roomJoinedAt > PARTNER_GRACE_MS
    ) {
      const partnerEntry = this.latestPresenceEntries.find((e) => e.uid === this.currentPartnerUid);
      const partnerLimit = partnerEntry?.isBackground ? BACKGROUND_STALE_MS : PRESENCE_STALE_MS;
      const partnerStale =
        !partnerEntry ||
        (partnerEntry.lastMs > 0 && now - partnerEntry.lastMs > partnerLimit);
      if (partnerStale) {
        void this.leaveRoom('disconnected', true);
      }
    }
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
    this.evaluatePresence();
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.sdkSnapshotReceived = false;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.goOffline();
    } else {
      void this.writePresence();
      void this.fetchPresenceViaRest();
    }

    this.heartbeatTimer = window.setInterval(() => {
      if (!this.active) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.goOffline();
        return;
      }
      void this.writePresence();
    }, HEARTBEAT_MS);

    // Local sweep every 2s drops disconnected users immediately when their heartbeat crosses 14s old,
    // even if Firestore sends no new snapshot (because an offline device stops writing!).
    this.sweepTimer = window.setInterval(() => {
      this.evaluatePresence();
    }, SWEEP_INTERVAL_MS);

    // If SDK streaming/long-polling stalls on a strict Wi-Fi router or mobile carrier,
    // REST polling keeps global online count live across every network automatically.
    this.restPollTimer = window.setInterval(() => {
      if (!this.active) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.goOffline();
        return;
      }
      const sdkStale = !this.sdkSnapshotReceived || Date.now() - this.lastSdkSnapshotAt > 10_000;
      if (sdkStale || this.isOffline) {
        void this.writePresenceViaRest();
        void this.fetchPresenceViaRest();
      }
    }, REST_POLL_MS);

    this.isBackground = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    this.closeBeaconSent = false;

    const handleOffline = () => {
      if (!this.active) return;
      this.goOffline();
    };
    const handleOnline = () => {
      if (!this.active) return;
      this.consecutiveWriteFailures = 0;
      void this.writePresence();
      void this.writePresenceViaRest();
      void this.fetchPresenceViaRest();
    };
    const handleVisibilityChange = () => {
      if (!this.active) return;
      if (document.visibilityState === 'hidden') {
        // User minimized browser or switched apps — keep them online & in chat!
        this.isBackground = true;
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          void this.writePresenceViaRest(true);
        }
        return;
      }
      this.isBackground = false;
      this.closeBeaconSent = false;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.goOffline();
        return;
      }
      void this.writePresence();
      void this.fetchPresenceViaRest();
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
      void this.writePresence();
      void this.fetchPresenceViaRest();
    };
    const handlePageHide = (event: PageTransitionEvent) => {
      // If persisted (bfcache / mobile app-switch), DO NOT disconnect!
      if (event.persisted) {
        this.isBackground = true;
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          void this.writePresenceViaRest(true);
        }
        return;
      }
      this.sendCloseBeacon();
    };
    const handleBeforeUnload = () => {
      this.sendCloseBeacon();
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pageshow', handleResume);
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    this.cleanupUnload = () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pageshow', handleResume);
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };

    const q = query(
      collection(db, 'livePresence'),
      where('status', 'in', ['online', 'waiting', 'chatting']),
      limit(300)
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
    this.profile = profile;
    this.friendUids = friendUids;
    this.blockedUids = blockedUids;
    if (this.active && !this.isOffline) {
      void this.writePresence();
    }
  }

  private sendCloseBeacon() {
    if (this.closeBeaconSent) return;
    this.closeBeaconSent = true;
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
    if (!this.active) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.goOffline();
      return;
    }
    const status = this.currentRoomId ? 'chatting' : this.currentQueueMode ? 'waiting' : 'online';
    const queueMode = this.currentQueueMode || 'none';
    const docPath = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/livePresence/${this.profile.uid}`;
    const controller = new AbortController();
    const timer = keepalive ? null : window.setTimeout(() => controller.abort(), 5_000);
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
      } else if (!keepalive) {
        this.consecutiveWriteFailures += 1;
        if (this.consecutiveWriteFailures >= 2) this.goOffline();
      }
    } catch {
      if (!keepalive) {
        this.consecutiveWriteFailures += 1;
        if (this.consecutiveWriteFailures >= 2) this.goOffline();
      }
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  }

  private async fetchPresenceViaRest() {
    if (!this.active) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.goOffline();
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5_000);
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
            limit: 300,
          },
        }),
        signal: controller.signal,
      });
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
      if (this.consecutiveWriteFailures >= 2) this.goOffline();
    } finally {
      window.clearTimeout(timer);
    }
  }

  private async writePresence() {
    if (!this.active) return;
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
    } catch {
      // Immediately retry over plain HTTPS REST if SDK write stalls/fails
      void this.writePresenceViaRest();
    }
  }

  async joinQueue(mode: RealtimeMode, interest: string) {
    if (!this.active) return;
    await this.leaveRoom('left', false);
    this.stopQueueWatch();

    this.currentQueueMode = mode;
    this.currentQueueInterest = interest || '';
    this.cb.onQueueJoined(mode);
    void this.writePresence();

    const showUni = mode === 'interest' ? true : Boolean(this.profile.showUniversityInGlobal);
    const showInt = mode === 'interest' ? true : Boolean(this.profile.showInterestsInGlobal);
    const allInterests = Array.from(
      new Set([...(this.profile.interests || []), ...(this.profile.customInterests || [])])
    ).slice(0, 40);

    const myQueueDoc: Record<string, unknown> = {
      uid: this.profile.uid,
      nickname: this.profile.nickname.slice(0, 24),
      university: showUni ? this.profile.university.slice(0, 120) : '',
      universityKey: showUni || mode === 'interest' ? this.profile.university.trim().toLowerCase().slice(0, 120) : '',
      department: showUni ? this.profile.department.slice(0, 100) : '',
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
      console.error('Could not join Firestore queue:', err);
      return;
    }

    // Watch own queue doc in case another student matches with us
    this.unsubMyQueue = onSnapshot(doc(db, 'liveQueues', this.profile.uid), (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as QueueDocData;
      if (data.status === 'matched' && data.matchedRoomId && !this.currentRoomId) {
        const roomId = data.matchedRoomId;
        this.stopQueueWatch();
        void deleteDoc(doc(db, 'liveQueues', this.profile.uid)).catch(() => {});
        void this.enterRoom(roomId);
      }
    });

    void this.tryPair();
    this.matchPollTimer = window.setInterval(() => {
      void this.tryPair();
    }, 2500);
  }

  private async tryPair() {
    if (!this.active || !this.currentQueueMode || this.currentRoomId || this.isPairing) return;
    this.isPairing = true;
    try {
      const mySnap = await getDoc(doc(db, 'liveQueues', this.profile.uid));
      if (!mySnap.exists()) return;
      const me = mySnap.data() as QueueDocData;
      if (me.status !== 'waiting') return;

      const q = query(
        collection(db, 'liveQueues'),
        where('mode', '==', me.mode),
        limit(30)
      );
      const snap = await getDocs(q);
      const candidates: QueueDocData[] = [];
      snap.docs.forEach((d) => {
        const data = d.data() as QueueDocData;
        if (data.uid === this.profile.uid || data.status !== 'waiting') return;
        const ageMs = Date.now() - toMs(data.updatedAt);
        if (toMs(data.updatedAt) > 0 && ageMs > 90_000) return;
        candidates.push(data);
      });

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
      if (!pick) return;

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

        const roomRef = doc(db, 'liveRooms', roomId);
        const participants = [m.uid, o.uid].sort();
        const showUniM = m.mode === 'interest' ? true : m.showUniversityInGlobal;
        const showIntM = m.mode === 'interest' ? true : m.showInterestsInGlobal;
        const showUniO = m.mode === 'interest' ? true : o.showUniversityInGlobal;
        const showIntO = m.mode === 'interest' ? true : o.showInterestsInGlobal;

        tx.set(roomRef, {
          participants,
          mode: m.mode,
          sharedInterest: pick.shared,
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
          sharedInterest: pick.shared,
          updatedAt: serverTimestamp(),
        });
        tx.delete(myRef);
        return true;
      });

      if (matched) {
        this.stopQueueWatch();
        void this.enterRoom(roomId);
      }
    } catch (err) {
      // Contention with another matcher is harmless; next poll retries cleanly
      console.debug('Queue pairing retry:', err);
    } finally {
      this.isPairing = false;
    }
  }

  private async enterRoom(roomId: string) {
    this.stopRoomWatch();
    this.currentRoomId = roomId;
    this.seenMsgIds.clear();

    try {
      const snap = await getDoc(doc(db, 'liveRooms', roomId));
      if (!snap.exists()) {
        this.currentRoomId = null;
        return;
      }
      const room = snap.data() as LiveRoomDoc;
      const partner = extractPartnerFromRoom(room, this.profile.uid);
      this.currentPartnerUid = partner.uid;
      this.roomJoinedAt = Date.now();
      this.lastPartnerUid = partner.uid;
      this.cb.onMatchFound(roomId, room.mode, partner, room.sharedInterest || '');
      void this.writePresence();
    } catch (err) {
      console.error('Enter room failed:', err);
      this.currentRoomId = null;
      this.currentPartnerUid = '';
      return;
    }

    this.unsubRoom = onSnapshot(
      doc(db, 'liveRooms', roomId),
      (snap) => {
        if (!snap.exists()) return;
        const room = snap.data() as LiveRoomDoc;
        if (room.status === 'ended' && room.endedBy !== this.profile.uid) {
          this.stopRoomWatch();
          this.currentRoomId = null;
          this.currentPartnerUid = '';
          this.cb.onMatchEnded(room.endedReason === 'disconnected' ? 'disconnected' : 'left');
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
      orderBy('createdAt', 'asc'),
      limit(120)
    );
    this.unsubRoomMsgs = onSnapshot(
      msgQ,
      (snap) => {
        snap.docs.forEach((d) => {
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
  }

  async sendMessage(text: string) {
    if (!this.currentRoomId) return;
    const clean = text.trim().slice(0, 800);
    if (!clean) return;
    const slang = checkSlang(clean);
    if (slang.blocked) {
      this.cb.onSlangBlocked(slang.reason || 'This message contains restricted language.');
      return;
    }
    try {
      await addDoc(collection(db, `liveRooms/${this.currentRoomId}/messages`), {
        senderUid: this.profile.uid,
        senderNickname: this.profile.nickname.slice(0, 24),
        text: clean,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('Send live message error:', err);
    }
  }

  async sendTyping(isTyping: boolean) {
    if (!this.currentRoomId) return;
    try {
      await updateDoc(doc(db, 'liveRooms', this.currentRoomId), {
        typingUid: isTyping ? this.profile.uid : '',
        typingUntil: isTyping ? Date.now() + 3000 : 0,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore non-critical typing failure
    }
  }

  async cancelQueue() {
    this.stopQueueWatch();
    await deleteDoc(doc(db, 'liveQueues', this.profile.uid)).catch(() => {});
    this.cb.onQueueLeft();
    void this.writePresence();
  }

  async leaveRoom(reason: 'left' | 'disconnected' | 'blocked', notifyLocal = true) {
    const roomId = this.currentRoomId;
    this.stopRoomWatch();
    this.currentRoomId = null;
    this.currentPartnerUid = '';
    if (roomId) {
      await updateDoc(doc(db, 'liveRooms', roomId), {
        status: 'ended',
        endedBy: this.profile.uid,
        endedReason: reason === 'blocked' ? 'left' : reason,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    if (notifyLocal) {
      this.cb.onMatchEnded(reason === 'disconnected' ? 'disconnected' : 'left');
    }
    if (!this.isOffline) {
      void this.writePresence();
    }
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
  }

  stop() {
    this.active = false;
    if (this.cleanupUnload) {
      this.cleanupUnload();
      this.cleanupUnload = null;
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
    this.stopQueueWatch();
    void this.leaveRoom('disconnected', false);
    if (this.unsubPresence) {
      this.unsubPresence();
      this.unsubPresence = null;
    }
    void deleteDoc(doc(db, 'liveQueues', this.profile.uid)).catch(() => {});
    void deleteDoc(doc(db, 'livePresence', this.profile.uid)).catch(() => {});
  }
}

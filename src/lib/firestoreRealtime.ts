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
import { checkSlang } from '../shared/slangFilter';
import type { LivePresence, PublicProfile, StrangerMessage, StrangerPartner } from '../types';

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

const PRESENCE_STALE_MS = 65_000;
const HEARTBEAT_MS = 20_000;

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
  onMatchEnded: (reason: 'left' | 'disconnected') => void;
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
  private heartbeatTimer: number | null = null;
  private matchPollTimer: number | null = null;
  private unsubPresence: (() => void) | null = null;
  private unsubMyQueue: (() => void) | null = null;
  private unsubRoom: (() => void) | null = null;
  private unsubRoomMsgs: (() => void) | null = null;

  private currentQueueMode: RealtimeMode | null = null;
  private currentQueueInterest = '';
  private currentRoomId: string | null = null;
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

  start() {
    if (this.active) return;
    this.active = true;

    void this.writePresence();
    this.heartbeatTimer = window.setInterval(() => {
      void this.writePresence();
    }, HEARTBEAT_MS);

    const handlePageHide = () => {
      void deleteDoc(doc(db, 'liveQueues', this.profile.uid)).catch(() => {});
      void deleteDoc(doc(db, 'livePresence', this.profile.uid)).catch(() => {});
    };
    window.addEventListener('pagehide', handlePageHide);
    this.cleanupUnload = () => window.removeEventListener('pagehide', handlePageHide);

    const q = query(
      collection(db, 'livePresence'),
      where('status', 'in', ['online', 'waiting', 'chatting']),
      limit(300)
    );
    this.unsubPresence = onSnapshot(
      q,
      (snap) => {
        this.cb.onConnectionState?.(true);
        const now = Date.now();
        let online = 0;
        let globalWaiting = 0;
        let interestWaiting = 0;
        const onlineFriends = new Set<string>();

        snap.docs.forEach((d) => {
          const data = d.data() as {
            uid?: string;
            status?: string;
            queueMode?: string;
            lastSeenAt?: unknown;
          };
          const lastMs = toMs(data.lastSeenAt);
          if (lastMs && now - lastMs > PRESENCE_STALE_MS) return;
          online += 1;
          if (data.uid && this.friendUids.has(data.uid)) {
            onlineFriends.add(data.uid);
          }
          if (data.status === 'waiting') {
            if (data.queueMode === 'global') globalWaiting += 1;
            else if (data.queueMode === 'interest') interestWaiting += 1;
          }
        });

        this.cb.onPresence({
          onlineCount: Math.max(1, online),
          waitingCount: globalWaiting + interestWaiting,
          globalWaiting,
          interestWaiting,
        });
        this.cb.onOnlineFriends(onlineFriends);
      },
      (err) => {
        console.error('Firestore presence error:', err);
        this.cb.onConnectionState?.(false, 'Could not connect to live server. Retrying…');
      }
    );
  }

  private cleanupUnload: (() => void) | null = null;

  updateMeta(profile: PublicProfile, friendUids: Set<string>, blockedUids: Set<string>) {
    this.profile = profile;
    this.friendUids = friendUids;
    this.blockedUids = blockedUids;
    if (this.active) {
      void this.writePresence();
    }
  }

  private async writePresence() {
    if (!this.active) return;
    const status = this.currentRoomId ? 'chatting' : this.currentQueueMode ? 'waiting' : 'online';
    const queueMode = this.currentQueueMode || 'none';
    try {
      await setDoc(doc(db, 'livePresence', this.profile.uid), {
        uid: this.profile.uid,
        nickname: this.profile.nickname.slice(0, 24),
        status,
        queueMode,
        lastSeenAt: serverTimestamp(),
      });
    } catch {
      // non-fatal heartbeat failure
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
      this.lastPartnerUid = partner.uid;
      this.cb.onMatchFound(roomId, room.mode, partner, room.sharedInterest || '');
      void this.writePresence();
    } catch (err) {
      console.error('Enter room failed:', err);
      this.currentRoomId = null;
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
        this.cb.onConnectionState?.(false, 'Connection interrupted. Retrying…');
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
    void this.writePresence();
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

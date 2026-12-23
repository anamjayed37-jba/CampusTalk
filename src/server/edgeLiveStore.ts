import { checkSlang } from '../shared/slangFilter.ts';
import type { LivePresence, StrangerMessage, StrangerPartner } from '../types.ts';

const LIVE_STATE_CACHE_URL = 'https://campustalk-edge-store.internal/live-state-v1';
const PRESENCE_TTL_MS = 25_000; // Consider browser offline if no heartbeat for 25s
const ROOM_IDLE_TTL_MS = 120_000; // Clean up idle rooms after 2 min
const ENDED_NOTICE_TTL_MS = 30_000;
const SKIP_COOLDOWN_MS = 12_000;
const MAX_ROOM_MESSAGES = 200;

export type EdgeMatchMode = 'global' | 'interest';

export interface EdgeLiveUser {
  uid: string;
  nickname: string;
  university: string;
  universityKey: string;
  department: string;
  interests: string[];
  showUniversityInGlobal: boolean;
  showInterestsInGlobal: boolean;
  friendUids: string[];
  blockedUids: string[];
  queueMode: EdgeMatchMode | null;
  queueInterest: string;
  activeRoomId: string | null;
  lastPartnerUid: string;
  lastPartnerAt: number;
  lastSeenAt: number;
}

export interface EdgeLiveRoom {
  id: string;
  mode: EdgeMatchMode;
  sharedInterest: string;
  uids: [string, string];
  messages: StrangerMessage[];
  typing: Record<string, number>;
  endedBy?: { uid: string; reason: 'left' | 'disconnected' | 'blocked'; at: number };
  createdAt: number;
  updatedAt: number;
}

interface EdgeLiveSnapshotState {
  users: Record<string, EdgeLiveUser>;
  rooms: Record<string, EdgeLiveRoom>;
}

// Per-isolate memory cache + Cloudflare Cache API backing (single key = 1 subrequest)
let memoryState: EdgeLiveSnapshotState = { users: {}, rooms: {} };

function getEdgeCache(): Cache | null {
  try {
    const c = (globalThis as { caches?: { default?: Cache } }).caches?.default;
    return c || null;
  } catch {
    return null;
  }
}

async function readState(): Promise<EdgeLiveSnapshotState> {
  const cache = getEdgeCache();
  if (cache) {
    try {
      const hit = await cache.match(new Request(LIVE_STATE_CACHE_URL));
      if (hit) {
        const parsed = (await hit.json()) as EdgeLiveSnapshotState;
        if (parsed && typeof parsed === 'object' && parsed.users && parsed.rooms) {
          // Merge with memoryState keeping freshest lastSeenAt / updatedAt
          const mergedUsers: Record<string, EdgeLiveUser> = { ...parsed.users };
          for (const [uid, mu] of Object.entries(memoryState.users)) {
            const cu = mergedUsers[uid];
            if (!cu || mu.lastSeenAt >= cu.lastSeenAt) {
              mergedUsers[uid] = mu;
            }
          }
          const mergedRooms: Record<string, EdgeLiveRoom> = { ...parsed.rooms };
          for (const [rid, mr] of Object.entries(memoryState.rooms)) {
            const cr = mergedRooms[rid];
            if (!cr || mr.updatedAt >= cr.updatedAt) {
              mergedRooms[rid] = mr;
            }
          }
          memoryState = { users: mergedUsers, rooms: mergedRooms };
        }
      }
    } catch {
      // fall through to memoryState
    }
  }
  return memoryState;
}

async function writeState(state: EdgeLiveSnapshotState): Promise<void> {
  memoryState = state;
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    await cache.put(
      new Request(LIVE_STATE_CACHE_URL),
      new Response(JSON.stringify(state), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=120',
        },
      })
    );
  } catch {
    // ignore cache write errors gracefully
  }
}

function pruneState(state: EdgeLiveSnapshotState, now: number): void {
  for (const [uid, user] of Object.entries(state.users)) {
    if (!user || now - user.lastSeenAt > PRESENCE_TTL_MS) {
      if (user?.activeRoomId && state.rooms[user.activeRoomId]) {
        const room = state.rooms[user.activeRoomId];
        if (!room.endedBy) {
          room.endedBy = { uid, reason: 'disconnected', at: now };
          room.updatedAt = now;
        }
      }
      delete state.users[uid];
    }
  }

  for (const [rid, room] of Object.entries(state.rooms)) {
    if (!room) {
      delete state.rooms[rid];
      continue;
    }
    if (room.endedBy && now - room.endedBy.at > ENDED_NOTICE_TTL_MS) {
      delete state.rooms[rid];
      continue;
    }
    if (now - room.updatedAt > ROOM_IDLE_TTL_MS) {
      delete state.rooms[rid];
    }
  }
}

function findSharedInterest(a: EdgeLiveUser, b: EdgeLiveUser): string {
  const bSet = new Set(b.interests.map((x) => x.toLowerCase()));
  for (const item of a.interests) {
    if (bSet.has(item.toLowerCase())) return item;
  }
  const qa = a.queueInterest.toLowerCase();
  if (qa && qa !== 'any interest' && bSet.has(qa)) return a.queueInterest;
  const aSet = new Set(a.interests.map((x) => x.toLowerCase()));
  const qb = b.queueInterest.toLowerCase();
  if (qb && qb !== 'any interest' && aSet.has(qb)) return b.queueInterest;
  return '';
}

function canMatch(a: EdgeLiveUser, b: EdgeLiveUser, ignoreCooldown: boolean, now: number): boolean {
  // Differentiate strictly by unique browser-scoped UID — same student ID on 2 browsers = 2 distinct users!
  if (a.uid === b.uid) return false;
  if (!a.queueMode || !b.queueMode || a.queueMode !== b.queueMode) return false;
  if (a.activeRoomId || b.activeRoomId) return false;
  if (a.blockedUids.includes(b.uid) || b.blockedUids.includes(a.uid)) return false;

  if (!ignoreCooldown) {
    if (a.lastPartnerUid === b.uid && now - a.lastPartnerAt < SKIP_COOLDOWN_MS) return false;
    if (b.lastPartnerUid === a.uid && now - b.lastPartnerAt < SKIP_COOLDOWN_MS) return false;
  }

  if (a.queueMode === 'global') return true;

  if (!a.universityKey || !b.universityKey || a.universityKey !== b.universityKey) return false;
  const wantedA = a.queueInterest.toLowerCase();
  const wantedB = b.queueInterest.toLowerCase();
  const aSet = new Set(a.interests.map((x) => x.toLowerCase()));
  const bSet = new Set(b.interests.map((x) => x.toLowerCase()));
  if (wantedA && wantedA !== 'any interest' && !bSet.has(wantedA) && wantedB !== wantedA) return false;
  if (wantedB && wantedB !== 'any interest' && !aSet.has(wantedB) && wantedA !== wantedB) return false;
  if ((!wantedA || wantedA === 'any interest') && (!wantedB || wantedB === 'any interest')) {
    if (aSet.size > 0 && bSet.size > 0) {
      for (const item of aSet) {
        if (bSet.has(item)) return true;
      }
      return false;
    }
  }
  return true;
}

function buildPartnerPayload(partner: EdgeLiveUser, mode: EdgeMatchMode): StrangerPartner {
  const showUni = mode === 'interest' ? true : partner.showUniversityInGlobal;
  const showInt = mode === 'interest' ? true : partner.showInterestsInGlobal;
  return {
    uid: partner.uid,
    nickname: partner.nickname,
    university: showUni ? partner.university : '',
    department: showUni ? partner.department : '',
    interests: showInt ? partner.interests.slice(0, 8) : [],
    showUniversity: showUni,
    showInterests: showInt,
  };
}

function tryMatchUser(state: EdgeLiveSnapshotState, me: EdgeLiveUser, now: number): void {
  if (!me.queueMode || me.activeRoomId) return;
  const candidates = Object.values(state.users).filter(
    (u) => u.uid !== me.uid && u.queueMode === me.queueMode && !u.activeRoomId
  );
  if (candidates.length === 0) return;

  let chosen: EdgeLiveUser | null = null;
  let fallback: EdgeLiveUser | null = null;
  for (const cand of candidates) {
    if (canMatch(me, cand, false, now)) {
      chosen = cand;
      break;
    }
    if (!fallback && canMatch(me, cand, true, now)) {
      fallback = cand;
    }
  }
  const partner = chosen || (candidates.length === 1 && fallback ? fallback : null);
  if (!partner) return;

  const roomId = globalThis.crypto.randomUUID();
  const mode = me.queueMode;
  const shared = findSharedInterest(me, partner);

  me.queueMode = null;
  me.queueInterest = '';
  me.activeRoomId = roomId;
  me.lastPartnerUid = partner.uid;
  me.lastPartnerAt = now;

  partner.queueMode = null;
  partner.queueInterest = '';
  partner.activeRoomId = roomId;
  partner.lastPartnerUid = me.uid;
  partner.lastPartnerAt = now;

  state.rooms[roomId] = {
    id: roomId,
    mode,
    sharedInterest: shared,
    uids: [me.uid, partner.uid],
    messages: [],
    typing: {},
    createdAt: now,
    updatedAt: now,
  };
}

export interface LiveSyncAction {
  type: 'heartbeat' | 'queue:join' | 'queue:leave' | 'match:leave' | 'chat:message' | 'chat:typing';
  mode?: EdgeMatchMode;
  interest?: string;
  text?: string;
  isTyping?: boolean;
  reason?: 'left' | 'blocked';
}

export interface LiveSyncInput {
  uid: string;
  nickname: string;
  university: string;
  department: string;
  interests: string[];
  showUniversityInGlobal: boolean;
  showInterestsInGlobal: boolean;
  friendUids: string[];
  blockedUids: string[];
  action?: LiveSyncAction;
}

export interface LiveSyncResponse {
  presence: LivePresence;
  onlineFriendUids: string[];
  queueMode: EdgeMatchMode | null;
  match: {
    roomId: string;
    mode: EdgeMatchMode;
    sharedInterest: string;
    partner: StrangerPartner;
    messages: StrangerMessage[];
    partnerTyping: boolean;
  } | null;
  endedNotice: string;
  blockedReason: string;
}

export async function liveSyncTick(input: LiveSyncInput): Promise<LiveSyncResponse> {
  const now = Date.now();
  const state = await readState();
  pruneState(state, now);

  const prev = state.users[input.uid];
  const me: EdgeLiveUser = {
    uid: input.uid,
    nickname: input.nickname.slice(0, 24) || 'Student',
    university: input.university.slice(0, 120),
    universityKey: input.university.trim().toLowerCase(),
    department: input.department.slice(0, 100),
    interests: input.interests.slice(0, 20),
    showUniversityInGlobal: input.showUniversityInGlobal,
    showInterestsInGlobal: input.showInterestsInGlobal,
    friendUids: input.friendUids.slice(0, 100),
    blockedUids: input.blockedUids.slice(0, 100),
    queueMode: prev?.queueMode || null,
    queueInterest: prev?.queueInterest || '',
    activeRoomId: prev?.activeRoomId || null,
    lastPartnerUid: prev?.lastPartnerUid || '',
    lastPartnerAt: prev?.lastPartnerAt || 0,
    lastSeenAt: now,
  };
  state.users[me.uid] = me;

  // Ensure activeRoomId still points to a valid live room
  if (me.activeRoomId && !state.rooms[me.activeRoomId]) {
    me.activeRoomId = null;
  }

  let endedNotice = '';
  let blockedReason = '';

  const action = input.action;
  if (action?.type === 'queue:join') {
    // Cleanly end existing room if switching/skipping
    if (me.activeRoomId && state.rooms[me.activeRoomId]) {
      const oldRoom = state.rooms[me.activeRoomId];
      if (!oldRoom.endedBy) {
        oldRoom.endedBy = { uid: me.uid, reason: 'left', at: now };
        oldRoom.updatedAt = now;
      }
      me.activeRoomId = null;
    }
    me.queueMode = action.mode === 'interest' ? 'interest' : 'global';
    me.queueInterest = String(action.interest || '').trim().slice(0, 60);
    tryMatchUser(state, me, now);
  } else if (action?.type === 'queue:leave') {
    me.queueMode = null;
    me.queueInterest = '';
  } else if (action?.type === 'match:leave') {
    if (me.activeRoomId && state.rooms[me.activeRoomId]) {
      const room = state.rooms[me.activeRoomId];
      room.endedBy = {
        uid: me.uid,
        reason: action.reason === 'blocked' ? 'blocked' : 'left',
        at: now,
      };
      room.updatedAt = now;
    }
    me.activeRoomId = null;
    me.queueMode = null;
  } else if (action?.type === 'chat:message') {
    const cleanText = String(action.text || '').trim().slice(0, 800);
    if (cleanText) {
      const slang = checkSlang(cleanText);
      if (slang.blocked) {
        blockedReason = slang.reason || 'This message contains restricted language.';
      } else if (me.activeRoomId && state.rooms[me.activeRoomId]) {
        const room = state.rooms[me.activeRoomId];
        if (!room.endedBy) {
          room.messages.push({
            id: globalThis.crypto.randomUUID(),
            roomId: room.id,
            senderUid: me.uid,
            senderNickname: me.nickname,
            text: cleanText,
            timestamp: now,
          });
          if (room.messages.length > MAX_ROOM_MESSAGES) {
            room.messages = room.messages.slice(-MAX_ROOM_MESSAGES);
          }
          room.typing[me.uid] = 0;
          room.updatedAt = now;
        }
      }
    }
  } else if (action?.type === 'chat:typing') {
    if (me.activeRoomId && state.rooms[me.activeRoomId]) {
      const room = state.rooms[me.activeRoomId];
      if (!room.endedBy) {
        room.typing[me.uid] = action.isTyping ? now : 0;
        room.updatedAt = now;
      }
    }
  }

  // If still queued after action, attempt matching once more
  if (me.queueMode && !me.activeRoomId) {
    tryMatchUser(state, me, now);
  }

  let match: LiveSyncResponse['match'] = null;
  if (me.activeRoomId && state.rooms[me.activeRoomId]) {
    const room = state.rooms[me.activeRoomId];
    if (room.endedBy) {
      endedNotice =
        room.endedBy.reason === 'disconnected'
          ? 'The other student disconnected.'
          : 'Conversation ended. Click Find a stranger to meet someone new.';
      me.activeRoomId = null;
      delete state.rooms[room.id];
    } else {
      const partnerUid = room.uids[0] === me.uid ? room.uids[1] : room.uids[0];
      const partnerUser = state.users[partnerUid];
      if (!partnerUser) {
        endedNotice = 'The other student disconnected.';
        me.activeRoomId = null;
        delete state.rooms[room.id];
      } else {
        const seesShared =
          room.mode === 'interest' ||
          (partnerUser.showInterestsInGlobal && me.showInterestsInGlobal);
        const partnerTypingTs = room.typing[partnerUid] || 0;
        match = {
          roomId: room.id,
          mode: room.mode,
          sharedInterest: seesShared ? room.sharedInterest : '',
          partner: buildPartnerPayload(partnerUser, room.mode),
          messages: room.messages,
          partnerTyping: partnerTypingTs > 0 && now - partnerTypingTs < 4000,
        };
      }
    }
  }

  // Compute accurate presence counting every distinct browser UID separately
  let onlineCount = 0;
  let globalWaiting = 0;
  let interestWaiting = 0;
  const onlineFriendUids: string[] = [];
  const myFriends = new Set(me.friendUids);

  for (const u of Object.values(state.users)) {
    onlineCount += 1;
    if (u.queueMode === 'global') globalWaiting += 1;
    if (u.queueMode === 'interest') interestWaiting += 1;
    if (myFriends.has(u.uid)) onlineFriendUids.push(u.uid);
  }

  await writeState(state);

  return {
    presence: {
      onlineCount: Math.max(1, onlineCount),
      waitingCount: globalWaiting + interestWaiting,
      globalWaiting,
      interestWaiting,
    },
    onlineFriendUids,
    queueMode: me.queueMode,
    match,
    endedNotice,
    blockedReason,
  };
}

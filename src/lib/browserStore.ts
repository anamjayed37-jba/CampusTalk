import type {
  BlockedEntry,
  DirectMessage,
  FriendEntry,
  FriendRequest,
  PublicProfile,
  SessionInfo,
} from '../types';

const PREFIX = 'campustalk_local_v1_';
const KEY_PROFILE = `${PREFIX}profile`;
const KEY_SESSION = `${PREFIX}session`;
const KEY_SOCIAL = `${PREFIX}social`;
const KEY_BROWSER_ID = `${PREFIX}browser_id`;
const KEY_DM_PREFIX = `${PREFIX}dm_`;

let inMemoryBrowserId: string | null = null;

export function getOrCreateBrowserId(): string {
  if (inMemoryBrowserId) return inMemoryBrowserId;
  try {
    const existing = window.localStorage.getItem(KEY_BROWSER_ID);
    if (existing && /^[a-zA-Z0-9_-]{12,64}$/.test(existing)) {
      inMemoryBrowserId = existing;
      return existing;
    }
    const bytes = new Uint8Array(12);
    window.crypto.getRandomValues(bytes);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    const next = `br_${hex}`;
    inMemoryBrowserId = next;
    window.localStorage.setItem(KEY_BROWSER_ID, next);
    return next;
  } catch {
    if (!inMemoryBrowserId) {
      inMemoryBrowserId = `br_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    }
    return inMemoryBrowserId;
  }
}

export interface LocalSocialCache {
  friends: FriendEntry[];
  blocked: BlockedEntry[];
  incomingRequests: FriendRequest[];
  outgoingRequests: FriendRequest[];
}

function safeGet<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeSet(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function saveLocalIdentity(profile: PublicProfile, sessionInfo: SessionInfo) {
  safeSet(KEY_PROFILE, profile);
  safeSet(KEY_SESSION, sessionInfo);
}

export function saveLocalProfile(profile: PublicProfile) {
  safeSet(KEY_PROFILE, profile);
}

export function getLocalProfile(): PublicProfile | null {
  return safeGet<PublicProfile>(KEY_PROFILE);
}

export function getLocalSessionInfo(): SessionInfo | null {
  return safeGet<SessionInfo>(KEY_SESSION);
}

export function saveLocalSocial(social: LocalSocialCache) {
  safeSet(KEY_SOCIAL, social);
}

export function getLocalSocial(): LocalSocialCache | null {
  return safeGet<LocalSocialCache>(KEY_SOCIAL);
}

export function clearLocalSocial() {
  try {
    window.localStorage.removeItem(KEY_SOCIAL);
  } catch {
    // ignore
  }
}

export function saveLocalDmMessages(roomId: string, messages: DirectMessage[]) {
  if (!roomId) return;
  safeSet(`${KEY_DM_PREFIX}${roomId}`, messages);
}

export function getLocalDmMessages(roomId: string): DirectMessage[] {
  if (!roomId) return [];
  const list = safeGet<DirectMessage[]>(`${KEY_DM_PREFIX}${roomId}`);
  return Array.isArray(list) ? list : [];
}

export function clearLocalDmMessages(roomId: string) {
  if (!roomId) return;
  try {
    window.localStorage.removeItem(`${KEY_DM_PREFIX}${roomId}`);
  } catch {
    // ignore
  }
}

/**
 * Wipes all locally stored profile, friends, requests, blocked list,
 * and friend chat messages from this browser.
 */
export function clearAllBrowserData() {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PREFIX)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

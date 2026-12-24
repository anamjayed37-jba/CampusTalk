import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  BlockedEntry,
  DirectMessage,
  ForumMessage,
  FriendEntry,
  FriendRequest,
  PublicProfile,
  SessionInfo,
} from '../types.ts';
import { getSigningSecret } from './verifyIdCore.ts';

export const FORUM_RETENTION_MS = 24 * 60 * 60 * 1000; // 24 hours
export const MAX_MEDIA_BYTES = 2 * 1024 * 1024; // 2 MB max GIF/sticker
export const SESSION_COOKIE_NAME = 'ct_session';
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 1 year (lives until browser cookies are cleared)

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'campustalk-store.json');
const MEDIA_DIR = path.join(DATA_DIR, 'media');

export interface StoredSession {
  uid: string;
  browserId?: string;
  university: string;
  department: string;
  studyPeriod: string;
  graduationYear: number;
  verified: boolean;
  createdAt: number;
  updatedAt: number;
}

interface StoredDmRoom {
  participants: [string, string];
  lastMessage: string;
  lastSenderUid: string;
  createdAt: number;
  updatedAt: number;
  messages: DirectMessage[];
}

interface StoredReport {
  id: string;
  reporterUid: string;
  reportedUid: string;
  reportedNickname: string;
  reason: string;
  details: string;
  context: string;
  createdAt: number;
}

interface StoredMediaMeta {
  id: string;
  filename: string;
  mimeType: string;
  scope: 'forum' | 'dm';
  createdAt: number;
  expiresAt: number; // 0 for DM media while room exists
}

interface StoreData {
  signingSecret?: string;
  sessions: Record<string, StoredSession>; // uid -> verified browser session
  profiles: Record<string, PublicProfile>; // uid -> public profile
  friends: Record<string, Record<string, FriendEntry>>; // uid -> friendUid -> entry
  blocked: Record<string, Record<string, BlockedEntry>>; // uid -> blockedUid -> entry
  friendRequests: Record<string, FriendRequest>; // requestId -> request
  dmRooms: Record<string, StoredDmRoom>; // roomId -> room
  forumMessages: Record<string, ForumMessage[]>; // universitySlug -> messages (24h auto-reset)
  mediaIndex: Record<string, StoredMediaMeta>; // mediaId -> meta
  reports: StoredReport[];
}

function emptyStore(): StoreData {
  return {
    sessions: {},
    profiles: {},
    friends: {},
    blocked: {},
    friendRequests: {},
    dmRooms: {},
    forumMessages: {},
    mediaIndex: {},
    reports: [],
  };
}

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(MEDIA_DIR)) {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
  }
}

function loadStore(): StoreData {
  ensureDirs();
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<StoreData>;
      return {
        signingSecret: typeof raw.signingSecret === 'string' ? raw.signingSecret : undefined,
        sessions: raw.sessions || {},
        profiles: raw.profiles || {},
        friends: raw.friends || {},
        blocked: raw.blocked || {},
        friendRequests: raw.friendRequests || {},
        dmRooms: raw.dmRooms || {},
        forumMessages: raw.forumMessages || {},
        mediaIndex: raw.mediaIndex || {},
        reports: raw.reports || [],
      };
    }
  } catch (err) {
    console.error('[store] Failed to load store, starting fresh:', err);
  }
  return emptyStore();
}

export const store: StoreData = loadStore();

let saveTimer: NodeJS.Timeout | null = null;
let saveInFlight = false;
let saveDirty = false;

function writeStoreSync() {
  try {
    ensureDirs();
    const tmp = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store), 'utf8');
    fs.renameSync(tmp, STORE_PATH);
  } catch (err) {
    console.error('[store] Failed to save store:', err);
  }
}

async function writeStoreAsync() {
  if (saveInFlight) {
    saveDirty = true;
    return;
  }
  saveInFlight = true;
  try {
    ensureDirs();
    const tmp = `${STORE_PATH}.${process.pid}.tmp`;
    const serialized = JSON.stringify(store);
    await fs.promises.writeFile(tmp, serialized, 'utf8');
    await fs.promises.rename(tmp, STORE_PATH);
  } catch (err) {
    console.error('[store] Failed to save store asynchronously:', err);
  } finally {
    saveInFlight = false;
    if (saveDirty) {
      saveDirty = false;
      scheduleSave();
    }
  }
}

export function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void writeStoreAsync();
  }, 1000);
}

export function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  writeStoreSync();
}

export function isSafeObjectKey(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(val)) return false;
  return val !== '__proto__' && val !== 'constructor' && val !== 'prototype';
}

// ---------------------------------------------------------------------------
// Signed Browser Session Tokens (HMAC-SHA256) — zero password, zero email
// ---------------------------------------------------------------------------
export interface SessionPayload {
  uid: string;
  iat: number;
  exp: number;
}

export function getPersistentSigningSecret(): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv) return fromEnv;
  if (!store.signingSecret) {
    store.signingSecret = getSigningSecret();
    flushSave();
  }
  return store.signingSecret;
}

export function signSessionToken(uid: string): string {
  const now = Date.now();
  const payload: SessionPayload = {
    uid,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getPersistentSigningSecret())
    .update(`sess:${encoded}`)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getPersistentSigningSecret())
    .update(`sess:${encoded}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    if (!store.sessions[parsed.uid]) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = Object.create(null);
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      // Ignore malformed percent-encoding instead of throwing URIError
      result[key] = val;
    }
  }
  return result;
}

export function toSessionInfo(session: StoredSession): SessionInfo {
  return {
    studyPeriod: session.studyPeriod,
    graduationYear: session.graduationYear,
    verifiedAt: session.createdAt,
  };
}

export function buildDmRoomId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

/**
 * Completely wipes a browser session's profile, friendships, friend requests,
 * and DM history from this side when the user clears/resets their browser.
 */
export function wipeUserSessionData(uid: string) {
  delete store.sessions[uid];
  delete store.profiles[uid];
  delete store.blocked[uid];

  const myFriends = store.friends[uid] || {};
  for (const friendUid of Object.keys(myFriends)) {
    if (store.friends[friendUid]) {
      delete store.friends[friendUid][uid];
    }
  }
  delete store.friends[uid];

  for (const [reqId, req] of Object.entries(store.friendRequests)) {
    if (req.fromUid === uid || req.toUid === uid) {
      delete store.friendRequests[reqId];
    }
  }

  for (const [roomId, room] of Object.entries(store.dmRooms)) {
    if (room.participants.includes(uid)) {
      for (const m of room.messages) {
        const mid = extractMediaIdFromUrl(m.mediaUrl);
        if (mid) deleteMediaById(mid);
      }
      delete store.dmRooms[roomId];
    }
  }

  scheduleSave();
}

// ---------------------------------------------------------------------------
// Validated GIF / Sticker Media Storage (strict magic-byte + path confinement)
// ---------------------------------------------------------------------------
const MEDIA_EXT_BY_MIME: Record<string, string> = {
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/png': '.png',
  'image/jpeg': '.jpg',
};

export function validateStickerMagicBytes(buf: Buffer): string | null {
  if (buf.length < 12 || buf.length > MAX_MEDIA_BYTES) return null;
  const gifSig = buf.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') return 'image/gif';
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

export function saveValidatedMedia(
  dataUrlOrBase64: string,
  scope: 'forum' | 'dm'
): { mediaId: string; mediaUrl: string; mediaMime: string } | { error: string } {
  if (typeof dataUrlOrBase64 !== 'string' || !dataUrlOrBase64.trim()) {
    return { error: 'Invalid sticker or GIF data.' };
  }
  const cleanB64 = dataUrlOrBase64.includes(',') ? dataUrlOrBase64.split(',')[1] : dataUrlOrBase64;
  if (cleanB64.length > Math.ceil((MAX_MEDIA_BYTES * 4) / 3) + 64) {
    return { error: 'GIF or sticker must be under 2 MB.' };
  }
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length > MAX_MEDIA_BYTES) {
    return { error: 'GIF or sticker must be under 2 MB.' };
  }
  const mime = validateStickerMagicBytes(buf);
  if (!mime) {
    return {
      error:
        scope === 'forum'
          ? 'Only GIF files can be uploaded in University Forums. Images are not allowed.'
          : 'Only GIF, WebP, PNG, and JPG stickers are allowed.',
    };
  }
  if (scope === 'forum' && mime !== 'image/gif') {
    return {
      error: 'Only GIF files can be uploaded in University Forums. Images (PNG, JPG, WebP) are not allowed.',
    };
  }
  const ext = MEDIA_EXT_BY_MIME[mime] || '.bin';
  const mediaId = crypto.randomUUID().replace(/-/g, '');
  const filename = `${mediaId}${ext}`;
  const fullPath = path.resolve(MEDIA_DIR, filename);
  if (!fullPath.startsWith(MEDIA_DIR + path.sep)) {
    return { error: 'Invalid media path.' };
  }
  ensureDirs();
  fs.writeFileSync(fullPath, buf);

  const now = Date.now();
  store.mediaIndex[mediaId] = {
    id: mediaId,
    filename,
    mimeType: mime,
    scope,
    createdAt: now,
    expiresAt: scope === 'forum' ? now + FORUM_RETENTION_MS : 0,
  };
  scheduleSave();

  return {
    mediaId,
    mediaUrl: `/api/media/${mediaId}`,
    mediaMime: mime,
  };
}

export function resolveMediaFile(mediaId: string): { fullPath: string; mimeType: string } | null {
  if (!/^[a-f0-9]{16,64}$/.test(mediaId)) return null;
  const meta = store.mediaIndex[mediaId];
  if (!meta) return null;
  if (meta.expiresAt > 0 && Date.now() > meta.expiresAt) {
    deleteMediaById(mediaId);
    return null;
  }
  const fullPath = path.resolve(MEDIA_DIR, meta.filename);
  if (!fullPath.startsWith(MEDIA_DIR + path.sep)) return null;
  if (!fs.existsSync(fullPath)) return null;
  return { fullPath, mimeType: meta.mimeType };
}

export function deleteMediaById(mediaId: string) {
  const meta = store.mediaIndex[mediaId];
  if (!meta) return;
  delete store.mediaIndex[mediaId];
  const fullPath = path.resolve(MEDIA_DIR, meta.filename);
  if (fullPath.startsWith(MEDIA_DIR + path.sep) && fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // ignore
    }
  }
  scheduleSave();
}

export function extractMediaIdFromUrl(mediaUrl?: string): string | null {
  if (!mediaUrl || !mediaUrl.startsWith('/api/media/')) return null;
  const id = mediaUrl.slice('/api/media/'.length).trim();
  return /^[a-f0-9]{16,64}$/.test(id) ? id : null;
}

// ---------------------------------------------------------------------------
// 24-Hour Automatic Forum Reset & Expired Media Cleanup
// ---------------------------------------------------------------------------
export function pruneExpiredForumMessages(): number {
  const now = Date.now();
  let removed = 0;
  for (const [slug, msgs] of Object.entries(store.forumMessages)) {
    const kept: ForumMessage[] = [];
    for (const m of msgs) {
      if (now >= m.expiresAt || now - m.createdAt >= FORUM_RETENTION_MS) {
        removed += 1;
        const mid = extractMediaIdFromUrl(m.mediaUrl);
        if (mid) deleteMediaById(mid);
      } else {
        kept.push(m);
      }
    }
    if (kept.length === 0) {
      delete store.forumMessages[slug];
    } else if (kept.length !== msgs.length) {
      store.forumMessages[slug] = kept;
    }
  }

  for (const [mid, meta] of Object.entries(store.mediaIndex)) {
    if (meta.expiresAt > 0 && now >= meta.expiresAt) {
      deleteMediaById(mid);
    }
  }

  const reqCutoff = now - 7 * 24 * 60 * 60 * 1000;
  for (const [reqId, fReq] of Object.entries(store.friendRequests)) {
    if (!fReq || (fReq.status !== 'pending' && (fReq.updatedAt || 0) < reqCutoff)) {
      delete store.friendRequests[reqId];
      removed += 1;
    }
  }

  if (store.reports.length > 5000) {
    store.reports = store.reports.slice(-5000);
    removed += 1;
  }

  if (removed > 0) {
    scheduleSave();
  }
  return removed;
}

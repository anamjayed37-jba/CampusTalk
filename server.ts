import http from 'http';
import { resolveIceServers } from './src/shared/rtcIce';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import express from 'express';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { checkSlang } from './src/shared/slangFilter.ts';
import { decodeActivity } from './src/shared/chatActivities.ts';
import { UNIVERSITY_DIRECTORY } from './src/shared/universities.ts';
import {
  SlidingRateLimiter,
  cleanupVerifyCache,
  isOriginAllowed,
  sharedVerifyLimiter,
  verifyStudentIdRequest,
  verifyVerificationToken,
} from './src/server/verifyIdCore.ts';
import {
  FORUM_RETENTION_MS,
  SESSION_COOKIE_NAME,
  buildDmRoomId,
  deleteMediaById,
  extractMediaIdFromUrl,
  flushSave,
  getPersistentSigningSecret,
  isSafeObjectKey,
  parseCookies,
  pruneExpiredForumMessages,
  resolveMediaFile,
  saveValidatedMedia,
  scheduleSave,
  signSessionToken,
  store,
  toSessionInfo,
  verifySessionToken,
  wipeUserSessionData,
} from './src/server/authStore.ts';
import type {
  DirectMessage,
  ForumMessage,
  FriendRequest,
  PublicProfile,
} from './src/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_WS_PAYLOAD_BYTES = 16 * 1024;
const MAX_TOTAL_WS_CLIENTS = 50_000;
const MAX_WS_PER_IP = 1_000;
const PRESENCE_BROADCAST_INTERVAL_MS = 450;
const HEARTBEAT_INTERVAL_MS = 30_000;
const SKIP_COOLDOWN_MS = 12_000;

const VALID_UNIVERSITY_SLUGS = new Set(UNIVERSITY_DIRECTORY.map((u) => u.slug));
const VALID_REPORT_REASONS = new Set([
  'Harassment',
  'Inappropriate behavior',
  'Spam',
  'Fake student',
  'Other',
]);

// Global crash protection
process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[server] uncaughtException:', err);
});

process.on('SIGINT', () => {
  flushSave();
  process.exit(0);
});
process.on('SIGTERM', () => {
  flushSave();
  process.exit(0);
});

// Prune expired 24h forum messages & ensure persistent signing secret at boot
pruneExpiredForumMessages();
getPersistentSigningSecret();
const forumCleanupTimer = setInterval(() => {
  const removed = pruneExpiredForumMessages();
  if (removed > 0) {
    console.log(`[forums] Auto-reset pruned ${removed} expired message(s) (>24h old).`);
  }
}, 5 * 60_000);

function getClientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function isSameOrigin(req: http.IncomingMessage): boolean {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') return false;
  return isOriginAllowed(
    typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
    typeof req.headers.host === 'string' ? req.headers.host : undefined,
    typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : undefined
  );
}

// WebSocket upgrades inside embedded iframes (e.g. preview frames) or mobile WebViews
// send Sec-Fetch-Site: cross-site even when Origin strictly matches our exact host.
// Validate Origin against Host / X-Forwarded-Host / allowlist so evil origins stay blocked (403).
function isWsOriginAllowed(req: http.IncomingMessage): boolean {
  return isOriginAllowed(
    typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
    typeof req.headers.host === 'string' ? req.headers.host : undefined,
    typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : undefined
  );
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isHttpsRequest(req: express.Request): boolean {
  return req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

function setSessionCookie(req: express.Request, res: express.Response, token: string) {
  const maxAge = 365 * 24 * 60 * 60; // Lives until the user clears browser cookies
  const securePart = isHttpsRequest(req) ? '; Secure; SameSite=None; Partitioned' : '; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly${securePart}`
  );
}

function clearSessionCookie(req: express.Request, res: express.Response) {
  const securePart = isHttpsRequest(req) ? '; Secure; SameSite=None; Partitioned' : '; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly${securePart}`
  );
}

function extractSessionToken(req: http.IncomingMessage): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t && t.length <= 2048) return t;
    return null;
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME] || null;
  if (cookieToken && cookieToken.length > 2048) return null;
  return cookieToken;
}

const authRateLimiter = new SlidingRateLimiter();
const mediaRateLimiter = new SlidingRateLimiter();
const generalReadLimiter = new SlidingRateLimiter();
const socialRateLimiter = new SlidingRateLimiter();

// ---------------------------------------------------------------------------
// Express App
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self)');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (req.path.startsWith('/api/') && !req.path.startsWith('/api/media/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

const standardJsonParser = express.json({ limit: '128kb' });
const largeJsonParser = express.json({ limit: '14mb' });
const LARGE_JSON_ROUTE_RE = /^\/api\/(?:verify-id|dm\/[^/]+\/messages|forums\/[^/]+\/messages)\/?$/;

app.use((req, res, next) => {
  if (req.method === 'POST' && LARGE_JSON_ROUTE_RE.test(req.path)) {
    return largeJsonParser(req, res, next);
  }
  return standardJsonParser(req, res, next);
});

app.use(
  (
    err: { type?: string; status?: number; message?: string },
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Payload is too large. Please pick a smaller image or GIF.' });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    if (req.path.startsWith('/api')) {
      console.error('[api] Unhandled error:', err?.message || err);
      return res.status(err?.status && err.status >= 400 ? err.status : 500).json({
        error: 'Something went wrong on the server. Please try again.',
      });
    }
    next(err);
  }
);

// Explicit CORS (only reflects allowlisted origins)
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && isSameOrigin(req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

// Middleware for authenticated routes
interface AuthedRequest extends express.Request {
  authUid?: string;
}

function requireAuth(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  if (req.method !== 'GET' && req.method !== 'HEAD' && !isSameOrigin(req)) {
    return res.status(403).json({ error: 'Cross-origin request rejected.' });
  }
  const token = extractSessionToken(req);
  const session = verifySessionToken(token);
  if (!session) {
    return res.status(401).json({ error: 'Please scan your Student ID card to enter CampusTalk.' });
  }
  req.authUid = session.uid;
  next();
}

// Health & Presence
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, uptime: Math.floor(process.uptime()) });
});

app.get('/api/presence', (req, res) => {
  const ip = getClientIp(req);
  if (!generalReadLimiter.allow(`presence:${ip}`, 1_500, 60_000)) {
    return res.status(429).json({ error: 'Too many requests. Please slow down.' });
  }
  res.json(getPresenceSnapshot());
});

// WebRTC ICE server config (STUN, plus TURN when its env vars are set)
app.get('/api/rtc-config', async (req, res) => {
  const ip = getClientIp(req);
  if (!generalReadLimiter.allow(`rtccfg:${ip}`, 600, 60_000)) {
    return res.status(429).json({ error: 'Too many requests. Please slow down.' });
  }
  res.setHeader('Cache-Control', 'no-store');
  const config = await resolveIceServers(process.env);
  res.json({ ...config, relayFallbackPath: '/ws-voice' });
});

// Fast Student ID Verification (English + Bangla)
app.post('/api/verify-id', async (req, res) => {
  if (!isSameOrigin(req)) {
    return res.status(403).json({ error: 'Cross-origin verification requests are not allowed.' });
  }
  const outcome = await verifyStudentIdRequest({
    imageBase64: req.body?.imageBase64,
    mimeType: req.body?.mimeType,
    clientIp: getClientIp(req),
    sessionSecret: getPersistentSigningSecret(),
  });
  return res.status(outcome.status).json(outcome.body);
});

// ---------------------------------------------------------------------------
// Passwordless Student ID Entry (Browser-Scoped Session — No Email, No Password)
// ---------------------------------------------------------------------------
app.post('/api/auth/enter', async (req, res) => {
  if (!isSameOrigin(req)) {
    return res.status(403).json({ error: 'Cross-origin request rejected.' });
  }
  const ip = getClientIp(req);
  if (!authRateLimiter.allow(`enter:${ip}`, 600, 10 * 60_000)) {
    return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
  }

  const verificationToken = String(req.body?.verificationToken || '');
  const verifiedPayload = await verifyVerificationToken(
    verificationToken,
    getPersistentSigningSecret()
  );
  if (!verifiedPayload) {
    return res.status(400).json({
      error: 'Student ID check expired or missing. Please scan your Student ID card again.',
    });
  }

  const rawBrowserId = typeof req.body?.browserId === 'string' ? req.body.browserId.trim() : '';
  const requestedBrowserId = /^[a-zA-Z0-9_-]{12,64}$/.test(rawBrowserId) ? rawBrowserId : '';

  const existingToken = extractSessionToken(req);
  const existingVerified = verifySessionToken(existingToken);
  const existingSession = existingVerified ? store.sessions[existingVerified.uid] : undefined;
  const existingProfile = existingVerified ? store.profiles[existingVerified.uid] : undefined;

  // Same browser keeps its existing identity; any different browser/device ALWAYS gets a distinct identity
  const isSameBrowser = Boolean(
    existingVerified &&
      existingSession &&
      existingProfile &&
      (!existingSession.browserId ||
        !requestedBrowserId ||
        existingSession.browserId === requestedBrowserId)
  );

  const requestedNickname = String(req.body?.nickname || '').trim().slice(0, 24);
  if (requestedNickname && requestedNickname.length < 2) {
    return res.status(400).json({ error: 'Choose an anonymous nickname (2–24 characters).' });
  }
  if (requestedNickname && checkSlang(requestedNickname).blocked) {
    return res.status(400).json({ error: 'Nickname contains restricted language. Please choose another.' });
  }

  const cleanNickname =
    requestedNickname ||
    (isSameBrowser && existingProfile?.nickname ? existingProfile.nickname : '') ||
    `Student${crypto.randomInt(1000, 9999)}`;

  const chosenDept = String(
    req.body?.department ||
      req.body?.program ||
      verifiedPayload.department ||
      (isSameBrowser ? existingProfile?.department : '') ||
      'Other'
  )
    .trim()
    .slice(0, 100);

  const uid = isSameBrowser ? existingVerified!.uid : crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  const browserId =
    requestedBrowserId || (isSameBrowser && existingSession?.browserId ? existingSession.browserId : `br_${uid}`);
  const now = Date.now();

  const session = {
    uid,
    browserId,
    university: verifiedPayload.university.slice(0, 120),
    department: chosenDept || 'Other',
    studyPeriod: verifiedPayload.studyPeriod.slice(0, 60),
    graduationYear: verifiedPayload.graduationYear,
    verified: true,
    createdAt: isSameBrowser && existingSession ? existingSession.createdAt : now,
    updatedAt: now,
  };

  const profile: PublicProfile = {
    ...(isSameBrowser && existingProfile ? existingProfile : {}),
    uid,
    nickname: cleanNickname,
    university: session.university,
    department: session.department,
    bio: isSameBrowser && existingProfile ? existingProfile.bio : '',
    interests: isSameBrowser && existingProfile ? existingProfile.interests : [],
    customInterests: isSameBrowser && existingProfile ? existingProfile.customInterests : [],
    showUniversityInGlobal: isSameBrowser && existingProfile ? Boolean(existingProfile.showUniversityInGlobal) : false,
    showInterestsInGlobal: isSameBrowser && existingProfile ? Boolean(existingProfile.showInterestsInGlobal) : false,
    showUniversityInVoice: isSameBrowser && existingProfile ? Boolean(existingProfile.showUniversityInVoice) : false,
    showDepartmentInVoice: isSameBrowser && existingProfile ? Boolean(existingProfile.showDepartmentInVoice) : false,
    showInterestsInVoice: isSameBrowser && existingProfile ? Boolean(existingProfile.showInterestsInVoice) : false,
    verified: true,
    createdAt: isSameBrowser && existingProfile?.createdAt ? existingProfile.createdAt : now,
    updatedAt: now,
  };

  store.sessions[uid] = session;
  store.profiles[uid] = profile;
  if (!store.friends[uid]) store.friends[uid] = {};
  if (!store.blocked[uid]) store.blocked[uid] = {};
  scheduleSave();

  const token = signSessionToken(uid);
  setSessionCookie(req, res, token);

  return res.status(isSameBrowser ? 200 : 201).json({
    sessionToken: token,
    profile,
    sessionInfo: toSessionInfo(session),
    reusedBrowserIdentity: isSameBrowser,
  });
});

app.post('/api/auth/reset', (req, res) => {
  if (!isSameOrigin(req)) {
    return res.status(403).json({ error: 'Cross-origin request rejected.' });
  }
  const token = extractSessionToken(req);
  const verified = verifySessionToken(token);
  if (verified) {
    wipeUserSessionData(verified.uid);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  const session = store.sessions[uid];
  const profile = store.profiles[uid];
  if (!session || !profile) {
    return res.status(404).json({ error: 'Session not found.' });
  }
  const token = extractSessionToken(req) || signSessionToken(uid);
  res.json({
    sessionToken: token,
    profile,
    sessionInfo: toSessionInfo(session),
  });
});

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
app.put('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  if (!socialRateLimiter.allow(`profile:${uid}`, 20, 60_000)) {
    return res.status(429).json({ error: 'Too many profile updates. Please wait a moment.' });
  }
  const existing = store.profiles[uid];
  const account = store.sessions[uid];
  if (!existing || !account) return res.status(404).json({ error: 'Profile not found.' });

  const nickname = String(req.body?.nickname ?? existing.nickname).trim().slice(0, 24);
  if (nickname.length < 2) {
    return res.status(400).json({ error: 'Anonymous nickname must be between 2 and 24 characters.' });
  }
  if (checkSlang(nickname).blocked) {
    return res.status(400).json({ error: 'Nickname contains restricted language.' });
  }

  const bio = String(req.body?.bio ?? existing.bio).trim().slice(0, 280);
  if (checkSlang(bio).blocked) {
    return res.status(400).json({ error: 'Bio contains restricted language.' });
  }

  const MAX_TOTAL_INTERESTS = 8;
  const rawCustom = Array.isArray(req.body?.customInterests) ? req.body.customInterests : existing.customInterests;
  const customInterests: string[] = [];
  for (const item of rawCustom) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 32);
    if (!clean) continue;
    if (checkSlang(clean).blocked) {
      return res.status(400).json({ error: 'One of your custom hobbies contains restricted language.' });
    }
    if (!customInterests.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      customInterests.push(clean);
    }
    if (customInterests.length >= MAX_TOTAL_INTERESTS) break;
  }

  const rawInterests = Array.isArray(req.body?.interests) ? req.body.interests : existing.interests;
  const seenPreset = new Set<string>();
  const dedupPreset: string[] = [];
  for (const item of rawInterests) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 40);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seenPreset.has(key) || customInterests.some((c) => c.toLowerCase() === key)) continue;
    seenPreset.add(key);
    dedupPreset.push(clean);
  }
  const remainingSlots = Math.max(0, MAX_TOTAL_INTERESTS - customInterests.length);
  const interests = dedupPreset.slice(0, remainingSlots);

  const university = String(req.body?.university ?? existing.university).trim().slice(0, 120) || existing.university;
  const department = String(req.body?.department ?? existing.department).trim().slice(0, 100);

  const nextProfile: PublicProfile = {
    ...existing,
    nickname,
    university,
    department,
    bio,
    interests,
    customInterests,
    showUniversityInGlobal: Boolean(req.body?.showUniversityInGlobal),
    showInterestsInGlobal: Boolean(req.body?.showInterestsInGlobal),
    showUniversityInVoice:
      req.body?.showUniversityInVoice !== undefined
        ? Boolean(req.body.showUniversityInVoice)
        : Boolean(existing.showUniversityInVoice),
    showDepartmentInVoice:
      req.body?.showDepartmentInVoice !== undefined
        ? Boolean(req.body.showDepartmentInVoice)
        : Boolean(existing.showDepartmentInVoice),
    showInterestsInVoice:
      req.body?.showInterestsInVoice !== undefined
        ? Boolean(req.body.showInterestsInVoice)
        : Boolean(existing.showInterestsInVoice),
    updatedAt: Date.now(),
  };

  store.profiles[uid] = nextProfile;
  account.university = university;
  account.department = department;
  account.updatedAt = Date.now();
  scheduleSave();

  res.json({ profile: nextProfile });
});

// ---------------------------------------------------------------------------
// Social: Friends, Requests, Blocked Users, Reports
// ---------------------------------------------------------------------------
function buildSocialSnapshot(uid: string) {
  const friendsMap = store.friends[uid] || {};
  const blockedMap = store.blocked[uid] || {};
  const friends = Object.values(friendsMap).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const blocked = Object.values(blockedMap).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  const incomingRequests: FriendRequest[] = [];
  const outgoingRequests: FriendRequest[] = [];
  for (const r of Object.values(store.friendRequests)) {
    if (r.status !== 'pending') continue;
    if (r.toUid === uid) incomingRequests.push(r);
    else if (r.fromUid === uid) outgoingRequests.push(r);
  }
  return { friends, blocked, incomingRequests, outgoingRequests };
}

function pushSocialUpdateToUid(targetUid: string) {
  const socks = onlineUidSockets.get(targetUid);
  if (!socks) return;
  const payload = JSON.stringify({ type: 'social:updated' });
  for (const cid of socks) {
    const c = clients.get(cid);
    if (c) safeSendRaw(c.ws, payload);
  }
}

app.get('/api/social', requireAuth, (req: AuthedRequest, res) => {
  res.json(buildSocialSnapshot(req.authUid!));
});

app.post('/api/friend-requests', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  if (!socialRateLimiter.allow(`freq:${uid}`, 30, 60_000)) {
    return res.status(429).json({ error: 'Too many friend requests. Please wait a moment.' });
  }
  const toUid = String(req.body?.toUid || '').trim();
  const sharedInterest = String(req.body?.sharedInterest || '').trim().slice(0, 60);

  if (!isSafeObjectKey(toUid) || toUid === uid || !hasOwn(store.profiles, toUid)) {
    return res.status(400).json({ error: 'Invalid user.' });
  }
  if (store.blocked[uid]?.[toUid] || store.blocked[toUid]?.[uid]) {
    return res.status(403).json({ error: 'Cannot send a friend request to this user.' });
  }
  if (store.friends[uid]?.[toUid]) {
    return res.json({ ok: true, alreadyFriends: true });
  }

  const fromProfile = store.profiles[uid];
  const toProfile = store.profiles[toUid];
  const reqId = `${uid}_${toUid}`;
  const now = Date.now();
  const friendReq: FriendRequest = {
    id: reqId,
    fromUid: uid,
    toUid,
    fromNickname: fromProfile.nickname,
    fromUniversity: fromProfile.university,
    toNickname: toProfile.nickname,
    toUniversity: toProfile.university,
    sharedInterest,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  store.friendRequests[reqId] = friendReq;
  scheduleSave();

  pushSocialUpdateToUid(toUid);
  pushSocialUpdateToUid(uid);
  res.status(201).json({ ok: true, request: friendReq });
});

app.post('/api/friend-requests/:id/accept', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  const requestId = req.params.id;
  if (!isSafeObjectKey(requestId) || !hasOwn(store.friendRequests, requestId)) {
    return res.status(404).json({ error: 'Friend request not found.' });
  }
  const fReq = store.friendRequests[requestId];
  if (!fReq || fReq.toUid !== uid || fReq.status !== 'pending') {
    return res.status(404).json({ error: 'Friend request not found.' });
  }

  const now = Date.now();
  const roomId = buildDmRoomId(fReq.fromUid, fReq.toUid);
  fReq.status = 'accepted';
  fReq.updatedAt = now;

  if (!store.dmRooms[roomId]) {
    const participants = [fReq.fromUid, fReq.toUid].sort() as [string, string];
    store.dmRooms[roomId] = {
      participants,
      lastMessage: 'You are now friends. Say hello!',
      lastSenderUid: uid,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
  }

  const myProfile = store.profiles[uid];
  const otherProfile = store.profiles[fReq.fromUid];
  if (!store.friends[uid]) store.friends[uid] = {};
  if (!store.friends[fReq.fromUid]) store.friends[fReq.fromUid] = {};

  store.friends[uid][fReq.fromUid] = {
    uid: fReq.fromUid,
    nickname: otherProfile?.nickname || fReq.fromNickname,
    university: otherProfile?.university || fReq.fromUniversity,
    department: otherProfile?.department || '',
    roomId,
    createdAt: now,
  };
  store.friends[fReq.fromUid][uid] = {
    uid,
    nickname: myProfile?.nickname || fReq.toNickname,
    university: myProfile?.university || fReq.toUniversity,
    department: myProfile?.department || '',
    roomId,
    createdAt: now,
  };
  scheduleSave();

  pushSocialUpdateToUid(fReq.fromUid);
  pushSocialUpdateToUid(uid);
  res.json({ ok: true, social: buildSocialSnapshot(uid) });
});

app.post('/api/friend-requests/:id/decline', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  const requestId = req.params.id;
  if (!isSafeObjectKey(requestId) || !hasOwn(store.friendRequests, requestId)) {
    return res.status(404).json({ error: 'Friend request not found.' });
  }
  const fReq = store.friendRequests[requestId];
  if (!fReq || fReq.toUid !== uid) {
    return res.status(404).json({ error: 'Friend request not found.' });
  }
  fReq.status = 'declined';
  fReq.updatedAt = Date.now();
  scheduleSave();
  pushSocialUpdateToUid(fReq.fromUid);
  pushSocialUpdateToUid(uid);
  res.json({ ok: true });
});

app.delete('/api/friend-requests/:id', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  const requestId = req.params.id;
  if (!isSafeObjectKey(requestId) || !hasOwn(store.friendRequests, requestId)) {
    return res.status(404).json({ error: 'Friend request not found.' });
  }
  const fReq = store.friendRequests[requestId];
  if (!fReq || (fReq.fromUid !== uid && fReq.toUid !== uid)) {
    return res.status(404).json({ error: 'Friend request not found.' });
  }
  delete store.friendRequests[requestId];
  scheduleSave();
  pushSocialUpdateToUid(fReq.fromUid);
  pushSocialUpdateToUid(fReq.toUid);
  res.json({ ok: true });
});

app.delete('/api/friends/:friendUid', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  const friendUid = req.params.friendUid;
  if (!isSafeObjectKey(friendUid)) {
    return res.status(400).json({ error: 'Invalid user.' });
  }
  if (store.friends[uid] && hasOwn(store.friends[uid], friendUid)) delete store.friends[uid][friendUid];
  if (hasOwn(store.friends, friendUid) && store.friends[friendUid] && hasOwn(store.friends[friendUid], uid)) {
    delete store.friends[friendUid][uid];
  }
  scheduleSave();
  pushSocialUpdateToUid(friendUid);
  pushSocialUpdateToUid(uid);
  res.json({ ok: true });
});

app.post('/api/blocked', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  if (!socialRateLimiter.allow(`block:${uid}`, 40, 60_000)) {
    return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
  }
  const targetUid = String(req.body?.targetUid || '').trim();
  if (!isSafeObjectKey(targetUid) || targetUid === uid) {
    return res.status(400).json({ error: 'Invalid user.' });
  }
  const targetNickname = String(
    req.body?.targetNickname || (hasOwn(store.profiles, targetUid) ? store.profiles[targetUid]?.nickname : '') || 'Student'
  ).slice(0, 24);
  if (!store.blocked[uid]) store.blocked[uid] = {};
  store.blocked[uid][targetUid] = {
    uid: targetUid,
    nickname: targetNickname,
    createdAt: Date.now(),
  };
  if (store.friends[uid] && hasOwn(store.friends[uid], targetUid)) delete store.friends[uid][targetUid];
  if (hasOwn(store.friends, targetUid) && store.friends[targetUid] && hasOwn(store.friends[targetUid], uid)) {
    delete store.friends[targetUid][uid];
  }
  scheduleSave();

  pushSocialUpdateToUid(targetUid);
  pushSocialUpdateToUid(uid);
  res.json({ ok: true });
});

app.delete('/api/blocked/:blockedUid', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  const blockedUid = req.params.blockedUid;
  if (!isSafeObjectKey(blockedUid)) {
    return res.status(400).json({ error: 'Invalid user.' });
  }
  if (store.blocked[uid] && hasOwn(store.blocked[uid], blockedUid)) delete store.blocked[uid][blockedUid];
  scheduleSave();
  res.json({ ok: true });
});

app.post('/api/reports', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  if (!socialRateLimiter.allow(`report:${uid}`, 15, 60_000)) {
    return res.status(429).json({ error: 'Too many reports submitted. Please wait a moment.' });
  }
  const reportedUid = String(req.body?.reportedUid || '').trim();
  const reason = String(req.body?.reason || 'Other');
  const details = String(req.body?.details || '').trim().slice(0, 400);
  const context = ['global', 'interest', 'forums', 'friends'].includes(req.body?.context)
    ? req.body.context
    : 'global';
  if (!isSafeObjectKey(reportedUid) || reportedUid === uid) {
    return res.status(400).json({ error: 'Invalid report target.' });
  }
  if (!VALID_REPORT_REASONS.has(reason)) {
    return res.status(400).json({ error: 'Invalid report reason.' });
  }
  store.reports.push({
    id: crypto.randomUUID(),
    reporterUid: uid,
    reportedUid,
    reportedNickname: String(req.body?.reportedNickname || 'Student').slice(0, 24),
    reason,
    details,
    context,
    createdAt: Date.now(),
  });
  if (store.reports.length > 5000) {
    store.reports = store.reports.slice(-5000);
  }
  scheduleSave();
  res.status(201).json({ ok: true });
});

// ---------------------------------------------------------------------------
// Permanent Private Friend Direct Messages (stay forever until user deletes!)
// ---------------------------------------------------------------------------
function ensureRoomParticipant(roomId: string, uid: string): { ok: true; room: typeof store.dmRooms[string] } | { ok: false; status: number; error: string } {
  if (!isSafeObjectKey(roomId) || !hasOwn(store.dmRooms, roomId)) {
    return { ok: false, status: 404, error: 'Conversation not found.' };
  }
  const room = store.dmRooms[roomId];
  if (!room) {
    return { ok: false, status: 404, error: 'Conversation not found.' };
  }
  if (!room.participants.includes(uid)) {
    return { ok: false, status: 403, error: 'Access denied.' };
  }
  return { ok: true, room };
}

function pushDmEventToParticipants(roomId: string, participants: [string, string], payload: Record<string, unknown>) {
  const serialized = JSON.stringify({ ...payload, roomId });
  for (const pid of participants) {
    const socks = onlineUidSockets.get(pid);
    if (!socks) continue;
    for (const cid of socks) {
      const c = clients.get(cid);
      if (c) safeSendRaw(c.ws, serialized);
    }
  }
}

app.get('/api/dm/:roomId', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  if (!generalReadLimiter.allow(`dmread:${uid}`, 60, 60_000)) {
    return res.status(429).json({ error: 'Too many requests. Please slow down.' });
  }
  const check = ensureRoomParticipant(req.params.roomId, uid);
  if (!check.ok) return res.status(check.status).json({ error: check.error });
  res.json({
    roomId: req.params.roomId,
    messages: check.room.messages.slice(-200),
  });
});

app.post('/api/dm/:roomId/messages', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  if (!mediaRateLimiter.allow(`dm:${uid}`, 30, 10_000)) {
    return res.status(429).json({ error: 'You are sending messages too quickly.' });
  }
  const check = ensureRoomParticipant(req.params.roomId, uid);
  if (!check.ok) return res.status(check.status).json({ error: check.error });

  const text = String(req.body?.text || '').trim().slice(0, 800);
  const mediaBase64 = typeof req.body?.mediaBase64 === 'string' ? req.body.mediaBase64 : '';

  if (!text && !mediaBase64) {
    return res.status(400).json({ error: 'Write a message or attach a GIF/sticker.' });
  }
  if (text) {
    const act = decodeActivity(text);
    if (act) {
      if (act.t === 'poll' || act.t === 'poll_v') {
        return res.status(400).json({ error: 'Polls are only available inside university forums.' });
      }
      if (act.t === 'tod') {
        const slang = checkSlang(`${act.q} ${act.a || ''}`);
        if (slang.blocked) {
          return res.status(400).json({ error: slang.reason || 'This prompt contains restricted language.' });
        }
      }
    } else {
      const slang = checkSlang(text);
      if (slang.blocked) {
        return res.status(400).json({ error: slang.reason || 'This message contains restricted language.' });
      }
    }
  }

  let mediaUrl: string | undefined;
  let mediaMime: string | undefined;
  if (mediaBase64) {
    const saved = saveValidatedMedia(mediaBase64, 'dm');
    if ('error' in saved) {
      return res.status(400).json({ error: saved.error });
    }
    mediaUrl = saved.mediaUrl;
    mediaMime = saved.mediaMime;
  }

  const profile = store.profiles[uid];
  const msg: DirectMessage = {
    id: crypto.randomUUID(),
    senderUid: uid,
    senderNickname: profile?.nickname || 'Student',
    text,
    ...(mediaUrl ? { mediaUrl, mediaMime } : {}),
    createdAt: Date.now(),
  };

  check.room.messages.push(msg);
  if (check.room.messages.length > 500) {
    const dropped = check.room.messages.splice(0, check.room.messages.length - 500);
    for (const d of dropped) {
      const mid = extractMediaIdFromUrl(d.mediaUrl);
      if (mid) deleteMediaById(mid);
    }
  }
  check.room.lastMessage = text || '[GIF/Sticker]';
  check.room.lastSenderUid = uid;
  check.room.updatedAt = msg.createdAt;
  scheduleSave();

  pushDmEventToParticipants(req.params.roomId, check.room.participants, {
    type: 'dm:message',
    message: msg,
  });

  res.status(201).json({ message: msg });
});

app.delete('/api/dm/:roomId/messages/:messageId', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  const check = ensureRoomParticipant(req.params.roomId, uid);
  if (!check.ok) return res.status(check.status).json({ error: check.error });

  const idx = check.room.messages.findIndex((m) => m.id === req.params.messageId);
  if (idx === -1) return res.status(404).json({ error: 'Message not found.' });

  const target = check.room.messages[idx];
  if (target.senderUid !== uid) {
    return res.status(403).json({ error: 'You can only delete your own messages.' });
  }

  const mediaId = extractMediaIdFromUrl(target.mediaUrl);
  if (mediaId) deleteMediaById(mediaId);
  check.room.messages.splice(idx, 1);
  check.room.updatedAt = Date.now();
  scheduleSave();

  pushDmEventToParticipants(req.params.roomId, check.room.participants, {
    type: 'dm:deleted',
    messageId: req.params.messageId,
  });

  res.json({ ok: true });
});

app.delete('/api/dm/:roomId/messages', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  const check = ensureRoomParticipant(req.params.roomId, uid);
  if (!check.ok) return res.status(check.status).json({ error: check.error });

  for (const m of check.room.messages) {
    const mediaId = extractMediaIdFromUrl(m.mediaUrl);
    if (mediaId) deleteMediaById(mediaId);
  }
  check.room.messages = [];
  check.room.lastMessage = 'Chat cleared.';
  check.room.updatedAt = Date.now();
  scheduleSave();

  pushDmEventToParticipants(req.params.roomId, check.room.participants, {
    type: 'dm:cleared',
  });

  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Anonymous University Discussion Forums (auto-reset every 24 hours + GIF/sticker!)
// ---------------------------------------------------------------------------
function getForumSubscribersCount(slug: string): number {
  const subs = forumSubscribers.get(slug);
  if (!subs) return 0;
  const uidSet = new Set<string>();
  for (const cid of subs) {
    const c = clients.get(cid);
    if (c && c.uid) uidSet.add(c.uid);
  }
  return uidSet.size;
}

function broadcastToForum(slug: string, payload: Record<string, unknown>) {
  const subs = forumSubscribers.get(slug);
  if (!subs || subs.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const cid of subs) {
    const c = clients.get(cid);
    if (c) safeSendRaw(c.ws, serialized);
  }
}

app.get('/api/forums', requireAuth, (req: AuthedRequest, res) => {
  if (!generalReadLimiter.allow(`forums:${req.authUid!}`, 60, 60_000)) {
    return res.status(429).json({ error: 'Too many requests. Please slow down.' });
  }
  pruneExpiredForumMessages();
  const summaries = UNIVERSITY_DIRECTORY.map((u) => {
    const msgs = store.forumMessages[u.slug] || [];
    const last = msgs[msgs.length - 1];
    return {
      slug: u.slug,
      messageCount: msgs.length,
      activeCount: getForumSubscribersCount(u.slug),
      lastActivityAt: last ? last.createdAt : 0,
    };
  });
  res.json({ summaries, retentionHours: 24 });
});

app.get('/api/forums/:slug/messages', requireAuth, (req: AuthedRequest, res) => {
  if (!generalReadLimiter.allow(`forummsgs:${req.authUid!}`, 90, 60_000)) {
    return res.status(429).json({ error: 'Too many requests. Please slow down.' });
  }
  const slug = String(req.params.slug || '');
  if (!VALID_UNIVERSITY_SLUGS.has(slug)) {
    return res.status(404).json({ error: 'University forum not found.' });
  }
  pruneExpiredForumMessages();
  const messages = store.forumMessages[slug] || [];
  res.json({
    slug,
    messages,
    activeCount: getForumSubscribersCount(slug),
    retentionHours: 24,
  });
});

app.post('/api/forums/:slug/messages', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  const slug = String(req.params.slug || '');
  if (!VALID_UNIVERSITY_SLUGS.has(slug)) {
    return res.status(404).json({ error: 'University forum not found.' });
  }
  if (!mediaRateLimiter.allow(`forum:${uid}`, 20, 10_000)) {
    return res.status(429).json({ error: 'Please slow down a bit before posting again.' });
  }

  pruneExpiredForumMessages();

  const text = String(req.body?.text || '').trim().slice(0, 800);
  const mediaBase64 = typeof req.body?.mediaBase64 === 'string' ? req.body.mediaBase64 : '';
  const hideNickname = Boolean(req.body?.hideNickname);

  if (!text && !mediaBase64) {
    return res.status(400).json({ error: 'Write a message, emoji, or attach a GIF.' });
  }
  if (text) {
    const act = decodeActivity(text);
    if (act) {
      if (act.t === 'poll') {
        if (act.o.length < 2 || act.o.length > 5) {
          return res.status(400).json({ error: 'Polls must include between 2 and 5 options.' });
        }
        const slang = checkSlang(`${act.q} ${act.o.join(' ')}`);
        if (slang.blocked) {
          return res.status(400).json({ error: slang.reason || 'This poll contains restricted language.' });
        }
      } else if (act.t === 'tod') {
        const slang = checkSlang(`${act.q} ${act.a || ''}`);
        if (slang.blocked) {
          return res.status(400).json({ error: slang.reason || 'This prompt contains restricted language.' });
        }
      }
    } else {
      const slang = checkSlang(text);
      if (slang.blocked) {
        return res.status(400).json({ error: slang.reason || 'This message contains restricted language.' });
      }
    }
  }

  let mediaUrl: string | undefined;
  let mediaMime: string | undefined;
  if (mediaBase64) {
    const saved = saveValidatedMedia(mediaBase64, 'forum');
    if ('error' in saved) {
      return res.status(400).json({ error: saved.error });
    }
    mediaUrl = saved.mediaUrl;
    mediaMime = saved.mediaMime;
  }

  const profile = store.profiles[uid];
  const now = Date.now();
  const anonSuffix = crypto
    .createHash('sha256')
    .update(`${uid}:${slug}:${Math.floor(now / FORUM_RETENTION_MS)}`)
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();

  const msg: ForumMessage = {
    id: crypto.randomUUID(),
    universitySlug: slug,
    senderUid: uid,
    senderLabel: hideNickname ? `Anon #${anonSuffix}` : (profile?.nickname || `Anon #${anonSuffix}`),
    isAnonymousAlias: hideNickname,
    text,
    ...(mediaUrl ? { mediaUrl, mediaMime } : {}),
    createdAt: now,
    expiresAt: now + FORUM_RETENTION_MS,
  };

  if (!store.forumMessages[slug]) {
    store.forumMessages[slug] = [];
  }
  store.forumMessages[slug].push(msg);
  // Safety cap per university per 24h window
  if (store.forumMessages[slug].length > 500) {
    const dropped = store.forumMessages[slug].shift();
    if (dropped) {
      const mid = extractMediaIdFromUrl(dropped.mediaUrl);
      if (mid) deleteMediaById(mid);
    }
  }
  scheduleSave();

  broadcastToForum(slug, {
    type: 'forum:message',
    slug,
    message: msg,
  });

  res.status(201).json({ message: msg });
});

app.delete('/api/forums/:slug/messages/:messageId', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.authUid!;
  const slug = String(req.params.slug || '');
  const list = store.forumMessages[slug];
  if (!list) return res.status(404).json({ error: 'Message not found.' });

  const idx = list.findIndex((m) => m.id === req.params.messageId);
  if (idx === -1) return res.status(404).json({ error: 'Message not found.' });
  if (list[idx].senderUid !== uid) {
    return res.status(403).json({ error: 'You can only delete your own messages.' });
  }
  const mid = extractMediaIdFromUrl(list[idx].mediaUrl);
  if (mid) deleteMediaById(mid);
  list.splice(idx, 1);
  scheduleSave();

  broadcastToForum(slug, {
    type: 'forum:deleted',
    slug,
    messageId: req.params.messageId,
  });

  res.json({ ok: true });
});

// Safe validated GIF / Sticker Media serving
app.get('/api/media/:mediaId', requireAuth, (req, res) => {
  const resolved = resolveMediaFile(req.params.mediaId);
  if (!resolved) {
    return res.status(404).json({ error: 'Media not found or expired.' });
  }
  res.setHeader('Content-Type', resolved.mimeType);
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.sendFile(resolved.fullPath);
});

// ---------------------------------------------------------------------------
// HTTP Server + Real-Time WebSocket Engine (Presence, Strangers, Forums, DMs)
// ---------------------------------------------------------------------------
const server = http.createServer(app);
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 30_000;

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_WS_PAYLOAD_BYTES,
});

// RAM-only room-scoped binary audio relay fallback for same-Wi-Fi AP isolation,
// routers without NAT hairpinning, strict campus firewalls, and mobile CG-NAT.
const MAX_VOICE_RELAY_CLIENTS = 10_000;
const MAX_VOICE_FRAME_BYTES = 24 * 1024;
const VOICE_ID_RE = /^[a-zA-Z0-9_-]{2,200}$/;

interface VoiceRelayPeer {
  id: string;
  ip: string;
  roomId: string;
  uid: string;
  ws: WebSocket;
  isAlive: boolean;
  limiter: SlidingRateLimiter;
}

const voiceRelayWss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_VOICE_FRAME_BYTES,
});

const voiceRelayRooms = new Map<string, Map<string, VoiceRelayPeer>>();
const voiceRelayPeers = new Map<string, VoiceRelayPeer>();

function broadcastVoiceRelayStatus(roomId: string) {
  const room = voiceRelayRooms.get(roomId);
  if (!room) return;
  const payload = JSON.stringify({ type: 'relay:status', peers: room.size });
  for (const peer of room.values()) {
    safeSendRaw(peer.ws, payload);
  }
}

voiceRelayWss.on('error', (err) => {
  console.error('[ws-voice] server error:', err);
});

voiceRelayWss.on('connection', (ws, req) => {
  const parsed = new URL(req.url || '/ws-voice', 'http://localhost');
  const roomId = (parsed.searchParams.get('room') || '').trim();
  const uid = (parsed.searchParams.get('uid') || '').trim();
  if (!VOICE_ID_RE.test(roomId) || !VOICE_ID_RE.test(uid)) {
    ws.close(1008, 'Invalid room or user');
    return;
  }

  let room = voiceRelayRooms.get(roomId);
  if (!room) {
    room = new Map();
    voiceRelayRooms.set(roomId, room);
  }
  // Replace stale socket for the exact same uid; reject 3rd distinct participant
  const existingPeer = room.get(uid);
  if (existingPeer) {
    try {
      existingPeer.ws.close(1000, 'Replaced');
    } catch {
      // ignore
    }
    voiceRelayPeers.delete(existingPeer.id);
    room.delete(uid);
  } else if (room.size >= 2) {
    ws.close(1008, 'Room full');
    return;
  }

  const peerId = crypto.randomUUID();
  const ip = getClientIp(req);
  connectionsByIp.set(ip, (connectionsByIp.get(ip) || 0) + 1);
  const peer: VoiceRelayPeer = {
    id: peerId,
    ip,
    roomId,
    uid,
    ws,
    isAlive: true,
    limiter: new SlidingRateLimiter(),
  };
  room.set(uid, peer);
  voiceRelayPeers.set(peerId, peer);
  broadcastVoiceRelayStatus(roomId);

  ws.on('pong', () => {
    peer.isAlive = true;
  });

  ws.on('error', () => {
    // ignore transient socket errors
  });

  ws.on('message', (data, isBinary) => {
    if (!isBinary) {
      if (!peer.limiter.allow('ctl', 20, 5_000)) return;
      try {
        const msg = JSON.parse(data.toString()) as { type?: string };
        if (msg.type === 'relay:ping') {
          safeSend(ws, { type: 'relay:status', peers: room?.size || 0 });
        }
      } catch {
        // ignore malformed control frame
      }
      return;
    }
    if (!peer.limiter.allow('audio', 45, 1_000)) return;
    const activeRoom = voiceRelayRooms.get(roomId);
    if (!activeRoom) return;
    for (const [otherUid, otherPeer] of activeRoom.entries()) {
      if (otherUid === uid) continue;
      if (otherPeer.ws.readyState === WebSocket.OPEN && otherPeer.ws.bufferedAmount < 128 * 1024) {
        try {
          otherPeer.ws.send(data, { binary: true });
        } catch {
          // ignore broken partner socket
        }
      }
    }
  });

  ws.on('close', () => {
    voiceRelayPeers.delete(peerId);
    const prevIpCount = connectionsByIp.get(peer.ip) || 1;
    if (prevIpCount <= 1) connectionsByIp.delete(peer.ip);
    else connectionsByIp.set(peer.ip, prevIpCount - 1);

    const activeRoom = voiceRelayRooms.get(roomId);
    if (activeRoom && activeRoom.get(uid)?.id === peerId) {
      activeRoom.delete(uid);
      if (activeRoom.size === 0) {
        voiceRelayRooms.delete(roomId);
      } else {
        broadcastVoiceRelayStatus(roomId);
      }
    }
  });
});

// RAM-only instant live presence tracker (zero Firestore reads/writes/quota).
// Keeps minimized-in-Recent-Apps browsers ONLINE while detecting tab closes and
// OS process kills (Android/iOS swipe-away) within ~1 second via TCP FIN/RST.
const MAX_PRESENCE_WS_CLIENTS = 50_000;
const PRESENCE_OFFLINE_GRACE_MS = 1_000;
const PRESENCE_BYE_GRACE_MS = 250;
const PRESENCE_PING_INTERVAL_MS = 1_000;
const PRESENCE_PING_TIMEOUT_MS = 3_000;
const RECENT_OFFLINE_TTL_MS = 3 * 60_000;
const MAX_RECENT_OFFLINES = 5_000;

interface LivePresenceWsPeer {
  id: string;
  ip: string;
  uid: string;
  ws: WebSocket;
  isAlive: boolean;
  lastAliveAt: number;
  pingInFlight: boolean;
  timedOut: boolean;
  isBg: boolean;
  explicitBye: boolean;
  activeForumRoom: string | null;
  watchedForumRooms: Set<string>;
  limiter: SlidingRateLimiter;
}

const livePresenceWss = new WebSocketServer({
  noServer: true,
  maxPayload: 4 * 1024,
});

const livePresencePeers = new Map<string, LivePresenceWsPeer>();
const livePresenceByUid = new Map<string, Set<string>>();
const httpPresenceLastSeen = new Map<string, number>();
const pendingOfflineTimers = new Map<string, NodeJS.Timeout>();
const recentOfflineAt = new Map<string, number>();
const httpPresenceRateLimiter = new SlidingRateLimiter();

function getAllLiveOnlineUids(now = Date.now()): string[] {
  const out = new Set<string>();
  for (const uid of livePresenceByUid.keys()) out.add(uid);
  for (const [uid, ts] of httpPresenceLastSeen.entries()) {
    if (now - ts < PRESENCE_PING_TIMEOUT_MS) out.add(uid);
  }
  return Array.from(out);
}

function isUidLiveAnywhere(uid: string, now = Date.now()): boolean {
  if (livePresenceByUid.has(uid)) return true;
  const ts = httpPresenceLastSeen.get(uid);
  return typeof ts === 'number' && now - ts < PRESENCE_PING_TIMEOUT_MS;
}

// RAM-only live forum room attendance: roomKey -> uid -> Set<peerId>
const forumRoomByUid = new Map<string, Map<string, Set<string>>>();
// Scoped count subscribers: roomKey -> Set<peerId>
const forumRoomWatchers = new Map<string, Set<string>>();

function getForumRoomActiveCount(roomKey: string): number {
  const byUid = forumRoomByUid.get(roomKey);
  return byUid ? byUid.size : 0;
}

function broadcastForumRoomCount(roomKey: string) {
  const watchers = forumRoomWatchers.get(roomKey);
  if (!watchers || watchers.size === 0) return;
  const payload = JSON.stringify({
    type: 'forum:count',
    room: roomKey,
    count: getForumRoomActiveCount(roomKey),
  });
  for (const pid of watchers) {
    const p = livePresencePeers.get(pid);
    if (p) safeSendRaw(p.ws, payload);
  }
}

function addForumWatcher(peer: LivePresenceWsPeer, roomKey: string) {
  if (peer.watchedForumRooms.has(roomKey)) return;
  peer.watchedForumRooms.add(roomKey);
  let watchers = forumRoomWatchers.get(roomKey);
  if (!watchers) {
    watchers = new Set();
    forumRoomWatchers.set(roomKey, watchers);
  }
  watchers.add(peer.id);
}

function removeAllForumWatchers(peer: LivePresenceWsPeer) {
  for (const roomKey of peer.watchedForumRooms) {
    const watchers = forumRoomWatchers.get(roomKey);
    if (watchers) {
      watchers.delete(peer.id);
      if (watchers.size === 0) forumRoomWatchers.delete(roomKey);
    }
  }
  peer.watchedForumRooms.clear();
}

function leaveLiveForumRoom(peer: LivePresenceWsPeer) {
  const prevRoom = peer.activeForumRoom;
  if (!prevRoom) return;
  peer.activeForumRoom = null;
  const byUid = forumRoomByUid.get(prevRoom);
  if (byUid) {
    const peerSet = byUid.get(peer.uid);
    if (peerSet) {
      peerSet.delete(peer.id);
      if (peerSet.size === 0) {
        byUid.delete(peer.uid);
        if (byUid.size === 0) forumRoomByUid.delete(prevRoom);
        broadcastForumRoomCount(prevRoom);
      }
    }
  }
}

function enterLiveForumRoom(peer: LivePresenceWsPeer, roomKey: string) {
  if (peer.activeForumRoom === roomKey) {
    safeSend(peer.ws, {
      type: 'forum:count',
      room: roomKey,
      count: getForumRoomActiveCount(roomKey),
    });
    return;
  }
  leaveLiveForumRoom(peer);
  peer.activeForumRoom = roomKey;
  addForumWatcher(peer, roomKey);
  let byUid = forumRoomByUid.get(roomKey);
  if (!byUid) {
    byUid = new Map();
    forumRoomByUid.set(roomKey, byUid);
  }
  let peerSet = byUid.get(peer.uid);
  const wasFirstForUid = !peerSet || peerSet.size === 0;
  if (!peerSet) {
    peerSet = new Set();
    byUid.set(peer.uid, peerSet);
  }
  peerSet.add(peer.id);
  if (wasFirstForUid) {
    broadcastForumRoomCount(roomKey);
  } else {
    safeSend(peer.ws, {
      type: 'forum:count',
      room: roomKey,
      count: getForumRoomActiveCount(roomKey),
    });
  }
}

// Coalesced presence delta queue (prevents O(N^2) broadcast storms at thousands of concurrent users)
const pendingPresenceDeltas: Array<{ type: 'presence:delta'; online?: string; offline?: string; at: number; excludeId?: string }> = [];
let presenceDeltaFlushTimer: NodeJS.Timeout | null = null;

function flushPresenceDeltas() {
  presenceDeltaFlushTimer = null;
  if (pendingPresenceDeltas.length === 0) return;
  const batch = pendingPresenceDeltas.splice(0, 200);
  if (pendingPresenceDeltas.length > 0) {
    presenceDeltaFlushTimer = setTimeout(flushPresenceDeltas, 400);
  }
  if (batch.length === 1) {
    const item = batch[0];
    const serialized = JSON.stringify({
      type: 'presence:delta',
      ...(item.online ? { online: item.online } : { offline: item.offline }),
      at: item.at,
    });
    for (const peer of livePresencePeers.values()) {
      if (item.excludeId && peer.id === item.excludeId) continue;
      safeSendRaw(peer.ws, serialized);
    }
    return;
  }
  const serialized = JSON.stringify({
    type: 'presence:deltas',
    events: batch.map(({ online, offline, at }) => ({
      ...(online ? { online } : { offline }),
      at,
    })),
  });
  for (const peer of livePresencePeers.values()) {
    safeSendRaw(peer.ws, serialized);
  }
}

function broadcastPresenceDelta(
  payload: { type: 'presence:delta'; online?: string; offline?: string; at: number },
  excludeId?: string
) {
  pendingPresenceDeltas.push({ ...payload, excludeId });
  if (!presenceDeltaFlushTimer) {
    presenceDeltaFlushTimer = setTimeout(flushPresenceDeltas, 150);
  }
}

function recordRecentOffline(uid: string, at: number) {
  recentOfflineAt.set(uid, at);
  if (recentOfflineAt.size > MAX_RECENT_OFFLINES) {
    const oldestKey = recentOfflineAt.keys().next().value;
    if (oldestKey) recentOfflineAt.delete(oldestKey);
  }
}

const presencePingTimer = setInterval(() => {
  const now = Date.now();
  for (const [uid, ts] of recentOfflineAt.entries()) {
    if (now - ts > RECENT_OFFLINE_TTL_MS) recentOfflineAt.delete(uid);
  }
  for (const [uid, ts] of httpPresenceLastSeen.entries()) {
    if (now - ts >= PRESENCE_PING_TIMEOUT_MS) {
      httpPresenceLastSeen.delete(uid);
      if (!livePresenceByUid.has(uid)) {
        recordRecentOffline(uid, now);
        broadcastPresenceDelta({ type: 'presence:delta', offline: uid, at: now });
      }
    }
  }
  for (const peer of livePresencePeers.values()) {
    if (now - peer.lastAliveAt >= PRESENCE_PING_TIMEOUT_MS) {
      peer.timedOut = true;
      peer.isAlive = false;
      peer.ws.terminate();
      continue;
    }
    if (now - peer.lastAliveAt >= PRESENCE_PING_INTERVAL_MS) {
      // Application-level JSON heartbeat: proxies cannot spoof this, only live JS in the browser replies.
      safeSend(peer.ws, { type: 'hb', serverNow: now });
      try {
        peer.ws.ping();
      } catch {
        peer.timedOut = true;
        peer.ws.terminate();
      }
    }
  }
}, PRESENCE_PING_INTERVAL_MS);

const voiceRelayPingTimer = setInterval(() => {
  for (const peer of voiceRelayPeers.values()) {
    if (!peer.isAlive) {
      peer.ws.terminate();
      continue;
    }
    peer.isAlive = false;
    try {
      peer.ws.ping();
    } catch {
      peer.ws.terminate();
    }
  }
}, 15_000);

livePresenceWss.on('error', (err) => {
  console.error('[ws-presence] server error:', err);
});

livePresenceWss.on('connection', (ws, req) => {
  const parsed = new URL(req.url || '/ws-presence', 'http://localhost');
  const uid = (parsed.searchParams.get('uid') || '').trim();
  if (!VOICE_ID_RE.test(uid)) {
    ws.close(1008, 'Invalid uid');
    return;
  }

  const peerId = crypto.randomUUID();
  const ip = getClientIp(req);
  connectionsByIp.set(ip, (connectionsByIp.get(ip) || 0) + 1);

  const connectedAt = Date.now();
  const peer: LivePresenceWsPeer = {
    id: peerId,
    ip,
    uid,
    ws,
    isAlive: true,
    lastAliveAt: connectedAt,
    pingInFlight: false,
    timedOut: false,
    isBg: false,
    explicitBye: false,
    activeForumRoom: null,
    watchedForumRooms: new Set(),
    limiter: new SlidingRateLimiter(),
  };

  // Cancel any pending offline transition (e.g., fast page refresh / network blip)
  const pending = pendingOfflineTimers.get(uid);
  if (pending) {
    clearTimeout(pending);
    pendingOfflineTimers.delete(uid);
  }
  recentOfflineAt.delete(uid);

  const existingSet = livePresenceByUid.get(uid);
  const wasLiveAnywhere = isUidLiveAnywhere(uid, Date.now());
  if (existingSet) {
    existingSet.add(peerId);
  } else {
    livePresenceByUid.set(uid, new Set([peerId]));
  }
  livePresencePeers.set(peerId, peer);

  // Send compact initial snapshot to this newly joined client
  const now = Date.now();
  const offlines: Array<[string, number]> = [];
  for (const [offUid, offAt] of recentOfflineAt.entries()) {
    if (now - offAt <= RECENT_OFFLINE_TTL_MS && !isUidLiveAnywhere(offUid, now)) {
      offlines.push([offUid, offAt]);
    }
  }
  safeSend(ws, {
    type: 'presence:snapshot',
    onlineUids: getAllLiveOnlineUids(now),
    recentOfflines: offlines.slice(-200),
    serverNow: now,
  });

  if (!wasLiveAnywhere) {
    broadcastPresenceDelta({ type: 'presence:delta', online: uid, at: now }, peerId);
  }

  // NOTE: Do NOT update peer.lastAliveAt on protocol 'pong' because reverse proxies
  // (Cloud Run / Cloudflare / Envoy) can answer RFC 6455 pings on behalf of a dead phone.
  ws.on('pong', () => {
    peer.isAlive = true;
    peer.pingInFlight = false;
  });

  ws.on('error', () => {
    // ignore transient socket errors
  });

  ws.on('message', (raw) => {
    if (!peer.limiter.allow('ctl', 60, 5_000)) return;
    peer.isAlive = true;
    peer.pingInFlight = false;
    peer.lastAliveAt = Date.now();
    try {
      const msg = JSON.parse(raw.toString()) as {
        type?: string;
        bg?: boolean;
        room?: string;
        rooms?: unknown;
      };
      if (msg.type === 'hb:ack') {
        return;
      } else if (msg.type === 'bg') {
        peer.isBg = Boolean(msg.bg);
        if (peer.isBg) leaveLiveForumRoom(peer);
      } else if (msg.type === 'bye') {
        peer.explicitBye = true;
        leaveLiveForumRoom(peer);
        ws.close(1000, 'Bye');
      } else if (msg.type === 'ping') {
        safeSend(ws, { type: 'pong', serverNow: Date.now() });
      } else if (msg.type === 'forum:watch' && Array.isArray(msg.rooms)) {
        const counts: Record<string, number> = {};
        const nextRooms = msg.rooms
          .filter((r): r is string => typeof r === 'string' && VOICE_ID_RE.test(r.trim()))
          .map((r) => r.trim())
          .slice(0, 10);
        removeAllForumWatchers(peer);
        for (const r of nextRooms) {
          addForumWatcher(peer, r);
          counts[r] = getForumRoomActiveCount(r);
        }
        if (peer.activeForumRoom) {
          addForumWatcher(peer, peer.activeForumRoom);
          counts[peer.activeForumRoom] = getForumRoomActiveCount(peer.activeForumRoom);
        }
        safeSend(ws, { type: 'forum:counts', counts });
      } else if (msg.type === 'forum:enter') {
        const roomKey = typeof msg.room === 'string' ? msg.room.trim() : '';
        if (VOICE_ID_RE.test(roomKey)) {
          enterLiveForumRoom(peer, roomKey);
        }
      } else if (msg.type === 'forum:leave') {
        leaveLiveForumRoom(peer);
      }
    } catch {
      // ignore malformed frame
    }
  });

  ws.on('close', () => {
    leaveLiveForumRoom(peer);
    removeAllForumWatchers(peer);
    livePresencePeers.delete(peerId);
    const prevIpCount = connectionsByIp.get(peer.ip) || 1;
    if (prevIpCount <= 1) connectionsByIp.delete(peer.ip);
    else connectionsByIp.set(peer.ip, prevIpCount - 1);

    const set = livePresenceByUid.get(uid);
    if (set) {
      set.delete(peerId);
      if (set.size === 0) {
        livePresenceByUid.delete(uid);
        if (pendingOfflineTimers.has(uid)) {
          clearTimeout(pendingOfflineTimers.get(uid)!);
        }
        const delayMs = peer.timedOut
          ? 0
          : peer.explicitBye
            ? PRESENCE_BYE_GRACE_MS
            : PRESENCE_OFFLINE_GRACE_MS;
        const emitOffline = () => {
          pendingOfflineTimers.delete(uid);
          if (isUidLiveAnywhere(uid, Date.now())) return;
          const offAt = Date.now();
          recordRecentOffline(uid, offAt);
          broadcastPresenceDelta({ type: 'presence:delta', offline: uid, at: offAt });
        };
        if (delayMs === 0) {
          emitOffline();
        } else {
          const timer = setTimeout(emitOffline, delayMs);
          pendingOfflineTimers.set(uid, timer);
        }
      }
    }
  });
});

// RAM-only HTTP presence heartbeat fallback (used automatically if /ws-presence is blocked or down)
app.post('/api/presence/beat', (req, res) => {
  if (!isWsOriginAllowed(req)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  const ip = getClientIp(req);
  if (!httpPresenceRateLimiter.allow(`beat:${ip}`, 150, 10_000)) {
    return res.status(429).json({ error: 'Too many requests' });
  }
  const uid = String(req.body?.uid || '').trim();
  if (!VOICE_ID_RE.test(uid)) {
    return res.status(400).json({ error: 'Invalid uid' });
  }
  const now = Date.now();
  if (req.body?.bye === true) {
    httpPresenceLastSeen.delete(uid);
    if (!livePresenceByUid.has(uid)) {
      recordRecentOffline(uid, now);
      broadcastPresenceDelta({ type: 'presence:delta', offline: uid, at: now });
    }
    return res.json({ ok: true, onlineUids: getAllLiveOnlineUids(now), serverNow: now });
  }
  const wasLive = isUidLiveAnywhere(uid, now);
  const pending = pendingOfflineTimers.get(uid);
  if (pending) {
    clearTimeout(pending);
    pendingOfflineTimers.delete(uid);
  }
  recentOfflineAt.delete(uid);
  httpPresenceLastSeen.set(uid, now);
  if (!wasLive) {
    broadcastPresenceDelta({ type: 'presence:delta', online: uid, at: now });
  }
  return res.json({ ok: true, onlineUids: getAllLiveOnlineUids(now), serverNow: now });
});

function rejectUpgrade(socket: import('stream').Duplex, status: string) {
  try {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  } catch {
    // ignore
  }
}

server.on('upgrade', (req, socket, head) => {
  const pathname = (req.url || '/').split('?')[0];
  if (pathname === '/ws') {
    if (clients.size >= MAX_TOTAL_WS_CLIENTS) return rejectUpgrade(socket, '503 Service Unavailable');
    if (!isWsOriginAllowed(req)) return rejectUpgrade(socket, '403 Forbidden');
    const ip = getClientIp(req);
    if ((connectionsByIp.get(ip) || 0) >= MAX_WS_PER_IP) return rejectUpgrade(socket, '429 Too Many Requests');
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
    return;
  }
  if (pathname === '/ws-voice') {
    if (voiceRelayPeers.size >= MAX_VOICE_RELAY_CLIENTS) return rejectUpgrade(socket, '503 Service Unavailable');
    if (!isWsOriginAllowed(req)) return rejectUpgrade(socket, '403 Forbidden');
    const ip = getClientIp(req);
    if ((connectionsByIp.get(ip) || 0) >= MAX_WS_PER_IP) return rejectUpgrade(socket, '429 Too Many Requests');
    voiceRelayWss.handleUpgrade(req, socket, head, (ws) => {
      voiceRelayWss.emit('connection', ws, req);
    });
    return;
  }
  if (pathname === '/ws-presence') {
    if (livePresencePeers.size >= MAX_PRESENCE_WS_CLIENTS) return rejectUpgrade(socket, '503 Service Unavailable');
    if (!isWsOriginAllowed(req)) return rejectUpgrade(socket, '403 Forbidden');
    const ip = getClientIp(req);
    if ((connectionsByIp.get(ip) || 0) >= MAX_WS_PER_IP) return rejectUpgrade(socket, '429 Too Many Requests');
    livePresenceWss.handleUpgrade(req, socket, head, (ws) => {
      livePresenceWss.emit('connection', ws, req);
    });
    return;
  }
  // Ignore non-app upgrade paths (e.g., disabled Vite HMR socket) cleanly without crashing
  rejectUpgrade(socket, '404 Not Found');
});

type MatchMode = 'global' | 'interest';

interface ClientMeta {
  id: string;
  ip: string;
  ws: WebSocket;
  isAlive: boolean;
  uid: string;
  authenticated: boolean;
  nickname: string;
  university: string;
  universityKey: string;
  department: string;
  interests: string[];
  interestsSet: Set<string>;
  showUniversityInGlobal: boolean;
  showInterestsInGlobal: boolean;
  friendUids: Set<string>;
  blockedUids: Set<string>;
  queueMode: MatchMode | null;
  queueInterest: string;
  queueInterestLower: string;
  activeRoomId: string | null;
  activeForumSlug: string | null;
  lastPartnerUid: string;
  lastPartnerAt: number;
  invalidFrames: number;
  limiter: SlidingRateLimiter;
}

interface ActiveRoom {
  id: string;
  mode: MatchMode;
  sharedInterest: string;
  clients: [string, string];
  uids: [string, string];
}

const clients = new Map<string, ClientMeta>();
const connectionsByIp = new Map<string, number>();
const onlineUidSockets = new Map<string, Set<string>>();
const friendSubscribers = new Map<string, Set<string>>();
const forumSubscribers = new Map<string, Set<string>>();
const rooms = new Map<string, ActiveRoom>();
const globalQueue = new Set<string>();
const interestQueue = new Set<string>();

function safeSendRaw(ws: WebSocket, serialized: string) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > 512 * 1024) return;
  try {
    ws.send(serialized);
  } catch {
    // ignore broken socket
  }
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>) {
  safeSendRaw(ws, JSON.stringify(payload));
}

function removeFromQueue(meta: ClientMeta) {
  if (!meta.queueMode) return;
  if (meta.queueMode === 'global') {
    globalQueue.delete(meta.id);
  } else if (meta.queueMode === 'interest') {
    interestQueue.delete(meta.id);
  }
  meta.queueMode = null;
}

function addToQueue(meta: ClientMeta, mode: MatchMode, interest: string) {
  removeFromQueue(meta);
  meta.queueMode = mode;
  meta.queueInterest = interest;
  meta.queueInterestLower = interest.toLowerCase();

  if (mode === 'global') {
    globalQueue.add(meta.id);
  } else {
    interestQueue.add(meta.id);
  }
}

function leaveForumSubscription(meta: ClientMeta) {
  if (!meta.activeForumSlug) return;
  const prevSlug = meta.activeForumSlug;
  meta.activeForumSlug = null;
  const subs = forumSubscribers.get(prevSlug);
  if (subs) {
    subs.delete(meta.id);
    if (subs.size === 0) forumSubscribers.delete(prevSlug);
  }
  broadcastToForum(prevSlug, {
    type: 'forum:presence',
    slug: prevSlug,
    activeCount: getForumSubscribersCount(prevSlug),
  });
}

function joinForumSubscription(meta: ClientMeta, slug: string) {
  if (!VALID_UNIVERSITY_SLUGS.has(slug)) return;
  if (meta.activeForumSlug === slug) return;
  leaveForumSubscription(meta);
  meta.activeForumSlug = slug;
  let subs = forumSubscribers.get(slug);
  if (!subs) {
    subs = new Set();
    forumSubscribers.set(slug, subs);
  }
  subs.add(meta.id);
  broadcastToForum(slug, {
    type: 'forum:presence',
    slug,
    activeCount: getForumSubscribersCount(slug),
  });
}

function unregisterFriendSubscriptions(meta: ClientMeta) {
  for (const fid of meta.friendUids) {
    const subs = friendSubscribers.get(fid);
    if (subs) {
      subs.delete(meta.id);
      if (subs.size === 0) friendSubscribers.delete(fid);
    }
  }
}

function registerFriendSubscriptions(meta: ClientMeta, nextFriends: Set<string>) {
  unregisterFriendSubscriptions(meta);
  meta.friendUids = nextFriends;
  for (const fid of nextFriends) {
    let subs = friendSubscribers.get(fid);
    if (!subs) {
      subs = new Set();
      friendSubscribers.set(fid, subs);
    }
    subs.add(meta.id);
  }
}

function sendFriendOnlineStatus(target: ClientMeta) {
  if (!target.uid) return;
  const onlineFriends: string[] = [];
  for (const fid of target.friendUids) {
    if (onlineUidSockets.has(fid)) onlineFriends.push(fid);
  }
  safeSend(target.ws, {
    type: 'friends:status',
    onlineFriendUids: onlineFriends,
  });
}

function notifyFriendsOfUid(changedUid: string) {
  const subs = friendSubscribers.get(changedUid);
  if (!subs || subs.size === 0) return;
  for (const subClientId of subs) {
    const sub = clients.get(subClientId);
    if (sub && sub.authenticated) {
      sendFriendOnlineStatus(sub);
    }
  }
}

function getPresenceSnapshot() {
  const globalWaitingSet = new Set<string>();
  const interestWaitingSet = new Set<string>();
  const allWaitingSet = new Set<string>();

  for (const cid of globalQueue) {
    const c = clients.get(cid);
    if (c && c.uid) {
      globalWaitingSet.add(c.uid);
      allWaitingSet.add(c.uid);
    }
  }
  for (const cid of interestQueue) {
    const c = clients.get(cid);
    if (c && c.uid) {
      interestWaitingSet.add(c.uid);
      allWaitingSet.add(c.uid);
    }
  }

  return {
    type: 'presence:update',
    onlineCount: onlineUidSockets.size,
    waitingCount: allWaitingSet.size,
    globalWaiting: globalWaitingSet.size,
    interestWaiting: interestWaitingSet.size,
  };
}

let presenceTimer: NodeJS.Timeout | null = null;
function schedulePresenceBroadcast() {
  if (presenceTimer) return;
  presenceTimer = setTimeout(() => {
    presenceTimer = null;
    const serialized = JSON.stringify(getPresenceSnapshot());
    for (const c of clients.values()) {
      safeSendRaw(c.ws, serialized);
    }
  }, PRESENCE_BROADCAST_INTERVAL_MS);
}

function findSharedInterest(a: ClientMeta, b: ClientMeta): string {
  for (const item of a.interests) {
    if (b.interestsSet.has(item.toLowerCase())) return item;
  }
  if (
    a.queueInterestLower &&
    a.queueInterestLower !== 'any interest' &&
    b.interestsSet.has(a.queueInterestLower)
  ) {
    return a.queueInterest;
  }
  if (
    b.queueInterestLower &&
    b.queueInterestLower !== 'any interest' &&
    a.interestsSet.has(b.queueInterestLower)
  ) {
    return b.queueInterest;
  }
  return '';
}

function hasAnySharedInterest(a: ClientMeta, b: ClientMeta): boolean {
  for (const item of a.interestsSet) {
    if (b.interestsSet.has(item)) return true;
  }
  return false;
}

function canMatch(a: ClientMeta, b: ClientMeta, ignoreSkipCooldown: boolean): boolean {
  if (a.id === b.id || a.uid === b.uid) return false;
  if (!a.authenticated || !b.authenticated) return false;
  if (!a.queueMode || !b.queueMode || a.queueMode !== b.queueMode) return false;
  if (a.activeRoomId || b.activeRoomId) return false;
  if (a.blockedUids.has(b.uid) || b.blockedUids.has(a.uid)) return false;

  if (!ignoreSkipCooldown) {
    const now = Date.now();
    if (a.lastPartnerUid === b.uid && now - a.lastPartnerAt < SKIP_COOLDOWN_MS) return false;
    if (b.lastPartnerUid === a.uid && now - b.lastPartnerAt < SKIP_COOLDOWN_MS) return false;
  }

  if (a.queueMode === 'global') return true;

  // Interest Chat: match across ALL universities strictly on shared saved profile interests
  if (a.interestsSet.size === 0 || b.interestsSet.size === 0) return false;
  return hasAnySharedInterest(a, b);
}

function buildPartnerPayload(partner: ClientMeta, mode: MatchMode) {
  const showUni = partner.showUniversityInGlobal;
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

function tryMatch(client: ClientMeta) {
  if (!client.queueMode || client.activeRoomId) return;
  const bucket = client.queueMode === 'global' ? globalQueue : interestQueue;
  if (!bucket || bucket.size < 2) return;

  let chosen: ClientMeta | null = null;
  let fallback: ClientMeta | null = null;
  let scanned = 0;
  for (const candidateId of bucket) {
    if (candidateId === client.id) continue;
    scanned += 1;
    if (scanned > 60) break;
    const candidate = clients.get(candidateId);
    if (!candidate) {
      bucket.delete(candidateId);
      continue;
    }
    if (canMatch(client, candidate, false)) {
      chosen = candidate;
      break;
    }
    if (!fallback && canMatch(client, candidate, true)) {
      fallback = candidate;
    }
  }

  const candidate = chosen || (bucket.size === 2 && fallback ? fallback : null);
  if (!candidate) return;

  const roomId = crypto.randomUUID();
  const mode = client.queueMode;
  const rawShared = findSharedInterest(client, candidate);

  removeFromQueue(client);
  removeFromQueue(candidate);
  client.activeRoomId = roomId;
  candidate.activeRoomId = roomId;
  client.lastPartnerUid = candidate.uid;
  client.lastPartnerAt = Date.now();
  candidate.lastPartnerUid = client.uid;
  candidate.lastPartnerAt = Date.now();

  rooms.set(roomId, {
    id: roomId,
    mode,
    sharedInterest: rawShared,
    clients: [client.id, candidate.id],
    uids: [client.uid, candidate.uid],
  });

  const clientSeesShared =
    mode === 'interest' || (candidate.showInterestsInGlobal && client.showInterestsInGlobal);
  const candidateSeesShared =
    mode === 'interest' || (client.showInterestsInGlobal && candidate.showInterestsInGlobal);

  safeSend(client.ws, {
    type: 'match:found',
    roomId,
    mode,
    sharedInterest: clientSeesShared ? rawShared : '',
    partner: buildPartnerPayload(candidate, mode),
  });
  safeSend(candidate.ws, {
    type: 'match:found',
    roomId,
    mode,
    sharedInterest: candidateSeesShared ? rawShared : '',
    partner: buildPartnerPayload(client, mode),
  });
  schedulePresenceBroadcast();
}

function leaveRoom(client: ClientMeta, reason: 'left' | 'disconnected' | 'blocked') {
  if (!client.activeRoomId) return;
  const room = rooms.get(client.activeRoomId);
  client.activeRoomId = null;
  if (!room) return;
  rooms.delete(room.id);
  const partnerClientId = room.clients[0] === client.id ? room.clients[1] : room.clients[0];
  const partner = clients.get(partnerClientId);
  if (partner) {
    partner.activeRoomId = null;
    safeSend(partner.ws, {
      type: 'match:ended',
      roomId: room.id,
      reason: reason === 'blocked' ? 'left' : reason,
    });
  }
}

const heartbeatTimer = setInterval(() => {
  sharedVerifyLimiter.cleanup();
  cleanupVerifyCache();
  authRateLimiter.cleanup();
  mediaRateLimiter.cleanup();
  generalReadLimiter.cleanup();
  socialRateLimiter.cleanup();
  for (const meta of clients.values()) {
    if (!meta.isAlive) {
      meta.ws.terminate();
      continue;
    }
    meta.isAlive = false;
    try {
      meta.ws.ping();
    } catch {
      meta.ws.terminate();
    }
  }
}, HEARTBEAT_INTERVAL_MS);

wss.on('error', (err) => {
  console.error('[ws] server error:', err);
});

wss.on('close', () => {
  clearInterval(heartbeatTimer);
  clearInterval(presencePingTimer);
  clearInterval(voiceRelayPingTimer);
  clearInterval(forumCleanupTimer);
  if (presenceTimer) clearTimeout(presenceTimer);
  if (presenceDeltaFlushTimer) clearTimeout(presenceDeltaFlushTimer);
});

wss.on('connection', (ws, req) => {
  const clientId = crypto.randomUUID();
  const ip = getClientIp(req);
  connectionsByIp.set(ip, (connectionsByIp.get(ip) || 0) + 1);

  const meta: ClientMeta = {
    id: clientId,
    ip,
    ws,
    isAlive: true,
    uid: '',
    authenticated: false,
    nickname: 'Student',
    university: '',
    universityKey: '',
    department: '',
    interests: [],
    interestsSet: new Set(),
    showUniversityInGlobal: false,
    showInterestsInGlobal: false,
    friendUids: new Set(),
    blockedUids: new Set(),
    queueMode: null,
    queueInterest: '',
    queueInterestLower: '',
    activeRoomId: null,
    activeForumSlug: null,
    lastPartnerUid: '',
    lastPartnerAt: 0,
    invalidFrames: 0,
    limiter: new SlidingRateLimiter(),
  };

  clients.set(clientId, meta);
  safeSend(ws, getPresenceSnapshot());

  // Extract cookie token on upgrade so browser session works immediately
  const upgradeCookies = parseCookies(req.headers.cookie);
  const cookieToken = upgradeCookies[SESSION_COOKIE_NAME] || '';

  ws.on('pong', () => {
    meta.isAlive = true;
  });

  ws.on('error', () => {
    // ignore socket errors
  });

  ws.on('message', (raw) => {
    if (!meta.limiter.allow('any', 60, 5000)) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      meta.invalidFrames += 1;
      if (meta.invalidFrames > 8) ws.terminate();
      return;
    }
    if (!msg || typeof msg !== 'object') {
      meta.invalidFrames += 1;
      if (meta.invalidFrames > 8) ws.terminate();
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'presence:hello') {
      if (!meta.limiter.allow('hello', 16, 15_000)) return;

      let verifiedUid = '';
      if (meta.authenticated && meta.uid) {
        verifiedUid = meta.uid;
      } else {
        const suppliedToken = typeof msg.sessionToken === 'string' ? msg.sessionToken : cookieToken;
        const verified = suppliedToken.length <= 2048 ? verifySessionToken(suppliedToken) : null;
        if (!verified) {
          safeSend(ws, {
            type: 'auth:error',
            reason: 'Session expired. Please scan your Student ID card again.',
          });
          return;
        }
        verifiedUid = verified.uid;
      }

      if (ws.readyState !== WebSocket.OPEN || !clients.has(clientId)) return;

      const wasFirstSocketForUid = !onlineUidSockets.has(verifiedUid);
      if (!meta.authenticated) {
        meta.uid = verifiedUid;
        meta.authenticated = true;
        let sockSet = onlineUidSockets.get(verifiedUid);
        if (!sockSet) {
          sockSet = new Set();
          onlineUidSockets.set(verifiedUid, sockSet);
        }
        sockSet.add(clientId);
      }

      const profile = store.profiles[verifiedUid];
      meta.nickname = profile?.nickname || 'Student';
      meta.university = profile?.university || '';
      meta.universityKey = meta.university.toLowerCase();
      meta.department = profile?.department || '';
      const combinedInterests = Array.from(
        new Set([...(profile?.interests || []), ...(profile?.customInterests || [])])
      ).slice(0, 8);
      meta.interests = combinedInterests;
      meta.interestsSet = new Set(combinedInterests.map((x) => x.toLowerCase()));
      meta.showUniversityInGlobal = Boolean(profile?.showUniversityInGlobal);
      meta.showInterestsInGlobal = Boolean(profile?.showInterestsInGlobal);

      const nextFriends = new Set(Object.keys(store.friends[verifiedUid] || {}));
      registerFriendSubscriptions(meta, nextFriends);
      meta.blockedUids = new Set(Object.keys(store.blocked[verifiedUid] || {}));

      safeSend(ws, { type: 'auth:ready', uid: verifiedUid });
      sendFriendOnlineStatus(meta);
      if (wasFirstSocketForUid) {
        notifyFriendsOfUid(verifiedUid);
        schedulePresenceBroadcast();
      } else {
        safeSend(ws, getPresenceSnapshot());
      }
      return;
    }

    if (!meta.authenticated || !meta.uid) {
      meta.invalidFrames += 1;
      if (meta.invalidFrames > 8) ws.terminate();
      return;
    }

    if (type === 'forum:join') {
      const slug = typeof msg.slug === 'string' ? msg.slug : '';
      joinForumSubscription(meta, slug);
      return;
    }

    if (type === 'forum:leave') {
      leaveForumSubscription(meta);
      return;
    }

    if (type === 'queue:join') {
      if (!meta.limiter.allow('queue', 10, 10_000)) return;
      const mode: MatchMode = msg.mode === 'interest' ? 'interest' : 'global';
      const interest = typeof msg.interest === 'string' ? msg.interest.trim().slice(0, 60) : '';
      leaveRoom(meta, 'left');
      addToQueue(meta, mode, interest);
      safeSend(ws, { type: 'queue:joined', mode });
      schedulePresenceBroadcast();
      tryMatch(meta);
      return;
    }

    if (type === 'queue:leave') {
      removeFromQueue(meta);
      safeSend(ws, { type: 'queue:left' });
      schedulePresenceBroadcast();
      return;
    }

    if (type === 'match:leave') {
      const reason = msg.reason === 'blocked' ? 'blocked' : 'left';
      leaveRoom(meta, reason);
      schedulePresenceBroadcast();
      return;
    }

    if (type === 'chat:message') {
      if (!meta.limiter.allow('chat', 20, 5000)) {
        safeSend(ws, {
          type: 'chat:blocked',
          reason: 'You are sending messages too quickly. Please wait a second.',
        });
        return;
      }
      if (!meta.activeRoomId) return;
      const room = rooms.get(meta.activeRoomId);
      if (!room) return;
      const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 800) : '';
      if (!text) return;
      const act = decodeActivity(text);
      if (act) {
        if (act.t === 'poll' || act.t === 'poll_v') {
          safeSend(ws, {
            type: 'chat:blocked',
            reason: 'Polls are only available inside university forums.',
          });
          return;
        }
        if (act.t === 'tod') {
          const slang = checkSlang(`${act.q} ${act.a || ''}`);
          if (slang.blocked) {
            safeSend(ws, {
              type: 'chat:blocked',
              reason: slang.reason || 'This prompt contains restricted language.',
            });
            return;
          }
        }
      } else {
        const slang = checkSlang(text);
        if (slang.blocked) {
          safeSend(ws, {
            type: 'chat:blocked',
            reason: slang.reason || 'This message contains restricted language.',
          });
          return;
        }
      }

      const serialized = JSON.stringify({
        type: 'chat:message',
        roomId: room.id,
        id: crypto.randomUUID(),
        senderUid: meta.uid,
        senderNickname: meta.nickname,
        text,
        timestamp: Date.now(),
      });
      for (const cid of room.clients) {
        const target = clients.get(cid);
        if (target) safeSendRaw(target.ws, serialized);
      }
      return;
    }

    if (type === 'chat:typing') {
      if (!meta.limiter.allow('typing', 20, 5000)) return;
      if (!meta.activeRoomId) return;
      const room = rooms.get(meta.activeRoomId);
      if (!room) return;
      const partnerId = room.clients[0] === meta.id ? room.clients[1] : room.clients[0];
      const partner = clients.get(partnerId);
      if (partner) {
        safeSend(partner.ws, {
          type: 'chat:typing',
          roomId: room.id,
          isTyping: Boolean(msg.isTyping),
        });
      }
    }
  });

  ws.on('close', () => {
    leaveRoom(meta, 'disconnected');
    removeFromQueue(meta);
    leaveForumSubscription(meta);
    unregisterFriendSubscriptions(meta);
    clients.delete(clientId);

    const prevIpCount = connectionsByIp.get(meta.ip) || 1;
    if (prevIpCount <= 1) connectionsByIp.delete(meta.ip);
    else connectionsByIp.set(meta.ip, prevIpCount - 1);

    if (meta.authenticated && meta.uid) {
      const sockSet = onlineUidSockets.get(meta.uid);
      if (sockSet) {
        sockSet.delete(clientId);
        if (sockSet.size === 0) {
          onlineUidSockets.delete(meta.uid);
          notifyFriendsOfUid(meta.uid);
        }
      }
      schedulePresenceBroadcast();
    }
  });
});

// Explicit Google Search Console verification route (mirrors public/google68fa379b7fb8744a.html)
app.get('/google68fa379b7fb8744a.html', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.send('google-site-verification: google68fa379b7fb8744a.html');
});

// ---------------------------------------------------------------------------
// Vite Dev Middleware / Production Static Hosting
// ---------------------------------------------------------------------------
async function start() {
  const distCandidates = [
    path.resolve(process.cwd(), 'dist'),
    path.resolve(__dirname, 'dist'),
    __dirname,
  ];
  const distDir = distCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || '';
  const isProd = process.env.NODE_ENV === 'production' && Boolean(distDir);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'disable-vite-hmr-ws-client',
          enforce: 'post',
          transform(code, id) {
            if (
              id.includes('vite/dist/client/client.mjs') ||
              id.includes('vite/dist/client/bundledDevClient.mjs')
            ) {
              return code.replace(
                /transport\.connect\(createHMRHandler\(handleMessage\)\);?/g,
                '/* HMR WebSocket disabled in middleware mode */'
              );
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Prevent premature 502 drops behind Cloudflare, Cloud Run, and mobile carrier proxies
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusTalk server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start CampusTalk server:', err);
  process.exit(1);
});

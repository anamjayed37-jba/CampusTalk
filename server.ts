import http from 'http';
import https from 'https';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import express from 'express';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { checkSlang } from './src/shared/slangFilter.ts';
import {
  SlidingRateLimiter,
  isOriginAllowed,
  sharedVerifyLimiter,
  verifyStudentIdRequest,
} from './src/server/verifyIdCore.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_WS_PAYLOAD_BYTES = 16 * 1024; // 16 KB
const MAX_TOTAL_WS_CLIENTS = 10_000;
const MAX_WS_PER_IP = 250; // Generous for shared university Wi-Fi / carrier NAT
const PRESENCE_BROADCAST_INTERVAL_MS = 450;
const HEARTBEAT_INTERVAL_MS = 30_000;
const SKIP_COOLDOWN_MS = 12_000;

// Global crash protection so an unexpected edge-case never takes down all active students
process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[server] uncaughtException:', err);
});

// Load public Firebase projectId for cryptographic ID token verification
let firebaseProjectId = process.env.FIREBASE_PROJECT_ID?.trim() || '';
if (!firebaseProjectId) {
  try {
    const candidates = [
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(__dirname, 'firebase-applet-config.json'),
      path.resolve(__dirname, '..', 'firebase-applet-config.json'),
    ];
    for (const cfgPath of candidates) {
      if (fs.existsSync(cfgPath)) {
        const rawCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
        if (typeof rawCfg.projectId === 'string' && rawCfg.projectId.trim()) {
          firebaseProjectId = rawCfg.projectId.trim();
          break;
        }
      }
    }
  } catch (err) {
    console.error('[server] Could not read firebase-applet-config.json:', err);
  }
}

// ---------------------------------------------------------------------------
// Firebase ID Token Verification (uses Google public x509 certs + Node crypto)
// ---------------------------------------------------------------------------
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;
let certsFetchPromise: Promise<Record<string, string>> | null = null;

function fetchGoogleCerts(): Promise<Record<string, string>> {
  if (certsFetchPromise) return certsFetchPromise;
  const promise = new Promise<Record<string, string>>((resolve, reject) => {
    const req = https.get(GOOGLE_CERTS_URL, { timeout: 6000 }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          if (res.statusCode !== 200) {
            return reject(new Error(`Cert fetch HTTP ${res.statusCode}`));
          }
          const parsed = JSON.parse(body) as Record<string, string>;
          const cacheControl = String(res.headers['cache-control'] || '');
          const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
          const maxAgeSec = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 21600) : 3600;
          cachedCerts = parsed;
          certsExpiresAt = Date.now() + maxAgeSec * 1000;
          resolve(parsed);
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('Cert fetch timed out'));
    });
    req.on('error', reject);
  }).finally(() => {
    certsFetchPromise = null;
  });
  certsFetchPromise = promise;
  return promise;
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(
  token: string
): Promise<{ uid: string; email?: string } | null> {
  if (!firebaseProjectId || typeof token !== 'string' || token.length < 100 || token.length > 8192) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    exp?: number;
    iat?: number;
    sub?: string;
    email?: string;
  };
  try {
    header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== firebaseProjectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) return null;
  if (typeof payload.sub !== 'string' || payload.sub.length < 1 || payload.sub.length > 128) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

  try {
    let certs = cachedCerts;
    if (Date.now() >= certsExpiresAt || !certs[header.kid]) {
      certs = await fetchGoogleCerts();
    }
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sigBuf = base64UrlDecode(parts[2]);
    if (!verifier.verify(cert, sigBuf)) return null;

    return { uid: payload.sub, email: typeof payload.email === 'string' ? payload.email : undefined };
  } catch (err) {
    console.error('[auth] Token verification error:', err instanceof Error ? err.message : err);
    return null;
  }
}

function getClientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function isSameOrigin(req: http.IncomingMessage): boolean {
  return isOriginAllowed(
    typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
    typeof req.headers.host === 'string' ? req.headers.host : undefined,
    typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : undefined
  );
}

// ---------------------------------------------------------------------------
// Express App & Student ID Verification Endpoint
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Baseline safe HTTP headers (no X-Frame-Options so AI Studio iframe preview works smoothly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
  next();
});

app.use(express.json({ limit: '14mb' }));

// Graceful JSON parsing / payload size error handler
app.use(
  (
    err: { type?: string; status?: number },
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Image payload is too large. Please upload a smaller photo under 8 MB.' });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    next(err);
  }
);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, uptime: Math.floor(process.uptime()) });
});

app.get('/api/presence', (_req, res) => {
  res.json(getPresenceSnapshot());
});

// Explicit CORS for optional split-host deployments (only reflects allowlisted origins, never '*')
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && isSameOrigin(req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.post('/api/verify-id', async (req, res) => {
  if (!isSameOrigin(req)) {
    return res.status(403).json({ error: 'Cross-origin verification requests are not allowed.' });
  }

  const outcome = await verifyStudentIdRequest({
    imageBase64: req.body?.imageBase64,
    mimeType: req.body?.mimeType,
    clientIp: getClientIp(req),
  });

  return res.status(outcome.status).json(outcome.body);
});

// ---------------------------------------------------------------------------
// HTTP Server + Scalable Real-Time WebSocket Engine
// ---------------------------------------------------------------------------
const server = http.createServer(app);
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: MAX_WS_PAYLOAD_BYTES,
  verifyClient: (info, done) => {
    if (clients.size >= MAX_TOTAL_WS_CLIENTS) {
      return done(false, 503, 'Server busy');
    }
    if (!isSameOrigin(info.req)) {
      return done(false, 403, 'Forbidden origin');
    }
    const ip = getClientIp(info.req);
    if ((connectionsByIp.get(ip) || 0) >= MAX_WS_PER_IP) {
      return done(false, 429, 'Too many connections');
    }
    done(true);
  },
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
  lastPartnerUid: string;
  lastPartnerAt: number;
  limiter: SlidingRateLimiter;
}

interface ActiveRoom {
  id: string;
  mode: MatchMode;
  sharedInterest: string;
  clients: [string, string];
  uids: [string, string];
}

// Primary state maps (O(1) lookups & updates)
const clients = new Map<string, ClientMeta>();
const connectionsByIp = new Map<string, number>();
const onlineUidSockets = new Map<string, Set<string>>(); // uid -> Set<clientId>
const friendSubscribers = new Map<string, Set<string>>(); // targetFriendUid -> Set<subscriberClientId>
const rooms = new Map<string, ActiveRoom>();

// FIFO Indexed Matching Queues (O(1) enqueue/dequeue, O(bucket) matching)
const globalQueue = new Set<string>(); // Set<clientId>
const interestQueueByUni = new Map<string, Set<string>>(); // universityKey -> Set<clientId>

function safeSendRaw(ws: WebSocket, serialized: string) {
  if (ws.readyState !== WebSocket.OPEN) return;
  // Backpressure protection: skip non-critical pushes to badly stalled sockets
  if (ws.bufferedAmount > 512 * 1024) return;
  try {
    ws.send(serialized);
  } catch {
    // ignore transient broken pipe; close handler cleans up
  }
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>) {
  safeSendRaw(ws, JSON.stringify(payload));
}

function removeFromQueue(meta: ClientMeta) {
  if (!meta.queueMode) return;
  if (meta.queueMode === 'global') {
    globalQueue.delete(meta.id);
  } else if (meta.queueMode === 'interest' && meta.universityKey) {
    const bucket = interestQueueByUni.get(meta.universityKey);
    if (bucket) {
      bucket.delete(meta.id);
      if (bucket.size === 0) interestQueueByUni.delete(meta.universityKey);
    }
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
  } else if (meta.universityKey) {
    let bucket = interestQueueByUni.get(meta.universityKey);
    if (!bucket) {
      bucket = new Set();
      interestQueueByUni.set(meta.universityKey, bucket);
    }
    bucket.add(meta.id);
  }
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

// Notify ONLY friends subscribed to `changedUid` (O(degree), not O(N^2)!)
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
  for (const bucket of interestQueueByUni.values()) {
    for (const cid of bucket) {
      const c = clients.get(cid);
      if (c && c.uid) {
        interestWaitingSet.add(c.uid);
        allWaitingSet.add(c.uid);
      }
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

// Coalesced presence broadcast: even 5,000 events/sec broadcast once every ~450ms with 1 JSON.stringify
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

  if (a.queueMode === 'global') {
    return true;
  }

  // Interest Chat: STRICTLY own university ONLY + matching interest(s)
  if (!a.universityKey || !b.universityKey || a.universityKey !== b.universityKey) {
    return false;
  }

  const wantedA = a.queueInterestLower;
  const wantedB = b.queueInterestLower;

  if (wantedA && wantedA !== 'any interest' && !b.interestsSet.has(wantedA) && wantedB !== wantedA) {
    return false;
  }
  if (wantedB && wantedB !== 'any interest' && !a.interestsSet.has(wantedB) && wantedA !== wantedB) {
    return false;
  }
  if ((!wantedA || wantedA === 'any interest') && (!wantedB || wantedB === 'any interest')) {
    if (a.interestsSet.size > 0 && b.interestsSet.size > 0) {
      return hasAnySharedInterest(a, b);
    }
  }
  return true;
}

function buildPartnerPayload(partner: ClientMeta, mode: MatchMode) {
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

function tryMatch(client: ClientMeta) {
  if (!client.queueMode || client.activeRoomId) return;

  const bucket =
    client.queueMode === 'global'
      ? globalQueue
      : interestQueueByUni.get(client.universityKey);

  if (!bucket || bucket.size < 2) return;

  let chosen: ClientMeta | null = null;
  let fallback: ClientMeta | null = null;

  for (const candidateId of bucket) {
    if (candidateId === client.id) continue;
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

  // Only bypass skip cooldown if no fresh stranger is waiting and user waited a moment or queue has only 2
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

// Heartbeat sweeps zombie connections so online counts & RAM never leak
const heartbeatTimer = setInterval(() => {
  sharedVerifyLimiter.cleanup();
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

wss.on('close', () => {
  clearInterval(heartbeatTimer);
  if (presenceTimer) clearTimeout(presenceTimer);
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
    lastPartnerUid: '',
    lastPartnerAt: 0,
    limiter: new SlidingRateLimiter(),
  };

  clients.set(clientId, meta);
  safeSend(ws, getPresenceSnapshot());

  ws.on('pong', () => {
    meta.isAlive = true;
  });

  ws.on('error', () => {
    // Prevent uncaught socket error events from bubbling
  });

  ws.on('message', async (raw) => {
    if (!meta.limiter.allow('any', 60, 5000)) {
      return;
    }

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'presence:hello') {
      if (!meta.limiter.allow('hello', 12, 15_000)) return;

      const idToken = typeof msg.idToken === 'string' ? msg.idToken : '';
      let verifiedUid = '';

      if (meta.authenticated && meta.uid) {
        // Already cryptographically verified on this socket; disallow changing UID
        verifiedUid = meta.uid;
      } else {
        const verified = await verifyFirebaseIdToken(idToken);
        if (!verified) {
          safeSend(ws, {
            type: 'auth:error',
            reason: 'Session verification failed. Please sign in again.',
          });
          return;
        }
        verifiedUid = verified.uid;
      }

      // Guard if socket disconnected while verifying token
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

      const rawNick = typeof msg.nickname === 'string' ? msg.nickname.trim().slice(0, 24) : 'Student';
      const nickCheck = checkSlang(rawNick);
      meta.nickname = rawNick && !nickCheck.blocked ? rawNick : 'Student';

      const prevUniKey = meta.universityKey;
      meta.university = typeof msg.university === 'string' ? msg.university.trim().slice(0, 120) : '';
      meta.universityKey = meta.university.toLowerCase();
      meta.department = typeof msg.department === 'string' ? msg.department.trim().slice(0, 100) : '';

      const cleanInterests = Array.isArray(msg.interests)
        ? msg.interests
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => x.trim().slice(0, 40))
            .slice(0, 50)
        : [];
      meta.interests = cleanInterests;
      meta.interestsSet = new Set(cleanInterests.map((x) => x.toLowerCase()));

      meta.showUniversityInGlobal = Boolean(msg.showUniversityInGlobal);
      meta.showInterestsInGlobal = Boolean(msg.showInterestsInGlobal);

      const nextFriends = new Set(
        Array.isArray(msg.friendUids)
          ? msg.friendUids
              .filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 128)
              .slice(0, 300)
          : []
      );
      registerFriendSubscriptions(meta, nextFriends);

      meta.blockedUids = new Set(
        Array.isArray(msg.blockedUids)
          ? msg.blockedUids
              .filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 128)
              .slice(0, 300)
          : []
      );

      // Re-index interest queue if user edited university in Profile while waiting
      if (meta.queueMode === 'interest' && prevUniKey !== meta.universityKey) {
        if (prevUniKey) {
          const oldBucket = interestQueueByUni.get(prevUniKey);
          if (oldBucket) {
            oldBucket.delete(meta.id);
            if (oldBucket.size === 0) interestQueueByUni.delete(prevUniKey);
          }
        }
        if (meta.universityKey) {
          let newBucket = interestQueueByUni.get(meta.universityKey);
          if (!newBucket) {
            newBucket = new Set();
            interestQueueByUni.set(meta.universityKey, newBucket);
          }
          newBucket.add(meta.id);
        }
      }

      // Immediately push auth:ready, friend statuses, and fresh presence snapshot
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

    // All subsequent actions strictly require a cryptographically verified Firebase UID
    if (!meta.authenticated || !meta.uid) return;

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

      const slang = checkSlang(text);
      if (slang.blocked) {
        safeSend(ws, {
          type: 'chat:blocked',
          reason: slang.reason || 'This message contains restricted language.',
        });
        return;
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
      return;
    }

    if (type === 'friend:notify') {
      if (!meta.limiter.allow('friendNotify', 8, 15_000)) return;
      const targetUid = typeof msg.toUid === 'string' ? msg.toUid.slice(0, 128) : '';
      if (!targetUid || targetUid === meta.uid) return;
      const targetSockets = onlineUidSockets.get(targetUid);
      if (!targetSockets) return;
      for (const targetCid of targetSockets) {
        const target = clients.get(targetCid);
        if (target && !target.blockedUids.has(meta.uid)) {
          safeSend(target.ws, {
            type: 'friend:incoming',
            fromUid: meta.uid,
            fromNickname: meta.nickname,
            fromUniversity: meta.university,
          });
        }
      }
    }
  });

  ws.on('close', () => {
    leaveRoom(meta, 'disconnected');
    removeFromQueue(meta);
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
      server: { middlewareMode: true },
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

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusTalk server listening on http://localhost:${PORT}`);
    console.log(`Firebase Auth token verification project: ${firebaseProjectId || 'not configured'}`);
  });
}

start().catch((err) => {
  console.error('Failed to start CampusTalk server:', err);
  process.exit(1);
});

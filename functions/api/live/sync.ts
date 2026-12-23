import {
  isOriginAllowed,
  parseCookieHeader,
  verifyEdgeSessionToken,
} from '../../../src/server/verifyIdCore.ts';
import {
  liveSyncTick,
  type LiveSyncAction,
} from '../../../src/server/edgeLiveStore.ts';

interface CloudflareEnv {
  GEMINI_API_KEY?: string;
  SESSION_SECRET?: string;
  APP_URL?: string;
  ALLOWED_ORIGINS?: string;
  CF_PAGES_URL?: string;
}

interface CloudflarePagesContext {
  request: Request;
  env: CloudflareEnv;
}

const SESSION_COOKIE_NAME = 'ct_session';

const BASE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function extractToken(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  const cookies = parseCookieHeader(request.headers.get('cookie'));
  return cookies[SESSION_COOKIE_NAME] || null;
}

export async function onRequestPost(context: CloudflarePagesContext): Promise<Response> {
  const { request, env } = context;

  const origin = request.headers.get('origin') || undefined;
  const host = request.headers.get('host') || undefined;
  const fwdHost = request.headers.get('x-forwarded-host') || undefined;
  if (
    !isOriginAllowed(origin, host, fwdHost, {
      appUrl: env.APP_URL || env.CF_PAGES_URL,
      allowedOrigins: env.ALLOWED_ORIGINS,
    })
  ) {
    return new Response(JSON.stringify({ error: 'Cross-origin request rejected.' }), {
      status: 403,
      headers: BASE_HEADERS,
    });
  }

  const token = extractToken(request);
  const payload = await verifyEdgeSessionToken(
    token,
    env.SESSION_SECRET,
    env.GEMINI_API_KEY
  );
  if (!payload) {
    return new Response(
      JSON.stringify({ error: 'Please scan your Student ID card to enter CampusTalk.' }),
      { status: 401, headers: BASE_HEADERS }
    );
  }

  let body: Record<string, unknown> = {};
  try {
    const raw = await request.json();
    if (raw && typeof raw === 'object') {
      body = raw as Record<string, unknown>;
    }
  } catch {
    body = {};
  }

  const p = payload.profile || {};
  const profileInterests = Array.isArray(p.interests)
    ? p.interests.filter((x): x is string => typeof x === 'string')
    : [];
  const profileCustom = Array.isArray(p.customInterests)
    ? p.customInterests.filter((x): x is string => typeof x === 'string')
    : [];

  const bodyInterests = Array.isArray(body.interests)
    ? body.interests.filter((x): x is string => typeof x === 'string')
    : [...profileInterests, ...profileCustom];

  const friendUids = Array.isArray(body.friendUids)
    ? body.friendUids.filter((x): x is string => typeof x === 'string')
    : [];
  const blockedUids = Array.isArray(body.blockedUids)
    ? body.blockedUids.filter((x): x is string => typeof x === 'string')
    : [];

  const rawAction = body.action && typeof body.action === 'object'
    ? (body.action as Record<string, unknown>)
    : undefined;

  let action: LiveSyncAction | undefined;
  if (rawAction && typeof rawAction.type === 'string') {
    const allowedTypes = new Set([
      'heartbeat',
      'queue:join',
      'queue:leave',
      'match:leave',
      'chat:message',
      'chat:typing',
    ]);
    if (allowedTypes.has(rawAction.type)) {
      action = {
        type: rawAction.type as LiveSyncAction['type'],
        mode: rawAction.mode === 'interest' ? 'interest' : 'global',
        interest: typeof rawAction.interest === 'string' ? rawAction.interest : '',
        text: typeof rawAction.text === 'string' ? rawAction.text : '',
        isTyping: Boolean(rawAction.isTyping),
        reason: rawAction.reason === 'blocked' ? 'blocked' : 'left',
      };
    }
  }

  const result = await liveSyncTick({
    uid: payload.uid,
    nickname: typeof p.nickname === 'string' ? p.nickname : 'Student',
    university: typeof p.university === 'string' ? p.university : '',
    department: typeof p.department === 'string' ? p.department : '',
    interests: bodyInterests,
    showUniversityInGlobal: Boolean(p.showUniversityInGlobal),
    showInterestsInGlobal: Boolean(p.showInterestsInGlobal),
    friendUids,
    blockedUids,
    action,
  });

  return new Response(JSON.stringify(result), {
    status: 200,
    headers: BASE_HEADERS,
  });
}

export async function onRequest(): Promise<Response> {
  return new Response(JSON.stringify({ error: 'Method not allowed' }), {
    status: 405,
    headers: { ...BASE_HEADERS, Allow: 'POST' },
  });
}

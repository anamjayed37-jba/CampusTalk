import {
  isOriginAllowed,
  parseCookieHeader,
  signEdgeSessionToken,
  verifyEdgeSessionToken,
} from '../../src/server/verifyIdCore.ts';
import { checkSlang } from '../../src/shared/slangFilter.ts';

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
const SESSION_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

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

export async function onRequestPut(context: CloudflarePagesContext): Promise<Response> {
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
    return new Response(JSON.stringify({ error: 'Invalid JSON request body.' }), {
      status: 400,
      headers: BASE_HEADERS,
    });
  }

  const existing = payload.profile || {};
  const existingNickname = typeof existing.nickname === 'string' ? existing.nickname : 'Student';
  const existingBio = typeof existing.bio === 'string' ? existing.bio : '';
  const existingUniversity = typeof existing.university === 'string' ? existing.university : '';
  const existingDepartment = typeof existing.department === 'string' ? existing.department : '';
  const existingCustom = Array.isArray(existing.customInterests) ? existing.customInterests : [];
  const existingInterests = Array.isArray(existing.interests) ? existing.interests : [];

  const nickname = String(body.nickname ?? existingNickname).trim().slice(0, 24);
  if (nickname.length < 2) {
    return new Response(
      JSON.stringify({ error: 'Anonymous nickname must be between 2 and 24 characters.' }),
      { status: 400, headers: BASE_HEADERS }
    );
  }
  if (checkSlang(nickname).blocked) {
    return new Response(
      JSON.stringify({ error: 'Nickname contains restricted language.' }),
      { status: 400, headers: BASE_HEADERS }
    );
  }

  const bio = String(body.bio ?? existingBio).trim().slice(0, 280);
  if (checkSlang(bio).blocked) {
    return new Response(
      JSON.stringify({ error: 'Bio contains restricted language.' }),
      { status: 400, headers: BASE_HEADERS }
    );
  }

  const MAX_TOTAL_INTERESTS = 8;
  const rawCustom = Array.isArray(body.customInterests) ? body.customInterests : existingCustom;
  const customInterests: string[] = [];
  for (const item of rawCustom) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 32);
    if (!clean) continue;
    if (checkSlang(clean).blocked) {
      return new Response(
        JSON.stringify({ error: 'One of your custom hobbies contains restricted language.' }),
        { status: 400, headers: BASE_HEADERS }
      );
    }
    if (!customInterests.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      customInterests.push(clean);
    }
    if (customInterests.length >= MAX_TOTAL_INTERESTS) break;
  }

  const rawInterests = Array.isArray(body.interests) ? body.interests : existingInterests;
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

  const university = String(body.university ?? existingUniversity).trim().slice(0, 120) || existingUniversity;
  const department = String(body.department ?? existingDepartment).trim().slice(0, 100);
  const now = Date.now();

  const nextProfile = {
    ...existing,
    uid: payload.uid,
    nickname,
    university,
    department,
    bio,
    interests,
    customInterests,
    showUniversityInGlobal: Boolean(body.showUniversityInGlobal),
    showInterestsInGlobal: Boolean(body.showInterestsInGlobal),
    showUniversityInVoice:
      body.showUniversityInVoice !== undefined
        ? Boolean(body.showUniversityInVoice)
        : Boolean(existing.showUniversityInVoice),
    showDepartmentInVoice:
      body.showDepartmentInVoice !== undefined
        ? Boolean(body.showDepartmentInVoice)
        : Boolean(existing.showDepartmentInVoice),
    showInterestsInVoice:
      body.showInterestsInVoice !== undefined
        ? Boolean(body.showInterestsInVoice)
        : Boolean(existing.showInterestsInVoice),
    verified: true,
    updatedAt: now,
  };

  const sessionToken = await signEdgeSessionToken(
    {
      uid: payload.uid,
      profile: nextProfile,
      sessionInfo: payload.sessionInfo,
      iat: payload.iat || now,
      exp: payload.exp || now + SESSION_MAX_AGE_SECONDS * 1000,
    },
    env.SESSION_SECRET,
    env.GEMINI_API_KEY
  );

  const isHttps = request.url.startsWith('https://');
  const cookieAttrs = isHttps
    ? 'HttpOnly; Secure; SameSite=Lax'
    : 'HttpOnly; SameSite=Lax';

  return new Response(JSON.stringify({ profile: nextProfile }), {
    status: 200,
    headers: {
      ...BASE_HEADERS,
      'Set-Cookie': `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; ${cookieAttrs}`,
    },
  });
}

export async function onRequest(): Promise<Response> {
  return new Response(JSON.stringify({ error: 'Method not allowed' }), {
    status: 405,
    headers: { ...BASE_HEADERS, Allow: 'PUT' },
  });
}

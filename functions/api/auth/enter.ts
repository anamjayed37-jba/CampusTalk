import {
  isOriginAllowed,
  parseCookieHeader,
  signEdgeSessionToken,
  verifyEdgeSessionToken,
  verifyVerificationToken,
} from '../../../src/server/verifyIdCore.ts';
import { checkSlang } from '../../../src/shared/slangFilter.ts';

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

function randomFourDigitSuffix(): string {
  const arr = new Uint32Array(1);
  globalThis.crypto.getRandomValues(arr);
  return String(1000 + (arr[0] % 9000));
}

function sanitizeBrowserId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^[a-zA-Z0-9_-]{12,64}$/.test(s) ? s : '';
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

  let parsedBody: Record<string, unknown> = {};
  try {
    const raw = await request.json();
    if (raw && typeof raw === 'object') {
      parsedBody = raw as Record<string, unknown>;
    }
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON request body.' }), {
      status: 400,
      headers: BASE_HEADERS,
    });
  }

  const verificationToken = String(parsedBody.verificationToken || '');
  const verifiedPayload = await verifyVerificationToken(
    verificationToken,
    env.SESSION_SECRET,
    env.GEMINI_API_KEY
  );
  if (!verifiedPayload) {
    return new Response(
      JSON.stringify({
        error: 'Student ID check expired or missing. Please scan your Student ID card again.',
      }),
      { status: 400, headers: BASE_HEADERS }
    );
  }

  const requestedBrowserId = sanitizeBrowserId(parsedBody.browserId);
  const cookies = parseCookieHeader(request.headers.get('cookie'));
  const existingToken = cookies[SESSION_COOKIE_NAME] || null;
  const existingSession = await verifyEdgeSessionToken(
    existingToken,
    env.SESSION_SECRET,
    env.GEMINI_API_KEY
  );

  // Same browser keeps its existing identity; any different browser/device ALWAYS gets a brand-new identity
  const isSameBrowser = Boolean(
    existingSession &&
      existingSession.uid &&
      (!existingSession.browserId ||
        !requestedBrowserId ||
        existingSession.browserId === requestedBrowserId)
  );

  const requestedNickname = String(parsedBody.nickname || '').trim().slice(0, 24);
  if (requestedNickname && requestedNickname.length < 2) {
    return new Response(
      JSON.stringify({ error: 'Choose an anonymous nickname (2–24 characters).' }),
      { status: 400, headers: BASE_HEADERS }
    );
  }
  if (requestedNickname && checkSlang(requestedNickname).blocked) {
    return new Response(
      JSON.stringify({ error: 'Nickname contains restricted language. Please choose another.' }),
      { status: 400, headers: BASE_HEADERS }
    );
  }

  const existingProfile = isSameBrowser ? existingSession!.profile || {} : {};
  const existingNickname =
    typeof existingProfile.nickname === 'string' && existingProfile.nickname.trim().length >= 2
      ? existingProfile.nickname.trim()
      : '';
  const cleanNickname =
    requestedNickname || existingNickname || `Student${randomFourDigitSuffix()}`;

  const chosenDept = String(
    parsedBody.department ||
      parsedBody.program ||
      verifiedPayload.department ||
      (typeof existingProfile.department === 'string' ? existingProfile.department : '') ||
      'Other'
  )
    .trim()
    .slice(0, 100);

  const uid = isSameBrowser
    ? existingSession!.uid
    : globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  const browserId =
    requestedBrowserId ||
    (isSameBrowser && existingSession?.browserId ? existingSession.browserId : `br_${uid}`);
  const now = Date.now();

  const profile = {
    ...(isSameBrowser ? existingProfile : {}),
    uid,
    nickname: cleanNickname,
    university: verifiedPayload.university.slice(0, 120),
    department: chosenDept || 'Other',
    bio: isSameBrowser && typeof existingProfile.bio === 'string' ? existingProfile.bio : '',
    interests:
      isSameBrowser && Array.isArray(existingProfile.interests) ? existingProfile.interests : [],
    customInterests:
      isSameBrowser && Array.isArray(existingProfile.customInterests)
        ? existingProfile.customInterests
        : [],
    showUniversityInGlobal: isSameBrowser ? Boolean(existingProfile.showUniversityInGlobal) : false,
    showInterestsInGlobal: isSameBrowser ? Boolean(existingProfile.showInterestsInGlobal) : false,
    showUniversityInVoice: isSameBrowser ? Boolean(existingProfile.showUniversityInVoice) : false,
    showDepartmentInVoice: isSameBrowser ? Boolean(existingProfile.showDepartmentInVoice) : false,
    showInterestsInVoice: isSameBrowser ? Boolean(existingProfile.showInterestsInVoice) : false,
    verified: true,
    createdAt:
      isSameBrowser && existingProfile.createdAt ? existingProfile.createdAt : now,
    updatedAt: now,
  };

  const sessionInfo = {
    studyPeriod: verifiedPayload.studyPeriod.slice(0, 60),
    graduationYear: verifiedPayload.graduationYear,
    verifiedAt: now,
  };

  const sessionToken = await signEdgeSessionToken(
    {
      uid,
      browserId,
      profile,
      sessionInfo,
      iat: now,
      exp: now + SESSION_MAX_AGE_SECONDS * 1000,
    },
    env.SESSION_SECRET,
    env.GEMINI_API_KEY
  );

  const isHttps = request.url.startsWith('https://');
  const cookieAttrs = isHttps
    ? 'HttpOnly; Secure; SameSite=Lax'
    : 'HttpOnly; SameSite=Lax';

  return new Response(
    JSON.stringify({
      sessionToken,
      profile,
      sessionInfo,
      reusedBrowserIdentity: isSameBrowser,
    }),
    {
      status: isSameBrowser ? 200 : 201,
      headers: {
        ...BASE_HEADERS,
        'Set-Cookie': `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; ${cookieAttrs}`,
      },
    }
  );
}

export async function onRequest(): Promise<Response> {
  return new Response(JSON.stringify({ error: 'Method not allowed' }), {
    status: 405,
    headers: { ...BASE_HEADERS, Allow: 'POST' },
  });
}

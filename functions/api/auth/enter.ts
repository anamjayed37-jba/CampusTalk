import {
  isOriginAllowed,
  signEdgeSessionToken,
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

  let cleanNickname = String(parsedBody.nickname || '').trim().slice(0, 24);
  if (!cleanNickname) {
    cleanNickname = `Student${randomFourDigitSuffix()}`;
  }
  if (cleanNickname.length < 2) {
    return new Response(
      JSON.stringify({ error: 'Choose an anonymous nickname (2–24 characters).' }),
      { status: 400, headers: BASE_HEADERS }
    );
  }
  if (checkSlang(cleanNickname).blocked) {
    return new Response(
      JSON.stringify({ error: 'Nickname contains restricted language. Please choose another.' }),
      { status: 400, headers: BASE_HEADERS }
    );
  }

  const chosenDept = String(
    parsedBody.department || parsedBody.program || verifiedPayload.department || 'Other'
  )
    .trim()
    .slice(0, 100);

  const uid = globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  const now = Date.now();

  const profile = {
    uid,
    nickname: cleanNickname,
    university: verifiedPayload.university.slice(0, 120),
    department: chosenDept || 'Other',
    bio: '',
    interests: [] as string[],
    customInterests: [] as string[],
    showUniversityInGlobal: false,
    showInterestsInGlobal: false,
    verified: true,
    createdAt: now,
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
    }),
    {
      status: 201,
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

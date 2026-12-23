import {
  isOriginAllowed,
  parseCookieHeader,
  verifyEdgeSessionToken,
} from '../../../../../src/server/verifyIdCore.ts';
import {
  readEdgeForumMessages,
  writeEdgeForumMessages,
} from '../../../../../src/server/edgeForumStore.ts';
import { UNIVERSITY_DIRECTORY } from '../../../../../src/shared/universities.ts';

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
  params: { slug?: string | string[]; messageId?: string | string[] };
}

const SESSION_COOKIE_NAME = 'ct_session';
const VALID_UNIVERSITY_SLUGS = new Set(UNIVERSITY_DIRECTORY.map((u) => u.slug));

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

function getParam(val: string | string[] | undefined): string {
  const raw = Array.isArray(val) ? val[0] : val;
  return String(raw || '').trim();
}

export async function onRequestDelete(context: CloudflarePagesContext): Promise<Response> {
  const { request, env, params } = context;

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

  const slug = getParam(params?.slug);
  const messageId = getParam(params?.messageId);
  if (!VALID_UNIVERSITY_SLUGS.has(slug)) {
    return new Response(JSON.stringify({ error: 'University forum not found.' }), {
      status: 404,
      headers: BASE_HEADERS,
    });
  }

  const messages = await readEdgeForumMessages(slug);
  const target = messages.find((m) => m.id === messageId);
  if (!target) {
    return new Response(JSON.stringify({ error: 'Message not found.' }), {
      status: 404,
      headers: BASE_HEADERS,
    });
  }
  if (target.senderUid !== payload.uid) {
    return new Response(
      JSON.stringify({ error: 'You can only delete your own messages.' }),
      { status: 403, headers: BASE_HEADERS }
    );
  }

  const next = messages.filter((m) => m.id !== messageId);
  await writeEdgeForumMessages(slug, next);

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: BASE_HEADERS,
  });
}

export async function onRequest(): Promise<Response> {
  return new Response(JSON.stringify({ error: 'Method not allowed' }), {
    status: 405,
    headers: { ...BASE_HEADERS, Allow: 'DELETE' },
  });
}

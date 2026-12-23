import {
  parseCookieHeader,
  verifyEdgeSessionToken,
} from '../../src/server/verifyIdCore.ts';
import { readEdgeForumSummaries } from '../../src/server/edgeForumStore.ts';
import { UNIVERSITY_DIRECTORY } from '../../src/shared/universities.ts';

interface CloudflareEnv {
  GEMINI_API_KEY?: string;
  SESSION_SECRET?: string;
}

interface CloudflarePagesContext {
  request: Request;
  env: CloudflareEnv;
}

const SESSION_COOKIE_NAME = 'ct_session';
const ALL_UNIVERSITY_SLUGS = UNIVERSITY_DIRECTORY.map((u) => u.slug);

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

export async function onRequestGet(context: CloudflarePagesContext): Promise<Response> {
  const { request, env } = context;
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

  const summaries = await readEdgeForumSummaries(ALL_UNIVERSITY_SLUGS);
  return new Response(
    JSON.stringify({ summaries, retentionHours: 24 }),
    { status: 200, headers: BASE_HEADERS }
  );
}

export async function onRequest(): Promise<Response> {
  return new Response(JSON.stringify({ error: 'Method not allowed' }), {
    status: 405,
    headers: { ...BASE_HEADERS, Allow: 'GET' },
  });
}

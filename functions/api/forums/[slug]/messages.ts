import {
  isOriginAllowed,
  parseCookieHeader,
  validateGifDataUrl,
  verifyEdgeSessionToken,
} from '../../../../src/server/verifyIdCore.ts';
import {
  EDGE_FORUM_RETENTION_MS,
  hashAnonSuffix,
  readEdgeForumMessages,
  writeEdgeForumMessages,
} from '../../../../src/server/edgeForumStore.ts';
import { checkSlang } from '../../../../src/shared/slangFilter.ts';
import { UNIVERSITY_DIRECTORY } from '../../../../src/shared/universities.ts';
import type { ForumMessage } from '../../../../src/types.ts';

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
  params: { slug?: string | string[] };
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

function getSlugParam(params: { slug?: string | string[] }): string {
  const raw = Array.isArray(params?.slug) ? params.slug[0] : params?.slug;
  return String(raw || '').trim();
}

export async function onRequestGet(context: CloudflarePagesContext): Promise<Response> {
  const { request, env, params } = context;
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

  const slug = getSlugParam(params);
  if (!VALID_UNIVERSITY_SLUGS.has(slug)) {
    return new Response(JSON.stringify({ error: 'University forum not found.' }), {
      status: 404,
      headers: BASE_HEADERS,
    });
  }

  const messages = await readEdgeForumMessages(slug);
  return new Response(
    JSON.stringify({
      slug,
      messages,
      activeCount: 1,
      retentionHours: 24,
    }),
    { status: 200, headers: BASE_HEADERS }
  );
}

export async function onRequestPost(context: CloudflarePagesContext): Promise<Response> {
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

  const slug = getSlugParam(params);
  if (!VALID_UNIVERSITY_SLUGS.has(slug)) {
    return new Response(JSON.stringify({ error: 'University forum not found.' }), {
      status: 404,
      headers: BASE_HEADERS,
    });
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

  const text = String(body.text || '').trim().slice(0, 800);
  const mediaBase64 = typeof body.mediaBase64 === 'string' ? body.mediaBase64 : '';
  const hideNickname = Boolean(body.hideNickname);

  if (!text && !mediaBase64) {
    return new Response(
      JSON.stringify({ error: 'Write a message, emoji, or attach a GIF.' }),
      { status: 400, headers: BASE_HEADERS }
    );
  }

  if (text) {
    const slang = checkSlang(text);
    if (slang.blocked) {
      return new Response(
        JSON.stringify({
          error: slang.reason || 'This message contains restricted language.',
        }),
        { status: 400, headers: BASE_HEADERS }
      );
    }
  }

  // Strictly GIF-only in University Forums (reject PNG, JPG, WebP, SVG, etc.)
  let mediaUrl: string | undefined;
  let mediaMime: string | undefined;
  if (mediaBase64) {
    const validated = validateGifDataUrl(mediaBase64);
    if ('error' in validated) {
      return new Response(JSON.stringify({ error: validated.error }), {
        status: 400,
        headers: BASE_HEADERS,
      });
    }
    mediaUrl = validated.dataUrl;
    mediaMime = validated.mimeType;
  }

  const now = Date.now();
  const anonSuffix = await hashAnonSuffix(payload.uid, slug, now);
  const nickname =
    typeof payload.profile?.nickname === 'string' && payload.profile.nickname.trim()
      ? payload.profile.nickname.trim()
      : `Anon #${anonSuffix}`;

  const msg: ForumMessage = {
    id: globalThis.crypto.randomUUID(),
    universitySlug: slug,
    senderUid: payload.uid,
    senderLabel: hideNickname ? `Anon #${anonSuffix}` : nickname,
    isAnonymousAlias: hideNickname,
    text,
    ...(mediaUrl ? { mediaUrl, mediaMime } : {}),
    createdAt: now,
    expiresAt: now + EDGE_FORUM_RETENTION_MS,
  };

  const existing = await readEdgeForumMessages(slug);
  await writeEdgeForumMessages(slug, [...existing, msg]);

  return new Response(JSON.stringify({ message: msg }), {
    status: 201,
    headers: BASE_HEADERS,
  });
}

export async function onRequest(): Promise<Response> {
  return new Response(JSON.stringify({ error: 'Method not allowed' }), {
    status: 405,
    headers: { ...BASE_HEADERS, Allow: 'GET, POST' },
  });
}

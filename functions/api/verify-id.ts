import { isOriginAllowed, verifyStudentIdRequest } from '../../src/server/verifyIdCore.ts';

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

const BASE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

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
    return new Response(
      JSON.stringify({ error: 'Cross-origin verification requests are not allowed.' }),
      { status: 403, headers: BASE_HEADERS }
    );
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

  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    'unknown';

  const outcome = await verifyStudentIdRequest({
    imageBase64: parsedBody.imageBase64,
    mimeType: parsedBody.mimeType,
    clientIp,
    apiKey: env.GEMINI_API_KEY,
    sessionSecret: env.SESSION_SECRET,
  });

  return new Response(JSON.stringify(outcome.body), {
    status: outcome.status,
    headers: BASE_HEADERS,
  });
}

export async function onRequest(): Promise<Response> {
  return new Response(JSON.stringify({ error: 'Method not allowed' }), {
    status: 405,
    headers: { ...BASE_HEADERS, Allow: 'POST' },
  });
}

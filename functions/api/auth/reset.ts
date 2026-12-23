const SESSION_COOKIE_NAME = 'ct_session';

const BASE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

export async function onRequestPost(context: { request: Request }): Promise<Response> {
  const isHttps = context.request.url.startsWith('https://');
  const cookieAttrs = isHttps
    ? 'HttpOnly; Secure; SameSite=Lax'
    : 'HttpOnly; SameSite=Lax';

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      ...BASE_HEADERS,
      'Set-Cookie': `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; ${cookieAttrs}`,
    },
  });
}

export async function onRequest(): Promise<Response> {
  return new Response(JSON.stringify({ error: 'Method not allowed' }), {
    status: 405,
    headers: { ...BASE_HEADERS, Allow: 'POST' },
  });
}

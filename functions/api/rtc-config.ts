import { resolveIceServers, type TurnEnv } from '../../src/shared/rtcIce';
import { parseCookieHeader, verifyEdgeSessionToken } from '../../src/server/verifyIdCore.ts';

export async function onRequestGet(context: {
  request: Request;
  env: TurnEnv & { SESSION_SECRET?: string; GEMINI_API_KEY?: string };
}): Promise<Response> {
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  // Stop other websites from using your TURN quota through a visitor's browser.
  if (context.request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers });
  }
  // TURN credentials cost money to use, so only signed-in students receive them
  const auth = context.request.headers.get('authorization');
  const token =
    (auth?.startsWith('Bearer ') && auth.slice(7).trim()) ||
    parseCookieHeader(context.request.headers.get('cookie')).ct_session;
  const session = await verifyEdgeSessionToken(
    token,
    context.env.SESSION_SECRET,
    context.env.GEMINI_API_KEY
  );
  if (!session) {
    return new Response(JSON.stringify({ error: 'Please sign in first.' }), { status: 401, headers });
  }
  const config = await resolveIceServers(context.env);
  return new Response(JSON.stringify(config), { status: 200, headers });
}

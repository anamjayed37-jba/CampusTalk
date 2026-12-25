import { resolveIceServers, type TurnEnv } from '../../src/shared/rtcIce';

export async function onRequestGet(context: { request: Request; env: TurnEnv }): Promise<Response> {
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  // Stop other websites from using your TURN quota through a visitor's browser.
  if (context.request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers });
  }
  const config = await resolveIceServers(context.env);
  return new Response(JSON.stringify(config), { status: 200, headers });
}

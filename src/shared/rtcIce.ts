// ICE server list shared by the Cloudflare Pages Function and the Node server.
// STUN only finds a direct path. TURN relays the audio when two networks
// (mobile data, separate home routers) block that direct path.

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface TurnEnv {
  CLOUDFLARE_TURN_KEY_ID?: string;
  CLOUDFLARE_TURN_API_TOKEN?: string;
  TURN_URLS?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
}

const STUN_SERVERS: IceServer[] = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
];

// Long enough that credentials do not expire in the middle of a call.
const TURN_TTL_SECONDS = 4 * 60 * 60;

export async function resolveIceServers(
  env: TurnEnv
): Promise<{ iceServers: IceServer[]; hasTurn: boolean }> {
  const iceServers: IceServer[] = [...STUN_SERVERS];
  let hasTurn = false;

  const keyId = (env.CLOUDFLARE_TURN_KEY_ID || '').trim();
  const token = (env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
  if (keyId && token) {
    try {
      const resp = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
          signal: AbortSignal.timeout(5_000),
        }
      );
      if (resp.ok) {
        const json = (await resp.json()) as { iceServers?: IceServer | IceServer[] };
        for (const server of [json.iceServers || []].flat()) {
          // Browsers block port 53, which only slows down connection setup.
          const urls = [server.urls].flat().filter((u) => !/:53(\?|$)/.test(u));
          if (urls.length === 0 || !server.username) continue;
          iceServers.push({ ...server, urls });
          hasTurn = true;
        }
      } else {
        console.error('[rtc-config] Cloudflare TURN request failed:', resp.status);
      }
    } catch {
      console.error('[rtc-config] Cloudflare TURN request timed out or failed');
    }
  }

  // Any other TURN provider (Metered, ExpressTURN, your own coturn).
  const urls = (env.TURN_URLS || '')
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^turns?:/i.test(u));
  const username = (env.TURN_USERNAME || '').trim();
  const credential = (env.TURN_CREDENTIAL || '').trim();
  if (urls.length > 0 && username && credential) {
    iceServers.push({ urls, username, credential });
    hasTurn = true;
  }

  return { iceServers, hasTurn };
}

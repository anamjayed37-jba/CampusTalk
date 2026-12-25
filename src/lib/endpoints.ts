import { buildServiceWsUrl } from './voiceProtocol';

// Optional override when frontend (e.g. Vercel/Netlify) and backend (e.g. Render/Railway)
// are hosted on separate domains. Leave empty for single-host deployments.
const rawApiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const rawWsUrl = (import.meta.env.VITE_WS_URL || '').trim();

export function getApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return rawApiBase ? `${rawApiBase}${normalized}` : normalized;
}

export function getWebSocketUrl(): string {
  if (rawWsUrl) return rawWsUrl;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function getVoiceRelayWsUrl(roomId: string, uid: string): string {
  // /ws-voice lives on this running app server — always connect same-origin so
  // stale external VITE_WS_URL / VITE_API_BASE_URL values (e.g. static Pages hosts)
  // never misroute live voice audio away from the server.
  return buildServiceWsUrl('/ws-voice', { room: roomId, uid }, {
    protocol: window.location.protocol,
    host: window.location.host,
  });
}

export function getPresenceWsUrl(uid: string): string {
  return buildServiceWsUrl('/ws-presence', { uid }, {
    protocol: window.location.protocol,
    host: window.location.host,
  });
}

export function hasCustomWsUrl(): boolean {
  return Boolean(rawWsUrl);
}

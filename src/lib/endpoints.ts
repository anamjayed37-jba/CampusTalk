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

export function hasCustomWsUrl(): boolean {
  return Boolean(rawWsUrl);
}

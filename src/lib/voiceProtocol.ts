export const RELAY_SAMPLE_RATE = 16_000;
export const RELAY_CHUNK_SAMPLES = 2_048; // ~128ms mono 16kHz PCM => 4 KB per frame
export const RELAY_SIGNAL_PAYLOAD = '{"__ctRelay":1}';

/**
 * Downsamples mono Float32 PCM (e.g. 48kHz / 44.1kHz hardware mic) to 16kHz Int16 PCM.
 */
export function downsampleToInt16(
  input: Float32Array,
  inputRate: number,
  outputRate = RELAY_SAMPLE_RATE
): Int16Array {
  if (input.length === 0) return new Int16Array(0);
  if (inputRate === outputRate || inputRate <= 0 || outputRate <= 0) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputRate / outputRate;
  const newLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLen);
  for (let i = 0; i < newLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    if (end <= start) {
      const idx = Math.min(input.length - 1, start);
      const s = Math.max(-1, Math.min(1, input[idx]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      continue;
    }
    let sum = 0;
    for (let j = start; j < end; j += 1) {
      sum += input[j];
    }
    const avg = sum / (end - start);
    const s = Math.max(-1, Math.min(1, avg));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

/**
 * Safely decodes an incoming binary PCM buffer (16kHz Int16 mono) and linearly resamples
 * it to the target AudioContext hardware sampleRate (avoids iOS Safari / WebView failures
 * when AudioContext rejects low sample rates like 16kHz).
 */
export function upsampleInt16ToFloat32(
  buffer: ArrayBuffer,
  inputRate: number,
  outputRate: number
): { samples: Float32Array; peak: number } {
  const sampleCount = Math.floor(buffer.byteLength / 2);
  if (sampleCount <= 0) {
    return { samples: new Float32Array(0), peak: 0 };
  }
  const view = new DataView(buffer, 0, sampleCount * 2);

  if (!Number.isFinite(outputRate) || outputRate <= 0 || outputRate === inputRate || sampleCount === 1) {
    const samples = new Float32Array(sampleCount);
    let peak = 0;
    for (let i = 0; i < sampleCount; i += 1) {
      const v = view.getInt16(i * 2, true) / 32768;
      samples[i] = v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    return { samples, peak };
  }

  const outLen = Math.max(1, Math.round((sampleCount * outputRate) / inputRate));
  const samples = new Float32Array(outLen);
  const scale = (sampleCount - 1) / Math.max(1, outLen - 1);
  let peak = 0;

  for (let i = 0; i < outLen; i += 1) {
    const pos = i * scale;
    const i0 = Math.floor(pos);
    const i1 = Math.min(sampleCount - 1, i0 + 1);
    const frac = pos - i0;
    const s0 = view.getInt16(i0 * 2, true) / 32768;
    const s1 = view.getInt16(i1 * 2, true) / 32768;
    const v = s0 + (s1 - s0) * frac;
    samples[i] = v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }

  return { samples, peak };
}

/**
 * Returns true when an incoming Firestore `ice` signal is a compact peer-to-peer
 * request to switch BOTH participants onto the free /ws-voice server relay together.
 */
export function isRelayRequestSignal(payload: string): boolean {
  if (!payload || payload.length > 64) return false;
  if (!payload.includes('__ctRelay')) return false;
  try {
    const parsed = JSON.parse(payload) as { __ctRelay?: number | boolean };
    return Boolean(parsed && !Array.isArray(parsed) && parsed.__ctRelay);
  } catch {
    return false;
  }
}

/**
 * Normalizes a host header (strips optional default :80 / :443 port).
 */
export function normalizeHostHeader(raw: string | undefined): string {
  const first = String(raw || '').split(',')[0].trim().toLowerCase();
  if (!first) return '';
  if (first.endsWith(':443')) return first.slice(0, -4);
  if (first.endsWith(':80')) return first.slice(0, -3);
  return first;
}

/**
 * Derives a WebSocket endpoint URL on the same origin or custom VITE_WS_URL / VITE_API_BASE_URL.
 */
export function buildServiceWsUrl(
  path: '/ws-voice' | '/ws-presence',
  query: Record<string, string>,
  opts: {
    protocol: string;
    host: string;
    rawWsUrl?: string;
    rawApiBase?: string;
  }
): string {
  const params = new URLSearchParams(query).toString();
  const suffix = params ? `${path}?${params}` : path;

  if (opts.rawWsUrl) {
    try {
      const u = new URL(opts.rawWsUrl);
      u.pathname = path;
      u.search = params ? `?${params}` : '';
      return u.toString();
    } catch {
      // fall through
    }
  }
  if (opts.rawApiBase) {
    try {
      const u = new URL(opts.rawApiBase);
      u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
      u.pathname = path;
      u.search = params ? `?${params}` : '';
      return u.toString();
    } catch {
      // fall through
    }
  }

  const wsProto = opts.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${opts.host}${suffix}`;
}

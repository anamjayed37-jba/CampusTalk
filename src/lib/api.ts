import { getApiUrl } from './endpoints';
import { getOrCreateBrowserId } from './browserStore';
import type {
  BlockedEntry,
  DirectMessage,
  ForumMessage,
  ForumSummary,
  FriendEntry,
  FriendRequest,
  LivePresence,
  PublicProfile,
  SessionInfo,
  StrangerMessage,
  StrangerPartner,
  VerificationResult,
} from '../types';

const SESSION_TOKEN_KEY = 'campustalk_local_v1_session_token';

function readStoredSessionToken(): string | null {
  try {
    const val = window.localStorage.getItem(SESSION_TOKEN_KEY);
    return val && val.includes('.') ? val : null;
  } catch {
    return null;
  }
}

// Keep session token in memory + localStorage (strictly per-browser, wiped on reset/clear history)
// so in-app browsers like Messenger/Instagram/WhatsApp never drop sessions if cookies are restricted.
let inMemorySessionToken: string | null = readStoredSessionToken();

export function setSessionToken(token: string | null) {
  inMemorySessionToken = token;
  try {
    if (token) {
      window.localStorage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors gracefully
  }
}

export function getSessionToken(): string | null {
  if (!inMemorySessionToken) {
    inMemorySessionToken = readStoredSessionToken();
  }
  return inMemorySessionToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 20_000
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getSessionToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  let resp: Response;
  try {
    resp = await fetch(getApiUrl(path), {
      ...options,
      headers,
      credentials: 'include',
      signal: options.signal || controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Connection timed out. Please check your internet and try again.', 408);
    }
    throw new ApiError('Network error. Please check your internet connection.', 0);
  } finally {
    window.clearTimeout(timer);
  }

  const contentType = resp.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiError('Server returned an unexpected response. Please try again.', resp.status);
  }
  const data = (await resp.json()) as T & { error?: string };
  if (!resp.ok) {
    throw new ApiError(data.error || 'Request failed. Please try again.', resp.status);
  }
  return data;
}

export interface SessionResponse {
  sessionToken: string;
  profile: PublicProfile;
  sessionInfo: SessionInfo;
}

export interface SocialSnapshot {
  friends: FriendEntry[];
  blocked: BlockedEntry[];
  incomingRequests: FriendRequest[];
  outgoingRequests: FriendRequest[];
}

export const api = {
  // Passwordless Student ID entry & browser-scoped session
  async verifyStudentId(imageBase64: string, mimeType: string): Promise<VerificationResult> {
    return apiRequest<VerificationResult>(
      '/api/verify-id',
      {
        method: 'POST',
        body: JSON.stringify({ imageBase64, mimeType }),
      },
      35_000
    );
  },
  async getMe(): Promise<SessionResponse> {
    const data = await apiRequest<SessionResponse>('/api/auth/me', {}, 12_000);
    setSessionToken(data.sessionToken);
    return data;
  },
  async enterWithStudentId(body: {
    verificationToken: string;
    nickname: string;
    department?: string;
    program?: string;
    browserId?: string;
  }): Promise<SessionResponse> {
    const browserId = body.browserId || getOrCreateBrowserId();
    const data = await apiRequest<SessionResponse>('/api/auth/enter', {
      method: 'POST',
      body: JSON.stringify({ ...body, browserId }),
    });
    setSessionToken(data.sessionToken);
    return data;
  },
  async resetBrowserSession(): Promise<void> {
    await apiRequest('/api/auth/reset', { method: 'POST' }).catch(() => {});
    setSessionToken(null);
  },

  // Live matchmaking/chat HTTP fallback (used automatically when /ws is unavailable on Cloudflare Pages)
  liveSync(body: {
    interests: string[];
    friendUids: string[];
    blockedUids: string[];
    action?: {
      type: 'heartbeat' | 'queue:join' | 'queue:leave' | 'match:leave' | 'chat:message' | 'chat:typing';
      mode?: 'global' | 'interest';
      interest?: string;
      text?: string;
      isTyping?: boolean;
      reason?: 'left' | 'blocked';
    };
  }): Promise<{
    presence: LivePresence;
    onlineFriendUids: string[];
    queueMode: 'global' | 'interest' | null;
    match: {
      roomId: string;
      mode: 'global' | 'interest';
      sharedInterest: string;
      partner: StrangerPartner;
      messages: StrangerMessage[];
      partnerTyping: boolean;
    } | null;
    endedNotice: string;
    blockedReason: string;
  }> {
    return apiRequest('/api/live/sync', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  // Profile
  updateProfile(body: {
    nickname: string;
    university: string;
    department: string;
    bio: string;
    interests: string[];
    customInterests: string[];
    showUniversityInGlobal: boolean;
    showInterestsInGlobal: boolean;
    showUniversityInVoice: boolean;
    showDepartmentInVoice: boolean;
    showInterestsInVoice: boolean;
  }): Promise<{ profile: PublicProfile }> {
    return apiRequest('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  // Social
  getSocial(): Promise<SocialSnapshot> {
    return apiRequest('/api/social');
  },
  sendFriendRequest(toUid: string, sharedInterest: string): Promise<{ ok: boolean }> {
    return apiRequest('/api/friend-requests', {
      method: 'POST',
      body: JSON.stringify({ toUid, sharedInterest }),
    });
  },
  acceptFriendRequest(id: string): Promise<{ ok: boolean; social: SocialSnapshot }> {
    return apiRequest(`/api/friend-requests/${encodeURIComponent(id)}/accept`, { method: 'POST' });
  },
  declineFriendRequest(id: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/friend-requests/${encodeURIComponent(id)}/decline`, { method: 'POST' });
  },
  cancelFriendRequest(id: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/friend-requests/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  unfriend(friendUid: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/friends/${encodeURIComponent(friendUid)}`, { method: 'DELETE' });
  },
  blockUser(targetUid: string, targetNickname: string): Promise<{ ok: boolean }> {
    return apiRequest('/api/blocked', {
      method: 'POST',
      body: JSON.stringify({ targetUid, targetNickname }),
    });
  },
  unblockUser(blockedUid: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/blocked/${encodeURIComponent(blockedUid)}`, { method: 'DELETE' });
  },
  reportUser(body: {
    reportedUid: string;
    reportedNickname: string;
    reason: string;
    details: string;
    context: 'global' | 'interest' | 'forums' | 'friends';
  }): Promise<{ ok: boolean }> {
    return apiRequest('/api/reports', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  // Private Friend Messages (mirrored locally in browser until cleared or deleted)
  getDmMessages(roomId: string): Promise<{ roomId: string; messages: DirectMessage[] }> {
    return apiRequest(`/api/dm/${encodeURIComponent(roomId)}`);
  },
  sendDmMessage(roomId: string, body: { text?: string; mediaBase64?: string }): Promise<{ message: DirectMessage }> {
    return apiRequest(`/api/dm/${encodeURIComponent(roomId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  deleteDmMessage(roomId: string, messageId: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/dm/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}`, {
      method: 'DELETE',
    });
  },
  clearDmMessages(roomId: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/dm/${encodeURIComponent(roomId)}/messages`, {
      method: 'DELETE',
    });
  },

  // Anonymous University Discussion Forums (24-hour auto-reset)
  getForumSummaries(): Promise<{ summaries: ForumSummary[]; retentionHours: number }> {
    return apiRequest('/api/forums');
  },
  getForumMessages(slug: string): Promise<{ slug: string; messages: ForumMessage[]; activeCount: number; retentionHours: number }> {
    return apiRequest(`/api/forums/${encodeURIComponent(slug)}/messages`);
  },
  postForumMessage(
    slug: string,
    body: { text?: string; mediaBase64?: string; hideNickname?: boolean }
  ): Promise<{ message: ForumMessage }> {
    return apiRequest(`/api/forums/${encodeURIComponent(slug)}/messages`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  deleteForumMessage(slug: string, messageId: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/forums/${encodeURIComponent(slug)}/messages/${encodeURIComponent(messageId)}`, {
      method: 'DELETE',
    });
  },
};

/**
 * Real-time client-side JS mathematical enhancement for crisp English & Bangla ID cards:
 * - Percentile luminance auto-contrast stretching (lifts dark cards, sharpens ink)
 * - Fast 3x3 unsharp kernel boosting text edges (helps Bangla conjuncts & small digits)
 * - Returns enhanced image stats (brightness, contrast)
 */
export function enhanceCanvasForScan(canvas: HTMLCanvasElement): {
  brightness: number;
  contrast: number;
} {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { brightness: 128, contrast: 64 };
  const { width, height } = canvas;
  if (width < 8 || height < 8) return { brightness: 128, contrast: 64 };

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const totalPixels = width * height;

  // 1) Fast luminance histogram (sampled every 2nd pixel for <6ms execution)
  const hist = new Uint32Array(256);
  let sumY = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 8) {
    const y = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    hist[y] += 1;
    sumY += y;
    count += 1;
  }
  const avgBrightness = count > 0 ? sumY / count : 128;

  // Compute 2nd and 98th percentile luminance floors/ceilings
  const lowTarget = Math.floor(count * 0.02);
  const highTarget = Math.floor(count * 0.98);
  let acc = 0;
  let pLow = 0;
  let pHigh = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowTarget) {
      pLow = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= highTarget) {
      pHigh = v;
      break;
    }
  }

  const range = Math.max(24, pHigh - pLow);
  // Precompute 256-entry LUT (60% contrast stretch + gentle gamma lift for dim photos)
  const gamma = avgBrightness < 95 ? 0.86 : 1.0;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    const stretched = Math.max(0, Math.min(255, ((v - pLow) * 255) / range));
    const blended = v * 0.4 + stretched * 0.6;
    lut[v] = gamma === 1.0 ? blended : Math.pow(blended / 255, gamma) * 255;
  }

  // Apply LUT
  for (let i = 0; i < data.length; i += 4) {
    data[i] = lut[data[i]];
    data[i + 1] = lut[data[i + 1]];
    data[i + 2] = lut[data[i + 2]];
  }

  // 2) Fast 3x3 unsharp text-edge enhancement (lightweight copy only for <= 800px)
  if (totalPixels <= 820 * 820) {
    const src = new Uint8ClampedArray(data);
    const rowStride = width * 4;
    for (let y = 1; y < height - 1; y++) {
      const row = y * rowStride;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x * 4;
        // Sharpen R, G, B gently with integer cross kernel (k = 0.25)
        for (let c = 0; c < 3; c++) {
          const center = src[idx + c];
          const avgNeighbors =
            (src[idx + c - 4] +
              src[idx + c + 4] +
              src[idx + c - rowStride] +
              src[idx + c + rowStride]) >>
            2;
          const sharpened = center + ((center - avgNeighbors) >> 2);
          data[idx + c] = sharpened < 0 ? 0 : sharpened > 255 ? 255 : sharpened;
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return { brightness: Math.round(avgBrightness), contrast: range };
}

/**
 * Helper to quickly optimize any photo (camera or gallery) client-side before sending
 * for ultra-fast Student ID scanning (~1-3s). Supports any image format the browser can decode.
 */
export async function compressImageForScan(file: Blob | File | string): Promise<{ dataUrl: string; mimeType: string }> {
  const loadImage = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not decode image'));
      img.src = src;
    });

  let objectUrl: string | null = null;
  try {
    const src =
      typeof file === 'string'
        ? file
        : ((objectUrl = URL.createObjectURL(file)), objectUrl);
    const img = await loadImage(src);

    // 800px max edge cuts upload & vision tokens dramatically while keeping English & Bangla text crisp
    const maxDim = 800;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxDim || h > maxDim) {
      if (w >= h) {
        h = Math.round((h * maxDim) / w);
        w = maxDim;
      } else {
        w = Math.round((w * maxDim) / h);
        h = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    enhanceCanvasForScan(canvas);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.74);
    return { dataUrl, mimeType: 'image/jpeg' };
  } catch {
    if (typeof file === 'string') {
      return { dataUrl: file, mimeType: 'image/jpeg' };
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve({ dataUrl: reader.result, mimeType: file.type || 'image/jpeg' });
        } else {
          reject(new Error('Could not read photo'));
        }
      };
      reader.onerror = () => reject(new Error('Could not read photo'));
      reader.readAsDataURL(file);
    });
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Helper to read a GIF or sticker from device files or mobile keyboard input (Gboard, Samsung, iOS).
 * Supports GIF, WebP, PNG, and JPEG; automatically compresses static stickers when maxBytes is provided.
 */
export async function prepareStickerMedia(
  file: File | Blob,
  options?: { gifOnly?: boolean; maxBytes?: number }
): Promise<string> {
  const gifOnly = Boolean(options?.gifOnly);
  const MAX_BYTES = options?.maxBytes ?? (gifOnly ? 650 * 1024 : 2 * 1024 * 1024);
  const lowerName = 'name' in file && typeof file.name === 'string' ? file.name.toLowerCase() : '';
  const mime = (file.type || '').toLowerCase();
  const isGifType = mime === 'image/gif' || lowerName.endsWith('.gif');
  const isWebpType = mime === 'image/webp' || lowerName.endsWith('.webp');

  if (gifOnly && !isGifType) {
    throw new Error('Only GIF files can be uploaded here. Images (JPG, PNG, WebP) are not allowed.');
  }

  const headBytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const isRealGif =
    headBytes.length >= 6 &&
    String.fromCharCode(...headBytes.slice(0, 6)).match(/^GIF8[79]a$/) !== null;
  const isRealWebp =
    headBytes.length >= 12 &&
    String.fromCharCode(...headBytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...headBytes.slice(8, 12)) === 'WEBP';

  if (gifOnly && !isRealGif) {
    throw new Error('Only real GIF files can be uploaded here. Images (JPG, PNG, WebP) are not allowed.');
  }

  const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === 'string'
          ? resolve(reader.result)
          : reject(new Error('Could not read GIF or sticker.'));
      reader.onerror = () => reject(new Error('Could not read GIF or sticker.'));
      reader.readAsDataURL(blob);
    });

  if (isRealGif || (isGifType && gifOnly)) {
    if (file.size > MAX_BYTES) {
      throw new Error(
        `This GIF is over ${Math.round(MAX_BYTES / 1024)} KB. Please choose a smaller GIF.`
      );
    }
    return readAsDataUrl(file);
  }

  if (isRealWebp && file.size <= MAX_BYTES) {
    return readAsDataUrl(file);
  }

  if (!isRealWebp && !isWebpType && mime && !['image/png', 'image/jpeg', 'image/jpg', 'image/heic', 'image/heif', 'image/bmp', 'image/avif'].includes(mime)) {
    throw new Error('Only GIF, WebP, PNG, and JPG stickers are supported.');
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read sticker image.'));
      el.src = url;
    });

    const maxDataUrlLen = Math.floor((MAX_BYTES * 4) / 3) + 64;
    const dimSteps = [640, 480, 360, 280];
    const preferPng = mime === 'image/png' || isRealWebp;

    const render = (maxDim: number, outMime: string, quality: number): string => {
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.max(1, Math.round((h * maxDim) / w));
          w = maxDim;
        } else {
          w = Math.max(1, Math.round((w * maxDim) / h));
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL(outMime, quality);
    };

    for (const dim of dimSteps) {
      if (preferPng) {
        const webpUrl = render(dim, 'image/webp', 0.82);
        if (webpUrl.startsWith('data:image/webp;base64,') && webpUrl.length <= maxDataUrlLen) {
          return webpUrl;
        }
        const pngUrl = render(dim, 'image/png', 0.9);
        if (pngUrl.length <= maxDataUrlLen) {
          return pngUrl;
        }
      }
      const jpegUrl = render(dim, 'image/jpeg', 0.82);
      if (jpegUrl.length <= maxDataUrlLen) {
        return jpegUrl;
      }
      const jpegSmaller = render(dim, 'image/jpeg', 0.68);
      if (jpegSmaller.length <= maxDataUrlLen) {
        return jpegSmaller;
      }
    }

    throw new Error(
      `This sticker is over ${Math.round(MAX_BYTES / 1024)} KB. Please choose a smaller GIF or sticker.`
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

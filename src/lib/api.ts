import { getApiUrl } from './endpoints';
import type {
  BlockedEntry,
  DirectMessage,
  ForumMessage,
  ForumSummary,
  FriendEntry,
  FriendRequest,
  PublicProfile,
  SessionInfo,
} from '../types';

// Keep session token strictly in JS memory; the browser holds the HttpOnly session cookie.
let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null) {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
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
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }

  const resp = await fetch(getApiUrl(path), {
    ...options,
    headers,
    credentials: 'include',
  });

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
  async getMe(): Promise<SessionResponse> {
    const data = await apiRequest<SessionResponse>('/api/auth/me');
    setSessionToken(data.sessionToken);
    return data;
  },
  async enterWithStudentId(body: {
    verificationToken: string;
    nickname: string;
    department?: string;
  }): Promise<SessionResponse> {
    const data = await apiRequest<SessionResponse>('/api/auth/enter', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    setSessionToken(data.sessionToken);
    return data;
  },
  async resetBrowserSession(): Promise<void> {
    await apiRequest('/api/auth/reset', { method: 'POST' }).catch(() => {});
    setSessionToken(null);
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
 * Helper to quickly optimize any photo (camera or gallery) client-side before sending
 * for ultra-fast Student ID scanning. Supports any image format the browser can decode.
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

    const maxDim = 1024;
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
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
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
 * Helper to read a GIF or sticker from mobile gallery/downloads.
 * Preserves animated GIFs and WebPs untouched; compresses large PNG/JPG stickers under 2 MB.
 */
export async function prepareStickerMedia(file: File): Promise<string> {
  const MAX_BYTES = 2 * 1024 * 1024;
  const isAnimatedFormat = file.type === 'image/gif' || file.type === 'image/webp';

  if (isAnimatedFormat) {
    if (file.size > MAX_BYTES) {
      throw new Error('This GIF or sticker is over 2 MB. Please choose a smaller GIF or sticker.');
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === 'string'
          ? resolve(reader.result)
          : reject(new Error('Could not read GIF/sticker.'));
      reader.onerror = () => reject(new Error('Could not read GIF/sticker.'));
      reader.readAsDataURL(file);
    });
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image sticker.'));
      el.src = url;
    });
    const maxDim = 640;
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
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

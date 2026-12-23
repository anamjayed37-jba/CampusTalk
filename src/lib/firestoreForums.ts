import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import { checkSlang } from '../shared/slangFilter';
import type { ForumMessage } from '../types';

export const FIRESTORE_FORUM_TTL_MS = 24 * 60 * 60 * 1000;
export const FORUM_BAN_DURATION_MS = 60 * 60 * 1000; // 1 hour forum-specific ban
const INTERNAL_REPORT_DELETE_THRESHOLD = 5;
export const MAX_FORUM_GIF_FIRESTORE_BYTES = 650 * 1024; // 650 KB binary -> fits comfortably inside Firestore 1 MiB doc limit

function isValidGifDataUrl(dataUrl: string): boolean {
  if (!/^data:image\/gif;base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) return false;
  if (dataUrl.length < 24 || dataUrl.length > 920_000) return false;
  try {
    const b64 = dataUrl.split(',')[1];
    const head = atob(b64.slice(0, 12));
    return head.startsWith('GIF87a') || head.startsWith('GIF89a');
  } catch {
    return false;
  }
}

export async function anonForumSuffix(uid: string, slug: string, now: number): Promise<string> {
  const dayBucket = Math.floor(now / FIRESTORE_FORUM_TTL_MS);
  try {
    const data = new TextEncoder().encode(`${uid}:${slug}:${dayBucket}`);
    const digest = await window.crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(digest);
    return (
      bytes[0].toString(16).padStart(2, '0') + bytes[1].toString(16).padStart(2, '0')
    ).toUpperCase();
  } catch {
    return uid.slice(-4).toUpperCase().padStart(4, '0');
  }
}

function mapDocToForumMessage(
  id: string,
  slug: string,
  data: Record<string, unknown>
): ForumMessage | null {
  const createdAtMs = Number(data.createdAtMs || 0);
  const expiresAtMs = Number(data.expiresAtMs || 0);
  if (!createdAtMs || !expiresAtMs) return null;
  const now = Date.now();
  if (now >= expiresAtMs || now - createdAtMs >= FIRESTORE_FORUM_TTL_MS) return null;
  return {
    id,
    universitySlug: String(data.universitySlug || slug),
    senderUid: String(data.senderUid || ''),
    senderLabel: String(data.senderLabel || 'Anon'),
    isAnonymousAlias: Boolean(data.isAnonymousAlias),
    text: String(data.text || ''),
    ...(typeof data.mediaUrl === 'string' && data.mediaUrl.startsWith('data:image/gif;base64,')
      ? { mediaUrl: data.mediaUrl, mediaMime: 'image/gif' }
      : {}),
    createdAt: createdAtMs,
    expiresAt: expiresAtMs,
  };
}

export function subscribeGlobalForumMessages(
  slug: string,
  onMessages: (msgs: ForumMessage[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(
    collection(db, 'liveForums', slug, 'messages'),
    orderBy('createdAtMs', 'desc'),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: ForumMessage[] = [];
      snap.docs
        .slice()
        .reverse()
        .forEach((d) => {
          const mapped = mapDocToForumMessage(d.id, slug, d.data() as Record<string, unknown>);
          if (mapped) list.push(mapped);
        });
      onMessages(list);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function postGlobalForumMessage(params: {
  slug: string;
  senderUid: string;
  nickname: string;
  hideNickname: boolean;
  text: string;
  mediaBase64?: string;
}): Promise<ForumMessage> {
  const cleanText = params.text.trim().slice(0, 800);
  const cleanMedia = params.mediaBase64 ? params.mediaBase64.replace(/\s+/g, '') : '';

  if (!cleanText && !cleanMedia) {
    throw new Error('Write a message, emoji, or attach a GIF.');
  }
  if (cleanText) {
    const slang = checkSlang(cleanText);
    if (slang.blocked) {
      throw new Error(slang.reason || 'This message contains restricted language.');
    }
  }
  if (cleanMedia) {
    if (!cleanMedia.startsWith('data:image/gif;base64,')) {
      throw new Error(
        'Only GIF files can be uploaded in University Forums. Images (PNG, JPG, WebP) are not allowed.'
      );
    }
    if (cleanMedia.length > 920_000) {
      throw new Error('GIF must be under 650 KB for fast global sharing.');
    }
    if (!isValidGifDataUrl(cleanMedia)) {
      throw new Error(
        'Only real GIF files can be uploaded in University Forums. Images (PNG, JPG, WebP) are not allowed.'
      );
    }
  }

  const now = Date.now();
  const suffix = await anonForumSuffix(params.senderUid, params.slug, now);
  const senderLabel = (params.hideNickname ? `Anon #${suffix}` : params.nickname || `Anon #${suffix}`).slice(0, 32);
  const expiresAtMs = now + FIRESTORE_FORUM_TTL_MS;

  const docData: Record<string, unknown> = {
    universitySlug: params.slug,
    senderUid: params.senderUid,
    senderLabel,
    isAnonymousAlias: params.hideNickname,
    text: cleanText,
    createdAtMs: now,
    expiresAtMs,
    createdAt: serverTimestamp(),
  };
  if (cleanMedia) {
    docData.mediaUrl = cleanMedia;
    docData.mediaMime = 'image/gif';
  }

  const ref = await addDoc(collection(db, 'liveForums', params.slug, 'messages'), docData);
  return {
    id: ref.id,
    universitySlug: params.slug,
    senderUid: params.senderUid,
    senderLabel,
    isAnonymousAlias: params.hideNickname,
    text: cleanText,
    ...(cleanMedia ? { mediaUrl: cleanMedia, mediaMime: 'image/gif' } : {}),
    createdAt: now,
    expiresAt: expiresAtMs,
  };
}

export async function deleteGlobalForumMessage(slug: string, messageId: string): Promise<void> {
  await deleteDoc(doc(db, 'liveForums', slug, 'messages', messageId));
}

export async function fetchGlobalForumRecentCount(slug: string): Promise<{
  count: number;
  lastActivityAt: number;
}> {
  const cutoff = Date.now() - FIRESTORE_FORUM_TTL_MS;
  const q = query(
    collection(db, 'liveForums', slug, 'messages'),
    orderBy('createdAtMs', 'desc'),
    limit(50)
  );
  const snap = await getDocs(q);
  let count = 0;
  let lastActivityAt = 0;
  snap.docs.forEach((d) => {
    const ms = Number(d.data().createdAtMs || 0);
    if (ms >= cutoff) {
      count += 1;
      if (ms > lastActivityAt) lastActivityAt = ms;
    }
  });
  return { count, lastActivityAt };
}

export async function reportForumMessage(params: {
  slug: string;
  messageId: string;
  targetUid: string;
  reporterUid: string;
}): Promise<{ removed: boolean }> {
  const { slug, messageId, targetUid, reporterUid } = params;
  if (!slug || !messageId || !targetUid || !reporterUid || targetUid === reporterUid) {
    return { removed: false };
  }

  const now = Date.now();
  const reportRef = doc(db, 'liveForums', slug, 'messages', messageId, 'reports', reporterUid);
  await setDoc(reportRef, {
    messageId,
    targetUid,
    reporterUid,
    createdAtMs: now,
    createdAt: serverTimestamp(),
  });

  const reportsSnap = await getDocs(
    query(collection(db, 'liveForums', slug, 'messages', messageId, 'reports'), limit(10))
  );
  const distinctReporters = new Set<string>();
  reportsSnap.docs.forEach((d) => {
    const rid = String(d.data().reporterUid || d.id);
    if (rid) distinctReporters.add(rid);
  });

  if (distinctReporters.size >= INTERNAL_REPORT_DELETE_THRESHOLD) {
    try {
      await setDoc(doc(db, 'liveForums', slug, 'bans', targetUid), {
        uid: targetUid,
        slug,
        bannedUntilMs: now + FORUM_BAN_DURATION_MS,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('Could not record forum access restriction:', err);
    }
    try {
      await deleteDoc(doc(db, 'liveForums', slug, 'messages', messageId));
    } catch {
      // Message may have already been removed concurrently by another report
    }
    return { removed: true };
  }

  return { removed: false };
}

export function subscribeForumBan(
  slug: string,
  uid: string,
  onBanChange: (bannedUntilMs: number | null) => void
): () => void {
  if (!slug || !uid) {
    onBanChange(null);
    return () => undefined;
  }
  return onSnapshot(
    doc(db, 'liveForums', slug, 'bans', uid),
    (snap) => {
      if (!snap.exists()) {
        onBanChange(null);
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      const untilMs = Number(data.bannedUntilMs || 0);
      if (untilMs > Date.now()) {
        onBanChange(untilMs);
      } else {
        onBanChange(null);
      }
    },
    () => {
      onBanChange(null);
    }
  );
}


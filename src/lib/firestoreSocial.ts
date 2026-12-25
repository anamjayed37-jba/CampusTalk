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
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  isFirestoreQuotaError,
  isFirestoreQuotaPaused,
  QUOTA_PAUSED_USER_MESSAGE,
  tripFirestoreQuotaPause,
} from './firebase';
import { checkSlang } from '../shared/slangFilter';
import { clearLocalDmMessages } from './browserStore';
import type {
  BlockedEntry,
  DirectMessage,
  FriendEntry,
  FriendRequest,
  PublicProfile,
  StrangerPartner,
} from '../types';

export function buildDmRoomId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

function buildRequestId(fromUid: string, toUid: string): string {
  return `${fromUid}__${toUid}`;
}

export interface LiveSocialSnapshot {
  friends: FriendEntry[];
  blocked: BlockedEntry[];
  incomingRequests: FriendRequest[];
  outgoingRequests: FriendRequest[];
}

export function subscribeLiveSocial(
  myUid: string,
  onUpdate: (snap: LiveSocialSnapshot) => void,
  onError?: (err: unknown) => void
): () => void {
  let friends: FriendEntry[] = [];
  let blocked: BlockedEntry[] = [];
  let incomingRequests: FriendRequest[] = [];
  let outgoingRequests: FriendRequest[] = [];

  const handleErr = (err: unknown) => {
    if (isFirestoreQuotaError(err)) {
      tripFirestoreQuotaPause();
    }
    onError?.(err);
  };

  const emit = () => {
    onUpdate({
      friends: [...friends].sort((a, b) => a.nickname.localeCompare(b.nickname)),
      blocked: [...blocked].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
      incomingRequests: [...incomingRequests].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
      outgoingRequests: [...outgoingRequests].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    });
  };

  const unsubFriends = onSnapshot(
    query(collection(db, 'liveSocial', myUid, 'friends'), limit(100)),
    (snap) => {
      friends = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          uid: String(data.uid || d.id),
          nickname: String(data.nickname || 'Student'),
          university: String(data.university || ''),
          department: String(data.department || ''),
          roomId: String(data.roomId || buildDmRoomId(myUid, d.id)),
          createdAt: Number(data.createdAtMs || Date.now()),
        };
      });
      emit();
    },
    (err) => handleErr(err)
  );

  const unsubBlocked = onSnapshot(
    query(collection(db, 'liveSocial', myUid, 'blocked'), limit(100)),
    (snap) => {
      blocked = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          uid: String(data.uid || d.id),
          nickname: String(data.nickname || 'Blocked user'),
          createdAt: Number(data.createdAtMs || Date.now()),
        };
      });
      emit();
    },
    (err) => handleErr(err)
  );

  const unsubIncoming = onSnapshot(
    query(
      collection(db, 'liveFriendRequests'),
      where('toUid', '==', myUid),
      where('status', '==', 'pending'),
      limit(25)
    ),
    (snap) => {
      incomingRequests = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            fromUid: String(data.fromUid || ''),
            toUid: String(data.toUid || myUid),
            fromNickname: String(data.fromNickname || 'Student'),
            fromUniversity: String(data.fromUniversity || ''),
            toNickname: String(data.toNickname || ''),
            toUniversity: String(data.toUniversity || ''),
            sharedInterest: String(data.sharedInterest || ''),
            status: 'pending' as const,
            createdAt: Number(data.createdAtMs || Date.now()),
            updatedAt: Number(data.createdAtMs || Date.now()),
          };
        })
        .filter((r) => Boolean(r.fromUid));
      emit();
    },
    (err) => handleErr(err)
  );

  const unsubOutgoing = onSnapshot(
    query(
      collection(db, 'liveFriendRequests'),
      where('fromUid', '==', myUid),
      where('status', '==', 'pending'),
      limit(25)
    ),
    (snap) => {
      outgoingRequests = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            fromUid: String(data.fromUid || myUid),
            toUid: String(data.toUid || ''),
            fromNickname: String(data.fromNickname || ''),
            fromUniversity: String(data.fromUniversity || ''),
            toNickname: String(data.toNickname || 'Student'),
            toUniversity: String(data.toUniversity || ''),
            sharedInterest: String(data.sharedInterest || ''),
            status: 'pending' as const,
            createdAt: Number(data.createdAtMs || Date.now()),
            updatedAt: Number(data.createdAtMs || Date.now()),
          };
        })
        .filter((r) => Boolean(r.toUid));
      emit();
    },
    (err) => handleErr(err)
  );

  return () => {
    unsubFriends();
    unsubBlocked();
    unsubIncoming();
    unsubOutgoing();
  };
}

export async function sendLiveFriendRequest(
  me: PublicProfile,
  partner: StrangerPartner,
  sharedInterest: string
): Promise<void> {
  if (!me.uid || !partner.uid || me.uid === partner.uid) {
    throw new Error('Cannot send a friend request right now.');
  }
  const reqId = buildRequestId(me.uid, partner.uid);
  const now = Date.now();
  await setDoc(doc(db, 'liveFriendRequests', reqId), {
    fromUid: me.uid,
    toUid: partner.uid,
    fromNickname: (me.nickname || 'Student').slice(0, 24),
    fromUniversity: (me.university || '').slice(0, 120),
    toNickname: (partner.nickname || 'Student').slice(0, 24),
    toUniversity: (partner.university || '').slice(0, 120),
    sharedInterest: (sharedInterest || '').slice(0, 60),
    status: 'pending',
    createdAtMs: now,
    createdAt: serverTimestamp(),
  });
}

export async function acceptLiveFriendRequest(
  me: PublicProfile,
  req: FriendRequest
): Promise<void> {
  const roomId = buildDmRoomId(me.uid, req.fromUid);
  const now = Date.now();
  const batch = writeBatch(db);

  batch.set(doc(db, 'liveSocial', me.uid, 'friends', req.fromUid), {
    uid: req.fromUid,
    nickname: (req.fromNickname || 'Student').slice(0, 24),
    university: (req.fromUniversity || '').slice(0, 120),
    department: '',
    roomId,
    createdAtMs: now,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'liveSocial', req.fromUid, 'friends', me.uid), {
    uid: me.uid,
    nickname: (me.nickname || 'Student').slice(0, 24),
    university: (me.university || '').slice(0, 120),
    department: (me.department || '').slice(0, 100),
    roomId,
    createdAtMs: now,
    createdAt: serverTimestamp(),
  });

  batch.delete(doc(db, 'liveFriendRequests', req.id));
  batch.delete(doc(db, 'liveFriendRequests', buildRequestId(me.uid, req.fromUid)));
  await batch.commit();
}

export async function declineLiveFriendRequest(requestId: string): Promise<void> {
  await deleteDoc(doc(db, 'liveFriendRequests', requestId));
}

export async function cancelLiveFriendRequest(requestId: string): Promise<void> {
  await deleteDoc(doc(db, 'liveFriendRequests', requestId));
}

export async function clearLiveDmMessages(roomId: string): Promise<void> {
  // Loop in batches of 250 so even friendships with hundreds/thousands of messages are permanently purged
  while (true) {
    const snap = await getDocs(query(collection(db, 'liveDmRooms', roomId, 'messages'), limit(250)));
    if (snap.empty) break;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    if (snap.size < 250) break;
  }
  clearLocalDmMessages(roomId);
}

export async function blockLiveUser(
  myUid: string,
  targetUid: string,
  targetNickname: string
): Promise<void> {
  const roomId = buildDmRoomId(myUid, targetUid);
  const now = Date.now();
  const batch = writeBatch(db);

  batch.set(doc(db, 'liveSocial', myUid, 'blocked', targetUid), {
    uid: targetUid,
    nickname: (targetNickname || 'Blocked user').slice(0, 24),
    createdAtMs: now,
    createdAt: serverTimestamp(),
  });

  // Remove friendship on both sides and drop any pending requests between them
  batch.delete(doc(db, 'liveSocial', myUid, 'friends', targetUid));
  batch.delete(doc(db, 'liveSocial', targetUid, 'friends', myUid));
  batch.delete(doc(db, 'liveFriendRequests', buildRequestId(myUid, targetUid)));
  batch.delete(doc(db, 'liveFriendRequests', buildRequestId(targetUid, myUid)));

  await batch.commit();

  // Permanently erase ALL private chat messages between these two users so they can NEVER revive on unblock
  await clearLiveDmMessages(roomId).catch((err) => {
    console.error('Could not purge DM messages on block:', err);
  });
}

export async function unblockLiveUser(myUid: string, blockedUid: string): Promise<void> {
  await deleteDoc(doc(db, 'liveSocial', myUid, 'blocked', blockedUid));
}

export async function unfriendLiveUser(myUid: string, friendUid: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'liveSocial', myUid, 'friends', friendUid));
  batch.delete(doc(db, 'liveSocial', friendUid, 'friends', myUid));
  await batch.commit();
}

export function subscribeLiveDmMessages(
  roomId: string,
  onMessages: (msgs: DirectMessage[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(
    collection(db, 'liveDmRooms', roomId, 'messages'),
    orderBy('createdAtMs', 'desc'),
    limit(80)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: DirectMessage[] = snap.docs
        .slice()
        .reverse()
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            senderUid: String(data.senderUid || ''),
            senderNickname: String(data.senderNickname || 'Friend'),
            text: String(data.text || ''),
            ...(typeof data.mediaUrl === 'string' &&
            /^data:image\/(?:gif|webp|png|jpeg);base64,/.test(data.mediaUrl)
              ? { mediaUrl: data.mediaUrl, mediaMime: String(data.mediaMime || 'image/gif') }
              : {}),
            createdAt: Number(data.createdAtMs || Date.now()),
          };
        });
      onMessages(list);
    },
    (err) => {
      if (isFirestoreQuotaError(err)) {
        tripFirestoreQuotaPause();
      }
      onError?.(err);
    }
  );
}

export async function sendLiveDmMessage(params: {
  roomId: string;
  senderUid: string;
  senderNickname: string;
  text: string;
  mediaBase64?: string;
}): Promise<DirectMessage> {
  const cleanText = params.text.trim().slice(0, 800);
  const cleanMedia = params.mediaBase64 ? params.mediaBase64.replace(/\s+/g, '') : '';
  if (!cleanText && !cleanMedia) {
    throw new Error('Write a message or attach a GIF/sticker.');
  }
  if (cleanText) {
    const check = checkSlang(cleanText);
    if (check.blocked) {
      throw new Error(check.reason || 'This message contains restricted language.');
    }
  }
  let mediaMime = '';
  if (cleanMedia) {
    const m = /^data:(image\/(?:gif|webp|png|jpeg));base64,/.exec(cleanMedia);
    if (!m) {
      throw new Error('Unsupported sticker or image format.');
    }
    if (cleanMedia.length > 920_000) {
      throw new Error('File must be under 650 KB for fast global messaging.');
    }
    mediaMime = m[1];
  }

  const now = Date.now();
  const payload: Record<string, unknown> = {
    roomId: params.roomId,
    senderUid: params.senderUid,
    senderNickname: (params.senderNickname || 'Friend').slice(0, 24),
    text: cleanText,
    createdAtMs: now,
    createdAt: serverTimestamp(),
  };
  if (cleanMedia) {
    payload.mediaUrl = cleanMedia;
    payload.mediaMime = mediaMime;
  }

  if (isFirestoreQuotaPaused()) {
    throw new Error(QUOTA_PAUSED_USER_MESSAGE);
  }
  let ref;
  try {
    ref = await addDoc(collection(db, 'liveDmRooms', params.roomId, 'messages'), payload);
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      tripFirestoreQuotaPause();
      throw new Error(QUOTA_PAUSED_USER_MESSAGE);
    }
    throw err;
  }
  return {
    id: ref.id,
    senderUid: params.senderUid,
    senderNickname: (params.senderNickname || 'Friend').slice(0, 24),
    text: cleanText,
    ...(cleanMedia ? { mediaUrl: cleanMedia, mediaMime } : {}),
    createdAt: now,
  };
}

export async function deleteLiveDmMessage(roomId: string, messageId: string): Promise<void> {
  await deleteDoc(doc(db, 'liveDmRooms', roomId, 'messages', messageId));
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Globe,
  LogOut,
  Menu,
  MessageSquare,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import { signOut } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { getWebSocketUrl, hasCustomWsUrl } from '../lib/endpoints';
import { FirestoreRealtimeClient } from '../lib/firestoreRealtime';
import type {
  AppSection,
  BlockedEntry,
  FriendEntry,
  FriendRequest,
  LivePresence,
  PublicProfile,
  StrangerMessage,
  StrangerPartner,
} from '../types';
import { StrangerChatPanel, type ReportReason } from './StrangerChatPanel';
import { InterestChatPanel } from './InterestChatPanel';
import { FriendsPanel } from './FriendsPanel';
import { ProfilePanel } from './ProfilePanel';

interface AppShellProps {
  profile: PublicProfile;
  onProfileUpdated: (next: PublicProfile) => void;
  onSignedOut: () => void;
  onBackLanding: () => void;
}

export const AppShell: React.FC<AppShellProps> = ({
  profile,
  onProfileUpdated,
  onSignedOut,
  onBackLanding,
}) => {
  const [section, setSection] = useState<AppSection>('global');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Firestore synced social state
  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedEntry[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequest[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequest[]>([]);

  // Live WebSocket presence & Two Strangers state (auto-falls back to Firestore on serverless hosts)
  const wsRef = useRef<WebSocket | null>(null);
  const wsAuthedRef = useRef(false);
  const fbClientRef = useRef<FirestoreRealtimeClient | null>(null);
  const transportRef = useRef<'ws' | 'firestore'>('ws');
  const [wsConnected, setWsConnected] = useState(false);
  const [actionError, setActionError] = useState('');
  const [presence, setPresence] = useState<LivePresence>({
    onlineCount: 1,
    waitingCount: 0,
    globalWaiting: 0,
    interestWaiting: 0,
  });
  const [onlineFriendUids, setOnlineFriendUids] = useState<Set<string>>(new Set());
  const [matchMode, setMatchMode] = useState<'global' | 'interest' | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [partner, setPartner] = useState<StrangerPartner | null>(null);
  const [sharedInterest, setSharedInterest] = useState('');
  const [strangerMessages, setStrangerMessages] = useState<StrangerMessage[]>([]);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [endedNotice, setEndedNotice] = useState('');
  const [endedMode, setEndedMode] = useState<'global' | 'interest' | null>(null);
  const [slangWarning, setSlangWarning] = useState('');
  const [sentFriendUids, setSentFriendUids] = useState<Set<string>>(new Set());
  const lastQueueRef = useRef<{ mode: 'global' | 'interest'; interest: string } | null>(null);
  const isSearchingRef = useRef(false);
  const partnerRef = useRef<StrangerPartner | null>(null);
  const sendingFriendReqRef = useRef(false);

  const blockedUids = useMemo(() => new Set(blockedUsers.map((b) => b.uid)), [blockedUsers]);
  const friendUids = useMemo(() => new Set(friends.map((f) => f.uid)), [friends]);

  useEffect(() => {
    isSearchingRef.current = isSearching;
  }, [isSearching]);

  useEffect(() => {
    partnerRef.current = partner;
  }, [partner]);

  // Sync Friends subcollection
  useEffect(() => {
    const path = `users/${profile.uid}/friends`;
    const q = query(collection(db, path), limit(100));
    return onSnapshot(
      q,
      (snap) => {
        setFriends(snap.docs.map((d) => d.data() as FriendEntry));
      },
      (err) => console.error('Friends sync error:', err)
    );
  }, [profile.uid]);

  // Sync Blocked subcollection
  useEffect(() => {
    const path = `users/${profile.uid}/blocked`;
    const q = query(collection(db, path), limit(200));
    return onSnapshot(
      q,
      (snap) => {
        setBlockedUsers(snap.docs.map((d) => d.data() as BlockedEntry));
      },
      (err) => console.error('Blocked sync error:', err)
    );
  }, [profile.uid]);

  // Sync incoming & outgoing pending friend requests
  useEffect(() => {
    const qIn = query(
      collection(db, 'friendRequests'),
      where('toUid', '==', profile.uid),
      limit(50)
    );
    const unsubIn = onSnapshot(
      qIn,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequest, 'id'>) }))
          .filter((r) => r.status === 'pending');
        setIncomingRequests(list);
      },
      (err) => console.error('Incoming requests sync error:', err)
    );

    const qOut = query(
      collection(db, 'friendRequests'),
      where('fromUid', '==', profile.uid),
      limit(50)
    );
    const unsubOut = onSnapshot(
      qOut,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequest, 'id'>) }))
          .filter((r) => r.status === 'pending');
        setOutgoingRequests(list);
      },
      (err) => console.error('Outgoing requests sync error:', err)
    );

    return () => {
      unsubIn();
      unsubOut();
    };
  }, [profile.uid]);

  const pushHello = useCallback(async (ws: WebSocket, forceTokenRefresh = false) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    const { profile: p, friendUids: f, blockedUids: b } = metaRef.current;
    let idToken = '';
    if (!wsAuthedRef.current && auth.currentUser) {
      try {
        idToken = await auth.currentUser.getIdToken(forceTokenRefresh);
      } catch (err) {
        console.error('Could not fetch auth token for live chat:', err);
        return;
      }
    }
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'presence:hello',
        idToken,
        nickname: p.nickname,
        university: p.university,
        department: p.department,
        interests: [...p.interests, ...p.customInterests],
        showUniversityInGlobal: Boolean(p.showUniversityInGlobal),
        showInterestsInGlobal: Boolean(p.showInterestsInGlobal),
        friendUids: Array.from(f),
        blockedUids: Array.from(b),
      })
    );
  }, []);

  // Keep latest profile/friends/blocked metadata synced to active real-time transport
  const metaRef = useRef({ profile, friendUids, blockedUids });
  useEffect(() => {
    metaRef.current = { profile, friendUids, blockedUids };
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && wsAuthedRef.current) {
      void pushHello(ws, false);
    }
    if (fbClientRef.current) {
      fbClientRef.current.updateMeta(profile, friendUids, blockedUids);
    }
  }, [profile, friendUids, blockedUids, pushHello]);

  // Real-time WebSocket connection with jittered exponential backoff & automatic Firestore fallback
  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;
    let failedBeforeOpen = 0;
    let everOpened = false;
    let retriedFreshToken = false;

    const startFirestoreFallback = () => {
      if (closed || fbClientRef.current) return;
      transportRef.current = 'firestore';
      const { profile: p, friendUids: f, blockedUids: b } = metaRef.current;
      const client = new FirestoreRealtimeClient(p, f, b, {
        onPresence: (nextPresence) => setPresence(nextPresence),
        onOnlineFriends: (uids) => setOnlineFriendUids(uids),
        onQueueJoined: (joinedMode) => {
          setMatchMode(joinedMode);
          setIsSearching(true);
          setEndedNotice('');
          setEndedMode(null);
        },
        onQueueLeft: () => {
          setIsSearching(false);
          if (!partnerRef.current) setMatchMode(null);
        },
        onMatchFound: (_roomId, foundMode, foundPartner, shared) => {
          setIsSearching(false);
          setMatchMode(foundMode);
          setPartner(foundPartner);
          setSharedInterest(shared || '');
          setStrangerMessages([]);
          setPartnerTyping(false);
          setEndedNotice('');
          setEndedMode(null);
          setSlangWarning('');
          setActionError('');
          setSection((curr) => (curr === 'global' || curr === 'interest' ? foundMode : curr));
        },
        onMatchEnded: (reason) => {
          setPartner(null);
          setIsSearching(false);
          setPartnerTyping(false);
          setMatchMode((currMode) => {
            setEndedMode(currMode);
            return null;
          });
          setEndedNotice(
            reason === 'disconnected'
              ? 'The other student disconnected.'
              : 'Conversation ended. Click Find a stranger to meet someone new.'
          );
        },
        onMessage: (msg) => {
          setSlangWarning('');
          setStrangerMessages((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev;
            const next = [...prev, msg];
            return next.length > 300 ? next.slice(next.length - 300) : next;
          });
        },
        onTyping: (isTyping) => setPartnerTyping(isTyping),
        onSlangBlocked: (reason) =>
          setSlangWarning(reason || 'This message contains restricted language.'),
      });
      fbClientRef.current = client;
      client.start();
      setWsConnected(true);
      setActionError('');
      if (isSearchingRef.current && lastQueueRef.current) {
        void client.joinQueue(lastQueueRef.current.mode, lastQueueRef.current.interest);
      }
    };

    const connect = () => {
      if (closed || transportRef.current === 'firestore') return;
      const ws = new WebSocket(getWebSocketUrl());
      wsRef.current = ws;
      wsAuthedRef.current = false;

      ws.onopen = async () => {
        everOpened = true;
        failedBeforeOpen = 0;
        attempt = 0;
        retriedFreshToken = false;
        transportRef.current = 'ws';
        setWsConnected(true);
        await pushHello(ws, false);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'auth:ready') {
            wsAuthedRef.current = true;
            setActionError('');
            // Sync latest metadata if it changed during token verification
            if (ws.readyState === WebSocket.OPEN) {
              // Resume queue cleanly once server confirms verified session
              if (isSearchingRef.current && lastQueueRef.current) {
                ws.send(
                  JSON.stringify({
                    type: 'queue:join',
                    mode: lastQueueRef.current.mode,
                    interest: lastQueueRef.current.interest,
                  })
                );
              }
            }
          } else if (data.type === 'auth:error') {
            wsAuthedRef.current = false;
            if (!retriedFreshToken && auth.currentUser && ws.readyState === WebSocket.OPEN) {
              retriedFreshToken = true;
              void pushHello(ws, true);
            } else {
              setActionError(data.reason || 'Live session expired. Please refresh or sign in again.');
            }
          } else if (data.type === 'presence:update') {
            setPresence({
              onlineCount: Number(data.onlineCount) || 0,
              waitingCount: Number(data.waitingCount) || 0,
              globalWaiting: Number(data.globalWaiting) || 0,
              interestWaiting: Number(data.interestWaiting) || 0,
            });
          } else if (data.type === 'friends:status') {
            setOnlineFriendUids(new Set(Array.isArray(data.onlineFriendUids) ? data.onlineFriendUids : []));
          } else if (data.type === 'queue:joined') {
            const joinedMode: 'global' | 'interest' = data.mode === 'interest' ? 'interest' : 'global';
            setMatchMode(joinedMode);
            setIsSearching(true);
            setEndedNotice('');
            setEndedMode(null);
          } else if (data.type === 'queue:left') {
            setIsSearching(false);
            if (!partnerRef.current) setMatchMode(null);
          } else if (data.type === 'match:found') {
            const foundMode: 'global' | 'interest' = data.mode === 'interest' ? 'interest' : 'global';
            setIsSearching(false);
            setMatchMode(foundMode);
            setPartner(data.partner);
            setSharedInterest(data.sharedInterest || '');
            setStrangerMessages([]);
            setPartnerTyping(false);
            setEndedNotice('');
            setEndedMode(null);
            setSlangWarning('');
            setActionError('');
            // Auto-focus the tab where the match arrived so user never misses a match
            setSection((curr) => (curr === 'global' || curr === 'interest' ? foundMode : curr));
          } else if (data.type === 'match:ended') {
            setPartner(null);
            setIsSearching(false);
            setPartnerTyping(false);
            setMatchMode((currMode) => {
              setEndedMode(currMode);
              return null;
            });
            setEndedNotice(
              data.reason === 'disconnected'
                ? 'The other student disconnected.'
                : 'Conversation ended. Click Find a stranger to meet someone new.'
            );
          } else if (data.type === 'chat:message') {
            setSlangWarning('');
            setStrangerMessages((prev) => {
              if (prev.some((m) => m.id === data.id)) return prev;
              const next = [
                ...prev,
                {
                  id: data.id,
                  roomId: data.roomId,
                  senderUid: data.senderUid,
                  senderNickname: data.senderNickname,
                  text: data.text,
                  timestamp: data.timestamp,
                },
              ];
              return next.length > 300 ? next.slice(next.length - 300) : next;
            });
          } else if (data.type === 'chat:blocked') {
            setSlangWarning(data.reason || 'This message contains restricted language.');
          } else if (data.type === 'chat:typing') {
            setPartnerTyping(Boolean(data.isTyping));
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect cleanly
      };

      ws.onclose = () => {
        wsAuthedRef.current = false;
        if (!closed && !everOpened && !hasCustomWsUrl()) {
          failedBeforeOpen += 1;
          if (failedBeforeOpen >= 2) {
            startFirestoreFallback();
            return;
          }
        }
        if (transportRef.current === 'firestore') return;
        setWsConnected(false);
        if (partnerRef.current) {
          setPartner(null);
          setPartnerTyping(false);
          setMatchMode((currMode) => {
            setEndedMode(currMode);
            return null;
          });
          setEndedNotice('Connection dropped. Please click Find a stranger once reconnected.');
        }
        if (!closed) {
          attempt = Math.min(attempt + 1, 6);
          const base = Math.min(1500 * Math.pow(1.6, attempt - 1), 12_000);
          const jitter = Math.floor(Math.random() * 600);
          reconnectTimer = window.setTimeout(connect, base + jitter);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      fbClientRef.current?.stop();
      fbClientRef.current = null;
      transportRef.current = 'ws';
    };
  }, [pushHello]);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const startQueue = useCallback(
    (mode: 'global' | 'interest', interest?: string) => {
      setActionError('');
      setPartner(null);
      setStrangerMessages([]);
      setSlangWarning('');
      setEndedNotice('');
      setEndedMode(null);
      setMatchMode(mode);
      setIsSearching(true);
      const cleanInterest = interest || '';
      lastQueueRef.current = { mode, interest: cleanInterest };
      if (transportRef.current === 'firestore' && fbClientRef.current) {
        void fbClientRef.current.joinQueue(mode, cleanInterest);
      } else if (wsAuthedRef.current) {
        sendWs({
          type: 'queue:join',
          mode,
          interest: cleanInterest,
        });
      }
    },
    [sendWs]
  );

  const cancelQueue = useCallback(() => {
    setIsSearching(false);
    lastQueueRef.current = null;
    if (!partnerRef.current) setMatchMode(null);
    if (transportRef.current === 'firestore' && fbClientRef.current) {
      void fbClientRef.current.cancelQueue();
    } else {
      sendWs({ type: 'queue:leave' });
    }
  }, [sendWs]);

  const sendStrangerMessage = useCallback(
    (text: string) => {
      if (transportRef.current === 'firestore' && fbClientRef.current) {
        void fbClientRef.current.sendMessage(text);
      } else {
        sendWs({ type: 'chat:message', text });
      }
    },
    [sendWs]
  );

  const sendTyping = useCallback(
    (isTyping: boolean) => {
      if (transportRef.current === 'firestore' && fbClientRef.current) {
        void fbClientRef.current.sendTyping(isTyping);
      } else {
        sendWs({ type: 'chat:typing', isTyping });
      }
    },
    [sendWs]
  );

  const leaveStrangerChat = useCallback(() => {
    const prevMode = matchMode;
    if (transportRef.current === 'firestore' && fbClientRef.current) {
      void fbClientRef.current.leaveRoom('left', false);
    } else {
      sendWs({ type: 'match:leave', reason: 'left' });
    }
    setPartner(null);
    setIsSearching(false);
    setPartnerTyping(false);
    lastQueueRef.current = null;
    setMatchMode(null);
    setEndedMode(prevMode);
    setEndedNotice('You ended the conversation.');
  }, [sendWs, matchMode]);

  const sendFriendRequest = useCallback(async () => {
    if (!partner || sendingFriendReqRef.current) return;
    if (friendUids.has(partner.uid)) return;
    sendingFriendReqRef.current = true;
    setActionError('');
    const reqId = `${profile.uid}_${partner.uid}`;
    try {
      await setDoc(doc(db, 'friendRequests', reqId), {
        fromUid: profile.uid,
        toUid: partner.uid,
        fromNickname: profile.nickname,
        fromUniversity: profile.university,
        toNickname: partner.nickname,
        toUniversity: partner.university || '',
        sharedInterest: sharedInterest.slice(0, 60),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSentFriendUids((prev) => new Set(prev).add(partner.uid));
      sendWs({ type: 'friend:notify', toUid: partner.uid });
    } catch (err) {
      console.error('Friend request failed:', err);
      setActionError('Could not send friend request right now. Please try again.');
    } finally {
      sendingFriendReqRef.current = false;
    }
  }, [partner, profile, sharedInterest, sendWs, friendUids]);

  const blockUser = useCallback(
    async (targetUid: string, targetNickname: string) => {
      setActionError('');
      try {
        await setDoc(doc(db, 'users', profile.uid, 'blocked', targetUid), {
          uid: targetUid,
          nickname: targetNickname.slice(0, 24),
          createdAt: serverTimestamp(),
        });
        await deleteDoc(doc(db, 'users', profile.uid, 'friends', targetUid)).catch(() => {});
        await deleteDoc(doc(db, 'users', targetUid, 'friends', profile.uid)).catch(() => {});
        if (partner?.uid === targetUid) {
          const prevMode = matchMode;
          if (transportRef.current === 'firestore' && fbClientRef.current) {
            void fbClientRef.current.leaveRoom('blocked', false);
          } else {
            sendWs({ type: 'match:leave', reason: 'blocked' });
          }
          setPartner(null);
          setMatchMode(null);
          setEndedMode(prevMode);
          setEndedNotice(`${targetNickname} has been blocked.`);
        }
      } catch (err) {
        console.error('Block user failed:', err);
        setActionError('Could not block this user right now. Please try again.');
      }
    },
    [profile.uid, partner, sendWs, matchMode]
  );

  const reportPartner = useCallback(
    async (reason: ReportReason, details: string, alsoBlock: boolean) => {
      if (!partner) return;
      const context: 'global' | 'interest' = matchMode === 'interest' ? 'interest' : 'global';
      try {
        await addDoc(collection(db, 'reports'), {
          reporterUid: profile.uid,
          reportedUid: partner.uid,
          reportedNickname: partner.nickname.slice(0, 24),
          reason,
          details: details.slice(0, 400),
          context,
          createdAt: serverTimestamp(),
        });
        if (alsoBlock) {
          await blockUser(partner.uid, partner.nickname);
        }
      } catch (err) {
        console.error('Report failed:', err);
        throw err;
      }
    },
    [partner, profile.uid, matchMode, blockUser]
  );

  const unblockUser = useCallback(
    async (blockedUid: string) => {
      try {
        await deleteDoc(doc(db, 'users', profile.uid, 'blocked', blockedUid));
      } catch (err) {
        console.error('Unblock failed:', err);
        setActionError('Could not unblock this user right now.');
      }
    },
    [profile.uid]
  );

  const unfriendUser = useCallback(
    async (friend: FriendEntry) => {
      try {
        await deleteDoc(doc(db, 'users', profile.uid, 'friends', friend.uid));
        await deleteDoc(doc(db, 'users', friend.uid, 'friends', profile.uid));
      } catch (err) {
        console.error('Unfriend failed:', err);
        setActionError('Could not remove friend right now.');
      }
    },
    [profile.uid]
  );

  const handleLogout = async () => {
    fbClientRef.current?.stop();
    fbClientRef.current = null;
    wsRef.current?.close();
    await signOut(auth);
    onSignedOut();
  };

  // Exact 4 sessions: 3 at the top + Profile anchored at the bottom!
  const topNavItems: Array<{
    id: AppSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'global', label: 'Global Chat', icon: <Globe className="w-4 h-4" /> },
    { id: 'interest', label: 'Interest Chat', icon: <Sparkles className="w-4 h-4" /> },
    {
      id: 'friends',
      label: 'Friends',
      icon: <Users className="w-4 h-4" />,
      badge: incomingRequests.length,
    },
  ];

  const alreadyFriend = partner ? friendUids.has(partner.uid) : false;
  const friendRequestSent = partner
    ? sentFriendUids.has(partner.uid) || outgoingRequests.some((r) => r.toUid === partner.uid)
    : false;

  const sidebarContent = (
    <div className="flex flex-col h-full p-4">
      <button
        onClick={onBackLanding}
        className="flex items-center gap-2.5 px-2 py-2 mb-6 font-display font-extrabold text-xl tracking-tight text-left cursor-pointer"
      >
        <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#9278ff] to-[#54b8ff] flex items-center justify-center shrink-0">
          <MessageSquare className="w-4 h-4 text-white" />
        </span>
        <span className="text-white">
          campus<em className="not-italic text-[#b7a7ff]">talk</em>
        </span>
      </button>

      {/* Live Online & Waiting Counters */}
      <div className="grid grid-cols-2 gap-2 mb-6">
        <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
          <div className="flex items-center gap-1.5 text-[11px] text-[#a8b2ca]">
            <Users className="w-3 h-3 text-[#6ee7c2]" />
            <span>Online</span>
          </div>
          <div className="font-display font-extrabold text-lg text-white mt-0.5 tabular-nums">
            {presence.onlineCount}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
          <div className="flex items-center gap-1.5 text-[11px] text-[#a8b2ca]">
            <Clock className="w-3 h-3 text-[#b7a7ff]" />
            <span>Waiting</span>
          </div>
          <div className="font-display font-extrabold text-lg text-white mt-0.5 tabular-nums">
            {presence.waitingCount}
          </div>
        </div>
      </div>

      {/* Top 3 Sessions */}
      <nav className="space-y-1.5 flex-1">
        {topNavItems.map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-gradient-to-r from-[#9278ff]/25 to-[#54b8ff]/15 text-white border border-[#9278ff]/45'
                  : 'text-[#bdc7df] border border-transparent hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {Boolean(item.badge) && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-[#ff8eb2] text-[#090f1f] tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom 4th Session: Profile + Current Anonymous Identity & Sign out */}
      <div className="pt-4 mt-4 border-t border-white/10 space-y-2.5">
        <button
          onClick={() => {
            setSection('profile');
            setMobileNavOpen(false);
          }}
          className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
            section === 'profile'
              ? 'bg-gradient-to-r from-[#9278ff]/25 to-[#54b8ff]/15 text-white border border-[#9278ff]/45'
              : 'text-[#bdc7df] border border-transparent hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          <User className="w-4 h-4 shrink-0" />
          <span>Profile</span>
        </button>

        <div className="flex items-center gap-3 px-2 py-1">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#ae96ff] to-[#56c5e8] flex items-center justify-center text-[#090f1f] font-extrabold text-xs shrink-0">
            {profile.nickname.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">{profile.nickname}</div>
            <div className="text-[10px] text-[#a8b2ca] truncate">{profile.university}</div>
          </div>
        </div>

        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-[#c6d0e8] bg-white/[0.05] border border-white/10 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block w-[272px] shrink-0 border-r border-white/10 bg-[#0b1224]/90 backdrop-blur-md sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Top Strip */}
      <div className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 h-14 bg-[#0b1224]/95 backdrop-blur-md border-b border-white/10">
        <div className="flex items-center gap-2 font-display font-extrabold text-lg text-white">
          <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#9278ff] to-[#54b8ff] flex items-center justify-center">
            <MessageSquare className="w-3.5 h-3.5 text-white" />
          </span>
          <span>
            campus<em className="not-italic text-[#b7a7ff]">talk</em>
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-[11px] text-[#c6d0e8] tabular-nums">
            <span className="font-bold text-[#6ee7c2]">{presence.onlineCount}</span> online ·{' '}
            <span className="font-bold text-[#b7a7ff]">{presence.waitingCount}</span> waiting
          </div>
          <button
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open menu"
            className="w-9 h-9 rounded-lg bg-white/[0.06] border border-white/12 text-white flex items-center justify-center cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[272px] h-full bg-[#0b1224] border-r border-white/12 shadow-2xl relative">
            <button
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close menu"
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            {sidebarContent}
          </div>
          <div className="flex-1 bg-black/60 backdrop-blur-sm" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 p-5 sm:p-8 lg:p-10 max-w-5xl w-full mx-auto">
        {section === 'global' && (
          <StrangerChatPanel
            title="Global Chat"
            subtitle="Meet any verified student across Bangladesh anonymously. Toggle university or interest visibility in Profile."
            mode="global"
            presence={presence}
            myUid={profile.uid}
            isSearching={matchMode === 'global' && isSearching}
            partner={matchMode === 'global' ? partner : null}
            sharedInterest={matchMode === 'global' ? sharedInterest : ''}
            messages={matchMode === 'global' ? strangerMessages : []}
            partnerTyping={matchMode === 'global' && partnerTyping}
            endedNotice={endedMode === 'global' ? endedNotice : ''}
            slangWarning={matchMode === 'global' ? slangWarning : ''}
            friendRequestSent={matchMode === 'global' && friendRequestSent}
            alreadyFriend={matchMode === 'global' && alreadyFriend}
            wsConnected={wsConnected}
            actionError={actionError}
            otherModeNotice={
              matchMode === 'interest' && (isSearching || partner)
                ? isSearching
                  ? 'You are currently searching in Interest Chat. Starting Global Chat will switch your search.'
                  : 'You have an active Interest Chat conversation.'
                : undefined
            }
            onJumpToOtherMode={() => setSection('interest')}
            onStartSearch={() => startQueue('global')}
            onCancelSearch={cancelQueue}
            onSendMessage={sendStrangerMessage}
            onTyping={sendTyping}
            onLeaveChat={leaveStrangerChat}
            onAddFriend={sendFriendRequest}
            onBlockPartner={() => partner && blockUser(partner.uid, partner.nickname)}
            onReportPartner={reportPartner}
          />
        )}

        {section === 'interest' && (
          <InterestChatPanel
            profile={profile}
            presence={presence}
            isSearching={matchMode === 'interest' && isSearching}
            partner={matchMode === 'interest' ? partner : null}
            sharedInterest={matchMode === 'interest' ? sharedInterest : ''}
            messages={matchMode === 'interest' ? strangerMessages : []}
            partnerTyping={matchMode === 'interest' && partnerTyping}
            endedNotice={endedMode === 'interest' ? endedNotice : ''}
            slangWarning={matchMode === 'interest' ? slangWarning : ''}
            friendRequestSent={matchMode === 'interest' && friendRequestSent}
            alreadyFriend={matchMode === 'interest' && alreadyFriend}
            wsConnected={wsConnected}
            actionError={actionError}
            otherModeNotice={
              matchMode === 'global' && (isSearching || partner)
                ? isSearching
                  ? 'You are currently searching in Global Chat. Starting Interest Chat will switch your search.'
                  : 'You have an active Global Chat conversation.'
                : undefined
            }
            onJumpToOtherMode={() => setSection('global')}
            onStartQueue={(interest) => startQueue('interest', interest)}
            onCancelSearch={cancelQueue}
            onSendStrangerMessage={sendStrangerMessage}
            onTyping={sendTyping}
            onLeaveChat={leaveStrangerChat}
            onAddFriend={sendFriendRequest}
            onBlockPartner={() => partner && blockUser(partner.uid, partner.nickname)}
            onReportPartner={reportPartner}
          />
        )}

        {section === 'friends' && (
          <FriendsPanel
            profile={profile}
            friends={friends}
            onlineFriendUids={onlineFriendUids}
            incomingRequests={incomingRequests}
            outgoingRequests={outgoingRequests}
            blockedUsers={blockedUsers}
            onUnfriend={unfriendUser}
            onBlock={blockUser}
            onUnblock={unblockUser}
          />
        )}

        {section === 'profile' && (
          <ProfilePanel
            profile={profile}
            onProfileUpdated={onProfileUpdated}
          />
        )}
      </main>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Globe,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquareText,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import { api, getSessionToken } from '../lib/api';
import { getLocalSocial, saveLocalSocial } from '../lib/browserStore';
import { getWebSocketUrl } from '../lib/endpoints';
import type {
  AppSection,
  BlockedEntry,
  FriendEntry,
  FriendRequest,
  LivePresence,
  PublicProfile,
  SessionInfo,
  StrangerMessage,
  StrangerPartner,
} from '../types';
import { StrangerChatPanel, type ReportReason } from './StrangerChatPanel';
import { InterestChatPanel } from './InterestChatPanel';
import { UniversityForumsPanel, type ForumLiveEvent } from './UniversityForumsPanel';
import { FriendsPanel, type DmLiveEvent } from './FriendsPanel';
import { ProfilePanel } from './ProfilePanel';

interface AppShellProps {
  profile: PublicProfile;
  sessionInfo: SessionInfo;
  onProfileUpdated: (next: PublicProfile) => void;
  onResetSession: () => Promise<void>;
  onBackLanding: () => void;
}

export const AppShell: React.FC<AppShellProps> = ({
  profile,
  sessionInfo,
  onProfileUpdated,
  onResetSession,
  onBackLanding,
}) => {
  const [section, setSection] = useState<AppSection>('global');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Server-synced social state
  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedEntry[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequest[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequest[]>([]);

  // Active University Forum selection & live WS event stream
  const [activeForumSlug, setActiveForumSlug] = useState<string | null>(null);
  const activeForumSlugRef = useRef<string | null>(null);
  const [forumLiveEvent, setForumLiveEvent] = useState<ForumLiveEvent | null>(null);
  const [dmLiveEvent, setDmLiveEvent] = useState<DmLiveEvent | null>(null);
  const eventSeqRef = useRef(0);

  // Live WebSocket presence & automatic HTTP Live Sync fallback (for Cloudflare Pages)
  const wsRef = useRef<WebSocket | null>(null);
  const wsAuthedRef = useRef(false);
  const transportModeRef = useRef<'connecting' | 'ws' | 'http'>('connecting');
  const httpSyncTimerRef = useRef<number | null>(null);
  const httpSyncBusyRef = useRef(false);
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

  const refreshSocial = useCallback(async () => {
    try {
      const snap = await api.getSocial();
      setFriends(snap.friends);
      setBlockedUsers(snap.blocked);
      setIncomingRequests(snap.incomingRequests);
      setOutgoingRequests(snap.outgoingRequests);
      saveLocalSocial(snap);
    } catch (err) {
      console.error('Could not load social data:', err);
    }
  }, []);

  useEffect(() => {
    const cached = getLocalSocial();
    if (cached) {
      setFriends(cached.friends);
      setBlockedUsers(cached.blocked);
      setIncomingRequests(cached.incomingRequests);
      setOutgoingRequests(cached.outgoingRequests);
    }
    void refreshSocial();
  }, [refreshSocial]);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const pushHello = useCallback((ws: WebSocket) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    const { profile: p, friendUids: f, blockedUids: b } = metaRef.current;
    ws.send(
      JSON.stringify({
        type: 'presence:hello',
        sessionToken: getSessionToken() || '',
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

  const metaRef = useRef({ profile, friendUids, blockedUids });
  useEffect(() => {
    metaRef.current = { profile, friendUids, blockedUids };
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && wsAuthedRef.current) {
      pushHello(ws);
    }
  }, [profile, friendUids, blockedUids, pushHello]);

  // Sync joined forum room over WebSocket
  useEffect(() => {
    const prev = activeForumSlugRef.current;
    activeForumSlugRef.current = activeForumSlug;
    if (!wsAuthedRef.current) return;
    if (prev && prev !== activeForumSlug) {
      sendWs({ type: 'forum:leave', slug: prev });
    }
    if (activeForumSlug) {
      sendWs({ type: 'forum:join', slug: activeForumSlug });
    }
  }, [activeForumSlug, sendWs]);

  const runHttpSyncRef = useRef<
    (action?: {
      type: 'heartbeat' | 'queue:join' | 'queue:leave' | 'match:leave' | 'chat:message' | 'chat:typing';
      mode?: 'global' | 'interest';
      interest?: string;
      text?: string;
      isTyping?: boolean;
      reason?: 'left' | 'blocked';
    }) => Promise<void>
  >(async () => {});

  useEffect(() => {
    runHttpSyncRef.current = async (action) => {
      if (transportModeRef.current !== 'http') return;
      if (!action && httpSyncBusyRef.current) return;
      httpSyncBusyRef.current = true;
      try {
        const { profile: p, friendUids: f, blockedUids: b } = metaRef.current;
        const res = await api.liveSync({
          interests: [...p.interests, ...p.customInterests],
          friendUids: Array.from(f),
          blockedUids: Array.from(b),
          action,
        });
        setWsConnected(true);
        setActionError('');
        setPresence(res.presence);
        setOnlineFriendUids(new Set(res.onlineFriendUids));
        if (res.blockedReason) {
          setSlangWarning(res.blockedReason);
        }
        if (res.match) {
          setIsSearching(false);
          setMatchMode(res.match.mode);
          setPartner(res.match.partner);
          setSharedInterest(res.match.sharedInterest);
          setStrangerMessages(res.match.messages);
          setPartnerTyping(res.match.partnerTyping);
          setEndedNotice('');
          setEndedMode(null);
          setSection((curr) => (curr === 'global' || curr === 'interest' ? res.match!.mode : curr));
        } else if (res.endedNotice) {
          setPartner(null);
          setIsSearching(false);
          setPartnerTyping(false);
          setMatchMode((currMode) => {
            setEndedMode(currMode);
            return null;
          });
          setEndedNotice(res.endedNotice);
        } else if (res.queueMode) {
          setIsSearching(true);
          setMatchMode(res.queueMode);
        }
      } catch (err) {
        console.error('Live sync error:', err);
      } finally {
        httpSyncBusyRef.current = false;
      }
    };
  }, []);

  // Connect real-time WebSocket (Express / custom WS URL), with instant automatic HTTP Live Sync fallback on Cloudflare Pages
  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;
    let connectTimeout: number | null = null;
    let attempt = 0;
    let wsEverOpened = false;

    const startHttpFallback = () => {
      if (closed || transportModeRef.current === 'http') return;
      transportModeRef.current = 'http';
      setWsConnected(true);
      setActionError('');
      // Immediately flush any search the user already clicked
      if (isSearchingRef.current && lastQueueRef.current) {
        void runHttpSyncRef.current({
          type: 'queue:join',
          mode: lastQueueRef.current.mode,
          interest: lastQueueRef.current.interest,
        });
      } else {
        void runHttpSyncRef.current({ type: 'heartbeat' });
      }
      const tick = () => {
        if (closed || transportModeRef.current !== 'http') return;
        const fast = isSearchingRef.current || Boolean(partnerRef.current);
        httpSyncTimerRef.current = window.setTimeout(() => {
          if (closed || transportModeRef.current !== 'http') return;
          void runHttpSyncRef.current().finally(tick);
        }, fast ? 1800 : 6000);
      };
      tick();
    };

    const connect = () => {
      if (closed) return;
      let ws: WebSocket;
      try {
        ws = new WebSocket(getWebSocketUrl());
      } catch {
        startHttpFallback();
        return;
      }
      wsRef.current = ws;
      wsAuthedRef.current = false;

      if (!wsEverOpened) {
        connectTimeout = window.setTimeout(() => {
          if (!closed && !wsEverOpened) {
            try {
              ws.close();
            } catch {
              // ignore
            }
            startHttpFallback();
          }
        }, 2800);
      }

      ws.onopen = () => {
        if (connectTimeout) {
          window.clearTimeout(connectTimeout);
          connectTimeout = null;
        }
        wsEverOpened = true;
        attempt = 0;
        transportModeRef.current = 'ws';
        if (httpSyncTimerRef.current) {
          window.clearTimeout(httpSyncTimerRef.current);
          httpSyncTimerRef.current = null;
        }
        setWsConnected(true);
        pushHello(ws);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'auth:ready') {
            wsAuthedRef.current = true;
            setActionError('');
            if (activeForumSlugRef.current) {
              ws.send(JSON.stringify({ type: 'forum:join', slug: activeForumSlugRef.current }));
            }
            if (isSearchingRef.current && lastQueueRef.current) {
              ws.send(
                JSON.stringify({
                  type: 'queue:join',
                  mode: lastQueueRef.current.mode,
                  interest: lastQueueRef.current.interest,
                })
              );
            }
          } else if (data.type === 'auth:error') {
            wsAuthedRef.current = false;
            setActionError(data.reason || 'Live session expired. Please scan your Student ID again.');
          } else if (data.type === 'presence:update') {
            setPresence({
              onlineCount: Number(data.onlineCount) || 0,
              waitingCount: Number(data.waitingCount) || 0,
              globalWaiting: Number(data.globalWaiting) || 0,
              interestWaiting: Number(data.interestWaiting) || 0,
            });
          } else if (data.type === 'friends:status') {
            setOnlineFriendUids(new Set(Array.isArray(data.onlineFriendUids) ? data.onlineFriendUids : []));
          } else if (data.type === 'social:updated') {
            void refreshSocial();
          } else if (
            data.type === 'forum:message' ||
            data.type === 'forum:deleted' ||
            data.type === 'forum:presence'
          ) {
            eventSeqRef.current += 1;
            setForumLiveEvent({
              type: data.type,
              slug: String(data.slug || ''),
              message: data.message,
              messageId: data.messageId,
              activeCount: typeof data.activeCount === 'number' ? data.activeCount : undefined,
              seq: eventSeqRef.current,
            });
          } else if (
            data.type === 'dm:message' ||
            data.type === 'dm:deleted' ||
            data.type === 'dm:cleared'
          ) {
            eventSeqRef.current += 1;
            setDmLiveEvent({
              type: data.type,
              roomId: String(data.roomId || ''),
              message: data.message,
              messageId: data.messageId,
              seq: eventSeqRef.current,
            });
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

      ws.onerror = () => {};

      ws.onclose = () => {
        if (connectTimeout) {
          window.clearTimeout(connectTimeout);
          connectTimeout = null;
        }
        wsAuthedRef.current = false;
        if (closed) return;

        // If /ws never opened on this host (e.g. Cloudflare Pages), switch immediately to real HTTP Live Sync
        if (!wsEverOpened) {
          startHttpFallback();
          return;
        }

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
        attempt = Math.min(attempt + 1, 6);
        const base = Math.min(1500 * Math.pow(1.6, attempt - 1), 12_000);
        const jitter = Math.floor(Math.random() * 600);
        reconnectTimer = window.setTimeout(connect, base + jitter);
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (connectTimeout) window.clearTimeout(connectTimeout);
      if (httpSyncTimerRef.current) window.clearTimeout(httpSyncTimerRef.current);
      wsRef.current?.close();
    };
  }, [pushHello, refreshSocial]);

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
      if (transportModeRef.current === 'http') {
        void runHttpSyncRef.current({
          type: 'queue:join',
          mode,
          interest: cleanInterest,
        });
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
    if (transportModeRef.current === 'http') {
      void runHttpSyncRef.current({ type: 'queue:leave' });
    } else {
      sendWs({ type: 'queue:leave' });
    }
  }, [sendWs]);

  const sendStrangerMessage = useCallback(
    (text: string) => {
      if (transportModeRef.current === 'http') {
        void runHttpSyncRef.current({ type: 'chat:message', text });
      } else {
        sendWs({ type: 'chat:message', text });
      }
    },
    [sendWs]
  );

  const sendTyping = useCallback(
    (isTyping: boolean) => {
      if (transportModeRef.current === 'http') {
        void runHttpSyncRef.current({ type: 'chat:typing', isTyping });
      } else {
        sendWs({ type: 'chat:typing', isTyping });
      }
    },
    [sendWs]
  );

  const leaveStrangerChat = useCallback(() => {
    const prevMode = matchMode;
    if (transportModeRef.current === 'http') {
      void runHttpSyncRef.current({ type: 'match:leave', reason: 'left' });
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
    try {
      await api.sendFriendRequest(partner.uid, sharedInterest.slice(0, 60));
      setSentFriendUids((prev) => new Set(prev).add(partner.uid));
      await refreshSocial();
    } catch (err) {
      setActionError((err as Error)?.message || 'Could not send friend request right now.');
    } finally {
      sendingFriendReqRef.current = false;
    }
  }, [partner, sharedInterest, friendUids, refreshSocial]);

  const acceptRequest = useCallback(async (req: FriendRequest) => {
    setActionError('');
    const data = await api.acceptFriendRequest(req.id);
    setFriends(data.social.friends);
    setBlockedUsers(data.social.blocked);
    setIncomingRequests(data.social.incomingRequests);
    setOutgoingRequests(data.social.outgoingRequests);
    saveLocalSocial(data.social);
  }, []);

  const declineRequest = useCallback(
    async (req: FriendRequest) => {
      await api.declineFriendRequest(req.id);
      await refreshSocial();
    },
    [refreshSocial]
  );

  const cancelRequest = useCallback(
    async (req: FriendRequest) => {
      await api.cancelFriendRequest(req.id);
      await refreshSocial();
    },
    [refreshSocial]
  );

  const blockUser = useCallback(
    async (targetUid: string, targetNickname: string) => {
      setActionError('');
      try {
        await api.blockUser(targetUid, targetNickname);
        await refreshSocial();
        if (partner?.uid === targetUid) {
          const prevMode = matchMode;
          if (transportModeRef.current === 'http') {
            void runHttpSyncRef.current({ type: 'match:leave', reason: 'blocked' });
          } else {
            sendWs({ type: 'match:leave', reason: 'blocked' });
          }
          setPartner(null);
          setMatchMode(null);
          setEndedMode(prevMode);
          setEndedNotice(`${targetNickname} has been blocked.`);
        }
      } catch (err) {
        setActionError((err as Error)?.message || 'Could not block this user right now.');
      }
    },
    [partner, sendWs, matchMode, refreshSocial]
  );

  const reportPartner = useCallback(
    async (reason: ReportReason, details: string, alsoBlock: boolean) => {
      if (!partner) return;
      const context: 'global' | 'interest' = matchMode === 'interest' ? 'interest' : 'global';
      await api.reportUser({
        reportedUid: partner.uid,
        reportedNickname: partner.nickname,
        reason,
        details: details.slice(0, 400),
        context,
      });
      if (alsoBlock) {
        await blockUser(partner.uid, partner.nickname);
      }
    },
    [partner, matchMode, blockUser]
  );

  const unblockUser = useCallback(
    async (blockedUid: string) => {
      try {
        await api.unblockUser(blockedUid);
        await refreshSocial();
      } catch (err) {
        setActionError((err as Error)?.message || 'Could not unblock this user right now.');
      }
    },
    [refreshSocial]
  );

  const unfriendUser = useCallback(
    async (friend: FriendEntry) => {
      try {
        await api.unfriend(friend.uid);
        await refreshSocial();
      } catch (err) {
        setActionError((err as Error)?.message || 'Could not remove friend right now.');
      }
    },
    [refreshSocial]
  );

  const handleReset = async () => {
    wsRef.current?.close();
    await onResetSession();
  };

  // Exact 5 sections: 4 at the top + Profile anchored at the bottom
  const topNavItems: Array<{
    id: AppSection;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'global', label: 'Global Chat', shortLabel: 'Global', icon: <Globe className="w-4 h-4" /> },
    { id: 'interest', label: 'Interest Chat', shortLabel: 'Interest', icon: <Sparkles className="w-4 h-4" /> },
    {
      id: 'forums',
      label: 'University Forums',
      shortLabel: 'Forums',
      icon: <MessageSquareText className="w-4 h-4" />,
    },
    {
      id: 'friends',
      label: 'Friends',
      shortLabel: 'Friends',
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
          <div className="flex items-center gap-1.5 text-xs text-[#a8b2ca]">
            <Users className="w-3.5 h-3.5 text-[#6ee7c2]" />
            <span>Online</span>
          </div>
          <div className="font-display font-extrabold text-lg text-white mt-0.5 tabular-nums">
            {presence.onlineCount}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
          <div className="flex items-center gap-1.5 text-xs text-[#a8b2ca]">
            <Clock className="w-3.5 h-3.5 text-[#b7a7ff]" />
            <span>Waiting</span>
          </div>
          <div className="font-display font-extrabold text-lg text-white mt-0.5 tabular-nums">
            {presence.waitingCount}
          </div>
        </div>
      </div>

      {/* Top 4 Sections */}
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
                <span className="px-2 py-0.5 rounded-full text-xs font-extrabold bg-[#ff8eb2] text-[#090f1f] tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Anchored Section: Profile + Identity & Sign out */}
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
          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#ae96ff] to-[#56c5e8] flex items-center justify-center text-[#090f1f] font-extrabold text-xs shrink-0">
            {profile.nickname.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">{profile.nickname}</div>
            <div className="text-xs text-[#a8b2ca] truncate">{profile.university}</div>
          </div>
        </div>

        <button
          onClick={() => void handleReset()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-[#c6d0e8] bg-white/[0.05] border border-white/10 hover:bg-[#ff8eb2]/15 hover:text-[#ffc4d6] hover:border-[#ff8eb2]/30 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Reset browser & exit</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block w-[276px] shrink-0 border-r border-white/10 bg-[#0b1224]/90 backdrop-blur-md sticky top-0 h-[100dvh]">
        {sidebarContent}
      </aside>

      {/* Mobile Full-Width Compact Top Bar */}
      <div className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 h-14 ct-safe-top bg-[#0b1224]/95 backdrop-blur-md border-b border-white/10">
        <div className="flex items-center gap-2 font-display font-extrabold text-lg text-white">
          <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#9278ff] to-[#54b8ff] flex items-center justify-center">
            <MessageSquare className="w-3.5 h-3.5 text-white" />
          </span>
          <span>
            campus<em className="not-italic text-[#b7a7ff]">talk</em>
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-xs text-[#c6d0e8] tabular-nums">
            <span className="font-bold text-[#6ee7c2]">{presence.onlineCount}</span> online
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
          <div className="w-[276px] h-full bg-[#0b1224] border-r border-white/12 shadow-2xl relative ct-safe-top ct-safe-bottom">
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
      <main className="flex-1 min-w-0 px-3.5 sm:px-7 lg:px-10 py-4 sm:py-7 lg:py-9 pb-24 lg:pb-10 max-w-5xl w-full mx-auto">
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

        {section === 'forums' && (
          <UniversityForumsPanel
            profile={profile}
            activeSlug={activeForumSlug}
            onSelectSlug={setActiveForumSlug}
            liveEvent={forumLiveEvent}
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
            dmEvent={dmLiveEvent}
            onAcceptRequest={acceptRequest}
            onDeclineRequest={declineRequest}
            onCancelRequest={cancelRequest}
            onUnfriend={unfriendUser}
            onBlock={blockUser}
            onUnblock={unblockUser}
          />
        )}

        {section === 'profile' && (
          <ProfilePanel
            profile={profile}
            sessionInfo={sessionInfo}
            onProfileUpdated={onProfileUpdated}
            onResetSession={handleReset}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (All 5 Sections) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0b1224]/95 backdrop-blur-md border-t border-white/12 ct-safe-bottom"
      >
        <div className="grid grid-cols-5 h-16">
          {(
            [
              ...topNavItems,
              {
                id: 'profile' as AppSection,
                label: 'Profile',
                shortLabel: 'Profile',
                icon: <User className="w-4 h-4" />,
              },
            ] as Array<{
              id: AppSection;
              label: string;
              shortLabel: string;
              icon: React.ReactNode;
              badge?: number;
            }>
          ).map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setSection(item.id)}
                  className={`relative flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                    active ? 'text-[#c8baff]' : 'text-[#8d9bb9]'
                  }`}
                >
                  {active && (
                    <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-gradient-to-r from-[#9278ff] to-[#54b8ff]" />
                  )}
                  <span className="relative">
                    {item.icon}
                    {Boolean(item.badge) && (
                      <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#ff8eb2] text-[#090f1f] text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] font-bold leading-none">{item.shortLabel}</span>
                </button>
              );
            }
          )}
        </div>
      </nav>
    </div>
  );
};

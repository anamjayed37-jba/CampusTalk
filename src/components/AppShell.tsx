import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import {
  Clock,
  Globe,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneOff,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  clearLocalSocial,
  getLocalSocial,
  saveLocalSocial,
} from '../lib/browserStore';
import { FirestoreRealtimeClient } from '../lib/firestoreRealtime';
import {
  acceptLiveFriendRequest,
  blockLiveUser,
  cancelLiveFriendRequest,
  declineLiveFriendRequest,
  sendLiveFriendRequest,
  subscribeLiveSocial,
  unfriendLiveUser,
  unblockLiveUser,
} from '../lib/firestoreSocial';
import {
  QUOTA_PAUSED_USER_MESSAGE,
  resetFirestoreQuotaPause,
  subscribeQuotaPause,
} from '../lib/firebase';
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
  VoiceSignal,
} from '../types';
import type { MicPermissionStatus } from '../lib/voiceMedia';
import { StrangerChatPanel } from './StrangerChatPanel';
import { VoiceChatPanel, type VoiceSignalHandler } from './VoiceChatPanel';
import { InterestChatPanel } from './InterestChatPanel';
import { UniversityForumsPanel, type ForumLiveEvent } from './UniversityForumsPanel';
import { FriendsPanel, type DmLiveEvent } from './FriendsPanel';
import { ProfilePanel } from './ProfilePanel';

interface AppShellProps {
  profile: PublicProfile;
  sessionInfo: SessionInfo;
  micPermission: MicPermissionStatus;
  onMicPermissionChange: (next: MicPermissionStatus) => void;
  onProfileUpdated: (next: PublicProfile) => void;
  onResetSession: () => Promise<void>;
  onBackLanding: () => void;
}

export const AppShell: React.FC<AppShellProps> = ({
  profile,
  sessionInfo,
  micPermission,
  onMicPermissionChange,
  onProfileUpdated,
  onResetSession,
  onBackLanding,
}) => {
  const [section, setSection] = useState<AppSection>('global');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  useBodyScrollLock(mobileNavOpen);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const SECTION_ORDER: AppSection[] = ['global', 'voice', 'interest', 'forums', 'friends', 'profile'];
  const activeSectionIdx = Math.max(0, SECTION_ORDER.indexOf(section));
  const SECTION_ANIM_CLASS: Record<AppSection, string> = {
    global: 'ct-page-stranger',
    voice: 'ct-page-voice',
    interest: 'ct-page-interest',
    forums: 'ct-page-forums',
    friends: 'ct-page-friends',
    profile: 'ct-page-profile',
  };

  // Server-synced social state
  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedEntry[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequest[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequest[]>([]);

  // Active University Forum selection & live event stream props
  const [activeForumSlug, setActiveForumSlug] = useState<string | null>(null);
  const [forumCounts, setForumCounts] = useState<Record<string, number>>({});
  const [forumLiveEvent] = useState<ForumLiveEvent | null>(null);
  const [dmLiveEvent] = useState<DmLiveEvent | null>(null);

  // Global real-time presence, matchmaking & 1-on-1 stranger chat via Firebase Firestore
  // Works identically across all Wi-Fi networks, cellular ISPs, browsers, and Messenger/WhatsApp WebViews.
  const rtRef = useRef<FirestoreRealtimeClient | null>(null);
  const [wsConnected, setWsConnected] = useState(true);
  const [quotaPaused, setQuotaPaused] = useState(false);
  const [actionError, setActionError] = useState('');

  useEffect(() => subscribeQuotaPause(setQuotaPaused), []);
  const [presence, setPresence] = useState<LivePresence>({
    onlineCount: 1,
    waitingCount: 0,
    globalWaiting: 0,
    voiceWaiting: 0,
    interestWaiting: 0,
  });
  const [onlineFriendUids, setOnlineFriendUids] = useState<Set<string>>(new Set());
  const [matchMode, setMatchMode] = useState<'global' | 'voice' | 'interest' | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [partner, setPartner] = useState<StrangerPartner | null>(null);
  const [sharedInterest, setSharedInterest] = useState('');
  const [strangerMessages, setStrangerMessages] = useState<StrangerMessage[]>([]);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [endedNotice, setEndedNotice] = useState('');
  const [endedMode, setEndedMode] = useState<'global' | 'voice' | 'interest' | null>(null);
  const [slangWarning, setSlangWarning] = useState('');
  const [isVoiceMuted, setIsVoiceMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const voiceSignalHandlerRef = useRef<VoiceSignalHandler | null>(null);
  const pendingVoiceSignalsRef = useRef<Array<{ roomId: string; signal: VoiceSignal }>>([]);
  const [reqToast, setReqToast] = useState<FriendRequest | null>(null);
  const reqToastTimerRef = useRef<number | null>(null);
  const seenIncomingIdsRef = useRef<Set<string>>(new Set());
  const socialReadyRef = useRef(false);
  const partnerRef = useRef<StrangerPartner | null>(null);
  const sendingFriendReqRef = useRef(false);

  const blockedUids = useMemo(() => new Set(blockedUsers.map((b) => b.uid)), [blockedUsers]);
  const friendUids = useMemo(() => new Set(friends.map((f) => f.uid)), [friends]);

  useEffect(() => {
    partnerRef.current = partner;
  }, [partner]);

  useEffect(() => {
    return () => {
      if (reqToastTimerRef.current) window.clearTimeout(reqToastTimerRef.current);
    };
  }, []);

  // Load cached social state immediately, then subscribe live to global Firestore (friends, requests, blocked)
  useEffect(() => {
    const cached = getLocalSocial();
    if (cached) {
      setFriends(cached.friends);
      setBlockedUsers(cached.blocked);
      setIncomingRequests(cached.incomingRequests);
      setOutgoingRequests(cached.outgoingRequests);
    }

    socialReadyRef.current = false;
    seenIncomingIdsRef.current = new Set();

    const unsubscribe = subscribeLiveSocial(
      profile.uid,
      (snap) => {
        // Trigger a 3-second instant popup notification for any newly arrived friend request
        if (!socialReadyRef.current) {
          socialReadyRef.current = true;
          snap.incomingRequests.forEach((r) => seenIncomingIdsRef.current.add(r.id));
        } else {
          const newest = snap.incomingRequests.find((r) => !seenIncomingIdsRef.current.has(r.id));
          snap.incomingRequests.forEach((r) => seenIncomingIdsRef.current.add(r.id));
          if (newest) {
            setReqToast(newest);
            if (reqToastTimerRef.current) window.clearTimeout(reqToastTimerRef.current);
            reqToastTimerRef.current = window.setTimeout(() => {
              setReqToast(null);
            }, 3_000);
          }
        }

        setFriends(snap.friends);
        setBlockedUsers(snap.blocked);
        setIncomingRequests(snap.incomingRequests);
        setOutgoingRequests(snap.outgoingRequests);
        saveLocalSocial(snap);
      },
      (err) => {
        console.error('Live social sync error:', err);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [profile.uid]);

  const metaRef = useRef({ profile, friendUids, blockedUids });
  const onResetSessionRef = useRef(onResetSession);
  useEffect(() => {
    onResetSessionRef.current = onResetSession;
  }, [onResetSession]);
  useEffect(() => {
    metaRef.current = { profile, friendUids, blockedUids };
    rtRef.current?.updateMeta(profile, friendUids, blockedUids);
  }, [profile, friendUids, blockedUids]);

  // Connect global Firestore real-time presence, matchmaking & 1-on-1 chat (single instance per browser UID)
  useEffect(() => {
    const client = new FirestoreRealtimeClient(
      metaRef.current.profile,
      metaRef.current.friendUids,
      metaRef.current.blockedUids,
      {
        onConnectionState: (connected, error) => {
          setWsConnected(connected);
          if (connected) {
            setActionError('');
          } else if (error) {
            setActionError(error);
          }
        },
        onPresence: (nextPresence) => {
          setPresence(nextPresence);
        },
        onOnlineFriends: (uids) => {
          setOnlineFriendUids(uids);
        },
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
        onMatchFound: (roomId, foundMode, foundPartner, shared) => {
          setIsSearching(false);
          setMatchMode(foundMode);
          setActiveRoomId(roomId);
          setPartner(foundPartner);
          setSharedInterest(shared || '');
          setStrangerMessages([]);
          setPartnerTyping(false);
          setEndedNotice('');
          setEndedMode(null);
          setSlangWarning('');
          setActionError('');
          setSection((curr) =>
            curr === 'global' || curr === 'voice' || curr === 'interest' ? foundMode : curr
          );
        },
        onMatchEnded: (reason) => {
          pendingVoiceSignalsRef.current = [];
          setActiveRoomId(null);
          setPartner(null);
          setStrangerMessages([]);
          setIsSearching(false);
          setPartnerTyping(false);
          setMatchMode((currMode) => {
            setEndedMode(currMode);
            return null;
          });
          setEndedNotice(
            reason === 'disconnected'
              ? 'The other student went offline and left the chat.'
              : reason === 'self_offline'
                ? 'You went offline and left the chat. Reconnect to internet to chat again.'
                : 'Conversation ended. Start a new match whenever you are ready.'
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
        onSignal: (roomId, signal) => {
          if (voiceSignalHandlerRef.current) {
            voiceSignalHandlerRef.current(roomId, signal);
          } else if (pendingVoiceSignalsRef.current.length < 100) {
            pendingVoiceSignalsRef.current.push({ roomId, signal });
          }
        },
        onTyping: (isTyping) => {
          setPartnerTyping(isTyping);
        },
        onSlangBlocked: (reason) => {
          setSlangWarning(reason || 'This message contains restricted language.');
        },
        onSessionCleared: () => {
          void onResetSessionRef.current();
        },
        onForumCounts: (counts) => {
          setForumCounts(counts);
        },
      }
    );

    rtRef.current = client;
    client.start();

    return () => {
      client.stop();
      if (rtRef.current === client) {
        rtRef.current = null;
      }
    };
  }, [profile.uid]);

  // Verify any open room is still live when switching back into Stranger, Voice, or Interest Chat
  useEffect(() => {
    if (section === 'global' || section === 'voice' || section === 'interest') {
      void rtRef.current?.syncRoomHealth();
    }
    if (section !== 'forums') {
      rtRef.current?.enterForumRoom(null);
    }
  }, [section]);

  const handleEnterForumRoom = useCallback((roomKey: string | null) => {
    rtRef.current?.enterForumRoom(roomKey);
  }, []);

  const handleWatchForumRooms = useCallback((roomKeys: string[]) => {
    rtRef.current?.watchForumRooms(roomKeys);
  }, []);

  const startQueue = useCallback((mode: 'global' | 'voice' | 'interest', interest?: string) => {
    if (!wsConnected || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      setActionError('You are offline. Turn on Wi-Fi or mobile data to find a match.');
      return;
    }
    setActionError('');
    setActiveRoomId(null);
    setPartner(null);
    setStrangerMessages([]);
    setSlangWarning('');
    setEndedNotice('');
    setEndedMode(null);
    setMatchMode(mode);
    setIsSearching(true);
    void rtRef.current?.joinQueue(mode, interest || '');
  }, [wsConnected]);

  const cancelQueue = useCallback(() => {
    setIsSearching(false);
    if (!partnerRef.current) setMatchMode(null);
    void rtRef.current?.cancelQueue();
  }, []);

  const sendStrangerMessage = useCallback((text: string) => {
    void rtRef.current?.sendMessage(text);
  }, []);

  const sendVoiceSignal = useCallback(
    (kind: VoiceSignal['kind'], payload: string, targetRoomId?: string) => {
      void rtRef.current?.sendSignal(kind, payload, targetRoomId);
    },
    []
  );

  const setVoiceMediaState = useCallback((connectedRoomId: string | null) => {
    rtRef.current?.setMediaConnected(connectedRoomId);
  }, []);

  const registerVoiceSignalHandler = useCallback((handler: VoiceSignalHandler | null) => {
    voiceSignalHandlerRef.current = handler;
    if (handler && pendingVoiceSignalsRef.current.length > 0) {
      const queued = pendingVoiceSignalsRef.current.splice(0);
      for (const item of queued) {
        handler(item.roomId, item.signal);
      }
    }
  }, []);

  const sendTyping = useCallback((isTyping: boolean) => {
    void rtRef.current?.sendTyping(isTyping);
  }, []);

  const leaveStrangerChat = useCallback(() => {
    const prevMode = matchMode;
    void rtRef.current?.leaveRoom('left', false);
    setActiveRoomId(null);
    setPartner(null);
    setStrangerMessages([]);
    setIsSearching(false);
    setPartnerTyping(false);
    setMatchMode(null);
    setEndedMode(prevMode);
    setEndedNotice(prevMode === 'voice' ? 'You ended the voice call.' : 'You ended the conversation.');
  }, [matchMode]);

  const sendFriendRequest = useCallback(async () => {
    if (!partner || sendingFriendReqRef.current) return;
    if (friendUids.has(partner.uid)) return;
    if (blockedUids.has(partner.uid)) {
      setActionError('Unblock this user first to send a friend request.');
      return;
    }
    sendingFriendReqRef.current = true;
    setActionError('');
    try {
      await sendLiveFriendRequest(profile, partner, sharedInterest.slice(0, 60));
    } catch (err) {
      setActionError((err as Error)?.message || 'Could not send friend request right now.');
    } finally {
      sendingFriendReqRef.current = false;
    }
  }, [partner, sharedInterest, friendUids, blockedUids, profile]);

  const acceptRequest = useCallback(
    async (req: FriendRequest) => {
      setActionError('');
      try {
        await acceptLiveFriendRequest(profile, req);
      } catch (err) {
        setActionError((err as Error)?.message || 'Could not accept friend request.');
      }
    },
    [profile]
  );

  const declineRequest = useCallback(async (req: FriendRequest) => {
    setActionError('');
    try {
      await declineLiveFriendRequest(req.id);
    } catch (err) {
      setActionError((err as Error)?.message || 'Could not decline friend request.');
    }
  }, []);

  const cancelRequest = useCallback(async (req: FriendRequest) => {
    setActionError('');
    try {
      await cancelLiveFriendRequest(req.id);
    } catch (err) {
      setActionError((err as Error)?.message || 'Could not cancel friend request.');
    }
  }, []);

  const blockUser = useCallback(
    async (targetUid: string, targetNickname: string) => {
      setActionError('');
      try {
        await blockLiveUser(profile.uid, targetUid, targetNickname);
        if (partner?.uid === targetUid) {
          const prevMode = matchMode;
          void rtRef.current?.leaveRoom('blocked', false);
          setPartner(null);
          setMatchMode(null);
          setEndedMode(prevMode);
          setEndedNotice(`${targetNickname} has been blocked and skipped.`);
        }
      } catch (err) {
        setActionError((err as Error)?.message || 'Could not block this user right now.');
      }
    },
    [profile.uid, partner, matchMode]
  );

  const unblockUser = useCallback(
    async (blockedUid: string) => {
      setActionError('');
      try {
        await unblockLiveUser(profile.uid, blockedUid);
      } catch (err) {
        setActionError((err as Error)?.message || 'Could not unblock this user right now.');
      }
    },
    [profile.uid]
  );

  const unfriendUser = useCallback(
    async (friend: FriendEntry) => {
      setActionError('');
      try {
        await unfriendLiveUser(profile.uid, friend.uid);
      } catch (err) {
        setActionError((err as Error)?.message || 'Could not remove friend right now.');
      }
    },
    [profile.uid]
  );

  const handleReset = async () => {
    rtRef.current?.notifySessionReset();
    rtRef.current?.stop();
    clearLocalSocial();
    await onResetSession();
  };

  // 6 sections: 5 at the top + Profile anchored at the bottom
  const topNavItems: Array<{
    id: AppSection;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'global', label: 'Stranger Chat', shortLabel: 'Stranger', icon: <Globe className="w-4 h-4" /> },
    { id: 'voice', label: 'Voice Chat', shortLabel: 'Voice', icon: <Mic className="w-4 h-4" /> },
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
  // Derived strictly from live outgoing requests so once rejected/declined, the sender can send again!
  const friendRequestSent = partner
    ? outgoingRequests.some((r) => r.toUid === partner.uid)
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
            <Users className={`w-3.5 h-3.5 ${wsConnected ? 'text-[#6ee7c2]' : 'text-[#ff8eb2]'}`} />
            <span>{wsConnected ? 'Online' : 'Status'}</span>
          </div>
          <div className={`font-display font-extrabold text-lg mt-0.5 tabular-nums ${wsConnected ? 'text-white' : 'text-[#ff9fbd]'}`}>
            {wsConnected ? presence.onlineCount : 'Offline'}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
          <div className="flex items-center gap-1.5 text-xs text-[#a8b2ca]">
            <Clock className="w-3.5 h-3.5 text-[#b7a7ff]" />
            <span>Waiting</span>
          </div>
          <div className="font-display font-extrabold text-lg text-white mt-0.5 tabular-nums">
            {wsConnected ? presence.waitingCount : 0}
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
      <aside className="hidden lg:block w-[276px] shrink-0 border-r border-white/10 bg-[#0b1224]/[0.96] sticky top-0 h-[100dvh]">
        {sidebarContent}
      </aside>

      {/* Mobile Full-Width Compact Top Bar */}
      <div className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 h-14 ct-safe-top bg-[#0b1224]/[0.96] border-b border-white/10">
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
            {wsConnected ? (
              <>
                <span className="font-bold text-[#6ee7c2]">{presence.onlineCount}</span> online
              </>
            ) : (
              <span className="font-bold text-[#ff9fbd]">Offline</span>
            )}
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
      {mobileNavOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="fixed inset-0 z-[200] h-[100dvh] w-full overscroll-contain lg:hidden flex"
          >
            <div className="ct-drawer-in w-[276px] h-full bg-[#0b1224] border-r border-white/12 shadow-2xl relative ct-safe-top ct-safe-bottom">
              <button
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close menu"
                className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              {sidebarContent}
            </div>
            <div className="flex-1 bg-black/68 ct-backdrop-fade" onClick={() => setMobileNavOpen(false)} />
          </div>,
          document.body
        )}

      {/* Main Content Area with Swipe Navigation & Unique Per-Page Transitions */}
      <main
        className="flex-1 min-w-0 px-3.5 sm:px-7 lg:px-10 py-4 sm:py-7 lg:py-9 pb-24 lg:pb-10 max-w-5xl w-full mx-auto overflow-x-clip"
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          const target = e.target as HTMLElement;
          if (
            target.closest(
              'input, textarea, select, button, [role="dialog"], [data-no-swipe], .ct-rail, .overflow-x-auto'
            )
          ) {
            swipeStartRef.current = null;
            return;
          }
          swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          const start = swipeStartRef.current;
          swipeStartRef.current = null;
          if (!start || e.changedTouches.length !== 1) return;
          const dx = e.changedTouches[0].clientX - start.x;
          const dy = e.changedTouches[0].clientY - start.y;
          if (Math.abs(dx) < 85 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
          if (dx < 0 && activeSectionIdx < SECTION_ORDER.length - 1) {
            setSection(SECTION_ORDER[activeSectionIdx + 1]);
          } else if (dx > 0 && activeSectionIdx > 0) {
            setSection(SECTION_ORDER[activeSectionIdx - 1]);
          }
        }}
      >
        {quotaPaused && (
          <div
            role="status"
            aria-live="polite"
            className="mb-4 ct-popup-fade rounded-2xl border border-[#ffd27a]/45 bg-[#2a1f10]/95 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs text-[#ffe7b8] shadow-xl"
          >
            <span className="flex-1 min-w-[200px] leading-relaxed">{QUOTA_PAUSED_USER_MESSAGE}</span>
            <button
              type="button"
              onClick={() => {
                resetFirestoreQuotaPause();
                window.location.reload();
              }}
              className="px-3 py-1.5 rounded-lg bg-[#ffd27a]/20 border border-[#ffd27a]/45 text-white font-bold hover:bg-[#ffd27a]/35 transition-colors cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {section !== 'voice' && matchMode === 'voice' && partner && (
          <div className="mb-4 ct-popup-fade rounded-2xl border border-[#6ee7c2]/45 bg-[#0c1a2e]/95 px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-xl">
            <button
              type="button"
              onClick={() => setSection('voice')}
              className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-[#6ee7c2] animate-pulse shrink-0" />
              <span className="text-xs sm:text-sm font-bold text-white truncate">
                Live Voice Call with {partner.nickname} — Tap to return
              </span>
            </button>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsVoiceMuted((m) => !m)}
                aria-label={isVoiceMuted ? 'Unmute mic' : 'Mute mic'}
                className={`p-2 rounded-xl border text-xs font-bold cursor-pointer ${
                  isVoiceMuted
                    ? 'bg-[#ff8eb2]/20 border-[#ff8eb2]/45 text-[#ffc4d6]'
                    : 'bg-white/[0.08] border-white/15 text-white'
                }`}
              >
                {isVoiceMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={leaveStrangerChat}
                aria-label="End voice call"
                className="p-2 rounded-xl bg-[#ff4d7e]/20 border border-[#ff4d7e]/45 text-[#ffc4d6] cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Keep VoiceChatPanel mounted while a live call is active so switching tabs never drops audio */}
        {(section === 'voice' || (matchMode === 'voice' && partner)) && (
          <VoiceChatPanel
            isHidden={section !== 'voice'}
            presence={presence}
            myUid={profile.uid}
            roomId={matchMode === 'voice' ? activeRoomId : null}
            isSearching={matchMode === 'voice' && isSearching}
            partner={matchMode === 'voice' ? partner : null}
            sharedInterest={matchMode === 'voice' ? sharedInterest : ''}
            messages={matchMode === 'voice' ? strangerMessages : []}
            endedNotice={endedMode === 'voice' ? endedNotice : ''}
            slangWarning={matchMode === 'voice' ? slangWarning : ''}
            friendRequestSent={matchMode === 'voice' && friendRequestSent}
            alreadyFriend={matchMode === 'voice' && alreadyFriend}
            wsConnected={wsConnected}
            actionError={actionError}
            otherModeNotice={
              (matchMode === 'global' || matchMode === 'interest') && (isSearching || partner)
                ? isSearching
                  ? `You are currently searching in ${matchMode === 'interest' ? 'Interest Chat' : 'Stranger Chat'}. Starting Voice Chat will switch your search.`
                  : `You have an active ${matchMode === 'interest' ? 'Interest Chat' : 'Stranger Chat'} conversation.`
                : undefined
            }
            onJumpToOtherMode={() => setSection(matchMode === 'interest' ? 'interest' : 'global')}
            micPermission={micPermission}
            onMicPermissionChange={onMicPermissionChange}
            onRegisterSignalHandler={registerVoiceSignalHandler}
            onSendSignal={sendVoiceSignal}
            onMediaState={setVoiceMediaState}
            onStartSearch={() => startQueue('voice')}
            onCancelSearch={cancelQueue}
            onSendActivity={sendStrangerMessage}
            onLeaveCall={leaveStrangerChat}
            onAddFriend={sendFriendRequest}
            onBlockPartner={() => partner && blockUser(partner.uid, partner.nickname)}
            isMuted={isVoiceMuted}
            onToggleMute={() => setIsVoiceMuted((m) => !m)}
            isSpeakerMuted={isSpeakerMuted}
            onToggleSpeakerMute={() => setIsSpeakerMuted((m) => !m)}
          />
        )}

        <div key={section} className={SECTION_ANIM_CLASS[section]}>
        {section === 'global' && (
          <StrangerChatPanel
            title="Stranger Chat"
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
              (matchMode === 'interest' || matchMode === 'voice') && (isSearching || partner)
                ? isSearching
                  ? `You are currently searching in ${matchMode === 'voice' ? 'Voice Chat' : 'Interest Chat'}. Starting Stranger Chat will switch your search.`
                  : `You have an active ${matchMode === 'voice' ? 'Voice Chat call' : 'Interest Chat conversation'}.`
                : undefined
            }
            onJumpToOtherMode={() => setSection(matchMode === 'voice' ? 'voice' : 'interest')}
            onStartSearch={() => startQueue('global')}
            onCancelSearch={cancelQueue}
            onSendMessage={sendStrangerMessage}
            onTyping={sendTyping}
            onLeaveChat={leaveStrangerChat}
            onAddFriend={sendFriendRequest}
            onBlockPartner={() => partner && blockUser(partner.uid, partner.nickname)}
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
              (matchMode === 'global' || matchMode === 'voice') && (isSearching || partner)
                ? isSearching
                  ? `You are currently searching in ${matchMode === 'voice' ? 'Voice Chat' : 'Stranger Chat'}. Starting Interest Chat will switch your search.`
                  : `You have an active ${matchMode === 'voice' ? 'Voice Chat call' : 'Stranger Chat conversation'}.`
                : undefined
            }
            onJumpToOtherMode={() => setSection(matchMode === 'voice' ? 'voice' : 'global')}
            onEditProfile={() => setSection('profile')}
            onStartQueue={(interest) => startQueue('interest', interest)}
            onCancelSearch={cancelQueue}
            onSendStrangerMessage={sendStrangerMessage}
            onTyping={sendTyping}
            onLeaveChat={leaveStrangerChat}
            onAddFriend={sendFriendRequest}
            onBlockPartner={() => partner && blockUser(partner.uid, partner.nickname)}
          />
        )}

        {section === 'forums' && (
          <UniversityForumsPanel
            profile={profile}
            activeSlug={activeForumSlug}
            onSelectSlug={setActiveForumSlug}
            liveEvent={forumLiveEvent}
            forumCounts={forumCounts}
            onEnterForumRoom={handleEnterForumRoom}
            onWatchForumRooms={handleWatchForumRooms}
            friendUids={friendUids}
            blockedUids={blockedUids}
            outgoingRequestUids={new Set(outgoingRequests.map((r) => r.toUid))}
            onAddFriend={async (target) => {
              if (!target.uid || target.uid === profile.uid) return;
              if (friendUids.has(target.uid)) return;
              if (blockedUids.has(target.uid)) {
                throw new Error('Unblock this user first to send a friend request.');
              }
              await sendLiveFriendRequest(
                profile,
                {
                  uid: target.uid,
                  nickname: target.label.slice(0, 24),
                  university: target.university || '',
                  department: '',
                  interests: [],
                  showUniversity: false,
                  showInterests: false,
                },
                ''
              );
            }}
            onBlockUser={async (targetUid, targetLabel) => {
              await blockUser(targetUid, targetLabel.slice(0, 24));
            }}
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
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar (All 6 Sections + Sliding Active Indicator) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0b1224]/[0.97] border-t border-white/12 ct-safe-bottom"
      >
        <div className="relative grid grid-cols-6 h-16">
          <span
            aria-hidden="true"
            style={{ transform: `translate3d(${activeSectionIdx * 100}%, 0, 0)` }}
            className="pointer-events-none absolute top-0 left-0 w-1/6 flex justify-center transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
          >
            <span className="w-8 h-[3px] rounded-full bg-gradient-to-r from-[#9278ff] via-[#54b8ff] to-[#6ee7c2]" />
          </span>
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
                  <span className="relative">
                    {item.icon}
                    {Boolean(item.badge) && (
                      <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#ff8eb2] text-[#090f1f] text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] font-bold leading-none truncate max-w-full px-0.5">{item.shortLabel}</span>
                </button>
              );
            }
          )}
        </div>
      </nav>

      {/* Instant 3-Second Friend Request Popup Notification (persists in Friends tab until accepted/declined) */}
      {reqToast && (
        <div role="status" aria-live="polite" className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-sm ct-popup-fade">
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl ct-glass-panel border border-[#9278ff]/55 shadow-2xl">
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                {reqToast.fromNickname} sent a friend request
              </div>
              <div className="text-xs text-[#b7a7ff] truncate">
                Saved in Friends until you accept or decline
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setReqToast(null);
                  setSection('friends');
                }}
                className="ct-btn-primary px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
              >
                View
              </button>
              <button
                type="button"
                onClick={() => setReqToast(null)}
                aria-label="Dismiss notification"
                className="p-1.5 rounded-lg text-[#a8b2ca] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

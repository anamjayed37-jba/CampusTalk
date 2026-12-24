import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  ChevronLeft,
  ImagePlus,
  Infinity as InfinityIcon,
  Loader2,
  MessageCircle,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { prepareStickerMedia } from '../lib/api';
import {
  clearLiveDmMessages,
  deleteLiveDmMessage,
  sendLiveDmMessage,
  subscribeLiveDmMessages,
} from '../lib/firestoreSocial';
import {
  clearLocalDmMessages,
  getLocalDmMessages,
  saveLocalDmMessages,
} from '../lib/browserStore';
import { checkSlang } from '../shared/slangFilter';
import { decodeActivity, getChatVibeTheme, type ChatVibeId } from '../shared/chatActivities';
import {
  ChatActivityMessageCard,
  ChatFunToolbar,
  FloatingReactionsOverlay,
  useParsedChatActivities,
  type BurstItem,
} from './ChatActivityCards';
import type { BlockedEntry, DirectMessage, FriendEntry, FriendRequest, PublicProfile } from '../types';

const VIBE_STORAGE_KEY = 'campustalk_chat_vibe';

function loadSavedVibe(): ChatVibeId {
  try {
    const v = window.localStorage.getItem(VIBE_STORAGE_KEY);
    if (v === 'midnight' || v === 'aurora' || v === 'sakura' || v === 'sunset' || v === 'ocean') {
      return v;
    }
  } catch {
    // ignore storage errors
  }
  return 'midnight';
}

export interface DmLiveEvent {
  type: 'dm:message' | 'dm:deleted' | 'dm:cleared';
  roomId: string;
  message?: DirectMessage;
  messageId?: string;
  seq: number;
}

interface FriendsPanelProps {
  profile: PublicProfile;
  friends: FriendEntry[];
  onlineFriendUids: Set<string>;
  incomingRequests: FriendRequest[];
  outgoingRequests: FriendRequest[];
  blockedUsers: BlockedEntry[];
  dmEvent: DmLiveEvent | null;
  onAcceptRequest: (req: FriendRequest) => Promise<void>;
  onDeclineRequest: (req: FriendRequest) => Promise<void>;
  onCancelRequest: (req: FriendRequest) => Promise<void>;
  onUnfriend: (friend: FriendEntry) => Promise<void>;
  onBlock: (targetUid: string, targetNickname: string) => Promise<void>;
  onUnblock: (blockedUid: string) => Promise<void>;
}

export function buildDmRoomId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export const FriendsPanel: React.FC<FriendsPanelProps> = ({
  profile,
  friends,
  onlineFriendUids,
  incomingRequests,
  outgoingRequests,
  blockedUsers,
  dmEvent,
  onAcceptRequest,
  onDeclineRequest,
  onCancelRequest,
  onUnfriend,
  onBlock,
  onUnblock,
}) => {
  const [selectedFriend, setSelectedFriend] = useState<FriendEntry | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [draft, setDraft] = useState('');
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [warning, setWarning] = useState('');
  const [sending, setSending] = useState(false);
  const [showBlocked, setShowBlocked] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [actionError, setActionError] = useState('');
  const [vibeId, setVibeId] = useState<ChatVibeId>(loadSavedVibe);
  const [bursts, setBursts] = useState<BurstItem[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const burstSeqRef = useRef(0);

  const parsed = useParsedChatActivities(messages);
  const vibe = getChatVibeTheme(vibeId);

  const triggerBurst = useCallback((emoji: string) => {
    const newItems: BurstItem[] = Array.from({ length: 4 }, (_, idx) => ({
      key: ++burstSeqRef.current,
      emoji,
      leftPct: 18 + Math.random() * 64 + (idx - 1.5) * 4,
      driftPx: (Math.random() - 0.5) * 44,
    }));
    setBursts((prev) => [...prev.slice(-14), ...newItems]);
    const keys = new Set(newItems.map((n) => n.key));
    window.setTimeout(() => {
      setBursts((prev) => prev.filter((item) => !keys.has(item.key)));
    }, 1750);
  }, []);

  useEffect(() => {
    for (const r of parsed.reactions) {
      if (!seenReactionIdsRef.current.has(r.id)) {
        seenReactionIdsRef.current.add(r.id);
        if (r.senderUid !== profile.uid) {
          triggerBurst(r.emoji);
        }
      }
    }
  }, [parsed.reactions, profile.uid, triggerBurst]);

  const handleChangeVibe = (next: ChatVibeId) => {
    setVibeId(next);
    try {
      window.localStorage.setItem(VIBE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const visibleMessages = useMemo(
    () => messages.filter((m) => !parsed.hiddenIds.has(m.id)),
    [messages, parsed.hiddenIds]
  );

  useEffect(() => {
    if (selectedFriend && !friends.some((f) => f.uid === selectedFriend.uid)) {
      setSelectedFriend(null);
    }
  }, [friends, selectedFriend]);

  const activeRoomId = selectedFriend
    ? selectedFriend.roomId || buildDmRoomId(profile.uid, selectedFriend.uid)
    : null;

  useEffect(() => {
    if (!activeRoomId) {
      setMessages([]);
      setConfirmClear(false);
      setMediaPreview(null);
      return;
    }
    const cached = getLocalDmMessages(activeRoomId);
    setMessages(cached);
    setLoadingMsgs(cached.length === 0);
    setActionError('');
    setConfirmClear(false);

    const unsubscribe = subscribeLiveDmMessages(
      activeRoomId,
      (liveMsgs) => {
        setMessages(liveMsgs);
        saveLocalDmMessages(activeRoomId, liveMsgs);
        setLoadingMsgs(false);
      },
      (err) => {
        console.error('Private DM stream error:', err);
        setLoadingMsgs(false);
        if (cached.length === 0) {
          setActionError('Could not load messages right now. Please try again.');
        }
      }
    );

    return () => {
      unsubscribe();
    };
  }, [activeRoomId]);

  useEffect(() => {
    if (!dmEvent || !activeRoomId || dmEvent.roomId !== activeRoomId) return;
    if (dmEvent.type === 'dm:message' && dmEvent.message) {
      const incoming = dmEvent.message;
      setMessages((prev) => {
        const next = prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming];
        saveLocalDmMessages(activeRoomId, next);
        return next;
      });
    } else if (dmEvent.type === 'dm:deleted' && dmEvent.messageId) {
      setMessages((prev) => {
        const next = prev.filter((m) => m.id !== dmEvent.messageId);
        saveLocalDmMessages(activeRoomId, next);
        return next;
      });
    } else if (dmEvent.type === 'dm:cleared') {
      setMessages([]);
      clearLocalDmMessages(activeRoomId);
    }
  }, [dmEvent, activeRoomId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleMessages.length]);

  const handleStickerPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setActionError('');
    setMediaBusy(true);
    try {
      const dataUrl = await prepareStickerMedia(file);
      setMediaPreview(dataUrl);
    } catch (err) {
      setActionError((err as Error)?.message || 'Could not load that GIF or sticker.');
    } finally {
      setMediaBusy(false);
    }
  };

  const draftCheck = useMemo(() => checkSlang(draft), [draft]);

  const sendDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoomId || !selectedFriend) return;
    const text = draft.trim();
    const media = mediaPreview || undefined;
    if (!text && !media) return;
    if (text) {
      const check = checkSlang(text);
      if (check.blocked) {
        setWarning(check.reason || 'This message contains restricted language.');
        return;
      }
    }
    setWarning('');
    setActionError('');
    setSending(true);
    try {
      const sent = await sendLiveDmMessage({
        roomId: activeRoomId,
        senderUid: profile.uid,
        senderNickname: profile.nickname,
        text: text.slice(0, 800),
        mediaBase64: media,
      });
      setMessages((prev) => {
        const next = prev.some((m) => m.id === sent.id) ? prev : [...prev, sent];
        saveLocalDmMessages(activeRoomId, next);
        return next;
      });
      setDraft('');
      setMediaPreview(null);
    } catch (err) {
      setActionError((err as Error)?.message || 'Message could not be sent. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const sendDmActivity = async (encoded: string) => {
    if (!activeRoomId || !selectedFriend) return;
    const act = decodeActivity(encoded);
    if (act && act.t === 'poll') {
      setWarning('Polls are only available inside university forums.');
      return;
    }
    if (act && act.t === 'tod') {
      const check = checkSlang(`${act.q} ${act.a || ''}`);
      if (check.blocked) {
        setWarning(check.reason || 'This prompt contains restricted language.');
        return;
      }
    }
    setWarning('');
    setActionError('');
    try {
      const sent = await sendLiveDmMessage({
        roomId: activeRoomId,
        senderUid: profile.uid,
        senderNickname: profile.nickname,
        text: encoded.slice(0, 800),
      });
      setMessages((prev) => {
        const next = prev.some((m) => m.id === sent.id) ? prev : [...prev, sent];
        saveLocalDmMessages(activeRoomId, next);
        return next;
      });
    } catch (err) {
      setActionError((err as Error)?.message || 'Could not send activity right now.');
    }
  };

  const handleDeleteMsg = async (msgId: string) => {
    if (!activeRoomId) return;
    setActionError('');
    try {
      await deleteLiveDmMessage(activeRoomId, msgId);
      setMessages((prev) => {
        const next = prev.filter((m) => m.id !== msgId);
        saveLocalDmMessages(activeRoomId, next);
        return next;
      });
    } catch (err) {
      setActionError((err as Error)?.message || 'Could not delete this message.');
    }
  };

  const handleClearChat = async () => {
    if (!activeRoomId) return;
    setActionError('');
    try {
      await clearLiveDmMessages(activeRoomId);
      setMessages([]);
      clearLocalDmMessages(activeRoomId);
      setConfirmClear(false);
    } catch (err) {
      setActionError((err as Error)?.message || 'Could not clear this chat.');
    }
  };

  const onlineFriendsCount = friends.filter((f) => onlineFriendUids.has(f.uid)).length;

  return (
    <div className="space-y-5">
      {/* Header (hidden on mobile when actively inside a friend's full-screen chat) */}
      <div className={`${selectedFriend ? 'hidden lg:flex' : 'flex'} flex-wrap items-end justify-between gap-3`}>
        <div>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white">Friends</h1>
          <p className="text-sm sm:text-[15px] text-[#b3bfd8] mt-1">
            Private friend chats stay saved permanently until deleted, cleared, or blocked.
          </p>
        </div>

        <button
          onClick={() => setShowBlocked((v) => !v)}
          className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold text-[#c6d0e8] bg-white/[0.05] border border-white/12 hover:bg-white/10 transition-colors cursor-pointer"
        >
          {showBlocked ? 'Hide blocked' : `Blocked (${blockedUsers.length})`}
        </button>
      </div>

      {actionError && (
        <div className="px-4 py-3 rounded-2xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-sm text-[#ffc4d6] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Incoming Friend Requests */}
      {!selectedFriend && incomingRequests.length > 0 && (
        <div className="ct-card rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="text-sm font-bold text-[#c8baff]">
            Friend requests ({incomingRequests.length})
          </div>
          {incomingRequests.map((req) => (
            <div
              key={req.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white/[0.04] border border-white/10"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#b39bff] to-[#58bde3] flex items-center justify-center text-[#090f1f] font-extrabold text-sm shrink-0">
                  {req.fromNickname.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-bold text-white truncate">{req.fromNickname}</div>
                  <div className="text-xs text-[#a8b2ca] truncate">
                    {req.fromUniversity || 'Verified student'}
                    {req.sharedInterest ? ` · Shared: ${req.sharedInterest}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onAcceptRequest(req)}
                  className="ct-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Accept
                </button>
                <button
                  onClick={() => onDeclineRequest(req)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold text-[#c6d0e8] bg-white/[0.06] border border-white/12 hover:bg-white/12 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Decline
                </button>
                <button
                  onClick={() => onBlock(req.fromUid, req.fromNickname)}
                  title="Block user"
                  className="p-2 rounded-lg text-[#ff8eb2] bg-[#ff8eb2]/10 border border-[#ff8eb2]/25 hover:bg-[#ff8eb2]/20 cursor-pointer"
                >
                  <Ban className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Blocked Users Management */}
      {showBlocked && !selectedFriend && (
        <div className="ct-card rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="text-sm font-bold text-[#ff8eb2]">Blocked users</div>
          {blockedUsers.length === 0 ? (
            <p className="text-sm text-[#a8b2ca]">You haven’t blocked anyone.</p>
          ) : (
            blockedUsers.map((b) => (
              <div
                key={b.uid}
                className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/10"
              >
                <span className="text-sm font-semibold text-white">{b.nickname}</span>
                <button
                  onClick={() => onUnblock(b.uid)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-[#9ef3d5] bg-[#6ee7c2]/15 border border-[#6ee7c2]/30 hover:bg-[#6ee7c2]/25 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Unblock
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Split View (List / Full-screen DM on mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-[295px_1fr] gap-4">
        <div className={`${selectedFriend ? 'hidden lg:block' : 'block'} ct-card rounded-2xl p-4 space-y-2 h-fit`}>
          <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-[#a8b2ca] px-2 pb-1">
            <span>Your friends ({friends.length})</span>
            <span className="text-[#6ee7c2] tabular-nums">{onlineFriendsCount} online</span>
          </div>

          {friends.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#8e9bb7]">
              <Users className="w-8 h-8 mx-auto mb-2.5 opacity-50" />
              No friends yet. Add someone during Stranger Chat, Interest Chat, or University Forums!
            </div>
          ) : (
            friends.map((f) => {
              const active = selectedFriend?.uid === f.uid;
              const isOnline = onlineFriendUids.has(f.uid);
              return (
                <button
                  key={f.uid}
                  onClick={() => setSelectedFriend(f)}
                  className={`w-full text-left flex items-center gap-3 p-3.5 rounded-xl transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#9278ff]/22 border border-[#9278ff]/50'
                      : 'bg-white/[0.03] border border-transparent hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="relative shrink-0">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#b39bff] to-[#58bde3] flex items-center justify-center text-[#090f1f] font-extrabold text-sm">
                      {f.nickname.slice(0, 1).toUpperCase()}
                    </div>
                    <span
                      title={isOnline ? 'Online' : 'Offline'}
                      className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#121c35] ${
                        isOnline ? 'bg-[#54e1a9]' : 'bg-[#64748b]'
                      }`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-bold text-white truncate">{f.nickname}</div>
                    <div className={`text-xs font-medium ${isOnline ? 'text-[#6ee7c2]' : 'text-[#8e9bb7]'}`}>
                      {isOnline ? 'Online' : 'Offline'}
                    </div>
                  </div>
                </button>
              );
            })
          )}

          {outgoingRequests.length > 0 && (
            <div className="pt-3 mt-3 border-t border-white/10 space-y-2">
              <div className="text-xs font-bold text-[#a8b2ca] px-2">Sent requests</div>
              {outgoingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] text-sm"
                >
                  <span className="text-[#dce3f5] truncate">{req.toNickname}</span>
                  <button
                    onClick={() => onCancelRequest(req)}
                    className="text-xs text-[#a8b2ca] hover:text-[#ff8eb2] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Private Direct Message Pane */}
        <div
          key={selectedFriend?.uid || 'none'}
          className={`${
            selectedFriend ? 'flex ct-swipe-in-right' : 'hidden lg:flex'
          } ct-card rounded-2xl sm:rounded-3xl overflow-hidden flex-col h-[calc(100dvh-10rem)] lg:h-[580px] min-h-[430px]`}
        >
          {!selectedFriend ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-[#a8b2ca]">
              <MessageCircle className="w-10 h-10 mb-3 opacity-45" />
              <div className="text-base font-bold text-white">Select a friend to message</div>
              <p className="text-sm mt-1 max-w-xs leading-relaxed">
                Private messages stay forever until you delete them. Student ID and recovery email are never shown.
              </p>
            </div>
          ) : (
            <>
              {(() => {
                const isOnline = onlineFriendUids.has(selectedFriend.uid);
                return (
                  <div className="px-3.5 sm:px-5 py-3.5 bg-white/[0.04] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelectedFriend(null)}
                        aria-label="Back to friends list"
                        className="lg:hidden w-9 h-9 rounded-xl bg-white/[0.06] border border-white/12 text-white flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <div className="relative shrink-0">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#b39bff] to-[#58bde3] flex items-center justify-center text-[#090f1f] font-extrabold text-sm">
                          {selectedFriend.nickname.slice(0, 1).toUpperCase()}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#121c35] ${
                            isOnline ? 'bg-[#54e1a9]' : 'bg-[#64748b]'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[15px] font-bold text-white truncate">{selectedFriend.nickname}</div>
                        <div className="text-xs truncate">
                          <span className={isOnline ? 'text-[#6ee7c2] font-semibold' : 'text-[#8e9bb7]'}>
                            {isOnline ? 'Online' : 'Offline'}
                          </span>
                          {selectedFriend.university ? (
                            <span className="text-[#a8b2ca]"> · {selectedFriend.university}</span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {!confirmClear ? (
                        <button
                          type="button"
                          onClick={() => setConfirmClear(true)}
                          disabled={messages.length === 0}
                          title="Clear chat history"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#c6d0e8] bg-white/[0.06] border border-white/12 hover:bg-white/12 disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Clear</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 bg-[#ff8eb2]/15 border border-[#ff8eb2]/35 px-2.5 py-1 rounded-lg">
                          <span className="text-xs text-[#ffc4d6] font-semibold">Clear all?</span>
                          <button
                            type="button"
                            onClick={handleClearChat}
                            className="text-xs font-extrabold text-white bg-[#ff6f9c] px-2 py-0.5 rounded cursor-pointer"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClear(false)}
                            className="text-xs font-bold text-[#dce3f5] px-1.5 py-0.5 cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onUnfriend(selectedFriend)}
                        title="Unfriend"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#ffd27a] bg-[#ffd27a]/10 border border-[#ffd27a]/25 hover:bg-[#ffd27a]/20 cursor-pointer"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Unfriend</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onBlock(selectedFriend.uid, selectedFriend.nickname)}
                        title="Block"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#ff8eb2] bg-[#ff8eb2]/10 border border-[#ff8eb2]/25 hover:bg-[#ff8eb2]/20 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Browser-Saved Permanent Messages Note */}
              <div className="px-4 py-1.5 bg-[#6ee7c2]/[0.07] border-b border-white/8 flex items-center gap-2 text-xs text-[#a8f0d8] shrink-0">
                <InfinityIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Saved permanently (blocking permanently deletes chat history).</span>
              </div>

              <div className={`relative flex-1 overflow-y-auto ct-scroll p-3.5 sm:p-5 space-y-2.5 min-h-0 transition-colors duration-300 ${vibe.stageClass}`}>
                <FloatingReactionsOverlay bursts={bursts} />
                {loadingMsgs ? (
                  <div className="flex items-center justify-center py-12 gap-2 text-[#a8b2ca]">
                    <Loader2 className="w-5 h-5 text-[#9278ff] animate-spin" />
                    <span className="text-sm">Loading conversation…</span>
                  </div>
                ) : visibleMessages.length === 0 ? (
                  <div className="text-center text-sm text-[#8e9bb7] py-14">
                    Say hi to {selectedFriend.nickname} or start a game below!
                  </div>
                ) : (
                  visibleMessages.map((m) => {
                    const mine = m.senderUid === profile.uid;
                    const activity = parsed.byMessageId.get(m.id);
                    if (activity) {
                      return (
                        <div key={m.id} className={`flex items-end gap-1.5 ${mine ? 'justify-end' : 'justify-start'}`}>
                          <ChatActivityMessageCard
                            activity={activity}
                            myUid={profile.uid}
                            partnerUid={selectedFriend.uid}
                            senderLabel={mine ? 'You' : selectedFriend.nickname}
                            parsed={parsed}
                            onSendActivity={(enc) => void sendDmActivity(enc)}
                          />
                        </div>
                      );
                    }
                    return (
                      <div key={m.id} className={`ct-msg-in flex items-end gap-1.5 ${mine ? 'justify-end' : 'justify-start'}`}>
                        {mine && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMsg(m.id)}
                            aria-label="Delete message"
                            title="Delete message"
                            className="p-1.5 rounded-lg text-[#8c9ab8] hover:text-[#ff8eb2] hover:bg-[#ff8eb2]/12 transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <div
                          className={`max-w-[82%] rounded-2xl break-words shadow-sm ${
                            mine ? `${vibe.myBubble} rounded-br-sm` : `${vibe.otherBubble} rounded-bl-sm`
                          } ${m.text ? 'px-4 py-2.5' : 'p-1.5'}`}
                        >
                          {m.mediaUrl && (
                            <img
                              src={m.mediaUrl}
                              alt="Sent GIF or sticker"
                              loading="lazy"
                              className={`max-w-[210px] max-h-[210px] rounded-xl object-contain block ${
                                m.text ? 'mb-2' : ''
                              }`}
                            />
                          )}
                          {m.text && <div className="text-[15px] leading-relaxed whitespace-pre-wrap">{m.text}</div>}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

              {(draftCheck.blocked || warning) && (
                <div className="ct-pop-in px-4 py-2 bg-[#ff8eb2]/12 border-t border-[#ff8eb2]/30 flex items-center gap-2 text-xs sm:text-sm text-[#ffc4d6] shrink-0">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{draftCheck.reason || warning}</span>
                </div>
              )}

              {mediaPreview && (
                <div className="ct-pop-in px-4 py-2 bg-[#0b1326] border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
                  <img
                    src={mediaPreview}
                    alt="Sticker preview"
                    className="h-12 w-auto rounded-lg border border-white/15 object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setMediaPreview(null)}
                    className="p-1.5 rounded-lg bg-white/[0.06] text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <ChatFunToolbar
                myUid={profile.uid}
                partnerUid={selectedFriend.uid}
                vibeId={vibeId}
                onChangeVibe={handleChangeVibe}
                onSendActivity={(enc) => void sendDmActivity(enc)}
                onTriggerLocalBurst={triggerBurst}
                allowGames
                allowPolls={false}
              />

              <form onSubmit={sendDm} className="p-3 sm:p-3.5 border-t border-white/10 flex items-center gap-2 bg-[#0d152a] shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/gif,image/webp,image/png,image/jpeg"
                  onChange={handleStickerPick}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={mediaBusy || sending}
                  title="Send GIF or sticker"
                  className="h-11 px-3 rounded-xl bg-white/[0.06] border border-white/12 text-[#d7cbff] hover:bg-[#9278ff]/20 flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {mediaBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                </button>
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setWarning('');
                  }}
                  maxLength={800}
                  placeholder={`Message ${selectedFriend.nickname}…`}
                  className="flex-1 min-w-0 h-11 px-3.5 sm:px-4 rounded-xl bg-white/[0.06] border border-white/12 text-base text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff]"
                />
                <button
                  type="submit"
                  disabled={sending || (!draft.trim() && !mediaPreview) || draftCheck.blocked}
                  className="ct-btn-primary h-11 px-4 rounded-xl text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

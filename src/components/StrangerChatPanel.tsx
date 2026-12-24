import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  Clock,
  Loader2,
  Send,
  ShieldAlert,
  SkipForward,
  Sparkles,
  UserPlus,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { checkSlang } from '../shared/slangFilter';
import { getChatVibeTheme, type ChatVibeId } from '../shared/chatActivities';
import {
  ChatActivityMessageCard,
  ChatFunToolbar,
  FloatingReactionsOverlay,
  useParsedChatActivities,
  type BurstItem,
} from './ChatActivityCards';
import type { LivePresence, StrangerMessage, StrangerPartner } from '../types';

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

interface StrangerChatProps {
  title: string;
  subtitle: string;
  mode: 'global' | 'interest';
  presence: LivePresence;
  myUid: string;
  isSearching: boolean;
  partner: StrangerPartner | null;
  sharedInterest: string;
  messages: StrangerMessage[];
  partnerTyping: boolean;
  endedNotice: string;
  slangWarning: string;
  friendRequestSent: boolean;
  alreadyFriend: boolean;
  wsConnected?: boolean;
  actionError?: string;
  otherModeNotice?: string;
  onJumpToOtherMode?: () => void;
  headerControls?: React.ReactNode;
  onStartSearch: () => void;
  onCancelSearch: () => void;
  onSendMessage: (text: string) => void;
  onTyping: (isTyping: boolean) => void;
  onLeaveChat: () => void;
  onAddFriend: () => void;
  onBlockPartner: () => void;
}

export const StrangerChatPanel: React.FC<StrangerChatProps> = ({
  title,
  subtitle,
  mode,
  presence,
  myUid,
  isSearching,
  partner,
  sharedInterest,
  messages,
  partnerTyping,
  endedNotice,
  slangWarning,
  friendRequestSent,
  alreadyFriend,
  wsConnected = true,
  actionError,
  otherModeNotice,
  onJumpToOtherMode,
  headerControls,
  onStartSearch,
  onCancelSearch,
  onSendMessage,
  onTyping,
  onLeaveChat,
  onAddFriend,
  onBlockPartner,
}) => {
  const [draft, setDraft] = useState('');
  const [localBlockMsg, setLocalBlockMsg] = useState('');
  const [vibeId, setVibeId] = useState<ChatVibeId>(loadSavedVibe);
  const [bursts, setBursts] = useState<BurstItem[]>([]);
  const [matchPop, setMatchPop] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<number | null>(null);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const prevPartnerUidRef = useRef<string | null>(null);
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

  // Burst floating reactions when incoming reaction events arrive
  useEffect(() => {
    for (const r of parsed.reactions) {
      if (!seenReactionIdsRef.current.has(r.id)) {
        seenReactionIdsRef.current.add(r.id);
        if (r.senderUid !== myUid) {
          triggerBurst(r.emoji);
        }
      }
    }
  }, [parsed.reactions, myUid, triggerBurst]);

  // Brief animated celebration popup when matched with a new stranger
  useEffect(() => {
    const nextUid = partner?.uid || null;
    if (nextUid && nextUid !== prevPartnerUidRef.current) {
      setMatchPop(partner?.nickname || 'Stranger');
      seenReactionIdsRef.current.clear();
      const t = window.setTimeout(() => setMatchPop(null), 2400);
      prevPartnerUidRef.current = nextUid;
      return () => window.clearTimeout(t);
    }
    prevPartnerUidRef.current = nextUid;
  }, [partner?.uid, partner?.nickname]);

  const visibleMessages = useMemo(
    () => messages.filter((m) => !parsed.hiddenIds.has(m.id)),
    [messages, parsed.hiddenIds]
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleMessages.length, partnerTyping]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    };
  }, []);

  const handleChangeVibe = (next: ChatVibeId) => {
    setVibeId(next);
    try {
      window.localStorage.setItem(VIBE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const draftCheck = useMemo(() => checkSlang(draft), [draft]);
  const modeWaiting = mode === 'global' ? presence.globalWaiting : presence.interestWaiting;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    if (draftCheck.blocked) {
      setLocalBlockMsg(draftCheck.reason || 'This message contains restricted language.');
      return;
    }
    setLocalBlockMsg('');
    onSendMessage(text);
    setDraft('');
    onTyping(false);
  };

  const handleChange = (val: string) => {
    setDraft(val);
    const check = checkSlang(val);
    if (check.blocked) {
      setLocalBlockMsg(check.reason || 'This message contains restricted language.');
    } else {
      setLocalBlockMsg('');
    }
    onTyping(val.trim().length > 0);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => onTyping(false), 1600);
  };

  const partnerSubline = (() => {
    if (mode === 'interest') {
      const parts: string[] = [];
      if (partner?.university) parts.push(partner.university);
      if (sharedInterest) parts.push(`Shared: ${sharedInterest}`);
      return parts.join(' · ') || 'Same university match';
    }
    const parts: string[] = [];
    if (partner?.showUniversity && partner.university) {
      parts.push(partner.university);
    }
    if (partner?.showInterests && sharedInterest) {
      parts.push(`Shared: ${sharedInterest}`);
    }
    return parts.length > 0 ? parts.join(' · ') : 'Anonymous student';
  })();

  return (
    <div className="space-y-5">
      {/* Header + Live Presence Counters */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white tracking-tight">
            {title}
          </h1>
          <p className="text-sm text-[#a8b2ca] mt-1">{subtitle}</p>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#c6d0e8] shrink-0">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] border border-white/10 tabular-nums">
            {wsConnected ? (
              <>
                <Users className="w-3.5 h-3.5 text-[#6ee7c2]" />
                <span className="font-bold text-white">{presence.onlineCount}</span>
                <span className="text-[#a8b2ca]">online</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-[#ff8eb2]" />
                <span className="font-bold text-[#ff9fbd]">Offline</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] border border-white/10 tabular-nums">
            <Clock className="w-3.5 h-3.5 text-[#b7a7ff]" />
            <span className="font-bold text-white">{wsConnected ? presence.waitingCount : 0}</span>
            <span className="text-[#a8b2ca]">waiting</span>
          </div>
        </div>
      </div>

      {!wsConnected && (
        <div className="ct-pop-in px-4 py-2.5 rounded-2xl bg-[#ff8eb2]/12 border border-[#ff8eb2]/35 text-xs text-[#ffc4d6] flex items-center gap-2">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>You are offline — waiting for internet connection…</span>
        </div>
      )}

      {actionError && (
        <div className="ct-pop-in px-4 py-2.5 rounded-2xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-xs text-[#ffc4d6] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {otherModeNotice && (
        <div className="ct-pop-in px-4 py-3 rounded-2xl bg-[#9278ff]/12 border border-[#9278ff]/35 text-xs text-[#e3dcff] flex flex-wrap items-center justify-between gap-2">
          <span>{otherModeNotice}</span>
          {onJumpToOtherMode && (
            <button
              onClick={onJumpToOtherMode}
              className="px-3 py-1.5 rounded-lg bg-[#9278ff]/25 border border-[#9278ff]/45 text-white font-bold hover:bg-[#9278ff]/40 transition-colors cursor-pointer"
            >
              Return to active chat
            </button>
          )}
        </div>
      )}

      {headerControls && (
        <div className="ct-card rounded-2xl p-4 sm:p-5">{headerControls}</div>
      )}

      {/* Main Chat / Match Stage */}
      <div className="relative ct-card rounded-3xl overflow-hidden min-h-[500px] flex flex-col">
        {/* Animated Match Celebration Pop-Up */}
        {matchPop && (
          <div role="status" aria-live="polite" className="ct-popup-fade pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-2xl ct-glass-panel shadow-2xl border border-[#6ee7c2]/50 flex items-center gap-2 text-xs font-extrabold text-[#9ef3d5] whitespace-nowrap max-w-[calc(100%-2rem)]">
            <Sparkles className="w-4 h-4 text-[#ffd27a]" />
            <span>Matched with {matchPop}! Say hi or start a game.</span>
          </div>
        )}

        {/* Idle state */}
        {!isSearching && !partner && (
          <div className={`ct-stage-swap flex-1 flex flex-col items-center justify-center p-8 sm:p-12 text-center ${vibe.stageClass}`}>
            <div className="relative mb-6">
              <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-[#9278ff]/30 to-[#54b8ff]/25 border border-white/15 flex items-center justify-center text-[#d5caff] shadow-lg">
                <Sparkles className="w-7 h-7" />
              </div>
            </div>
            <h2 className="font-display font-extrabold text-xl sm:text-2xl text-white mb-2">
              Ready to meet someone new?
            </h2>
            <p className="text-sm text-[#a8b2ca] max-w-md leading-relaxed mb-2">
              {mode === 'global'
                ? 'Start an anonymous 1-on-1 chat with a verified student across Bangladesh. Play Tic-Tac-Toe, RPS Duel, or write your own Truth, Dare & Trivia live!'
                : 'Matches you strictly with students from your own university who share your chosen interest.'}
            </p>
            <p className="text-xs text-[#9ef3d5] mb-6 tabular-nums">
              {modeWaiting > 0
                ? `${modeWaiting} student${modeWaiting === 1 ? '' : 's'} currently waiting in this queue`
                : 'Start searching — you will stay spinning until another matching student joins.'}
            </p>
            {endedNotice && (
              <div className="ct-pop-in mb-5 px-4 py-2 rounded-xl bg-white/[0.06] border border-white/12 text-xs text-[#c6d0e8]">
                {endedNotice}
              </div>
            )}
            <button
              onClick={onStartSearch}
              disabled={!wsConnected}
              className="ct-btn-primary inline-flex items-center gap-2 px-7 py-3.5 rounded-2xl text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {wsConnected ? <Sparkles className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
              <span>{wsConnected ? 'Find a stranger' : 'Offline — reconnect first'}</span>
            </button>
          </div>
        )}

        {/* Waiting / Spinning state with radar pulse rings */}
        {isSearching && !partner && (
          <div className={`ct-stage-swap flex-1 flex flex-col items-center justify-center p-8 sm:p-12 text-center ${vibe.stageClass}`}>
            <div className="relative flex items-center justify-center mb-6">
              <span aria-hidden="true" className="ct-pulse-ring absolute w-24 h-24 rounded-full border border-[#9278ff]/45" />
              <div className="relative w-16 h-16 rounded-full bg-[#9278ff]/22 border border-[#9278ff]/50 flex items-center justify-center">
                <Loader2 className="w-8 h-8 text-[#c8baff] animate-spin" />
              </div>
            </div>
            <h2 className="font-display font-extrabold text-xl text-white mb-2">
              Searching for a match…
            </h2>
            <p className="text-sm text-[#a8b2ca] max-w-sm mb-3 leading-relaxed">
              {mode === 'interest'
                ? 'Waiting for another student from your university with matching interests. This keeps searching automatically until a pair is available.'
                : 'Waiting for another verified student to join Stranger Chat. This keeps searching automatically until paired.'}
            </p>
            <div className="text-xs text-[#b7a7ff] tabular-nums mb-6">
              {presence.waitingCount} waiting · {presence.onlineCount} online right now
            </div>
            <button
              onClick={onCancelSearch}
              className="px-5 py-2.5 rounded-xl text-xs font-bold text-[#e6eaff] bg-white/[0.06] border border-white/15 hover:bg-white/12 transition-colors cursor-pointer"
            >
              Stop searching
            </button>
          </div>
        )}

        {/* Active Matched Conversation */}
        {partner && (
          <div className="ct-stage-swap flex-1 flex flex-col min-h-0">
            <div className="px-4 sm:px-5 py-3.5 bg-white/[0.045] border-b border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#b39bff] to-[#58bde3] flex items-center justify-center text-[#090f1f] font-extrabold text-sm shrink-0 shadow-md">
                  {partner.nickname.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">{partner.nickname}</div>
                  <div className="text-[11px] text-[#a8b2ca] truncate">{partnerSubline}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {alreadyFriend ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#9ef3d5] bg-[#6ee7c2]/15 border border-[#6ee7c2]/30">
                    <Check className="w-3.5 h-3.5" />
                    <span>Friends</span>
                  </span>
                ) : friendRequestSent ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#c8baff] bg-[#9278ff]/15 border border-[#9278ff]/30">
                    Sent
                  </span>
                ) : (
                  <button
                    onClick={onAddFriend}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-white bg-[#9278ff]/25 border border-[#9278ff]/40 hover:bg-[#9278ff]/40 transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Friend</span>
                  </button>
                )}

                <button
                  onClick={onBlockPartner}
                  title="Block this user"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#ff8eb2] bg-[#ff8eb2]/10 border border-[#ff8eb2]/25 hover:bg-[#ff8eb2]/20 transition-colors cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Block</span>
                </button>

                <button
                  onClick={onStartSearch}
                  title="Skip and find a new stranger"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-white/[0.1] border border-white/18 hover:bg-white/[0.18] transition-colors cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>Skip</span>
                </button>

                <button
                  onClick={onLeaveChat}
                  title="End chat"
                  className="p-1.5 rounded-lg text-[#a8b2ca] bg-white/[0.05] border border-white/10 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {((mode === 'interest' && partner.interests.length > 0) ||
              (mode === 'global' && partner.showInterests && partner.interests.length > 0)) && (
              <div className="px-5 py-2.5 bg-white/[0.02] border-b border-white/10 flex flex-wrap items-center gap-1.5 text-[11px] shrink-0">
                <span className="text-[#a8b2ca] mr-1">Interests:</span>
                {partner.interests.slice(0, 8).map((tag) => (
                  <span key={tag} className="px-2.5 py-0.5 rounded-full bg-[#9278ff]/15 text-[#d5caff] border border-[#9278ff]/25">
                    {tag}
                  </span>
                ))}
              </div>
            )}

            {/* Messages Area with Dynamic Vibe Theme & Floating Reactions */}
            <div className={`relative flex-1 overflow-y-auto ct-scroll p-4 sm:p-5 space-y-3 min-h-[260px] max-h-[420px] transition-colors duration-300 ${vibe.stageClass}`}>
              <FloatingReactionsOverlay bursts={bursts} />
              <div className="text-center text-[11px] text-[#a0adc8] py-1.5">
                Connected anonymously with <b className="text-white">{partner.nickname}</b> · Try <b>Games &amp; Fun</b> below!
              </div>

              {visibleMessages.map((m) => {
                const mine = m.senderUid === myUid;
                const activity = parsed.byMessageId.get(m.id);
                if (activity) {
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <ChatActivityMessageCard
                        activity={activity}
                        myUid={myUid}
                        partnerUid={partner.uid}
                        senderLabel={mine ? 'You' : partner.nickname}
                        parsed={parsed}
                        onSendActivity={onSendMessage}
                        disabled={!wsConnected}
                      />
                    </div>
                  );
                }
                return (
                  <div key={m.id} className={`ct-msg-in flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed break-words shadow-sm ${
                        mine ? `${vibe.myBubble} rounded-br-sm` : `${vibe.otherBubble} rounded-bl-sm`
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                );
              })}

              {partnerTyping && (
                <div className="ct-pop-in flex items-center gap-2 pl-1 pt-1">
                  <div className="inline-flex items-center gap-1 px-3 py-2 rounded-2xl rounded-bl-sm bg-[#223052]/90">
                    <span className="ct-typing-dot w-1.5 h-1.5 rounded-full bg-[#b7a7ff]" />
                    <span className="ct-typing-dot w-1.5 h-1.5 rounded-full bg-[#b7a7ff]" style={{ animationDelay: '0.16s' }} />
                    <span className="ct-typing-dot w-1.5 h-1.5 rounded-full bg-[#b7a7ff]" style={{ animationDelay: '0.32s' }} />
                  </div>
                  <span className="text-[11px] text-[#a8b2ca]">{partner.nickname} is typing</span>
                </div>
              )}
              <div ref={endRef} />
            </div>

            {/* Slang Warning Strip */}
            {(localBlockMsg || slangWarning) && (
              <div className="ct-pop-in px-4 py-2 bg-[#ff8eb2]/12 border-t border-[#ff8eb2]/30 flex items-center gap-2 text-xs text-[#ffc4d6] shrink-0">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{localBlockMsg || slangWarning}</span>
              </div>
            )}

            {/* Fun Games, Custom Prompts, Reactions & Vibe Toolbar */}
            <ChatFunToolbar
              myUid={myUid}
              partnerUid={partner.uid}
              vibeId={vibeId}
              onChangeVibe={handleChangeVibe}
              onSendActivity={onSendMessage}
              onTriggerLocalBurst={triggerBurst}
              allowGames
              allowPolls={false}
              disabled={!wsConnected}
            />

            {/* Composer */}
            <form onSubmit={handleSubmit} className="p-3 sm:p-3.5 border-t border-white/10 flex items-center gap-2.5 bg-[#0d152a] shrink-0">
              <input
                type="text"
                value={draft}
                onChange={(e) => handleChange(e.target.value)}
                maxLength={800}
                placeholder="Write a message…"
                className="flex-1 min-w-0 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/12 text-base sm:text-sm text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff] transition-colors"
              />
              <button
                type="submit"
                disabled={!wsConnected || !draft.trim() || draftCheck.blocked}
                className="ct-btn-primary px-4 py-2.5 rounded-xl text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};

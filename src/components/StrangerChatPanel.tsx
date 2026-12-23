import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Check,
  Clock,
  Flag,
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
import type { LivePresence, StrangerMessage, StrangerPartner } from '../types';

const REPORT_REASONS = [
  'Harassment',
  'Inappropriate behavior',
  'Spam',
  'Fake student',
  'Other',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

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
  onReportPartner: (reason: ReportReason, details: string, alsoBlock: boolean) => Promise<void>;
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
  onReportPartner,
}) => {
  const [draft, setDraft] = useState('');
  const [localBlockMsg, setLocalBlockMsg] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>('Harassment');
  const [reportDetails, setReportDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [reporting, setReporting] = useState(false);
  const [reportSuccess, setReportSuccess] = useState(false);
  const [reportError, setReportError] = useState('');

  const endRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<number | null>(null);
  const reportCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, partnerTyping]);

  useEffect(() => {
    setReportOpen(false);
    setReportSuccess(false);
    setReportError('');
  }, [partner?.uid]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      if (reportCloseTimerRef.current) window.clearTimeout(reportCloseTimerRef.current);
    };
  }, []);

  const draftCheck = checkSlang(draft);
  const modeWaiting = mode === 'global' ? presence.globalWaiting : presence.interestWaiting;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const check = checkSlang(text);
    if (check.blocked) {
      setLocalBlockMsg(check.reason || 'This message contains restricted language.');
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

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setReportError('');
    setReporting(true);
    const shouldBlock = alsoBlock;
    try {
      // Save report first without immediately unmounting the partner/modal
      await onReportPartner(reportReason, reportDetails.trim().slice(0, 400), false);
      setReportSuccess(true);
      setReportDetails('');
      if (reportCloseTimerRef.current) window.clearTimeout(reportCloseTimerRef.current);
      reportCloseTimerRef.current = window.setTimeout(() => {
        setReportOpen(false);
        setReportSuccess(false);
        if (shouldBlock) {
          onBlockPartner();
        }
      }, 950);
    } catch {
      setReportError('Could not submit report right now. Please try again.');
    } finally {
      setReporting(false);
    }
  };

  const partnerSubline = (() => {
    if (mode === 'interest') {
      const parts: string[] = [];
      if (partner?.university) parts.push(partner.university);
      if (sharedInterest) parts.push(`Shared: ${sharedInterest}`);
      return parts.join(' · ') || 'Same university match';
    }
    // Global Chat: strictly respect privacy flags!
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
    <div className="space-y-5 ct-enter">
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
        <div className="px-4 py-2.5 rounded-2xl bg-[#ff8eb2]/12 border border-[#ff8eb2]/35 text-xs text-[#ffc4d6] flex items-center gap-2">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>You are offline — waiting for internet connection…</span>
        </div>
      )}

      {actionError && (
        <div className="px-4 py-2.5 rounded-2xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-xs text-[#ffc4d6] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {otherModeNotice && (
        <div className="px-4 py-3 rounded-2xl bg-[#9278ff]/12 border border-[#9278ff]/35 text-xs text-[#e3dcff] flex flex-wrap items-center justify-between gap-2">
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
      <div className="ct-card rounded-3xl overflow-hidden min-h-[470px] flex flex-col">
        {/* Idle state */}
        {!isSearching && !partner && (
          <div className="flex-1 flex flex-col items-center justify-center p-8 sm:p-12 text-center">
            <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-[#9278ff]/30 to-[#54b8ff]/25 border border-white/15 flex items-center justify-center text-[#d5caff] mb-5">
              <Sparkles className="w-7 h-7" />
            </div>
            <h2 className="font-display font-extrabold text-xl sm:text-2xl text-white mb-2">
              Ready to meet someone new?
            </h2>
            <p className="text-sm text-[#a8b2ca] max-w-md leading-relaxed mb-2">
              {mode === 'global'
                ? 'Start an anonymous 1-on-1 chat with a verified student across Bangladesh. Only your nickname shows unless you enable university or interests in Profile.'
                : 'Matches you strictly with students from your own university who share your chosen interest.'}
            </p>
            <p className="text-xs text-[#9ef3d5] mb-6 tabular-nums">
              {modeWaiting > 0
                ? `${modeWaiting} student${modeWaiting === 1 ? '' : 's'} currently waiting in this queue`
                : 'Start searching — you will stay spinning until another matching student joins.'}
            </p>
            {endedNotice && (
              <div className="mb-5 px-4 py-2 rounded-xl bg-white/[0.06] border border-white/12 text-xs text-[#c6d0e8]">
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

        {/* Waiting / Spinning state — keeps spinning until paired! */}
        {isSearching && !partner && (
          <div className="flex-1 flex flex-col items-center justify-center p-8 sm:p-12 text-center">
            <div className="w-16 h-16 rounded-full bg-[#9278ff]/20 border border-[#9278ff]/40 flex items-center justify-center mb-5">
              <Loader2 className="w-8 h-8 text-[#c8baff] animate-spin" />
            </div>
            <h2 className="font-display font-extrabold text-xl text-white mb-2">
              Searching for a match…
            </h2>
            <p className="text-sm text-[#a8b2ca] max-w-sm mb-3 leading-relaxed">
              {mode === 'interest'
                ? 'Waiting for another student from your university with matching interests. This keeps searching automatically until a pair is available.'
                : 'Waiting for another verified student to join Global Chat. This keeps searching automatically until paired.'}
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
          <>
            <div className="px-4 sm:px-5 py-3.5 bg-white/[0.04] border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#b39bff] to-[#58bde3] flex items-center justify-center text-[#090f1f] font-extrabold text-sm shrink-0">
                  {partner.nickname.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">{partner.nickname}</div>
                  <div className="text-[11px] text-[#a8b2ca] truncate">{partnerSubline}</div>
                </div>
              </div>

              {/* Action buttons: Add Friend, Report, Block, Skip */}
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
                  onClick={() => setReportOpen(true)}
                  title="Report this user"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#ffd27a] bg-[#ffd27a]/10 border border-[#ffd27a]/25 hover:bg-[#ffd27a]/20 transition-colors cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Report</span>
                </button>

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

            {/* Optional shared interests chips when visible */}
            {((mode === 'interest' && partner.interests.length > 0) ||
              (mode === 'global' && partner.showInterests && partner.interests.length > 0)) && (
              <div className="px-5 py-2.5 bg-white/[0.02] border-b border-white/10 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-[#a8b2ca] mr-1">Interests:</span>
                {partner.interests.slice(0, 6).map((tag) => (
                  <span key={tag} className="px-2.5 py-0.5 rounded-full bg-[#9278ff]/15 text-[#d5caff] border border-[#9278ff]/25">
                    {tag}
                  </span>
                ))}
              </div>
            )}

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto ct-scroll p-5 space-y-2.5 bg-[#020711]/30 max-h-[380px]">
              <div className="text-center text-[11px] text-[#8e9bb7] py-2">
                Connected anonymously with <b className="text-[#d5caff]">{partner.nickname}</b>. Skip anytime to find someone new.
              </div>
              {messages.map((m) => {
                const mine = m.senderUid === myUid;
                return (
                  <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[78%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed break-words ${
                        mine
                          ? 'bg-gradient-to-r from-[#7766d9] to-[#536fce] text-white rounded-br-sm'
                          : 'bg-[#253254] text-[#f3f5ff] rounded-bl-sm'
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                );
              })}
              {partnerTyping && (
                <div className="text-xs text-[#a8b2ca] italic pl-1">
                  {partner.nickname} is typing…
                </div>
              )}
              <div ref={endRef} />
            </div>

            {/* Slang Warning Strip */}
            {(localBlockMsg || slangWarning) && (
              <div className="px-4 py-2 bg-[#ff8eb2]/12 border-t border-[#ff8eb2]/30 flex items-center gap-2 text-xs text-[#ffc4d6]">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{localBlockMsg || slangWarning}</span>
              </div>
            )}

            {/* Composer */}
            <form onSubmit={handleSubmit} className="p-3.5 border-t border-white/10 flex items-center gap-2.5 bg-[#0d152a]">
              <input
                type="text"
                value={draft}
                onChange={(e) => handleChange(e.target.value)}
                maxLength={800}
                placeholder="Write a message…"
                className="flex-1 min-w-0 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/12 text-sm text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff]"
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
          </>
        )}
      </div>

      {/* Report Modal */}
      {reportOpen && partner && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050914]/80 backdrop-blur-md ct-enter"
          onClick={() => !reporting && setReportOpen(false)}
        >
          <form
            onSubmit={submitReport}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl p-6 border border-white/15 bg-[#101930] shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-display font-bold text-lg">
                <Flag className="w-5 h-5 text-[#ffd27a]" />
                <span>Report {partner.nickname}</span>
              </div>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="w-8 h-8 rounded-full bg-white/5 text-white flex items-center justify-center hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {reportSuccess ? (
              <div className="py-6 text-center space-y-2 text-[#9ef3d5]">
                <Check className="w-8 h-8 mx-auto" />
                <div className="font-bold text-sm">Report submitted. Thank you for keeping CampusTalk safe.</div>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-[#c6d0e8]">Reason</label>
                  <select
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value as ReportReason)}
                    className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#9278ff]"
                  >
                    {REPORT_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-[#c6d0e8]">
                    Additional details (optional)
                  </label>
                  <textarea
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    maxLength={400}
                    rows={3}
                    placeholder="Briefly describe what happened…"
                    className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff] resize-none"
                  />
                </div>

                <label className="flex items-center gap-2.5 text-xs text-[#dce3f5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoBlock}
                    onChange={(e) => setAlsoBlock(e.target.checked)}
                    className="accent-[#9278ff] w-4 h-4 rounded"
                  />
                  <span>Also block this user so we never match again</span>
                </label>

                {reportError && (
                  <div className="text-xs text-[#ffc4d6] bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 rounded-xl px-3 py-2">
                    {reportError}
                  </div>
                )}

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={reporting}
                    className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-[#ffd27a] text-[#090f1f] hover:brightness-105 cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    {reporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Submit Report
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportOpen(false)}
                    className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white/5 border border-white/12 text-white hover:bg-white/10 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </div>
  );
};

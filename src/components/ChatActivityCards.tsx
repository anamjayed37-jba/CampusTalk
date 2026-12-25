import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Dices,
  Eye,
  Gamepad2,
  Hand,
  HelpCircle,
  Palette,
  Plus,
  RotateCcw,
  Send,
  SmilePlus,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import {
  CHAT_VIBE_THEMES,
  CT_ACTIVITY_PREFIX,
  QUICK_REACTION_EMOJIS,
  computeTttState,
  decodeActivity,
  encodeActivity,
  makeActivityId,
  rpsEmoji,
  rpsWinner,
  type ChatActivityPayload,
  type ChatVibeId,
  type RpsChoice,
} from '../shared/chatActivities';
import { checkSlang } from '../shared/slangFilter';

export interface GenericChatMessage {
  id: string;
  senderUid: string;
  text: string;
  createdAt?: number;
}

export interface ParsedActivitiesResult {
  byMessageId: Map<string, ChatActivityPayload>;
  hiddenIds: Set<string>;
  tttMoves: Map<string, Array<{ senderUid: string; i: number }>>;
  rpsPicks: Map<string, Map<string, RpsChoice>>;
  pollVotes: Map<string, Map<string, number>>;
  reactions: Array<{ id: string; emoji: string; senderUid: string }>;
}

export function useParsedChatActivities(messages: GenericChatMessage[]): ParsedActivitiesResult {
  return useMemo(() => {
    const byMessageId = new Map<string, ChatActivityPayload>();
    const hiddenIds = new Set<string>();
    const latestSlotId = new Map<string, string>();
    const tttMoves = new Map<string, Array<{ senderUid: string; i: number }>>();
    const rpsPicks = new Map<string, Map<string, RpsChoice>>();
    const pollVotes = new Map<string, Map<string, number>>();
    const reactions: Array<{ id: string; emoji: string; senderUid: string }> = [];

    for (const m of messages) {
      if (!m.text?.startsWith(CT_ACTIVITY_PREFIX)) continue;
      const act = decodeActivity(m.text);
      if (!act) {
        // Hide deprecated or unrecognized activity packets (e.g. removed icebreakers)
        hiddenIds.add(m.id);
        continue;
      }
      byMessageId.set(m.id, act);

      if (act.t === 'ttt_m') {
        hiddenIds.add(m.id);
        const list = tttMoves.get(act.id) || [];
        list.push({ senderUid: m.senderUid, i: act.i });
        tttMoves.set(act.id, list);
      } else if (act.t === 'rps_p') {
        hiddenIds.add(m.id);
        const map = rpsPicks.get(act.id) || new Map<string, RpsChoice>();
        if (!map.has(m.senderUid)) {
          map.set(m.senderUid, act.c);
        }
        rpsPicks.set(act.id, map);
      } else if (act.t === 'poll_v') {
        hiddenIds.add(m.id);
        const map = pollVotes.get(act.id) || new Map<string, number>();
        map.set(m.senderUid, act.pick);
        pollVotes.set(act.id, map);
      } else if (act.t === 'react') {
        hiddenIds.add(m.id);
        reactions.push({ id: m.id, emoji: act.e, senderUid: m.senderUid });
      } else {
        // Keep only the latest visible card for each game/prompt slot so retrying replaces the old card
        const slotKey =
          act.t === 'ttt'
            ? 'ttt'
            : act.t === 'rps'
              ? 'rps'
              : act.t === 'tod'
                ? `tod:${act.kind}`
                : `poll:${m.senderUid}`;
        const previousId = latestSlotId.get(slotKey);
        if (previousId) {
          hiddenIds.add(previousId);
        }
        latestSlotId.set(slotKey, m.id);
      }
    }

    return { byMessageId, hiddenIds, tttMoves, rpsPicks, pollVotes, reactions };
  }, [messages]);
}

export interface BurstItem {
  key: number;
  emoji: string;
  leftPct: number;
  driftPx: number;
}

export const FloatingReactionsOverlay: React.FC<{ bursts: BurstItem[] }> = ({ bursts }) => {
  if (bursts.length === 0) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden z-20"
    >
      {bursts.map((b) => (
        <span
          key={b.key}
          className="ct-reaction-rise absolute bottom-8 text-2xl sm:text-3xl select-none"
          style={
            {
              left: `${b.leftPct}%`,
              '--ct-drift': `${b.driftPx}px`,
            } as React.CSSProperties
          }
        >
          {b.emoji}
        </span>
      ))}
    </div>
  );
};

interface ActivityCardProps {
  activity: ChatActivityPayload;
  myUid: string;
  partnerUid?: string;
  senderLabel?: string;
  parsed: ParsedActivitiesResult;
  onSendActivity: (encoded: string) => void;
  disabled?: boolean;
}

const POLL_BAR_COLORS = [
  'from-[#7c66f5]/42 to-[#54b8ff]/28',
  'from-[#ff7aa8]/36 to-[#9278ff]/28',
  'from-[#10b981]/36 to-[#38bdf8]/26',
  'from-[#f59e0b]/36 to-[#ec4899]/26',
  'from-[#06b6d4]/36 to-[#6366f1]/28',
];

export const ChatActivityMessageCard: React.FC<ActivityCardProps> = ({
  activity,
  myUid,
  partnerUid,
  senderLabel,
  parsed,
  onSendActivity,
  disabled,
}) => {
  const [revealAnswer, setRevealAnswer] = useState(false);

  if (activity.t === 'tod') {
    const meta =
      activity.kind === 'truth'
        ? {
            label: 'Truth',
            color: 'text-[#7dd3fc]',
            border: 'border-[#38bdf8]/35',
            bg: 'from-[#102944]/95 to-[#1b1f42]/95',
          }
        : activity.kind === 'dare'
          ? {
              label: 'Dare',
              color: 'text-[#ff9fbd]',
              border: 'border-[#ff8eb2]/35',
              bg: 'from-[#361630]/95 to-[#1c1a3e]/95',
            }
          : {
              label: 'Trivia',
              color: 'text-[#ffd27a]',
              border: 'border-[#ffd27a]/35',
              bg: 'from-[#332414]/95 to-[#192040]/95',
            };

    return (
      <div
        className={`ct-pop-in w-full max-w-[300px] sm:max-w-[340px] rounded-2xl border ${meta.border} bg-gradient-to-br ${meta.bg} p-4 shadow-xl space-y-2.5`}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider ${meta.color}`}
          >
            {activity.kind === 'trivia' ? (
              <HelpCircle className="w-3.5 h-3.5" />
            ) : (
              <Dices className="w-3.5 h-3.5" />
            )}
            <span>{meta.label}</span>
          </span>
          {senderLabel && (
            <span className="text-[10.5px] text-[#a8b2ca] truncate max-w-[140px]">
              by {senderLabel}
            </span>
          )}
        </div>
        <p className="text-sm sm:text-[15px] font-semibold text-white leading-relaxed">
          {activity.q}
        </p>
        {activity.kind === 'trivia' && activity.a && (
          <div className="pt-1">
            {revealAnswer ? (
              <div className="px-3 py-2 rounded-xl bg-[#6ee7c2]/15 border border-[#6ee7c2]/30 text-xs font-bold text-[#9ef3d5]">
                Answer: {activity.a}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setRevealAnswer(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-[#ffd27a] bg-[#ffd27a]/12 border border-[#ffd27a]/30 hover:bg-[#ffd27a]/22 transition-colors cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Reveal answer</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (activity.t === 'poll') {
    const votes = parsed.pollVotes.get(activity.id) || new Map<string, number>();
    const counts = activity.o.map(() => 0);
    let total = 0;
    votes.forEach((v) => {
      if (v >= 0 && v < counts.length) {
        counts[v] += 1;
        total += 1;
      }
    });
    const myVote = votes.get(myUid);

    return (
      <div className="ct-pop-in w-full max-w-[300px] sm:max-w-[355px] rounded-2xl border border-[#54b8ff]/35 bg-gradient-to-br from-[#122444]/95 to-[#1a1c3f]/95 p-4 shadow-xl space-y-3">
        <div className="flex items-center justify-between text-[11px] font-bold text-[#9ad9ff]">
          <span className="inline-flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Forum Poll</span>
          </span>
          <span className="tabular-nums text-[#a8b2ca]">
            {total} vote{total === 1 ? '' : 's'}
          </span>
        </div>
        <div className="text-sm sm:text-[15px] font-bold text-white leading-snug">
          {activity.q}
        </div>
        <div className="space-y-2">
          {activity.o.map((label, idx) => {
            const count = counts[idx];
            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
            const picked = myVote === idx;
            const barClass = POLL_BAR_COLORS[idx % POLL_BAR_COLORS.length];
            return (
              <button
                key={`${activity.id}-${idx}`}
                type="button"
                disabled={disabled}
                onClick={() =>
                  onSendActivity(encodeActivity({ t: 'poll_v', id: activity.id, pick: idx }))
                }
                className={`relative w-full text-left overflow-hidden rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition-all cursor-pointer disabled:opacity-50 ${
                  picked
                    ? 'border-[#6ee7c2]/70 bg-[#6ee7c2]/10 text-white'
                    : 'border-white/14 bg-white/[0.04] text-[#e2e8f6] hover:border-[#9278ff]/60 hover:bg-white/[0.08]'
                }`}
              >
                {total > 0 && (
                  <span
                    aria-hidden="true"
                    className={`absolute inset-0 origin-left transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] bg-gradient-to-r ${barClass}`}
                    style={{ transform: `scaleX(${pct / 100})` }}
                  />
                )}
                <span className="relative flex items-center justify-between gap-2">
                  <span className="truncate">{label}</span>
                  {total > 0 && (
                    <span className="tabular-nums text-[11px] font-extrabold text-white shrink-0">
                      {pct}%
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        {senderLabel && (
          <div className="text-[10.5px] text-[#9eb0d4]">Asked by {senderLabel}</div>
        )}
      </div>
    );
  }

  if (activity.t === 'ttt') {
    const moves = parsed.tttMoves.get(activity.id) || [];
    const state = computeTttState(activity.xUid, activity.oUid || partnerUid, moves);
    const amX = myUid === state.xUid;
    const amO = state.oUid ? myUid === state.oUid : !amX;
    const mySymbol: 'X' | 'O' | null = amX ? 'X' : amO ? 'O' : null;
    const isMyTurn = !state.winner && mySymbol !== null && state.turn === mySymbol;

    const statusText = state.winner
      ? state.winner === 'draw'
        ? 'It’s a draw!'
        : mySymbol === state.winner
          ? 'You won!'
          : 'Partner won!'
      : isMyTurn
        ? `Your turn (${mySymbol})`
        : state.turn === 'X'
          ? 'Waiting for X…'
          : 'Waiting for O…';

    return (
      <div className="ct-pop-in w-full max-w-[270px] rounded-2xl border border-[#9278ff]/40 bg-gradient-to-br from-[#191d42]/95 to-[#101c36]/95 p-4 shadow-xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#c8baff]">
            <Gamepad2 className="w-3.5 h-3.5" />
            <span>Tic-Tac-Toe</span>
          </span>
          <span
            className={`text-[11px] font-bold ${
              state.winner && state.winner !== 'draw' && mySymbol === state.winner
                ? 'text-[#6ee7c2]'
                : isMyTurn
                  ? 'text-[#ffd27a]'
                  : 'text-[#a8b2ca]'
            }`}
          >
            {statusText}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {state.board.map((cell, idx) => {
            const isWin = state.winLine?.includes(idx) ?? false;
            const canClick = !disabled && isMyTurn && cell === null;
            return (
              <button
                key={idx}
                type="button"
                disabled={!canClick}
                onClick={() => onSendActivity(encodeActivity({ t: 'ttt_m', id: activity.id, i: idx }))}
                className={`h-16 rounded-xl border font-display font-extrabold text-2xl flex items-center justify-center transition-all ${
                  isWin
                    ? 'bg-[#6ee7c2]/22 border-[#6ee7c2] text-[#9ef3d5] scale-[1.04] shadow-[0_0_16px_rgba(110,231,194,0.35)]'
                    : cell === 'X'
                      ? 'bg-[#9278ff]/18 border-[#9278ff]/45 text-[#d4c8ff]'
                      : cell === 'O'
                        ? 'bg-[#54b8ff]/18 border-[#54b8ff]/45 text-[#9ad9ff]'
                        : canClick
                          ? 'bg-white/[0.05] border-white/14 hover:bg-white/[0.12] hover:border-[#9278ff]/60 cursor-pointer active:scale-95'
                          : 'bg-white/[0.03] border-white/10 opacity-70 cursor-default'
                }`}
              >
                {cell ? <span className="ct-pop-in">{cell}</span> : ''}
              </button>
            );
          })}
        </div>

        {state.winner && (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onSendActivity(
                encodeActivity({
                  t: 'ttt',
                  id: makeActivityId(),
                  xUid: myUid,
                  ...(partnerUid ? { oUid: partnerUid } : {}),
                })
              )
            }
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold text-white bg-white/[0.08] border border-white/15 hover:bg-white/[0.14] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Play again</span>
          </button>
        )}
      </div>
    );
  }

  if (activity.t === 'rps') {
    const picks = parsed.rpsPicks.get(activity.id) || new Map<string, RpsChoice>();
    const myPick = picks.get(myUid);
    const opponentEntry = Array.from(picks.entries()).find(([uid]) => uid !== myUid);
    const oppPick = opponentEntry?.[1];
    const revealed = Boolean(myPick && oppPick);
    const outcome = revealed && myPick && oppPick ? rpsWinner(myPick, oppPick) : null;

    return (
      <div className="ct-pop-in w-full max-w-[290px] rounded-2xl border border-[#ff8eb2]/35 bg-gradient-to-br from-[#2d1a3d]/95 to-[#15203f]/95 p-4 shadow-xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#ff9fbd]">
            <Hand className="w-3.5 h-3.5" />
            <span>Rock · Paper · Scissors</span>
          </span>
          {revealed && (
            <span
              className={`text-[11px] font-extrabold inline-flex items-center gap-1 ${
                outcome === 'a'
                  ? 'text-[#6ee7c2]'
                  : outcome === 'b'
                    ? 'text-[#ff9fbd]'
                    : 'text-[#ffd27a]'
              }`}
            >
              {outcome === 'a' && <Trophy className="w-3 h-3" />}
              {outcome === 'a' ? 'You win!' : outcome === 'b' ? 'You lost!' : 'Draw!'}
            </span>
          )}
        </div>

        {revealed && myPick && oppPick ? (
          <div className="space-y-3">
            <div className="grid grid-cols-3 items-center text-center py-2 rounded-xl bg-white/[0.04] border border-white/10">
              <div>
                <div className="text-3xl ct-pop-in">{rpsEmoji(myPick)}</div>
                <div className="text-[11px] text-[#a8b2ca] mt-1 font-semibold">You</div>
              </div>
              <div className="text-xs font-extrabold text-[#ffd27a]">VS</div>
              <div>
                <div className="text-3xl ct-pop-in">{rpsEmoji(oppPick)}</div>
                <div className="text-[11px] text-[#a8b2ca] mt-1 font-semibold">Rival</div>
              </div>
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSendActivity(encodeActivity({ t: 'rps', id: makeActivityId() }))}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold text-white bg-white/[0.08] border border-white/15 hover:bg-white/[0.14] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Rematch</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs text-[#c6d0e8]">
              {myPick
                ? `Locked in ${rpsEmoji(myPick)} — waiting for opponent to pick…`
                : oppPick
                  ? 'Opponent already picked! Choose yours to reveal:'
                  : 'Pick secretly — both reveal at the same time!'}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(['rock', 'paper', 'scissors'] as RpsChoice[]).map((choice) => {
                const chosen = myPick === choice;
                return (
                  <button
                    key={choice}
                    type="button"
                    disabled={disabled || Boolean(myPick)}
                    onClick={() =>
                      onSendActivity(encodeActivity({ t: 'rps_p', id: activity.id, c: choice }))
                    }
                    className={`py-3 rounded-xl border flex flex-col items-center gap-1 transition-all ${
                      chosen
                        ? 'bg-[#6ee7c2]/20 border-[#6ee7c2] scale-105'
                        : myPick
                          ? 'bg-white/[0.03] border-white/10 opacity-45 cursor-default'
                          : 'bg-white/[0.06] border-white/14 hover:bg-white/[0.14] hover:border-[#ff8eb2]/60 hover:-translate-y-0.5 cursor-pointer active:scale-95'
                    }`}
                  >
                    <span className="text-2xl">{rpsEmoji(choice)}</span>
                    <span className="text-[10px] font-bold text-[#dce3f5] capitalize">
                      {choice}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
};

interface ChatFunToolbarProps {
  myUid: string;
  partnerUid?: string;
  vibeId: ChatVibeId;
  onChangeVibe: (next: ChatVibeId) => void;
  onSendActivity: (encoded: string) => void;
  onTriggerLocalBurst?: (emoji: string) => void;
  allowGames?: boolean;
  allowPolls?: boolean;
  disabled?: boolean;
}

type ToolbarMenu = 'play' | 'react' | 'vibe' | 'poll' | 'tod' | 'trivia' | null;

export const ChatFunToolbar: React.FC<ChatFunToolbarProps> = ({
  myUid,
  partnerUid,
  vibeId,
  onChangeVibe,
  onSendActivity,
  onTriggerLocalBurst,
  allowGames = true,
  allowPolls = false,
  disabled = false,
}) => {
  const [openMenu, setOpenMenu] = useState<ToolbarMenu>(null);

  // Forum-only custom poll state (1 question + 2 to 5 user-written options)
  const [pollQ, setPollQ] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [formError, setFormError] = useState('');

  // Custom Truth / Dare state
  const [todKind, setTodKind] = useState<'truth' | 'dare'>('truth');
  const [todText, setTodText] = useState('');

  // Custom Trivia Quiz state
  const [triviaQ, setTriviaQ] = useState('');
  const [triviaA, setTriviaA] = useState('');

  const toolbarRef = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpenMenu(null);
    setFormError('');
  };

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setFormError('');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setFormError('');
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const sendPoll = (e: React.FormEvent) => {
    e.preventDefault();
    const q = pollQ.trim().slice(0, 120);
    const opts = pollOptions.map((o) => o.trim().slice(0, 45)).filter(Boolean);
    if (!q || opts.length < 2) {
      setFormError('Write a question and at least 2 answer options.');
      return;
    }
    const check = checkSlang(`${q} ${opts.join(' ')}`);
    if (check.blocked) {
      setFormError(check.reason || 'Restricted language is not allowed in polls.');
      return;
    }
    onSendActivity(encodeActivity({ t: 'poll', id: makeActivityId(), q, o: opts.slice(0, 5) }));
    setPollQ('');
    setPollOptions(['', '']);
    close();
  };

  const sendTod = (e: React.FormEvent) => {
    e.preventDefault();
    const q = todText.trim().slice(0, 200);
    if (!q) {
      setFormError(`Write your own ${todKind} first.`);
      return;
    }
    const check = checkSlang(q);
    if (check.blocked) {
      setFormError(check.reason || 'Restricted language is not allowed.');
      return;
    }
    onSendActivity(encodeActivity({ t: 'tod', kind: todKind, q }));
    setTodText('');
    close();
  };

  const sendTrivia = (e: React.FormEvent) => {
    e.preventDefault();
    const q = triviaQ.trim().slice(0, 180);
    const a = triviaA.trim().slice(0, 100);
    if (!q || !a) {
      setFormError('Write both your trivia question and the answer.');
      return;
    }
    const check = checkSlang(`${q} ${a}`);
    if (check.blocked) {
      setFormError(check.reason || 'Restricted language is not allowed.');
      return;
    }
    onSendActivity(encodeActivity({ t: 'tod', kind: 'trivia', q, a }));
    setTriviaQ('');
    setTriviaA('');
    close();
  };

  const filledOptionCount = pollOptions.filter((o) => o.trim().length > 0).length;

  return (
    <div
      ref={toolbarRef}
      data-no-swipe
      className="relative px-3 sm:px-4 py-2 border-t border-white/10 bg-[#0a1226]/95 flex items-center justify-between gap-2 shrink-0"
    >
      <div className="flex items-center gap-1.5 overflow-x-auto ct-rail">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setFormError('');
            setOpenMenu((m) => (m === 'play' ? null : 'play'));
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 disabled:opacity-40 ${
            openMenu === 'play' || openMenu === 'tod' || openMenu === 'trivia' || openMenu === 'poll'
              ? 'bg-[#9278ff]/30 border-[#b7a7ff]/70 text-white'
              : 'bg-white/[0.05] border-white/12 text-[#d7cbff] hover:bg-white/[0.1]'
          }`}
        >
          <Gamepad2 className="w-3.5 h-3.5" />
          <span>Games &amp; Fun</span>
        </button>

        {allowPolls && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setFormError('');
              setOpenMenu((m) => (m === 'poll' ? null : 'poll'));
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 disabled:opacity-40 ${
              openMenu === 'poll'
                ? 'bg-[#54b8ff]/25 border-[#54b8ff]/65 text-white'
                : 'bg-white/[0.05] border-white/12 text-[#9ad9ff] hover:bg-white/[0.1]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Poll</span>
          </button>
        )}

        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpenMenu((m) => (m === 'react' ? null : 'react'))}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 disabled:opacity-40 ${
            openMenu === 'react'
              ? 'bg-[#ff8eb2]/25 border-[#ff8eb2]/60 text-white'
              : 'bg-white/[0.05] border-white/12 text-[#ffbcd2] hover:bg-white/[0.1]'
          }`}
        >
          <SmilePlus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">React</span>
        </button>

        <button
          type="button"
          onClick={() => setOpenMenu((m) => (m === 'vibe' ? null : 'vibe'))}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 ${
            openMenu === 'vibe'
              ? 'bg-[#6ee7c2]/22 border-[#6ee7c2]/60 text-white'
              : 'bg-white/[0.05] border-white/12 text-[#9ef3d5] hover:bg-white/[0.1]'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Vibe</span>
        </button>
      </div>

      {/* Pop-Up: Games & Activities Menu */}
      {openMenu === 'play' && (
        <div
          role="dialog"
          aria-label="Chat activities menu"
          className="ct-popup-fade ct-glass-panel absolute bottom-[calc(100%+8px)] left-3 right-3 sm:right-auto sm:w-[330px] rounded-2xl p-3.5 shadow-2xl z-30 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-white">Launch an activity</span>
            <button
              type="button"
              onClick={close}
              aria-label="Close menu"
              className="w-7 h-7 rounded-lg bg-white/10 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {allowGames && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onSendActivity(
                      encodeActivity({
                        t: 'ttt',
                        id: makeActivityId(),
                        xUid: myUid,
                        ...(partnerUid ? { oUid: partnerUid } : {}),
                      })
                    );
                    close();
                  }}
                  className="text-left p-2.5 rounded-xl bg-[#9278ff]/16 border border-[#9278ff]/35 hover:bg-[#9278ff]/28 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-bold text-white">Tic-Tac-Toe</div>
                  <div className="text-[11px] text-[#c8baff]">Live 1v1 board</div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSendActivity(encodeActivity({ t: 'rps', id: makeActivityId() }));
                    close();
                  }}
                  className="text-left p-2.5 rounded-xl bg-[#ff8eb2]/14 border border-[#ff8eb2]/30 hover:bg-[#ff8eb2]/25 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-bold text-white">RPS Duel</div>
                  <div className="text-[11px] text-[#ffc4d6]">Secret flip reveal</div>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setFormError('');
                setOpenMenu('tod');
              }}
              className="text-left p-2.5 rounded-xl bg-[#ffd27a]/14 border border-[#ffd27a]/30 hover:bg-[#ffd27a]/24 transition-colors cursor-pointer"
            >
              <div className="text-sm font-bold text-white">Truth / Dare</div>
              <div className="text-[11px] text-[#ffe1a6]">Write your own</div>
            </button>
            <button
              type="button"
              onClick={() => {
                setFormError('');
                setOpenMenu('trivia');
              }}
              className="text-left p-2.5 rounded-xl bg-white/[0.06] border border-white/15 hover:bg-white/[0.12] transition-colors cursor-pointer"
            >
              <div className="text-sm font-bold text-white">Trivia Quiz</div>
              <div className="text-[11px] text-[#c6d0e8]">Custom Q &amp; answer</div>
            </button>
            {allowPolls && (
              <button
                type="button"
                onClick={() => {
                  setFormError('');
                  setOpenMenu('poll');
                }}
                className="col-span-2 text-left p-2.5 rounded-xl bg-[#54b8ff]/14 border border-[#54b8ff]/32 hover:bg-[#54b8ff]/24 transition-colors cursor-pointer flex items-center justify-between gap-2"
              >
                <div>
                  <div className="text-sm font-bold text-white">Create Forum Poll</div>
                  <div className="text-[11px] text-[#9ad9ff]">
                    Your question + up to 5 options
                  </div>
                </div>
                <BarChart3 className="w-4 h-4 text-[#9ad9ff] shrink-0" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Pop-Up: Custom Truth / Dare Composer */}
      {openMenu === 'tod' && (
        <form
          role="dialog"
          aria-label="Send a custom Truth or Dare"
          onSubmit={sendTod}
          className="ct-popup-fade ct-glass-panel absolute bottom-[calc(100%+8px)] left-3 right-3 sm:right-auto sm:w-[340px] rounded-2xl p-3.5 shadow-2xl z-30 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-white">Write a Truth or Dare</span>
            <button
              type="button"
              onClick={close}
              aria-label="Close Truth or Dare composer"
              className="w-7 h-7 rounded-lg bg-white/10 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#070d1d] border border-white/10">
            {(['truth', 'dare'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setTodKind(k);
                  setFormError('');
                }}
                className={`py-1.5 rounded-lg text-xs font-bold capitalize transition-colors cursor-pointer ${
                  todKind === k
                    ? k === 'truth'
                      ? 'bg-[#38bdf8]/25 text-[#9ad9ff] border border-[#38bdf8]/40'
                      : 'bg-[#ff8eb2]/25 text-[#ffc4d6] border border-[#ff8eb2]/40'
                    : 'text-[#9eb0d4] hover:text-white border border-transparent'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
          <textarea
            value={todText}
            onChange={(e) => {
              setTodText(e.target.value);
              if (formError) setFormError('');
            }}
            rows={2}
            maxLength={200}
            placeholder={
              todKind === 'truth'
                ? 'Type your own truth question…'
                : 'Type your own fun dare…'
            }
            className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-3 py-2.5 text-base sm:text-xs text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff] resize-none"
          />
          {formError && <p className="text-[11px] font-semibold text-[#ff9fbd]">{formError}</p>}
          <button
            type="submit"
            disabled={!todText.trim()}
            className="ct-btn-primary w-full py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send {todKind === 'truth' ? 'Truth' : 'Dare'}</span>
          </button>
        </form>
      )}

      {/* Pop-Up: Custom Trivia Quiz Composer */}
      {openMenu === 'trivia' && (
        <form
          role="dialog"
          aria-label="Send a custom Trivia Quiz"
          onSubmit={sendTrivia}
          className="ct-popup-fade ct-glass-panel absolute bottom-[calc(100%+8px)] left-3 right-3 sm:right-auto sm:w-[340px] rounded-2xl p-3.5 shadow-2xl z-30 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-white">Write a Trivia Quiz</span>
            <button
              type="button"
              onClick={close}
              aria-label="Close Trivia composer"
              className="w-7 h-7 rounded-lg bg-white/10 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <textarea
            value={triviaQ}
            onChange={(e) => {
              setTriviaQ(e.target.value);
              if (formError) setFormError('');
            }}
            rows={2}
            maxLength={180}
            placeholder="Ask your own trivia question…"
            className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-3 py-2.5 text-base sm:text-xs text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff] resize-none"
          />
          <input
            type="text"
            value={triviaA}
            onChange={(e) => {
              setTriviaA(e.target.value);
              if (formError) setFormError('');
            }}
            maxLength={100}
            placeholder="Correct answer (hidden until tapped)"
            className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-3 py-2.5 text-base sm:text-xs text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff]"
          />
          {formError && <p className="text-[11px] font-semibold text-[#ff9fbd]">{formError}</p>}
          <button
            type="submit"
            disabled={!triviaQ.trim() || !triviaA.trim()}
            className="ct-btn-primary w-full py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Drop Trivia</span>
          </button>
        </form>
      )}

      {/* Pop-Up: Forum-Only Custom Poll Creator (1 Question + up to 5 Options) */}
      {allowPolls && openMenu === 'poll' && (
        <form
          role="dialog"
          aria-label="Create a forum poll"
          onSubmit={sendPoll}
          className="ct-popup-fade ct-glass-panel absolute bottom-[calc(100%+8px)] left-3 right-3 sm:right-auto sm:w-[350px] max-h-[65dvh] overflow-y-auto ct-scroll rounded-2xl p-3.5 shadow-2xl z-30 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-extrabold text-white">Create Forum Poll</div>
              <div className="text-[10.5px] text-[#9eb0d4]">
                Add 2 to 5 answer options
              </div>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close poll creator"
              className="w-7 h-7 rounded-lg bg-white/10 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={pollQ}
            onChange={(e) => {
              setPollQ(e.target.value);
              if (formError) setFormError('');
            }}
            maxLength={120}
            placeholder="Write your poll question…"
            className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-3 py-2.5 text-base sm:text-xs text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff]"
          />
          <div className="space-y-2">
            {pollOptions.map((val, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={val}
                  onChange={(e) => {
                    const next = [...pollOptions];
                    next[idx] = e.target.value;
                    setPollOptions(next);
                    if (formError) setFormError('');
                  }}
                  maxLength={45}
                  placeholder={`Option ${idx + 1}`}
                  className="flex-1 min-w-0 rounded-xl bg-[#070d1d] border border-white/15 px-3 py-2 text-base sm:text-xs text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff]"
                />
                {pollOptions.length > 2 && (
                  <button
                    type="button"
                    aria-label={`Remove option ${idx + 1}`}
                    onClick={() => {
                      setPollOptions(pollOptions.filter((_, i) => i !== idx));
                      if (formError) setFormError('');
                    }}
                    className="w-9 h-9 rounded-xl bg-white/[0.06] border border-white/10 text-[#a8b2ca] hover:text-[#ff9fbd] hover:border-[#ff8eb2]/40 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {pollOptions.length < 5 && (
            <button
              type="button"
              onClick={() => setPollOptions((prev) => [...prev, ''])}
              className="w-full py-2 rounded-xl text-xs font-bold text-[#9ad9ff] bg-[#54b8ff]/10 border border-dashed border-[#54b8ff]/35 hover:bg-[#54b8ff]/18 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add option ({pollOptions.length}/5)</span>
            </button>
          )}

          {formError && <p className="text-[11px] font-semibold text-[#ff9fbd]">{formError}</p>}

          <button
            type="submit"
            disabled={!pollQ.trim() || filledOptionCount < 2}
            className="ct-btn-primary w-full py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Drop Poll</span>
          </button>
        </form>
      )}

      {/* Pop-Up: Reaction Bursts */}
      {openMenu === 'react' && (
        <div
          role="dialog"
          aria-label="Send emoji reaction burst"
          className="ct-popup-fade ct-glass-panel absolute bottom-[calc(100%+8px)] left-3 max-w-[calc(100%-1.5rem)] overflow-x-auto rounded-2xl p-2 shadow-2xl z-30 flex items-center gap-1"
        >
          {QUICK_REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onTriggerLocalBurst?.(emoji);
                onSendActivity(encodeActivity({ t: 'react', e: emoji }));
                close();
              }}
              className="w-10 h-10 shrink-0 rounded-xl hover:bg-white/15 text-xl flex items-center justify-center transition-transform hover:scale-125 active:scale-95 cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Pop-Up: Chat Vibe Theme Switcher */}
      {openMenu === 'vibe' && (
        <div
          role="dialog"
          aria-label="Choose chat theme"
          className="ct-popup-fade ct-glass-panel absolute bottom-[calc(100%+8px)] left-3 max-w-[calc(100%-1.5rem)] rounded-2xl p-3 shadow-2xl z-30 space-y-2 w-[230px]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-white">Chat vibe</span>
            <button
              type="button"
              onClick={close}
              aria-label="Close theme picker"
              className="w-7 h-7 rounded-lg bg-white/10 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-1">
            {CHAT_VIBE_THEMES.map((t) => {
              const active = t.id === vibeId;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onChangeVibe(t.id);
                    close();
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-white/15 text-white border border-white/25'
                      : 'text-[#c6d0e8] border border-transparent hover:bg-white/[0.08]'
                  }`}
                >
                  <span className={`w-5 h-5 rounded-full bg-gradient-to-br ${t.swatch} shrink-0`} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

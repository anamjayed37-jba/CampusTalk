// Lightweight, schema-free interactive chat activities transmitted safely
// inside existing real-time message text payloads (no extra Firestore collections).

export const CT_ACTIVITY_PREFIX = '__CT_ACT__:';

export type ChatVibeId = 'midnight' | 'aurora' | 'sakura' | 'sunset' | 'ocean';

export interface ChatVibeTheme {
  id: ChatVibeId;
  label: string;
  swatch: string;
  stageClass: string;
  myBubble: string;
  otherBubble: string;
  accent: string;
}

export const CHAT_VIBE_THEMES: ChatVibeTheme[] = [
  {
    id: 'midnight',
    label: 'Midnight',
    swatch: 'from-[#7766d9] to-[#536fce]',
    stageClass: 'ct-vibe-midnight',
    myBubble: 'bg-gradient-to-r from-[#7766d9] to-[#536fce] text-white',
    otherBubble: 'bg-[#223052] text-[#f3f5ff]',
    accent: '#b7a7ff',
  },
  {
    id: 'aurora',
    label: 'Aurora',
    swatch: 'from-[#10b981] to-[#3b82f6]',
    stageClass: 'ct-vibe-aurora',
    myBubble: 'bg-gradient-to-r from-[#0ea5a4] to-[#3b82f6] text-white',
    otherBubble: 'bg-[#163142] text-[#effaff]',
    accent: '#6ee7c2',
  },
  {
    id: 'sakura',
    label: 'Sakura',
    swatch: 'from-[#ec4899] to-[#8b5cf6]',
    stageClass: 'ct-vibe-sakura',
    myBubble: 'bg-gradient-to-r from-[#d9468f] to-[#7e5bef] text-white',
    otherBubble: 'bg-[#2d2144] text-[#fff0f8]',
    accent: '#ff9fbd',
  },
  {
    id: 'sunset',
    label: 'Sunset',
    swatch: 'from-[#f97316] to-[#ec4899]',
    stageClass: 'ct-vibe-sunset',
    myBubble: 'bg-gradient-to-r from-[#ea580c] to-[#db2777] text-white',
    otherBubble: 'bg-[#362230] text-[#fff5ee]',
    accent: '#ffd27a',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    swatch: 'from-[#06b6d4] to-[#2563eb]',
    stageClass: 'ct-vibe-ocean',
    myBubble: 'bg-gradient-to-r from-[#0891b2] to-[#2563eb] text-white',
    otherBubble: 'bg-[#132b42] text-[#eef8ff]',
    accent: '#7dd3fc',
  },
];

export function getChatVibeTheme(id: ChatVibeId): ChatVibeTheme {
  return CHAT_VIBE_THEMES.find((t) => t.id === id) || CHAT_VIBE_THEMES[0];
}

export const QUICK_REACTION_EMOJIS = ['🔥', '😂', '❤️', '🤯', '👏', '✨'] as const;

export type RpsChoice = 'rock' | 'paper' | 'scissors';

export type ChatActivityPayload =
  | { t: 'tod'; kind: 'truth' | 'dare' | 'trivia'; q: string; a?: string }
  | { t: 'poll'; id: string; q: string; o: string[] }
  | { t: 'poll_v'; id: string; pick: number }
  | { t: 'ttt'; id: string; xUid: string; oUid?: string }
  | { t: 'ttt_m'; id: string; i: number }
  | { t: 'rps'; id: string }
  | { t: 'rps_p'; id: string; c: RpsChoice }
  | { t: 'react'; e: string };

export function encodeActivity(payload: ChatActivityPayload): string {
  return `${CT_ACTIVITY_PREFIX}${JSON.stringify(payload)}`;
}

export function decodeActivity(text: string | undefined): ChatActivityPayload | null {
  if (!text || !text.startsWith(CT_ACTIVITY_PREFIX)) return null;
  try {
    const parsed = JSON.parse(text.slice(CT_ACTIVITY_PREFIX.length)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.t !== 'string') return null;

    switch (parsed.t) {
      case 'tod':
        if (
          (parsed.kind === 'truth' || parsed.kind === 'dare' || parsed.kind === 'trivia') &&
          typeof parsed.q === 'string' &&
          parsed.q.trim().length > 0
        ) {
          return {
            t: 'tod',
            kind: parsed.kind,
            q: parsed.q.trim().slice(0, 220),
            ...(typeof parsed.a === 'string' && parsed.a.trim() ? { a: parsed.a.trim().slice(0, 120) } : {}),
          };
        }
        return null;
      case 'poll':
        if (typeof parsed.id === 'string' && typeof parsed.q === 'string' && parsed.q.trim()) {
          if (Array.isArray(parsed.o)) {
            const opts = parsed.o
              .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
              .map((item) => item.trim().slice(0, 48))
              .slice(0, 5);
            if (opts.length >= 2) {
              return {
                t: 'poll',
                id: parsed.id.slice(0, 24),
                q: parsed.q.trim().slice(0, 140),
                o: opts,
              };
            }
          }
          // Backward compatibility for legacy 2-option polls already in 24h forum history
          if (typeof parsed.a === 'string' && typeof parsed.b === 'string') {
            return {
              t: 'poll',
              id: parsed.id.slice(0, 24),
              q: parsed.q.trim().slice(0, 140),
              o: [parsed.a.trim().slice(0, 48), parsed.b.trim().slice(0, 48)],
            };
          }
        }
        return null;
      case 'poll_v':
        if (typeof parsed.id === 'string') {
          if (typeof parsed.pick === 'number' && Number.isInteger(parsed.pick) && parsed.pick >= 0 && parsed.pick <= 4) {
            return { t: 'poll_v', id: parsed.id.slice(0, 24), pick: parsed.pick };
          }
          if (parsed.pick === 'a' || parsed.pick === 'b') {
            return { t: 'poll_v', id: parsed.id.slice(0, 24), pick: parsed.pick === 'a' ? 0 : 1 };
          }
        }
        return null;
      case 'ttt':
        if (typeof parsed.id === 'string' && typeof parsed.xUid === 'string') {
          return {
            t: 'ttt',
            id: parsed.id.slice(0, 24),
            xUid: parsed.xUid.slice(0, 128),
            ...(typeof parsed.oUid === 'string' ? { oUid: parsed.oUid.slice(0, 128) } : {}),
          };
        }
        return null;
      case 'ttt_m':
        if (
          typeof parsed.id === 'string' &&
          typeof parsed.i === 'number' &&
          Number.isInteger(parsed.i) &&
          parsed.i >= 0 &&
          parsed.i <= 8
        ) {
          return { t: 'ttt_m', id: parsed.id.slice(0, 24), i: parsed.i };
        }
        return null;
      case 'rps':
        if (typeof parsed.id === 'string') {
          return { t: 'rps', id: parsed.id.slice(0, 24) };
        }
        return null;
      case 'rps_p':
        if (
          typeof parsed.id === 'string' &&
          (parsed.c === 'rock' || parsed.c === 'paper' || parsed.c === 'scissors')
        ) {
          return { t: 'rps_p', id: parsed.id.slice(0, 24), c: parsed.c };
        }
        return null;
      case 'react':
        if (typeof parsed.e === 'string' && parsed.e.length <= 8) {
          return { t: 'react', e: parsed.e };
        }
        return null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

export function makeActivityId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// --- Tic-Tac-Toe Helper ---
export const TTT_WIN_LINES: ReadonlyArray<[number, number, number]> = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export interface TttState {
  board: Array<'X' | 'O' | null>;
  turn: 'X' | 'O';
  winner: 'X' | 'O' | 'draw' | null;
  winLine: number[] | null;
  xUid: string;
  oUid: string | null;
}

export function computeTttState(
  xUid: string,
  initialOUid: string | undefined,
  moves: Array<{ senderUid: string; i: number }>
): TttState {
  const board: Array<'X' | 'O' | null> = Array(9).fill(null);
  let turn: 'X' | 'O' = 'X';
  let oUid: string | null = initialOUid || null;
  let winner: 'X' | 'O' | 'draw' | null = null;
  let winLine: number[] | null = null;

  for (const m of moves) {
    if (winner) break;
    if (m.i < 0 || m.i > 8 || board[m.i] !== null) continue;
    if (turn === 'X' && m.senderUid !== xUid) continue;
    if (turn === 'O') {
      if (m.senderUid === xUid) continue;
      if (!oUid) oUid = m.senderUid;
      if (m.senderUid !== oUid) continue;
    }
    board[m.i] = turn;
    for (const line of TTT_WIN_LINES) {
      const [a, b, c] = line;
      if (board[a] && board[a] === board[b] && board[a] === board[c]) {
        winner = board[a];
        winLine = [...line];
        break;
      }
    }
    if (!winner && board.every((cell) => cell !== null)) {
      winner = 'draw';
    }
    turn = turn === 'X' ? 'O' : 'X';
  }

  return { board, turn, winner, winLine, xUid, oUid };
}

export function rpsEmoji(c: RpsChoice): string {
  if (c === 'rock') return '✊';
  if (c === 'paper') return '✋';
  return '✌️';
}

export function rpsWinner(a: RpsChoice, b: RpsChoice): 'a' | 'b' | 'draw' {
  if (a === b) return 'draw';
  if (
    (a === 'rock' && b === 'scissors') ||
    (a === 'paper' && b === 'rock') ||
    (a === 'scissors' && b === 'paper')
  ) {
    return 'a';
  }
  return 'b';
}

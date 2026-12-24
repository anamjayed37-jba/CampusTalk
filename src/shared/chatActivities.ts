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
  | { t: 'ice'; cat: string; q: string }
  | { t: 'tod'; kind: 'truth' | 'dare' | 'trivia'; q: string; a?: string }
  | { t: 'poll'; id: string; q: string; a: string; b: string }
  | { t: 'poll_v'; id: string; pick: 'a' | 'b' }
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
    const parsed = JSON.parse(text.slice(CT_ACTIVITY_PREFIX.length)) as Partial<ChatActivityPayload>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.t !== 'string') return null;

    switch (parsed.t) {
      case 'ice':
        if (typeof parsed.cat === 'string' && typeof parsed.q === 'string') {
          return { t: 'ice', cat: parsed.cat.slice(0, 32), q: parsed.q.slice(0, 220) };
        }
        return null;
      case 'tod':
        if (
          (parsed.kind === 'truth' || parsed.kind === 'dare' || parsed.kind === 'trivia') &&
          typeof parsed.q === 'string'
        ) {
          return {
            t: 'tod',
            kind: parsed.kind,
            q: parsed.q.slice(0, 240),
            ...(typeof parsed.a === 'string' ? { a: parsed.a.slice(0, 140) } : {}),
          };
        }
        return null;
      case 'poll':
        if (
          typeof parsed.id === 'string' &&
          typeof parsed.q === 'string' &&
          typeof parsed.a === 'string' &&
          typeof parsed.b === 'string'
        ) {
          return {
            t: 'poll',
            id: parsed.id.slice(0, 24),
            q: parsed.q.slice(0, 180),
            a: parsed.a.slice(0, 80),
            b: parsed.b.slice(0, 80),
          };
        }
        return null;
      case 'poll_v':
        if (typeof parsed.id === 'string' && (parsed.pick === 'a' || parsed.pick === 'b')) {
          return { t: 'poll_v', id: parsed.id.slice(0, 24), pick: parsed.pick };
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

// --- Curated Campus-Safe Icebreakers ---
export const ICEBREAKERS: Array<{ cat: string; q: string }> = [
  { cat: 'Campus Life', q: 'What is the single best food spot near your campus?' },
  { cat: 'Campus Life', q: 'Morning 8 AM class or late-night assignment panic — which destroys you more?' },
  { cat: 'Campus Life', q: 'What is the funniest thing a professor has ever said in lecture?' },
  { cat: 'Campus Life', q: 'If you could cancel one mandatory course forever, which one goes first?' },
  { cat: 'Late Night', q: 'If you could teleport anywhere for tea right now, where are we going?' },
  { cat: 'Late Night', q: 'What song is currently stuck in your head on repeat?' },
  { cat: 'Late Night', q: 'What is a tiny thing that instantly ruins your mood?' },
  { cat: 'Hot Take', q: 'Unpopular opinion: biryani without potato is still biryani — agree or fight me?' },
  { cat: 'Hot Take', q: 'Chai from a roadside stall beats any fancy cafe coffee. Yes or no?' },
  { cat: 'Hot Take', q: 'Rainy days in Dhaka: romantic vibe or pure traffic nightmare?' },
  { cat: 'Deep Dive', q: 'What skill do you wish you started learning two years ago?' },
  { cat: 'Deep Dive', q: 'If you won a free gap year with zero stress, how would you spend it?' },
  { cat: 'Deep Dive', q: 'What is one compliment you still remember from a stranger?' },
  { cat: 'Fun', q: 'Describe your current semester mood using only a movie title.' },
  { cat: 'Fun', q: 'You get 30 seconds to grab one thing from your hostel/room — what is it?' },
  { cat: 'Fun', q: 'What is a hobby you keep saying you will start “next week”?' },
];

export function pickRandomIcebreaker(exclude?: string): { cat: string; q: string } {
  const pool = exclude ? ICEBREAKERS.filter((i) => i.q !== exclude) : ICEBREAKERS;
  return pool[Math.floor(Math.random() * pool.length)] || ICEBREAKERS[0];
}

// --- Truth, Dare & Trivia Packs ---
export const TRUTHS: string[] = [
  'What is the most dramatic excuse you used to skip a class?',
  'Have you ever waved back at someone waving to the person behind you?',
  'What is the weirdest snack combo you secretly enjoy?',
  'How many alarms does it actually take to wake you up?',
  'What is the last thing you searched on Google that would confuse a stranger?',
  'Have you ever submitted an assignment with 1 minute left on the timer?',
  'What is a popular movie everyone loves that you secretly find boring?',
  'Who is your most underrated comfort YouTuber or streamer?',
];

export const DARES: string[] = [
  'Reply with your current vibe using ONLY 4 emojis.',
  'Type your anonymous nickname completely backwards right now.',
  'Give a 1-sentence motivational speech as if you are a cricket captain.',
  'Pitch a ridiculous startup idea for university students in 10 words or less.',
  'Recommend one song the other person MUST listen to tonight.',
  'Describe your favorite campus memory without using the letter “e”.',
  'Write a dramatic two-line poem about exam week.',
  'Rate your sleep schedule from 1 to 10 and justify it shamelessly.',
];

export const TRIVIA: Array<{ q: string; a: string }> = [
  { q: 'Which city is known as the Silk City of Bangladesh?', a: 'Rajshahi' },
  { q: 'What is the longest natural sea beach in the world?', a: 'Cox’s Bazar' },
  { q: 'Which planet spins backwards compared to almost every other planet?', a: 'Venus' },
  { q: 'How many bones are in an adult human body?', a: '206' },
  { q: 'Which university in Bangladesh is the oldest (est. 1921)?', a: 'University of Dhaka' },
  { q: 'What does HTTP stand for?', a: 'Hypertext Transfer Protocol' },
  { q: 'Which river is the longest in the world (traditional answer)?', a: 'The Nile' },
  { q: 'In chess, which piece can jump over other pieces?', a: 'The Knight' },
];

export function pickRandomTod(kind: 'truth' | 'dare' | 'trivia'): {
  kind: 'truth' | 'dare' | 'trivia';
  q: string;
  a?: string;
} {
  if (kind === 'truth') {
    return { kind, q: TRUTHS[Math.floor(Math.random() * TRUTHS.length)] };
  }
  if (kind === 'dare') {
    return { kind, q: DARES[Math.floor(Math.random() * DARES.length)] };
  }
  const item = TRIVIA[Math.floor(Math.random() * TRIVIA.length)];
  return { kind, q: item.q, a: item.a };
}

// --- Preset Would You Rather Polls ---
export const PRESET_POLLS: Array<{ q: string; a: string; b: string }> = [
  { q: 'Which campus superpower?', a: 'Always find a quiet seat', b: 'Never miss a bus' },
  { q: 'Ideal hangout fuel?', a: 'Tong chai & singara', b: 'Iced latte & brownie' },
  { q: 'Semester survival pick:', a: 'Zero 8 AM classes', b: '3-day weekend every week' },
  { q: 'Would you rather:', a: 'Be a night owl forever', b: 'Wake up fresh at 6 AM' },
  { q: 'Quick campus debate:', a: 'Aloo in biryani', b: 'No aloo in biryani' },
  { q: 'Vacation mode:', a: 'Mist in Sajek hills', b: 'Sunset in Cox’s Bazar' },
  { q: 'Group project role:', a: 'Do it all alone early', b: 'Make the last-minute slides' },
  { q: 'Music while studying:', a: 'Lo-fi / instrumental', b: 'Pure silence' },
];

export function pickRandomPoll(): { q: string; a: string; b: string } {
  return PRESET_POLLS[Math.floor(Math.random() * PRESET_POLLS.length)];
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

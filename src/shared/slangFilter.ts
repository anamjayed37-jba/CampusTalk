/**
 * Strict client + server English slang, profanity, and harassment filter.
 * Detects direct words, common leetspeak obfuscations, repeated characters,
 * and single-space character bypasses without falsely flagging benign campus words.
 */

const BLOCKED_ROOTS = [
  'fuck',
  'fucker',
  'fucking',
  'fucked',
  'motherfucker',
  'mf',
  'shit',
  'bullshit',
  'shitty',
  'bitch',
  'bitches',
  'asshole',
  'arsehole',
  'bastard',
  'cunt',
  'dickhead',
  'dick',
  'cock',
  'pussy',
  'slut',
  'whore',
  'faggot',
  'nigger',
  'nigga',
  'retard',
  'retarded',
  'kys',
  'rapist',
  'rape',
  'boobs',
  'tits',
  'nudes',
  'porn',
  'porno',
  'hentai',
  'blowjob',
  'handjob',
  'jerkoff',
  'wanker',
  'twat',
  'prick',
  'douchebag',
  'douche',
  'scumbag',
  'moron',
  'dipshit',
  'dumbass',
  'jackass',
  'shithead',
  'fuckoff',
  'stfu',
  'gtfo',
  'wtf',
];

const EXACT_SHORT_BANS = new Set(['ass', 'fuk', 'fck', 'fux', 'sht', 'btch', 'stfu', 'gtfo', 'kys', 'wtf', 'mf']);

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '!': 'i',
  '|': 'i',
  '3': 'e',
  '4': 'a',
  '@': 'a',
  '$': 's',
  '5': 's',
  '7': 't',
  '+': 't',
  '8': 'b',
  '*': '',
  '.': '',
  '_': '',
  '-': '',
};

function normalizeToken(token: string): string {
  let out = '';
  for (const ch of token.toLowerCase()) {
    out += LEET_MAP[ch] ?? ch;
  }
  // Collapse 3+ repeated chars down to 1 (e.g., fuuuuuck -> fuck)
  out = out.replace(/(.)\1{2,}/g, '$1');
  // Strip non-letters
  return out.replace(/[^a-z]/g, '');
}

function collapseDoubleLetters(word: string): string {
  return word.replace(/(.)\1+/g, '$1');
}

export interface SlangCheckResult {
  blocked: boolean;
  reason?: string;
}

const SAFE_ALLOWLIST = new Set([
  'class',
  'classic',
  'assistant',
  'pass',
  'passion',
  'assignment',
  'assessment',
  'campus',
  'compass',
  'assume',
  'grass',
  'glass',
  'mass',
  'bass',
  'hello',
  'shell',
  'document',
  'documentation',
  'therapist',
  'scrape',
  'grape',
  'drape',
  'cocktail',
  'peacock',
  'hancock',
  'dickens',
  'analysis',
  'canal',
  'banal',
  'button',
  'butter',
  'push',
  'title',
  'stitch',
  'pitch',
  'switch',
  'ditch',
  'kitchen',
  'watch',
  'match',
  'batch',
  'catch',
  'patch',
  'snatch',
  'shitake',
]);

export function checkSlang(input: string): SlangCheckResult {
  if (!input || !input.trim()) {
    return { blocked: false };
  }

  const rawTokens = input
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  for (const raw of rawTokens) {
    const cleanAlpha = raw.replace(/[^a-z]/g, '');
    if (SAFE_ALLOWLIST.has(cleanAlpha)) continue;

    const norm = normalizeToken(raw);
    if (!norm) continue;
    if (SAFE_ALLOWLIST.has(norm)) continue;

    const collapsed = collapseDoubleLetters(norm);

    if (EXACT_SHORT_BANS.has(norm) || EXACT_SHORT_BANS.has(collapsed)) {
      return {
        blocked: true,
        reason: 'This message contains restricted language and cannot be sent.',
      };
    }

    for (const root of BLOCKED_ROOTS) {
      if (root.length <= 3) continue;
      if (norm === root || collapsed === root) {
        return {
          blocked: true,
          reason: 'This message contains restricted language and cannot be sent.',
        };
      }
      // Catch compound swear words (e.g., fuckingidiot, bullshitters, asshole123)
      if (root.length >= 4 && norm.includes(root)) {
        // Double-check against safe academic words
        if (root === 'rape' && (norm.includes('grape') || norm.includes('scrape') || norm.includes('drape') || norm.includes('trape') || norm.includes('therap'))) {
          continue;
        }
        if (root === 'cock' && (norm.includes('cocktail') || norm.includes('peacock') || norm.includes('hancock') || norm.includes('shuttlecock'))) {
          continue;
        }
        if (root === 'dick' && norm.includes('dickens')) {
          continue;
        }
        if (root === 'tits' && (norm.includes('statis') || norm.includes('appetite') || norm.includes('entity') || norm.includes('attitude') || norm.includes('institute') || norm.includes('constitution'))) {
          continue;
        }
        if (root === 'shit' && norm.includes('shitake')) {
          continue;
        }
        return {
          blocked: true,
          reason: 'This message contains restricted language and cannot be sent.',
        };
      }
    }
  }

  // Detect spaced-out bypass attempts like "f u c k" or "s h i t"
  const compactOnlySingleChars = rawTokens
    .filter((t) => t.length === 1)
    .map((t) => normalizeToken(t))
    .join('');

  if (compactOnlySingleChars.length >= 3) {
    for (const root of BLOCKED_ROOTS) {
      if (root.length >= 4 && compactOnlySingleChars.includes(root)) {
        return {
          blocked: true,
          reason: 'This message contains restricted language and cannot be sent.',
        };
      }
    }
  }

  return { blocked: false };
}

export function containsSlang(input: string): boolean {
  return checkSlang(input).blocked;
}

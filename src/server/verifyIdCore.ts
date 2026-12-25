import { GoogleGenAI } from '@google/genai';
import { bengaliToLatinDigits, matchBangladeshUniversity } from '../shared/universities.ts';

export const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/heic',
  'image/heif',
  'image/avif',
]);
export const MAX_IMAGE_BASE64_LENGTH = 11_000_000; // ~8 MB binary

// Lazily resolved secret — never generated at module scope (Cloudflare Workers safe)
let cachedSigningSecret: string | null = null;

function getEnvVar(key: string): string | undefined {
  try {
    if (typeof process !== 'undefined' && process.env) {
      return process.env[key];
    }
  } catch {
    // ignore runtimes without process.env
  }
  return undefined;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function bytesToAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return base64ToBytes(padded);
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256Base64Url(message: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return bytesToBase64Url(new Uint8Array(signature));
}

export async function resolveSigningSecret(
  explicitSecret?: string,
  fallbackKeyMaterial?: string
): Promise<string> {
  const fromArg = explicitSecret?.trim();
  if (fromArg) return fromArg;
  const fromEnv = getEnvVar('SESSION_SECRET')?.trim();
  if (fromEnv) return fromEnv;

  // Deterministic across all serverless/Cloudflare Workers isolates when GEMINI_API_KEY is set
  const keyMat = (fallbackKeyMaterial || getEnvVar('GEMINI_API_KEY') || '').trim();
  if (keyMat) {
    const encoder = new TextEncoder();
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      encoder.encode(`campustalk-signing-v1:${keyMat}`)
    );
    return bytesToHex(new Uint8Array(digest));
  }

  return getSigningSecret();
}

export function getSigningSecret(explicitSecret?: string): string {
  const fromArg = explicitSecret?.trim();
  if (fromArg) return fromArg;
  const fromEnv = getEnvVar('SESSION_SECRET')?.trim();
  if (fromEnv) return fromEnv;
  if (!cachedSigningSecret) {
    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    cachedSigningSecret = bytesToHex(bytes);
  }
  return cachedSigningSecret;
}

export function parseCookieHeader(cookieHeader: string | null | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export interface EdgeSessionPayload {
  uid: string;
  browserId?: string;
  profile: Record<string, unknown>;
  sessionInfo: {
    studyPeriod: string;
    graduationYear: number;
    verifiedAt: number;
  };
  iat: number;
  exp: number;
}

export async function signEdgeSessionToken(
  payload: EdgeSessionPayload,
  explicitSecret?: string,
  fallbackKeyMaterial?: string
): Promise<string> {
  const secret = await resolveSigningSecret(explicitSecret, fallbackKeyMaterial);
  const encoded = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacSha256Base64Url(`esess:${encoded}`, secret);
  return `${encoded}.${sig}`;
}

export async function verifyEdgeSessionToken(
  token: string | null | undefined,
  explicitSecret?: string,
  fallbackKeyMaterial?: string
): Promise<EdgeSessionPayload | null> {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig || sig.includes('.')) return null;

  const secret = await resolveSigningSecret(explicitSecret, fallbackKeyMaterial);
  const expectedSig = await hmacSha256Base64Url(`esess:${encoded}`, secret);
  if (!timingSafeEqualStrings(sig, expectedSig)) return null;

  try {
    const decodedJson = new TextDecoder().decode(base64UrlToBytes(encoded));
    const parsed = JSON.parse(decodedJson) as EdgeSessionPayload;
    if (!parsed.uid || !parsed.profile || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

export class SlidingRateLimiter {
  private buckets = new Map<string, BucketEntry>();
  private readonly maxKeys = 25_000;

  allow(key: string, max: number, windowMs: number): boolean {
    const now = Date.now();
    const entry = this.buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      if (!entry && this.buckets.size >= this.maxKeys) {
        this.cleanup(now);
        if (this.buckets.size >= this.maxKeys) {
          const oldestKey = this.buckets.keys().next().value;
          if (oldestKey !== undefined) this.buckets.delete(oldestKey);
        }
      }
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (entry.count >= max) return false;
    entry.count += 1;
    return true;
  }

  cleanup(now = Date.now()) {
    for (const [k, v] of this.buckets.entries()) {
      if (now >= v.resetAt) this.buckets.delete(k);
    }
  }
}

interface ParsedVerifyFields {
  isStudentIdCard: boolean;
  studentName: string;
  program?: string;
  department?: string;
  universityName: string;
  studyPeriod: string;
  studentId: string;
  graduationYear: number;
  rejectionReason: string;
}

const VERIFY_CACHE_TTL_MS = 10 * 60_000;
const VERIFY_CACHE_MAX_ENTRIES = 250;
const verifyResultCache = new Map<string, { parsed: ParsedVerifyFields; expiresAt: number }>();

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return bytesToHex(new Uint8Array(digest));
}

function getCachedVerify(hash: string): ParsedVerifyFields | null {
  const entry = verifyResultCache.get(hash);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    verifyResultCache.delete(hash);
    return null;
  }
  // Refresh insertion order for lightweight LRU eviction
  verifyResultCache.delete(hash);
  verifyResultCache.set(hash, entry);
  return entry.parsed;
}

function setCachedVerify(hash: string, parsed: ParsedVerifyFields) {
  const now = Date.now();
  if (verifyResultCache.size >= VERIFY_CACHE_MAX_ENTRIES) {
    for (const [k, v] of verifyResultCache.entries()) {
      if (now >= v.expiresAt) verifyResultCache.delete(k);
    }
    if (verifyResultCache.size >= VERIFY_CACHE_MAX_ENTRIES) {
      const oldestKey = verifyResultCache.keys().next().value;
      if (oldestKey) verifyResultCache.delete(oldestKey);
    }
  }
  verifyResultCache.set(hash, { parsed, expiresAt: now + VERIFY_CACHE_TTL_MS });
}

export function cleanupVerifyCache(now = Date.now()) {
  for (const [k, v] of verifyResultCache.entries()) {
    if (now >= v.expiresAt) verifyResultCache.delete(k);
  }
}

export const sharedVerifyLimiter = new SlidingRateLimiter();
let activeVerifyCount = 0;
const MAX_VERIFY_CONCURRENCY = 40;

export function normalizeStudentId(rawId: string): string {
  return bengaliToLatinDigits(rawId)
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
}

/**
 * Deterministic mathematical parser for English & Bangla study periods, sessions,
 * batches, and validity dates (e.g. "2023-2027", "২০২২-২৩", "Batch 24", "Valid thru 2028").
 */
export function deriveGraduationYear(
  studyPeriodRaw: string,
  modelGradYear: number,
  currentYear: number
): { graduationYear: number; normalizedLabel: string } {
  const cleaned = bengaliToLatinDigits(studyPeriodRaw || '').trim();
  const minValid = 2000;
  const maxValid = currentYear + 10;

  // 1) Explicit 4-digit range: 2022-2026 or 2022 to 2026
  const fullRange = cleaned.match(/\b(20\d{2})\s*(?:-|–|—|\/|to)\s*(20\d{2})\b/i);
  if (fullRange) {
    const start = Number(fullRange[1]);
    const end = Number(fullRange[2]);
    if (start >= minValid && end >= start && end <= maxValid) {
      // Session like 2022-2023 means admission session -> expected graduation ~4 years later
      const grad = end - start <= 1 ? start + 4 : end;
      return { graduationYear: grad, normalizedLabel: cleaned };
    }
  }

  // 2) Short session/range: 2022-23 or 2022-26
  const shortRange = cleaned.match(/\b(20\d{2})\s*(?:-|–|—|\/)\s*(\d{2})\b/);
  if (shortRange) {
    const start = Number(shortRange[1]);
    const endTwo = Number(shortRange[2]);
    const endFull = Math.floor(start / 100) * 100 + endTwo;
    if (start >= minValid && endFull >= start && endFull <= maxValid) {
      const grad = endFull - start <= 1 ? start + 4 : endFull;
      return { graduationYear: grad, normalizedLabel: cleaned };
    }
  }

  // 3) Valid / Expiry keyword with a 4-digit year
  const validMatch = cleaned.match(/(?:valid|exp|expiry|thru|till|upto|up to|মেয়াদ|মেয়াদ|সাল)[^0-9]{0,16}(20\d{2})/i);
  if (validMatch) {
    const yr = Number(validMatch[1]);
    if (yr >= minValid && yr <= maxValid) {
      return { graduationYear: yr, normalizedLabel: cleaned };
    }
  }

  // 4) Semester/admission/session with a 4-digit year (e.g. "Fall 2023", "Spring 2024")
  const admitMatch = cleaned.match(/(?:spring|summer|fall|winter|session|admission|batch|ভর্তি|শিক্ষাবর্ষ)[^0-9]{0,12}(20\d{2})/i);
  if (admitMatch) {
    const yr = Number(admitMatch[1]);
    if (yr >= minValid && yr <= currentYear + 1) {
      return { graduationYear: Math.max(yr, yr + 4), normalizedLabel: cleaned };
    }
  }

  // 5) Two-digit batch like "Batch 24" or "ব্যাচ ২৪"
  const batchMatch = cleaned.match(/(?:batch|ব্যাচ)[^0-9]{0,6}(\d{2})\b/i);
  if (batchMatch) {
    const b = Number(batchMatch[1]);
    if (b >= 15 && b <= 35) {
      return { graduationYear: 2000 + b + 4, normalizedLabel: cleaned };
    }
  }

  // 6) Trust model's parsed year if plausible
  if (modelGradYear >= minValid && modelGradYear <= maxValid) {
    return { graduationYear: modelGradYear, normalizedLabel: cleaned || `Expected ${modelGradYear}` };
  }

  // 7) Any standalone 4-digit year inside the label
  const anyYears = Array.from(cleaned.matchAll(/\b(20\d{2})\b/g)).map((m) => Number(m[1]));
  if (anyYears.length > 0) {
    const latest = Math.max(...anyYears);
    if (latest >= minValid && latest <= maxValid) {
      // If it looks like a past/current single admission year without "valid/exp", add 4 years
      const grad = latest <= currentYear && !/exp|valid|till|thru/i.test(cleaned) ? latest + 4 : latest;
      return { graduationYear: grad, normalizedLabel: cleaned };
    }
  }

  return { graduationYear: 0, normalizedLabel: cleaned };
}

export function maskStudentId(rawId: string): string {
  const cleaned = bengaliToLatinDigits(rawId).replace(/\s+/g, '').trim();
  if (!cleaned) return 'Verified';
  if (cleaned.length <= 4) return `•••• ${cleaned}`;
  return `•••• ${cleaned.slice(-4)}`;
}

export const MAX_FORUM_GIF_BYTES = 2 * 1024 * 1024; // 2 MB max GIF

/**
 * Pure Web Standard GIF validator (no Node Buffer).
 * Accepts strictly GIF87a or GIF89a magic bytes — rejects PNG/JPG/WebP/SVG/etc.
 */
export function validateGifDataUrl(
  dataUrlOrBase64: unknown
): { dataUrl: string; mimeType: 'image/gif'; size: number } | { error: string } {
  if (typeof dataUrlOrBase64 !== 'string' || !dataUrlOrBase64.trim()) {
    return { error: 'Invalid GIF data.' };
  }
  const cleanB64 = dataUrlOrBase64.includes(',')
    ? dataUrlOrBase64.split(',')[1].replace(/\s+/g, '')
    : dataUrlOrBase64.replace(/\s+/g, '');

  if (cleanB64.length < 16) {
    return { error: 'Only valid GIF files can be uploaded in University Forums.' };
  }
  if (cleanB64.length > Math.ceil((MAX_FORUM_GIF_BYTES * 4) / 3) + 64) {
    return { error: 'GIF must be under 2 MB.' };
  }

  try {
    const head = base64ToBytes(cleanB64.slice(0, 24));
    const sig = bytesToAscii(head, 0, 6);
    if (sig !== 'GIF87a' && sig !== 'GIF89a') {
      return {
        error: 'Only GIF files can be uploaded in University Forums. Images (PNG, JPG, WebP) are not allowed.',
      };
    }
    const approxBytes = Math.floor((cleanB64.length * 3) / 4);
    if (approxBytes > MAX_FORUM_GIF_BYTES) {
      return { error: 'GIF must be under 2 MB.' };
    }
    return {
      dataUrl: `data:image/gif;base64,${cleanB64}`,
      mimeType: 'image/gif',
      size: approxBytes,
    };
  } catch {
    return { error: 'Only valid GIF files can be uploaded in University Forums.' };
  }
}

export function detectImageMimeFromMagicBytes(base64: string): string | null {
  try {
    const head = base64ToBytes(base64.slice(0, 48));
    if (head.length < 12) return null;
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
      return 'image/jpeg';
    }
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
      return 'image/png';
    }
    if (
      bytesToAscii(head, 0, 4) === 'RIFF' &&
      bytesToAscii(head, 8, 12) === 'WEBP'
    ) {
      return 'image/webp';
    }
    const gifSig = bytesToAscii(head, 0, 6);
    if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
      return 'image/gif';
    }
    if (head[0] === 0x42 && head[1] === 0x4d) {
      return 'image/bmp';
    }
    // ISO-BMFF container (HEIC, HEIF, AVIF)
    if (bytesToAscii(head, 4, 8) === 'ftyp') {
      const brand = bytesToAscii(head, 8, 12).toLowerCase();
      if (brand.startsWith('avi')) return 'image/avif';
      return 'image/heic';
    }
    return null;
  } catch {
    return null;
  }
}

export interface VerificationTokenPayload {
  normalizedStudentId: string;
  rawStudentId: string;
  university: string;
  department: string;
  studyPeriod: string;
  graduationYear: number;
  verified: boolean;
  exp: number;
}

export async function signVerificationToken(
  payload: VerificationTokenPayload,
  explicitSecret?: string,
  fallbackKeyMaterial?: string
): Promise<string> {
  const secret = await resolveSigningSecret(explicitSecret, fallbackKeyMaterial);
  const encoded = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacSha256Base64Url(`vid:${encoded}`, secret);
  return `${encoded}.${sig}`;
}

export async function verifyVerificationToken(
  token: string,
  explicitSecret?: string,
  fallbackKeyMaterial?: string
): Promise<VerificationTokenPayload | null> {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const secret = await resolveSigningSecret(explicitSecret, fallbackKeyMaterial);
  const expectedSig = await hmacSha256Base64Url(`vid:${encoded}`, secret);
  if (!timingSafeEqualStrings(sig, expectedSig)) return null;
  try {
    const decodedJson = new TextDecoder().decode(base64UrlToBytes(encoded));
    const parsed = JSON.parse(decodedJson) as VerificationTokenPayload;
    if (!parsed.verified || !parsed.normalizedStudentId || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function getAllowedHostnames(extra?: { appUrl?: string; allowedOrigins?: string }): Set<string> {
  const hosts = new Set<string>(['localhost', '127.0.0.1']);
  const vercelUrl = getEnvVar('VERCEL_URL');
  const vercelBranchUrl = getEnvVar('VERCEL_BRANCH_URL');
  const envUrls = [
    extra?.appUrl,
    getEnvVar('APP_URL'),
    getEnvVar('URL'),
    getEnvVar('DEPLOY_PRIME_URL'),
    vercelUrl ? `https://${vercelUrl}` : '',
    vercelBranchUrl ? `https://${vercelBranchUrl}` : '',
    getEnvVar('RENDER_EXTERNAL_URL'),
  ];
  for (const raw of envUrls) {
    if (!raw) continue;
    try {
      const u = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
      hosts.add(u.host.toLowerCase());
      hosts.add(u.hostname.toLowerCase());
    } catch {
      // ignore invalid env url
    }
  }
  const extraOrigins = [getEnvVar('ALLOWED_ORIGINS') || '', extra?.allowedOrigins || ''].join(',');
  for (const part of extraOrigins.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
      hosts.add(u.host.toLowerCase());
      hosts.add(u.hostname.toLowerCase());
    } catch {
      hosts.add(trimmed.toLowerCase());
    }
  }
  return hosts;
}

export function isOriginAllowed(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  forwardedHostHeader?: string | undefined,
  extra?: { appUrl?: string; allowedOrigins?: string }
): boolean {
  if (!originHeader || originHeader === 'null') return true; // non-browser calls / in-app WebView sandbox origins
  try {
    const parsedOrigin = new URL(originHeader);
    const originHost = parsedOrigin.host.toLowerCase();
    const originHostname = parsedOrigin.hostname.toLowerCase();

    const stripDefaultPort = (raw: string | undefined) => {
      const first = String(raw || '').split(',')[0].trim().toLowerCase();
      if (first.endsWith(':443')) return first.slice(0, -4);
      if (first.endsWith(':80')) return first.slice(0, -3);
      return first;
    };
    const fwdHost = stripDefaultPort(forwardedHostHeader);
    const directHost = stripDefaultPort(hostHeader);

    if (fwdHost && originHost === fwdHost) return true;
    if (directHost && originHost === directHost) return true;

    const allowlist = getAllowedHostnames(extra);
    return allowlist.has(originHost) || allowlist.has(originHostname);
  } catch {
    return false;
  }
}

export interface VerifyIdOutcome {
  status: number;
  body: Record<string, unknown>;
}

export async function verifyStudentIdRequest(params: {
  imageBase64: unknown;
  mimeType: unknown;
  clientIp: string;
  apiKey?: string;
  sessionSecret?: string;
}): Promise<VerifyIdOutcome> {
  const { imageBase64, mimeType, clientIp, apiKey, sessionSecret } = params;
  const resolvedApiKey = apiKey || getEnvVar('GEMINI_API_KEY');

  if (!sharedVerifyLimiter.allow(`verify:${clientIp}`, 500, 10 * 60_000)) {
    return {
      status: 429,
      body: {
        error: 'Too many verification attempts from this network. Please wait a few minutes and try again.',
      },
    };
  }

  if (activeVerifyCount >= MAX_VERIFY_CONCURRENCY) {
    return {
      status: 503,
      body: {
        error: 'Many students are verifying right now. Please try again in a few seconds.',
      },
    };
  }

  if (!resolvedApiKey) {
    return {
      status: 503,
      body: {
        error: 'Student ID verification service is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.',
      },
    };
  }

  if (typeof imageBase64 !== 'string') {
    return {
      status: 400,
      body: { error: 'Please provide a valid Student ID photo.' },
    };
  }

  if (imageBase64.length < 100 || imageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
    return {
      status: 400,
      body: { error: 'Image size must be under 8 MB and clearly readable.' },
    };
  }

  const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
  const detectedMime = detectImageMimeFromMagicBytes(cleanBase64);
  const declaredMime = typeof mimeType === 'string' ? mimeType.toLowerCase() : '';
  const finalMime = detectedMime || (ALLOWED_MIME_TYPES.has(declaredMime) ? declaredMime : null);

  if (!finalMime) {
    return {
      status: 400,
      body: { error: 'Could not read this image file. Please try another photo of your Student ID.' },
    };
  }

  const startedAt = Date.now();
  const imageHash = await sha256Hex(`${finalMime}:${cleanBase64.length}:${cleanBase64}`).catch(() => '');
  const cachedParsed = imageHash ? getCachedVerify(imageHash) : null;

  let parsed: ParsedVerifyFields;

  if (cachedParsed) {
    parsed = cachedParsed;
  } else {
    activeVerifyCount += 1;
    try {
      const ai = new GoogleGenAI({
        apiKey: resolvedApiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const currentYear = new Date().getFullYear();

      // Ultra-concise prompt supporting BOTH English & Bangla (বাংলা) university ID cards
      const prompt = `Read this Bangladesh university/college Student ID card (English or Bangla/বাংলা). Ignore face photos.
Return JSON:
- isStudentIdCard: true if student ID, digital portal ID, admit/library/campus card
- studentName: student full name (English or Bangla)
- program: program/degree/department (e.g. "B.Sc. in CSE", "BBA", "বিএসসি", "অনার্স বাংলা")
- universityName: full university or college name (English or Bangla)
- studyPeriod: exact session/batch/valid-thru/expiry text printed (e.g. "2023-2027", "২০২২-২৩", "Valid till 2028", "Batch 24")
- studentId: student ID/roll/reg number (digits may be English or Bangla)
- graduationYear: 4-digit expected graduation or validity year (if admission session like 2023-24, add 4 years; 0 if unreadable)
- rejectionReason: short reason only if isStudentIdCard is false
Current year: ${currentYear}. Be fast and forgiving of angles/lighting.`;

      const safeMime = (finalMime === 'image/bmp' || finalMime === 'image/gif' ? 'image/jpeg' : finalMime) as
        | 'image/jpeg'
        | 'image/png'
        | 'image/webp'
        | 'image/heic'
        | 'image/heif';

      const requestSchema = {
        type: 'object' as const,
        properties: {
          isStudentIdCard: { type: 'boolean' as const },
          studentName: { type: 'string' as const },
          program: { type: 'string' as const },
          universityName: { type: 'string' as const },
          studyPeriod: { type: 'string' as const },
          studentId: { type: 'string' as const },
          graduationYear: { type: 'integer' as const },
          rejectionReason: { type: 'string' as const },
        },
        required: [
          'isStudentIdCard',
          'studentName',
          'program',
          'universityName',
          'studyPeriod',
          'studentId',
          'graduationYear',
          'rejectionReason',
        ],
      };

      const runInteraction = (model: string) =>
        ai.interactions.create({
          model,
          input: [
            { type: 'image', mime_type: safeMime, data: cleanBase64 },
            { type: 'text', text: prompt },
          ],
          store: false,
          generation_config: {
            thinking_level: 'minimal',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: requestSchema,
          },
        });

      // Primary ultra-fast model (zero default thinking latency); fallback seamlessly if needed
      let interaction;
      try {
        interaction = await runInteraction('gemini-3.5-flash-lite');
      } catch (primaryErr) {
        const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
          throw primaryErr;
        }
        interaction = await runInteraction('gemini-helium');
      }

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return {
          status: 502,
          body: { error: 'Could not read the ID card photo. Please try a clearer angle.' },
        };
      }

      parsed = JSON.parse(rawText) as ParsedVerifyFields;
      if (imageHash) {
        setCachedVerify(imageHash, parsed);
      }
    } catch (err) {
      console.error('Student ID verification error:', err instanceof Error ? err.message : err);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        return {
          status: 502,
          body: { error: 'Verification service API key needs attention in Settings > Secrets.' },
        };
      }
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        return {
          status: 429,
          body: { error: 'Verification limit reached temporarily. Please wait a moment and try again.' },
        };
      }
      return {
        status: 500,
        body: { error: 'Scan failed. Please try a clearer photo of your Student ID.' },
      };
    } finally {
      activeVerifyCount = Math.max(0, activeVerifyCount - 1);
    }
  }

  const currentYear = new Date().getFullYear();
  try {

    const matchedUni = matchBangladeshUniversity(parsed.universityName || '');
    const rawStudentId = bengaliToLatinDigits((parsed.studentId || '').trim()).slice(0, 40);
    const normalizedStudentId = normalizeStudentId(rawStudentId);
    const programText = (parsed.program || parsed.department || '').trim().slice(0, 100);
    const studentName = (parsed.studentName || '').trim().slice(0, 80);

    // Real-time deterministic JavaScript math for validity/session/graduation year
    const periodDerived = deriveGraduationYear(
      parsed.studyPeriod || '',
      Number(parsed.graduationYear) || 0,
      currentYear
    );
    const gradYear = periodDerived.graduationYear;
    const studyPeriod =
      (parsed.studyPeriod || '').trim().slice(0, 60) ||
      periodDerived.normalizedLabel ||
      (gradYear ? `Expected ${gradYear}` : '');

    const isCurrentStudent = gradYear === 0 ? false : gradYear >= currentYear;
    const hasStudentId = normalizedStudentId.length >= 3;

    const verified = Boolean(
      parsed.isStudentIdCard &&
        matchedUni &&
        hasStudentId &&
        isCurrentStudent
    );

    let failureReason = '';
    if (!parsed.isStudentIdCard) {
      failureReason =
        parsed.rejectionReason || 'This photo does not appear to be a student ID card.';
    } else if (!matchedUni) {
      failureReason = parsed.universityName
        ? `"${parsed.universityName}" was not found in our Bangladesh university directory.`
        : 'Could not clearly read the university name on this ID (English or Bangla).';
    } else if (!hasStudentId) {
      failureReason = 'Could not clearly read your Student ID / Roll number. Please hold the camera slightly closer.';
    } else if (gradYear > 0 && gradYear < currentYear) {
      failureReason = `The detected study period/validity (${gradYear}) appears expired for ${currentYear}.`;
    } else if (gradYear === 0) {
      failureReason = 'Could not detect your study period, session, batch, or validity date on this ID.';
    }

    const verificationToken =
      verified && matchedUni
        ? await signVerificationToken(
            {
              normalizedStudentId,
              rawStudentId: rawStudentId || normalizedStudentId,
              university: matchedUni.name,
              department: programText,
              studyPeriod,
              graduationYear: gradYear,
              verified: true,
              exp: Date.now() + 30 * 60_000, // 30 min window to enter
            },
            sessionSecret,
            resolvedApiKey
          )
        : undefined;

    return {
      status: 200,
      body: {
        verified,
        isStudentIdCard: parsed.isStudentIdCard,
        studentName,
        rawStudentId: rawStudentId || normalizedStudentId,
        normalizedStudentId,
        detectedUniversityName: parsed.universityName || '',
        matchedUniversity: matchedUni,
        studentIdMasked: maskStudentId(normalizedStudentId || rawStudentId),
        hasStudentId,
        department: programText,
        program: programText,
        studyPeriod,
        graduationYear: gradYear,
        validThroughLabel: studyPeriod,
        isCurrentStudent,
        authenticityLevel: verified ? 'high' : parsed.isStudentIdCard ? 'medium' : 'low',
        authenticitySignals: [
          matchedUni ? 'University matched' : '',
          hasStudentId ? 'Student ID read' : '',
          isCurrentStudent ? 'Active study period' : '',
          programText ? 'Program read' : '',
        ].filter(Boolean),
        failureReason,
        privacyNote: 'Your face and raw ID photo were never stored.',
        verificationToken,
        scanDurationMs: Date.now() - startedAt,
      },
    };
  } catch (err) {
    console.error('Student ID verification error:', err instanceof Error ? err.message : err);
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
      return {
        status: 502,
        body: { error: 'Verification service API key needs attention in Settings > Secrets.' },
      };
    }
    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      return {
        status: 429,
        body: { error: 'Verification limit reached temporarily. Please wait a moment and try again.' },
      };
    }
    return {
      status: 500,
      body: { error: 'Scan failed. Please try a clearer photo of your Student ID.' },
    };
  }
}

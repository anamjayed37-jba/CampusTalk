import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { matchBangladeshUniversity } from '../shared/universities.ts';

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

// Secret for signing short-lived ID verification proofs
const SESSION_SIGNING_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

export function getSigningSecret(): string {
  return SESSION_SIGNING_SECRET;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

export class SlidingRateLimiter {
  private buckets = new Map<string, BucketEntry>();

  allow(key: string, max: number, windowMs: number): boolean {
    const now = Date.now();
    const entry = this.buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (entry.count >= max) return false;
    entry.count += 1;
    return true;
  }

  cleanup() {
    const now = Date.now();
    for (const [k, v] of this.buckets.entries()) {
      if (now >= v.resetAt) this.buckets.delete(k);
    }
  }
}

export const sharedVerifyLimiter = new SlidingRateLimiter();
let activeVerifyCount = 0;
const MAX_VERIFY_CONCURRENCY = 12;

export function normalizeStudentId(rawId: string): string {
  return rawId
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
}

export function maskStudentId(rawId: string): string {
  const cleaned = rawId.replace(/\s+/g, '').trim();
  if (!cleaned) return 'Verified';
  if (cleaned.length <= 4) return `•••• ${cleaned}`;
  return `•••• ${cleaned.slice(-4)}`;
}

export function detectImageMimeFromMagicBytes(base64: string): string | null {
  try {
    const head = Buffer.from(base64.slice(0, 48), 'base64');
    if (head.length < 12) return null;
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
      return 'image/jpeg';
    }
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
      return 'image/png';
    }
    if (
      head.subarray(0, 4).toString('ascii') === 'RIFF' &&
      head.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'image/webp';
    }
    const gifSig = head.subarray(0, 6).toString('ascii');
    if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
      return 'image/gif';
    }
    if (head[0] === 0x42 && head[1] === 0x4d) {
      return 'image/bmp';
    }
    // ISO-BMFF container (HEIC, HEIF, AVIF)
    if (head.subarray(4, 8).toString('ascii') === 'ftyp') {
      const brand = head.subarray(8, 12).toString('ascii').toLowerCase();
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

export function signVerificationToken(payload: VerificationTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`vid:${encoded}`)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyVerificationToken(token: string): VerificationTokenPayload | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`vid:${encoded}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as VerificationTokenPayload;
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
  const envUrls = [
    extra?.appUrl,
    process.env.APP_URL,
    process.env.URL,
    process.env.DEPLOY_PRIME_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    process.env.VERCEL_BRANCH_URL ? `https://${process.env.VERCEL_BRANCH_URL}` : '',
    process.env.RENDER_EXTERNAL_URL,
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
  const extraOrigins = [process.env.ALLOWED_ORIGINS || '', extra?.allowedOrigins || ''].join(',');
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
  if (!originHeader) return true; // non-browser calls / health checks
  try {
    const parsedOrigin = new URL(originHeader);
    const originHost = parsedOrigin.host.toLowerCase();
    const originHostname = parsedOrigin.hostname.toLowerCase();

    const fwdHost = String(forwardedHostHeader || '').split(',')[0].trim().toLowerCase();
    const directHost = String(hostHeader || '').split(',')[0].trim().toLowerCase();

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
}): Promise<VerifyIdOutcome> {
  const { imageBase64, mimeType, clientIp, apiKey } = params;
  const resolvedApiKey = apiKey || process.env.GEMINI_API_KEY;

  if (!sharedVerifyLimiter.allow(`verify:${clientIp}`, 25, 10 * 60_000)) {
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

  activeVerifyCount += 1;
  try {
    const ai = new GoogleGenAI({
      apiKey: resolvedApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const currentYear = new Date().getFullYear();

    // Concise, ultra-fast prompt focusing strictly on name, ID, university, and study period
    const prompt = `Quickly read this Bangladesh university Student ID photo. Ignore any face/portrait photo completely.
Extract:
- isStudentIdCard (true if it shows a student ID card, digital student portal ID, or library/campus card)
- studentName (name printed on card, or "")
- studentId (ID / roll / registration number, or "")
- universityName (university or college name)
- department (department/program if shown, or "")
- studyPeriod (exact session / batch / valid-thru / expiry text printed, e.g. "2023-2027", "Batch 24", "Valid thru 2028")
- graduationYear (4-digit expected graduation or expiry year; if only admission year/session like 2023-24 is shown, add 4 years; 0 if unknown)
Current year is ${currentYear}. Be fast, accurate, and forgiving of camera angles/lighting.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: (finalMime === 'image/bmp' || finalMime === 'image/gif' ? 'image/jpeg' : finalMime) as
            | 'image/jpeg'
            | 'image/png'
            | 'image/webp'
            | 'image/heic'
            | 'image/heif',
          data: cleanBase64,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      store: false,
      // Minimal thinking for dramatically faster ID scan response
      generation_config: {
        thinking_level: 'minimal',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            isStudentIdCard: { type: 'boolean' },
            studentName: { type: 'string' },
            studentId: { type: 'string' },
            universityName: { type: 'string' },
            department: { type: 'string' },
            studyPeriod: { type: 'string' },
            graduationYear: { type: 'integer' },
            rejectionReason: { type: 'string' },
          },
          required: [
            'isStudentIdCard',
            'studentName',
            'studentId',
            'universityName',
            'department',
            'studyPeriod',
            'graduationYear',
            'rejectionReason',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return {
        status: 502,
        body: { error: 'Could not read the ID card photo. Please try a clearer angle.' },
      };
    }

    const parsed = JSON.parse(rawText) as {
      isStudentIdCard: boolean;
      studentName: string;
      studentId: string;
      universityName: string;
      department: string;
      studyPeriod: string;
      graduationYear: number;
      rejectionReason: string;
    };

    const matchedUni = matchBangladeshUniversity(parsed.universityName || '');
    const rawStudentId = (parsed.studentId || '').trim().slice(0, 40);
    const normalizedStudentId = normalizeStudentId(rawStudentId);
    const gradYear = Number(parsed.graduationYear) || 0;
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
        : 'Could not clearly read the university name on this ID.';
    } else if (!hasStudentId) {
      failureReason = 'Could not clearly read your Student ID / Roll number. Please hold the camera slightly closer.';
    } else if (gradYear > 0 && gradYear < currentYear) {
      failureReason = `The detected study period/graduation year (${gradYear}) appears expired for ${currentYear}.`;
    } else if (gradYear === 0) {
      failureReason = 'Could not detect your study period, batch, session, or validity date on this ID.';
    }

    const studyPeriod = (parsed.studyPeriod || '').trim().slice(0, 60) || (gradYear ? `Expected ${gradYear}` : '');

    const verificationToken = verified && matchedUni
      ? signVerificationToken({
          normalizedStudentId,
          rawStudentId: rawStudentId || normalizedStudentId,
          university: matchedUni.name,
          department: (parsed.department || '').trim().slice(0, 100),
          studyPeriod,
          graduationYear: gradYear,
          verified: true,
          exp: Date.now() + 20 * 60_000, // 20 min to finish setting password & nickname
        })
      : undefined;

    return {
      status: 200,
      body: {
        verified,
        isStudentIdCard: parsed.isStudentIdCard,
        studentName: (parsed.studentName || '').trim().slice(0, 80),
        rawStudentId: rawStudentId || normalizedStudentId,
        normalizedStudentId,
        detectedUniversityName: parsed.universityName || '',
        matchedUniversity: matchedUni,
        studentIdMasked: maskStudentId(normalizedStudentId || rawStudentId),
        hasStudentId,
        department: (parsed.department || '').trim().slice(0, 100),
        studyPeriod,
        graduationYear: gradYear,
        validThroughLabel: studyPeriod,
        isCurrentStudent,
        authenticityLevel: verified ? 'high' : parsed.isStudentIdCard ? 'medium' : 'low',
        authenticitySignals: [
          matchedUni ? 'University matched' : '',
          hasStudentId ? 'Student ID read' : '',
          isCurrentStudent ? 'Active study period' : '',
        ].filter(Boolean),
        failureReason,
        privacyNote: 'Your face and raw ID photo were never stored.',
        verificationToken,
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
  } finally {
    activeVerifyCount = Math.max(0, activeVerifyCount - 1);
  }
}

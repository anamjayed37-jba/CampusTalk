import { GoogleGenAI } from '@google/genai';
import { matchBangladeshUniversity } from '../shared/universities.ts';

export const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_IMAGE_BASE64_LENGTH = 11_000_000; // ~8 MB binary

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
const MAX_VERIFY_CONCURRENCY = 8;

export function maskStudentId(rawId: string): string {
  const cleaned = rawId.replace(/\s+/g, '').trim();
  if (!cleaned) return 'Verified';
  if (cleaned.length <= 4) return `•••• ${cleaned}`;
  return `•••• ${cleaned.slice(-4)}`;
}

export function hasValidImageMagicBytes(base64: string, mimeType: string): boolean {
  try {
    const sample = base64.replace(/\s+/g, '').slice(0, 32);
    const padded = sample.slice(0, Math.floor(sample.length / 4) * 4);
    const binary = atob(padded);
    if (binary.length < 12) return false;
    const head = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      head[i] = binary.charCodeAt(i);
    }
    if (mimeType === 'image/jpeg') {
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      return (
        head[0] === 0x89 &&
        head[1] === 0x50 &&
        head[2] === 0x4e &&
        head[3] === 0x47
      );
    }
    if (mimeType === 'image/webp') {
      const riff = String.fromCharCode(head[0], head[1], head[2], head[3]);
      const webp = String.fromCharCode(head[8], head[9], head[10], head[11]);
      return riff === 'RIFF' && webp === 'WEBP';
    }
    return false;
  } catch {
    return false;
  }
}

function readProcessEnv(name: string): string | undefined {
  if (typeof process !== 'undefined' && process.env) {
    return process.env[name];
  }
  return undefined;
}

function getAllowedHostnames(extraOverrides?: {
  appUrl?: string;
  allowedOrigins?: string;
}): Set<string> {
  const hosts = new Set<string>(['localhost', '127.0.0.1']);
  const vercelUrl = readProcessEnv('VERCEL_URL');
  const vercelBranchUrl = readProcessEnv('VERCEL_BRANCH_URL');
  const envUrls = [
    extraOverrides?.appUrl,
    readProcessEnv('APP_URL'),
    readProcessEnv('URL'),
    readProcessEnv('DEPLOY_PRIME_URL'),
    readProcessEnv('CF_PAGES_URL'),
    vercelUrl ? `https://${vercelUrl}` : '',
    vercelBranchUrl ? `https://${vercelBranchUrl}` : '',
    readProcessEnv('RENDER_EXTERNAL_URL'),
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
  const extra = [readProcessEnv('ALLOWED_ORIGINS') || '', extraOverrides?.allowedOrigins || ''].join(',');
  for (const part of extra.split(',')) {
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
  envOverrides?: { appUrl?: string; allowedOrigins?: string }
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

    const allowlist = getAllowedHostnames(envOverrides);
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
  const resolvedApiKey = (apiKey || readProcessEnv('GEMINI_API_KEY') || '').trim();

  if (!sharedVerifyLimiter.allow(`verify:${clientIp}`, 15, 10 * 60_000)) {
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
        error: 'Student ID verification service is not configured yet. Please add GEMINI_API_KEY in your host environment variables.',
      },
    };
  }

  if (typeof imageBase64 !== 'string' || typeof mimeType !== 'string') {
    return {
      status: 400,
      body: { error: 'Please provide a valid Student ID image.' },
    };
  }

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return {
      status: 400,
      body: { error: 'Only JPG, PNG, and WEBP images are supported.' },
    };
  }

  if (imageBase64.length < 100 || imageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
    return {
      status: 400,
      body: { error: 'Image size must be under 8 MB and clearly readable.' },
    };
  }

  const commaIdx = imageBase64.indexOf(',');
  const cleanBase64 = (commaIdx >= 0 ? imageBase64.slice(commaIdx + 1) : imageBase64).trim();
  if (!hasValidImageMagicBytes(cleanBase64, mimeType)) {
    return {
      status: 400,
      body: { error: 'The uploaded file does not appear to be a valid JPG, PNG, or WEBP image.' },
    };
  }

  activeVerifyCount += 1;
  try {
    const ai = new GoogleGenAI({
      apiKey: resolvedApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const currentYear = new Date().getFullYear();

    const prompt = `Inspect this photo carefully to determine whether it shows a genuine physical or digital university Student ID card from Bangladesh—even if the card is held slightly far away, tilted, in soft room lighting, or takes up only part of a wide frame.

PRIVACY RULES (STRICT):
- Do NOT examine, describe, analyze, or mention any human face, portrait photo, gender, skin tone, or physical appearance.
- Completely ignore the portrait photo box on the card.

READING & VERIFICATION RULES:
1. Zoom in mentally on the ID card text (even small or distant text) and ignore background surfaces like tables, keyboards, hands, or walls.
2. Determine if this image actually shows a university/college Student ID card (physical card, printed card, or digital student ID screen). Reject unrelated objects, random photos, memes, blank frames, or non-ID documents.
3. Read the FULL university/institution name printed on the card. If written in Bengali, translate it to its official English name (e.g., "ঢাকা বিশ্ববিদ্যালয়" -> "University of Dhaka"). If only an acronym/logo is legible (e.g., DU, BUET, NSU, BRACU, AIUB, IUB, AUST, UIU, EWU, DIU, JU, SUST, CUET, RUET, KUET), return that acronym or full name.
4. Read the Student ID / Roll / Registration number if visible.
5. Read the Department / Faculty / Program if visible (e.g., CSE, EEE, BBA, Economics, English, Law, Pharmacy).
6. Determine the expected graduation, expiry, or valid-through 4-digit year:
   - Use explicit "Valid thru", "Expiry", "Valid until", or "Expected graduation" year if printed.
   - If only a Session (e.g., "2022-23", "2023-2024"), Batch (e.g., "Batch 24", "22nd Batch"), Admission Semester (e.g., "Spring 2024", "Fall 2023", "Summer 2022"), or Issue Date (e.g., "Issue: 2024") is printed, estimate graduation year as admission/issue year + 4 for undergraduate (or + 2 if Master's/MBA/MSc/MA).
   - If a Bangladesh student ID number clearly begins with a 2-digit or 4-digit admission year (e.g., "23-51234-1" -> 2023, "2022-1-60-..." -> 2022, "24101..." -> 2024) and no explicit expiry date contradicts it, estimate admission year + 4.
   - Only return 0 if NO date, session, batch, semester, or year-coded ID is readable at all.
7. Authenticity signals: Look for official university logo/crest/seal, structured card layout, printed typography, barcode/QR/magnetic stripe, signature/registrar stamp, or laminated ID card edges. Set authenticityLevel to "high" or "medium" for real-looking cards even with imperfect camera distance or lighting; use "low" only for obviously fake, hand-drawn, or non-ID images.
8. Current year is ${currentYear}. Be accurate and fair.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
          data: cleanBase64,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            isStudentIdCard: {
              type: 'boolean',
              description: 'True if the image depicts a university or college student ID card.',
            },
            universityName: {
              type: 'string',
              description: 'Official English name or acronym of the university printed on the ID card.',
            },
            studentId: {
              type: 'string',
              description: 'Student ID, roll, or registration number if legible.',
            },
            department: {
              type: 'string',
              description: 'Department, faculty, or program name if visible on the card.',
            },
            graduationYear: {
              type: 'integer',
              description: 'Expected graduation, expiry, or valid-through 4-digit year (0 only if truly undeterminable).',
            },
            validThroughLabel: {
              type: 'string',
              description: 'Raw validity/session/semester text printed on the card (e.g. Valid thru 2028, Fall 2023, Session 2022-23).',
            },
            authenticityLevel: {
              type: 'string',
              enum: ['high', 'medium', 'low'],
              description: 'Card layout, official seal/crest, typography, and laminate cues.',
            },
            authenticitySignals: {
              type: 'array',
              items: { type: 'string' },
              description: 'Up to 4 short factual authenticity cues observed (no mention of face/photo).',
            },
            rejectionReason: {
              type: 'string',
              description: 'Short clear explanation if the card could not be verified.',
            },
          },
          required: [
            'isStudentIdCard',
            'universityName',
            'studentId',
            'department',
            'graduationYear',
            'validThroughLabel',
            'authenticityLevel',
            'authenticitySignals',
            'rejectionReason',
          ],
        },
      },
    });

    let rawText = (interaction.output_text || '').trim();
    if (!rawText && Array.isArray(interaction.steps)) {
      const textParts: string[] = [];
      for (const step of interaction.steps) {
        const s = step as { type?: string; text?: string; content?: Array<{ type?: string; text?: string }> };
        if (s.type === 'model_output') {
          if (typeof s.text === 'string' && s.text.trim()) textParts.push(s.text.trim());
          if (Array.isArray(s.content)) {
            for (const c of s.content) {
              if (c.type === 'text' && typeof c.text === 'string') textParts.push(c.text);
            }
          }
        }
      }
      rawText = textParts.join('\n').trim();
    }

    if (!rawText) {
      return {
        status: 502,
        body: { error: 'Could not read a response from the verification service. Please try scanning once more.' },
      };
    }

    // Safely strip markdown fences if wrapped
    const unwrapped = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const jsonStart = unwrapped.indexOf('{');
    const jsonEnd = unwrapped.lastIndexOf('}');
    const jsonSlice = jsonStart >= 0 && jsonEnd > jsonStart ? unwrapped.slice(jsonStart, jsonEnd + 1) : unwrapped;

    let parsed: {
      isStudentIdCard: boolean;
      universityName: string;
      studentId: string;
      department: string;
      graduationYear: number;
      validThroughLabel: string;
      authenticityLevel: 'high' | 'medium' | 'low';
      authenticitySignals: string[];
      rejectionReason: string;
    };
    try {
      parsed = JSON.parse(jsonSlice);
    } catch {
      return {
        status: 502,
        body: { error: 'Could not parse verification details from this photo. Please retry with the card flat inside the frame.' },
      };
    }

    const matchedUni = matchBangladeshUniversity(parsed.universityName || '');
    const gradYear = Number(parsed.graduationYear) || 0;
    const isCurrentStudent = gradYear > 0 && gradYear >= currentYear;
    const hasAuthenticity = parsed.authenticityLevel !== 'low';

    const verified = Boolean(
      parsed.isStudentIdCard &&
        matchedUni &&
        hasAuthenticity &&
        isCurrentStudent
    );

    let failureReason = '';
    if (!parsed.isStudentIdCard) {
      failureReason =
        parsed.rejectionReason || 'This image does not appear to be a valid university student ID card.';
    } else if (!matchedUni) {
      failureReason = parsed.universityName
        ? `"${parsed.universityName}" was not found in our Bangladesh university directory.`
        : 'Could not detect a recognized Bangladesh university name on this ID card. Try centering the card inside the wide frame.';
    } else if (gradYear > 0 && gradYear < currentYear) {
      failureReason = `The detected graduation or validity year (${gradYear}) appears to be expired for ${currentYear}.`;
    } else if (gradYear === 0) {
      failureReason = 'We recognized your university, but could not read a validity date, session, or year-coded Student ID. Try bringing the card slightly closer or checking lighting.';
    } else if (!hasAuthenticity) {
      failureReason =
        parsed.rejectionReason ||
        'Card authenticity cues (official crest, structured layout, printed details) could not be confirmed.';
    }

    return {
      status: 200,
      body: {
        verified,
        isStudentIdCard: parsed.isStudentIdCard,
        detectedUniversityName: parsed.universityName || '',
        matchedUniversity: matchedUni,
        studentIdMasked: maskStudentId(parsed.studentId || ''),
        hasStudentId: Boolean(parsed.studentId && parsed.studentId.trim().length > 0),
        department: (parsed.department || '').trim().slice(0, 100),
        graduationYear: gradYear,
        validThroughLabel: (parsed.validThroughLabel || '').trim().slice(0, 60),
        isCurrentStudent,
        authenticityLevel: parsed.authenticityLevel,
        authenticitySignals: Array.isArray(parsed.authenticitySignals)
          ? parsed.authenticitySignals.slice(0, 4)
          : [],
        failureReason,
        privacyNote: 'Your face and ID image were never stored or analyzed.',
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Student ID verification error:', message);
    if (
      message.includes('API_KEY_INVALID') ||
      message.includes('PERMISSION_DENIED') ||
      message.includes('API key not valid') ||
      message.includes('401') ||
      message.includes('403')
    ) {
      return {
        status: 502,
        body: { error: 'Verification API key is invalid or lacks permission. Please verify GEMINI_API_KEY in your host settings.' },
      };
    }
    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429') || message.includes('quota')) {
      return {
        status: 429,
        body: { error: 'Verification limit reached temporarily. Please wait a minute and try again.' },
      };
    }
    if (message.includes('INVALID_ARGUMENT') || message.includes('400')) {
      return {
        status: 400,
        body: { error: 'The verification service rejected this image format. Please retake or upload a JPG/PNG photo.' },
      };
    }
    if (message.includes('fetch failed') || message.includes('timeout') || message.includes('AbortError')) {
      return {
        status: 504,
        body: { error: 'Verification timed out while reading the image. Please check your connection and try again.' },
      };
    }
    return {
      status: 500,
      body: { error: `Verification service error (${message.slice(0, 110)}). Please try again.` },
    };
  } finally {
    activeVerifyCount = Math.max(0, activeVerifyCount - 1);
  }
}

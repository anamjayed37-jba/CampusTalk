import { isOriginAllowed, verifyStudentIdRequest } from '../src/server/verifyIdCore.ts';

interface VercelReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  socket?: { remoteAddress?: string };
}

interface VercelRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => VercelRes;
  json: (data: Record<string, unknown>) => void;
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const raw = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const origin = getHeader(req.headers, 'origin');
  const host = getHeader(req.headers, 'host');
  const fwdHost = getHeader(req.headers, 'x-forwarded-host');

  if (!isOriginAllowed(origin, host, fwdHost)) {
    return res.status(403).json({ error: 'Cross-origin verification requests are not allowed.' });
  }

  let parsedBody: Record<string, unknown> = {};
  if (typeof req.body === 'string') {
    try {
      parsedBody = JSON.parse(req.body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
  } else if (req.body && typeof req.body === 'object') {
    parsedBody = req.body as Record<string, unknown>;
  }

  const fwdFor = getHeader(req.headers, 'x-forwarded-for');
  const clientIp = fwdFor ? fwdFor.split(',')[0].trim() : req.socket?.remoteAddress || 'unknown';

  const outcome = await verifyStudentIdRequest({
    imageBase64: parsedBody.imageBase64,
    mimeType: parsedBody.mimeType,
    clientIp,
  });

  return res.status(outcome.status).json(outcome.body);
}

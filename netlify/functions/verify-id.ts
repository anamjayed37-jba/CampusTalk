import { isOriginAllowed, verifyStudentIdRequest } from '../../src/server/verifyIdCore.ts';

interface NetlifyEvent {
  httpMethod: string;
  headers: Record<string, string | undefined>;
  body: string | null;
  isBase64Encoded?: boolean;
}

function getHeader(headers: Record<string, string | undefined>, name: string): string | undefined {
  return headers[name] ?? headers[name.toLowerCase()];
}

export const handler = async (event: NetlifyEvent) => {
  const baseHeaders = {
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };

  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { ...baseHeaders, Allow: 'POST' },
      body: JSON.stringify({ error: 'Method not allowed' }),
    };
  }

  const origin = getHeader(event.headers, 'origin');
  const host = getHeader(event.headers, 'host');
  const fwdHost = getHeader(event.headers, 'x-forwarded-host');

  if (!isOriginAllowed(origin, host, fwdHost)) {
    return {
      statusCode: 403,
      headers: baseHeaders,
      body: JSON.stringify({ error: 'Cross-origin verification requests are not allowed.' }),
    };
  }

  let parsedBody: Record<string, unknown> = {};
  try {
    const raw = event.body
      ? event.isBase64Encoded
        ? Buffer.from(event.body, 'base64').toString('utf8')
        : event.body
      : '{}';
    parsedBody = JSON.parse(raw);
  } catch {
    return {
      statusCode: 400,
      headers: baseHeaders,
      body: JSON.stringify({ error: 'Invalid JSON request body.' }),
    };
  }

  const fwdFor = getHeader(event.headers, 'x-forwarded-for');
  const clientIp = fwdFor
    ? fwdFor.split(',')[0].trim()
    : getHeader(event.headers, 'x-nf-client-connection-ip') || 'unknown';

  const outcome = await verifyStudentIdRequest({
    imageBase64: parsedBody.imageBase64,
    mimeType: parsedBody.mimeType,
    clientIp,
  });

  return {
    statusCode: outcome.status,
    headers: baseHeaders,
    body: JSON.stringify(outcome.body),
  };
};

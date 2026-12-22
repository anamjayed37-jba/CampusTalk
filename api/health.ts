interface VercelReq {
  method?: string;
}

interface VercelRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => VercelRes;
  json: (data: Record<string, unknown>) => void;
}

export default function handler(_req: VercelReq, res: VercelRes) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ok: true, mode: 'serverless' });
}

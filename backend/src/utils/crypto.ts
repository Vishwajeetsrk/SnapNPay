import crypto from 'node:crypto';

export function newUuid(): string {
  return crypto.randomUUID();
}

export function newReimbursementId(timeZone = 'Asia/Kolkata'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const d = parts.replace(/-/g, '');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `RNP-${d}-${rand}`;
}

export function normalizeAppName(val: unknown): string {
  const s = String(val ?? '').trim();
  const lower = s.toLowerCase();
  if (!s || lower === 'null' || lower === 'undefined' || lower === '[object object]' || /^[\.\-_\s]+$/.test(s)) {
    return 'SnapNPay';
  }
  return s;
}

export function sanitizeHexColor(val: unknown, fallback = '#fdbf08'): string {
  const s = String(val ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : fallback;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  name?: string;
  sheetName?: string;
  driveFolderId?: string;
  notesFolderId?: string;
  defaultProject?: string;
  active?: boolean;
  iat: number;
  exp: number;
}

export function signJwt(payload: Omit<JwtPayload, 'iat' | 'exp'>, secret: string, ttlSeconds = 86400): string {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: JwtPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const bodyB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${headerB64}.${bodyB64}`).digest('base64url');
  return `${headerB64}.${bodyB64}.${sig}`;
}

export function verifyJwt(token: string, secret: string): JwtPayload | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [headerB64, bodyB64, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`${headerB64}.${bodyB64}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as JwtPayload;
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function hmacSignature(body: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

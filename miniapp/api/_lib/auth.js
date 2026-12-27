import crypto from 'crypto';
import { getEffectiveSecrets, unlockVaultWithMasterCode } from './vault.js';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://dwslead-miniapp.vercel.app',
  'https://web.telegram.org',
  'https://telegram.org'
];

const rateBuckets = new Map();

function cleanupRateBuckets() {
  const now = Date.now();
  if (rateBuckets.size < 2000) return;
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
}

export function getClientIp(req) {
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

export function checkRateLimit(req, bucketName = 'api', maxHits = 60, windowMs = 60000) {
  cleanupRateBuckets();
  const ip = getClientIp(req);
  const key = `${bucketName}:${ip}`;
  const now = Date.now();
  let entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(key, entry);
  }
  entry.count += 1;
  return {
    allowed: entry.count <= maxHits,
    remaining: Math.max(0, maxHits - entry.count),
    retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
  };
}

export function clearRateLimit(req, bucketName = 'auth_fail') {
  const ip = getClientIp(req);
  rateBuckets.delete(`${bucketName}:${ip}`);
}

export function getAllowedOrigins() {
  const list = [...DEFAULT_ALLOWED_ORIGINS];
  const envUrl = String(process.env.TELEGRAM_APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https:\/\//i.test(envUrl) && !list.includes(envUrl)) {
    list.push(envUrl);
  }
  if (!process.env.VERCEL) {
    list.push('http://localhost:3000', 'http://127.0.0.1:3000');
  }
  return list;
}

export function applySecurityHeaders(req, res) {
  const origin = String(req.headers?.origin || '').trim();
  const allowed = getAllowedOrigins();

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self)');
  res.setHeader('X-XSS-Protection', '0');
  if (process.env.VERCEL) {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }

  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else if (!origin && !process.env.VERCEL) {
    res.setHeader('Access-Control-Allow-Origin', 'http://localhost:3000');
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Telegram-Init-Data, X-DWS-Key');
}

function timingSafeCompareStrings(a, b) {
  const bufA = crypto.createHash('sha256').update(String(a || '')).digest();
  const bufB = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(bufA, bufB) && String(a || '').length === String(b || '').length;
}

function getMemberSigningKey() {
  const explicit = String(process.env.DWS_AUTH_SECRET || '').trim();
  if (explicit.length >= 24) {
    return crypto.createHash('sha256').update(`dws-member-v1:${explicit}`).digest();
  }
  const member = String(process.env.MEMBER_ACCESS_CODE || '').trim();
  const botTok = String(process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN || '').trim();
  const master = String(process.env.MASTER_ACCESS_CODE || '').trim();
  const seed = [member, botTok, master].filter(Boolean).join(':');
  if (!seed) return null;
  return crypto.createHmac('sha256', 'dws-member-signing-key-v1').update(seed).digest();
}

function getSigningKey(req = null, explicitSecrets = null) {
  const sec = explicitSecrets || getEffectiveSecrets(req);
  const explicit = String(sec.DWS_AUTH_SECRET || '').trim();
  if (explicit.length >= 24) {
    return crypto.createHash('sha256').update(`dws-v1:${explicit}`).digest();
  }
  const botTok = String(sec.TELEGRAM_BOT_TOKEN || '').trim();
  const master = String(process.env.MASTER_ACCESS_CODE || '').trim();
  const member = String(process.env.MEMBER_ACCESS_CODE || '').trim();
  const seed = [botTok, master, member].filter(Boolean).join(':');
  if (!seed) return null;
  return crypto.createHmac('sha256', 'dws-derived-auth-key-v1').update(seed).digest();
}

export function getOwnerTelegramIds(req = null, explicitSecrets = null) {
  const sec = explicitSecrets || getEffectiveSecrets(req);
  const set = new Set();
  if (sec.TELEGRAM_CHAT_ID) set.add(String(sec.TELEGRAM_CHAT_ID));
  const extra = String(process.env.ALLOWED_OWNER_TG_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const id of extra) set.add(id);
  return set;
}

export function isOwnerAccountAlias(rawKey, req = null) {
  const k = String(rawKey || '').trim().toLowerCase().replace(/^@+/, '');
  if (!k) return false;
  const ownerIds = getOwnerTelegramIds(req);
  if (ownerIds.has(k)) return true;
  for (const id of ownerIds) {
    if (k === `tg_${id}`) return true;
  }
  return k === 'absolutikdenchik' || k === 'zalizkodenis12';
}

export function canonicalizeAccountKey(rawKey, req = null) {
  const cleaned = String(rawKey || '').trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_.-]/g, '_');
  if (isOwnerAccountAlias(cleaned, req)) {
    return 'absolutikdenchik';
  }
  return cleaned;
}

export function verifyMasterCodeAndUnlock(inputCode) {
  const candidate = String(inputCode || '').trim();
  if (!candidate || candidate.length < 8) return null;

  // 1. Try unlocking AES-256-GCM vault (works both on Vercel without env vars & on PC!)
  const unlocked = unlockVaultWithMasterCode(candidate);
  if (unlocked) {
    return { ...unlocked, isMemberCode: false };
  }

  // 2. Fallback to process.env.MASTER_ACCESS_CODE if custom env code is set
  const envMaster = String(process.env.MASTER_ACCESS_CODE || '').trim();
  if (envMaster && envMaster.length >= 8 && timingSafeCompareStrings(candidate, envMaster)) {
    const sec = getEffectiveSecrets();
    return { secrets: sec, vaultKey: sec.vaultKey || '', isMemberCode: false };
  }
  return null;
}

export function verifyMemberAccessCode(inputCode) {
  const candidate = String(inputCode || '').trim();
  if (!candidate || candidate.length < 6) return null;
  const sec = getEffectiveSecrets();
  const envMember = String(process.env.MEMBER_ACCESS_CODE || sec.MEMBER_ACCESS_CODE || '').trim();
  if (envMember && envMember.length >= 6 && timingSafeCompareStrings(candidate, envMember)) {
    return { secrets: sec, vaultKey: '', isMemberCode: true };
  }
  return null;
}

export function verifyTelegramWebAppInitData(initDataRaw, req = null, maxAgeSec = 86400, explicitSecrets = null) {
  const raw = String(initDataRaw || '').trim();
  const sec = explicitSecrets || getEffectiveSecrets(req);
  const botToken = String(sec.TELEGRAM_BOT_TOKEN || '').trim();
  if (!raw || !botToken) return null;

  let params;
  try {
    params = new URLSearchParams(raw);
  } catch {
    return null;
  }

  const receivedHash = params.get('hash');
  if (!receivedHash || !/^[0-9a-f]{64}$/i.test(receivedHash)) return null;

  const authDate = Number(params.get('auth_date') || 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!authDate || authDate > nowSec + 300 || (nowSec - authDate) > maxAgeSec) {
    return null;
  }

  const pairs = [];
  for (const [k, v] of params.entries()) {
    if (k === 'hash') continue;
    pairs.push(`${k}=${v}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expectedHashHex = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const bufRecv = Buffer.from(receivedHash.toLowerCase(), 'hex');
  const bufExp = Buffer.from(expectedHashHex.toLowerCase(), 'hex');
  if (bufRecv.length !== bufExp.length || !crypto.timingSafeEqual(bufRecv, bufExp)) {
    return null;
  }

  let user = null;
  const userStr = params.get('user');
  if (userStr) {
    try {
      user = JSON.parse(userStr);
    } catch {
      return null;
    }
  }
  if (!user || !user.id) return null;

  return { user, authDate };
}

export function issueSessionToken({ sub, role = 'member', tgId = '', username = '', name = '' }, ttlSeconds = 30 * 86400, explicitSecrets = null) {
  const isOwner = role === 'owner';
  const key = isOwner ? getSigningKey(null, explicitSecrets) : getMemberSigningKey();
  if (!key) throw new Error('Server authentication secret is not configured');

  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1,
    sub: canonicalizeAccountKey(sub) || 'member_user',
    role: isOwner ? 'owner' : 'member',
    tgId: tgId ? String(tgId) : '',
    username: String(username || '').slice(0, 64),
    name: String(name || '').slice(0, 80),
    iat: nowSec,
    exp: nowSec + ttlSeconds
  };
  if (payload.sub === 'absolutikdenchik' && payload.role !== 'owner') {
    payload.sub = `member_${Date.now().toString(36)}`;
  }

  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto.createHmac('sha256', key).update(`dws1.${payloadB64}`).digest('base64url');
  return `dws1.${payloadB64}.${sigB64}`;
}

export function verifySessionToken(tokenRaw, req = null, explicitSecrets = null) {
  const token = String(tokenRaw || '').trim();
  if (!token.startsWith('dws1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [, payloadB64, sigB64] = parts;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || payload.v !== 1 || !payload.sub || !payload.exp || payload.exp < nowSec) {
    return null;
  }

  const key = payload.role === 'owner'
    ? getSigningKey(req, explicitSecrets)
    : getMemberSigningKey();
  if (!key) return null;

  const expectedSigB64 = crypto.createHmac('sha256', key).update(`dws1.${payloadB64}`).digest('base64url');
  const bufRecv = Buffer.from(sigB64, 'utf8');
  const bufExp = Buffer.from(expectedSigB64, 'utf8');
  if (bufRecv.length !== bufExp.length || !crypto.timingSafeEqual(bufRecv, bufExp)) {
    return null;
  }

  return payload;
}

export function authenticateRequest(req) {
  const sec = getEffectiveSecrets(req);

  // 1. Check Bearer signed session token
  const authHeader = String(req.headers?.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const rawToken = authHeader.slice(7).trim();
    const session = verifySessionToken(rawToken, req, sec);
    if (session) return { ...session, secrets: sec };
  }

  // 2. Check cryptographic Telegram WebApp initData header (owner seamless auth)
  const initDataHeader = req.headers?.['x-telegram-init-data'];
  if (initDataHeader) {
    const verified = verifyTelegramWebAppInitData(initDataHeader, req, 86400, sec);
    if (verified?.user?.id) {
      const tgIdStr = String(verified.user.id);
      const ownerIds = getOwnerTelegramIds(req, sec);
      if (ownerIds.has(tgIdStr)) {
        return {
          v: 1,
          sub: 'absolutikdenchik',
          role: 'owner',
          tgId: tgIdStr,
          username: verified.user.username ? `@${verified.user.username}` : '@absolutikdenchik',
          name: [verified.user.first_name, verified.user.last_name].filter(Boolean).join(' ') || 'Owner',
          secrets: sec
        };
      }
    }
  }

  return null;
}

export function verifyCronSecret(req) {
  const sec = getEffectiveSecrets(req);
  const cronSecret = String(sec.CRON_SECRET || '').trim();
  if (!cronSecret || cronSecret.length < 12) return false;
  const authHeader = String(req.headers?.authorization || '').trim();
  if (!authHeader.toLowerCase().startsWith('bearer ')) return false;
  const candidate = authHeader.slice(7).trim();
  return timingSafeCompareStrings(candidate, cronSecret);
}

export function requireAuth(req, res, options = {}) {
  const { ownerOnly = false, allowCron = false, rateBucket = 'api', maxHits = 90 } = options;
  applySecurityHeaders(req, res);

  const rl = checkRateLimit(req, rateBucket, maxHits, 60000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ success: false, error: 'Too many requests. Please slow down.' });
    return null;
  }

  if (allowCron && verifyCronSecret(req)) {
    return { v: 1, sub: 'cron', role: 'owner', isCron: true, secrets: getEffectiveSecrets(req) };
  }

  const session = authenticateRequest(req);
  if (!session) {
    res.status(401).json({ success: false, error: 'Unauthorized: valid session or Telegram authentication required' });
    return null;
  }

  if (ownerOnly && session.role !== 'owner') {
    res.status(403).json({ success: false, error: 'Forbidden: owner privileges required' });
    return null;
  }

  return session;
}

export function expressRequireAuth(options = {}) {
  return (req, res, next) => {
    if (req.method === 'OPTIONS') {
      applySecurityHeaders(req, res);
      return res.status(200).end();
    }
    const session = requireAuth(req, res, options);
    if (!session) return;
    req.authSession = session;
    next();
  };
}

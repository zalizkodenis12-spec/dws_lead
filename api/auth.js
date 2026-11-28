import {
  applySecurityHeaders,
  checkRateLimit,
  clearRateLimit,
  verifyMasterCode,
  verifyTelegramWebAppInitData,
  getOwnerTelegramIds,
  canonicalizeAccountKey,
  issueSessionToken,
  authenticateRequest
} from '../backend/security/auth.js';

export default async function handler(req, res) {
  applySecurityHeaders(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // GET /api/auth -> validate existing token or cryptographic Telegram WebApp initData
  if (req.method === 'GET') {
    const rl = checkRateLimit(req, 'auth_check', 40, 60000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ success: false, error: 'Забагато запитів. Спробуйте пізніше.' });
    }

    const existing = authenticateRequest(req);
    if (!existing) {
      return res.status(401).json({ success: false, authenticated: false });
    }

    // Issue fresh signed token if authenticated via live Telegram initData
    let token = '';
    const authHeader = String(req.headers?.authorization || '').trim();
    if (authHeader.toLowerCase().startsWith('bearer ') && authHeader.slice(7).trim().startsWith('dws1.')) {
      token = authHeader.slice(7).trim();
    } else {
      token = issueSessionToken({
        sub: existing.sub,
        role: existing.role,
        tgId: existing.tgId,
        username: existing.username,
        name: existing.name
      });
    }

    return res.status(200).json({
      success: true,
      authenticated: true,
      token,
      accountKey: existing.sub,
      accountUser: existing.username || (existing.role === 'owner' ? '@absolutikdenchik' : `@${existing.sub}`),
      accountName: existing.name || (existing.role === 'owner' ? 'Денис Залізко' : 'Спеціаліст'),
      role: existing.role
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  // Strict brute-force protection: max 5 attempts per 15 minutes per IP
  const failLimit = checkRateLimit(req, 'auth_fail', 5, 15 * 60 * 1000);
  if (!failLimit.allowed) {
    res.setHeader('Retry-After', String(failLimit.retryAfterSec));
    return res.status(429).json({
      success: false,
      error: `Тимчасове блокування через перевищення спроб. Спробуйте через ${Math.ceil(failLimit.retryAfterSec / 60)} хв.`
    });
  }

  try {
    const { code, initData, clientKey, clientName, clientUser } = req.body || {};
    const headerInitData = req.headers?.['x-telegram-init-data'] || initData || '';
    const verifiedTg = headerInitData ? verifyTelegramWebAppInitData(headerInitData) : null;
    const ownerIds = getOwnerTelegramIds();

    // Case 1: Cryptographically verified owner opening inside Telegram Mini App without needing code
    if (verifiedTg?.user?.id && ownerIds.has(String(verifiedTg.user.id)) && !code) {
      clearRateLimit(req, 'auth_fail');
      const fullName = [verifiedTg.user.first_name, verifiedTg.user.last_name].filter(Boolean).join(' ') || 'Денис Залізко';
      const handle = verifiedTg.user.username ? `@${verifiedTg.user.username}` : '@absolutikdenchik';
      const token = issueSessionToken({
        sub: 'absolutikdenchik',
        role: 'owner',
        tgId: String(verifiedTg.user.id),
        username: handle,
        name: fullName
      });
      return res.status(200).json({
        success: true,
        token,
        accountKey: 'absolutikdenchik',
        accountUser: '@absolutikdenchik',
        accountName: fullName,
        role: 'owner',
        message: 'Доступ власника підтверджено через Telegram'
      });
    }

    // Case 2: Master Access Code login (required for browser/PWA or non-owner Telegram users)
    if (!process.env.MASTER_ACCESS_CODE || String(process.env.MASTER_ACCESS_CODE).trim().length < 8) {
      return res.status(503).json({
        success: false,
        error: 'Сервер не налаштовано: додайте MASTER_ACCESS_CODE у змінні середовища.'
      });
    }

    if (!code || !verifyMasterCode(code)) {
      return res.status(401).json({ success: false, error: 'Невірний секретний код доступу' });
    }

    clearRateLimit(req, 'auth_fail');

    let role = 'member';
    let accountKey = '';
    let accountName = 'Спеціаліст';
    let accountUser = '';
    let tgId = '';

    if (verifiedTg?.user?.id) {
      tgId = String(verifiedTg.user.id);
      if (ownerIds.has(tgId)) {
        role = 'owner';
        accountKey = 'absolutikdenchik';
        accountName = [verifiedTg.user.first_name, verifiedTg.user.last_name].filter(Boolean).join(' ') || 'Денис Залізко';
        accountUser = '@absolutikdenchik';
      } else {
        role = 'member';
        const cleanTgUser = verifiedTg.user.username ? String(verifiedTg.user.username).toLowerCase().replace(/[^a-z0-9_]/g, '') : '';
        accountKey = cleanTgUser || `tg_${tgId}`;
        if (accountKey === 'absolutikdenchik' || accountKey === 'zalizkodenis12') {
          accountKey = `tg_${tgId}`;
        }
        accountName = [verifiedTg.user.first_name, verifiedTg.user.last_name].filter(Boolean).join(' ') || `Користувач #${tgId}`;
        accountUser = verifiedTg.user.username ? `@${verifiedTg.user.username}` : `@${accountKey}`;
      }
    } else {
      // Standalone desktop / browser login authenticated by secret MASTER_ACCESS_CODE
      const requestedClean = canonicalizeAccountKey(clientKey || '');
      if (!requestedClean || requestedClean === 'absolutikdenchik' || requestedClean.startsWith('dev_')) {
        role = 'owner';
        accountKey = 'absolutikdenchik';
        accountName = 'Денис Залізко';
        accountUser = '@absolutikdenchik';
      } else {
        role = 'member';
        accountKey = requestedClean;
        accountName = String(clientName || 'Спеціаліст').slice(0, 64);
        accountUser = String(clientUser || `@${requestedClean}`).slice(0, 64);
      }
    }

    const token = issueSessionToken({
      sub: accountKey,
      role,
      tgId,
      username: accountUser,
      name: accountName
    });

    return res.status(200).json({
      success: true,
      token,
      accountKey,
      accountUser,
      accountName,
      role,
      message: 'Доступ підтверджено'
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Помилка перевірки доступу' });
  }
}

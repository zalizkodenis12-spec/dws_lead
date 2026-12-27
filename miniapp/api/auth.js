import {
  applySecurityHeaders,
  checkRateLimit,
  clearRateLimit,
  verifyMasterCodeAndUnlock,
  verifyMemberAccessCode,
  verifyTelegramWebAppInitData,
  getOwnerTelegramIds,
  canonicalizeAccountKey,
  issueSessionToken,
  authenticateRequest
} from './_lib/auth.js';
import { getEffectiveSecrets } from './_lib/vault.js';

export default async function handler(req, res) {
  applySecurityHeaders(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method === 'GET') {
    const rl = checkRateLimit(req, 'auth_check', 45, 60000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ success: false, error: 'Забагато запитів. Спробуйте пізніше.' });
    }

    const existing = authenticateRequest(req);
    if (!existing) {
      return res.status(401).json({ success: false, authenticated: false });
    }

    const sec = existing.secrets || getEffectiveSecrets(req);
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
      }, 30 * 86400, sec);
    }

    return res.status(200).json({
      success: true,
      authenticated: true,
      token,
      vaultKey: existing.role === 'owner' ? (sec.vaultKey || '') : '',
      accountKey: existing.sub,
      accountUser: existing.username || (existing.role === 'owner' ? '@absolutikdenchik' : `@${existing.sub}`),
      accountName: existing.name || (existing.role === 'owner' ? 'Денис Залізко' : 'Спеціаліст'),
      role: existing.role
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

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
    const preSec = getEffectiveSecrets(req);

    // Case 1: Cryptographically verified owner via Telegram initData (when vault is already unlocked via X-DWS-Key or local .env)
    if (!code && preSec.TELEGRAM_BOT_TOKEN) {
      const verifiedTg = headerInitData ? verifyTelegramWebAppInitData(headerInitData, req, 86400, preSec) : null;
      const ownerIds = getOwnerTelegramIds(req, preSec);
      if (verifiedTg?.user?.id && ownerIds.has(String(verifiedTg.user.id))) {
        clearRateLimit(req, 'auth_fail');
        const fullName = [verifiedTg.user.first_name, verifiedTg.user.last_name].filter(Boolean).join(' ') || 'Денис Залізко';
        const handle = verifiedTg.user.username ? `@${verifiedTg.user.username}` : '@absolutikdenchik';
        const token = issueSessionToken({
          sub: 'absolutikdenchik',
          role: 'owner',
          tgId: String(verifiedTg.user.id),
          username: handle,
          name: fullName
        }, 30 * 86400, preSec);
        return res.status(200).json({
          success: true,
          token,
          vaultKey: preSec.vaultKey || '',
          accountKey: 'absolutikdenchik',
          accountUser: '@absolutikdenchik',
          accountName: fullName,
          role: 'owner',
          message: 'Доступ власника підтверджено'
        });
      }
    }

    // Case 2: Master Access Code OR separate Member Access Code (for friends/team)
    if (!code) {
      return res.status(401).json({ success: false, error: 'Введіть секретний код доступу' });
    }

    const unlocked = verifyMasterCodeAndUnlock(code) || verifyMemberAccessCode(code);
    if (!unlocked) {
      return res.status(401).json({ success: false, error: 'Невірний секретний код доступу' });
    }
    const isMemberOnlyLogin = Boolean(unlocked.isMemberCode);

    clearRateLimit(req, 'auth_fail');
    const sec = { ...getEffectiveSecrets(req), ...(unlocked.secrets || {}) };
    const verifiedTg = headerInitData ? verifyTelegramWebAppInitData(headerInitData, req, 86400, sec) : null;
    const ownerIds = getOwnerTelegramIds(req, sec);

    let role = 'member';
    let accountKey = '';
    let accountName = 'Спеціаліст';
    let accountUser = '';
    let tgId = '';

    if (verifiedTg?.user?.id) {
      tgId = String(verifiedTg.user.id);
      if (!isMemberOnlyLogin && ownerIds.has(tgId)) {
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
    } else if (isMemberOnlyLogin) {
      // Friend/team code in regular browser: NEVER grant owner privileges!
      role = 'member';
      const requestedClean = canonicalizeAccountKey(clientKey || '', req);
      accountKey = (requestedClean && requestedClean !== 'absolutikdenchik' && requestedClean !== 'zalizkodenis12')
        ? requestedClean
        : `member_${Date.now().toString(36)}`;
      accountName = String(clientName || 'Спеціаліст').slice(0, 64);
      accountUser = String(clientUser || `@${accountKey}`).slice(0, 64);
    } else {
      const requestedClean = canonicalizeAccountKey(clientKey || '', req);
      if (!requestedClean || requestedClean === 'absolutikdenchik' || requestedClean.startsWith('dev_') || requestedClean.startsWith('guest_')) {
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
    }, 30 * 86400, sec);

    return res.status(200).json({
      success: true,
      token,
      vaultKey: role === 'owner' ? (unlocked.vaultKey || sec.vaultKey || '') : '',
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

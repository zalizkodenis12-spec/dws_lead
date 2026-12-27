/**
 * DWS Lead — Hardened Telegram Bot Service & Anti-Hijack Watchdog
 * Strict owner-only access, zero hardcoded secrets, and active Menu Button / Webhook integrity protection.
 */

import dotenv from 'dotenv';
import { db } from './db/db.js';

dotenv.config();

const TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN || '').trim();
const RAW_APP_URL = String(process.env.TELEGRAM_APP_URL || process.env.WEBAPP_URL || 'https://dwslead-miniapp.vercel.app').trim().replace(/\/+$/, '');
const APP_URL = RAW_APP_URL.includes('?') ? RAW_APP_URL : `${RAW_APP_URL}/?v=4.9.1`;
const ADMIN_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || process.env.CHAT_ID || '').trim();

const ALLOWED_CHAT_IDS = new Set(
  [ADMIN_CHAT_ID, ...(String(process.env.ALLOWED_OWNER_TG_IDS || '').split(','))]
    .map(s => String(s || '').trim())
    .filter(Boolean)
);

const ALLOWED_WEBAPP_HOST = (() => {
  try {
    return new URL(RAW_APP_URL).hostname.toLowerCase();
  } catch {
    return 'dwslead-miniapp.vercel.app';
  }
})();

if (!TOKEN) {
  console.log('[DWS Lead Bot] TELEGRAM_BOT_TOKEN is not set in .env — bot disabled.');
}

async function tgRequest(method, payload = {}, timeoutMs = 35000) {
  if (!TOKEN) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(timer);
    return await res.json();
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') return null;
    if (method !== 'getUpdates') {
      console.warn(`[DWS Lead Bot] Telegram API error (${method}):`, err.message);
    }
    return null;
  }
}

function isUrlTrustedApp(candidateUrl) {
  if (!candidateUrl || typeof candidateUrl !== 'string') return false;
  try {
    const parsed = new URL(candidateUrl);
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === ALLOWED_WEBAPP_HOST;
  } catch {
    return false;
  }
}

export async function setupMenuButton() {
  if (!TOKEN || !/^https:\/\//i.test(APP_URL)) return;

  // Set global menu button to trusted Mini App URL
  await tgRequest('setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'DWS Lead',
      web_app: { url: APP_URL }
    }
  });

  // Explicitly pin owner chat menu button as well
  if (ADMIN_CHAT_ID) {
    await tgRequest('setChatMenuButton', {
      chat_id: Number(ADMIN_CHAT_ID),
      menu_button: {
        type: 'web_app',
        text: 'DWS Lead',
        web_app: { url: APP_URL }
      }
    });
  }
}

let lastHijackAlertAt = 0;

/**
 * Active Anti-Hijack Integrity Watchdog:
 * Continuously verifies Webhook & Menu Button have not been tampered with by external actors.
 */
export async function enforceBotIntegrity() {
  if (!TOKEN || !/^https:\/\//i.test(APP_URL)) return;

  try {
    const wh = await tgRequest('getWebhookInfo', {}, 10000);
    const whUrl = String(wh?.result?.url || '').trim();
    if (whUrl && !isUrlTrustedApp(whUrl)) {
      console.warn(`[DWS Security] Blocked unauthorized webhook URL: ${whUrl}`);
      await tgRequest('deleteWebhook', { drop_pending_updates: true }, 10000);
      await alertSecurityIncident(`Виявлено та заблоковано сторонній Webhook: ${whUrl}. Рекомендується виконати /revoke токена в @BotFather.`);
    }

    const gm = await tgRequest('getChatMenuButton', {}, 10000);
    const gmUrl = gm?.result?.web_app?.url || '';
    if (gm?.result?.type === 'web_app' && !isUrlTrustedApp(gmUrl)) {
      console.warn(`[DWS Security] Blocked unauthorized Menu Button URL: ${gmUrl}`);
      await setupMenuButton();
      await alertSecurityIncident(`Виявлено та автоматично очищено спробу підміни кнопки меню бота (${gmUrl}). Перевипустіть токен у @BotFather (/revoke).`);
    } else if (gm?.result?.type !== 'web_app') {
      await setupMenuButton();
    }

    // Protect bot name, description & short description against token-leak spam hijacks
    const EXPECTED_NAME = 'DWSlead';
    const EXPECTED_SHORT = 'DWS Lead — пошук замовлень, CRM та аналітика.';
    const EXPECTED_DESC = 'DWS Lead — закрита система пошуку заявок, CRM, фінансової аналітики та аудиту маркетплейсів від DenisWeb Studio.';

    const [curName, curShort, curDesc] = await Promise.all([
      tgRequest('getMyName', {}, 8000),
      tgRequest('getMyShortDescription', {}, 8000),
      tgRequest('getMyDescription', {}, 8000)
    ]);

    const spamRx = /(?:porn|porno|порно|sex|секс|casino|казино|18\+|t\.me\/(?!dwslead_bot)|http)/i;
    const foundName = String(curName?.result?.name || '');
    const foundShort = String(curShort?.result?.short_description || '');
    const foundDesc = String(curDesc?.result?.description || '');

    if (spamRx.test(foundName) || (foundName && foundName !== EXPECTED_NAME)) {
      await tgRequest('setMyName', { name: EXPECTED_NAME }, 8000);
      await alertSecurityIncident(`Виявлено та скинуто підміну назви бота («${foundName}»). ОБОВʼЯЗКОВО виконайте /revoke токена у @BotFather!`);
    }
    if (spamRx.test(foundShort)) {
      await tgRequest('setMyShortDescription', { short_description: EXPECTED_SHORT }, 8000);
      await alertSecurityIncident(`Виявлено та видалено спам у короткому описі бота! ОБОВʼЯЗКОВО виконайте /revoke токена у @BotFather!`);
    }
    if (spamRx.test(foundDesc)) {
      await tgRequest('setMyDescription', { description: EXPECTED_DESC }, 8000);
      await alertSecurityIncident(`Виявлено та видалено спам в описі бота! ОБОВʼЯЗКОВО виконайте /revoke токена у @BotFather!`);
    }
  } catch (err) {
    console.warn('[DWS Security] Integrity check warning:', err.message);
  }
}

async function alertSecurityIncident(details) {
  if (!TOKEN || !ADMIN_CHAT_ID) return;
  const now = Date.now();
  if (now - lastHijackAlertAt < 5 * 60 * 1000) return;
  lastHijackAlertAt = now;

  await tgRequest('sendMessage', {
    chat_id: ADMIN_CHAT_ID,
    text: `<b>DWS Security Захист</b>\n\n${details}`,
    parse_mode: 'HTML'
  }, 10000);
}

export async function sendLeadNotification() {
  return;
}

export async function sendDailyLeadsSummary() {
  if (!TOKEN || !ADMIN_CHAT_ID) return;

  const allLeads = db.getLeads() || [];
  const nowKyivDate = new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

  const todayLeads = allLeads.filter(l => {
    if (!l.date) return true;
    const dStr = new Intl.DateTimeFormat('uk-UA', {
      timeZone: 'Europe/Kyiv',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(l.date));
    return dStr === nowKyivDate;
  });

  const count = todayLeads.length > 0 ? todayLeads.length : allLeads.length;
  const text = `<b>Підсумок дня від DWS Lead</b>\n\n` +
    `Сьогодні прийшло та відібрано <b>${count}</b> актуальних лідів.\n\n` +
    `Натисніть кнопку нижче, щоб переглянути всі заявки.`;

  await tgRequest('sendMessage', {
    chat_id: ADMIN_CHAT_ID,
    text,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: 'Відкрити DWSlead', web_app: { url: APP_URL } }]]
    }
  });
}

let lastDailySummaryDate = '';
function startDailySummaryScheduler() {
  setInterval(() => {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Kyiv',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now);

    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const dateKey = `${map.year}-${map.month}-${map.day}`;
    const hour = parseInt(map.hour, 10);
    const minute = parseInt(map.minute, 10);

    if (hour === 23 && minute === 0 && lastDailySummaryDate !== dateKey) {
      lastDailySummaryDate = dateKey;
      sendDailyLeadsSummary().catch(() => {});
    }
  }, 30 * 1000);
}

const WEBAPP_BUTTON_URL = /^https:\/\//i.test(APP_URL) ? APP_URL : 'https://dwslead-miniapp.vercel.app/';

export async function handleTelegramUpdate(update) {
  if (!update || !update.message || !update.message.text) return;
  const chatId = String(update.message.chat?.id || '');
  const fromId = String(update.message.from?.id || '');

  // Strict owner-only lock: strangers cannot interact with or subscribe to the private bot
  if (!ALLOWED_CHAT_IDS.has(chatId) && !ALLOWED_CHAT_IDS.has(fromId)) {
    return;
  }

  const text = update.message.text.trim();
  if (text.startsWith('/start')) {
    await tgRequest('sendMessage', {
      chat_id: chatId,
      text: `Привіт, це <b>DWS Lead</b> — закрита система лідогенерації та CRM DenisWeb Studio.`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: 'Відкрити DWSlead', web_app: { url: WEBAPP_BUTTON_URL } }]]
      }
    });
  }
}

export async function sendScanReport(result, title = 'Звіт DWS Lead') {
  if (!TOKEN || !ADMIN_CHAT_ID || !result) return false;
  const lines = [`<b>${title}</b>`, ''];
  lines.push(`Нових заявок: <b>${result.newLeads || 0}</b>`);
  lines.push(`• Telegram-канали (${result.scanned || 0}): ${result.telegramNew || 0}`);
  for (const [name, s] of Object.entries(result.exchanges || {})) {
    lines.push(`• ${name}: ${s.new} нових (знайдено ${s.found})`);
  }
  const total = (db.getLeads() || []).length;
  lines.push('', `Всього в базі: ${total}`);

  const res = await tgRequest('sendMessage', {
    chat_id: ADMIN_CHAT_ID,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: 'Відкрити DWSlead', web_app: { url: WEBAPP_BUTTON_URL } }]]
    }
  });
  return !!(res && res.ok);
}

let offset = 0;
async function pollUpdates() {
  if (!TOKEN) return;
  let nextDelay = 1500;
  try {
    const res = await tgRequest('getUpdates', { offset, timeout: 25 }, 35000);
    if (res && res.ok && Array.isArray(res.result)) {
      for (const update of res.result) {
        offset = update.update_id + 1;
        await handleTelegramUpdate(update);
      }
    } else if (res && !res.ok && res.error_code === 409) {
      const wh = await tgRequest('getWebhookInfo', {}, 8000);
      const whUrl = String(wh?.result?.url || '').trim();
      if (whUrl && isUrlTrustedApp(whUrl)) {
        // Legitimate production webhook is active on Vercel — stop local polling
        console.log('[DWS Lead Bot] Trusted Vercel webhook active — local polling paused.');
        return;
      }
      // Unauthorized webhook or competing rogue poller: clear webhook and continue defending
      if (whUrl) {
        await tgRequest('deleteWebhook', { drop_pending_updates: true }, 8000);
      }
      nextDelay = 5000;
    }
  } catch {
    nextDelay = 5000;
  }
  setTimeout(pollUpdates, nextDelay);
}

if (TOKEN && !process.env.VERCEL) {
  setupMenuButton().then(() => enforceBotIntegrity());
  setInterval(() => {
    enforceBotIntegrity().catch(() => {});
  }, 45 * 1000);
  pollUpdates();
  startDailySummaryScheduler();
  console.log('[DWS Lead Bot] Hardened bot service & Anti-Hijack Watchdog active.');
}

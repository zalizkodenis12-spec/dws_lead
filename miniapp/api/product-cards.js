/**
 * DWS Lead — Product Cards / Content Manager Lead & Store Scraper Engine
 * Self-contained serverless & Express module (Local, Vercel, Render).
 *
 * Mode 1 (GET /api/product-cards):
 *   Real live vacancies & one-off orders for product card filling / content management
 *   across UA (Freelancehunt, Freelance.ua, Djinni, 16+ active Telegram job channels, DWS Lead TG superchats)
 *   and Global (Remotive, Jobicy, Himalayas, RemoteOK, WeWorkRemotely, WorkingNomads).
 *
 * Mode 2 (POST /api/product-cards { action: 'search-clients', ... }):
 *   Real live store / supplier / agency finder:
 *   - prom_ua: Prom.ua live Apollo JSON seller extractor + real store phone/TG/Viber/IG scraping
 *   - ua_stores: UA e-commerce stores & Horoshop/OpenCart/Zakupka (Google Places + website contact & CMS detector + Prom fallback)
 *   - wholesale_ua: Ukrainian wholesale suppliers & importers (retainer 15-20k UAH/mo)
 *   - shopify_global: Western Shopify / WooCommerce stores & White-Label agencies (Google Places + website CMS & email extractor)
 *
 * AI (POST /api/product-cards { action: 'ai-offer', ... }):
 *   DenisWeb Studio agency-positioned outreach generator (UA + EN, 5 free test cards offer).
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { requireAuth, applySecurityHeaders } from './_lib/auth.js';
import { assertSafeExternalUrl } from './_lib/ssrfGuard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const USD_TO_UAH = 45.3;

const JOBS_CACHE_TTL_MS = 4 * 60 * 1000;
let jobsCache = null;
let jobsCacheAt = 0;

const STORE_PAGE_CACHE_TTL_MS = 10 * 60 * 1000;
const evoSearchCache = new Map();
const storeEnrichCache = new Map();

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------
function decodeHtml(str = '') {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function stripTags(html = '') {
  return decodeHtml(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function safeIsoDate(val) {
  if (!val) return new Date().toISOString();
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function normalizeUaPhone(raw) {
  if (!raw) return '';
  let d = String(raw).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0') && d.length === 10) d = '38' + d;
  if (d.length === 9 && /^[56789]/.test(d)) d = '380' + d;
  if (!d.startsWith('380') || d.length !== 12) return '';
  if (/^3800000/.test(d) || /^3809999999/.test(d)) return '';
  return '+' + d;
}

function hashId(prefix, str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${prefix}-${(h >>> 0).toString(36)}`;
}

// ---------------------------------------------------------------------------
// Classifier & Budget Extractor
// ---------------------------------------------------------------------------
const PLATFORM_RULES = [
  { id: 'rozetka', label: 'Rozetka', rx: /\b(?:rozetka|розетк\w*)\b/i },
  { id: 'prom', label: 'Prom.ua', rx: /\b(?:prom\.ua|пром\.?юа|на\s+пром|для\s+пром)\b/i },
  { id: 'horoshop', label: 'Хорошоп', rx: /\b(?:хорошоп|horoshop)\b/i },
  { id: 'zakupka', label: 'Zakupka', rx: /\b(?:zakupka|закупк\w*)\b/i },
  { id: 'bigl', label: 'Bigl.ua', rx: /\b(?:bigl\.?ua|бігл|бигл)\b/i },
  { id: 'shafa', label: 'Shafa', rx: /\b(?:shafa|шаф[аиу])\b/i },
  { id: 'olx', label: 'OLX', rx: /\b(?:olx|олх)\b/i },
  { id: 'opencart', label: 'OpenCart', rx: /\b(?:opencart|опенкарт)\b/i },
  { id: 'shopify', label: 'Shopify', rx: /\b(?:shopify|шопіфай|шопифай)\b/i },
  { id: 'woocommerce', label: 'WooCommerce', rx: /\b(?:woocommerce|woo\s*commerce|вукомерс)\b/i },
  { id: 'amazon', label: 'Amazon', rx: /\b(?:amazon|амазон|fba|flat\s*file|seller\s*central)\b/i },
  { id: 'ebay', label: 'eBay', rx: /\b(?:ebay|ібей|ибей)\b/i },
  { id: 'etsy', label: 'Etsy', rx: /\b(?:etsy|етсі|этси)\b/i }
];

const UA_RELEVANT_RX = /(?:картк\w*\s+товар|карточ\w*\s+товар|заповнен\w*\s+карто?к|заполнен\w*\s+карто?к|веден\w*\s+карто?к|веденн\w*\s+карто?к|наповнен\w*\s+(?:інтернет[\s-]*магазин|магазин|каталог|товар|карто?к)|наполнен\w*\s+(?:интернет[\s-]*магазин|магазин|каталог|товар|карто?к)|додаван\w*\s+товар|добавлен\w*\s+товар|добавлять\s+товар|додавати\s+товар|заливк\w*\s+товар|заливать\s+товар|заповнен\w*\s+(?:товар|карто?к|каталог)|заполнен\w*\s+(?:товар|карто?к|каталог)|імпорт\s+товар|импорт\s+товар|вигрузк\w*\s+товар|выгрузк\w*\s+товар|товарн\w*\s+позиц|публікац\w*\s+оголошен|публикац\w*\s+объявлен|розміщен\w*\s+оголошен|размещен\w*\s+объявлен|менеджер\s+(?:по\s+)?маркетплейс|менеджер\s+(?:rozetka|розетк|prom\.ua|хорошоп|olx|etsy|amazon|ebay)|робот\w*\s+з\s+маркетплейс|работ\w*\s+с\s+маркетплейс|адміністратор\s+інтернет[\s-]*магазин|администратор\s+интернет[\s-]*магазин|(?:прайс[\s-]*лист|yml[\s/]*xml|csv|фід\w*|фид\w*).*(?:товар|каталог|rozetka|prom|хорошоп|opencart|shopify))/i;

const UA_CONTENT_ECOMM_RX = /(?:контент[\s-]*менеджер|content\s*manager|категорійн\w*\s+менеджер|категорийн\w*\s+менеджер|e[\s-]*commerce\s+(?:manager|specialist|менеджер|спеціаліст))/i;
const UA_ECOMM_CONTEXT_RX = /(?:картк\w*\s+товар|карточ\w*\s+товар|заповнен\w*\s+карто?к|заполнен\w*\s+карто?к|#заповненнякарток|наповнен\w*\s+(?:сайт|магазин|каталог|товар)|наполнен\w*\s+(?:сайт|магазин|каталог|товар)|прайс[\s-]*лист|yml|xml|csv|rozetka|розетк|prom\.ua|хорошоп|horoshop|opencart|shopify|woocommerce|\bolx\b|олх|amazon|ebay|etsy|інтернет[\s-]*магазин|интернет[\s-]*магазин|маркетплейс|оголошен|объявлен|товарн\w*\s+позиц|залишк\w*\s+товар)/i;

const GLOBAL_RELEVANT_RX = /(?:product\s+(?:listing|upload|uploading|data\s+entry|catalog|catalogue|merchandis\w*)|bulk\s+product\s+upload|csv\s+(?:product|catalog)\s+(?:import|upload)|shopify\s+(?:product|catalog|listing|store\s+manager|merchandis\w*)|woocommerce\s+(?:product|catalog|listing|store)|amazon\s+(?:listing|catalog|flat\s*file|brand\s+manager|marketplace)|ebay\s+(?:listing|store|marketplace)|etsy\s+(?:listing|store|shop\s+manager)|ecommerce\s+(?:product|catalog|listing|merchandis\w*|store)\s*(?:specialist|assistant|coordinator|manager|data\s+entry)?|e-commerce\s+(?:catalog|listing|merchandis\w*|marketplace|specialist|manager|coordinator)|catalog\s+(?:specialist|coordinator|manager|data\s+entry|associate)|marketplace\s+(?:manager|specialist|coordinator|listing))/i;

const TITLE_NOISE_RX = /(?:(?:senior|middle|junior|lead|staff|principal|head\s+of)?\s*(?:software|backend|frontend|full[\s-]*stack|web|devops|data|ml|ai|platform|security|cloud|qa|mobile|systems|php|python|node|react|vue|angular|java|dotnet|\.net|golang|rust|c\+\+|ios|android|blockchain|solidity|wordpress|shopify|woocommerce)\s+(?:engineer|developer|programmer|architect|розробник|програміст)|(?:senior|middle|junior|lead|staff|principal)?\s*(?:engineering\s+manager|product\s+manager|product\s+marketing|affiliate\s+marketing|growth\s+marketing|performance\s+marketing|sales\s+manager|meta\s+ads|google\s+ads|ppc|media\s*buy\w*|traffic\s+manager|таргетолог|graphic\s+designer|відеомонтаж|видеомонтаж|video\s+editor|ugc\s+creator|reels|tiktok\s+smm|smm[\s-]*менеджер|smm[\s-]*спеціаліст|smm[\s-]*фахівець|social\s+media|копірайтер|копирайтер|copywriter|редактор\s+вебсайт|менеджер\s+чат|чат[\s-]*менеджер|аккаунт[\s-]*менеджер|акаунт[\s-]*менеджер|лідогенератор|фандрейзинг|бухгалтер|юрист|водій|охоронець|масажист|рекрутер|recruiter|hr\s+manager|sales\s+representative|account\s+executive|business\s+development|compliance\s+manager|events\s+manager|customer\s+service|support\s+agent)|контент[\s-]*менеджер.{0,35}(?:instagram|інстаграм|инстаграм|соцмереж|соц[\s.]*сет|smm|telegram|телеграм|tiktok|тікток|youtube|блог|видавництв|издательств)|#frontend\b|#backend\b|#копирайтер|#копірайтер|доработка\s+сайта|bootcamp|створення\s+(?:сайт|мобільного\s+застосунк)|сделать\s+сайт\s+интернет|розробк\w+\s+(?:сайт|застосунк)|разработать\s+(?:веб|сайт)|бекенд\s+для|подборка\s+заказов\s+в\s+категории\s+разработка)/i;

const TEXT_HARD_BLOCK_RX = /(?:стажировка\s+ozon|wildberries|\bozon\b|авито|яндекс[\s.]*маркет|(?:^|[^а-яіїєґё])москв[ауеиы]|(?:^|[^а-яіїєґё])спб(?=$|[^а-яіїєґё])|санкт[\s-]*петербург|(?:^|[^а-яіїєґё])руб(?:лей|л\.|\.)|₽|онлайн[\s-]*школа|for\s+hire|\[for\s*hire\]|шукаю\s+роботу|ищу\s+работу|в\s+пошуках\s+роботи|меня\s+зовут|мене\s+звати|(?:^|[^а-яіїєґё])резюме(?=$|[^а-яіїєґё])|пропоную\s+свої\s+послуги|предлагаю\s+свои\s+услуги|знижка\s+\d+%\s+на\s+.*курс|купуйте\s+курс|вебінар\s+для\s+підприємців)/i;

const TG_VACANCY_INTENT_RX = /(?:шукаємо|шукаю|потрібен|потрібна|потрібні|требуется|ищем|запрошуємо|приглашаем|вакансія|вакансия|зарплата|\bзп\b|оплата|ставка|обов['’ʼ]язки|обязанности|вимоги|требования|умови|условия|відгукнутись|відгукнутися|надсилайте|присылайте|пишіть|пишите|резюме\s+надсилай|в\s+команду|до\s+команди)/i;

function isStrictProductCardJob(title = '', text = '', market = 'ua') {
  const cleanT = String(title || '');
  const combined = `${cleanT}\n${text}`;
  if (TITLE_NOISE_RX.test(cleanT)) return false;
  if (TEXT_HARD_BLOCK_RX.test(combined)) return false;
  if (market === 'global') return GLOBAL_RELEVANT_RX.test(combined);
  if (UA_RELEVANT_RX.test(combined)) return true;
  if (UA_CONTENT_ECOMM_RX.test(combined) && UA_ECOMM_CONTEXT_RX.test(combined)) return true;
  return GLOBAL_RELEVANT_RX.test(combined);
}

function buildShortAiSummary({ title, text, platforms, budgetLabel, market, jobType, sourceName }) {
  const platText = platforms && platforms.length
    ? platforms.slice(0, 3).map(p => (PLATFORM_RULES.find(r => r.id === p)?.label || p)).join(', ')
    : (market === 'global' ? 'E-commerce / інтернет-магазин' : 'інтернет-магазин / маркетплейс');
  const typeWord = jobType === 'oneoff' ? 'Разове замовлення' : 'Постійна / віддалена вакансія';
  const bPart = budgetLabel && !/договірн|negotiable/i.test(budgetLabel) ? ` · Бюджет: ${budgetLabel}` : '';
  const hay = `${title} ${text}`.toLowerCase();
  let task = 'наповнення та ведення карток товарів';
  if (/(?:парсинг|імпорт|импорт|xml|yml|csv|прайс)/i.test(hay)) task = 'імпорт прайсів та масове завантаження товарів';
  else if (/(?:оголошен|объявлен|olx|олх)/i.test(hay)) task = 'публікація та ведення оголошень';
  else if (/(?:маркетплейс|rozetka|розетк|prom\.ua|amazon|etsy|ebay)/i.test(hay)) task = 'робота з картками товарів на маркетплейсі';
  else if (/(?:опис|seo|характеристик)/i.test(hay)) task = 'оформлення описів, фото та характеристик товарів';
  return `${typeWord} (${sourceName || 'джерело'}): ${task} для ${platText}${bPart}.`;
}

function detectPlatforms(text = '') {
  const found = [];
  for (const p of PLATFORM_RULES) {
    if (p.rx.test(text)) found.push(p.id);
  }
  return found;
}

function extractBudget(text = '', defaultMarket = 'ua') {
  const s = String(text || '');
  const uahRange = s.match(/(\d[\d\s'ʼ’]{1,8})\s*(?:грн|uah|₴)?\s*[-–—]\s*(\d[\d\s'ʼ’]{1,8})\s*(?:грн|uah|₴)/i);
  if (uahRange) {
    const a = parseInt(uahRange[1].replace(/[\s'ʼ’]+/g, ''), 10);
    const b = parseInt(uahRange[2].replace(/[\s'ʼ’]+/g, ''), 10);
    if (b >= 100 && b <= 500000) {
      return { budgetUah: b, budgetUsd: Math.round(b / USD_TO_UAH), budgetLabel: `${a.toLocaleString('uk-UA')}–${b.toLocaleString('uk-UA')} ₴` };
    }
  }
  const uahSingle = s.match(/(\d[\d\s'ʼ’]{1,8})\s*(?:грн|uah|₴)/i);
  if (uahSingle) {
    const v = parseInt(uahSingle[1].replace(/[\s'ʼ’]+/g, ''), 10);
    if (v >= 10 && v <= 500000) {
      return { budgetUah: v, budgetUsd: Math.round(v / USD_TO_UAH), budgetLabel: `${v.toLocaleString('uk-UA')} ₴` };
    }
  }
  const usdK = s.match(/\$\s?(\d+(?:\.\d+)?)\s*[kK]\s*(?:[-–—]\s*\$?\s?(\d+(?:\.\d+)?)\s*[kK])?/);
  if (usdK) {
    const a = Math.round(parseFloat(usdK[1]) * 1000);
    const b = usdK[2] ? Math.round(parseFloat(usdK[2]) * 1000) : a;
    if (b >= 1000 && b <= 300000) {
      const monthlyUsd = b > 15000 ? Math.round(b / 12) : b;
      return {
        budgetUah: Math.round(monthlyUsd * USD_TO_UAH),
        budgetUsd: monthlyUsd,
        budgetLabel: b > 15000 ? `$${Math.round(a / 1000)}k–$${Math.round(b / 1000)}k/yr` : `$${b.toLocaleString('en-US')}`
      };
    }
  }
  const usdDirect = s.match(/\$\s?(\d{1,3}(?:,\d{3})+|\d{2,6})(?:\s*[-–—]\s*\$?\s?(\d{1,3}(?:,\d{3})+|\d{2,6}))?/);
  if (usdDirect) {
    const a = parseInt(usdDirect[1].replace(/,/g, ''), 10);
    const b = usdDirect[2] ? parseInt(usdDirect[2].replace(/,/g, ''), 10) : a;
    if (b >= 10 && b <= 250000) {
      const monthlyUsd = b > 15000 ? Math.round(b / 12) : b;
      return {
        budgetUah: Math.round(monthlyUsd * USD_TO_UAH),
        budgetUsd: monthlyUsd,
        budgetLabel: usdDirect[2] ? `$${a.toLocaleString('en-US')}–$${b.toLocaleString('en-US')}` : `$${a.toLocaleString('en-US')}`
      };
    }
  }
  const usdWord = s.match(/(\d{2,6})\s*(?:USD|USDT|EUR|€)/i);
  if (usdWord) {
    const v = parseInt(usdWord[1], 10);
    if (v >= 10 && v <= 200000) {
      const monthlyUsd = v > 15000 ? Math.round(v / 12) : v;
      return { budgetUah: Math.round(monthlyUsd * USD_TO_UAH), budgetUsd: monthlyUsd, budgetLabel: `$${v.toLocaleString('en-US')}` };
    }
  }
  return { budgetUah: 0, budgetUsd: 0, budgetLabel: defaultMarket === 'global' ? 'Negotiable' : 'Договірний' };
}

function detectJobType(text = '', sourceType = '') {
  if (['freelancehunt', 'freelance_ua', 'upwork', 'reddit'].includes(sourceType)) return 'oneoff';
  const s = String(text || '').toLowerCase();
  if (/(?:разов|одноразов|перенести\s+\d+|залити\s+\d+|додати\s+\d+|добавить\s+\d+|наповнити\s+сайт|bulk\s+upload|csv\s+import|500\s+products|1000\s+products|one-time|project\s+basis|фіксован|за\s+проєкт|за\s+картку|поштучн|парсинг)/i.test(s)) {
    return 'oneoff';
  }
  return 'permanent';
}

function extractContactsFromText(text = '') {
  const s = String(text || '');
  const tgMatch = s.match(/t\.me\/([a-zA-Z0-9_]{4,32})/i) || s.match(/(?:^|[\s(,:;>«"'])@([a-zA-Z0-9_]{4,32})\b/);
  const emailMatch = s.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatches = s.match(/(?:\+?38\s?)?(?:\(?0\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2})/g) || [];
  const phone = phoneMatches.map(normalizeUaPhone).find(Boolean) || '';
  const tgSkip = new Set(['freelancehunt', 'djinni', 'work', 'robota', 'gmail', 'ukr', 'cresume', 'happymonday', 'normrabota', 'zapwork']);
  return {
    telegram: tgMatch && !tgSkip.has(tgMatch[1].toLowerCase()) ? '@' + tgMatch[1] : '',
    email: emailMatch ? emailMatch[0].toLowerCase() : '',
    phone
  };
}

function computeProductCardScore(item) {
  let score = 68;
  const hay = `${item.title} ${item.text}`.toLowerCase();
  const platforms = item.platforms || [];
  if (platforms.length > 0) score += Math.min(14, platforms.length * 7);
  if (/(?:картк|карточ|наповнен|наполнен|добавлять\s+товар|додавати\s+товар|product\s+upload|product\s+listing|csv|bulk|парсинг|імпорт|импорт|olx|rozetka|prom|shopify)/i.test(hay)) score += 10;
  if (item.budgetUah >= 15000 || item.budgetUsd >= 350) score += 8;
  else if (item.budgetUah > 0) score += 4;
  if (item.contacts?.telegram || item.contacts?.phone || item.contacts?.email) score += 6;
  if (item.market === 'global') score += 4;
  if (/(?:віддален|удален|remote|гнучк|вільний\s+графік|worldwide|anywhere)/i.test(hay)) score += 4;
  return Math.min(98, Math.max(45, score));
}

function buildLeadObject({ idSeed, title, text, company, sourceName, sourceType, url, market, publishedAt, extraPlatforms = [] }) {
  const cleanTitle = stripTags(title).slice(0, 160);
  const cleanText = stripTags(text).slice(0, 1600);
  const combined = `${cleanTitle} ${cleanText}`;
  if (!cleanTitle || cleanTitle.length < 6) return null;
  if (!isStrictProductCardJob(cleanTitle, cleanText, market)) return null;

  const platforms = [...new Set([...detectPlatforms(combined), ...extraPlatforms])];
  const budget = extractBudget(combined, market);
  const jobType = detectJobType(combined, sourceType);
  const contacts = extractContactsFromText(combined);
  const authorUsername = contacts.telegram || (contacts.email ? contacts.email : `@${sourceType}`);

  const item = {
    id: hashId('pc', idSeed || url || cleanTitle),
    title: cleanTitle,
    text: cleanText || cleanTitle,
    authorName: stripTags(company || sourceName || 'Замовник').slice(0, 80),
    authorUsername,
    sourceName,
    sourceType,
    url: url || '',
    market,
    country: market === 'global' ? 'Захід' : 'Україна',
    jobType,
    jobTypeLabel: jobType === 'oneoff' ? 'Разове замовлення' : 'Постійна / Віддалена',
    platforms,
    budget: budget.budgetUah,
    budgetUah: budget.budgetUah,
    budgetUsd: budget.budgetUsd,
    budgetLabel: budget.budgetLabel,
    aiSummary: buildShortAiSummary({
      title: cleanTitle,
      text: cleanText,
      platforms,
      budgetLabel: budget.budgetLabel,
      market,
      jobType,
      sourceName
    }),
    contacts,
    createdAt: safeIsoDate(publishedAt),
    category: 'product_cards',
    categoryName: 'Картки товарів'
  };
  item.initialRating = computeProductCardScore(item);
  return item;
}

// ---------------------------------------------------------------------------
// MODE 1: LIVE JOB & ORDER SCRAPERS
// ---------------------------------------------------------------------------

// 1. Freelancehunt (Official live RSS + Content/Catalog/Parsing skill feeds)
async function fetchFreelancehuntJobs() {
  const stat = { id: 'freelancehunt', name: 'Freelancehunt', market: 'ua', status: 'online', count: 0 };
  const items = [];
  const seen = new Set();
  const feeds = [
    'https://freelancehunt.com/projects.rss'
  ];
  try {
    const resList = await Promise.allSettled(
      feeds.map(u => fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9' }, signal: AbortSignal.timeout(7000) }))
    );
    for (const r of resList) {
      if (r.status !== 'fulfilled' || !r.value.ok) continue;
      const xml = await r.value.text();
      const blocks = xml.split('<item>').slice(1);
      for (const b of blocks) {
        const title = decodeHtml((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
        const desc = stripTags((b.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || '');
        const link = decodeHtml((b.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '').split('?')[0];
        if (!link || seen.has(link)) continue;
        const pubDate = decodeHtml((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '');
        const hay = `${title} ${desc}`;
        if (!isStrictProductCardJob(title, desc, 'ua')) continue;
        seen.add(link);
        const lead = buildLeadObject({
          idSeed: link,
          title: title.replace(/\s*-\s*\d+\s*(?:UAH|USD|EUR).*/i, ''),
          text: `${title}\n\n${desc}`,
          company: 'Замовник на Freelancehunt',
          sourceName: 'Freelancehunt',
          sourceType: 'freelancehunt',
          url: link,
          market: 'ua',
          publishedAt: pubDate
        });
        if (lead) items.push(lead);
      }
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (e) {
    stat.status = 'offline';
    stat.note = e.message;
  }
  return { stat, items };
}

// 2. Freelance.ua (Targeted keyword searches + content/e-commerce categories + latest pages)
async function fetchFreelanceUaJobs() {
  const stat = { id: 'freelance_ua', name: 'Freelance.ua', market: 'ua', status: 'online', count: 0 };
  const items = [];
  try {
    const pages = [
      'https://freelance.ua/orders/',
      'https://freelance.ua/orders/?page=2',
      'https://freelance.ua/orders/?page=3',
      'https://freelance.ua/orders/?categories=kontent-menedzhment',
      'https://freelance.ua/orders/?categories=napolnenie-sajtov',
      'https://freelance.ua/orders/?categories=internet-magaziny',
      'https://freelance.ua/orders/?q=' + encodeURIComponent('товар'),
      'https://freelance.ua/orders/?q=' + encodeURIComponent('карток'),
      'https://freelance.ua/orders/?q=' + encodeURIComponent('контент'),
      'https://freelance.ua/orders/?q=' + encodeURIComponent('интернет-магазин'),
      'https://freelance.ua/orders/?q=olx',
      'https://freelance.ua/orders/?q=prom',
      'https://freelance.ua/orders/?q=rozetka'
    ];
    const seen = new Set();
    const responses = await Promise.allSettled(
      pages.map(u => fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9' }, signal: AbortSignal.timeout(7000) }))
    );
    for (const r of responses) {
      if (r.status !== 'fulfilled' || !r.value.ok) continue;
      const html = await r.value.text();
      const linkRx = /<a[^>]+href="(https?:\/\/freelance\.ua\/orders\/\d+-[^"#]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = linkRx.exec(html)) !== null) {
        const url = m[1];
        if (seen.has(url)) continue;
        const title = stripTags(m[2]);
        if (!title || title.length < 8 || /^\d+\s+пропозиц/i.test(title)) continue;
        const after = stripTags(html.slice(m.index, m.index + 950)).slice(0, 500);
        if (!isStrictProductCardJob(title, after, 'ua')) continue;
        seen.add(url);
        const lead = buildLeadObject({
          idSeed: url,
          title,
          text: `${title}\n\n${after}`,
          company: 'Замовник на Freelance.ua',
          sourceName: 'Freelance.ua',
          sourceType: 'freelance_ua',
          url,
          market: 'ua'
        });
        if (lead) items.push(lead);
      }
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (e) {
    stat.status = 'offline';
    stat.note = e.message;
  }
  return { stat, items };
}

// 2a. HappyMonday.ua (Official public JSON job feed)
async function fetchHappyMondayJobs() {
  const stat = { id: 'happymonday', name: 'HappyMonday.ua', market: 'ua', status: 'online', count: 0 };
  const items = [];
  const seen = new Set();
  try {
    const res = await fetch('https://happymonday.ua/jobs-feed.json', {
      headers: { 'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9' },
      signal: AbortSignal.timeout(7500)
    });
    if (res.ok) {
      const data = await res.json().catch(() => []);
      const arr = Array.isArray(data) ? data : (data.jobs || data.items || data.data || []);
      for (const j of arr) {
        const title = decodeHtml(j.title || '');
        const desc = stripTags(j.description || '');
        const url = j.url || j.link || '';
        if (!url || seen.has(url)) continue;
        if (!isStrictProductCardJob(title, desc.slice(0, 1200), 'ua')) continue;
        seen.add(url);
        const comp = decodeHtml(j.company?.name || j.company || 'Компанія на HappyMonday');
        const lead = buildLeadObject({
          idSeed: url,
          title,
          text: desc.slice(0, 1100),
          company: comp,
          sourceName: 'HappyMonday.ua',
          sourceType: 'happymonday',
          url,
          market: 'ua',
          publishedAt: j.published_at || j.updated_at
        });
        if (lead) items.push(lead);
      }
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (e) {
    stat.status = 'offline';
    stat.note = e.message;
  }
  return { stat, items };
}

// 2b. DOU.ua (Official live RSS feeds for content / ecommerce / marketplace / shopify)
async function fetchDouUaJobs() {
  const stat = { id: 'dou_ua', name: 'DOU.ua', market: 'ua', status: 'online', count: 0 };
  const items = [];
  const seen = new Set();
  const queries = ['контент', 'rozetka', 'prom', 'e-commerce', 'маркетплейс', 'shopify', 'amazon', 'etsy'];
  try {
    const resList = await Promise.allSettled(
      queries.map(q => fetch(`https://jobs.dou.ua/vacancies/feeds/?search=${encodeURIComponent(q)}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) }))
    );
    for (const r of resList) {
      if (r.status !== 'fulfilled' || !r.value.ok) continue;
      const xml = await r.value.text();
      const blocks = xml.split('<item>').slice(1, 35);
      for (const b of blocks) {
        const title = decodeHtml((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
        const desc = stripTags((b.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || '');
        const link = decodeHtml((b.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '').split('?')[0];
        if (!link || seen.has(link)) continue;
        const pubDate = decodeHtml((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '');
        if (!isStrictProductCardJob(title, desc.slice(0, 1000), 'ua')) continue;
        seen.add(link);
        const lead = buildLeadObject({
          idSeed: link,
          title,
          text: desc.slice(0, 1000),
          company: 'Компанія на DOU.ua',
          sourceName: 'DOU.ua',
          sourceType: 'dou_ua',
          url: link,
          market: 'ua',
          publishedAt: pubDate
        });
        if (lead) items.push(lead);
      }
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (e) {
    stat.status = 'offline';
    stat.note = e.message;
  }
  return { stat, items };
}

// 3. Djinni (Official live RSS — general + content + ecommerce)
async function fetchDjinniJobs() {
  const stat = { id: 'djinni', name: 'Djinni', market: 'ua', status: 'online', count: 0 };
  const items = [];
  const seen = new Set();
  const feeds = [
    'https://djinni.co/jobs/rss/',
    'https://djinni.co/jobs/rss/?keywords=content',
    'https://djinni.co/jobs/rss/?keywords=ecommerce'
  ];
  try {
    const resList = await Promise.allSettled(
      feeds.map(u => fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) }))
    );
    for (const r of resList) {
      if (r.status !== 'fulfilled' || !r.value.ok) continue;
      const xml = await r.value.text();
      const blocks = xml.split('<item>').slice(1);
      for (const b of blocks) {
        const title = decodeHtml((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
        const desc = stripTags((b.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || '');
        const link = decodeHtml((b.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '');
        if (!link || seen.has(link)) continue;
        const pubDate = decodeHtml((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '');
        if (!isStrictProductCardJob(title, desc, 'ua')) continue;
        seen.add(link);
        const lead = buildLeadObject({
          idSeed: link,
          title,
          text: desc.slice(0, 1000),
          company: 'Компанія на Djinni',
          sourceName: 'Djinni',
          sourceType: 'djinni',
          url: link,
          market: 'ua',
          publishedAt: pubDate
        });
        if (lead) items.push(lead);
      }
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (e) {
    stat.status = 'offline';
    stat.note = e.message;
  }
  return { stat, items };
}

// 4. Telegram Public Channels & Chats (46 verified live UA job & freelance channels; deep history on top 24)
const TG_PRODUCT_CARD_CHANNELS = [
  'workplaceinukraine', 'aplaywork', 'jecontact', 'adgoodashell', 'top_vacansii',
  'work_in_ukraine_golovne', 'jobzy', 'freelance_projects', 'remote_jobs_ua',
  'ua_work', 'robota_viddaleno', 'remote_work_ukraine', 'robota_v_it',
  'zaichenkoteam', 'lobbyx', 'happymonday', 'remote_it_ua', 'digital_work_ua',
  'robota_v_interneti_ua', 'bazuwork', 'cresume', 'digital_hr',
  'freelancetaverna', 'workua_remote', 'dou_remote', 'seo_jobs',
  'jobs_in_european_countries', 'nofluffjobsukraine', 'smm_work_ua',
  'copywriting_ua', 'freelance_ukraine', 'robota_ua_online',
  'EtsyBiz', 'MolodyiBiznesEtsy', 'ishukach', 'handmade_hub_UA',
  'theyseeku', 'zapwork', 'marketing_jobs', 'digitaltender',
  'remotejobpositions', 'editcghunter', 'geekjobs', 'viddalena_robota',
  'robota_online_ua', 'workinua'
];

const TG_DEEP_PAGINATE_SET = new Set([
  'workplaceinukraine', 'aplaywork', 'top_vacansii', 'work_in_ukraine_golovne',
  'jobzy', 'freelance_projects', 'remote_jobs_ua', 'ua_work',
  'robota_viddaleno', 'remote_work_ukraine', 'digital_work_ua', 'robota_v_interneti_ua',
  'bazuwork', 'cresume', 'freelancetaverna', 'workua_remote',
  'copywriting_ua', 'freelance_ukraine', 'robota_ua_online', 'smm_work_ua',
  'theyseeku', 'zapwork', 'marketing_jobs', 'digitaltender'
]);

async function fetchTelegramProductCardJobs() {
  const stat = { id: 'telegram', name: `Telegram (${TG_PRODUCT_CARD_CHANNELS.length} каналів)`, market: 'ua', status: 'online', count: 0 };
  const items = [];
  const seenPosts = new Set();
  const deadline = Date.now() + 5200;
  try {
    const batchResults = await runWithConcurrency(TG_PRODUCT_CARD_CHANNELS, 24, async (handle) => {
      const found = [];
      const maxPages = TG_DEEP_PAGINATE_SET.has(handle) ? 5 : 1;
      let before = '';
      for (let page = 0; page < maxPages; page++) {
        if (Date.now() > deadline) break;
        try {
          const url = `https://t.me/s/${handle}${before ? `?before=${before}` : ''}`;
          const res = await fetch(url, {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(3000)
          });
          if (!res.ok) break;
          const html = await res.text();
          const msgs = html.split('tgme_widget_message_wrap').slice(1);
          if (!msgs.length) break;
          let minId = Infinity;
          for (const msg of msgs) {
            const postM = msg.match(/data-post="([^"]+)"/);
            if (postM) {
              const idNum = parseInt(postM[1].split('/')[1], 10);
              if (Number.isFinite(idNum) && idNum < minId) minId = idNum;
            }
            const postUrl = postM ? `https://t.me/${postM[1]}` : `https://t.me/${handle}`;
            if (seenPosts.has(postUrl)) continue;
            const textM = msg.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
            if (!textM) continue;
            const text = stripTags(textM[1].replace(/<br\s*\/?>/gi, '\n'));
            if (text.length < 35) continue;
            if (!TG_VACANCY_INTENT_RX.test(text)) continue;
            const firstLine = text.split('\n').map(l => l.trim()).find(l => l.length > 6) || text.slice(0, 90);
            if (!isStrictProductCardJob(firstLine, text, 'ua')) continue;
            seenPosts.add(postUrl);
            const timeM = msg.match(/datetime="([^"]+)"/);
            const lead = buildLeadObject({
              idSeed: postUrl,
              title: firstLine.slice(0, 120),
              text,
              company: `@${handle}`,
              sourceName: `TG @${handle}`,
              sourceType: 'telegram',
              url: postUrl,
              market: 'ua',
              publishedAt: timeM ? timeM[1] : undefined
            });
            if (lead) found.push(lead);
          }
          if (!Number.isFinite(minId)) break;
          before = String(minId);
        } catch {
          break;
        }
      }
      return found;
    });
    for (const arr of batchResults) {
      if (Array.isArray(arr)) items.push(...arr);
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (e) {
    stat.status = 'offline';
    stat.note = e.message;
  }
  return { stat, items };
}

// 5. DWS Lead local/synced TG superchats database (leads-data.json)
async function fetchLocalDbProductCardLeads() {
  const stat = { id: 'tg_chats_db', name: 'TG-чати (База DWS)', market: 'ua', status: 'online', count: 0 };
  const items = [];
  try {
    const dbPath = path.join(__dirname, '_data', 'leads-data.json');
    if (fs.existsSync(dbPath)) {
      const raw = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      const arr = Array.isArray(raw) ? raw : (Array.isArray(raw.leads) ? raw.leads : []);
      for (const l of arr) {
        const hay = `${l.title || ''} ${l.text || ''}`;
        if (!isStrictProductCardJob(l.title || '', l.text || '', /global|usa|eu|reddit|upwork/i.test(String(l.country || '')) ? 'global' : 'ua')) continue;
        const lead = buildLeadObject({
          idSeed: l.id || l.url || l.title,
          title: l.title || (l.text || '').slice(0, 90),
          text: l.text || l.title || '',
          company: l.authorName || l.sourceName || 'Telegram-чат',
          sourceName: l.sourceName || 'TG-чат',
          sourceType: 'telegram',
          url: l.url || (l.authorUsername && l.authorUsername.startsWith('@') ? `https://t.me/${l.authorUsername.slice(1)}` : ''),
          market: /global|usa|eu|reddit|upwork/i.test(String(l.country || '')) ? 'global' : 'ua',
          publishedAt: l.createdAt
        });
        if (lead) {
          if (l.authorUsername && l.authorUsername.startsWith('@')) {
            lead.authorUsername = l.authorUsername;
            lead.contacts.telegram = l.authorUsername;
          }
          items.push(lead);
        }
        if (items.length >= 40) break;
      }
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (e) {
    stat.status = 'offline';
    stat.note = e.message;
  }
  return { stat, items };
}

// 6. Global Remote APIs (Remotive, Jobicy, Himalayas, RemoteOK, WeWorkRemotely, WorkingNomads, Arbeitnow)
async function fetchGlobalRemoteApis() {
  const stat = { id: 'global_remote', name: 'Global Remote (7 бірж)', market: 'global', status: 'online', count: 0 };
  const items = [];
  const seen = new Set();

  const pushUnique = (lead) => {
    if (!lead || seen.has(lead.url || lead.id)) return;
    seen.add(lead.url || lead.id);
    items.push(lead);
  };

  await Promise.allSettled([
    // Remotive (explicit catalog/product-listing search)
    (async () => {
      const res = await fetch('https://remotive.com/api/remote-jobs?search=catalog&limit=80', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      for (const j of (data.jobs || [])) {
        const hay = `${j.title} ${j.category || ''} ${(j.tags || []).join(' ')}`;
        if (!GLOBAL_RELEVANT_RX.test(hay)) continue;
        pushUnique(buildLeadObject({
          idSeed: `remotive-${j.id}`,
          title: `${j.title}${j.salary ? ` (${j.salary})` : ''}`,
          text: `${j.title} at ${j.company_name}. ${j.salary ? `Salary: ${j.salary}. ` : ''}${stripTags(j.description || '').slice(0, 800)}`,
          company: j.company_name || 'Remotive',
          sourceName: 'Remotive',
          sourceType: 'remotive',
          url: j.url,
          market: 'global',
          publishedAt: j.publication_date
        }));
      }
    })(),

    // Arbeitnow (live EU/Remote board)
    (async () => {
      const res = await fetch('https://www.arbeitnow.com/api/job-board-api', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      for (const j of (data.data || [])) {
        const desc = stripTags(j.description || '');
        if (!isStrictProductCardJob(j.title || '', desc.slice(0, 600), 'global')) continue;
        pushUnique(buildLeadObject({
          idSeed: `arbeitnow-${j.slug}`,
          title: j.title,
          text: `${j.title} — ${j.company_name || ''}. ${desc.slice(0, 750)}`,
          company: j.company_name || 'Arbeitnow',
          sourceName: 'Arbeitnow',
          sourceType: 'arbeitnow',
          url: j.url,
          market: 'global',
          publishedAt: j.created_at ? new Date(j.created_at * 1000).toISOString() : undefined
        }));
      }
    })(),

    // Jobicy
    (async () => {
      const res = await fetch('https://jobicy.com/api/v2/remote-jobs?count=50', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      for (const j of (data.jobs || [])) {
        const hay = `${j.jobTitle} ${j.jobExcerpt || ''} ${j.jobIndustry || ''}`;
        if (!GLOBAL_RELEVANT_RX.test(hay)) continue;
        const salary = j.annualSalaryMin ? `$${j.annualSalaryMin}-$${j.annualSalaryMax || j.annualSalaryMin}` : '';
        pushUnique(buildLeadObject({
          idSeed: `jobicy-${j.id}`,
          title: `${decodeHtml(j.jobTitle)}${salary ? ` (${salary})` : ''}`,
          text: `${decodeHtml(j.jobTitle)} — ${decodeHtml(j.companyName || '')}. ${salary ? `Salary: ${salary}. ` : ''}${stripTags(j.jobExcerpt || '')}`,
          company: decodeHtml(j.companyName || 'Jobicy'),
          sourceName: 'Jobicy',
          sourceType: 'jobicy',
          url: j.url,
          market: 'global',
          publishedAt: j.pubDate
        }));
      }
    })(),

    // Himalayas
    (async () => {
      const res = await fetch('https://himalayas.app/jobs/api?limit=50', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      for (const j of (data.jobs || [])) {
        const hay = `${j.title} ${j.excerpt || ''} ${(j.categories || []).join(' ')}`;
        if (!GLOBAL_RELEVANT_RX.test(hay)) continue;
        const salary = j.minSalary ? `$${j.minSalary}-$${j.maxSalary || j.minSalary}` : '';
        pushUnique(buildLeadObject({
          idSeed: `himalayas-${j.guid || j.applicationLink}`,
          title: `${j.title}${salary ? ` (${salary})` : ''}`,
          text: `${j.title} at ${j.companyName || ''}. ${salary ? `Salary: ${salary}. ` : ''}${stripTags(j.excerpt || '')}`,
          company: j.companyName || 'Himalayas',
          sourceName: 'Himalayas',
          sourceType: 'himalayas',
          url: j.applicationLink || j.guid,
          market: 'global',
          publishedAt: j.pubDate ? j.pubDate * 1000 : undefined
        }));
      }
    })(),

    // RemoteOK
    (async () => {
      const res = await fetch('https://remoteok.com/api', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
      if (!res.ok) return;
      const arr = await res.json().catch(() => []);
      for (const j of (Array.isArray(arr) ? arr.slice(1, 150) : [])) {
        const hay = `${j.position || ''} ${(j.tags || []).join(' ')}`;
        if (!GLOBAL_RELEVANT_RX.test(hay)) continue;
        const salary = j.salary_min ? `$${j.salary_min}-$${j.salary_max || j.salary_min}` : '';
        pushUnique(buildLeadObject({
          idSeed: `remoteok-${j.id}`,
          title: `${j.position}${salary ? ` (${salary})` : ''}`,
          text: `${j.position} at ${j.company || ''}. ${salary ? `Salary: ${salary}. ` : ''}${stripTags(j.description || '').slice(0, 700)}`,
          company: j.company || 'RemoteOK',
          sourceName: 'RemoteOK',
          sourceType: 'remoteok',
          url: j.url || j.apply_url,
          market: 'global',
          publishedAt: j.date
        }));
      }
    })(),

    // WeWorkRemotely RSS
    (async () => {
      const res = await fetch('https://weworkremotely.com/remote-jobs.rss', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
      if (!res.ok) return;
      const xml = await res.text();
      const blocks = xml.split('<item>').slice(1, 150);
      for (const b of blocks) {
        const title = decodeHtml((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
        const link = decodeHtml((b.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '');
        const desc = stripTags((b.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || '').slice(0, 700);
        const pubDate = decodeHtml((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '');
        if (!GLOBAL_RELEVANT_RX.test(`${title} ${desc.slice(0, 250)}`)) continue;
        pushUnique(buildLeadObject({
          idSeed: link,
          title,
          text: desc,
          company: title.includes(':') ? title.split(':')[0].trim() : 'WeWorkRemotely',
          sourceName: 'WeWorkRemotely',
          sourceType: 'wwr',
          url: link,
          market: 'global',
          publishedAt: pubDate
        }));
      }
    })(),

    // WorkingNomads
    (async () => {
      const res = await fetch('https://www.workingnomads.com/api/exposed_jobs/', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
      if (!res.ok) return;
      const arr = await res.json().catch(() => []);
      for (const j of (Array.isArray(arr) ? arr.slice(0, 150) : [])) {
        const hay = `${j.title || ''} ${j.category_name || ''} ${j.tags || ''}`;
        if (!GLOBAL_RELEVANT_RX.test(hay)) continue;
        pushUnique(buildLeadObject({
          idSeed: `wn-${j.url}`,
          title: j.title,
          text: `${j.title} at ${j.company_name || ''}. ${stripTags(j.description || '').slice(0, 700)}`,
          company: j.company_name || 'WorkingNomads',
          sourceName: 'WorkingNomads',
          sourceType: 'workingnomads',
          url: j.url,
          market: 'global',
          publishedAt: j.pub_date
        }));
      }
    })(),

    // Arbeitnow (EU / Global e-commerce & content roles)
    (async () => {
      const res = await fetch('https://www.arbeitnow.com/api/job-board-api', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
      if (!res.ok) return;
      const json = await res.json().catch(() => ({}));
      for (const j of (Array.isArray(json.data) ? json.data.slice(0, 150) : [])) {
        const hay = `${j.title || ''} ${(j.tags || []).join(' ')}`;
        if (!GLOBAL_RELEVANT_RX.test(hay)) continue;
        pushUnique(buildLeadObject({
          idSeed: `arbeitnow-${j.slug}`,
          title: j.title,
          text: `${j.title} at ${j.company_name || ''} (${j.location || 'EU/Remote'}). ${stripTags(j.description || '').slice(0, 700)}`,
          company: j.company_name || 'Arbeitnow',
          sourceName: 'Arbeitnow EU',
          sourceType: 'arbeitnow',
          url: j.url,
          market: 'global',
          publishedAt: j.created_at ? j.created_at * 1000 : undefined
        }));
      }
    })()
  ]);

  stat.count = items.length;
  stat.status = items.length > 0 ? 'online' : 'empty';
  return { stat, items };
}

export async function scrapeProductCardJobs({ force = false } = {}) {
  const now = Date.now();
  if (!force && jobsCache && (now - jobsCacheAt) < JOBS_CACHE_TTL_MS) {
    return jobsCache;
  }

  const runners = [
    fetchFreelancehuntJobs(),
    fetchFreelanceUaJobs(),
    fetchHappyMondayJobs(),
    fetchDouUaJobs(),
    fetchDjinniJobs(),
    fetchTelegramProductCardJobs(),
    fetchLocalDbProductCardLeads(),
    fetchGlobalRemoteApis()
  ];

  const settled = await Promise.allSettled(runners);
  const sources = [];
  const allItems = [];
  const seenKey = new Set();
  const seenFingerprints = new Set();

  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    sources.push(r.value.stat);
    for (const it of r.value.items) {
      const k = it.url || it.title.toLowerCase().slice(0, 60);
      if (seenKey.has(k)) continue;
      const fp = String(it.text || it.title || '')
        .toLowerCase()
        .replace(/[^a-zа-яіїєґ0-9]+/gi, '')
        .slice(0, 75);
      if (fp.length >= 25 && seenFingerprints.has(fp)) continue;
      seenKey.add(k);
      if (fp.length >= 25) seenFingerprints.add(fp);
      allItems.push(it);
    }
  }

  allItems.sort((a, b) => (b.initialRating - a.initialRating) || (Date.parse(b.createdAt) - Date.parse(a.createdAt)));

  const result = {
    ok: true,
    updatedAt: new Date().toISOString(),
    total: allItems.length,
    sources,
    items: allItems
  };

  jobsCache = result;
  jobsCacheAt = now;
  return result;
}

// ---------------------------------------------------------------------------
// MODE 2: MULTI-MARKETPLACE STORE SCRAPER + LEVEL-1 & LEVEL-2 CARD AUDITOR
// ---------------------------------------------------------------------------
async function runWithConcurrency(list, limit, worker) {
  const out = [];
  let idx = 0;
  async function next() {
    while (idx < list.length) {
      const i = idx++;
      out[i] = await worker(list[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, () => next()));
  return out;
}

function computeCardAudit({ productCount = null, photosCount = null, descLength = null, specsCount = null, titleLength = null, tagsCount = null, platform = 'Prom.ua', audited = false }) {
  if (!audited && photosCount === null && descLength === null && specsCount === null) {
    return {
      audited: false,
      score: null,
      productCount: Number.isFinite(productCount) ? productCount : null,
      under2000: !Number.isFinite(productCount) || productCount <= 2000,
      photosCount: null,
      descLength: null,
      specsCount: null,
      defects: [],
      mainDefect: /rozetka|епіцентр|olx|shafa/i.test(platform)
        ? `Перейдіть на сторінку продавця на ${platform} або натисніть «AI-Аудит» для перевірки`
        : 'Натисніть «AI-Аудит» для живої перевірки картки товару'
    };
  }

  let score = 10;
  const defects = [];

  if (descLength !== null) {
    if (descLength < 120) {
      score -= 3;
      defects.push(`дуже короткий опис (${descLength} симв.)`);
    } else if (descLength < 320) {
      score -= 1.8;
      defects.push(`слабкий опис (${descLength} симв.)`);
    }
  }
  if (photosCount !== null) {
    if (photosCount <= 1) {
      score -= 2.8;
      defects.push('лише 1 фото на картці');
    } else if (photosCount === 2) {
      score -= 1.4;
      defects.push('мало фото (2 шт)');
    }
  }
  if (specsCount !== null) {
    if (specsCount < 4) {
      score -= 2.4;
      defects.push(`майже немає характеристик (${specsCount} шт)`);
    } else if (specsCount < 7) {
      score -= 1.1;
      defects.push(`мало характеристик під фільтри (${specsCount} шт)`);
    }
  }
  if (titleLength !== null && titleLength > 0 && titleLength < 28) {
    score -= 0.8;
    defects.push('коротка назва без пошукових ключів');
  }
  if (tagsCount !== null && tagsCount === 0 && /shopify|etsy/i.test(platform)) {
    score -= 1.0;
    defects.push('відсутні SEO-теги товарів');
  }

  const finalScore = Math.max(1, Math.min(10, Math.round(score)));
  const mainDefect = defects.length
    ? defects.slice(0, 2).join(' та ')
    : 'картка заповнена добре — можна пропонувати швидке додавання новинок і прайсів';

  return {
    audited: true,
    score: finalScore,
    productCount: Number.isFinite(productCount) ? productCount : null,
    under2000: !Number.isFinite(productCount) || productCount <= 2000,
    photosCount: Number.isFinite(photosCount) ? photosCount : null,
    descLength: Number.isFinite(descLength) ? descLength : null,
    specsCount: Number.isFinite(specsCount) ? specsCount : null,
    defects,
    mainDefect
  };
}

async function auditPromProductCard(productUrl) {
  const out = { audited: false, productTitle: '', photosCount: null, descLength: null, specsCount: null, titleLength: null, samplePhotoUrl: '' };
  if (!productUrl) return out;
  try {
    await assertSafeExternalUrl(productUrl);
    const res = await fetch(productUrl, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(4200)
    });
    if (!res.ok) return out;
    const html = await res.text();

    const titleM = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (titleM) {
      out.productTitle = stripTags(titleM[1]).slice(0, 110);
      out.titleLength = out.productTitle.length;
    }

    // Extract description of THIS product from Apollo JSON
    const descM = html.match(/"descriptionPlain":"((?:[^"\\]|\\.)*)"/) || html.match(/"description":"((?:[^"\\]|\\.)*)"/);
    if (descM) {
      const cleaned = stripTags(descM[1].replace(/\\n/g, ' ').replace(/\\"/g, '"'));
      out.descLength = cleaned.length;
    }

    // Count attributes/characteristics
    const attrMatches = [...html.matchAll(/"attributeName":"([^"]+)"|"__typename":"ProductAttribute"/g)];
    out.specsCount = attrMatches.length > 0 ? Math.min(40, attrMatches.length) : 0;

    // Count gallery images of THIS product
    const prodImgBlock = html.match(/"images":\[([^\]]{10,5000})\]/) || html.match(/"gallery":\[([^\]]{10,5000})\]/);
    if (prodImgBlock) {
      const ids = new Set([...prodImgBlock[1].matchAll(/images\.(?:prom|bigl)\.ua\/(\d+)_/g)].map(m => m[1]));
      out.photosCount = ids.size || 1;
      const firstImg = prodImgBlock[1].match(/https:\/\/images\.(?:prom|bigl)\.ua\/\d+_w\d+_h\d+[^"\\]*/);
      if (firstImg) out.samplePhotoUrl = firstImg[0];
    } else {
      const firstImg = html.match(/https:\/\/images\.(?:prom|bigl)\.ua\/\d+_w640_h640[^"\\]*/);
      if (firstImg) out.samplePhotoUrl = firstImg[0];
      out.photosCount = firstImg ? 1 : null;
    }
    if (out.productTitle || out.descLength !== null || out.photosCount !== null) {
      out.audited = true;
    }
  } catch { /* silent */ }
  return out;
}

async function auditShopifyStore(originUrl) {
  const out = { audited: false, productTitle: '', productCount: null, photosCount: null, descLength: null, specsCount: null, titleLength: null, tagsCount: null, sampleProductUrl: '', samplePhotoUrl: '' };
  try {
    const origin = new URL(originUrl).origin;
    const apiUrl = `${origin}/products.json?limit=250`;
    await assertSafeExternalUrl(apiUrl);
    const res = await fetch(apiUrl, {
      headers: { 'User-Agent': UA, 'Accept': 'application/json' },
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return out;
    const json = await res.json().catch(() => null);
    const prods = Array.isArray(json?.products) ? json.products : [];
    if (!prods.length) return out;

    out.audited = true;
    out.productCount = prods.length;
    const sample = prods.slice(0, 3);
    out.productTitle = String(sample[0]?.title || '').slice(0, 110);
    out.photosCount = Math.round(sample.reduce((a, p) => a + (p.images?.length || 0), 0) / sample.length);
    out.descLength = Math.round(sample.reduce((a, p) => a + stripTags(p.body_html || '').length, 0) / sample.length);
    out.specsCount = Math.round(sample.reduce((a, p) => a + (p.options?.length || 0) + (p.variants?.length > 1 ? 2 : 0), 0) / sample.length);
    out.titleLength = out.productTitle.length;
    out.tagsCount = Array.isArray(sample[0]?.tags) ? sample[0].tags.length : (sample[0]?.tags ? String(sample[0].tags).split(',').filter(Boolean).length : 0);
    if (sample[0]?.handle) out.sampleProductUrl = `${origin}/products/${sample[0].handle}`;
    if (sample[0]?.images?.[0]?.src) out.samplePhotoUrl = sample[0].images[0].src;
  } catch { /* silent */ }
  return out;
}

async function auditStandaloneProductPage(storeUrl, homeHtml) {
  const out = { audited: false, productTitle: '', photosCount: null, descLength: null, specsCount: null, titleLength: null, sampleProductUrl: '', samplePhotoUrl: '' };
  try {
    const origin = new URL(storeUrl).origin;
    // Find an actual product page URL (never audit homepage logos/banners as a product card!)
    const hrefMatches = [...homeHtml.matchAll(/href=["']([^"'#]+)["']/gi)].map(m => m[1]);
    let prodUrl = '';
    for (const raw of hrefMatches) {
      if (/(?:\/product\/|\/products\/|\/tovar\/|\/p\d+-|route=product\/product|\/item\/)/i.test(raw) && !/(?:cart|checkout|login|compare|wishlist)/i.test(raw)) {
        try {
          const full = new URL(raw, origin).href;
          if (full.startsWith(origin)) { prodUrl = full; break; }
        } catch {}
      }
    }
    if (!prodUrl) return out;
    await assertSafeExternalUrl(prodUrl);
    const res = await fetch(prodUrl, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) return out;
    const pHtml = await res.text();
    out.sampleProductUrl = prodUrl;

    const h1M = pHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1M) {
      out.productTitle = stripTags(h1M[1]).slice(0, 110);
      out.titleLength = out.productTitle.length;
    }

    // Parse Schema.org Product JSON-LD if present (super accurate on Horoshop/OpenCart/WooCommerce!)
    const ldBlocks = [...pHtml.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    for (const b of ldBlocks) {
      try {
        const obj = JSON.parse(b[1].trim());
        const prod = obj['@type'] === 'Product' ? obj : (Array.isArray(obj['@graph']) ? obj['@graph'].find(x => x['@type'] === 'Product') : null);
        if (prod) {
          if (!out.productTitle && prod.name) {
            out.productTitle = stripTags(prod.name).slice(0, 110);
            out.titleLength = out.productTitle.length;
          }
          if (prod.description) out.descLength = stripTags(prod.description).length;
          if (prod.image) {
            const imgs = Array.isArray(prod.image) ? prod.image : [prod.image];
            out.photosCount = imgs.length;
            const first = typeof imgs[0] === 'string' ? imgs[0] : imgs[0]?.url;
            if (first && /^https?:\/\//i.test(first)) out.samplePhotoUrl = first;
          }
          break;
        }
      } catch {}
    }

    // Count specification rows in characteristics tables
    const specRows = (pHtml.match(/<tr[^>]*>[\s\S]{10,250}<\/tr>/gi) || []).length;
    const dlRows = (pHtml.match(/<dt[^>]*>/gi) || []).length;
    out.specsCount = Math.min(35, Math.max(specRows, dlRows));
    if (out.productTitle || out.descLength !== null || out.photosCount !== null) {
      out.audited = true;
    }
  } catch { /* silent */ }
  return out;
}

async function enrichStoreContacts(url, isProm = false, sampleProductUrl = '') {
  const cacheKey = `${url}|${sampleProductUrl || ''}`;
  const cached = storeEnrichCache.get(cacheKey);
  if (cached && (Date.now() - cached.at) < STORE_PAGE_CACHE_TTL_MS) {
    return cached.data;
  }
  const resObj = {
    phone: '', telegram: '', viber: '', email: '', instagram: '', cms: '',
    productCount: null, externalSite: '', storeAbout: '', cardAudit: null
  };
  try {
    await assertSafeExternalUrl(url);
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9,en;q=0.8' },
      redirect: 'follow',
      signal: AbortSignal.timeout(4800)
    });
    if (!res.ok) return resObj;
    const html = await res.text();

    // Detect CMS
    if (/cdn\.shopify\.com|Shopify\.theme/i.test(html)) resObj.cms = 'Shopify';
    else if (/horoshop|хорошоп/i.test(html)) resObj.cms = 'Хорошоп';
    else if (/woocommerce|wp-content\/plugins\/woocommerce/i.test(html)) resObj.cms = 'WooCommerce';
    else if (/opencart|index\.php\?route=product/i.test(html)) resObj.cms = 'OpenCart';
    else if (/bigl\.ua/i.test(url)) resObj.cms = 'Bigl.ua';
    else if (isProm) resObj.cms = 'Prom.ua';

    // Exact product count on Prom.ua / Bigl.ua company page
    const pcM = html.match(/"productsCount":(\d+)/)
      || html.match(/"totalProducts":(\d+)/)
      || html.match(/(\d[\d\s]{0,6})\s*(?:товар(?:ів|и|а|у)?|позиц)/i);
    if (pcM) {
      const n = parseInt(pcM[1].replace(/\s+/g, ''), 10);
      if (n >= 1 && n <= 500000) resObj.productCount = n;
    }

    // Prom.ua embedded JSON phones ("phone":"+380 (95) 660-53-11")
    const jsonPhoneM = html.match(/"phone":"([^"]{9,24})"/);
    if (jsonPhoneM) {
      resObj.phone = normalizeUaPhone(jsonPhoneM[1]) || jsonPhoneM[1].replace(/[^\d+]/g, '').slice(0, 16);
    }
    if (!resObj.phone) {
      const telM = html.match(/href=["']tel:([^"']+)["']/i);
      if (telM) resObj.phone = normalizeUaPhone(telM[1]) || telM[1].replace(/[^\d+]/g, '').slice(0, 16);
    }
    if (!resObj.phone) {
      const uaPhones = html.match(/\+?380[\s-]?\(?(?:50|63|66|67|68|73|75|77|89|91|92|93|94|95|96|97|98|99)\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}/g) || [];
      resObj.phone = uaPhones.map(normalizeUaPhone).find(Boolean) || '';
    }

    // Store about / meta description (what they sell)
    const metaAbout = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{15,280})["']/i);
    if (metaAbout) resObj.storeAbout = stripTags(metaAbout[1]).slice(0, 220);

    // Telegram (t.me, telegram.me, tg://resolve?domain=)
    const tgMatches = html.matchAll(/(?:https?:\/\/(?:t\.me|telegram\.me)\/|tg:\/\/resolve\?domain=)([a-zA-Z0-9_]{4,32})/gi);
    const tgSkip = new Set(['share', 's', 'addstickers', 'joinchat', 'prom_ua', 'promua', 'bigl_ua', 'horoshop', 'shopify', 'rozetka_ua', 'epicentrk']);
    for (const m of tgMatches) {
      if (!tgSkip.has(m[1].toLowerCase())) {
        resObj.telegram = '@' + m[1];
        break;
      }
    }

    // Viber
    const viberM = html.match(/viber:\/\/(?:chat\?number=|add\?number=)(?:%2B|\+)?(\d{10,12})/i);
    if (viberM) resObj.viber = normalizeUaPhone(viberM[1]) || ('+' + viberM[1]);
    else if (resObj.phone && /^\+380/.test(resObj.phone)) resObj.viber = resObj.phone;

    // Email
    const emails = (html.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}/g) || [])
      .map(e => e.toLowerCase())
      .filter(e => !/(?:\.png|\.jpg|\.jpeg|\.svg|\.webp|sentry|wixpress|example\.com|prom\.ua|bigl\.ua|shopify\.com|cloudflare|noreply|no-reply|email@address)/i.test(e));
    if (emails.length) resObj.email = emails[0];

    // Instagram (filter out platform handles like prom.pompom)
    const igMatches = html.matchAll(/https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9._]{3,30})/gi);
    const igSkip = new Set(['p', 'reel', 'explore', 'accounts', 'stories', 'prom.ua', 'prom.business', 'prom.pompom', 'bigl.ua', 'shopify', 'rozetka.com.ua', 'horoshop', 'epicentrk']);
    for (const m of igMatches) {
      if (!igSkip.has(m[1].toLowerCase())) {
        resObj.instagram = '@' + m[1];
        break;
      }
    }

    // Level-1 Card Audit: ONLY audit ACTUAL product pages (never homepage logos/banners!)
    if (isProm && sampleProductUrl) {
      resObj.cardAudit = await auditPromProductCard(sampleProductUrl);
    } else if (resObj.cms === 'Shopify') {
      const shAudit = await auditShopifyStore(url);
      if (shAudit.productCount !== null) resObj.productCount = shAudit.productCount;
      resObj.cardAudit = shAudit;
    } else if (!isProm) {
      resObj.cardAudit = await auditStandaloneProductPage(url, html);
    }

    // Standalone site: check /contacts if missing TG/Email/Phone
    if (!isProm && (!resObj.telegram || !resObj.email || !resObj.phone)) {
      try {
        const origin = new URL(url).origin;
        const cUrl = origin + (resObj.cms === 'Shopify' ? '/pages/contact' : '/contacts');
        await assertSafeExternalUrl(cUrl);
        const cRes = await fetch(cUrl, {
          headers: { 'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9,en;q=0.8' },
          redirect: 'follow',
          signal: AbortSignal.timeout(3000)
        });
        if (cRes.ok) {
          const cHtml = await cRes.text();
          if (!resObj.phone) {
            const cTel = cHtml.match(/href=["']tel:([^"']+)["']/i);
            if (cTel) resObj.phone = normalizeUaPhone(cTel[1]) || cTel[1].replace(/[^\d+]/g, '').slice(0, 16);
          }
          if (!resObj.telegram) {
            for (const m of cHtml.matchAll(/https?:\/\/(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{4,32})/gi)) {
              if (!tgSkip.has(m[1].toLowerCase())) { resObj.telegram = '@' + m[1]; break; }
            }
          }
          if (!resObj.email) {
            const cEmails = (cHtml.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}/g) || [])
              .map(e => e.toLowerCase())
              .filter(e => !/(?:\.png|\.jpg|\.jpeg|\.svg|\.webp|sentry|wixpress|example\.com|prom\.ua|shopify\.com|cloudflare|noreply|no-reply|email@address)/i.test(e));
            if (cEmails.length) resObj.email = cEmails[0];
          }
        }
      } catch { /* silent */ }
    }
  } catch { /* silent */ }
  if (resObj.phone || resObj.telegram || resObj.email || resObj.productCount !== null || resObj.cardAudit) {
    storeEnrichCache.set(cacheKey, { at: Date.now(), data: resObj });
    if (storeEnrichCache.size > 400) storeEnrichCache.clear();
  }
  return resObj;
}

async function scrapeEvoMarketplaceSellers(domain, searchQuery, maxCount = 25, timeoutMs = 3600) {
  const companies = [];
  const seenIds = new Set();
  const maxPages = Math.min(5, Math.max(1, Math.ceil(maxCount / 16)));
  const pageNums = Array.from({ length: maxPages }, (_, i) => i + 1);
  const deadline = Date.now() + timeoutMs + 600;

  const pageResults = await runWithConcurrency(pageNums, 3, async (page) => {
    if (Date.now() > deadline) return [];
    const cKey = `${domain}|${searchQuery.toLowerCase()}|${page}`;
    const cHit = evoSearchCache.get(cKey);
    if (cHit && (Date.now() - cHit.at) < STORE_PAGE_CACHE_TTL_MS) return cHit.data;
    try {
      const url = `https://${domain}/ua/search?search_term=${encodeURIComponent(searchQuery)}${page > 1 ? `&page=${page}` : ''}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9' },
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!res.ok) return [];
      const html = await res.text();
      const found = [];
      const rx = /"company":\{"id":(\d+),"__typename":"Company","name":"([^"]+)","slug":"([^"]+)"[^}]*?"regionName":"([^"]*)"[^}]*?(?:"opinionPositivePercent":(\d+)[^}]*?)?(?:"opinionTotal":(\d+))?/g;
      let m;
      while ((m = rx.exec(html)) !== null) {
        const id = m[1];
        const name = decodeHtml(m[2].replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
        const slug = m[3];
        const region = decodeHtml(m[4].replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
        const positivePct = m[5] ? parseInt(m[5], 10) : null;
        const reviews = m[6] ? parseInt(m[6], 10) : 0;

        // Look around the company object for product_id & image640 belonging to this company
        const ctx = html.slice(Math.max(0, m.index - 1200), m.index + 600);
        const pidM = ctx.match(/product_id=(\d+)/) || ctx.match(/\/p(\d{6,12})-[a-z0-9-]+\.html/i) || ctx.match(/"id":(\d{7,12}),"__typename":"Product"/);
        const imgM = ctx.match(/"image640":"(https:\/\/images\.(?:prom|bigl)\.ua\/[^"]+)"/);
        const sampleProductUrl = pidM ? `https://${domain}/ua/p${pidM[1]}-tovar.html` : '';
        const samplePhotoUrl = imgM ? imgM[1] : '';

        found.push({
          id,
          name,
          website: `https://${domain}/ua/c${id}-${slug}.html`,
          region: region || 'Україна',
          reviews,
          positivePct,
          sampleProductUrl,
          samplePhotoUrl
        });
      }
      if (found.length) {
        evoSearchCache.set(cKey, { at: Date.now(), data: found });
        if (evoSearchCache.size > 150) evoSearchCache.clear();
      }
      return found;
    } catch {
      return [];
    }
  });

  for (const arr of pageResults) {
    if (!Array.isArray(arr)) continue;
    for (const c of arr) {
      if (seenIds.has(c.id)) continue;
      seenIds.add(c.id);
      companies.push(c);
      if (companies.length >= maxCount) return companies;
    }
  }
  return companies;
}

async function searchDuckDuckGoHtml(query, maxResults = 15) {
  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'uk-UA,uk;q=0.9,en;q=0.8'
      },
      signal: AbortSignal.timeout(7000)
    });
    if (res.status !== 200) return [];
    const html = await res.text();
    const out = [];
    const seen = new Set();
    const blocks = html.split(/class="result results_links/i).slice(1);
    for (const b of blocks) {
      const uM = b.match(/uddg=([^&"]+)/);
      if (!uM) continue;
      const url = decodeURIComponent(uM[1]);
      if (seen.has(url)) continue;
      seen.add(url);
      const tM = b.match(/class="result__a"[^>]*>([\s\S]*?)<\/a>/i);
      const sM = b.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i);
      out.push({
        url,
        title: tM ? stripTags(tM[1]) : '',
        snippet: sM ? stripTags(sM[1]) : ''
      });
      if (out.length >= maxResults) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function searchGooglePlacesStores(textQuery, apiKey, maxCount = 20, lang = 'uk', pageToken = '') {
  if (!apiKey) return { places: [], nextPageToken: '' };
  try {
    const payload = { textQuery, languageCode: lang, maxResultCount: Math.min(20, Math.max(1, maxCount)) };
    if (pageToken) payload.pageToken = pageToken;
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,nextPageToken'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return { places: [], nextPageToken: '' };
    const data = await res.json();
    return {
      places: Array.isArray(data.places) ? data.places : [],
      nextPageToken: data.nextPageToken || ''
    };
  } catch {
    return { places: [], nextPageToken: '' };
  }
}

async function searchGooglePlacesMultiQuery(queries, apiKey, maxTotal = 25, lang = 'uk') {
  if (!apiKey || !queries.length) return [];
  const out = [];
  const seen = new Set();
  const batch = await Promise.allSettled(
    queries.slice(0, Math.min(queries.length, Math.max(1, Math.ceil(maxTotal / 18)))).map(q =>
      searchGooglePlacesStores(q, apiKey, 20, lang)
    )
  );
  for (const r of batch) {
    if (r.status !== 'fulfilled') continue;
    for (const p of r.value.places) {
      const id = p.id || p.websiteUri || p.displayName?.text;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(p);
      if (out.length >= maxTotal) return out;
    }
  }
  return out;
}

export async function scrapeProductCardClients({
  source = 'prom_ua',
  niche = 'автотовари',
  region = 'Україна',
  limit = 25,
  onlyUnder2000 = true,
  googleMapsApiKey = ''
} = {}) {
  const startedAt = Date.now();
  const HARD_DEADLINE = startedAt + 11500; // Safe with maxDuration=60 in vercel.json & fast UX
  const cleanNiche = String(niche || 'автотовари').trim();
  const cleanRegion = String(region || (source === 'shopify_global' ? 'USA' : 'Україна')).trim();
  const maxStores = Math.min(250, Math.max(5, Number(limit) || 25));
  const apiKey = googleMapsApiKey || process.env.GOOGLE_MAPS_API_KEY || '';
  const rawStores = [];

  // Normalize legacy source aliases
  const normSource = source === 'ua_stores' ? 'horoshop' : source;
  const isGlobal = normSource === 'shopify_global';
  const regionSuffix = cleanRegion && !/^україна$/i.test(cleanRegion) ? ` ${cleanRegion}` : '';
  const promQuery = normSource === 'wholesale_ua' ? `${cleanNiche} опт` : `${cleanNiche}${regionSuffix}`;

  // Build parallel discovery tasks: Google Places (reliable on Vercel cloud IPs!) + Prom.ua / DDG
  const placesQueriesMap = {
    prom_ua: [
      `інтернет магазин ${cleanNiche} ${cleanRegion}`,
      `${cleanNiche} купити магазин ${cleanRegion}`,
      `магазин ${cleanNiche} опт ${cleanRegion}`
    ],
    wholesale_ua: [
      `оптовий постачальник склад ${cleanNiche} ${cleanRegion}`,
      `опт ${cleanNiche} інтернет магазин ${cleanRegion}`
    ],
    rozetka: [
      `інтернет магазин ${cleanNiche} ${cleanRegion}`,
      `магазин ${cleanNiche} доставка ${cleanRegion}`,
      `${cleanNiche} офіційний магазин ${cleanRegion}`
    ],
    epicentr: [
      `магазин ${cleanNiche} постачальник ${cleanRegion}`,
      `інтернет магазин ${cleanNiche} опт ${cleanRegion}`,
      `товари ${cleanNiche} склад ${cleanRegion}`
    ],
    horoshop: [
      `інтернет магазин ${cleanNiche} ${cleanRegion}`,
      `онлайн магазин ${cleanNiche} ${cleanRegion}`,
      `${cleanNiche} магазин сайт ${cleanRegion}`
    ],
    olx_shafa: [
      `магазин ${cleanNiche} ${cleanRegion}`,
      `шоурум ${cleanNiche} ${cleanRegion}`,
      `${cleanNiche} продаж ${cleanRegion}`
    ],
    shopify_global: [
      `${cleanNiche} online store ${cleanRegion}`,
      `${cleanNiche} ecommerce shop ${cleanRegion}`,
      `${cleanNiche} boutique store ${cleanRegion}`
    ]
  };

  const mpPlatformLabel = {
    prom_ua: 'Prom.ua / Укр. магазин',
    wholesale_ua: 'Опт / Постачальник',
    rozetka: 'Rozetka / Укр. магазин',
    epicentr: 'Епіцентр / Постачальник',
    horoshop: 'Хорошоп / Укр. сайт',
    olx_shafa: 'OLX / Shafa магазин',
    shopify_global: 'Shopify / E-commerce'
  }[normSource] || 'Інтернет-магазин';

  const fetchTarget = onlyUnder2000 ? Math.min(180, Math.max(25, Math.round(maxStores * 1.6))) : maxStores;

  const discoveryTasks = [];

  // STRICT MARKETPLACE DISCOVERY: never mix unrelated Google Maps sites into Prom/Rozetka/Epicentr/OLX!
  if (normSource === 'prom_ua' || normSource === 'wholesale_ua') {
    discoveryTasks.push(
      scrapeEvoMarketplaceSellers('prom.ua', promQuery, fetchTarget, 5800)
        .then(sellers => sellers.map(s => ({
          name: s.name,
          website: s.website,
          platform: normSource === 'wholesale_ua' ? 'Опт / Prom.ua' : 'Prom.ua',
          marketplaceKey: 'prom_ua',
          market: 'ua',
          niche: cleanNiche,
          region: s.region || cleanRegion,
          reviews: s.reviews,
          rating: s.positivePct ? `${s.positivePct}%` : '',
          productHint: s.reviews ? `${s.reviews} відгуків` : 'Активний селер Prom.ua',
          sampleProductUrl: s.sampleProductUrl,
          samplePhotoUrl: s.samplePhotoUrl,
          isProm: true
        })))
    );
    // Secondary Prom.ua seller discovery via DDG ONLY matching prom.ua domains
    discoveryTasks.push(
      searchDuckDuckGoHtml(`site:prom.ua/ua/c ${cleanNiche}`, Math.min(15, maxStores))
        .then(rows => rows.filter(d => /prom\.ua/i.test(d.url)).map(d => ({
          name: d.title.replace(/\s*[-|–—].*prom\.ua.*/i, '').trim().slice(0, 75) || 'Магазин Prom.ua',
          website: d.url,
          platform: 'Prom.ua',
          marketplaceKey: 'prom_ua',
          market: 'ua',
          niche: cleanNiche,
          region: cleanRegion,
          productHint: 'Селер Prom.ua',
          isProm: true
        })))
    );
  } else if (normSource === 'rozetka') {
    discoveryTasks.push(
      searchDuckDuckGoHtml(`site:rozetka.com.ua/ua/seller/ ${cleanNiche}`, Math.min(25, maxStores))
        .then(rows => rows.filter(d => /rozetka\.com\.ua\/(?:ua\/)?seller\//i.test(d.url)).map(d => {
          const slugM = d.url.match(/rozetka\.com\.ua\/(?:ua\/)?seller\/([^/?#]+)/i);
          const cleanName = d.title.replace(/\s*[-|–•].*rozetka.*/i, '').replace(/^Продавець\s+/i, '').trim().slice(0, 75) || (slugM ? slugM[1] : 'Продавець Rozetka');
          return {
            name: cleanName,
            website: d.url,
            platform: 'Rozetka',
            marketplaceKey: 'rozetka',
            market: 'ua',
            niche: cleanNiche,
            region: cleanRegion,
            productHint: d.snippet ? d.snippet.slice(0, 80) : 'Офіційний продавець Rozetka',
            isProm: false,
            needsFopEnrich: true
          };
        }))
    );
  } else if (normSource === 'epicentr') {
    discoveryTasks.push(
      searchDuckDuckGoHtml(`site:epicentrk.ua/ua/shop/ ${cleanNiche}`, Math.min(25, maxStores))
        .then(rows => rows.filter(d => /epicentrk\.ua/i.test(d.url)).map(d => ({
          name: d.title.replace(/\s*[-|–•].*Епіцентр.*/i, '').trim().slice(0, 75) || 'Товар / Продавець Епіцентр',
          website: d.url,
          platform: 'Епіцентр',
          marketplaceKey: 'epicentr',
          market: 'ua',
          niche: cleanNiche,
          region: cleanRegion,
          productHint: d.snippet ? d.snippet.slice(0, 80) : 'Маркетплейс Епіцентр',
          isProm: false,
          needsFopEnrich: true
        })))
    );
  } else if (normSource === 'olx_shafa') {
    discoveryTasks.push(
      searchDuckDuckGoHtml(`site:olx.ua/d/uk/obyavlenie/ ${cleanNiche}`, Math.min(20, maxStores))
        .then(rows => rows.filter(d => /olx\.ua/i.test(d.url)).map(d => ({
          name: d.title.replace(/\s*[-|–•].*OLX.*/i, '').trim().slice(0, 75) || 'Продавець OLX',
          website: d.url,
          platform: 'OLX',
          marketplaceKey: 'olx_shafa',
          market: 'ua',
          niche: cleanNiche,
          region: cleanRegion,
          productHint: d.snippet ? d.snippet.slice(0, 80) : 'Оголошення OLX',
          isProm: false
        })))
    );
    discoveryTasks.push(
      searchDuckDuckGoHtml(`site:shafa.ua ${cleanNiche}`, Math.min(12, maxStores))
        .then(rows => rows.filter(d => /shafa\.ua/i.test(d.url)).map(d => ({
          name: d.title.replace(/\s*[-|–•].*Shafa.*/i, '').trim().slice(0, 75) || 'Продавець Shafa',
          website: d.url,
          platform: 'Shafa',
          marketplaceKey: 'olx_shafa',
          market: 'ua',
          niche: cleanNiche,
          region: cleanRegion,
          productHint: d.snippet ? d.snippet.slice(0, 80) : 'Магазин на Shafa',
          isProm: false
        })))
    );
  } else if (normSource === 'horoshop') {
    // Standalone UA online stores (Horoshop / OpenCart / WooCommerce — strictly real store websites, NEVER maps.google.com!)
    if (apiKey) {
      discoveryTasks.push(
        searchGooglePlacesMultiQuery(placesQueriesMap.horoshop, apiKey, maxStores, 'uk')
          .then(places => places.filter(p => p.websiteUri && !/(?:instagram\.com|facebook\.com|t\.me|maps\.google)/i.test(p.websiteUri)).map(p => ({
            name: p.displayName?.text || 'Інтернет-магазин',
            website: p.websiteUri,
            prePhone: normalizeUaPhone(p.internationalPhoneNumber || p.nationalPhoneNumber) || p.internationalPhoneNumber || '',
            platform: 'Інтернет-магазин UA',
            marketplaceKey: 'horoshop',
            market: 'ua',
            niche: cleanNiche,
            region: p.formattedAddress || cleanRegion,
            reviews: p.userRatingCount || 0,
            rating: p.rating ? `${p.rating}★` : '',
            productHint: p.rating ? `★ ${p.rating} (${p.userRatingCount || 0} відг.)` : '',
            isProm: /prom\.ua/i.test(p.websiteUri)
          })))
      );
    }
    discoveryTasks.push(
      searchDuckDuckGoHtml(`"Працює на Хорошоп" ${cleanNiche}`, Math.min(15, maxStores))
        .then(rows => rows.filter(d => !/horoshop\.ua/i.test(d.url)).map(d => ({
          name: d.title.split(/[|–—-]/)[0].trim().slice(0, 70) || 'Хорошоп магазин',
          website: d.url,
          platform: 'Хорошоп',
          marketplaceKey: 'horoshop',
          market: 'ua',
          niche: cleanNiche,
          region: cleanRegion,
          productHint: 'Магазин на Хорошоп',
          isProm: false
        })))
    );
  } else if (normSource === 'shopify_global') {
    discoveryTasks.push(
      searchDuckDuckGoHtml(`site:myshopify.com ${cleanNiche}`, Math.min(20, maxStores))
        .then(rows => rows.map(d => {
          let origin = d.url;
          try { origin = new URL(d.url).origin; } catch {}
          return {
            name: d.title.split(/[|–—-]/)[0].trim().slice(0, 70) || 'Shopify Store',
            website: origin,
            platform: 'Shopify',
            marketplaceKey: 'shopify_global',
            market: 'global',
            niche: cleanNiche,
            region: cleanRegion,
            productHint: 'Shopify Store',
            isProm: false
          };
        }))
    );
    if (apiKey) {
      discoveryTasks.push(
        searchGooglePlacesMultiQuery(placesQueriesMap.shopify_global, apiKey, maxStores, 'en')
          .then(places => places.filter(p => p.websiteUri && !/(?:instagram\.com|facebook\.com|yelp\.com|maps\.google)/i.test(p.websiteUri)).map(p => ({
            name: p.displayName?.text || 'Online Store',
            website: p.websiteUri,
            prePhone: p.internationalPhoneNumber || p.nationalPhoneNumber || '',
            platform: 'E-commerce Store',
            marketplaceKey: 'shopify_global',
            market: 'global',
            niche: cleanNiche,
            region: p.formattedAddress || cleanRegion,
            reviews: p.userRatingCount || 0,
            rating: p.rating ? `${p.rating}★` : '',
            productHint: p.rating ? `★ ${p.rating} (${p.userRatingCount || 0})` : '',
            isProm: false
          })))
      );
    }
  }

  const settledDiscovery = await Promise.allSettled(discoveryTasks);
  for (const r of settledDiscovery) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) {
      rawStores.push(...r.value);
    }
  }

  // Deduplicate by website/name (prefer entries that have real website or Prom URL)
  const deduped = [];
  const seenKey = new Set();
  for (const st of rawStores) {
    const key = (st.website || st.name || '').toLowerCase().replace(/\/+$/, '');
    if (!key || seenKey.has(key)) continue;
    seenKey.add(key);
    deduped.push(st);
  }

  // Enrich contacts + run Level-1 real product-card audit WITHIN hard time budget (never hit Vercel 10s 504!)
  const enrichLimit = Math.min(deduped.length, 18);
  const deepCardAuditLimit = Math.min(deduped.length, 8);

  const enrichedAll = await runWithConcurrency(deduped.slice(0, Math.min(250, Math.round(maxStores * 1.5))), 8, async (st, idx) => {
    const timeLeft = HARD_DEADLINE - Date.now();
    const shouldEnrich = timeLeft > 1200 && idx < enrichLimit && st.website && !st.website.includes('maps.google.com') && !/rozetka\.com\.ua|olx\.ua|epicentrk\.ua/i.test(st.website);
    const shouldAuditProduct = timeLeft > 2200 && idx < deepCardAuditLimit && st.sampleProductUrl;
    const info = shouldEnrich
      ? await enrichStoreContacts(st.website, st.isProm, shouldAuditProduct ? st.sampleProductUrl : '')
      : { phone: '', telegram: '', viber: '', email: '', instagram: '', cms: '', productCount: null, cardAudit: null };

    const phone = info.phone || st.prePhone || '';
    const viber = info.viber || (phone && /^\+380/.test(phone) ? phone : '');
    const platform = info.cms || st.platform;
    const audit = computeCardAudit({
      audited: Boolean(info.cardAudit?.audited),
      productCount: info.productCount,
      photosCount: info.cardAudit?.photosCount ?? null,
      descLength: info.cardAudit?.descLength ?? null,
      specsCount: info.cardAudit?.specsCount ?? null,
      titleLength: info.cardAudit?.titleLength ?? null,
      tagsCount: info.cardAudit?.tagsCount ?? null,
      platform
    });

    const sampleProductUrl = info.cardAudit?.sampleProductUrl || st.sampleProductUrl || '';
    const samplePhotoUrl = info.cardAudit?.samplePhotoUrl || st.samplePhotoUrl || '';
    const auditedProductTitle = info.cardAudit?.productTitle || '';

    let group = 'medium_audit';
    if (st.market === 'global') group = 'global_shopify';
    else if (st.needsFopEnrich || (!info.telegram && !phone && !viber && !info.email)) group = 'marketplace_direct';
    else if (audit.under2000 && (info.telegram || phone || viber)) group = 'hot_under_2k';

    return {
      id: hashId('pcc', `${st.name}-${st.website}`),
      name: st.name,
      website: st.website,
      platform,
      marketplaceKey: st.marketplaceKey || normSource,
      market: st.market,
      niche: st.niche,
      region: st.region,
      reviews: st.reviews || 0,
      rating: st.rating || '',
      storeAbout: info.storeAbout || '',
      productCount: audit.productCount,
      under2000: audit.under2000,
      productHint: audit.productCount !== null
        ? `${audit.productCount.toLocaleString('uk-UA')} товарів${st.reviews ? ` · ${st.reviews} відг.` : ''}`
        : (st.productHint || ''),
      auditScore: audit.score,
      audited: audit.audited,
      auditedProductTitle,
      defects: audit.defects,
      mainDefect: audit.mainDefect,
      photosCount: audit.photosCount,
      descLength: audit.descLength,
      specsCount: audit.specsCount,
      sampleProductUrl,
      samplePhotoUrl,
      phone,
      telegram: info.telegram || '',
      viber,
      email: info.email || '',
      instagram: info.instagram || '',
      pain: `Оцінка карток: ${audit.score}/10 — ${audit.mainDefect}`,
      group
    };
  });

  // Apply ≤ 2 000 products filter
  let filtered = enrichedAll;
  let skippedGiants = 0;
  if (onlyUnder2000) {
    filtered = enrichedAll.filter(st => {
      if (st.productCount !== null && st.productCount > 2000) {
        skippedGiants++;
        return false;
      }
      return true;
    });
  }

  // Sort: stores with direct contacts + ≤ 2000 SKU + lowest auditScore FIRST
  filtered.sort((a, b) => {
    const aHasDirect = (a.telegram ? 3 : 0) + (a.phone || a.viber ? 2 : 0) + (a.email ? 1 : 0);
    const bHasDirect = (b.telegram ? 3 : 0) + (b.phone || b.viber ? 2 : 0) + (b.email ? 1 : 0);
    const aUnder = a.productCount !== null && a.productCount <= 2000 ? 1 : 0;
    const bUnder = b.productCount !== null && b.productCount <= 2000 ? 1 : 0;
    if (bUnder !== aUnder) return bUnder - aUnder;
    const aScore = Number.isFinite(a.auditScore) ? a.auditScore : 99;
    const bScore = Number.isFinite(b.auditScore) ? b.auditScore : 99;
    if (aScore !== bScore) return aScore - bScore;
    return bHasDirect - aHasDirect;
  });

  const finalList = filtered.slice(0, maxStores);

  const groups = {
    hot_under_2k: [],
    medium_audit: [],
    marketplace_direct: [],
    global_shopify: []
  };
  for (const item of finalList) {
    if (groups[item.group]) groups[item.group].push(item);
    else groups.medium_audit.push(item);
  }

  return {
    ok: true,
    source: normSource,
    niche: cleanNiche,
    region: cleanRegion,
    onlyUnder2000,
    skippedGiants,
    elapsedMs: Date.now() - startedAt,
    total: finalList.length,
    groups,
    items: finalList
  };
}

// ---------------------------------------------------------------------------
// LEVEL-2 DEEP AI / VISION CARD AUDITOR (Gemini Vision + Marketplace Checklist)
// ---------------------------------------------------------------------------
async function runDeepCardAudit(rawStore = {}, secretGeminiKey = '') {
  const store = { ...rawStore };
  // If this store wasn't audited during the fast batch search, fetch live right now!
  if ((store.photosCount === null || store.photosCount === undefined) && store.website && !store.website.includes('maps.google.com') && !/rozetka\.com\.ua|olx\.ua|epicentrk\.ua/i.test(store.website)) {
    try {
      const liveInfo = await enrichStoreContacts(store.website, /prom\.ua|bigl\.ua/i.test(store.website), store.sampleProductUrl || '');
      if (liveInfo.productCount !== null) store.productCount = liveInfo.productCount;
      if (liveInfo.cms) store.platform = liveInfo.cms;
      if (liveInfo.cardAudit) {
        const a = computeCardAudit({
          productCount: store.productCount,
          photosCount: liveInfo.cardAudit.photosCount ?? null,
          descLength: liveInfo.cardAudit.descLength ?? null,
          specsCount: liveInfo.cardAudit.specsCount ?? null,
          titleLength: liveInfo.cardAudit.titleLength ?? null,
          tagsCount: liveInfo.cardAudit.tagsCount ?? null,
          platform: store.platform
        });
        store.auditScore = a.score;
        store.defects = a.defects;
        store.mainDefect = a.mainDefect;
        store.photosCount = a.photosCount;
        store.descLength = a.descLength;
        store.specsCount = a.specsCount;
        if (liveInfo.cardAudit.samplePhotoUrl) store.samplePhotoUrl = liveInfo.cardAudit.samplePhotoUrl;
        if (liveInfo.cardAudit.sampleProductUrl) store.sampleProductUrl = liveInfo.cardAudit.sampleProductUrl;
      }
    } catch { /* proceed with existing store fields */ }
  }

  const apiKey = secretGeminiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
  const score = Number(store.auditScore || 6);
  const defects = Array.isArray(store.defects) && store.defects.length ? store.defects : [store.mainDefect || 'неповне заповнення характеристик та описів'];
  const skuCount = store.productCount !== null && store.productCount !== undefined ? Number(store.productCount) : null;
  const reviewsCount = Number(store.reviews || 0);
  const hasDirectContact = !!(store.telegram || store.phone || store.viber || store.email);

  // Deterministic business verdict: is it actually worth pitching this store?
  let verdictBadge = 'ТАК — ВАРТО ПИСАТИ';
  let verdictReason = '';
  if (skuCount !== null && skuCount > 2000) {
    verdictBadge = 'НИЗЬКИЙ ПРІОРИТЕТ (ГІГАНТ)';
    verdictReason = `У магазину ${skuCount.toLocaleString('uk-UA')} товарів — ймовірно вже є штатний контент-відділ або автоматичні фіди. Шанс закрити нижчий, краще фокусуватись на магазинах до 2 000 SKU.`;
  } else if (score <= 7 && hasDirectContact) {
    verdictBadge = 'ТАК — ГАРЯЧИЙ КЛІЄНТ';
    verdictReason = `Ідеальний сегмент (${skuCount ? `${skuCount} товарів` : 'середній магазин'}${reviewsCount ? `, ${reviewsCount} відгуків — є реальні продажі` : ''}), у картках є явні прогалини (${store.mainDefect || defects[0]}) і є прямий контакт для звʼязку. Писати однозначно варто!`;
  } else if (hasDirectContact) {
    verdictBadge = 'ТАК — МОЖНА ПРОБУВАТИ';
    verdictReason = `Живий магазин (${skuCount ? `${skuCount} товарів` : 'активний каталог'}${reviewsCount ? `, ${reviewsCount} відгуків` : ''}) із прямим контактом. Картки непогані (${score}/10), але можна зайти через пропозицію швидкого заливу новинок і прайсів постачальників (5 тест-карток безкоштовно).`;
  } else {
    verdictBadge = 'СЕРЕДНІЙ ПРІОРИТЕТ (ПОТРІБЕН ПОШУК КОНТАКТУ)';
    verdictReason = `Прямого телефону/TG на сторінці не знайдено — варто зайти через «Знайти TG / ФОП в Google» або внутрішній чат майданчика.`;
  }

  const storeProfileLine = [
    `Ніша / що продає: ${store.niche || 'інтернет-торгівля'}${store.storeAbout ? ` — ${store.storeAbout.slice(0, 120)}` : ''}.`,
    `Масштаб і продажі: ${skuCount !== null ? `${skuCount.toLocaleString('uk-UA')} товарів у каталозі` : 'розмір каталогу уточнюється'} · ${reviewsCount > 0 ? `${reviewsCount} відгуків${store.rating ? ` (${store.rating})` : ''} — магазин реально продає` : 'відгуки не вказані або молодий магазин'}.`
  ].join(' ');

  const fallbackResult = {
    score,
    aiPowered: false,
    verdictBadge,
    verdictReason,
    storeProfile: storeProfileLine,
    summary: `Магазин «${store.name || 'Селер'}» (${store.platform || 'Маркетплейс'}${skuCount ? `, ${skuCount} товарів` : ''}) — оцінка карток ${score}/10. Головна точка росту: ${store.mainDefect || defects[0]}.`,
    checklist: [
      `Фото: ${store.photosCount !== null && store.photosCount !== undefined ? `${store.photosCount} шт. на перевіреній картці` : 'варто перевірити білий фон і додати 4–6 ракурсів без водяних знаків'}.`,
      `Опис: ${store.descLength !== null && store.descLength !== undefined ? `${store.descLength} символів (оптимум 600–1200 симв. з ключами)` : 'короткий опис без ключових запитів'}.`,
      `Характеристики: ${store.specsCount !== null && store.specsCount !== undefined ? `${store.specsCount} полів (для фільтрів маркетплейсу бажано 8–12+)` : 'неповні характеристики під фільтри'}.`,
      `Контакти: ${[store.telegram, store.phone, store.email, store.instagram].filter(Boolean).join(', ') || 'пошук через Google / чат маркетплейсу'}.`
    ],
    readyPitch: `Вітаю! Глянув ваш магазин «${store.name || ''}» на ${store.platform || 'маркетплейсі'} — звернув увагу, що в картках ${store.mainDefect || 'не вистачає характеристик та структурованого опису'}, через це частина товарів втрачає покази у фільтрах. Можемо безкоштовно оформити 5 тестових карток (фото, характеристики, SEO-опис), щоб ви побачили різницю. Скинете 5 артикулів на тест?`
  };

  if (!apiKey || apiKey.trim().length < 10) {
    return fallbackResult;
  }

  try {
    const parts = [];
    const promptText = `Ти — топ-експерт із маркетплейсів України (Rozetka, Prom.ua, Епіцентр, Хорошоп, Shopify).
Проаналізуй магазин і його картку товару, щоб дати фрілансеру/студії чесний вердикт: ЧИ Є СЕНС ЇМ ПИСАТИ і пропонувати послуги наповнення карток товарів.

Дані магазину:
- Назва: ${store.name || 'Невідомо'}
- Платформа: ${store.platform || 'Маркетплейс'}
- Ніша: ${store.niche || ''}
- Опис магазину: ${store.storeAbout || 'немає'}
- Кількість товарів: ${skuCount ?? 'невідомо'}
- Відгуків / рейтинг: ${reviewsCount} (${store.rating || 'н/д'})
- Регіон: ${store.region || 'Україна'}
- Контакти: ${[store.telegram, store.phone, store.email, store.instagram].filter(Boolean).join(', ') || 'немає прямого'}
- Фото на картці: ${store.photosCount ?? 'невідомо'}
- Довжина опису: ${store.descLength ?? 'невідомо'} символів
- Характеристик: ${store.specsCount ?? 'невідомо'}
- Виявлені косяки кодом: ${defects.join('; ')}

Якщо прикріплене фото товару — ОБОВ'ЯЗКОВО оціни білий фон і наявність водяних знаків.

Поверни СТРОГО валідний JSON без markdown-обгортки:
{
  "score": <число від 1 до 10>,
  "verdictBadge": "<одне з: ТАК — ГАРЯЧИЙ КЛІЄНТ | ТАК — ВАРТО ПИСАТИ | СЛАБКИЙ ПРІОРИТЕТ>",
  "verdictReason": "<1-2 чесних речення українською: чи реально цьому магазину потрібен контент-менеджер і чому>",
  "storeProfile": "<1-2 речення українською: що продає магазин, який масштаб по товарах і відгуках/продажах>",
  "summary": "<1-2 речення: головний косяк карток>",
  "checklist": ["<пункт 1 про фото/фон/водяні знаки>", "<пункт 2 про опис і SEO>", "<пункт 3 про характеристики>", "<пункт 4 про продажі/масштаб>"],
  "readyPitch": "<готове коротке персоналізоване повідомлення власнику до 70 слів із назвою магазину, 1 конкретним косяком і пропозицією 5 безкоштовних тестових карток>"
}`;

    parts.push({ text: promptText });

    if (store.samplePhotoUrl && /^https?:\/\//i.test(store.samplePhotoUrl)) {
      try {
        await assertSafeExternalUrl(store.samplePhotoUrl);
        const imgRes = await fetch(store.samplePhotoUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(3500) });
        if (imgRes.ok) {
          const ct = imgRes.headers.get('content-type') || 'image/jpeg';
          if (/^image\/(jpeg|jpg|png|webp)/i.test(ct)) {
            const buf = Buffer.from(await imgRes.arrayBuffer());
            if (buf.length > 500 && buf.length < 2_500_000) {
              parts.push({ inline_data: { mime_type: ct.split(';')[0], data: buf.toString('base64') } });
            }
          }
        }
      } catch { /* proceed text-only */ }
    }

    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { temperature: 0.25, responseMimeType: 'application/json' }
      }),
      signal: AbortSignal.timeout(10000)
    });

    if (res.ok) {
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim());
      if (parsed && parsed.summary && Array.isArray(parsed.checklist)) {
        return {
          score: Math.max(1, Math.min(10, Number(parsed.score) || score)),
          aiPowered: true,
          visionUsed: parts.length > 1,
          verdictBadge: String(parsed.verdictBadge || verdictBadge),
          verdictReason: String(parsed.verdictReason || verdictReason),
          storeProfile: String(parsed.storeProfile || storeProfileLine),
          summary: String(parsed.summary),
          checklist: parsed.checklist.slice(0, 5).map(String),
          readyPitch: String(parsed.readyPitch || fallbackResult.readyPitch)
        };
      }
    }
  } catch { /* fallback */ }

  return fallbackResult;
}

// ---------------------------------------------------------------------------
// AI OUTREACH (DenisWeb Studio Agency Positioning)
// ---------------------------------------------------------------------------
function buildOfflineProductCardOffer(item, isClientStore = false) {
  const market = item.market || 'ua';
  const platformsStr = (item.platforms && item.platforms.length)
    ? item.platforms.join(', ')
    : (item.platform || (market === 'global' ? 'Shopify / WooCommerce' : 'Rozetka / Prom.ua'));
  const targetName = item.name || item.authorName || item.title || '';

  if (market === 'global') {
    if (isClientStore) {
      return `Hi${targetName ? ` ${targetName} team` : ''}!

I'm reaching out from DenisWeb Studio. We specialize in fast, accurate product catalog management, supplier data parsing, and clean CSV/bulk uploads for ${platformsStr}.

If you regularly add new products or need to scale your store catalog (with clean variations, SEO descriptions, and watermark-free images), our team can handle 500–5,000+ SKUs 5x faster than manual entry.

Send us 5 sample product links or SKUs — we'll prepare a free sample batch today so you can check the quality. Open to a quick test?`;
    }
    return `Hi! I saw your post regarding "${item.title || 'product catalog upload'}".

Our agency, DenisWeb Studio, specializes in bulk product listing, supplier catalog migration, and clean CSV/feed preparation for ${platformsStr} (including proper variations, attributes, SEO copy, and clean images).

We have a streamlined QA & import workflow that delivers 5x faster than manual data entry with zero formatting errors. Send over 5 sample links or SKUs and I'll prepare a free sample for you today so you can see the quality firsthand.`;
  }

  if (isClientStore) {
    return `Вітаю! Бачу ваш магазин ${targetName ? `«${targetName}»` : ''} (${platformsStr}) — крутий асортимент.

Я з веб-студії DenisWeb Studio, ми спеціалізуємося на швидкому наповненні та масштабуванні інтернет-магазинів під ключ. Якщо вам потрібно регулярно додавати нові позиції (з прайсів постачальників, інших сайтів або просто за списком назв/артикулів) — заберемо це повністю на себе: фото без водяних знаків, характеристики під фільтри, SEO-описи та правильні категорії.

Робимо в 5 разів швидше за штатного контент-менеджера. Готові безкоштовно зробити 5 тестових карток із вашого списку, щоб ви оцінили рівень якості. Актуально зараз?`;
  }

  return `Вітаю! Зацікавив ваш запит «${item.title || 'наповнення карток товарів'}».

Представляю команду DenisWeb Studio — професійно займаємося наповненням інтернет-магазинів і маркетплейсів (${platformsStr}). Працюємо як із готовими прайсами, так і «з нуля» лише за списком назв чи артикулів: підтягуємо якісні фото без водяних знаків, усі обов'язкові характеристики під модерацію та грамотні SEO-описи.

У нас налагоджена система контролю якості, тому здаємо великі обсяги в 3–5 разів швидше за стандартні терміни (можемо працювати як відрядно за картку, так і на постійній основі).

Готовий безкоштовно зробити 5 тестових карток прямо зараз, щоб ви оцінили якість. Скинете приклади товарів?`;
}

async function generateProductCardAiOffer(item, isClientStore = false, secretGeminiKey = '') {
  const apiKey = secretGeminiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  const model = process.env.GEMINI_MODEL || 'gemini-1.5-flash';
  const fallback = buildOfflineProductCardOffer(item, isClientStore);

  if (!apiKey || apiKey.trim().length < 10) {
    return { offer: fallback, aiGenerated: false };
  }

  try {
    const isGlobal = item.market === 'global';
    const prompt = isGlobal
      ? `You are a B2B sales manager at DenisWeb Studio (e-commerce agency specializing in bulk product listing, catalog migration, Shopify/WooCommerce/Amazon/eBay CSV & product uploads).
Write a concise, confident, natural English outreach message (max 110 words) for this lead:
Title/Store: ${item.title || item.name}
Platform: ${(item.platforms || []).join(', ') || item.platform || 'E-commerce'}
Details: ${(item.text || item.pain || '').slice(0, 500)}

RULES:
- Position as an agency with a streamlined QA & import workflow (NEVER mention bots, scripts, or AI).
- Offer 5 free sample product cards/rows today to prove quality.
- Direct, human, no placeholders like [Your Name].`
      : `Ти — менеджер веб-студії DenisWeb Studio, яка спеціалізується на швидкому наповненні інтернет-магазинів і маркетплейсів (Rozetka, Prom.ua, Хорошоп, Zakupka, Bigl, Shopify) картками товарів під ключ.
Напиши коротке, ділове, впевнене повідомлення українською мовою (до 110 слів) для цього ліда:
Назва/Магазин: ${item.title || item.name}
Платформа: ${(item.platforms || []).join(', ') || item.platform || 'Інтернет-магазин'}
Деталі: ${(item.text || item.pain || '').slice(0, 500)}

ПРАВИЛА:
- Пиши від імені студії DenisWeb Studio (НІКОЛИ не згадуй скрипти, парсери чи ботів — кажи «налагоджена система контролю якості та імпорту / команда»).
- Обов'язково запропонуй зробити 5 тестових карток безкоштовно, щоб замовник оцінив якість.
- Без води, без дужок типу [Ім'я].`;

    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.35 }
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (res.ok) {
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text && text.length > 30) return { offer: text, aiGenerated: true };
    }
  } catch { /* fallback */ }
  return { offer: fallback, aiGenerated: false };
}

// ---------------------------------------------------------------------------
// Serverless / Express HTTP Handler
// ---------------------------------------------------------------------------
export default async function handler(req, res) {
  applySecurityHeaders(req, res);
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const session = requireAuth(req, res, { ownerOnly: false });
  if (!session) return;

  try {
    if (req.method === 'GET') {
      const force = req.query?.force === '1' || req.query?.refresh === '1';
      const data = await scrapeProductCardJobs({ force });
      return res.status(200).json(data);
    }

    if (req.method === 'POST') {
      let body = req.body || {};
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      const action = body.action || 'search-clients';

      if (action === 'search-clients') {
        const data = await scrapeProductCardClients({
          source: body.source || 'prom_ua',
          niche: body.niche || 'автотовари',
          region: body.region || 'Україна',
          limit: body.limit || 25,
          onlyUnder2000: body.onlyUnder2000 !== false,
          googleMapsApiKey: String(body.customGoogleMapsKey || session.secrets?.GOOGLE_MAPS_API_KEY || '').trim()
        });
        return res.status(200).json(data);
      }

      if (action === 'deep-audit') {
        const audit = await runDeepCardAudit(
          body.store || {},
          session.secrets?.GEMINI_API_KEY || ''
        );
        return res.status(200).json({ ok: true, audit });
      }

      if (action === 'ai-offer') {
        const out = await generateProductCardAiOffer(
          body.item || {},
          !!body.isClientStore,
          session.secrets?.GEMINI_API_KEY || ''
        );
        return res.status(200).json({ ok: true, ...out });
      }

      return res.status(400).json({ error: 'Unknown action' });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[ProductCards API] error:', err.message);
    return res.status(500).json({ error: err.message || 'Internal error' });
  }
}

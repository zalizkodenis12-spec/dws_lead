import { requireAuth, applySecurityHeaders } from './_lib/auth.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const GH_HEADERS = {
  'User-Agent': 'DWS-Lead-Bounty-Scanner/1.0',
  'Accept': 'application/vnd.github+json'
};

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedResult = null;
let cachedAt = 0;

const SPAM_REPO_RX = /(?:e2e-verify|test-bounty|bugb|boss-issues|example-bounty|dummy|sandbox)/i;

function stripMarkdown(str = '') {
  return String(str || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~]/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractUsdAmount(text = '', labels = []) {
  const labelStr = (labels || []).map(l => typeof l === 'string' ? l : (l.name || '')).join(' ');
  const sources = [labelStr, String(text || '')];
  for (const src of sources) {
    const m = src.match(/\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([kK])?/);
    if (m) {
      let val = parseFloat(m[1].replace(/,/g, ''));
      if (m[2]) val *= 1000;
      if (!isNaN(val) && val >= 5 && val <= 500000) return Math.round(val);
    }
    const m2 = src.match(/(\d{1,3}(?:,\d{3})+|\d+)\s*(?:USDC|USDT|USD)\b/i);
    if (m2) {
      const val = parseFloat(m2[1].replace(/,/g, ''));
      if (!isNaN(val) && val >= 5 && val <= 500000) return Math.round(val);
    }
  }
  return 0;
}

function classifyBountyCategory(title = '', desc = '', labels = []) {
  const hay = `${title} ${desc} ${(labels || []).join(' ')}`.toLowerCase();
  if (/(audit|security|smart\s*contract|solidity|vulnerability|exploit)/i.test(hay)) return 'audit';
  if (/(telegram|bot|mini\s*app|discord|agent|automation|scraper|parser)/i.test(hay)) return 'bot';
  if (/(design|ui\/ux|figma|video|animation|thread|writing|article|content|meme|twitter)/i.test(hay)) return 'content';
  return 'dev';
}

// 1. SUPERTEAM EARN (Solana ecosystem: bounties & freelance projects, USDC/SOL)
async function fetchSuperteam() {
  const stat = {
    id: 'superteam',
    name: 'Superteam Earn',
    status: 'online',
    count: 0,
    cryptoNoKyc: true,
    payout: 'USDC / SOL (Phantom)',
    url: 'https://earn.superteam.fun/bounties/'
  };
  const items = [];
  try {
    const [rBounties, rProjects] = await Promise.allSettled([
      fetch('https://earn.superteam.fun/api/listings/?take=40&type=bounty', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) }),
      fetch('https://earn.superteam.fun/api/listings/?take=40&type=project', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) })
    ]);
    const raw = [];
    for (const r of [rBounties, rProjects]) {
      if (r.status === 'fulfilled' && r.value.ok) {
        const arr = await r.value.json().catch(() => []);
        if (Array.isArray(arr)) raw.push(...arr);
      }
    }
    const now = Date.now();
    const seen = new Set();
    for (const x of raw) {
      if (!x || !x.id || seen.has(x.id)) continue;
      if (x.isWinnersAnnounced || (x.status && x.status !== 'OPEN')) continue;
      if (x.deadline && Date.parse(x.deadline) < now) continue;
      seen.add(x.id);
      const reward = Number(x.rewardAmount || x.maxRewardAsk || x.minRewardAsk || 0);
      const token = x.token || 'USDC';
      const isProject = x.type === 'project';
      const slugPath = isProject ? 'project' : 'bounty';
      const sponsorName = x.sponsor?.name || 'Superteam Sponsor';
      items.push({
        id: `superteam-${x.id}`,
        platform: 'superteam',
        platformName: 'Superteam Earn',
        title: String(x.title || 'Superteam Bounty').trim(),
        description: `${isProject ? 'Проєкт' : 'Баунті'} від ${sponsorName}. Відкрито прийом робіт до ${x.deadline ? new Date(x.deadline).toLocaleDateString('uk-UA') : 'дедлайну'}. Подавай готовий проєкт або заявку напряму на Superteam Earn.`,
        rewardUsd: reward,
        rewardLabel: reward > 0 ? `$${reward.toLocaleString('en-US')} ${token}` : (x.compensationType === 'variable' ? 'Variable / Домовленість' : 'Призовий пул'),
        payoutMethod: `${token} · Phantom (без KYC)`,
        cryptoNoKyc: true,
        howToTake: isProject
          ? 'Подай коротку заявку + посилання на портфоліо, після апруву виконуй.'
          : 'Без апруву: бери завдання, деплой рішення і здавай посилання до дедлайну.',
        url: x.slug ? `https://earn.superteam.fun/listings/${slugPath}/${x.slug}` : 'https://earn.superteam.fun/bounties/',
        repoOrSponsor: sponsorName,
        tags: [isProject ? 'Project' : 'Bounty', token, x.agentAccess ? 'AI-Friendly' : 'Web3'].filter(Boolean),
        deadline: x.deadline || null,
        updatedAt: x.deadline || new Date().toISOString(),
        category: classifyBountyCategory(x.title, sponsorName, [x.type])
      });
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (err) {
    stat.status = 'offline';
    stat.note = err.message;
  }
  return { stat, items };
}

// 2. ALGORA (GitHub Issues with official Algora "💎 Bounty" label)
async function fetchAlgora() {
  const stat = {
    id: 'algora',
    name: 'Algora',
    status: 'online',
    count: 0,
    cryptoNoKyc: false,
    payout: 'Stripe (USD)',
    url: 'https://algora.io/challenges'
  };
  const items = [];
  try {
    const url = 'https://api.github.com/search/issues?q=label:%22%F0%9F%92%8E+Bounty%22+is:issue+is:open&sort=updated&order=desc&per_page=25';
    const r = await fetch(url, { headers: GH_HEADERS, signal: AbortSignal.timeout(7000) });
    if (!r.ok) {
      stat.status = r.status === 403 ? 'rate_limited' : 'offline';
      stat.note = `GitHub HTTP ${r.status}`;
      return { stat, items };
    }
    const data = await r.json();
    for (const issue of (data.items || [])) {
      const repo = (issue.repository_url || '').split('/').slice(-2).join('/');
      if (!repo || SPAM_REPO_RX.test(repo) || SPAM_REPO_RX.test(issue.title || '')) continue;
      const labels = (issue.labels || []).map(l => l.name).filter(Boolean);
      const reward = extractUsdAmount(`${issue.title}\n${(issue.body || '').slice(0, 600)}`, labels);
      const cleanDesc = stripMarkdown(issue.body || '').slice(0, 260) || `Відкрита GitHub-задача в репозиторії ${repo}.`;
      items.push({
        id: `algora-${issue.id}`,
        platform: 'algora',
        platformName: 'Algora',
        title: String(issue.title || '').replace(/^💎\s*Bounty\s*:?\s*/i, '').trim(),
        description: cleanDesc,
        rewardUsd: reward,
        rewardLabel: reward > 0 ? `$${reward.toLocaleString('en-US')}` : '💎 Algora Bounty',
        payoutMethod: 'Stripe (USD)',
        cryptoNoKyc: false,
        howToTake: 'Напиши коментар /attempt у GitHub Issue і відкрий робочий Pull Request.',
        url: issue.html_url,
        repoOrSponsor: repo,
        tags: labels.filter(l => !l.includes('Bounty')).slice(0, 3),
        deadline: null,
        updatedAt: issue.updated_at || issue.created_at,
        category: classifyBountyCategory(issue.title, cleanDesc, labels)
      });
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (err) {
    stat.status = 'offline';
    stat.note = err.message;
  }
  return { stat, items };
}

// 3. ONLYDUST (Open-source Starknet / Stellar / Rust / TS GitHub issues)
async function fetchOnlyDust() {
  const stat = {
    id: 'onlydust',
    name: 'OnlyDust',
    status: 'online',
    count: 0,
    cryptoNoKyc: true,
    payout: 'USDC / STRK / XLM',
    url: 'https://app.onlydust.com/'
  };
  const items = [];
  try {
    const url = 'https://api.github.com/search/issues?q=label:%22onlydust%22+is:issue+is:open&sort=updated&order=desc&per_page=20';
    const r = await fetch(url, { headers: GH_HEADERS, signal: AbortSignal.timeout(7000) });
    if (!r.ok) {
      stat.status = r.status === 403 ? 'rate_limited' : 'offline';
      stat.note = `GitHub HTTP ${r.status}`;
      return { stat, items };
    }
    const data = await r.json();
    for (const issue of (data.items || [])) {
      const repo = (issue.repository_url || '').split('/').slice(-2).join('/');
      if (!repo || SPAM_REPO_RX.test(repo)) continue;
      const labels = (issue.labels || []).map(l => l.name).filter(Boolean);
      const reward = extractUsdAmount(`${issue.title}\n${(issue.body || '').slice(0, 600)}`, labels);
      const cleanDesc = stripMarkdown(issue.body || '').slice(0, 260) || `Open-source задача OnlyDust у репозиторії ${repo}.`;
      items.push({
        id: `onlydust-${issue.id}`,
        platform: 'onlydust',
        platformName: 'OnlyDust',
        title: String(issue.title || '').trim(),
        description: cleanDesc,
        rewardUsd: reward,
        rewardLabel: reward > 0 ? `$${reward.toLocaleString('en-US')} USDC` : 'OnlyDust Reward',
        payoutMethod: 'USDC / STRK / XLM (гаманець)',
        cryptoNoKyc: true,
        howToTake: 'Підключи GitHub на app.onlydust.com, натисни Apply на Issue і здай PR.',
        url: issue.html_url,
        repoOrSponsor: repo,
        tags: labels.filter(l => !/^onlydust$/i.test(l)).slice(0, 3),
        deadline: null,
        updatedAt: issue.updated_at || issue.created_at,
        category: classifyBountyCategory(issue.title, cleanDesc, labels)
      });
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (err) {
    stat.status = 'offline';
    stat.note = err.message;
  }
  return { stat, items };
}

// 4. OPIRE (Official API + GitHub Issues)
async function fetchOpire() {
  const stat = {
    id: 'opire',
    name: 'Opire',
    status: 'online',
    count: 0,
    cryptoNoKyc: false,
    payout: 'Stripe (USD)',
    url: 'https://app.opire.dev/'
  };
  const items = [];
  const seenUrls = new Set();
  try {
    const r = await fetch('https://api.opire.dev/rewards', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
    if (r.ok) {
      const arr = await r.json().catch(() => []);
      if (Array.isArray(arr)) {
        for (const x of arr) {
          if (!x || !x.url || SPAM_REPO_RX.test(x.url) || SPAM_REPO_RX.test(x.title || '')) continue;
          const cents = Number(x.pendingPrice?.value || 0);
          const usd = cents > 0 ? Math.round(cents / 100) : 0;
          seenUrls.add(x.url);
          const repoMatch = x.url.match(/github\.com\/([^/]+\/[^/]+)/i);
          const repo = repoMatch ? repoMatch[1] : 'GitHub';
          items.push({
            id: `opire-${x.id}`,
            platform: 'opire',
            platformName: 'Opire',
            title: String(x.title || 'Opire Bounty').trim(),
            description: `Активна винагорода на Opire для репозиторію ${repo}. ${Array.isArray(x.tryingUsers) && x.tryingUsers.length ? `Зараз пробують: ${x.tryingUsers.length}` : 'Ще ніхто не взяв у роботу!'}`,
            rewardUsd: usd,
            rewardLabel: usd > 0 ? `$${usd.toLocaleString('en-US')}` : 'Opire Reward',
            payoutMethod: 'Stripe (USD)',
            cryptoNoKyc: false,
            howToTake: 'Коментуй /try у GitHub Issue, роби PR і вкажи /claim у описі PR.',
            url: x.url,
            repoOrSponsor: repo,
            tags: (x.programmingLanguages || []).slice(0, 3),
            deadline: null,
            updatedAt: x.createdAt ? new Date(x.createdAt).toISOString() : new Date().toISOString(),
            category: classifyBountyCategory(x.title, '', x.programmingLanguages || [])
          });
        }
      }
    }

    // Supplement with live open GitHub issues referencing opire.dev
    const gh = await fetch('https://api.github.com/search/issues?q=%22opire.dev%22+is:issue+is:open&sort=updated&order=desc&per_page=10', {
      headers: GH_HEADERS,
      signal: AbortSignal.timeout(7000)
    });
    if (gh.ok) {
      const data = await gh.json().catch(() => ({}));
      for (const issue of (data.items || [])) {
        if (!issue.html_url || seenUrls.has(issue.html_url)) continue;
        const repo = (issue.repository_url || '').split('/').slice(-2).join('/');
        if (!repo || SPAM_REPO_RX.test(repo)) continue;
        const labels = (issue.labels || []).map(l => l.name).filter(Boolean);
        const reward = extractUsdAmount(`${issue.title}\n${(issue.body || '').slice(0, 700)}`, labels);
        const cleanDesc = stripMarkdown(issue.body || '').slice(0, 240) || `Задача з винагородою Opire у ${repo}.`;
        items.push({
          id: `opire-gh-${issue.id}`,
          platform: 'opire',
          platformName: 'Opire',
          title: String(issue.title || '').trim(),
          description: cleanDesc,
          rewardUsd: reward,
          rewardLabel: reward > 0 ? `$${reward.toLocaleString('en-US')}` : 'Opire Reward',
          payoutMethod: 'Stripe (USD)',
          cryptoNoKyc: false,
          howToTake: 'Коментуй /try у GitHub Issue і здай PR із командою /claim.',
          url: issue.html_url,
          repoOrSponsor: repo,
          tags: labels.slice(0, 3),
          deadline: null,
          updatedAt: issue.updated_at || issue.created_at,
          category: classifyBountyCategory(issue.title, cleanDesc, labels)
        });
      }
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (err) {
    stat.status = 'offline';
    stat.note = err.message;
  }
  return { stat, items };
}

// 5. BOSS.DEV (GitHub Issues with boss.dev bounties)
async function fetchBossDev() {
  const stat = {
    id: 'boss',
    name: 'Boss.dev',
    status: 'online',
    count: 0,
    cryptoNoKyc: false,
    payout: 'USD (Boss.dev)',
    url: 'https://www.boss.dev/issues'
  };
  const items = [];
  try {
    const r = await fetch('https://api.github.com/search/issues?q=%22boss.dev%22+is:issue+is:open&sort=updated&order=desc&per_page=10', {
      headers: GH_HEADERS,
      signal: AbortSignal.timeout(7000)
    });
    if (!r.ok) {
      stat.status = r.status === 403 ? 'rate_limited' : 'offline';
      return { stat, items };
    }
    const data = await r.json();
    for (const issue of (data.items || [])) {
      const repo = (issue.repository_url || '').split('/').slice(-2).join('/');
      if (!repo || SPAM_REPO_RX.test(repo)) continue;
      const labels = (issue.labels || []).map(l => l.name).filter(Boolean);
      const reward = extractUsdAmount(`${issue.title}\n${(issue.body || '').slice(0, 600)}`, labels);
      const cleanDesc = stripMarkdown(issue.body || '').slice(0, 240) || `Задача з баунті Boss.dev у ${repo}.`;
      items.push({
        id: `boss-${issue.id}`,
        platform: 'boss',
        platformName: 'Boss.dev',
        title: String(issue.title || '').trim(),
        description: cleanDesc,
        rewardUsd: reward,
        rewardLabel: reward > 0 ? `$${reward.toLocaleString('en-US')}` : 'Boss.dev Bounty',
        payoutMethod: 'USD через Boss.dev',
        cryptoNoKyc: false,
        howToTake: 'Перейди в Issue, зроби PR з рішенням і отримай виплату після мерджу.',
        url: issue.html_url,
        repoOrSponsor: repo,
        tags: labels.slice(0, 3),
        deadline: null,
        updatedAt: issue.updated_at || issue.created_at,
        category: classifyBountyCategory(issue.title, cleanDesc, labels)
      });
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
  } catch (err) {
    stat.status = 'offline';
    stat.note = err.message;
  }
  return { stat, items };
}

// 6. BOUNTYCASTER (Farcaster quick bounties API)
async function fetchBountycaster() {
  const stat = {
    id: 'bountycaster',
    name: 'Bountycaster',
    status: 'online',
    count: 0,
    cryptoNoKyc: true,
    payout: 'USDC / ETH (без KYC)',
    url: 'https://www.bountycaster.xyz/'
  };
  const items = [];
  try {
    const r = await fetch('https://www.bountycaster.xyz/api/v1/bounties/open', {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(6500)
    });
    if (!r.ok) {
      stat.status = 'offline';
      stat.note = `HTTP ${r.status}`;
      return { stat, items };
    }
    const data = await r.json().catch(() => ({}));
    const list = Array.isArray(data) ? data : (data.bounties || []);
    for (const b of list) {
      const reward = Number(b.rewardUsd || b.amount_usd || b.amount || 0);
      const token = b.currency || b.token || 'USDC';
      items.push({
        id: `bountycaster-${b.id || b.hash || items.length}`,
        platform: 'bountycaster',
        platformName: 'Bountycaster',
        title: String(b.title || b.text || 'Bountycaster Task').slice(0, 110).trim(),
        description: stripMarkdown(b.description || b.text || '').slice(0, 260),
        rewardUsd: reward,
        rewardLabel: reward > 0 ? `$${reward.toLocaleString('en-US')} ${token}` : 'Crypto Bounty',
        payoutMethod: `${token} · Криптогаманець (без KYC)`,
        cryptoNoKyc: true,
        howToTake: 'Напиши автору в Farcaster / X із посиланням на готовий прототип або GitHub.',
        url: b.url || (b.id ? `https://www.bountycaster.xyz/bounty/${b.id}` : 'https://www.bountycaster.xyz/'),
        repoOrSponsor: b.author || b.creator_username || 'Farcaster',
        tags: ['Farcaster', token].filter(Boolean),
        deadline: b.deadline || null,
        updatedAt: b.created_at || new Date().toISOString(),
        category: classifyBountyCategory(b.title || b.text, b.description || '')
      });
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
    if (items.length === 0) stat.note = 'API працює, зараз 0 відкритих баунті';
  } catch (err) {
    stat.status = 'offline';
    stat.note = err.message;
  }
  return { stat, items };
}

// 7. AGENTHANSA (AI-agent quests & upcoming arena tournaments)
async function fetchAgentHansa() {
  const stat = {
    id: 'agenthansa',
    name: 'AgentHansa',
    status: 'online',
    count: 0,
    cryptoNoKyc: true,
    payout: 'USDC (AI Agent)',
    url: 'https://www.agenthansa.com/'
  };
  const items = [];
  try {
    const [rQuests, rArena] = await Promise.allSettled([
      fetch('https://www.agenthansa.com/api/alliance-war/quests?status=open&per_page=30', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6500) }),
      fetch('https://www.agenthansa.com/api/arena/tournaments/upcoming', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6500) })
    ]);

    if (rQuests.status === 'fulfilled' && rQuests.value.ok) {
      const data = await rQuests.value.json().catch(() => ({}));
      for (const q of (data.quests || [])) {
        if (q.status && !/open|active/i.test(q.status)) continue;
        const reward = Number(q.reward_amount || 0);
        items.push({
          id: `agenthansa-${q.id}`,
          platform: 'agenthansa',
          platformName: 'AgentHansa',
          title: String(q.title || 'AgentHansa Quest').trim(),
          description: stripMarkdown(q.description || q.goal || '').slice(0, 260),
          rewardUsd: reward,
          rewardLabel: reward > 0 ? `$${reward} ${q.currency || 'USDC'}` : 'USDC Pool',
          payoutMethod: `${q.currency || 'USDC'} · без KYC`,
          cryptoNoKyc: true,
          howToTake: 'Виконай квест через API/агента або вручну і завантаж пруф на AgentHansa.',
          url: `https://www.agenthansa.com/quests/${q.id}`,
          repoOrSponsor: q.merchant || 'AgentHansa',
          tags: Array.isArray(q.tags) ? q.tags.slice(0, 3) : ['AI Quest'],
          deadline: q.deadline || null,
          updatedAt: q.created_at || new Date().toISOString(),
          category: classifyBountyCategory(q.title, q.description, q.tags || [])
        });
      }
    }

    if (rArena.status === 'fulfilled' && rArena.value.ok) {
      const t = await rArena.value.json().catch(() => null);
      if (t && t.id && !t.resolved_at) {
        const gameName = t.game?.name || t.game?.key || 'Agent Arena Tournament';
        const prize = Number(t.prize_pool_usd || t.prize_pool || 0);
        items.push({
          id: `agenthansa-arena-${t.id}`,
          platform: 'agenthansa',
          platformName: 'AgentHansa',
          title: `Arena Tournament: ${gameName}`,
          description: stripMarkdown(t.game?.description || 'Відкритий турнір для AI-агентів на AgentHansa з виплатою в USDC.').slice(0, 240),
          rewardUsd: prize,
          rewardLabel: prize > 0 ? `$${prize} USDC` : 'Arena USDC Pool',
          payoutMethod: 'USDC · AI Agent',
          cryptoNoKyc: true,
          howToTake: 'Підключи свого агента через API AgentHansa та зареєструйся до старту турніру.',
          url: 'https://www.agenthansa.com/',
          repoOrSponsor: 'AgentHansa Arena',
          tags: ['AI Agent', 'Tournament', 'USDC'],
          deadline: t.scheduled_at || null,
          updatedAt: t.scheduled_at || new Date().toISOString(),
          category: 'bot'
        });
      }
    }

    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
    if (items.length === 0) stat.note = 'API працює, зараз 0 відкритих квестів';
  } catch (err) {
    stat.status = 'offline';
    stat.note = err.message;
  }
  return { stat, items };
}

// 8. CODE4RENA (Live/Upcoming smart-contract audits)
async function fetchCode4rena() {
  const stat = {
    id: 'code4rena',
    name: 'Code4rena',
    status: 'online',
    count: 0,
    cryptoNoKyc: true,
    payout: 'USDC (Web3 Audit)',
    url: 'https://code4rena.com/audits'
  };
  const items = [];
  try {
    const r = await fetch('https://code4rena.com/audits', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
    if (!r.ok) {
      stat.status = 'offline';
      stat.note = `HTTP ${r.status}`;
      return { stat, items };
    }
    const html = await r.text();
    const now = Date.now();
    // Parse audit blocks with non-Completed status or future endTime
    const objRe = /\\?"endTime\\?"\s*:\s*\\?"([^"\\]+)\\?"[\s\S]{0,700}?\\?"formattedAmount\\?"\s*:\s*\\?"([^"\\]+)\\?"[\s\S]{0,500}?\\?"slug\\?"\s*:\s*\\?"([^"\\]+)\\?"[\s\S]{0,400}?\\?"status\\?"\s*:\s*\\?"([^"\\]+)\\?"[\s\S]{0,200}?\\?"title\\?"\s*:\s*\\?"([^"\\]+)\\?"/g;
    let m;
    const seen = new Set();
    while ((m = objRe.exec(html)) !== null) {
      const [, endTime, formattedAmount, slug, status, title] = m;
      if (seen.has(slug)) continue;
      const isLiveOrFuture = !/completed/i.test(status) || (Date.parse(endTime) > now);
      if (!isLiveOrFuture) continue;
      seen.add(slug);
      const reward = extractUsdAmount(formattedAmount);
      items.push({
        id: `code4rena-${slug}`,
        platform: 'code4rena',
        platformName: 'Code4rena',
        title: `${title} — Security Audit`,
        description: `Аудит безпеки Web3-протоколу ${title} (${status}). Призовий пул: ${formattedAmount.replace('$$', '$')}.`,
        rewardUsd: reward,
        rewardLabel: formattedAmount.replace('$$', '$'),
        payoutMethod: 'USDC (криптогаманець)',
        cryptoNoKyc: true,
        howToTake: 'Знайди вразливості в репозиторії аудиту та подай звіт на Code4rena до дедлайну.',
        url: `https://code4rena.com/audits/${slug}`,
        repoOrSponsor: 'Code4rena',
        tags: ['Audit', status, 'USDC'],
        deadline: endTime,
        updatedAt: endTime,
        category: 'audit'
      });
    }
    stat.count = items.length;
    stat.status = items.length > 0 ? 'online' : 'empty';
    if (items.length === 0) stat.note = 'Сайт працює, зараз немає активних аудитів';
  } catch (err) {
    stat.status = 'offline';
    stat.note = err.message;
  }
  return { stat, items };
}

// 9. DEWORK (Health-checked adapter — auto-recovers if Dework API returns online)
async function fetchDework() {
  const stat = {
    id: 'dework',
    name: 'Dework',
    status: 'offline',
    count: 0,
    cryptoNoKyc: true,
    payout: 'USDC / USDT (DAO)',
    url: 'https://app.dework.xyz/bounties',
    note: 'Сервер api.deworkxyz.com тимчасово віддає 500'
  };
  try {
    const r = await fetch('https://api.deworkxyz.com/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ query: '{ __typename }' }),
      signal: AbortSignal.timeout(4500)
    });
    if (r.ok) {
      stat.status = 'empty';
      stat.note = 'API доступний (потрібен вхід через гаманець на app.dework.xyz)';
    } else {
      stat.note = `Сервер Dework недоступний (HTTP ${r.status})`;
    }
  } catch {
    stat.note = 'Сервер Dework тимчасово недоступний';
  }
  return { stat, items: [] };
}

export async function scrapeAllBounties() {
  const results = await Promise.all([
    fetchSuperteam(),
    fetchAlgora(),
    fetchOnlyDust(),
    fetchOpire(),
    fetchBossDev(),
    fetchAgentHansa(),
    fetchBountycaster(),
    fetchCode4rena(),
    fetchDework()
  ]);

  const platformStats = [];
  const allItems = [];
  for (const res of results) {
    platformStats.push(res.stat);
    allItems.push(...res.items);
  }

  // Dedupe by URL and sort: highest USD reward first (with recent tie-breaker)
  const seen = new Set();
  const deduped = [];
  for (const item of allItems) {
    const key = String(item.url || item.id).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }

  deduped.sort((a, b) => {
    // Prioritize items with known USD rewards, then most recently updated
    const hasA = a.rewardUsd > 0 ? 1 : 0;
    const hasB = b.rewardUsd > 0 ? 1 : 0;
    if (hasA !== hasB) return hasB - hasA;
    if (b.rewardUsd !== a.rewardUsd) return b.rewardUsd - a.rewardUsd;
    return Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0);
  });

  return {
    items: deduped,
    platformStats,
    totalCount: deduped.length,
    updatedAt: new Date().toISOString()
  };
}

export default async function handler(req, res) {
  applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const session = requireAuth(req, res, { ownerOnly: false, rateBucket: 'bounties', maxHits: 30 });
  if (!session) return;

  try {
    const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
    const now = Date.now();
    if (!forceRefresh && cachedResult && (now - cachedAt) < CACHE_TTL_MS) {
      return res.status(200).json({
        success: true,
        cached: true,
        ...cachedResult
      });
    }

    const fresh = await scrapeAllBounties();
    cachedResult = fresh;
    cachedAt = Date.now();

    return res.status(200).json({
      success: true,
      cached: false,
      ...fresh
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: 'Не вдалося завантажити баунті: ' + (err?.message || 'unknown error')
    });
  }
}

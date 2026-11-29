import { requireAuth, applySecurityHeaders } from './_lib/auth.js';

function getKvOutreachUrl(secrets) {
  const token = String(secrets?.APIFY_TOKEN || '').trim();
  const storeId = String(secrets?.CLOUD_KV_STORE_ID || '').trim();
  if (!token || !storeId) return '';
  return `https://api.apify.com/v2/key-value-stores/${encodeURIComponent(storeId)}/records/nfc_outreach_state?token=${encodeURIComponent(token)}`;
}

function defaultState(secrets) {
  return {
    config: {
      warmupMode: 'warmup',
      tgIntervalMinutes: 10,
      igIntervalMinutes: 3,
      cooldownMinHours: 15,
      cooldownMaxHours: 20,
      accounts: {
        tg1: { id: 'tg1', label: 'Telegram Акаунт #1', handle: secrets?.TELEGRAM_USERNAME_1 || '', enabled: true, hasSession: true, dailyLimit: 10, sentToday: 0 },
        tg2: { id: 'tg2', label: 'Telegram Акаунт #2', handle: secrets?.TELEGRAM_USERNAME_2 || '', enabled: true, hasSession: true, dailyLimit: 10, sentToday: 0 },
        ig1: { id: 'ig1', label: 'Instagram Акаунт #1', handle: secrets?.INSTAGRAM_USERNAME || '', enabled: true, hasSession: true, dailyLimit: 30, sentToday: 0 }
      }
    },
    activeJobId: null,
    campaigns: {},
    updatedAt: 0
  };
}

export default async function handler(req, res) {
  applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const session = requireAuth(req, res, { ownerOnly: true, rateBucket: 'outreach', maxHits: 90 });
  if (!session) return;

  const secrets = session.secrets || {};
  const kvUrl = getKvOutreachUrl(secrets);
  if (!kvUrl) {
    return res.status(503).json({ success: false, error: 'Cloud KV credentials not configured' });
  }

  let state = null;
  try {
    const r = await fetch(`${kvUrl}&_t=${Date.now()}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6500) });
    if (r.ok) state = await r.json().catch(() => null);
  } catch {}
  if (!state || typeof state !== 'object') state = defaultState(secrets);
  if (!state.config) state.config = defaultState(secrets).config;
  if (!state.campaigns || typeof state.campaigns !== 'object') state.campaigns = {};

  const accs = state.config.accounts || {};
  if (accs.tg1) { accs.tg1.hasSession = true; if (!accs.tg1.handle) accs.tg1.handle = secrets.TELEGRAM_USERNAME_1 || ''; }
  if (accs.tg2) { accs.tg2.hasSession = true; if (!accs.tg2.handle) accs.tg2.handle = secrets.TELEGRAM_USERNAME_2 || ''; delete accs.tg2.sessionString; }
  if (accs.ig1) { accs.ig1.hasSession = true; if (!accs.ig1.handle) accs.ig1.handle = secrets.INSTAGRAM_USERNAME || ''; delete accs.ig1.sessionCookie; }

  const action = String(req.query?.action || req.body?.action || 'status').trim();

  if (req.method === 'GET' || action === 'status') {
    const jobId = String(req.query?.jobId || '').trim();
    return res.status(200).json({
      success: true,
      config: state.config,
      activeJobId: state.activeJobId || null,
      campaigns: state.campaigns,
      campaign: jobId ? (state.campaigns[jobId] || null) : null
    });
  }

  const now = Date.now();
  const body = req.body || {};
  const targetJobId = String(body.jobId || body.job?.id || '').trim();

  if (action === 'config') {
    if (body.warmupMode === 'warmup' || body.warmupMode === 'warmed') {
      state.config.warmupMode = body.warmupMode;
      const tgLim = body.warmupMode === 'warmed' ? 20 : 10;
      if (accs.tg1) accs.tg1.dailyLimit = tgLim;
      if (accs.tg2) accs.tg2.dailyLimit = tgLim;
      if (accs.ig1) accs.ig1.dailyLimit = 30;
    }
    if (body.accounts && typeof body.accounts === 'object') {
      for (const k of ['tg1', 'tg2', 'ig1']) {
        if (body.accounts[k]?.handle && accs[k]) {
          accs[k].handle = String(body.accounts[k].handle).trim().slice(0, 64);
        }
      }
    }
  } else if ((action === 'start' || action === 'start-custom') && targetJobId) {
    const job = body.job || {};
    const existing = state.campaigns[targetJobId];
    const venues = Array.isArray(body.venues) ? body.venues : (Array.isArray(job.venues) ? job.venues : []);
    if (!existing) {
      state.campaigns[targetJobId] = {
        jobId: targetJobId,
        title: String(job.title || job.niche || 'Авторозсилка').slice(0, 140),
        city: String(job.city || body.city || 'Вінниця').slice(0, 80),
        isCustom: action === 'start-custom' || Boolean(job.isCustom),
        status: 'running',
        currentStage: 'tg1',
        forceImmediateSend: true,
        nextSendAt: now,
        cooldownUntil: null,
        createdAt: now,
        updatedAt: now,
        items: venues.map((v, idx) => ({
          id: String(v.id || `item_${idx}_${now}`),
          venueId: String(v.id || `item_${idx}_${now}`),
          name: String(v.name || '').trim(),
          city: String(v.city || job.city || body.city || 'Вінниця').trim(),
          phone: String(v.phone || '').trim(),
          website: String(v.website || '').trim(),
          address: String(v.address || '').trim(),
          igTarget: String(v.instagram || v.igTarget || '').trim(),
          tgTarget: String(v.telegram || v.tgTarget || '').trim(),
          tgStatus: 'pending',
          igStatus: 'pending',
          result: 'waiting'
        }))
      };
    } else {
      existing.status = 'running';
      existing.forceImmediateSend = true;
      existing.nextSendAt = now;
      existing.cooldownUntil = null;
      existing.updatedAt = now;
    }
    state.activeJobId = targetJobId;
  } else if (action === 'pause' && targetJobId && state.campaigns[targetJobId]) {
    state.campaigns[targetJobId].status = 'paused';
    state.campaigns[targetJobId].forceImmediateSend = false;
    state.campaigns[targetJobId].updatedAt = now;
    if (state.activeJobId === targetJobId) state.activeJobId = null;
  } else if (action === 'finish' && targetJobId && state.campaigns[targetJobId]) {
    state.campaigns[targetJobId].status = 'completed';
    state.campaigns[targetJobId].currentStage = 'done';
    state.campaigns[targetJobId].forceImmediateSend = false;
    state.campaigns[targetJobId].nextSendAt = null;
    state.campaigns[targetJobId].updatedAt = now;
    if (state.activeJobId === targetJobId) state.activeJobId = null;
  } else if (action === 'step' && targetJobId && state.campaigns[targetJobId]) {
    state.campaigns[targetJobId].status = 'running';
    state.campaigns[targetJobId].forceImmediateSend = true;
    state.campaigns[targetJobId].nextSendAt = now;
    state.campaigns[targetJobId].updatedAt = now;
    state.activeJobId = targetJobId;
  } else if (action === 'update-result' && targetJobId && state.campaigns[targetJobId]) {
    const camp = state.campaigns[targetJobId];
    const tId = String(body.itemId || body.venueId || '');
    const it = (camp.items || []).find(x => String(x.id || x.venueId) === tId);
    if (it && body.result) {
      it.result = String(body.result).slice(0, 40);
      it.repliedAt = new Date().toISOString();
      camp.updatedAt = now;
    }
  }

  state.updatedAt = now;
  await fetch(kvUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(state),
    signal: AbortSignal.timeout(7500)
  }).catch(() => {});

  return res.status(200).json({
    success: true,
    config: state.config,
    activeJobId: state.activeJobId || null,
    campaigns: state.campaigns,
    campaign: targetJobId ? (state.campaigns[targetJobId] || null) : null
  });
}

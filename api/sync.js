import { requireAuth, applySecurityHeaders, canonicalizeAccountKey } from '../backend/security/auth.js';
import { db } from '../backend/db/db.js';

function getKvRecordUrl(recordName) {
  const token = String(process.env.APIFY_TOKEN || '').trim();
  const storeId = String(process.env.CLOUD_KV_STORE_ID || '').trim();
  if (!token || !storeId) return '';
  const safeRecord = String(recordName || '').replace(/[^a-zA-Z0-9_.-]/g, '_');
  return `https://api.apify.com/v2/key-value-stores/${encodeURIComponent(storeId)}/records/${encodeURIComponent(safeRecord)}?token=${encodeURIComponent(token)}`;
}

async function kvGetJson(recordName) {
  const url = getKvRecordUrl(recordName);
  if (!url) return null;
  try {
    const res = await fetch(`${url}&_t=${Date.now()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

async function kvPutJson(recordName, payload) {
  const url = getKvRecordUrl(recordName);
  if (!url) return false;
  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(7000)
    });
    return res.ok;
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const session = requireAuth(req, res, { ownerOnly: false, rateBucket: 'sync', maxHits: 120 });
  if (!session) return;

  const action = String(req.query?.action || req.body?.action || 'account').trim();

  // Owner-only queue operations for iPhone <-> PC Daemon bridges
  if (['enqueue-resolve', 'poll-resolve', 'enqueue-d2d', 'poll-d2d'].includes(action)) {
    if (session.role !== 'owner') {
      return res.status(403).json({ success: false, error: 'Forbidden: owner privileges required' });
    }

    if (action === 'enqueue-resolve' && req.method === 'POST') {
      const { venue, city } = req.body || {};
      if (!venue || !venue.name) {
        return res.status(400).json({ success: false, error: 'Missing venue data' });
      }
      const reqId = 'mr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const curJson = await kvGetJson('nfc_manual_resolve');
      const existing = Array.isArray(curJson?.requests) ? curJson.requests : [];
      const nextList = existing.filter(r => r && (Date.now() - (r.createdAt || 0) < 180000)).slice(-15);
      nextList.push({
        id: reqId,
        venueId: String(venue.id || '').slice(0, 120),
        status: 'pending',
        createdAt: Date.now(),
        name: String(venue.name || '').slice(0, 180),
        city: String(city || '').slice(0, 80),
        phone: String(venue.phone || '').slice(0, 40),
        website: String(venue.website || '').slice(0, 400),
        address: String(venue.address || '').slice(0, 220)
      });
      const ok = await kvPutJson('nfc_manual_resolve', { requests: nextList, updatedAt: Date.now() });
      return res.status(200).json({ success: ok, reqId });
    }

    if (action === 'poll-resolve') {
      const reqId = String(req.query?.reqId || req.body?.reqId || '').trim();
      const curJson = await kvGetJson('nfc_manual_resolve');
      const found = (curJson?.requests || []).find(r => r && r.id === reqId);
      return res.status(200).json({ success: true, item: found || null });
    }

    if (action === 'enqueue-d2d' && req.method === 'POST') {
      const { niche, city, cluster, limit, waveOffset } = req.body || {};
      if (!city) {
        return res.status(400).json({ success: false, error: 'Missing city' });
      }
      const reqId = 'd2d_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const curJson = await kvGetJson('d2d_search_queue');
      const existing = Array.isArray(curJson?.requests) ? curJson.requests : [];
      const nextList = existing.filter(r => r && (Date.now() - (r.createdAt || 0) < 180000)).slice(-6);
      nextList.push({
        id: reqId,
        status: 'pending',
        createdAt: Date.now(),
        niche: String(niche || 'all').slice(0, 160),
        city: String(city || '').slice(0, 80),
        cluster: String(cluster || '').slice(0, 100),
        limit: Math.max(5, Math.min(60, Number(limit || 25))),
        waveOffset: Math.max(0, Number(waveOffset || 0))
      });
      const ok = await kvPutJson('d2d_search_queue', { requests: nextList, updatedAt: Date.now() });
      return res.status(200).json({ success: ok, reqId });
    }

    if (action === 'poll-d2d') {
      const reqId = String(req.query?.reqId || req.body?.reqId || '').trim();
      const curJson = await kvGetJson('d2d_search_queue');
      const found = (curJson?.requests || []).find(r => r && r.id === reqId);
      return res.status(200).json({ success: true, item: found || null });
    }
  }

  // Account Snapshot Sync (strictly isolated to session.sub!)
  const targetAccountKey = session.role === 'owner' ? 'absolutikdenchik' : canonicalizeAccountKey(session.sub);
  if (!targetAccountKey || (targetAccountKey === 'absolutikdenchik' && session.role !== 'owner')) {
    return res.status(403).json({ success: false, error: 'Forbidden account target' });
  }

  if (req.method === 'GET') {
    let bestData = null;
    let bestTs = 0;

    const kvKeys = session.role === 'owner'
      ? ['account_absolutikdenchik', 'account_zalizkodenis12']
      : [`account_${targetAccountKey}`];

    for (const recKey of kvKeys) {
      const kvData = await kvGetJson(recKey);
      if (kvData && typeof kvData === 'object') {
        const ts = typeof kvData.updatedAt === 'number' ? kvData.updatedAt : new Date(kvData.updatedAt || 0).getTime();
        if (ts >= bestTs) {
          bestTs = ts;
          bestData = kvData;
        }
      }
    }

    if (!process.env.VERCEL) {
      try {
        const localData = db.getAccountData(targetAccountKey);
        if (localData && typeof localData === 'object') {
          const ts = typeof localData.updatedAt === 'number' ? localData.updatedAt : new Date(localData.updatedAt || 0).getTime();
          if (ts > bestTs || !bestData) {
            bestTs = ts;
            bestData = localData;
          }
        }
      } catch {}
    }

    return res.status(200).json({ success: true, data: bestData });
  }

  if (req.method === 'POST' || req.method === 'PUT') {
    const payload = req.body && typeof req.body === 'object' ? { ...req.body } : {};
    // Strip any accidental sensitive session fields
    delete payload.sessionString;
    delete payload.sessionCookie;
    payload.accountKey = targetAccountKey;

    const promises = [kvPutJson(`account_${targetAccountKey}`, payload)];
    if (session.role === 'owner') {
      promises.push(kvPutJson('account_zalizkodenis12', payload));
    }

    let localSynced = null;
    if (!process.env.VERCEL) {
      try {
        localSynced = db.syncAccount(targetAccountKey, payload);
      } catch {}
    }

    await Promise.allSettled(promises);
    return res.status(200).json({ success: true, data: localSynced || payload });
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}

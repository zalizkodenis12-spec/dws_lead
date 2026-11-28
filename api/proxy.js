import { requireAuth, applySecurityHeaders } from '../backend/security/auth.js';
import { safeExternalFetch } from '../backend/security/ssrfGuard.js';

export default async function handler(req, res) {
  applySecurityHeaders(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const session = requireAuth(req, res, { ownerOnly: false, rateBucket: 'proxy', maxHits: 60 });
  if (!session) return;

  const targetUrl = String(req.query?.url || '').trim();
  if (!targetUrl) {
    return res.status(400).json({ error: 'Missing url parameter' });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const result = await safeExternalFetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8',
        'Accept-Language': 'uk-UA,uk;q=0.9,en-US;q=0.8,en;q=0.7'
      },
      signal: controller.signal
    }, 3, 1572864);
    clearTimeout(timer);

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.status(result.ok ? 200 : result.status).send(result.text);
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Blocked or failed proxy fetch' });
  }
}

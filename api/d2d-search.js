import { scrapeD2dRadar } from '../backend/scraper/d2dScraper.js';
import { requireAuth, applySecurityHeaders } from '../backend/security/auth.js';

export default async function handler(req, res) {
  applySecurityHeaders(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const session = requireAuth(req, res, { ownerOnly: false, rateBucket: 'd2d', maxHits: 25 });
  if (!session) return;

  try {
    const { niche, city, cluster, limit, waveOffset } = req.body || {};
    const result = await scrapeD2dRadar({
      niche,
      city,
      cluster,
      limit,
      waveOffset,
      googleKey: process.env.GOOGLE_MAPS_API_KEY || ''
    });
    return res.status(200).json({
      success: true,
      count: result.items.length,
      items: result.items,
      stats: result.stats,
      waveKey: result.waveKey,
      nextWaveOffset: result.nextWaveOffset
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message || 'D2D search error' });
  }
}

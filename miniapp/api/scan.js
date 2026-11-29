import { requireAuth, applySecurityHeaders } from './_lib/auth.js';

const CHANNELS = [
  'workplaceinukraine', 'aplaywork', 'jecontact', 'adgoodashell',
  'top_vacansii', 'work_in_ukraine_golovne', 'jobzy', 'freelance_projects',
  'remote_jobs_ua', 'ua_work', 'it_jobs_ukraine', 'robota_viddaleno'
];

export default async function handler(req, res) {
  applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const session = requireAuth(req, res, { ownerOnly: true, allowCron: true, rateBucket: 'scan', maxHits: 12 });
  if (!session) return;

  let scanned = 0;
  let foundPosts = 0;
  await Promise.allSettled(CHANNELS.map(async (ch) => {
    try {
      const r = await fetch(`https://t.me/s/${ch}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36' },
        signal: AbortSignal.timeout(4500)
      });
      if (!r.ok) return;
      const html = await r.text();
      scanned += 1;
      foundPosts += Math.max(0, html.split('tgme_widget_message_wrap').length - 1);
    } catch {}
  }));

  return res.status(200).json({
    success: true,
    scanResult: { scanned, newLeads: 0, telegramNew: 0, foundPosts, exchanges: {} }
  });
}

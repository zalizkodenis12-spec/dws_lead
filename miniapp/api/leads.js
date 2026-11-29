import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { requireAuth, applySecurityHeaders } from './_lib/auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATIC_LEADS_PATH = path.join(__dirname, '_data', 'leads-data.json');

export default async function handler(req, res) {
  applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const session = requireAuth(req, res, { ownerOnly: false, rateBucket: 'leads', maxHits: 60 });
  if (!session) return;

  try {
    if (fs.existsSync(STATIC_LEADS_PATH)) {
      const raw = fs.readFileSync(STATIC_LEADS_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : (parsed.leads || parsed.data || []);
      return res.status(200).json({
        success: true,
        count: list.length,
        leads: list,
        data: list,
        updatedAt: parsed.updatedAt || null
      });
    }
    return res.status(200).json({ success: true, count: 0, leads: [], data: [] });
  } catch {
    return res.status(500).json({ success: false, error: 'Failed to load leads' });
  }
}

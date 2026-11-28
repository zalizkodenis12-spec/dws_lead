import { requireAuth, applySecurityHeaders } from '../backend/security/auth.js';

export default async function handler(req, res) {
  applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const session = requireAuth(req, res, { ownerOnly: false, rateBucket: 'places', maxHits: 45 });
  if (!session) return;

  const apiKey = String(process.env.GOOGLE_MAPS_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({ success: false, error: 'GOOGLE_MAPS_API_KEY is not configured on server' });
  }

  const textQuery = String(req.body?.textQuery || '').trim().slice(0, 220);
  const pageToken = String(req.body?.pageToken || '').trim().slice(0, 300);
  const maxResultCount = Math.max(1, Math.min(20, Number(req.body?.maxResultCount || 20)));
  if (!textQuery) {
    return res.status(400).json({ success: false, error: 'Missing textQuery' });
  }

  const bodyPayload = {
    textQuery,
    languageCode: 'uk',
    maxResultCount
  };
  if (pageToken) bodyPayload.pageToken = pageToken;

  try {
    const upstream = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.location,places.businessStatus,places.primaryType,places.primaryTypeDisplayName,places.types,places.editorialSummary,nextPageToken'
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(9000)
    });

    if (!upstream.ok) {
      return res.status(upstream.status).json({ success: false, error: `Places API error (${upstream.status})` });
    }

    const data = await upstream.json();
    return res.status(200).json(data);
  } catch (err) {
    return res.status(502).json({ success: false, error: 'Places upstream request failed' });
  }
}

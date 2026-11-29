import { requireAuth, applySecurityHeaders } from './_lib/auth.js';
import { safeExternalFetch } from './_lib/ssrfGuard.js';

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const CITY_CHANNELS = {
  'вінниц': ['rabota_vakansiivin', 'top_vacansii', 'workplaceinukraine', 'ua_work', 'jobzy'],
  'винниц': ['rabota_vakansiivin', 'top_vacansii', 'workplaceinukraine', 'ua_work', 'jobzy'],
  'київ': ['robota_kyiv_ua', 'rabota_kiev_vakansii', 'top_vacansii', 'workplaceinukraine', 'ua_work'],
  'киев': ['robota_kyiv_ua', 'rabota_kiev_vakansii', 'top_vacansii', 'workplaceinukraine', 'ua_work'],
  'львів': ['lviv_vakansii', 'robota_lviv_ua', 'top_vacansii', 'workplaceinukraine', 'ua_work'],
  'одес': ['rabota_odessa', 'odessa_vakansii', 'top_vacansii', 'workplaceinukraine', 'ua_work'],
  'дніпр': ['dnepr_vakansii', 'top_vacansii', 'workplaceinukraine', 'ua_work'],
  'харків': ['work_kharkiv', 'kharkov_vakansii', 'rabota_kharkov', 'top_vacansii', 'workplaceinukraine']
};

const REJECT_TYPES = new Set([
  'lodging', 'hotel', 'motel', 'hostel', 'bed_and_breakfast', 'resort_hotel', 'guest_house', 'campground',
  'school', 'primary_school', 'secondary_school', 'high_school', 'university', 'college', 'preschool', 'library',
  'post_office', 'government_office', 'local_government_office', 'hospital', 'doctor', 'dentist', 'pharmacy',
  'restaurant', 'cafe', 'bar', 'bakery', 'fast_food_restaurant', 'coffee_shop', 'night_club', 'amusement_center',
  'beauty_salon', 'hair_salon', 'barber_shop', 'spa', 'nail_salon', 'gym', 'real_estate_agency', 'bank', 'atm',
  'car_repair', 'car_wash', 'grocery_store', 'supermarket', 'clothing_store', 'shopping_mall'
]);

const HARD_STOP_RX = /(лазертаг|квест|розважальн|медичн\w*\s*прилад|фізіотерап|aesthetics|барбер|салон\s*краси|перукар|нігт|манікюр|масаж|стоматолог|клінік|лікарн|аптека|ветклін|ресторан|кав['’]?ярн|піцер|піцейоло|суші|сушист|шаурм|кондитер|пекарн|кіоск|хлібобулоч|шиномонтаж|автомийк|готел|hotel|hostel|хостел|училищ|коледж|ліцей|університет|школа\b|дитсадок|укрпошт|нова\s*пошта|нотаріус|адвокат|рієлтор|нерухом|автошкол|турагент|типограф|поліграф|вивіск|сувенір|web[\s-]?studio|веб[\s-]?студ|seo|smm|таргет|програмуван|розетка|епіцентр|атб|сільпо|glovo|bolt|uklon|таксі\b|водій|охоронець|вантажник|пакувальник|прибиральн|кухар|офіціант|бармен|бариста|касир\b|onlyfans|вебкам|казино|крипт|арбітраж)/i;
const POS_RX = /(d2d|д2д|btl|бтл|промоутер|промо[\s-]*(?:акц|команд|аген|персонал|груп)|роздач\w*\s+(?:листів|флаєр|буклет)|прям\w*\s+продаж|активн\w*\s+продаж|польов\w*\s+(?:команд|агент|менеджер|торгов|продаж)|торгов\w*\s+(?:представник|агент)|супервайзер|мерчендайз|дистриб['’]?ют|бренд[\s-]*(?:амбасадор|консультант|промоутер)|фандрайзер|агітатор|опитуванн\w*|дегустаці)/i;
const PLACES_RX = /(d2d|д2д|btl|бтл|промо|promo|івент|event|мерченд|дистриб|торгов\w*\s+(?:дім|компан|представ)|маркетинг\w*\s+аген|реклам\w*\s+аген|прям\w*\s+продаж|фандрайз)/i;

function normalizePhone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('0') && d.length === 10) return '+38' + d;
  if (d.startsWith('380') && d.length === 12) return '+' + d;
  return '';
}

export default async function handler(req, res) {
  applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });

  const session = requireAuth(req, res, { ownerOnly: false, rateBucket: 'd2d', maxHits: 25 });
  if (!session) return;

  const city = String(req.body?.city || 'Вінниця').trim();
  const cluster = String(req.body?.cluster || '').trim();
  const limit = Math.max(5, Math.min(40, Number(req.body?.limit || 20)));
  const gKey = String(session.secrets?.GOOGLE_MAPS_API_KEY || '').trim();
  const cityLow = city.toLowerCase();

  const tgList = Object.entries(CITY_CHANNELS).find(([root]) => cityLow.includes(root))?.[1] || ['top_vacansii', 'workplaceinukraine', 'ua_work', 'jobzy'];
  const items = [];
  const seen = new Set();

  // 1. Live Telegram web channels
  await Promise.allSettled(tgList.map(async (ch) => {
    try {
      const r = await fetch(`https://t.me/s/${encodeURIComponent(ch)}`, { headers: { 'User-Agent': DEFAULT_UA }, signal: AbortSignal.timeout(5000) });
      if (!r.ok) return;
      const html = await r.text();
      const blocks = html.split('tgme_widget_message_wrap').slice(1);
      const isCityCh = !['top_vacansii', 'workplaceinukraine', 'ua_work', 'jobzy'].includes(ch);
      for (const blk of blocks) {
        const tm = blk.match(/<div[^>]*class="[^"]*tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
        if (!tm) continue;
        const txt = tm[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
        if (HARD_STOP_RX.test(txt) || !POS_RX.test(txt)) continue;
        if (!isCityCh && !txt.toLowerCase().includes(cityLow.slice(0, 5))) continue;
        const pm = txt.match(/(?:\+?38)?[\s\-()]*0(50|63|66|67|68|73|93|95|96|97|98|99)[\s\-()]*\d{3}[\s\-()]*\d{2}[\s\-()]*\d{2}/);
        const um = [...txt.matchAll(/@([a-zA-Z0-9_]{4,32})/g)].map(m => m[1]).filter(u => u.toLowerCase() !== ch.toLowerCase() && !/bot$/i.test(u));
        const phone = pm ? normalizePhone(pm[0]) : '';
        const tg = um[0] ? `@${um[0]}` : '';
        if (!phone && !tg) continue;
        const postId = blk.match(/data-post="([^"]+)"/i)?.[1] || ch;
        const key = phone || tg || postId;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({
          id: `d2d-tg-${Date.now()}-${items.length}`,
          isD2d: true,
          d2dType: 'd2d_promo',
          d2dSource: 'tg_web',
          d2dSourceLabel: 'Telegram',
          d2dMatchScore: 95,
          name: txt.slice(0, 74).trim(),
          address: `${city} (Telegram @${ch})`,
          city,
          phone,
          isMobile: Boolean(phone),
          viberUrl: phone ? `viber://chat?number=%2B${phone.slice(1)}` : '',
          telegram: tg,
          telegramPhone: phone ? `https://t.me/${phone}` : '',
          instagram: '',
          website: `https://t.me/${postId}`,
          mapsUrl: `https://t.me/${postId}`,
          rating: 0,
          reviews: 0,
          painLevel: 'urgent',
          painChipLabel: `Telegram (${95}%)`,
          painText: `Жива вакансія з Telegram (@${ch}): ${txt.slice(0, 160)}`
        });
      }
    } catch {}
  }));

  // 2. Strict Google Places v1 D2D Agencies
  if (gKey) {
    const loc = [cluster, city].filter(Boolean).join(' ');
    const queries = [
      `BTL агентство промоутери ${loc}`,
      `промо агентство рекламна агенція промо ${loc}`,
      `агентство прямих продажів активні продажі ${loc}`,
      `дистриб'юторська компанія торгові представники ${loc}`
    ];
    await Promise.allSettled(queries.map(async (textQuery) => {
      try {
        const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': gKey,
            'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.location,places.businessStatus,places.primaryType,places.primaryTypeDisplayName,places.types,places.editorialSummary'
          },
          body: JSON.stringify({ textQuery, languageCode: 'uk', maxResultCount: 15 }),
          signal: AbortSignal.timeout(7000)
        });
        if (!r.ok) return;
        const data = await r.json();
        for (const p of (data.places || [])) {
          if (p.businessStatus && p.businessStatus !== 'OPERATIONAL') continue;
          const name = (p.displayName?.text || '').trim();
          const addr = (p.formattedAddress || '').trim();
          const pType = String(p.primaryType || '').toLowerCase();
          const allTypes = Array.isArray(p.types) ? p.types.map(t => t.toLowerCase()) : [];
          const full = `${name} ${p.primaryTypeDisplayName?.text || ''} ${p.editorialSummary?.text || ''} ${addr}`;
          if (!name || HARD_STOP_RX.test(full)) continue;
          if ((REJECT_TYPES.has(pType) || allTypes.some(t => REJECT_TYPES.has(t))) && !POS_RX.test(name)) continue;
          if (!POS_RX.test(full) && !PLACES_RX.test(full)) continue;
          const pid = p.id || name;
          if (seen.has(pid)) continue;
          seen.add(pid);
          const phone = normalizePhone(p.internationalPhoneNumber || p.nationalPhoneNumber || '');
          items.push({
            id: `d2d-pl-${Date.now()}-${items.length}`,
            isD2d: true,
            d2dType: 'd2d_promo',
            d2dSource: 'places',
            d2dSourceLabel: 'Google Maps',
            d2dMatchScore: 84,
            name,
            address: addr || city,
            city,
            phone,
            isMobile: Boolean(phone),
            viberUrl: phone ? `viber://chat?number=%2B${phone.slice(1)}` : '',
            telegram: '',
            telegramPhone: phone ? `https://t.me/${phone}` : '',
            instagram: '',
            website: p.websiteUri || '',
            mapsUrl: p.googleMapsUri || '',
            rating: Number(p.rating || 0),
            reviews: Number(p.userRatingCount || 0),
            lat: p.location?.latitude || null,
            lng: p.location?.longitude || null,
            painLevel: 'boost',
            painChipLabel: 'Профільна BTL / D2D агенція',
            painText: 'Профільна агенція для партнерства або опту NFC-карток.'
          });
        }
      } catch {}
    }));
  }

  const selected = items.slice(0, limit);

  // 3. Safe website social enrichment
  await Promise.allSettled(selected.filter(x => x.website && !/t\.me\//i.test(x.website)).slice(0, 10).map(async (it) => {
    try {
      const r = await safeExternalFetch(it.website, { headers: { 'User-Agent': DEFAULT_UA }, signal: AbortSignal.timeout(3800) });
      if (!r.ok) return;
      const igm = r.text.match(/instagram\.com\/([a-zA-Z0-9._]{2,30})/i);
      if (igm && !['p', 'reel', 'reels', 'explore', 'stories'].includes(igm[1].toLowerCase())) it.instagram = igm[1];
      const tgm = r.text.match(/t\.me\/([a-zA-Z0-9_]{4,32})/i);
      if (tgm && !['share', 'joinchat', 's', 'addstickers'].includes(tgm[1].toLowerCase())) it.telegram = `@${tgm[1]}`;
    } catch {}
  }));

  return res.status(200).json({
    success: true,
    count: selected.length,
    items: selected,
    stats: {
      total: selected.length,
      withPhone: selected.filter(x => !!x.phone).length,
      withTelegram: selected.filter(x => !!x.telegram).length,
      withInstagram: selected.filter(x => !!x.instagram).length
    }
  });
}

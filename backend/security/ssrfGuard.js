import dns from 'dns';
import net from 'net';

const BLOCKED_HOST_SUFFIXES = [
  '.local',
  '.localhost',
  '.internal',
  '.intranet',
  '.lan',
  '.home',
  '.sslip.io',
  '.nip.io',
  '.xip.io'
];

const BLOCKED_EXACT_HOSTS = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
  '0.0.0.0',
  '::1',
  '[::1]'
]);

export function isBlockedIp(ipRaw) {
  if (!ipRaw || typeof ipRaw !== 'string') return true;
  let ip = ipRaw.trim().toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) {
    ip = ip.slice(1, -1);
  }
  if (ip.includes('%')) {
    ip = ip.split('%')[0];
  }

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1)
  if (ip.startsWith('::ffff:')) {
    const mappedV4 = ip.slice(7);
    if (net.isIPv4(mappedV4)) {
      return isBlockedIp(mappedV4);
    }
  }

  const ver = net.isIP(ip);
  if (ver === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true;                           // 0.0.0.0/8
    if (a === 10) return true;                          // 10.0.0.0/8 RFC1918
    if (a === 127) return true;                         // 127.0.0.0/8 Loopback
    if (a === 169 && b === 254) return true;            // 169.254.0.0/16 Link-local & Cloud Metadata
    if (a === 172 && b >= 16 && b <= 31) return true;   // 172.16.0.0/12 RFC1918
    if (a === 192 && b === 168) return true;            // 192.168.0.0/16 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true;  // 100.64.0.0/10 CGNAT
    if (a === 192 && b === 0) return true;              // 192.0.0.0/24 IETF
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 Benchmark
    if (a >= 224) return true;                          // Multicast & Reserved
    return false;
  }

  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // fc00::/7 Unique Local
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true; // fe80::/10 Link-local
    if (ip.startsWith('ff')) return true; // Multicast
    if (ip.startsWith('2001:db8:')) return true; // Documentation
    return false;
  }

  return true;
}

export async function assertSafeExternalUrl(rawUrl) {
  const str = String(rawUrl || '').trim();
  if (!str || str.length > 2048) {
    throw new Error('Invalid URL');
  }

  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw new Error('Malformed URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Unsupported URL protocol');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URL are forbidden');
  }

  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('Non-standard target port blocked');
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) {
    throw new Error('Missing hostname');
  }

  if (BLOCKED_EXACT_HOSTS.has(host) || BLOCKED_HOST_SUFFIXES.some(sfx => host.endsWith(sfx))) {
    throw new Error('Blocked internal or dynamic DNS hostname');
  }

  const cleanBracketHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (net.isIP(cleanBracketHost)) {
    if (isBlockedIp(cleanBracketHost)) {
      throw new Error('Blocked private or loopback IP address');
    }
    return parsed.toString();
  }

  // Reject integer/octal/hex IPv4 encodings like 2130706433 or 0x7f000001
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) {
    throw new Error('Numeric IP encoding blocked');
  }

  let records;
  try {
    records = await dns.promises.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error('DNS resolution failed');
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('No DNS records resolved');
  }

  for (const rec of records) {
    if (!rec?.address || isBlockedIp(rec.address)) {
      throw new Error('Resolved IP belongs to restricted private/local range');
    }
  }

  return parsed.toString();
}

export async function safeExternalFetch(rawUrl, options = {}, maxRedirects = 3, maxBytes = 1572864) {
  let currentUrl = await assertSafeExternalUrl(rawUrl);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(currentUrl, {
      ...options,
      redirect: 'manual'
    });

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      if (hop === maxRedirects) {
        throw new Error('Too many redirects');
      }
      const loc = res.headers.get('location');
      if (!loc) {
        throw new Error('Redirect missing Location header');
      }
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = await assertSafeExternalUrl(nextUrl);
      continue;
    }

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > maxBytes) {
      throw new Error('Upstream response exceeds maximum allowed size');
    }

    const reader = res.body?.getReader ? res.body.getReader() : null;
    if (!reader) {
      const text = await res.text();
      if (Buffer.byteLength(text, 'utf8') > maxBytes) {
        throw new Error('Upstream response exceeds maximum allowed size');
      }
      return { status: res.status, ok: res.ok, url: currentUrl, text };
    }

    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        throw new Error('Upstream response stream exceeded size limit');
      }
      chunks.push(Buffer.from(value));
    }

    const text = Buffer.concat(chunks).toString('utf8');
    return { status: res.status, ok: res.ok, url: currentUrl, text };
  }

  throw new Error('Redirect limit exceeded');
}

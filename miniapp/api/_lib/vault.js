import crypto from 'crypto';

const VAULT_DATA = {
  "v": 1,
  "kdf": "scrypt-16384-8-1",
  "alg": "aes-256-gcm",
  "salt": "d8708f5645afa327b1c4085987be90f5",
  "iv": "9c1b61915f23adf709cde6e2",
  "tag": "302498065b0c293dee4df579014e7482",
  "ciphertext": "oG2Do9P5K/kptrK+HK0KMoSmjjA5O62gFEdpQBCHixj6uo7svR/HLJd9MASOXVqeM0mN72OhBa7CaXtX5c0BfudMmF5sVlWNR6K54hlxyEuW7EQhdkvDnAyvt1StjMiBItejHWGXFyMQKAzlWVll+b+KGB+ikbUNdks8NsWcR2NWGEBucQTnQe8knx6+RA4IRH+gRyvypB18X/4hGzYujmFP1cZfAxUiov2glLOV5+Dqqk8Q8xQEv3o0UJPIjsCL6W7vH6L4UAyhyZoyeo2Vt6wdu+cje6UOP0Qd1MaCIMkjJZfqj/6ryKCUuSHDIMJg04oihxpyl86KFTr2ntBKhvYzJhtIMMnFchrWplrYas4Ba1yRKKgLRnMAhkiwMfhmWW48r54fAx3PhltOSJYmpOVswV1wHuLYHU5ZnHttZSNIVgZPpwhcTyUoksKFk4bdja2D2qzzi47LMZ9ePOupEDeBtsDgc1c5sO2RMBBW4N45UATDzeXxD/HChJeHOYvQqdclnvmy/rMM0szG1ttMjt2K6akuGvvqiMJKR7GldG+VPFMmyVupLX2BWb1Zs5lLDI0fnfVm1cEaqYaxSHl1YKD4gfyDgf5lBeggncpF7VjQpNpK8W2vS5MMXNj0mhWKjnIBSUS++nOFpIuTLqSALRDWQV7baxodHMi8eYFDJeRt8y4t6j7mg6E661aHlwoT22LRhKsYvFoZCcbeWC2nCBtP"
};

let cachedVaultSecrets = null;
let cachedVaultKeyB64 = '';

export function deriveVaultKeyFromMasterCode(code, saltHex) {
  const cleanCode = String(code || '').trim();
  if (!cleanCode || !saltHex) return null;
  const salt = Buffer.from(saltHex, 'hex');
  return crypto.scryptSync(cleanCode, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function decryptVaultWithRawKey(keyBuf) {
  if (!Buffer.isBuffer(keyBuf) || keyBuf.length !== 32) return null;
  if (!VAULT_DATA || !VAULT_DATA.iv || !VAULT_DATA.tag || !VAULT_DATA.ciphertext) return null;

  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      keyBuf,
      Buffer.from(VAULT_DATA.iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(VAULT_DATA.tag, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(VAULT_DATA.ciphertext, 'base64')),
      decipher.final()
    ]);
    const parsed = JSON.parse(decrypted.toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    cachedVaultSecrets = parsed;
    cachedVaultKeyB64 = keyBuf.toString('base64url');
    return parsed;
  } catch {
    return null;
  }
}

export function unlockVaultWithMasterCode(inputCode) {
  if (!VAULT_DATA || !VAULT_DATA.salt) return null;
  const keyBuf = deriveVaultKeyFromMasterCode(inputCode, VAULT_DATA.salt);
  if (!keyBuf) return null;
  const secrets = decryptVaultWithRawKey(keyBuf);
  if (!secrets) return null;
  return {
    secrets,
    vaultKey: keyBuf.toString('base64url')
  };
}

export function unlockVaultWithKeyHeader(vaultKeyB64) {
  const raw = String(vaultKeyB64 || '').trim();
  if (!raw) return null;
  if (cachedVaultSecrets && cachedVaultKeyB64 === raw) {
    return cachedVaultSecrets;
  }
  try {
    const keyBuf = Buffer.from(raw, 'base64url');
    if (keyBuf.length !== 32) return null;
    return decryptVaultWithRawKey(keyBuf);
  } catch {
    return null;
  }
}

export function getEffectiveSecrets(req = null) {
  const headerKey = req?.headers?.['x-dws-key'];
  let vaultSecrets = headerKey ? unlockVaultWithKeyHeader(headerKey) : cachedVaultSecrets;

  if (!vaultSecrets && process.env.MASTER_ACCESS_CODE) {
    const res = unlockVaultWithMasterCode(process.env.MASTER_ACCESS_CODE);
    if (res) vaultSecrets = res.secrets;
  }

  const s = vaultSecrets || {};
  return {
    TELEGRAM_BOT_TOKEN: String(s.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN || '').trim(),
    TELEGRAM_CHAT_ID: String(s.TELEGRAM_CHAT_ID || process.env.TELEGRAM_CHAT_ID || process.env.CHAT_ID || '').trim(),
    APIFY_TOKEN: String(s.APIFY_TOKEN || process.env.APIFY_TOKEN || '').trim(),
    CLOUD_KV_STORE_ID: String(s.CLOUD_KV_STORE_ID || process.env.CLOUD_KV_STORE_ID || '').trim(),
    GOOGLE_MAPS_API_KEY: String(s.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim(),
    DWS_AUTH_SECRET: String(s.DWS_AUTH_SECRET || process.env.DWS_AUTH_SECRET || '').trim(),
    CRON_SECRET: String(s.CRON_SECRET || process.env.CRON_SECRET || '').trim(),
    TELEGRAM_USERNAME_1: String(s.TELEGRAM_USERNAME_1 || process.env.TELEGRAM_USERNAME_1 || '').trim(),
    TELEGRAM_USERNAME_2: String(s.TELEGRAM_USERNAME_2 || process.env.TELEGRAM_USERNAME_2 || '').trim(),
    INSTAGRAM_USERNAME: String(s.INSTAGRAM_USERNAME || process.env.INSTAGRAM_USERNAME || '').trim(),
    vaultUnlocked: Boolean(vaultSecrets),
    vaultKey: cachedVaultKeyB64 || ''
  };
}

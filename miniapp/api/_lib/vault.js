import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const VAULT_FILE = path.join(__dirname, 'vault.enc.json');

let cachedVaultSecrets = null;
let cachedVaultKeyB64 = '';

function loadVaultJson() {
  try {
    if (!fs.existsSync(VAULT_FILE)) return null;
    return JSON.parse(fs.readFileSync(VAULT_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export function deriveVaultKeyFromMasterCode(code, saltHex) {
  const cleanCode = String(code || '').trim();
  if (!cleanCode || !saltHex) return null;
  const salt = Buffer.from(saltHex, 'hex');
  return crypto.scryptSync(cleanCode, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function decryptVaultWithRawKey(keyBuf) {
  if (!Buffer.isBuffer(keyBuf) || keyBuf.length !== 32) return null;
  const vault = loadVaultJson();
  if (!vault || !vault.iv || !vault.tag || !vault.ciphertext) return null;

  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      keyBuf,
      Buffer.from(vault.iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(vault.tag, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(vault.ciphertext, 'base64')),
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
  const vault = loadVaultJson();
  if (!vault || !vault.salt) return null;
  const keyBuf = deriveVaultKeyFromMasterCode(inputCode, vault.salt);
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
  // 1. Try request X-DWS-Key header (0.05ms AES-GCM verification & unlock on stateless Vercel cold-starts)
  const headerKey = req?.headers?.['x-dws-key'];
  let vaultSecrets = headerKey ? unlockVaultWithKeyHeader(headerKey) : cachedVaultSecrets;

  // 2. If not unlocked yet and MASTER_ACCESS_CODE is in process.env (local PC or configured env), unlock once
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

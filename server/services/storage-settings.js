import { config } from '../config/index.js'
import { getDb } from '../database/index.js'
import { decryptSecret, encryptSecret } from '../utils/secret-cipher.js'

// R2 connection settings. Admin-saved settings (DB) win over environment fallbacks.
let cached = undefined
// Cloudflare account IDs are 32 hex chars; validated because the ID becomes part of the endpoint host.
const ACCOUNT_ID_PATTERN = /^[a-f0-9]{32}$/i
const BUCKET_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/

function envSettings() {
  const settings = {
    accountId: config.R2_ACCOUNT_ID,
    accessKeyId: config.R2_ACCESS_KEY_ID,
    secretAccessKey: config.R2_SECRET_ACCESS_KEY,
    bucket: config.R2_BUCKET,
    publicBaseUrl: config.R2_PUBLIC_BASE_URL.replace(/\/+$/, ''),
    source: 'env',
  }
  return isComplete(settings) && ACCOUNT_ID_PATTERN.test(settings.accountId) ? settings : null
}

function isComplete(settings) {
  return Boolean(settings.accountId && settings.accessKeyId && settings.secretAccessKey &&
    settings.bucket && settings.publicBaseUrl)
}

async function dbSettings() {
  const db = getDb()
  if (!db) return null
  const [rows] = await db.execute('SELECT * FROM storage_settings WHERE id = 1')
  if (rows.length === 0) return null
  const row = rows[0]
  return {
    accountId: row.account_id,
    accessKeyId: row.access_key_id,
    secretAccessKey: decryptSecret(row.secret_key_encrypted, config.APP_ENCRYPTION_KEY),
    bucket: row.bucket,
    publicBaseUrl: row.public_base_url,
    source: 'admin',
  }
}

export async function getStorageSettings() {
  if (cached !== undefined) return cached
  try {
    cached = (await dbSettings()) || envSettings()
    return cached
  } catch (err) {
    // Not cached: a transient DB or decrypt failure must not disable storage until restart.
    console.error('[ImgPress] Failed to load storage settings:', err.message)
    return envSettings()
  }
}

export function clearStorageSettingsCache() {
  cached = undefined
}

export function normalizePublicBaseUrl(value) {
  const url = new URL(String(value || '').trim())
  if (url.protocol !== 'https:') throw new Error('Public URL must use https')
  return url.origin + url.pathname.replace(/\/+$/, '')
}

// input.secretAccessKey may be empty to keep the currently saved secret.
export async function saveStorageSettings(input) {
  const db = getDb()
  if (!db) throw new Error('Database not configured')
  if (!config.APP_ENCRYPTION_KEY) throw new Error('Set APP_ENCRYPTION_KEY on the server to save R2 settings')

  const current = await dbSettings().catch(() => null)
  const secret = input.secretAccessKey || current?.secretAccessKey
  const settings = {
    accountId: String(input.accountId || '').trim(),
    accessKeyId: String(input.accessKeyId || '').trim(),
    secretAccessKey: secret,
    bucket: String(input.bucket || '').trim(),
    publicBaseUrl: normalizePublicBaseUrl(input.publicBaseUrl),
  }
  if (!isComplete(settings)) throw new Error('Account ID, access key ID, secret, bucket and public URL are required')
  if (!ACCOUNT_ID_PATTERN.test(settings.accountId)) throw new Error('Account ID must be 32 hex characters')
  if (!BUCKET_PATTERN.test(settings.bucket)) throw new Error('Invalid bucket name')

  await db.execute(
    `INSERT INTO storage_settings (id, account_id, access_key_id, secret_key_encrypted, bucket, public_base_url)
     VALUES (1, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE account_id = VALUES(account_id), access_key_id = VALUES(access_key_id),
       secret_key_encrypted = VALUES(secret_key_encrypted), bucket = VALUES(bucket),
       public_base_url = VALUES(public_base_url)`,
    [settings.accountId, settings.accessKeyId, encryptSecret(secret, config.APP_ENCRYPTION_KEY),
      settings.bucket, settings.publicBaseUrl]
  )
  clearStorageSettingsCache()
}

// Safe view for the admin UI: never returns the secret.
export function describeSettings(settings) {
  if (!settings) return { configured: false, publicBaseUrl: config.R2_PUBLIC_BASE_URL }
  return {
    configured: true,
    source: settings.source,
    accountId: settings.accountId,
    accessKeyId: settings.accessKeyId,
    bucket: settings.bucket,
    publicBaseUrl: settings.publicBaseUrl,
    hasSecret: Boolean(settings.secretAccessKey),
  }
}

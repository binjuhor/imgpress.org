import crypto from 'crypto'

const KEY_PREFIX = 'imgp_'

// Plain keys are shown to the admin once; only the SHA-256 hash is stored.
export function generateApiKey() {
  return KEY_PREFIX + crypto.randomBytes(32).toString('base64url')
}

export function hashApiKey(apiKey) {
  return crypto.createHash('sha256').update(String(apiKey)).digest('hex')
}

export function verifyApiKey(apiKey, storedHash) {
  if (!apiKey || !storedHash) return false
  const candidate = Buffer.from(hashApiKey(apiKey), 'hex')
  const expected = Buffer.from(storedHash, 'hex')
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)
}

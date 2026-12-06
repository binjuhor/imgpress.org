import crypto from 'crypto'

const ALGORITHM = 'aes-256-gcm'

// keyBase64 must decode to exactly 32 bytes (e.g. `openssl rand -base64 32`).
function decodeKey(keyBase64) {
  const key = Buffer.from(keyBase64 || '', 'base64')
  if (key.length !== 32) throw new Error('APP_ENCRYPTION_KEY must be 32 bytes, base64-encoded')
  return key
}

// Output format: base64(iv):base64(authTag):base64(ciphertext)
export function encryptSecret(plainText, keyBase64) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv(ALGORITHM, decodeKey(keyBase64), iv)
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), encrypted].map(part => part.toString('base64')).join(':')
}

export function decryptSecret(payload, keyBase64) {
  const parts = String(payload).split(':')
  if (parts.length !== 3) throw new Error('Malformed encrypted secret')
  const [iv, tag, encrypted] = parts.map(part => Buffer.from(part, 'base64'))
  const decipher = crypto.createDecipheriv(ALGORITHM, decodeKey(keyBase64), iv, { authTagLength: 16 })
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
}

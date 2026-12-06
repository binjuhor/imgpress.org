import crypto from 'crypto'
import { DeleteObjectsCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { getStorageSettings } from './storage-settings.js'

// Cloudflare R2 through its S3-compatible API.
let client = null
let clientSettings = null

async function getClient() {
  const settings = await getStorageSettings()
  if (!settings) throw new Error('CDN storage is not configured')
  if (client && clientSettings === settings) return { client, settings }

  client = new S3Client({
    region: 'auto',
    endpoint: `https://${settings.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
    // Fail fast on unreachable endpoints; requestTimeout is per request (one multipart part), not per upload.
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 120_000 },
    maxAttempts: 3,
  })
  clientSettings = settings
  return { client, settings }
}

export async function isStorageEnabled() {
  return Boolean(await getStorageSettings())
}

// Content-addressed key: identical output for a site maps to one object (dedupe, immutable caching).
export function buildObjectKey(domainId, buffer, extension) {
  const hash = crypto.createHash('sha256').update(buffer).digest('hex')
  const safeExtension = String(extension || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin'
  return `sites/${domainId}/${hash.slice(0, 2)}/${hash}.${safeExtension}`
}

export async function publicUrl(key) {
  const settings = await getStorageSettings()
  if (!settings) throw new Error('CDN storage is not configured')
  return `${settings.publicBaseUrl}/${key}`
}

// lib-storage switches to multipart automatically for large bodies (videos up to 500 MB).
export async function putObject(key, buffer, mime) {
  const { client, settings } = await getClient()
  const upload = new Upload({
    client,
    params: {
      Bucket: settings.bucket,
      Key: key,
      Body: buffer,
      ContentType: mime,
      CacheControl: 'public, max-age=31536000, immutable',
    },
    partSize: 10 * 1024 * 1024,
    queueSize: 4,
  })
  await upload.done()
}

// R2 accepts at most 1000 keys per DeleteObjects request.
export async function deleteObjects(keys) {
  if (!keys.length) return
  const { client, settings } = await getClient()
  for (let index = 0; index < keys.length; index += 1000) {
    const batch = keys.slice(index, index + 1000)
    const result = await client.send(new DeleteObjectsCommand({
      Bucket: settings.bucket,
      Delete: { Objects: batch.map(Key => ({ Key })), Quiet: true },
    }))
    if (result.Errors?.length) {
      throw new Error(`R2 delete failed for ${result.Errors.length} object(s): ${result.Errors[0].Message}`)
    }
  }
}

export async function testConnection() {
  const { client, settings } = await getClient()
  await client.send(new HeadBucketCommand({ Bucket: settings.bucket }))
  return { bucket: settings.bucket }
}

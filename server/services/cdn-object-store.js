import crypto from 'crypto'
import { getDb } from '../database/index.js'
import { buildObjectKey, deleteObjects, publicUrl, putObject } from './r2-storage.js'

export async function getUsage(domainId) {
  const [rows] = await getDb().execute(
    'SELECT COALESCE(SUM(size_bytes), 0) AS used, COUNT(*) AS count FROM stored_objects WHERE domain_id = ?',
    [domainId]
  )
  return { usedBytes: Number(rows[0].used), objectCount: Number(rows[0].count) }
}

// Tracks bytes reserved by one request so parallel uploads in a batch cannot jointly exceed the quota.
// Concurrent requests from the same site can still overshoot by at most one batch.
export async function createQuotaGuard(site) {
  const { usedBytes } = await getUsage(site.id)
  let reserved = usedBytes
  return {
    tryReserve(bytes) {
      if (reserved + bytes > site.quotaBytes) return false
      reserved += bytes
      return true
    },
    release(bytes) {
      reserved -= bytes
    },
  }
}

async function findObject(domainId, objectKey) {
  const [rows] = await getDb().execute(
    'SELECT id FROM stored_objects WHERE domain_id = ? AND object_key = ?',
    [domainId, objectKey]
  )
  return rows[0] || null
}

// Returns { fileId, cdnUrl } or { cdnError }. Never throws: storage failure must not fail compression.
export async function storeToCdn(site, quotaGuard, { buffer, mime, filename, extension }) {
  try {
    const objectKey = buildObjectKey(site.id, buffer, extension)
    const existing = await findObject(site.id, objectKey)
    if (existing) return { fileId: existing.id, cdnUrl: await publicUrl(objectKey) }

    if (!quotaGuard.tryReserve(buffer.length)) return { cdnError: 'Storage quota exceeded' }

    try {
      await putObject(objectKey, buffer, mime)
    } catch (err) {
      quotaGuard.release(buffer.length)
      throw err
    }

    const fileId = crypto.randomUUID()
    try {
      await getDb().execute(
        'INSERT INTO stored_objects (id, domain_id, object_key, filename, mime, size_bytes) VALUES (?, ?, ?, ?, ?, ?)',
        [fileId, site.id, objectKey, filename.slice(0, 255), mime, buffer.length]
      )
    } catch (err) {
      quotaGuard.release(buffer.length)
      // Same content stored concurrently by another request: reuse that row, keep the object.
      if (err.code === 'ER_DUP_ENTRY') {
        const row = await findObject(site.id, objectKey)
        if (row) return { fileId: row.id, cdnUrl: await publicUrl(objectKey) }
      }
      await deleteObjects([objectKey]).catch(() => {})
      throw err
    }
    return { fileId, cdnUrl: await publicUrl(objectKey) }
  } catch (err) {
    console.error('[ImgPress] CDN store failed:', err)
    return { cdnError: 'CDN storage failed' }
  }
}

export async function listObjects(domainId, { page = 1, limit = 50 } = {}) {
  const pageSize = Math.min(Math.max(parseInt(limit) || 50, 1), 200)
  const pageNumber = Math.min(Math.max(parseInt(page) || 1, 1), 1_000_000)
  const offset = (pageNumber - 1) * pageSize
  // LIMIT/OFFSET are validated integers; mysql2 cannot bind them in prepared statements.
  const [rows] = await getDb().query(
    `SELECT id, object_key, filename, mime, size_bytes, created_at FROM stored_objects
     WHERE domain_id = ? ORDER BY created_at DESC, id DESC LIMIT ${pageSize} OFFSET ${offset}`,
    [domainId]
  )
  const { objectCount } = await getUsage(domainId)
  const files = await Promise.all(rows.map(async row => ({
    id: row.id,
    filename: row.filename,
    mime: row.mime,
    size: Number(row.size_bytes),
    cdnUrl: await publicUrl(row.object_key),
    createdAt: row.created_at,
  })))
  return { files, page: pageNumber, limit: pageSize, total: objectCount }
}

// Deletes from R2 first, then the rows, so a failure never leaves unbilled orphans in the bucket.
export async function deleteObjectById(domainId, fileId) {
  const [rows] = await getDb().execute(
    'SELECT object_key FROM stored_objects WHERE id = ? AND domain_id = ?',
    [fileId, domainId]
  )
  if (rows.length === 0) return false
  await deleteObjects([rows[0].object_key])
  await getDb().execute('DELETE FROM stored_objects WHERE id = ?', [fileId])
  return true
}

export async function deleteAllObjects(domainId) {
  const [rows] = await getDb().execute('SELECT object_key FROM stored_objects WHERE domain_id = ?', [domainId])
  await deleteObjects(rows.map(row => row.object_key))
  await getDb().execute('DELETE FROM stored_objects WHERE domain_id = ?', [domainId])
  return rows.length
}

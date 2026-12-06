import express from 'express'
import { config } from '../config/index.js'
import { getDb } from '../database/index.js'
import { requireAdmin } from '../middleware/auth.js'
import { deleteAllObjects, deleteObjectById, listObjects } from '../services/cdn-object-store.js'
import { generateApiKey, hashApiKey } from '../utils/api-keys.js'

export const adminRouter = express.Router()

const MB = 1024 * 1024
const DOMAIN_SELECT = `SELECT d.id, d.domain, d.note, d.created_at, d.is_premium, d.storage_quota_bytes,
    d.api_key_hash IS NOT NULL AS has_api_key,
    COALESCE(SUM(o.size_bytes), 0) AS used_bytes, COUNT(o.id) AS object_count
  FROM allowed_domains d LEFT JOIN stored_objects o ON o.domain_id = d.id`
const DOMAIN_LIST_SQL = `${DOMAIN_SELECT} GROUP BY d.id ORDER BY d.created_at DESC`

function toDomain(row) {
  return {
    id: row.id,
    domain: row.domain,
    note: row.note,
    created_at: row.created_at,
    isPremium: Boolean(row.is_premium),
    hasApiKey: Boolean(row.has_api_key),
    quotaBytes: Number(row.storage_quota_bytes),
    usedBytes: Number(row.used_bytes),
    objectCount: Number(row.object_count),
  }
}

adminRouter.get('/domains', requireAdmin, async (req, res) => {
  const db = getDb()
  if (!db) return res.json({ domains: [] })
  try {
    const [rows] = await db.execute(DOMAIN_LIST_SQL)
    res.json({ domains: rows.map(toDomain) })
  } catch (err) {
    console.error('[ImgPress] DB error:', err)
    res.status(500).json({ error: 'Database error' })
  }
})

adminRouter.post('/domains', requireAdmin, async (req, res) => {
  const db = getDb()
  if (!db) return res.status(503).json({ error: 'Database not configured' })

  const domain = (req.body?.domain || '')
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .trim()
    .toLowerCase()
  if (!domain) return res.status(400).json({ error: 'domain is required' })
  const note = (req.body?.note || '').trim() || null

  try {
    await db.execute('INSERT INTO allowed_domains (domain, note) VALUES (?, ?)', [domain, note])
    const [rows] = await db.execute(
      `${DOMAIN_SELECT} WHERE d.domain = ? GROUP BY d.id`,
      [domain]
    )
    res.json({ domain: toDomain(rows[0]) })
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Domain already exists' })
    console.error('[ImgPress] DB error:', err)
    res.status(500).json({ error: 'Database error' })
  }
})

adminRouter.delete('/domains/:id', requireAdmin, async (req, res) => {
  const db = getDb()
  if (!db) return res.status(503).json({ error: 'Database not configured' })
  try {
    // Purge R2 first: the FK cascade only removes rows, which would orphan objects in the bucket.
    await deleteAllObjects(req.params.id)
    const [result] = await db.execute('DELETE FROM allowed_domains WHERE id = ?', [req.params.id])
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Domain not found' })
    res.json({ ok: true })
  } catch (err) {
    console.error('[ImgPress] Domain delete failed:', err)
    // Domain is kept so its R2 objects never become untracked orphans.
    res.status(502).json({ error: 'Could not delete this domain\'s CDN files (check CDN Storage settings). Domain was kept.' })
  }
})

adminRouter.patch('/domains/:id', requireAdmin, async (req, res) => {
  const db = getDb()
  if (!db) return res.status(503).json({ error: 'Database not configured' })

  const updates = []
  const params = []
  if (req.body?.isPremium !== undefined) {
    updates.push('is_premium = ?')
    params.push(req.body.isPremium === true ? 1 : 0)
    // Enabling premium on a site without a quota applies the default quota.
    if (req.body.isPremium === true && req.body.quotaMb === undefined) {
      updates.push('storage_quota_bytes = IF(storage_quota_bytes = 0, ?, storage_quota_bytes)')
      params.push(config.DEFAULT_STORAGE_QUOTA_MB * MB)
    }
  }
  if (req.body?.quotaMb !== undefined) {
    const raw = req.body.quotaMb
    const quotaMb = typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '') ? Number(raw) : NaN
    if (!Number.isFinite(quotaMb) || quotaMb < 0) return res.status(400).json({ error: 'quotaMb must be >= 0' })
    updates.push('storage_quota_bytes = ?')
    params.push(Math.round(quotaMb * MB))
  }
  if (!updates.length) return res.status(400).json({ error: 'Nothing to update' })

  try {
    const [result] = await db.execute(`UPDATE allowed_domains SET ${updates.join(', ')} WHERE id = ?`, [...params, req.params.id])
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Domain not found' })
    const [rows] = await db.execute(`${DOMAIN_SELECT} WHERE d.id = ? GROUP BY d.id`, [req.params.id])
    res.json({ domain: toDomain(rows[0]) })
  } catch (err) {
    console.error('[ImgPress] DB error:', err)
    res.status(500).json({ error: 'Database error' })
  }
})

// Returns the plain key once; only its hash is stored. Rotating invalidates the previous key.
adminRouter.post('/domains/:id/api-key', requireAdmin, async (req, res) => {
  const db = getDb()
  if (!db) return res.status(503).json({ error: 'Database not configured' })
  try {
    const apiKey = generateApiKey()
    const [result] = await db.execute('UPDATE allowed_domains SET api_key_hash = ? WHERE id = ?', [hashApiKey(apiKey), req.params.id])
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Domain not found' })
    res.json({ apiKey })
  } catch (err) {
    console.error('[ImgPress] DB error:', err)
    res.status(500).json({ error: 'Database error' })
  }
})

adminRouter.get('/domains/:id/files', requireAdmin, async (req, res) => {
  if (!getDb()) return res.status(503).json({ error: 'Database not configured' })
  try {
    res.json(await listObjects(req.params.id, { page: req.query.page, limit: req.query.limit }))
  } catch (err) {
    console.error('[ImgPress] File list failed:', err)
    res.status(500).json({ error: 'Failed to list files' })
  }
})

adminRouter.delete('/domains/:id/files', requireAdmin, async (req, res) => {
  if (!getDb()) return res.status(503).json({ error: 'Database not configured' })
  try {
    res.json({ ok: true, deleted: await deleteAllObjects(req.params.id) })
  } catch (err) {
    console.error('[ImgPress] Purge failed:', err)
    res.status(502).json({ error: 'Failed to delete stored files' })
  }
})

adminRouter.delete('/domains/:id/files/:fileId', requireAdmin, async (req, res) => {
  if (!getDb()) return res.status(503).json({ error: 'Database not configured' })
  try {
    const deleted = await deleteObjectById(req.params.id, req.params.fileId)
    if (!deleted) return res.status(404).json({ error: 'File not found' })
    res.json({ ok: true })
  } catch (err) {
    console.error('[ImgPress] File delete failed:', err)
    res.status(502).json({ error: 'Failed to delete file' })
  }
})

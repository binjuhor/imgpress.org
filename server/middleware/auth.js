import { config } from '../config/index.js'
import { getDb } from '../database/index.js'
import { verifyApiKey } from '../utils/api-keys.js'

function toSite(row, apiKey) {
  return {
    id: row.id,
    domain: row.domain,
    isPremium: Boolean(row.is_premium),
    quotaBytes: Number(row.storage_quota_bytes),
    keyValid: verifyApiKey(apiKey, row.api_key_hash),
  }
}

// Authorizes the domain and attaches req.site for premium features.
// The domain header alone is not proof of identity; premium features also need keyValid.
export async function checkDomain(req, res, next) {
  const db = getDb()
  if (!db) return next()

  const domain = (req.headers['x-site-domain'] || '').trim().toLowerCase()
  if (!domain) return res.status(401).json({ error: 'X-Site-Domain header required' })

  try {
    const [rows] = await db.execute(
      'SELECT id, domain, api_key_hash, is_premium, storage_quota_bytes FROM allowed_domains WHERE domain = ?',
      [domain]
    )
    if (rows.length === 0) {
      return res.status(403).json({ error: `Domain not authorized: ${domain}` })
    }
    req.site = toSite(rows[0], req.headers['x-api-key'])
    next()
  } catch (err) {
    // Compression stays available on DB errors; req.site is unset so premium storage is skipped.
    console.error('[ImgPress] DB error in domain check:', err)
    next()
  }
}

export function isPremiumSite(site) {
  return Boolean(site?.isPremium && site.keyValid)
}

export function requirePremium(req, res, next) {
  if (!getDb()) return res.status(503).json({ error: 'Database not configured' })
  if (!req.site) return res.status(401).json({ error: 'X-Site-Domain header required' })
  if (!req.site.keyValid) return res.status(401).json({ error: 'Valid X-Api-Key header required' })
  if (!req.site.isPremium) return res.status(403).json({ error: 'CDN storage requires a premium plan' })
  next()
}

export function requireAdmin(req, res, next) {
  if (!config.ADMIN_KEY) {
    return res.status(503).json({ error: 'Admin panel not configured — set ADMIN_KEY' })
  }
  if (req.headers['x-admin-key'] !== config.ADMIN_KEY) {
    return res.status(401).json({ error: 'Unauthorized' })
  }
  next()
}

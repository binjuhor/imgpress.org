import express from 'express'
import { checkDomain, requirePremium } from '../middleware/auth.js'
import { deleteObjectById, getUsage, listObjects } from '../services/cdn-object-store.js'

// CDN storage endpoints for premium sites (X-Site-Domain + X-Api-Key).
export const filesRouter = express.Router()

// Guards are per route: this router is mounted on /api, so router-wide middleware would hit every /api path.
const premiumOnly = [checkDomain, requirePremium]

filesRouter.get('/usage', premiumOnly, async (req, res) => {
  try {
    const usage = await getUsage(req.site.id)
    res.json({ ...usage, quotaBytes: req.site.quotaBytes })
  } catch (err) {
    console.error('[ImgPress] Usage lookup failed:', err)
    res.status(500).json({ error: 'Database error' })
  }
})

filesRouter.get('/files', premiumOnly, async (req, res) => {
  try {
    res.json(await listObjects(req.site.id, { page: req.query.page, limit: req.query.limit }))
  } catch (err) {
    console.error('[ImgPress] File list failed:', err)
    res.status(500).json({ error: 'Failed to list files' })
  }
})

filesRouter.delete('/files/:id', premiumOnly, async (req, res) => {
  try {
    const deleted = await deleteObjectById(req.site.id, req.params.id)
    if (!deleted) return res.status(404).json({ error: 'File not found' })
    res.json({ ok: true })
  } catch (err) {
    console.error('[ImgPress] File delete failed:', err)
    res.status(502).json({ error: 'Failed to delete file' })
  }
})

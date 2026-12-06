import express from 'express'
import { config } from '../config/index.js'
import { requireAdmin } from '../middleware/auth.js'
import { testConnection } from '../services/r2-storage.js'
import { describeSettings, getStorageSettings, saveStorageSettings } from '../services/storage-settings.js'

// Admin management of the R2 connection used for premium CDN storage.
export const adminStorageRouter = express.Router()

adminStorageRouter.get('/storage-settings', requireAdmin, async (req, res) => {
  const settings = await getStorageSettings()
  res.json({ ...describeSettings(settings), canSave: Boolean(config.APP_ENCRYPTION_KEY) })
})

adminStorageRouter.put('/storage-settings', requireAdmin, async (req, res) => {
  try {
    await saveStorageSettings(req.body || {})
    res.json(describeSettings(await getStorageSettings()))
  } catch (err) {
    res.status(400).json({ error: err.message })
  }
})

adminStorageRouter.post('/storage-settings/test', requireAdmin, async (req, res) => {
  try {
    res.json({ ok: true, ...(await testConnection()) })
  } catch (err) {
    // Status/name only: raw SDK messages can include request details.
    const status = err.$metadata?.httpStatusCode
    res.status(502).json({ ok: false, error: `Connection failed: ${err.name}${status ? ` (HTTP ${status})` : ''}` })
  }
})

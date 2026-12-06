import mysql from 'mysql2/promise'
import { config } from '../config/index.js'
import { applySchema } from './schema.js'

let db = null

export function getDb() {
  return db
}

export async function initDb() {
  if (!config.DB_HOST) return

  db = await mysql.createPool({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
  })
  try {
    await applySchema(db)
  } catch (err) {
    // A half-migrated schema would break every query; run without DB features instead.
    await db.end().catch(() => {})
    db = null
    throw err
  }
  console.log('[ImgPress] Database connected')
}

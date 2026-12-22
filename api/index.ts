import 'dotenv/config'
import { initDb } from '../server/src/db'
import app from '../server/src/app'

let initialised = false
let initError: Error | null = null

export default async function handler(req: any, res: any) {
  if (initError) {
    return res.status(500).json({ error: 'Server init failed', detail: initError.message, stack: initError.stack?.slice(0, 500) })
  }
  if (!initialised) {
    try {
      await initDb()
      initialised = true
    } catch (err) {
      initError = err as Error
      console.error('[INIT ERROR]', err)
      return res.status(500).json({ error: 'DB init failed', detail: (err as Error).message, stack: (err as Error).stack?.slice(0, 500) })
    }
  }
  return app(req, res)
}

import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import { requireRole } from '../middleware/auth'
import { getShieldViolations, getShieldStats } from '../middleware/shield'

export const router = Router()

const ADMIN_ROLES = ['admin', 'developer', 'owner']

// GET /api/admin/shield/stats
router.get('/shield/stats', requireAuth, requireRole(ADMIN_ROLES), (_req, res) => {
  try {
    res.json({ success: true, data: getShieldStats() })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// GET /api/admin/shield/violations?limit=50
router.get('/shield/violations', requireAuth, requireRole(ADMIN_ROLES), (req, res) => {
  try {
    const limit = Math.min(parseInt(String(req.query.limit ?? '50'), 10), 200)
    res.json({ success: true, data: getShieldViolations(limit) })
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message })
  }
})

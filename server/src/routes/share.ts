import { Router, Request, Response } from 'express'
import { requireAuth } from '../middleware/auth'
import {
  db, quotations, costLines, cycleTimeSteps, materialBreakdowns, parts, users,
} from '../db/index'
import { eq, isNull, and } from 'drizzle-orm'
import crypto from 'crypto'

const router = Router()

const SHARE_TTL_DAYS = 30

function generateToken(): string {
  return crypto.randomBytes(24).toString('base64url')
}

// POST /api/share/:quoteId/create — generate (or refresh) a share link
router.post('/:quoteId/create', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id
    const [quote] = await db.select().from(quotations).where(and(
      eq(quotations.id, req.params.quoteId),
      isNull(quotations.deleted_at),
    ))
    if (!quote) return res.status(404).json({ success: false, error: 'Quote not found' })

    // Only approved quotes (or admin/owner) can be shared
    const role = (req as any).user?.role
    if (!quote.ceo_approved && !['admin', 'developer', 'owner'].includes(role)) {
      return res.status(403).json({
        success: false,
        error: 'Only approved quotations can be shared',
        error_code: 'QUOTE_NOT_APPROVED',
      })
    }

    const token = generateToken()
    const expiresAt = new Date(Date.now() + SHARE_TTL_DAYS * 86400_000).toISOString()

    await db.update(quotations).set({
      share_token: token,
      share_token_expires_at: expiresAt,
      updated_at: new Date().toISOString(),
    }).where(eq(quotations.id, req.params.quoteId))

    return res.json({ success: true, data: { token, expires_at: expiresAt } })
  } catch (err) {
    console.error('Share create error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// DELETE /api/share/:quoteId/revoke — invalidate existing share link
router.delete('/:quoteId/revoke', requireAuth, async (req: Request, res: Response) => {
  try {
    const [quote] = await db.select().from(quotations).where(and(
      eq(quotations.id, req.params.quoteId),
      isNull(quotations.deleted_at),
    ))
    if (!quote) return res.status(404).json({ success: false, error: 'Quote not found' })

    await db.update(quotations).set({
      share_token: null,
      share_token_expires_at: null,
      updated_at: new Date().toISOString(),
    }).where(eq(quotations.id, req.params.quoteId))

    return res.json({ success: true })
  } catch (err) {
    console.error('Share revoke error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// GET /api/share/view/:token — public, no auth required
router.get('/view/:token', async (req: Request, res: Response) => {
  try {
    const [quote] = await db.select().from(quotations).where(and(
      eq(quotations.share_token, req.params.token),
      isNull(quotations.deleted_at),
    ))

    if (!quote) return res.status(404).json({ success: false, error: 'Share link not found or expired' })
    if (!quote.share_token_expires_at || new Date(quote.share_token_expires_at) < new Date()) {
      return res.status(410).json({ success: false, error: 'Share link has expired' })
    }

    // Fetch associated data
    const [part] = quote.part_id
      ? await db.select().from(parts).where(eq(parts.id, quote.part_id))
      : []
    const cls = await db.select().from(costLines).where(eq(costLines.quotation_id, quote.id))
    const cts = await db.select().from(cycleTimeSteps).where(eq(cycleTimeSteps.quotation_id, quote.id))
    const mbs = await db.select().from(materialBreakdowns).where(eq(materialBreakdowns.quotation_id, quote.id))
    const [creator] = quote.created_by
      ? await db.select({ full_name: users.full_name }).from(users).where(eq(users.id, quote.created_by))
      : []

    return res.json({
      success: true,
      data: {
        quote: {
          id: quote.id,
          status: quote.status,
          quote_type: quote.quote_type,
          confidence_score: quote.confidence_score,
          overall_cost_eur: quote.overall_cost_eur,
          final_price_eur: quote.final_price_eur,
          margin_pct: quote.margin_pct,
          annual_volume: quote.annual_volume,
          lot_size: quote.lot_size,
          supplier_country: quote.supplier_country,
          routing_path: quote.routing_path,
          ceo_approved: quote.ceo_approved,
          approved_at: quote.approved_at,
          created_at: quote.created_at,
          expires_at: quote.share_token_expires_at,
        },
        part: part ? {
          part_name: part.part_name,
          part_number: part.part_number,
          commodity_type: part.commodity_type,
          material_grade: part.material_grade,
          manufacturing_process: part.manufacturing_process,
        } : null,
        cost_lines: cls,
        cycle_time_steps: cts,
        material_breakdowns: mbs,
        created_by_name: creator?.full_name ?? null,
      },
    })
  } catch (err) {
    console.error('Share view error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

export { router }

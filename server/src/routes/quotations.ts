import { Router, Request, Response } from 'express'
import { requireAuth, requireRole } from '../middleware/auth'
import { requirePlan } from '../middleware/plan'
import {
  db,
  quotations,
  costLines,
  cycleTimeSteps,
  materialBreakdowns,
  assumptions,
  valueEngineering,
  quoteVersions,
  quoteComments,
  users,
  notifications,
  auditLog,
  assemblyComponents,
  parts,
} from '../db/index'
import { eq, isNull, and, desc, ne, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { validate } from '../middleware/validate'
import { exportQuoteToExcel } from '../services/excelExport'
import {
  sendQuoteSubmittedEmail,
  sendQuoteApprovedEmail,
  sendQuoteRejectedEmail,
} from '../services/email'

const router = Router()

const ADMIN_ROLES = ['admin', 'developer', 'ceo', 'owner']

const createQuotationSchema = z.object({
  part_id: z.string().nullable().optional(),
  quote_type: z.enum(['individual', 'assembly', 'component']).optional().default('individual'),
  supplier_country: z.string().nullable().optional(),
  supplier_currency: z.string().nullable().optional(),
  annual_volume: z.number().int().positive().nullable().optional(),
  lot_size: z.number().int().positive().nullable().optional(),
  lots_per_year: z.number().int().positive().nullable().optional(),
  shifts_per_day: z.number().int().positive().nullable().optional(),
  annual_production_hours: z.number().positive().nullable().optional(),
  procurement_type: z.enum(['purchased', 'in_house', 'sub_contracted']).nullable().optional(),
  current_cart_price: z.number().nullable().optional(),
  target_cart_price: z.number().nullable().optional(),
  exchange_rate: z.number().nullable().optional(),
  exchange_rate_source: z.string().nullable().optional(),
  batch_id: z.string().nullable().optional(),
  batch_item_id: z.string().nullable().optional(),
  parent_quotation_id: z.string().nullable().optional(),
})

const updateQuotationSchema = createQuotationSchema.partial().extend({
  status: z.enum(['draft', 'in_review', 'pending_approval', 'approved', 'archived']).optional(),
  overall_cost_eur: z.number().nullable().optional(),
  final_price_eur: z.number().nullable().optional(),
  one_time_cost_eur: z.number().nullable().optional(),
  confidence_score: z.number().nullable().optional(),
  kb_coverage_pct: z.number().nullable().optional(),
  routing_path: z.string().nullable().optional(),
  ai_reasoning_json: z.string().nullable().optional(),
  margin_pct: z.number().nullable().optional(),
})

const rejectSchema = z.object({
  notes: z.string().min(1),
})

const softDeleteSchema = z.object({
  deletion_reason: z.string().optional(),
})

// Helper: create notification for all users with given roles
async function notifyRoles(roles: string[], payload: {
  type: string
  title: string
  message: string
  related_quote_id?: string
}) {
  const targetUsers = await db.select().from(users)
    .where(inArray(users.role, roles as any))

  for (const u of targetUsers) {
    await db.insert(notifications).values({
      id: crypto.randomUUID(),
      user_id: u.id,
      type: payload.type,
      title: payload.title,
      message: payload.message,
      related_quote_id: payload.related_quote_id ?? null,
      read: false,
      created_at: new Date().toISOString(),
    })
  }
}

async function notifyUser(userId: string, payload: {
  type: string
  title: string
  message: string
  related_quote_id?: string
}) {
  await db.insert(notifications).values({
    id: crypto.randomUUID(),
    user_id: userId,
    type: payload.type,
    title: payload.title,
    message: payload.message,
    related_quote_id: payload.related_quote_id ?? null,
    read: false,
    created_at: new Date().toISOString(),
  })
}

// GET /quotations
router.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const page = Math.max(0, parseInt(String(req.query.page ?? '0'), 10))
    const pageSize = Math.max(1, Math.min(100, parseInt(String(req.query.pageSize ?? '25'), 10)))
    const showDeleted = req.query.showDeleted === 'true' && user.role === 'admin'
    const includeComponents = req.query.includeComponents === 'true'

    const conditions: any[] = []
    if (!showDeleted) {
      conditions.push(isNull(quotations.deleted_at))
    }
    if (!includeComponents) {
      conditions.push(ne(quotations.quote_type, 'component'))
    }
    // admin + developer see all quotes; everyone else sees only their own
    const GLOBAL_ROLES = ['admin', 'developer', 'ceo', 'owner']
    if (!GLOBAL_ROLES.includes(user.role)) {
      conditions.push(eq(quotations.created_by, user.id))
    }

    const allRows = await db
      .select({ q: quotations, p: parts })
      .from(quotations)
      .leftJoin(parts, eq(quotations.part_id, parts.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(quotations.created_at))

    const total = allRows.length
    const data = allRows.slice(page * pageSize, page * pageSize + pageSize).map(({ q, p }) => ({
      ...q,
      cost_eur: q.overall_cost_eur,
      rollup_json: q.rollup_json ? JSON.parse(q.rollup_json as string) : null,
      part: p ? {
        id: p.id,
        name: p.part_name,
        part_number: p.part_number ?? null,
        commodity_type: p.commodity_type,
        material: p.material_grade ?? null,
        primary_process: p.manufacturing_process ?? null,
        dimensions: p.dimensions_json ? JSON.parse(p.dimensions_json as string) : null,
        weight_kg: p.net_weight_g != null ? p.net_weight_g / 1000 : null,
      } : null,
    }))

    return res.json({ success: true, data: { data, total } })
  } catch (err) {
    console.error('List quotations error:', err)
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_code: 'INTERNAL_ERROR',
    })
  }
})

// POST /quotations
router.post('/', requireAuth, requireRole(['engineer', 'admin', 'developer']), validate(createQuotationSchema), async (req: Request, res: Response) => {
  try {
    const body = req.body
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const userId = (req as any).user.id

    await db.insert(quotations).values({
      id,
      part_id: body.part_id ?? null,
      quote_type: body.quote_type ?? 'individual',
      status: 'draft',
      supplier_country: body.supplier_country ?? null,
      supplier_currency: body.supplier_currency ?? null,
      annual_volume: body.annual_volume ?? null,
      lot_size: body.lot_size ?? null,
      lots_per_year: body.lots_per_year ?? null,
      shifts_per_day: body.shifts_per_day ?? null,
      annual_production_hours: body.annual_production_hours ?? null,
      procurement_type: body.procurement_type ?? null,
      current_cart_price: body.current_cart_price ?? null,
      target_cart_price: body.target_cart_price ?? null,
      exchange_rate: body.exchange_rate ?? null,
      exchange_rate_source: body.exchange_rate_source ?? null,
      batch_id: body.batch_id ?? null,
      parent_quotation_id: body.parent_quotation_id ?? null,
      created_by: userId,
      created_at: now,
      updated_at: now,
    })

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: userId,
      action: 'INSERT',
      entity_type: 'quotations',
      entity_id: id,
      details: JSON.stringify({ quote_type: body.quote_type ?? 'individual' }),
      created_at: now,
    })

    const [quote] = await db.select().from(quotations).where(eq(quotations.id, id))
    return res.status(201).json({ success: true, data: quote })
  } catch (err) {
    console.error('Create quotation error:', err)
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_code: 'INTERNAL_ERROR',
    })
  }
})

// ─── GET /compare?a=ID&b=ID — side-by-side comparison ────────────────────────
router.get('/compare', requireAuth, async (req: Request, res: Response) => {
  try {
    const { a, b } = req.query as { a?: string; b?: string }
    if (!a || !b) return res.status(422).json({ success: false, error: 'a and b query params required' })
    if (a === b)  return res.status(422).json({ success: false, error: 'a and b must be different quotes' })

    const [qA, qB] = await Promise.all([
      db.select().from(quotations).where(and(eq(quotations.id, a), isNull(quotations.deleted_at))).then(r => r[0]),
      db.select().from(quotations).where(and(eq(quotations.id, b), isNull(quotations.deleted_at))).then(r => r[0]),
    ])
    if (!qA) return res.status(404).json({ success: false, error: `Quote ${a} not found` })
    if (!qB) return res.status(404).json({ success: false, error: `Quote ${b} not found` })

    const [linesA, linesB, partA, partB] = await Promise.all([
      db.select().from(costLines).where(eq(costLines.quotation_id, a)),
      db.select().from(costLines).where(eq(costLines.quotation_id, b)),
      qA.part_id ? db.select().from(parts).where(eq(parts.id, qA.part_id)).then(r => r[0] ?? null) : null,
      qB.part_id ? db.select().from(parts).where(eq(parts.id, qB.part_id)).then(r => r[0] ?? null) : null,
    ])

    return res.json({
      success: true,
      data: {
        a: { ...qA, part: partA, cost_lines: linesA },
        b: { ...qB, part: partB, cost_lines: linesB },
      },
    })
  } catch (err) {
    return res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// GET /quotations/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }

    // If deleted, only admin can view
    if (quote.deleted_at && user.role !== 'admin') {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }

    const isPrivileged = ADMIN_ROLES.includes(user.role)
    if (!isPrivileged && quote.created_by !== user.id) {
      return res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
    }

    const lines = await db.select().from(costLines).where(eq(costLines.quotation_id, quote.id))
    const steps = await db.select().from(cycleTimeSteps).where(eq(cycleTimeSteps.quotation_id, quote.id))
    const materials = await db.select().from(materialBreakdowns).where(eq(materialBreakdowns.quotation_id, quote.id))
    const assums = await db.select().from(assumptions).where(eq(assumptions.quotation_id, quote.id))
    const ve = await db.select().from(valueEngineering).where(eq(valueEngineering.quotation_id, quote.id))

    // Parse ai_reasoning_json — it stores reasoning text + weight_calc + feasibility_checks + overhead_detail
    let weight_calc: unknown = null
    let feasibility_checks: unknown[] = []
    let ai_reasoning = ''
    let overhead_detail: unknown = null
    if (quote.ai_reasoning_json) {
      try {
        const parsed = JSON.parse(quote.ai_reasoning_json as string)
        weight_calc      = parsed.weight_calc      ?? null
        feasibility_checks = parsed.feasibility_checks ?? []
        ai_reasoning     = parsed.reasoning        ?? (quote.ai_reasoning_json as string)
        overhead_detail  = parsed.overhead_detail  ?? null
      } catch {
        ai_reasoning = quote.ai_reasoning_json as string
      }
    }

    // Normalize cycle_time_steps — map DB column names → AI response field names
    // so CostBreakdownDetail reads the correct rates/times without fallback to 0.
    const normalizedSteps = steps.map(s => ({
      ...s,
      cycle_time_sec:      s.machine_cycle_time_min != null ? s.machine_cycle_time_min * 60 : null,
      setup_time_min:      (s as any).machine_setup_time_min ?? null,
      machine_rate_eur_hr: (s as any).machine_rate_per_hr    ?? null,
      labour_rate_eur_hr:  (s as any).labour_rate_per_hr     ?? null,
      machine_cost_eur:    (s as any).machine_cost_per_part  ?? null,
      labour_cost_eur:     (s as any).labour_cost_per_part   ?? null,
    }))

    // Normalize material_breakdowns — map DB column names → AI response field names
    const normalizedMaterials = materials.map(m => ({
      ...m,
      quantity_kg:    (m as any).weight_per_part_kg ?? null,
      scrap_pct:      (m as any).scrap_factor != null
                        ? parseFloat((((m as any).scrap_factor - 1) * 100).toFixed(2))
                        : null,
      total_cost_eur: (m as any).cost_per_part_eur  ?? null,
      material_grade: (m as any).grade              ?? null,
      source_ref:     (m as any).source_label       ?? null,
    }))

    // Normalize cost_lines — map DB column names → AI response field names
    const normalizedLines = lines.map(l => ({
      ...l,
      value_eur:  (l as any).cost_eur      ?? null,
      label:      (l as any).sub_item      ?? null,
      source_ref: (l as any).source_label  ?? null,
    }))

    const result: any = {
      ...quote,
      cost_eur: quote.overall_cost_eur,   // alias used by QuoteDetail component
      rollup_json: quote.rollup_json ? JSON.parse(quote.rollup_json as string) : null,
      cost_lines:          normalizedLines,
      cycle_time_steps:    normalizedSteps,
      material_breakdowns: normalizedMaterials,
      assumptions:  assums,
      value_engineering: ve,
      weight_calc,
      feasibility_checks,
      ai_reasoning,
      overhead_detail,
      costing_overrides: quote.costing_overrides_json
        ? (() => { try { return JSON.parse(quote.costing_overrides_json as string) } catch { return null } })()
        : null,
    }

    // If assembly, include components
    if (quote.quote_type === 'assembly') {
      const components = await db.select().from(assemblyComponents)
        .where(eq(assemblyComponents.assembly_quotation_id, quote.id))
        .orderBy(assemblyComponents.sort_order)
      result.components = components
      result.rollup = quote.rollup_json ? JSON.parse(quote.rollup_json as string) : null
    }

    return res.json({ success: true, data: result })
  } catch (err) {
    console.error('Get quotation error:', err)
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_code: 'INTERNAL_ERROR',
    })
  }
})

// PATCH /quotations/:id
router.patch('/:id', requireAuth, requireRole(['engineer', 'admin', 'developer']), validate(updateQuotationSchema), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }
    if (quote.deleted_at) {
      return res.status(403).json({ success: false, error: 'Quotation is deleted', error_code: 'QUOTE_ALREADY_DELETED' })
    }
    if (quote.ceo_approved && user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'CEO-approved quotation cannot be edited', error_code: 'QUOTE_APPROVED_IMMUTABLE' })
    }

    const isPrivileged = ADMIN_ROLES.includes(user.role)
    if (!isPrivileged && quote.created_by !== user.id) {
      return res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
    }

    const now = new Date().toISOString()
    const updates = { ...req.body, updated_at: now }

    await db.update(quotations).set(updates).where(eq(quotations.id, req.params.id))

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: user.id,
      action: 'UPDATE',
      entity_type: 'quotations',
      entity_id: req.params.id,
      details: JSON.stringify({ updates: req.body }),
      created_at: now,
    })

    const [updated] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))
    return res.json({ success: true, data: updated })
  } catch (err) {
    console.error('Update quotation error:', err)
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_code: 'INTERNAL_ERROR',
    })
  }
})

// POST /quotations/:id/submit
router.post('/:id/submit', requireAuth, requireRole(['engineer', 'admin', 'developer']), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const [quote] = await db.select().from(quotations).where(and(
      eq(quotations.id, req.params.id),
      isNull(quotations.deleted_at),
    ))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }

    const isPrivileged = ADMIN_ROLES.includes(user.role)
    if (!isPrivileged && quote.created_by !== user.id) {
      return res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
    }

    if (quote.quote_type === 'component') {
      return res.status(403).json({
        success: false,
        error: 'Components cannot be submitted individually — submit the parent assembly',
        error_code: 'COMPONENT_NOT_SUBMITTABLE',
      })
    }

    // For assemblies, check all children have confidence >= 70
    if (quote.quote_type === 'assembly') {
      const childEdges = await db.select().from(assemblyComponents)
        .where(and(
          eq(assemblyComponents.assembly_quotation_id, quote.id),
          eq(assemblyComponents.is_purchased_standard, false),
        ))

      for (const edge of childEdges) {
        if (!edge.component_quotation_id) continue
        const [child] = await db.select().from(quotations)
          .where(eq(quotations.id, edge.component_quotation_id))
        if (child && (child.confidence_score == null || child.confidence_score < 70)) {
          return res.status(409).json({
            success: false,
            error: 'One or more assembly components have confidence below 70%. Cost all children first.',
            error_code: 'ASSEMBLY_CHILD_CONFIDENCE_LOW',
          })
        }
      }
    }

    const now = new Date().toISOString()
    await db.update(quotations).set({
      status: 'pending_approval',
      updated_at: now,
    }).where(eq(quotations.id, req.params.id))

    // Notify admin + ceo (in-app)
    await notifyRoles(['admin', 'ceo'], {
      type: 'quote_submitted',
      title: 'Quotation Submitted for Approval',
      message: `Quotation ${req.params.id} has been submitted for approval.`,
      related_quote_id: req.params.id,
    })

    // Email admin + ceo
    const ceoAdminUsers = await db.select({ email: users.email })
      .from(users).where(inArray(users.role, ['admin', 'ceo'] as any))
    const ceoEmails = ceoAdminUsers.map(u => u.email).filter(Boolean) as string[]
    let partName: string | null = null
    if (quote.part_id) {
      const [part] = await db.select({ part_name: parts.part_name }).from(parts).where(eq(parts.id, quote.part_id))
      partName = part?.part_name ?? null
    }
    sendQuoteSubmittedEmail(ceoEmails, {
      id: quote.id,
      part_name: partName,
      created_by_name: user.full_name ?? user.email,
      quote_type: quote.quote_type,
    }).catch(e => console.error('[email] submit notify failed:', e))

    const [updated] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))
    return res.json({ success: true, data: updated })
  } catch (err) {
    console.error('Submit quotation error:', err)
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_code: 'INTERNAL_ERROR',
    })
  }
})

// POST /quotations/:id/approve
router.post('/:id/approve', requireAuth, requireRole(['ceo', 'admin', 'developer']), async (req: Request, res: Response) => {
  try {
    const [quote] = await db.select().from(quotations).where(and(
      eq(quotations.id, req.params.id),
      isNull(quotations.deleted_at),
    ))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }

    const now = new Date().toISOString()
    const userId = (req as any).user.id
    const notes = req.body?.notes ?? null
    const adjustedPrice = req.body?.adjusted_price_eur != null ? Number(req.body.adjusted_price_eur) : null

    await db.update(quotations).set({
      ceo_approved: true,
      status: 'approved',
      approved_at: now,
      ceo_notes: notes,
      ...(adjustedPrice != null ? { final_price_eur: adjustedPrice } : {}),
      updated_at: now,
    }).where(eq(quotations.id, req.params.id))

    // If assembly, cascade ceo_approved to all component children
    if (quote.quote_type === 'assembly') {
      const childEdges = await db.select().from(assemblyComponents)
        .where(and(
          eq(assemblyComponents.assembly_quotation_id, quote.id),
          eq(assemblyComponents.is_purchased_standard, false),
        ))

      for (const edge of childEdges) {
        if (edge.component_quotation_id) {
          await db.update(quotations).set({
            ceo_approved: true,
            approved_at: now,
            updated_at: now,
          }).where(eq(quotations.id, edge.component_quotation_id))
        }
      }
    }

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: userId,
      action: 'UPDATE',
      entity_type: 'quotations',
      entity_id: req.params.id,
      details: JSON.stringify({ action: 'approve', notes, adjusted_price_eur: adjustedPrice }),
      created_at: now,
    })

    // Notify creator (in-app)
    if (quote.created_by) {
      await notifyUser(quote.created_by, {
        type: 'quote_approved',
        title: 'Quotation Approved',
        message: `Your quotation ${req.params.id} has been approved.`,
        related_quote_id: req.params.id,
      })
      // Email creator
      const [creator] = await db.select({ email: users.email, part_name: parts.part_name })
        .from(users)
        .leftJoin(parts, eq(parts.id, quote.part_id ?? ''))
        .where(eq(users.id, quote.created_by))
      if (creator?.email) {
        sendQuoteApprovedEmail(creator.email, {
          id: quote.id,
          part_name: creator.part_name ?? null,
          ceo_notes: notes,
        }).catch(e => console.error('[email] approve notify failed:', e))
      }
    }

    const [updated] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))
    return res.json({ success: true, data: updated })
  } catch (err) {
    console.error('Approve quotation error:', err)
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_code: 'INTERNAL_ERROR',
    })
  }
})

// POST /quotations/:id/reject
router.post('/:id/reject', requireAuth, requireRole(['ceo', 'admin', 'developer']), validate(rejectSchema), async (req: Request, res: Response) => {
  try {
    const [quote] = await db.select().from(quotations).where(and(
      eq(quotations.id, req.params.id),
      isNull(quotations.deleted_at),
    ))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }

    const now = new Date().toISOString()
    const userId = (req as any).user.id
    const { notes } = req.body

    await db.update(quotations).set({
      status: 'in_review',
      ceo_approved: false,
      ceo_notes: notes,
      updated_at: now,
    }).where(eq(quotations.id, req.params.id))

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: userId,
      action: 'UPDATE',
      entity_type: 'quotations',
      entity_id: req.params.id,
      details: JSON.stringify({ action: 'reject', notes }),
      created_at: now,
    })

    // Notify creator (in-app)
    if (quote.created_by) {
      await notifyUser(quote.created_by, {
        type: 'quote_rejected',
        title: 'Quotation Returned for Review',
        message: `Your quotation ${req.params.id} was returned for review. Notes: ${notes}`,
        related_quote_id: req.params.id,
      })
      // Email creator
      const [creator] = await db.select({ email: users.email, part_name: parts.part_name })
        .from(users)
        .leftJoin(parts, eq(parts.id, quote.part_id ?? ''))
        .where(eq(users.id, quote.created_by))
      if (creator?.email) {
        sendQuoteRejectedEmail(creator.email, {
          id: quote.id,
          part_name: creator.part_name ?? null,
        }, notes).catch(e => console.error('[email] reject notify failed:', e))
      }
    }

    const [updated] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))
    return res.json({ success: true, data: updated })
  } catch (err) {
    console.error('Reject quotation error:', err)
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_code: 'INTERNAL_ERROR',
    })
  }
})

// POST /quotations/:id/soft-delete
router.post('/:id/soft-delete', requireAuth, validate(softDeleteSchema), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }
    if (quote.deleted_at) {
      return res.status(409).json({ success: false, error: 'Quotation already deleted', error_code: 'QUOTE_ALREADY_DELETED' })
    }
    if (quote.ceo_approved) {
      return res.status(403).json({ success: false, error: 'Cannot delete a CEO-approved quotation', error_code: 'QUOTE_APPROVED_IMMUTABLE' })
    }

    const isPrivileged = ADMIN_ROLES.includes(user.role)
    if (!isPrivileged && quote.created_by !== user.id) {
      return res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
    }
    if (!isPrivileged && quote.status !== 'draft') {
      return res.status(403).json({ success: false, error: 'Engineers can only delete draft quotations', error_code: 'QUOTE_NOT_DRAFT' })
    }

    const now = new Date().toISOString()

    await db.update(quotations).set({
      deleted_at: now,
      deleted_by: user.id,
      deletion_reason: req.body.deletion_reason ?? null,
      status: 'archived',
      updated_at: now,
    }).where(eq(quotations.id, req.params.id))

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: user.id,
      action: 'DELETE',
      entity_type: 'quotations',
      entity_id: req.params.id,
      details: JSON.stringify({ action: 'soft_delete', deletion_reason: req.body.deletion_reason }),
      created_at: now,
    })

    return res.json({ success: true })
  } catch (err) {
    console.error('Soft delete quotation error:', err)
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_code: 'INTERNAL_ERROR',
    })
  }
})

// POST /quotations/:id/restore
router.post('/:id/restore', requireAuth, requireRole(['admin', 'developer']), async (req: Request, res: Response) => {
  try {
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }
    if (!quote.deleted_at) {
      return res.status(409).json({ success: false, error: 'Quotation is not deleted', error_code: 'QUOTE_NOT_DELETED' })
    }

    const now = new Date().toISOString()

    await db.update(quotations).set({
      deleted_at: null,
      deleted_by: null,
      deletion_reason: null,
      status: 'draft',
      updated_at: now,
    }).where(eq(quotations.id, req.params.id))

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: (req as any).user.id,
      action: 'UPDATE',
      entity_type: 'quotations',
      entity_id: req.params.id,
      details: JSON.stringify({ action: 'restore' }),
      created_at: now,
    })

    // Notify creator
    if (quote.created_by) {
      await notifyUser(quote.created_by, {
        type: 'quote_restored',
        title: 'Quotation Restored',
        message: `Quotation ${req.params.id} has been restored from archive.`,
        related_quote_id: req.params.id,
      })
    }

    return res.json({ success: true })
  } catch (err) {
    console.error('Restore quotation error:', err)
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_code: 'INTERNAL_ERROR',
    })
  }
})

// GET /quotations/:id/versions
router.get('/:id/versions', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }

    const isPrivileged = ADMIN_ROLES.includes(user.role)
    if (!isPrivileged && quote.created_by !== user.id) {
      return res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
    }

    let versionsQuery = db.select().from(quoteVersions)
      .where(eq(quoteVersions.quotation_id, req.params.id))

    const versions = await versionsQuery.orderBy(desc(quoteVersions.version_number))

    // Non-admin: filter out hidden versions
    const filtered = user.role === 'admin'
      ? versions
      : versions.filter(v => !v.hidden_at)

    const parsed = filtered.map(v => ({
      ...v,
      snapshot_json: v.snapshot_json ? JSON.parse(v.snapshot_json as string) : null,
      diff_json: v.diff_json ? JSON.parse(v.diff_json as string) : null,
    }))

    return res.json({ success: true, data: parsed })
  } catch (err) {
    console.error('Get versions error:', err)
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_code: 'INTERNAL_ERROR',
    })
  }
})

// GET /quotations/:id/export-excel
router.get('/:id/export-excel', requireAuth, requirePlan('pro'), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }
    if (quote.deleted_at && user.role !== 'admin') {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }

    const buffer = await exportQuoteToExcel(req.params.id)
    const filename = `quote-${req.params.id.slice(0, 8)}.xlsx`

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    return res.send(buffer)
  } catch (err) {
    console.error('Export excel error:', err)
    return res.status(500).json({
      success: false,
      error: 'Export failed',
      error_code: 'EXPORT_FAILED',
    })
  }
})

// GET /quotations/:id/cost-lines
router.get('/:id/cost-lines', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))
    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }
    const isPrivileged = ADMIN_ROLES.includes(user.role)
    if (!isPrivileged && quote.created_by !== user.id) {
      return res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
    }
    const lines = await db.select().from(costLines).where(eq(costLines.quotation_id, req.params.id))
    return res.json({ success: true, data: lines })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// GET /quotations/:id/cycle-time-steps
router.get('/:id/cycle-time-steps', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))
    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }
    const isPrivileged = ADMIN_ROLES.includes(user.role)
    if (!isPrivileged && quote.created_by !== user.id) {
      return res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
    }
    const steps = await db.select().from(cycleTimeSteps).where(eq(cycleTimeSteps.quotation_id, req.params.id))
    return res.json({ success: true, data: steps })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// PATCH /quotations/:id/cycle-time-steps/:stepId
router.patch('/:id/cycle-time-steps/:stepId', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))
    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }
    const isPrivileged = ADMIN_ROLES.includes(user.role)
    if (!isPrivileged && quote.created_by !== user.id) {
      return res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
    }
    if (['approved', 'rejected'].includes(quote.status)) {
      return res.status(409).json({ success: false, error: 'Cannot edit a finalised quotation', error_code: 'QUOTE_FINALISED' })
    }

    const schema = z.object({
      operation_type:          z.string().nullable().optional(),
      machining_params_json:   z.string().nullable().optional(),
      machine_cycle_time_min:  z.number().nullable().optional(),
      notes:                   z.string().nullable().optional(),
    })
    const body = schema.parse(req.body)

    const updates: Record<string, unknown> = {}
    if (body.operation_type        !== undefined) updates.operation_type        = body.operation_type
    if (body.machining_params_json !== undefined) updates.machining_params_json = body.machining_params_json
    if (body.machine_cycle_time_min !== undefined) {
      updates.machine_cycle_time_min = body.machine_cycle_time_min
      // recalculate per-part CT and cost if the raw CT changed
      if (body.machine_cycle_time_min != null) {
        updates.machine_ct_per_part_min  = body.machine_cycle_time_min
        updates.effective_machine_ct_min = body.machine_cycle_time_min
      }
    }
    if (body.notes !== undefined) updates.notes = body.notes

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ success: false, error: 'No fields to update', error_code: 'NO_UPDATE_FIELDS' })
    }

    const [existingStep] = await db.select().from(cycleTimeSteps)
      .where(and(eq(cycleTimeSteps.id, req.params.stepId), eq(cycleTimeSteps.quotation_id, req.params.id)))
    if (!existingStep) {
      return res.status(404).json({ success: false, error: 'Cycle time step not found', error_code: 'STEP_NOT_FOUND' })
    }

    await db.update(cycleTimeSteps)
      .set(updates as any)
      .where(and(eq(cycleTimeSteps.id, req.params.stepId), eq(cycleTimeSteps.quotation_id, req.params.id)))

    await db.insert(auditLog).values({
      id:          crypto.randomUUID(),
      user_id:     user.id,
      action:      'cycle_time_step_update',
      entity_type: 'cycle_time_step',
      entity_id:   req.params.stepId,
      details:     JSON.stringify({ operation_type: body.operation_type }),
      created_at:  new Date().toISOString(),
    })

    const [updated] = await db.select().from(cycleTimeSteps)
      .where(eq(cycleTimeSteps.id, req.params.stepId))
    return res.json({ success: true, data: updated })
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ success: false, error: err.errors[0]?.message, error_code: 'VALIDATION_ERROR' })
    }
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// GET /quotations/:id/material-breakdowns
router.get('/:id/material-breakdowns', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, req.params.id))
    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found', error_code: 'QUOTE_NOT_FOUND' })
    }
    const isPrivileged = ADMIN_ROLES.includes(user.role)
    if (!isPrivileged && quote.created_by !== user.id) {
      return res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
    }
    const mats = await db.select().from(materialBreakdowns).where(eq(materialBreakdowns.quotation_id, req.params.id))
    return res.json({ success: true, data: mats })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// GET /quotations/:id/assumptions
router.get('/:id/assumptions', requireAuth, async (req: Request, res: Response) => {
  try {
    const assums = await db.select().from(assumptions).where(eq(assumptions.quotation_id, req.params.id))
    return res.json({ success: true, data: assums })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// PATCH /assumptions/:assumptionId/confirm  (mounted at /quotations level via server index)
// This is handled via a separate mount in server/src/index.ts: /api/assumptions
// but we can also handle it here for convenience
router.patch('/assumptions/:assumptionId/confirm', requireAuth, requireRole(['engineer', 'admin', 'developer']), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const { value } = req.body
    const now = new Date().toISOString()
    const userId = user.id

    const [assumption] = await db.select().from(assumptions).where(eq(assumptions.id, req.params.assumptionId))
    if (assumption?.quotation_id) {
      const [parentQuote] = await db.select().from(quotations).where(eq(quotations.id, assumption.quotation_id))
      if (parentQuote) {
        const isPrivileged = ADMIN_ROLES.includes(user.role)
        if (!isPrivileged && parentQuote.created_by !== userId) {
          return res.status(403).json({ success: false, error: 'Forbidden', error_code: 'FORBIDDEN' })
        }
      }
    }

    await db.update(assumptions).set({
      status: 'confirmed',
      confirmed_by: userId,
      confirmed_at: now,
      ...(value !== undefined ? { override_value: String(value) } : {}),
    }).where(eq(assumptions.id, req.params.assumptionId))
    const [updated] = await db.select().from(assumptions).where(eq(assumptions.id, req.params.assumptionId))
    return res.json({ success: true, data: updated })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error', error_code: 'INTERNAL_ERROR' })
  }
})

// ─── POST /quotations/:id/clone ───────────────────────────────────────────────
router.post('/:id/clone', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user!.id as string
    const [src] = await db.select().from(quotations)
      .where(and(eq(quotations.id, req.params.id), isNull(quotations.deleted_at))).limit(1)
    if (!src) return res.status(404).json({ success: false, error: 'Quotation not found' })

    const newId  = crypto.randomUUID()
    const now    = new Date().toISOString()

    // Clone the quotation row — reset status/approval, bump version to 1
    await db.insert(quotations).values({
      ...src,
      id:           newId,
      status:       'draft',
      version:      1,
      ceo_approved: null,
      approved_at:  null,
      submitted_at: null,
      share_token:  null,
      share_token_expires_at: null,
      created_by:   userId,
      created_at:   now,
      updated_at:   now,
      deleted_at:   null,
      deleted_by:   null,
      deletion_reason: null,
    } as any)

    // Clone cost lines
    const srcLines = await db.select().from(costLines).where(eq(costLines.quotation_id, src.id))
    if (srcLines.length) {
      await db.insert(costLines).values(
        srcLines.map(l => ({ ...l, id: crypto.randomUUID(), quotation_id: newId, created_at: now }))
      )
    }

    // Clone cycle time steps
    const srcCts = await db.select().from(cycleTimeSteps).where(eq(cycleTimeSteps.quotation_id, src.id))
    if (srcCts.length) {
      await db.insert(cycleTimeSteps).values(
        srcCts.map(s => ({ ...s, id: crypto.randomUUID(), quotation_id: newId, created_at: now })) as any
      )
    }

    // Clone material breakdowns
    const srcMat = await db.select().from(materialBreakdowns).where(eq(materialBreakdowns.quotation_id, src.id))
    if (srcMat.length) {
      await db.insert(materialBreakdowns).values(
        srcMat.map(m => ({ ...m, id: crypto.randomUUID(), quotation_id: newId, created_at: now })) as any
      )
    }

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'quotation_cloned',
      entity_type: 'quotation',
      entity_id:   newId,
      details:     JSON.stringify({ source_id: src.id }),
    })

    return res.status(201).json({ success: true, data: { id: newId } })
  } catch (err) {
    console.error('Clone error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// ─── Quote comments ───────────────────────────────────────────────────────────

router.get('/:id/comments', requireAuth, async (req: Request, res: Response) => {
  try {
    const rows = await db
      .select({
        id:         quoteComments.id,
        body:       quoteComments.body,
        created_at: quoteComments.created_at,
        updated_at: quoteComments.updated_at,
        user_id:    quoteComments.user_id,
        full_name:  users.full_name,
        avatar_url: users.avatar_url,
        role:       users.role,
      })
      .from(quoteComments)
      .leftJoin(users, eq(users.id, quoteComments.user_id))
      .where(and(eq(quoteComments.quotation_id, req.params.id), isNull(quoteComments.deleted_at)))
      .orderBy(quoteComments.created_at)
    return res.json({ success: true, data: rows })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

router.post('/:id/comments', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user!.id as string
    const { body } = req.body as { body?: string }
    if (!body?.trim()) return res.status(400).json({ success: false, error: 'Comment body is required' })

    const [q] = await db.select({ id: quotations.id }).from(quotations)
      .where(and(eq(quotations.id, req.params.id), isNull(quotations.deleted_at))).limit(1)
    if (!q) return res.status(404).json({ success: false, error: 'Quotation not found' })

    const id  = crypto.randomUUID()
    const now = new Date().toISOString()
    await db.insert(quoteComments).values({ id, quotation_id: req.params.id, user_id: userId, body: body.trim(), created_at: now, updated_at: now })
    return res.status(201).json({ success: true, data: { id, body: body.trim(), created_at: now } })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

router.patch('/:id/comments/:cid', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user!.id as string
    const { body } = req.body as { body?: string }
    if (!body?.trim()) return res.status(400).json({ success: false, error: 'Comment body is required' })

    const [row] = await db.select().from(quoteComments)
      .where(and(eq(quoteComments.id, req.params.cid), isNull(quoteComments.deleted_at))).limit(1)
    if (!row) return res.status(404).json({ success: false, error: 'Comment not found' })
    if (row.user_id !== userId) return res.status(403).json({ success: false, error: 'Cannot edit another user\'s comment' })

    const now = new Date().toISOString()
    await db.update(quoteComments).set({ body: body.trim(), updated_at: now }).where(eq(quoteComments.id, row.id))
    return res.json({ success: true })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

router.delete('/:id/comments/:cid', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user!.id as string
    const userRole = (req as any).user!.role as string

    const [row] = await db.select().from(quoteComments)
      .where(and(eq(quoteComments.id, req.params.cid), isNull(quoteComments.deleted_at))).limit(1)
    if (!row) return res.status(404).json({ success: false, error: 'Comment not found' })
    if (row.user_id !== userId && !ADMIN_ROLES.includes(userRole)) {
      return res.status(403).json({ success: false, error: 'Cannot delete another user\'s comment' })
    }

    await db.update(quoteComments).set({ deleted_at: new Date().toISOString() }).where(eq(quoteComments.id, row.id))
    return res.json({ success: true })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// PUT /quotations/:id/costing — save user's manually-edited cost breakdown
router.put('/:id/costing', requireAuth, requireRole(['engineer', 'admin', 'developer', 'cost_analyst']), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user
    const { id } = req.params
    const { mat_edits, step_edits, oh_edit, final_total_eur, final_price_eur } = req.body

    const [quote] = await db.select().from(quotations).where(eq(quotations.id, id))
    if (!quote) return res.status(404).json({ success: false, error: 'Quotation not found' })
    if (quote.deleted_at) return res.status(400).json({ success: false, error: 'Quotation is deleted' })
    if (quote.created_by !== user.id && !ADMIN_ROLES.includes(user.role)) {
      return res.status(403).json({ success: false, error: 'Forbidden' })
    }

    const overrides = {
      mat_edits,
      step_edits,
      oh_edit,
      saved_at: new Date().toISOString(),
      saved_by: user.id,
    }

    await db.update(quotations).set({
      costing_overrides_json: JSON.stringify(overrides),
      overall_cost_eur: final_total_eur ?? quote.overall_cost_eur,
      final_price_eur: final_price_eur ?? final_total_eur ?? quote.final_price_eur,
      updated_at: new Date().toISOString(),
    }).where(eq(quotations.id, id))

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: user.id,
      action: 'costing_override_saved',
      entity_type: 'quotations',
      entity_id: id,
      details: `Manual costing saved. Total: €${final_total_eur != null ? Number(final_total_eur).toFixed(2) : '—'}`,
      created_at: new Date().toISOString(),
    }).catch(() => {})

    return res.json({ success: true, data: { saved: true, overall_cost_eur: final_total_eur } })
  } catch (err) {
    console.error('Save costing error:', err)
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

// DELETE /quotations/:id/costing — remove manual overrides, revert to AI estimate
router.delete('/:id/costing', requireAuth, requireRole(['engineer', 'admin', 'developer', 'cost_analyst']), async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, id))
    if (!quote) return res.status(404).json({ success: false, error: 'Quotation not found' })
    await db.update(quotations).set({ costing_overrides_json: null, updated_at: new Date().toISOString() }).where(eq(quotations.id, id))
    return res.json({ success: true })
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Internal server error' })
  }
})

export { router }

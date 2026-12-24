import { Router, Request, Response } from 'express'
import path from 'path'
import rateLimit from 'express-rate-limit'
import { requireAuth, requireRole } from '../middleware/auth'
import { db, quotations, auditLog } from '../db/index'
import { eq, isNull, and } from 'drizzle-orm'
import { z } from 'zod'
import { validate } from '../middleware/validate'
import { drawingUpload, saveUploadedFile } from '../middleware/upload'
import { analyseDrawing, costOnePart, estimateAssemblyOps, queryOnQuote, regenerateQuote } from '../services/ai'
import { classifyAIError } from '../services/ai/aiRouter'
import { CONFIDENCE_GATE } from '../config'

const router = Router()

// 25 interactive AI calls per user per hour
const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 25,
  keyGenerator: (req) => (req as any).user?.id ?? req.ip ?? 'unknown',
  message: {
    success: false,
    error: 'AI call limit (10/hr) exceeded',
    error_code: 'RATE_LIMIT_EXCEEDED',
  },
  standardHeaders: true,
  legacyHeaders: false,
})

// All AI routes: requireAuth + engineer/admin + aiLimiter
router.use(requireAuth, requireRole(['engineer', 'admin', 'developer']), aiLimiter)

// ─── Schemas ─────────────────────────────────────────────────────────────────

const estimateCostSchema = z.object({
  quotation_id: z.string().min(1),
  part: z.object({
    id: z.string(),
    part_name: z.string(),
    part_number: z.string().nullable().optional(),
    drawing_number: z.string().nullable().optional(),
    commodity_type: z.string().nullable().optional(),
    material_grade: z.string().nullable().optional(),
    dimensions_json: z.record(z.any()).nullable().optional(),
    net_weight_g: z.number().nullable().optional(),
    surface_finish:        z.string().nullable().optional(),
    tolerance_class:       z.string().nullable().optional(),
    manufacturing_process: z.string().nullable().optional(),
  }),
  production: z.object({
    supplier_country: z.string(),
    supplier_currency: z.string(),
    annual_volume: z.number(),
    lot_size: z.number(),
    lots_per_year: z.number(),
    shifts_per_day: z.number(),
    annual_production_hours: z.number(),
    procurement_type: z.enum(['purchased', 'in_house', 'sub_contracted']),
    current_cart_price: z.number().nullable().optional(),
    target_cart_price: z.number().nullable().optional(),
  }),
  drawing_analysis: z.record(z.any()).nullable().optional(),
  modified_process_steps: z.array(z.object({
    step_number: z.number(),
    process_name: z.string(),
    machine_model: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
  })).nullable().optional(),
  exchange_rate: z.number(),
  exchange_rate_source: z.string(),
  force_regenerate: z.boolean().optional().default(false),
})

const estimateAssemblySchema = z.object({
  assembly_quotation_id: z.string().min(1),
  components: z.array(z.object({
    name: z.string(),
    commodity_type: z.string().nullable().optional(),
    qty: z.number(),
  })),
  joining_notes: z.string().nullable().optional(),
})

const querySchema = z.object({
  quotation_id: z.string().min(1),
  question: z.string().min(1).max(500),
})

const regenerateSchema = z.object({
  quotation_id: z.string().min(1),
  instructions: z.string().min(1).max(6000),
})

// ─── Routes ───────────────────────────────────────────────────────────────────

// POST /ai/analyse-drawing — accepts multipart/form-data with field 'file'
router.post('/analyse-drawing', drawingUpload, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id ?? 'system'
    const file   = req.file

    if (!file) {
      return res.status(400).json({ success: false, error: 'No file uploaded', error_code: 'FILE_MISSING' })
    }

    // Try to persist the file; if blob storage is not configured fall back to
    // passing the in-memory buffer directly to analyseDrawing (no disk I/O needed).
    let drawingPath: string | null = null
    try {
      drawingPath = await saveUploadedFile(file, 'drawings')
    } catch (uploadErr) {
      console.warn('File storage unavailable — analysing from buffer:', (uploadErr as Error).message)
    }

    const ext    = path.extname(file.originalname).replace('.', '').toLowerCase()
    const source = drawingPath ?? file.buffer   // Buffer when blob not configured

    const result = await analyseDrawing(source, ext, file.originalname, userId)
    return res.json({ success: true, data: { ...result, drawing_path: drawingPath ?? '' } })
  } catch (err) {
    console.error('Analyse drawing error:', err)
    const { httpStatus, message, code } = classifyAIError(err)
    return res.status(httpStatus).json({ success: false, error: message, error_code: code })
  }
})

// POST /ai/estimate-cost
router.post('/estimate-cost', validate(estimateCostSchema), async (req: Request, res: Response) => {
  try {
    const body = req.body
    const userId = (req as any).user!.id

    // Verify quotation exists and is not soft-deleted
    const [quote] = await db.select().from(quotations).where(and(
      eq(quotations.id, body.quotation_id),
      isNull(quotations.deleted_at),
    ))

    if (!quote) {
      return res.status(404).json({
        success: false,
        error: 'Quotation not found',
        error_code: 'QUOTE_NOT_FOUND',
      })
    }

    const result = await costOnePart({
      quotation_id: body.quotation_id,
      part: body.part,
      production: body.production,
      drawing_analysis: body.drawing_analysis ?? null,
      modified_process_steps: body.modified_process_steps ?? null,
      exchange_rate: body.exchange_rate,
      exchange_rate_source: body.exchange_rate_source,
      force_regenerate: body.force_regenerate ?? false,
      user_id: userId,
    })

    // Confidence gate: below threshold → return questions only, no cost data
    if (result.confidence_score < CONFIDENCE_GATE) {
      return res.json({
        success: true,
        data: {
          confidence_score: result.confidence_score,
          clarification_questions: result.clarification_questions ?? [],
        },
        warning: 'CONFIDENCE_TOO_LOW',
      })
    }

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: userId,
      action: 'UPDATE',
      entity_type: 'quotations',
      entity_id: body.quotation_id,
      details: JSON.stringify({ action: 'estimate_cost', confidence_score: result.confidence_score }),
      created_at: new Date().toISOString(),
    })

    return res.json({ success: true, data: result })
  } catch (err) {
    console.error('Estimate cost error:', err)
    const { httpStatus, message, code } = classifyAIError(err)
    if (httpStatus === 429) {
      const match = String(err).match(/retry after (\d+)s/)
      if (match) res.set('retry-after', match[1])
    }
    return res.status(httpStatus).json({ success: false, error: message, error_code: code })
  }
})

// POST /ai/estimate-assembly
router.post('/estimate-assembly', validate(estimateAssemblySchema), async (req: Request, res: Response) => {
  try {
    const body = req.body
    const userId = (req as any).user!.id

    // Verify assembly quotation exists
    const [quote] = await db.select().from(quotations).where(and(
      eq(quotations.id, body.assembly_quotation_id),
      isNull(quotations.deleted_at),
    ))

    if (!quote) {
      return res.status(404).json({
        success: false,
        error: 'Assembly quotation not found',
        error_code: 'QUOTE_NOT_FOUND',
      })
    }

    const result = await estimateAssemblyOps({
      assembly_quotation_id: body.assembly_quotation_id,
      components: body.components,
      joining_notes: body.joining_notes ?? null,
      user_id: userId,
    })

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: userId,
      action: 'UPDATE',
      entity_type: 'quotations',
      entity_id: body.assembly_quotation_id,
      details: JSON.stringify({ action: 'estimate_assembly_ops' }),
      created_at: new Date().toISOString(),
    })

    return res.json({ success: true, data: result })
  } catch (err) {
    console.error('Estimate assembly error:', err)
    const { httpStatus, message, code } = classifyAIError(err)
    return res.status(httpStatus).json({ success: false, error: message, error_code: code })
  }
})

// POST /ai/query
router.post('/query', validate(querySchema), async (req: Request, res: Response) => {
  try {
    const { quotation_id, question } = req.body

    // Quote must not be soft-deleted
    const [quote] = await db.select().from(quotations).where(and(
      eq(quotations.id, quotation_id),
      isNull(quotations.deleted_at),
    ))

    if (!quote) {
      return res.status(404).json({
        success: false,
        error: 'Quotation not found or has been deleted',
        error_code: 'QUOTE_NOT_FOUND',
      })
    }

    const queryUserId = (req as any).user?.id ?? 'system'
    const result = await queryOnQuote(quotation_id, question, queryUserId)
    return res.json({ success: true, data: { answer: result.answer } })
  } catch (err) {
    console.error('AI query error:', err)
    const { httpStatus, message, code } = classifyAIError(err)
    return res.status(httpStatus).json({ success: false, error: message, error_code: code })
  }
})

// POST /ai/extract-geometry — parse STEP/IGES file for bounding box (no Anthropic call)
router.post('/extract-geometry', drawingUpload, async (req: Request, res: Response) => {
  try {
    const file = req.file
    if (!file) {
      return res.status(400).json({ success: false, error: 'No file uploaded', error_code: 'FILE_MISSING' })
    }

    const ext = path.extname(file.originalname).replace('.', '').toLowerCase()
    if (!['step', 'stp', 'iges', 'igs'].includes(ext)) {
      return res.status(400).json({ success: false, error: 'Only STEP/IGES files supported', error_code: 'UNSUPPORTED_EXT' })
    }

    const text = file.buffer.toString('utf8')

    // Extract CARTESIAN_POINT coordinates from STEP syntax: (#n, 'name', (x, y, z))
    const coords: [number, number, number][] = []
    const stepRe = /CARTESIAN_POINT\s*\(\s*'[^']*'\s*,\s*\(\s*([-\d.eE+]+)\s*,\s*([-\d.eE+]+)\s*,\s*([-\d.eE+]+)\s*\)\s*\)/gi
    let m: RegExpExecArray | null
    while ((m = stepRe.exec(text)) !== null) {
      const x = parseFloat(m[1]), y = parseFloat(m[2]), z = parseFloat(m[3])
      if (isFinite(x) && isFinite(y) && isFinite(z)) coords.push([x, y, z])
    }

    // Also try IGES free-form vertex lines (type 116 point entity)
    if (coords.length === 0) {
      const igesRe = /116\s*,\s*([-\d.eE+]+)\s*,\s*([-\d.eE+]+)\s*,\s*([-\d.eE+]+)/g
      while ((m = igesRe.exec(text)) !== null) {
        const x = parseFloat(m[1]), y = parseFloat(m[2]), z = parseFloat(m[3])
        if (isFinite(x) && isFinite(y) && isFinite(z)) coords.push([x, y, z])
      }
    }

    if (coords.length < 2) {
      return res.json({
        success: true,
        data: { length_mm: null, width_mm: null, height_mm: null, vertex_count: 0, source: 'parse_fallback' },
      })
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity
    for (const [x, y, z] of coords) {
      if (x < minX) minX = x; if (x > maxX) maxX = x
      if (y < minY) minY = y; if (y > maxY) maxY = y
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z
    }

    return res.json({
      success: true,
      data: {
        length_mm: parseFloat((maxX - minX).toFixed(3)),
        width_mm:  parseFloat((maxY - minY).toFixed(3)),
        height_mm: parseFloat((maxZ - minZ).toFixed(3)),
        vertex_count: coords.length,
        source: 'step_parse',
      },
    })
  } catch (err) {
    console.error('Extract geometry error:', err)
    return res.status(500).json({ success: false, error: (err as Error).message, error_code: 'INTERNAL_ERROR' })
  }
})

// POST /ai/regenerate
router.post('/regenerate', validate(regenerateSchema), async (req: Request, res: Response) => {
  try {
    const { quotation_id, instructions } = req.body
    const userId = (req as any).user!.id

    // Quote must not be soft-deleted
    const [quote] = await db.select().from(quotations).where(and(
      eq(quotations.id, quotation_id),
      isNull(quotations.deleted_at),
    ))

    if (!quote) {
      return res.status(404).json({
        success: false,
        error: 'Quotation not found',
        error_code: 'QUOTE_NOT_FOUND',
      })
    }

    const result = await regenerateQuote(quotation_id, instructions, userId)

    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      user_id: userId,
      action: 'UPDATE',
      entity_type: 'quotations',
      entity_id: quotation_id,
      details: JSON.stringify({ action: 'regenerate', instructions }),
      created_at: new Date().toISOString(),
    })

    return res.json({ success: true, data: result })
  } catch (err) {
    console.error('Regenerate quote error:', err)
    const { httpStatus, message, code } = classifyAIError(err)
    return res.status(httpStatus).json({ success: false, error: message, error_code: code })
  }
})

export { router }

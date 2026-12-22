import { Router, Request, Response } from 'express'
import { requireAuth, requireRole } from '../middleware/auth'
import { requirePlan } from '../middleware/plan'
import {
  db,
  quotations,
  costLines,
  auditLog,
  suppliers,
  supplierConversations,
  supplierCustomers,
  supplierQuotes,
  supplierQuoteLines,
  negotiationReports,
} from '../db/index'
import { eq, and, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { validate } from '../middleware/validate'
import { searchKB } from '../services/kb'
import { parseAIJSON } from '../lib/parseAIJSON'
import { completeWithRouter } from '../services/ai/aiRouter'
import { compareQuoteToSupplier } from '../services/comparison'
import { geocodeSupplier } from '../services/geocoding'

const router = Router()

// All routes require authentication + pro plan
router.use(requireAuth, requirePlan('pro'))

// ─── Roles ────────────────────────────────────────────────────────────────────

const WRITE_ROLES   = ['engineer', 'admin', 'cost_analyst', 'ceo', 'developer', 'owner']
const ADMIN_ROLES   = ['admin', 'developer']

// ─── Schemas ──────────────────────────────────────────────────────────────────

const createSupplierSchema = z.object({
  name:          z.string().min(1),
  country_code:  z.string().min(1).max(3),
  city:          z.string().optional(),
  contact_name:  z.string().optional(),
  contact_email: z.string().email().optional(),
  contact_phone:      z.string().optional(),
  contact_department: z.string().optional(),
  contact_title:      z.string().optional(),
  website:            z.string().optional(),
  full_address:       z.string().optional(),
  founded_year:       z.number().int().min(1800).max(2100).optional(),
  company_size:       z.enum(['1-10','11-50','51-200','201-1000','1000+']).optional(),
  annual_revenue_usd: z.number().optional(),
  licenses:           z.array(z.string()).optional(),
  capabilities:  z.array(z.string()).optional(),
  tier_rating:   z.number().int().min(1).max(5).optional(),
  notes:         z.string().optional(),
})

const updateSupplierSchema = createSupplierSchema.partial()

const lineSchema = z.object({
  category:    z.enum(['material', 'manufacturing', 'special_direct', 'overheads']),
  label:       z.string().min(1),
  value_eur:   z.number(),
  source_tier: z.number().int().min(1).max(5).default(5),
  notes:       z.string().optional(),
})

const createQuoteSchema = z.object({
  quotation_id:         z.string().min(1),
  supplier_id:          z.string().min(1),
  status:               z.enum(['draft', 'received', 'compared', 'negotiating', 'accepted', 'rejected']).optional(),
  received_date:        z.string().optional(),
  valid_until_date:     z.string().optional(),
  total_price_eur:      z.number().optional(),
  currency:             z.string().optional(),
  exchange_rate_to_eur: z.number().optional(),
  extraction_method:    z.enum(['manual', 'ai_extracted']).optional(),
  raw_text:             z.string().optional(),
  notes:                z.string().optional(),
  // Pre-extracted lines — inserted atomically with the quote header
  lines:                z.array(lineSchema).optional(),
})

const updateQuoteSchema = createQuoteSchema.omit({ quotation_id: true, supplier_id: true }).partial()

const suggestSchema = z.object({
  commodity_type: z.string().min(1),
  description:    z.string().optional(),
  countries:      z.array(z.string()).optional(),
  country:        z.string().optional(), // legacy single-country field
})

const extractQuoteSchema = z.object({
  raw_text:          z.string().min(1),
  commodity_type:    z.string().optional(),
  supplier_quote_id: z.string().optional(), // when provided, saves extracted lines to DB
})

const compareSchema = z.object({
  quotation_id:      z.string().min(1),
  supplier_quote_id: z.string().min(1),
})

const negotiateSchema = z.object({
  quotation_id:      z.string().min(1),
  supplier_quote_id: z.string().min(1),
})

const composeEmailSchema = z.object({
  purpose:       z.enum(['initial_inquiry', 'quote_request', 'negotiate', 'follow_up', 'feedback']),
  context_notes: z.string().max(500).optional(),
  quotation_id:  z.string().optional(),
})

// ─── GET /api/suppliers ───────────────────────────────────────────────────────

router.get('/', async (req: Request, res: Response) => {
  try {
    const { country_code, min_tier } = req.query
    let rows = await db.select().from(suppliers).where(eq(suppliers.is_active, true))

    if (country_code && typeof country_code === 'string') {
      rows = rows.filter(r => r.country_code === country_code)
    }
    if (min_tier && !isNaN(Number(min_tier))) {
      const tier = Number(min_tier)
      rows = rows.filter(r => (r.tier_rating ?? 0) >= tier)
    }

    return res.json({ success: true, data: rows })
  } catch (err) {
    console.error('List suppliers error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── POST /api/suppliers ──────────────────────────────────────────────────────

router.post('/', requireRole(WRITE_ROLES), validate(createSupplierSchema), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const body = req.body as z.infer<typeof createSupplierSchema>

    // Geocode in background — don't block the response
    const geoPromise = geocodeSupplier(body.city, body.country_code)

    const [row] = await db
      .insert(suppliers)
      .values({
        name:          body.name,
        country_code:  body.country_code,
        city:          body.city,
        contact_name:       body.contact_name,
        contact_email:      body.contact_email,
        contact_phone:      body.contact_phone,
        contact_department: body.contact_department,
        contact_title:      body.contact_title,
        website:            body.website,
        full_address:       body.full_address,
        founded_year:       body.founded_year,
        company_size:       body.company_size,
        annual_revenue_usd: body.annual_revenue_usd,
        licenses:           body.licenses ? JSON.stringify(body.licenses) : undefined,
        capabilities:  body.capabilities ? JSON.stringify(body.capabilities) : undefined,
        tier_rating:   body.tier_rating,
        origin:        'manual',
        source_tier:   3,
        is_active:     true,
        notes:         body.notes,
        created_by:    userId,
      })
      .returning()

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'supplier_created',
      entity_type: 'supplier',
      entity_id:   row.id,
      details:     JSON.stringify({ name: row.name }),
    })

    // Patch lat/lng once geocoding resolves
    geoPromise.then(async (geo) => {
      if (!geo) return
      await db.update(suppliers).set({
        lat: geo.lat, lng: geo.lng,
        geocoded_at: new Date().toISOString(),
      }).where(eq(suppliers.id, row.id))
    }).catch(() => { /* non-fatal */ })

    return res.status(201).json({ success: true, data: row })
  } catch (err) {
    console.error('Create supplier error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── PATCH /api/suppliers/:id ─────────────────────────────────────────────────

router.patch('/:id', requireRole(WRITE_ROLES), validate(updateSupplierSchema), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const { id } = req.params
    const body = req.body as z.infer<typeof updateSupplierSchema>

    const existing = await db
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.id, id), eq(suppliers.is_active, true)))

    if (!existing.length) {
      return res.status(404).json({ success: false, error: 'Supplier not found' })
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    }
    if (body.name          !== undefined) updatePayload.name          = body.name
    if (body.country_code  !== undefined) updatePayload.country_code  = body.country_code
    if (body.city          !== undefined) updatePayload.city          = body.city
    if (body.contact_name  !== undefined) updatePayload.contact_name  = body.contact_name
    if (body.contact_email !== undefined) updatePayload.contact_email = body.contact_email
    if (body.contact_phone      !== undefined) updatePayload.contact_phone      = body.contact_phone
    if (body.contact_department !== undefined) updatePayload.contact_department = body.contact_department
    if (body.contact_title      !== undefined) updatePayload.contact_title      = body.contact_title
    if (body.website            !== undefined) updatePayload.website            = body.website
    if (body.full_address       !== undefined) updatePayload.full_address       = body.full_address
    if (body.founded_year       !== undefined) updatePayload.founded_year       = body.founded_year
    if (body.company_size       !== undefined) updatePayload.company_size       = body.company_size
    if (body.annual_revenue_usd !== undefined) updatePayload.annual_revenue_usd = body.annual_revenue_usd
    if (body.licenses           !== undefined) updatePayload.licenses           = JSON.stringify(body.licenses)
    if (body.capabilities  !== undefined) updatePayload.capabilities  = JSON.stringify(body.capabilities)
    if (body.tier_rating   !== undefined) updatePayload.tier_rating   = body.tier_rating
    if (body.notes         !== undefined) updatePayload.notes         = body.notes

    const [row] = await db
      .update(suppliers)
      .set(updatePayload as any)
      .where(eq(suppliers.id, id))
      .returning()

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'supplier_updated',
      entity_type: 'supplier',
      entity_id:   id,
      details:     JSON.stringify(body),
    })

    // Re-geocode if city or country changed
    if (body.city !== undefined || body.country_code !== undefined) {
      const cityVal   = body.city          ?? existing[0].city
      const countryVal = body.country_code ?? existing[0].country_code
      geocodeSupplier(cityVal, countryVal).then(async (geo) => {
        if (!geo) return
        await db.update(suppliers).set({
          lat: geo.lat, lng: geo.lng,
          geocoded_at: new Date().toISOString(),
        }).where(eq(suppliers.id, id))
      }).catch(() => { /* non-fatal */ })
    }

    return res.json({ success: true, data: row })
  } catch (err) {
    console.error('Update supplier error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── DELETE /api/suppliers/:id — soft delete (admin only) ────────────────────

router.delete('/:id', requireRole(ADMIN_ROLES), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const { id } = req.params

    const existing = await db
      .select()
      .from(suppliers)
      .where(eq(suppliers.id, id))

    if (!existing.length) {
      return res.status(404).json({ success: false, error: 'Supplier not found' })
    }

    await db
      .update(suppliers)
      .set({ is_active: false, updated_at: new Date().toISOString() })
      .where(eq(suppliers.id, id))

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'supplier_deactivated',
      entity_type: 'supplier',
      entity_id:   id,
      details:     JSON.stringify({ soft_deleted: true }),
    })

    return res.json({ success: true, data: { id } })
  } catch (err) {
    console.error('Delete supplier error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── GET /api/suppliers/for-quote/:quoteId ────────────────────────────────────

router.get('/for-quote/:quoteId', async (req: Request, res: Response) => {
  try {
    const { quoteId } = req.params

    const rows = await db
      .select()
      .from(supplierQuotes)
      .where(and(eq(supplierQuotes.quotation_id, quoteId), eq(supplierQuotes.is_active, true)))

    return res.json({ success: true, data: rows })
  } catch (err) {
    console.error('List supplier quotes error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── POST /api/suppliers/quote ────────────────────────────────────────────────

router.post('/quote', requireRole(WRITE_ROLES), validate(createQuoteSchema), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const body = req.body as z.infer<typeof createQuoteSchema>

    // Verify quotation exists and is not soft-deleted
    const [quote] = await db
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, body.quotation_id), isNull(quotations.deleted_at)))
    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found' })
    }

    // Verify supplier exists and is active
    const [supplier] = await db
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.id, body.supplier_id), eq(suppliers.is_active, true)))

    if (!supplier) {
      return res.status(404).json({ success: false, error: 'Supplier not found' })
    }

    const [row] = await db
      .insert(supplierQuotes)
      .values({
        quotation_id:         body.quotation_id,
        supplier_id:          body.supplier_id,
        status:               body.status ?? 'draft',
        received_date:        body.received_date,
        valid_until_date:     body.valid_until_date,
        total_price_eur:      body.total_price_eur,
        currency:             body.currency,
        exchange_rate_to_eur: body.exchange_rate_to_eur,
        extraction_method:    body.extraction_method ?? 'manual',
        raw_text:             body.raw_text,
        notes:                body.notes,
        is_active:            true,
        created_by:           userId,
      })
      .returning()

    // Insert any pre-extracted lines atomically with the quote
    if (body.lines && body.lines.length > 0) {
      for (const line of body.lines) {
        await db.insert(supplierQuoteLines).values({
          supplier_quote_id: row.id,
          category:          line.category as any,
          label:             line.label,
          value_eur:         line.value_eur,
          source_tier:       line.source_tier ?? 5,
          notes:             line.notes,
        })
      }
    }

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'supplier_quote_created',
      entity_type: 'supplier_quote',
      entity_id:   row.id,
      details:     JSON.stringify({ quotation_id: body.quotation_id, supplier_id: body.supplier_id, lines_count: body.lines?.length ?? 0 }),
    })

    return res.status(201).json({ success: true, data: row })
  } catch (err) {
    console.error('Create supplier quote error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── PATCH /api/suppliers/quote/:id ──────────────────────────────────────────

router.patch('/quote/:id', requireRole(WRITE_ROLES), validate(updateQuoteSchema), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const { id } = req.params
    const body = req.body as z.infer<typeof updateQuoteSchema>

    const existing = await db
      .select()
      .from(supplierQuotes)
      .where(and(eq(supplierQuotes.id, id), eq(supplierQuotes.is_active, true)))

    if (!existing.length) {
      return res.status(404).json({ success: false, error: 'Supplier quote not found' })
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    }
    const fields: (keyof typeof body)[] = [
      'status', 'received_date', 'valid_until_date', 'total_price_eur',
      'currency', 'exchange_rate_to_eur', 'extraction_method', 'raw_text', 'notes',
    ]
    for (const f of fields) {
      if (body[f] !== undefined) updatePayload[f] = body[f]
    }

    const [row] = await db
      .update(supplierQuotes)
      .set(updatePayload as any)
      .where(eq(supplierQuotes.id, id))
      .returning()

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'supplier_quote_updated',
      entity_type: 'supplier_quote',
      entity_id:   id,
      details:     JSON.stringify(body),
    })

    return res.json({ success: true, data: row })
  } catch (err) {
    console.error('Update supplier quote error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── DELETE /api/suppliers/quote/:id — soft delete ───────────────────────────

router.delete('/quote/:id', requireRole(WRITE_ROLES), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const { id } = req.params

    const existing = await db
      .select()
      .from(supplierQuotes)
      .where(eq(supplierQuotes.id, id))

    if (!existing.length) {
      return res.status(404).json({ success: false, error: 'Supplier quote not found' })
    }

    await db
      .update(supplierQuotes)
      .set({ is_active: false, updated_at: new Date().toISOString() })
      .where(eq(supplierQuotes.id, id))

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'supplier_quote_deactivated',
      entity_type: 'supplier_quote',
      entity_id:   id,
      details:     JSON.stringify({ soft_deleted: true }),
    })

    return res.json({ success: true, data: { id } })
  } catch (err) {
    console.error('Delete supplier quote error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── POST /api/suppliers/suggest — AI suggest suppliers (KB-first) ────────────

router.post('/suggest', requireRole(WRITE_ROLES), requirePlan('pro'), validate(suggestSchema), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const { commodity_type, description, countries, country } = req.body as z.infer<typeof suggestSchema>

    // Resolve target countries: prefer the array field sent by the UI, fall back to legacy string
    const targetCountries = (countries && countries.length > 0)
      ? countries
      : (country ? [country] : [])

    // KB-FIRST: search before Anthropic
    const kbResults = await searchKB(
      `supplier ${commodity_type} ${targetCountries.join(' ')}`,
      commodity_type,
      5,
    )
    const kbContext = kbResults.map((r) => r.content).join('\n\n')

    const prompt = `You are a manufacturing supplier discovery expert.

Knowledge base context:
${kbContext}

Task: Suggest 3–5 feasible suppliers for the following requirements:
- Commodity type: ${commodity_type}
${description ? `- Part description: ${description}` : ''}
${targetCountries.length > 0 ? `- Target countries (ISO codes): ${targetCountries.join(', ')}` : ''}

Output ONLY valid JSON. No markdown fences. No preamble. No trailing text.

{
  "suppliers": [
    {
      "name": "string",
      "country_code": "ISO 2-letter code",
      "city": "string or null",
      "tier_rating": integer 1-5,
      "capabilities": ["commodity type strings"],
      "reasoning": "brief explanation of why this supplier is a good fit"
    }
  ]
}`

    const raw = await completeWithRouter({
      task:    'supplier_suggest',
      request: {
        systemPrompt: 'You are a manufacturing supplier discovery expert. Output ONLY valid JSON. No markdown fences. No preamble.',
        userPrompt:   prompt,
      },
      userId,
    })

    const parsed = parseAIJSON<{ suppliers: Array<{
      name: string
      country_code: string
      city?: string
      tier_rating?: number
      capabilities?: string[]
      reasoning?: string
    }> }>(raw)

    if (!Array.isArray(parsed.suppliers)) {
      return res.status(500).json({ success: false, error: 'AI_INVALID_RESPONSE: missing suppliers array' })
    }

    // Save each suggested supplier with origin='ai_suggested', source_tier=5
    const saved = []
    for (const s of parsed.suppliers) {
      const [row] = await db
        .insert(suppliers)
        .values({
          name:         s.name,
          country_code: s.country_code ?? 'XX',
          city:         s.city,
          capabilities: s.capabilities ? JSON.stringify(s.capabilities) : undefined,
          tier_rating:  s.tier_rating,
          notes:        s.reasoning ?? null,
          origin:       'ai_suggested',
          source_tier:  5,
          is_active:    true,
          created_by:   userId,
        })
        .returning()

      saved.push({ ...row, reasoning: s.reasoning })
    }

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'supplier_suggest',
      entity_type: 'supplier',
      entity_id:   null,
      details:     JSON.stringify({ commodity_type, description, countries: targetCountries, count: saved.length }),
    })

    return res.json({ success: true, data: saved })
  } catch (err) {
    console.error('Suggest suppliers error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── POST /api/suppliers/extract-quote — AI extract quote lines (KB-first) ────
// Returns extracted lines WITHOUT saving so the user can review before saving.
// Lines are sent alongside the quote when POST /suppliers/quote is called.

router.post('/extract-quote', requireRole(WRITE_ROLES), validate(extractQuoteSchema), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const { raw_text, commodity_type, supplier_quote_id } = req.body as z.infer<typeof extractQuoteSchema>

    const ctxType = commodity_type ?? 'manufacturing'

    // KB-FIRST
    const kbResults = await searchKB(`cost breakdown ${ctxType}`, ctxType, 5)
    const kbContext = kbResults.map((r) => r.content).join('\n\n')

    const prompt = `You are a cost engineering expert specialised in parsing supplier quotes.

Knowledge base context:
${kbContext}

Raw supplier quote text:
"""
${raw_text}
"""

Extract all cost line items from the quote above. Assign each to one of these categories:
- material
- manufacturing
- special_direct
- overheads

IMPORTANT RULES:
- Every line MUST have a source_tier (integer 1–5). Assign 5 for AI-extracted data.
- Do NOT omit source_tier from any line.

Output ONLY valid JSON. No markdown fences. No preamble. No trailing text.

{
  "lines": [
    {
      "category": "material|manufacturing|special_direct|overheads",
      "label": "string describing this line",
      "value_eur": number,
      "source_tier": 5,
      "notes": "string or null"
    }
  ]
}`

    const raw2 = await completeWithRouter({
      task:    'supplier_extraction',
      request: {
        systemPrompt: 'You are a cost engineering expert. Output ONLY valid JSON. No markdown fences. No preamble.',
        userPrompt:   prompt,
      },
      userId,
    })

    const parsed = parseAIJSON<{ lines: Array<{
      category: string
      label: string
      value_eur: number
      source_tier: number
      notes?: string
    }> }>(raw2)

    if (!Array.isArray(parsed.lines)) {
      return res.status(500).json({ success: false, error: 'AI_INVALID_RESPONSE: missing lines array' })
    }

    // Coerce missing source_tier to 5 (AI-extracted) rather than rejecting
    const lines = parsed.lines.map(l => ({
      ...l,
      source_tier: (typeof l.source_tier === 'number' && l.source_tier >= 1 && l.source_tier <= 5)
        ? l.source_tier : 5,
      // Normalise category to nearest valid bucket
      category: (['material', 'manufacturing', 'special_direct', 'overheads'].includes(l.category))
        ? l.category : 'manufacturing',
    }))

    // If a supplier_quote_id is provided, persist the extracted lines to DB so
    // the compare endpoint can find them without a separate save step.
    if (supplier_quote_id) {
      await db.insert(auditLog).values({
        user_id:     req.user!.id,
        action:      'supplier_quote_lines_replace',
        entity_type: 'supplier_quote',
        entity_id:   supplier_quote_id,
        details:     JSON.stringify({ line_count: lines.length }),
        created_at:  new Date().toISOString(),
      })
      await db.delete(supplierQuoteLines).where(eq(supplierQuoteLines.supplier_quote_id, supplier_quote_id))
      if (lines.length > 0) {
        await db.insert(supplierQuoteLines).values(
          lines.map(l => ({
            supplier_quote_id,
            category:    l.category as 'material' | 'manufacturing' | 'special_direct' | 'overheads',
            label:       l.label,
            value_eur:   l.value_eur,
            source_tier: l.source_tier,
            notes:       l.notes ?? null,
          }))
        )
      }
    }

    return res.json({ success: true, data: lines })
  } catch (err) {
    console.error('Extract supplier quote error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── POST /api/suppliers/compare — DETERMINISTIC comparison (no AI) ───────────

router.post('/compare', requireRole(WRITE_ROLES), validate(compareSchema), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const { quotation_id, supplier_quote_id } = req.body as z.infer<typeof compareSchema>

    // Verify quotation
    const [quote] = await db
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, quotation_id), isNull(quotations.deleted_at)))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found' })
    }

    // Verify supplier quote
    const [sq] = await db
      .select()
      .from(supplierQuotes)
      .where(and(eq(supplierQuotes.id, supplier_quote_id), eq(supplierQuotes.is_active, true)))

    if (!sq) {
      return res.status(404).json({ success: false, error: 'Supplier quote not found' })
    }

    // Load our cost_lines for this quotation
    const ourLines = await db
      .select()
      .from(costLines)
      .where(eq(costLines.quotation_id, quotation_id))

    if (!ourLines.length) {
      return res.status(422).json({ success: false, error: 'No cost lines found for this quotation' })
    }

    // Load supplier quote lines
    const sqLines = await db
      .select()
      .from(supplierQuoteLines)
      .where(eq(supplierQuoteLines.supplier_quote_id, supplier_quote_id))

    if (!sqLines.length) {
      return res.status(422).json({ success: false, error: 'No supplier quote lines found — run extract-quote first' })
    }

    // Map to comparison types
    const ourMapped = ourLines.map((l) => ({
      category: l.category,
      label:    l.sub_item,
      cost_eur: l.cost_eur ?? 0,
    }))

    const supplierMapped = sqLines.map((l) => ({
      category:  l.category,
      label:     l.label,
      value_eur: l.value_eur,
    }))

    // DETERMINISTIC comparison — no AI
    const result = compareQuoteToSupplier(ourMapped, supplierMapped)

    // Upsert negotiation_report for this quotation/supplier_quote pair
    const existing = await db
      .select()
      .from(negotiationReports)
      .where(
        and(
          eq(negotiationReports.quotation_id, quotation_id),
          eq(negotiationReports.supplier_quote_id, supplier_quote_id),
          eq(negotiationReports.is_active, true),
        ),
      )

    let reportId: string

    if (existing.length > 0) {
      reportId = existing[0].id
      await db
        .update(negotiationReports)
        .set({
          comparison_json: JSON.stringify(result),
          total_gap_eur:   result.total_gap_eur,
          updated_at:      new Date().toISOString(),
        })
        .where(eq(negotiationReports.id, reportId))
    } else {
      const [newReport] = await db
        .insert(negotiationReports)
        .values({
          quotation_id:      quotation_id,
          supplier_quote_id: supplier_quote_id,
          comparison_json:   JSON.stringify(result),
          total_gap_eur:     result.total_gap_eur,
          status:            'draft',
          is_active:         true,
          created_by:        userId,
        })
        .returning()
      reportId = newReport.id
    }

    // Update supplier_quote status to 'compared'
    await db
      .update(supplierQuotes)
      .set({ status: 'compared', updated_at: new Date().toISOString() })
      .where(eq(supplierQuotes.id, supplier_quote_id))

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'supplier_quote_compared',
      entity_type: 'negotiation_report',
      entity_id:   reportId,
      details:     JSON.stringify({ quotation_id, supplier_quote_id, total_gap_eur: result.total_gap_eur }),
    })

    return res.json({ success: true, data: { report_id: reportId, comparison: result } })
  } catch (err) {
    console.error('Compare supplier error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── POST /api/suppliers/negotiate — AI negotiation talking points (KB-first) ─

router.post('/negotiate', requireRole(WRITE_ROLES), requirePlan('pro'), validate(negotiateSchema), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id
    const { quotation_id, supplier_quote_id } = req.body as z.infer<typeof negotiateSchema>

    // Verify quotation
    const [quote] = await db
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, quotation_id), isNull(quotations.deleted_at)))

    if (!quote) {
      return res.status(404).json({ success: false, error: 'Quotation not found' })
    }

    // Load negotiation report (must exist — run /compare first)
    const [report] = await db
      .select()
      .from(negotiationReports)
      .where(
        and(
          eq(negotiationReports.quotation_id, quotation_id),
          eq(negotiationReports.supplier_quote_id, supplier_quote_id),
          eq(negotiationReports.is_active, true),
        ),
      )

    if (!report) {
      return res.status(422).json({
        success: false,
        error: 'No comparison found — run /compare before /negotiate',
      })
    }

    if (!report.comparison_json) {
      return res.status(422).json({ success: false, error: 'Comparison result is empty' })
    }

    const comparison = JSON.parse(report.comparison_json)
    const ourShouldCost = quote.overall_cost_eur ?? 0

    // Load our cost lines for context
    const ourLines = await db
      .select()
      .from(costLines)
      .where(eq(costLines.quotation_id, quotation_id))

    // KB-FIRST
    const commodityContext = ourLines.length > 0
      ? `Cost engineering for quotation on ${quotation_id}`
      : 'manufacturing cost negotiation'

    const kbResults = await searchKB(
      `negotiation talking points ${commodityContext}`,
      commodityContext,
      5,
    )
    const kbContext = kbResults.map((r) => r.content).join('\n\n')

    const prompt = `You are a cost engineering negotiation expert for Pepperl+Fuchs (P+F).

Knowledge base context:
${kbContext}

Should-cost summary (our internal estimate):
${JSON.stringify(comparison.our_lines, null, 2)}

Supplier quote summary:
${JSON.stringify(comparison.supplier_lines, null, 2)}

Category comparison:
${JSON.stringify(comparison.by_category, null, 2)}

Our total should-cost: €${ourShouldCost.toFixed(2)}
Supplier total: €${comparison.supplier_total.toFixed(2)}
Gap (our - supplier): €${comparison.total_gap_eur.toFixed(2)}

Generate negotiation talking points and a recommended target price.

IMPORTANT: recommended_target_eur must be >= ${ourShouldCost.toFixed(2)} (never below our should-cost).

Output ONLY valid JSON. No markdown fences. No preamble. No trailing text.

{
  "talking_points": ["string", "string", ...],
  "recommended_target_eur": number
}`

    const raw = await completeWithRouter({
      task:    'negotiation',
      request: {
        systemPrompt: 'You are a cost engineering negotiation expert. Output ONLY valid JSON. No markdown fences. No preamble.',
        userPrompt:   prompt,
      },
      userId,
      quoteId: quotation_id,
    })

    const parsed = parseAIJSON<{
      talking_points: string[]
      recommended_target_eur: number
    }>(raw)

    if (!Array.isArray(parsed.talking_points)) {
      return res.status(500).json({ success: false, error: 'AI_INVALID_RESPONSE: missing talking_points array' })
    }

    // Floor recommended_target_eur at our should-cost
    const recommendedTarget = Math.max(parsed.recommended_target_eur ?? ourShouldCost, ourShouldCost)

    await db
      .update(negotiationReports)
      .set({
        talking_points_json:    JSON.stringify(parsed.talking_points),
        recommended_target_eur: recommendedTarget,
        updated_at:             new Date().toISOString(),
      })
      .where(eq(negotiationReports.id, report.id))

    // Update supplier_quote status to 'negotiating'
    await db
      .update(supplierQuotes)
      .set({ status: 'negotiating', updated_at: new Date().toISOString() })
      .where(eq(supplierQuotes.id, supplier_quote_id))

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'negotiation_report_generated',
      entity_type: 'negotiation_report',
      entity_id:   report.id,
      details:     JSON.stringify({
        quotation_id,
        supplier_quote_id,
        recommended_target_eur: recommendedTarget,
        talking_points_count: parsed.talking_points.length,
      }),
    })

    return res.json({
      success: true,
      data: {
        report_id:              report.id,
        talking_points:         parsed.talking_points,
        recommended_target_eur: recommendedTarget,
      },
    })
  } catch (err) {
    console.error('Negotiate error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── GET /api/suppliers/negotiation/:quoteId ──────────────────────────────────

router.get('/negotiation/:quoteId', async (req: Request, res: Response) => {
  try {
    const { quoteId } = req.params

    const rows = await db
      .select()
      .from(negotiationReports)
      .where(and(eq(negotiationReports.quotation_id, quoteId), eq(negotiationReports.is_active, true)))

    return res.json({ success: true, data: rows })
  } catch (err) {
    console.error('Get negotiation error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── GET /api/suppliers/:id/quotes — all supplier quotes for this supplier ───

router.get('/:id/quotes', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const rows = await db
      .select()
      .from(supplierQuotes)
      .where(and(eq(supplierQuotes.supplier_id, id), eq(supplierQuotes.is_active, true)))

    return res.json({ success: true, data: rows })
  } catch (err) {
    console.error('List supplier quotes error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── GET /api/suppliers/:id ───────────────────────────────────────────────────

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const [row] = await db
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.id, id), eq(suppliers.is_active, true)))

    if (!row) return res.status(404).json({ success: false, error: 'Supplier not found' })
    return res.json({ success: true, data: row })
  } catch (err) {
    console.error('Get supplier error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── GET /api/suppliers/:id/customers ────────────────────────────────────────

router.get('/:id/customers', async (req: Request, res: Response) => {
  try {
    const { id } = req.params

    const rows = await db
      .select()
      .from(supplierCustomers)
      .where(eq(supplierCustomers.supplier_id, id))

    return res.json({ success: true, data: rows })
  } catch (err) {
    console.error('List supplier customers error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

const createCustomerSchema = z.object({
  customer_name:      z.string().min(1),
  business_share_pct: z.number().min(0).max(100).optional(),
  notes:              z.string().optional(),
})

// ─── POST /api/suppliers/:id/customers ───────────────────────────────────────

router.post('/:id/customers', requireRole(WRITE_ROLES), validate(createCustomerSchema), async (req: Request, res: Response) => {
  try {
    const userId  = req.user!.id
    const { id }  = req.params
    const body    = req.body as z.infer<typeof createCustomerSchema>

    const [supplier] = await db
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(and(eq(suppliers.id, id), eq(suppliers.is_active, true)))

    if (!supplier) {
      return res.status(404).json({ success: false, error: 'Supplier not found' })
    }

    const [row] = await db
      .insert(supplierCustomers)
      .values({
        supplier_id:        id,
        customer_name:      body.customer_name,
        business_share_pct: body.business_share_pct,
        notes:              body.notes,
      })
      .returning()

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'supplier_customer_created',
      entity_type: 'supplier_customer',
      entity_id:   row.id,
      details:     JSON.stringify({ supplier_id: id, customer_name: body.customer_name }),
    })

    return res.status(201).json({ success: true, data: row })
  } catch (err) {
    console.error('Create supplier customer error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── DELETE /api/suppliers/:id/customers/:customerId ─────────────────────────

router.delete('/:id/customers/:customerId', requireRole(ADMIN_ROLES), async (req: Request, res: Response) => {
  try {
    const userId       = req.user!.id
    const { id, customerId } = req.params

    await db
      .delete(supplierCustomers)
      .where(and(eq(supplierCustomers.id, customerId), eq(supplierCustomers.supplier_id, id)))

    await db.insert(auditLog).values({
      user_id:     userId,
      action:      'supplier_customer_deleted',
      entity_type: 'supplier_customer',
      entity_id:   customerId,
      details:     JSON.stringify({ supplier_id: id }),
    })

    return res.json({ success: true })
  } catch (err) {
    console.error('Delete supplier customer error:', err)
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── POST /api/suppliers/:id/compose-email ────────────────────────────────────

router.post('/:id/compose-email', requireRole(WRITE_ROLES), validate(composeEmailSchema), async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const userId = req.user!.id
    const { purpose, context_notes, quotation_id } = req.body as z.infer<typeof composeEmailSchema>

    const [supplier] = await db.select().from(suppliers).where(eq(suppliers.id, id))
    if (!supplier) return res.status(404).json({ success: false, error: 'Supplier not found' })

    // KB-first (rule 15)
    const kbCtx = await searchKB(`supplier email ${purpose}`, supplier.capabilities ?? 'manufacturing', 3)
    const kbText = kbCtx.map((k: { content: string }) => k.content).join('\n---\n')

    const PURPOSE_LABELS: Record<string, string> = {
      initial_inquiry: 'Initial business inquiry',
      quote_request:   'Request for quotation (RFQ)',
      negotiate:       'Price negotiation',
      follow_up:       'Follow-up on previous communication',
      feedback:        'Supplier feedback / performance review',
    }

    const userEmail = (req.user as any).email ?? 'our team'
    const userName  = (req.user as any).full_name ?? (req.user as any).email ?? 'ProqrIQ Team'

    const systemPrompt = `You are a professional B2B procurement email writer for Pepperl+Fuchs (P+F), a global industrial automation company. Write concise, professional emails. Output ONLY valid JSON, no markdown fences.`

    const userPrompt = `Write a professional email to a supplier.

Supplier: ${supplier.name}
Country: ${supplier.country_code}${supplier.city ? `, ${supplier.city}` : ''}
Capabilities: ${supplier.capabilities ?? 'manufacturing'}
Contact: ${supplier.contact_name ?? 'Supplier Team'}${supplier.contact_department ? ` (${supplier.contact_department})` : ''}
Purpose: ${PURPOSE_LABELS[purpose] ?? purpose}
${context_notes ? `Additional context: ${context_notes}` : ''}
${quotation_id ? `Related quotation: ${quotation_id}` : ''}
Sender: ${userName} at Pepperl+Fuchs (P+F)
${kbText ? `\nRelevant engineering context:\n${kbText}` : ''}

Return JSON: { "subject": "...", "body": "..." }
The body should be 3-5 short paragraphs, plain text (no HTML), professional and direct.
Sign off as: ${userName}\nPepperl+Fuchs\n${userEmail}`

    const raw = await completeWithRouter({
      task: 'email_compose',
      request: { systemPrompt, userPrompt, maxTokens: 800 },
      userId,
    })

    const parsed = parseAIJSON(raw) as { subject: string; body: string }
    if (!parsed.subject || !parsed.body) throw new Error('AI did not return subject/body')

    return res.json({ success: true, data: { subject: parsed.subject, body: parsed.body, supplier_email: supplier.contact_email } })
  } catch (err) {
    console.error('Compose email error:', err)
    const status = (err as { status?: number }).status === 429 ? 429 : 500
    return res.status(status).json({ success: false, error: String(err) })
  }
})

// ─── Conversation schemas ─────────────────────────────────────────────────────

const addConversationSchema = z.object({
  message: z.string().min(1).max(2000),
  sent_by: z.enum(['us', 'supplier']).default('us'),
})

// GET /api/suppliers/:id/conversations
router.get('/:id/conversations', async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const rows = await db
      .select()
      .from(supplierConversations)
      .where(eq(supplierConversations.supplier_id, id))
      .orderBy(supplierConversations.created_at)
    return res.json({ success: true, data: rows })
  } catch (err) {
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// POST /api/suppliers/:id/conversations
router.post('/:id/conversations', requireRole(WRITE_ROLES), validate(addConversationSchema), async (req: Request, res: Response) => {
  try {
    const { id } = req.params
    const userId = req.user!.id
    const { message, sent_by } = req.body as z.infer<typeof addConversationSchema>

    const [row] = await db
      .insert(supplierConversations)
      .values({ supplier_id: id, user_id: userId, sent_by, message })
      .returning()

    await db.insert(auditLog).values({
      user_id: userId, action: 'CREATE', entity_type: 'supplier_conversation',
      entity_id: row.id, details: JSON.stringify({ supplier_id: id, sent_by }),
    })

    return res.status(201).json({ success: true, data: row })
  } catch (err) {
    return res.status(500).json({ success: false, error: String(err) })
  }
})

// ─── Supplier portal ──────────────────────────────────────────────────────────

// POST /suppliers/portal/create — generate a portal link for a supplier_quote
router.post('/portal/create', requireAuth, requireRole(WRITE_ROLES), async (req: Request, res: Response) => {
  try {
    const { supplier_quote_id, ttl_days = 7 } = req.body
    if (!supplier_quote_id) return res.status(422).json({ success: false, error: 'supplier_quote_id required' })

    const [sq] = await db.select().from(supplierQuotes).where(eq(supplierQuotes.id, supplier_quote_id))
    if (!sq) return res.status(404).json({ success: false, error: 'Supplier quote not found' })

    const token = require('crypto').randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + Number(ttl_days) * 86_400_000).toISOString()

    await db.update(supplierQuotes)
      .set({ portal_token: token, portal_expires_at: expiresAt } as any)
      .where(eq(supplierQuotes.id, supplier_quote_id))

    await db.insert(auditLog).values({
      user_id:     (req as any).user.id,
      action:      'supplier_portal_created',
      entity_type: 'supplier_quote',
      entity_id:   supplier_quote_id,
    })

    const portalUrl = `${process.env.APP_URL ?? 'https://proqriq.vercel.app'}/supplier-portal/${token}`
    return res.json({ success: true, data: { portal_url: portalUrl, expires_at: expiresAt } })
  } catch (err) {
    return res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// GET /suppliers/portal/:token — public: get portal context (no auth)
router.get('/portal/:token', async (req: Request, res: Response) => {
  try {
    const { token } = req.params
    const [sq] = await db.select({
      id:           supplierQuotes.id,
      quotation_id: supplierQuotes.quotation_id,
      status:       supplierQuotes.status,
      expires_at:   (supplierQuotes as any).portal_expires_at,
      submitted_at: (supplierQuotes as any).portal_submitted_at,
      supplier_id:  supplierQuotes.supplier_id,
    }).from(supplierQuotes).where(eq((supplierQuotes as any).portal_token, token))

    if (!sq) return res.status(404).json({ success: false, error: 'Portal link not found or expired' })
    if (sq.expires_at && new Date(sq.expires_at) < new Date()) {
      return res.status(410).json({ success: false, error: 'Portal link has expired' })
    }

    // Return the quote's cost categories for the supplier to price against
    const lines = await db.select().from(costLines).where(eq(costLines.quotation_id, sq.quotation_id))
    const [quote] = await db.select().from(quotations).where(eq(quotations.id, sq.quotation_id))
    const part = quote?.part_id
      ? await db.select().from(require('../db/schema').parts).where(eq(require('../db/schema').parts.id, quote.part_id)).then((r: any[]) => r[0] ?? null)
      : null
    const [supplier] = await db.select({ name: suppliers.name, country_code: suppliers.country_code })
      .from(suppliers).where(eq(suppliers.id, sq.supplier_id))

    const categories = ['material', 'manufacturing', 'special_direct', 'overheads'] as const
    const categoryTotals = categories.map(cat => ({
      category: cat,
      our_total_eur: lines.filter(l => l.category === cat).reduce((s, l) => s + (l.value_eur ?? 0), 0),
    }))

    return res.json({
      success: true,
      data: {
        supplier_quote_id: sq.id,
        already_submitted: !!sq.submitted_at,
        expires_at: sq.expires_at,
        part_name:  part?.part_name ?? 'Part',
        part_number: part?.part_number ?? null,
        commodity_type: part?.commodity_type ?? null,
        supplier_name: supplier?.name ?? 'Your company',
        categories: categoryTotals,
      },
    })
  } catch (err) {
    return res.status(500).json({ success: false, error: (err as Error).message })
  }
})

// POST /suppliers/portal/:token/submit — public: supplier submits their prices
router.post('/portal/:token/submit', async (req: Request, res: Response) => {
  try {
    const { token } = req.params
    const { lines, notes, currency = 'EUR', exchange_rate_to_eur = 1 } = req.body

    const [sq] = await db.select().from(supplierQuotes).where(eq((supplierQuotes as any).portal_token, token))
    if (!sq) return res.status(404).json({ success: false, error: 'Portal link not found' })
    if ((sq as any).portal_expires_at && new Date((sq as any).portal_expires_at) < new Date()) {
      return res.status(410).json({ success: false, error: 'Portal link has expired' })
    }
    if ((sq as any).portal_submitted_at) {
      return res.status(409).json({ success: false, error: 'Already submitted' })
    }

    if (!Array.isArray(lines) || lines.length === 0) {
      return res.status(422).json({ success: false, error: 'lines array required' })
    }

    const totalEur = lines.reduce((s: number, l: any) => s + (Number(l.value_eur) || 0), 0)
    const now = new Date().toISOString()

    await db.update(supplierQuotes).set({
      status:        'received',
      total_price_eur: totalEur,
      currency,
      exchange_rate_to_eur,
      notes:         notes ?? null,
      portal_submitted_at: now,
      updated_at:    now,
    } as any).where(eq(supplierQuotes.id, sq.id))

    // Insert supplier quote lines
    for (const line of lines) {
      await db.insert(supplierQuoteLines).values({
        supplier_quote_id: sq.id,
        category:  line.category,
        label:     line.label ?? line.category,
        value_eur: Number(line.value_eur) || 0,
        source_tier: 4,
      })
    }

    await db.insert(auditLog).values({
      user_id:     'supplier_portal',
      action:      'supplier_portal_submitted',
      entity_type: 'supplier_quote',
      entity_id:   sq.id,
      details:     JSON.stringify({ total_eur: totalEur }),
    })

    return res.json({ success: true, data: { message: 'Quote submitted successfully', total_eur: totalEur } })
  } catch (err) {
    return res.status(500).json({ success: false, error: (err as Error).message })
  }
})

export { router }

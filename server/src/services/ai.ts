import fs from 'fs'
import path from 'path'
import { z } from 'zod'
import Anthropic from '@anthropic-ai/sdk'
import { eq, and, isNull } from 'drizzle-orm'
import {
  db,
  quotations,
  costLines,
  cycleTimeSteps,
  materialBreakdowns,
  assumptions,
  valueEngineering,
  quoteVersions,
  parts,
} from '../db/index'
import { parseAIJSON } from '../lib/parseAIJSON'
import { searchKB, getMatchingKBEntries } from './kb'
import { CONFIDENCE_GATE, MARGIN_PCT } from '../config'
import { completeWithRouter } from './ai/aiRouter'

import type {
  DrawingAnalysisResult,
  CostInput,
  CostEstimateResult,
  AICostLine,
  AICycleTimeStep,
  AIMaterialBreakdown,
  AIAssumption,
  AIValueEngineering,
} from '../../../shared/types/ai'
import type { SourceTier, CommodityType, ProcurementType } from '../../../shared/types/quotation'

// ─── Anthropic client (server-side only) ─────────────────────────────────────

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
const MODEL = 'claude-sonnet-4-6'

// ─── Commodity type enum list (for prompt) ───────────────────────────────────

const COMMODITY_TYPES = [
  'sheet_metal',
  'plastic_injection',
  'die_casting',
  'forging',
  'cnc_machining',
  'pcb_rigid',
  'pcba',
  'flex_pcb',
  'optical_lens',
  'membrane_switch',
  'packaging',
  'wood_press',
  'software_it',
  'other',
] as const

// ─── Zod schema for AI cost-estimate response ────────────────────────────────
// Validates structure before any DB write. Intentionally permissive on optional
// fields (nullable/default) so minor AI deviations don't hard-fail.

const costLineSchema = z.object({
  category:    z.string(),
  label:       z.string(),
  value_eur:   z.number(),
  source_tier: z.number().int().min(1).max(5).optional(),
  source_ref:  z.string().nullish(),
  is_one_time: z.boolean().optional().default(false),
  notes:       z.string().nullish(),
  sort_order:  z.number().optional(),
})

const cycleTimeStepSchema = z.object({
  step_number:          z.number().int(),
  process_name:         z.string(),
  machine_model:        z.string().nullish(),
  cycle_time_sec:       z.number().nullish(),
  setup_time_min:       z.number().nullish(),
  labour_cost_eur:      z.number().nullish(),
  machine_cost_eur:     z.number().nullish(),
  machine_rate_eur_hr:  z.number().nullish(),
  labour_rate_eur_hr:   z.number().nullish(),
  notes:                z.string().nullish(),
  source_tier:          z.number().int().min(1).max(5).optional(),
  machining_params:     z.record(z.unknown()).nullish(),
  machine_rate_basis:   z.record(z.unknown()).nullish(),
})

const materialBreakdownSchema = z.object({
  material_name:     z.string(),
  material_grade:    z.string().nullish(),
  quantity_kg:       z.number().nullish(),
  price_per_kg_eur:  z.number().nullish(),
  scrap_pct:         z.number().nullish(),
  total_cost_eur:    z.number().nullish(),
  source_tier:       z.number().int().min(1).max(5).optional(),
  source_ref:        z.string().nullish(),
  notes:             z.string().nullish(),
})

const aiCostResponseSchema = z.object({
  confidence_score:        z.number().min(0).max(100),
  kb_coverage_pct:         z.number().min(0).max(100).optional().default(0),
  overall_cost_eur:        z.number().min(0).catch(0),
  final_price_eur:         z.number().min(0).catch(0),
  one_time_cost_eur:       z.number().min(0).optional().default(0),
  routing_path:            z.string().optional().default(''),
  ai_reasoning:            z.string().optional().default(''),
  cost_lines:              z.array(costLineSchema).optional().default([]),
  cycle_time_steps:        z.array(cycleTimeStepSchema).optional().default([]),
  material_breakdowns:     z.array(materialBreakdownSchema).optional().default([]),
  assumptions:             z.array(z.object({
    field_name:    z.string(),
    assumed_value: z.string(),
    impact_eur:    z.number().optional(),
    notes:         z.string().nullish(),
  })).optional().default([]),
  value_engineering:       z.array(z.object({
    suggestion: z.string(),
    saving_eur: z.number().optional(),
    saving_pct: z.number().optional(),
    effort:     z.string().optional(),
    category:   z.string().optional(),
    notes:      z.string().nullish(),
  })).optional().default([]),
  clarification_questions: z.array(z.string()).optional().default([]),
  overhead_detail: z.object({
    overhead_pct:  z.number(),
    burden_pct:    z.number(),
    qc_pct:        z.number(),
    base_cost_eur: z.number(),
  }).nullish(),
  weight_calc:          z.record(z.unknown()).nullish(),
  feasibility_checks:   z.array(z.record(z.unknown())).optional().default([]),
})

// ─── Source-tier coercion helper ─────────────────────────────────────────────
// Coerce instead of throw: if the AI omits or returns an invalid source_tier,
// default to tier 5 (AI assumption) so the estimate can still be returned.

function coerceSourceTier(tier: unknown, context: string): SourceTier {
  if (typeof tier === 'number' && Number.isInteger(tier) && tier >= 1 && tier <= 5) {
    return tier as SourceTier
  }
  console.warn(`[AI] Missing/invalid source_tier="${tier}" for ${context} — defaulting to tier 5 (AI assumption)`)
  return 5
}

// Text-based 3D file extensions — sent as text content, not as an image
const TEXT_3D_EXTS = new Set(['step', 'stp', 'iges', 'igs', 'dxf'])

// ─── analyseDrawing ───────────────────────────────────────────────────────────
// filePath may be a local path (dev) or a Vercel Blob URL (prod).

export async function analyseDrawing(
  filePathOrBuffer: string | Buffer,
  fileType: string,
  fileName: string,
  userId = 'system',
): Promise<DrawingAnalysisResult> {
  // Accept a pre-loaded buffer (when blob storage is unavailable), a URL, or a local path
  let fileBuffer: Buffer
  if (Buffer.isBuffer(filePathOrBuffer)) {
    fileBuffer = filePathOrBuffer
  } else if (filePathOrBuffer.startsWith('http://') || filePathOrBuffer.startsWith('https://')) {
    const res = await fetch(filePathOrBuffer)
    if (!res.ok) throw new Error(`Failed to fetch drawing from blob: ${res.status}`)
    fileBuffer = Buffer.from(await res.arrayBuffer())
  } else {
    fileBuffer = fs.readFileSync(path.resolve(filePathOrBuffer))
  }

  const ext = path.extname(fileName).replace('.', '').toLowerCase() || fileType.toLowerCase()

  const systemPrompt = `You are a precision manufacturing and cost engineering expert specialised in reading technical drawings, part specifications, and manufacturing documents. Extract all available manufacturing information from the provided file.`

  const jsonSchema = `{
  "part_name": "string — descriptive name from drawing or filename",
  "part_number": "string or null",
  "commodity_type": "one of: ${COMMODITY_TYPES.join(' | ')} — choose closest match or null",
  "material_grade": "string or null — e.g. DC01, ABS-GF30, A380",
  "manufacturing_process": "string or null — primary process description",
  "surface_finish": "string or null — e.g. Ra 1.6, zinc-plated",
  "tolerance_class": "string or null — e.g. ISO 2768-m, IT7",
  "dimensions_json": { "l_mm": number|null, "w_mm": number|null, "h_mm": number|null, "thickness_mm": number|null, "diameter_mm": number|null } or null,
  "net_weight_g": number or null,
  "feasibility": "FEASIBLE | INFEASIBLE | NEEDS_REVIEW",
  "feasibility_notes": "string or null",
  "inferred_process_steps": [
    { "step_number": 1, "process_name": "string", "machine_model": "string or null", "notes": "string or null" }
  ],
  "feature_feasibility_checks": [
    { "feature": "string — feature name e.g. M6 threaded hole", "type": "string — e.g. threading, drilling, slot, pocket, radius", "dimension": "string — e.g. M6x1.0 depth 15mm", "status": "feasible|marginal|infeasible", "reason": "string — brief explanation", "process_impact": "string — manufacturing impact and estimated CT" }
  ],
  "confidence_score": number between 0 and 100
}`

  let rawText: string

  if (TEXT_3D_EXTS.has(ext)) {
    // 3D text-based formats: embed file content in the prompt instead of as an image
    const fileText = fileBuffer.toString('utf-8').slice(0, 12000) // cap to avoid token overflow
    const userPrompt = `Analyse this ${ext.toUpperCase()} 3D CAD file and extract structured part information.

File name: ${fileName}

CAD file content:
\`\`\`
${fileText}
\`\`\`

Output ONLY valid JSON with exactly this structure. No markdown fences. No preamble. No trailing text.

${jsonSchema}`

    rawText = await completeWithRouter({
      task:    'cad_costing',
      userId,
      request: { systemPrompt, userPrompt, maxTokens: 2048 },
    })
  } else {
    // Image / PDF: send as base64 — requires a vision-capable provider
    const mimeMap: Record<string, string> = {
      pdf:  'application/pdf',
      png:  'image/png',
      jpg:  'image/jpeg',
      jpeg: 'image/jpeg',
      gif:  'image/gif',
      webp: 'image/webp',
    }
    const mediaType = mimeMap[ext] ?? 'image/png'
    const base64Data = fileBuffer.toString('base64')

    const userPrompt = `Analyse this technical drawing / manufacturing document and extract structured part information.

Output ONLY valid JSON with exactly this structure. No markdown fences. No preamble. No trailing text.

${jsonSchema}`

    rawText = await completeWithRouter({
      task:            'cad_costing',
      userId,
      requiresVision:  true,
      request: {
        systemPrompt,
        userPrompt,
        imageBase64:     base64Data,
        imageMediaType:  mediaType,
        maxTokens:       2048,
      },
    })
  }

  const parsed = parseAIJSON<Record<string, unknown>>(rawText)

  return {
    part_name: (parsed.part_name as string) ?? fileName,
    part_number: (parsed.part_number as string | null) ?? null,
    commodity_type: (parsed.commodity_type as DrawingAnalysisResult['commodity_type']) ?? null,
    material_grade: (parsed.material_grade as string | null) ?? null,
    manufacturing_process: (parsed.manufacturing_process as string | null) ?? null,
    surface_finish: (parsed.surface_finish as string | null) ?? null,
    tolerance_class: (parsed.tolerance_class as string | null) ?? null,
    dimensions_json: (parsed.dimensions_json as DrawingAnalysisResult['dimensions_json']) ?? null,
    net_weight_g: (parsed.net_weight_g as number | null) ?? null,
    feasibility: mapFeasibility(parsed.feasibility as string),
    feasibility_notes: (parsed.feasibility_notes as string | null) ?? null,
    inferred_process_steps: Array.isArray(parsed.inferred_process_steps)
      ? (parsed.inferred_process_steps as DrawingAnalysisResult['inferred_process_steps'])
      : [],
    feature_feasibility_checks: Array.isArray(parsed.feature_feasibility_checks)
      ? (parsed.feature_feasibility_checks as DrawingAnalysisResult['feature_feasibility_checks'])
      : [],
    confidence_score: (parsed.confidence_score as number) ?? 0,
    raw_analysis: parsed,
  }
}

function mapFeasibility(val: string): DrawingAnalysisResult['feasibility'] {
  if (val === 'FEASIBLE') return 'feasible'
  if (val === 'INFEASIBLE') return 'not_feasible'
  if (val === 'NEEDS_REVIEW') return 'feasible_with_changes'
  return 'unknown'
}

// ─── costOnePart ──────────────────────────────────────────────────────────────

export async function costOnePart(input: CostInput): Promise<CostEstimateResult> {
  const { part, production, drawing_analysis, cad_metadata_block, quotation_id } = input

  // ── Step 1: KB-FIRST — mandatory before any Anthropic call ──────────────────
  const kbQuery = [
    part.commodity_type ?? 'general',
    part.material_grade ?? '',
    production.supplier_country,
    part.part_name,
  ]
    .filter(Boolean)
    .join(' ')

  const kbChunksResult = await searchKB(kbQuery, part.commodity_type ?? 'other', 5)

  // ── Step 2: KB entries (structured price / rate data) ────────────────────────
  const kbEntriesResult = await getMatchingKBEntries(
    part.commodity_type ?? 'other',
    production.supplier_country,
  )

  // ── Step 3: Build comprehensive prompt ───────────────────────────────────────
  const kbContextText =
    kbChunksResult.length > 0
      ? kbChunksResult
          .map((c, i) => `[KB Chunk ${i + 1} | similarity=${c.similarity.toFixed(3)}]\n${c.content}`)
          .join('\n\n')
      : 'No KB chunks available — use engineering judgment and mark source_tier accordingly.'

  const kbEntriesText =
    kbEntriesResult.length > 0
      ? kbEntriesResult
          .map(
            (e) =>
              `- ${e.material_name} [${e.commodity_type ?? 'any'}/${e.region ?? 'any'}]: ` +
              `min=${e.value_min ?? '?'}, typical=${e.value_typical ?? '?'}, max=${e.value_max ?? '?'} ${e.unit ?? ''} | ${e.notes ?? ''}`,
          )
          .join('\n')
      : 'No structured KB entries found.'

  const dimText = part.dimensions_json
    ? `L=${part.dimensions_json.l_mm ?? '?'}mm × W=${part.dimensions_json.w_mm ?? '?'}mm × H=${part.dimensions_json.h_mm ?? '?'}mm, thickness=${part.dimensions_json.thickness_mm ?? '?'}mm`
    : 'dimensions unknown'

  const drawingText = drawing_analysis
    ? `Drawing analysis: feasibility=${drawing_analysis.feasibility}, material=${drawing_analysis.material_grade ?? 'unknown'}, process=${drawing_analysis.manufacturing_process ?? 'unknown'}, process steps=${drawing_analysis.inferred_process_steps.length}`
    : 'No drawing analysis available.'

  const cadMetadataText = cad_metadata_block ? `\n${cad_metadata_block}\n` : ''

  const modifiedStepsText =
    input.modified_process_steps && input.modified_process_steps.length > 0
      ? `Engineer-specified process steps:\n${input.modified_process_steps.map((s) => `  ${s.step_number}. ${s.process_name}`).join('\n')}`
      : ''

  const additionalContextText = input.additional_context?.trim()
    ? `\n═══ ENGINEER CLARIFICATIONS (use these to improve confidence) ═══\n${input.additional_context.trim()}\n`
    : ''

  // Build explicit "already known" list so the AI never asks for data already provided
  const knownFields: string[] = []
  if (part.dimensions_json && Object.values(part.dimensions_json).some(v => v != null))
    knownFields.push(`Dimensions: ${dimText}`)
  if (part.net_weight_g != null)
    knownFields.push(`Net weight: ${part.net_weight_g} g`)
  if (part.material_grade)
    knownFields.push(`Material grade: ${part.material_grade}`)
  if (part.manufacturing_process)
    knownFields.push(`Manufacturing process: ${part.manufacturing_process}`)
  if (part.surface_finish)
    knownFields.push(`Surface finish: ${part.surface_finish}`)
  if (part.tolerance_class)
    knownFields.push(`Tolerance class: ${part.tolerance_class}`)
  if (production.annual_volume)
    knownFields.push(`Annual volume: ${production.annual_volume} pcs/year`)
  if (production.lot_size)
    knownFields.push(`Lot size: ${production.lot_size} pcs`)
  if (drawing_analysis)
    knownFields.push(`Drawing analysis: provided — treat it as authoritative for dimensions, material, and process`)

  const knownDataBlock = knownFields.length > 0
    ? `\n═══ DATA ALREADY PROVIDED — never ask clarification_questions about these ═══\n${knownFields.join('\n')}\n`
    : ''

  const systemPrompt = `You are an expert manufacturing cost engineer. You produce accurate, traceable cost estimates for B2B manufactured parts. You ALWAYS ground estimates in the provided KB data. You are precise, conservative, and thorough. If the engineer has already provided a data field, use it directly — never ask them to repeat it.`

  const userPrompt = `Estimate the full manufacturing cost for this part. Ground every cost line in the KB data provided.
${cadMetadataText}${additionalContextText}${knownDataBlock}
═══ PART DETAILS ═══
Part Name: ${part.part_name}
Part Number: ${part.part_number ?? 'N/A'}
Drawing Number: ${part.drawing_number ?? 'N/A'}
Commodity Type: ${part.commodity_type ?? 'unknown'}
Material Grade: ${part.material_grade ?? 'unknown'}
Dimensions: ${dimText}
Net Weight: ${part.net_weight_g ?? 'unknown'} g
Surface Finish: ${part.surface_finish ?? 'N/A'}
Tolerance Class: ${part.tolerance_class ?? 'N/A'}
Manufacturing Process: ${part.manufacturing_process ?? 'N/A'}
${drawingText}
${modifiedStepsText}

═══ PRODUCTION PARAMETERS ═══
Supplier Country: ${production.supplier_country}
Supplier Currency: ${production.supplier_currency}
Annual Volume: ${production.annual_volume} pcs/year
Lot Size: ${production.lot_size} pcs
Lots/Year: ${production.lots_per_year}
Shifts/Day: ${production.shifts_per_day}
Annual Production Hours: ${production.annual_production_hours} h
Procurement Type: ${production.procurement_type}
Exchange Rate (${production.supplier_currency}→EUR): ${input.exchange_rate} (source: ${input.exchange_rate_source})
Current Cart Price: ${production.current_cart_price ?? 'not provided'} EUR
Target Cart Price: ${production.target_cart_price ?? 'not provided'} EUR

═══ KB CONTEXT — DOCUMENT CHUNKS (use these for pricing) ═══
${kbContextText}

═══ KB ENTRIES — STRUCTURED RATES/PRICES ═══
${kbEntriesText}

═══ SOURCE TIER DEFINITIONS ═══
1 = Direct KB match (exact commodity+region)
2 = KB interpolated (adjacent commodity or region)
3 = Regional rate table
4 = Published industry benchmark
5 = Engineered assumption / AI estimate

═══ INSTRUCTIONS ═══
1. Estimate costs for ALL relevant categories: material, manufacturing (per process step), special_direct (logistics, packaging, surface treatment, miscellaneous direct costs), overheads.
2. DO NOT apply margin — margin is applied externally at the assembly level.
3. Every cost_line, cycle_time_step, and material_breakdown MUST have source_tier (integer 1–5).
4. CONFIDENCE RULES:
   - confidence_score reflects DATA COMPLETENESS + ENGINEERING CERTAINTY, NOT kb_coverage_pct.
   - If material, process, and either dimensions or net_weight are known → you have enough to estimate → set confidence ≥ 70 using source_tier 4-5 (industry benchmark / engineering assumption) for anything not in KB. A well-specified part can reach 70–80 purely from engineering judgment.
   - Only set confidence < 70 if CRITICAL data is genuinely absent (e.g., material completely unknown, process completely unknown, part geometry entirely missing).
   - If confidence ≥ 70: output FULL ESTIMATE — cost_lines filled, overall_cost_eur = sum of non-one-time cost_lines, final_price_eur = overall_cost_eur, clarification_questions=[].
   - If confidence < 70 (truly missing data): cost_lines=[], overall_cost_eur=0, final_price_eur=0, clarification_questions=[max 3 questions for genuinely missing fields]. NEVER ask about fields already in "DATA ALREADY PROVIDED".
   ALWAYS output overall_cost_eur and final_price_eur as plain numbers (never null, never omit).
5. overall_cost_eur = sum of cost_lines[].value_eur (non-one-time items).
6. one_time_cost_eur = sum of cost_lines[] where is_one_time=true (tooling, NRE, etc.).
7. final_price_eur = overall_cost_eur (no margin — applied externally).
8. routing_path = short e.g. "DE" or "CN→DE".
9. Output ONLY valid JSON. No markdown fences. No preamble.
10. SIZE LIMITS — keep the response compact but include all required detail fields:
    • cost_lines: max 6 items (consolidate overheads into 1 line)
    • cycle_time_steps: max 6 steps (one per distinct machining operation)
    • material_breakdowns: max 2 items
    • assumptions: max 1 item
    • value_engineering: max 1 item
    • ai_reasoning: 1 short sentence, max 20 words
    • all notes/source_ref fields: null (omit verbose references)
    • machine_model: null always
    • machine_rate_eur_hr and labour_rate_eur_hr: REQUIRED in every cycle_time_step
    • machining_params, machine_rate_basis, weight_calc, and feasibility_checks are REQUIRED — do not omit them to save tokens
11. Every cycle_time_step MUST include machine_rate_eur_hr (€/hr for the machine) and labour_rate_eur_hr (€/hr for the operator). These are the hourly rates, not the per-part costs. Use regional benchmark rates if not in KB.
12. Always include overhead_detail with overhead_pct, burden_pct, qc_pct (all as percentages 0-100), and base_cost_eur. IMPORTANT: base_cost_eur MUST equal the manufacturing cycle time cost ONLY — the sum of (machine_rate_eur_hr + labour_rate_eur_hr) × cycle_time_hr across all cycle_time_steps. Do NOT include material cost or special_direct in the overhead base. Overhead applies to manufacturing operations only.
13. For every cycle_time_step include "machining_params" with the physics parameters for that operation. Examples:
    MILLING: {"category":"milling","subtype":"face_milling","feature_description":"Top face 120×80mm","milling_axes":"3-axis","num_setups":1,"tool_diameter_mm":80,"num_teeth":8,"max_cutting_depth_ap_mm":2.5,"feed_per_tooth_fz_mm":0.12,"cutting_speed_vc_m_min":180,"cutting_width_factor_pct":65,"shear_strength_mpa":null,"feature_length_mm":120,"feature_width_mm":80,"feature_depth_mm":2.5,"tool_move_time_s":2.0,"operations_count":1}
    TURNING: {"category":"turning","subtype":"external_longitudinal","feature_description":"Outer Ø45mm L=60mm","min_diameter_mm":42,"max_diameter_mm":45,"horizontal_length_mm":60,"feed_per_rev_fn_mm":0.35,"cutting_speed_vc_m_min":280,"max_layer_width_mm":2.0,"tool_move_time_s":1.0,"operations_count":2}
    DRILLING: {"category":"drilling","subtype":"drilling","feature_description":"Ø6mm×4 through holes","hole_diameter_mm":6,"hole_depth_mm":20,"feed_per_rev_fn_mm":0.08,"cutting_speed_vc_m_min":80,"nose_angle_deg":118,"tool_move_time_s":1.0,"operations_count":4}
    TAPPING: {"category":"tapping","subtype":"thread_tapping","feature_description":"M6 threaded holes","thread_pitch_mm":1.0,"tap_diameter_mm":6,"thread_length_mm":15,"cutting_speed_vc_m_min":15,"tool_move_time_s":1.0,"operations_count":4}
    REAMING: {"category":"reaming","subtype":"reaming","feature_description":"Ø12H7 precision bore","hole_diameter_mm":12,"hole_depth_mm":25,"feed_per_rev_fn_mm":0.5,"cutting_speed_vc_m_min":8,"nose_angle_deg":45,"tool_move_time_s":1.5,"operations_count":1}
    BORING: {"category":"boring","subtype":"boring","feature_description":"Ø50H6 bore","bore_diameter_mm":50,"bore_length_mm":40,"feed_per_rev_fn_mm":0.2,"cutting_speed_vc_m_min":100,"nose_angle_deg":180,"tool_move_time_s":2.0,"operations_count":1}
    GRINDING: {"category":"grinding","subtype":"between_centers","feature_description":"Outer Ø25h6 ground surface","workpiece_diameter_mm":25,"workpiece_length_mm":80,"num_cuts":4,"cutting_speed_grinding_m_sec":30,"grinding_wheel_width_mm":25,"tool_move_time_s":5.0,"operations_count":1}
14. For every cycle_time_step include "machine_rate_basis" showing the cost components behind machine_rate_eur_hr:
    {"machine_name":"CNC Milling Center","machine_purchase_cost_eur":180000,"machine_lifetime_years":10,"annual_production_hours":1760,"utilization_pct":75,"power_kw":15,"energy_cost_eur_kwh":0.18,"depreciation_pct":10,"maintenance_pct_annual":3,"consumable_pct":2,"floor_space_cost_eur_yr":3600,"computed_machine_rate_eur_hr":72}
15. Include top-level "weight_calc" showing how material weight was derived from the drawing:
    {"method":"volume_x_density","dimensions_used":{"l_mm":120,"w_mm":80,"h_mm":25},"volume_formula":"L × W × H","volume_cm3":240,"density_material":"Steel DC01","density_g_cm3":7.85,"gross_weight_g":1884,"scrap_allowance_pct":25,"net_weight_g":1507,"note":"Bounding box volume, 25% scrap for CNC machining from solid"}
    Use method="user_confirmed" if net_weight_g was explicitly provided by the engineer; use "volume_x_density" when you derive it from dimensions.
16. Populate "feasibility_checks" for each major manufacturing feature identified from the drawing and inferred process steps — flag tight tolerances, deep features, thin walls, or complex geometries:
    [{"feature":"M6 threaded hole","type":"threading","dimension":"M6×1.0 depth 15mm","status":"feasible","reason":"Standard tap size, achievable on VMC","process_impact":"Drill Ø5mm + tap M6; ~1 min CT per hole"},
     {"feature":"Thin wall section","type":"milling","dimension":"1.5mm wall, 30mm deep pocket","status":"marginal","reason":"Risk of vibration and deflection at high ap","process_impact":"Reduce ap to 0.3mm, slow feed; adds ~4 min CT"}]
    Status values: "feasible" | "marginal" | "infeasible". Leave empty array [] only if the part is a simple purchased/raw commodity with no machined features.

Required JSON (use this compact format):
{"confidence_score":85,"kb_coverage_pct":70,"overall_cost_eur":12.50,"final_price_eur":12.50,"one_time_cost_eur":500.00,"routing_path":"DE","ai_reasoning":"DC01 stamped in DE at standard regional rates.","cost_lines":[{"category":"material","label":"Steel DC01","value_eur":3.20,"source_tier":1,"source_ref":null,"is_one_time":false,"notes":null,"sort_order":1},{"category":"manufacturing","label":"Blanking+Forming","value_eur":4.50,"source_tier":2,"source_ref":null,"is_one_time":false,"notes":null,"sort_order":2},{"category":"overheads","label":"Overhead+Burden+QC","value_eur":2.80,"source_tier":3,"source_ref":null,"is_one_time":false,"notes":null,"sort_order":3},{"category":"manufacturing","label":"Tooling NRE","value_eur":500.00,"source_tier":3,"source_ref":null,"is_one_time":true,"notes":null,"sort_order":4}],"cycle_time_steps":[{"step_number":1,"process_name":"Blanking","machine_model":null,"cycle_time_sec":12.5,"setup_time_min":30,"labour_cost_eur":0.40,"machine_cost_eur":0.80,"machine_rate_eur_hr":230,"labour_rate_eur_hr":38,"notes":null,"source_tier":2,"machining_params":{"category":"milling","subtype":"face_milling","feature_description":"Top face","milling_axes":"3-axis","num_setups":1,"tool_diameter_mm":80,"num_teeth":8,"max_cutting_depth_ap_mm":2.5,"feed_per_tooth_fz_mm":0.12,"cutting_speed_vc_m_min":180,"cutting_width_factor_pct":65,"shear_strength_mpa":null,"feature_length_mm":120,"feature_width_mm":80,"feature_depth_mm":2.5,"tool_move_time_s":2.0,"operations_count":1},"machine_rate_basis":{"machine_name":"CNC Mill","machine_purchase_cost_eur":180000,"machine_lifetime_years":10,"annual_production_hours":1760,"utilization_pct":75,"power_kw":15,"energy_cost_eur_kwh":0.18,"depreciation_pct":10,"maintenance_pct_annual":3,"consumable_pct":2,"floor_space_cost_eur_yr":3600,"computed_machine_rate_eur_hr":72}}],"material_breakdowns":[{"material_name":"Steel DC01","material_grade":"DC01","quantity_kg":0.18,"price_per_kg_eur":0.95,"scrap_pct":5,"total_cost_eur":3.20,"source_tier":1,"source_ref":null,"notes":null}],"assumptions":[{"field_name":"machine_rate","assumed_value":"230 EUR/hr","impact_eur":0.5,"notes":null}],"value_engineering":[{"suggestion":"Progressive die tooling","saving_eur":1.20,"saving_pct":9.6,"effort":"medium","category":"process","notes":null}],"clarification_questions":[],"overhead_detail":{"overhead_pct":8,"burden_pct":3,"qc_pct":2.5,"base_cost_eur":4.50},"weight_calc":{"method":"volume_x_density","dimensions_used":{"l_mm":120,"w_mm":80,"h_mm":25},"volume_formula":"L × W × H","volume_cm3":240,"density_material":"Steel DC01","density_g_cm3":7.85,"gross_weight_g":1884,"scrap_allowance_pct":5,"net_weight_g":1794,"note":"Bounding box volume"},"feasibility_checks":[]}`

  // ── Step 4: Call AI via router ───────────────────────────────────────────────
  const rawText = await completeWithRouter({
    task:    input.is_bulk ? 'bulk_costing' : 'costing',
    userId:  input.user_id ?? 'system',
    quoteId: quotation_id,
    request: { systemPrompt, userPrompt, maxTokens: 8192, temperature: 0 },
  })

  // ── Step 5: Parse + validate JSON ───────────────────────────────────────────
  const parsedRaw = parseAIJSON<Record<string, unknown>>(rawText)
  const validated = aiCostResponseSchema.safeParse(parsedRaw)
  if (!validated.success) {
    console.error('[AI] costOnePart response failed schema validation', validated.error.flatten())
    throw new Error(`AI response did not match expected schema: ${JSON.stringify(validated.error.flatten().fieldErrors)}`)
  }
  const aiResult = validated.data as unknown as CostEstimateResult & { clarification_questions?: string[] }

  // ── Step 5b: Derive overall/final from cost_lines if AI omitted them ───────────
  if ((aiResult.overall_cost_eur ?? 0) === 0 && (aiResult.cost_lines?.length ?? 0) > 0) {
    const derived = aiResult.cost_lines
      .filter(l => !l.is_one_time)
      .reduce((sum, l) => sum + (l.value_eur ?? 0), 0)
    if (derived > 0) {
      aiResult.overall_cost_eur = derived
      aiResult.final_price_eur  = derived
    }
  }

  // ── Step 6: Coerce source_tier on every line (invalid → tier 5) ─────────────
  for (const line of aiResult.cost_lines ?? []) {
    line.source_tier = coerceSourceTier(line.source_tier, `cost_line[${line.label}]`)
  }
  for (const step of aiResult.cycle_time_steps ?? []) {
    step.source_tier = coerceSourceTier(step.source_tier, `cycle_time_step[${step.step_number}:${step.process_name}]`)
  }
  for (const mb of aiResult.material_breakdowns ?? []) {
    mb.source_tier = coerceSourceTier(mb.source_tier, `material_breakdown[${mb.material_name}]`)
  }

  // ── Step 7: Confidence gate ──────────────────────────────────────────────────
  if ((aiResult.confidence_score ?? 0) < CONFIDENCE_GATE) {
    return {
      confidence_score: aiResult.confidence_score ?? 0,
      kb_coverage_pct: aiResult.kb_coverage_pct ?? 0,
      cost_lines: [],
      cycle_time_steps: [],
      material_breakdowns: [],
      assumptions: [],
      value_engineering: [],
      overall_cost_eur: 0,
      final_price_eur: 0,
      one_time_cost_eur: 0,
      routing_path: '',
      ai_reasoning: aiResult.ai_reasoning ?? '',
      clarification_questions: aiResult.clarification_questions ?? [],
      overhead_detail: null,
    }
  }

  // ── Step 8: Persist to DB ────────────────────────────────────────────────────
  await persistCostEstimate(quotation_id, aiResult, production.lot_size ?? 100)

  return {
    confidence_score: aiResult.confidence_score,
    kb_coverage_pct: aiResult.kb_coverage_pct ?? 0,
    cost_lines: aiResult.cost_lines ?? [],
    cycle_time_steps: aiResult.cycle_time_steps ?? [],
    material_breakdowns: aiResult.material_breakdowns ?? [],
    assumptions: aiResult.assumptions ?? [],
    value_engineering: aiResult.value_engineering ?? [],
    overall_cost_eur: aiResult.overall_cost_eur ?? 0,
    final_price_eur: aiResult.final_price_eur ?? aiResult.overall_cost_eur ?? 0,
    one_time_cost_eur: aiResult.one_time_cost_eur ?? 0,
    routing_path: aiResult.routing_path ?? '',
    ai_reasoning: aiResult.ai_reasoning ?? '',
    clarification_questions: [],
    overhead_detail: aiResult.overhead_detail ?? null,
    weight_calc: (aiResult as CostEstimateResult).weight_calc ?? null,
    feasibility_checks: (aiResult as CostEstimateResult).feasibility_checks ?? [],
  }
}

// ─── Persist cost estimate sub-rows ──────────────────────────────────────────

async function persistCostEstimate(
  quotationId: string,
  aiResult: CostEstimateResult,
  lotSize = 100,
): Promise<void> {
  // Delete old rows before re-inserting (idempotent re-run support)
  await db.delete(costLines).where(eq(costLines.quotation_id, quotationId))
  await db.delete(cycleTimeSteps).where(eq(cycleTimeSteps.quotation_id, quotationId))
  await db.delete(materialBreakdowns).where(eq(materialBreakdowns.quotation_id, quotationId))
  await db.delete(assumptions).where(eq(assumptions.quotation_id, quotationId))
  await db.delete(valueEngineering).where(eq(valueEngineering.quotation_id, quotationId))

  // Recompute material cost_lines from breakdown params to ensure they match the detail view.
  // The AI generates cost_lines and material_breakdowns independently; this reconciles them.
  const computedMatTotal = (aiResult.material_breakdowns ?? []).reduce((sum, mb) => {
    if (mb.quantity_kg != null && mb.price_per_kg_eur != null && mb.scrap_pct != null) {
      const gross = mb.quantity_kg * (1 + mb.scrap_pct / 100)
      mb.total_cost_eur = parseFloat((gross * mb.price_per_kg_eur).toFixed(4))
      return sum + mb.total_cost_eur
    }
    return sum + (mb.total_cost_eur ?? 0)
  }, 0)

  const matLines = (aiResult.cost_lines ?? []).filter(l => l.category === 'material' && !l.is_one_time)
  if (matLines.length > 0 && computedMatTotal > 0) {
    const aiMatTotal = matLines.reduce((s, l) => s + l.value_eur, 0)
    if (Math.abs(aiMatTotal - computedMatTotal) > 0.01) {
      const ratio = computedMatTotal / (aiMatTotal || computedMatTotal)
      for (const line of matLines) line.value_eur = parseFloat((line.value_eur * ratio).toFixed(4))
    }
  }

  // Manufacturing reconciliation: scale cycle_time_sec so that
  // sum(rate × ct_hr) = manufacturing_lines_total − amortised_setup_per_part.
  // This keeps cycle_time_sec as pure PRODUCTION time; setup is shown separately
  // in CostBreakdownDetail and included in the UI step total.
  const aiMfgLines = (aiResult.cost_lines ?? []).filter(l => l.category === 'manufacturing' && !l.is_one_time)
  const aiMfgTotal = aiMfgLines.reduce((s, l) => s + l.value_eur, 0)
  if (aiMfgTotal > 0) {
    // Amortised setup per part that the UI will add explicitly to each step total
    const setupTotalPerPart = (aiResult.cycle_time_steps ?? []).reduce((s, step) => {
      const rate = (step.machine_rate_eur_hr ?? 0) + (step.labour_rate_eur_hr ?? 0)
      const setupHr = (step.setup_time_min ?? 0) / 60
      return s + (lotSize > 0 ? rate * setupHr / lotSize : 0)
    }, 0)
    // Production-only target. Guard: if setup ≥ 90% of mfg total the AI likely
    // excluded setup from the cost_lines — fall back to absorbing everything into CT.
    const productionMfgTarget = setupTotalPerPart < aiMfgTotal * 0.9
      ? aiMfgTotal - setupTotalPerPart
      : aiMfgTotal
    const computedMfgTotal = (aiResult.cycle_time_steps ?? []).reduce((s, step) => {
      const rate = (step.machine_rate_eur_hr ?? 0) + (step.labour_rate_eur_hr ?? 0)
      const ctHr = step.cycle_time_sec != null ? step.cycle_time_sec / 3600 : 0
      return s + rate * ctHr
    }, 0)
    if (computedMfgTotal > 0.01 && Math.abs(computedMfgTotal - productionMfgTarget) > 0.05) {
      const ratio = productionMfgTarget / computedMfgTotal
      for (const step of (aiResult.cycle_time_steps ?? [])) {
        if (step.cycle_time_sec != null) {
          step.cycle_time_sec = parseFloat((step.cycle_time_sec * ratio).toFixed(2))
        }
      }
    }
  }

  // Overhead reconciliation: CostBreakdownDetail applies overhead percentages to mfgTotal only.
  // Recompute the overhead cost_line using finalMfgTotal × AI-provided percentages so both
  // the stored overall_cost_eur and the UI formula produce the same number.
  const finalMfgTotalForOh = (aiResult.cycle_time_steps ?? []).reduce((s, step) => {
    const rate = (step.machine_rate_eur_hr ?? 0) + (step.labour_rate_eur_hr ?? 0)
    const ctHr = step.cycle_time_sec != null ? step.cycle_time_sec / 3600 : 0
    return s + rate * ctHr
  }, 0)
  const oh = aiResult.overhead_detail
  if (oh && finalMfgTotalForOh > 0.001) {
    const computedOh = parseFloat(
      (finalMfgTotalForOh * (oh.overhead_pct + oh.burden_pct + oh.qc_pct) / 100).toFixed(4),
    )
    const ohLine = (aiResult.cost_lines ?? []).find(l => l.category === 'overheads' && !l.is_one_time)
    if (ohLine) {
      ohLine.value_eur = computedOh
    } else if (computedOh > 0.001) {
      ;(aiResult.cost_lines ??= []).push({
        category: 'overheads',
        label: 'Overhead + Burden + QC',
        value_eur: computedOh,
        source_tier: 3,
        source_ref: null,
        is_one_time: false,
        notes: null,
        sort_order: 90,
      } as AICostLine)
    }
    oh.base_cost_eur = parseFloat(finalMfgTotalForOh.toFixed(4))
  }

  // Recompute overall cost from adjusted lines so the hero total matches the detail sum
  const nonOnetime = (aiResult.cost_lines ?? []).filter(l => !l.is_one_time)
  if (nonOnetime.length > 0) {
    aiResult.overall_cost_eur = parseFloat(nonOnetime.reduce((s, l) => s + l.value_eur, 0).toFixed(4))
    aiResult.final_price_eur = aiResult.overall_cost_eur
  }

  // cost_lines
  for (const line of aiResult.cost_lines ?? []) {
    await db.insert(costLines).values({
      quotation_id: quotationId,
      category: line.category as string,
      sub_item: line.label,
      cost_eur: line.value_eur,
      source_tier: line.source_tier,
      source_label: line.source_ref ?? null,
      is_assumed: false,
      is_one_time: line.is_one_time ?? false,
      display_order: line.sort_order ?? 0,
    })
  }

  // cycle_time_steps
  for (const step of aiResult.cycle_time_steps ?? []) {
    const mp = (step as AICycleTimeStep).machining_params as unknown as Record<string, unknown> | null | undefined
    const mrb = (step as AICycleTimeStep).machine_rate_basis as unknown as Record<string, unknown> | null | undefined
    const opType = mp && typeof mp === 'object' && 'category' in mp
      ? String(mp.category ?? '')
      : null
    await db.insert(cycleTimeSteps).values({
      quotation_id: quotationId,
      step_number: step.step_number,
      process_name: step.process_name,
      machine_model: step.machine_model ?? null,
      machine_cycle_time_min: step.cycle_time_sec ? step.cycle_time_sec / 60 : null,
      labour_cost_per_part: step.labour_cost_eur ?? null,
      machine_cost_per_part: step.machine_cost_eur ?? null,
      total_cost_per_part: (step.labour_cost_eur ?? 0) + (step.machine_cost_eur ?? 0),
      machine_rate_per_hr: step.machine_rate_eur_hr ?? null,
      labour_rate_per_hr: step.labour_rate_eur_hr ?? null,
      machine_setup_time_min: step.setup_time_min ?? null,
      source_tier: step.source_tier,
      notes: step.notes ?? null,
      operation_type: opType,
      machining_params_json: mp ? JSON.stringify({ ...mp, machine_rate_basis: mrb ?? null }) : null,
    })
  }

  // material_breakdowns
  for (const mb of aiResult.material_breakdowns ?? []) {
    await db.insert(materialBreakdowns).values({
      quotation_id: quotationId,
      material_name: mb.material_name,
      grade: mb.material_grade ?? null,
      price_per_kg_eur: mb.price_per_kg_eur ?? null,
      weight_per_part_kg: mb.quantity_kg ?? null,
      scrap_factor: mb.scrap_pct ? 1 + mb.scrap_pct / 100 : 1.05,
      cost_per_part_eur: mb.total_cost_eur ?? null,
      final_cost_per_part_eur: mb.total_cost_eur ?? null,
      source_tier: mb.source_tier,
      source_label: mb.source_ref ?? null,
    })
  }

  // assumptions
  for (const a of aiResult.assumptions ?? []) {
    await db.insert(assumptions).values({
      quotation_id: quotationId,
      param_name: a.field_name,
      value_used: a.assumed_value,
      source_tier: 5,
      basis: a.notes ?? null,
      confidence_impact: a.impact_eur ?? null,
      status: 'pending',
    })
  }

  // value_engineering
  for (const ve of aiResult.value_engineering ?? []) {
    await db.insert(valueEngineering).values({
      quotation_id: quotationId,
      title: ve.suggestion,
      description: ve.notes ?? ve.suggestion,
      saving_pct_min: ve.saving_pct ?? null,
      saving_pct_max: ve.saving_pct ?? null,
      saving_eur_min: ve.saving_eur ?? null,
      saving_eur_max: ve.saving_eur ?? null,
      trade_offs: null,
      recommendation: ve.effort ?? null,
      source_tier: 5,
      status: 'open',
    })
  }

  // Update quotation summary fields
  await db
    .update(quotations)
    .set({
      overall_cost_eur: aiResult.overall_cost_eur,
      final_price_eur: aiResult.final_price_eur,
      one_time_cost_eur: aiResult.one_time_cost_eur,
      confidence_score: aiResult.confidence_score,
      kb_coverage_pct: aiResult.kb_coverage_pct,
      routing_path: aiResult.routing_path,
      ai_reasoning_json: JSON.stringify({
        reasoning:         aiResult.ai_reasoning,
        weight_calc:       (aiResult as CostEstimateResult).weight_calc      ?? null,
        feasibility_checks:(aiResult as CostEstimateResult).feasibility_checks ?? [],
        overhead_detail:   aiResult.overhead_detail ?? null,
      }),
      margin_applied: false, // margin not applied yet
      updated_at: new Date().toISOString(),
    })
    .where(eq(quotations.id, quotationId))
}

// ─── persistQuoteFromResult (used by batchRunner) ─────────────────────────────

export async function persistQuoteFromResult(
  batchItem: {
    id: string
    batch_id: string
    part_id: string | null
    part_name: string
    overrides_json: string | null
  },
  result: CostEstimateResult,
  batchId: string,
): Promise<{ quotation_id: string }> {
  // Create a quotation row
  const inserted = await db
    .insert(quotations)
    .values({
      part_id: batchItem.part_id ?? null,
      batch_id: batchId,
      quote_type: 'individual',
      status: 'draft',
      overall_cost_eur: result.overall_cost_eur,
      final_price_eur: result.final_price_eur,
      one_time_cost_eur: result.one_time_cost_eur,
      confidence_score: result.confidence_score,
      kb_coverage_pct: result.kb_coverage_pct,
      routing_path: result.routing_path,
      ai_reasoning_json: JSON.stringify({ reasoning: result.ai_reasoning }),
      margin_applied: false,
    })
    .returning({ id: quotations.id })

  const quotationId = inserted[0].id

  // Look up lot_size from the newly-inserted quotation row for setup reconciliation
  const [insertedQuote] = await db.select({ lot_size: quotations.lot_size })
    .from(quotations).where(eq(quotations.id, quotationId))

  // Persist sub-rows
  await persistCostEstimate(quotationId, result, insertedQuote?.lot_size ?? 100)

  return { quotation_id: quotationId }
}

// ─── estimateAssemblyOps ──────────────────────────────────────────────────────

export async function estimateAssemblyOps(input: {
  assembly_quotation_id: string
  components: Array<{
    part_name: string
    quantity: number
    cost_eur: number | null
    is_purchased_standard: boolean
  }>
  joining_notes?: string
  user_id?: string
}): Promise<{
  assembly_cost_lines: AICostLine[]
  assembly_cycle_time_steps: AICycleTimeStep[]
  confidence_score: number
}> {
  const { assembly_quotation_id, components, joining_notes } = input

  // ── KB-FIRST ──────────────────────────────────────────────────────────────────
  const kbQuery = `assembly operations joining fastening functional test packaging ${components.map((c) => c.part_name).join(' ')}`
  const kbChunksResult = await searchKB(kbQuery, 'other', 8)

  const kbContextText =
    kbChunksResult.length > 0
      ? kbChunksResult
          .map((c, i) => `[KB Chunk ${i + 1}]\n${c.content}`)
          .join('\n\n')
      : 'No KB chunks for assembly operations found — use engineering judgment.'

  const componentsText = components
    .map(
      (c, i) =>
        `${i + 1}. ${c.part_name} × ${c.quantity} (purchased=${c.is_purchased_standard}, cost=${c.cost_eur ?? 'TBD'} EUR)`,
    )
    .join('\n')

  const systemPrompt = `You are an expert manufacturing cost engineer specialised in assembly costing. You estimate only assembly-level operations — joining, fastening, functional testing, final packaging. Component costs are handled separately.`

  const userPrompt = `Estimate assembly-level operations ONLY (NOT component costs).

Components in this assembly:
${componentsText}

Joining/assembly notes: ${joining_notes ?? 'none provided'}

═══ KB CONTEXT ═══
${kbContextText}

═══ SOURCE TIER DEFINITIONS ═══
1=KB exact match, 2=KB interpolated, 3=Regional rate, 4=Industry benchmark, 5=AI estimate

Output ONLY valid JSON. No markdown fences. No preamble.

{
  "confidence_score": 80,
  "assembly_cost_lines": [
    {
      "category": "assembly",
      "label": "Fastening & screw assembly",
      "value_eur": 1.20,
      "source_tier": 3,
      "source_ref": "Regional labour rate CN",
      "is_one_time": false,
      "notes": null,
      "sort_order": 1
    }
  ],
  "assembly_cycle_time_steps": [
    {
      "step_number": 1,
      "process_name": "Screw fastening",
      "machine_model": "Manual torque wrench",
      "cycle_time_sec": 45,
      "setup_time_min": 5,
      "labour_cost_eur": 0.60,
      "machine_cost_eur": 0.00,
      "notes": null,
      "source_tier": 3
    }
  ]
}`

  const rawText = await completeWithRouter({
    task:    'assembly_costing',
    userId:  input.user_id ?? 'system',
    quoteId: assembly_quotation_id,
    request: { systemPrompt, userPrompt, maxTokens: 2048 },
  })

  const aiResult = parseAIJSON<{
    confidence_score: number
    assembly_cost_lines: AICostLine[]
    assembly_cycle_time_steps: AICycleTimeStep[]
  }>(rawText)

  // Coerce source_tier (invalid → tier 5)
  for (const line of aiResult.assembly_cost_lines ?? []) {
    line.source_tier = coerceSourceTier(line.source_tier, `assembly_cost_line[${line.label}]`)
  }
  for (const step of aiResult.assembly_cycle_time_steps ?? []) {
    step.source_tier = coerceSourceTier(step.source_tier, `assembly_cycle_step[${step.step_number}]`)
  }

  // Persist assembly cost lines
  for (const line of aiResult.assembly_cost_lines ?? []) {
    await db.insert(costLines).values({
      quotation_id: assembly_quotation_id,
      category: 'assembly',
      sub_item: line.label,
      cost_eur: line.value_eur,
      source_tier: line.source_tier,
      source_label: line.source_ref ?? null,
      is_assumed: false,
      is_one_time: line.is_one_time ?? false,
      display_order: line.sort_order ?? 0,
    })
  }

  // Persist assembly cycle time steps
  for (const step of aiResult.assembly_cycle_time_steps ?? []) {
    await db.insert(cycleTimeSteps).values({
      quotation_id: assembly_quotation_id,
      step_number: step.step_number,
      process_name: step.process_name,
      machine_model: step.machine_model ?? null,
      machine_cycle_time_min: step.cycle_time_sec ? step.cycle_time_sec / 60 : null,
      labour_cost_per_part: step.labour_cost_eur ?? null,
      machine_cost_per_part: step.machine_cost_eur ?? null,
      total_cost_per_part: (step.labour_cost_eur ?? 0) + (step.machine_cost_eur ?? 0),
      is_assembly_op: true,
      source_tier: step.source_tier,
      notes: step.notes ?? null,
    })
  }

  return {
    assembly_cost_lines: aiResult.assembly_cost_lines ?? [],
    assembly_cycle_time_steps: aiResult.assembly_cycle_time_steps ?? [],
    confidence_score: aiResult.confidence_score ?? 0,
  }
}

// ─── queryOnQuote ─────────────────────────────────────────────────────────────

export async function queryOnQuote(
  quotationId: string,
  question: string,
  userId = 'system',
): Promise<{ answer: string }> {
  // Load quotation and its cost data
  const quotation = await db.query.quotations.findFirst({
    where: eq(quotations.id, quotationId),
  })
  if (!quotation) throw new Error(`Quotation ${quotationId} not found`)

  const costLinesData = await db
    .select()
    .from(costLines)
    .where(eq(costLines.quotation_id, quotationId))

  const assumptionsData = await db
    .select()
    .from(assumptions)
    .where(eq(assumptions.quotation_id, quotationId))

  // KB-FIRST: search relevant context
  const kbChunksResult = await searchKB(question, 'other', 5)
  const kbContextText =
    kbChunksResult.length > 0
      ? kbChunksResult.map((c) => c.content).join('\n\n')
      : 'No KB context found.'

  const costSummary = costLinesData
    .map((l) => `- ${l.category}/${l.sub_item}: ${l.cost_eur ?? 0} EUR (tier ${l.source_tier})`)
    .join('\n')

  const assumptionsSummary = assumptionsData
    .map((a) => `- ${a.param_name}: ${a.value_used} (${a.status})`)
    .join('\n')

  const systemPrompt = `You are an expert manufacturing cost engineering assistant. Answer questions about this specific cost quotation using the data provided. Be precise and concise.`

  const userPrompt = `Quotation ID: ${quotationId}
Overall Cost: ${quotation.overall_cost_eur ?? 'unknown'} EUR
Confidence: ${quotation.confidence_score ?? 'unknown'}%
KB Coverage: ${quotation.kb_coverage_pct ?? 'unknown'}%
Routing: ${quotation.routing_path ?? 'unknown'}

Cost Lines:
${costSummary || 'None'}

Assumptions:
${assumptionsSummary || 'None'}

KB Context:
${kbContextText}

Question: ${question}

Answer clearly and specifically using the cost data above.`

  const answer = await completeWithRouter({
    task:    'clarification',
    userId,
    quoteId: quotationId,
    request: { systemPrompt, userPrompt, maxTokens: 1024 },
  })

  return { answer: answer.trim() }
}

// ─── regenerateQuote ──────────────────────────────────────────────────────────
// Rule #11: ONE COSTING PIPELINE — routes through costOnePart() instead of a
// forked prompt. Engineer instructions are passed as additional_context so the
// AI applies them on top of a full re-estimate (KB-first, all enriched fields).

export async function regenerateQuote(
  quotationId: string,
  instructions: string,
  userId = 'system',
): Promise<{
  estimate: CostEstimateResult
  diff_summary: string
}> {
  // ── Load quotation ──────────────────────────────────────────────────────────
  const quotation = await db.query.quotations.findFirst({
    where: eq(quotations.id, quotationId),
  })
  if (!quotation) throw new Error(`Quotation ${quotationId} not found`)

  // ── Load associated part ────────────────────────────────────────────────────
  const part = quotation.part_id
    ? await db.query.parts.findFirst({ where: eq(parts.id, quotation.part_id) })
    : null

  // ── Reconstruct drawing analysis from stored AI inference JSON ──────────────
  let drawing_analysis: DrawingAnalysisResult | null = null
  if (part?.ai_inference_json) {
    try {
      drawing_analysis = JSON.parse(part.ai_inference_json) as DrawingAnalysisResult
    } catch {
      drawing_analysis = null
    }
  }

  // ── Parse stored dimensions ─────────────────────────────────────────────────
  let dimensionsJson: DrawingAnalysisResult['dimensions_json'] = null
  if (part?.dimensions_json) {
    try {
      dimensionsJson = JSON.parse(part.dimensions_json)
    } catch {
      dimensionsJson = null
    }
  }

  // ── Build CostInput ─────────────────────────────────────────────────────────
  const costInput: CostInput = {
    quotation_id: quotationId,
    user_id: userId,
    force_regenerate: true,
    additional_context: instructions,
    part: {
      id:                    part?.id ?? quotationId,
      part_name:             part?.part_name ?? 'Unknown Part',
      part_number:           part?.part_number ?? null,
      drawing_number:        part?.drawing_number ?? null,
      commodity_type:        (part?.commodity_type as CommodityType) ?? null,
      material_grade:        part?.material_grade ?? null,
      dimensions_json:       dimensionsJson,
      net_weight_g:          part?.net_weight_g ?? null,
      surface_finish:        part?.surface_finish ?? null,
      tolerance_class:       part?.tolerance_class ?? null,
      manufacturing_process: part?.manufacturing_process ?? null,
    },
    production: {
      supplier_country:        quotation.supplier_country ?? 'DE',
      supplier_currency:       quotation.supplier_currency ?? 'EUR',
      annual_volume:           quotation.annual_volume ?? 1000,
      lot_size:                quotation.lot_size ?? 100,
      lots_per_year:           quotation.lots_per_year ?? 10,
      shifts_per_day:          quotation.shifts_per_day ?? 1,
      annual_production_hours: quotation.annual_production_hours ?? 1760,
      procurement_type:        (quotation.procurement_type as ProcurementType) ?? 'in_house',
      current_cart_price:      quotation.current_cart_price ?? null,
      target_cart_price:       quotation.target_cart_price ?? null,
    },
    drawing_analysis,
    modified_process_steps: null,
    exchange_rate:        quotation.exchange_rate ?? 1,
    exchange_rate_source: quotation.exchange_rate_source ?? 'default',
  }

  // ── Full re-estimate via the single costing pipeline ───────────────────────
  const estimate = await costOnePart(costInput)

  // ── Version snapshot for history ────────────────────────────────────────────
  const versionRows = await db
    .select({ version_number: quoteVersions.version_number })
    .from(quoteVersions)
    .where(eq(quoteVersions.quotation_id, quotationId))
  const nextVersion = versionRows.length > 0
    ? Math.max(...versionRows.map((v) => v.version_number)) + 1
    : (quotation.version ?? 1) + 1

  await db.insert(quoteVersions).values({
    quotation_id:    quotationId,
    version_number:  nextVersion,
    snapshot_json:   JSON.stringify({ estimate }),
    change_summary:  `Full re-estimate via costOnePart. Instructions: ${instructions.slice(0, 200)}`,
    diff_json:       JSON.stringify({ old_cost_eur: quotation.overall_cost_eur, new_cost_eur: estimate.overall_cost_eur }),
    regenerated_by_ai: true,
    ai_instructions: instructions,
  })

  return {
    estimate,
    diff_summary: `Re-estimated with engineer instructions. Overall cost: €${estimate.overall_cost_eur?.toFixed(2) ?? '—'} (was €${quotation.overall_cost_eur?.toFixed(2) ?? '—'}).`,
  }
}

/**
 * Tests the full drawing-upload → AI-analyse → AI-estimate pipeline
 * on the real Rock Arm quote.
 *
 * Since we have no physical drawing file, we create a synthetic DXF
 * spec sheet — the backend sends text-based 3D files directly to Claude
 * which extracts structured part data from the content.
 */
const https  = require('https')
const http   = require('http')
const fs     = require('fs')
const path   = require('path')
const crypto = require('crypto')

const EMAIL        = 'ethonanpasumvalki@gmail.com'
const PASS         = 'Esther96@'
const QUOTATION_ID = '9215912d-d896-46a0-b04a-4fc2b621da50'
const PART_ID      = '4ac696a0-80a5-4fb8-8f85-e5681c63a553'

// ─── Synthetic drawing — DXF extension so the server treats it as text ────────
// Claude will read this as a CAD spec sheet and extract structured fields.
const SYNTHETIC_DXF = `PART SPECIFICATION DRAWING
==========================
Part Name       : Rock Arm
Part Number     : RA-001
Revision        : A

MATERIAL
--------
Grade           : SS303 (Free-Machining Stainless Steel, 303)
Density         : 7.93 g/cm³

DIMENSIONS (in mm)
------------------
Overall Length  : 120.00 mm
Overall Width   :  35.00 mm
Overall Height  :  75.46 mm   (measured; customer-confirmed)
Arm Thickness   :   8.00 mm
Hub Diameter    :  22.00 mm   (turned, H7 fit)
Bore Diameter   :  12.00 mm   (through, H7)
Fillet Radius   :   2.00 mm   (all internal corners)

WEIGHT
------
Net Weight      : 285 g       (calculated from geometry and density)
Gross Weight    : 310 g       (including 8% machining allowance)

MANUFACTURING PROCESS
---------------------
Primary Process : CNC Machining
Operations      : Rough turning → finish turning → 3-axis milling → boring → deburr
Machine Type    : CNC lathe + vertical machining centre

FEATURES
--------
1. Central pivot bore 12 mm Ø, depth 40 mm, tolerance H7
2. Two M6 tapped holes on arm face, 25 mm apart
3. Milled flat 10 mm wide on arm OD
4. Chamfer 1×45° on all external edges
5. Turned boss 22 mm Ø × 20 mm long

TOLERANCES
----------
General         : ISO 2768-m
Bore            : H7 (12 mm Ø)
Hub OD          : h6 (22 mm Ø)
Flatness        : 0.05 mm (mating face)
Parallelism     : 0.08 mm

SURFACE FINISH
--------------
Machined faces  : Ra 1.6 µm
Bore            : Ra 0.8 µm
Unmachined      : Ra 6.3 µm (not applicable — fully machined)

PRODUCTION PARAMETERS
---------------------
Annual Volume   : 1000 pcs/year
Lot Size        : 100 pcs
Supplier Region : Germany (DE)
Procurement     : In-house

NOTES
-----
- No heat treatment required (SS303 used as-machined)
- Passivation per ASTM A967 required after machining
- Part drawing approved by Pepperl+Fuchs engineering 2024-11-15
`

// ─── Helpers ──────────────────────────────────────────────────────────────────

function reqJSON(method, urlPath, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null
    const opts = {
      hostname: 'proqriq.vercel.app',
      path:     '/api' + urlPath,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...(token  ? { 'Authorization': `Bearer ${token}` }           : {}),
      },
    }
    const r = https.request(opts, res => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }) }
        catch { resolve({ status: res.statusCode, body: data }) }
      })
    })
    r.on('error', reject)
    if (payload) r.write(payload)
    r.end()
  })
}

function reqMultipart(urlPath, fileBuffer, fileName, token) {
  return new Promise((resolve, reject) => {
    const boundary = `----FormBoundary${crypto.randomBytes(8).toString('hex')}`
    const header   = Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`
    )
    const footer   = Buffer.from(`\r\n--${boundary}--\r\n`)
    const body     = Buffer.concat([header, fileBuffer, footer])

    const opts = {
      hostname: 'proqriq.vercel.app',
      path:     '/api' + urlPath,
      method:   'POST',
      headers: {
        'Content-Type':   `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.length,
        'Authorization':  `Bearer ${token}`,
      },
    }
    const r = https.request(opts, res => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }) }
        catch { resolve({ status: res.statusCode, body: data }) }
      })
    })
    r.on('error', reject)
    r.write(body)
    r.end()
  })
}

// ─── Main ─────────────────────────────────────────────────────────────────────

;(async () => {
  console.log('=== Drawing Upload + Full AI Estimate Test ===\n')

  // 1. Login
  console.log('1. Logging in…')
  const login = await reqJSON('POST', '/auth/login', { email: EMAIL, password: PASS })
  if (!login.body.success) { console.error('FAIL login:', login.body); process.exit(1) }
  const token = login.body.data.token
  console.log('   OK\n')

  // 2. Upload synthetic drawing for analysis
  console.log('2. Uploading synthetic Rock Arm DXF for drawing analysis…')
  const dxfBuf  = Buffer.from(SYNTHETIC_DXF, 'utf-8')
  const t2start = Date.now()
  const analysisRes = await reqMultipart('/ai/analyse-drawing', dxfBuf, 'rock_arm_ra001.dxf', token)
  console.log(`   HTTP ${analysisRes.status} — ${((Date.now()-t2start)/1000).toFixed(1)}s`)

  if (!analysisRes.body.success) {
    console.error('   FAIL analyse-drawing:', JSON.stringify(analysisRes.body).slice(0, 300))
    process.exit(1)
  }
  const drawingAnalysis = analysisRes.body.data
  console.log(`   part_name            : ${drawingAnalysis.part_name}`)
  console.log(`   material_grade       : ${drawingAnalysis.material_grade}`)
  console.log(`   manufacturing_process: ${drawingAnalysis.manufacturing_process}`)
  console.log(`   dimensions_json      : ${JSON.stringify(drawingAnalysis.dimensions_json)}`)
  console.log(`   net_weight_g         : ${drawingAnalysis.net_weight_g}`)
  console.log(`   tolerance_class      : ${drawingAnalysis.tolerance_class}`)
  console.log(`   surface_finish       : ${drawingAnalysis.surface_finish}`)
  console.log(`   confidence_score     : ${drawingAnalysis.confidence_score}%`)
  console.log(`   feasibility          : ${drawingAnalysis.feasibility}\n`)

  // 3. Fetch quotation for production params
  console.log('3. Fetching quotation…')
  const qRes = await reqJSON('GET', `/quotations/${QUOTATION_ID}`, null, token)
  if (!qRes.body.success) { console.error('FAIL fetch quote:', qRes.body); process.exit(1) }
  const quote = qRes.body.data
  console.log(`   OK — supplier=${quote.supplier_country}, vol=${quote.annual_volume}, lot=${quote.lot_size}\n`)

  // 4. Run AI estimate with drawing analysis populated
  console.log('4. Running AI estimate with full drawing analysis…')
  const t4start = Date.now()

  const estRes = await reqJSON('POST', '/ai/estimate-cost', {
    quotation_id: QUOTATION_ID,
    part: {
      id:                    PART_ID,
      part_name:             drawingAnalysis.part_name  || 'Rock Arm',
      part_number:           drawingAnalysis.part_number || 'RA-001',
      drawing_number:        null,
      commodity_type:        drawingAnalysis.commodity_type || 'cnc_machining',
      material_grade:        drawingAnalysis.material_grade || 'SS303',
      dimensions_json:       drawingAnalysis.dimensions_json,
      net_weight_g:          drawingAnalysis.net_weight_g,
      surface_finish:        drawingAnalysis.surface_finish,
      tolerance_class:       drawingAnalysis.tolerance_class,
      manufacturing_process: drawingAnalysis.manufacturing_process,
    },
    production: {
      supplier_country:        quote.supplier_country        || 'Germany',
      supplier_currency:       quote.supplier_currency       || 'EUR',
      annual_volume:           quote.annual_volume           || 1000,
      lot_size:                quote.lot_size                || 100,
      lots_per_year:           quote.lots_per_year           || 10,
      shifts_per_day:          quote.shifts_per_day          || 1,
      annual_production_hours: quote.annual_production_hours || 1760,
      procurement_type:        quote.procurement_type        || 'in_house',
      current_cart_price:      quote.current_cart_price      || null,
      target_cart_price:       quote.target_cart_price       || null,
    },
    drawing_analysis: drawingAnalysis,
    exchange_rate:        quote.exchange_rate        || 1.0,
    exchange_rate_source: quote.exchange_rate_source || 'default',
    force_regenerate: true,
  }, token)

  const elapsed = ((Date.now() - t4start) / 1000).toFixed(1)
  console.log(`   HTTP ${estRes.status} — ${elapsed}s elapsed\n`)

  if (estRes.body.success) {
    const d = estRes.body.data
    if (d.cost_lines && d.cost_lines.length > 0) {
      console.log('RESULT: PASS — full cost estimate returned')
      console.log(`   confidence_score : ${d.confidence_score}%`)
      console.log(`   kb_coverage_pct  : ${d.kb_coverage_pct}%`)
      console.log(`   overall_cost_eur : €${d.overall_cost_eur?.toFixed(2)}`)
      console.log(`   final_price_eur  : €${d.final_price_eur?.toFixed(2)}`)
      console.log(`   one_time_cost_eur: €${d.one_time_cost_eur?.toFixed(2)}`)
      console.log(`   cost_lines       : ${d.cost_lines.length}`)
      console.log(`   cycle_time_steps : ${d.cycle_time_steps?.length ?? 0}`)
      console.log(`   material_lines   : ${d.material_breakdowns?.length ?? 0}`)
      console.log(`   value_engineering: ${d.value_engineering?.length ?? 0} suggestions`)
      console.log('\n   Cost breakdown:')
      d.cost_lines.forEach(l =>
        console.log(`     [${l.source_tier}] ${l.category.padEnd(14)} ${l.label.padEnd(32)} €${(l.value_eur ?? 0).toFixed(2).padStart(8)}${l.is_one_time ? '  (one-time)' : ''}`)
      )
      if (d.material_breakdowns?.length) {
        console.log('\n   Material:')
        d.material_breakdowns.forEach(m =>
          console.log(`     ${m.material_name} ${m.material_grade || ''} — ${m.quantity_kg ?? '?'}kg @ €${m.price_per_kg_eur ?? '?'}/kg → €${(m.total_cost_eur ?? 0).toFixed(2)}`)
        )
      }
      if (d.value_engineering?.length) {
        console.log('\n   Value Engineering:')
        d.value_engineering.forEach(v =>
          console.log(`     • ${v.suggestion} (save €${v.saving_eur?.toFixed(2) ?? '?'} / ${v.saving_pct?.toFixed(1) ?? '?'}%)`)
        )
      }
    } else if (d.clarification_questions?.length) {
      console.log('RESULT: LOW CONFIDENCE — still needs clarification')
      console.log(`   confidence_score: ${d.confidence_score}%`)
      d.clarification_questions.forEach((q, i) => console.log(`   ${i+1}. ${q}`))
    } else {
      console.log('RESULT: UNEXPECTED')
      console.log(JSON.stringify(d).slice(0, 400))
    }
  } else {
    console.log('RESULT: FAIL')
    console.log(`   error      : ${estRes.body.error}`)
    console.log(`   error_code : ${estRes.body.error_code}`)
  }
})().catch(e => { console.error('Uncaught:', e); process.exit(1) })

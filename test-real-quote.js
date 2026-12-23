/**
 * Tests the AI estimate on the REAL saved quote.
 * Usage:  node test-real-quote.js <email> <password> [quotation_id]
 * Default quotation_id: 9215912d-d896-46a0-b04a-4fc2b621da50
 */
const https = require('https')

const BASE          = 'https://proqriq.vercel.app/api'
const EMAIL         = process.argv[2]
const PASS          = process.argv[3]
const QUOTATION_ID  = process.argv[4] || '9215912d-d896-46a0-b04a-4fc2b621da50'

if (!EMAIL || !PASS) {
  console.error('Usage: node test-real-quote.js <email> <password> [quotation_id]')
  process.exit(1)
}

function req(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null
    const opts = {
      hostname: 'proqriq.vercel.app',
      path:     '/api' + path,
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

;(async () => {
  console.log(`=== Real Quote AI Estimate Test ===`)
  console.log(`Quote ID: ${QUOTATION_ID}\n`)

  // 1. Login
  console.log('1. Logging in…')
  const login = await req('POST', '/auth/login', { email: EMAIL, password: PASS })
  if (!login.body.success) {
    console.error('   FAIL login:', login.body.error)
    process.exit(1)
  }
  const token = login.body.data.token
  console.log(`   OK — logged in as ${EMAIL}\n`)

  // 2. Fetch quotation
  console.log('2. Fetching quotation…')
  const qRes = await req('GET', `/quotations/${QUOTATION_ID}`, null, token)
  if (!qRes.body.success) {
    console.error('   FAIL fetch quotation:', qRes.body.error)
    process.exit(1)
  }
  const quote = qRes.body.data
  console.log(`   OK — quote type=${quote.quote_type}, part_id=${quote.part_id}\n`)

  // 3. Fetch part
  console.log('3. Fetching part…')
  const pRes = await req('GET', `/parts/${quote.part_id}`, null, token)
  if (!pRes.body.success) {
    console.error('   FAIL fetch part:', pRes.body.error)
    process.exit(1)
  }
  const part = pRes.body.data
  console.log(`   OK — ${part.part_name} | material=${part.material_grade} | process=${part.manufacturing_process}`)
  console.log(`   dimensions=${JSON.stringify(part.dimensions_json)} | weight=${part.net_weight_g}g`)
  console.log(`   drawing_analysis=${part.ai_inference_json ? 'YES' : 'NO'}\n`)

  // 4. Run AI estimate
  console.log('4. Running AI estimate (may take 15-60s)…')
  const start = Date.now()

  const estRes = await req('POST', '/ai/estimate-cost', {
    quotation_id: QUOTATION_ID,
    part: {
      id:                    part.id,
      part_name:             part.part_name,
      part_number:           part.part_number ?? null,
      drawing_number:        part.drawing_number ?? null,
      commodity_type:        part.commodity_type ?? null,
      material_grade:        part.material_grade ?? null,
      dimensions_json:       part.dimensions_json ?? null,
      net_weight_g:          part.net_weight_g ?? null,
      surface_finish:        part.surface_finish ?? null,
      tolerance_class:       part.tolerance_class ?? null,
      manufacturing_process: part.manufacturing_process ?? null,
    },
    production: {
      supplier_country:         quote.supplier_country        ?? 'Germany',
      supplier_currency:        quote.supplier_currency       ?? 'EUR',
      annual_volume:            quote.annual_volume           ?? 1000,
      lot_size:                 quote.lot_size                ?? 100,
      lots_per_year:            quote.lots_per_year           ?? 10,
      shifts_per_day:           quote.shifts_per_day          ?? 1,
      annual_production_hours:  quote.annual_production_hours ?? 1760,
      procurement_type:         quote.procurement_type        ?? 'in_house',
      current_cart_price:       quote.current_cart_price      ?? null,
      target_cart_price:        quote.target_cart_price       ?? null,
    },
    drawing_analysis:  part.ai_inference_json ?? null,
    exchange_rate:     quote.exchange_rate     ?? 1.0,
    exchange_rate_source: quote.exchange_rate_source ?? 'default',
    force_regenerate:  true,
  }, token)

  const elapsed = ((Date.now() - start) / 1000).toFixed(1)
  console.log(`   HTTP ${estRes.status} — ${elapsed}s elapsed\n`)

  if (estRes.body.success) {
    const d = estRes.body.data
    if (d.cost_lines && d.cost_lines.length > 0) {
      console.log('RESULT: PASS — cost estimate returned')
      console.log(`   confidence_score : ${d.confidence_score}%`)
      console.log(`   kb_coverage_pct  : ${d.kb_coverage_pct}%`)
      console.log(`   overall_cost_eur : €${d.overall_cost_eur?.toFixed(2)}`)
      console.log(`   final_price_eur  : €${d.final_price_eur?.toFixed(2)}`)
      console.log(`   cost_lines       : ${d.cost_lines.length}`)
      console.log(`   cycle_time_steps : ${d.cycle_time_steps?.length ?? 0}`)
      console.log(`   material_lines   : ${d.material_breakdowns?.length ?? 0}`)
      console.log(`   value_engineering: ${d.value_engineering?.length ?? 0} suggestions`)
      if (d.assumptions?.length) {
        console.log(`   assumptions      : ${d.assumptions.length}`)
        d.assumptions.forEach(a => console.log(`     • ${a.param_name}: ${a.value_used}`))
      }
      console.log('\n   Cost lines:')
      d.cost_lines.forEach(l => console.log(`     ${l.category.padEnd(14)} ${l.label.padEnd(30)} €${l.value_eur?.toFixed(2).padStart(8)}  tier=${l.source_tier}`))
    } else if (d.clarification_questions?.length) {
      console.log('RESULT: LOW CONFIDENCE — clarification questions returned')
      console.log(`   confidence_score: ${d.confidence_score}%`)
      console.log(`   questions (${d.clarification_questions.length}):`)
      d.clarification_questions.forEach((q, i) => console.log(`     ${i+1}. ${q}`))
    } else {
      console.log('RESULT: UNEXPECTED — success but no cost_lines or questions')
      console.log('   body:', JSON.stringify(d).slice(0, 400))
    }
  } else {
    console.log('RESULT: FAIL')
    console.log(`   error      : ${estRes.body.error}`)
    console.log(`   error_code : ${estRes.body.error_code}`)
  }
})().catch(e => { console.error('Uncaught:', e); process.exit(1) })

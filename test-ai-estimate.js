/**
 * Tests whether the AI estimate endpoint actually works end-to-end.
 * Registers a fresh test account, creates a quotation, runs the estimate.
 */
const https = require('https')

const BASE = 'https://proqriq.vercel.app/api'
const EMAIL = `aitest_${Date.now()}@proqriq.test`
const PASS = 'AITest2024!Test'

function req(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null
    const opts = {
      hostname: 'proqriq.vercel.app',
      path: '/api' + path,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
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
  console.log('=== AI Estimate End-to-End Test ===\n')

  // 1. Register
  console.log('1. Registering test account…')
  const reg = await req('POST', '/auth/register', {
    email: EMAIL, password: PASS, full_name: 'AI Test User'
  })
  if (!reg.body.success) {
    console.error('   FAIL register:', reg.body.error)
    process.exit(1)
  }
  const token = reg.body.data.token
  console.log('   OK — token acquired\n')

  // 2. Create a part
  console.log('2. Creating part…')
  const partRes = await req('POST', '/parts', {
    part_name: 'Test Bracket',
    part_number: 'TST-001',
    drawing_number: null,
    commodity_type: 'cnc_machining',
    material_grade: 'DC01 Mild Steel',
    dimensions_json: { length_mm: 150, width_mm: 80, thickness_mm: 2 },
    net_weight_g: 180,
    surface_finish: 'Zinc plated',
    tolerance_class: 'ISO 2768-m',
    manufacturing_process: 'CNC Machining',
    drawing_path: null,
  }, token)
  if (!partRes.body.success) {
    console.error('   FAIL create part:', partRes.body.error, JSON.stringify(partRes.body).slice(0, 300))
    process.exit(1)
  }
  const partId = partRes.body.data.id
  console.log('   OK — part', partId, '\n')

  // 3. Create a quotation
  console.log('3. Creating quotation…')
  const qRes = await req('POST', '/quotations', {
    quote_type: 'individual',
    part_id: partId,
    supplier_country: 'Germany',
    supplier_currency: 'EUR',
    annual_volume: 1000,
    lot_size: 100,
    lots_per_year: 10,
    shifts_per_day: 1,
    annual_production_hours: 1760,
    procurement_type: 'in_house',
  }, token)
  if (!qRes.body.success) {
    console.error('   FAIL create quotation:', qRes.body.error, JSON.stringify(qRes.body).slice(0, 300))
    process.exit(1)
  }
  const quotationId = qRes.body.data.id
  console.log('   OK — quotation', quotationId, '\n')

  // 4. Run AI estimate
  console.log('4. Running AI estimate (may take 30-120s)…')
  const start = Date.now()

  const estRes = await req('POST', '/ai/estimate-cost', {
    quotation_id: quotationId,
    part: {
      id: partId,
      part_name: 'Test Bracket',
      part_number: 'TST-001',
      drawing_number: null,
      commodity_type: 'Sheet Metal',
      material_grade: 'DC01 Mild Steel',
      dimensions_json: { length_mm: 150, width_mm: 80, thickness_mm: 2 },
      net_weight_g: 180,
      surface_finish: 'Zinc plated',
      tolerance_class: 'ISO 2768-m',
      manufacturing_process: 'Stamping',
    },
    production: {
      supplier_country: 'Germany',
      supplier_currency: 'EUR',
      annual_volume: 1000,
      lot_size: 100,
      lots_per_year: 10,
      shifts_per_day: 1,
      annual_production_hours: 1760,
      procurement_type: 'in_house',
      current_cart_price: null,
      target_cart_price: null,
    },
    drawing_analysis: null,
    exchange_rate: 1.0,
    exchange_rate_source: 'default',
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
      console.log(`   cost_lines       : ${d.cost_lines.length}`)
      console.log(`   value_engineering: ${d.value_engineering?.length ?? 0} suggestions`)
    } else if (d.clarification_questions?.length) {
      console.log('RESULT: LOW CONFIDENCE — clarification questions returned')
      console.log(`   confidence_score: ${d.confidence_score}%`)
      console.log(`   questions: ${d.clarification_questions.length}`)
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

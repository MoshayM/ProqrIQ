/**
 * End-to-end test: create part → quotation → AI estimate via browser fetch, verify all 4 panels.
 */
const { chromium } = require('playwright')
const https = require('https')

const BASE = 'https://proqriq.vercel.app'
const OUT  = 'D:/project/ProqrIQ'

function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null
    const opts = {
      hostname: 'proqriq.vercel.app', path, method,
      headers: {
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(token ? { 'Authorization': 'Bearer ' + token } : {}),
      },
    }
    const req = https.request(opts, res => {
      let buf = ''
      res.on('data', d => buf += d)
      res.on('end', () => { try { resolve(JSON.parse(buf)) } catch { resolve({ _raw: buf.slice(0,300) }) } })
    })
    req.on('error', reject)
    if (data) req.write(data)
    req.end()
  })
}
const post = (p, b, t) => request('POST', p, b, t)

;(async () => {
  // ── 1. Login ───────────────────────────────────────────────────────────────
  const login = await post('/api/auth/login', { email: 'admin@autoquote.com', password: 'AutoQuote2024!' })
  const token = login?.data?.token
  if (!token) { console.log('Login failed:', JSON.stringify(login)); process.exit(1) }
  console.log('✓ Logged in')

  // ── 2. Create part with full USER-CONFIRMED data ───────────────────────────
  const partResp = await post('/api/parts', {
    part_name:             'CNC Shaft Flange D160',
    part_number:           'TEST-SF-002',
    drawing_number:        'DRW-2024-SF-002',
    commodity_type:        'cnc_machining',
    material_grade:        '1.4301',
    dimensions_json:       { l_mm: 180, w_mm: 180, h_mm: 45, diameter_mm: 160, thickness_mm: null },
    net_weight_g:          780,  // USER CONFIRMED in Step 2
    surface_finish:        'Ra 1.6 μm bore, Ra 3.2 μm face',
    tolerance_class:       'ISO 2768-m; H7 on bores',
    manufacturing_process: 'CNC turning + 3-axis milling',
  }, token)
  if (!partResp?.data?.id) {
    console.log('Part creation failed:', JSON.stringify(partResp).slice(0,400)); process.exit(1)
  }
  const partId = partResp.data.id
  console.log(`✓ Part created: ${partId}`)

  // ── 3. Create quotation ────────────────────────────────────────────────────
  const qResp = await post('/api/quotations', {
    part_id:              partId,
    supplier_country:     'DE',
    supplier_currency:    'EUR',
    annual_volume:        2000,
    lot_size:             200,
    lots_per_year:        10,
    shifts_per_day:       2,
    annual_production_hours: 3520,
    procurement_type:     'in_house',
    exchange_rate:        1.0,
    exchange_rate_source: 'fixed',
  }, token)
  if (!qResp?.data?.id) {
    console.log('Quotation creation failed:', JSON.stringify(qResp).slice(0,400)); process.exit(1)
  }
  const quotationId = qResp.data.id
  console.log(`✓ Quotation created: ${quotationId}`)

  // ── 4. Browser fetch for AI estimate (avoids HTTPS timeout) ────────────────
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(tok => localStorage.setItem('aq_token', tok), token)

  console.log('Calling estimate-cost from browser (timeout=240s)...')
  const estimateResult = await page.evaluate(async ({ base, quotationId, partId, token }) => {
    const res = await fetch(`${base}/api/ai/estimate-cost`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({
        quotation_id: quotationId,
        part: {
          id: partId,
          part_name: 'CNC Shaft Flange D160',
          part_number: 'TEST-SF-002',
          commodity_type: 'cnc_machining',
          material_grade: '1.4301',
          dimensions_json: { l_mm: 180, w_mm: 180, h_mm: 45, diameter_mm: 160, thickness_mm: null },
          net_weight_g: 780,
          surface_finish: 'Ra 1.6 μm bore, Ra 3.2 μm face',
          tolerance_class: 'ISO 2768-m; H7 on bores',
          manufacturing_process: 'CNC turning + 3-axis milling',
        },
        production: {
          supplier_country: 'DE',
          supplier_currency: 'EUR',
          annual_volume: 2000,
          lot_size: 200,
          lots_per_year: 10,
          shifts_per_day: 2,
          annual_production_hours: 3520,
          procurement_type: 'in_house',
        },
        drawing_analysis: {
          part_name: 'CNC Shaft Flange D160',
          commodity_type: 'cnc_machining',
          material_grade: '1.4301',
          manufacturing_process: 'CNC turning + 3-axis milling',
          surface_finish: 'Ra 1.6',
          tolerance_class: 'ISO 2768-m',
          dimensions_json: { l_mm: 180, w_mm: 180, h_mm: 45, diameter_mm: 160, thickness_mm: null },
          net_weight_g: 780,
          feasibility: 'feasible',
          feasibility_notes: 'Standard CNC operations, all features achievable',
          inferred_process_steps: [
            { step_number: 1, process_name: 'Face turning OD', machine_model: 'CNC Lathe', notes: null },
            { step_number: 2, process_name: 'Bore H7 ID', machine_model: 'CNC Lathe', notes: null },
            { step_number: 3, process_name: '3-axis VMC milling', machine_model: 'VMC', notes: null },
            { step_number: 4, process_name: 'Drilling bolt circle', machine_model: 'VMC', notes: null },
          ],
          feature_feasibility_checks: [
            { feature: 'OD turning Ø160h6', type: 'turning', dimension: 'Ø160 h6',
              status: 'feasible', reason: 'Standard OD turning on CNC lathe',
              process_impact: 'Finish turning pass ~4 min' },
            { feature: 'Central bore Ø80H7', type: 'boring', dimension: 'Ø80 H7 depth 45mm',
              status: 'feasible', reason: 'H7 achievable with boring bar',
              process_impact: 'Rough bore + finish bore ~6 min' },
            { feature: '8× M10 bolt circle', type: 'drilling', dimension: 'M10×1.5 depth 20mm on PCD Ø130',
              status: 'feasible', reason: 'Standard drilling + tapping on VMC',
              process_impact: 'Drill + tap 8 holes ~8 min' },
            { feature: 'Face flatness 0.02mm', type: 'milling', dimension: '0.02mm over Ø180 face',
              status: 'marginal', reason: 'Needs precision face milling or grinding',
              process_impact: 'Extra finish pass ~3 min' },
          ],
          confidence_score: 88,
        },
        exchange_rate: 1.0,
        exchange_rate_source: 'fixed',
        force_regenerate: false,
      }),
    })
    const json = await res.json()
    return { status: res.status, json }
  }, { base: BASE, quotationId, partId, token })

  const e = estimateResult?.json?.data
  console.log('\n── AI Estimate Response ──')
  if (!e) {
    console.log('HTTP', estimateResult?.status)
    console.log(JSON.stringify(estimateResult?.json).slice(0,500))
  } else {
    console.log('  confidence_score :', e.confidence_score)
    console.log('  overall_cost_eur :', e.overall_cost_eur)
    console.log('  weight_calc      :', e.weight_calc
      ? `✓ method=${e.weight_calc.method} net=${e.weight_calc.net_weight_g}g volume=${e.weight_calc.volume_cm3}cm³`
      : 'NULL ❌')
    console.log('  feasibility_checks:', (e.feasibility_checks?.length || 0) > 0
      ? `✓ ${e.feasibility_checks.length} features`
      : '0 ❌')
    if (e.feasibility_checks?.length) {
      for (const f of e.feasibility_checks) {
        console.log(`    [${f.status}] ${f.feature} — ${f.reason?.slice(0,60)}`)
      }
    }
    console.log('  cycle_time_steps :', e.cycle_time_steps?.length ?? 0)
    for (const s of e.cycle_time_steps ?? []) {
      const mp = s.machining_params
      const mrb = s.machine_rate_basis
      console.log(`    step ${s.step_number} ${s.process_name}:`,
        mp ? `mp=✓[${mp.category ?? ''}/${mp.subtype ?? ''}]` : 'mp=❌',
        mrb ? `mrb=✓(€${mrb.computed_machine_rate_eur_hr}/hr)` : 'mrb=❌')
    }
  }

  // ── 5. Reload page — verify panels persist (key test) ─────────────────────
  console.log('\nReloading page to test persistence...')
  await page.goto(`${BASE}/quotes/new?resume=${quotationId}`, { waitUntil: 'networkidle', timeout: 45000 })
  // Wait for the stepper to appear (confirms React app rendered)
  await page.waitForSelector('[class*="Step"]', { timeout: 20000 }).catch(() => null)
  await page.waitForTimeout(3000)

  // Resume goes to Step 5 when cost_lines exist — navigate back to Step 4 to see the panels
  const stepFourBtn = page.locator('text=Estimate').first()
  if (await stepFourBtn.isVisible().catch(() => false)) {
    console.log('Navigating back to Step 4 (Estimate)...')
    await stepFourBtn.click()
    await page.waitForTimeout(1500)
  }

  await page.screenshot({ path: `${OUT}/new-quote-result.png`, fullPage: true })
  console.log('📸 new-quote-result.png')

  // ── 6. Panel visibility check ──────────────────────────────────────────────
  const panels = [
    { label: 'Weight Calculation Basis', text: 'Weight Calculation Basis' },
    { label: 'Feature Feasibility',      text: 'Feature Feasibility' },
    { label: 'Machining Parameters',     text: 'Machining Parameters' },
    { label: 'Machine Rate Basis',       text: 'Machine Rate Basis' },
  ]
  console.log('\n── Panel visibility after reload ──')
  let allOk = true
  for (const { label, text } of panels) {
    const vis = await page.locator(`text=${text}`).first().isVisible().catch(() => false)
    console.log(`  ${vis ? '✓' : '✗'} ${label}`)
    if (!vis) allOk = false
  }

  // Check "User confirmed" badge
  const userConfirmed = await page.locator('text=User confirmed').isVisible().catch(() => false)
  console.log(`  ${userConfirmed ? '✓' : '✗'} "User confirmed" badge`)

  // Screenshot the breakdown card
  const breakdown = page.locator('.rounded-xl.border.overflow-hidden').first()
  if (await breakdown.isVisible().catch(() => false)) {
    await breakdown.scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    await breakdown.screenshot({ path: `${OUT}/new-quote-breakdown.png` })
    console.log('📸 new-quote-breakdown.png')
  }

  await browser.close()
  console.log(`\n${allOk && userConfirmed ? '✅ ALL PANELS PASS' : '⚠ Some panels missing'}`)
  console.log(`Test quote: ${BASE}/quotes/new?resume=${quotationId}`)
})()

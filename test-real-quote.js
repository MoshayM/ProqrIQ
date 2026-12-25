/**
 * Real end-to-end quote consistency test — uses STORED data, no AI call.
 * Tests that the last estimate's data satisfies all calculation invariants.
 *
 * Usage:  node test-real-quote.js [email] [password] [quotation_id]
 */
const https = require('https')

const BASE  = 'https://proqriq.vercel.app'
const EMAIL = process.argv[2] || 'admin@autoquote.com'
const PASS  = process.argv[3] || 'AutoQuote2024!'
const QUOTATION_ID = process.argv[4] || null

let results = []
function pass(t, detail = '') { results.push({ t, s: 'PASS', detail }); console.log(`  ✓ ${t}${detail ? ' — ' + detail : ''}`) }
function fail(t, m = '')      { results.push({ t, s: 'FAIL', m });       console.log(`  ✗ ${t}${m ? ': ' + m : ''}`) }
function info(msg)             { console.log(`  ~ ${msg}`) }
function f2(n) { return typeof n === 'number' ? n.toFixed(2) : '?' }

function req(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null
    const opts = {
      hostname: 'proqriq.vercel.app',
      path:     '/api' + path,
      method,
      timeout:  30_000,
      headers: {
        'Content-Type': 'application/json',
        ...(payload && { 'Content-Length': Buffer.byteLength(payload) }),
        ...(token   && { 'Authorization': `Bearer ${token}` }),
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
    r.on('timeout', () => r.destroy(new Error('Request timed out')))
    r.on('error', reject)
    if (payload) r.write(payload)
    r.end()
  })
}

;(async () => {
  console.log('\n════════════════════════════════════════════════')
  console.log('  ProqrIQ Real Quote — Stored-Data Consistency')
  console.log('════════════════════════════════════════════════\n')

  // ── 1. Login ──────────────────────────────────────────────────────────────────
  console.log('══ Authentication ══')
  const loginRes = await req('POST', '/auth/login', { email: EMAIL, password: PASS })
  if (!loginRes.body?.success) { console.error('FATAL: login failed:', loginRes.body?.error); process.exit(1) }
  const token = loginRes.body.data.token
  pass('Login', EMAIL)

  // ── 2. Pick a quotation with stored cost data ─────────────────────────────────
  console.log('\n══ Quotation ══')
  let quotationId = QUOTATION_ID
  if (!quotationId) {
    const listRes = await req('GET', '/quotations?limit=20', null, token)
    const raw = listRes.body?.data
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.data) ? raw.data : [])
    const withCost = list.find(q => q.overall_cost_eur > 0 && !q.deleted_at)
    if (!withCost) { console.error('No estimated quotations found — run a quote in the app first.'); process.exit(1) }
    quotationId = withCost.id
    info(`Picked quotation ${quotationId} — €${f2(withCost.overall_cost_eur)} (${withCost.quote_type})`)
  }

  // ── 3. Load full quote data (single call, all sub-tables returned) ────────────
  console.log('\n══ Loading Stored Data ══')
  const qRes = await req('GET', `/quotations/${quotationId}`, null, token)
  if (!qRes.body?.success) { console.error('FATAL: quote fetch failed:', qRes.body?.error); process.exit(1) }
  const d = qRes.body.data

  const lotSize       = d.lot_size ?? 100
  const costLines_all = d.cost_lines       ?? []
  const steps         = d.cycle_time_steps ?? []
  const matBreaks     = d.material_breakdowns ?? []
  const oh            = d.overhead_detail

  info(`lot_size=${lotSize} | cost_lines=${costLines_all.length} | steps=${steps.length} | overhead_detail=${oh ? 'present' : 'absent'}`)

  if (costLines_all.length === 0) {
    console.error('No cost lines stored — quote has not been estimated yet.')
    process.exit(1)
  }

  // Helper: get value from either normalised (value_eur) or raw (cost_eur) field
  const val = l => l.value_eur ?? l.cost_eur ?? 0

  const nonOT = costLines_all.filter(l => !l.is_one_time)
  const oneTime = costLines_all.filter(l => l.is_one_time)

  // ── 4. Print stored cost lines ────────────────────────────────────────────────
  console.log('\n══ Stored Cost Lines ══')
  for (const l of costLines_all) {
    const ot = l.is_one_time ? ' [one-time]' : ''
    const lbl = (l.label || l.sub_item || '').padEnd(30)
    console.log(`  ${(l.category || '').padEnd(14)} ${lbl} €${f2(val(l)).padStart(8)}  T${l.source_tier ?? '?'}${ot}`)
  }

  // ── 5. Print cycle time steps ─────────────────────────────────────────────────
  if (steps.length) {
    console.log('\n══ Cycle Time Steps (stored) ══')
    for (const s of steps) {
      const mach = s.machine_rate_eur_hr ?? s.machine_rate_per_hr ?? 0
      const lab  = s.labour_rate_eur_hr  ?? s.labour_rate_per_hr  ?? 0
      const ctSec = s.cycle_time_sec ?? 0
      const setup = s.setup_time_min ?? s.machine_setup_time_min ?? 0
      const prodCost = (mach + lab) * ctSec / 3600
      const setupPerPart = lotSize > 0 ? (mach + lab) * setup / 60 / lotSize : 0
      console.log(`  Step ${s.step_number}: ${(s.process_name || '').padEnd(26)}` +
        ` CT=${f2(ctSec)}s  setup=${f2(setup)}min  mach=€${f2(mach)}/hr  lab=€${f2(lab)}/hr` +
        `  → prod=€${f2(prodCost)}  setup/part=€${f2(setupPerPart)}`)
    }
  }

  // ── 6. Calculation consistency checks ─────────────────────────────────────────
  console.log('\n══ Calculation Consistency Checks ══')

  // Helper: resolve normalised field names from either source
  const ctSec   = s => s.cycle_time_sec ?? 0
  const machRate = s => s.machine_rate_eur_hr ?? s.machine_rate_per_hr ?? 0
  const labRate  = s => s.labour_rate_eur_hr  ?? s.labour_rate_per_hr  ?? 0
  const setupMin = s => s.setup_time_min ?? s.machine_setup_time_min ?? 0

  // 6a. overall_cost_eur + one_time_cost_eur ≈ Σ(all cost_lines)
  //     Robust even when is_one_time was not persisted (old estimates)
  const sumAll = costLines_all.reduce((s, l) => s + val(l), 0)
  const expectedSum = (d.overall_cost_eur ?? 0) + (d.one_time_cost_eur ?? 0)
  const overallDelta = Math.abs(sumAll - expectedSum)
  if (overallDelta < 0.02)
    pass('Σ(all lines) = overall_cost_eur + one_time_cost_eur', `€${f2(sumAll)} ✓`)
  else
    fail('Σ(all lines) = overall_cost_eur + one_time_cost_eur', `Σ=€${f2(sumAll)} vs expected=€${f2(expectedSum)} (Δ=€${f2(overallDelta)})`)

  // 6b. CT-computed production mfg + setup ≈ recurring manufacturing lines total
  //     Use is_one_time flag when present; fall back to inferring recurring mfg
  //     from overall_cost_eur − mat − sd − oh (robust for old data without is_one_time).
  const ctProductionMfg = steps.reduce((s, step) => {
    const rate = machRate(step) + labRate(step)
    return s + rate * ctSec(step) / 3600
  }, 0)
  const setupTotalPerPart = steps.reduce((s, step) => {
    const rate = machRate(step) + labRate(step)
    return s + (lotSize > 0 ? rate * setupMin(step) / 60 / lotSize : 0)
  }, 0)
  const ctWithSetup = ctProductionMfg + setupTotalPerPart

  // Determine recurring mfg total: prefer is_one_time if stored, else infer from overall
  const hasIsOneTime = costLines_all.some(l => l.is_one_time === true)
  const matLineTotRaw = costLines_all.filter(l => l.category === 'material' && !l.is_one_time).reduce((s, l) => s + val(l), 0)
  const sdTotalRaw    = costLines_all.filter(l => l.category === 'special_direct' && !l.is_one_time).reduce((s, l) => s + val(l), 0)
  const ohLineRaw     = costLines_all.find(l => l.category === 'overheads' && !l.is_one_time)
  const ohLineTot     = ohLineRaw ? val(ohLineRaw) : 0
  // Recurring mfg = overall_cost_eur − mat − sd − oh (derived, robust)
  const mfgLinesTotal = (d.overall_cost_eur ?? 0) - matLineTotRaw - sdTotalRaw - ohLineTot

  if (mfgLinesTotal > 0) {
    const mfgDelta = Math.abs(ctWithSetup - mfgLinesTotal)
    if (mfgDelta < 0.20)
      pass('production CT + setup/part ≈ recurring mfg cost', `CT=€${f2(ctProductionMfg)} + setup=€${f2(setupTotalPerPart)} = €${f2(ctWithSetup)} ≈ €${f2(mfgLinesTotal)}`)
    else
      fail('production CT + setup/part ≈ recurring mfg cost',
        `CT=€${f2(ctProductionMfg)} + setup=€${f2(setupTotalPerPart)} = €${f2(ctWithSetup)} vs mfg=€${f2(mfgLinesTotal)} (Δ=€${f2(mfgDelta)})\n      → Re-estimate via app to apply setup-separation fix`)
  } else {
    info('Recurring mfg inferred as ≤0 — skipping CT check')
  }
  if (!hasIsOneTime) info('is_one_time not stored in DB for this quote — using derived mfg total (run re-estimate to persist)')

  // 6c. Overhead line == production CT cost × (oh+burden+qc)%
  const ohLine = nonOT.find(l => l.category === 'overheads')
  if (oh && ohLine) {
    const expectedOh = ctProductionMfg * (oh.overhead_pct + oh.burden_pct + oh.qc_pct) / 100
    const ohDelta    = Math.abs(val(ohLine) - expectedOh)
    if (ohDelta < 0.05)
      pass('overhead line = production CT × (oh+burden+qc)%',
        `€${f2(val(ohLine))} = €${f2(ctProductionMfg)} × ${oh.overhead_pct + oh.burden_pct + oh.qc_pct}%`)
    else
      fail('overhead line = production CT × (oh+burden+qc)%',
        `overhead=€${f2(val(ohLine))} expected=€${f2(expectedOh)} (Δ=€${f2(ohDelta)})`)

    // 6d. overhead_detail.base_cost_eur == production CT cost
    const baseDelta = Math.abs((oh.base_cost_eur ?? 0) - ctProductionMfg)
    if (baseDelta < 0.05)
      pass('overhead_detail.base_cost_eur = production CT cost', `€${f2(oh.base_cost_eur)}`)
    else
      fail('overhead_detail.base_cost_eur = production CT cost',
        `base=€${f2(oh.base_cost_eur)} vs CT=€${f2(ctProductionMfg)} (Δ=€${f2(baseDelta)})`)
  } else {
    info(`overhead_detail=${!!oh}  overhead line=${!!ohLine} — skipping overhead checks`)
  }

  // 6e. Material line ≈ material_breakdown formula
  const matLineTot     = matLineTotRaw  // already computed above
  const matFormulaTot  = matBreaks.reduce((s, mb) => {
    const qty   = mb.quantity_kg ?? mb.weight_per_part_kg ?? 0
    const price = mb.price_per_kg_eur ?? 0
    const scrap  = mb.scrap_pct ?? ((mb.scrap_factor != null ? (mb.scrap_factor - 1) * 100 : 5))
    if (qty > 0 && price > 0) {
      const gross = qty * (1 + scrap / 100)
      return s + gross * price
    }
    return s + (mb.total_cost_eur ?? mb.cost_per_part_eur ?? 0)
  }, 0)
  if (matLineTot > 0 && matFormulaTot > 0) {
    const matDelta = Math.abs(matLineTot - matFormulaTot)
    if (matDelta < 0.05)
      pass('Material line ≈ material_breakdown formula', `€${f2(matLineTot)} ≈ €${f2(matFormulaTot)}`)
    else
      fail('Material line ≈ material_breakdown formula', `line=€${f2(matLineTot)} formula=€${f2(matFormulaTot)} (Δ=€${f2(matDelta)})`)
  }

  // 6f. UI directTotal matches overall_cost_eur
  //     UI: matTotal + (ctProd + setup + tooling) + sdTotal + (ctProd × oh%)
  const sdTotal      = sdTotalRaw  // already computed above
  const ohPctTotal   = oh ? oh.overhead_pct + oh.burden_pct + oh.qc_pct : 0
  const ohTotalUI    = ctProductionMfg * ohPctTotal / 100
  const uiDirectTotal = matLineTot + ctWithSetup + sdTotal + ohTotalUI
  const uiDelta       = Math.abs(uiDirectTotal - (d.overall_cost_eur ?? 0))
  if (uiDelta < 0.50)
    pass('UI directTotal ≈ overall_cost_eur (Δ < €0.50)',
      `UI=€${f2(uiDirectTotal)} DB=€${f2(d.overall_cost_eur)} (Δ=€${f2(uiDelta)})`)
  else
    fail('UI directTotal ≈ overall_cost_eur (Δ < €0.50)',
      `UI=€${f2(uiDirectTotal)} DB=€${f2(d.overall_cost_eur)} (Δ=€${f2(uiDelta)}) — user would see mismatch; run fresh estimate`)

  // ── 7. Cost Summary ───────────────────────────────────────────────────────────
  console.log('\n══ Cost Summary ══')
  console.log(`  Material              €${f2(matLineTot)}`)
  console.log(`  Production CT cost    €${f2(ctProductionMfg)}`)
  console.log(`  Setup / part          €${f2(setupTotalPerPart)}  (÷ ${lotSize} pcs)`)
  console.log(`  Manufacturing total   €${f2(ctWithSetup)}  (CT + setup)`)
  console.log(`  Recurring mfg (DB)    €${f2(mfgLinesTotal)}`)
  console.log(`  Special direct        €${f2(sdTotal)}`)
  if (oh) console.log(`  Overhead (${oh.overhead_pct}+${oh.burden_pct}+${oh.qc_pct}%)  €${f2(ohTotalUI)}  [base=production CT €${f2(ctProductionMfg)}]`)
  console.log(`  ─────────────────────────────────`)
  console.log(`  UI directTotal        €${f2(uiDirectTotal)}`)
  console.log(`  DB overall_cost_eur   €${f2(d.overall_cost_eur)}`)
  console.log(`  Delta                 €${f2(uiDelta)}  ${uiDelta < 0.50 ? '✓ MATCH' : '✗ MISMATCH'}`)
  if (oneTime.length) console.log(`  One-time (NRE)        €${f2(oneTime.reduce((s, l) => s + val(l), 0))}`)
  console.log(`  lot_size              ${lotSize} pcs`)
  console.log(`  Overall cost          €${f2(d.overall_cost_eur)}`)

  // ── Summary ───────────────────────────────────────────────────────────────────
  console.log('\n════════════════════════════════════════════════')
  console.log('  RESULTS')
  console.log('════════════════════════════════════════════════')
  let p = 0, fc = 0
  for (const r of results) {
    console.log(`  ${r.s === 'PASS' ? '✓' : '✗'} ${r.t}${r.m ? '\n      → ' + r.m : ''}${r.detail ? ' — ' + r.detail : ''}`)
    r.s === 'PASS' ? p++ : fc++
  }
  console.log('════════════════════════════════════════════════')
  console.log(`  Total: ${p} PASS / ${fc} FAIL`)
  console.log('════════════════════════════════════════════════\n')
  if (fc > 0) {
    console.log('  Note: FAILs on mfg reconciliation or UI delta mean this quote')
    console.log('  was estimated before the setup-separation fix. Re-estimate it')
    console.log('  via the app to pick up the new calculation engine.\n')
  }
  process.exitCode = fc > 0 ? 1 : 0

})().catch(e => { console.error('Fatal:', e); process.exit(1) })

/**
 * Test: Save and Re-estimate flows in CostBreakdownDetail (Step 4)
 *
 * Phase A — Edit + Save round-trip
 *   1. Edit machine rate (+10 €/hr) using Playwright native fill + Tab
 *   2. Badge → "Unsaved changes"
 *   3. Click "Save Changes" (enabled because isDirty = true)
 *   4. Badge → "Saved HH:MM AM/PM"
 *   5. Navigate away → back → value persists, badge still "Saved"
 *
 * Phase B — Re-estimate confirmation modal
 *   1. (saved state from Phase A) Click "Re-run AI Estimate"
 *   2. Modal appears ("Re-run AI Estimate?")
 *   3. Click "Keep my values" → modal closes, saves still present
 *   4. Click "Re-run AI Estimate" again → modal → "Re-estimate"
 *   5. Estimate runs, badge resets
 *
 * Phase C — Re-estimate from clean AI-generated state (no saves → no modal)
 *   1. Clear overrides via DELETE API → reload → badge "AI-generated"
 *   2. Run fresh AI estimate
 *   3. Edit a value (don't save) → "Unsaved changes"
 *   4. Click "Re-run AI Estimate" → NO modal (savedAt = null)
 *   5. Estimate runs → verify badge
 */

const { chromium } = require('playwright')

const BASE     = 'https://proqriq.vercel.app'
const QUOTE_ID = '9215912d-d896-46a0-b04a-4fc2b621da50'

;(async () => {
  const { default: https } = await import('https')

  // ── HTTP helper ───────────────────────────────────────────────────────────────
  const req = (method, path, body, token) => new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null
    const r = https.request({
      hostname: 'proqriq.vercel.app', path, method,
      headers: {
        'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => { try { resolve(JSON.parse(b)) } catch { resolve(b) } }) })
    r.on('error', reject)
    if (data) r.write(data)
    r.end()
  })

  // ── Login ─────────────────────────────────────────────────────────────────────
  const login = await req('POST', '/api/auth/login', { email: 'admin@autoquote.com', password: 'AutoQuote2024!' }, null)
  const token = login?.data?.token
  if (!token) { console.error('Login failed:', login); process.exit(1) }
  console.log('✓ Logged in\n')

  // ── Browser ───────────────────────────────────────────────────────────────────
  const browser = await chromium.launch({ headless: true })
  const ctx     = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page    = await ctx.newPage()
  page.setDefaultTimeout(30000)

  // ── Shared: navigate to Step 4 ────────────────────────────────────────────────
  const goToStep4 = async (label) => {
    console.log(`  → Navigating to Step 4 (${label})...`)
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
    await page.evaluate(tok => localStorage.setItem('aq_token', tok), token)
    await page.goto(`${BASE}/quotes/new?resume=${QUOTE_ID}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
    await page.waitForFunction(() =>
      document.body.innerText.includes('Step 5 of 6') || document.body.innerText.includes('Step 4 of 6')
    , { timeout: 30000 }).catch(() => {})
    await page.waitForTimeout(400)
    // Click Estimate step tab
    await page.evaluate(() => {
      const span = Array.from(document.querySelectorAll('span')).find(s => s.textContent?.trim() === 'Estimate')
      if (span) { let el = span.parentElement; while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement; (el ?? span).click() }
    })
    // Wait for CostBreakdownDetail to render
    await page.waitForSelector('h3:has-text("Cost Calculation Detail")', { timeout: 15000 }).catch(() => {})
    await page.waitForTimeout(600)
    console.log('  ✓ On Step 4\n')
  }

  // ── Shared: wait for AI estimate to complete ──────────────────────────────────
  const waitForEstimate = async (label = '') => {
    const startT = Date.now()
    // Give it a moment to start
    await page.waitForTimeout(800)
    // Wait for the spinner to appear (up to 15s)
    await page.waitForSelector('button:has-text("Re-estimating")', { timeout: 15000, state: 'visible' })
      .catch(() => {}) // already done or not started
    // Wait for it to disappear (up to 150s)
    await page.waitForSelector('button:has-text("Re-estimating")', { timeout: 150000, state: 'hidden' })
      .catch(e => console.log(`  ⚠ AI wait timeout (${label}):`, e.message))
    // Also wait for "Re-run AI Estimate" to come back
    await page.waitForSelector('button:has-text("Re-run AI Estimate")', { timeout: 10000 })
      .catch(() => {})
    await page.waitForTimeout(500)
    console.log(`  ✓ AI done in ${((Date.now() - startT) / 1000).toFixed(1)}s`)
  }

  // ── Shared: read badge + totals ───────────────────────────────────────────────
  const readState = async () => page.evaluate(() => {
    const pageText = document.body.innerText
    const h3 = Array.from(document.querySelectorAll('h3')).find(h => h.textContent?.includes('Cost Calculation Detail'))
    const darkHeader = h3?.closest('[class*="1e2d4e"]') ?? h3?.parentElement?.parentElement?.parentElement
    const headerText = darkHeader?.innerText ?? ''

    const badge = Array.from(darkHeader?.querySelectorAll?.('span') ?? []).find(el =>
      el.textContent?.includes('AI-generated') ||
      el.textContent?.includes('Unsaved') ||
      el.textContent?.match(/Saved \d/)
    )

    const detailMatch = headerText.match(/€([\d.]+)/)
    const detailTotal = detailMatch ? parseFloat(detailMatch[1]) : null
    const matchesAI   = headerText.includes('= AI estimate')
    const aiMatch     = pageText.match(/^Total\s+([\d.,]+)\s*€/m)
    const aiTotal     = aiMatch ? parseFloat(aiMatch[1].replace(/\./g, '').replace(',', '.')) : null

    // Read first machine rate input
    const machLabel = Array.from(document.querySelectorAll('span')).find(
      s => s.textContent?.trim() === 'Machine rate'
    )
    const machRow   = machLabel?.closest?.('.flex.items-center.justify-between')
    const machInput = machRow?.querySelector?.('input[type="number"]')
    const machRate  = machInput ? parseFloat(machInput.value) : null

    // Read first machine rate input's border color (orange = edited)
    const machEdited = machInput
      ? (machInput.className.includes('border-[#e85c1a]') || machInput.className.includes('text-[#e85c1a]'))
      : false

    return { badge: badge?.textContent?.trim() ?? null, detailTotal, matchesAI, aiTotal, machRate, machEdited }
  })

  // ── Shared: edit machine rate via Playwright fill + Tab ───────────────────────
  const editMachRate = async (delta) => {
    // XPath: first "Machine rate" label → sibling span → input
    const machRateInput = page.locator(
      'xpath=(//span[normalize-space()="Machine rate"]/following-sibling::span//input[@type="number"])[1]'
    )
    try {
      await machRateInput.waitFor({ timeout: 5000 })
    } catch {
      console.log('  ⚠ Machine rate input not found')
      return null
    }

    const originalVal = parseFloat(await machRateInput.inputValue())
    const newVal      = parseFloat((originalVal + delta).toFixed(2))

    await machRateInput.fill(String(newVal))  // triggers React onChange (input event)
    await machRateInput.press('Tab')           // triggers blur → onBlur → parent onChange
    await page.waitForTimeout(400)             // let React setState propagate

    return { original: originalVal, newVal }
  }

  // ── Shared: click a button by text ────────────────────────────────────────────
  const clickBtn = async (text, options = {}) => {
    const btn = page.locator(`button:has-text("${text}")`).first()
    try {
      await btn.waitFor({ timeout: options.timeout ?? 5000, state: 'visible' })
      await btn.click()
      return true
    } catch {
      return false
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // PHASE A — Edit + Save round-trip
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('══════════════════════════════════')
  console.log('PHASE A: Edit + Save round-trip')
  console.log('══════════════════════════════════')

  const cleared = await req('DELETE', `/api/quotations/${QUOTE_ID}/costing`, null, token)
  console.log(`  DELETE /costing: ${cleared?.success ? '✓' : '⚠ ' + JSON.stringify(cleared)}`)

  await goToStep4('clean start')

  const beforeEdit = await readState()
  console.log(`  Before edit — badge: "${beforeEdit.badge}", machRate: ${beforeEdit.machRate}`)

  // A1: Edit machine rate
  console.log('\nA1. Editing machine rate (+10 €/hr)...')
  const editA = await editMachRate(10)
  if (!editA) {
    console.log('  ⚠ Skipping Phase A — no machine rate input')
  } else {
    await page.waitForTimeout(200)
    const afterEditA = await readState()
    const a1Pass = afterEditA.badge?.includes('Unsaved') ?? false
    console.log(`  New rate: ${afterEditA.machRate} (expected ≈ ${editA.newVal}) ${Math.abs((afterEditA.machRate ?? 0) - editA.newVal) < 0.5 ? '✓' : '✗'}`)
    console.log(`  Badge: "${afterEditA.badge}" ${a1Pass ? '✓' : '✗ expected "Unsaved changes"'}`)

    // A2: Save
    console.log('\nA2. Clicking Save Changes...')
    const saveClicked = await clickBtn('Save Changes')
    console.log(`  Button found: ${saveClicked ? '✓' : '✗'}`)
    // Wait for badge to become "Saved HH:MM"
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('span')).some(s => s.textContent?.match(/Saved \d+:\d+/))
    , { timeout: 10000 }).catch(() => {})
    await page.waitForTimeout(500)

    const afterSaveA = await readState()
    const a2Pass = afterSaveA.badge?.match(/Saved \d/) !== null
    console.log(`  Badge: "${afterSaveA.badge}" ${a2Pass ? '✓' : '✗ expected "Saved HH:MM"'}`)
    console.log(`  Detail total: €${afterSaveA.detailTotal?.toFixed(2) ?? '?'}`)

    // A3: Navigate away → back (persistence)
    console.log('\nA3. Navigating away → back (persistence check)...')
    await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll('span'))
      const s = spans.find(s => s.textContent?.trim() === 'Assumptions')
      if (s) { let el = s.parentElement; while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement; (el ?? s).click() }
    })
    await page.waitForTimeout(600)
    await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll('span'))
      const s = spans.find(s => s.textContent?.trim() === 'Estimate')
      if (s) { let el = s.parentElement; while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement; (el ?? s).click() }
    })
    await page.waitForSelector('h3:has-text("Cost Calculation Detail")', { timeout: 10000 }).catch(() => {})
    await page.waitForTimeout(1000)

    const afterNavA = await readState()
    const ratePersisted  = afterNavA.machRate !== null && Math.abs((afterNavA.machRate ?? 0) - editA.newVal) < 0.5
    const badgePersisted = afterNavA.badge?.match(/Saved \d/) !== null
    console.log(`  Machine rate: ${afterNavA.machRate} (expected ≈ ${editA.newVal}) ${ratePersisted ? '✓' : '✗'}`)
    console.log(`  Badge: "${afterNavA.badge}" ${badgePersisted ? '✓' : '✗'}`)

    await page.screenshot({ path: 'D:/project/ProqrIQ/test-phaseA.png', fullPage: false })
    const aPass = a1Pass && a2Pass && ratePersisted && badgePersisted
    console.log('\n  Phase A Result:', aPass ? '✓ PASS' : '✗ FAIL')
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // PHASE B — Re-estimate confirmation modal
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n══════════════════════════════════')
  console.log('PHASE B: Re-estimate confirmation modal')
  console.log('══════════════════════════════════')
  // (still on Step 4, saved state from Phase A)

  // B1: Click Re-run → modal expected (savedAt is set from Phase A save)
  console.log('\nB1. Clicking Re-run AI Estimate (saved state → expect modal)...')
  await clickBtn('Re-run AI Estimate')
  await page.waitForTimeout(500)

  const b1ModalShown = await page.evaluate(() => document.body.innerText.includes('Re-run AI Estimate?'))
  console.log(`  Modal shown: ${b1ModalShown ? '✓' : '✗ expected confirmation modal'}`)

  // B2: Keep my values → modal closes, saves remain
  console.log('\nB2. Clicking "Keep my values"...')
  await clickBtn('Keep my values')
  await page.waitForTimeout(400)

  const afterKeepB = await readState()
  const b2ModalClosed     = !(await page.evaluate(() => document.body.innerText.includes('Re-run AI Estimate?')))
  const b2SavedPreserved  = afterKeepB.badge?.match(/Saved \d/) !== null
  console.log(`  Modal closed: ${b2ModalClosed ? '✓' : '✗'}`)
  console.log(`  Saved badge preserved: "${afterKeepB.badge}" ${b2SavedPreserved ? '✓' : '✗'}`)

  // B3: Re-run → modal → Re-estimate
  console.log('\nB3. Re-run AI Estimate → modal → Re-estimate...')
  await clickBtn('Re-run AI Estimate')
  await page.waitForTimeout(500)
  const b3ModalShown = await page.evaluate(() => document.body.innerText.includes('Re-run AI Estimate?'))
  console.log(`  Modal shown: ${b3ModalShown ? '✓' : '✗'}`)

  await clickBtn('Re-estimate')
  console.log('  Waiting for AI...')
  await waitForEstimate('Phase B')

  const afterReestB = await readState()
  console.log(`  After re-estimate — badge: "${afterReestB.badge}"`)
  console.log(`  Detail total: €${afterReestB.detailTotal?.toFixed(2) ?? '?'}`)
  if (afterReestB.aiTotal && afterReestB.detailTotal) {
    const gap = Math.abs(afterReestB.aiTotal - afterReestB.detailTotal)
    console.log(`  Gap vs AI: €${gap.toFixed(2)} ${gap < 1 ? '✓' : '⚠'}`)
  }

  await page.screenshot({ path: 'D:/project/ProqrIQ/test-phaseB.png', fullPage: false })
  const bPass = b1ModalShown && b2ModalClosed && b2SavedPreserved && b3ModalShown
  console.log('\n  Phase B Result:', bPass ? '✓ PASS' : '✗ FAIL')

  // ─────────────────────────────────────────────────────────────────────────────
  // PHASE C — Re-estimate from clean AI-generated state (no saves → no modal)
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n══════════════════════════════════')
  console.log('PHASE C: Re-estimate from clean state (no modal expected)')
  console.log('══════════════════════════════════')

  // Clear DB overrides → reload → AI-generated badge
  const clearedC = await req('DELETE', `/api/quotations/${QUOTE_ID}/costing`, null, token)
  console.log(`  DELETE /costing: ${clearedC?.success ? '✓' : '⚠ ' + JSON.stringify(clearedC)}`)

  await goToStep4('clean AI-generated state')

  // Run a fresh AI estimate so we have a clean AI-generated state
  console.log('  Running fresh AI estimate to get clean state...')
  await clickBtn('Re-run AI Estimate')
  await waitForEstimate('Phase C setup')

  const cleanStateC = await readState()
  console.log(`  Initial badge: "${cleanStateC.badge}"`)
  const c0Pass = cleanStateC.badge === 'AI-generated'
  console.log(`  ${c0Pass ? '✓' : '✗'} Expect "AI-generated" (not Saved)`)

  // C1: Edit a value (don't save) → isDirty = true, savedAt = null
  console.log('\nC1. Editing machine rate (+5 €/hr, no save)...')
  const editC = await editMachRate(5)
  await page.waitForTimeout(200)
  const afterUnsavedC = await readState()
  const c1Pass = afterUnsavedC.badge?.includes('Unsaved') ?? false
  console.log(`  Badge: "${afterUnsavedC.badge}" ${c1Pass ? '✓' : '✗ expected "Unsaved changes"'}`)

  // C2: Click Re-run AI → NO modal (savedAt = null)
  console.log('\nC2. Clicking Re-run AI Estimate (no saves → expect NO modal)...')
  await clickBtn('Re-run AI Estimate')
  await page.waitForTimeout(500)

  const c2ModalAbsent = !(await page.evaluate(() => document.body.innerText.includes('Re-run AI Estimate?')))
  console.log(`  Modal absent: ${c2ModalAbsent ? '✓' : '✗ modal unexpectedly appeared'}`)

  if (!c2ModalAbsent) {
    // Dismiss and proceed
    await clickBtn('Re-estimate')
  }

  console.log('  Waiting for AI...')
  await waitForEstimate('Phase C')

  const afterC = await readState()
  console.log(`  After re-estimate — badge: "${afterC.badge}"`)
  console.log(`  Detail total: €${afterC.detailTotal?.toFixed(2) ?? '?'}`)
  console.log(`  Matches AI: ${afterC.matchesAI}`)

  await page.screenshot({ path: 'D:/project/ProqrIQ/test-phaseC.png', fullPage: false })
  const cPass = c0Pass && c1Pass && c2ModalAbsent
  console.log('\n  Phase C Result:', cPass ? '✓ PASS' : '✗ FAIL')

  // ── Summary ───────────────────────────────────────────────────────────────────
  console.log('\n══════════════════════════════════')
  console.log('SUMMARY')
  console.log('══════════════════════════════════')
  console.log('Screenshots: test-phaseA.png, test-phaseB.png, test-phaseC.png')

  await browser.close()
})()

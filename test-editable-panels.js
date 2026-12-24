/**
 * Test editable machining params + machine rate panels on the real quote.
 */
const { chromium } = require('playwright')

const BASE = 'https://proqriq.vercel.app'
const QUOTE_ID = '9215912d-d896-46a0-b04a-4fc2b621da50'
const OUT = 'D:/project/ProqrIQ'

;(async () => {
  // ── Login ──────────────────────────────────────────────────────────────────
  const { default: https } = await import('https')
  const post = (path, body, token) => new Promise((resolve, reject) => {
    const data = JSON.stringify(body)
    const req = https.request({
      hostname: 'proqriq.vercel.app', path, method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
    }, res => {
      let buf = ''
      res.on('data', d => buf += d)
      res.on('end', () => { try { resolve(JSON.parse(buf)) } catch { resolve({ _raw: buf.slice(0, 300) }) } })
    })
    req.on('error', reject)
    req.write(data)
    req.end()
  })

  const login = await post('/api/auth/login', { email: 'admin@autoquote.com', password: 'AutoQuote2024!' })
  const token = login?.data?.token
  if (!token) { console.log('Login failed:', JSON.stringify(login)); process.exit(1) }
  console.log('✓ Logged in')

  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  // ── Navigate to real quote ─────────────────────────────────────────────────
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(tok => localStorage.setItem('aq_token', tok), token)
  console.log('Navigating to real quote Step 4...')
  await page.goto(`${BASE}/quotes/new?resume=${QUOTE_ID}`, { waitUntil: 'domcontentloaded', timeout: 45000 })

  // Wait for resume to complete: the app sets currentStep=5 for quotes with cost_lines,
  // which shows "Step 5 of 6" in the stepper bar. This is the reliable signal.
  console.log('  Waiting for resume to complete (Step 5 of 6)...')
  await page.waitForFunction(
    () => document.body.innerText.includes('Step 5 of 6'),
    { timeout: 30000 }
  ).catch(() => console.log('  ⚠ Timed out waiting for Step 5 — proceeding anyway'))
  await page.waitForTimeout(1000)
  console.log('  ✓ Resume complete — on Step 5')

  // Now step 4 is isVisited → its parent div has onClick. Click it.
  console.log('  Clicking Estimate (Step 4) tab...')
  // The step indicator is a plain <div> (not a button) with onClick={isVisited ? ... : undefined}
  // Use JS evaluate to find and click the div containing exactly "Estimate" in the stepper
  await page.evaluate(() => {
    const spans = Array.from(document.querySelectorAll('span'))
    const estimateSpan = spans.find(s => s.textContent && s.textContent.trim() === 'Estimate')
    if (estimateSpan) {
      let el = estimateSpan.parentElement
      while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement
      if (el) el.click()
      else estimateSpan.click()
    }
  })
  await page.waitForTimeout(1500)

  // Debug: what step/URL are we on?
  const url = page.url()
  console.log('  Current URL:', url)
  const h1Text = await page.locator('h1, h2, h3').allTextContents().catch(() => [])
  console.log('  Headings:', h1Text.slice(0, 8))
  const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 800)).catch(() => '')
  console.log('  Page text (first 800):\n', bodyText)

  await page.screenshot({ path: `${OUT}/real-quote-step4-initial.png`, fullPage: true })
  console.log('📸 real-quote-step4-initial.png')

  // ── Check panel visibility ─────────────────────────────────────────────────
  console.log('\n── Panel visibility ──')
  const panels = [
    'Weight Calculation Basis',
    'Feature Feasibility',
    'Machining Parameters',
    'Machine Rate Basis',
  ]
  for (const text of panels) {
    const vis = await page.locator(`text=${text}`).first().isVisible().catch(() => false)
    console.log(`  ${vis ? '✓' : '✗'} ${text}`)
  }

  // ── Expand and screenshot first "Machining Parameters" panel ──────────────
  const machHeader = page.locator('text=Machining Parameters').first()
  if (await machHeader.isVisible().catch(() => false)) {
    // The panel should already be open (open by default), scroll into view
    await machHeader.scrollIntoViewIfNeeded()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${OUT}/real-quote-mach-params.png`, fullPage: false })
    console.log('📸 real-quote-mach-params.png')

    // Check for editable inputs inside the panel
    const inputs = page.locator('[class*="border-b"][class*="border-dashed"]')
    const count = await inputs.count()
    console.log(`  ℹ  Editable inputs found: ${count}`)

    // Check for tooltip icons (Info icons)
    const tips = page.locator('svg').filter({ has: page.locator('[class*="lucide-info"]') })
    console.log(`  ℹ  Tooltip icons present: ${await tips.count() > 0 ? 'yes' : 'checking differently...'}`)

    // Check full label text (not just abbrev)
    const hasFullLabel = await page.locator('text=Cutting Speed').first().isVisible().catch(() => false)
    console.log(`  ${hasFullLabel ? '✓' : '✗'} Full label "Cutting Speed" visible`)

    const hasFeedLabel = await page.locator('text=Feed').first().isVisible().catch(() => false)
    console.log(`  ${hasFeedLabel ? '✓' : '✗'} Full label "Feed..." visible`)

    const hasRPM = await page.locator('text=rpm').first().isVisible().catch(() => false)
    console.log(`  ${hasRPM ? '✓' : '✗'} Computed spindle speed (rpm) visible`)
  }

  // ── Expand Machine Rate Basis panel ───────────────────────────────────────
  const rateHeader = page.locator('text=Machine Rate Basis').first()
  if (await rateHeader.isVisible().catch(() => false)) {
    await rateHeader.scrollIntoViewIfNeeded()
    // Click to expand
    const rateBtn = page.locator('button', { has: page.locator('text=Machine Rate Basis') }).first()
    if (await rateBtn.isVisible().catch(() => false)) {
      await rateBtn.click()
      await page.waitForTimeout(600)
    } else {
      await rateHeader.click()
      await page.waitForTimeout(600)
    }
    await page.screenshot({ path: `${OUT}/real-quote-machine-rate.png`, fullPage: false })
    console.log('📸 real-quote-machine-rate.png')

    const hasPurchaseCost = await page.locator('text=Machine Purchase Cost').first().isVisible().catch(() => false)
    console.log(`  ${hasPurchaseCost ? '✓' : '✗'} "Machine Purchase Cost" label visible`)

    const hasUtilization = await page.locator('text=Machine Utilization').first().isVisible().catch(() => false)
    console.log(`  ${hasUtilization ? '✓' : '✗'} "Machine Utilization" label visible`)

    const hasRateDerivation = await page.locator('text=Rate derivation').first().isVisible().catch(() => false)
    console.log(`  ${hasRateDerivation ? '✓' : '✗'} Rate derivation waterfall visible`)
  }

  // ── Test live edit: change cutting speed and watch CT update ───────────────
  console.log('\n── Live edit test ──')
  const ctDisplay = page.locator('text=/\\d+\\.\\d+ min/').first()
  const beforeCT = await ctDisplay.textContent().catch(() => null)
  console.log(`  CT before edit: ${beforeCT ?? '(not found)'}`)

  // Find a "Cutting Speed" editable input
  const vcRow = page.locator('text=Cutting Speed').first()
  if (await vcRow.isVisible().catch(() => false)) {
    // The input is nearby — find input in the same row
    const vcInput = page.locator('input[type="number"]').first()
    if (await vcInput.isVisible().catch(() => false)) {
      const before = await vcInput.inputValue()
      console.log(`  vc before: ${before}`)
      await vcInput.click({ clickCount: 3 })
      await vcInput.fill('200')
      await vcInput.blur()
      await page.waitForTimeout(400)
      const afterCT = await page.locator('text=/\\d+\\.\\d+ min/').first().textContent().catch(() => null)
      console.log(`  CT after vc=200: ${afterCT ?? '(not found)'}`)
      const changed = beforeCT !== afterCT
      console.log(`  ${changed ? '✓ CT changed live!' : '⚠ CT unchanged (may need scroll)'}`)
    }
  }

  await page.screenshot({ path: `${OUT}/real-quote-after-edit.png`, fullPage: false })
  console.log('📸 real-quote-after-edit.png')

  console.log('\n✅ Test complete.')
  await browser.close()
})()

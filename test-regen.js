const { chromium } = require('playwright')

const BASE  = 'https://proqriq.vercel.app'
const QUOTE = '9215912d-d896-46a0-b04a-4fc2b621da50'
const OUT   = 'D:/project/ProqrIQ'

;(async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1800 } })
  const page = await ctx.newPage()

  // ── Capture all API responses ──────────────────────────────────────────────
  let regenResponse = null
  page.on('response', async res => {
    if (res.url().includes('/api/ai/regenerate') || res.url().includes('/api/ai/estimate-cost')) {
      try {
        const body = await res.json()
        console.log(`[API ${res.status()}] ${res.url().replace(BASE,'')}`)
        const e = body?.data?.estimate || body?.data
        if (e?.confidence_score !== undefined) {
          regenResponse = e
          console.log('  confidence_score:', e.confidence_score)
          console.log('  overall_cost_eur:', e.overall_cost_eur)
          console.log('  weight_calc:', e.weight_calc ? JSON.stringify(e.weight_calc).slice(0,120) : 'NULL ❌')
          console.log('  feasibility_checks:', e.feasibility_checks?.length ?? 0, 'items')
          console.log('  cycle_time_steps:', e.cycle_time_steps?.length ?? 0)
          if (e.cycle_time_steps?.length) {
            for (const s of e.cycle_time_steps) {
              console.log(`    step ${s.step_number} ${s.process_name}: machining_params=${s.machining_params?'✓ '+JSON.stringify(s.machining_params).slice(0,80):'NULL ❌'} machine_rate_basis=${s.machine_rate_basis?'✓':'NULL ❌'}`)
            }
          }
        }
      } catch {}
    }
  })

  // ── Login ──────────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1000)
  const ok = await page.evaluate(async (base) => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@autoquote.com', password: 'AutoQuote2024!' }),
    })
    const j = await res.json()
    if (j.success && j.data?.token) { localStorage.setItem('aq_token', j.data.token); return true }
    return false
  }, BASE)
  if (!ok) { console.log('Login failed'); await browser.close(); process.exit(1) }
  console.log('Logged in ✓')

  // ── Navigate to quote Step 4 ───────────────────────────────────────────────
  await page.goto(`${BASE}/quotes/new?resume=${QUOTE}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.waitForSelector('text=Restoring your draft', { timeout: 5000 }).catch(() => null)
  await page.waitForSelector('text=Restoring your draft', { state: 'hidden', timeout: 15000 }).catch(() => null)
  await page.waitForTimeout(2000)

  // ── Navigate to Step 4 if needed ──────────────────────────────────────────
  const step4Btn = page.locator('div[title="Go back to Estimate"]')
  if (await step4Btn.isVisible().catch(() => false)) {
    await step4Btn.click()
    await page.waitForTimeout(2000)
  }
  console.log('On page:', page.url())
  await page.screenshot({ path: `${OUT}/regen-before.png`, fullPage: false })
  console.log('📸 regen-before.png')

  // ── Find the Re-run AI Estimate button ────────────────────────────────────
  // The button is in CostBreakdownDetail — look for it in the breakdown panel
  const rerunBtn = page.locator('button:has-text("Re-run AI Estimate"), button:has-text("Re-run"), button:has-text("Regenerate")')
  const count = await rerunBtn.count()
  console.log('Re-run buttons found:', count)

  // If breakdown is open, click the Re-run button
  if (count > 0) {
    const btn = rerunBtn.first()
    const isVis = await btn.isVisible().catch(() => false)
    console.log('Button visible:', isVis, 'text:', await btn.textContent().catch(() => '?'))
    if (isVis) {
      await btn.click()
      console.log('Clicked Re-run AI Estimate. Waiting up to 120s for AI response...')
      await page.waitForTimeout(120000)
    }
  } else {
    // Try the main "Run AI Estimate" or regenerate modal button
    const runBtn = page.locator('button:has-text("Run AI Estimate"), button:has-text("Re-estimate")')
    const c2 = await runBtn.count()
    console.log('Run AI Estimate buttons found:', c2)
    if (c2 > 0) {
      await runBtn.first().click()
      console.log('Clicked main estimate button. Waiting up to 120s...')
      await page.waitForTimeout(120000)
    } else {
      console.log('No estimate button found — looking at all buttons on page:')
      const allBtns = await page.locator('button:visible').all()
      for (const b of allBtns.slice(0,20)) {
        console.log('  -', await b.textContent().catch(() => '?'))
      }
    }
  }

  await page.screenshot({ path: `${OUT}/regen-after.png`, fullPage: true })
  console.log('📸 regen-after.png')

  // ── Summary ───────────────────────────────────────────────────────────────
  if (!regenResponse) {
    console.log('No API response captured — checking page state')
    // Check for error message or loading state
    const errText = await page.locator('text=/error|failed|timeout/i').first().textContent().catch(() => null)
    if (errText) console.log('Error on page:', errText)
  }

  await browser.close()
})()

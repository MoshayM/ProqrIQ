const { chromium } = require('playwright')
const BASE  = 'https://proqriq.vercel.app'
const QUOTE = '0c2b4865-712b-479a-ba3c-a26f375ebe2b'
const OUT   = 'D:/project/ProqrIQ'

;(async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  // Login
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(async (base) => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@autoquote.com', password: 'AutoQuote2024!' }),
    })
    const j = await res.json()
    if (j.success && j.data?.token) localStorage.setItem('aq_token', j.data.token)
  }, BASE)

  await page.goto(`${BASE}/quotes/new?resume=${QUOTE}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.waitForSelector('text=Restoring your draft', { timeout: 5000 }).catch(() => null)
  await page.waitForSelector('text=Restoring your draft', { state: 'hidden', timeout: 20000 }).catch(() => null)
  await page.waitForTimeout(2500)
  console.log('Page:', page.url())

  // Go to Step 4 (Estimate) — click the step or "Back to Estimate"
  const backBtn = page.locator('text=Back to Estimate, div[title="Go back to Estimate"]')
  if (await backBtn.isVisible().catch(() => false)) {
    await backBtn.click()
    await page.waitForTimeout(2000)
    console.log('Clicked Back to Estimate')
  } else {
    // Click the Estimate step in wizard bar
    const estStep = page.locator('text=Estimate').first()
    if (await estStep.isVisible().catch(() => false)) {
      await estStep.click()
      await page.waitForTimeout(2000)
      console.log('Clicked Estimate step')
    }
  }

  await page.waitForTimeout(1500)
  console.log('Now on:', page.url())

  // Full page screenshot
  await page.screenshot({ path: `${OUT}/new-step4-full.png`, fullPage: true })
  console.log('📸 new-step4-full.png (full page)')

  // Top viewport
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}/new-step4-top.png` })
  console.log('📸 new-step4-top.png')

  // Panel checks
  const panels = [
    'Weight Calculation Basis',
    'Feature Feasibility',
    'Machining parameters',
    'Machine Rate Basis',
  ]
  console.log('\n── Panel visibility ──')
  for (const label of panels) {
    const els = await page.locator(`text=${label}`).all()
    const count = els.length
    let visible = false
    for (const el of els) {
      if (await el.isVisible().catch(() => false)) { visible = true; break }
    }
    console.log(`  ${visible ? '✓' : '✗'} ${label} (${count} elements)`)
  }

  // Screenshot the breakdown panel
  const breakdown = page.locator('.rounded-xl.border.overflow-hidden.bg-white').first()
  if (await breakdown.isVisible().catch(() => false)) {
    await breakdown.scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    const box = await breakdown.boundingBox()
    console.log(`\nBreakdown panel: ${box?.width?.toFixed(0)}×${box?.height?.toFixed(0)}px`)

    // Expand any collapsed sections first
    const chevrons = await page.locator('button:has(svg)').all()
    console.log(`Found ${chevrons.length} collapsible buttons`)

    // Screenshot top section of breakdown
    await breakdown.screenshot({ path: `${OUT}/new-step4-breakdown.png` })
    console.log('📸 new-step4-breakdown.png')
  }

  await browser.close()
})()

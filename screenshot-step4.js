const { chromium } = require('playwright')
const BASE  = 'https://proqriq.vercel.app'
const QUOTE = '9215912d-d896-46a0-b04a-4fc2b621da50'
const OUT   = 'D:/project/ProqrIQ'

;(async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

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
  await page.waitForSelector('text=Restoring your draft', { state: 'hidden', timeout: 15000 }).catch(() => null)
  await page.waitForTimeout(2500)

  const step4Btn = page.locator('div[title="Go back to Estimate"]')
  if (await step4Btn.isVisible().catch(() => false)) {
    await step4Btn.click()
    await page.waitForTimeout(2000)
  }

  // Full page screenshot
  await page.screenshot({ path: `${OUT}/step4-full.png`, fullPage: true })
  console.log('📸 step4-full.png (full page)')

  // Top of breakdown — scroll to top first
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${OUT}/step4-top.png`, fullPage: false })
  console.log('📸 step4-top.png (viewport top)')

  // Find and screenshot the breakdown panel
  const breakdown = page.locator('.rounded-xl.border.overflow-hidden.bg-white').first()
  if (await breakdown.isVisible().catch(() => false)) {
    await breakdown.scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    await breakdown.screenshot({ path: `${OUT}/step4-breakdown-top.png` })
    console.log('📸 step4-breakdown-top.png (breakdown panel top)')
    const box = await breakdown.boundingBox()
    console.log('Breakdown dimensions:', box?.width?.toFixed(0), '×', box?.height?.toFixed(0))
  }

  // Check which new panels are visible
  const panelLabels = [
    'Weight Calculation Basis',
    'Feature Feasibility',
    'Machining parameters',
    'Machine Rate Basis',
  ]
  for (const label of panelLabels) {
    const el = page.locator(`text=${label}`).first()
    const vis = await el.isVisible().catch(() => false)
    console.log(`Panel "${label}":`, vis ? '✓ VISIBLE' : '✗ not found')
  }

  await browser.close()
})()

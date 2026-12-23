const { chromium } = require('playwright')

const BASE  = 'https://proqriq.vercel.app'
const QUOTE = '9215912d-d896-46a0-b04a-4fc2b621da50'
const OUT   = 'D:/project/ProqrIQ'

;(async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1800 } })
  const page = await ctx.newPage()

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

  // ── Load + navigate to step 4 ──────────────────────────────────────────────
  await page.goto(`${BASE}/quotes/new?resume=${QUOTE}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.waitForSelector('text=Restoring your draft', { timeout: 5000 }).catch(() => null)
  await page.waitForSelector('text=Restoring your draft', { state: 'hidden', timeout: 15000 }).catch(() => null)
  await page.waitForTimeout(1500)

  const step4Via = page.locator('div[title="Go back to Estimate"]')
  if (await step4Via.isVisible().catch(() => false)) { await step4Via.click() }
  await page.waitForTimeout(2000)

  // Full-page screenshot — with 1800px viewport most of the content fits
  await page.screenshot({ path: `${OUT}/bd-fullpage.png`, fullPage: true })
  console.log('📸 bd-fullpage.png')

  // Also get panel element screenshot
  const panel = page.locator('div.rounded-xl.border.overflow-hidden.bg-white').last()
  if (await panel.isVisible().catch(() => false)) {
    await panel.screenshot({ path: `${OUT}/bd-panel-element.png` })
    console.log('📸 bd-panel-element.png')
    const box = await panel.boundingBox()
    console.log(`Panel size: ${box?.width?.toFixed(0)}×${box?.height?.toFixed(0)}px`)
  } else {
    console.log('Panel not found for element screenshot')
  }

  // Print input values
  const inputs = await page.locator('input[type="number"]:visible').all()
  const vals = await Promise.all(inputs.map(i => i.inputValue().catch(() => '?')))
  console.log(`Inputs (${vals.length}): ${vals.join(', ')}`)

  await browser.close()
})()

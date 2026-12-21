const { chromium } = require('playwright')
const fs = require('fs')

const BASE = 'https://proqriq.vercel.app'
const OUT  = 'D:/project/ProqrIQ/screenshots-vercel'

const VIEWPORTS = [
  { name: 'mobile',  width: 375,  height: 812 },
  { name: 'tablet',  width: 768,  height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
]

async function shot(cdp, outPath, width, height) {
  const result = await cdp.send('Page.captureScreenshot', {
    format: 'png', clip: { x: 0, y: 0, width, height, scale: 1.5 },
  })
  fs.writeFileSync(outPath, Buffer.from(result.data, 'base64'))
}

async function doLogin(page) {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@autoquote.com', password: 'AutoQuote2024!' }),
    })
    const json = await res.json()
    if (json.success && json.data?.token) { localStorage.setItem('aq_token', json.data.token); return true }
    return false
  })
}

;(async () => {
  const browser = await chromium.launch({ headless: true })

  for (const vp of VIEWPORTS) {
    console.log(`\n=== ${vp.name} (${vp.width}px) ===`)
    const ctx  = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
    const page = await ctx.newPage()
    const cdp  = await ctx.newCDPSession(page)

    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 30000 })
    await doLogin(page)

    // Go straight to analytics tab
    await page.goto(BASE + '/account?tab=analytics', { waitUntil: 'domcontentloaded', timeout: 15000 })
    await page.waitForTimeout(3000)

    // Click Billing sub-tab
    const billingBtn = page.locator('button:has-text("Billing")').first()
    if (await billingBtn.isVisible().catch(() => false)) {
      await billingBtn.click()
      await page.waitForTimeout(2500)
      await shot(cdp, `${OUT}/${vp.name}-admin-billing.png`, vp.width, vp.height)
      // Scroll to see more
      await page.evaluate(() => window.scrollTo(0, 500))
      await page.waitForTimeout(500)
      await shot(cdp, `${OUT}/${vp.name}-admin-billing-scroll.png`, vp.width, vp.height)
      console.log(`  billing tab ✓`)
    } else {
      console.log(`  billing tab not visible`)
    }

    // Also capture Plan Manager scrolled down (features section)
    const planBtn = page.locator('button:has-text("Plan Manager")').first()
    if (await planBtn.isVisible().catch(() => false)) {
      await planBtn.click()
      await page.waitForTimeout(2000)
      await page.evaluate(() => window.scrollTo(0, 800))
      await page.waitForTimeout(400)
      await shot(cdp, `${OUT}/${vp.name}-admin-plan-features.png`, vp.width, vp.height)
      console.log(`  plan features ✓`)
    }

    await ctx.close()
  }

  await browser.close()
  console.log('\nDone.')
})().catch(err => { console.error(err); process.exit(1) })

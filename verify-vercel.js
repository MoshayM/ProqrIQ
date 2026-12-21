const { chromium } = require('playwright')
const fs = require('fs')

const BASE = 'https://proqriq.vercel.app'
const OUT = 'D:/project/ProqrIQ/screenshots-vercel'
fs.mkdirSync(OUT, { recursive: true })

const VIEWPORTS = [
  { name: 'mobile',  width: 375,  height: 812 },
  { name: 'tablet',  width: 768,  height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
]

async function shot(cdp, outPath, width, height, fullH) {
  const h = fullH || height
  const result = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width, height: h, scale: 1.5 },
  })
  fs.writeFileSync(outPath, Buffer.from(result.data, 'base64'))
}

async function doLogin(page) {
  const result = await page.evaluate(async () => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@autoquote.com', password: 'AutoQuote2024!' }),
      })
      const json = await res.json()
      if (json.success && json.data && json.data.token) {
        localStorage.setItem('aq_token', json.data.token)
        return { ok: true }
      }
      return { ok: false, error: JSON.stringify(json).slice(0, 200) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })
  return result
}

;(async () => {
  const browser = await chromium.launch({ headless: true })

  for (const vp of VIEWPORTS) {
    console.log(`\n=== ${vp.name} (${vp.width}px) ===`)
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      userAgent: vp.width <= 768
        ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15'
        : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    })
    const page = await ctx.newPage()
    const cdp  = await ctx.newCDPSession(page)

    page.on('console', msg => {
      if (msg.type() === 'error') console.log(`  [err] ${msg.text().slice(0, 100)}`)
    })

    // 1. Landing page
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForTimeout(2500)
    await shot(cdp, `${OUT}/${vp.name}-landing.png`, vp.width, vp.height)
    console.log(`  landing ✓`)

    // 2. Login page — passkey visibility
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 15000 })
    await page.waitForTimeout(1500)
    await shot(cdp, `${OUT}/${vp.name}-login.png`, vp.width, vp.height)
    const passkey = await page.locator('button:has-text("passkey"), button:has-text("Passkey")').isVisible().catch(() => false)
    console.log(`  login ✓ | passkey btn: ${passkey}`)

    // 3. Inject token and go to admin-analytics
    const loginResult = await doLogin(page)
    console.log(`  login api: ${JSON.stringify(loginResult)}`)

    if (loginResult.ok) {
      // /admin-analytics should redirect to /account?tab=analytics
      await page.goto(BASE + '/admin-analytics', { waitUntil: 'domcontentloaded', timeout: 15000 })
      await page.waitForTimeout(3000)
      await shot(cdp, `${OUT}/${vp.name}-admin-overview.png`, vp.width, vp.height)
      const finalUrl  = page.url()
      const redirected = finalUrl.includes('/account') && finalUrl.includes('tab=analytics')
      const onPage     = redirected
      console.log(`  admin page: ${finalUrl} | redirected+loaded: ${onPage}`)

      if (onPage) {
        // Analytics tab visible
        const analyticsTab = await page.locator('button:has-text("Analytics")').first().isVisible().catch(() => false)
        console.log(`  Analytics tab button: ${analyticsTab}`)

        // Scroll down to see KPI cards
        await page.evaluate(() => window.scrollTo(0, 400))
        await page.waitForTimeout(600)
        await shot(cdp, `${OUT}/${vp.name}-admin-scroll.png`, vp.width, vp.height)

        // Revenue sub-tab (inside admin analytics)
        const revTab = page.locator('button:has-text("Revenue")').first()
        if (await revTab.isVisible().catch(() => false)) {
          await revTab.click()
          await page.waitForTimeout(1200)
          await shot(cdp, `${OUT}/${vp.name}-admin-revenue.png`, vp.width, vp.height)
          console.log(`  revenue sub-tab ✓`)
        }

        // Plan Manager sub-tab
        const planTab = page.locator('button:has-text("Plan Manager")').first()
        if (await planTab.isVisible().catch(() => false)) {
          await planTab.click()
          await page.waitForTimeout(2000)
          await shot(cdp, `${OUT}/${vp.name}-admin-plan.png`, vp.width, vp.height)
          console.log(`  plan manager sub-tab ✓`)
        }
      }
    }

    await ctx.close()
  }

  await browser.close()
  console.log('\nDone. Screenshots in', OUT)
})().catch(err => { console.error(err); process.exit(1) })

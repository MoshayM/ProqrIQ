const { chromium } = require('playwright')
const path = require('path')
const fs = require('fs')

const BASE = 'http://localhost:5303'
const OUT = 'D:/project/ProqrIQ/screenshots-admin'
fs.mkdirSync(OUT, { recursive: true })

const VIEWPORTS = [
  { name: 'mobile',  width: 375,  height: 812 },
  { name: 'tablet',  width: 768,  height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
]

async function cdpShot(cdp, outPath, width, height) {
  const result = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width, height, scale: 1.5 },
  })
  fs.writeFileSync(outPath, Buffer.from(result.data, 'base64'))
}

async function doLogin(page) {
  // Bypass UI: call the API directly from browser context and store the token
  const result = await page.evaluate(async () => {
    try {
      const res = await fetch('http://localhost:3099/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@autoquote.com', password: 'AutoQuote2024!' }),
      })
      const json = await res.json()
      if (json.success && json.data && json.data.token) {
        localStorage.setItem('aq_token', json.data.token)
        return { ok: true, token: json.data.token.slice(0, 30) }
      }
      return { ok: false, error: JSON.stringify(json).slice(0, 200) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })
  console.log(`  login via fetch: ${JSON.stringify(result)}`)
  return result.ok
}

;(async () => {
  const browser = await chromium.launch({ headless: true })

  for (const vp of VIEWPORTS) {
    console.log(`\n=== ${vp.name} (${vp.width}px) ===`)
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)

    // Capture console errors
    page.on('console', msg => {
      if (msg.type() === 'error') console.log(`  [console.error] ${msg.text().slice(0, 120)}`)
    })

    // 1. Landing page
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(2000)
    await cdpShot(cdp, `${OUT}/${vp.name}-landing.png`, vp.width, vp.height)
    console.log(`  landing saved`)

    // 2. Login page — check passkey visibility before logging in
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(1500)
    await cdpShot(cdp, `${OUT}/${vp.name}-login.png`, vp.width, vp.height)
    const passkeyBtn = await page.locator('button:has-text("passkey"), button:has-text("Passkey")').isVisible().catch(() => false)
    console.log(`  login saved | passkey btn visible: ${passkeyBtn}`)

    // 3. Inject token via fetch in browser context (bypass React form)
    const loginOk = await doLogin(page)
    if (!loginOk) {
      console.log(`  *** login failed, skipping admin pages ***`)
    } else {
      // Navigate to admin-analytics (SPA will pick up the stored token)
      await page.goto(BASE + '/admin-analytics', { waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(3000)
      await cdpShot(cdp, `${OUT}/${vp.name}-admin-overview.png`, vp.width, vp.height)
      const onAdminPage = page.url().includes('/admin-analytics')
      console.log(`  admin-analytics: ${page.url()} | on page: ${onAdminPage}`)

      if (onAdminPage) {
        // Sidebar admin nav
        const adminNav = await page.locator('a[href="/admin-analytics"]').isVisible().catch(() => false)
        console.log(`  sidebar "Analytics" nav link visible: ${adminNav}`)

        // Scroll down to see KPI cards
        await page.evaluate(() => window.scrollTo(0, 400))
        await page.waitForTimeout(600)
        await cdpShot(cdp, `${OUT}/${vp.name}-admin-scroll.png`, vp.width, vp.height)
        console.log(`  overview scroll saved`)

        // Revenue tab
        const revTab = page.locator('button:has-text("Revenue")').first()
        if (await revTab.isVisible().catch(() => false)) {
          await revTab.click()
          await page.waitForTimeout(1000)
          await cdpShot(cdp, `${OUT}/${vp.name}-admin-revenue.png`, vp.width, vp.height)
          console.log(`  revenue tab saved`)
        }

        // Plan Manager tab
        const planTab = page.locator('button:has-text("Plan Manager")').first()
        if (await planTab.isVisible().catch(() => false)) {
          await planTab.click()
          await page.waitForTimeout(1500)
          await cdpShot(cdp, `${OUT}/${vp.name}-admin-plan.png`, vp.width, vp.height)
          console.log(`  plan manager tab saved`)
        }

        // Unit Economics tab
        const unitTab = page.locator('button:has-text("Unit Economics")').first()
        if (await unitTab.isVisible().catch(() => false)) {
          await unitTab.click()
          await page.waitForTimeout(1000)
          await cdpShot(cdp, `${OUT}/${vp.name}-admin-unit.png`, vp.width, vp.height)
          console.log(`  unit economics tab saved`)
        }
      } else {
        console.log(`  redirected to ${page.url()} — token not picked up by SPA`)
      }
    }

    await ctx.close()
  }

  await browser.close()
  console.log('\nDone. Screenshots in', OUT)
  console.log('Files:', fs.readdirSync(OUT).join(', '))
})().catch(err => { console.error(err); process.exit(1) })

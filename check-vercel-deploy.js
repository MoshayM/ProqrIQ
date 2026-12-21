const { chromium } = require('playwright')

const BASE = 'https://proqriq.vercel.app'

async function doLogin(page) {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@autoquote.com', password: 'AutoQuote2024!' }),
    })
    const json = await res.json()
    if (json.success && json.data?.token) {
      localStorage.setItem('aq_token', json.data.token)
      return true
    }
    return false
  })
}

;(async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  page.on('console', msg => {
    if (msg.type() === 'error') console.log(`  [err] ${msg.text().slice(0, 100)}`)
  })

  // Login
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 30000 })
  const ok = await doLogin(page)
  console.log(`Login: ${ok}`)

  // Test 1: /admin-analytics should redirect to /account?tab=analytics (new deploy)
  //         or stay at /admin-analytics (old deploy)
  await page.goto(BASE + '/admin-analytics', { waitUntil: 'domcontentloaded', timeout: 15000 })
  await page.waitForTimeout(2000)
  console.log(`\n/admin-analytics final URL: ${page.url()}`)
  const isRedirected = page.url().includes('/account')
  console.log(`→ Redirected to /account: ${isRedirected} ${isRedirected ? '✓ NEW code deployed' : '✗ OLD code still live'}`)

  // Test 2: /account?tab=analytics — does the Analytics tab exist?
  await page.goto(BASE + '/account?tab=analytics', { waitUntil: 'domcontentloaded', timeout: 15000 })
  await page.waitForTimeout(3000)
  console.log(`\n/account?tab=analytics URL: ${page.url()}`)
  const analyticsTab = await page.locator('button:has-text("Analytics")').first().isVisible().catch(() => false)
  console.log(`Analytics tab button visible: ${analyticsTab}`)
  const analyticsContent = await page.locator('text=Admin Analytics').first().isVisible().catch(() => false)
  console.log(`"Admin Analytics" content visible: ${analyticsContent}`)

  // Test 3: Check sidebar has Analytics link pointing to /account?tab=analytics
  const sidebarLink = await page.locator('a[href="/account?tab=analytics"]').isVisible().catch(() => false)
  console.log(`\nSidebar "Analytics" link (/account?tab=analytics): ${sidebarLink}`)
  const oldSidebarLink = await page.locator('a[href="/admin-analytics"]').isVisible().catch(() => false)
  console.log(`Old sidebar link (/admin-analytics): ${oldSidebarLink}`)

  // Test 4: Passkey button check on login page
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 15000 })
  await page.waitForTimeout(1000)
  const passkeyDesktop = await page.locator('button:has-text("passkey"), button:has-text("Passkey")').isVisible().catch(() => false)
  console.log(`\nLogin page (desktop 1440px) passkey btn: ${passkeyDesktop} (should be false/hidden)`)

  await browser.close()
  console.log('\nDone.')
})().catch(err => { console.error(err); process.exit(1) })

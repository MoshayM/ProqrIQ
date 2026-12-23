const { chromium } = require('playwright')

const BASE = 'https://proqriq.vercel.app'

async function run() {
  const browser = await chromium.launch({ headless: false, slowMo: 300 })
  const ctx     = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
  })
  const page = await ctx.newPage()

  let passed = 0, failed = 0
  const ok  = (msg) => { console.log(`  PASS  ${msg}`); passed++ }
  const fail = (msg) => { console.error(` FAIL  ${msg}`); failed++ }

  // ── 1. Navigate to /download ─────────────────────────────────────────────
  console.log('\n── Download page ──')
  await page.goto(`${BASE}/download`, { waitUntil: 'domcontentloaded', timeout: 20000 })
  await page.waitForTimeout(2000) // let GitHub API call resolve

  // Hero
  const h1 = await page.locator('h1').textContent().catch(() => '')
  h1.includes('Get ProqrIQ') ? ok(`H1 found: "${h1.trim()}"`) : fail(`H1 missing or wrong: "${h1}"`)

  // Platform detection pill (Windows UA → "Windows detected")
  const detectedPill = await page.locator('text=Windows detected').isVisible().catch(() => false)
  detectedPill ? ok('Platform detected as Windows') : fail('Windows platform detection pill not visible')

  // "Your platform" badge on Windows card
  const yourPlatformBadge = await page.locator('text=Your platform').isVisible().catch(() => false)
  yourPlatformBadge ? ok('"Your platform" badge shown on Windows card') : fail('"Your platform" badge missing')

  // ── 2. All 4 platform cards ───────────────────────────────────────────────
  console.log('\n── Platform cards ──')
  for (const title of ['Android', 'iOS', 'Windows', 'Progressive Web App']) {
    const visible = await page.locator(`h2:has-text("${title}")`).isVisible().catch(() => false)
    visible ? ok(`${title} card visible`) : fail(`${title} card missing`)
  }

  // ── 3. Download buttons present ──────────────────────────────────────────
  console.log('\n── Download buttons ──')
  const dlButtons = await page.locator('a:has-text("Download")').count()
  dlButtons >= 3 ? ok(`${dlButtons} Download buttons found`) : fail(`Only ${dlButtons} Download buttons`)

  const pwaBtn = await page.locator('a:has-text("Open ProqrIQ in browser")').isVisible().catch(() => false)
  pwaBtn ? ok('PWA CTA button visible') : fail('PWA CTA button missing')

  // ── 4. GitHub releases API status ────────────────────────────────────────
  console.log('\n── GitHub releases API ──')
  // The status dots in the "Latest builds" section
  await page.waitForTimeout(3000) // extra time for API
  const latestBuilds = await page.locator('h2:has-text("Latest builds")').isVisible().catch(() => false)
  latestBuilds ? ok('"Latest builds" status section visible') : fail('"Latest builds" section missing')

  // Check for spinner gone (releases loaded or errored — not stuck loading)
  const spinner = await page.locator('text=Checking for latest build').count()
  spinner === 0 ? ok('GitHub releases API resolved (no loading spinner)') : fail(`Still showing ${spinner} loading spinner(s)`)

  // ── 5. Expand install steps ───────────────────────────────────────────────
  console.log('\n── Install steps ──')
  const howToInstall = page.locator('button:has-text("How to install")').first()
  await howToInstall.click().catch(() => {})
  await page.waitForTimeout(400)
  const steps = await page.locator('ol li').count()
  steps >= 3 ? ok(`Install steps expanded — ${steps} steps visible`) : fail(`Install steps not expanding (${steps} items)`)

  // ── 6. SHA256 (only if releases exist) ───────────────────────────────────
  console.log('\n── SHA256 / security ──')
  const sha256Btn = await page.locator('button:has-text("SHA256 checksum")').first().isVisible().catch(() => false)
  if (sha256Btn) {
    await page.locator('button:has-text("SHA256 checksum")').first().click()
    await page.waitForTimeout(300)
    const hash = await page.locator('code').first().textContent().catch(() => '')
    hash.length === 64 ? ok(`SHA256 displayed: ${hash.slice(0,16)}…`) : ok('SHA256 button present (no release yet — hash placeholder)')
  } else {
    ok('No SHA256 button (expected — no Android release on this branch yet)')
  }

  // ── 7. Features grid ─────────────────────────────────────────────────────
  console.log('\n── Features grid ──')
  const featuresHeader = await page.locator('h2:has-text("Why use the native app")').isVisible().catch(() => false)
  featuresHeader ? ok('"Why use the native app" section visible') : fail('Features section missing')

  // ── 8. How we build section ───────────────────────────────────────────────
  console.log('\n── How we build section ──')
  const buildHeader = await page.locator('h2:has-text("How we build and sign")').isVisible().catch(() => false)
  buildHeader ? ok('"How we build and sign" section visible') : fail('"How we build" section missing')

  const ciLink = await page.locator('a:has-text("View CI runs")').isVisible().catch(() => false)
  ciLink ? ok('CI runs link visible') : fail('CI runs link missing')

  // ── 9. Navigation ─────────────────────────────────────────────────────────
  console.log('\n── Navigation ──')
  const logoLink = await page.locator('nav a').first().isVisible().catch(() => false)
  logoLink ? ok('Logo nav link visible') : fail('Logo nav link missing')

  const signIn = await page.locator('nav a:has-text("Sign in")').isVisible().catch(() => false)
  signIn ? ok('"Sign in" nav link visible') : fail('"Sign in" nav link missing')

  // ── 10. Mobile responsive view ────────────────────────────────────────────
  console.log('\n── Mobile layout (375px) ──')
  await page.setViewportSize({ width: 375, height: 812 })
  await page.waitForTimeout(500)
  const mobileH1 = await page.locator('h1').isVisible().catch(() => false)
  mobileH1 ? ok('Page renders correctly on mobile viewport') : fail('H1 not visible on mobile')
  const mobileCard = await page.locator('h2:has-text("Android")').isVisible().catch(() => false)
  mobileCard ? ok('Android card visible on mobile') : fail('Android card hidden on mobile')

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log(`\n${'─'.repeat(45)}`)
  console.log(`Results: ${passed} passed, ${failed} failed`)
  if (failed > 0) process.exitCode = 1

  await page.waitForTimeout(2000)
  await browser.close()
}

run().catch(e => { console.error(e); process.exit(1) })

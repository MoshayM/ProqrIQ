const { chromium } = require('playwright')

async function run() {
  const browser = await chromium.launch({ headless: false, slowMo: 100 })
  const ctx  = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await ctx.newPage()

  await page.goto('https://github.com/login', { waitUntil: 'domcontentloaded', timeout: 15000 })
  const url = page.url()
  if (!url.includes('login')) {
    console.log('Already logged in')
  } else {
    console.log('Not logged in — navigating anyway to check public info')
  }

  // Check actions
  await page.goto('https://github.com/MoshayM/ProqrIQ/actions', {
    waitUntil: 'networkidle', timeout: 20000,
  })
  await page.waitForTimeout(2000)

  if (page.url().includes('login')) {
    console.log('BLOCKED: Repo is private, need GitHub login')
    await browser.close(); return
  }

  // Grab relevant text lines
  const lines = await page.evaluate(() =>
    document.body.innerText.split('\n')
      .map(l => l.trim()).filter(l => l.length > 2)
      .filter(l => /Windows|Android|iOS|SAST|CodeQL|success|fail|progress|queued|minutes|hours|completed/i.test(l))
      .slice(0, 25)
  )
  console.log('\n── Actions ──')
  console.log(lines.join('\n') || '(nothing matched)')

  await page.screenshot({ path: 'ci-status.png' })
  console.log('\nScreenshot: ci-status.png')
  await browser.close()
}
run().catch(e => { console.error(e.message); process.exit(1) })

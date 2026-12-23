const { chromium } = require('playwright')

async function run() {
  const browser = await chromium.launch({ headless: false, slowMo: 80 })
  const ctx  = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await ctx.newPage()

  // Find the run IDs for the failing workflows from the Actions page
  await page.goto('https://github.com/MoshayM/ProqrIQ/actions', {
    waitUntil: 'networkidle', timeout: 20000,
  })
  await page.waitForTimeout(1500)

  // Get links to individual runs for the latest commit
  const runLinks = await page.evaluate(() => {
    const links = []
    document.querySelectorAll('a[href*="/actions/runs/"]').forEach(a => {
      if (!links.includes(a.href)) links.push(a.href)
    })
    return links.slice(0, 10)
  })
  console.log('Run links found:', runLinks)

  // Visit the first failing run (Windows EXE should be one of them)
  const windowsRun = runLinks.find(l => l.includes('/runs/'))
  if (!windowsRun) { console.log('No run links found'); await browser.close(); return }

  // Check each run for Windows/Android failures
  for (const link of runLinks.slice(0, 6)) {
    await page.goto(link, { waitUntil: 'domcontentloaded', timeout: 15000 })
    await page.waitForTimeout(1500)

    const title = await page.locator('h1, [data-testid="workflow-job-name"]').first().textContent().catch(() => '')
    const failed = await page.locator('.job-step-failed, [data-step-conclusion="failure"], [aria-label*="failed"]').count()

    // Get any error text visible
    const errorLines = await page.evaluate(() =>
      document.body.innerText.split('\n')
        .map(l => l.trim())
        .filter(l => l && /error|Error|FAILED|failed|cargo|tauri|npm|node/i.test(l))
        .slice(0, 15)
    )

    console.log(`\n── ${link.split('/').pop()} ──`)
    console.log('Title:', title?.trim())
    console.log('Errors:', errorLines.join('\n') || '(none visible)')

    await page.screenshot({ path: `run-${link.split('/').pop()}.png` })
  }

  await browser.close()
}
run().catch(e => { console.error(e.message); process.exit(1) })

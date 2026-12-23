const { chromium } = require('playwright')

async function run() {
  const browser = await chromium.launch({ headless: false, slowMo: 200 })
  const ctx  = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await ctx.newPage()

  console.log('Opening GitHub Actions…')
  await page.goto('https://github.com/MoshayM/ProqrIQ/actions', { waitUntil: 'domcontentloaded', timeout: 20000 })
  await page.waitForTimeout(3000)

  // Grab the first few workflow run rows
  const rows = await page.locator('[data-testid="workflow-run-row"], .workflow-runs-list .Box-row, .js-check-run-row').all()

  if (rows.length === 0) {
    // Fallback: scrape visible text from the runs list
    const text = await page.locator('ul.ActionList, .workflow-runs-list, [aria-label*="workflow"]').textContent().catch(() => '')
    if (text) {
      console.log('\nRuns found:\n' + text.trim().slice(0, 1500))
    } else {
      // Take a screenshot snapshot of what's visible
      const titles   = await page.locator('h4, .text-bold, [class*="run-name"], [data-testid*="run"]').allTextContents()
      const statuses = await page.locator('[class*="octicon-check"], [class*="octicon-x"], [class*="octicon-dot"], [title*="in progress"], [title*="queued"], [title*="success"], [title*="failure"]').allTextContents()
      console.log('\nTitles:', titles.slice(0, 10))
      console.log('Status icons:', statuses.slice(0, 10))
    }
  } else {
    for (const row of rows.slice(0, 5)) {
      console.log(await row.textContent())
    }
  }

  // More targeted: look for "Build Windows EXE" specifically
  const winRun = page.locator('text=Build Windows EXE').first()
  const winVisible = await winRun.isVisible().catch(() => false)
  if (winVisible) {
    console.log('\n── Build Windows EXE run found ──')
    // Try to get the status icon near it
    const parent = winRun.locator('xpath=ancestor::*[5]')
    const parentText = await parent.textContent().catch(() => '')
    console.log(parentText.replace(/\s+/g, ' ').trim().slice(0, 300))
  }

  // Also look for any "in progress", "success", "failure" text near Windows
  const statusEl = await page.locator('[aria-label*="Windows"], [title*="Windows"]').allTextContents().catch(() => [])
  if (statusEl.length) console.log('\nWindows status elements:', statusEl)

  await page.waitForTimeout(3000)
  await browser.close()
}

run().catch(e => { console.error(e); process.exit(1) })

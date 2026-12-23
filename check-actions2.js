const { chromium } = require('playwright')
const path = require('path')

async function run() {
  const browser = await chromium.launch({ headless: false, slowMo: 150 })

  // Try with any saved GitHub session first
  const ctx  = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    storageState: undefined,
  })
  const page = await ctx.newPage()

  await page.goto('https://github.com/MoshayM/ProqrIQ/actions', { waitUntil: 'networkidle', timeout: 25000 })
  const url = page.url()
  console.log('Final URL:', url)

  if (url.includes('login') || url.includes('session')) {
    console.log('⚠ GitHub requires login — repo is private')
    console.log('Visit manually: https://github.com/MoshayM/ProqrIQ/actions')
    await browser.close()
    return
  }

  // Try to find workflow runs
  await page.waitForTimeout(2000)

  // Get ALL text from the runs area
  const bodyText = await page.evaluate(() => {
    const selectors = [
      '[data-view-component="true"]',
      '.workflow-runs-list',
      '.js-workflow-run-list',
      '[aria-label="workflow runs"]',
    ]
    for (const s of selectors) {
      const el = document.querySelector(s)
      if (el) return el.innerText
    }
    // fallback: scan for status keywords
    const all = document.body.innerText
    const lines = all.split('\n').filter(l =>
      l.match(/Build Windows|Build Android|success|failure|in_progress|queued|completed/i)
    )
    return lines.slice(0, 20).join('\n')
  })

  console.log('\n── Relevant workflow text ──')
  console.log(bodyText?.slice(0, 2000) || '(nothing found)')

  await page.screenshot({ path: 'actions-screenshot.png', fullPage: false })
  console.log('\nScreenshot saved to actions-screenshot.png')

  await browser.close()
}

run().catch(e => { console.error(e); process.exit(1) })

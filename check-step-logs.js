const { chromium } = require('playwright')

// Run IDs from previous scrape:
// 51087534320 = Build Windows EXE #4
// 51087534308 = Build Android APK #8
// 51087534426 = CI #139

async function getRunDetail(page, runId, label) {
  await page.goto(`https://github.com/MoshayM/ProqrIQ/actions/runs/${runId}`, {
    waitUntil: 'networkidle', timeout: 20000,
  })
  await page.waitForTimeout(1500)
  console.log(`\n${'═'.repeat(50)}`)
  console.log(`${label} (run ${runId})`)
  console.log('═'.repeat(50))

  // Click on failed job to expand
  const failedJob = page.locator('[class*="fail"], [data-conclusion="failure"], svg[class*="fail"]').first()
  if (await failedJob.isVisible().catch(() => false)) {
    await failedJob.click().catch(() => {})
    await page.waitForTimeout(1000)
  }

  // Try to find the specific error in the job steps
  const stepErrors = await page.evaluate(() => {
    const lines = []
    // Look for red/failed step text
    document.querySelectorAll('[class*="step"], [data-step]').forEach(el => {
      const txt = el.innerText?.trim()
      if (txt && txt.length > 5) lines.push(txt.slice(0, 200))
    })
    if (lines.length) return lines

    // Fallback: any error-looking text
    return document.body.innerText.split('\n')
      .map(l => l.trim())
      .filter(l => l && /error|Error|FAILED|cargo|tauri|audit|npm ERR|Exit code/i.test(l))
      .slice(0, 20)
  })

  console.log(stepErrors.slice(0, 15).join('\n') || '(no step details visible — may need login)')
  await page.screenshot({ path: `run-detail-${runId}.png` })
}

async function run() {
  const browser = await chromium.launch({ headless: false, slowMo: 60 })
  const ctx  = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  await getRunDetail(page, '51087534320', 'Build Windows EXE #4')
  await getRunDetail(page, '51087534308', 'Build Android APK #8')
  await getRunDetail(page, '51087534426', 'CI #139')

  await browser.close()
}
run().catch(e => { console.error(e.message); process.exit(1) })

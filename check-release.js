const { chromium } = require('playwright')
const os = require('os')
const path = require('path')

async function run() {
  // Use the real Chrome user profile so GitHub session is active
  const userDataDir = path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'User Data')

  let browser
  try {
    browser = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      slowMo: 200,
      viewport: { width: 1280, height: 900 },
      channel: 'chrome',
      args: ['--no-sandbox', '--profile-directory=Default'],
    })
  } catch {
    // Fallback: regular Edge profile
    const edgeDir = path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data')
    browser = await chromium.launchPersistentContext(edgeDir, {
      headless: false,
      slowMo: 200,
      viewport: { width: 1280, height: 900 },
      channel: 'msedge',
      args: ['--no-sandbox', '--profile-directory=Default'],
    })
  }

  const page = browser.pages()[0] || await browser.newPage()

  // ── 1. Check Releases ───────────────────────────────────────────────────
  console.log('\n── GitHub Releases ──')
  await page.goto('https://github.com/MoshayM/ProqrIQ/releases', {
    waitUntil: 'domcontentloaded', timeout: 25000,
  })
  await page.waitForTimeout(2500)

  const url = page.url()
  if (url.includes('login')) {
    console.log('Not logged in to GitHub in this profile')
    await browser.close(); return
  }

  // Grab release entries
  const releases = await page.evaluate(() => {
    const items = []
    document.querySelectorAll('[data-hpc] section, .release, [class*="release"]').forEach(el => {
      const text = el.innerText?.replace(/\s+/g, ' ').trim()
      if (text) items.push(text.slice(0, 400))
    })
    // fallback: look for tag names
    if (items.length === 0) {
      document.querySelectorAll('a[href*="/releases/tag/"]').forEach(a => {
        items.push(a.innerText.trim() + '  →  ' + a.href)
      })
    }
    return items
  })

  if (releases.length === 0) {
    // Final fallback: relevant lines from body text
    const bodyLines = await page.evaluate(() =>
      document.body.innerText.split('\n')
        .map(l => l.trim())
        .filter(l => l && (l.match(/windows|android|ios|v\d|release|apk|exe|\.zip|sha256/i)))
        .slice(0, 30)
    )
    console.log(bodyLines.length ? bodyLines.join('\n') : '(no releases found or page not loaded)')
  } else {
    releases.slice(0, 5).forEach((r, i) => console.log(`\n[${i + 1}] ${r}`))
  }

  // ── 2. Check Actions runs ────────────────────────────────────────────────
  console.log('\n── GitHub Actions (recent runs) ──')
  await page.goto('https://github.com/MoshayM/ProqrIQ/actions', {
    waitUntil: 'domcontentloaded', timeout: 20000,
  })
  await page.waitForTimeout(2500)

  const actionLines = await page.evaluate(() =>
    document.body.innerText.split('\n')
      .map(l => l.trim())
      .filter(l => l && l.match(/Build Windows|Build Android|Build iOS|success|failure|progress|queued|completed|minutes? ago|hours? ago/i))
      .slice(0, 20)
  )
  console.log(actionLines.length ? actionLines.join('\n') : '(no action lines found)')

  await page.waitForTimeout(2000)
  await browser.close()
}

run().catch(e => { console.error(e.message); process.exit(1) })

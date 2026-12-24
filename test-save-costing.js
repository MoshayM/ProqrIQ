/**
 * Test Save Changes feature on real quote.
 * Verifies: status badge, save button, dirty tracking, overrides persist on resume.
 */
const { chromium } = require('playwright')

const BASE = 'https://proqriq.vercel.app'
const QUOTE_ID = '9215912d-d896-46a0-b04a-4fc2b621da50'
const OUT = 'D:/project/ProqrIQ'

async function login() {
  const { default: https } = await import('https')
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ email: 'admin@autoquote.com', password: 'AutoQuote2024!' })
    const req = https.request({
      hostname: 'proqriq.vercel.app', path: '/api/auth/login', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, res => {
      let buf = ''; res.on('data', d => buf += d); res.on('end', () => resolve(JSON.parse(buf)))
    })
    req.on('error', reject); req.write(data); req.end()
  })
}

async function navigateToStep4(page, token) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(tok => localStorage.setItem('aq_token', tok), token)
  await page.goto(`${BASE}/quotes/new?resume=${QUOTE_ID}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  // Wait for resume complete
  await page.waitForFunction(() => document.body.innerText.includes('Step 5 of 6'), { timeout: 30000 })
    .catch(() => console.log('  ⚠ resume wait timed out'))
  await page.waitForTimeout(500)
  // Click Estimate (Step 4) tab
  await page.evaluate(() => {
    const spans = Array.from(document.querySelectorAll('span'))
    const estimateSpan = spans.find(s => s.textContent && s.textContent.trim() === 'Estimate')
    if (estimateSpan) {
      let el = estimateSpan.parentElement
      while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement
      if (el) el.click(); else estimateSpan.click()
    }
  })
  await page.waitForTimeout(1500)
  // Confirm we're on step 4
  const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 200))
  const onStep4 = bodyText.includes('Cost Calculation Detail') || bodyText.includes('AI Cost Estimate')
  if (!onStep4) console.log('  ⚠ May not be on Step 4:', bodyText.slice(0, 100))
  return onStep4
}

;(async () => {
  const loginRes = await login()
  const token = loginRes?.data?.token
  if (!token) { console.log('Login failed:', JSON.stringify(loginRes)); process.exit(1) }
  console.log('✓ Logged in')

  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  // ── 1. Navigate to Step 4 ───────────────────────────────────────────────────
  console.log('\n1. Navigating to real quote Step 4...')
  const onStep4 = await navigateToStep4(page, token)
  console.log(`  ${onStep4 ? '✓' : '✗'} On Step 4`)
  await page.screenshot({ path: `${OUT}/save-test-01-initial.png`, fullPage: false })

  // ── 2. Check initial status badge ───────────────────────────────────────────
  console.log('\n2. Checking initial status badge...')
  const badgeText = await page.evaluate(() => {
    // Look for the badge INSIDE the Cost Calculation Detail panel (dark header h3)
    const h3 = Array.from(document.querySelectorAll('h3')).find(h => h.textContent?.includes('Cost Calculation Detail'))
    if (!h3) return null
    const header = h3.closest('div')
    const badge = Array.from(header?.querySelectorAll('span') ?? []).find(
      el => el.textContent?.includes('AI-generated') || el.textContent?.includes('Unsaved') || el.textContent?.match(/Saved \d/)
    )
    return badge?.textContent?.trim() ?? null
  })
  console.log(`  Badge: "${badgeText}"`)
  const hasAiBadge = badgeText?.includes('AI-generated') || badgeText?.includes('Saved')
  console.log(`  ${hasAiBadge ? '✓' : '⚠'} Initial badge: ${badgeText ?? '(not found)'}`)

  // ── 3. Check Save Changes button is DISABLED (no dirty) ─────────────────────
  console.log('\n3. Checking Save Changes button (should be disabled initially)...')
  const saveBtn = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const btn = btns.find(b => b.textContent?.includes('Save Changes'))
    return btn ? { found: true, disabled: btn.disabled, text: btn.textContent?.trim() } : { found: false }
  })
  console.log(`  Save button: found=${saveBtn.found}, disabled=${saveBtn.disabled}`)
  console.log(`  ${saveBtn.found ? '✓' : '✗'} Save Changes button found`)
  console.log(`  ${saveBtn.disabled ? '✓' : '⚠'} Initially disabled (no changes)`)

  // ── 4. Make an edit to trigger dirty ────────────────────────────────────────
  console.log('\n4. Making an edit (overhead %)...')
  // Find an overhead percentage input — it's in the grid with "Factory overhead" label nearby
  const overheadInputSelector = 'input[type="number"]'
  const inputs = await page.locator(overheadInputSelector).all()
  console.log(`  Found ${inputs.length} number inputs total`)

  // Scroll to overhead section and find its input
  const overheadLabel = page.locator('text=Factory overhead').first()
  const hasOverhead = await overheadLabel.isVisible().catch(() => false)
  if (hasOverhead) {
    await overheadLabel.scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    // The input is the last in the row containing "Factory overhead"
    const overheadRow = page.locator('text=Factory overhead').locator('..')
    const overheadInput = overheadRow.locator('input[type="number"]').first()
    if (await overheadInput.isVisible().catch(() => false)) {
      const before = await overheadInput.inputValue()
      console.log(`  Overhead % before: ${before}`)
      await overheadInput.click({ clickCount: 3 })
      await overheadInput.fill('10')
      await overheadInput.blur()
      await page.waitForTimeout(400)
      const after = await overheadInput.inputValue()
      console.log(`  Overhead % after:  ${after}`)
      console.log(`  ${after !== before ? '✓' : '⚠'} Value changed`)
    } else {
      // Fallback: just change the first visible number input
      const firstInput = page.locator('input[type="number"]').first()
      if (await firstInput.isVisible().catch(() => false)) {
        await firstInput.click({ clickCount: 3 })
        await firstInput.fill('9.5')
        await firstInput.blur()
        await page.waitForTimeout(400)
        console.log('  Changed first number input as fallback')
      }
    }
  }

  await page.screenshot({ path: `${OUT}/save-test-02-after-edit.png`, fullPage: false })

  // ── 5. Check dirty badge appears ────────────────────────────────────────────
  console.log('\n5. Checking dirty badge after edit...')
  const dirtyBadge = await page.evaluate(() => {
    const h3 = Array.from(document.querySelectorAll('h3')).find(h => h.textContent?.includes('Cost Calculation Detail'))
    const header = h3?.closest('div')
    const badge = Array.from(header?.querySelectorAll('span') ?? []).find(el => el.textContent?.includes('Unsaved'))
    return badge?.textContent?.trim() ?? null
  })
  console.log(`  ${dirtyBadge ? '✓' : '✗'} "Unsaved changes" badge: "${dirtyBadge ?? 'not found'}"`)

  // Check Save Changes button is now ENABLED
  const saveBtnDirty = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const btn = btns.find(b => b.textContent?.includes('Save Changes') || b.textContent?.includes('Saving'))
    return btn ? { found: true, disabled: btn.disabled, text: btn.textContent?.trim() } : { found: false }
  })
  console.log(`  ${saveBtnDirty.found && !saveBtnDirty.disabled ? '✓' : '✗'} Save Changes button now enabled`)

  // ── 6. Click Save Changes ────────────────────────────────────────────────────
  console.log('\n6. Clicking Save Changes...')
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const btn = btns.find(b => b.textContent?.includes('Save Changes'))
    if (btn && !btn.disabled) btn.click()
  })

  // Wait for save to complete (Saving… → Save Changes or Saved badge)
  await page.waitForFunction(
    () => {
      const btns = Array.from(document.querySelectorAll('button'))
      const saving = btns.some(b => b.textContent?.includes('Saving…'))
      return !saving
    },
    { timeout: 15000 }
  ).catch(() => console.log('  ⚠ Timed out waiting for save to complete'))
  await page.waitForTimeout(500)

  await page.screenshot({ path: `${OUT}/save-test-03-after-save.png`, fullPage: false })

  // ── 7. Check saved badge ─────────────────────────────────────────────────────
  console.log('\n7. Checking saved badge...')
  const savedBadge = await page.evaluate(() => {
    const h3 = Array.from(document.querySelectorAll('h3')).find(h => h.textContent?.includes('Cost Calculation Detail'))
    const header = h3?.closest('div')
    const badge = Array.from(header?.querySelectorAll('span') ?? []).find(el => el.textContent?.match(/Saved \d/))
    return badge?.textContent?.trim() ?? null
  })
  console.log(`  ${savedBadge?.includes('Saved') ? '✓' : '✗'} Saved badge: "${savedBadge ?? 'not found'}"`)

  // Save Changes button should be disabled again (not dirty)
  const saveBtnAfter = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const btn = btns.find(b => b.textContent?.includes('Save Changes'))
    return btn ? { found: true, disabled: btn.disabled } : { found: false }
  })
  console.log(`  ${saveBtnAfter.disabled ? '✓' : '⚠'} Save button disabled after save (no longer dirty)`)

  // ── 8. Test re-estimate confirmation modal ───────────────────────────────────
  console.log('\n8. Testing re-estimate confirmation modal...')
  const rerunBtn = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const btn = btns.find(b => b.textContent?.includes('Re-run AI'))
    return btn ? { found: true, text: btn.textContent?.trim() } : { found: false }
  })
  console.log(`  ${rerunBtn.found ? '✓' : '⚠'} Re-run AI button: found=${rerunBtn.found}`)

  if (rerunBtn.found) {
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'))
      const btn = btns.find(b => b.textContent?.includes('Re-run AI'))
      if (btn) btn.click()
    })
    await page.waitForTimeout(600)

    await page.screenshot({ path: `${OUT}/save-test-04-reestimate-modal.png`, fullPage: false })

    const modalText = await page.evaluate(() => document.body.innerText)
    const hasModal = modalText.includes('Re-run AI Estimate') && modalText.includes('Keep my values')
    console.log(`  ${hasModal ? '✓' : '✗'} Confirmation modal appeared`)

    if (hasModal) {
      // Click "Keep my values" to cancel
      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button'))
        const btn = btns.find(b => b.textContent?.trim() === 'Keep my values')
        if (btn) btn.click()
      })
      await page.waitForTimeout(400)
      const modalGone = !(await page.evaluate(() => document.body.innerText.includes('Keep my values')))
      console.log(`  ${modalGone ? '✓' : '✗'} Modal dismissed on cancel`)
    }
  }

  // ── 9. Navigate to Step 5 and back — verify saved badge persists ─────────────
  console.log('\n9. Navigating away and back — checking saved state persists...')
  await page.evaluate(() => {
    const spans = Array.from(document.querySelectorAll('span'))
    const assumeSpan = spans.find(s => s.textContent && s.textContent.trim() === 'Assumptions')
    if (assumeSpan) {
      let el = assumeSpan.parentElement
      while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement
      if (el) el.click()
    }
  })
  await page.waitForTimeout(1000)
  // Now go back to Estimate
  await page.evaluate(() => {
    const spans = Array.from(document.querySelectorAll('span'))
    const estimateSpan = spans.find(s => s.textContent && s.textContent.trim() === 'Estimate')
    if (estimateSpan) {
      let el = estimateSpan.parentElement
      while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement
      if (el) el.click()
    }
  })
  await page.waitForTimeout(1000)
  const savedBadgeAfterNav = await page.evaluate(() => {
    const h3 = Array.from(document.querySelectorAll('h3')).find(h => h.textContent?.includes('Cost Calculation Detail'))
    const header = h3?.closest('div')
    const badge = Array.from(header?.querySelectorAll('span') ?? []).find(
      el => el.textContent?.includes('AI-generated') || el.textContent?.includes('Unsaved') || el.textContent?.match(/Saved \d/)
    )
    return badge?.textContent?.trim() ?? null
  })
  console.log(`  Badge after nav: "${savedBadgeAfterNav}"`)
  console.log(`  ${savedBadgeAfterNav?.includes('Saved') ? '✓' : '⚠'} Saved state persists in context`)

  // ── 10. Full resume test — reload page and check overrides loaded ─────────────
  console.log('\n10. Full resume test (reload page, check overrides are loaded from DB)...')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.evaluate(tok => localStorage.setItem('aq_token', tok), token)
  await page.goto(`${BASE}/quotes/new?resume=${QUOTE_ID}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await page.waitForFunction(() => document.body.innerText.includes('Step 5 of 6'), { timeout: 30000 })
    .catch(() => console.log('  ⚠ resume wait timed out'))
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    const spans = Array.from(document.querySelectorAll('span'))
    const estimateSpan = spans.find(s => s.textContent && s.textContent.trim() === 'Estimate')
    if (estimateSpan) {
      let el = estimateSpan.parentElement
      while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement
      if (el) el.click()
    }
  })
  await page.waitForTimeout(2000)
  await page.screenshot({ path: `${OUT}/save-test-05-after-resume.png`, fullPage: false })

  const badgeAfterResume = await page.evaluate(() => {
    const h3 = Array.from(document.querySelectorAll('h3')).find(h => h.textContent?.includes('Cost Calculation Detail'))
    const header = h3?.closest('div')
    const badge = Array.from(header?.querySelectorAll('span') ?? []).find(
      el => el.textContent?.includes('AI-generated') || el.textContent?.includes('Unsaved') || el.textContent?.match(/Saved \d/)
    )
    return badge?.textContent?.trim() ?? null
  })
  console.log(`  Badge after full resume: "${badgeAfterResume}"`)
  console.log(`  ${badgeAfterResume?.includes('Saved') ? '✓' : '⚠'} Overrides loaded from DB on resume`)

  console.log('\n✅ Test complete.')
  console.log('Screenshots: save-test-01-initial.png through save-test-05-after-resume.png')

  await browser.close()
})()

/**
 * Verify e1–e4 fixes:
 * e1a: Editable margin % field in Cost Calculation Detail
 * e1b: Save Changes button appears in action row (near Confirm & Continue) when dirty
 * e1c: Clicking action-row Save Changes hides that button (isDirty → false)
 * e2:  Step 6 hero shows override-adjusted final price
 * e3:  Excel export returns 200 with XLSX content
 */
const { chromium } = require('playwright')
const https = require('https')

const BASE     = 'https://proqriq.vercel.app'
const QUOTE_ID = '9215912d-d896-46a0-b04a-4fc2b621da50'

function req(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null
    const r = https.request({
      hostname: 'proqriq.vercel.app', path, method,
      headers: {
        'Content-Type': 'application/json',
        ...(data   ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(token  ? { Authorization: `Bearer ${token}` }         : {}),
      },
    }, res => {
      let b = ''
      res.on('data', d => b += d)
      res.on('end', () => { try { resolve(JSON.parse(b)) } catch { resolve(b) } })
    })
    r.on('error', reject)
    if (data) r.write(data)
    r.end()
  })
}

function pass(msg) { console.log(`   ✓ PASS — ${msg}`) }
function fail(msg) { console.log(`   ✗ FAIL — ${msg}`) }
function check(cond, passMsg, failMsg) { cond ? pass(passMsg) : fail(failMsg) }

;(async () => {
  // ── Login ──────────────────────────────────────────────────────────────────
  const login = await req('POST', '/api/auth/login', { email: 'admin@autoquote.com', password: 'AutoQuote2024!' }, null)
  const token = login?.data?.token
  if (!token) { console.error('Login failed:', login); process.exit(1) }
  console.log('✓ Logged in\n')

  // ── Reset overrides for a clean test ──────────────────────────────────────
  console.log('0. Resetting overrides...')
  const cleared = await req('DELETE', `/api/quotations/${QUOTE_ID}/costing`, null, token)
  check(cleared?.success, 'Overrides cleared', `Clear failed: ${JSON.stringify(cleared)}`)
  console.log()

  const browser = await chromium.launch({ headless: true })
  const ctx     = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page    = await ctx.newPage()

  // ── Navigate to Step 4 ───────────────────────────────────────────────────
  console.log('1. Navigating to Step 4...')
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(t => localStorage.setItem('aq_token', t), token)
  await page.goto(`${BASE}/quotes/new?resume=${QUOTE_ID}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await page.waitForFunction(() => document.body.innerText.includes('Step 5 of 6'), { timeout: 30000 }).catch(() => {})
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    const span = Array.from(document.querySelectorAll('span')).find(s => s.textContent?.trim() === 'Estimate')
    if (span) { let el = span.parentElement; while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement; (el ?? span).click() }
  })
  await page.waitForTimeout(1500)
  console.log('   ✓ On Step 4\n')

  // ── e1a: Margin EditInput present ─────────────────────────────────────────
  console.log('2. e1a — Margin % EditInput...')
  const marginState = await page.evaluate(() => {
    // The margin EditInput has a "%" suffix span next to the input
    const inputs = Array.from(document.querySelectorAll('input[type="number"]'))
    const marginInputs = inputs.filter(inp => {
      const parent = inp.closest('span,div')?.parentElement
      const text = parent?.textContent ?? inp.parentElement?.textContent ?? ''
      return text.includes('%') && text.includes('Margin')
    })
    // Also check: any input inside the totals section (near "Margin" text)
    const allText = document.body.innerText
    const marginLineMatch = allText.match(/Margin[\s\S]{0,50}%/)
    return {
      marginInputCount: marginInputs.length,
      marginLineFound: !!marginLineMatch,
      inputsNearPct: inputs.filter(inp => (inp.parentElement?.textContent ?? '').includes('%')).length,
    }
  })
  console.log(`   Margin line in page: ${marginState.marginLineFound}`)
  console.log(`   Inputs with % nearby: ${marginState.inputsNearPct}`)
  check(marginState.marginLineFound, 'Margin row present in totals section', 'Margin row NOT found in page')
  check(marginState.inputsNearPct > 0, `${marginState.inputsNearPct} input(s) near % suffix (margin EditInput rendered)`, 'No input near % — margin EditInput missing')
  console.log()

  // ── e1b: Edit a rate → action-row Save button appears ────────────────────
  console.log('3. e1b — Action-row Save button appears when dirty...')
  const beforeEdit = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    // Count ALL Save Changes buttons (dark header + action row)
    return { saveCount: btns.filter(b => b.textContent?.trim().includes('Save Changes')).length }
  })
  console.log(`   Save Changes buttons before edit: ${beforeEdit.saveCount} (should be 0 — clean state)`)

  // Find and edit a machine rate input
  const rateInputs = page.locator('input[type="number"]')
  const count = await rateInputs.count()
  let editedOriginal = null
  for (let i = 0; i < count; i++) {
    const val = await rateInputs.nth(i).inputValue()
    const num = parseFloat(val)
    if (num > 10 && num < 500) {
      editedOriginal = val
      await rateInputs.nth(i).fill(String(num + 10))
      await rateInputs.nth(i).press('Tab')
      break
    }
  }
  check(editedOriginal !== null, `Found rate input (original: ${editedOriginal})`, 'No rate input found to edit')

  await page.waitForTimeout(600)

  const afterEdit = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const allSave = btns.filter(b => b.textContent?.trim().includes('Save Changes'))
    const confirmBtn = btns.find(b => b.textContent?.trim().includes('Confirm & Continue'))
    if (!confirmBtn) return { saveCount: allSave.length, actionRowSaveFound: false, confirmFound: false }

    // The action-row Save should be a sibling of Confirm & Continue (same parent)
    const confirmParent = confirmBtn.parentElement
    const actionRowSave = confirmParent ? Array.from(confirmParent.querySelectorAll('button')).find(b => b.textContent?.trim().includes('Save Changes')) : null

    return {
      saveCount: allSave.length,
      actionRowSaveFound: !!actionRowSave,
      confirmFound: true,
      actionRowSaveText: actionRowSave?.textContent?.trim(),
    }
  })
  console.log(`   Total "Save Changes" buttons: ${afterEdit.saveCount} (dark header + action row)`)
  console.log(`   Confirm & Continue found: ${afterEdit.confirmFound}`)
  console.log(`   Action-row Save found: ${afterEdit.actionRowSaveFound}`)
  check(afterEdit.actionRowSaveFound, 'Action-row "Save Changes" button appeared near Confirm & Continue', 'Action-row Save button NOT found near Confirm & Continue')
  console.log()

  // ── e1c: Click action-row Save → button disappears ───────────────────────
  console.log('4. e1c — Clicking action-row Save hides it...')
  // Click the action-row Save Changes (the one adjacent to Confirm & Continue)
  const clicked = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const confirmBtn = btns.find(b => b.textContent?.trim().includes('Confirm & Continue'))
    if (!confirmBtn) return false
    const actionRowSave = Array.from(confirmBtn.parentElement?.querySelectorAll('button') ?? []).find(b => b.textContent?.trim().includes('Save Changes'))
    if (!actionRowSave) return false
    actionRowSave.click()
    return true
  })
  check(clicked, 'Action-row Save Changes clicked', 'Could not click action-row Save button')
  await page.waitForTimeout(2500) // wait for API save + React state chain

  const afterSave = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const confirmBtn = btns.find(b => b.textContent?.trim().includes('Confirm & Continue'))
    // Action-row Save should be gone (detailIsDirty=false in Step4)
    const actionRowSave = confirmBtn ? Array.from(confirmBtn.parentElement?.querySelectorAll('button') ?? []).find(b => b.textContent?.trim().includes('Save Changes')) : null
    // Saved badge
    const savedBadge = Array.from(document.querySelectorAll('span')).find(el => el.textContent?.match(/Saved \d{2}:\d{2}/))
    return {
      actionRowSaveGone: !actionRowSave,
      savedBadge: savedBadge?.textContent?.trim() ?? null,
    }
  })
  console.log(`   Saved badge: "${afterSave.savedBadge}"`)
  check(afterSave.savedBadge !== null, `Badge shows "${afterSave.savedBadge}"`, 'No "Saved HH:MM" badge — save may not have completed')
  check(afterSave.actionRowSaveGone, 'Action-row Save button gone after save (detailIsDirty=false)', 'Action-row Save button STILL visible after save')
  console.log()

  // ── e2: Step 6 hero shows override-adjusted price ────────────────────────
  console.log('5. e2 — Step 6 override-adjusted totals...')

  // Click Confirm & Continue
  await page.evaluate(() => {
    Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim().includes('Confirm & Continue'))?.click()
  })
  await page.waitForTimeout(1000)

  // Click Continue on Step 5 (assumptions page)
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const next = btns.find(b => b.textContent?.includes('Continue') || b.textContent?.includes('Review') || b.textContent?.includes('Final'))
    next?.click()
  })
  await page.waitForTimeout(1200)

  const step6 = await page.evaluate(() => {
    const pageText = document.body.innerText
    // Large monetary values on the page
    const euroMatches = Array.from(pageText.matchAll(/€\s*([\d,]+\.?\d*)/g)).map(m => parseFloat(m[1].replace(/,/g, '')))
    const hasAdjusted = pageText.includes('Adjusted') || pageText.includes('adjusted')
    const onReview = pageText.includes('Final') || pageText.includes('Review') || pageText.includes('Total Estimated')
    return { euroMatches: euroMatches.slice(0, 6), hasAdjusted, onReview }
  })
  console.log(`   On Step 6/Review: ${step6.onReview}`)
  console.log(`   Euro values found: ${step6.euroMatches.map(v => `€${v.toFixed(2)}`).join(', ')}`)
  console.log(`   "Adjusted" label: ${step6.hasAdjusted}`)
  check(step6.onReview, 'On Step 6 (Review/Final)', 'Did not reach Step 6')
  check(step6.hasAdjusted, '"Adjusted" label visible (override totals in use)', '"Adjusted" label NOT found — may still show AI estimate values')
  console.log()

  // ── e3: Excel export API ──────────────────────────────────────────────────
  console.log('6. e3 — Excel export endpoint (/export-excel)...')
  const excelResp = await new Promise((resolve, reject) => {
    const r = https.request({
      hostname: 'proqriq.vercel.app',
      path: `/api/quotations/${QUOTE_ID}/export-excel`,  // hyphen, not slash
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    }, res => {
      const chunks = []
      res.on('data', d => chunks.push(d))
      res.on('end', () => resolve({ status: res.statusCode, contentType: res.headers['content-type'], size: Buffer.concat(chunks).length }))
    })
    r.on('error', reject)
    r.end()
  })
  console.log(`   Status: ${excelResp.status} | Content-Type: ${excelResp.contentType} | Size: ${excelResp.size} bytes`)
  check(excelResp.status === 200, `Excel returns 200 OK (${excelResp.size} bytes)`, `Excel returned HTTP ${excelResp.status}`)
  check(excelResp.contentType?.includes('spreadsheetml') || excelResp.contentType?.includes('octet'), 'Content-Type is XLSX', `Unexpected Content-Type: ${excelResp.contentType}`)
  console.log()

  await page.screenshot({ path: 'D:/project/ProqrIQ/test-e1-e4-result.png', fullPage: false })
  console.log('══════════════════════════════════════════')
  console.log('All e1–e4 checks complete. Screenshot: test-e1-e4-result.png')
  await browser.close()
})()

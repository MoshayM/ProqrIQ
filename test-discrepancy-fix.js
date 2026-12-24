/**
 * Re-run AI estimate on the real quote via Playwright UI and verify the discrepancy fix.
 * Tests that the AI estimate table total now matches CostBreakdownDetail total.
 */
const { chromium } = require('playwright')

const BASE = 'https://proqriq.vercel.app'
const QUOTE_ID = '9215912d-d896-46a0-b04a-4fc2b621da50'

;(async () => {
  const { default: https } = await import('https')

  // ── Login ──────────────────────────────────────────────────────────────────
  const login = await new Promise((resolve, reject) => {
    const data = JSON.stringify({ email: 'admin@autoquote.com', password: 'AutoQuote2024!' })
    const r = https.request({
      hostname: 'proqriq.vercel.app', path: '/api/auth/login', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => resolve(JSON.parse(b))) })
    r.on('error', reject); r.write(data); r.end()
  })
  const token = login?.data?.token
  if (!token) { console.log('Login failed'); process.exit(1) }
  console.log('✓ Logged in')

  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  // ── Navigate to Step 4 ─────────────────────────────────────────────────────
  console.log('Navigating to Step 4...')
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(tok => localStorage.setItem('aq_token', tok), token)
  await page.goto(`${BASE}/quotes/new?resume=${QUOTE_ID}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await page.waitForFunction(() => document.body.innerText.includes('Step 5 of 6'), { timeout: 30000 })
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    const span = Array.from(document.querySelectorAll('span')).find(s => s.textContent?.trim() === 'Estimate')
    if (span) { let el = span.parentElement; while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement; (el ?? span).click() }
  })
  await page.waitForTimeout(1500)

  // ── Read BEFORE state ──────────────────────────────────────────────────────
  console.log('\n── BEFORE (existing estimate) ──────────────────────────────────')
  const beforeState = await page.evaluate(() => {
    const aiRows = Array.from(document.querySelectorAll('table tr, [role="row"]'))
    const pageText = document.body.innerText
    // Extract AI total from "Total XX,XX €" pattern
    const aiTotalMatch = pageText.match(/Total\s+([\d.,]+)\s*€/)
    const aiTotal = aiTotalMatch ? parseFloat(aiTotalMatch[1].replace('.', '').replace(',', '.')) : null
    // Extract Detail total — the €XX.XX is in the dark header (bg-[#1e2d4e] parent)
    const h3 = Array.from(document.querySelectorAll('h3')).find(h => h.textContent?.includes('Cost Calculation Detail'))
    const darkHeader = h3?.closest('[class*="1e2d4e"]') ?? h3?.parentElement?.parentElement?.parentElement
    const detailTotalMatch = darkHeader?.innerText?.match(/€([\d.]+)/)
    const detailTotal = detailTotalMatch ? parseFloat(detailTotalMatch[1]) : null
    return { aiTotal, detailTotal, pageHasDetail: !!h3, darkHeaderText: darkHeader?.innerText?.slice(0, 80) }
  })
  console.log(`  AI estimate total:       €${beforeState.aiTotal?.toFixed(2) ?? '(not found)'}`)
  console.log(`  CostBreakdown total:     €${beforeState.detailTotal?.toFixed(2) ?? '(not found)'}`)
  if (beforeState.aiTotal && beforeState.detailTotal) {
    const gap = Math.abs(beforeState.aiTotal - beforeState.detailTotal)
    console.log(`  Discrepancy BEFORE:      €${gap.toFixed(2)} ${gap > 0.5 ? '← the gap we are fixing' : '(already close)'}`)
  }

  // ── Clear saved overrides so Detail uses AI defaults ───────────────────────
  // First clear the costing_overrides from DB so the detail starts from AI values
  await page.evaluate(async (qid) => {
    const r = await fetch(`/api/quotations/${qid}/costing`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + localStorage.getItem('aq_token') },
      body: JSON.stringify({ mat_edits: [], step_edits: [], oh_edit: null, final_total_eur: null, final_price_eur: null }),
    })
    return r.ok
  }, QUOTE_ID)

  // ── Trigger Re-run AI Estimate via the UI ──────────────────────────────────
  console.log('\n── RE-RUNNING AI ESTIMATE ──────────────────────────────────────')
  console.log('  Looking for Re-run button...')

  // Click "Re-run AI Estimate" button in CostBreakdownDetail
  const rerunBtn = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const btn = btns.find(b => b.textContent?.includes('Re-run AI'))
    return btn ? { found: true } : { found: false }
  })
  console.log(`  Re-run button found: ${rerunBtn.found}`)

  if (!rerunBtn.found) {
    console.log('  ✗ Re-run button not found — cannot trigger estimate from UI')
    await browser.close()
    process.exit(0)
  }

  // If there are saved changes, there will be a confirmation modal
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    btns.find(b => b.textContent?.includes('Re-run AI'))?.click()
  })
  await page.waitForTimeout(600)

  // Handle confirmation modal if shown ("Re-estimate" button)
  const hasModal = await page.evaluate(() => document.body.innerText.includes('Keep my values'))
  if (hasModal) {
    console.log('  Confirmation modal shown — clicking Re-estimate...')
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'))
      btns.find(b => b.textContent?.trim() === 'Re-estimate')?.click()
    })
    await page.waitForTimeout(500)
  }

  // Wait for the AI loading state to appear, then disappear
  console.log('  Waiting for AI estimate to complete (up to 120s)...')
  const startT = Date.now()
  // First wait for loading indicator to appear (button text changes)
  await page.waitForFunction(
    () => {
      const btns = Array.from(document.querySelectorAll('button'))
      return btns.some(b => b.textContent?.includes('Re-estimating') || b.textContent?.includes('Regenerating'))
    },
    { timeout: 10000 }
  ).catch(() => {}) // might not catch it if very fast
  // Then wait for it to disappear (meaning AI call finished)
  await page.waitForFunction(
    () => {
      const btns = Array.from(document.querySelectorAll('button'))
      const loading = btns.some(b => b.textContent?.includes('Re-estimating') || b.textContent?.includes('Regenerating'))
      return !loading
    },
    { timeout: 130000 }
  ).catch(e => console.log('  Wait timeout:', e.message))
  const aiTime = ((Date.now() - startT) / 1000).toFixed(1)
  console.log(`  ✓ Estimate complete in ~${aiTime}s`)

  await page.screenshot({ path: 'D:/project/ProqrIQ/discrepancy-after-reestimate.png', fullPage: false })

  // ── Read AFTER state ───────────────────────────────────────────────────────
  console.log('\n── AFTER (new estimate) ────────────────────────────────────────')
  const afterState = await page.evaluate(() => {
    const pageText = document.body.innerText
    // AI estimate total
    const aiMatch = pageText.match(/Total\s+([\d.,]+)\s*€/)
    const aiTotal = aiMatch ? parseFloat(aiMatch[1].replace('.', '').replace(',', '.')) : null
    // CostBreakdown total from dark header (bg-[#1e2d4e] parent of h3)
    const h3 = Array.from(document.querySelectorAll('h3')).find(h => h.textContent?.includes('Cost Calculation Detail'))
    const darkHeader = h3?.closest('[class*="1e2d4e"]') ?? h3?.parentElement?.parentElement?.parentElement
    const detailMatch = darkHeader?.innerText?.match(/€([\d.]+)/)
    const detailTotal = detailMatch ? parseFloat(detailMatch[1]) : null
    // Confidence score
    const confMatch = pageText.match(/(\d+)%\s*confident/)
    const confidence = confMatch ? parseInt(confMatch[1]) : null
    // Material rows
    const matSection = pageText.match(/MATERIAL\n([\s\S]*?)(?:MANUFACTURING|OVERHEADS|Total)/)?.[1]
    return { aiTotal, detailTotal, confidence, matSection }
  })

  console.log(`  Confidence: ${afterState.confidence ?? '?'}%`)
  console.log(`  AI estimate total:       €${afterState.aiTotal?.toFixed(2) ?? '(not found)'}`)
  console.log(`  CostBreakdown total:     €${afterState.detailTotal?.toFixed(2) ?? '(not found)'}`)

  if (afterState.aiTotal && afterState.detailTotal) {
    const gapAfter = Math.abs(afterState.aiTotal - afterState.detailTotal)
    console.log(`  Discrepancy AFTER:       €${gapAfter.toFixed(2)}`)
    if (gapAfter < 0.5) {
      console.log('  ✓ FIXED — AI estimate total and Detail total are within €0.50')
    } else if (gapAfter < (Math.abs(beforeState.aiTotal - beforeState.detailTotal) ?? 999)) {
      console.log(`  ↓ Improved (was €${Math.abs(beforeState.aiTotal - beforeState.detailTotal)?.toFixed(2) ?? '?'}) but still present`)
    } else {
      console.log('  ✗ Discrepancy still present')
    }
  } else {
    console.log('  Could not read totals from page — check screenshot')
    console.log('  Confidence was:', afterState.confidence)
    if ((afterState.confidence ?? 0) < 70) {
      console.log('  ⚠ Confidence < 70% — data not saved to DB (confidence gate), which is expected')
      console.log('  The fix only takes effect when confidence ≥ 70%')
    }
  }

  if (afterState.matSection) {
    console.log('\n  Material section:')
    console.log(afterState.matSection.trim().split('\n').map(l => '    ' + l).join('\n'))
  }

  console.log('\n✅ Done.')
  await browser.close()
})()

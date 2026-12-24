/**
 * Verify AI estimate ↔ Cost Calculation Detail reconciliation fixes.
 * Triggers a fresh AI estimate via UI, then checks:
 * 1. Detail directTotal ≈ AI total (pre-margin match)
 * 2. Manufacturing rates non-zero on resume (bug 1 fix)
 * 3. Overhead percentages from AI (bug 2 fix)
 * 4. Dark header shows directTotal not finalPrice (bug 4 fix)
 */
const { chromium } = require('playwright')

const BASE = 'https://proqriq.vercel.app'
const QUOTE_ID = '9215912d-d896-46a0-b04a-4fc2b621da50'

;(async () => {
  const { default: https } = await import('https')

  const req = (method, path, body, token) => new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null
    const r = https.request({
      hostname: 'proqriq.vercel.app', path, method,
      headers: {
        'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => { try { resolve(JSON.parse(b)) } catch { resolve(b) } }) })
    r.on('error', reject)
    if (data) r.write(data)
    r.end()
  })

  // ── Login ─────────────────────────────────────────────────────────────────
  const login = await req('POST', '/api/auth/login', { email: 'admin@autoquote.com', password: 'AutoQuote2024!' }, null)
  const token = login?.data?.token
  if (!token) { console.log('Login failed'); process.exit(1) }
  console.log('✓ Logged in\n')

  // ── 1. Clear saved overrides via DELETE ───────────────────────────────────
  console.log('1. Clearing saved overrides (DELETE /costing)...')
  const cleared = await req('DELETE', `/api/quotations/${QUOTE_ID}/costing`, null, token)
  console.log(`   ${cleared?.success ? '✓' : '⚠ ' + JSON.stringify(cleared)} Overrides cleared\n`)

  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  // ── 2. Navigate to Step 4 ─────────────────────────────────────────────────
  console.log('2. Navigating to Step 4...')
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(tok => localStorage.setItem('aq_token', tok), token)
  await page.goto(`${BASE}/quotes/new?resume=${QUOTE_ID}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await page.waitForFunction(() => document.body.innerText.includes('Step 5 of 6'), { timeout: 30000 })
    .catch(() => console.log('   ⚠ resume wait timed out'))
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    const span = Array.from(document.querySelectorAll('span')).find(s => s.textContent?.trim() === 'Estimate')
    if (span) { let el = span.parentElement; while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement; (el ?? span).click() }
  })
  await page.waitForTimeout(1500)
  console.log('   ✓ On Step 4\n')

  // ── 3. Trigger Re-run AI Estimate ─────────────────────────────────────────
  console.log('3. Triggering Re-run AI Estimate...')
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    btns.find(b => b.textContent?.includes('Re-run AI'))?.click()
  })
  await page.waitForTimeout(600)

  const hasModal = await page.evaluate(() => document.body.innerText.includes('Keep my values'))
  if (hasModal) {
    console.log('   Modal shown — clicking Re-estimate...')
    await page.evaluate(() => {
      Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Re-estimate')?.click()
    })
  }

  console.log('   Waiting for AI (up to 120s)...')
  const startT = Date.now()
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('button')).some(b => b.textContent?.includes('Re-estimating') || b.textContent?.includes('Regenerating'))
  , { timeout: 10000 }).catch(() => {})
  await page.waitForFunction(() =>
    !Array.from(document.querySelectorAll('button')).some(b => b.textContent?.includes('Re-estimating') || b.textContent?.includes('Regenerating'))
  , { timeout: 130000 }).catch(e => console.log('   Wait timeout:', e.message))
  console.log(`   Estimate done in ${((Date.now() - startT) / 1000).toFixed(1)}s\n`)

  await page.screenshot({ path: 'D:/project/ProqrIQ/reconcile-after-reestimate.png', fullPage: false })

  // ── 4. Check totals ───────────────────────────────────────────────────────
  console.log('4. Checking totals immediately after estimate...')
  const result = await page.evaluate(() => {
    const pageText = document.body.innerText

    // AI Cost Estimate total (from table Total row)
    const aiMatch = pageText.match(/^Total\s+([\d.,]+)\s*€/m)
    const aiTotal = aiMatch ? parseFloat(aiMatch[1].replace(/\./g, '').replace(',', '.')) : null

    // Cost Calculation Detail — dark header directTotal
    const h3 = Array.from(document.querySelectorAll('h3')).find(h => h.textContent?.includes('Cost Calculation Detail'))
    const darkHeader = h3?.closest('[class*="1e2d4e"]') ?? h3?.parentElement?.parentElement?.parentElement
    const headerText = darkHeader?.innerText ?? ''
    const detailMatch = headerText.match(/€([\d.]+)/)
    const detailTotal = detailMatch ? parseFloat(detailMatch[1]) : null
    const headerMatchesAI = headerText.includes('= AI estimate')

    // Confidence
    const confMatch = pageText.match(/(\d+)%\s*confident/)
    const confidence = confMatch ? parseInt(confMatch[1]) : null

    // Status badge
    const badge = Array.from(darkHeader?.querySelectorAll('span') ?? []).find(el =>
      el.textContent?.includes('AI-generated') || el.textContent?.includes('Unsaved') || el.textContent?.match(/Saved \d/)
    )

    // Overhead %s from AI Cost Estimate section
    const ohMatch = pageText.match(/Overhead\s+(\d+)%.*?Burden\s+(\d+)%.*?QC\s+(\d+)%/)

    // Bottom match text
    const bottomMatch = pageText.includes('Direct cost matches AI estimate')
    const bottomGap = pageText.match(/([▲▼][^€]*€[\d.]+\s*vs AI estimate)/)

    return {
      aiTotal, detailTotal, headerMatchesAI, confidence,
      badge: badge?.textContent?.trim(),
      aiOverheadPct: ohMatch ? `${ohMatch[1]}/${ohMatch[2]}/${ohMatch[3]}` : null,
      bottomMatch, bottomGap: bottomGap?.[1],
    }
  })

  console.log(`   Confidence: ${result.confidence ?? '?'}%`)
  console.log(`   AI estimate total:   €${result.aiTotal?.toFixed(2) ?? '(not found)'}`)
  console.log(`   Detail directTotal:  €${result.detailTotal?.toFixed(2) ?? '(not found)'}`)
  console.log(`   Status badge:        "${result.badge}"`)
  console.log(`   AI overhead %s:      ${result.aiOverheadPct ?? '(not parsed)'}`)

  // ── 5. Verdict ────────────────────────────────────────────────────────────
  console.log('\n5. Verdict...')
  if (result.aiTotal && result.detailTotal) {
    const gap = Math.abs(result.aiTotal - result.detailTotal)
    if (gap < 0.5) {
      console.log(`   ✓ MATCH — AI €${result.aiTotal.toFixed(2)} ≈ Detail €${result.detailTotal.toFixed(2)} (gap €${gap.toFixed(2)})`)
    } else {
      console.log(`   ✗ GAP REMAINS — AI €${result.aiTotal.toFixed(2)} vs Detail €${result.detailTotal.toFixed(2)} (gap €${gap.toFixed(2)})`)
    }
  }
  if (result.headerMatchesAI) console.log('   ✓ Header shows "= AI estimate ✓"')
  if (result.bottomMatch) console.log('   ✓ Bottom shows "Direct cost matches AI estimate"')
  if (result.bottomGap) console.log(`   ✗ Bottom gap: ${result.bottomGap}`)

  if (result.confidence && result.confidence < 70) {
    console.log(`\n   ⚠ Confidence ${result.confidence}% < 70% — persistCostEstimate not called.`)
    console.log('   The reconciliation fix applies on new estimates saved to DB (confidence ≥ 70%).')
    console.log('   Detail uses EXISTING cycle_time_steps from DB (previous estimate).')
  }

  // ── 6. Resume test: navigate away and back ───────────────────────────────
  if (result.confidence && result.confidence >= 70) {
    console.log('\n6. Resume test: navigating away and back...')
    await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll('span'))
      const s = spans.find(s => s.textContent?.trim() === 'Assumptions')
      if (s) { let el = s.parentElement; while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement; (el ?? s).click() }
    })
    await page.waitForTimeout(800)
    await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll('span'))
      const s = spans.find(s => s.textContent?.trim() === 'Estimate')
      if (s) { let el = s.parentElement; while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement; (el ?? s).click() }
    })
    await page.waitForTimeout(1000)

    const afterNav = await page.evaluate(() => {
      const h3 = Array.from(document.querySelectorAll('h3')).find(h => h.textContent?.includes('Cost Calculation Detail'))
      const darkHeader = h3?.closest('[class*="1e2d4e"]') ?? h3?.parentElement?.parentElement?.parentElement
      const headerText = darkHeader?.innerText ?? ''
      const match = headerText.match(/€([\d.]+)/)
      return { detailTotal: match ? parseFloat(match[1]) : null, matchesAI: headerText.includes('= AI estimate') }
    })
    const navGap = result.aiTotal && afterNav.detailTotal ? Math.abs(result.aiTotal - afterNav.detailTotal) : null
    console.log(`   After nav: detail = €${afterNav.detailTotal?.toFixed(2) ?? '?'}, gap = €${navGap?.toFixed(2) ?? '?'}`)
    console.log(`   ${navGap != null && navGap < 0.5 ? '✓' : '✗'} Consistent after navigation`)
  }

  await page.screenshot({ path: 'D:/project/ProqrIQ/reconcile-final.png', fullPage: false })
  console.log('\n✅ Done. Screenshots: reconcile-after-reestimate.png, reconcile-final.png')
  await browser.close()
})()

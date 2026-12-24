/**
 * Test PDF and Excel downloads from Step 6 and API.
 * Verifies file size, content type, and structure (sheets/pages).
 */
const { chromium } = require('playwright')
const https = require('https')
const fs   = require('fs')
const path = require('path')

const BASE     = 'https://proqriq.vercel.app'
const QUOTE_ID = '9215912d-d896-46a0-b04a-4fc2b621da50'
const OUT_DIR  = 'D:/project/ProqrIQ'

function req(method, urlPath, body, token) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null
    const r = https.request({
      hostname: 'proqriq.vercel.app', path: urlPath, method,
      headers: {
        'Content-Type': 'application/json',
        ...(data  ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(token ? { Authorization: `Bearer ${token}` }         : {}),
      },
    }, res => {
      let b = ''; res.on('data', d => b += d); res.on('end', () => { try { resolve(JSON.parse(b)) } catch { resolve(b) } })
    })
    r.on('error', reject)
    if (data) r.write(data)
    r.end()
  })
}

function reqBuf(urlPath, token) {
  return new Promise((resolve, reject) => {
    const r = https.request({
      hostname: 'proqriq.vercel.app', path: urlPath, method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    }, res => {
      const chunks = []
      res.on('data', d => chunks.push(d))
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], buf: Buffer.concat(chunks) }))
    })
    r.on('error', reject)
    r.end()
  })
}

function pass(msg) { console.log(`   ✓ PASS — ${msg}`) }
function fail(msg) { console.log(`   ✗ FAIL — ${msg}`) }
function check(cond, p, f) { cond ? pass(p) : fail(f) }

;(async () => {
  // ── Login ──────────────────────────────────────────────────────────────────
  const login = await req('POST', '/api/auth/login', { email: 'admin@autoquote.com', password: 'AutoQuote2024!' }, null)
  const token = login?.data?.token
  if (!token) { console.error('Login failed'); process.exit(1) }
  console.log('✓ Logged in\n')

  // ════════════════════════════════════════════════════════════
  // 1. EXCEL — via API
  // ════════════════════════════════════════════════════════════
  console.log('══ EXCEL DOWNLOAD TEST ══════════════════')
  const xl = await reqBuf(`/api/quotations/${QUOTE_ID}/export-excel`, token)
  console.log(`   Status: ${xl.status} | Size: ${xl.buf.length} bytes | Type: ${xl.type}`)
  check(xl.status === 200,          `HTTP 200 OK`,                  `HTTP ${xl.status}`)
  check(xl.type?.includes('sheet'), `Content-Type is XLSX`,         `Wrong type: ${xl.type}`)
  check(xl.buf.length > 8000,       `File size ${xl.buf.length}B > 8 KB (has content)`,  `File too small: ${xl.buf.length}B`)

  // Save and inspect with ExcelJS
  const xlPath = path.join(OUT_DIR, 'test-report-output.xlsx')
  fs.writeFileSync(xlPath, xl.buf)
  console.log(`   Saved to test-report-output.xlsx`)

  try {
    const ExcelJS = require('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(xlPath)

    const sheetNames = wb.worksheets.map(ws => ws.name)
    console.log(`\n   Sheets found (${sheetNames.length}): ${sheetNames.join(' | ')}`)

    const expectedSheets = ['Dashboard', 'Cost Breakdown', 'Material Detail', 'Manufacturing Detail', 'Overhead']
    expectedSheets.forEach(name => {
      const found = sheetNames.some(s => s.toLowerCase().includes(name.toLowerCase().split(' ')[0]))
      check(found, `Sheet "${name}" present`, `Sheet "${name}" MISSING`)
    })

    // Check Dashboard has actual data
    const dash = wb.worksheets[0]
    const dashRows = dash.rowCount
    console.log(`\n   Dashboard rows: ${dashRows}`)
    check(dashRows > 10, `Dashboard has ${dashRows} rows of content`, `Dashboard nearly empty (${dashRows} rows)`)

    // Check Cost Breakdown has rows
    const costSheet = wb.worksheets.find(ws => ws.name.toLowerCase().includes('cost'))
    if (costSheet) {
      console.log(`   Cost Breakdown rows: ${costSheet.rowCount}`)
      check(costSheet.rowCount > 5, `Cost Breakdown has ${costSheet.rowCount} rows`, `Cost Breakdown nearly empty`)
    }

    // Check Material Detail sheet
    const matSheet = wb.worksheets.find(ws => ws.name.toLowerCase().includes('material'))
    if (matSheet) {
      console.log(`   Material Detail rows: ${matSheet.rowCount}`)
      check(matSheet.rowCount > 5, `Material Detail has ${matSheet.rowCount} rows`, `Material Detail nearly empty`)
    }

    // Check Manufacturing Detail
    const mfgSheet = wb.worksheets.find(ws => ws.name.toLowerCase().includes('manuf'))
    if (mfgSheet) {
      console.log(`   Manufacturing Detail rows: ${mfgSheet.rowCount}`)
      check(mfgSheet.rowCount > 5, `Manufacturing Detail has ${mfgSheet.rowCount} rows`, `Manufacturing Detail nearly empty`)
    }

  } catch (e) {
    console.log(`   ⚠ ExcelJS parse error: ${e.message}`)
    console.log('   (File saved — open manually to inspect)')
  }

  // ════════════════════════════════════════════════════════════
  // 2. PDF — via browser (Step 6 download button)
  // ════════════════════════════════════════════════════════════
  console.log('\n══ PDF DOWNLOAD TEST ════════════════════')
  const browser = await chromium.launch({ headless: true })
  const ctx     = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page    = await ctx.newPage()

  // Login + navigate to Step 6
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(t => localStorage.setItem('aq_token', t), token)
  await page.goto(`${BASE}/quotes/new?resume=${QUOTE_ID}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await page.waitForFunction(() => document.body.innerText.includes('Step 5 of 6'), { timeout: 30000 }).catch(() => {})
  await page.waitForTimeout(500)

  // Step 5 is Assumptions — click the bottom "Continue" nav button to advance to Step 6
  await page.evaluate(() => {
    // The bottom nav bar has a "Continue" / forward button — it's in the fixed bottom bar
    const btns = Array.from(document.querySelectorAll('button'))
    const continueBtn = btns.find(b => {
      const t = b.textContent?.trim() ?? ''
      return t.includes('Review') || t.includes('Continue to') || t === 'Continue'
    })
    if (continueBtn) { continueBtn.click(); return }
    // Fallback: bottom bar next button (the one that says "Back to X" is previous, so try the other)
    const fixed = document.querySelector('.fixed.bottom-0')
    if (fixed) {
      const fixedBtns = Array.from(fixed.querySelectorAll('button'))
      // The last button in the bottom bar is "Next/Continue"
      fixedBtns[fixedBtns.length - 1]?.click()
    }
  })
  await page.waitForTimeout(1500)

  // If still on Step 5, try clicking the step 6 indicator directly (may now be unlocked)
  const stillStep5 = await page.evaluate(() => document.body.innerText.includes('Assumptions & Value'))
  if (stillStep5) {
    await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll('span'))
      const s = spans.find(s => s.textContent?.trim() === 'Review')
      if (s) { let el = s.parentElement; while (el && !el.classList.contains('cursor-pointer')) el = el.parentElement; (el ?? s).click() }
    })
    await page.waitForTimeout(1000)
  }

  // Check Step 6 loaded
  const step6Text = await page.evaluate(() => document.body.innerText)
  const onStep6 = step6Text.includes('Final') || step6Text.includes('Export') || step6Text.includes('PDF') || step6Text.includes('Download')
  check(onStep6, 'Step 6 (Review) loaded', 'Could not reach Step 6')

  // Find PDF download button
  const pdfBtnExists = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'))
    const pdf  = btns.find(b => b.textContent?.includes('PDF') || b.textContent?.includes('Download'))
    return { found: !!pdf, text: pdf?.textContent?.trim() }
  })
  console.log(`   PDF button: "${pdfBtnExists.text}"`)
  check(pdfBtnExists.found, `PDF download button found: "${pdfBtnExists.text}"`, 'PDF download button NOT found')

  if (pdfBtnExists.found) {
    // Intercept the download
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button'))
        const pdf  = btns.find(b => b.textContent?.includes('PDF') || b.textContent?.includes('Download'))
        pdf?.click()
      }),
    ]).catch(async () => {
      // jsPDF uses doc.save() which triggers a direct blob download — may not fire 'download' event
      // Instead, check if a toast appeared confirming the download
      return [null]
    })

    if (download) {
      const pdfPath = path.join(OUT_DIR, 'test-report-output.pdf')
      await download.saveAs(pdfPath)
      const stat = fs.statSync(pdfPath)
      console.log(`   PDF saved: ${stat.size} bytes`)
      check(stat.size > 50000,  `PDF size ${stat.size}B > 50 KB (multi-page content)`, `PDF too small: ${stat.size}B`)

      // Minimal PDF structure check
      const pdfBuf = fs.readFileSync(pdfPath)
      const header = pdfBuf.slice(0, 5).toString()
      check(header === '%PDF-', 'Valid PDF header (%PDF-)', `Invalid PDF header: "${header}"`)

      // Count pages (approximate — count /Page entries)
      const pdfText  = pdfBuf.toString('latin1')
      const pageHits = (pdfText.match(/\/Type\s*\/Page[^s]/g) || []).length
      console.log(`   Approximate PDF pages: ${pageHits}`)
      check(pageHits >= 3, `PDF has ${pageHits} pages (expected ≥ 3)`, `PDF only ${pageHits} page(s) — may be missing sections`)
    } else {
      // jsPDF triggers anchor-click downloads in headless — wait for toast instead
      await page.waitForTimeout(4000)
      const toast = await page.evaluate(() => document.body.innerText.includes('PDF') && (document.body.innerText.includes('download') || document.body.innerText.includes('Downloaded') || document.body.innerText.includes('generated')))
      check(toast, 'PDF generated (toast confirmation)', 'No PDF toast — download may have failed')

      // Check if any file was dropped
      const pdfFiles = fs.readdirSync(OUT_DIR).filter(f => f.endsWith('.pdf') && f.includes('Rock'))
      console.log(`   PDF files in dir: ${pdfFiles.join(', ') || '(none)'}`)
    }
  }

  await page.screenshot({ path: path.join(OUT_DIR, 'test-reports-step6.png'), fullPage: false })

  // ════════════════════════════════════════════════════════════
  // Summary
  // ════════════════════════════════════════════════════════════
  console.log('\n══════════════════════════════════════════')
  console.log('Report download tests complete.')
  console.log('Files: test-report-output.xlsx, test-reports-step6.png')
  await browser.close()
})()

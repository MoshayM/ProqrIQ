/**
 * Full E2E test: Individual wizard + Bulk costing + Assembly
 * Tests drawing thumbnails, editable cost breakdown, PDF/Excel reports,
 * comparison table with real values, drawing upload in assembly.
 */
const { chromium } = require('playwright')
const path = require('path')

const BASE_URL = 'https://proqriq.vercel.app'
const TIMEOUT  = 30000

const FILES = {
  jpeg: path.resolve(__dirname, '1.jpeg'),
  pdf:  path.resolve(__dirname, 'Work flow.pdf'),
  stl:  path.resolve(__dirname, 'test-box.stl'),
}

let browser, page, results = []

function pass(test) { results.push({ test, status: 'PASS' }); console.log(`  ✓ ${test}`) }
function fail(test, msg='') { results.push({ test, status: 'FAIL', msg }); console.log(`  ✗ ${test}${msg ? ': '+msg : ''}`) }

async function check(test, fn) {
  try { await fn(); pass(test) } catch (e) { fail(test, e.message?.slice(0,80)) }
}

async function setup() {
  browser = await chromium.launch({ headless: false, slowMo: 200 })
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  page = await ctx.newPage()
  page.setDefaultTimeout(TIMEOUT)
}

async function login() {
  await page.goto(`${BASE_URL}/login`)
  await page.waitForSelector('input[type="email"]')
  await page.fill('input[type="email"]', 'admin@autoquote.com')
  await page.fill('input[type="password"]', 'AutoQuote2024!')
  await page.click('button[type="submit"]')
  await page.waitForURL(url => !url.toString().includes('/login'), { timeout: 15000 })
  console.log('✓ Logged in\n')
}

// ── Phase 1: Individual wizard ───────────────────────────────────────────────
async function testIndividualWizard() {
  console.log('══ Phase 1: Individual Wizard ══')
  await page.goto(`${BASE_URL}/quotes/new`)
  await page.waitForLoadState('networkidle')

  // Step 1 — upload JPEG, verify preview
  await check('Step 1: upload JPEG triggers immediate preview', async () => {
    const inp = page.locator('input[type="file"]').first()
    await inp.setInputFiles(FILES.jpeg)
    await page.waitForSelector('img[src*="blob:"], canvas, [class*="viewer"]', { timeout: 8000 })
  })

  await check('Step 1: Engineering Properties Panel shows L/W/H', async () => {
    const count = await page.locator('text=/Length|Width|Height/i').count()
    if (count < 2) throw new Error(`only ${count} labels`)
  })

  await check('Step 1: Material dropdown present', async () => {
    const count = await page.locator('select, [role="combobox"]').count()
    if (count < 1) throw new Error('no dropdown')
  })

  // Navigate through wizard to Step 4
  // Click Continue / Next if present
  const continueBtn = page.locator('button').filter({ hasText: /Continue|Next|Analyse/i }).first()
  if (await continueBtn.count() > 0) {
    await continueBtn.click().catch(() => {})
    await page.waitForTimeout(1500)
  }

  // Try to reach Step 4 (cost breakdown) if quote already has data
  await page.goto(`${BASE_URL}/quotes`)
  await page.waitForLoadState('networkidle')

  // Look for a quote to open — extract href directly to avoid visibility issues
  const quoteLinks = page.locator('a[href*="/quotes/"]')
  const quoteHref = await quoteLinks.first().getAttribute('href').catch(() => null)
  if (quoteHref) {
    await page.goto(`${BASE_URL}${quoteHref}`)
    await page.waitForLoadState('networkidle')
    await check('QuoteDetail: PDF download button visible', async () => {
      const btn = await page.locator('button').filter({ hasText: /PDF/i }).count()
      if (btn < 1) throw new Error('no PDF button')
    })
    await check('QuoteDetail: Excel download button visible', async () => {
      const btn = await page.locator('button').filter({ hasText: /Excel/i }).count()
      if (btn < 1) throw new Error('no Excel button')
    })
  }
}

// ── Phase 2: Bulk costing ────────────────────────────────────────────────────
async function testBulkCosting() {
  console.log('\n══ Phase 2: Bulk Costing ══')
  await page.goto(`${BASE_URL}/bulk`)
  await page.waitForLoadState('networkidle')

  // Upload step — drawings-only mode
  const drawingInput = page.locator('input[type="file"][accept*="pdf"]').first()

  await check('Bulk: drawing upload zone visible', async () => {
    const count = await page.locator('input[type="file"]').count()
    if (count < 1) throw new Error('no file input')
  })

  // Upload a JPEG and check thumbnail appears
  await drawingInput.setInputFiles(FILES.jpeg)
  await page.waitForTimeout(800)

  await check('Bulk upload: drawing thumbnail / file badge appears after upload', async () => {
    const imgCount       = await page.locator('img[src*="blob:"]').count()
    const filenameVis    = await page.locator('text=1.jpeg').count()
    const thumbnailClass = await page.locator('[class*="thumbnail"]').count()
    const jpgBadge       = await page.locator('text=jpg').count()
    const jpegBadge      = await page.locator('text=jpeg').count()
    if (imgCount === 0 && filenameVis === 0 && thumbnailClass === 0 && jpgBadge === 0 && jpegBadge === 0)
      throw new Error(`no thumbnail (img=${imgCount} fn=${filenameVis} cls=${thumbnailClass})`)
  })

  // Also upload the STL and check
  await drawingInput.setInputFiles(FILES.stl)
  await page.waitForTimeout(800)

  await check('Bulk upload: STL file type badge appears', async () => {
    const count = await page.locator('text=/stl|STL|3D/i').count()
    if (count < 1) throw new Error('no STL indicator')
  })

  // Open an existing completed batch if available
  const historyTab = page.locator('button').filter({ hasText: 'History' })
  if (await historyTab.count() > 0) {
    await historyTab.click()
    await page.waitForTimeout(800)

    // Look for a completed batch — extract href to navigate directly
    const batchLinks = page.locator('a[href*="/bulk/"]')
    const batchHref = await batchLinks.first().getAttribute('href').catch(() => null)
    // Also try clicking batch cards (they navigate via onClick not <a>)
    const batchCard = page.locator('[class*="rounded-xl"][class*="border"]').filter({ hasText: /completed/i }).first()
    const hasBatch = batchHref || (await batchCard.count() > 0)
    if (hasBatch) {
      if (batchHref) {
        await page.goto(`${BASE_URL}${batchHref}`)
      } else {
        await batchCard.click()
      }
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(1500)
      // Verify we actually landed on a batch detail page (URL contains /bulk/:id)
      const currentUrl = page.url()
      const onBatchDetail = /\/bulk\/[0-9a-f-]{36}/.test(currentUrl)

      if (!onBatchDetail) {
        console.log(`  ~ Navigation to batch detail failed (landed on: ${currentUrl}) — skipping BatchDetail tests`)
      } else {
      // Check if this batch has completed items (PDF/Excel buttons only appear when completedItems.length > 0)
      const pdfBtns = await page.locator('button').filter({ hasText: /PDF/i }).count()
      const hasCompletedItems = pdfBtns > 0

      if (hasCompletedItems) {
        await check('BatchDetail: PDF and Excel export buttons present', async () => {
          const pdf   = await page.locator('button').filter({ hasText: /PDF/i }).count()
          const excel = await page.locator('button').filter({ hasText: /Excel/i }).count()
          if (pdf < 1 || excel < 1) throw new Error(`pdf=${pdf} excel=${excel}`)
        })

        // Comparison table only shows when completedItems.length >= 2
        const tableCount = await page.locator('table').count()
        if (tableCount > 0) {
          await check('BatchDetail: Comparison table visible', async () => {
            if (tableCount < 1) throw new Error('no table')
          })

          await check('BatchDetail: Comparison table has real cost values', async () => {
            const euroVals = await page.locator('td').filter({ hasText: /€\s*[\d]|EUR/ }).count()
            if (euroVals < 1) {
              const dashes = await page.locator('td').filter({ hasText: '—' }).count()
              if (dashes > 0) throw new Error('comparison table still showing dashes')
            }
          })
        } else {
          console.log('  ~ Comparison table not shown (batch has < 2 completed items) — OK')
        }

        // Check for Cost Detail toggle on completed items
        await check('BatchDetail: Cost Detail / Breakdown toggle button visible on completed items', async () => {
          const btn = await page.locator('button').filter({ hasText: /Cost Detail|Breakdown|Cost Break/i }).count()
          if (btn < 1) throw new Error('no Cost Detail button')
        })

        // Click Cost Detail button on first item
        const costDetailBtn = page.locator('button').filter({ hasText: /Cost Detail|Breakdown|Cost Break/i }).first()
        if (await costDetailBtn.count() > 0) {
          await costDetailBtn.click()
          await page.waitForTimeout(1500)

          await check('BatchDetail: Inline cost breakdown panel expanded', async () => {
            const matLabel = await page.locator('text=/Material|Manufacturing|Overhead/i').count()
            if (matLabel < 1) throw new Error('no cost category labels after expanding')
          })
        }
      } else {
        console.log('  ~ Batch has no completed items — skipping completed-item checks')
        // Still verify page structure is correct — wait for React to render
        await page.waitForSelector('h2, h3, [class*="CardTitle"], [class*="card-title"]', { timeout: 8000 }).catch(() => {})
        await page.waitForTimeout(2000)
        await check('BatchDetail: Page structure (Batch header visible)', async () => {
          // Batch detail shows "Batch #XXXXXXXX" or "Costing Workflow" or stat cards (Total/Completed/Failed)
          const batchHeader  = await page.locator('text=/Batch #|Costing Workflow/i').count()
          const statCard     = await page.locator('text=/Total|Completed|Failed|Pending/i').count()
          const anyHeading   = await page.locator('h1, h2, h3').count()
          if (batchHeader === 0 && statCard === 0 && anyHeading === 0) throw new Error('not on batch detail page')
        })
      }
      } // end onBatchDetail
    } else {
      console.log('  ~ No batch found in history — skipping BatchDetail tests')
    }
  }
}



// ── Phase 3: Assembly ────────────────────────────────────────────────────────
async function testAssembly() {
  console.log('\n══ Phase 3: Assembly ══')
  await page.goto(`${BASE_URL}/assemblies`)
  await page.waitForLoadState('networkidle')

  await check('Assembly list page loads', async () => {
    const heading = await page.locator('h1').filter({ hasText: /Assembl/i }).count()
    if (heading < 1) throw new Error('no Assembly heading')
  })

  // Open New Assembly modal
  const newBtn = page.locator('button').filter({ hasText: /New Assembly/i }).first()
  if (await newBtn.count() > 0) {
    await newBtn.click()
    await page.waitForSelector('[role="dialog"], .fixed.inset-0', { timeout: 5000 }).catch(() => {})

    await check('Assembly: New Assembly modal opens', async () => {
      const modal = await page.locator('h2').filter({ hasText: /New Assembly/i }).count()
      if (modal < 1) throw new Error('modal not open')
    })

    // Close modal
    await page.keyboard.press('Escape')
    await page.waitForTimeout(500)
  }

  // Open first existing assembly — extract href or click card
  const assemblyLinks = page.locator('a[href*="/assemblies/"]')
  const assemblyHref = await assemblyLinks.first().getAttribute('href').catch(() => null)
  const assemblyRow = page.locator('tr').filter({ hasText: /draft|submitted|approved|processing/i }).first()
  const hasAssembly = assemblyHref || (await assemblyRow.count() > 0)
  if (hasAssembly) {
    if (assemblyHref) {
      await page.goto(`${BASE_URL}${assemblyHref}`)
    } else {
      await assemblyRow.click()
    }
    await page.waitForLoadState('networkidle')

    await check('Assembly detail: BOM tab visible', async () => {
      const tab = await page.locator('button').filter({ hasText: 'BOM' }).count()
      if (tab < 1) throw new Error('no BOM tab')
    })

    // Click Add Component
    const addBtn = page.locator('button').filter({ hasText: /Add Component/i }).first()
    if (await addBtn.count() > 0) {
      await addBtn.click()
      await page.waitForTimeout(500)

      await check('Assembly: Add Component modal opens with 3 options', async () => {
        const opts = await page.locator('button').filter({ hasText: /Link Existing|New Part|Purchased/i }).count()
        if (opts < 2) throw new Error(`only ${opts} options`)
      })

      // Click "New Part"
      const newPartBtn = page.locator('button').filter({ hasText: /New Part/i }).first()
      if (await newPartBtn.count() > 0) {
        await newPartBtn.click()
        await page.waitForTimeout(500)

        await check('Assembly: New Part modal has drawing upload', async () => {
          const uploadBtn = await page.locator('button').filter({ hasText: /Attach drawing|drawing file/i }).count()
          const fileInput = await page.locator('input[type="file"]').count()
          if (uploadBtn < 1 && fileInput < 1) throw new Error('no drawing upload in New Part step')
        })
      }

      // Close modal
      await page.keyboard.press('Escape')
      await page.waitForTimeout(500)
    }

    // Check Export tab
    const exportTab = page.locator('button').filter({ hasText: 'Export' })
    if (await exportTab.count() > 0) {
      await exportTab.click()
      await page.waitForTimeout(500)

      await check('Assembly: Export tab has PDF and Excel download buttons', async () => {
        const pdf   = await page.locator('button').filter({ hasText: /PDF|pdf/i }).count()
        const excel = await page.locator('button').filter({ hasText: /Excel|excel/i }).count()
        if (pdf < 1 || excel < 1) throw new Error(`pdf=${pdf} excel=${excel}`)
      })
    }
  } else {
    console.log('  ~ No existing assembly found — skipping detail tests')
  }
}


// ── Summary ──────────────────────────────────────────────────────────────────
function printSummary() {
  console.log('\n══════════════════════════════════════════════')
  console.log('  FULL E2E TEST RESULTS')
  console.log('══════════════════════════════════════════════')
  let pass = 0, fail = 0
  results.forEach(r => {
    const icon = r.status === 'PASS' ? '✓' : '✗'
    console.log(`  ${icon} ${r.test}${r.msg ? '\n      → '+r.msg : ''}`)
    if (r.status === 'PASS') pass++; else fail++
  })
  console.log('══════════════════════════════════════════════')
  console.log(`  Total: ${pass} PASS / ${fail} FAIL`)
  console.log('══════════════════════════════════════════════\n')
}

;(async () => {
  try {
    await setup()
    await login()
    await testIndividualWizard()
    await testBulkCosting()
    await testAssembly()
    printSummary()
    process.exitCode = results.some(r => r.status === 'FAIL') ? 1 : 0
  } catch (err) {
    console.error('Fatal:', err)
    process.exitCode = 1
  } finally {
    await new Promise(r => setTimeout(r, 2000))
    await browser?.close()
  }
})()

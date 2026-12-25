/**
 * Playwright test: 2D/3D Drawing and Model Intelligence Module
 * Tests: image viewer, PDF viewer, STL 3D viewer, Engineering Properties Panel
 */
const { chromium } = require('playwright')
const path = require('path')
const fs = require('fs')

const BASE_URL = 'https://proqriq.vercel.app'
const TIMEOUT = 30000

// Test files (relative to project root)
const FILES = {
  jpeg: path.resolve(__dirname, '1.jpeg'),
  pdf: path.resolve(__dirname, 'Work flow.pdf'),
  stl: path.resolve(__dirname, 'test-box.stl'),
}

let browser, page

async function setup() {
  browser = await chromium.launch({ headless: false, slowMo: 300 })
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  page = await context.newPage()
  page.setDefaultTimeout(TIMEOUT)
}

async function login() {
  await page.goto(`${BASE_URL}/login`)
  await page.waitForSelector('input[type="email"]')
  await page.fill('input[type="email"]', 'admin@autoquote.com')
  await page.fill('input[type="password"]', 'AutoQuote2024!')
  await page.click('button[type="submit"]')
  // Wait for redirect away from login
  await page.waitForURL(url => !url.toString().includes('/login'), { timeout: 15000 })
  console.log('✓ Logged in')
}

async function runTests() {
  const results = []

  // ── Phase 1: Image viewer (JPEG) ──────────────────────────────────────
  console.log('\n── Phase 1: Image viewer (JPEG) ──')
  await page.goto(`${BASE_URL}/quotes/new`)
  await page.waitForLoadState('networkidle', { timeout: 15000 })

  const fileInput = page.locator('input[type="file"]').first()
  await fileInput.setInputFiles(FILES.jpeg)
  console.log('  Uploaded 1.jpeg')

  // Preview should appear immediately (before AI runs)
  try {
    await page.waitForSelector(
      'img[src*="blob:"], canvas, .model-viewer, [class*="viewer"], [class*="preview"]',
      { timeout: 8000 }
    )
    console.log('  ✓ Preview appeared immediately after upload')
    results.push({ test: 'JPEG immediate preview', status: 'PASS' })
  } catch {
    console.log('  ✗ No preview visible after JPEG upload')
    results.push({ test: 'JPEG immediate preview', status: 'FAIL' })
  }

  // Engineering Properties Panel
  try {
    await page.waitForSelector(
      '[class*="propert"], [class*="Propert"], [data-testid*="propert"]',
      { timeout: 6000 }
    )
    console.log('  ✓ Properties panel visible')
    results.push({ test: 'Properties panel visible (JPEG)', status: 'PASS' })
  } catch {
    // Try text match
    const panelText = await page.locator('text=Length').count()
    if (panelText > 0) {
      console.log('  ✓ Properties panel visible (via text)')
      results.push({ test: 'Properties panel visible (JPEG)', status: 'PASS' })
    } else {
      console.log('  ✗ Properties panel not found')
      results.push({ test: 'Properties panel visible (JPEG)', status: 'FAIL' })
    }
  }

  // Check L/W/H fields in properties
  try {
    const lengthField = await page.locator('input').filter({ hasText: '' }).count()
    const hasLWH = await page.locator('text=/Length|Width|Height/i').count()
    if (hasLWH >= 2) {
      console.log(`  ✓ L/W/H fields present (${hasLWH} labels found)`)
      results.push({ test: 'L/W/H fields present', status: 'PASS' })
    } else {
      console.log('  ~ L/W/H text not found — checking inputs')
      results.push({ test: 'L/W/H fields present', status: lengthField > 2 ? 'PASS' : 'FAIL' })
    }
  } catch (e) {
    results.push({ test: 'L/W/H fields present', status: 'FAIL', error: e.message })
  }

  // Material dropdown
  try {
    const materialSelect = await page.locator('select, [role="combobox"]').count()
    if (materialSelect > 0) {
      console.log(`  ✓ Material selector present (${materialSelect} dropdowns)`)
      results.push({ test: 'Material selector present', status: 'PASS' })
    } else {
      console.log('  ~ No dropdown found — checking for material text')
      const matText = await page.locator('text=/Material|Density/i').count()
      results.push({ test: 'Material selector present', status: matText > 0 ? 'PASS' : 'FAIL' })
    }
  } catch (e) {
    results.push({ test: 'Material selector present', status: 'FAIL', error: e.message })
  }

  // ── Phase 2: STL 3D viewer ─────────────────────────────────────────────
  console.log('\n── Phase 2: STL 3D viewer ──')
  await page.goto(`${BASE_URL}/quotes/new`)
  await page.waitForLoadState('networkidle', { timeout: 15000 })

  const fileInput2 = page.locator('input[type="file"]').first()
  await fileInput2.setInputFiles(FILES.stl)
  console.log('  Uploaded test-box.stl')

  // 3D canvas should appear
  try {
    await page.waitForSelector('canvas', { timeout: 10000 })
    console.log('  ✓ Canvas element appeared (3D viewer loaded)')
    results.push({ test: 'STL 3D canvas rendered', status: 'PASS' })
  } catch {
    console.log('  ✗ No canvas found after STL upload')
    results.push({ test: 'STL 3D canvas rendered', status: 'FAIL' })
  }

  // Volume/surface area should be calculated
  await page.waitForTimeout(3000) // allow geometry extraction
  try {
    const volumeText = await page.locator('text=/Volume|Surface/i').count()
    if (volumeText > 0) {
      console.log(`  ✓ Volume/Surface area displayed (${volumeText} labels)`)
      results.push({ test: 'STL volume/SA calculated', status: 'PASS' })
    } else {
      console.log('  ~ Volume labels not found')
      results.push({ test: 'STL volume/SA calculated', status: 'FAIL' })
    }
  } catch (e) {
    results.push({ test: 'STL volume/SA calculated', status: 'FAIL', error: e.message })
  }

  // View preset buttons (ISO/Front/Top/Right)
  try {
    const viewButtons = await page.locator('button').filter({ hasText: /ISO|Front|Top|Right/i }).count()
    if (viewButtons >= 2) {
      console.log(`  ✓ View preset buttons present (${viewButtons})`)
      results.push({ test: 'STL view preset buttons', status: 'PASS' })
    } else {
      console.log(`  ~ View preset buttons: found ${viewButtons} (need ≥2)`)
      results.push({ test: 'STL view preset buttons', status: viewButtons > 0 ? 'PASS' : 'FAIL' })
    }
  } catch (e) {
    results.push({ test: 'STL view preset buttons', status: 'FAIL', error: e.message })
  }

  // Render mode buttons (Shaded/Wireframe)
  try {
    const renderButtons = await page.locator('button').filter({ hasText: /Shaded|Wireframe|X-Ray/i }).count()
    if (renderButtons >= 1) {
      console.log(`  ✓ Render mode buttons present (${renderButtons})`)
      results.push({ test: 'STL render mode buttons', status: 'PASS' })
    } else {
      results.push({ test: 'STL render mode buttons', status: 'FAIL' })
    }
  } catch (e) {
    results.push({ test: 'STL render mode buttons', status: 'FAIL', error: e.message })
  }

  // Mass display (density × volume)
  try {
    const massText = await page.locator('text=/Mass|Weight/i').count()
    if (massText > 0) {
      console.log(`  ✓ Mass display present`)
      results.push({ test: 'STL mass calculated', status: 'PASS' })
    } else {
      results.push({ test: 'STL mass calculated', status: 'FAIL' })
    }
  } catch (e) {
    results.push({ test: 'STL mass calculated', status: 'FAIL', error: e.message })
  }

  // ── Phase 3: PDF viewer ────────────────────────────────────────────────
  console.log('\n── Phase 3: PDF viewer ──')
  await page.goto(`${BASE_URL}/quotes/new`)
  await page.waitForLoadState('networkidle', { timeout: 15000 })

  const fileInput3 = page.locator('input[type="file"]').first()
  await fileInput3.setInputFiles(FILES.pdf)
  console.log('  Uploaded Work flow.pdf')

  await page.waitForTimeout(3000) // PDF.js rendering time

  try {
    await page.waitForSelector('canvas', { timeout: 12000 })
    console.log('  ✓ Canvas appeared (PDF rendered)')
    results.push({ test: 'PDF viewer canvas rendered', status: 'PASS' })
  } catch {
    console.log('  ✗ No canvas for PDF')
    results.push({ test: 'PDF viewer canvas rendered', status: 'FAIL' })
  }

  // Page navigation controls
  try {
    const pageNav = await page.locator('button').filter({ hasText: /Next|Prev|Page|›|‹/i }).count()
    if (pageNav >= 1) {
      console.log(`  ✓ PDF page navigation controls (${pageNav} buttons)`)
      results.push({ test: 'PDF page navigation', status: 'PASS' })
    } else {
      results.push({ test: 'PDF page navigation', status: 'FAIL' })
    }
  } catch (e) {
    results.push({ test: 'PDF page navigation', status: 'FAIL', error: e.message })
  }

  // ── Summary ────────────────────────────────────────────────────────────
  console.log('\n══════════════════════════════════════')
  console.log('  VIEWER TEST RESULTS')
  console.log('══════════════════════════════════════')
  let pass = 0, fail = 0
  results.forEach(r => {
    const icon = r.status === 'PASS' ? '✓' : '✗'
    console.log(`  ${icon} ${r.test}: ${r.status}`)
    if (r.status === 'PASS') pass++; else fail++
  })
  console.log('══════════════════════════════════════')
  console.log(`  Total: ${pass} PASS / ${fail} FAIL`)
  console.log('══════════════════════════════════════\n')

  return { pass, fail }
}

;(async () => {
  try {
    await setup()
    await login()
    const { pass, fail } = await runTests()
    process.exitCode = fail > 0 ? 1 : 0
  } catch (err) {
    console.error('Fatal error:', err)
    process.exitCode = 1
  } finally {
    if (browser) {
      await new Promise(r => setTimeout(r, 2000))
      await browser.close()
    }
  }
})()

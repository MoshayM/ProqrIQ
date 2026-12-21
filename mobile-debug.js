const { chromium, devices } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const device = devices['iPhone 14'];
  const ctx = await browser.newContext({ ...device });
  const page = await ctx.newPage();

  // Capture API responses
  page.on('response', async res => {
    if (res.url().includes('/api/')) {
      try {
        const body = await res.text();
        console.log(`  [${res.status()}] ${res.url().replace('https://proqriq.vercel.app','')} → ${body.slice(0,200)}`);
      } catch {}
    }
  });

  const EMAIL = `dbgtest_${Date.now()}@test.com`;

  await page.goto('https://proqriq.vercel.app/register', { waitUntil: 'networkidle' });

  // Log all input fields on the page
  const inputs = await page.locator('input').all();
  for (const inp of inputs) {
    const type = await inp.getAttribute('type');
    const name = await inp.getAttribute('name');
    const placeholder = await inp.getAttribute('placeholder');
    console.log(`  input: type=${type} name=${name} placeholder=${placeholder}`);
  }

  // Fill and submit
  const nameInput = page.locator('input').nth(0);
  const emailInput = page.locator('input[type="email"]');
  const passInput  = page.locator('input[type="password"]').first();

  await nameInput.fill('Mobile Tester');
  await emailInput.fill(EMAIL);
  await passInput.fill('MobileTest2024!');
  await page.click('button[type="submit"]');
  await page.waitForTimeout(5000);
  console.log('url after submit:', page.url());

  await browser.close();
})().catch(e => { console.error(e.message); process.exit(1); });

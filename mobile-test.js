const { chromium, devices } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const device = devices['iPhone 14'];
  const ctx = await browser.newContext({ ...device });
  const page = await ctx.newPage();

  const EMAIL = `mtest_${Date.now()}@proqriq.test`;
  const PASS  = 'MobileTest2024!';

  // 1. Register
  await page.goto('https://proqriq.vercel.app/register', { waitUntil: 'networkidle' });
  await page.fill('input[name="full_name"]', 'Mobile Tester');
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PASS);
  await page.fill('input[name="confirm"]', PASS);
  await page.screenshot({ path: 'mobile-01-register.png' });
  console.log('1. register page');

  await page.click('button[type="submit"]');
  await page.waitForTimeout(8000); // wait longer for redirect + any modal
  console.log('  after register, url:', page.url());
  await page.screenshot({ path: 'mobile-02-after-register.png' });

  // Handle passkey setup modal if shown (click "Skip" or "Maybe later" or "Not now")
  const skipBtn = page.locator('button').filter({ hasText: /skip|later|not now|maybe/i });
  if (await skipBtn.count() > 0) {
    console.log('  passkey modal detected — dismissing');
    await skipBtn.first().click();
    await page.waitForTimeout(2000);
    await page.screenshot({ path: 'mobile-02b-after-skip.png' });
  }

  // If sent to checkout, skip it
  if (page.url().includes('/checkout') || page.url().includes('/pricing')) {
    console.log('  checkout redirect — going to dashboard');
    await page.goto('https://proqriq.vercel.app/dashboard', { waitUntil: 'networkidle' });
    await page.waitForTimeout(2000);
  }

  // 2. Dashboard
  await page.screenshot({ path: 'mobile-03-dashboard.png' });
  console.log('2. dashboard, url:', page.url());

  // 3. Open sidebar
  await page.waitForTimeout(500);
  const lgHiddenBtns = await page.locator('.lg\\:hidden button').all();
  console.log('  .lg:hidden buttons:', lgHiddenBtns.length);
  if (lgHiddenBtns.length > 0) {
    await lgHiddenBtns[0].click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: 'mobile-04-sidebar.png' });
    console.log('3. sidebar open');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  } else {
    // Try clicking first button anywhere
    const anyBtn = await page.locator('button').all();
    console.log('  total buttons:', anyBtn.length);
    await page.screenshot({ path: 'mobile-04-no-sidebar.png' });
  }

  // 4. Quotes list
  await page.goto('https://proqriq.vercel.app/quotes', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'mobile-05-quotes.png' });
  console.log('4. quotes list');

  // 5. New quote wizard
  await page.goto('https://proqriq.vercel.app/quotes/new', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'mobile-06-new-quote.png' });
  console.log('5. new quote wizard');

  // 6. Account
  await page.goto('https://proqriq.vercel.app/account', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'mobile-07-account.png' });
  console.log('6. account');

  await browser.close();
  console.log('done');
})().catch(e => { console.error(e.message); process.exit(1); });

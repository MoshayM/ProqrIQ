const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const androidUA = 'Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/112.0.0.0 Mobile Safari/537.36';

  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, userAgent: androidUA });

  console.log('--- /download page ---');
  await page.goto('https://proqriq.vercel.app/download', { waitUntil: 'networkidle', timeout: 30000 });
  await new Promise(r => setTimeout(r, 3000));
  const dlText = await page.evaluate(() => document.body.innerText.substring(0, 600));
  console.log(dlText);

  console.log('\n--- /login banner (Android UA) ---');
  await page.goto('https://proqriq.vercel.app/login', { waitUntil: 'networkidle', timeout: 30000 });
  await new Promise(r => setTimeout(r, 1000));
  const banner = await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll('a'));
    const b = all.find(a => /Install|Android|APK/.test(a.textContent));
    return b ? b.innerText.replace(/\s+/g, ' ').trim() : 'not found';
  });
  console.log('Login banner:', banner);

  await browser.close();
})();

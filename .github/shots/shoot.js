// Temporary: renders the bundled welcome page at iPhone size (393x852 @3x) in Arabic and English.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  for (const lang of ['en', 'ar']) {
    const p = await b.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    await p.goto(`http://127.0.0.1:8765/index.html?lang=${lang}`);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(800);
    await p.screenshot({ path: `out/welcome-${lang}-screen1.png` });
    await p.evaluate(() => window.__alfRevealAll && window.__alfRevealAll());
    await p.waitForTimeout(900);
    await p.screenshot({ path: `out/welcome-${lang}-full.png`, fullPage: true });
    await p.close();
  }
  await b.close();
})();

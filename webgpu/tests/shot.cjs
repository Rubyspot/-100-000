const { chromium } = require('playwright');
(async () => {
  const [,, q = '', out = '/tmp/t/shot.png', wait = '25000'] = process.argv;
  const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=vulkan', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => console.log('[console]', m.type(), m.text().slice(0, 300)));
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto('http://localhost:8124/webgpu/' + q);
  await page.waitForFunction(() => !document.getElementById('enter').disabled, null, { timeout: 180000 });
  console.log('status:', await page.textContent('#status'), '|', await page.textContent('#gpu'));
  await page.click('#enter');
  await page.waitForTimeout(+wait);
  console.log('hud:', await page.textContent('#hud'));
  await page.screenshot({ path: out });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

const { chromium } = require('playwright');
(async () => {
  const [,, q = '', tag = 'gpu'] = process.argv;
  const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=vulkan', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('console', (m) => { const t = m.text(); if (!/GPU stall|ReadPixels|debug/.test(t)) console.log('[console]', m.type(), t.slice(0, 250)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto('http://localhost:8124/webgpu/' + q);
  await page.waitForFunction(() => !document.getElementById('enter').disabled, null, { timeout: 240000 });
  await page.screenshot({ path: `/tmp/t/${tag}-card.png` });
  console.log('link:', await page.inputValue('#link'));
  await page.click('#enter');
  await page.waitForTimeout(15000);
  console.log('hud1:', await page.textContent('#hud'));
  await page.screenshot({ path: `/tmp/t/${tag}-room.png` });
  // Next preset (P) and wait for it to load.
  await page.keyboard.press('KeyP');
  await page.waitForFunction(() => !window.crispy.world.loading, null, { timeout: 240000 });
  await page.waitForTimeout(8000);
  console.log('hud2:', await page.textContent('#hud'));
  console.log('url:', page.url());
  await page.evaluate(() => { const c = window.crispy.camera; c.position.set(0.1, 1.5, 0.3); c.lookAt(-0.62, 1.22, -1.1); });
  await page.waitForTimeout(8000);
  await page.screenshot({ path: `/tmp/t/${tag}-board.png` });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

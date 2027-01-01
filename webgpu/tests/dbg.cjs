const { chromium } = require('playwright');
(async () => {
  const [,, q = ''] = process.argv;
  const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=vulkan', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  let n = 0;
  page.on('pageerror', (e) => { if (n++ < 2) console.log('[pageerror]', e.stack.slice(0, 1500)); });
  page.on('console', (m) => { const t = m.text(); if (/crispy|error/i.test(t) && !/GPU stall/.test(t)) console.log('[console]', t.slice(0, 300)); });
  await page.goto('http://localhost:8124/webgpu/' + q);
  await page.waitForFunction(() => !document.getElementById('enter').disabled, null, { timeout: 240000 });
  await page.click('#enter');
  await page.waitForTimeout(4000);
  const r = await page.evaluate(async () => {
    const w = window.crispy.world;
    const before = [w.roomCount, w.janeCount];
    const ok = await w.setSizes({ room: '400', jane: '150' }).then(() => 'ok', (e) => 'ERR ' + e.stack);
    return { before, ok, after: [w.roomCount, w.janeCount], loading: w.loading };
  });
  console.log(JSON.stringify(r));
  await page.waitForTimeout(6000);
  await browser.close();
})();

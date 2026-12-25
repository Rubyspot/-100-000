const { chromium } = require('playwright');
(async () => {
  const [,, q = ''] = process.argv;
  const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=vulkan', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type()==='warning') console.log('[console]', m.text().slice(0, 300)); });
  await page.goto('http://localhost:8124/webgpu/' + q);
  await page.waitForFunction(() => !document.getElementById('enter').disabled, null, { timeout: 180000 });
  await page.click('#enter');
  await page.evaluate(async () => {
    const { rain, renderer, camera } = window.crispy;
    renderer.setAnimationLoop(null);
    await rain.start(renderer);
    for (let k = 0; k < 500; k++) rain.update(renderer, k * 0.05, 0.05);
    window.crispy.nextPose(); window.crispy.nextPose();
    camera.position.set(0, 1.6, 0.8); camera.lookAt(0, 0.6, -1.5);
    renderer.render(window.crispy.scene, camera);
  });
  await page.waitForTimeout(8000);
  await page.evaluate(() => window.crispy.renderer.render(window.crispy.scene, window.crispy.camera));
  await page.waitForTimeout(3000);
  await page.screenshot({ path: '/tmp/t/sim' + (q ? '-gl' : '') + '.png' });
  await browser.close();
})();

// Plays the race headless and takes pictures:
//   node play.cjs QUERY '[{"run":3},{"shot":"a"},{"cam":[x,y,z,tx,ty,tz],"shot":"b"}]' OUTDIR W H
// run: seconds of game time; cam: a camera relative to the player's jetski.
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const [, , q = '', spec, out = '/tmp/w/g', W = '960', H = '540'] = process.argv; fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=vulkan', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: +W, height: +H } }); const seen = new Map(); p.on('console', (m) => { const t = m.text().slice(0, 700); seen.set(t, (seen.get(t) || 0) + 1); if (seen.get(t) === 1 && seen.size < 16) console.log('[c]', m.type(), t); }); p.on('pageerror', (e) => console.log('[e]', (e.stack || e.message).slice(0, 700)));
  await p.goto(`${process.env.BASE || 'http://localhost:8124'}/webgpu/src/jetski/index.html?step&go&${q}`); const t0 = Date.now(); await p.waitForFunction(() => window.ready, null, { timeout: 110000 }); console.log('ready', Date.now() - t0);
  for (const s of JSON.parse(fs.existsSync(spec) ? fs.readFileSync(spec, 'utf8') : spec)) { const t1 = Date.now(); const r = await p.evaluate(async (s) => {
    const D = game.debug, R = ctx.renderer, res = {}; window.T ??= 1000; if (s.js) res.js = await eval(s.js);
    if (s.run) { const n = Math.round(s.run * (s.hz || 60)); for (let i = 0; i < n; i++) { T += 1000 / (s.hz || 60); const f = { time: T / 1000, dt: 1 / (s.hz || 60), frame: null, ref: null, session: null, head: null }; game.update(f); if (i % 20 === 19) await new Promise((r) => setTimeout(r)); } }
    if (s.shot) { let cam = ctx.camera; if (s.cam) { D.water.mesh.children.forEach((m) => (m.visible = true)); cam = new ctx.THREE.PerspectiveCamera(s.fov || 60, innerWidth / innerHeight, 0.05, 6000); D.holder.add(cam); cam.position.set(...s.cam.slice(0, 3)); D.holder.updateMatrixWorld(true); cam.lookAt(D.holder.localToWorld(new ctx.THREE.Vector3(...s.cam.slice(3)))); cam.updateMatrixWorld(true); }
      R.info.reset?.(); R.render(game.scene, cam); res.url = R.domElement.toDataURL('image/jpeg', 0.92); res.calls = R.info.render.drawCalls; res.tris = R.info.render.triangles; if (s.cam) cam.removeFromParent(); }
    res.i = D.race.i; res.v = +D.me.c.speed.toFixed(1); res.st = D.race.state; return res; }, s); if (r.url) { fs.writeFileSync(`${out}/${s.shot}.jpg`, Buffer.from(r.url.split(',')[1], 'base64')); delete r.url; } console.log(JSON.stringify(r), Date.now() - t1, 'ms'); }
  for (const [t, n] of seen) if (n > 3) console.log(n + 'x', t.slice(0, 120)); await b.close();
})().catch((e) => { console.error(String(e).slice(0, 700)); process.exit(1); });

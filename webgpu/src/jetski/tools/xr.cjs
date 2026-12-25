// The race in an emulated Quest 3 (IWER, WebGL 2): hands, then controllers.
//   IWER=path/to/iwer.min.js node xr.cjs hands|controllers OUTDIR
const { chromium } = require('playwright'); const fs = require('fs'); const IWER = fs.readFileSync(process.env.IWER, 'utf8');
(async () => {
  const [, , mode = 'hands', out = '/tmp/w/xr'] = process.argv; fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 720, height: 420 } }), seen = new Set();
  p.on('console', (m) => { const t = m.text().slice(0, 600); if (seen.has(t) || seen.size > 14 || /GPU stall/.test(t)) return; seen.add(t); console.log('[c]', m.type(), t); }); p.on('pageerror', (e) => console.log('[e]', (e.stack || e.message).slice(0, 700)));
  // The emulator draws to the page's own framebuffer (null), which three keeps in a WeakMap; headsets give a real one.
  await p.addInitScript(() => { const key = {}, W = WeakMap.prototype; for (const k of ['get', 'set', 'has']) { const f = W[k]; W[k] = function (a, ...r) { return f.call(this, a === null ? key : a, ...r); }; } });
  await p.addInitScript(IWER); await p.addInitScript((mode) => {
    const d = new IWER.XRDevice(IWER.metaQuest3); d.installRuntime({ forceInstall: true }); d.stereoEnabled = false; d.primaryInputMode = mode === 'hands' ? 'hand' : 'controller';
    d.position.set(0.3, 1.12, 0.25); const a = 25 * Math.PI / 180; d.quaternion.set(0, Math.sin(a / 2), 0, Math.cos(a / 2)); window.xrDevice = d;   // on a sofa, off centre, turned 25 degrees
  }, mode);
  const t0 = Date.now(), stamp = (l, v) => console.log(((Date.now() - t0) / 1000).toFixed(0).padStart(3) + 's', l, v === undefined ? '' : JSON.stringify(v));
  await p.goto(`${process.env.BASE || 'http://localhost:8124'}/webgpu/src/jetski/index.html?gpu=webgl&music=0&splat=${mode === 'hands' ? 0 : 1}`); await p.waitForFunction(() => window.ready, null, { timeout: 100000 }); stamp('ready');
  // Draw only when a picture is wanted: a software GPU is slow.
  await p.evaluate(() => { const R = ctx.renderer, r = R.render.bind(R); window.DRAW = 2; window.N = 0; R.render = (s, c) => { window.N++; if (s !== game.scene || DRAW > 0) { r(s, c); if (s === game.scene && --DRAW === 0) window.PIC = R.domElement.toDataURL('image/jpeg', 0.92); } }; const u = game.update; game.update = (f) => u({ ...f, dt: 1 / 40 }); document.getElementById('vr').click(); });
  await p.waitForFunction(() => ctx.renderer.xr.isPresenting && game.active, null, { timeout: 30000 }); stamp('in VR');
  await p.evaluate(() => {
    const { Vector3: V, Quaternion: Q } = ctx.THREE, D = game.debug, L = D.controls;
    window.X = { ref: {}, grip: (i) => D.me.ski.grips[i].getWorldPosition(new V()).applyMatrix4(D.holder.matrixWorld.clone().invert()),
      inv() { ctx.rig.updateMatrix(); return ctx.rig.matrix.clone().invert(); },
      put(side, at, roll, pose, trig) { const q = new Q().setFromAxisAngle(new V(0, 0, 1), roll * Math.PI / 180), rq = new Q().setFromRotationMatrix(ctx.rig.matrix).invert().multiply(q); if (at) X.ref[side] = at.clone().applyMatrix4(X.inv()); const w = X.ref[side];
        if (pose) { const h = xrDevice.hands[side]; h.connected = true; h.poseId = pose; h.setPin({ anchor: 'middle-finger-metacarpal', target: [w.x, w.y, w.z], wristRotation: [rq.x, rq.y, rq.z, rq.w] }); }
        else { const c = xrDevice.controllers[side]; c.connected = true; c.position.set(w.x, w.y, w.z); c.quaternion.set(rq.x, rq.y, rq.z, rq.w); c.updateButtonValue('trigger', trig); } },
      state() { const i = L.input, r = (v) => +v.toFixed(2), h = D.holder.worldToLocal(new V().setFromMatrixPosition(ctx.renderer.xr.getCamera().matrixWorld)); return { st: D.race.state, steer: r(i.steer), thr: r(i.throttle), dev: i.device, grip: [i.gripL, i.gripR], seen: i.handsSeen, v: r(D.me.c.speed), meter: r(D.race.meter), boost: r(D.me.c.boost), head: h.toArray().map(r), n: N }; } };
  });
  const frames = (n) => p.evaluate((n) => new Promise((d) => { const t = N + n, f = () => (N >= t ? d() : setTimeout(f, 5)); f(); }), n), state = async (l) => stamp(l, await p.evaluate(() => X.state()));
  const shot = async (name) => { await p.evaluate(() => { DRAW = 2; }); await p.waitForFunction(() => DRAW <= 0, null, { timeout: 40000 }); fs.writeFileSync(`${out}/${name}.jpg`, Buffer.from((await p.evaluate(() => PIC)).split(',')[1], 'base64')); };
  await frames(60); await state('seated'); await shot(mode + '-ready');
  if (mode === 'hands') {
    await p.evaluate(() => { X.put('right', X.grip(1).add(new ctx.THREE.Vector3(0, 0.5, 0)), 0, 'open'); X.put('left', X.grip(0).add(new ctx.THREE.Vector3(0, 0.5, 0)), 0, 'open'); }); await frames(20); await state('open hands above');
    await p.evaluate(() => { X.put('right', X.grip(1), 0, 'fist'); }); await frames(30); await state('right fist on grip');
    await frames(130); await state('after countdown'); await frames(90); await state('riding'); await p.evaluate(() => X.put('right', null, 25, 'fist')); await frames(30); await state('fist rolled 25 left'); await shot('hands-turn'); await p.evaluate(() => X.put('right', null, -25, 'fist')); await frames(30); await state('fist rolled 25 right');
    await p.evaluate(() => X.put('right', null, 0, 'fist')); await frames(10); await p.evaluate(() => X.put('left', X.grip(0), 0, 'fist')); await frames(30); await state('both fists'); await shot('hands-both');
  } else {
    await p.evaluate(() => { X.put('right', X.grip(1), 0, null, 0); X.put('left', X.grip(0), 0, null, 0); }); await frames(20); await state('controllers idle'); await p.evaluate(() => X.put('right', null, 0, null, 1)); await frames(160); await state('right trigger'); await frames(90); await state('riding'); await shot('controllers-ride');
    await p.evaluate(() => X.put('right', null, 20, null, 1)); await frames(25); await state('tilted 20 left'); await p.evaluate(() => { X.put('right', null, 0, null, 1); game.debug.race.meter = 1; X.put('left', null, 0, null, 1); }); await frames(20); await state('left trigger (boost)');
    await p.evaluate(() => { X.put('left', null, 0, null, 0); xrDevice.controllers.right.updateButtonValue('b-button', 1); }); await frames(140); await state('B held'); await p.waitForTimeout(600); stamp('session over', await p.evaluate(() => [!ctx.renderer.xr.isPresenting, game.active, ctx.rig.parent === game.scene || ctx.rig.parent?.type || null]));
  }
  await b.close();
})().catch((e) => { console.error(String(e).slice(0, 700)); process.exit(1); });

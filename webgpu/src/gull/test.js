// Gull test page (webgpu/src/gull/test.html): the bird alone, every clip and
// sound, and "Play the catch", a rehearsal of the opening's moment: the gull
// flies in, calls "Catch, catch!", hovers half a metre from your face, clicks
// its beak twice, reaches, snaps the bill and flies off with it.
//
// ?gpu=webgl forces WebGL2 (also used for VR on this page). ?clip=hover
// ?view=face|side|below|above|orbit ?demo=1 ?t=2.5 (stops the clock there;
// window.step(seconds) moves it, for headless screenshots).
import * as THREE from 'three/webgpu';
import { makeGull } from './index.js';

const q = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const isHeadset = /OculusBrowser|Quest|Pico|VisionOS/i.test(navigator.userAgent);
const forceWebGL = q.get('gpu') === 'webgl' || !navigator.gpu || (isHeadset && q.get('gpu') !== 'webgpu');

const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
document.body.appendChild(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc3e4);
scene.add(new THREE.HemisphereLight(0xdfefff, 0x8a7a66, 1.4));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.set(2, 4, 1.5);
scene.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 48), new THREE.MeshStandardMaterial({ color: 0xb9a98e, roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const rig = new THREE.Group();
scene.add(rig);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.02, 60);
camera.position.set(0, 1.6, 0);
rig.add(camera);
const listener = new THREE.AudioListener();
camera.add(listener);

const gull = makeGull({ THREE, renderer, scene, camera, listener }, { add: true });
await gull.ready;
window.gull = gull;

// a $100 bill (stand-in: the opening owns the real one)
const billTex = new THREE.TextureLoader().load(new URL('../../../assets/seagull/bill-100.jpg', import.meta.url).href);
billTex.colorSpace = THREE.SRGBColorSpace;
const bill = new THREE.Mesh(new THREE.PlaneGeometry(0.156, 0.066), new THREE.MeshStandardMaterial({ map: billTex, side: THREE.DoubleSide, roughness: 0.8 }));
bill.visible = false;
scene.add(bill);

// ---------- UI
const sel = $('clip');
for (const n of ['(auto)', ...Object.keys(gull.clips)]) sel.add(new Option(n));
sel.value = q.get('clip') || '(auto)';
$('view').value = q.get('view') || 'orbit';
sel.onchange = () => { demo = null; holdStill(); if (sel.value !== '(auto)') gull.play(sel.value, { auto: false }); else gull.auto = true; };
$('view').onchange = () => { orbitYaw = 0.6; orbitPitch = 0.15; };
$('sound').onclick = () => { listener.context.resume(); $('sound').textContent = 'Sound is on'; };
for (const b of document.querySelectorAll('[data-say]')) b.onclick = () => { listener.context.resume(); gull.say(b.dataset.say); };
$('click').onclick = () => { listener.context.resume(); gull.beakClick(); };
$('demo').onclick = () => { listener.context.resume(); startDemo(); };

// ---------- static pose for the views
const STILL = new THREE.Vector3(0, 1.45, -0.9);
function holdStill() {
  gull.object.position.copy(STILL);
  gull.object.quaternion.identity();
  gull.lookAt(null);
}
holdStill();
if (sel.value !== '(auto)') gull.play(sel.value, { auto: false, fade: 0 });

let orbitYaw = 0.6, orbitPitch = 0.15, orbitDist = 1.3, drag = null;
renderer.domElement.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; });
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointermove', (e) => {
  if (!drag) return;
  orbitYaw -= (e.clientX - drag[0]) * 0.008; orbitPitch = THREE.MathUtils.clamp(orbitPitch + (e.clientY - drag[1]) * 0.006, -1.4, 1.4);
  drag = [e.clientX, e.clientY];
});
renderer.domElement.addEventListener('wheel', (e) => { orbitDist = THREE.MathUtils.clamp(orbitDist * (1 + e.deltaY * 0.001), 0.25, 6); });
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const headPos = new THREE.Vector3();
function placeCamera() {
  if (renderer.xr.isPresenting) return;
  const v = $('view').value;
  let c = demo ? gull.object.position : STILL;
  if (window.headOrbit) { c = headPos; gull.object.getObjectByName('head').getWorldPosition(c); }
  if (demo && v === 'orbit') { camera.position.set(0, 1.6, 0); camera.lookAt(0, 1.5, -1); return; }
  const off = { face: [0, 0.06, 0.42], side: [0.75, 0.05, 0], below: [0.05, -0.9, 0.2], above: [0, 1.1, -0.05] }[v];
  if (off) {
    const p = new THREE.Vector3(...off).applyQuaternion(gull.object.quaternion).add(c);
    camera.position.copy(p);
    camera.lookAt(c.x, c.y + (v === 'face' ? 0.06 : 0), c.z);
  } else {
    camera.position.set(c.x + orbitDist * Math.sin(orbitYaw) * Math.cos(orbitPitch), c.y + orbitDist * Math.sin(orbitPitch), c.z + orbitDist * Math.cos(orbitYaw) * Math.cos(orbitPitch));
    camera.lookAt(c);
  }
}

// ---------- the catch, as the opening will do it
// times in seconds; the viewer's head is the camera (or the headset)
let demo = null;
const pathIn = new THREE.CatmullRomCurve3([], false, 'centripetal');
const pathOut = new THREE.CatmullRomCurve3([], false, 'centripetal');
function startDemo() {
  sel.value = '(auto)';
  gull.auto = true;
  gull.release();
  const xr = renderer.xr.isPresenting;
  if (!xr) { camera.position.set(0, 1.6, 0); camera.lookAt(0, 1.5, -1); }
  const head = new THREE.Vector3(); camera.getWorldPosition(head);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
  const at = (f, r, y) => head.clone().addScaledVector(fwd, f).addScaledVector(right, r).setY(head.y + y);
  const hoverSpot = at(0.55, 0.05, -0.12);
  pathIn.points = [at(5, 2.2, 0.9), at(3.2, 1.2, 0.6), at(1.6, -0.6, 0.25), at(0.9, -0.15, 0.02), hoverSpot];
  pathOut.points = [hoverSpot, at(0.7, 0.5, 0.05), at(1.6, 1.6, 0.35), at(3.5, 0.8, 0.9), at(6, -1.5, 1.5)];
  demo = { t: 0, head, hoverSpot, billFrom: at(0.45, -0.02, 0.75), billTo: at(0.40, -0.03, -0.17), pos: pathIn.points[0].clone(), vel: new THREE.Vector3(), said: false, clicks: 0, reached: false, snapped: false, offset: new THREE.Vector3() };
  bill.visible = true;
  scene.attach(bill);
}
const IN_T = 3.2, OUT_T = 3.0;
function runDemo(dt) {
  const d = demo;
  d.t += dt;
  const t = d.t;
  const prev = d.pos.clone();
  if (t < IN_T) {
    const u = 1 - Math.pow(1 - t / IN_T, 1.7);    // slows as it arrives
    pathIn.getPoint(u, d.pos);
  } else if (!d.snapped || t < d.snapAt + 0.45) {
    // hovering: a slight bob; reach toward the bill
    d.pos.copy(d.hoverSpot).add(d.offset);
    d.pos.y += 0.01 * Math.sin(t * 5);
  } else {
    const u = Math.min(1, (t - d.snapAt - 0.45) / OUT_T);
    pathOut.getPoint(u * u * (3 - 2 * u) * 0.6 + u * 0.4, d.pos).add(d.offset);
    if (u >= 1) { demo = null; bill.visible = false; gull.release(); holdStill(); return; }
  }
  d.vel.copy(d.pos).sub(prev).divideScalar(Math.max(dt, 1e-3));
  const face = d.head.clone().sub(d.pos).setY(0);
  gull.steer(d.pos, d.vel, dt, { face });
  // the bill floats down slowly, rocking, and waits at the "hand"
  if (!d.snapped) {
    const bu = THREE.MathUtils.clamp((t - 0.6) / 3.6, 0, 1);
    bill.position.lerpVectors(d.billFrom, d.billTo, 1 - Math.pow(1 - bu, 1.6));
    bill.position.x += 0.06 * Math.sin(t * 2.6) * (1 - bu);
    bill.rotation.set(-1.2 + 0.4 * Math.sin(t * 3.1), 0.5 * Math.sin(t * 1.7), 0.3 * Math.sin(t * 2.3));
  }
  if (!d.said && t > 1.3) { d.said = true; gull.say('catch'); }
  gull.lookAt(t > 1.0 && !d.snapped ? (t > IN_T + 0.2 ? bill.position : d.head) : null);
  if (d.clicks === 0 && t > IN_T + 0.5) { d.clicks = 1; gull.beakClick(); }
  if (d.clicks === 1 && t > IN_T + 0.85) { d.clicks = 2; gull.beakClick(); }
  if (!d.reached && t > IN_T + 1.2) { d.reached = true; gull.play('reach', { fade: 0.15 }); }
  if (d.reached && !d.snapped) {
    // move the bird so the beak tip meets the bill
    const tip = gull.beakTip.getWorldPosition(new THREE.Vector3());
    d.offset.addScaledVector(bill.position.clone().sub(tip), Math.min(1, dt * 5));
    if (t > IN_T + 1.65) {
      d.snapped = true; d.snapAt = t;
      gull.play('snap', { fade: 0.05 });
      setTimeout(() => { gull.hold(bill, { keepWorld: true }); }, gull.clips.snap.hit * 1000);
    }
  }
  if (d.snapped && t > d.snapAt + 0.5 && !d.chatter) { d.chatter = true; gull.say('chatter'); }
}

// ---------- XR (WebGL2 backend on this page)
if (navigator.xr) {
  const mode = (await navigator.xr.isSessionSupported('immersive-ar').catch(() => false)) ? 'immersive-ar'
    : (await navigator.xr.isSessionSupported('immersive-vr').catch(() => false)) ? 'immersive-vr' : null;
  if (mode && forceWebGL) {
    $('xr').hidden = false;
    renderer.xr.enabled = true;
    $('xr').onclick = async () => {
      const s = await navigator.xr.requestSession(mode, { optionalFeatures: ['local-floor', 'hand-tracking'] });
      listener.context.resume();
      if (mode === 'immersive-ar') { scene.background = null; floor.visible = false; }
      await renderer.xr.setSession(s);
      s.addEventListener('select', () => startDemo());
      s.addEventListener('end', () => { scene.background = new THREE.Color(0x9cc3e4); floor.visible = true; });
    };
  }
}

// ---------- loop
const fixed = q.has('t') ? parseFloat(q.get('t')) : null;
let last = performance.now(), frames = 0, fpsT = 0, fps = 0;
function frame(dt) {
  if (demo) runDemo(dt);
  gull.update(dt);
  placeCamera();
  renderer.render(scene, camera);
}
window.step = (seconds, fpsStep = 60) => {
  const n = Math.round(seconds * fpsStep);
  for (let i = 0; i < n; i++) { if (demo) runDemo(1 / fpsStep); gull.update(1 / fpsStep); }
  placeCamera();
  renderer.render(scene, camera);
};
window.startDemo = startDemo;
window.shot = () => renderer.domElement.toDataURL('image/jpeg', 0.9);
if (q.get('demo')) startDemo();
if (fixed != null) { window.step(fixed); window.ready = true; } else {
  renderer.setAnimationLoop((time) => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    frame(dt);
    frames++; fpsT += dt;
    if (fpsT > 0.5) {
      fps = frames / fpsT; frames = 0; fpsT = 0;
      const i = renderer.info.render;
      $('stats').textContent = `${renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2'}  ${fps.toFixed(0)} fps\ndraw calls ${i.drawCalls}  triangles ${i.triangles}\nclip ${gull.state}`;
    }
  });
  window.ready = true;
}
window.setOrbit = (yaw, pitch, dist) => { orbitYaw = yaw; orbitPitch = pitch; orbitDist = dist; };

// Test page for the shared water (webgpu/water.html), on a flat screen: the
// lagoon scene (lagoon.js) with a free camera. The same scene runs in the
// headset from the shell's test page (webgpu/shell.html, scene "lagoon").
//
// ?view=shore|boat|reef|deep|under|top|buoy  ?sea=calm|lagoon|choppy|swell
// ?quality=quest|high  ?gpu=webgpu|webgl  ?time=12.5 (stops the clock)
// Drag to look, WASD to move, Q/E down/up, Shift faster.
import * as THREE from 'three/webgpu';
import { SEA } from './index.js';
import { createLagoon } from './lagoon.js';

const params = new URLSearchParams(location.search);
const quality = params.get('quality') === 'high' ? 'high' : 'quest';
const seaName = SEA[params.get('sea')] ? params.get('sea') : 'lagoon';
const wantGL = params.get('gpu') === 'webgl' || !navigator.gpu;
const $ = (id) => document.getElementById(id);

const t0 = performance.now();
const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: wantGL });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
document.body.appendChild(renderer.domElement);
await renderer.init();
const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 4000);
const rig = new THREE.Group();
rig.add(camera);

const nav = { yaw: 0, pitch: 0, keys: new Set(), speed: 4 };
function applyLook() { camera.rotation.set(nav.pitch, nav.yaw, 0, 'YXZ'); }
function setFlatView(p, look) {
  camera.position.copy(p);
  const d = look.clone().sub(p).normalize();
  nav.yaw = Math.atan2(-d.x, -d.z);
  nav.pitch = Math.asin(d.y);
  applyLook();
}
const lagoon = createLagoon({ renderer, rig, camera, params, setFlatView });
lagoon.scene.add(rig);
await lagoon.ready;
lagoon.start({ view: params.get('view') || 'shore', sea: seaName });

let drag = null;
renderer.domElement.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointerup', () => { drag = null; });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!drag) return;
  nav.yaw -= (e.clientX - drag[0]) * 0.004;
  nav.pitch = THREE.MathUtils.clamp(nav.pitch - (e.clientY - drag[1]) * 0.004, -1.5, 1.5);
  drag = [e.clientX, e.clientY];
  applyLook();
});
addEventListener('keydown', (e) => nav.keys.add(e.key.toLowerCase()));
addEventListener('keyup', (e) => nav.keys.delete(e.key.toLowerCase()));
const UP = new THREE.Vector3(0, 1, 0);
function move(dt) {
  if (!nav.keys.size) return;
  const v = new THREE.Vector3();
  if (nav.keys.has('w')) v.z -= 1; if (nav.keys.has('s')) v.z += 1;
  if (nav.keys.has('a')) v.x -= 1; if (nav.keys.has('d')) v.x += 1;
  if (nav.keys.has('e')) v.y += 1; if (nav.keys.has('q')) v.y -= 1;
  v.applyAxisAngle(UP, nav.yaw).multiplyScalar(nav.speed * dt * (nav.keys.has('shift') ? 6 : 1));
  camera.position.add(v);
}

// ---------- HUD ----------
for (const [id, list, cur] of [['sea', Object.keys(SEA), seaName], ['view', lagoon.views, params.get('view') || 'shore'], ['quality', ['quest', 'high'], quality]]) {
  const sel = $(id);
  for (const k of list) sel.add(new Option(k, k, false, k === cur));
}
$('sea').onchange = (e) => { lagoon.setSea(e.target.value, 4); syncUrl('sea', e.target.value); };
$('view').onchange = (e) => { lagoon.setView(e.target.value); syncUrl('view', e.target.value); };
$('quality').onchange = (e) => { syncUrl('quality', e.target.value); location.reload(); };
function syncUrl(k, v) { const u = new URL(location.href); u.searchParams.set(k, v); history.replaceState(null, '', u); }

let frames = 0, fpsT = performance.now(), fps = 0, last = performance.now();
const water = lagoon.water;
function hud() {
  $('info').textContent = `${backend} · ${quality} · water ${water.stats.vertices.toLocaleString()} verts, ${water.stats.waves} waves · ${fps.toFixed(0)} fps${lagoon.under ? ' · under water' : ''}`;
}
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const frame = { time: 0, dt: 0, head: camera };
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  move(dt);
  camera.updateMatrixWorld();
  frame.time = now / 1000;
  frame.dt = dt;
  lagoon.update(frame);
  renderer.render(lagoon.scene, camera);
  frames++;
  if (now - fpsT > 1000) { fps = frames * 1000 / (now - fpsT); frames = 0; fpsT = now; hud(); }
});
hud();
$('status').textContent = `ready in ${((performance.now() - t0) / 1000).toFixed(1)} s`;
window.__water = { water, renderer, scene: lagoon.scene, camera, setView: (v) => lagoon.setView(v), lagoon, buoys: lagoon.buoys, ready: true };

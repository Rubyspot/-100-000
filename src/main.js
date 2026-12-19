// $100,000 by Crispy J: the WebGPU rebuild.
//
// One codebase on three.js r187's WebGPURenderer. It runs on WebGPU where the
// browser (and, in a headset, WebXR) has it, and on three's WebGL2 backend
// everywhere else (src/backend.js picks). Splats are drawn by Spark Radix.
//
// Milestone 1: the room scan and splat Jane, and a GPU money rain, on a flat
// screen and in the headset. The portal, gull, 180 video and jetski race come
// over from the submitted build next.
//
// URL options: ?gpu=webgpu|webgl, ?bills=<count>, ?rain=0 (no auto start),
// ?pile=1 (landed bills stay), ?mode=vr|ar.

import * as THREE from 'three/webgpu';
import { CameraControls, createRenderer } from '@sparkjsdev/radix';
import { pickBackend } from './backend.js';
import { createWorld } from './world.js';
import { createMoneyRain } from './money-rain.js';

const params = new URLSearchParams(location.search);
const num = (k, d) => { const v = parseFloat(params.get(k)); return Number.isFinite(v) ? v : d; };
const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const enterBtn = $('enter');
const hud = $('hud');

const pick = await pickBackend(params);
const gpuLabel = pick.backend === 'webgpu' ? 'WebGPU' : 'WebGL2';
$('gpu').hidden = false;
$('gpu').textContent = `${gpuLabel} · ${pick.why}`;
console.info('[crispy] backend', pick);

const xrMode = params.get('mode') === 'vr' ? 'immersive-vr'
  : params.get('mode') === 'ar' ? 'immersive-ar'
  : pick.xrModes[0] || null;

const renderer = await createRenderer({
  backend: pick.backend,
  xr: !!xrMode,
  directCanvas: false,
  antialias: false,
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.style.visibility = 'hidden';
document.body.prepend(renderer.domElement);
if (xrMode) renderer.xr.setReferenceSpaceType('local-floor');
const isWebGPU = renderer.backend.isWebGPUBackend === true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b8d8);
const rig = new THREE.Group(); // the player; XR head poses are inside it
scene.add(rig);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 200);
camera.position.set(0, 1.6, 0);
rig.add(camera);

// Ilia's 360 render all round, outside the room's windows and doorway.
new THREE.TextureLoader().loadAsync('./assets/outside.jpg').then((tex) => {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = tex;
}).catch(() => {});

// ---------- the world ----------
statusEl.textContent = 'Loading the room and Jane';
const world = await createWorld({
  renderer,
  onProgress: (f) => { statusEl.textContent = `Loading the room and Jane ${Math.round(f * 100)}%`; },
});
scene.add(world.root);

// ---------- money rain ----------
const billTexture = await new THREE.TextureLoader().loadAsync('./assets/bill-100.jpg');
billTexture.colorSpace = THREE.SRGBColorSpace;
billTexture.anisotropy = 4;
const BILLS = Math.round(num('bills', isWebGPU ? 12000 : 3000));
const rain = createMoneyRain({ count: BILLS, billTexture, center: new THREE.Vector3(0, 0, -0.6), radius: 2.4, top: 3.6 });
rain.setPile(params.get('pile') === '1');
scene.add(rain.mesh);

// ---------- input ----------
const controls = new CameraControls({ canvas: renderer.domElement, object: camera, settings: { mode: 'fly' } });
controls.lookAt(new THREE.Vector3(0, 1.4, -2));

function toggleRain() {
  if (!rain.raining) rain.start(renderer);
  else rain.mesh.visible = !rain.mesh.visible;
}
function nextPose() { const p = world.nextPose(); console.info('[crispy] pose', p); }
addEventListener('keydown', (e) => {
  if (e.code === 'KeyR') toggleRain();
  if (e.code === 'KeyJ') nextPose();
});
for (const i of [0, 1]) {
  const c = renderer.xr.getController(i);
  c.addEventListener('select', toggleRain);
  c.addEventListener('squeeze', nextPose);
  rig.add(c);
}

// ---------- start ----------
function begin() {
  $('ui').hidden = true;
  renderer.domElement.style.visibility = '';
  hud.hidden = false;
  if (params.get('rain') !== '0') setTimeout(() => rain.start(renderer), 2500);
}

async function enterXr() {
  const features = ['local-floor', 'hand-tracking'];
  const init = isWebGPU
    ? { requiredFeatures: ['webgpu'], optionalFeatures: features }
    : { optionalFeatures: features };
  const session = await navigator.xr.requestSession(xrMode, init);
  await renderer.xr.setSession(session);
  session.addEventListener('end', () => { $('ui').hidden = false; hud.hidden = true; });
  begin();
}

enterBtn.disabled = false;
enterBtn.textContent = xrMode ? 'Enter VR' : 'Preview on this screen';
statusEl.textContent = xrMode
  ? 'Ready. Trigger: money rain. Grip: Jane\'s next pose.'
  : 'Ready. Drag to look, WASD to move, R: money rain, J: Jane\'s next pose.';
enterBtn.addEventListener('click', () => {
  if (xrMode) enterXr().catch((err) => { console.error(err); statusEl.textContent = `Couldn't start VR: ${err.message}`; });
  else begin();
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- loop ----------
const timer = new THREE.Timer();
timer.connect(document);
let frames = 0, fpsAt = 0, fps = 0;
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = timer.getDelta();
  const t = timer.getElapsed();
  if (!renderer.xr.isPresenting) controls.update(dt);
  rain.update(renderer, t, dt);
  renderer.render(scene, camera);
  frames++;
  if (t - fpsAt > 1) {
    fps = Math.round(frames / (t - fpsAt)); frames = 0; fpsAt = t;
    hud.textContent = `${gpuLabel} · ${fps} fps · ${(world.splatCount / 1000).toFixed(0)}k splats · ${rain.raining ? BILLS.toLocaleString() : 0} bills · Jane: ${world.pose}`;
  }
});

// For tests.
window.crispy = { renderer, scene, camera, world, rain, pick, isWebGPU, begin, toggleRain, nextPose };

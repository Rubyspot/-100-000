// $100,000 by Crispy J: the WebGPU rebuild.
//
// One codebase on three.js r187's WebGPURenderer. It runs on WebGPU where the
// browser (and, in a headset, WebXR) has it, and on three's WebGL2 backend
// everywhere else (src/backend.js picks). Splats are drawn by Spark Radix.
//
// Now: the room scan and splat Jane, and a GPU money rain, on a flat screen
// and in the headset, with test options for splat counts and frame rate
// (src/options.js) and an fps board in the room (src/stats.js). The portal,
// gull, 180 video and jetski race come over from the submitted build next.
//
// In the headset: A/X next splat preset, B/Y next refresh rate, thumbstick
// press next foveation level, trigger money rain, grip Jane's next pose.
// On a screen: drag to look, WASD to move, P preset, R rain, J pose.

import * as THREE from 'three/webgpu';
import { CameraControls, createRenderer } from '@sparkjsdev/radix';
import { pickBackend } from './backend.js';
import { createWorld } from './world.js';
import { createMoneyRain } from './money-rain.js';
import { OPTIONS, SPLAT_PRESETS, readOptions, optionsUrl, presetIndex, ROOM_SIZES } from './options.js';
import { FrameStats, StatsBoard } from './stats.js';

const params = new URLSearchParams(location.search);
const opts = readOptions(params);
const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const enterBtn = $('enter');
const hud = $('hud');

// On raw.githack.com (the test mirror of a GitHub branch) the big splat files
// come straight from raw.githubusercontent.com, which sends them with CORS.
const ASSETS = params.get('assets')
  || (location.hostname === 'raw.githack.com'
    ? `https://raw.githubusercontent.com${location.pathname.replace(/[^/]*$/, '')}assets/`
    : './assets/');

// ---------- the start card's test options ----------
const optionsEl = $('options');
for (const o of OPTIONS) {
  const label = document.createElement('label');
  label.textContent = o.label;
  const select = document.createElement('select');
  select.id = `opt-${o.key}`;
  for (const [id, text] of o.choices) select.add(new Option(text, id, false, id === opts[o.key]));
  select.addEventListener('change', () => setOption(o, select.value));
  label.append(select);
  optionsEl.append(label);
}
function showLink() {
  $('link').value = location.origin + optionsUrl(opts);
}
$('copy').addEventListener('click', async () => {
  showLink();
  try { await navigator.clipboard.writeText($('link').value); $('copy').textContent = 'Copied'; } catch { $('link').select(); }
  setTimeout(() => { $('copy').textContent = 'Copy link'; }, 1500);
});
showLink();

let world = null;
function setOption(o, value) {
  opts[o.key] = value;
  if (o.key === 'splats') {
    const p = SPLAT_PRESETS[presetIndex(value)];
    opts.room = p.room; opts.jane = p.jane;
  }
  const url = optionsUrl(opts);
  if (o.reload) { location.href = url; return; }
  history.replaceState(null, '', url);
  showLink();
  if (o.key === 'splats' && world) loadSizes();
  if (o.key === 'stddev' && world) world.setStdDev(+value);
}

// ---------- renderer ----------
const pick = await pickBackend(params);
const gpuLabel = pick.backend === 'webgpu' ? 'WebGPU' : 'WebGL2';
$('gpu').hidden = false;
$('gpu').textContent = `${gpuLabel} · ${pick.why}`;
console.info('[crispy] backend', pick, opts);

const xrMode = params.get('mode') === 'vr' ? 'immersive-vr'
  : params.get('mode') === 'ar' ? 'immersive-ar'
  : pick.xrModes[0] || null;

const renderer = await createRenderer({
  backend: pick.backend,
  xr: !!xrMode,
  directCanvas: false,
  antialias: false,
  multiview: opts.multiview === '1',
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
new THREE.TextureLoader().loadAsync('../assets/outside.jpg').then((tex) => {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = tex;
}).catch(() => {});

// ---------- the world ----------
statusEl.textContent = 'Loading the room and Jane';
world = await createWorld({
  renderer,
  assetBase: ASSETS,
  sizes: { room: opts.room, jane: opts.jane },
  splatParams: { maxStdDev: +opts.stddev },
  onProgress: (f) => { statusEl.textContent = `Loading the room and Jane ${Math.round(f * 100)}%`; },
}).catch((err) => {
  statusEl.textContent = `Couldn't load the splats: ${err.message}`;
  throw err;
});
scene.add(world.root);

let loadNote = '';
function loadSizes() {
  const name = SPLAT_PRESETS[presetIndex(opts.splats)].label.split(':')[0];
  loadNote = `Loading ${name} splats…`;
  statusEl.textContent = loadNote;
  world.setSizes({ room: opts.room, jane: opts.jane }, (f) => {
    loadNote = `Loading ${name} splats ${Math.round(f * 100)}%`;
    if (!$('ui').hidden) statusEl.textContent = loadNote;
  }).then(() => { loadNote = ''; statusEl.textContent = readyText(); stats.reset(); })
    .catch((err) => { loadNote = `Load failed: ${err.message}`; statusEl.textContent = loadNote; });
}

// ---------- money rain ----------
const billTexture = await new THREE.TextureLoader().loadAsync('../assets/seagull/bill-100.jpg');
billTexture.colorSpace = THREE.SRGBColorSpace;
billTexture.anisotropy = 4;
const BILLS = opts.bills === 'auto' ? (isWebGPU ? 12000 : 3000) : +opts.bills;
const rain = BILLS > 0
  ? createMoneyRain({ count: BILLS, billTexture, center: new THREE.Vector3(0, 0, -0.6), radius: 2.4, top: 3.6 })
  : null;
if (rain) {
  rain.setPile(params.get('pile') === '1');
  scene.add(rain.mesh);
}

// ---------- stats ----------
const stats = new FrameStats();
const board = new StatsBoard();
board.mesh.visible = params.get('board') !== '0';
scene.add(board.mesh);

// ---------- input ----------
const controls = new CameraControls({ canvas: renderer.domElement, object: camera, settings: { mode: 'fly' } });
controls.lookAt(new THREE.Vector3(0, 1.4, -2));

function toggleRain() {
  if (!rain) return;
  if (!rain.raining) rain.start(renderer);
  else rain.mesh.visible = !rain.mesh.visible;
}
function nextPose() { world.nextPose().then((p) => console.info('[crispy] pose', p)); }
function nextPreset() {
  const p = SPLAT_PRESETS[(presetIndex(opts.splats) + 1) % SPLAT_PRESETS.length];
  $('opt-splats').value = p.id;
  setOption(OPTIONS.find((o) => o.key === 'splats'), p.id);
}
addEventListener('keydown', (e) => {
  if (e.target.closest?.('select, input')) return;
  if (e.code === 'KeyR') toggleRain();
  if (e.code === 'KeyJ') nextPose();
  if (e.code === 'KeyP') nextPreset();
});
for (const i of [0, 1]) {
  const c = renderer.xr.getController(i);
  c.addEventListener('select', toggleRain);
  c.addEventListener('squeeze', nextPose);
  rig.add(c);
}

// Refresh rate and foveation can change during a session; resolution can't.
const FOVEATION = [0, 0.5, 1];
function frameRates(session) {
  const rates = session?.supportedFrameRates;
  return rates && rates.length ? [...rates].map((r) => Math.round(r)) : [];
}
async function setRefreshRate(session, hz) {
  if (!session?.updateTargetFrameRate) return;
  const rates = frameRates(session);
  if (rates.length && !rates.includes(hz)) return;
  try { await session.updateTargetFrameRate(hz); } catch (err) { console.warn('[crispy] frame rate', hz, err); }
  stats.reset();
}
function nextRefreshRate() {
  const session = renderer.xr.getSession();
  const rates = frameRates(session);
  const list = rates.length ? rates : [72, 80, 90, 120];
  const now = Math.round(session?.frameRate || +opts.hz);
  const hz = list[(list.indexOf(now) + 1) % list.length] ?? list[0];
  opts.hz = String(hz);
  history.replaceState(null, '', optionsUrl(opts));
  setRefreshRate(session, hz);
}
function nextFoveation() {
  const i = FOVEATION.indexOf(+opts.ffr);
  opts.ffr = String(FOVEATION[(i + 1) % FOVEATION.length]);
  renderer.xr.setFoveation(+opts.ffr);
  history.replaceState(null, '', optionsUrl(opts));
  stats.reset();
}

// A/X, B/Y and thumbstick presses, read from the controllers' gamepads.
const held = new Map();
function pollButtons(session) {
  for (const source of session.inputSources) {
    const pad = source.gamepad;
    if (!pad || source.hand) continue;
    for (const [index, action] of [[4, nextPreset], [5, nextRefreshRate], [3, nextFoveation]]) {
      const key = `${source.handedness}:${index}`;
      const down = !!pad.buttons[index]?.pressed;
      if (down && !held.get(key)) action();
      held.set(key, down);
    }
  }
}

// ---------- start ----------
function readyText() {
  return xrMode
    ? 'Ready. In the headset: A/X splats, B/Y refresh rate, stick press foveation, trigger money rain, grip Jane\'s pose.'
    : 'Ready. Drag to look, WASD to move, P: next splat preset, R: money rain, J: Jane\'s pose.';
}
function begin() {
  $('ui').hidden = true;
  renderer.domElement.style.visibility = '';
  hud.hidden = false;
  stats.reset();
  if (rain && params.get('rain') !== '0') setTimeout(() => rain.start(renderer), 2500);
}

// three r187 makes the WebGPU projection layer without a scale factor, so the
// resolution option is added here; on WebGL2 three passes it itself.
if (globalThis.XRGPUBinding && !XRGPUBinding.prototype.crispyScaled) {
  const make = XRGPUBinding.prototype.createProjectionLayer;
  XRGPUBinding.prototype.createProjectionLayer = function (init = {}) {
    return make.call(this, { ...init, scaleFactor: +opts.fb });
  };
  XRGPUBinding.prototype.crispyScaled = true;
}

async function enterXr() {
  renderer.xr.setFramebufferScaleFactor(+opts.fb);
  renderer.xr.setFoveation(+opts.ffr);
  const features = ['local-floor', 'hand-tracking'];
  const init = isWebGPU
    ? { requiredFeatures: ['webgpu'], optionalFeatures: features }
    : { optionalFeatures: features };
  const session = await navigator.xr.requestSession(xrMode, init);
  await renderer.xr.setSession(session);
  renderer.xr.setFoveation(+opts.ffr); // the WebGPU path doesn't apply it itself
  session.addEventListener('end', () => { $('ui').hidden = false; hud.hidden = true; statusEl.textContent = readyText(); });
  begin();
  setRefreshRate(session, +opts.hz);
}

enterBtn.disabled = false;
enterBtn.textContent = xrMode ? 'Enter VR' : 'Preview on this screen';
statusEl.textContent = readyText();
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
let boardAt = 0;
const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1000)}k`);

function report() {
  const session = renderer.xr.getSession();
  const hz = session?.frameRate ? Math.round(session.frameRate) : (session ? +opts.hz : 0);
  const s = stats.summary(hz || 60);
  if (!s) return;
  const target = hz || Math.round(s.fps);
  const fpsColor = s.fps >= target * 0.95 ? '#7dff9b' : s.fps >= target * 0.8 ? '#ffd23f' : '#ff6b6b';
  const layer = renderer.xr._glProjLayer;
  const eye = session && layer?.textureWidth ? ` · ${layer.textureWidth}×${layer.textureHeight} per eye` : '';
  const preset = SPLAT_PRESETS[presetIndex(opts.splats)];
  const rainText = rain?.raining && rain.mesh.visible ? `${BILLS.toLocaleString()} bills` : 'no money rain';
  const lines = [
    { text: `${s.fps.toFixed(0)} fps${hz ? ` of ${hz} Hz` : ''} · ${s.late} late frames a second`, color: fpsColor, size: 46 },
    { text: `Frame ${s.avgMs.toFixed(1)} ms avg · worst ${s.worstMs.toFixed(1)} · CPU ${s.cpuMs.toFixed(1)} ms` },
    { text: `Splats ${k(world.splatCount)}: room ${k(world.roomCount)} + Jane ${k(world.janeCount)} (${world.pose})` },
    { text: loadNote || `Preset ${preset.label.replace(/ \(\d+ MB\)$/, '')}`, color: loadNote ? '#ffd23f' : '#e7c9dc', size: 32 },
    { text: `Resolution ${Math.round(+opts.fb * 100)}%${eye} · foveation ${opts.ffr}`, size: 34 },
    { text: `${gpuLabel}${session ? ' in WebXR' : ''}${renderer.xr._useMultiview ? ' · multiview' : ''} · ${rainText}`, size: 34 },
  ];
  board.draw('Test board', lines, session
    ? 'A/X: next splats · B/Y: refresh rate · stick press: foveation\nTrigger: money rain · grip: Jane\'s next pose'
    : 'P: next splats · R: money rain · J: Jane\'s next pose');
  hud.textContent = lines.slice(0, 3).map((l) => l.text).join('  ·  ');
}

renderer.setAnimationLoop(() => {
  const start = performance.now();
  timer.update();
  const dt = timer.getDelta();
  const t = timer.getElapsed();
  const session = renderer.xr.getSession();
  if (!session && !$('ui').hidden) return; // nothing to draw behind the start card
  if (session) pollButtons(session);
  else controls.update(dt);
  rain?.update(renderer, t, dt);
  renderer.render(scene, camera);
  stats.add(start, performance.now() - start);
  if (start - boardAt > 500) { boardAt = start; report(); }
});

// For tests.
window.crispy = { renderer, scene, camera, world, rain, pick, isWebGPU, opts, stats, board, begin, toggleRain, nextPose, nextPreset, ROOM_SIZES };

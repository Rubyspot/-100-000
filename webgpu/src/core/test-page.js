// The shell's test page (webgpu/shell.html): every finished module, one at a
// time, in one session, to check the scene switch, the XR session on each
// headset and the frame rate. ?scene=lagoon|jetski|surf|video picks the first one;
// the test options (src/options.js: ?fb, ?ffr, ?hz, ?gpu) apply.
import * as THREE from 'three/webgpu';
import { createShell } from './shell.js';
import { readOptions } from '../options.js';
import { createLagoon } from '../water/lagoon.js';
import { createVideo } from '../video/index.js';
import { createSurf, SURF_FEATURES } from '../surf/index.js';
import { createJetski } from '../jetski/index.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const status = (t) => { $('status').textContent = t; };
const ACES = { toneMapping: THREE.ACESFilmicToneMapping, exposure: 0.95 };

const shell = await createShell({ params, options: readOptions(params) });
const { renderer, platform } = shell;
shell.register('lagoon', createLagoon, ACES)
  .register('surf', (ctx) => Object.assign(createSurf(ctx), { features: SURF_FEATURES }), ACES)
  .register('jetski', createJetski)
  .register('video', createVideo);
const SCENES = ['lagoon', 'jetski', 'surf', 'video'];
const gpu = `${shell.isWebGPU ? 'WebGPU' : 'WebGL2'} · ${shell.pick.why} · ${platform}`;
status(`${gpu} · loading…`);

for (const id of SCENES) $('scene').add(new Option(id, id));
let scene = SCENES.includes(params.get('scene')) ? params.get('scene') : 'lagoon';
$('scene').value = scene;

// The video waits in the shell's scene; the games are worlds of their own.
async function show(id, payload = {}) {
  scene = id;
  $('scene').value = id;
  const t0 = performance.now();
  status(`${gpu} · loading ${id}…`);
  // Showing the scene that is on starts it again.
  if (id === 'video' || shell.current === id) shell.halt(id);
  // The video lives in the shell's own (here empty) scene; going to it
  // leaves the game that was on.
  await shell.goTo(id, id === 'video' ? { head: shell.frame.head } : payload);
  status(`${gpu} · ${id} in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
shell.onExit = (id, result) => {
  console.info('[shell test] exit', id, result);
  show('lagoon');
};

$('show').onclick = () => show($('scene').value);
$('scene').onchange = () => show($('scene').value);

// Load everything up front, so a switch in the headset doesn't stall.
await Promise.all(SCENES.map((id) => shell.load(id).catch((err) => console.warn(`[shell test] ${id}:`, err))));
shell.module('video')?.preload();
await show(scene);

if (shell.pick.xrModes.length) {
  $('enter').disabled = false;
  $('enter').textContent = platform === 'avp' ? 'Enter VR (Vision Pro)' : 'Enter VR';
  $('enter').onclick = async () => {
    shell.module('video')?.unlock();
    try {
      const s = await shell.enterXR({ prefer: 'vr' });
      $('ui').hidden = true;
      status(`${gpu} · ${s.mode}${s.floor ? '' : ' (no floor: standing height assumed)'}${s.layers ? ' · layers' : ''}`);
      await show(scene);
      s.session.addEventListener('end', () => { $('ui').hidden = false; });
    } catch (err) {
      status(`Could not start VR: ${err.message || err}`);
    }
  };
} else {
  $('enter').textContent = 'No VR here';
}

// In the headset: B/Y next scene, A/X again; a one-second pinch on Vision Pro.
const held = new Map();
shell.onFrame = (f) => {
  for (const e of f.input.sources) {
    const b = e.gamepad?.buttons;
    if (b) {
      const next = b[5]?.pressed, again = b[4]?.pressed;
      const k = `${e.handedness}`;
      const was = held.get(k) || {};
      if (next && !was.next) show(SCENES[(SCENES.indexOf(scene) + 1) % SCENES.length]);
      if (again && !was.again) show(scene);
      held.set(k, { next, again });
    }
    if (e.mode === 'transient-pointer') {
      const k = `pinch-${e.handedness}`;
      const start = held.get(k);
      if (e.selecting && start === undefined) held.set(k, f.time);
      else if (e.selecting && typeof start === 'number' && f.time - start > 1) { held.set(k, 'done'); show(SCENES[(SCENES.indexOf(scene) + 1) % SCENES.length]); }
      else if (!e.selecting) held.delete(k);
    }
  }
  if (f.time % 1 < f.dt) $('hud').textContent = `${shell.fps.value.toFixed(0)} fps · ${shell.fps.ms.toFixed(1)} ms js · ${renderer.info.render.drawCalls} draws · ${(renderer.info.render.triangles / 1000).toFixed(0)}k tris`;
};
window.__shell = shell;

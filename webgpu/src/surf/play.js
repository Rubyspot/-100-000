// A stand-in for the shell, to run the surf module alone: makes the renderer
// (WebGPU, or three's WebGL2 backend with ?gpu=webgl or where WebGPU can't run
// in XR), the rig and camera, the XR session, and calls the module each frame
// with the shell's frame object.
import * as THREE from 'three/webgpu';
import { pickBackend } from '../backend.js';
import { createSurf, SURF_FEATURES } from './index.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const status = (t) => { $('status').textContent = t; };

const pick = await pickBackend(params);
const renderer = new THREE.WebGPURenderer({ antialias: params.get('aa') !== '0', forceWebGL: pick.backend === 'webgpu-gl', alpha: false });
await renderer.init();
const isWebGPU = renderer.backend.isWebGPUBackend === true;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
renderer.xr.setFramebufferScaleFactor(+(params.get('fb') || 0.8));
document.body.prepend(renderer.domElement);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.03, 5000);
const rig = new THREE.Group();
rig.add(camera);
const listener = new THREE.AudioListener();
camera.add(listener);

const platform = /OculusBrowser/.test(navigator.userAgent) ? 'quest' : /Pico/.test(navigator.userAgent) ? 'pico' : (/Macintosh/.test(navigator.userAgent) && navigator.xr && 'ontouchend' in document) ? 'avp' : 'flat';
const ctx = {
  THREE, renderer, isWebGPU, platform, scene: new THREE.Scene(), rig, camera, listener,
  assetBase: new URL('../../assets/surf/', import.meta.url).href, params, options: {},
  budget: { gpuMs: 11, jsMs: 7, drawCalls: 100, tris: 250000 },
  goTo: () => {}, onExit: (r) => { console.info('[surf] exit', r); surf.stop(); location.reload(); },
};
status(`${isWebGPU ? 'WebGPU' : 'WebGL2'} · ${pick.why} · building…`);
const t0 = performance.now();
const surf = createSurf(ctx);
window.__surfApi = surf; window.__renderer = renderer;
if (params.has('nocard')) $('ui').style.display = 'none';
await surf.ready;
status(`${isWebGPU ? 'WebGPU' : 'WebGL2'} · ready in ${((performance.now() - t0) / 1000).toFixed(1)} s`);

const STEP = +(params.get('step') || 0);
const NORENDER = params.has('norender');
const f = { time: 0, dt: 0, frame: null, ref: null, session: null, head: camera };
let last = null, frames = 0, ms = 0, shown = 0;
function loop(t, frame) {
  // ?step=0.05 runs a fixed clock (headless tests, where frames are slow).
  const tt = STEP ? f.time + STEP : t / 1000;
  f.dt = last === null ? 1 / 72 : Math.min(0.1, tt - last);
  last = tt; f.time = tt;
  f.frame = frame || null;
  f.session = renderer.xr.getSession();
  f.ref = frame ? renderer.xr.getReferenceSpace() : null;
  const a = performance.now();
  surf.update(f);
  // ?norender: physics only, for fast headless tuning runs.
  if (!NORENDER) renderer.render(surf.scene, camera);
  ms += performance.now() - a; frames++;
  if (tt - shown > 1) { window.__fps = { fps: frames / (tt - shown), ms: ms / frames, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; frames = 0; ms = 0; shown = tt; }
}
renderer.setAnimationLoop(loop);
surf.start(params.get('level') ? { level: params.get('level') } : {});

// XR: immersive-vr (it is a VR game; Vision Pro has only this), with hands.
const mode = pick.xrModes.includes('immersive-vr') ? 'immersive-vr' : null;
const btn = $('enter');
if (mode) {
  btn.disabled = false; btn.textContent = 'Surf in VR';
  btn.onclick = async () => {
    const session = await navigator.xr.requestSession(mode, {
      requiredFeatures: isWebGPU ? ['local-floor', 'webgpu'] : ['local-floor'],
      optionalFeatures: [...SURF_FEATURES],
    }).catch((e) => { status('Could not start VR: ' + e.message); return null; });
    if (!session) return;
    $('card').hidden = true;
    await renderer.xr.setSession(session);
    surf.recenter();
    session.addEventListener('end', () => { $('card').hidden = false; camera.position.set(0, 0, 0); });
  };
} else {
  btn.textContent = 'Playing on screen (no VR here)';
}

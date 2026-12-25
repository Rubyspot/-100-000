// The race on its own page, for testing (/webgpu/src/jetski/). Inside the
// experience the shell runs the module instead.
//   ?gpu=webgl|webgpu  ?time=day  ?auto=1 (rides by itself)  ?at=12.4 (starts
//   at a control point)  ?scale=0.8  ?ffr=1  ?fps=1  ?music=0  ?splat=0
import * as THREE from 'three/webgpu';
import { pickBackend } from '../backend.js';
import { createJetski } from './index.js';

const params = new URLSearchParams(location.search), $ = (id) => document.getElementById(id), num = (k, d) => (params.has(k) ? +params.get(k) : d);
const { backend, xrModes } = await pickBackend(params), renderer = new THREE.WebGPURenderer({ antialias: params.get('aa') !== '0', forceWebGL: backend === 'webgpu-gl' });
await renderer.init(); renderer.backend.device?.addEventListener('uncapturederror', (e) => console.error('GPU', e.error.message));
renderer.xr.enabled = true; renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight); document.body.prepend(renderer.domElement);
const rig = new THREE.Group(), camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 6000), listener = new THREE.AudioListener(); rig.add(camera); camera.add(listener);
const ctx = { THREE, renderer, isWebGPU: backend === 'webgpu', platform: xrModes.length ? 'quest' : 'flat', scene: new THREE.Scene(), rig, camera, listener, params, options: {}, onExit: () => { const s = renderer.xr.getSession(); if (s) s.end(); else showUi(); } };
const game = createJetski(ctx); window.game = game; window.ctx = ctx;
let last = 0; const clock = new THREE.Vector3();
function showUi() { $('ui').hidden = false; if (game.active) game.stop(); }
addEventListener('resize', () => { if (renderer.xr.isPresenting) return; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
try { await game.ready; } catch (e) { $('msg').textContent = 'Could not load: ' + e.message; throw e; }
$('msg').textContent = `One lap, about two minutes. Follow the gulls, catch the bills, beat Jane. (${backend === 'webgpu' ? 'WebGPU' : 'WebGL 2'})`; $('flat').disabled = false; $('vr').disabled = !xrModes.length;
$('flat').onclick = () => { $('ui').hidden = true; game.start(); };
$('vr').onclick = async () => {
  const mode = xrModes.includes('immersive-vr') ? 'immersive-vr' : 'immersive-ar', s = await navigator.xr.requestSession(mode, { requiredFeatures: [...(backend === 'webgpu' ? ['webgpu'] : [])], optionalFeatures: ['local-floor', 'hand-tracking', 'layers'] });
  renderer.xr.setReferenceSpaceType('local-floor'); renderer.xr.setFramebufferScaleFactor?.(num('scale', 0.8)); s.addEventListener('end', () => showUi()); await renderer.xr.setSession(s); renderer.xr.setFoveation?.(num('ffr', 1)); $('ui').hidden = true; game.start();
};
const f = { time: 0, dt: 0, frame: null, ref: null, session: null, head: clock };
window.tick = (time, frame = null) => { f.dt = last ? Math.min(0.1, (time - last) / 1000) : 1 / 72; last = time; f.time = time / 1000; f.frame = frame; f.session = renderer.xr.getSession?.() || null; f.ref = f.session ? renderer.xr.getReferenceSpace() : null; if (!game.active) return; game.update(f); renderer.render(game.scene, camera); };
if (!params.has('step')) renderer.setAnimationLoop(window.tick); window.ready = true; if (params.has('go')) $('flat').onclick();

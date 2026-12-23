// Surf with Jane on its own page: a start card, Enter VR, and a flat preview
// with keyboard controls. The game itself is game.js.
//
// Test switches (URL): ?autostart (straight into the preview), ?autopilot
// (paddles and rides by itself), ?chase (flat preview from behind the
// board), ?debug (window.surf, simulate(seconds)), ?music=0, ?jane=simple
// (no scans), ?fb=0.9 (headset resolution scale), ?quit=off.
import * as THREE from 'three';
import { createSurf } from './game.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const num = (key, fallback) => { const v = parseFloat(params.get(key)); return Number.isFinite(v) ? v : fallback; };

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('debug') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
renderer.xr.setFramebufferScaleFactor(num('fb', 0.9));
document.body.prepend(renderer.domElement);

const surf = createSurf({
  renderer,
  onExit: () => {
    const session = renderer.xr.getSession();
    if (session) session.end().catch(() => {});
    else showCard();
  },
  options: {
    autopilot: params.has('autopilot'),
    chase: params.has('chase'),
    debug: params.has('debug'),
    music: params.get('music') !== '0',
    splat: params.get('jane') !== 'simple',
    ...(params.has('quit') ? { quit: params.get('quit') === 'off' ? null : num('quit', 95) } : {}),
  },
});

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  surf.resize(innerWidth, innerHeight);
});
renderer.setAnimationLoop((time, frame) => surf.frame(time, frame));

const enterBtn = $('enterXr');
const previewBtn = $('preview');
previewBtn.disabled = true;

function showCard() {
  surf.stop();
  $('ui').hidden = false;
  $('keys').hidden = true;
}

surf.ready.then(() => {
  previewBtn.disabled = false;
  if (navigator.xr) {
    navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
      enterBtn.disabled = !ok;
      statusEl.textContent = ok ? 'Ready. Put on the headset and tap Enter VR.' : 'This browser cannot run VR. Use the preview.';
    }).catch(() => { statusEl.textContent = 'VR check failed. Use the preview.'; });
  } else {
    statusEl.textContent = 'No WebXR here. Use the preview (keyboard controls).';
  }
  if (params.has('debug')) Object.assign(window, { surf, THREE, renderer, simulate: surf.simulate, st: surf.debug.st, player: surf.debug.player });
  if (params.has('autostart')) previewBtn.click();
}).catch((err) => {
  statusEl.textContent = 'Error: ' + (err && err.message ? err.message : err);
  statusEl.style.color = '#ffd23f';
});

enterBtn.addEventListener('click', async () => {
  try {
    const session = await navigator.xr.requestSession('immersive-vr', {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['hand-tracking'],
    });
    session.addEventListener('end', showCard);
    await renderer.xr.setSession(session);
    const ref = renderer.xr.getReferenceSpace();
    if (ref && ref.addEventListener) ref.addEventListener('reset', () => surf.recenter());
    $('ui').hidden = true;
    surf.start();
  } catch (err) {
    statusEl.textContent = 'Could not start VR: ' + err.message;
  }
});

previewBtn.addEventListener('click', () => {
  $('ui').hidden = true;
  $('keys').hidden = false;
  surf.start();
});

addEventListener('keydown', (e) => { if (e.code === 'KeyR' && $('ui').hidden) surf.start(); });

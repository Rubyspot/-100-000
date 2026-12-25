// The opening on its own (demo.html), with a plain beach behind the portal.
//   ?gpu=webgl     three's WebGL2 backend (always used inside a headset here)
//   ?wall=0        as if the room had no free wall: the portal opens in the air
//   ?gate=x,y,z    a window in the world behind, for the gull to come in by
//   ?clock=hand    the page draws only when window.demo.step(seconds) asks (tests)
import * as THREE from 'three/webgpu';
import { Fn, abs, cameraPosition, exp, float, max, mix, normalize, positionWorld, sin, smoothstep, vec3 } from 'three/tsl';
import { createHands } from '../../../hands.js';
import { createOpening, OPENING_FEATURES } from './index.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const modes = {};
for (const mode of ['immersive-ar', 'immersive-vr']) modes[mode] = !!(await navigator.xr?.isSessionSupported(mode).catch(() => false));
const inHeadset = modes['immersive-ar'] || modes['immersive-vr'];
const webgl = params.get('gpu') === 'webgl' || inHeadset || !navigator.gpu;

const canvas = document.createElement('canvas');
if (webgl) canvas.getContext('webgl2', { alpha: true, depth: true, stencil: true, antialias: false, xrCompatible: true });
const renderer = new THREE.WebGPURenderer({ canvas, forceWebGL: webgl, antialias: false, alpha: true, stencil: true });
renderer.stencil = true;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
await renderer.init();
document.body.append(renderer.domElement);

const scene = new THREE.Scene(), rig = new THREE.Group();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 200);
camera.position.set(0, 1.6, 0);
rig.add(camera);
scene.add(rig);
const listener = new THREE.AudioListener();
camera.add(listener);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(1, 3, 2);
scene.add(sun);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

// ---------- a beach behind the portal ----------

const world = new THREE.Group();
world.visible = false;
scene.add(world);
const masked = [];
{
  const sky = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  sky.colorNode = Fn(() => {
    const d = normalize(positionWorld.sub(cameraPosition));
    const up = max(d.y, 0);
    const blue = mix(vec3(0.62, 0.82, 0.93), vec3(0.10, 0.36, 0.78), smoothstep(0, 0.55, up));
    const cloud = smoothstep(0.35, 0.9, sin(d.x.mul(7).add(sin(d.y.mul(21)))).mul(sin(d.y.mul(26).add(d.x.mul(3)))).add(sin(d.x.mul(19)).mul(0.25)));
    const low = exp(abs(d.y).mul(-9));
    const sea = mix(vec3(0.02, 0.30, 0.42), vec3(0.35, 0.72, 0.76), exp(max(d.y.negate(), 0).mul(-9)));
    const air = mix(blue, vec3(1), cloud.mul(0.55).mul(float(1).sub(low))).add(vec3(0.28, 0.16, 0.06).mul(low));
    return mix(sea, air, smoothstep(-0.004, 0.004, d.y));
  })();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16), sky);
  dome.renderOrder = -50;
  const sand = new THREE.MeshBasicNodeMaterial({ fog: false });
  sand.colorNode = Fn(() => {
    const p = positionWorld;
    const ripple = sin(p.z.mul(11).add(sin(p.x.mul(2.3)).mul(1.4))).mul(0.5).add(0.5);
    return mix(vec3(0.74, 0.58, 0.40), vec3(0.86, 0.71, 0.51), ripple.mul(0.6).add(0.2));
  })();
  const beach = new THREE.Mesh(new THREE.PlaneGeometry(30, 14).rotateX(-Math.PI / 2).translate(0, 0, -4), sand);
  beach.renderOrder = -49;
  world.add(dome, beach);
  for (const m of [sky, sand]) Object.assign(m, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc }), masked.push(m);
}
const setMasked = (on) => { for (const m of masked) m.stencilFunc = on ? THREE.EqualStencilFunc : THREE.AlwaysStencilFunc; };

// ---------- the opening ----------

const hands = createHands({ parent: rig });
hands.visible = false;
const log = [];
const note = (name) => (info) => { log.push([name, +(clock.t - clock.started).toFixed(2), info && (info.source || info.how || info.fromHand)]); };
const clock = { t: 0, started: 0, last: 0 };
const opening = createOpening({
  renderer, scene, rig, camera, listener, platform: inHeadset ? 'headset' : 'flat', params,
  options: { wall: params.get('wall') !== '0', gate: params.get('gate')?.split(',').map(Number) },
  onPortal(info) {
    info.entry.updateWorldMatrix(true, false);
    info.entry.getWorldPosition(world.position);
    info.entry.getWorldQuaternion(world.quaternion);
    setMasked(true);
    world.visible = true;
    note('portal')(info);
  },
  onCaught: note('caught'), onTaken: note('taken'),
  onEnter() { setMasked(false); hands.visible = true; note('enter')(); },
  onDone() { note('done')(); },
});

function frame(ms, xrFrame) {
  const t = ms / 1000, dt = Math.min(0.1, Math.max(0, t - clock.last));
  clock.last = clock.t = t;
  const session = renderer.xr.getSession(), ref = renderer.xr.getReferenceSpace();
  opening.update({ time: t, dt, frame: xrFrame || null, ref, session, head: camera });
  if (xrFrame && !opening.passthrough) hands.visible = true;
  hands.update(xrFrame, ref);
  if (window.demo.draw) renderer.render(scene, camera);
}

function begin() {
  rig.position.set(0, 0, 0);
  world.visible = false;
  log.length = 0;
  clock.started = clock.t;
  $('ui').hidden = true;
  opening.start();
}
async function enter() {
  listener.context.resume();
  if (!inHeadset) return begin();
  const mode = modes['immersive-ar'] ? 'immersive-ar' : 'immersive-vr';
  const session = await navigator.xr.requestSession(mode, { requiredFeatures: ['local-floor'], optionalFeatures: OPENING_FEATURES });
  session.addEventListener('end', () => { opening.stop(); world.visible = false; $('ui').hidden = false; });
  await renderer.xr.setSession(session);
  begin();
}

const byHand = params.get('clock') === 'hand';
window.demo = {
  THREE, renderer, scene, camera, rig, opening, world, hands, log, begin, enter, clock, draw: true,
  // For tests: draws one frame `dt` seconds on.
  async step(dt) { frame((clock.last + dt) * 1000, null); },
};
await opening.ready;
$('go').disabled = false;
$('go').textContent = inHeadset ? 'Enter' : 'Play on this screen';
$('go').addEventListener('click', enter);
$('note').textContent = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
if (!byHand) renderer.setAnimationLoop(frame);
window.ready = true;

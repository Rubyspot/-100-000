// The shell: one renderer, rig, camera, listener, input and XR session for
// every part of the experience, and the switch between them
// (contract: project memory webgpu-shell-contract).
//
//   const shell = await createShell({ params, options, modules: { surf: createSurf, video: createVideo } });
//   await shell.goTo('surf', { level: 'mellow' });
//
// A module is `createX(ctx)` returning { ready, scene?, start(payload),
// update(f), stop(), dispose() }. One with its own `scene` is a world of
// its own (the games): going to it stops the other world's updates, moves
// the rig into its scene and resets the rig. One without lives in the
// shell's scene next to the others (opening, room, Jane, video) and keeps
// running until it is stopped.
//
// When a module calls ctx.onExit(result), it is stopped and, if it was a
// world of its own, the shell goes back to where it came from; then
// shell.onExit(id, result) tells the page.
import * as THREE from 'three/webgpu';
import { createShellRenderer } from './renderer.js';
import { setToneMapping } from './direct.js';
import { detectPlatform, startSession, setRefreshRate, EYE_HEIGHT } from './xr.js';
import { createInput } from './input.js';
import { gltfLoader, ktx2Loader } from './loaders.js';

// Quest 3 at 72 Hz (13.9 ms a frame): see the contract.
export const BUDGETS = {
  quest: { hz: 72, gpuMs: 11, jsMs: 7, drawCalls: 100, tris: 250000, splats: 600000, waterMs: 3 },
  pico: { hz: 72, gpuMs: 11, jsMs: 7, drawCalls: 100, tris: 250000, splats: 600000, waterMs: 3 },
  avp: { hz: 90, gpuMs: 9, jsMs: 6, drawCalls: 150, tris: 400000, splats: 900000, waterMs: 3 },
  xr: { hz: 72, gpuMs: 11, jsMs: 7, drawCalls: 100, tris: 250000, splats: 600000, waterMs: 3 },
  flat: { hz: 60, gpuMs: 14, jsMs: 8, drawCalls: 200, tris: 600000, splats: 1500000, waterMs: 4 },
};

export async function createShell({ params = new URLSearchParams(location.search), options = {}, modules = {}, mount = document.body } = {}) {
  const direct = params.get('direct') === '1'; // straight into the headset's layer: direct.js
  const { renderer, pick, isWebGPU, draw } = await createShellRenderer({
    params, fb: +(options.fb ?? 0.8), ffr: +(options.ffr ?? 1), multiview: options.multiview === '1', straight: direct,
  });
  const platform = detectPlatform(pick);
  mount.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.name = 'shell';
  // Flat pages: 70 degrees up and down, but never under 56 across, so a
  // phone held upright still sees the whole portal.
  const flatFov = (aspect) => Math.max(70, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(28)) / aspect)));
  const camera = new THREE.PerspectiveCamera(flatFov(innerWidth / innerHeight), innerWidth / innerHeight, 0.03, 4000);
  const rig = new THREE.Group();
  rig.name = 'rig';
  rig.add(camera);
  scene.add(rig);
  const listener = new THREE.AudioListener();
  camera.add(listener);
  const input = createInput({ renderer, rig });
  const loaders = { gltf: gltfLoader(renderer), ktx2: ktx2Loader(renderer) };

  const ctx = {
    THREE, renderer, isWebGPU, platform, scene, rig, camera, listener, loaders, input,
    assetBase: new URL('../../assets/', import.meta.url).href,
    params, options, budget: BUDGETS[platform] ?? BUDGETS.quest,
    goTo: (id, payload) => goTo(id, payload),
    setFlatView: (position, target) => setFlatView(position, target),
    onExit: null,
  };

  // ---------- modules ----------
  const entries = new Map();
  const shell = {
    ctx, renderer, scene, camera, rig, listener, input, pick, platform, isWebGPU, direct,
    backend: `${isWebGPU ? 'WebGPU' : 'WebGL2'}${direct ? ' direct' : ''}`, // for the pages to show
    onExit: null,        // (id, result) after a module exits
    onFrame: null,       // (f) each frame, before the modules
    get current() { return current; },
    get world() { return world; },
    get session() { return renderer.xr.getSession(); },
    register, load, goTo, run, halt, back, enterXR, setFlatView, frame: null,
    exit: (id, result) => exitFrom(id, result), // as if module id had called ctx.onExit(result)
    module: (id) => entries.get(id)?.inst ?? null,
  };
  let current = null;           // the module whose world is shown (own scene), or null for the shell's scene
  let world = scene;
  const running = new Set();    // started and not stopped
  const history = [];

  // look: { toneMapping, exposure } while this module's world is shown
  // (the games are tuned for ACES; the shell's scene uses none).
  function register(id, factory, look = {}) {
    entries.set(id, { id, factory, look, inst: null, loading: null });
    return shell;
  }
  const baseLook = { toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure };
  function applyLook(id) {
    const look = (id && entries.get(id)?.look) || baseLook;
    renderer.toneMapping = look.toneMapping ?? THREE.NoToneMapping;
    renderer.toneMappingExposure = look.exposure ?? 1;
  }
  for (const [id, factory] of Object.entries(modules)) register(id, factory);

  function load(id) {
    const e = entries.get(id);
    if (!e) return Promise.reject(new Error(`no module "${id}"`));
    e.loading ??= (async () => {
      const own = { ...ctx, onExit: (result) => exitFrom(id, result) };
      e.inst = e.factory(own);
      if (e.inst.scene) setToneMapping(e.inst.scene, e.look.toneMapping); // before it makes its shaders
      await e.inst.ready;
      return e.inst;
    })();
    return e.loading;
  }

  // Each world starts from the same rig and lens (a game may change both).
  const lens = { near: camera.near, far: camera.far, fov: camera.fov };
  function resetRig() {
    rig.position.set(0, renderer.xr.isPresenting && !floorSpace ? EYE_HEIGHT : 0, 0);
    rig.quaternion.identity();
    rig.scale.set(1, 1, 1);
    if (camera.near !== lens.near || camera.far !== lens.far || camera.fov !== lens.fov) {
      Object.assign(camera, lens);
      camera.updateProjectionMatrix();
    }
  }

  // Shows module id's world and starts it (shared modules keep running).
  async function goTo(id, payload = {}) {
    const m = await load(id);
    const target = m.scene ?? scene;
    if (target !== world) {
      if (current && current !== id) halt(current);
      history.push(current);
      if (rig.parent !== target) target.add(rig);
      resetRig();
      world = target;
      current = m.scene ? id : null;
      applyLook(current);
    }
    if (!running.has(id)) { running.add(id); m.start(payload); }
    return m;
  }

  // Starts a module in the shell's scene without changing what is shown.
  async function run(id, payload = {}) {
    const m = await load(id);
    if (m.scene) return goTo(id, payload);
    if (!running.has(id)) { running.add(id); m.start(payload); }
    return m;
  }

  function halt(id) {
    const e = entries.get(id);
    if (!e?.inst || !running.has(id)) return;
    running.delete(id);
    e.inst.stop();
  }

  // Back to the world shown before the current one; its module starts
  // again with { back: true } if it had been stopped.
  function back() {
    const prev = history.pop() ?? null;
    if (current) halt(current);
    const m = prev ? entries.get(prev)?.inst : null;
    const target = m?.scene ?? scene;
    if (rig.parent !== target) target.add(rig);
    resetRig();
    world = target;
    current = m?.scene ? prev : null;
    applyLook(current);
    if (m && !running.has(prev)) { running.add(prev); m.start({ back: true }); }
  }

  function exitFrom(id, result) {
    const wasWorld = current === id;
    halt(id);
    if (wasWorld) back();
    shell.onExit?.(id, result);
  }

  // ---------- flat preview: drag to look, WASD to walk ----------
  const look = { yaw: 0, pitch: 0, keys: new Set(), on: params.get('fly') !== '0' };
  camera.position.set(0, EYE_HEIGHT, 0);
  function setFlatView(position, target) {
    camera.position.copy(position);
    const d = new THREE.Vector3().copy(target).sub(position).normalize();
    look.yaw = Math.atan2(-d.x, -d.z);
    look.pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
    camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
  }
  let drag = null;
  const el = renderer.domElement;
  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', (e) => { if (!look.on) return; drag = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointerup', () => { drag = null; });
  el.addEventListener('pointermove', (e) => {
    if (!drag || renderer.xr.isPresenting) return;
    look.yaw -= (e.clientX - drag[0]) * 0.004;
    look.pitch = THREE.MathUtils.clamp(look.pitch - (e.clientY - drag[1]) * 0.004, -1.5, 1.5);
    drag = [e.clientX, e.clientY];
    camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
  });
  addEventListener('keydown', (e) => { if (!/input|select|textarea/i.test(e.target.tagName)) look.keys.add(e.key.toLowerCase()); });
  addEventListener('keyup', (e) => look.keys.delete(e.key.toLowerCase()));
  const step = new THREE.Vector3();
  function walk(dt) {
    if (!look.on || !look.keys.size || renderer.xr.isPresenting) return;
    step.set((look.keys.has('d') ? 1 : 0) - (look.keys.has('a') ? 1 : 0), (look.keys.has('e') ? 1 : 0) - (look.keys.has('q') ? 1 : 0),
      (look.keys.has('s') ? 1 : 0) - (look.keys.has('w') ? 1 : 0));
    step.applyAxisAngle(THREE.Object3D.DEFAULT_UP, look.yaw).multiplyScalar(dt * (look.keys.has('shift') ? 12 : 2.5));
    camera.position.add(step);
  }
  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    // The shell's lens follows the screen; a game's own lens is left alone.
    const was = lens.fov;
    lens.fov = flatFov(camera.aspect);
    if (camera.fov === was) camera.fov = lens.fov;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  // ---------- XR ----------
  let floorSpace = true;
  async function enterXR({ prefer = 'ar', features = [] } = {}) {
    listener.context.resume();
    // Every registered module's extra optional features.
    const extra = [...features];
    for (const e of entries.values()) for (const f of e.inst?.features ?? []) extra.push(f);
    const s = await startSession({
      renderer, pick, isWebGPU, platform, prefer, features: extra,
      ffr: +(options.ffr ?? 1), hz: +(options.hz ?? ctx.budget.hz),
    });
    floorSpace = s.floor;
    resetRig();
    s.session.addEventListener('end', () => {
      input.detach();
      floorSpace = true;
      resetRig();
      camera.position.set(0, EYE_HEIGHT, 0);
      camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
    });
    return s;
  }
  shell.setRefreshRate = (hz) => setRefreshRate(renderer.xr.getSession(), hz);

  // ---------- frame loop ----------
  // head: in XR an object at the viewer's pose this frame (rig applied), so
  // modules don't read the XR camera a frame late; flat: the camera.
  const head = new THREE.Object3D();
  head.name = 'head';
  head.matrixAutoUpdate = false;
  const f = { time: 0, dt: 0, frame: null, ref: null, session: null, head: camera, input: input.state };
  shell.frame = f;
  let last = null;
  const fps = { frames: 0, since: 0, value: 0, ms: 0, msSum: 0, js: 0, draws: 0, tris: 0 }; // js (ms), draws, tris: the last frame's
  shell.fps = fps;
  const STEP = +(params.get('step') || 0); // fixed clock for headless tests

  function loop(t, frame) {
    // As a session ends three calls this once itself, without a time, before
    // anyone has heard of the end. That frame would put NaN into every clock
    // and draw the headset's scene on the page.
    if (t === undefined) return;
    const a = performance.now();
    const time = STEP ? f.time + STEP : t / 1000;
    f.dt = last === null ? 1 / 72 : Math.min(0.1, Math.max(0, time - last));
    last = time;
    f.time = time;
    f.frame = frame || null;
    f.session = renderer.xr.getSession();
    f.ref = frame ? renderer.xr.getReferenceSpace() : null;
    if (frame && f.ref) {
      const pose = frame.getViewerPose(f.ref);
      if (pose) {
        rig.updateMatrixWorld();
        head.matrix.fromArray(pose.transform.matrix).premultiply(rig.matrixWorld);
        head.matrixWorld.copy(head.matrix);
      }
      f.head = head;
    } else {
      walk(f.dt);
      camera.updateMatrixWorld();
      f.head = camera;
    }
    input.update(f);
    shell.onFrame?.(f);
    for (const id of running) {
      const m = entries.get(id).inst;
      if ((m.scene ?? scene) === world) m.update(f);
    }
    draw(world, camera);
    // three resets its counters at the start of each frame: keep this one's.
    fps.draws = renderer.info.render.drawCalls;
    fps.tris = renderer.info.render.triangles;
    fps.frames++;
    fps.js = performance.now() - a;
    fps.msSum += fps.js;
    if (time - fps.since >= 1) {
      fps.value = fps.frames / (time - fps.since);
      fps.ms = fps.msSum / fps.frames;
      fps.frames = 0; fps.msSum = 0; fps.since = time;
    }
  }
  // ?clock=hand (headless tests on a flat page): no loop of its own;
  // shell.step(n, dt) draws n frames dt seconds apart.
  if (params.get('clock') === 'hand') {
    let tHand = 0;
    shell.step = (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) { tHand += dt; renderer.info.reset(); loop(tHand * 1000, null); } };
  } else renderer.setAnimationLoop(loop);
  return shell;
}

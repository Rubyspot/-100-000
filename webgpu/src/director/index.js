// The rebuilt experience (webgpu/index.html): one page, one renderer and one
// XR session, the parts in order (contract: project memory
// webgpu-shell-contract):
//
//   1. the mixed reality opening: scan, sparking portal, the bill to catch,
//      the gull takes it, the flight through the portal   (src/opening/)
//   2. Jane's room behind the portal, splat Jane in her poses (src/room/), her
//      lines and the video button                          (host.js)
//   3. the 180 video, no money rain                        (src/video/)
//   4. back with Jane: the jetski race or the surf game     (src/jetski/, src/surf/)
//      and back to her after each, with the video too
//
// Test options: ?from=room|video|jetski|surf skips ahead; ?wall=0 (no wall
// for the portal); ?music=0..1; ?hud=1 (frame rates; after a headset session
// a table of them by part: core/frame-log.js); ?gpu=webgpu|webgl and the other
// shell options (src/options.js); ?direct=1 (no copy of the whole picture:
// core/direct.js); the room's splat options (src/room/).
import * as THREE from 'three/webgpu';
import { createShell } from '../core/shell.js';
import { createFrameLog, showRuns } from '../core/frame-log.js';
import { readOptions } from '../options.js';
import { createOpening } from '../opening/index.js';
import { createRoom } from '../room/index.js';
import { createVideo } from '../video/index.js';
import { createJetski } from '../jetski/index.js';
import { createSurf, SURF_FEATURES } from '../surf/index.js';
import { createHost } from './host.js';
import { createHands } from '../../../hands.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const status = (t) => { $('status').textContent = t; };
const ACES = { toneMapping: THREE.ACESFilmicToneMapping, exposure: 0.95 };
const FROM = ['room', 'video', 'jetski', 'surf'].includes(params.get('from')) ? params.get('from') : null;

const shell = await createShell({ params, options: readOptions(params) });
const { renderer, scene, rig, camera, platform } = shell;
const gpu = `${shell.backend} · ${shell.pick.why}`;
$('gpu').textContent = gpu;
$('gpu').hidden = false;

// The gull and the opening's paper are lit; the splats and the video are not.
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(1, 3, 2);
scene.add(sun);

// Drawn hands in the shell's scene (the games bring their own).
const hands = createHands({ parent: rig });
hands.visible = false;

// ---------- the parts ----------
const flow = { phase: 'start', entered: false, placed: false, skipped: false, skipAt: 0, home: new THREE.Vector3(), flatHome: null, game: null };
let opening = null, room = null, host = null;

shell
  .register('opening', (c) => createOpening({
    ...c,
    // gate: the round bamboo window of the room behind the portal, from the
    // opening's entry (the room's frame here): the gull flies in and out by it.
    options: { wall: params.get('wall') !== '0', gate: [-1.84, 1.5, -5] },
    onPortal: ({ entry }) => {
      flow.placed = true;
      room.place(entry);
      room.setMasked(true);
      shell.run('room');
    },
    onEnter: () => {
      room.setMasked(false);
      flow.entered = true;
      music.play('intro');
    },
    onDone: () => arrived(),
  }))
  .register('room', createRoom)
  .register('video', createVideo)
  .register('jetski', createJetski)
  .register('surf', (c) => Object.assign(createSurf(c), { features: SURF_FEATURES }), ACES);

// The games load once the player is in Jane's room: their downloads and GPU
// work would make the opening stutter. On a phone both games at once are a
// lot of memory: there each loads when it's picked.
const PHONE = platform === 'flat' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
const loaded = new Set();
let gamesReady = null;
function loadGames() {
  if (PHONE || gamesReady) return;
  gamesReady = (async () => {
    for (const id of ['jetski', 'surf']) {
      await shell.load(id).then(() => loaded.add(id), (err) => console.warn(`[director] ${id}:`, err));
    }
  })();
}

// The player stands in Jane's room: she greets them.
async function arrived() {
  // Stopped once its own update is over (this runs inside it).
  queueMicrotask(() => shell.halt('opening'));
  // Skipped: the portal was never shown, so the room goes up now.
  if (!flow.placed) { flow.placed = true; room.place(opening.entry); }
  room.setMasked(false);
  await shell.run('room');
  flow.phase = 'room';
  flow.home.copy(rig.position);
  flow.flatHome = renderer.xr.isPresenting ? null : { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
  if (!flow.entered) { flow.entered = true; room.setMasked(false); music.play('intro'); }
  room.arrive();
  host.welcome(new THREE.Vector3().setFromMatrixPosition(shell.frame.head.matrixWorld));
  loadGames();
  if (FROM && FROM !== 'room' && !flow.skipped) {
    flow.skipped = true;
    choose(FROM);
  }
}

// A button pressed in the room.
async function choose(id) {
  host.hide();
  if (id === 'video') {
    music.stop();
    room.hide();
    flow.phase = 'video';
    shell.halt('video');
    const { forward } = room.arrival;
    const facing = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(-forward.x, -forward.z));
    await shell.goTo('video', { head: shell.frame.head, facing });
    return;
  }
  music.stop(true);
  flow.phase = id;
  flow.game = id;
  // Still loading (always so on a phone): Jane says so until it's in.
  if (!loaded.has(id)) host.wait(id);
  await shell.goTo(id, {});
  loaded.add(id);
  host.hide();
}

// Back from the video or a game.
shell.onExit = (id, result) => {
  console.info('[director] back from', id, result);
  if (flow.phase === 'start') return;
  gaze.k = 0;
  if (id === 'video') {
    room.show();
    room.afterVideo();
    flow.phase = 'room';
    music.play('between');
    host.afterVideo();
    return;
  }
  if (id === 'jetski' || id === 'surf') {
    // The shell put the rig back at the scene's origin: stand where the
    // flight left the player again.
    rig.position.copy(flow.home);
    if (flow.flatHome) { camera.position.copy(flow.flatHome.position); camera.quaternion.copy(flow.flatHome.quaternion); }
    room.show();
    flow.phase = 'room';
    music.play('between');
    host.back(id, result);
  }
};

// ---------- music: "Seagulls Love Too" before the video, "On My Own" after ----------
const MUSIC = Math.min(1, Math.max(0, +(params.get('music') ?? 0.55) || 0));
const songs = {
  intro: { el: new Audio(new URL('../../../jetski/audio/seagulls-love-too.mp3', import.meta.url).href), level: 1, target: 0, now: 0 },
  between: { el: new Audio(new URL('../../../jetski/audio/on-my-own.mp3', import.meta.url).href), level: 0.5, target: 0, now: 0 },
};
for (const s of Object.values(songs)) { s.el.loop = true; s.el.preload = 'auto'; s.el.volume = 0; }
const music = {
  unlock() {
    if (!MUSIC) return;
    for (const s of Object.values(songs)) {
      const p = s.el.play();
      if (p) p.then(() => { if (!s.target) s.el.pause(); }).catch(() => {});
    }
  },
  play(name) {
    if (!MUSIC) return;
    for (const [k, s] of Object.entries(songs)) s.target = k === name ? MUSIC * s.level : 0;
    const s = songs[name];
    if (s.el.paused) s.el.play().catch((err) => console.warn('Music did not start:', err.message || err));
  },
  stop(now = false) {
    for (const s of Object.values(songs)) {
      s.target = 0;
      if (now) { s.now = 0; s.el.volume = 0; s.el.pause(); }
    }
  },
  update(dt) {
    for (const s of Object.values(songs)) {
      const want = s.target * (host?.talking ? 0.45 : 1);
      s.now += (want - s.now) * Math.min(1, dt * (want < s.now ? 6 : 2));
      s.el.volume = Math.min(1, Math.max(0, s.now));
      if (!s.target && s.now < 0.005 && !s.el.paused) s.el.pause();
    }
  },
};

// ---------- the flat page's view ----------
// Jane stands 50 degrees to the right of where the flight ends, and nobody
// turns a head here: the view turns to her by itself, until it is dragged.
const gaze = { k: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), eye: new THREE.Vector3() }; // k: 0..1 turning, 2 done
const TURN_SEC = 3.4;
renderer.domElement.addEventListener('pointerdown', () => { if (flow.entered) gaze.k = 2; });
function turnToJane(dt) {
  if (!gaze.k) camera.getWorldDirection(gaze.from);
  gaze.k = Math.min(1, gaze.k + dt / TURN_SEC);
  const ease = gaze.k * gaze.k * (3 - 2 * gaze.k);
  gaze.to.copy(room.janePosition()).setY(1.5).sub(camera.getWorldPosition(gaze.eye)).normalize();
  gaze.to.lerpVectors(gaze.from, gaze.to, ease).add(camera.position); // the rig only slides
  shell.setFlatView(camera.position, gaze.to);
  if (gaze.k === 1 && flow.phase === 'room') gaze.k = 2;
}

// ---------- frame rates (?hud=1) ----------
const showLog = () => showRuns($('runs'), shell);
const frameLog = params.has('hud') ? createFrameLog(shell.backend, showLog) : null;
if (frameLog) showLog(); // the runs before
const OPENING_PARTS = {
  wait: 'Room scan', scan: 'Room scan', gather: 'Room scan', open: 'Portal opens', fall: 'The bill falls',
  held: 'The seagull takes it', taken: 'The seagull takes it', flight: 'Through the portal',
};
function partOn() {
  const { phase } = flow;
  if (phase === 'opening') return OPENING_PARTS[opening.phase];
  if (phase === 'room') return "Jane's room";
  if (phase === 'video') return '180 video';
  if (phase === 'jetski' || phase === 'surf') return shell.current !== phase ? 'A game loads' : phase === 'surf' ? 'Surf' : 'Jetski';
  return null;
}

// ---------- each frame ----------
shell.onFrame = (f) => {
  frameLog?.frame(partOn(), f, shell.fps.js);
  music.update(f.dt);
  if (flow.skipAt && f.time > flow.skipAt) { flow.skipAt = 0; opening.skip(); }
  const inShell = shell.current === null;
  const xr = renderer.xr.isPresenting;
  hands.visible = xr && inShell && flow.phase !== 'start' && flow.phase !== 'video'
    && (flow.entered || (opening && !opening.passthrough));
  if (hands.visible) hands.update(f.frame, f.ref);
  if (!xr && inShell && gaze.k < 2 && flow.entered && (flow.phase === 'opening' || flow.phase === 'room')) turnToJane(f.dt);
  if (inShell && host) host.update(f);
  if (params.has('hud') && f.time % 1 < f.dt) {
    $('hud').hidden = !$('ui').hidden; // not over the start page's table
    $('hud').textContent = `${shell.fps.value.toFixed(0)} fps · ${shell.fps.ms.toFixed(1)} ms js · ${shell.fps.draws} draws · ${(shell.fps.tris / 1000).toFixed(0)}k tris · ${flow.phase}`;
  }
};

// ---------- start ----------
function resetFlow() {
  if (shell.current) shell.back();
  for (const id of ['opening', 'video', 'room']) shell.halt(id);
  host?.reset();
  music.stop(true);
  hands.visible = false;
  flow.phase = 'start';
  flow.entered = false;
  flow.skipped = false;
  flow.placed = false;
  flow.skipAt = 0;
  gaze.k = 0;
  rig.position.x = rig.position.z = 0;
  $('ui').hidden = false;
  $('restart').hidden = true;
}

async function begin() {
  resetFlow();
  $('ui').hidden = true;
  $('restart').hidden = renderer.xr.isPresenting;
  flow.phase = 'opening';
  await shell.run('opening');
  // ?from=: past the opening once it has seen the head for a moment.
  if (FROM) flow.skipAt = shell.frame.time + 0.4;
}

status('Loading…');
const loadNote = setInterval(() => {
  if (room?.progress < 1) status(`Loading the world ${Math.round((room.progress || 0) * 100)}%`);
}, 500);
try {
  [opening, room] = await Promise.all([shell.load('opening'), shell.load('room')]);
} finally {
  clearInterval(loadNote);
}
host = createHost({ ctx: shell.ctx, room, onChoose: choose, onQuit: () => renderer.xr.getSession()?.end().catch(() => {}) });
room.onLastPose = () => host.offerVideo();
// The rest of the scene, before the session: Jane's caption, the buttons, the
// drawn hands. What the parts have made already is found again at once.
await hands.ready;
await renderer.compileAsync(scene, camera).catch((err) => console.warn('[director] shaders will be made as they are drawn:', err));
// The games' environment maps: three's PMREM generator makes one the first
// time a game's scene is drawn (while Jane talks). Small ones now make its
// shaders, and the generator is kept so that they stay made. A sky baked
// into a half-float render target (the surf's) takes another shader than a
// picture. So does making the mip maps of a plain 8-bit data texture (the
// surf's seabed colours): one tiny one is uploaded now. Each kind of sky
// needs its own generator, as a generator builds its shader for the first
// texture it is given and only swaps the texture after that.
try {
  const sky = new THREE.DataTexture(new Uint8Array(64 * 32 * 4).fill(128), 64, 32);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  sky.needsUpdate = true;
  const baked = new THREE.RenderTarget(64, 32, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  baked.texture.mapping = THREE.EquirectangularReflectionMapping;
  const mips = new THREE.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4);
  mips.generateMipmaps = true;
  mips.minFilter = THREE.LinearMipmapLinearFilter;
  mips.needsUpdate = true;
  renderer.initTexture(mips);
  const gens = [new THREE.PMREMGenerator(renderer), new THREE.PMREMGenerator(renderer)];
  window.__pmremWarm = { gens, maps: [gens[0].fromEquirectangular(sky), gens[1].fromEquirectangular(baked.texture)], keep: [baked, mips] };
} catch (err) { console.warn('[director] environment shaders will be made later:', err.message || err); }
// The video loads behind the start card.
shell.load('video').then((v) => v.preload()).catch((err) => console.warn('[director] video:', err));
window.__director = { shell, flow, get opening() { return opening; }, get room() { return room; }, get host() { return host; }, get gamesReady() { return gamesReady; }, choose, begin };

status('');
const xrModes = shell.pick.xrModes || [];
if (xrModes.length) {
  $('enterXr').disabled = false;
  $('enterXr').textContent = xrModes.includes('immersive-ar') ? 'Enter' : 'Enter VR';
  $('enterXr').onclick = async () => {
    music.unlock();
    shell.module('video')?.unlock();
    try {
      const s = await shell.enterXR({ prefer: 'ar' });
      s.session.addEventListener('end', () => resetFlow());
      await begin();
    } catch (err) {
      status(`Could not start: ${err.message || err}`);
    }
  };
} else {
  $('enterXr').textContent = 'No headset here';
}
$('flat').disabled = false;
$('flat').onclick = () => { music.unlock(); shell.module('video')?.unlock(); begin(); };
$('restart').onclick = () => resetFlow();
if (params.has('autostart')) begin();

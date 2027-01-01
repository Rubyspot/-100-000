// Surf with Jane, rebuilt for the WebGPU experience.
//
// You lie on the Crispy J board in the lineup off the island, in clear
// turquoise water over the reef. A wave stands up behind you: paddle with
// your hands (or controllers) in front of you, pulling back like real
// strokes, so you are moving when its face lifts you. When it has you, push
// up to stand. Then ride the face for as long as you can: hands up and down
// roll the board onto its rail, hands forward and back turn it. Lean into
// your turns or you fall. Stay clear of the white water, the lip and the
// coral heads just under the surface. If you fall, you go under, among the
// fish, the sea grass and a curious dolphin, then come up for the next one.
// No money here: the goal is the longest ride. Three wave levels.
//
//   const surf = createSurf(ctx);   // ctx from the shell (webgpu-shell-contract)
//   await surf.ready;
//   surf.start({ level: 'classic' });
//   surf.update(f);                 // each frame
//   surf.stop(); surf.dispose();
import * as THREE from 'three/webgpu';
import { createSky, SUN_DIR, SUN_COLOR, HAZE } from './sky.js';
import { createSea, LEVELS, BREAK_Z } from './sea.js';
import { createWorld } from './world.js';
import { bakeSeabed } from './terrain.js';
import { makeBoard } from './board.js';
import { createInput } from './input.js';
import { createHud, createButtons, fmtTime } from './hud.js';
import { createAudio } from './audio.js';
import { createParticles } from './effects.js';
import { createCoach } from './coach.js';
import { forSession } from '../core/renderer.js';

export { LEVELS };
export const SURF_FEATURES = ['hand-tracking'];

const PEAK_X = 0;
// Right of the peak, so there is time to stand before the break peels to you.
const LINEUP = { x: 20, z: BREAK_Z - 2.5 };
const G = 9.81;
const EYE_PRONE = 0.36, EYE_STAND = 1.5, EYE_UNDER = -1.5;
const clamp = THREE.MathUtils.clamp;
const ease = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const BEST_KEY = 'crispy-surf-best';
const LESSON_KEY = 'crispy-surf-lesson';

// Per level: how long you have to stand once the wave has you, how much the
// board wobbles, how much a hard turn needs you to lean into it, and how fast
// you must be paddling (a share of the wave's speed) when its face lifts you.
const FEEL = {
  mellow: { window: 3.2, wobble: 0.55, lean: 0.35, need: 0.32 },
  classic: { window: 2.2, wobble: 1.0, lean: 0.5, need: 0.42 },
  big: { window: 1.6, wobble: 1.25, lean: 0.6, need: 0.46 },
};

export function createSurf(ctx) {
  const { renderer, rig, camera } = ctx;
  const O = ctx.options || {};
  const params = ctx.params || new URLSearchParams(location.search);
  const debug = params.has('debug');
  // ?cam=x,y,z,yaw,pitch: a fixed camera for screenshots.
  const debugCam = params.get('cam') ? params.get('cam').split(',').map(Number) : null;

  const scene = new THREE.Scene();
  const sky = createSky(renderer);
  if (debug) window.__sky = sky;
  scene.add(sky.dome);
  scene.environment = sky.texture;
  scene.environmentIntensity = 0.6;
  const underFog = new THREE.FogExp2(0x0a5a70, 0.075);
  const sunLight = new THREE.DirectionalLight(SUN_COLOR, 2.2);
  sunLight.position.copy(SUN_DIR).multiplyScalar(100);
  scene.add(sunLight, new THREE.HemisphereLight(0xbfe6ff, 0xe8d6b0, 0.7));

  let levelId = (O.level && LEVELS[O.level]) ? O.level : (params.get('level') in LEVELS ? params.get('level') : 'mellow');
  // The ocean is the shared water (?water=own: the stand-in sea), with the reef in its seabed maps.
  const shared = params.get('water') !== 'own';
  const seabed = shared ? bakeSeabed() : null;   // filled in ready, in slices
  const sea = createSea({ sky, level: LEVELS[levelId], renderer, shared, seabed });
  scene.add(sea.group);
  if (debug) window.__sea = sea;
  const world = createWorld({ uUnder: sea.uUnder });
  scene.add(world.group);

  const board = makeBoard();
  scene.add(board.root);

  const spray = createParticles({ count: 260, size: 0.05, gravity: -9.8, drag: 0.8, life: 1.1 });
  const bubbles = createParticles({ count: 160, size: 0.03, gravity: 2.5, drag: 1.5, life: 4, under: true });
  scene.add(spray.mesh, bubbles.mesh);

  // A sphere round the eyes for fades (plum) and the dim of going under.
  const fade = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8), new THREE.MeshBasicMaterial({ color: 0x2a1030, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
  fade.renderOrder = 200; fade.frustumCulled = false; fade.visible = false;

  const input = createInput();
  const audio = createAudio(ctx.listener);
  let hud = null;

  // Level buttons, placed in front of you in the lineup.
  const menu = createButtons([
    { id: 'mellow', title: 'Mellow', sub: 'Small and slow. Learn to stand up.', color: '#7ef0c8', pos: [-0.27, 0, 0] },
    { id: 'classic', title: 'Classic', sub: 'Head high and peeling.', color: '#ffd23f', pos: [0, 0, 0] },
    { id: 'big', title: 'Big', sub: 'Overhead, hollow, fast.', color: '#ff4fa3', pos: [0.27, 0, 0] },
    { id: 'lesson', title: 'Lesson', color: '#7ef0c8', pos: [-0.09, -0.2, 0.02], width: 0.14 },
    { id: 'exit', title: 'Exit', color: '#4fd6ff', pos: [0.09, -0.2, 0.02], width: 0.14 },
  ]);
  // Drawn over the board's nose, which they float just above.
  // They write depth, and the hands draw after them (renderOrder 70), so a finger in front of a card stays visible.
  for (const b of menu.list) { b.mesh.material.depthTest = false; b.mesh.material.depthWrite = true; b.mesh.renderOrder = 60; }
  const menuBtn = createButtons([{ id: 'menu', title: 'Levels', color: '#4fd6ff', pos: [0, 0, 0], width: 0.12 }]);
  const skipBtn = createButtons([{ id: 'skip', title: 'Skip', color: '#ffd23f', pos: [0, 0, 0], width: 0.12 }]);

  // Jane: her floating head beside you, her voice, and the lesson's ghost arms.
  const coach = createCoach({ renderer, listener: ctx.listener, params });
  scene.add(coach.group);
  let lessonDone = false;
  try { lessonDone = localStorage.getItem(LESSON_KEY) === '1'; } catch { /* private mode */ }
  if (params.has('lesson')) lessonDone = false;
  const lesson = { step: 0, t0: 0, said: false, strokes: 0, pushed: false, doneAt: 0, level: null };

  // Hands and controllers to see (and to poke the buttons with).
  const handViews = [];
  const tipObjs = [];
  function makeHandViews() {
    if (handViews.length || !renderer.xr) return;
    const skin = new THREE.MeshStandardMaterial({ color: 0xffd6c4, roughness: 0.6 });
    const ctrlMat = new THREE.MeshStandardMaterial({ color: 0xff4fa3, roughness: 0.4 });
    for (let i = 0; i < 2; i++) {
      const hand = renderer.xr.getHand(i);
      // One instanced draw per hand: a small sphere at each joint.
      const joints = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), skin, 25);
      joints.frustumCulled = false;
      joints.count = 0;
      joints.renderOrder = 70;
      hand.add(joints);
      const grip = renderer.xr.getControllerGrip(i);
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.08, 4, 10), ctrlMat);
      body.rotation.x = Math.PI / 2 - 0.5;
      body.renderOrder = 70;
      grip.add(body);
      const tip = new THREE.Object3D(); tip.position.set(0, -0.01, -0.06); grip.add(tip);
      handViews.push({ hand, joints, grip, tip });
    }
  }
  const JOINTS = ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip', 'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip', 'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip', 'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip', 'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip'];
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
  const tipPool = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  function updateHandViews() {
    tipObjs.length = 0;
    let n = 0;
    for (const hv of handViews) {
      const joints = hv.hand.joints;
      let c = 0;
      if (hv.hand.visible && joints) {
        for (const name of JOINTS) {
          const j = joints[name];
          if (!j || !j.visible) continue;
          // Joint positions are in the hand group's space, which sits at the rig origin.
          const r = (j.jointRadius || 0.008) * (name.endsWith('tip') ? 1.0 : 1.15);
          hv.joints.setMatrixAt(c++, _m.compose(j.position, j.quaternion, _s.set(r, r, r)));
          if (name === 'index-finger-tip' && n < 4) { j.getWorldPosition(tipPool[n]); tipObjs.push(tipPool[n++]); }
        }
      }
      hv.joints.count = c;
      if (c) hv.joints.instanceMatrix.needsUpdate = true;
      hv.grip.children[0].visible = !c;
      if (hv.grip.visible && !c && n < 4) { hv.tip.getWorldPosition(tipPool[n]); tipObjs.push(tipPool[n++]); }
    }
    return tipObjs;
  }

  // ---------- state ----------
  const player = { x: LINEUP.x, z: LINEUP.z, y: 0, v: 0, phi: Math.PI / 2, phiP: Math.PI / 2, wave: null, X: 0, wobble: 0, tilt: 0, carve: 0, omega: 0, minPhi: 0, prevHigh: false, thrust: 0 };
  const st = { state: 'menu', since: 0, nextWaveAt: Infinity, catchK: 0, eye: EYE_PRONE, eyeTarget: EYE_PRONE, rideT: 0, barrel: 0, waveSaid: null, standK: 0, under: false, result: null };
  let best = {};
  try { best = JSON.parse(localStorage.getItem(BEST_KEY) || '{}') || {}; } catch { best = {}; }
  let running = false, now = 0, nStrokes = 0, nPush = 0;
  let fadeV = 0, fadeGoal = 0, fadeSpeed = 2, fadeDone = null;
  const fadeTo = (v, sec, done = null) => { fadeGoal = v; fadeSpeed = 1 / Math.max(0.05, sec); fadeDone = done; };

  // Where the player's body is in the room (XR): the head's spot, eased slowly,
  // so quick head moves look natural and slow drifts are taken back under the board.
  const body = { x: 0, z: 0, yProne: 1.0, yStand: 1.3, set: false };
  // Flat screen: mouse look.
  const look = { yaw: +(params.get('lookyaw') || 0), pitch: +(params.get('pitch') || -0.15), drag: false, lx: 0, ly: 0 };
  const onPD = (e) => { look.drag = true; look.lx = e.clientX; look.ly = e.clientY; pointer(e); };
  const onPM = (e) => { if (!look.drag) return; look.yaw -= (e.clientX - look.lx) * 0.004; look.pitch = clamp(look.pitch - (e.clientY - look.ly) * 0.004, -1.2, 1.0); look.lx = e.clientX; look.ly = e.clientY; };
  const onPU = () => { look.drag = false; };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let clicked = null;
  function pointer(e) {
    if (renderer.xr && renderer.xr.isPresenting) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    clicked = (menu.group.visible && menu.pick(ray)) || (menuBtn.group.visible && menuBtn.pick(ray)) || (skipBtn.group.visible && skipBtn.pick(ray)) || null;
  }
  const onKey = (e) => {
    if (!running) return;
    if (e.code === 'Digit1') clicked = 'mellow'; else if (e.code === 'Digit2') clicked = 'classic'; else if (e.code === 'Digit3') clicked = 'big';
    else if (e.code === 'Escape' || e.code === 'KeyM') clicked = st.state === 'menu' ? 'exit' : 'menu';
    else if (e.code === 'KeyR') input.recenter();
    else if (e.code === 'KeyL') clicked = 'lesson';
    else if (e.code === 'Enter' && st.state === 'lesson') clicked = 'skip';
  };

  function saveBest() { try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch { /* private mode */ } }

  function setLevel(id) {
    levelId = id;
    sea.setLevel(LEVELS[id]);
    for (const w of sea.waves) if (w.active) { w.active = false; w.mesh.visible = false; w.u.z.value = -1e5; }
  }

  function toMenu() {
    st.state = 'menu'; st.since = now;
    menu.group.visible = true; menuBtn.group.visible = false; skipBtn.group.visible = false;
    coach.arms.hide();
    placeAtLineup();
    hud.message('SURF WITH JANE', 'Pick your waves', { color: hud.COLORS.YELLOW });
    hud.meter(null);
  }

  function placeAtLineup() {
    Object.assign(player, { x: LINEUP.x, z: LINEUP.z, v: 0, phi: Math.PI / 2, phiP: Math.PI / 2, wave: null, X: 0, wobble: 0, tilt: 0, carve: 0, omega: 0, thrust: 0 });
    st.eyeTarget = EYE_PRONE; st.standK = 0; st.rideT = 0; st.stood = false; st.barrel = 0; st.catchK = 0; st.waveSaid = null;
    world.dolphins.visitor = null;
    input.markLying();
    body.set = false;
  }

  function toLineup(first = false) {
    placeAtLineup();
    st.state = 'lineup'; st.since = now;
    menu.group.visible = false; menuBtn.group.visible = true; skipBtn.group.visible = false;
    coach.arms.hide();
    st.nextWaveAt = now + (first ? +(params.get('first') || 4) : 2.5);
    hud.message(first ? LEVELS[levelId].name.toUpperCase() : '', first ? 'Lie on your board. A wave is coming from behind' : '', { hold: 4, now, color: hud.COLORS.MINT });
  }

  // ---------- the lesson ----------
  // Jane teaches before your first wave: her ghost arms show each move and
  // you try it. Once per device (Lesson on the menu plays it again).
  function toLesson(level) {
    placeAtLineup();
    st.state = 'lesson'; st.since = now;
    menu.group.visible = false; menuBtn.group.visible = false; skipBtn.group.visible = true;
    Object.assign(lesson, { step: 0, t0: now, said: false, strokes: 0, pushed: false, doneAt: 0, level });
    hud.message('', '');
    hud.meter(null);
    for (const w of sea.waves) if (w.active) { w.active = false; w.mesh.visible = false; w.u.z.value = -1e5; }
    st.nextWaveAt = Infinity;
  }
  function endLesson() {
    lessonDone = true;
    try { localStorage.setItem(LESSON_KEY, '1'); } catch { /* private mode */ }
    coach.arms.hide();
    toLineup(true);
    st.nextWaveAt = now + 2;
  }
  // Each step: what Jane says, what the arms show, and when it moves on.
  const LESSON = [
    { line: 'hello', arms: 'rest', next: (t, end) => t > end + 0.3 },
    { line: 'lessonPaddle', arms: 'paddle', next: (t, end) => t > Math.max(4.5, end + 1.6) },
    { line: 'lessonPaddleGo', arms: 'paddle', next: (t) => lesson.strokes >= 3 || t > 12, done: 'lessonNice' },
    { line: 'lessonStand', arms: 'stand', next: (t, end) => t > Math.max(4, end + 1.2) },
    { line: 'lessonStandGo', arms: 'stand', next: (t) => lesson.pushed || t > 9, done: 'lessonUp' },
    { line: 'lessonBalance', arms: 'balance', next: (t, end) => t > Math.max(5, end + 2.4) },
    { line: 'lessonTurn', arms: 'turn', next: (t, end) => t > Math.max(5, end + 2.4) },
    { line: 'lessonReady', arms: null, next: (t, end) => t > end + 0.2 },
  ];
  function lessonStep(inp) {
    const step = LESSON[lesson.step];
    if (!step) { endLesson(); return; }
    if (!lesson.said) {
      lesson.said = true; lesson.t0 = now; lesson.strokes = 0; lesson.pushed = false; lesson.doneAt = 0;
      coach.say(step.line, now, { force: true });
      if (step.arms) coach.arms.show(step.arms, now); else coach.arms.hide();
    }
    lesson.strokes += inp.strokes.length;
    if (inp.pushUp) lesson.pushed = true;
    for (const s of inp.strokes) { audio.resume(); audio.splash(s.power * 0.7); strokeSplash(s.side, s.power * 0.7); }
    const t = now - lesson.t0, end = coach.lineEnds() - lesson.t0;
    if (lesson.doneAt) { if (now > lesson.doneAt) { lesson.step++; lesson.said = false; } return; }
    if (step.next(t, end)) {
      if (step.done && (lesson.strokes >= 3 || lesson.pushed)) { coach.say(step.done, now, { force: true }); lesson.doneAt = now + 1.4; if (step.done === 'lessonUp') audio.popUp(); }
      else { lesson.step++; lesson.said = false; }
    }
  }

  // The wave meant for you: the nearest one still coming.
  function incoming() {
    let w0 = null;
    for (const w of sea.waves) if (w.active && w.z < player.z + 0.5 && (!w0 || w.z > w0.z)) w0 = w;
    return w0;
  }

  const waterPush = (s) => LEVELS[levelId].c * 0.86 * clamp(s.hFrac, 0, 1.1);

  // ---------- on the wave ----------
  // x along the crest, X ahead of the crest; phi 0 runs along the wave (+x),
  // pi/2 straight to the beach.
  function ride(dt, roll, turn, crouch, prone) {
    const w = player.wave, lv = LEVELS[levelId], feel = FEEL[levelId];
    const s = sea.surfaceOn(w, player.x, player.X);
    const slope = s.slope, down = -slope;
    if (!prone) {
      // The board's wobble: more high on the face and at speed; crouching steadies it.
      const wob = (0.3 + 0.45 * clamp((s.hFrac - 0.8) * 3, 0, 1) + 0.22 * clamp(player.v / 12, 0, 1)) * feel.wobble;
      player.wobble += -player.wobble * 1.8 * dt + (Math.random() * 2 - 1) * wob * (1 - 0.45 * crouch) * Math.sqrt(dt) * 1.1;
      const sf = clamp(player.v / 6, 0.35, 1.15);
      // Turning: mostly from the yaw of your hands, some from the rail.
      player.omega = (turn * 1.5 + roll * 0.6) * sf;
      player.phi = clamp(player.phi + player.omega * dt, -1.25, 1.6);
      // A turn wants you leaning into it; the rest of your roll tips you.
      const need = Math.atan(player.v * player.omega / G) / 0.45 * feel.lean;
      player.tilt = roll - need + player.wobble;
      player.carve = Math.abs(player.omega) * 0.25;
    } else {
      player.wobble = 0; player.tilt = 0; player.carve = 0; player.omega = 0;
    }
    const sinP = Math.sin(player.phi), cosP = Math.cos(player.phi);
    const a = G * (down / Math.sqrt(1 + slope * slope)) * sinP * (prone ? 0.6 : 0.92) + crouch * 0.55 - (0.019 + (1 - crouch) * 0.005) * player.v * player.v - 0.15 - player.carve * 0.35;
    player.v = clamp(player.v + a * dt, 0, 15.5);
    player.X += (player.v * sinP + waterPush(s) - lv.c) * dt;
    player.x += player.v * cosP * dt;
    player.z = w.z + player.X;
    return s;
  }

  function hitReef() {
    const sy = sea.heightAt(player.x, player.z);
    for (const r of world.reefs) {
      const dx = player.x - r.x, dz = player.z - r.z;
      if (dx * dx + dz * dz < r.r * r.r * 0.7 && r.top > sy - 0.32) return true;
    }
    return false;
  }

  function endRide(ok, reason) {
    const t = st.rideT;
    const prev = best[levelId] || 0;
    // Only a ride you stood up for counts.
    const isBest = st.stood && t > prev + 0.05;
    if (isBest) { best[levelId] = +t.toFixed(1); saveBest(); }
    st.result = { level: levelId, time: +t.toFixed(2), best: best[levelId] || 0, isBest, ok, reason: reason || '' };
    if (ok) {
      hud.message(isBest ? 'NEW BEST!' : 'WHAT A RIDE!', `${fmtTime(t)} on the wave`, { color: hud.COLORS.MINT, hold: 3.2, now });
      if (isBest) audio.best(); else audio.caught();
      coach.say(isBest ? 'best' : 'ok', now, { force: true });
      st.state = 'kick'; st.since = now;
    } else {
      hud.message(isBest ? 'NEW BEST!' : 'WIPEOUT!', `${reason} · ${fmtTime(t)}`, { color: isBest ? hud.COLORS.MINT : hud.COLORS.PINK, hold: 3.5, now });
      audio.wipeout(); if (isBest) audio.best();
      spray.burst(player.x, player.y + 0.3, player.z, 60, 4, 0, 1, 0, 1.0, 1.6);
      toUnder();
    }
  }

  function toUnder() {
    st.state = 'wipe'; st.since = now;
    st.eyeTarget = EYE_UNDER;
    world.fish.center.value.set(player.x, -1.7, player.z - 2);
    world.dolphins.visitor = { x: player.x, y: -1.6, z: player.z, t0: now + 1.2 };
    setTimeout(() => audio.dolphin(0.12), 2600);
  }

  // ---------- frame ----------
  const camW = new THREE.Vector3(), headW = new THREE.Vector3(), nrm = new THREE.Vector3(), fwd = new THREE.Vector3(), rgt = new THREE.Vector3(), basis = new THREE.Matrix4(), rollQ = new THREE.Quaternion(), axisZ = new THREE.Vector3(0, 0, 1);
  const near = { x: 0, z: 0 };
  const surfaceAt = (x, z) => sea.heightAt(x, z);

  function step(f) {
    const dt = Math.min(0.05, f.dt);
    now = f.time;
    sea.setTime(now);
    const xr = !!(f.frame && f.ref);
    const inp = input.update(f.frame, f.ref, dt);
    nStrokes += inp.strokes.length; if (inp.pushUp) nPush++;
    if (debug) window.__surf = { nStrokes, nPush, rigY: +rig.position.y.toFixed(2), result: st.result && st.result.reason, eye: +st.eye.toFixed(2), state: st.state, v: +player.v.toFixed(2), X: +player.X.toFixed(2), x: +player.x.toFixed(1), tilt: +player.tilt.toFixed(2), roll: +inp.roll.toFixed(2), turn: +inp.turn.toFixed(2), catchK: +st.catchK.toFixed(2), rideT: +st.rideT.toFixed(1), src: inp.source, strokes: inp.strokes.length, level: levelId, lesson: lesson.step, cap: coach.caption };
    if (autopilot) autopilot(inp);

    // Buttons: pokes in XR, clicks and keys on a screen.
    const tips = xr ? updateHandViews() : tipObjs;
    let pressed = clicked; clicked = null;
    if (menu.group.visible) pressed = menu.update(tips, dt) || pressed;
    if (menuBtn.group.visible) pressed = menuBtn.update(tips, dt) || pressed;
    if (skipBtn.group.visible) pressed = skipBtn.update(tips, dt) || pressed;
    if (pressed) {
      audio.resume(); audio.click();
      if (pressed === 'exit') { exit(); return; }
      if (pressed === 'menu') { if (st.state !== 'menu') fadeTo(1, 0.3, () => { toMenu(); fadeTo(0, 0.5); }); }
      else if (pressed === 'skip') { if (st.state === 'lesson') { coach.say('lessonReady', now, { force: true }); endLesson(); } }
      else if (pressed === 'lesson') { fadeTo(1, 0.3, () => { toLesson(levelId); fadeTo(0, 0.6); }); }
      else if (LEVELS[pressed]) { fadeTo(1, 0.3, () => { setLevel(pressed); if (lessonDone || autopilot) toLineup(true); else toLesson(pressed); fadeTo(0, 0.6); }); }
    }

    // Waves: one at a time, on a rhythm.
    if ((st.state === 'lineup' || st.state === 'menu') && now >= st.nextWaveAt && !sea.waves.some((w) => w.active && w.z < player.z - 3)) {
      sea.spawn(now, { xPeak: PEAK_X, lead: +(params.get('lead') || 70) });
      st.nextWaveAt = Infinity;
    }
    if (st.state === 'menu' && st.nextWaveAt === Infinity && !sea.waves.some((w) => w.active)) st.nextWaveAt = now + 3;

    const w = incoming();
    const lv = LEVELS[levelId];
    switch (st.state) {
      case 'lesson': {
        lessonStep(inp);
        player.v *= Math.exp(-dt * 1.5);
        player.z += (LINEUP.z - player.z) * Math.min(1, dt * 0.25); player.x += (LINEUP.x - player.x) * Math.min(1, dt * 0.25);
        break;
      }
      case 'menu':
      case 'lineup':
      case 'paddle': {
        // Prone: strokes push the board; a stronger stroke on one side turns it.
        for (const s of inp.strokes) {
          player.thrust += s.power * 1.5;
          player.phiP = clamp(player.phiP - s.side * s.power * 0.07, Math.PI / 2 - 0.6, Math.PI / 2 + 0.6);
          audio.resume(); audio.splash(s.power);
          strokeSplash(s.side, s.power);
        }
        const apply = player.thrust * Math.min(1, dt * 5);
        player.thrust -= apply;
        player.v = Math.max(0, player.v + apply - player.v * 0.9 * dt);
        player.phiP += (Math.PI / 2 - player.phiP) * Math.min(1, dt * 0.15);
        player.phi = player.phiP;
        let push = 0, X = 99, s = null;
        if (w) {
          X = player.z - w.z;
          if (X > -34 && X < 34) {
            s = sea.surfaceOn(w, player.x, X);
            if (s.slope < 0 && X > 0) player.v += G * -s.slope * 0.12 * dt;
            push = waterPush(s) * 0.65;
          }
        }
        player.z += (player.v * Math.sin(player.phi) + push) * dt;
        player.x += player.v * Math.cos(player.phi) * dt;
        // Drift back to the lineup while nothing is coming.
        if (!w || X > 40) { player.z += (LINEUP.z - player.z) * Math.min(1, dt * 0.25); player.x += (LINEUP.x - player.x) * Math.min(1, dt * 0.25); }
        if (st.state === 'menu') break;
        if (w && w !== st.waveSaid && X < 30 && X > 0) { st.waveSaid = w; hud.message('WAVE!', 'Look back. Get ready to paddle', { now, hold: 2.5 }); audio.caught(); coach.say('wave', now); }
        if (w && X < 16 && X > 0.3) {
          if (st.state !== 'paddle') { st.state = 'paddle'; st.since = now; hud.message('PADDLE!', 'Pull your hands back through the water', { now, hold: 3 }); coach.say('paddle', now, { force: true }); }
          else if (st.catchK < 0.65 && X < 11 && now - st.since > 2) coach.say('harder', now, { gap: 3.5 });
          // Catching: paddling fast enough when the face lifts you.
          const need = lv.c * FEEL[levelId].need;
          st.catchK = clamp(player.v / need, 0, 1);
          if (s && X < 5 && s.hFrac > 0.3 && player.v >= need && s.b < 0.98) {
            player.wave = w; player.X = X; player.v = Math.max(player.v + push, lv.c * 1.05);
            st.state = 'catch'; st.since = now; st.catchK = 1; st.rideT = 0;
            hud.message('STAND UP!', 'Push both hands down', { color: hud.COLORS.MINT, now, hold: FEEL[levelId].window });
            coach.say('stand', now, { force: true });
            audio.caught();
          }
          if (s && s.b > 1.0 && X < 7) { player.wave = w; player.X = X; st.rideT = 0; endRide(false, 'Caught inside'); }
        } else if (st.state === 'paddle' && w && X <= 0.3) {
          st.state = 'lineup'; st.since = now; st.catchK = 0;
          hud.message('MISSED IT', 'Paddle sooner, and harder', { color: hud.COLORS.PINK, now, hold: 2.4 });
          coach.say('missed', now, { force: true });
          audio.missed();
          st.nextWaveAt = now + 2.5;
        } else if (st.state === 'paddle' && !w) { st.state = 'lineup'; st.nextWaveAt = now + 2; }
        if (st.state === 'lineup' && !w && st.nextWaveAt === Infinity) st.nextWaveAt = now + 2;
        hud.meter(st.state === 'paddle' ? st.catchK : null, 'PADDLE SPEED');
        break;
      }
      case 'catch': {
        // The wave has you, lying down: stand up before it throws you.
        const s = ride(dt, 0, 0, 0, true);
        st.rideT += dt;
        // Angle the board down the line already, away from the break.
        player.phi += (player.phiP - 0.7 - player.phi) * Math.min(1, dt * 2);
        hud.meter(null);
        if (inp.pushUp) {
          st.state = 'popup'; st.since = now; audio.popUp();
          spray.burst(player.x, player.y + 0.1, player.z, 24, 2.2, 0, 1, 0, 0.9);
        } else if (now - st.since > FEEL[levelId].window) endRide(false, s.b > 0.9 ? 'Too slow to stand' : 'Nosedived');
        else if (player.X < 0.15 || (s.b >= 1.15 && player.X < 4)) endRide(false, 'The white water got you');
        else if (hitReef()) endRide(false, 'Hit the reef');
        break;
      }
      case 'popup': {
        const k = ease((now - st.since) / 0.6);
        st.standK = k;
        st.eyeTarget = EYE_PRONE + (EYE_STAND - EYE_PRONE) * k;
        ride(dt, 0, 0, 0, true);
        st.rideT += dt;
        player.phi += (player.phiP - 1.0 - player.phi) * Math.min(1, dt * 4);
        if (xr) body.yStand = Math.max(body.yStand, input.head.y);
        if (now - st.since > 0.6) {
          st.state = 'ride'; st.since = now; st.stood = true; input.markStanding();
          hud.message('RIDE IT!', 'Hands up and down to lean, forward and back to turn', { now, hold: 3 });
          coach.say('ride', now, { force: true });
        }
        break;
      }
      case 'ride': {
        const s = ride(dt, inp.roll, inp.turn, inp.crouch, false);
        st.rideT += dt;
        st.eyeTarget = EYE_STAND - (xr ? 0 : 0.32 * inp.crouch);
        const b = sea.stageAt(player.wave, player.x);
        const tube = b > 0.6 && b < 1.0 && player.X > 0.8 && player.X < 3;
        if (tube) {
          st.barrel += dt;
          if (st.barrel > 0.4 && st.barrel - dt <= 0.4) { hud.message('BARREL!', 'Stay low, stay in', { color: hud.COLORS.PINK, now, hold: 2 }); coach.say('barrel', now, { force: true }); }
        }
        // A snap off the top: high on the face, then back down hard. Spray!
        const high = s.hFrac > 0.7;
        if (high) player.minPhi = Math.min(player.minPhi, player.phi); else player.minPhi = player.phi;
        if (player.prevHigh && !high && player.minPhi < -0.15 && player.phi > 0.25) {
          spray.burst(player.x, player.y + 0.2, player.z, 40, 5, -Math.cos(player.phi), 1.2, -Math.sin(player.phi), 0.6, 1.3);
          audio.carve(1);
        }
        player.prevHigh = high;
        if (player.carve > 0.18 && Math.random() < dt * 30) {
          const side = Math.sign(player.omega);
          spray.burst(player.x - Math.sin(player.phi) * side * 0.3, player.y + 0.05, player.z + Math.cos(player.phi) * side * 0.3, 2, 2.5 * player.carve + 1, Math.sin(player.phi) * side, 1, -Math.cos(player.phi) * side, 0.4);
        }
        if (Math.abs(player.tilt) > 0.95 && now - st.since > 1.5) coach.say('steady', now, { gap: 4 });
        if (Math.abs(player.tilt) > 1.38) endRide(false, 'Lost your balance');
        else if (b >= 1.15 && player.X < 4) endRide(false, 'The white water got you');
        else if (b > 0.9 && player.X < 0.9) endRide(false, 'The lip landed on you');
        else if (player.X < 0.15) endRide(false, 'Over the falls');
        else if (hitReef()) endRide(false, 'Hit the reef');
        else if (player.v < 1.6 && now - st.since > 2) endRide(false, 'Lost the wave');
        else if (player.wave.z > BREAK_Z + 105 || player.x > PEAK_X + 170) endRide(true);
        break;
      }
      case 'kick': {
        player.v *= Math.exp(-dt * 0.8);
        player.x += Math.cos(player.phi) * player.v * dt;
        player.z += Math.sin(player.phi) * player.v * dt * 0.3;
        if (now - st.since > 3.2) { st.state = 'fading'; fadeTo(1, 0.5, () => { toLineup(); fadeTo(0, 0.6); }); }
        break;
      }
      case 'wipe': {
        const k = now - st.since;
        if (Math.random() < dt * (k < 1 ? 40 : 6)) bubbles.burst(camW.x + (Math.random() - 0.5) * 0.8, camW.y - 0.3, camW.z - 0.4 + (Math.random() - 0.5) * 0.8, 1 + (k < 1 ? 2 : 0), 0.4, 0, 1, 0, 0.6);
        if (k > 0.5 && k - dt <= 0.5) audio.bubbles();
        if (k > 5.5) st.eyeTarget = EYE_PRONE;
        if (k > 5.6 && k - dt <= 5.6) coach.say(st.result && st.result.isBest ? 'best' : st.result && st.result.reason === 'Hit the reef' ? 'reef' : 'wipe', now, { force: true });
        if (k > 7) { st.state = 'fading'; fadeTo(1, 0.5, () => { toLineup(); fadeTo(0, 0.7); }); }
        break;
      }
      default: break;
    }

    // ---------- board and eyes ----------
    player.y = sea.heightAt(player.x, player.z);
    const prone = st.standK < 0.5 && st.state !== 'ride';
    const hx = 0.4 * (1 - st.standK) - 0.05 * st.standK;   // eyes over the nose when lying, over the middle standing
    const theta = Math.atan2(-Math.cos(player.phi), -Math.sin(player.phi));
    const nx = -Math.sin(theta), nz = -Math.cos(theta);
    // Board: nose along the heading, sitting on the surface's slope, rolled by your lean.
    const e = 0.4;
    nrm.set(sea.heightAt(player.x - e, player.z) - sea.heightAt(player.x + e, player.z), 2 * e, sea.heightAt(player.x, player.z - e) - sea.heightAt(player.x, player.z + e)).normalize();
    fwd.set(nx, 0, nz); fwd.addScaledVector(nrm, -fwd.dot(nrm)).normalize();
    rgt.crossVectors(fwd, nrm);
    basis.makeBasis(rgt, nrm, fwd.negate());
    board.root.quaternion.setFromRotationMatrix(basis);
    const rollAng = st.state === 'ride' || st.state === 'popup' ? -clamp(player.tilt, -1.4, 1.4) * 0.32 : 0;
    board.root.quaternion.multiply(rollQ.setFromAxisAngle(axisZ, rollAng));
    const wipeK = st.state === 'wipe' ? ease((now - st.since) / 0.6) : 0;
    board.root.position.set(player.x, player.y + 0.03 - wipeK * 0.0, player.z);
    board.root.visible = st.state !== 'wipe' || now - st.since < 0.4;

    st.eye += (st.eyeTarget - st.eye) * Math.min(1, dt * (st.state === 'popup' ? 12 : st.state === 'wipe' ? 2.2 : 3));
    headW.set(player.x + nx * hx, player.y + st.eye, player.z + nz * hx);
    if (xr) {
      const h = input.head;
      if (!body.set) { body.x = h.x; body.z = h.z; body.yProne = h.y; body.yStand = h.y + 0.25; body.set = true; }
      const kb = Math.min(1, dt * 0.5);
      body.x += (h.x - body.x) * kb; body.z += (h.z - body.z) * kb;
      // Lying: your real head height then is the prone eye; standing: your head at the pop-up is the standing eye.
      const yRef = body.yProne + (body.yStand - body.yProne) * st.standK;
      const yaw = theta - input.yaw;
      rig.rotation.set(0, yaw, 0);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      rig.position.set(headW.x - (body.x * c + body.z * s), headW.y - yRef, headW.z - (-body.x * s + body.z * c));
    } else {
      rig.position.set(headW.x, headW.y - st.eye, headW.z);
      rig.rotation.set(0, theta, 0);
      camera.position.set(0, st.eye, 0);
      camera.rotation.set(look.pitch + (prone ? 0.05 : 0), look.yaw, 0, 'YXZ');
    }
    if (debugCam) { rig.position.set(debugCam[0], debugCam[1], debugCam[2]); rig.rotation.set(0, debugCam[3], 0); camera.position.set(0, 0, 0); camera.rotation.set(debugCam[4], 0, 0); }
    rig.updateMatrixWorld(true);
    camera.getWorldPosition(camW);

    // Under the water?
    const surfY = sea.heightAt(camW.x, camW.z);
    const under = camW.y < surfY - 0.02;
    sea.uUnder.value = under ? 1 : 0;
    if (under !== st.under) {
      // Under water: the fog and the water's own fog turn to its blue.
      scene.fog = under ? underFog : null;
      if (sea.water) { sea.water.uniforms.fogColor.value.copy(under ? underFog.color : HAZE); sea.water.uniforms.fogDensity.value = under ? 0.06 : 0.0009; }
    }
    st.under = under;

    // Menu buttons float in front of the board; the Levels button low to the left.
    if (menu.group.visible) {
      // Below the title callout (which sits a little under the eye line), tipped up toward the eyes.
      menu.group.position.set(player.x + nx * 1.0, player.y + st.eye - 0.27, player.z + nz * 1.0);
      menu.group.rotation.set(-0.26, theta, 0, 'YXZ');
    }
    if (menuBtn.group.visible) {
      const lx = -nz, lz = nx;  // to the player's left
      menuBtn.group.position.set(player.x + nx * 0.7 - lx * 0.35, player.y + st.eye - 0.25, player.z + nz * 0.7 - lz * 0.35);
      menuBtn.group.rotation.set(-0.5, theta + 0.4, 0, 'YXZ');
      menuBtn.group.visible = st.state === 'lineup' || st.state === 'paddle';
    }

    if (skipBtn.group.visible) {
      const lx = -nz, lz = nx;  // to the player's left, where the Levels button sits in the lineup
      skipBtn.group.position.set(player.x + nx * 0.7 - lx * 0.35, player.y + st.eye - 0.25, player.z + nz * 0.7 - lz * 0.35);
      skipBtn.group.rotation.set(-0.5, theta + 0.4, 0, 'YXZ');
    }
    // Jane and the ghost arms, in the body frame at the eyes.
    coach.group.position.copy(headW);
    coach.group.rotation.set(0, theta, 0);
    coach.update(now, dt, st.state === 'ride' || st.state === 'popup' || st.state === 'kick' ? 'standing' : 'lying', camW);

    // ---------- the world moves on ----------
    sea.update(camW, now, camera);
    near.x = Math.max(player.x - 10, -40); near.z = Math.min(player.z, LINEUP.z);
    world.update(dt, now, near);
    for (const d of world.dolphins.list) {
      if (d.splash) {
        spray.burst(d.splash.x, 0.1, d.splash.z, 26, 3.2, 0, 1, 0, 0.7, 1.4);
        const dist = Math.hypot(d.splash.x - camW.x, d.splash.z - camW.z);
        if (dist < 70 && Math.random() < 0.5) audio.dolphin(0.2 * (1 - dist / 80));
      }
    }
    spray.update(dt, surfaceAt);
    bubbles.update(dt, surfaceAt);

    // HUD strip: ride clock while on a wave, otherwise level and best.
    const riding = st.state === 'catch' || st.state === 'popup' || st.state === 'ride';
    hud.strip(st.state === 'menu' ? null : [
      { text: LEVELS[levelId].name, color: '#7ef0c8' },
      riding || st.state === 'kick' || st.state === 'wipe' ? { text: fmtTime(st.rideT), color: '#ffd23f' } : null,
      { text: `Best ${best[levelId] ? fmtTime(best[levelId]) : '-'}`, color: '#ff4fa3' },
    ]);
    hud.update(now);

    // Sound: the roar of the nearest breaking wave.
    let roar = 0, white = 0;
    for (const wv of sea.waves) {
      if (!wv.active || !wv.broke) continue;
      const d = Math.abs(player.z - wv.z), dx = Math.max(0, Math.abs(player.x - wv.xPeak) - wv.peel);
      roar = Math.max(roar, wv.fade * clamp(1 - d / 45, 0, 1) * clamp(1 - dx / 60, 0, 1) * (lv.h / 2.2));
      white = Math.max(white, wv.fade * clamp(1 - d / 15, 0, 1));
    }
    audio.update({ roarLevel: roar, speed: player.v, riding: st.state === 'ride', under, white });

    // Fade.
    if (fadeV !== fadeGoal) {
      fadeV += Math.sign(fadeGoal - fadeV) * Math.min(Math.abs(fadeGoal - fadeV), dt * fadeSpeed);
      if (fadeV === fadeGoal && fadeDone) { const d = fadeDone; fadeDone = null; d(); }
    }
    fade.visible = fadeV > 0.001;
    fade.material.opacity = fadeV;
  }

  function strokeSplash(side, power) {
    // At the hand, in the water beside the board.
    const theta = Math.atan2(-Math.cos(player.phi), -Math.sin(player.phi));
    const nx = -Math.sin(theta), nz = -Math.cos(theta), rx = -nz, rz = nx;
    const x = player.x + nx * 0.2 - rx * side * 0.45, z = player.z + nz * 0.2 - rz * side * 0.45;
    spray.burst(x, sea.heightAt(x, z), z, 8 + Math.round(power * 10), 1.4 + power, -nx * 0.6, 1, -nz * 0.6, 0.5);
  }

  // ---------- test autopilot (?autopilot or options.autopilot) ----------
  let autopilot = null;
  if (params.has('autopilot') || O.autopilot) {
    const pp = +(params.get('autopilot') || O.autopilot) || 1;
    let nextStroke = 0, side = 1;
    autopilot = (inp) => {
      if (st.state === 'menu' && now - st.since > 1) clicked = params.get('level') || 'classic';
      const w = incoming();
      if ((st.state === 'paddle' || (st.state === 'lineup' && w && player.z - w.z < 16)) && now > nextStroke) {
        inp.strokes.push({ side, power: pp }); side = -side; nextStroke = now + 0.6;
      }
      if (st.state === 'catch' && now - st.since > 0.5 && !params.has('nostand')) inp.pushUp = true;
      if (st.state === 'ride' && player.wave) {
        // Stay mid-face: steer up when low, down when high; keep heading near 0.4.
        const s = sea.surfaceOn(player.wave, player.x, player.X);
        const want = s.hFrac < 0.45 ? -0.1 : s.hFrac > 0.8 ? 0.7 : 0.35;
        const turn = clamp((want - player.phi) * 1.5, -1, 1);
        inp.turn = turn;
        inp.roll = clamp(turn * 0.8 - player.wobble, -1.2, 1.2);
      }
    };
  }

  function exit() {
    running = false;
    const result = { game: 'surf', level: levelId, best: { ...best }, last: st.result };
    if (ctx.onExit) ctx.onExit(result);
  }

  // ---------- module API ----------
  const ready = (async () => {
    await sky.bake();
    if (seabed) await seabed.fill();
    // The HUD and the fade go on the shared camera only while surf runs (start/stop).
    hud = createHud(camera);
    scene.add(menu.group, menuBtn.group, skipBtn.group);
    await coach.ready;
    if (coach.splats) {
      // Jane's splats compile with the rest. On WebGL2 a worker sorts them first, and
      // until it has an order there is nothing to draw (three's compileAsync then fails).
      const cam = forSession(renderer, camera);
      scene.add(coach.splats);
      coach.group.updateMatrixWorld(true);
      if (coach.splats.prepare) {
        coach.splats.prepare(cam);
        for (let i = 0; !ctx.isWebGPU && i < 60 && coach.splats.viewFor(cam).order?.collection !== coach.splats.collection; i++) {
          await new Promise((r) => setTimeout(r, 50));
          coach.splats.prepare(cam);
        }
      }
    }
    coach.prime();
    // The HUD and the fade are compiled with the scene, then wait off it until start() puts them on the camera.
    camera.remove(hud.root);
    scene.add(hud.root, fade);
    await renderer.compileAsync(scene, camera).catch((e) => console.warn('[surf] compile', e));
    scene.remove(hud.root, fade);
    menuBtn.group.visible = false; skipBtn.group.visible = false;
    coach.arms.hide();
  })();

  return {
    ready, scene,
    get state() { return st.state; },
    get player() { return player; },
    start(payload = {}) {
      running = true;
      if (payload.level && LEVELS[payload.level]) setLevel(payload.level);
      if (!scene.children.includes(rig)) scene.add(rig);
      makeHandViews();
      for (const hv of handViews) { rig.add(hv.hand); rig.add(hv.grip); }
      camera.add(hud.root, fade);
      hud.setVisible(true);
      input.recenter();
      addEventListener('keydown', onKey);
      renderer.domElement.addEventListener('pointerdown', onPD);
      addEventListener('pointermove', onPM);
      addEventListener('pointerup', onPU);
      audio.resume();
      if (!params.has('nofade')) { fadeV = 1; fadeTo(0, 0.8); }
      if (payload.level) toLineup(true); else toMenu();
    },
    update(f) { if (running) step(f); },
    stop() {
      running = false;
      // The fade sphere sits on the shared camera: never leave it showing.
      fadeV = fadeGoal = 0; fadeDone = null; fade.visible = false;
      if (hud) camera.remove(hud.root);
      camera.remove(fade);
      for (const hv of handViews) { rig.remove(hv.hand); rig.remove(hv.grip); }
      removeEventListener('keydown', onKey);
      renderer.domElement.removeEventListener('pointerdown', onPD);
      removeEventListener('pointermove', onPM);
      removeEventListener('pointerup', onPU);
      audio.update({});
      coach.stop();
    },
    dispose() {
      this.stop();
      camera.remove(fade);
      hud && hud.dispose();
      menu.dispose(); menuBtn.dispose(); skipBtn.dispose(); coach.dispose();
      input.dispose(); audio.dispose();
      spray.dispose(); bubbles.dispose();
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); });
      sky.texture.dispose();
    },
    recenter() { input.recenter(); body.set = false; },
  };
}

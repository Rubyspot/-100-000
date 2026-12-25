// Surf with Jane: the game, as a module (the page in index.html runs it; the
// main experience can run it inside its own session the way it runs the
// jetski race).
//
// You lie on your board in the lineup off Crispy J's island, Jane on her
// float beside you. A wave stands up behind you: paddle (pull your arms back,
// low and fast) so you are moving when its face lifts you, and you catch it
// and stand up. Then ride right along the green face ahead of the curl:
// tilt your arms like wings to lean and carve, crouch for speed, keep your
// balance, ride through the $100 bills, and duck into the barrel if you
// dare. Three waves; try to bank $100,000.
//
//   const surf = createSurf({ renderer, onExit, options });
//   await surf.ready;      // assets loaded, shaders compiled
//   surf.start();          // into the lineup
//   surf.frame(time, xrFrame);
import * as THREE from 'three';
import { createSky, SUN_DIR } from '../jetski/sky.js';
import { createSpray } from '../jetski/effects.js';
import { loadFonts, COLORS, money } from '../jetski/hud.js';
import { createHands } from '../hands.js';
import { createQuitButton } from '../quit-button.js';
import { createBackButton } from '../jetski/back-button.js';
import { createSea, C, H, PEEL, BREAK_Z } from './wave.js';
import { createScenery } from './scenery.js';
import { makeBoard } from './board.js';
import { createControls } from './controls.js';
import { createHud } from './hud.js';
import { createAudio } from './audio.js';
import { createBills } from './bills.js';

export const GOAL = 100000;
const RIDES = 3;
const PEAK_X = 0;
const LINEUP = { x: 11, z: BREAK_Z - 2.5 };
const RAFT = { x: 8.0, z: BREAK_Z + 5.5 };
const G = 9.81;
const EYE_PRONE = 0.36, EYE_STAND = 1.5;
const clamp = THREE.MathUtils.clamp;
const ease = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const R = Math.random;

const JANE_SURF = { url: '../assets/jane/surf-150k.sog', height: 1.634, feetY: -0.065, cx: -0.003, cz: -0.19 };
const JANE_RIDE = { url: '../assets/jane/jetski-75k.sog', unit: 1.75 / 1.80, hx: -0.068, soles: -0.468, footZ: -0.13 };

const LINES = {
  hello: ['Hey! Welcome to my break!', 'Lie on your board. I\'ll call the waves.'],
  coming: ['Here comes one, look behind you!', 'Set coming! Get ready to paddle!', 'This one\'s yours, get ready!'],
  paddle: ['Paddle, paddle, PADDLE!', 'Dig in! Arms back, fast!'],
  caught: ['Yes! You got it!', 'Go right! Go right!', 'Look at you!'],
  missed: ['So close! Next one\'s yours.', 'Paddle earlier, and harder!', 'It slipped under you. Again!'],
  wiped: ['Ouch! Shake it off!', 'That was a beating, you good?', 'Everybody eats it. Again!'],
  done: ['What a ride!', 'You\'re a natural!', 'Crispy!'],
  barrel: ['You got BARRELED!'],
  final: ['A hundred thousand, it happened with ease!', 'Not bad for a beginner!'],
};
const pick = (a) => a[Math.floor(R() * a.length)];

export function createSurf({ renderer, onExit = null, options = {} }) {
  const O = { debug: false, chase: false, music: true, splat: true, quit: 95, autopilot: false, ...options };

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 6000);
  const holder = new THREE.Group();    // the board's place and heading (never pitches)
  const rig = new THREE.Group();       // the XR reference space
  scene.add(holder); holder.add(rig); rig.add(camera);
  const listener = new THREE.AudioListener();
  camera.add(listener);
  scene.add(new THREE.HemisphereLight(0xa99be0, 0x40324a, 1.1));
  const sunLight = new THREE.DirectionalLight(0xffa868, 2.6);
  sunLight.position.copy(SUN_DIR).multiplyScalar(100);
  scene.add(sunLight);
  scene.fog = new THREE.FogExp2(0xf3a98e, 0.0012);

  const handMeshes = createHands({ parent: rig });
  const quit = createQuitButton();
  holder.add(quit.root);
  const again = createBackButton({ label: 'Again' });
  holder.add(again.root);
  again.root.visible = false;

  // A sphere round the eyes for fades and the underwater tumble.
  const fade = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), new THREE.MeshBasicMaterial({ color: 0x0b3a4a, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
  fade.renderOrder = 100; fade.visible = false;
  camera.add(fade);

  let sky, sea, scenery, spray, hud, audio, controls, bills, spark = null;
  const player = { board: null, x: LINEUP.x, z: LINEUP.z, v: 0, phi: Math.PI / 2, y: 0, X: 0, wave: null, wobble: 0, tilt: 0, pitch: 0, roll: 0, carve: 0, lastPhi: 0, prevHigh: false, minPhi: 0 };
  const jane = { raft: null, stand: null, ride: null, board: null, x: 0, X: 3, phi: 0.4, on: false, splat: null };
  const st = {
    state: 'off', t: 0, since: 0, rides: 0, total: 0, rideCash: 0, combo: 0, catchK: 0, barrel: 0, barrelSaid: false, eye: EYE_PRONE, eyeTarget: EYE_PRONE,
    msgSaid: '', waveSaid: null, lastSay: -9, nextWaveAt: 0, reason: '', wipeRoll: 0, flash: 0, roar: 0, kick: 0, best: 0,
  };
  let elapsed = 0, lastTime = 0, built = false, active = false, calibrated = false, recalib = true;
  const calib = new THREE.Vector3(0, 1.2, 0);
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _cam = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

  const ready = (async () => {
    const font = await loadFonts();
    sky = createSky(renderer);
    sea = createSea({ sky });
    scenery = createScenery({ sky });
    scene.add(sky.dome, sea.group, scenery.group);
    scene.environment = sky.env;
    spray = createSpray(scene, sky.uniforms.sunColor.value, SUN_DIR, 3200);
    hud = createHud({ holder, font, goal: GOAL });
    audio = createAudio(listener, { music: O.music });
    scene.add(audio.roarObj);
    controls = createControls({ renderer });
    bills = await createBills({ scene, sky });

    player.board = makeBoard({ env: sky.env });
    holder.add(player.board.root);
    jane.board = makeBoard({ env: sky.env, base: '#ffd23f', stripe: '#ff4fa3', accent: '#2a1030', logo: false, length: 2.0 });
    scene.add(jane.board.root);
    jane.raft = makeRaft();
    scene.add(jane.raft);

    if (O.splat) {
      try {
        const lib = await import('@sparkjsdev/spark');
        spark = new lib.SparkRenderer({ renderer, maxStdDev: 2.4 });
        spark.blurAmount = 0.1;
        scene.add(spark);
        // Jane on her float: her surf scan, board under her arm, a shaka.
        {
          const s = JANE_SURF, k = 1.75 / s.height;
          const m = new lib.SplatMesh({ url: new URL(s.url, import.meta.url).href });
          m.rotation.x = Math.PI; m.scale.setScalar(k);
          m.position.set(-s.cx * k, s.feetY * k, s.cz * k);
          jane.stand = new THREE.Group(); jane.stand.add(m);
          jane.stand.position.y = 0.32;
          jane.raft.add(jane.stand);
        }
        // Jane riding: her crouched scan from the jetski race, on her board.
        {
          const s = JANE_RIDE, k = s.unit;
          const m = new lib.SplatMesh({ url: new URL(s.url, import.meta.url).href });
          m.rotation.z = Math.PI; m.scale.setScalar(k);
          m.position.set(k * s.hx, k * s.soles, -k * s.footZ);
          jane.ride = new THREE.Group(); jane.ride.add(m);
          jane.ride.position.y = 0.04;
          jane.ride.rotation.y = 0.35;
          jane.board.root.add(jane.ride);
        }
      } catch (err) { console.warn('Surf: no splats', err); spark = null; }
    }
    if (!jane.stand) { jane.stand = simpleJane(); jane.raft.add(jane.stand); }
    if (!jane.ride) { jane.ride = simpleJane(true); jane.board.root.add(jane.ride); }
    jane.board.root.visible = false;

    await handMeshes.ready;
    built = true;
    resetSession();
    // Compile now, not in the headset.
    const tone = renderer.toneMapping;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    sea.update(camera.position, 0);
    try { await renderer.compileAsync(scene, camera); } catch { /* first frame */ }
    renderer.toneMapping = tone;
    return api;
  })();

  function makeRaft() {
    const g = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.24, 14, 40), new THREE.MeshStandardMaterial({ color: 0xff4fa3, roughness: 0.35 }));
    tube.rotation.x = Math.PI / 2; tube.position.y = 0.12;
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.12, 40), new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.6 }));
    deck.position.y = 0.22;
    g.add(tube, deck);
    // Yellow dots round the tube.
    const dot = new THREE.SphereGeometry(0.09, 8, 6), dm = new THREE.MeshStandardMaterial({ color: 0xfff6e0, roughness: 0.4 });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, d = new THREE.Mesh(dot, dm); d.position.set(Math.cos(a) * 1.05, 0.33, Math.sin(a) * 1.05); g.add(d); }
    return g;
  }
  function simpleJane(crouch = false) {
    const g = new THREE.Group();
    const skin = new THREE.MeshLambertMaterial({ color: 0x9a6a4e }), top = new THREE.MeshLambertMaterial({ color: 0xffd23f }), pants = new THREE.MeshLambertMaterial({ color: 0x5a2a6a });
    const s = crouch ? 0.8 : 1;
    const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.6 * s, 4, 8), pants); legs.position.y = 0.45 * s;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.4, 4, 8), top); body.position.y = 1.15 * s;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), skin); head.position.y = 1.6 * s;
    g.add(legs, body, head);
    return g;
  }

  // ---------- session ----------
  function resetSession() {
    Object.assign(st, { rides: 0, total: 0, rideCash: 0, combo: 0, best: 0 });
    toLineup(true);
    st.state = 'intro'; st.since = elapsed;
  }

  function toLineup(first = false) {
    Object.assign(player, { x: LINEUP.x, z: LINEUP.z, v: 0, phi: Math.PI / 2, wave: null, wobble: 0, tilt: 0, carve: 0, X: 0 });
    st.catchK = 0; st.rideCash = 0; st.combo = 0; st.barrel = 0; st.barrelSaid = false;
    st.eyeTarget = EYE_PRONE;
    st.state = 'lineup'; st.since = elapsed;
    st.waveSaid = null;
    jane.on = false; jane.board.root.visible = false;
    if (jane.stand) jane.stand.visible = true;
    bills.clear();
    again.show(false);
    // The next wave arrives soon, never instantly.
    st.nextWaveAt = elapsed + (first ? 3 : 2.5);
    hud.message('');
  }

  // The wave meant for you: the nearest one still coming.
  function incoming() {
    let best = null;
    for (const w of sea.waves) if (w.active && w.z < player.z + 0.5 && (!best || w.z > best.z)) best = w;
    return best;
  }

  function say(lines, hold = 3.5) {
    const text = Array.isArray(lines) ? pick(lines) : lines;
    hud.say(text, elapsed, hold);
    st.lastSay = elapsed;
  }

  // ---------- physics on a wave ----------
  // x along the crest, X ahead of the crest; phi: 0 runs right along the
  // wave, +90 degrees straight to the beach.
  function waterPush(s) { return C * 0.86 * clamp(s.hFrac, 0, 1.1); }

  function ride(dt, input) {
    const w = player.wave;
    const s = sea.surfaceOn(w, player.x, player.X);
    const slope = s.slope, down = -slope;
    const crouch = input.crouch;
    // Lean (your arms) plus the board's wobble; it carves and it can throw you.
    const wob = 0.32 + 0.5 * clamp((s.hFrac - 0.8) * 3, 0, 1) + 0.25 * clamp(player.v / 12, 0, 1);
    player.wobble += (-player.wobble * 1.8 * dt) + (R() * 2 - 1) * wob * (1 - 0.45 * crouch) * Math.sqrt(dt) * 1.1;
    player.tilt = input.lean + player.wobble;
    const turn = clamp(player.tilt, -1.25, 1.25) * 1.55 * clamp(player.v / 6, 0.35, 1.15);
    if (st.state === 'ride') player.phi = clamp(player.phi + turn * dt, -1.25, 1.55);
    player.carve = Math.abs(turn);
    const sinP = Math.sin(player.phi), cosP = Math.cos(player.phi);
    const a = G * (down / Math.sqrt(1 + slope * slope)) * sinP * 0.92 + crouch * 0.55 - (0.019 + (1 - crouch) * 0.005) * player.v * player.v - 0.15 - player.carve * 0.35;
    player.v = clamp(player.v + a * dt, 0, 15.5);
    player.X += (player.v * sinP + waterPush(s) - C) * dt;
    player.x += player.v * cosP * dt;
    player.z = w.z + player.X;
    return s;
  }

  function endRide(kind, reason = '') {
    const ok = kind === 'done';
    if (ok) { st.rideCash += Math.round(st.rideCash * 0.1); }
    st.total += st.rideCash;
    st.best = Math.max(st.best, st.rideCash);
    st.rides++;
    if (ok) {
      hud.message('RIDE COMPLETE', `${money(st.rideCash)} this wave`, { color: COLORS.mint, hold: 3, now: elapsed });
      say(LINES.done); audio.cheer();
      st.state = 'kick'; st.since = elapsed;
    } else {
      hud.message('WIPEOUT!', reason, { color: COLORS.pink, hold: 2.6, now: elapsed });
      say(LINES.wiped, 4);
      audio.wipeout();
      spray.burst(player.x, player.y + 0.3, player.z, 2.4);
      st.state = 'wipe'; st.since = elapsed; st.wipeRoll = (R() < 0.5 ? -1 : 1) * (1.5 + R());
    }
  }

  function finishOrNext() {
    if (st.rides >= RIDES) {
      st.state = 'results'; st.since = elapsed;
      const won = st.total >= GOAL;
      hud.message(money(st.total), won ? 'You made $100,000!' : `Goal ${money(GOAL)}. Hold Again to go back out`, { color: won ? COLORS.mint : COLORS.yellow });
      say(won ? LINES.final[0] : LINES.final[1], 8);
      if (won) audio.cheer();
      again.show(true);
      placeButtons();
    } else {
      toLineup();
    }
  }

  // ---------- frame ----------
  function step(dt, frame) {
    const input = controls.update(frame, rig, dt);
    if (O.debug) window.__c = { paddle: +input.paddle.toFixed(2), lean: +input.lean.toFixed(2), hands: input.handsSeen };
    if (O.autopilot) autopilot(input);
    const t = elapsed;

    // Waves: one at a time, on a rhythm.
    if ((st.state === 'lineup' || st.state === 'intro') && t >= st.nextWaveAt && !sea.waves.some((w) => w.active && w.z < player.z - 3)) {
      const lead = 70;
      sea.spawn(t, { xPeak: PEAK_X, lead });
      st.nextWaveAt = Infinity;
    }

    const w = incoming();
    let surf = null;
    switch (st.state) {
      case 'intro':
        if (t - st.since > 0.4 && t - st.lastSay > 9) say(LINES.hello[Math.min(1, Math.floor((t - st.since) / 4.5))], 4.4);
        if (t - st.since > 0.2 && !st.msgSaid) { hud.message('SURF WITH JANE', 'Lie on your board. A wave is coming', { hold: 4.5, now: t }); st.msgSaid = 'intro'; }
        if (t - st.since > 9) { st.state = 'lineup'; st.since = t; }
      // fall through: paddling works from the start
      case 'lineup':
      case 'paddle': {
        // Prone: the board points to the beach; strokes push it.
        player.phi = Math.PI / 2;
        const thrust = input.paddle * 2.5;
        player.v = Math.max(0, player.v + (thrust - player.v * 0.85) * dt);
        let push = 0, X = 99, s = null;
        if (w) {
          X = player.z - w.z;
          if (X > -34 && X < 34) {
            s = sea.surfaceOn(w, player.x, X);
            // On the face the board starts to slide (a little: you're lying down).
            if (s.slope < 0 && X > 0) player.v += G * -s.slope * 0.12 * dt;
            push = waterPush(s) * 0.65;
          }
        }
        player.z += (player.v + push) * dt;
        if (input.stroke) { audio.splash(); strokeSplash(input.strokeSide); }
        // Drift back to the lineup while nothing is coming.
        if (!w || X > 40) player.z += (LINEUP.z - player.z) * Math.min(1, dt * 0.25);
        if (w && w !== st.waveSaid && X < 34 && X > 0) { st.waveSaid = w; say(LINES.coming, 3); audio.blip(); }
        if (w && X < 16 && X > 0.3) {
          if (st.state !== 'paddle') { st.state = 'paddle'; st.since = t; hud.message('PADDLE!', 'Pull your arms back, low and fast', { now: t }); say(LINES.paddle, 2.5); }
          // Catching: you move with the wave when the face lifts you.
          const rel = (player.v + push) / C;
          st.catchK = s && s.hFrac > 0.12 ? clamp(rel / 0.8, 0, 1) : clamp(player.v / 3.2, 0, 1) * 0.6;
          if (s && X < 6 && s.hFrac > 0.25 && rel > 0.8 && s.b < 0.98) {
            // Caught it.
            player.wave = w; player.X = X; player.v = Math.max(player.v + push, 7.2);
            st.state = 'popup'; st.since = t; st.catchK = 1;
            hud.message('STAND UP!', '', { color: COLORS.mint, now: t, hold: 1.1 });
            say(LINES.caught, 3); audio.cheer();
            startJane(w);
            bills.layout(w, player.x);
          }
          if (s && s.b > 1.0 && X < 7) { endWash(); }
        } else if (st.state === 'paddle' && w && X <= 0.3) {
          // It went under you.
          st.state = 'lineup'; st.since = t; st.catchK = 0;
          hud.message('MISSED IT', 'Paddle sooner, and harder', { color: COLORS.pink, now: t, hold: 2.4 });
          say(LINES.missed); audio.lose();
          st.nextWaveAt = t + 2.5;
        } else if (st.state === 'paddle' && !w) { st.state = 'lineup'; st.nextWaveAt = t + 2; }
        if (st.state === 'lineup' && !w && st.nextWaveAt === Infinity) st.nextWaveAt = t + 2;
        break;
      }
      case 'popup': {
        const k = ease((t - st.since) / 0.85);
        st.eyeTarget = EYE_PRONE + (EYE_STAND - EYE_PRONE) * k;
        player.phi = Math.PI / 2 + (0.55 - Math.PI / 2) * k;
        surf = ride(dt, input);
        if (t - st.since > 0.85) { st.state = 'ride'; st.since = t; hud.message('GO RIGHT!', 'Tilt your arms like wings to lean', { now: t, hold: 2.4 }); }
        break;
      }
      case 'ride': {
        surf = ride(dt, input);
        st.eyeTarget = EYE_STAND - 0.32 * input.crouch;
        const s = surf, b = sea.stageAt(player.wave, player.x);
        const onFace = s.hFrac > 0.12;
        if (onFace) st.rideCash += dt * 700 * (player.v / 8);
        // Tube time: just ahead of the curl, under the lip.
        const tube = b > 0.6 && b < 1.0 && player.X > 0.8;
        if (tube) {
          st.barrel += dt; st.rideCash += dt * 9000;
          if (!st.barrelSaid && st.barrel > 0.4) { st.barrelSaid = true; hud.message('BARREL!', 'Stay in, stay low', { color: COLORS.pink, now: t, hold: 2 }); say(LINES.barrel, 2.5); }
        }
        // A snap off the top: up near the lip, then back down hard.
        const high = s.hFrac > 0.7;
        if (high) player.minPhi = Math.min(player.minPhi, player.phi);
        if (player.prevHigh && !high && player.minPhi < -0.15 && player.phi > 0.25) {
          const bonus = 4000 + Math.round(player.v * 200);
          st.rideCash += bonus; hud.message('SNAP!', '+' + money(bonus), { color: COLORS.yellow, now: t, hold: 1.4 }); audio.cash(6);
        }
        if (!high) player.minPhi = player.phi;
        player.prevHigh = high;
        // Bills.
        const got = bills.collect(player.x, player.z, player.y + 0.9, t);
        for (const g of got) {
          st.combo = Math.min(5, st.combo + 1);
          const v = 1000 * st.combo;
          st.rideCash += v;
          hud.message('+' + money(v), st.combo > 1 ? `x${st.combo} combo` : '', { color: COLORS.yellow, now: t, hold: 1.0 });
          audio.cash(st.combo * 2);
          spray.burst(g.x, g.y, g.z, 0.5);
        }
        if (bills.missedSince(player.x) && st.combo > 0) st.combo = 0;
        // Ways it ends.
        if (Math.abs(player.tilt) > 1.38) endRide('wipe', 'Lost your balance');
        else if (b >= 1.0 && player.X < 6) endRide('wipe', 'The whitewater got you');
        else if (b > 0.9 && player.X < 0.9) endRide('wipe', 'The lip landed on you');
        else if (player.X < 0.15) endRide('wipe', 'Pulled over the falls');
        else if (player.v < 1.6 && t - st.since > 2) endRide('wipe', 'Lost the wave');
        else if (player.wave.z > BREAK_Z + 105 || player.x > PEAK_X + 170) endRide('done');
        break;
      }
      case 'kick': {
        // Kick out over the back and glide.
        player.v *= Math.exp(-dt * 0.8);
        player.z += Math.sin(player.phi) * player.v * dt * 0.3;
        player.x += Math.cos(player.phi) * player.v * dt;
        if (t - st.since > 3) { fadeTo(1, 0.5, () => { finishOrNext(); fadeTo(0, 0.6); }); st.state = 'fading'; }
        break;
      }
      case 'wipe': {
        if (t - st.since > 2.6) { fadeTo(1, 0.4, () => { finishOrNext(); fadeTo(0, 0.7); }); st.state = 'fading'; }
        break;
      }
      case 'results': {
        player.v *= Math.exp(-dt);
        break;
      }
      default: break;
    }

    // ---------- the board on the water ----------
    const prone = st.state === 'intro' || st.state === 'lineup' || st.state === 'paddle';
    player.y = sea.heightAt(player.x, player.z, t);
    holder.position.set(player.x, 0, player.z);
    holder.rotation.y = Math.atan2(-Math.cos(player.phi), -Math.sin(player.phi));
    // The board lies on the water: tilted to the slope under it (the holder,
    // and so your view, stays level), and leaning into its carve.
    const leanVis = st.state === 'ride' || st.state === 'popup' ? clamp(player.tilt, -1.3, 1.3) * 0.3 : 0;
    const b = player.board.root;
    b.position.set(0, player.y + 0.07, prone ? -0.42 : 0.05);
    surfaceQuat(player.x, player.z, t, 0, -leanVis, _q);
    b.quaternion.slerp(_q.premultiply(_q2.setFromAxisAngle(UP, -holder.rotation.y)), Math.min(1, dt * 8));
    b.visible = st.state !== 'wipe' || t - st.since < 0.3;

    // ---------- the eyes ----------
    st.eye += (st.eyeTarget - st.eye) * Math.min(1, dt * (st.state === 'popup' ? 12 : 3));
    let eyeY = player.y + st.eye + (prone ? 0.02 : 0);
    if (st.state === 'wipe') {
      // Tumble under: the view drops into the water and rolls.
      const k = ease((t - st.since) / 0.7);
      eyeY = player.y + st.eye - k * (st.eye + 1.1);
    }
    if (renderer.xr.isPresenting) {
      if (recalib && controls.head && frame) {
        // Head height and place at the start of a session: they become the rider's eyes.
        const ref = renderer.xr.getReferenceSpace(), vp = frame.getViewerPose(ref);
        if (vp) { const p = vp.transform.position; calib.set(p.x, p.y, p.z); recalib = false; calibrated = true; controls.recenter(); }
      }
      rig.position.set(-calib.x, eyeY - calib.y, -calib.z);
    } else {
      rig.position.set(0, 0, 0);
      camera.position.set(0, eyeY, 0);
      camera.rotation.set(prone ? -0.12 : -0.2, api.lookYaw, st.state === 'wipe' ? st.wipeRoll * ease((t - st.since) / 0.9) : 0, 'YXZ');
      if (O.chase) {
        camera.position.set(-3.2, eyeY + 1.7, 5.4);
        camera.lookAt(holder.localToWorld(_v.set(0, player.y + 0.6, -3)));
      }
    }
    fade.material.color.setHex(st.state === 'wipe' ? 0x0b3a4a : 0x2a1030);
    if (st.state === 'wipe') { fade.visible = true; fade.material.opacity = Math.max(fadeV, 0.55 * ease((t - st.since - 0.35) / 0.5)); }

    // ---------- Jane ----------
    updateJane(dt, t);

    // ---------- spray and foam ----------
    camera.getWorldPosition(_cam);
    sea.update(_cam, t);
    scenery.update(_cam);
    waveSpray(dt, t);
    if (st.state === 'ride' || st.state === 'popup') {
      const sp = { yaw: holder.rotation.y, fwdSpeed: player.v * 0.75, rpm: 0, yawRate: (player.phi - player.lastPhi) / Math.max(dt, 1e-3) * 1.4, vx: Math.cos(player.phi) * player.v, vz: Math.sin(player.phi) * player.v, x: player.x, z: player.z, airborne: false, wet: 1 };
      spray.emitCraft('me', dt, sp, player.y);
    }
    player.lastPhi = player.phi;
    const views = frame && renderer.xr.isPresenting ? renderer.xr.getCamera().cameras : null;
    spray.view(_cam, (views && views.length ? views[0].viewport.w : renderer.domElement.height) || 1600);
    spray.update(dt);
    bills.update(dt, t, sea);

    // ---------- buttons and HUD ----------
    const tips = renderer.xr.isPresenting ? handMeshes.update(frame, renderer.xr.getReferenceSpace()) : [];
    handMeshes.visible = renderer.xr.isPresenting;
    quit.show(renderer.xr.isPresenting && O.quit !== null);
    if (quit.update(tips, false, dt, t)) exit();
    if (again.update(tips, false, dt, t)) { fadeTo(1, 0.4, () => { resetSession(); st.state = 'lineup'; st.nextWaveAt = elapsed + 3; fadeTo(0, 0.6); }); }

    const eyeLocal = _w.set(0, eyeY, 0);
    if (renderer.xr.isPresenting && frame) {
      const vp = frame.getViewerPose(renderer.xr.getReferenceSpace());
      if (vp) eyeLocal.set(vp.transform.position.x, vp.transform.position.y, vp.transform.position.z).add(rig.position);
      eyeLocal.y = eyeY; eyeLocal.x = 0; eyeLocal.z = 0;
    }
    const wv = w ? player.z - w.z : 99;
    hud.update(dt, t, {
      eye: eyeLocal, total: st.total + (st.state === 'ride' || st.state === 'popup' ? st.rideCash : 0), ridesLeft: RIDES - st.rides, rideCash: st.state === 'ride' || st.state === 'popup' || st.state === 'kick' ? st.rideCash : 0,
      riding: st.state === 'ride', tilt: player.tilt, wobble: player.wobble, crouch: controls.out.crouch,
      meter: st.state === 'paddle' ? st.catchK : null, meterLabel: 'MATCH THE WAVE',
      waveBehind: (st.state === 'lineup' || st.state === 'intro') && w && wv > 14 && wv < 60,
      janeHead: jane.head, camWorld: _cam,
    });

    // ---------- sound ----------
    let roar = 0;
    for (const v of sea.waves) {
      if (!v.active || !v.broke) continue;
      const k = Math.min(1, (t - v.tBreak) / 0.6) * v.fade;
      if (k > roar) { roar = k; audio.roarObj.position.set(v.xPeak + v.peel - 4, 1, v.z + 2); }
      if (!v.crashed) { v.crashed = true; audio.crash(); }
    }
    for (const v of sea.waves) if (!v.broke) v.crashed = false;
    audio.update(dt, { speed: player.v, riding: st.state === 'ride', roarLevel: roar, under: st.state === 'wipe' && t - st.since > 0.4, carve: player.carve });
  }

  // The orientation of a board on the water at (x, z): heading yaw, its up
  // along the surface's normal, plus a roll into the turn.
  const UP = new THREE.Vector3(0, 1, 0), _n = new THREE.Vector3(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
  function surfaceQuat(x, z, t, yaw, roll, out) {
    const d = 0.4;
    const hx = sea.heightAt(x + d, z, t) - sea.heightAt(x - d, z, t);
    const hz = sea.heightAt(x, z + d, t) - sea.heightAt(x, z - d, t);
    _n.set(-hx / (2 * d), 1, -hz / (2 * d)).normalize();
    out.setFromAxisAngle(UP, yaw);
    _q3.setFromAxisAngle(_v.set(0, 0, 1), roll);
    out.multiply(_q3);
    return out.premultiply(_q2.setFromUnitVectors(UP, _n));
  }

  // Splashes where your hands go into the water.
  function strokeSplash(side) {
    const p = holder.localToWorld(_v.set(side * 0.35, 0, -0.35));
    const y = sea.heightAt(p.x, p.z, elapsed);
    for (let i = 0; i < 14; i++) {
      spray.emit(p.x + (R() - 0.5) * 0.2, y + 0.02, p.z + (R() - 0.5) * 0.2, (R() - 0.5) * 1.2, 0.8 + R() * 1.6, (R() - 0.5) * 1.2, i % 4 ? 0.04 + R() * 0.03 : 0.25, i % 4 === 0, y);
    }
  }

  // Caught inside by the whitewater while paddling: under you go, and back
  // out to the lineup. It doesn't use up one of your waves.
  function endWash() {
    hud.message('CAUGHT INSIDE', 'Wait outside the whitewater', { color: COLORS.pink, now: elapsed, hold: 2 });
    st.state = 'wipe'; st.since = elapsed; st.wipeRoll = 1.2; st.rideCash = 0;
    audio.wipeout();
  }

  // Spray blown off the crest by the offshore breeze, the lip's spit as it
  // lands, and mist hanging over the whitewater.
  const sprayAcc = { lip: 0, crash: 0, mist: 0 };
  function waveSpray(dt, t) {
    for (const w of sea.waves) {
      if (!w.active || w.fade < 0.3) continue;
      const near = Math.abs(w.z - player.z) < 120;
      if (!near) continue;
      for (const dir of [1, -1]) {
        const peelX = w.xPeak + dir * w.peel;
        // Feathering crest: ahead of the peel, blown back over the wave.
        sprayAcc.lip += dt * (w.pre > 0.42 ? 110 : 0) * w.fade;
        while (sprayAcc.lip >= 1) {
          sprayAcc.lip -= 1;
          const x = peelX + dir * (R() * 26);
          const b = sea.stageAt(w, x), amp = sea.ampAt(w, x, b);
          if (b > 0.95 || amp < 0.3) continue;
          const y = H * amp * (b > 0.5 ? 1.05 : 0.9), z = w.z + 0.6;
          const mist = R() < 0.7;
          spray.emit(x, y, z, (R() - 0.5) * 0.6, 1.2 + R() * 2.2, -2.5 - R() * 3.5, mist ? 0.35 + R() * 0.4 : 0.03 + R() * 0.03, mist, 0);
        }
        if (!w.broke) continue;
        // Where the lip lands: explosions of spray and mist.
        sprayAcc.crash += dt * 160 * w.fade;
        while (sprayAcc.crash >= 1) {
          sprayAcc.crash -= 1;
          const x = peelX - dir * (5 + R() * 6), z = w.z + 4.5 + R() * 1.2;
          const mist = R() < 0.45;
          spray.emit(x, 0.2, z, (R() - 0.5) * 3, 3 + R() * 5.5, 1 + R() * 3, mist ? 0.6 + R() * 0.6 : 0.05 + R() * 0.06, mist, 0);
        }
        // Mist over the whitewater behind.
        sprayAcc.mist += dt * 50 * w.fade;
        while (sprayAcc.mist >= 1) {
          sprayAcc.mist -= 1;
          const x = peelX - dir * (8 + R() * 40), z = w.z + 2 + R() * 4;
          spray.emit(x, 0.8 + R(), z, (R() - 0.5), 0.6 + R(), 0.5 + R() * 2.5, 0.9 + R() * 0.8, true, 0);
        }
      }
    }
  }

  // ---------- Jane ----------
  function startJane(w) {
    jane.on = true; jane.wave = w;
    jane.x = player.x + 10; jane.X = 3; jane.phi = 0.35;
    jane.board.root.visible = true;
    if (jane.stand) jane.stand.visible = false;
  }
  function updateJane(dt, t) {
    // The float bobs where it's moored.
    const ry = sea.heightAt(RAFT.x, RAFT.z, t);
    jane.raft.position.set(RAFT.x, ry - 0.05, RAFT.z);
    jane.raft.rotation.set(Math.sin(t * 0.9) * 0.05, -2.6, Math.sin(t * 0.7 + 1) * 0.06);
    jane.head = _jh.set(RAFT.x, ry + 2.6, RAFT.z);
    if (!jane.on) return;
    const w = jane.wave;
    if (!w || !w.active) { jane.on = false; jane.board.root.visible = false; return; }
    // She rides the shoulder ahead of you, carving up and down the face.
    const front = w.xPeak + w.peel;
    const targetX = Math.max(player.x + 9, front + 9);
    const vx = clamp((targetX - jane.x) * 1.2 + 6.5, 3, 13);
    const X = 2.4 + 1.3 * Math.sin(t * 1.3);
    const dX = (X - jane.X);
    jane.X = X; jane.x += vx * dt;
    const phi = Math.atan2(dX / Math.max(dt, 1e-3) + 0.0, vx);
    jane.phi += (phi - jane.phi) * Math.min(1, dt * 4);
    const z = w.z + jane.X, y = sea.heightAt(jane.x, z, t);
    const root = jane.board.root;
    root.position.set(jane.x, y + 0.03, z);
    surfaceQuat(jane.x, z, t, Math.atan2(-Math.cos(jane.phi), -Math.sin(jane.phi)), -clamp(jane.phi - 0.3, -0.6, 0.6) * 0.5, root.quaternion);
    jane.head = _jh.set(jane.x, y + 2.2, z);
    if (w.z > BREAK_Z + 140) { jane.on = false; root.visible = false; }
  }
  const _jh = new THREE.Vector3();

  // ---------- fades ----------
  let fadeV = 0, fadeGoal = 0, fadeSpeed = 1, fadeDone = null;
  function fadeTo(v, sec, done = null) { fadeGoal = v; fadeSpeed = 1 / Math.max(0.05, sec); fadeDone = done; }
  function stepFade(dt) {
    if (fadeV !== fadeGoal) {
      fadeV = fadeGoal > fadeV ? Math.min(fadeGoal, fadeV + dt * fadeSpeed) : Math.max(fadeGoal, fadeV - dt * fadeSpeed);
      if (fadeV === fadeGoal && fadeDone) { const d = fadeDone; fadeDone = null; d(); }
    }
    if (st.state !== 'wipe') { fade.visible = fadeV > 0.001; fade.material.opacity = fadeV; }
  }

  function placeButtons() {
    holder.updateMatrixWorld(true);
    const head = holder.localToWorld(new THREE.Vector3(0, player.y + st.eye, 0));
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(holder.matrixWorld);
    if (O.quit !== null) quit.place(head, fwd, { angle: O.quit });
    again.place(head, fwd, { angle: 0, distance: 0.5, below: 0.3 });
  }

  // A rider for tests: paddles when a wave comes and steers to the middle of the face.
  function autopilot(input) {
    const w = incoming();
    if (st.state === 'paddle' || (st.state === 'lineup' && w && player.z - w.z < 14)) input.paddle = (O.debug && window.__pp) || (typeof O.autopilot === 'number' ? O.autopilot : 1.3);
    if (st.state === 'ride' && player.wave) {
      const s = sea.surfaceOn(player.wave, player.x, player.X);
      const want = s.hFrac < 0.45 ? -0.6 : s.hFrac > 0.75 ? 0.7 : 0;
      input.lean = clamp(want - player.wobble + (0.35 - player.phi) * 0.8, -1, 1);
      input.crouch = 0.6;
    }
  }

  function exit() {
    if (onExit) onExit();
  }

  const api = {
    ready, scene, camera, renderer, lookYaw: 0,
    get state() { return st.state; },
    debug: { st, player, jane, get sea() { return sea; } },
    start() {
      active = true; recalib = true;
      if (built) { resetSession(); placeButtons(); }
      audio && audio.start();
    },
    stop() { active = false; audio && audio.stop(); quit.show(false); },
    recenter() { recalib = true; },
    resize(w, h) { camera.aspect = w / h; camera.updateProjectionMatrix(); },
    // Advance the game by `seconds` without drawing (tests).
    simulate(seconds, stepSec = 1 / 30) { for (let s = 0; s < seconds; s += stepSec) { elapsed += stepSec; step(stepSec, null); stepFade(stepSec); } },
    frame(time, frame) {
      const dt = lastTime ? Math.min(1 / 30, Math.max(0, (time - lastTime) / 1000)) : 1 / 60;
      lastTime = time;
      if (!built) return;
      elapsed += dt;
      if (active) step(dt, frame);
      else { camera.getWorldPosition(_cam); sea.update(_cam, elapsed); scenery.update(_cam); updateJane(dt, elapsed); }
      stepFade(dt);
      const tone = renderer.toneMapping, exp = renderer.toneMappingExposure;
      renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
      renderer.render(scene, camera);
      renderer.toneMapping = tone; renderer.toneMappingExposure = exp;
    },
  };
  return api;
}

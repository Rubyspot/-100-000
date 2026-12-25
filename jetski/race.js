// The $100,000 jetski race, as a module: the race page runs it on its own,
// and the main experience runs it inside its own VR session when the player
// touches the floating jetski after the video.
//
// One lap of a tropical lagoon, about two minutes: a start straight, a long
// bend, a fast rock canal, a slalom between limestone stacks, a tighter
// canal and a jump back into the lagoon, with inflatable ramps on the way.
// Seagulls fly ahead and drop a trail of $100 bills along the racing line.
// Ride through them: each bill in a row is worth $250 more, up to $2,500,
// and the song's $100,000 comes with ease on a decent lap. Jane (her jetski
// scan) races you on her own jetski.
//
//   const race = createRace({ renderer, embedded, onExit, options });
//   await race.ready;       // assets loaded, world built, shaders compiled
//   race.start();           // sit the player on the jetski
//   race.frame(time, xrFrame);   // every frame while it runs (draws too)
import * as THREE from 'three';
import { createSky, SUN_DIR, HAZE_COLOR } from './sky.js';
import { createOcean } from './ocean.js';
import { buildWorld, loadWorldTextures, YELLOW, RAMP_LEN } from './world.js';
import { Craft, bumpCrafts } from './craft.js';
import { loadJetski, makeJetski, makeGloves, makeJaneRider, makeSimpleRider, SEAT, JET_BLACK, JET_PINK } from './models.js';
import { createWake, createSpray, createStreaks, createConfetti } from './effects.js';
import { Sfx } from './sfx.js';
import { createControls } from './controls.js';
import { createHud, loadFonts, money, clock, COLORS } from './hud.js';
import { loadGullAssets, createGulls, MAX_COMBO, STEP_VALUE } from './gulls.js';
import { createTime, createVisor, wakeHeight } from './feel.js';
import { createHaptics } from '../haptics.js';
import { createHands } from '../hands.js';
import { createQuitButton } from '../quit-button.js';

export const GOAL = 100000;
const START_BACK = 12;     // the grid is this far before the start arch, metres
const TRACKS = ['indecision-let-that-go.mp3', 'seagulls-love-too.mp3', 'on-my-own.mp3'].map((f) => new URL('./audio/' + f, import.meta.url).href);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = THREE.MathUtils.clamp;

export function createRace({ renderer, embedded = false, onExit = null, options = {} }) {
  const O = {
    autopilot: false,      // true, 'wander' or 'sloppy': rides by itself, for testing
    chase: false, map: 0,  // flat previews from behind (or 'jane': looking at her) and from above
    look: null,            // flat preview: pitch of the rider's view, radians
    at: null,              // start at this control point (testing)
    debug: false, music: true, vignette: true, splat: true, streaks: true,
    heave: 1,              // 0 keeps the rider's view at a fixed height
    below: SEAT.below, ahead: SEAT.ahead, riser: SEAT.riser,
    steer: 1.3,            // how strongly the hands steer (1 = full lock at a 35 degree turn of the fist)
    bill: 0.9,             // width of a bill, metres
    throttle: 'right',     // which hand is the throttle: 'right' or 'any'
    quit: 95,              // Quit this many degrees right of the heading (null: none)
    back: 65,              // in the headset, Back this many degrees right of the heading, beside Quit (null: on the bar)
    exposure: 1.0,
    slowmo: true, drops: true, wakes: true, buzz: true,   // how it feels (feel.js)
    ...options,
  };

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 6000);
  // The holder follows the player's jetski (position, heading, and a
  // smoothed height). The rig inside it is the XR reference space, placed so
  // the player's head is where a rider's would be. The view never pitches or
  // rolls with the hull.
  const holder = new THREE.Group();
  const rig = new THREE.Group();
  scene.add(holder); holder.add(rig); rig.add(camera);
  // Hands that look like hands, and the way out of the whole experience: the
  // opening's hand meshes and Quit button (hands.js, quit-button.js), so the
  // race has the same ones. A hand on a grip is drawn closed round it. Quit
  // stands 95 degrees to the right of the jetski's heading, within reach a
  // little below the eyes, and rides along.
  const handMeshes = createHands({ parent: rig });
  const quit = createQuitButton();
  holder.add(quit.root);
  const listener = new THREE.AudioListener();
  camera.add(listener);
  scene.fog = new THREE.FogExp2(HAZE_COLOR.getHex(), 0.0019);
  // Sunset: lilac sky light from above, dark violet from the water, a low
  // orange sun.
  scene.add(new THREE.HemisphereLight(0xa99be0, 0x40324a, 1.1));
  const sun = new THREE.DirectionalLight(0xffa868, 2.6);
  sun.position.copy(SUN_DIR).multiplyScalar(100);
  scene.add(sun);
  // The ride's own clock (it slows down over a ramp), the drops on the
  // player's visor and the buzz in the controllers.
  const ride = createTime({ on: O.slowmo });
  const visor = createVisor(camera, { on: O.drops });
  const haptics = createHaptics(renderer);
  const buzz = O.buzz ? haptics : { pulse() {}, both() {}, pattern() {}, rumble() {}, stop() {} };

  // Filled in by build().
  let sky, world, ocean, course, hud, gulls, controls, sfx, spray, confetti, streaks, spark = null;
  const player = { craft: new Craft(), ski: null, wake: null, gloves: null };
  const jane = { craft: new Craft(), ski: null, wake: null, rider: null };
  const layout = { grips: [new THREE.Vector3(), new THREE.Vector3()], pivot: new THREE.Vector3(), fit: new THREE.Vector3() };
  let eyeY = 1.5;
  let built = false, active = false, backAside = false;

  const race = {
    state: 'off', clock: 0, countdown: 0, lastBeep: 9, dist: -START_BACK, idx: 0, lat: 0, off: 0, finish: null, rank: 2,
    barkAt: -99, msgUntil: 0, doneAt: 0, readyAt: 0, stuck: 0, lost: 0, wrong: 0, gateNext: 1, goalHit: false, halfHit: false, maxHit: false, moreHit: 1,
    hits: 0, airPeak: 0, wasRamp: false, result: null, shown: false, lastCanal: false, greeted: false, shift: 0, noGas: 0,
    duel: false, beatAt: 0, onWake: false, wasSlow: false,
  };
  const ai = { dist: -START_BACK, idx: 0, lat: 0, off: 0, finish: null, side: 0 };
  // elapsed: the ride's time (slowed over the ramps); wall: the player's.
  let elapsed = 0, wall = 0, lastTime = 0, calibrated = false, calibAt = 0, viewY = -0.2, fadeV = 0, fadeTo = 0, scrape = 0, slapCool = 0, missCool = 0;
  let engineP = null, engineJ = null, pannerJ = null, audioOn = false;
  let frames = 0, fpsT = 0, fps = 0, skipRender = false, exiting = false, pendingReset = false;

  // ---------- build ----------

  const ready = (async () => {
    const fontP = loadFonts();
    const sparkP = O.splat ? import('@sparkjsdev/spark').catch(() => null) : Promise.resolve(null);
    const [font, , , textures] = await Promise.all([fontP, loadJetski(), loadGullAssets(), loadWorldTextures()]);
    sky = createSky(renderer);
    world = buildWorld({ sky, font, textures });
    course = world.course;
    ocean = createOcean({ sky, landTexture: world.landTexture, landBounds: world.landBounds, landDist: world.landDist });
    scene.add(sky.dome, world.group, ocean.mesh);
    scene.environment = sky.env;

    player.ski = makeJetski(YELLOW, sky.env, { riser: O.riser, below: O.below, ahead: O.ahead, accent: JET_BLACK });
    jane.ski = makeJetski(JET_PINK, sky.env, { riser: 0, accent: 0xffffff }); // the stock bar: her scan's hands are at its height
    player.gloves = makeGloves(player.ski);
    scene.add(player.ski.root, jane.ski.root);
    eyeY = player.ski.eye.y;
    const bar = player.ski.bar.position, gx = player.ski.grips[1].position.x;
    layout.pivot.copy(bar);
    layout.grips[0].set(-gx, bar.y, bar.z);
    layout.grips[1].set(gx, bar.y, bar.z);

    // Jane: her jetski scan riding hers, or simple shapes if it can't load.
    const sparkLib = await sparkP;
    if (sparkLib) {
      try {
        spark = new sparkLib.SparkRenderer({ renderer, maxStdDev: 2.4 });
        spark.blurAmount = 0.1; // Jane's scan is Postshot's anti-aliased kind (as in the room)
        scene.add(spark);
        jane.rider = makeJaneRider(jane.ski, sparkLib.SplatMesh);
        jane.rider.ready.catch(() => { jane.rider.stand.removeFromParent(); makeSimpleRider(jane.ski); });
      } catch { spark = null; }
    }
    if (!jane.rider) makeSimpleRider(jane.ski);

    sfx = new Sfx(listener);
    sfx.loadRecorded().catch(() => {});
    await sfx.loadEngine(); // a small module; the engines made at the start use it
    player.wake = createWake(scene, ocean);
    jane.wake = createWake(scene, ocean);
    spray = createSpray(scene, sky.uniforms.sunColor.value, SUN_DIR);
    confetti = createConfetti(scene);
    streaks = O.streaks ? createStreaks(holder) : null;
    controls = createControls({ renderer, holder, rig, options: { gain: O.steer, throttleHand: O.throttle } });
    hud = createHud({ holder, camera, font, eyeY, embedded, goal: GOAL, maxCombo: MAX_COMBO });
    hud.attach(player.ski);
    holder.updateMatrixWorld(true);
    if (O.quit !== null) quit.place(holder.localToWorld(new THREE.Vector3(0, eyeY, 0)), new THREE.Vector3(0, 0, -1).transformDirection(holder.matrixWorld), { angle: O.quit });
    await handMeshes.ready;
    gulls = createGulls({ scene, world, ocean, sky, listener, billWidth: O.bill, onPickup, onMiss });
    built = true;
    resetRace();
    race.state = 'off';

    // Compile the shaders and upload the buffers now, not on the first frame in the headset.
    const tone = renderer.toneMapping, exp = renderer.toneMappingExposure;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = O.exposure;
    // (The hands and Quit are hidden until the headset is on; shown for this.)
    const unseen = [...handMeshes.group.children, quit.root];
    for (const o of unseen) o.visible = true;
    try { await renderer.compileAsync(scene, camera); } catch { /* compiled on first use instead */ }
    for (const o of unseen) o.visible = false;
    if (embedded && !renderer.xr.isPresenting) {
      const size = renderer.getSize(new THREE.Vector2());
      renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1);
      try { placeAll(0); renderer.render(scene, camera); } catch { /* first frame does it */ }
      renderer.setScissorTest(false); renderer.setScissor(0, 0, size.x, size.y);
    }
    renderer.toneMapping = tone; renderer.toneMappingExposure = exp;
    return api;
  })();

  // ---------- race state ----------

  const idxAt = (dist) => ((Math.round(dist / course.step) % course.SAMPLES) + course.SAMPLES) % course.SAMPLES;

  function resetRace() {
    let d0 = -START_BACK;
    if (O.at !== null) d0 = course.idxOfCp(O.at) * course.step;
    const i = idxAt(d0), p = course.pts[i], t = course.tans[i], r = course.rights[i];
    const yaw = Math.atan2(-t.x, -t.z);
    player.craft.reset(p.x - r.x * 3.4, p.z - r.z * 3.4, yaw);
    jane.craft.reset(p.x + r.x * 3.4, p.z + r.z * 3.4, yaw);
    for (const c of [player.craft, jane.craft]) c.y = ocean.heightAt(c.x, c.z, elapsed) - 0.2;
    player.craft.thrustScale = 1; jane.craft.thrustScale = 1;
    Object.assign(race, {
      state: 'ready', clock: 0, dist: d0, idx: i, finish: null, rank: 2, readyAt: elapsed, stuck: 0, lost: 0, wrong: 0,
      goalHit: false, halfHit: false, maxHit: false, moreHit: 1, hits: 0, airPeak: 0, wasRamp: false, msgUntil: 0, barkAt: elapsed - 4,
      result: null, shown: false, lastCanal: false, greeted: false, shift: 0, noGas: 0, duel: false, onWake: false, wasSlow: false,
    });
    ride.reset(); visor.clear();
    race.gateNext = world.gates.findIndex((g, n) => n > 0 && g.idx * course.step > d0);
    if (race.gateNext < 0) race.gateNext = world.gates.length;
    Object.assign(ai, { dist: d0, idx: i, finish: null, side: 0 });
    viewY = player.craft.y;
    layout.fit.set(0, 0, 0);
    player.wake.reset(); jane.wake.reset();
    gulls.reset(elapsed);
    controls.release();
    hud.results(null, elapsed);
    hud.panel('');
    exiting = false;
    if (O.at !== null && O.autopilot) race.state = 'race';
  }

  function bark(text, force = false) {
    if (!force && elapsed - race.barkAt < 6) return false;
    race.barkAt = elapsed;
    hud.say(text, elapsed);
    return true;
  }
  const pick = (list) => list[(Math.random() * list.length) | 0];

  function onPickup(b, value) {
    const s = gulls.state, pc = player.craft;
    sfx.pickup(s.combo, b.gold);
    hud.pop('+' + money(value), b.gold ? COLORS.mint : s.combo >= MAX_COMBO ? COLORS.yellow : COLORS.cream);
    confetti.burst(b.pos.x, b.pos.y, b.pos.z, b.gold ? 46 : 7, b.gold ? 5 : 2.4, pc.vx * 0.8, pc.vz * 0.8);
    pc.thrustScale = 1 + 0.012 * s.combo;
    if (b.gold) buzz.pattern([[0, 0.8, 60], [110, 1, 130]]); else buzz.both(0.18 + 0.03 * s.combo, 24);
    if (b.gold) { ride.gold(); pc.boost = Math.max(pc.boost, 1.6); sfx.boost(); bark(pick(['Golden! Ten grand, just like that!', 'Ooh, the gold one!']), true); }
    if (s.combo >= MAX_COMBO && !race.maxHit) {
      race.maxHit = true; race.msgUntil = elapsed + 1.6;
      hud.panel('CRISPY x10!', `Every bill is ${money(STEP_VALUE * MAX_COMBO)} now`, { color: COLORS.pink });
      sfx.chime(5);
    }
    if (!race.halfHit && s.money >= GOAL / 2) { race.halfHit = true; bark('Halfway to a hundred grand. Keep flowing!', true); }
    // The song's line: "Blessings to me, a hundred thousand, it happened with ease."
    if (!race.goalHit && s.money >= GOAL) {
      race.goalHit = true; race.msgUntil = elapsed + 2.8;
      hud.panel('$100,000!', 'It happened with ease', { color: COLORS.yellow });
      sfx.fanfare(true);
      confetti.burst(pc.x, pc.y + 2.2, pc.z, 90, 7, pc.vx, pc.vz);
      bark('Blessings to you! A hundred thousand!', true);
    }
    const more = Math.floor(s.money / GOAL);
    if (more >= 2 && more > race.moreHit) {
      race.moreHit = more;
      bark(more === 2 ? 'Two hundred grand?! Abundance never dries out!' : 'Okay, save some for the seagulls!', true);
      sfx.chime(6);
    }
  }
  function onMiss() {
    if (missCool > 0) return;
    missCool = 1.5;
    sfx.miss();
    if (gulls.state.combo <= 2) bark(pick(['Follow the bills, they show the way!', 'The gulls are dropping money. Take it!']));
  }

  // ---------- seating ----------

  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _cam = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const head = { pos: new THREE.Vector3(), ok: false };
  // Put the player's head where the rider's is, facing along the jetski.
  function calibrate(xrFrame) {
    if (!readHead(xrFrame)) return false;
    // Heading from the head's right-hand direction, which stays level when looking down at the bar.
    const right = _a.set(1, 0, 0).applyQuaternion(_q);
    const yaw = Math.atan2(-right.z, right.x);
    rig.rotation.set(0, -yaw, 0);
    _b.set(head.pos.x, 0, head.pos.z).applyAxisAngle(UP, -yaw);
    rig.position.set(-_b.x, eyeY - head.pos.y, -_b.z);
    rig.updateMatrix();
    layout.fit.set(0, 0, 0);
    calibrated = true; calibAt = elapsed;
    return true;
  }
  function readHead(xrFrame) {
    head.ok = false;
    try {
      const ref = renderer.xr.getReferenceSpace();
      const pose = xrFrame && ref ? xrFrame.getViewerPose(ref) : null;
      if (!pose) return false;
      const p = pose.transform.position, o = pose.transform.orientation;
      head.pos.set(p.x, p.y, p.z); _q.set(o.x, o.y, o.z, o.w);
      head.ok = true;
    } catch { head.ok = false; }
    return head.ok;
  }

  // ---------- simulation ----------

  const env = {
    t: 0,
    surface: (x, z) => ocean.heightAt(x, z, env.t),
    rampHeight: (x, z) => world.rampHeight(x, z),
  };
  // The player's sea has Jane's wake in it too.
  const envPlayer = {
    surface: (x, z) => ocean.heightAt(x, z, env.t) + (O.wakes ? wakeHeight(jane.wake.points, x, z) : 0),
    rampHeight: env.rampHeight,
  };

  function advance(state, c) {
    const n = course.nearest(c.x, c.z, state.idx, 60);
    let delta = n.idx - state.idx;
    if (delta > course.SAMPLES / 2) delta -= course.SAMPLES;
    if (delta < -course.SAMPLES / 2) delta += course.SAMPLES;
    state.idx = n.idx; state.dist += delta * course.step; state.lat = n.lat; state.off = n.dist;
  }

  // The ramp a rider at sample i is heading into: its middle is this many
  // metres ahead (one just passed counts, down to -10 m).
  const nextRamp = { ramp: null, d: Infinity };
  function rampAhead(i) {
    nextRamp.ramp = null; nextRamp.d = Infinity;
    for (const rp of world.ramps) {
      let d = (rp.idx - i) % course.SAMPLES;
      if (d < 0) d += course.SAMPLES;
      if (d > course.SAMPLES / 2) d -= course.SAMPLES;
      d *= course.step;
      if (d > -10 && d < nextRamp.d) { nextRamp.d = d; nextRamp.ramp = rp; }
    }
    return nextRamp;
  }

  // Steer a craft along the racing line (Jane, and the autopilot used in
  // tests): aim at a point ahead on the line, and close the sideways gap.
  // From 30 m before a ramp's foot to its lip, aim at the middle of its lip
  // instead, so the ramp is taken in the middle and not on its side tubes.
  function follow(c, state, lat, gain = 2.6) {
    const look = 6 + c.speed * 0.5;
    const i = idxAt(state.dist + look);
    const p = course.pts[i], r = course.rights[i];
    let tx = p.x + r.x * (course.lineLat[i] + lat), tz = p.z + r.z * (course.lineLat[i] + lat);
    let cross = state.lat - (course.lineLat[state.idx] + lat);
    const { ramp, d } = rampAhead(state.idx);
    if (ramp && d - RAMP_LEN / 2 < 30 && d + RAMP_LEN / 2 > 2) {
      const side = clamp(lat, -1.4, 1.4);
      tx = ramp.start.x + ramp.t.x * RAMP_LEN + ramp.r.x * side; tz = ramp.start.z + ramp.t.z * RAMP_LEN + ramp.r.z * side;
      cross = 0;
    }
    const rel = wrapAngle(Math.atan2(-(tx - c.x), -(tz - c.z)) - c.yaw);
    return clamp(rel * gain + clamp(cross, -4, 4) * 0.09 - c.yawRate * 0.28, -1, 1);
  }

  function aiControls(dt) {
    const c = jane.craft, pc = player.craft;
    advance(ai, c);
    if (race.state !== 'race' && race.state !== 'done') return { throttle: 0, steer: 0 };
    // Give the player room when side by side, and from further back and wider
    // once the player has finished and sits on the line.
    const i = ai.idx, r = course.rights[i];
    const dx = pc.x - c.x, dz = pc.z - c.z;
    const parked = race.state === 'done';
    let side = 0;
    // (Near a ramp she keeps to her half of it, clear of its side tubes.)
    const room = rampAhead(i).d < 40 ? 1.4 : Math.min(parked ? 3.2 : 2.2, Math.max(0, course.half[i] - 4));
    if (Math.hypot(dx, dz) < (parked ? 26 : 9)) side = (dx * r.x + dz * r.z > 0 ? -1 : 1) * room;
    ai.side += (side - ai.side) * Math.min(1, dt * 1.5);
    let throttle = 1;
    c.thrustScale = 0.97;
    if (ai.finish !== null) throttle = 0.3;
    else {
      // Rubber band: she waits when she gets ahead, and digs in when far behind,
      // so the race stays close and a tidy lap beats her.
      const gap = ai.dist - race.dist;
      if (gap > 30) throttle = 0.72;
      else if (gap > 12) throttle = 0.88;
      else if (gap < -60) c.thrustScale = 1.3;
      else if (gap < -25) c.thrustScale = 1.15;
    }
    return { throttle, steer: follow(c, ai, ai.side, 2.8) };
  }

  const drive = { throttle: 0, steer: 0 };
  function physics(dt, input) {
    env.t = elapsed;
    const pc = player.craft, jc = jane.craft;
    const racing = race.state === 'race';
    drive.throttle = racing ? input.throttle : 0;
    drive.steer = input.steer;
    if (race.state === 'done') { drive.throttle = elapsed - race.doneAt < 2 ? 0.35 : 0; drive.steer = follow(pc, race, 0); }
    else if (O.autopilot && racing) {
      // 'wander' drifts off the line and back like a first-time rider; 'sloppy' weaves into walls.
      const wander = O.autopilot === 'wander' ? 3.6 * (Math.sin(elapsed * 0.31) + 0.6 * Math.sin(elapsed * 0.83 + 1)) : 0;
      drive.throttle = 1; drive.steer = follow(pc, race, wander, O.autopilot === 'wander' ? 1.8 : 2.6);
      if (O.autopilot === 'sloppy') drive.steer = clamp(drive.steer + Math.sin(elapsed * 1.1) * 0.9, -1, 1);
    }
    pc.step(dt, drive, envPlayer);
    jc.step(dt, aiControls(dt), env);
    const b = bumpCrafts(pc, jc);
    if (b > 2) { sfx.thud(b, null); buzz.both(Math.min(1, 0.3 + b * 0.1), 80); if (racing) bark(pick(['Hey! Watch my paint!', 'Bumper boats? Okay!'])); }

    const hit = world.collide(pc, dt);
    scrape = hit.scrape * (hit.hit > 0 || world.landDist(pc.x, pc.z) < 1.3 ? 1 : 0);
    if (hit.hit > 1.6) {
      sfx.thud(hit.hit, null);
      buzz.both(Math.min(1, 0.35 + hit.hit * 0.1), 90 + Math.min(120, hit.hit * 14));
      if (hit.hit > 3) visor.splash(5);
      spray.burst(pc.x, ocean.heightAt(pc.x, pc.z, elapsed) + 0.3, pc.z, Math.min(3, hit.hit * 0.4));
      if (racing) {
        race.hits++;
        gulls.knock();
        pc.thrustScale = 1 + 0.012 * gulls.state.combo;
        if (hit.hit > 4.5) bark(pick(course.walled[race.idx] ? ['Rocks are hard, huh?', 'That canal bites!'] : ['Watch the rocks!', 'Careful, that island was there first.']));
      }
    }
    world.collide(jc, dt);

    // Buoys, pool floats, the gates' floats and the ramps' side tubes.
    const knock = world.bump(pc, ocean.heightAt(pc.x, pc.z, elapsed));
    if (knock.hit > 1) {
      const w = ocean.heightAt(knock.x, knock.z, elapsed);
      sfx.bonk(knock.hit, knock.kind, null);
      buzz.both(Math.min(1, 0.25 + knock.hit * 0.09), 70);
      spray.burst(knock.x, w + 0.25, knock.z, Math.min(2.2, 0.3 + knock.hit * 0.25));
      if (racing && knock.hit > (knock.kind === 'buoy' || knock.kind === 'float' ? 5 : 3.5)) {
        race.hits++;
        gulls.knock();
        pc.thrustScale = 1 + 0.012 * gulls.state.combo;
        bark(pick({ buoy: ['Buoys are not bumpers!', 'Bonk!'], float: ['Sorry, flamingo!', 'Mind the pool toys!'], gate: ['Through the arch, not into it!'], ramp: ['Hit the ramp head on!'] }[knock.kind] || ['Oops!']));
      }
    }
    const jKnock = world.bump(jc, ocean.heightAt(jc.x, jc.z, elapsed));
    if (jKnock.hit > 2) sfx.bonk(jKnock.hit, jKnock.kind, _a.set(jKnock.x, ocean.heightAt(jKnock.x, jKnock.z, elapsed), jKnock.z));

    // Ramps: a boing off the lip, a splash and maybe a boost on the way down.
    const onRamp = world.rampHeight(pc.x, pc.z) > -1e3;
    if (race.wasRamp && !onRamp && pc.speed > 7) {
      sfx.boing();
      buzz.both(0.75, 70);
      // A real jump: time slows while the jetski hangs in the air, with the
      // water off its hull hanging round it.
      if (racing && O.slowmo && pc.speed > 13 && pc.vy > 1.8) { ride.leap(); sfx.slowIn(); shedWater(pc); }
    }
    race.wasRamp = onRamp;
    // Over the ridges of Jane's wake.
    const ridge = O.wakes && !pc.airborne && pc.speed > 7 ? wakeHeight(jane.wake.points, pc.x, pc.z) : 0;
    if (ridge > 0.09 && !race.onWake) { race.onWake = true; sfx.slap(0.5 + ridge * 2); buzz.both(0.2 + ridge, 30); if (Math.random() < 0.6) visor.splash(1, 0.035); }
    else if (ridge < 0.03) race.onWake = false;
    // In the rooster tail behind her.
    {
      const dx = pc.x - jc.x, dz = pc.z - jc.z, sn = Math.sin(jc.yaw), cs = Math.cos(jc.yaw);
      const behind = dx * sn + dz * cs, aside = Math.abs(dx * cs - dz * sn);
      if (behind > 2.2 && behind < 9 && aside < 1.5 && jc.speed > 8 && jc.wet > 0 && Math.random() < dt * 9) visor.splash(1 + (Math.random() * 2 | 0), 0.045);
    }
    if (pc.airborne) race.airPeak = Math.max(race.airPeak, pc.airTime);
    slapCool -= dt;
    for (const c of [pc, jc]) {
      if (c === pc && c.landing > 0.35 && c.landing < 1.5 && slapCool < 0) { sfx.slap(c.landing); buzz.both(0.12 + c.landing * 0.2, 26); slapCool = 0.18; }
      if (c.landing < 1.5) continue;
      const w = ocean.heightAt(c.x, c.z, elapsed);
      sfx.splash(c.landing, c === pc ? null : _a.set(c.x, w, c.z));
      spray.burst(c.x, w + 0.1, c.z, c.landing);
      if (c === pc) {
        ride.land();
        buzz.both(Math.min(1, 0.4 + c.landing * 0.12), 70 + Math.min(110, c.landing * 18));
        visor.splash(Math.min(11, 1 + c.landing * 1.7), 0.03 + Math.min(0.03, c.landing * 0.006));
        if (race.airPeak > 0.8 && racing) {
          pc.boost = Math.max(pc.boost, 0.7 + Math.min(1.1, race.airPeak - 0.8));
          sfx.boost();
          bark(pick(race.airPeak > 1.3 ? ['Whoa! Big air!', 'You can fly?!'] : ['Nice jump!', 'Stuck the landing!']));
        }
        race.airPeak = 0;
      }
    }

    advance(race, pc);
    if (!racing) return;
    // Gates chime as you ride through them.
    const g = world.gates[race.gateNext];
    if (g && race.dist >= g.idx * course.step) {
      if (Math.abs(race.lat) < g.half + 1.5) sfx.gate();
      race.gateNext++;
    }
    // Stuck on a rock, lost at sea or facing the wrong way.
    race.stuck = drive.throttle > 0.5 && pc.speed < 1.3 ? race.stuck + dt : 0;
    race.lost = race.off > 80 ? race.lost + dt : 0;
    const t = course.tans[race.idx];
    const along = -Math.sin(pc.yaw) * t.x - Math.cos(pc.yaw) * t.z;
    race.wrong = along < -0.35 && pc.speed > 4 ? race.wrong + dt : 0;
    if (race.stuck > 3.5 || race.lost > 5) respawn();
  }
  // Water off the hull as it leaves a ramp: it flies along with the jetski,
  // so in slow motion the drops hang around the rider.
  function shedWater(c) {
    const R = Math.random, fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
    for (let n = 0; n < 90; n++) {
      const side = R() < 0.5 ? -1 : 1, along = -1.5 + R() * 3.4, k = 0.86 + R() * 0.2;
      spray.emit(c.x + fx * along + rx * side * (0.45 + R() * 0.3), c.y + 0.1 + R() * 0.35, c.z + fz * along + rz * side * (0.45 + R() * 0.3),
        c.vx * k + rx * side * (0.3 + R() * 1.5), c.vy * (0.75 + R() * 0.5) + R() * 1.2, c.vz * k + rz * side * (0.3 + R() * 1.5), 0.016 + R() * R() * 0.045, false, -1);
    }
  }

  function respawn() {
    const i = race.idx, p = course.pts[i], t = course.tans[i], r = course.rights[i], lat = course.lineLat[i];
    player.craft.reset(p.x + r.x * lat, p.z + r.z * lat, Math.atan2(-t.x, -t.z));
    player.craft.y = ocean.heightAt(player.craft.x, player.craft.z, elapsed) - 0.2;
    player.craft.thrustScale = 1 + 0.012 * gulls.state.combo;
    race.stuck = 0; race.lost = 0;
    fadeV = 1; fadeTo = 0;
    player.wake.reset();
    bark('Back on the line. Go go go!', true);
  }

  // ---------- one frame ----------

  function placeAll(dt) {
    const pc = player.craft, jc = jane.craft, ps = player.ski, js = jane.ski;
    ps.root.position.set(pc.x, pc.y, pc.z);
    ps.root.rotation.y = pc.yaw;
    ps.body.rotation.set(pc.pitch, 0, pc.lean * 0.35, 'YXZ');
    ps.bar.rotation.y = pc.steer * 0.42;
    js.root.position.set(jc.x, jc.y, jc.z);
    js.root.rotation.y = jc.yaw;
    js.body.rotation.set(jc.pitch, 0, jc.lean, 'YXZ');
    js.bar.rotation.y = jc.steer * 0.35;
    // The view follows the hull's height (jumps included) without its jitter.
    const rest = -0.2;
    viewY += (rest + (pc.y - rest) * O.heave - viewY) * Math.min(1, dt * 14);
    holder.position.set(pc.x, viewY, pc.z);
    holder.rotation.y = pc.yaw;
  }

  // A hand that holds a grip is drawn on it: moved so the hole in its fist
  // (the middle of the middle finger's joints) is on the grip, wherever the
  // bar is with the hull's pitch, roll and steering. It slides on and off.
  const fitStep = new THREE.Vector3(), _hole = new THREE.Vector3(), _grip = new THREE.Vector3(), _rigInv = new THREE.Quaternion();
  const snaps = [{ k: 0, to: new THREE.Vector3() }, { k: 0, to: new THREE.Vector3() }];
  const FIST_HOLE = [11, 12, 13, 14], PINCH_HOLE = [4, 9]; // joints: middle finger; thumb and index tips
  function seatHands(dt) {
    if (!handMeshes.loaded) return;
    holder.updateWorldMatrix(true, false);
    _rigInv.copy(rig.quaternion).invert();
    for (const h of controls.hands) {
      const sn = snaps[h.index], on = h.seen && h.grabbing;
      sn.k = on ? Math.min(1, sn.k + dt / 0.12) : Math.max(0, sn.k - dt / 0.15);
      if (on) {
        // (A pinch holds it between the thumb and index fingertips.)
        const ids = h.closed || !h.pinching ? FIST_HOLE : PINCH_HOLE;
        _hole.set(0, 0, 0);
        for (const j of ids) _hole.x += h.joints[j * 3], _hole.y += h.joints[j * 3 + 1], _hole.z += h.joints[j * 3 + 2];
        _hole.multiplyScalar(1 / ids.length).add(fitStep); // where it is drawn (the rig moved by fitStep since)
        player.ski.grips[h.index].getWorldPosition(_grip);
        sn.to.copy(holder.worldToLocal(_grip)).sub(_hole).applyQuaternion(_rigInv);
      }
      const k = sn.k * sn.k * (3 - 2 * sn.k);
      handMeshes.offset[h.side].copy(sn.to).multiplyScalar(k);
    }
  }

  function frame(time, xrFrame) {
    const dt = lastTime ? clamp((time - lastTime) / 1000, 0.0005, 1 / 30) : 1 / 72;
    lastTime = time;
    if (!built) return;
    // dt and wall are the player's time; rdt and now the ride's, which run
    // slower over a ramp.
    const rdt = ride.step(dt);
    wall += dt; elapsed += rdt;
    const now = elapsed;
    frames++; fpsT += dt;
    if (fpsT >= 0.5) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
    const xr = renderer.xr.isPresenting;
    const pc = player.craft, jc = jane.craft;

    // Seat the player. Before the ride starts, follow them if they shift or sit down.
    if (xr) {
      if (!calibrated) calibrate(xrFrame);
      else if (race.state === 'ready' && now - calibAt > 1 && readHead(xrFrame) && !controls.input.riding) {
        rig.updateMatrix();
        const h = _a.copy(head.pos).applyMatrix4(rig.matrix);
        const far = Math.hypot(h.x, h.z) > 0.3 || Math.abs(h.y - eyeY) > 0.22;
        race.shift = far ? (race.shift || 0) + dt : 0;
        if (race.shift > 0.8) { race.shift = 0; calibrate(xrFrame); }
      } else if (race.state !== 'ready' && readHead(xrFrame)) {
        // Sat down or stood up in the middle of the ride: the seat follows,
        // eased in like the bar's fit. Leaning into a turn is not enough to move it.
        rig.updateMatrix();
        const h = _a.copy(head.pos).applyMatrix4(rig.matrix).add(layout.fit);
        const far = Math.abs(h.y - eyeY) > 0.3 || Math.hypot(h.x, h.z) > 0.45;
        race.shift = far ? (race.shift || 0) + dt : 0;
        if (race.shift > 1.5) { race.shift = 0; layout.fit.x -= h.x; layout.fit.y += eyeY - h.y; layout.fit.z -= h.z; }
      }
    } else {
      calibrated = true;
      rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
    }

    const input = controls.update(dt, wall, xrFrame, layout, race.state === 'ready' || race.state === 'countdown');
    // Ease in the shift that brings the bar to the hand.
    fitStep.set(0, 0, 0);
    if (layout.fit.lengthSq() > 1e-8) {
      fitStep.copy(layout.fit).multiplyScalar(Math.min(1, dt * 10));
      rig.position.add(fitStep); layout.fit.sub(fitStep);
    }
    // The yellow dots and gloves only stand in if the hand meshes can't load.
    const meshes = handMeshes.loaded;
    if (meshes) for (const h of controls.hands) h.dots.visible = false;
    player.gloves[0].visible = input.gripL && !meshes; player.gloves[1].visible = input.gripR && !meshes;

    // State machine.
    if (race.state === 'ready') {
      hud.gripHint(xr && !input.riding);
      if (now > race.msgUntil) {
        if (xr && (input.handsSeen || input.device === 'hands')) hud.panel('GRAB THE BAR', 'Sit down and make a fist on a grip. The right hand is the throttle.', { size: 120 });
        else if (xr) hud.panel('GRAB THE BAR', 'Sit down. Hands: fists on the grips, the right one is the throttle. Controllers: right trigger.', { size: 120 });
        else hud.panel('PRESS SPACE', 'W or ↑ go · A / D or ← → steer', { size: 120 });
      }
      if (!race.greeted && now - race.readyAt > 1.2) { race.greeted = true; bark('Follow the gulls and grab the cash!', true); }
      if ((input.engaged || O.autopilot) && calibrated && now - race.readyAt > 0.6) {
        race.state = 'countdown'; race.countdown = 3; race.lastBeep = 4;
        hud.gripHint(false);
        if (O.music) sfx.restartMusic();
      }
    } else if (race.state === 'countdown') {
      race.countdown -= rdt;
      const n = Math.ceil(race.countdown);
      if (n < race.lastBeep) { race.lastBeep = n; sfx.beep(n <= 0); buzz.both(n <= 0 ? 1 : 0.35, n <= 0 ? 260 : 60); }
      if (race.countdown <= 0) {
        race.state = 'race'; race.clock = 0; race.msgUntil = now + 0.9;
        hud.panel('GO!', '', { color: COLORS.pink });
        confetti.burst(pc.x - Math.sin(pc.yaw) * 6, pc.y + 3, pc.z - Math.cos(pc.yaw) * 6, 60, 6);
      } else hud.panel(String(n), n === 3 ? (xr ? 'Right fist is the throttle' : 'Ride through the bills') : n === 2 ? (xr ? 'Turn a fist to steer, one hand is enough' : 'Follow the gulls') : 'Catch $100,000!');
    } else if (race.state === 'race') {
      race.clock += rdt;
      // Sitting still with no throttle (holding on with the left hand only, say).
      race.noGas = xr && input.throttle < 0.05 && pc.speed < 5 ? race.noGas + dt : 0;
    }
    // Back, from the start line to the finish (the results have their own):
    // held for a second and a half, it leaves the ride. In the headset it
    // stands on the right beside Quit, away from the hands on the grips
    // (Ilia, Nov 18: "move on the right to avoid pressing on it while
    // playing"); on a screen it is on the bar, where a click finds it.
    const onBike = race.state === 'ready' || race.state === 'countdown' || race.state === 'race';
    const aside = xr && O.back !== null;
    if (aside !== backAside) {
      backAside = aside;
      if (aside) {
        holder.add(hud.back.root);
        holder.updateMatrixWorld(true);
        hud.back.place(holder.localToWorld(_a.set(0, eyeY, 0)), _b.set(0, 0, -1).transformDirection(holder.matrixWorld), { angle: O.back });
      } else hud.backOnBar(player.ski);
    }
    hud.back.show(onBike);
    if (onBike && !exiting && !pendingReset && hud.back.update(input.pointers, input.back, dt, wall)) choose('exit');
    // Quit, the whole experience, at any point of the ride (in the headset).
    // Here, before the jetski moves on, where the fingertips were read.
    quit.show(xr && active && O.quit !== null);
    if (quit.update(input.pointers, false, dt, wall)) {
      const session = renderer.xr.getSession();
      if (session) session.end().catch(() => {});
    }

    physics(rdt, input);

    if (race.state === 'race') {
      // The last metres side by side: time stretches, with a heartbeat.
      const left = course.length - race.dist;
      race.duel = O.slowmo && ai.finish === null && left < 17 && left > 0 && Math.abs(ai.dist - race.dist) < 6 && pc.speed > 9;
      ride.duel(race.duel);
      if (race.duel && wall > race.beatAt) { race.beatAt = wall + 0.72; sfx.heartbeat(); buzz.pattern([[0, 0.7, 70], [200, 0.5, 60]]); }
      if (ai.finish === null && ai.dist >= course.length) { ai.finish = race.clock; bark('Finished! Come on, slowpoke!', true); }
      const rank = race.dist >= ai.dist ? 1 : 2;
      if (rank !== race.rank && race.clock > 3) bark(pick(rank === 1 ? ['Hey! Where did you learn that?', 'Oh no you don\'t!'] : ['See you at the finish!', 'Catch me if you can!']));
      race.rank = rank;
      if (race.wrong > 2.5) { hud.panel('WRONG WAY', 'Turn around', { color: COLORS.pink, size: 130 }); race.msgUntil = now + 0.3; }
      else if (race.noGas > 1.5 && now > race.msgUntil) {
        hud.panel('RIGHT HAND', input.device === 'controller' ? 'Squeeze the right trigger to go' : 'Close your right fist on the grip to go', { color: COLORS.yellow, size: 120 });
        race.msgUntil = now + 0.3;
      }
      else if (now > race.msgUntil) hud.panel('');
      if (!race.lastCanal && race.dist > course.cpIdx[22] * course.step) { race.lastCanal = true; bark('Last canal! Stay in the flow!', true); }
      if (race.dist >= course.length) {
        race.finish = race.clock; race.state = 'done'; race.doneAt = now;
        ride.duel(false);
        buzz.pattern([[0, 1, 160], [260, 0.6, 80], [400, 0.6, 80], [540, 1, 220]]);
        const won = ai.finish === null, s = gulls.state, rich = s.money >= GOAL;
        sfx.fanfare(won);
        confetti.burst(pc.x, pc.y + 2.5, pc.z, 120, 8, pc.vx, pc.vz);
        hud.panel(won ? 'YOU WIN!' : 'JANE WINS!', '', { color: won ? COLORS.yellow : COLORS.pink });
        race.msgUntil = now + 1.4;
        race.result = {
          won, title: won ? 'YOU WIN!' : 'JANE WINS!', time: race.finish, money: s.money, bills: s.taken, total: s.total, best: Math.max(1, s.best),
          line: rich ? (won ? 'A hundred grand AND the win. So crispy!' : 'I won, but you got your $100,000. Call it even?')
            : won ? `Fast! ${money(GOAL - s.money)} more and it's a hundred grand.` : `${(race.finish - ai.finish).toFixed(1)} s behind me, ${money(GOAL - s.money)} to go. Again?`,
        };
      }
    } else if (race.state === 'done') {
      if (now > race.msgUntil && race.result && !race.shown) {
        race.shown = true;
        hud.panel('');
        hud.results(race.result, now);
        bark(race.result.won ? 'Okay, you can ride.' : 'Told you it\'s my island!', true);
      }
      if (race.shown && !exiting && !pendingReset) {
        let choice = hud.pressButtons(input.pointers, now);
        if (!choice && now - race.doneAt > 2.5) { if (input.confirm) choice = 'again'; else if (input.back) choice = 'exit'; }
        if (choice) choose(choice);
      }
    }
    if (pendingReset && fadeV >= 0.98) { pendingReset = false; resetRace(); fadeTo = 0; }
    if (exiting && fadeV >= 0.98) { exiting = false; stop(); if (onExit) onExit(summary()); }

    placeAll(dt);
    seatHands(dt);
    handMeshes.update(xr ? xrFrame : null, xr ? renderer.xr.getReferenceSpace() : null);

    // Water effects and sound.
    const boostK = Math.min(1, pc.boost / 0.5);
    const pw = ocean.heightAt(pc.x, pc.z, elapsed), jw = ocean.heightAt(jc.x, jc.z, elapsed);
    player.wake.setTint(boostK);
    player.wake.update(rdt, elapsed, pc.x, pc.z, pc.yaw, pc.speed, pc.wet);
    jane.wake.update(rdt, elapsed, jc.x, jc.z, jc.yaw, jc.speed, jc.wet);
    camera.getWorldPosition(_cam);
    const eyes = renderer.xr.isPresenting ? renderer.xr.getCamera().cameras : null;
    spray.view(_cam, (eyes && eyes.length ? eyes[0].viewport.w : renderer.domElement.height) || 1600);
    spray.emitCraft('p', rdt, pc, pw);
    spray.emitCraft('j', rdt, jc, jw);
    spray.update(rdt);
    confetti.update(rdt, elapsed);
    if (streaks) streaks.update(rdt, pc.speed, boostK * (1 - ride.slow));
    visor.update(dt);
    missCool -= rdt;
    const slow = ride.slow;
    if (race.wasSlow && !ride.wanted) sfx.slowOut();
    race.wasSlow = ride.wanted;
    if (input.device === 'controller' && race.state === 'race') buzz.rumble(scrape > 0.1 ? 0.5 : pc.airborne ? 0.02 : 0.03 + 0.1 * pc.rpm * Math.min(1, pc.speed / 14) + 0.08 * boostK);
    if (engineP) {
      engineP.set(pc.rpm, pc.speed, pc.wet, pc.airborne, 1 - 0.42 * slow, boostK, pc.throttle);
      const dx = jc.x - pc.x, dz = jc.z - pc.z, d = Math.max(1, Math.hypot(dx, dz));
      const vr = ((jc.vx - pc.vx) * dx + (jc.vz - pc.vz) * dz) / d;
      engineJ.set(jc.rpm, jc.speed, jc.wet, jc.airborne, clamp(1 - (vr * 2.5) / 343, 0.8, 1.2) * (1 - 0.42 * slow), jc.boost > 0 ? 1 : 0, jc.throttle);
      const ct = listener.context.currentTime;
      pannerJ.positionX.setTargetAtTime(jc.x, ct, 0.03);
      pannerJ.positionY.setTargetAtTime(jc.y + 0.6, ct, 0.03);
      pannerJ.positionZ.setTargetAtTime(jc.z, ct, 0.03);
      sfx.setSpace(world.enclosure(race.idx), Math.max(1.5, course.half[race.idx] - Math.abs(race.lat)));
      // The way they look, against the way they go: the wind is in one ear then.
      camera.getWorldDirection(_a);
      const face = pc.speed > 2 ? wrapAngle(Math.atan2(-_a.x, -_a.z) - Math.atan2(-pc.vx, -pc.vz)) : 0;
      sfx.setRace(pc.speed, pc.airborne, scrape, face, slow);
    }

    gulls.update(rdt, elapsed, pc, race.dist, race.state === 'race', input.freeHands);

    // Flat previews.
    if (!xr) {
      if (O.map) {
        if (camera.parent !== scene) { scene.add(camera); scene.fog = null; sky.uniforms.hazeDensity.value = 0.00004; }
        camera.position.set(0, O.map > 1 ? O.map : 830, 0.01); camera.up.set(0, 0, -1); camera.lookAt(0, 0, 0);
      } else if (O.chase === 'jane') {
        // Look at Jane from her front quarter.
        if (camera.parent !== scene) scene.add(camera);
        const a = jc.yaw + (O.look || 0.7);
        camera.position.set(jc.x - Math.sin(a) * 4.2, jc.y + 1.9, jc.z - Math.cos(a) * 4.2);
        camera.up.set(0, 1, 0); camera.lookAt(jc.x, jc.y + 1.2, jc.z);
      } else if (O.chase) { camera.position.set(0, eyeY + 2.4, 7.5); camera.rotation.set(-0.2, 0, 0); }
      else { camera.position.set(0, eyeY, 0); camera.rotation.set(O.look ?? -0.14, 0, 0); }
    }

    // Ocean and sky follow the camera; ramps, buoys and floats ride the swell.
    camera.getWorldPosition(_cam);
    ocean.update(_cam, elapsed);
    sky.dome.position.copy(_cam);
    world.update(elapsed, _cam, ocean);

    // Interface.
    hud.dash({
      money: gulls.state.money, combo: gulls.state.combo, kmh: Math.round(pc.speed * 3.6), boost: pc.boost > 0,
      rank: race.state === 'race' || race.state === 'done' ? (race.state === 'done' ? (race.result && race.result.won ? 1 : 2) : race.rank) : 0,
      time: clock(race.state === 'done' ? race.finish : race.clock),
      lap: race.dist / course.length, janeLap: ai.dist / course.length, fps: O.debug ? fps : 0,
    }, now);
    hud.vignette(Math.min(1, Math.abs(pc.yawRate) / 0.9) * 0.6, O.vignette && xr);
    fadeV += clamp(fadeTo - fadeV, -dt * 2.4, dt * 2.4);
    hud.fade(fadeV);
    hud.update(dt, now);

    if (!skipRender) {
      const tone = renderer.toneMapping, exp = renderer.toneMappingExposure;
      renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = O.exposure;
      renderer.render(scene, camera);
      renderer.toneMapping = tone; renderer.toneMappingExposure = exp;
    }
  }

  function choose(choice) {
    sfx.gate();
    if (choice === 'again') { pendingReset = true; fadeTo = 1; }
    else { exiting = true; fadeTo = 1; }
  }
  const summary = () => ({ money: gulls.state.money, time: race.finish, won: !!(race.result && race.result.won), bills: gulls.state.taken, total: gulls.state.total, finished: race.finish !== null });

  // ---------- audio ----------

  function startAudio() {
    if (listener.context.state !== 'running') listener.context.resume().catch(() => {});
    sfx.setActive(true);
    gulls.setVolume(1);
    if (audioOn) return;
    audioOn = true;
    try {
      engineP = sfx.engine(null, 0.8);
      pannerJ = sfx.pannerAt(new THREE.Vector3());
      pannerJ.refDistance = 6;
      engineJ = sfx.engine(pannerJ, 0.8);
      engineP.start(); engineJ.start();
      sfx.startAmbience();
      if (O.music) sfx.startMusic(TRACKS);
    } catch (err) { console.warn('Race audio could not start:', err); }
  }

  // ---------- start, stop ----------

  const ndc = new THREE.Vector2();
  function onClick(e) {
    if (renderer.xr.isPresenting || exiting || pendingReset) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    if (race.state === 'done') {
      const c = race.shown ? hud.clickButtons(ndc) : null;
      if (c) choose(c);
    } else if (hud.clickBack(ndc)) choose('exit');
  }

  // The race runs at 72 Hz in the headset, which leaves room for the water
  // and the islands; the rate the session had before comes back afterwards.
  let rateBefore = 0;
  function setRate(racing) {
    try {
      const session = renderer.xr.getSession();
      if (!session || !session.updateTargetFrameRate || !session.supportedFrameRates) return;
      if (racing) {
        const rates = Array.from(session.supportedFrameRates);
        const want = rates.includes(72) ? 72 : Math.min(...rates);
        rateBefore = session.frameRate || 0;
        if (want !== rateBefore) session.updateTargetFrameRate(want).catch(() => {});
      } else if (rateBefore) {
        if (rateBefore !== session.frameRate) session.updateTargetFrameRate(rateBefore).catch(() => {});
        rateBefore = 0;
      }
    } catch { /* the rate stays as it is */ }
  }

  function start() {
    if (!built || active) return;
    active = true;
    lastTime = 0; calibrated = false;
    resetRace();
    fadeV = 1; fadeTo = 0;
    controls.listen(true);
    renderer.domElement.addEventListener('click', onClick);
    setRate(true);
    startAudio();
  }
  function stop() {
    if (!active) return;
    active = false;
    race.state = 'off';
    setRate(false);
    controls.listen(false); controls.release();
    quit.show(false);
    renderer.domElement.removeEventListener('click', onClick);
    haptics.stop(); visor.clear(); visor.update(0); ride.reset();
    if (hud) hud.gripHint(false);
    if (sfx) sfx.setActive(false);
    if (gulls) gulls.setVolume(0);
    if (engineP) { engineP.out.gain.setTargetAtTime(0, listener.context.currentTime, 0.1); engineJ.out.gain.setTargetAtTime(0, listener.context.currentTime, 0.1); }
  }

  // Testing: run the game for a while without drawing.
  function simulate(seconds, stepS = 1 / 60) {
    skipRender = true;
    let t = lastTime || performance.now();
    for (let i = 0; i < seconds / stepS; i++) { t += stepS * 1000; frame(t, null); }
    skipRender = false;
    lastTime = 0;
  }

  const api = {
    ready, scene, camera, start, stop, frame, simulate,
    resize(w, h) { camera.aspect = w / h; camera.updateProjectionMatrix(); },
    recenter() { calibrated = false; },
    get active() { return active; },
    get state() { return race.state; },
    summary,
    debug: { race, ai, player, jane, layout, options: O, get world() { return world; }, get gulls() { return gulls; }, get controls() { return controls; }, get hud() { return hud; }, get sfx() { return sfx; }, get engines() { return [engineP, engineJ]; }, get ocean() { return ocean; }, get sky() { return sky; }, get spark() { return spark; }, rig, holder, respawn, handMeshes, quit, ride, visor, haptics },
  };
  return api;
}

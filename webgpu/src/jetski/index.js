// The $100,000 jetski race, a module of the WebGPU rebuild (the shell's
// contract is in the project's notes):
//
//   const game = createJetski(ctx); await game.ready;
//   game.start(); each frame: game.update(f); game.stop(); game.dispose();
//
// The first race (jetski/) on WebGPU: its lap of a tropical lagoon with rock
// canals, inflatable ramps and arches at sunset, its handling, rules and
// rider, with finer land, real textures and a better sea. New since then: how
// a jetski hits the water after a jump, with a sheet of spray and a wave that
// rolls away from it (wake.js, spray.js).
import { ASSETS, THREE, createEnv, gunzip, loadTexture } from './env.js';
import { createLand } from './land.js';
import { createPlants } from './plants.js';
import { createWater } from './water.js';
import { createWake } from './wake.js';
import { RAMP_LEN, createIsland } from './island.js';
import { Craft, bumpCrafts } from './craft.js';
import { SEAT, createJane, createSki } from './models.js';
import { createProps } from './props.js';
import { MAX_COMBO, STEP_VALUE, createBills } from './bills.js';
import { createSpray } from './spray.js';
import { createHands } from './hands.js';
import { createControls } from './controls.js';
import { COLORS, clock, createHud, loadFonts, money } from './hud.js';
import { Sfx } from './sfx.js';

export const GOAL = 100000;
const START_BACK = 12, REST = -0.2, UP = new THREE.Vector3(0, 1, 0), clamp = THREE.MathUtils.clamp;
const TRACKS = ['indecision-let-that-go.mp3', 'seagulls-love-too.mp3', 'on-my-own.mp3'].map((f) => new URL('../../../jetski/audio/' + f, import.meta.url).href);
const pick = (l) => l[(Math.random() * l.length) | 0];

export function createJetski(ctx) {
  const { renderer, params = new URLSearchParams() } = ctx, num = (k, d) => (params.has(k) && Number.isFinite(+params.get(k)) ? +params.get(k) : d), flag = (k, d = true) => (params.has(k) ? !['0', 'off', 'false'].includes(params.get(k)) : d);
  const O = { steer: num('steer', 1.3), heave: num('heave', 1), back: num('back', 65), throttle: params.get('throttle') === 'any' ? 'any' : 'right', music: flag('music'), vignette: flag('vignette'), splat: flag('splat'), auto: params.get('auto'), at: params.has('at') ? num('at', 0) : null, ...ctx.options?.jetski };
  const scene = new THREE.Scene(), holder = new THREE.Group(); scene.add(holder);      // the holder follows the jetski; the rig sits in it
  let env, land, plants, water, wake, course, props, bills, spray, hands, controls, hud, sfx, janeSplat = null, built = false, active = false, eyeY = 1.5;
  const me = { c: new Craft(), ski: null }, jane = { c: new Craft(), ski: null };
  const layout = { grips: [new THREE.Vector3(), new THREE.Vector3()], pivot: new THREE.Vector3(), fit: new THREE.Vector3() };
  const race = {}, ai = {}; let now = 0, viewY = REST, fade = 0, fadeTo = 0, calibrated = false, calibAt = 0, scrape = 0, missCool = 0, slapCool = 0, exiting = false, again = false, engineP = null, engineJ = null, panJ = null, rate = 0, backAside = false, keep = null, gullAt = 3;

  const ready = (async () => {
    const [data, font, shore, map, sky, sand] = await Promise.all([fetch(ASSETS + 'course.json').then((r) => r.json()), loadFonts(), gunzip('shore.bin.gz'), gunzip('watermap.bin.gz'), loadTexture('sky.webp', { srgb: false, aniso: 1 }), loadTexture('sand.webp')]);
    env = createEnv({ sunDir: new THREE.Vector3(...data.sun), skyTexture: sky, cloudAtSun: data.cloudAtSun }); course = createIsland(data, shore, map); wake = createWake(renderer);
    const [ripple, foam] = await Promise.all(['ripple.webp', 'foam.webp'].map((f) => loadTexture(f, { srgb: false, aniso: 8 }))); water = createWater({ env, map, ripple, foam, sand, landDist: course.landDist, wake }); water.light = course.light;
    [land, plants] = await Promise.all([createLand({ env, sand }), createPlants({ env, course: data })]);
    [props, bills, me.ski, jane.ski] = await Promise.all([createProps({ env, course, data, land, font }), createBills({ env, course, water, onPickup, onMiss, onDrop: (g) => { if (Math.random() < 0.5) call(g); } }), createSki({ env, paint: 'player', font }), createSki({ env, paint: 'jane', font, riser: 0 })]);
    spray = createSpray({ env }); spray.surface = (x, z) => water.heightAt(x, z, now); scene.add(env.dome, land.group, plants.group, water.mesh, props.group, bills.group, spray.mesh, me.ski.root, jane.ski.root);
    eyeY = me.ski.eye.y; const b = me.ski.bar.position, g = me.ski.grips[1].position; layout.pivot.copy(b); layout.grips[0].set(-g.x, b.y + g.y, b.z + g.z); layout.grips[1].set(g.x, b.y + g.y, b.z + g.z);
    const rigStand = new THREE.Group(); holder.add(rigStand); hands = createHands({ env, light: me.ski.light, parent: rigStand }); hands.stand = rigStand; await hands.ready;
    controls = createControls({ holder, rig: ctx.rig, options: { gain: O.steer, throttleHand: O.throttle } });
    hud = createHud({ holder, font, eyeY, embedded: true, goal: GOAL, maxCombo: MAX_COMBO }); hud.attach(me.ski);
    if (O.splat) janeSplat = await createJane({ renderer, ski: jane.ski }).catch((e) => (console.warn('Jane\'s scan did not load:', e), null)); if (janeSplat) scene.add(janeSplat.splats);
    sfx = new Sfx(ctx.listener); await Promise.all([sfx.loadRecorded().catch(() => {}), sfx.loadEngine()]);
    built = true; reset(); race.state = 'off'; place(0.016, false);
    // Everything that will ever show is compiled now, not on its first frame in the headset.
    const hid = []; scene.traverse((o) => { if (!o.visible) { hid.push(o); o.visible = true; } }); const cam = new THREE.PerspectiveCamera(90, 1, 0.05, 6000); holder.add(cam); cam.position.y = eyeY; hud.mount(cam); scene.updateMatrixWorld(true);
    try { await wake.compile(); } catch (e) { console.warn('jetski: compile wake', e); }
    try { await renderer.compileAsync(scene, cam); } catch (e) { console.warn('jetski: compile', e); }
    hud.unmount(); cam.removeFromParent(); for (const o of hid) o.visible = false; return api;
  })();

  // ---------- race state ----------
  function reset() {
    const d = O.at !== null ? course.idxOfCp(O.at) * course.step : -START_BACK, i = course.idxAt(d), yaw = Math.atan2(-course.tx[i], -course.tz[i]);
    for (const [who, s] of [[me, -3.4], [jane, 3.4]]) { const c = who.c; c.reset(course.x[i] + course.rx(i) * s, course.z[i] + course.rz(i) * s, yaw); c.y = height(c.x, c.z) - 0.2; c.thrustScale = 1; c.slam = 0; }
    Object.assign(race, { state: 'ready', clock: 0, i, dist: d, lat: 0, off: 0, finish: null, rank: 2, count: 3, beep: 4, readyAt: now, msg: 0, barkAt: now - 4, stuck: 0, lost: 0, wrong: 0, gate: 1, air: 0, ramp: false, half: false, goal: false, more: 1, max: false, hits: 0, greeted: false, shift: 0, noGas: 0, last: false, result: null, shown: false, doneAt: 0 });
    Object.assign(ai, { i, dist: d, lat: 0, off: 0, finish: null, side: 0 }); while (race.gate < course.gates.length && course.gates[race.gate].idx * course.step < d) race.gate++;
    course.resetThings();
    viewY = me.c.y; layout.fit.set(0, 0, 0); wake.reset(); spray.reset(); bills.reset(now, Math.max(0, d)); controls.release(); hud.results(null, now); hud.panel(''); exiting = false; if (O.auto && O.at !== null) race.state = 'race';
  }
  const bark = (text, force = false) => { if (!force && now - race.barkAt < 6) return; race.barkAt = now; hud.say(text, now); };
  const say = (a, b, color, s = 1.5) => { race.msg = now + s; hud.panel(a, b, { color }); };
  const at3 = { x: 0, y: 0, z: 0 }, at = (x, y, z) => { at3.x = x; at3.y = y; at3.z = z; return at3; };
  const call = (g) => sfx.gull(at(g.x, g.y, g.z));
  const total = () => bills.state.money;
  function haptic(power, ms) { for (const s of f0.session?.inputSources || []) try { s.gamepad?.hapticActuators?.[0]?.pulse(Math.min(1, power), ms); } catch { /* none */ } }

  function onPickup(b, v) {
    const s = bills.state; sfx.pickup(s.combo, b.gold); hud.pop('+' + money(v), b.gold ? COLORS.mint : s.combo >= MAX_COMBO ? COLORS.yellow : COLORS.cream); const c = me.c; c.thrustScale = 1 + 0.012 * s.combo; haptic(0.25, 25);
    if (b.gold) { c.boost = Math.max(c.boost, 1.6); sfx.boost(); bark(pick(['Golden! Ten grand, just like that!', 'Ooh, the gold one!']), true); }
    if (s.combo >= MAX_COMBO && !race.max) { race.max = true; say('CRISPY x10!', `Every bill is ${money(STEP_VALUE * MAX_COMBO)} now`, COLORS.pink, 1.6); sfx.chime(5); }
    if (!race.half && total() >= GOAL / 2) { race.half = true; bark('Halfway to a hundred grand. Keep flowing!', true); }
    if (!race.goal && total() >= GOAL) { race.goal = true; say('$100,000!', 'It happened with ease', COLORS.yellow, 2.8); sfx.fanfare(true); bark('Blessings to you! A hundred thousand!', true); }
    const more = Math.floor(total() / GOAL); if (more >= 2 && more > race.more) { race.more = more; bark(more === 2 ? 'Two hundred grand?! Abundance never dries out!' : 'Okay, save some for the seagulls!', true); sfx.chime(6); }
  }
  function onMiss() { if (missCool > 0) return; missCool = 1.5; sfx.miss(); if (bills.state.combo <= 2) bark(pick(['Follow the bills, they show the way!', 'The gulls are dropping money. Take it!'])); }

  // ---------- seating: the player's head goes where the rider's is ----------
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), head = new THREE.Vector3(), hq = new THREE.Quaternion(), eye = new THREE.Vector3(), dir = new THREE.Vector3();
  const f0 = { time: 0, dt: 0, frame: null, ref: null, session: null, xr: false };
  function readHead() { try { const p = f0.frame && f0.ref ? f0.frame.getViewerPose(f0.ref) : null; if (!p) return false; const t = p.transform; head.set(t.position.x, t.position.y, t.position.z); hq.set(t.orientation.x, t.orientation.y, t.orientation.z, t.orientation.w); return true; } catch { return false; } }
  function calibrate() {
    if (!readHead()) return; const r = _a.set(1, 0, 0).applyQuaternion(hq), yaw = Math.atan2(-r.z, r.x), rig = ctx.rig; rig.rotation.set(0, -yaw, 0); _b.set(head.x, 0, head.z).applyAxisAngle(UP, -yaw); rig.position.set(-_b.x, eyeY - head.y, -_b.z); rig.updateMatrix(); layout.fit.set(0, 0, 0); calibrated = true; calibAt = now;
  }
  function seat(dt) {
    const rig = ctx.rig; if (!f0.xr) { calibrated = true; rig.position.set(0, eyeY, 0); rig.rotation.set(0, 0, 0); ctx.camera.position.set(0, 0, 0); ctx.camera.rotation.set(num('look', -0.13), 0, 0); return; }
    if (!calibrated) return calibrate(); if (!readHead()) return; rig.updateMatrix(); const h = _a.copy(head).applyMatrix4(rig.matrix), riding = race.state !== 'ready'; if (riding) h.add(layout.fit);
    // Sat down, stood up or shifted: the seat follows.
    const far = riding ? Math.abs(h.y - eyeY) > 0.3 || Math.hypot(h.x, h.z) > 0.45 : Math.hypot(h.x, h.z) > 0.3 || Math.abs(h.y - eyeY) > 0.22; race.shift = far ? race.shift + dt : 0;
    if (riding && race.shift > 1.5) { race.shift = 0; layout.fit.x -= h.x; layout.fit.y += eyeY - h.y; layout.fit.z -= h.z; } else if (!riding && race.shift > 0.8 && now - calibAt > 1 && !controls.input.riding) { race.shift = 0; calibrate(); }
  }

  // ---------- the ride (the first race's rules) ----------
  const height = (x, z) => water.heightAt(x, z, now), world = { surface: height, rampHeight: (x, z) => course.rampHeight(x, z) }, drive = { throttle: 0, steer: 0 }, idle = { throttle: 0, steer: 0 }, ahead = { ramp: null, d: Infinity };
  function advance(s, c) { const q = course.nearest(c.x, c.z, s.i); let d = q.idx - s.i; if (d > course.n / 2) d -= course.n; if (d < -course.n / 2) d += course.n; s.i = q.idx; s.dist += d * course.step; s.lat = q.lat; s.off = q.dist; }
  // The ramp a rider at sample i is heading into, and how far its middle is (one just passed counts, down to -10 m).
  function rampAhead(i) { ahead.ramp = null; ahead.d = Infinity; for (const r of course.ramps) { let d = (r.idx - i + course.n) % course.n; if (d > course.n / 2) d -= course.n; d *= course.step; if (d > -10 && d < ahead.d) { ahead.d = d; ahead.ramp = r; } } return ahead; }
  // Steers along the racing line: aim at a point ahead and close the sideways gap. Ramps are taken in the middle.
  function follow(c, s, lat, gain = 2.6) {
    const i = course.idxAt(s.dist + 6 + c.speed * 0.5), l = course.lineLat[i] + lat, { ramp, d } = rampAhead(s.i); let tx = course.x[i] + course.rx(i) * l, tz = course.z[i] + course.rz(i) * l, cross = s.lat - (course.lineLat[s.i] + lat);
    if (ramp && d - RAMP_LEN / 2 < 30 && d + RAMP_LEN / 2 > 2) { const side = clamp(lat, -1.4, 1.4); tx = ramp.start.x + ramp.t.x * RAMP_LEN + ramp.r.x * side; tz = ramp.start.z + ramp.t.z * RAMP_LEN + ramp.r.z * side; cross = 0; }
    return clamp(course.wrap(Math.atan2(-(tx - c.x), -(tz - c.z)) - c.yaw) * gain + clamp(cross, -4, 4) * 0.09 - c.yawRate * 0.28, -1, 1);
  }
  function janeRides(dt) {
    const c = jane.c, p = me.c; advance(ai, c); if (race.state !== 'race' && race.state !== 'done') return idle;
    // She gives you room side by side, and more once you have finished and sit on the line.
    const i = ai.i, dx = p.x - c.x, dz = p.z - c.z, parked = race.state === 'done', room = rampAhead(i).d < 40 ? 1.4 : Math.min(parked ? 3.2 : 2.2, Math.max(0, course.half[i] - 4)); let side = 0;
    if (Math.hypot(dx, dz) < (parked ? 26 : 9)) side = (dx * course.rx(i) + dz * course.rz(i) > 0 ? -1 : 1) * room; ai.side += (side - ai.side) * Math.min(1, dt * 1.5);
    // She waits when she gets ahead and digs in when far behind, so a tidy lap beats her.
    let throttle = 1; c.thrustScale = 0.97; const gap = ai.dist - race.dist; if (ai.finish !== null) throttle = 0.3; else if (gap > 30) throttle = 0.72; else if (gap > 12) throttle = 0.88; else if (gap < -60) c.thrustScale = 1.3; else if (gap < -25) c.thrustScale = 1.15;
    return { throttle, steer: follow(c, ai, ai.side, 2.8) };
  }
  function knocked(line) { race.hits++; bills.knock(); me.c.thrustScale = 1 + 0.012 * bills.state.combo; haptic(0.6, 90); if (line) bark(line); }
  const LINES = { buoy: ['Buoys are not bumpers!', 'Bonk!'], float: ['Sorry, flamingo!', 'Mind the pool toys!'], gate: ['Through the arch, not into it!'], ramp: ['Hit the ramp head on!'] };
  function ride(dt, input) {
    const c = me.c, j = jane.c, on = race.state === 'race'; drive.throttle = on ? input.throttle : 0; drive.steer = input.steer;
    if (race.state === 'done') { drive.throttle = now - race.doneAt < 2 ? 0.35 : 0; drive.steer = follow(c, race, 0); }
    else if (O.auto && on) { const w = O.auto === 'wander'; drive.throttle = 1; drive.steer = follow(c, race, w ? 3.6 * (Math.sin(now * 0.31) + 0.6 * Math.sin(now * 0.83 + 1)) : 0, w ? 1.8 : 2.6); if (O.auto === 'sloppy') drive.steer = clamp(drive.steer + Math.sin(now * 1.1) * 0.9, -1, 1); }
    c.step(dt, drive, world); j.step(dt, janeRides(dt), world);
    const b = bumpCrafts(c, j); if (b > 2) { sfx.thud(b, null); haptic(0.5, 70); if (on) bark(pick(['Hey! Watch my paint!', 'Bumper boats? Okay!'])); }
    const hit = course.collide(c, dt); scrape = hit.scrape * (hit.hit > 0 || course.landDist(c.x, c.z) < 1.3 ? 1 : 0);
    if (hit.hit > 1.6) { sfx.thud(hit.hit, null); spray.burst(c.x, height(c.x, c.z) + 0.3, c.z, Math.min(3, hit.hit * 0.4), me.ski.light.value.y); if (on) knocked(hit.hit > 4.5 ? pick(course.walled[race.i] ? ['Rocks are hard, huh?', 'That canal bites!'] : ['Watch the rocks!', 'Careful, that island was there first.']) : ''); }
    course.collide(j, dt);
    // Buoys, pool floats, the gates' floats and the ramps' side tubes.
    const k = course.bump(c, height(c.x, c.z)); if (k.hit > 1) { sfx.bonk(k.hit, k.kind, null); spray.burst(k.x, height(k.x, k.z) + 0.25, k.z, Math.min(2.2, 0.3 + k.hit * 0.25)); if (on && k.hit > (k.kind === 'buoy' || k.kind === 'float' ? 5 : 3.5)) knocked(pick(LINES[k.kind] || ['Oops!'])); }
    const q = course.bump(j, height(j.x, j.z)); if (q.hit > 2) sfx.bonk(q.hit, q.kind, at(q.x, height(q.x, q.z), q.z)); course.stepThings(dt);

    // Off a ramp, and back down: a sheet of spray, a wave that rolls away, and maybe a boost.
    const onRamp = course.rampHeight(c.x, c.z) > -1e3; if (race.ramp && !onRamp && c.speed > 7) sfx.boing(); race.ramp = onRamp; if (c.airborne) race.air = Math.max(race.air, c.airTime); slapCool -= dt;
    for (const s of [c, j]) {
      s.slam = Math.max(s.landing, s.slam * Math.exp(-dt * 9)); if (s === c && s.landing > 0.35 && s.landing < 1.5 && slapCool < 0) { sfx.slap(s.landing); slapCool = 0.18; haptic(0.12 + s.landing * 0.08, 25); } if (s.landing < 1.5) continue; const w = height(s.x, s.z);
      sfx.splash(s.landing, s === c ? null : at(s.x, w, s.z)); spray.burst(s.x, w + 0.1, s.z, s.landing * 1.1, 1, s.vx, s.vz); wake.hit(s.x, s.z, 1.1 + s.landing * 0.16, Math.min(1.6, s.landing * 0.28)); if (s === j) jane.ski.plunge(s.landing);
      if (s === c) { haptic(0.2 + s.landing * 0.12, 90); if (race.air > 0.8 && on) { c.boost = Math.max(c.boost, 0.7 + Math.min(1.1, race.air - 0.8)); sfx.boost(); bark(pick(race.air > 1.3 ? ['Whoa! Big air!', 'You can fly?!'] : ['Nice jump!', 'Stuck the landing!'])); } race.air = 0; }
    }
    advance(race, c); if (!on) return;
    const g = course.gates[race.gate]; if (g && race.dist >= g.idx * course.step) { if (Math.abs(race.lat) < g.half + 1.5) sfx.gate(); race.gate++; }
    // Stuck on a rock, lost at sea or facing the wrong way.
    race.stuck = drive.throttle > 0.5 && c.speed < 1.3 ? race.stuck + dt : 0; race.lost = race.off > 80 ? race.lost + dt : 0; const along = -Math.sin(c.yaw) * course.tx[race.i] - Math.cos(c.yaw) * course.tz[race.i]; race.wrong = along < -0.35 && c.speed > 4 ? race.wrong + dt : 0; if (race.stuck > 3.5 || race.lost > 5) respawn();
  }
  function respawn() { const i = race.i, l = course.lineLat[i], c = me.c; c.reset(course.x[i] + course.rx(i) * l, course.z[i] + course.rz(i) * l, Math.atan2(-course.tx[i], -course.tz[i])); c.y = height(c.x, c.z) - 0.2; c.thrustScale = 1 + 0.012 * bills.state.combo; c.slam = 0; race.stuck = race.lost = 0; fade = 1; fadeTo = 0; bark('Back on the line. Go go go!', true); }

  // ---------- drawing ----------
  const crafts = [me.c, jane.c];
  function place(dt, step = true) {
    const c = me.c; water.t = now; env.u.time.value = now; me.ski.place(c, water, dt, 0.35); jane.ski.place(jane.c, water, dt);
    // The view follows the hull's height, jumps included, without its jitter.
    viewY += (REST + (c.y - REST) * O.heave - viewY) * (step ? Math.min(1, dt * 14) : 1); holder.position.set(c.x, viewY, c.z); holder.rotation.y = c.yaw; holder.updateMatrixWorld(true);
    eye.set(0, eyeY, 0).applyMatrix4(holder.matrixWorld); if (active) ctx.camera.getWorldDirection(dir); else dir.set(-Math.sin(c.yaw), 0, -Math.cos(c.yaw)); const l = Math.hypot(dir.x, dir.z) || 1; dir.x /= l; dir.z /= l; if (f0.xr && l < 0.3) dir.set(-Math.sin(c.yaw), 0, -Math.cos(c.yaw));
    env.dome.position.copy(eye); land.update(eye); plants.update(eye); water.update(eye, crafts, dir, l); props.update(now, step ? dt : 0, eye, dir, water); const away = Math.hypot(jane.c.x - eye.x, jane.c.z - eye.z); jane.ski.lod(away); if (janeSplat) { janeSplat.show(away < 170); }
    if (step) { wake.update(dt, eye, crafts); spray.craft('p', dt, c, water, me.ski.light.value.y); spray.craft('j', dt, jane.c, water, jane.ski.light.value.y, 0.7); spray.update(dt, now); }
  }
  // Hands: tracked ones slide onto the grip they hold; with controllers or on a screen, fists on both grips.
  const snap = [{ k: 0, to: new THREE.Vector3() }, { k: 0, to: new THREE.Vector3() }], step = new THREE.Vector3(), _h = new THREE.Vector3(), _g = new THREE.Vector3(), _ri = new THREE.Quaternion();
  function drawHands(dt, input) {
    const st = hands.stand, rig = ctx.rig, tracked = input.handsSeen > 0; if (tracked) { st.position.copy(rig.position); st.quaternion.copy(rig.quaternion); } else { st.position.set(0, 0, 0); st.quaternion.identity(); } _ri.copy(st.quaternion).invert();
    for (const h of controls.hands) {
      const side = h.side, S = snap[h.index]; holder.worldToLocal(me.ski.grips[h.index].getWorldPosition(_g));
      if (h.seen && h.src) {
        const on = h.grabbing; S.k = on ? Math.min(1, S.k + dt / 0.12) : Math.max(0, S.k - dt / 0.15);
        if (on) { const ids = h.closed || !h.pinching ? [11, 12, 13, 14] : [4, 9]; _h.set(0, 0, 0); for (const q of ids) { _h.x += h.joints[q * 3]; _h.y += h.joints[q * 3 + 1]; _h.z += h.joints[q * 3 + 2]; } _h.multiplyScalar(1 / ids.length).add(step); S.to.copy(_g).sub(_h).applyQuaternion(_ri); }
        const k = S.k * S.k * (3 - 2 * S.k); hands.hands[side].offset.copy(S.to).multiplyScalar(k); hands.show(side, hands.track(side, h.src, f0.frame, f0.ref));
      } else if (tracked) hands.show(side, false);
      else { _e.set(-0.50 + me.c.pitch, me.ski.bar.rotation.y + (h.index ? -0.30 : 0.30), 0); hands.fist(side, _g, _q2.setFromEuler(_e)); hands.show(side, race.state !== 'done' || !race.shown); }
    }
  }
  const free = [];
  function update(f) {
    if (!built || !active) return; const dt = clamp(f.dt || 1 / 72, 0.0005, 1 / 30); now += dt; const c = me.c;
    f0.frame = f.frame; f0.ref = f.ref; f0.session = f.session; f0.xr = !!(f.session && f.frame) && renderer.xr.isPresenting; seat(dt);
    const input = controls.update(dt, now, f0, layout, race.state === 'ready' || race.state === 'count'); step.set(0, 0, 0); if (layout.fit.lengthSq() > 1e-8) { step.copy(layout.fit).multiplyScalar(Math.min(1, dt * 10)); ctx.rig.position.add(step); layout.fit.sub(step); }
    flow(dt, input);
    ride(dt, input); if (race.state === 'race') standings();
    free.length = 0; for (const p of input.freeHands) free.push(p); bills.update(dt, now, c, race.dist, race.state === 'race', free);
    place(dt); drawHands(dt, input); sound(dt);
    const T = total(); hud.dash({ money: T, combo: bills.state.combo, kmh: Math.round(c.speed * 3.6), boost: c.boost > 0, rank: race.state === 'race' ? race.rank : race.state === 'done' ? (race.result.won ? 1 : 2) : 0, time: clock(race.finish ?? race.clock), lap: race.dist / course.length, janeLap: ai.dist / course.length, fps: params.has('fps') ? Math.round(fps) : 0 }, now);
    fps += (1 / dt - fps) * 0.05; hud.vignette(Math.min(1, Math.abs(c.yawRate) / 0.9) * 0.6, O.vignette && f0.xr); fade += clamp(fadeTo - fade, -dt * 2.4, dt * 2.4); hud.fade(fade); hud.update(dt, now); missCool -= dt;
  }
  let fps = 72;
  function flow(dt, input) {
    const xr = f0.xr, hand = input.handsSeen > 0;
    if (race.state === 'ready') {
      hud.gripHint(xr && !input.riding); if (now > race.msg) { if (hand) hud.panel('GRAB THE BAR', 'Sit down and make a fist on a grip. The right hand is the throttle.', { size: 120 }); else if (xr) hud.panel('GRAB THE BAR', 'Right trigger: throttle. Turn your hands to steer.', { size: 120 }); else hud.panel('PRESS SPACE', 'W or ↑ go · A / D or ← → steer', { size: 120 }); }
      if (!race.greeted && now - race.readyAt > 1.2) { race.greeted = true; bark('Follow the gulls and grab the cash!', true); }
      if ((input.engaged || O.auto) && calibrated && now - race.readyAt > 0.6) { race.state = 'count'; race.count = 3; race.beep = 4; hud.gripHint(false); if (O.music) sfx.restartMusic(); }
    } else if (race.state === 'count') {
      race.count -= dt; const n = Math.ceil(race.count); if (n < race.beep) { race.beep = n; sfx.beep(n <= 0); haptic(0.3, 40); }
      if (race.count <= 0) { race.state = 'race'; race.clock = 0; say('GO!', '', COLORS.pink, 0.9); } else hud.panel(String(n), n === 3 ? (hand ? 'Right fist is the throttle' : 'Ride through the bills') : n === 2 ? (hand ? 'Turn a fist to steer, one hand is enough' : 'Follow the gulls') : 'Catch $100,000!');
    } else if (race.state === 'race') { race.clock += dt; race.noGas = xr && input.throttle < 0.05 && me.c.speed < 5 ? race.noGas + dt : 0; }
    // Back: on the right in the headset, away from the grips; on the bar on a screen.
    const riding = race.state !== 'done' && race.state !== 'off'; if (xr !== backAside) { backAside = xr; if (xr) { holder.add(hud.back.root); holder.updateMatrixWorld(true); hud.back.place(holder.localToWorld(_a.set(0, eyeY, 0)), _b.set(0, 0, -1).transformDirection(holder.matrixWorld), { angle: O.back }); } else hud.backOnBar(me.ski); }
    hud.back.show(riding); if (riding && !exiting && !again && hud.back.update(input.pointers, input.back, dt, now)) choose('exit');
    if (race.state === 'done') {
      if (now > race.msg && !race.shown) { race.shown = true; hud.panel(''); hud.results(race.result, now); bark(race.result.won ? 'Okay, you can ride.' : 'Told you it\'s my island!', true); }
      if (race.shown && !exiting && !again) { let k = hud.pressButtons(input.pointers, now); if (!k && now - race.doneAt > 2.5) k = input.confirm ? 'again' : input.back ? 'exit' : null; if (k) choose(k); }
    }
    if (again && fade >= 0.98) { again = false; reset(); fadeTo = 0; }
    if (exiting && fade >= 0.98) { exiting = false; const r = summary(); stop(); ctx.onExit?.(r); }
  }
  function standings() {
    if (ai.finish === null && ai.dist >= course.length) { ai.finish = race.clock; bark('Finished! Come on, slowpoke!', true); }
    const rank = race.dist >= ai.dist ? 1 : 2; if (rank !== race.rank && race.clock > 3) bark(pick(rank === 1 ? ['Hey! Where did you learn that?', 'Oh no you don\'t!'] : ['See you at the finish!', 'Catch me if you can!'])); race.rank = rank;
    if (!race.last && race.dist > course.data.cpIdx[22] * course.step) { race.last = true; bark('Last canal! Stay in the flow!', true); }
    if (race.wrong > 2.5) { hud.panel('WRONG WAY', 'Turn around', { color: COLORS.pink, size: 130 }); race.msg = now + 0.3; } else if (race.noGas > 1.5 && now > race.msg) { hud.panel('RIGHT HAND', controls.input.device === 'controller' ? 'Squeeze the right trigger to go' : 'Close your right fist on the grip to go', { color: COLORS.yellow, size: 120 }); race.msg = now + 0.3; } else if (now > race.msg) hud.panel('');
    if (race.dist < course.length) return;
    race.finish = race.clock; race.state = 'done'; race.doneAt = now; const won = ai.finish === null, T = total(), key = 'crispyj-jetski-best', best = +(localStorage.getItem(key) || 0), record = !best || race.finish < best; try { if (record) localStorage.setItem(key, race.finish.toFixed(2)); } catch { /* private window */ }
    sfx.fanfare(won); say(won ? 'YOU WIN!' : 'JANE WINS!', record && best ? 'New best time!' : '', won ? COLORS.yellow : COLORS.pink, 1.6);
    race.result = { won, title: won ? 'YOU WIN!' : 'JANE WINS!', time: race.finish, money: T, bills: bills.state.taken, total: bills.state.total, best: Math.max(1, bills.state.best), line: record && best ? `New best time! ${(best - race.finish).toFixed(1)} s faster.` : T >= GOAL ? (won ? 'A hundred grand AND the win. So crispy!' : 'I won, but you got your $100,000. Call it even?') : won ? `Fast! ${money(GOAL - T)} more and it's a hundred grand.` : `${(race.finish - ai.finish).toFixed(1)} s behind me, ${money(GOAL - T)} to go. Again?` };
  }
  function choose(k) { sfx.gate(); fadeTo = 1; if (k === 'again') again = true; else exiting = true; }
  const summary = () => ({ money: built ? total() : 0, time: race.finish, won: !!race.result?.won, bills: bills?.state.taken ?? 0, total: bills?.state.total ?? 0, finished: race.finish != null });

  // ---------- sound ----------
  let roofK = 0;
  function sound(dt) {
    if (!engineP) return; const c = me.c, j = jane.c, i = race.i, dx = j.x - c.x, dz = j.z - c.z, d = Math.max(1, Math.hypot(dx, dz)), vr = ((j.vx - c.vx) * dx + (j.vz - c.vz) * dz) / d, ct = ctx.listener.context.currentTime;
    engineP.set(c.rpm, c.speed, c.wet, c.airborne, 1, Math.min(1, c.boost * 2), c.throttle); engineJ.set(j.rpm, j.speed, j.wet, j.airborne, clamp(1 - vr * 2 / 343, 0.8, 1.2), 0, j.throttle);
    panJ.positionX.setTargetAtTime(j.x, ct, 0.03); panJ.positionY.setTargetAtTime(j.y + 0.6, ct, 0.03); panJ.positionZ.setTargetAtTime(j.z, ct, 0.03);
    const space = course.enclosure(i); roofK += ((course.roof[i] ? 1 : 0) - roofK) * Math.min(1, dt * 3); sfx.setSpace(space, Math.max(1.5, course.half[i] - Math.abs(race.lat))); sfx.setPlace(roofK * 0.6, clamp(1 - space * 0.7, 0, 1)); sfx.setRace(c.speed, c.airborne, scrape);
    if ((gullAt -= dt) < 0) { gullAt = 4 + Math.random() * 7; const all = [...bills.flock, ...bills.wild].filter((g) => Math.hypot(g.x - c.x, g.z - c.z) < 120); if (all.length) call(pick(all)); }
  }
  function startAudio() {
    const ac = ctx.listener.context; if (ac.state !== 'running') ac.resume().catch(() => {}); sfx.setActive(true); if (engineP) return;
    try { engineP = sfx.engine(null, 0.62); panJ = sfx.pannerAt(at(0, 0, 0)); panJ.refDistance = 5; engineJ = sfx.engine(panJ, 0.85); engineP.start(); engineJ.start(); sfx.startAmbience(); if (O.music) sfx.startMusic(TRACKS); } catch (e) { console.warn('jetski: no sound', e); }
  }

  // ---------- start and stop ----------
  const ndc = new THREE.Vector2();
  function onClick(e) { if (f0.xr || exiting || again) return; const r = renderer.domElement.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); if (race.state === 'done') { const k = race.shown ? hud.clickButtons(ndc) : null; if (k) choose(k); } else if (hud.clickBack(ndc)) choose('exit'); }
  function setRate(on) { try { const s = renderer.xr.getSession?.(); if (!s?.updateTargetFrameRate || !s.supportedFrameRates) return; if (on) { rate = s.frameRate || 0; const l = [...s.supportedFrameRates], w = l.includes(72) ? 72 : Math.min(...l.filter((x) => x >= 72), 120); if (w !== rate) s.updateTargetFrameRate(w).catch(() => {}); } else if (rate && rate !== s.frameRate) s.updateTargetFrameRate(rate).catch(() => {}); } catch { /* as it is */ } }
  function start() {
    if (!built || active) return; active = true; calibrated = false; const { rig, camera } = ctx; keep = { parent: rig.parent, near: camera.near, far: camera.far, fov: camera.fov, p: camera.position.clone(), q: camera.quaternion.clone() };
    holder.add(rig); camera.near = 0.05; camera.far = 6000; camera.updateProjectionMatrix(); hud.mount(camera); controls.listen(true); renderer.domElement.addEventListener('click', onClick); reset(); fade = 1; fadeTo = 0; setRate(true); startAudio();
  }
  function stop() {
    if (!active) return; active = false; race.state = 'off'; setRate(false); controls.listen(false); controls.release(); renderer.domElement.removeEventListener('click', onClick); hud.gripHint(false); hud.unmount(); sfx.setActive(false); const { rig, camera } = ctx;
    if (rig.parent === holder) (keep.parent || scene).add(rig); rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); camera.near = keep.near; camera.far = keep.far; camera.fov = keep.fov; camera.position.copy(keep.p); camera.quaternion.copy(keep.q); camera.updateProjectionMatrix(); const t = ctx.listener.context.currentTime; for (const e of [engineP, engineJ]) e?.out.gain.setTargetAtTime(0, t, 0.1);
  }
  function dispose() { stop(); sfx?.stop?.(); scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose?.()); }); janeSplat?.splats.dispose?.(); }
  const api = { ready, scene, start, update, stop, dispose, summary, recenter() { calibrated = false; }, get active() { return active; }, debug: { O, race, ai, me, jane, holder, respawn, choose, get env() { return env; }, get course() { return course; }, get water() { return water; }, get wake() { return wake; }, get bills() { return bills; }, get props() { return props; }, get spray() { return spray; }, get hud() { return hud; }, get hands() { return hands; }, get janeSplat() { return janeSplat; }, get controls() { return controls; }, get sfx() { return sfx; }, get land() { return land; }, get plants() { return plants; }, get now() { return now; } } };
  return api;
}

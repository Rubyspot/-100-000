// The $100,000 jetski race, a module of the WebGPU rebuild (the shell's
// contract is in the project's notes):
//
//   const game = createJetski(ctx); await game.ready;
//   game.start(); each frame: game.update(f); game.stop(); game.dispose();
//
// One lap, about two minutes, of a drowned limestone country: a lagoon, a
// canyon, a sea cave with lanterns, a slalom, five jump ramps. Gulls drop a
// trail of $100 bills along the line. Jane races you. Riding well (bills in a
// row, close passes, slalom, big air, her slipstream) fills the boost.
import { ASSETS, LIGHT, THREE, createEnv, gunzip, loadTexture } from './env.js';
import { createLand } from './land.js';
import { createPlants } from './plants.js';
import { createWater } from './water.js';
import { createWake } from './wake.js';
import { createCourse } from './course.js';
import { Craft, TOP, bump, hitLand, hitThings, moveThings, pilot } from './craft.js';
import { SEAT, createJane, createSki } from './models.js';
import { createProps } from './props.js';
import { MAX_COMBO, STEP_VALUE, createBills } from './bills.js';
import { createSpray } from './spray.js';
import { createHands } from './hands.js';
import { createControls } from './controls.js';
import { COLORS, clock, createHud, loadFonts, money } from './hud.js';
import { Sfx } from './sfx.js';

export const GOAL = 100000;
const START_BACK = 14, UP = new THREE.Vector3(0, 1, 0), clamp = THREE.MathUtils.clamp;
const TRACKS = ['indecision-let-that-go.mp3', 'seagulls-love-too.mp3', 'on-my-own.mp3'].map((f) => new URL('../../../jetski/audio/' + f, import.meta.url).href);
const pick = (l) => l[(Math.random() * l.length) | 0];

export function createJetski(ctx) {
  const { renderer, params = new URLSearchParams() } = ctx, num = (k, d) => (params.has(k) && Number.isFinite(+params.get(k)) ? +params.get(k) : d), flag = (k, d = true) => (params.has(k) ? !['0', 'off', 'false'].includes(params.get(k)) : d);
  const O = { time: params.get('time') === 'day' ? 'day' : 'sunset', steer: num('steer', 1.3), assist: num('assist', 0.35), heave: num('heave', 1), back: num('back', 65), throttle: params.get('throttle') === 'any' ? 'any' : 'right', music: flag('music'), vignette: flag('vignette'), splat: flag('splat'), auto: params.get('auto'), at: params.has('at') ? num('at', 0) : null, ...ctx.options?.jetski };
  const scene = new THREE.Scene(), holder = new THREE.Group(); scene.add(holder);      // the holder follows the jetski; the rig sits in it
  let env, land, plants, water, wake, course, props, bills, spray, hands, controls, hud, sfx, janeSplat = null, built = false, active = false, eyeY = 1.5;
  const me = { c: new Craft(), ski: null }, jane = { c: new Craft(), ski: null };
  const layout = { grips: [new THREE.Vector3(), new THREE.Vector3()], pivot: new THREE.Vector3(), fit: new THREE.Vector3() };
  const race = {}, ai = {}; let now = 0, viewY = -0.27, fade = 0, fadeTo = 0, calibrated = false, calibAt = 0, scrape = 0, missCool = 0, slapCool = 0, closeCool = 0, exiting = false, again = false, engineP = null, engineJ = null, panJ = null, rate = 0, backAside = false, keep = null, gullAt = 3;

  const ready = (async () => {
    const [data, font, collision] = await Promise.all([fetch(ASSETS + 'course.json').then((r) => r.json()), loadFonts(), gunzip('collision.bin.gz')]);
    const light = LIGHT[O.time]; env = createEnv({ sunDir: new THREE.Vector3(...data.sun), skyTexture: await loadTexture(light.sky, { aniso: 1 }), light }); course = createCourse(data, collision); wake = createWake(renderer);
    const swell = 1; [land, plants, water] = await Promise.all([createLand({ env, rect: data.rect }), createPlants({ env, course: data }), createWater({ env, course: data, wake, swell })]); water.t = 0;
    [props, bills, me.ski, jane.ski] = await Promise.all([createProps({ env, course, data, font }), createBills({ env, course, water, onPickup, onMiss, onDrop: (g) => { if (Math.random() < 0.5) call(g); } }), createSki({ env, paint: 'player', font }), createSki({ env, paint: 'jane', font, riser: 0 })]);
    spray = createSpray({ env }); spray.surface = (x, z) => water.heightAt(x, z, now); scene.add(env.dome, land.group, plants.group, water.mesh, props.group, bills.group, spray.mesh, me.ski.root, jane.ski.root);
    eyeY = me.ski.eye.y; const b = me.ski.bar.position, g = me.ski.grips[1].position; layout.pivot.copy(b); layout.grips[0].set(-g.x, b.y + g.y, b.z + g.z); layout.grips[1].set(g.x, b.y + g.y, b.z + g.z);
    const rigStand = new THREE.Group(); holder.add(rigStand); hands = createHands({ env, light: me.ski.light, parent: rigStand }); hands.stand = rigStand; await hands.ready;
    controls = createControls({ holder, rig: ctx.rig, options: { gain: O.steer, throttleHand: O.throttle } });
    hud = createHud({ holder, font, eyeY, embedded: true, goal: GOAL, maxCombo: MAX_COMBO }); hud.attach(me.ski);
    if (O.splat) janeSplat = await createJane({ renderer, ski: jane.ski, light: jane.ski.light }).catch((e) => (console.warn('Jane\'s scan did not load:', e), null)); if (janeSplat) scene.add(janeSplat.splats);
    sfx = new Sfx(ctx.listener); await Promise.all([sfx.loadRecorded().catch(() => {}), sfx.loadEngine()]);
    built = true; reset(); race.state = 'off'; place(0.016, false);
    // Everything that will ever show is compiled now, not on its first frame in the headset.
    const hid = []; scene.traverse((o) => { if (!o.visible) { hid.push(o); o.visible = true; } }); const cam = new THREE.PerspectiveCamera(90, 1, 0.05, 6000); holder.add(cam); cam.position.y = eyeY; hud.mount(cam); scene.updateMatrixWorld(true);
    try { await renderer.compileAsync(scene, cam); } catch (e) { console.warn('jetski: compile', e); }
    hud.unmount(); cam.removeFromParent(); for (const o of hid) o.visible = false; return api;
  })();

  // ---------- race state ----------
  function reset() {
    const n = course.n, i = O.at !== null ? course.at(O.at) : (n - Math.round(START_BACK / course.step)) % n, d = O.at !== null ? i * course.step : -START_BACK, yaw = Math.atan2(-course.tx[i], -course.tz[i]);
    for (const [who, s] of [[me, -2.6], [jane, 2.6]]) { const x = course.x[i] + course.rx(i) * s, z = course.z[i] + course.rz(i) * s; who.c.reset(x, z, yaw, water.heightAt(x, z, now)); who.c.lastI = i; }
    Object.assign(race, { state: 'ready', clock: 0, i, dist: d, lat: 0, finish: null, rank: 2, count: 3, beep: 4, readyAt: now, msg: 0, barkAt: now - 4, stuck: 0, lost: 0, wrong: 0, gate: 1, meter: 0.25, bonus: 0, air: 0, ramp: false, half: false, goal: false, more: 1, max: false, hits: 0, greeted: false, shift: 0, noGas: 0, boostSaid: false, slalom: 0, sl: 0, result: null, shown: false, doneAt: 0, draft: 0, close: 0, closeHits: 0, cave: false, lastBoost: -9 });
    Object.assign(ai, { i, dist: d, finish: null, side: 0 }); while (race.gate < course.gates.length && course.gates[race.gate].d < d) race.gate++; while (race.sl < course.slalom.length && course.slalom[race.sl].i * course.step < d) race.sl++;
    for (const o of course.things) { o.x = o.hx; o.z = o.hz; o.vx = o.vz = 0; }
    viewY = me.c.y; layout.fit.set(0, 0, 0); wake.reset(); spray.reset(); bills.reset(now, Math.max(0, d)); controls.release(); hud.results(null, now); hud.panel(''); exiting = false; if (O.auto && O.at !== null) race.state = 'race';
  }
  const bark = (text, force = false) => { if (!force && now - race.barkAt < 6) return; race.barkAt = now; hud.say(text, now); };
  const say = (a, b, color, s = 1.5) => { race.msg = now + s; hud.panel(a, b, { color }); };
  const at3 = { x: 0, y: 0, z: 0 }, at = (x, y, z) => { at3.x = x; at3.y = y; at3.z = z; return at3; };
  const call = (g) => sfx.gull(at(g.x, g.y, g.z));
  const fill = (v) => { const was = race.meter; race.meter = Math.min(1, race.meter + v); if (was < 1 && race.meter >= 1) { sfx.chime(4); if (!race.boostSaid) { race.boostSaid = true; say('BOOST!', f0.xr ? 'Lift and squeeze the left index finger' : 'Hold Shift', COLORS.yellow, 1.8); } } };
  const cash = (v) => { race.bonus += v; };
  const total = () => bills.state.money + race.bonus;
  function haptic(power, ms) { for (const s of f0.session?.inputSources || []) try { s.gamepad?.hapticActuators?.[0]?.pulse(Math.min(1, power), ms); } catch { /* none */ } }

  function onPickup(b, v) {
    const s = bills.state; sfx.pickup(s.combo, b.gold); hud.pop('+' + money(v), b.gold ? COLORS.mint : s.combo >= MAX_COMBO ? COLORS.yellow : COLORS.cream); fill(b.gold ? 0.35 : 0.035 + s.combo * 0.002); haptic(0.25, 25);
    if (b.gold) bark(pick(['Golden! Ten grand, just like that!', 'Ooh, the gold one!']), true);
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
  const lean = { x: 0, z: 0 };
  function seat(dt) {
    const rig = ctx.rig; if (!f0.xr) { calibrated = true; rig.position.set(0, eyeY, 0); rig.rotation.set(0, 0, 0); ctx.camera.position.set(0, 0, 0); ctx.camera.rotation.set(num('look', -0.13), 0, 0); lean.x = lean.z = 0; return; }
    if (!calibrated) return calibrate(); if (!readHead()) return; rig.updateMatrix(); const h = _a.copy(head).applyMatrix4(rig.matrix), riding = race.state !== 'ready'; if (riding) h.add(layout.fit);
    // Leaning the body leans the hull, sideways and back.
    lean.x += ((Math.abs(h.x) < 0.05 ? 0 : -clamp(h.x / 0.24, -1, 1)) - lean.x) * Math.min(1, dt * 8); lean.z += (clamp((h.z - 0.02) / 0.22, -1, 1) - lean.z) * Math.min(1, dt * 8);
    // Sat down, stood up or shifted: the seat follows.
    const far = riding ? Math.abs(h.y - eyeY) > 0.3 || Math.hypot(h.x, h.z) > 0.45 : Math.hypot(h.x, h.z) > 0.3 || Math.abs(h.y - eyeY) > 0.22; race.shift = far ? race.shift + dt : 0;
    if (riding && race.shift > 1.5) { race.shift = 0; layout.fit.x -= h.x; layout.fit.y += eyeY - h.y; layout.fit.z -= h.z; } else if (!riding && race.shift > 0.8 && now - calibAt > 1 && !controls.input.riding) { race.shift = 0; calibrate(); }
  }

  // ---------- the ride ----------
  const world = { water: (x, z, o) => water.sample(x, z, now, o), ramp: (x, z) => course.rampHeight(x, z) }, height = (x, z) => water.heightAt(x, z, now), drive = { throttle: 0, steer: 0, lean: 0, pitch: 0 }, idle = { throttle: 0, steer: 0, lean: 0, pitch: 0 };
  function advance(s, c) { const i = course.nearest(c.x, c.z, s.i); let d = i - s.i; if (d > course.n / 2) d -= course.n; if (d < -course.n / 2) d += course.n; s.i = i; s.dist += d * course.step; s.lat = (c.x - course.x[i]) * course.rx(i) + (c.z - course.z[i]) * course.rz(i); }
  function janeRides(dt) {
    const c = jane.c, p = me.c; advance(ai, c); if (race.state !== 'race' && race.state !== 'done') return idle; const i = ai.i, dx = p.x - c.x, dz = p.z - c.z, parked = race.state === 'done'; let side = 0; const room = Math.min(parked ? 3.2 : 2.2, Math.max(0, course.half[i] - 4));
    if (Math.hypot(dx, dz) < (parked ? 26 : 9)) side = (dx * course.rx(i) + dz * course.rz(i) > 0 ? -1 : 1) * room; ai.side += (side - ai.side) * Math.min(1, dt * 1.5);
    // She keeps it close: waits when ahead, digs in when far behind. A tidy lap beats her.
    const gap = ai.dist - race.dist, r = pilot(c, course, ai, ai.side, 0.94); c.power = 0.98; if (gap < -45) c.power = 1.4; else if (gap < -12) c.power = 1.18; if (gap > 30) r.throttle *= 0.62; else if (gap > 12) r.throttle *= 0.86; if (ai.finish !== null) r.throttle = 0.3; return r;
  }
  function knocked(v, lines) { if (race.state !== 'race') return; race.hits++; bills.knock(); race.meter = Math.max(0, race.meter - 0.1); haptic(0.3 + v * 0.08, 90); bark(pick(lines)); }
  const LINES = { buoy: ['Buoys are not bumpers!', 'Bonk!'], gate: ['Through the arch, not into it!'], ramp: ['Hit the ramp head on!'] };
  function ride(dt, input) {
    const c = me.c, j = jane.c, on = race.state === 'race'; Object.assign(drive, { throttle: on ? input.throttle : 0, steer: input.steer, lean: lean.x, pitch: lean.z });
    if (race.state === 'done') { const p = pilot(c, course, race); drive.steer = p.steer; drive.throttle = now - race.doneAt < 2 ? 0.35 : 0; }
    else if (O.auto && on) { Object.assign(drive, pilot(c, course, race, O.auto === 'wander' ? 2.6 * Math.sin(now * 0.31) + 1.6 * Math.sin(now * 0.83) : 0)); if (race.meter >= 1) input.boost = true; }
    else if (on && O.assist > 0 && c.speed > 5) {
      // A little help near the rocks: toward the line when the bow points at a wall.
      const s = Math.sin(c.yaw), k = Math.cos(c.yaw), look = 0.75 * c.speed, d = Math.min(course.dist(c.x - s * look, c.z - k * look), course.dist(c.x - s * look * 0.5, c.z - k * look * 0.5)), danger = clamp((3.2 - d) / 3.2, 0, 1); if (danger > 0) drive.steer = clamp(drive.steer + pilot(c, course, race).steer * danger * O.assist, -1, 1);
    }
    // Boost: at least a third in the tank; it burns what is there.
    if (on && input.boost && race.meter >= 0.3 && c.boost <= 0) { c.boost = 0.7 + race.meter * 2.1; race.meter = 0; race.lastBoost = now; sfx.boost(); haptic(0.8, 180); spray.burst(c.x + Math.sin(c.yaw) * 1.6, height(c.x, c.z) + 0.1, c.z + Math.cos(c.yaw) * 1.6, 3, me.ski.light.value.y, c.vx, c.vz); }
    c.power = 1 + 0.012 * bills.state.combo; c.step(dt, drive, world); j.step(dt, janeRides(dt), world);
    const b = bump(c, j); if (b > 1.6) { sfx.thud(b, null); haptic(0.5, 70); if (on) bark(pick(['Hey! Watch my paint!', 'Bumper boats? Okay!'])); }
    const hit = hitLand(c, course); scrape = c.scrape; if (hit > 1.4) { sfx.thud(hit, null); spray.burst(c.hitX, height(c.hitX, c.hitZ) + 0.3, c.hitZ, Math.min(4, hit * 0.5), me.ski.light.value.y); if (hit > 2.4) knocked(hit, course.half[race.i] < 10 ? ['Rocks are hard, huh?', 'That canyon bites!'] : ['Watch the rocks!', 'Careful, that island was there first.']); } hitLand(j, course);
    hitThings(c, course, height, (kind, v, x, z) => { sfx.bonk(v, kind, null); spray.burst(x, height(x, z) + 0.2, z, Math.min(3, 0.5 + v * 0.3)); if (v > (kind === 'buoy' ? 6 : 3)) knocked(v, LINES[kind] || ['Oops!']); });
    hitThings(j, course, height, (kind, v, x, z) => { if (v > 2) sfx.bonk(v, kind, at(x, height(x, z), z)); }); moveThings(course, dt);

    // Off a ramp or a wave, and back down.
    const onRamp = course.rampHeight(c.x, c.z) > -50; if (race.ramp && !onRamp && c.speed > 7) sfx.boing(); race.ramp = onRamp; if (c.airborne) race.air = Math.max(race.air, c.air); slapCool -= dt;
    for (const q of [c, j]) {
      const l = Math.max(q.landing, q.slam * 0.45); if (q === c && l > 0.7 && l < 1.8 && slapCool < 0) { sfx.slap(l * 1.6); slapCool = 0.16; haptic(0.12 + l * 0.08, 25); } if (q.landing < 1.8) continue; const w = height(q.x, q.z);
      sfx.splash(q.landing, q === c ? null : at(q.x, w, q.z)); spray.burst(q.x, w + 0.1, q.z, q.landing * 1.1, 1, q.vx, q.vz); wake.hit(q.x, q.z, 1.1 + q.landing * 0.16, Math.min(1.6, q.landing * 0.28)); if (q === c) haptic(0.2 + q.landing * 0.12, 90);
    }
    if (c.landing > 0) { if (race.air > 0.75 && on) { const v = Math.round(race.air * 40) * 100; cash(v); hud.pop('AIR +' + money(v), COLORS.sky); fill(Math.min(0.4, race.air * 0.28)); bark(pick(race.air > 1.3 ? ['Whoa! Big air!', 'You can fly?!'] : ['Nice jump!', 'Stuck the landing!'])); } race.air = 0; }
    advance(race, c); if (!on) return;

    // Style: close passes, the slalom, her slipstream.
    const d = course.dist(c.x, c.z); closeCool -= dt; if (d < 1.7 && c.speed > 14 && scrape === 0) race.close += dt; else if (race.close > 0.18 && d > 1.9 && closeCool < 0 && race.hits === race.closeHits) { closeCool = 2.5; race.close = 0; cash(1000); hud.pop('CLOSE! +$1,000', COLORS.pink); fill(0.14); sfx.chime(2); } else if (d > 1.9) { race.close = 0; race.closeHits = race.hits; }
    const q = course.slalom[race.sl]; if (q) { let g = race.i - q.i; if (g > course.n / 2) g -= course.n; if (g < -course.n / 2) g += course.n; if (g >= 0 && g < 40) { const lat = (q.hx - course.x[q.i]) * course.rx(q.i) + (q.hz - course.z[q.i]) * course.rz(q.i); if ((race.lat - lat) * q.side > 0.6) { race.slalom++; sfx.chime(race.slalom); fill(0.1); cash(500 * race.slalom); hud.pop(`SLALOM +${money(500 * race.slalom)}`, COLORS.mint); if (race.slalom === course.slalom.length) { say('SLALOM QUEEN', '+$10,000', COLORS.mint, 1.6); cash(10000); bark('Every single one! Show-off!', true); } } else race.slalom = 0; race.sl++; } }
    const jx = j.x - c.x, jz = j.z - c.z, jd = Math.hypot(jx, jz), ahead = (-Math.sin(c.yaw) * jx - Math.cos(c.yaw) * jz) / Math.max(jd, 0.1); if (jd > 3 && jd < 16 && ahead > 0.96 && c.speed > 12) { race.draft += dt; fill(dt * 0.10); c.vx += -Math.sin(c.yaw) * 1.1 * dt; c.vz += -Math.cos(c.yaw) * 1.1 * dt; if (race.draft > 0.8 && race.draft - dt <= 0.8) { hud.pop('SLIPSTREAM', COLORS.sky); } } else race.draft = 0;
    const g = course.gates[race.gate]; if (g && race.dist >= g.d) { if (Math.abs(race.lat) < g.half + 1.5) sfx.gate(); race.gate++; }
    // Stuck, lost or facing the wrong way.
    race.stuck = drive.throttle > 0.5 && c.speed < 1.3 ? race.stuck + dt : 0; const off = Math.hypot(c.x - course.x[race.i], c.z - course.z[race.i]); race.lost = off > 60 ? race.lost + dt : 0; const along = -Math.sin(c.yaw) * course.tx[race.i] - Math.cos(c.yaw) * course.tz[race.i]; race.wrong = along < -0.35 && c.speed > 3 ? race.wrong + dt : 0; if (race.stuck > 3 || race.lost > 5) respawn();
  }
  function respawn() { const i = race.i, l = course.lat[i]; me.c.reset(course.x[i] + course.rx(i) * l, course.z[i] + course.rz(i) * l, Math.atan2(-course.tx[i], -course.tz[i]), 0); race.stuck = race.lost = 0; fade = 1; fadeTo = 0; bark('Back on the line. Go go go!', true); }

  // ---------- drawing ----------
  const crafts = [me.c, jane.c];
  function place(dt, step = true) {
    const c = me.c; water.t = now; env.u.time.value = now; me.ski.place(c, water, dt, 0.35); jane.ski.place(jane.c, water, dt);
    if (step) viewY += c.vy * 0.9 * dt * O.heave; viewY += (-0.27 + (c.y + 0.27) * O.heave - viewY) * (step ? Math.min(1, dt * 12) : 1); holder.position.set(c.x, viewY, c.z); holder.rotation.y = c.yaw; holder.updateMatrixWorld(true);
    eye.set(0, eyeY, 0).applyMatrix4(holder.matrixWorld); if (active) ctx.camera.getWorldDirection(dir); else dir.set(-Math.sin(c.yaw), 0, -Math.cos(c.yaw)); const l = Math.hypot(dir.x, dir.z) || 1; dir.x /= l; dir.z /= l; if (f0.xr && l < 0.3) dir.set(-Math.sin(c.yaw), 0, -Math.cos(c.yaw));
    env.dome.position.copy(eye); land.update(eye); plants.update(eye); water.update(now, eye); props.update(now, eye, dir, water); if (janeSplat) { janeSplat.show(Math.hypot(jane.c.x - eye.x, jane.c.z - eye.z) < 170); janeSplat.update(); }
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
    const T = total(); hud.dash({ money: T, combo: bills.state.combo, meter: c.boost > 0 ? c.boost / 2.8 : race.meter, kmh: Math.round(c.speed * 3.6), boost: c.boost > 0, rank: race.state === 'race' ? race.rank : race.state === 'done' ? (race.result.won ? 1 : 2) : 0, time: clock(race.finish ?? race.clock), lap: race.dist / course.length, janeLap: ai.dist / course.length, fps: params.has('fps') ? Math.round(fps) : 0 }, now);
    fps += (1 / dt - fps) * 0.05; hud.vignette(Math.min(1, Math.abs(c.wy) / 1.1) * 0.55, O.vignette && f0.xr); fade += clamp(fadeTo - fade, -dt * 2.4, dt * 2.4); hud.fade(fade); hud.update(dt, now); missCool -= dt;
  }
  let fps = 72;
  function flow(dt, input) {
    const xr = f0.xr, hand = input.handsSeen > 0;
    if (race.state === 'ready') {
      hud.gripHint(xr && !input.riding); if (now > race.msg) { if (hand) hud.panel('GRAB THE BAR', 'Sit down and make a fist on a grip. The right hand is the throttle.', { size: 120 }); else if (xr) hud.panel('GRAB THE BAR', 'Right trigger: throttle. Turn your hands to steer. Left trigger: boost.', { size: 120 }); else hud.panel('PRESS SPACE', 'W or ↑ go · A D or ← → steer · Shift boost', { size: 120 }); }
      if (!race.greeted && now - race.readyAt > 1.2) { race.greeted = true; bark('Follow the gulls and grab the cash!', true); }
      if ((input.engaged || O.auto) && calibrated && now - race.readyAt > 0.6) { race.state = 'count'; race.count = 3; race.beep = 4; hud.gripHint(false); if (O.music) sfx.restartMusic(); }
    } else if (race.state === 'count') {
      race.count -= dt; const n = Math.ceil(race.count); if (n < race.beep) { race.beep = n; sfx.beep(n <= 0); haptic(0.3, 40); }
      if (race.count <= 0) { race.state = 'race'; race.clock = 0; say('GO!', '', COLORS.pink, 0.9); } else hud.panel(String(n), n === 3 ? (hand ? 'Right fist is the throttle' : 'Ride through the bills') : n === 2 ? (hand ? 'Turn a fist to steer, one hand is enough' : 'Lean into the turns') : 'Catch $100,000!');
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
    if (!race.cave && course.roof[(race.i + 20) % course.n] && race.i > 1300) { race.cave = true; bark('Lights on. Hear that echo?', true); }
    if (race.wrong > 2) { hud.panel('WRONG WAY', 'Turn around', { color: COLORS.pink, size: 130 }); race.msg = now + 0.3; } else if (race.noGas > 1.5 && now > race.msg) { hud.panel('RIGHT HAND', controls.input.device === 'controller' ? 'Squeeze the right trigger to go' : 'Close your right fist on the grip to go', { color: COLORS.yellow, size: 120 }); race.msg = now + 0.3; } else if (now > race.msg) hud.panel('');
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
    roofK += ((course.roof[i] ? 1 : 0) - roofK) * Math.min(1, dt * 3); const narrow = clamp((13 - course.half[i]) / 6, 0, 1), open = me.ski.light.value.x; sfx.setSpace(Math.max(roofK, narrow * 0.55 * (1.15 - open * 0.5)), Math.max(1.5, course.half[i] - Math.abs(race.lat))); sfx.setPlace(roofK, clamp(open, 0, 1)); sfx.setRace(c.speed, c.airborne, scrape);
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
  const api = { ready, scene, start, update, stop, dispose, summary, recenter() { calibrated = false; }, get active() { return active; }, debug: { O, race, ai, me, jane, holder, TOP, respawn, choose, get env() { return env; }, get course() { return course; }, get water() { return water; }, get wake() { return wake; }, get bills() { return bills; }, get props() { return props; }, get spray() { return spray; }, get hud() { return hud; }, get hands() { return hands; }, get janeSplat() { return janeSplat; }, get controls() { return controls; }, get sfx() { return sfx; }, get land() { return land; }, get plants() { return plants; }, get now() { return now; } } };
  return api;
}

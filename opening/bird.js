// The gull's part in the opening. The bird itself (its model, clips, voice and
// how it banks and beats its wings) is webgpu/src/gull/; this decides where it
// goes and when it does what:
//
//   arrive()  flies in from the far side as the portal opens and lands on the
//             bottom of its rim, facing the player
//   watch()   looks at them, up to the ceiling, after the falling bill
//   fetch()   flies over to the bill, wherever the player's hand holds it or
//             the air does, hangs in front of it, clicks its beak, bites it by
//             the edge, tugs it out of the fingers, peels off in a steep bank
//             and flies home through the portal, its wings in to fit the hole
//
// Every leg of the flight is the smoothest curve to where the target is right
// now, worked out again each frame, so it follows a hand that moves and never
// jumps. The beak's tip is what arrives: the body is placed so that it does.
import * as THREE from 'three';
import { LENGTH, WIDTH } from './bill.js';

const UP = new THREE.Vector3(0, 1, 0), ALONG = new THREE.Vector3(0, 0, 1);
const REACH = 0.085, ABOVE = 0.08; // the beak hangs this far behind and over the edge before it snaps
const KEEP_OFF = 0.62;     // its body never comes closer to the player's eyes
// Where it can bite the bill (metres from its middle, on either half): this
// deep over the long edge, the short one and the corners.
const DEEP = 0.013, END = LENGTH / 2 - DEEP, EDGE = WIDTH / 2 - DEEP;
const BITES = [[0.047, EDGE], [0.047, -EDGE], [END, 0], [END - 0.004, EDGE - 0.004], [END - 0.004, 0.004 - EDGE]];
const TUG_SEC = 0.62;
const LUNGE_SEC = 0.28;
const FLARE_SEC = 0.7;     // before it lands it brakes with its wings
const FOLD_SEC = 0.34;     // before the wall it closes them: the hole is narrower than they are
const PAST_SEC = 0.13;     // and opens them again when its tail is through
const BANK = 1.0;          // radians, how steeply it leans into the turn with the bill
const CRUISE = 3.0;        // m/s on average, through the world behind the portal

const clamp = THREE.MathUtils.clamp;
const smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion();

// events: onSnap(fromHand), onTug(k), onTaken(fromHand), onThrough, onGone, onClick, onLand
// gate(out): the place (in the scene) of a window or a door in the world
// behind the portal, by which the gull comes in and leaves; null: an open world.
export function createBird({ gull, bill, portal, events, gate = null, space }) {
  // The opening has a space of its own (space: its root): what the gull's
  // bones say about the scene is brought into it, what it looks at out of it.
  const toSpace = new THREE.Quaternion(), _look = new THREE.Vector3();
  const beakAt = (out) => space.worldToLocal(gull.beakTip.getWorldPosition(out));
  const beakTurn = (out) => { gull.beakTip.getWorldQuaternion(out); return out.premultiply(space.getWorldQuaternion(toSpace).invert()); };
  const pos = new THREE.Vector3(), vel = new THREE.Vector3(); // its body's middle
  const eye = new THREE.Vector3(0, 1.6, 0), forward = new THREE.Vector3(0, 0, -1); // the player's, and the way into the world
  const face = new THREE.Vector3(0, 0, 1);      // where it looks along when it is slow
  const goal = new THREE.Vector3(), goalV = new THREE.Vector3(), tip = new THREE.Vector3(), offset = new THREE.Vector3(0, 0.02, 0.28);
  const away = new THREE.Vector3(), side = new THREE.Vector3(), soles = new THREE.Vector3();
  const hang = new THREE.Vector3(0, -1, 0);     // the way the bill hangs from its beak
  const turn = { from: new THREE.Vector3(), sign: 1 };
  const watch = { on: false, at: new THREE.Vector3() };
  const glance = { at: new THREE.Vector3(), held: 9, rest: 0, on: false }; // where it looks right now
  const bite = { u: END, v: 0 };                // where on the bill it goes for
  const pull = new THREE.Vector3();             // from the fingers to the beak, when it bit
  const mouthUp = new THREE.Vector3(0, 1, 0);   // up from the upper beak, in the frame of its tip
  const mouthOut = new THREE.Vector3(0, 0, 1);  // and out of it
  let faceUp = 1;                               // which face of the bill is to the front
  let mode = 'gone', since = 0, left = 0, clicks = 0, wanted = 0, has = false, grabbed = null, open = 0;

  const go = (name, seconds = 0) => { mode = name; since = 0; left = seconds; };

  // One step along the cubic that is at `to` with velocity `toV` in `T` seconds.
  function step(to, toV, T, dt) {
    if (T <= dt * 1.01) { pos.copy(to); vel.copy(toV); return; }
    for (const k of ['x', 'y', 'z']) {
      const d = to[k] - pos[k], v = vel[k], w = toV[k];
      const a = (6 * d - 2 * T * (2 * v + w)) / (T * T), j = (-12 * d + 6 * T * (v + w)) / (T * T * T);
      pos[k] += v * dt + (a * dt * dt) / 2 + (j * dt * dt * dt) / 6;
      vel[k] += a * dt + (j * dt * dt) / 2;
    }
  }
  // Stays with a target that moves: a critically damped spring, exact.
  function stay(to, hz, dt) {
    const w = 2 * Math.PI * hz, e = Math.exp(-w * dt);
    for (const k of ['x', 'y', 'z']) {
      const x = pos[k] - to[k], c = vel[k] + w * x;
      pos[k] = to[k] + (x + c * dt) * e;
      vel[k] = (c - w * (x + c * dt)) * e;
    }
  }
  // A bird doesn't follow a thing with its eyes: it holds its head still and
  // jerks it on when the thing has moved, or every now and then.
  function steady(dt) {
    glance.held += dt;
    _a.subVectors(watch.at, pos).normalize(); _b.subVectors(glance.at, pos).normalize();
    const off = Math.acos(clamp(_a.dot(_b), -1, 1));
    if (!glance.on || off > 0.16 || (off > 0.03 && glance.held > glance.rest)) {
      glance.on = true; glance.held = 0; glance.rest = 0.35 + 0.6 * Math.random();
      glance.at.copy(watch.at);
    }
    return glance.at;
  }
  // Never into the player's face: slides round them instead.
  function keepOff() {
    _a.subVectors(pos, eye); const dy = _a.y; _a.y = 0;
    const d = _a.length();
    if (Math.abs(dy) > 0.75 || d >= KEEP_OFF) return;
    if (d < 1e-3) _a.copy(forward); else _a.divideScalar(d);
    pos.x = eye.x + _a.x * KEEP_OFF; pos.z = eye.z + _a.z * KEEP_OFF;
    const into = vel.dot(_a);
    if (into < 0) vel.addScaledVector(_a, -into);
  }

  // The way from the portal to the gate, level: fills `outward` and returns
  // how far it is.
  const gateAt = new THREE.Vector3(), outward = new THREE.Vector3();
  function toGate() {
    gate(gateAt);
    outward.subVectors(gateAt, portal.place.center).setY(0);
    const d = outward.length();
    outward.divideScalar(Math.max(d, 1e-3));
    return d;
  }

  // The bottom of the open portal's rim, on the cut edge of the wall.
  function rim(out) {
    const { center, normal, radius } = portal.place;
    return out.copy(center).addScaledVector(UP, -radius * Math.max(portal.hole, 0.5)).addScaledVector(normal, -0.028);
  }
  const perchFace = (out) => { out.subVectors(eye, portal.place.center).setY(0); return out.lengthSq() > 1e-6 ? out.normalize() : out.copy(portal.place.normal); };
  // Where its body's middle is when its soles are at `at`, turned to `dir`.
  function standing(at, dir, out) {
    _q.setFromUnitVectors(_a.set(0, 0, 1), dir);
    return out.copy(at).sub(_b.copy(gull.feet).applyQuaternion(_q));
  }

  // The bill hanging from the beak, by the end it snapped.
  function beakGrip(out) {
    beakAt(out.pos).addScaledVector(_a.copy(mouthOut).applyQuaternion(beakTurn(_q)), -0.005);
    out.along.copy(hang);
    out.normal.set(0, 0, faceUp).applyQuaternion(gull.object.quaternion);
    return out;
  }
  // While both pull: the player's fingers hold it, and it points at the beak.
  // The paper lies flat in the beak, whichever way the fingers hold it, so it
  // twists between them.
  function tugGrip(out) {
    grabbed.grip(out);
    const k = clamp(since / TUG_SEC, 0, 1), won = smooth(k);
    _c.copy(pull).addScaledVector(UP, 0.20 * won + 0.24 * jerk).addScaledVector(away, 0.22 * won + 0.16 * jerk).normalize();
    out.normal.addScaledVector(_c, -out.normal.dot(_c));
    if (out.normal.lengthSq() < 1e-4) out.normal.crossVectors(_c, UP);
    out.normal.normalize();
    beakTurn(_q);
    _a.copy(mouthUp).applyQuaternion(_q);
    _a.addScaledVector(_c, -_a.dot(_c)).normalize();
    if (_a.dot(out.normal) < 0) _a.negate(); // either face up will do
    const by = clamp(Math.atan2(_b.crossVectors(out.normal, _a).dot(_c), _a.dot(out.normal)), -1, 1) * smooth(since / 0.12);
    // The fingers give a little, the paper the rest.
    out.normal.applyAxisAngle(_c, 0.35 * by);
    const { u, v } = bill.state, du = bite.u - u, dv = bite.v - v;
    bill.twist((0.65 * by) / Math.max(Math.abs(du), 0.03));
    // The line from the fingers to the beak is not the paper's own middle line.
    out.along.copy(_c).applyAxisAngle(out.normal, Math.atan2(du * -v - dv * -u, du * -u + dv * -v));
    return out;
  }

  function beakTarget(out) { return bill.pointAt(bite.u, bite.v, out); }
  // The edge a beak from above and behind meets first; not on the half the
  // fingers hold (`only`: 1 or -1, 0 when nobody holds it). It keeps to the
  // one it has unless another is clearly better.
  function pickBite(only) {
    let best = -Infinity, bu = bite.u, bv = bite.v;
    for (const half of [1, -1]) {
      if (only && half !== only) continue;
      for (const [u, v] of BITES) {
        bill.pointAt(half * u, v, _a);
        const had = bite.u === half * u && bite.v === v;
        const score = _a.y + 0.45 * _a.dot(away) + (had ? 0.012 : 0);
        if (score > best) { best = score; bu = half * u; bv = v; }
      }
    }
    bite.u = bu; bite.v = bv;
  }

  // ---------- each frame ----------

  function update(t, dt, player) {
    if (mode === 'gone') return;
    since += dt; left -= dt;
    eye.copy(player.eye); forward.copy(player.forward);
    const holding = grabbed && bill.mode === 'held' && !has;
    let looking = watch.on ? steady(dt) : null;
    let beak = 0;

    if (mode === 'arrive') {
      perchFace(face);
      standing(rim(soles), face, goal);
      goalV.copy(face).multiplyScalar(0.32); goalV.y = -0.22;
      step(goal, goalV, left, dt);
      // It stands up in the air to brake, beats, and folds its wings on the rim.
      if (left < FLARE_SEC && !flared) { flared = true; gull.play('flare', { fade: 0.2, auto: false }); }
      gull.steer(pos, vel, dt, { face });
      if (left < 0.14) gull.play('perch', { fade: 0.3, auto: false });
      if (left <= 0) { go('perch'); vel.set(0, 0, 0); events.onLand?.(); }
    } else if (mode === 'perch') {
      perchFace(face);
      rim(soles);
      standing(soles, face, goal);
      stay(goal, 4, dt);
      gull.object.position.copy(pos);
      gull.object.quaternion.slerp(_q.setFromUnitVectors(_a.set(0, 0, 1), face), 1 - Math.exp(-9 * dt));
      if (wanted && since > 0.25) {
        // Off the rim with a hop.
        wanted = 0; clicks = 0;
        gull.play('takeoff', { fade: 0.08, auto: true });
        vel.copy(face).multiplyScalar(0.55); vel.y = 1.05;
        go('over', clamp(0.5 + bill.root.position.distanceTo(pos) / 2.5, 0.8, 1.8));
      }
    } else if (mode === 'over' || mode === 'hover' || mode === 'lunge' || mode === 'tug') {
      // In front of the bill, across from the player, beak toward it.
      const at = bill.root.position;
      away.subVectors(at, eye).setY(0);
      const near = away.length();
      if (near < 0.05) away.copy(forward); else away.divideScalar(near);
      if (mode === 'over' || mode === 'hover') pickBite(holding ? (grabbed.u > 0 ? -1 : 1) : 0);
      beakTarget(tip);
      looking = tip;
      face.copy(away).negate();
      const reach = mode === 'lunge' || mode === 'tug' ? 0 : REACH;
      goal.copy(tip).addScaledVector(away, reach).sub(offset);
      if (reach) goal.y += ABOVE; // so the player sees its face over the paper
      if (mode === 'over') {
        goalV.copy(away).multiplyScalar(-0.25);
        step(goal, goalV, Math.max(left, 0.12), dt);
        if (left <= 0.14) { go('hover'); gull.play('hover', { fade: 0.2, auto: false }); }
      } else if (mode === 'hover') {
        goal.addScaledVector(UP, 0.012 * Math.sin(t * 5.1));
        stay(goal, 1.7, dt);
        // Click, click, and then for it.
        const patience = holding ? 1.02 : 0.66, want = holding ? 2 : 1, next = 0.2 + clicks * 0.38;
        if (clicks < want && since > next - 0.14) beak = 0.6;
        if (clicks < want && since > next) { clicks++; gull.beakClick(); events.onClick?.(); }
        if (since > patience) { go('lunge', LUNGE_SEC); snapped = false; gull.play('reach', { fade: 0.12 }); }
      } else if (mode === 'lunge') {
        step(goal, _c.copy(away).multiplyScalar(-0.4), Math.max(left, 0.05), dt);
        beak = 0.8 * smooth((LUNGE_SEC - left) / 0.12);
        // The beak starts to shut a moment before it is there.
        if (left <= (gull.clips.snap?.hit ?? 0) && !snapped) { snapped = true; gull.play('snap', { fade: 0.05 }); }
        if (snapped) beak = 0;
        if (left <= 0) snap(holding);
      } else {
        // The tug: the paper is tight and slips through the fingers in jerks.
        const k = since / TUG_SEC;
        jerk = Math.max(0, Math.sin(since * Math.PI * 2 * 4.8));
        bill.taut = smooth(since / 0.12);
        if (grabbed) bill.slip(Math.sign(grabbed.u) * (0.0615 + 0.011 * smooth(k * 1.4) + 0.0025 * jerk * k));
        if (jerk > 0.95 && !tugged) { tugged = true; grabbed?.pulse(0.45 + 0.4 * k, 45); events.onTug?.(k); } else if (jerk < 0.2) tugged = false;
        stay(goal, 5, dt);
        if (since >= TUG_SEC || !holding) take(true);
      }
      keepOff();
      gull.steer(pos, vel, dt, { face });
    } else if (mode === 'turn') {
      // It peels off: leans over into the turn and slips a little down and to
      // the side, goes round, and beats its wings again to pull out for the
      // portal. The wing on the player's side points up meanwhile, and both are
      // half in: spread and level, they are as wide as an arm is long, and
      // would go through the player's face.
      const k = clamp(1 - left / turn.seconds, 0, 1);
      if (k > 0.04 && !tucked) { tucked = true; gull.play('tuck', { fade: 0.08, auto: false }); }
      if (k > 0.62 && !opened && turn.wide) { opened = true; gull.play('carry', { fade: 0.18, auto: false }); }
      goal.copy(turn.to); goalV.copy(turn.v);
      step(goal, goalV, left, dt);
      keepOff();
      const round = (at) => face.copy(turn.from).applyAxisAngle(UP, -turn.sign * Math.PI * smooth((at - 0.1) / 0.8)); // the way it goes
      // The head goes first, and stays level.
      looking = tip.copy(round(k + 0.16)).multiplyScalar(2).add(pos).addScaledVector(UP, 0.05);
      gull.steer(pos, vel, dt, { face: round(k) });
      const lean = smooth(k / 0.3) * (1 - smooth((k - 0.52) / 0.48));
      gull.object.quaternion.multiply(_q.setFromAxisAngle(ALONG, turn.sign * BANK * lean));
      gull.object.position.y -= 0.07 * Math.sin(Math.PI * k) ** 2;
      if (left <= 0) homeward();
    } else if (mode === 'home') {
      const { center } = portal.place;
      goal.copy(center).addScaledVector(UP, 0.04).addScaledVector(forward, 0.05);
      goalV.copy(forward).multiplyScalar(2.3);
      step(goal, goalV, left, dt);
      face.copy(forward);
      gull.steer(pos, vel, dt, { face });
      if (left < FOLD_SEC && !folded) { folded = true; gull.play('tuck', { fade: 0.08, auto: false }); }
      if (left <= 0) leave();
    } else if (mode === 'off' && gate) {
      // Level to the window and out by it, then up and away.
      goal.copy(gateAt); goalV.copy(outward).multiplyScalar(3.2);
      if (outside) { goal.addScaledVector(outward, 6.4).addScaledVector(UP, 1.7); goalV.addScaledVector(UP, 1.3); } else goalV.y = 0.25;
      step(goal, goalV, left, dt);
      face.copy(vel).setY(0).normalize();
      gull.steer(pos, vel, dt, { face });
      if (left <= 0) {
        if (outside) { hide(); events.onGone?.(); return; }
        outside = true; left = 2.0;
      }
    } else if (mode === 'off') {
      // Away into the world, a little to the left and up.
      const { center } = portal.place;
      side.crossVectors(forward, UP);
      goal.copy(center).addScaledVector(forward, 3.3).addScaledVector(side, -0.6).addScaledVector(UP, 0.18);
      goalV.copy(forward).multiplyScalar(2.1).addScaledVector(side, -0.5);
      step(goal, goalV, left, dt);
      face.copy(forward);
      gull.steer(pos, vel, dt, { face });
      if (left <= 0) { hide(); events.onGone?.(); return; }
    }

    // Through the hole: the wings open again behind it.
    if (mode === 'off' && !opened && since > PAST_SEC) { opened = true; gull.play('carry', { fade: 0.22, auto: true }); }

    // The beak: open to snap the bill, or as the gull itself has it.
    open = damp(open, beak, 40, dt);
    gull.beak = open;
    gull.lookAt(looking && space.localToWorld(_look.copy(looking)));
    gull.update(dt);

    // What the beak holds swings under it, and streams behind in the turn.
    if (has) {
      _a.copy(vel).multiplyScalar(-0.42).add(_b.set(0, -1, 0)).normalize();
      hang.lerp(_a, 1 - Math.exp(-7 * dt)).normalize();
    }
    // Where the tip of the beak really is: the rest of the way to the paper.
    gull.object.updateWorldMatrix(true, true);
    beakAt(_a);
    if (mode === 'lunge' || mode === 'tug') {
      beakTarget(tip);
      const k = mode === 'tug' ? 1 : smooth(1 - left / LUNGE_SEC);
      _b.subVectors(tip, _a).clampLength(0, 0.4).multiplyScalar(k);
      gull.object.position.add(_b);
      gull.object.updateWorldMatrix(true, true);
      beakAt(_a);
    }
    if (mode !== 'perch') offset.lerp(_b.subVectors(_a, gull.object.position), 1 - Math.exp(-14 * dt));
  }
  let tugged = false, snapped = false, folded = false, flared = false, tucked = false, opened = false, outside = false, jerk = 0;

  function snap(fromHand) {
    events.onSnap?.(fromHand);
    if (fromHand && grabbed && grabbed.how !== 'palm') {
      tugged = true; jerk = 0;
      const { u, v } = grabbed;
      pull.subVectors(beakTarget(_a), bill.pointAt(u, v, _b)).normalize();
      go('tug');
      bill.hold(tugGrip, u, v, { seconds: 0.08 });
    } else take(fromHand);
  }

  // It has it: hangs from the beak by the end it was snapped at.
  function take(fromHand) {
    has = true;
    hang.subVectors(bill.root.position, beakAt(_a)).normalize();
    bill.taut = 0;
    // By a corner now, in the tip of its beak, with the same face to the front.
    faceUp = bill.normalAt(bite.u, bite.v, _a).dot(_b.set(0, 0, 1).applyQuaternion(gull.object.quaternion)) >= 0 ? 1 : -1;
    bill.hold(beakGrip, Math.sign(bite.u) * (LENGTH / 2 - 0.005), Math.sign(bite.v) * (WIDTH / 2 - 0.010), { seconds: 0.14 });
    grabbed = null;
    events.onTaken?.(fromHand);
    gull.carrying = true;
    gull.play('carry', { fade: 0.15, auto: false });
    // Which way round: the side with more room, by where the portal is.
    const { center } = portal.place;
    side.crossVectors(UP, away).normalize(); // to the player's left as they face it
    _a.subVectors(center, pos);
    turn.sign = _a.dot(side) >= 0 ? 1 : -1;
    turn.from.copy(away).negate();
    // Is there room to turn in front of the portal?
    const room = -_b.subVectors(pos, center).dot(forward); // metres this side of its plane
    const wide = room > 0.5;
    turn.wide = wide;
    turn.seconds = wide ? 0.95 : 0.75;
    turn.to = (turn.to || new THREE.Vector3()).copy(pos).addScaledVector(side, turn.sign * 0.2).addScaledVector(away, wide ? 0.34 : 0.22).addScaledVector(UP, 0.02);
    turn.v = (turn.v || new THREE.Vector3()).copy(away).multiplyScalar(wide ? 1 : 0.9).addScaledVector(side, turn.sign * 0.1);
    // The paper comes free all at once: it falls back a little, then turns.
    vel.copy(away).multiplyScalar(wide ? 0.55 : 0.4).addScaledVector(side, turn.sign * 0.12).addScaledVector(UP, 0.1);
    tucked = opened = false;
    go('turn', turn.seconds);
  }

  function homeward() {
    folded = !opened; // in from the turn still
    const { center } = portal.place;
    const room = _a.subVectors(center, pos).dot(forward);
    if (room < 0.12) return leave();
    go('home', clamp((2 * _a.length()) / (vel.length() + 2.3), 0.3, 2.4));
  }
  // Through the portal: off into its own world.
  function leave() {
    outside = opened = false;
    if (gate) toGate();
    go('off', gate ? gateAt.distanceTo(pos) / CRUISE : 1.55);
    events.onThrough?.();
  }

  function hide() {
    mode = 'gone';
    gull.object.visible = false;
    if (has) bill.hide();
    has = false; watch.on = false;
    gull.carrying = false;
    gull.reset();
  }

  return {
    // How long it needs to come in.
    get needs() { return gate ? clamp((toGate() + 0.4) / CRUISE, 1.2, 1.95) : 1.5; },
    // In from the far side, onto the rim, in `seconds`.
    arrive(player, seconds = 1.5) {
      eye.copy(player.eye); forward.copy(player.forward);
      const { center } = portal.place;
      side.crossVectors(forward, UP); // to the right, looking in
      pos.copy(center).addScaledVector(forward, 3.1).addScaledVector(UP, 0.62).addScaledVector(side, -0.75);
      vel.copy(forward).multiplyScalar(-2.9).addScaledVector(UP, -0.35).addScaledVector(side, 0.55);
      face.copy(forward).negate();
      if (gate) {
        // By the window, from just outside it.
        toGate();
        pos.copy(gateAt).addScaledVector(outward, 0.4).addScaledVector(UP, 0.1);
        vel.copy(outward).multiplyScalar(-3.3).addScaledVector(UP, -0.25);
        face.copy(outward).negate();
      }
      gull.reset();
      gull.object.visible = true;
      gull.carrying = false;
      gull.steer(pos, vel, 0, { face });
      gull.update(0.001);
      gull.object.updateWorldMatrix(true, true);
      offset.subVectors(beakAt(_a), gull.object.position);
      // It looks straight ahead now: up is up from its beak.
      beakTurn(_q).invert();
      mouthUp.copy(UP).applyQuaternion(_q);
      mouthOut.set(0, 0, 1).applyQuaternion(gull.object.quaternion).applyQuaternion(_q);
      has = false; grabbed = null; wanted = 0; open = 0; flared = false;
      go('arrive', seconds);
    },
    // Watches a point, or (null) looks where it flies.
    watch(point) { watch.on = !!point; if (point) watch.at.copy(point); else glance.on = false; },
    // Goes for the bill. holder: the hand that has it (grab.js), or null.
    fetch() { wanted = 1; },
    set holder(h) { grabbed = h; },
    get mode() { return mode; },
    get has() { return has; },
    get busy() { return mode === 'over' || mode === 'hover' || mode === 'lunge' || mode === 'tug'; },
    get fetching() { return !!wanted; },
    get tugging() { return mode === 'tug'; },
    pos, vel, update, hide,
  };
}

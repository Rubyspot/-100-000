// The gull's part in the opening. The bird itself (its model, clips, voice and
// how it banks and beats its wings) is webgpu/src/gull/; this decides where it
// goes and when it does what:
//
//   arrive()  flies in from the far side with the $100 bill in its beak and
//             lands on the bottom of the portal's rim, facing the player
//   drop()    opens its beak: a gust takes the bill
//   fetch()   flies over to the bill, wherever the player's hand holds it or
//             the air does, hangs in front of it, clicks its beak, snaps it,
//             tugs it out of the fingers, turns round on the level and flies
//             home through the portal
//
// Every leg of the flight is the smoothest curve to where the target is right
// now, worked out again each frame, so it follows a hand that moves and never
// jumps. The beak's tip is what arrives: the body is placed so that it does.
import * as THREE from 'three/webgpu';

const UP = new THREE.Vector3(0, 1, 0), ZERO = new THREE.Vector3();
const REACH = 0.10, ABOVE = 0.085; // the beak hangs this far behind and over the bill before it snaps
const KEEP_OFF = 0.62;     // its body never comes closer to the player's eyes
const BEAK_U = 0.0655;     // it takes the bill this far from the middle: by the end
const TUG_SEC = 0.62;
const LUNGE_SEC = 0.28;
const FLARE_SEC = 0.7;     // before it lands it brakes with its wings
const FOLD_SEC = 0.22;     // before the wall it folds them

const clamp = THREE.MathUtils.clamp;
const smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion();

// events: onDrop, onSnap(fromHand), onTaken(fromHand), onGone, onClick, onLand
export function createBird({ gull, bill, portal, events }) {
  const pos = new THREE.Vector3(), vel = new THREE.Vector3(); // its body's middle
  const eye = new THREE.Vector3(0, 1.6, 0), forward = new THREE.Vector3(0, 0, -1); // the player's, and the way into the world
  const face = new THREE.Vector3(0, 0, 1);      // where it looks along when it is slow
  const goal = new THREE.Vector3(), goalV = new THREE.Vector3(), tip = new THREE.Vector3(), offset = new THREE.Vector3(0, 0.02, 0.28);
  const away = new THREE.Vector3(), side = new THREE.Vector3(), soles = new THREE.Vector3();
  const hang = new THREE.Vector3(0, -1, 0);     // the way the bill hangs from its beak
  const turn = { from: new THREE.Vector3(), sign: 1 };
  const watch = { on: false, at: new THREE.Vector3() };
  let mode = 'gone', since = 0, left = 0, clicks = 0, wanted = 0, holder = null, has = false, sign = 1, grabbed = null, open = 0;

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

  // The bill hanging from the beak. Crosswise by its long edge when it
  // brings it, by the end it snapped when it takes it.
  function beakGrip(out) {
    gull.beakTip.getWorldPosition(out.pos);
    out.along.copy(hang);
    out.normal.set(0, 0, 1).applyQuaternion(gull.object.quaternion);
    return out;
  }
  // While both pull: the player's fingers hold it, and it points at the beak.
  const handGrip = { sign: 1 };
  function tugGrip(out) {
    grabbed.grip(out);
    const k = smooth(since / 0.14);
    _c.copy(tugTo).sub(out.pos);
    if (_c.lengthSq() > 1e-6) out.along.lerp(_c.normalize(), k).normalize();
    // Its face stays with the player.
    out.normal.addScaledVector(out.along, -out.normal.dot(out.along));
    if (out.normal.lengthSq() < 1e-4) out.normal.crossVectors(out.along, UP);
    out.normal.normalize();
    return out;
  }
  const tugTo = new THREE.Vector3();

  function beakTarget(out) { return bill.pointAt(sign * BEAK_U, 0, out); }

  // ---------- each frame ----------

  function update(t, dt, player) {
    if (mode === 'gone') return;
    since += dt; left -= dt;
    eye.copy(player.eye); forward.copy(player.forward);
    const holding = grabbed && bill.mode === 'held' && !has;
    let looking = watch.on ? watch.at : null;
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
        gull.play('fly', { fade: 0.12, auto: true });
        vel.copy(face).multiplyScalar(0.55); vel.y = 1.05;
        go('over', clamp(0.5 + bill.root.position.distanceTo(pos) / 2.5, 0.8, 1.8));
      }
    } else if (mode === 'over' || mode === 'hover' || mode === 'lunge' || mode === 'tug') {
      // In front of the bill, across from the player, beak toward it.
      const at = bill.root.position;
      away.subVectors(at, eye).setY(0);
      const near = away.length();
      if (near < 0.05) away.copy(forward); else away.divideScalar(near);
      if (mode === 'over' || mode === 'hover') {
        // The end of the bill that is free: away from the fingers, or the nearer one.
        if (holding) sign = grabbed.u > 0 ? -1 : 1;
        else if (mode === 'over') sign = bill.pointAt(BEAK_U, 0, _a).distanceToSquared(pos) < bill.pointAt(-BEAK_U, 0, _b).distanceToSquared(pos) ? 1 : -1;
      }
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
        const patience = holding ? 0.98 : 0.62, want = holding ? 2 : 1;
        if (clicks < want && since > 0.12 + clicks * 0.36) { clicks++; gull.beakClick(); events.onClick?.(); }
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
        const k = since / TUG_SEC, jerk = Math.max(0, Math.sin(since * Math.PI * 2 * 4.8));
        bill.taut = smooth(since / 0.12);
        bill.slip(-sign * (0.0615 + 0.011 * smooth(k * 1.4) + 0.0025 * jerk * k));
        if (jerk > 0.95 && !tugged) { tugged = true; grabbed?.pulse(0.45 + 0.4 * k, 45); events.onTug?.(k); } else if (jerk < 0.2) tugged = false;
        tugTo.copy(pos).add(offset);
        goal.copy(tip).sub(offset).addScaledVector(away, 0.03 * jerk).addScaledVector(UP, 0.012 * jerk);
        stay(goal, 5, dt);
        if (since >= TUG_SEC || !holding) take(true);
      }
      keepOff();
      gull.steer(pos, vel, dt, { face });
    } else if (mode === 'turn') {
      // Round on the level, first to the side and back, then for the portal.
      const total = turn.seconds, k = clamp(1 - left / total, 0, 1);
      goal.copy(turn.to); goalV.copy(turn.v);
      step(goal, goalV, left, dt);
      keepOff();
      face.copy(turn.from).applyAxisAngle(UP, -turn.sign * Math.PI * smooth(k * 1.1)); // round the way it goes
      gull.steer(pos, vel, dt, { face });
      if (left <= 0) homeward();
    } else if (mode === 'home') {
      const { center } = portal.place;
      goal.copy(center).addScaledVector(UP, 0.04).addScaledVector(forward, 0.05);
      goalV.copy(forward).multiplyScalar(2.3);
      step(goal, goalV, left, dt);
      face.copy(forward);
      gull.steer(pos, vel, dt, { face });
      if (left < FOLD_SEC && !folded) { folded = true; gull.play('tuck', { fade: 0.12, auto: true }); }
      if (left <= 0) { go('off', 1.55); events.onThrough?.(); }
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

    // The beak: open to drop the bill, to snap it, or as the gull itself has it.
    open = damp(open, beak, 40, dt);
    gull.beak = open;
    gull.lookAt(looking);
    gull.update(dt);

    // What the beak holds swings under it, and streams behind in the turn.
    if (has) {
      _a.copy(vel).multiplyScalar(-0.42).add(_b.set(0, -1, 0)).normalize();
      hang.lerp(_a, 1 - Math.exp(-7 * dt)).normalize();
    }
    // Where the tip of the beak really is: the rest of the way to the paper.
    gull.object.updateWorldMatrix(true, true);
    gull.beakTip.getWorldPosition(_a);
    if (mode === 'lunge' || mode === 'tug') {
      beakTarget(tip);
      const k = mode === 'tug' ? 1 : smooth(1 - left / LUNGE_SEC);
      _b.subVectors(tip, _a).clampLength(0, 0.4).multiplyScalar(k);
      gull.object.position.add(_b);
      gull.object.updateWorldMatrix(true, true);
      gull.beakTip.getWorldPosition(_a);
    }
    if (mode !== 'perch') offset.lerp(_b.subVectors(_a, gull.object.position), 1 - Math.exp(-14 * dt));
  }
  let tugged = false, snapped = false, folded = false, flared = false;

  function snap(fromHand) {
    events.onSnap?.(fromHand);
    if (fromHand && grabbed && grabbed.how !== 'palm') {
      tugged = true;
      tugTo.copy(pos).add(offset);
      const u = grabbed.u, v = grabbed.v;
      bill.hold(tugGrip, u, v, { seconds: 0.08 });
      go('tug');
    } else take(fromHand);
  }

  // It has it: hangs from the beak by the end it was snapped at.
  function take(fromHand) {
    has = true;
    hang.subVectors(bill.root.position, gull.beakTip.getWorldPosition(_a)).normalize();
    bill.taut = 0;
    bill.hold(beakGrip, sign * BEAK_U, 0, { seconds: 0.1 });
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
    turn.seconds = room > 0.5 ? 0.72 : 0.6;
    turn.to = (turn.to || new THREE.Vector3()).copy(pos).addScaledVector(side, turn.sign * 0.3).addScaledVector(away, room > 0.5 ? 0.16 : 0.1).addScaledVector(UP, 0.05);
    turn.v = (turn.v || new THREE.Vector3()).copy(away).multiplyScalar(1.15).addScaledVector(side, turn.sign * 0.12);
    vel.copy(side).multiplyScalar(turn.sign * 0.55).addScaledVector(away, 0.25);
    go('turn', turn.seconds);
  }

  function homeward() {
    gull.auto = true; folded = false;
    const { center } = portal.place;
    const room = _a.subVectors(center, pos).dot(forward);
    if (room < 0.12) { go('off', 1.6); events.onThrough?.(); return; }
    go('home', clamp((2 * _a.length()) / (vel.length() + 2.3), 0.3, 2.4));
  }

  function hide() {
    mode = 'gone';
    gull.object.visible = false;
    if (has) bill.hide();
    has = false; watch.on = false;
    gull.carrying = false; gull.auto = true; gull.beak = 0;
    gull.lookAt(null);
  }

  return {
    // In from the far side with the bill, onto the rim, in `seconds`.
    arrive(player, seconds = 1.55) {
      eye.copy(player.eye); forward.copy(player.forward);
      const { center } = portal.place;
      side.crossVectors(forward, UP); // to the right, looking in
      pos.copy(center).addScaledVector(forward, 3.1).addScaledVector(UP, 0.62).addScaledVector(side, -0.75);
      vel.copy(forward).multiplyScalar(-2.9).addScaledVector(UP, -0.35).addScaledVector(side, 0.55);
      face.copy(forward).negate();
      gull.object.visible = true;
      gull.carrying = true; gull.auto = true;
      gull.play('glide', { fade: 0 });
      // It eases into every turn: far off and unseen, let it turn this way.
      for (let i = 0; i < 12; i++) gull.steer(pos, vel, 0.1, { face });
      gull.update(0.001);
      gull.object.updateWorldMatrix(true, true);
      offset.subVectors(gull.beakTip.getWorldPosition(_a), gull.object.position);
      has = true; grabbed = null; wanted = 0; open = 0; flared = false;
      hang.set(0, -1, 0);
      bill.place(gull.beakTip.getWorldPosition(_a), gull.object.quaternion);
      bill.hold(beakGrip, 0, 0.0285, { seconds: 0.01 });
      go('arrive', seconds);
    },
    // Opens its beak; the caller sends the bill off.
    drop() { has = false; gull.carrying = false; open = 0.6; events.onDrop?.(); },
    // Watches a point, or (null) looks where it flies.
    watch(point) { watch.on = !!point; if (point) watch.at.copy(point); },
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

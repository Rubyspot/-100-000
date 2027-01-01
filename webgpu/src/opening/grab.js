// Hands, controllers and gaze-and-pinch, as one thing: who can catch the
// bill, and how it sits in the catcher's fingers.
//
// - Tracked hands (Quest, Vision Pro when hand tracking is allowed): a pinch
//   or a closing hand within reach of the paper, or an open palm under it.
// - Controllers: trigger or grip near it, or just touching it; they buzz.
// - Gaze and pinch (Vision Pro without hand tracking): look at it and pinch.
// - A flat screen: press on it.
//
// Every holder gives the bill a grip: { pos, normal, along }, the place it is
// held, which way its face looks there and which way the rest of it points.
// The real hands are in front of the paper where they should be: a copy of
// each hand that only writes depth hides the bill behind the fingers, so
// passthrough shows them (occluder).
import * as THREE from 'three/webgpu';

const JOINTS = ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip'];
const J = Object.fromEntries(JOINTS.map((n, i) => [n, i]));
const TIPS = ['index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'].map((n) => J[n]);
// The bones between joints, for the depth-only hands: each finger's chain
// from the wrist, and the palm's two sides.
const BONES = [];
for (const f of [1, 5, 10, 15, 20]) { BONES.push([0, f]); for (let k = f; k < (f === 1 ? 4 : f + 4); k++) BONES.push([k, k + 1]); }
BONES.push([J['index-finger-phalanx-proximal'], J['middle-finger-phalanx-proximal']], [J['middle-finger-phalanx-proximal'], J['ring-finger-phalanx-proximal']],
  [J['ring-finger-phalanx-proximal'], J['pinky-finger-phalanx-proximal']]);

const PINCH_ON = 0.026, PINCH_OFF = 0.045;   // metres between thumb and index tips
const FIST_ON = 0.055, FIST_OFF = 0.075;     // fingertips to the palm
const REACH = 0.075;                          // from the pinch to the paper
const GAZE = Math.tan((6.5 * Math.PI) / 180); // how close a look has to be

const _m = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion();
const _near = { u: 0, v: 0 };

export function createGrab({ parent, toRoom, element = null }) {
  const sources = new Map();  // XRInputSource -> its state
  const list = [];
  const buffer = new Float32Array(16 * JOINTS.length), radii = new Float32Array(JOINTS.length);
  const eye = new THREE.Vector3(), lookDir = new THREE.Vector3(0, 0, -1);

  // ---------- depth-only hands ----------

  const occluder = new THREE.Group();
  occluder.name = 'opening-hands';
  parent.add(occluder);
  const hidden = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
  const ball = new THREE.SphereGeometry(1, 12, 8), bone = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  const drawn = ['left', 'right'].map(() => {
    const balls = new THREE.InstancedMesh(ball, hidden, JOINTS.length), bones = new THREE.InstancedMesh(bone, hidden, BONES.length);
    for (const m of [balls, bones]) { m.frustumCulled = false; m.renderOrder = -98; m.visible = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); occluder.add(m); }
    return { balls, bones };
  });
  const SHRINK = 0.86; // a little slimmer than tracked, so no edge of the room shows round the fingers
  function drawHand(i, h) {
    const { balls, bones } = drawn[i];
    balls.visible = bones.visible = !!h;
    if (!h) return;
    for (let k = 0; k < JOINTS.length; k++) {
      const r = h.radius[k] * SHRINK, p = h.joints[k];
      balls.setMatrixAt(k, _m.makeScale(r, r, r).setPosition(p));
    }
    BONES.forEach(([a, b], k) => {
      const p = h.joints[a], q = h.joints[b];
      _a.subVectors(q, p);
      const len = _a.length() || 1e-4;
      _q.setFromUnitVectors(_b.set(0, 1, 0), _a.divideScalar(len));
      const r = Math.min(h.radius[a], h.radius[b]) * SHRINK;
      bones.setMatrixAt(k, _m.compose(_c.copy(p).add(q).multiplyScalar(0.5), _q, _b.set(r, len, r)));
    });
    balls.instanceMatrix.needsUpdate = bones.instanceMatrix.needsUpdate = true;
  }

  // ---------- reading them ----------

  const makeState = (source) => ({
    source, kind: 'hand', side: source.handedness, seen: false, fresh: true,
    joints: JOINTS.map(() => new THREE.Vector3()), radius: new Float32Array(JOINTS.length).fill(0.008),
    at: new THREE.Vector3(), last: new THREE.Vector3(), velocity: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 0, 1), along: new THREE.Vector3(0, 1, 0), palm: new THREE.Vector3(), palmUp: new THREE.Vector3(),
    ray: new THREE.Ray(), closed: false, closing: 9, fist: false,
  });

  function readHand(h, frame, ref) {
    const spaces = h.spaces || (h.spaces = JOINTS.map((n) => h.source.hand.get(n)));
    let ok = false;
    if (frame.fillPoses && spaces.every(Boolean)) {
      ok = frame.fillPoses(spaces, ref, buffer);
      if (ok && frame.fillJointRadii && !h.sized) h.sized = frame.fillJointRadii(spaces, radii) && (h.radius.set(radii.map((r) => (Number.isFinite(r) && r > 0 ? r : 0.008))), true);
      if (ok) for (let k = 0; k < JOINTS.length; k++) h.joints[k].set(buffer[k * 16 + 12], buffer[k * 16 + 13], buffer[k * 16 + 14]).applyMatrix4(toRoom);
    } else {
      ok = true;
      for (let k = 0; k < JOINTS.length && ok; k++) {
        const pose = spaces[k] && frame.getJointPose(spaces[k], ref);
        if (!pose) { ok = false; break; }
        const p = pose.transform.position;
        h.joints[k].set(p.x, p.y, p.z).applyMatrix4(toRoom);
        if (pose.radius) h.radius[k] = pose.radius;
      }
    }
    if (!ok) return false;
    const j = h.joints, thumb = j[J['thumb-tip']], index = j[J['index-finger-tip']], wrist = j[0];
    h.at.addVectors(thumb, index).multiplyScalar(0.5);
    // The palm: its middle, and the way it faces.
    const i0 = j[J['index-finger-phalanx-proximal']], p0 = j[J['pinky-finger-phalanx-proximal']];
    h.palm.copy(i0).add(p0).add(wrist).add(j[J['middle-finger-phalanx-proximal']]).multiplyScalar(0.25);
    h.palmUp.crossVectors(_a.subVectors(i0, wrist), _b.subVectors(p0, wrist)).normalize();
    if (h.side === 'left') h.palmUp.negate();
    // A note between thumb and index: its face is square to the line between
    // them, and it points out of the hand, the way the index finger does.
    const gap = _a.subVectors(index, thumb).length();
    if (gap > 0.004) h.normal.copy(_a).divideScalar(gap);
    h.along.subVectors(h.at, j[J['index-finger-phalanx-proximal']]);
    h.along.addScaledVector(h.normal, -h.along.dot(h.normal)).normalize();
    h.closed = h.closed ? gap < PINCH_OFF : gap < PINCH_ON;
    let curl = 0;
    for (const k of TIPS) curl += j[k].distanceTo(h.palm) / TIPS.length;
    h.fist = h.fist ? curl < FIST_OFF : curl < FIST_ON;
    return true;
  }

  // Without fingers to go by the note is held at the hand's own end, its face
  // to the player, and points across to the other side, a little up.
  function acrossTo(h) {
    const { normal, along } = h;
    along.set(normal.z, 0, -normal.x).normalize().multiplyScalar(h.side === 'left' ? 1 : -1);
    along.y = 0.32;
    along.addScaledVector(normal, -along.dot(normal)).normalize();
  }

  function readPointer(h, frame, ref) {
    const { source } = h;
    const aim = frame.getPose(source.targetRaySpace, ref);
    if (!aim) return false;
    _m.fromArray(aim.transform.matrix).premultiply(toRoom);
    h.ray.origin.setFromMatrixPosition(_m);
    h.ray.direction.set(0, 0, -1).transformDirection(_m);
    const gaze = source.targetRayMode === 'transient-pointer';
    h.kind = gaze ? 'gaze' : source.targetRayMode === 'tracked-pointer' ? 'controller' : 'screen';
    if (gaze) {
      const grip = source.gripSpace && frame.getPose(source.gripSpace, ref);
      if (grip) h.at.setFromMatrixPosition(_m.fromArray(grip.transform.matrix).premultiply(toRoom));
      else h.at.copy(h.ray.origin).addScaledVector(h.ray.direction, 0.5);
      h.normal.subVectors(eye, h.at).normalize();
      acrossTo(h);
      h.closed = true; // it is only there while the fingers are together
    } else if (h.kind === 'controller') {
      // Held out at the controller's nose, its face to the player.
      _b.set(0, 1, 0).transformDirection(_m);
      _c.set(1, 0, 0).transformDirection(_m);
      h.at.copy(h.ray.origin).addScaledVector(h.ray.direction, 0.045).addScaledVector(_b, 0.012);
      h.normal.copy(_b).multiplyScalar(0.75).addScaledVector(h.ray.direction, -0.65).normalize();
      if (h.normal.dot(_a.subVectors(eye, h.at)) < 0) h.normal.negate();
      h.along.copy(h.ray.direction).multiplyScalar(0.75).addScaledVector(_b, 0.65).normalize();
      const pad = source.gamepad, pressed = !!pad && ((pad.buttons[0]?.value ?? 0) > 0.45 || (pad.buttons[1]?.value ?? 0) > 0.45);
      h.closed = pressed;
    } else return false;
    return true;
  }

  // Each frame, before anything asks. head: the eyes' pose in the room.
  function update({ frame, ref, session, dt }, head) {
    list.length = 0;
    if (head) { eye.setFromMatrixPosition(head); lookDir.set(0, 0, -1).transformDirection(head); }
    const hands = [null, null];
    if (session && frame && ref) {
      for (const h of sources.values()) h.seen = false;
      for (const source of session.inputSources) {
        let h = sources.get(source);
        if (!h) sources.set(source, (h = makeState(source)));
        const was = h.closed || h.fist;
        h.kind = source.hand ? 'hand' : h.kind;
        let ok = false;
        try { ok = source.hand && frame.getJointPose ? readHand(h, frame, ref) : readPointer(h, frame, ref); } catch { ok = false; }
        if (!ok) { h.fresh = true; continue; }
        h.seen = true;
        const now = h.closed || h.fist;
        h.closing = now ? (was && !h.fresh ? h.closing + dt : 0) : 9;
        const p = h.kind === 'hand' ? h.palm : h.at;
        if (h.fresh || !(dt > 0)) h.velocity.set(0, 0, 0);
        else h.velocity.lerp(_a.subVectors(p, h.last).divideScalar(dt).clampLength(0, 5), 0.5);
        h.last.copy(p);
        h.fresh = false;
        list.push(h);
        if (h.kind === 'hand') hands[h.side === 'left' ? 0 : 1] = h;
      }
      for (const [key, h] of sources) if (!h.seen && h.kind !== 'hand') sources.delete(key); // a gaze pinch is a new source each time
    } else sources.clear();
    if (screen.down) list.push(screen.state);
    if (occluder.visible) { drawHand(0, hands[0]); drawHand(1, hands[1]); }
    return list;
  }

  // ---------- a flat screen ----------

  const screen = { down: false, state: makeState({ handedness: 'none' }), camera: null };
  screen.state.kind = 'screen';
  const aimAt = (e) => {
    const r = element.getBoundingClientRect();
    _a.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, 0.5);
    const cam = screen.camera;
    if (!cam) return;
    cam.updateMatrixWorld();
    const s = screen.state;
    s.ray.origin.setFromMatrixPosition(cam.matrixWorld);
    s.ray.direction.copy(_a.unproject(cam)).sub(s.ray.origin).normalize();
    s.at.copy(s.ray.origin).addScaledVector(s.ray.direction, 0.48);
    s.normal.copy(s.ray.direction).negate();
    acrossTo(s);
  };
  const onDown = (e) => { aimAt(e); screen.down = true; screen.state.closed = true; screen.state.closing = 0; };
  const onMove = (e) => { if (screen.down) aimAt(e); };
  const onUp = () => { screen.down = false; screen.state.closed = false; };
  element?.addEventListener('pointerdown', onDown);
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);

  // ---------- catching ----------

  // A holder for the bill, or null. Its grip keeps the place where the paper
  // was touched, moved to the nearest edge so it doesn't cut into the palm.
  function tryCatch(bill) {
    for (const h of list) {
      let how = null;
      const near = bill.distanceTo(h.at, _near);
      let u = _near.u, v = _near.v;
      if (h.kind === 'hand') {
        if (h.closed && (h.closing < 0.35 ? near < REACH : near < 0.03)) how = 'pinch';
        else if (h.fist && h.closing < 0.35 && bill.distanceTo(h.palm, _near) < 0.10) { how = 'pinch'; u = _near.u; v = _near.v; }
        else if (!h.closed && h.palmUp.y > 0.6) {
          const d = bill.distanceTo(h.palm, _near);
          _a.subVectors(bill.root.position, h.palm);
          if (d < 0.05 && _a.dot(h.palmUp) > -0.01) { how = 'palm'; u = 0; v = 0; }
        }
      } else if (h.kind === 'controller') {
        if ((h.closed && near < 0.13) || near < 0.055) how = 'controller';
      } else if (h.closed && h.closing < 0.6) {
        // Along the look or the press: how far off the ray the paper is.
        const along = _a.subVectors(bill.root.position, h.ray.origin).dot(h.ray.direction);
        _b.copy(h.ray.origin).addScaledVector(h.ray.direction, along);
        if (along > 0.05 && along < 3 && bill.distanceTo(_b, _near) < Math.max(0.03, along * GAZE)) { how = h.kind; u = _near.u; v = _near.v; }
        else if (near < 0.08) how = h.kind;
      }
      if (how) return holder(h, how, u, v, bill);
    }
    return null;
  }

  function holder(h, how, u, v, bill) {
    // Held near the end it was touched at.
    const flip = { sign: 1 };
    let gu = u, gv = v;
    if (how !== 'palm') {
      gu = (u < 0 ? -1 : 1) * 0.0615; gv = THREE.MathUtils.clamp(v, -0.014, 0.014);
      if (how === 'screen' || how === 'gaze') { gu = h.side === 'left' ? -0.0615 : 0.0615; gv = 0; }
    }
    // Which face the player sees stays the one they saw.
    bill.normalAt(gu, gv, _a);
    flip.sign = _a.dot(_b.subVectors(eye, bill.root.position)) >= 0 ? 1 : -1;
    const lost = { t: 0 };
    return {
      how, u: gu, v: gv, hand: h, side: h.side,
      grip(out) {
        if (how === 'palm') {
          out.pos.copy(h.palm).addScaledVector(h.palmUp, 0.018);
          out.normal.copy(h.palmUp).multiplyScalar(flip.sign);
          out.along.subVectors(h.joints[J['middle-finger-phalanx-proximal']], h.joints[0]).normalize();
          return out;
        }
        out.pos.copy(h.at);
        out.normal.copy(h.normal);
        // Turned so the face the player saw still looks at them: a pinch holds
        // paper level, edge on to the eyes, so it leans to them as well.
        _a.subVectors(eye, h.at).normalize();
        if (out.normal.dot(_a) < 0) out.normal.negate();
        out.along.copy(h.along);
        if (how === 'pinch') {
          out.normal.lerp(_a, 0.5).normalize();
          out.along.addScaledVector(out.normal, -out.along.dot(out.normal)).normalize();
        }
        out.normal.multiplyScalar(flip.sign);
        return out;
      },
      // Still in the hand? dt since the last call.
      held(dt) {
        const there = how === 'screen' ? screen.down : list.includes(h);
        let on = there;
        if (there && how === 'palm') on = h.palmUp.y > 0.25;
        else if (there && how !== 'controller') on = h.closed || h.fist;
        else if (there) on = true; // stuck to the controller until the gull has it
        lost.t = on ? 0 : lost.t + dt;
        return lost.t < 0.16; // tracking may drop a frame or two
      },
      pulse(strength, ms) { h.source.gamepad?.hapticActuators?.[0]?.pulse?.(strength, ms)?.catch?.(() => {}); },
      velocity: h.velocity, at: how === 'palm' ? h.palm : h.at,
    };
  }

  // The closest hand to a point (metres), for the light on the paper's edge.
  function nearest(point) {
    let d = Infinity;
    for (const h of list) if (h.kind !== 'gaze' && h.kind !== 'screen') d = Math.min(d, h.at.distanceTo(point), h.kind === 'hand' ? h.palm.distanceTo(point) : Infinity);
    return d;
  }

  return {
    update, tryCatch, nearest, list, occluder,
    set camera(c) { screen.camera = c; },
    set occlude(on) { occluder.visible = on; },
    dispose() {
      element?.removeEventListener('pointerdown', onDown);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
      parent.remove(occluder);
      ball.dispose(); bone.dispose(); hidden.dispose();
      for (const { balls, bones } of drawn) { balls.dispose(); bones.dispose(); }
      sources.clear();
    },
  };
}

// Surfing input from tracked hands or controllers, in front of the player.
//
// Everything is measured in the player's own frame: the way their head faced
// when the session started (or when they recentred), with the head as the
// origin. So it works seated or standing, in any corner of the room, facing
// any way. (The first surf game measured "back" along the room's -Z axis and
// wanted the hands well below the eyes, so a seated player paddling in front
// of the chest barely registered. That is why paddling didn't work.)
//
// Paddling: pull a hand (or controller) back toward you, fast, anywhere in
//   front of you below the eyes, then bring it forward again. Each pull is a
//   stroke: the longer and faster, the stronger. Alternate hands for speed.
//   A stronger left stroke turns the board right, as in the water.
// Standing up: when the wave has you, push both hands down quickly (or stand
//   up for real, or squeeze both triggers).
// Riding, with both hands out in front:
//   - one hand up and the other down rolls the board (right hand down leans
//     right), which carves and keeps you balanced;
//   - one hand forward and the other back turns it (right hand back turns
//     right, like a handlebar).
//   One hand alone works too, against where it was when you stood up.
//   A thumbstick turns and leans as well.
// On a screen: alternate ← → (or A D) to paddle, Space to stand up, arrows
// to lean and turn while riding.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createInput() {
  const keys = new Set();
  const taps = [];
  const onDown = (e) => {
    if (!keys.has(e.code)) taps.push(e.code);
    keys.add(e.code);
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  };
  const onUp = (e) => keys.delete(e.code);
  addEventListener('keydown', onDown);
  addEventListener('keyup', onUp);

  const head = { x: 0, y: 1.2, z: 0, yaw: 0 };
  let frameYaw = null;          // the player's forward (radians), set at the start
  let standY = null;            // head height when lying on the board
  const mk = (side) => ({
    side, seen: false, lost: 9, kind: 'none',
    x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
    stroke: { on: false, travel: 0, peak: 0, t: 0 }, neutral: null, trigger: 0, squeeze: 0,
  });
  const hands = { left: mk('left'), right: mk('right') };

  const out = {
    strokes: [],      // this frame: [{ side: -1|1, power: 0..1.5 }]
    pushUp: false,    // a stand-up push this frame
    roll: 0,          // -1 (left) .. 1 (right)
    turn: 0,          // -1 (left) .. 1 (right)
    crouch: 0,
    hands: 0,         // hands or controllers seen
    source: 'none',   // 'hands', 'controllers', 'keys'
  };
  let pushArm = 0, keyStrokeSide = 0;

  // The frame of the player: rotate a room-space offset from the head into it.
  function toBody(x, z) {
    const c = Math.cos(-frameYaw), s = Math.sin(-frameYaw);
    return [x * c + z * s, -x * s + z * c];
  }

  function readPose(frame, ref, src) {
    if (src.hand && frame.getJointPose) {
      const w = src.hand.get('wrist'), m = src.hand.get('middle-finger-metacarpal');
      const pw = w && frame.getJointPose(w, ref), pm = m && frame.getJointPose(m, ref);
      if (pw && pm) {
        const a = pw.transform.position, b = pm.transform.position;
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, kind: 'hand' };
      }
      return null;
    }
    const space = src.gripSpace || src.targetRaySpace;
    const p = space && frame.getPose(space, ref);
    return p ? { x: p.transform.position.x, y: p.transform.position.y, z: p.transform.position.z, kind: 'controller' } : null;
  }

  // frame/ref: this XR frame and the reference space; dt seconds; riding: true
  // when standing on the board (balance), false when lying on it (paddling).
  function update(frame, ref, dt) {
    out.strokes.length = 0;
    out.pushUp = false;
    let stickX = 0, stickY = 0, triggers = 0;
    const session = frame && frame.session;
    let seen = 0, kind = 'none';
    if (session && ref) {
      const vp = frame.getViewerPose(ref);
      if (vp) {
        const p = vp.transform.position, q = vp.transform.orientation;
        head.x = p.x; head.y = p.y; head.z = p.z;
        // Horizontal facing of the head.
        const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
        head.yaw = Math.atan2(-fx, -fz);
        if (frameYaw === null) frameYaw = head.yaw;
      }
      for (const h of Object.values(hands)) h.fresh = false;
      for (const src of session.inputSources) {
        const h = hands[src.handedness];
        if (!h) continue;
        const pose = readPose(frame, ref, src);
        if (src.gamepad) {
          const b = src.gamepad.buttons, ax = src.gamepad.axes;
          h.trigger = b[0] ? b[0].value : 0; h.squeeze = b[1] ? b[1].value : 0;
          if (ax && ax.length >= 4) { if (Math.abs(ax[2]) > 0.2) stickX += ax[2]; if (Math.abs(ax[3]) > 0.2) stickY += ax[3]; }
          if (h.trigger > 0.6) triggers++;
        }
        if (!pose || frameYaw === null) continue;
        const [bx, bz] = toBody(pose.x - head.x, pose.z - head.z);
        h.px = h.x; h.py = h.y; h.pz = h.z;
        h.x = bx; h.y = pose.y - head.y; h.z = bz;
        if (!h.seen) { h.px = h.x; h.py = h.y; h.pz = h.z; }
        const k = Math.min(1, dt * 25); // light smoothing of the velocity
        if (dt > 0) {
          h.vx += ((h.x - h.px) / dt - h.vx) * k;
          h.vy += ((h.y - h.py) / dt - h.vy) * k;
          h.vz += ((h.z - h.pz) / dt - h.vz) * k;
        }
        h.seen = true; h.lost = 0; h.fresh = true; h.kind = pose.kind;
        seen++; kind = pose.kind;
      }
      for (const h of Object.values(hands)) {
        if (h.fresh) continue;
        h.lost += dt;
        if (h.lost > 0.25) { h.seen = false; h.vx = h.vy = h.vz = 0; h.stroke.on = false; }
      }
    }
    out.hands = seen;
    out.source = seen ? (kind === 'hand' ? 'hands' : 'controllers') : 'none';

    // ---------- strokes ----------
    for (const h of [hands.left, hands.right]) {
      if (!h.seen) continue;
      const st = h.stroke;
      // In front of you and below your eyes, moving back toward you.
      const inFront = h.z < 0.15 && h.y < -0.05;
      const pulling = h.vz > 0.35 && inFront;
      if (pulling) {
        if (!st.on) { st.on = true; st.travel = 0; st.peak = 0; st.t = 0; }
        st.travel += h.vz * dt; st.peak = Math.max(st.peak, h.vz); st.t += dt;
      } else if (st.on) {
        st.on = false;
        if (st.travel > 0.06) {
          const power = clamp(st.travel / 0.35, 0.2, 1.2) * clamp(st.peak / 1.4, 0.4, 1.3);
          out.strokes.push({ side: h.side === 'left' ? -1 : 1, power });
        }
      }
    }
    // Keys: alternating left and right is a stroke each; the same one twice is weak.
    for (const code of taps) {
      const side = (code === 'ArrowLeft' || code === 'KeyA') ? -1 : (code === 'ArrowRight' || code === 'KeyD') ? 1 : 0;
      if (side) { out.strokes.push({ side, power: side !== keyStrokeSide ? 0.9 : 0.35 }); keyStrokeSide = side; out.source = out.source === 'none' ? 'keys' : out.source; }
      if (code === 'Space') out.pushUp = true;
    }
    taps.length = 0;

    // ---------- standing up ----------
    pushArm -= dt;
    const L = hands.left, R = hands.right;
    const bothDown = L.seen && R.seen && L.vy < -0.7 && R.vy < -0.7;
    const oneDown = (L.seen !== R.seen) && ((L.seen && L.vy < -0.9) || (R.seen && R.vy < -0.9));
    if ((bothDown || oneDown || triggers >= 2) && pushArm <= 0) { out.pushUp = true; pushArm = 0.6; }
    if (standY !== null && head.y - standY > 0.25 && pushArm <= 0) { out.pushUp = true; pushArm = 0.6; }

    // ---------- balance ----------
    let roll = 0, turn = 0, crouch = 0;
    if (L.seen && R.seen) {
      const span = Math.max(0.2, R.x - L.x);
      roll = Math.atan2(L.y - R.y, span) / 0.45;          // about 26 degrees is a full lean
      turn = (R.z - L.z) / 0.32;                           // 32 cm of twist is a full turn
      crouch = clamp((-(L.y + R.y) / 2 - 0.45) / 0.3, 0, 1);
    } else if (L.seen || R.seen) {
      const h = L.seen ? L : R, sgn = L.seen ? -1 : 1;
      if (!h.neutral) h.neutral = { y: h.y, z: h.z };
      roll = sgn * (h.neutral.y - h.y) / 0.18;
      turn = sgn * (h.z - h.neutral.z) / 0.2;
    }
    roll += stickX * 0.8;
    turn += stickX * 0.6 - 0;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) { roll -= 1; turn -= 0.5; }
    if (keys.has('ArrowRight') || keys.has('KeyD')) { roll += 1; turn += 0.5; }
    if (keys.has('ArrowUp') || keys.has('KeyW')) turn *= 1.6;
    if (keys.has('ArrowDown') || keys.has('KeyS') || stickY > 0.5) crouch = 1;
    const dz = (v, d) => (Math.abs(v) < d ? 0 : v - Math.sign(v) * d);
    out.roll += (clamp(dz(roll, 0.06), -1.5, 1.5) - out.roll) * Math.min(1, dt * 12);
    out.turn += (clamp(dz(turn, 0.08), -1.3, 1.3) - out.turn) * Math.min(1, dt * 10);
    out.crouch += (crouch - out.crouch) * Math.min(1, dt * 6);
    return out;
  }

  return {
    update, out, hands, head,
    // The player's forward and lying-down head height are taken again.
    recenter() { frameYaw = null; standY = null; for (const h of Object.values(hands)) h.neutral = null; },
    markLying() { standY = head.y; },
    markStanding() { standY = null; for (const h of Object.values(hands)) h.neutral = h.seen ? { y: h.y, z: h.z } : null; },
    get yaw() { return frameYaw || 0; },
    dispose() { removeEventListener('keydown', onDown); removeEventListener('keyup', onUp); },
  };
}

// Surfing with your hands (controllers and the keyboard work too).
//
// Paddling: reach forward and pull each hand back past your hips, low, like
// a crawl stroke. Every pull that moves fast and low adds speed, so quick
// alternating strokes are the fastest. On a screen, tap the left and right
// arrows (or A and D) in turn, or hold W.
//
// Riding: hold your arms out like a surfer. Tilt them like wings to lean:
// right hand lower leans right (down the face, toward the beach), left hand
// lower leans left (up the face). Leaning your head to a side adds to it.
// Lowering both hands (crouching) gives more speed and a steadier board.
//
// Everything is in the board's space (the holder: -Z toward the nose), and
// relative to the head, so it works seated, standing and turned.
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const deg = THREE.MathUtils.degToRad;

export function createControls({ renderer }) {
  const keys = new Set();
  let taps = [];
  const onDown = (e) => {
    if (!keys.has(e.code) && ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'ArrowUp', 'KeyW', 'Space'].includes(e.code)) taps.push(e.code);
    keys.add(e.code);
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  };
  const onUp = (e) => keys.delete(e.code);
  addEventListener('keydown', onDown);
  addEventListener('keyup', onUp);

  const hands = ['left', 'right'].map((side) => ({
    side, seen: false, lost: 9, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), has: false,
  }));
  const head = new THREE.Vector3();
  const headCenter = new THREE.Vector3();
  let centered = false;
  const out = {
    paddle: 0,        // paddling power, 0..~1.5
    stroke: false,    // a stroke just landed (for the splash)
    strokeSide: 0,
    lean: 0,          // -1 (left) .. 1 (right)
    crouch: 0,        // 0..1
    handsSeen: 0,
    keyboard: false,
  };
  let paddleAcc = 0, keyHold = 0, lastTapSide = 0, smoothLean = 0;
  const strokeArm = [0, 0];

  // rig: the XR reference space's object (a child of the holder, translated only).
  function update(frame, rig, dt) {
    out.stroke = false;
    let tracked = 0;
    const session = frame && frame.session;
    const ref = renderer.xr.getReferenceSpace && renderer.xr.getReferenceSpace();
    if (session && ref) {
      const vp = frame.getViewerPose(ref);
      if (vp) { const p = vp.transform.position; head.set(p.x, p.y, p.z).add(rig.position); if (!centered) { headCenter.copy(head); centered = true; } }
      for (const h of hands) h.has = false;
      for (const src of session.inputSources) {
        const h = hands.find((v) => v.side === src.handedness);
        if (!h) continue;
        let pose = null;
        if (src.hand && frame.getJointPose) {
          const w = src.hand.get('wrist'), m = src.hand.get('middle-finger-metacarpal');
          const pw = w && frame.getJointPose(w, ref), pm = m && frame.getJointPose(m, ref);
          if (pw && pm) pose = { x: (pw.transform.position.x + pm.transform.position.x) / 2, y: (pw.transform.position.y + pm.transform.position.y) / 2, z: (pw.transform.position.z + pm.transform.position.z) / 2 };
        } else if (src.gripSpace) {
          const pg = frame.getPose(src.gripSpace, ref);
          if (pg) pose = pg.transform.position;
          // A thumbstick leans too.
          const ax = src.gamepad && src.gamepad.axes;
          if (ax && ax.length >= 4 && Math.abs(ax[2]) > 0.15) out.stickLean = ax[2];
        }
        if (!pose) continue;
        h.has = true;
        h.prev.copy(h.pos);
        h.pos.set(pose.x, pose.y, pose.z).add(rig.position);
        if (!h.seen) h.prev.copy(h.pos);
        h.seen = true; h.lost = 0;
        if (dt > 0) h.vel.subVectors(h.pos, h.prev).divideScalar(dt);
        tracked++;
      }
      for (const h of hands) if (!h.has) { h.lost += dt; if (h.lost > 0.3) { h.seen = false; h.vel.set(0, 0, 0); } }
    }
    out.handsSeen = tracked;

    // ---------- paddling ----------
    let power = 0;
    hands.forEach((h, i) => {
      if (!h.seen) return;
      const below = head.y - h.pos.y;            // how far below the eyes
      const back = h.vel.z;                       // + is toward the tail
      // A stroke: the hand is down in the water (well below the eyes) and pulls back.
      const inWater = clamp((below - 0.28) / 0.2, 0, 1);
      const pull = Math.max(0, back - 0.35) * inWater;
      power += Math.min(2.2, pull) * 0.55;
      // Count a stroke for the splash when a pull starts.
      if (pull > 0.5 && strokeArm[i] <= 0) { out.stroke = true; out.strokeSide = i ? 1 : -1; strokeArm[i] = 0.35; }
      strokeArm[i] -= dt;
    });
    // Keyboard: alternating taps are strokes; holding W paddles steadily.
    for (const code of taps) {
      const side = (code === 'ArrowLeft' || code === 'KeyA') ? -1 : (code === 'ArrowRight' || code === 'KeyD') ? 1 : 0;
      if (side && side !== lastTapSide) { paddleAcc += 0.55; lastTapSide = side; out.stroke = true; out.strokeSide = side; out.keyboard = true; }
      else if (side) paddleAcc += 0.2;
    }
    taps = [];
    if (keys.has('KeyW') || keys.has('ArrowUp') || keys.has('Space')) {
      keyHold += dt; power += 0.85; out.keyboard = true;
      if (keyHold > 0.45) { keyHold = 0; out.stroke = true; out.strokeSide = out.strokeSide > 0 ? -1 : 1; }
    }
    power += paddleAcc * 2.2;
    paddleAcc = Math.max(0, paddleAcc - dt * 2.2);
    out.paddle += (Math.min(1.6, power) - out.paddle) * Math.min(1, dt * 4);

    // ---------- leaning ----------
    let lean = 0, crouch = 0;
    const L = hands[0], R = hands[1];
    if (L.seen && R.seen) {
      // Tilt of the line between the hands, as on wings: right lower leans right.
      const dx = Math.max(0.15, Math.abs(R.pos.x - L.pos.x));
      const roll = Math.atan2(L.pos.y - R.pos.y, dx);
      lean += roll / deg(32);
      const avg = (L.pos.y + R.pos.y) / 2;
      crouch = clamp((head.y - avg - 0.35) / 0.3, 0, 1);
    } else if (L.seen || R.seen) {
      // One hand: its height against the shoulder line leans to its side.
      const h = L.seen ? L : R, side = L.seen ? -1 : 1;
      lean += side * clamp((head.y - 0.25 - h.pos.y) / 0.3, -1, 1) * 0.8;
    }
    if (centered) lean += clamp((head.x - headCenter.x) / 0.14, -1, 1) * 0.6;
    if (out.stickLean) { lean += out.stickLean; out.stickLean = 0; }
    if (keys.has('ArrowLeft') || keys.has('KeyA')) { lean -= 1; out.keyboard = true; }
    if (keys.has('ArrowRight') || keys.has('KeyD')) { lean += 1; out.keyboard = true; }
    if (keys.has('ShiftLeft') || keys.has('KeyS') || keys.has('ArrowDown')) crouch = 1;
    lean = clamp(lean, -1.4, 1.4);
    // A light filter: steady, but quick enough to save a wobble.
    smoothLean += (lean - smoothLean) * Math.min(1, dt * 10);
    out.lean = smoothLean;
    out.crouch += (crouch - out.crouch) * Math.min(1, dt * 6);
    return out;
  }

  return {
    update, out, hands, head,
    recenter() { centered = false; },
    dispose() { removeEventListener('keydown', onDown); removeEventListener('keyup', onUp); },
  };
}

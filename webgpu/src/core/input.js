// Hands, controllers and Vision Pro's gaze-and-pinch, read once per frame
// for every module (f.input).
//
//   f.input.sources: [{ source, handedness, mode ('tracked-pointer' |
//     'transient-pointer' | 'gaze'), hand, gamepad, ray (THREE.Ray, world),
//     hasRay, tip (index fingertip, world), hasTip, grip (Matrix4, world),
//     hasGrip, selecting, squeezing }]
//   f.input.rays:    the sources that have a ray this frame
//   f.input.tips:    index fingertips (Vector3, world), for touching things
//   f.input.selects: this frame's events: { type: 'select' | 'selectstart' |
//     'selectend' | 'squeezestart' | 'squeezeend', entry, ray }. A pinch on
//     Vision Pro lives only between selectstart and selectend, so each event
//     carries the ray from its own moment.
//
// Everything is in world space: the rig's transform is applied.
import * as THREE from 'three/webgpu';

const EVENTS = ['selectstart', 'selectend', 'select', 'squeezestart', 'squeezeend'];

export function createInput({ renderer, rig }) {
  const state = { sources: [], rays: [], tips: [], selects: [] };
  const pool = new Map();
  const pending = [];
  const m = new THREE.Matrix4();
  let session = null;
  let tick = 0;

  const entryOf = (src) => {
    let e = pool.get(src);
    if (!e) {
      e = {
        source: src, handedness: src.handedness, mode: src.targetRayMode, hand: !!src.hand, gamepad: null,
        ray: new THREE.Ray(), hasRay: false, tip: new THREE.Vector3(), hasTip: false,
        grip: new THREE.Matrix4(), hasGrip: false, selecting: false, squeezing: false,
      };
      pool.set(src, e);
    }
    return e;
  };
  const rayFrom = (pose, out) => {
    m.fromArray(pose.transform.matrix).premultiply(rig.matrixWorld);
    out.origin.setFromMatrixPosition(m);
    out.direction.set(0, 0, -1).transformDirection(m);
    return out;
  };
  function onEvent(ev) {
    const ref = renderer.xr.getReferenceSpace();
    let ray = null;
    const pose = ref && ev.frame?.getPose(ev.inputSource.targetRaySpace, ref);
    if (pose) { rig.updateMatrixWorld(); ray = rayFrom(pose, new THREE.Ray()); }
    pending.push({ type: ev.type, src: ev.inputSource, ray });
  }
  function attach(s) {
    if (session === s) return;
    detach();
    session = s;
    for (const t of EVENTS) s.addEventListener(t, onEvent);
  }
  function detach() {
    if (session) for (const t of EVENTS) session.removeEventListener(t, onEvent);
    session = null;
    pool.clear();
    pending.length = 0;
  }

  function update(f) {
    state.sources.length = 0; state.rays.length = 0; state.tips.length = 0; state.selects.length = 0;
    if (!f.frame || !f.ref || !f.session) { if (session) detach(); return state; }
    attach(f.session);
    rig.updateMatrixWorld();
    tick++;
    for (const src of f.session.inputSources) {
      const e = entryOf(src);
      e.seen = tick;
      e.mode = src.targetRayMode;
      e.hand = !!src.hand;
      e.gamepad = src.gamepad || null;
      const rp = f.frame.getPose(src.targetRaySpace, f.ref);
      e.hasRay = !!rp;
      if (rp) { rayFrom(rp, e.ray); state.rays.push(e); }
      const gp = src.gripSpace ? f.frame.getPose(src.gripSpace, f.ref) : null;
      e.hasGrip = !!gp;
      if (gp) e.grip.fromArray(gp.transform.matrix).premultiply(rig.matrixWorld);
      e.hasTip = false;
      if (src.hand && f.frame.getJointPose) {
        const joint = src.hand.get('index-finger-tip');
        const jp = joint && f.frame.getJointPose(joint, f.ref);
        if (jp) {
          m.fromArray(jp.transform.matrix).premultiply(rig.matrixWorld);
          e.tip.setFromMatrixPosition(m);
          e.hasTip = true;
          state.tips.push(e.tip);
        }
      }
      state.sources.push(e);
    }
    for (const ev of pending) {
      const e = entryOf(ev.src);
      e.seen = tick;
      if (ev.type === 'selectstart') e.selecting = true;
      else if (ev.type === 'selectend') e.selecting = false;
      else if (ev.type === 'squeezestart') e.squeezing = true;
      else if (ev.type === 'squeezeend') e.squeezing = false;
      state.selects.push({ type: ev.type, entry: e, ray: ev.ray });
    }
    pending.length = 0;
    // Transient sources (a Vision Pro pinch) are gone once released.
    for (const [src, e] of pool) if (e.seen !== tick) pool.delete(src);
    return state;
  }

  return { update, state, detach };
}

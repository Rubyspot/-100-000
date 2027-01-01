// Hands that look like hands (Ilia, Nov 18): the WebXR Input Profiles generic
// hand meshes (vendor/hands/, MIT), one skinned mesh per hand with a bone for
// each tracked joint, posed from the joints every frame. The opening uses them
// in the room and during the video; the jetski race can show the same ones.
//
//   const hands = createHands({ parent: rig }); // what the XR reference space maps to
//   const tips = hands.update(frame, referenceSpace); // each XR frame: index fingertips, world space
//   hands.visible = false;                      // e.g. in passthrough, where the real hands show
//   hands.offset.right.set(x, y, z);            // moves a drawn hand (parent space), e.g. onto a grip it holds
//
// Without hand tracking (controllers, or a flat screen) nothing is drawn, nor is
// a hand the headset doesn't see (Ilia, Dec 30): no joints, joints it says are
// guessed, or a hand that stopped dead. A real one is never perfectly still, so
// when the distances between its joints haven't changed at all for a moment, it
// is the last pose from before it was lost.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const JOINTS = ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip'];
const SPANS = ['thumb-tip', 'index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'].map((n) => JOINTS.indexOf(n));
const STILL = 250;   // ms without any change: lost
const SAME = 2e-6;   // metres: less than this is no change
const TIP = JOINTS.indexOf('index-finger-tip');

export const SKIN = 0xd29f82;

// Vision Pro's Safari says it is a Mac; unlike a Mac it has a touch screen and WebXR.
const VISION_PRO = typeof navigator !== 'undefined' && /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && 'xr' in navigator;

// Vision Pro turns its joints differently from the WebXR convention the hand
// meshes are made for (Quest's), so the fingers twisted (Ilia, Jan 1 2027:
// "hands shape is weird"). There each bone's turn is rebuilt from where the
// joints are, which every headset agrees on: the bone points to the next
// joint, and it rolls with the knuckle line (the thumb and wrist: with the
// palm). Each joint keeps the roll the mesh has in its rest pose.
const NEXT = JOINTS.map((n, j) => (n === 'wrist' ? JOINTS.indexOf('middle-finger-phalanx-proximal') : n.endsWith('-tip') ? -1 : j + 1));
const PREV = JOINTS.map((n, j) => (n.endsWith('-tip') ? j - 1 : -1));
const J = (n) => JOINTS.indexOf(n);
const W = J('wrist'), IP = J('index-finger-phalanx-proximal'), PP = J('pinky-finger-phalanx-proximal');
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Matrix4();
// The turn that the joint positions `p` give joint j, into `q`.
function frameOf(p, j, q) {
  if (NEXT[j] >= 0) _f.subVectors(p[NEXT[j]], p[j]); else _f.subVectors(p[j], p[PREV[j]]);
  _f.normalize();
  _a.subVectors(p[IP], p[W]); _b.subVectors(p[PP], p[W]);
  const palm = j === W || JOINTS[j].startsWith('thumb');
  if (palm) _r.crossVectors(_a, _b); else _r.subVectors(p[PP], p[IP]);
  _z.copy(_f).negate();
  _x.copy(_r).addScaledVector(_z, -_r.dot(_z));
  if (_x.lengthSq() < 1e-12) _x.set(1, 0, 0).addScaledVector(_z, -_z.x);
  _x.normalize();
  _y.crossVectors(_z, _x);
  return q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

export function createHands({ parent, color = SKIN, path = new URL('./vendor/hands/', import.meta.url).href, rebuild = VISION_PRO } = {}) {
  const group = new THREE.Group();
  parent.add(group);
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0 });
  const hands = {};
  const loader = new GLTFLoader();
  const ready = Promise.all(['left', 'right'].map((side) => loader.loadAsync(`${path}${side}.glb`).then((gltf) => {
    const root = gltf.scene;
    root.traverse((o) => {
      if (o.isSkinnedMesh) { o.material = material; o.frustumCulled = false; }
    });
    root.visible = false;
    group.add(root);
    const bones = JOINTS.map((name) => root.getObjectByName(name) || null);
    // Rest pose: how each bone sits against the turn its joints give it.
    let fix = null;
    if (rebuild && bones.every(Boolean)) {
      const rest = bones.map((b) => b.position.clone());
      fix = bones.map((b, j) => frameOf(rest, j, new THREE.Quaternion()).invert().multiply(b.quaternion));
    }
    hands[side] = { root, bones, fix };
  }))).catch((err) => console.warn('Hands: no hand meshes', err));

  const tips = [];
  const tip = new THREE.Vector3();
  const at = JOINTS.map(() => new THREE.Vector3());
  const live = { left: { spans: SPANS.map(() => 0), movedAt: 0 }, right: { spans: SPANS.map(() => 0), movedAt: 0 } };
  // Does this hand (its joints in `at`) still move? Its shape is compared, not
  // its place, which may follow the head while the hand is lost.
  function moving(side, now) {
    const l = live[side];
    if (!l) return true;
    let changed = false;
    SPANS.forEach((j, k) => {
      const d = at[j].distanceTo(at[0]) + at[j].distanceTo(at[SPANS[(k + 1) % SPANS.length]]);
      if (Math.abs(d - l.spans[k]) > SAME) { l.spans[k] = d; changed = true; }
    });
    if (changed) l.movedAt = now;
    return now - l.movedAt < STILL;
  }
  const seen = { left: false, right: false };
  // Where each hand is drawn, relative to where it is tracked (zero unless
  // set). The fingertips returned stay the tracked ones.
  const offset = { left: new THREE.Vector3(), right: new THREE.Vector3() };

  // Poses the hand meshes from this frame's joints and returns the index
  // fingertips in world space (empty without hand tracking).
  function update(frame, referenceSpace) {
    tips.length = 0;
    seen.left = seen.right = false;
    const session = frame && frame.session;
    if (session && referenceSpace && frame.getJointPose) {
      group.updateWorldMatrix(true, false);
      for (const source of session.inputSources) {
        if (!source.hand) continue;
        const hand = hands[source.handedness];
        let tracked = true;
        for (let j = 0; j < JOINTS.length && tracked; j++) {
          const space = source.hand.get(JOINTS[j]);
          const pose = space && frame.getJointPose(space, referenceSpace);
          if (!pose || pose.emulatedPosition) { tracked = false; break; }
          const p = pose.transform.position, o = pose.transform.orientation;
          at[j].set(p.x, p.y, p.z);
          const bone = hand && hand.bones[j];
          if (bone) { bone.position.set(p.x, p.y, p.z); bone.quaternion.set(o.x, o.y, o.z, o.w); }
          if (j === TIP) tip.set(p.x, p.y, p.z);
        }
        if (tracked && hand && hand.fix) for (let j = 0; j < JOINTS.length; j++) frameOf(at, j, hand.bones[j].quaternion).multiply(hand.fix[j]);
        if (!tracked || !moving(source.handedness, performance.now())) continue;
        tips.push(tip.clone().applyMatrix4(group.matrixWorld));
        seen[source.handedness] = true;
      }
    }
    for (const side of ['left', 'right']) {
      if (!hands[side]) continue;
      hands[side].root.visible = seen[side];
      hands[side].root.position.copy(offset[side]);
    }
    return tips;
  }

  return {
    group, ready, update, tips, offset, seen,
    get loaded() { return !!(hands.left && hands.right); }, // both meshes are in
    get visible() { return group.visible; },
    set visible(on) { group.visible = on; },
  };
}

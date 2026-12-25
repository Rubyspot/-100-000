// The player's hands: the WebXR generic hand meshes (vendor/hands, MIT) lit
// like the rest of the lagoon. A tracked hand is drawn from its joints and
// slides onto the grip it holds. With controllers, or on a flat screen, the
// same hands are posed as fists round the grips.
import { Fn, cameraPosition, dot, float, max, mix, normalWorld, normalize, positionWorld, pow, smoothstep, uv, vec3, vec4 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { THREE } from './env.js';

const F = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'], SEG = ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'];
const JOINTS = ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip', ...F.flatMap((f) => SEG.map((s) => `${f}-${s}`))];
const HOLE = [11, 12, 13, 14], CURL = [0, 1.05, 1.45, 0.95, 0];     // radians at each joint of a fist round a grip

export function createHands({ env, light, parent }) {
  const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
  mat.colorNode = Fn(() => {
    const N = normalize(normalWorld), V = normalize(cameraPosition.sub(positionWorld)), nv = max(dot(N, V), 0), skin = vec3(0.60, 0.315, 0.20);
    const L = env.lit(N, light.x.mul(0.85), light.y, light.z), wrap = env.u.sun.mul(light.y).mul(max(dot(N, env.u.lightDir).add(0.35), 0)).mul(vec3(0.16, 0.05, 0.03));
    const rim = pow(nv.oneMinus(), 4).mul(0.35), gloss = pow(max(dot(N, normalize(V.add(env.u.sunDir))), 0), 38).mul(0.12).mul(light.y);
    return vec4(env.finish(skin.mul(L.add(wrap)).add(env.u.up.mul(rim).mul(light.x).mul(0.4)).add(env.u.sun.mul(gloss))), 1);
  })();
  // Wetsuit cuffs, so a hand never ends in the air.
  const cuffMat = new THREE.MeshBasicNodeMaterial({ fog: false }); cuffMat.colorNode = Fn(() => { const N = normalize(normalWorld), V = normalize(cameraPosition.sub(positionWorld)), z = uv().y, band = smoothstep(0.60, 0.62, z).mul(smoothstep(0.74, 0.72, z)), c = mix(vec3(0.012, 0.012, 0.015), vec3(1.0, 0.055, 0.32), band); return vec4(env.finish(c.mul(env.lit(N, light.x, light.y, light.z)).add(env.u.up.mul(pow(max(dot(N, V), 0).oneMinus(), 4)).mul(0.10).mul(light.x))), 1); })();
  const cuffGeo = new THREE.LatheGeometry([[0, -0.012], [0.022, -0.012], [0.0275, -0.006], [0.0285, 0.01], [0.031, 0.05], [0.037, 0.10], [0.043, 0.15], [0.040, 0.158], [0, 0.160]].map(([r, z]) => new THREE.Vector2(r, z)), 20).rotateX(Math.PI / 2).scale(1.12, 0.86, 1);
  const hands = {}, loader = new GLTFLoader(), _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
  const ready = Promise.all(['left', 'right'].map(async (side) => {
    const root = (await loader.loadAsync(new URL(`../../../vendor/hands/${side}.glb`, import.meta.url).href)).scene, bones = JOINTS.map((n) => root.getObjectByName(n));
    root.traverse((o) => { if (o.isSkinnedMesh) { o.material = mat; o.frustumCulled = false; } }); root.updateMatrixWorld(true); root.visible = false; const cuff = new THREE.Mesh(cuffGeo, cuffMat); cuff.frustumCulled = false; parent.add(root);
    // The fist: bind pose taken to the wrist's frame, fingers curled joint by joint.
    const inv = bones[0].matrixWorld.clone().invert(), bind = bones.map((b) => inv.clone().multiply(b.matrixWorld)), fist = bind.map((m) => m.clone());
    const curl = (chain, angles, twist = 0) => { for (let i = 1; i < chain.length; i++) { const a = chain[i - 1], b = chain[i]; _r.copy(bind[a]).invert().multiply(bind[b]); fist[b].copy(fist[a]).multiply(_r); fist[b].multiply(_m.makeRotationX(-angles[i])); if (twist && i === 1) fist[b].multiply(_m.makeRotationY(twist)); } };
    for (let f = 0; f < 4; f++) curl([5, 6, 7, 8, 9].map((j) => j + f * 5), CURL.map((c) => c * (f === 0 ? 0.92 : 1)));
    curl([0, 1, 2, 3, 4], [0, 0.25, 0.55, 0.75, 0], side === 'right' ? 0.45 : -0.45);
    const hole = new THREE.Vector3(); for (const j of HOLE) hole.add(_p.setFromMatrixPosition(fist[j])); hole.multiplyScalar(1 / HOLE.length);
    bones[0].add(cuff);
    hands[side] = { root, bones, fist, hole, offset: new THREE.Vector3(), seen: false };
  }));
  // Tracked joints (in the XR space `parent` maps to). Returns whether it was seen.
  function track(side, source, frame, ref) {
    const h = hands[side]; if (!h) return false; h.seen = false; let j = 0;
    for (const space of source.hand.values()) { const p = frame.getJointPose(space, ref); if (!p) return false; const b = h.bones[j++]; if (b) { const t = p.transform; b.position.set(t.position.x, t.position.y, t.position.z); b.quaternion.set(t.orientation.x, t.orientation.y, t.orientation.z, t.orientation.w); } }
    h.root.position.copy(h.offset); return h.seen = true;
  }
  // A fist with its hollow on `at`, turned as `q` (both in parent's space).
  const _w = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  function fist(side, at, q) {
    const h = hands[side]; if (!h) return; h.root.position.set(0, 0, 0); _w.compose(_p.copy(h.hole).applyQuaternion(q).negate().add(at), q, one);
    for (let j = 0; j < 25; j++) { const b = h.bones[j]; if (b) _m.multiplyMatrices(_w, h.fist[j]).decompose(b.position, b.quaternion, _s); }
  }
  return { ready, hands, track, fist, show(side, on) { if (hands[side]) hands[side].root.visible = on; }, JOINTS };
}

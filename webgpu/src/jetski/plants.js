// Palms on the beaches, leaf clumps along the rims, vines under the ledges,
// and the lanterns in the cave. Leaves are cards from one atlas modelled in
// Blender (tools/foliage.py); each plant carries its baked light.
import {
  Fn, attribute, cameraPosition, clamp, cos, cross, dot, float, max, mix, normalize, positionGeometry, positionWorld, pow, sin, smoothstep, texture, uv, varying, vec2, vec3, vec4, length,
} from 'three/tsl';
import { THREE, gunzip, loadTexture } from './env.js';

class Geo {
  constructor() { this.p = []; this.n = []; this.t = []; this.w = []; this.i = []; }
  v(p, n, u, v, w = 0) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.t.push(u, v); this.w.push(w); return this.w.length - 1; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  build(inst) {
    const g = new THREE.InstancedBufferGeometry(), f = (a, k) => new THREE.Float32BufferAttribute(a, k);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('uv', f(this.t, 2)); g.setAttribute('bend', f(this.w, 1)); g.setIndex(this.i);
    return inst ? instanced(g, inst) : g;
  }
}
function instanced(base, list, pad = 6) {
  const g = new THREE.InstancedBufferGeometry(); g.index = base.index; for (const k of ['position', 'normal', 'uv', 'bend']) g.setAttribute(k, base.attributes[k]);
  const a = new Float32Array(list.length * 4), b = new Float32Array(list.length * 4), box = new THREE.Box3(), v = new THREE.Vector3();
  list.forEach((p, i) => { a.set([p[0], p[1], p[2], p[3]], i * 4); b.set([p[4], p[5], p[6], p[7]], i * 4); box.expandByPoint(v.set(p[0], p[1], p[2])); });
  g.setAttribute('i0', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('i1', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = list.length;
  box.expandByScalar(pad); g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); return g;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UVF = { frond: [0, 0, 0.25, 1], dead: [0.75, 0.5, 0.125, 0.5], broad: [0.25, 0, 0.25, 0.5], small: [0.5, 0, 0.25, 0.5], fern: [0.75, 0, 0.25, 0.5], vine: [0.25, 0.5, 0.25, 0.5], jungle: [0.5, 0.5, 0.25, 0.5] };

function frond(g, top, az, rise, L, W, seg, tile, droop) {
  const [u0, v0, du, dv] = UVF[tile], out = V(Math.cos(az), 0, Math.sin(az)), side = V(-Math.sin(az), 0, Math.cos(az)), rows = [];
  for (let k = 0; k <= seg; k++) {
    const t = k / seg, a = rise - droop * t * 1.25, r = L * t;
    const c = V(0, 0, 0).copy(top).addScaledVector(out, r * Math.cos(rise * 0.6) * (1 - 0.18 * t * t)); c.y += Math.sin(rise) * r - droop * L * 0.62 * t * t;
    const up = V(-Math.sin(a) * out.x, Math.cos(a), -Math.sin(a) * out.z), fold = 0.34 + 0.35 * t;
    rows.push([-1, 0, 1].map((s) => { const p = c.clone().addScaledVector(side, s * W * 0.5 * (1 - 0.25 * fold)).addScaledVector(up, -Math.abs(s) * W * 0.5 * fold * 0.75); return g.v(p, up.clone().addScaledVector(side, s * 0.55).normalize(), u0 + du * (0.5 + s * 0.5), v0 + dv * (1 - t), 0.25 + t); }));
  }
  for (let k = 0; k < seg; k++) for (let s = 0; s < 2; s++) g.quad(rows[k][s], rows[k][s + 1], rows[k + 1][s + 1], rows[k + 1][s]);
}
// A coconut palm: a trunk that leans and curves up, about 7.5 m to the crown.
const bend = (t, k) => V(1.55 * t * t * (0.5 + 0.35 * k), 7.4 * t * (1 - 0.04 * k), 0.4 * Math.sin(t * 2.4 + k));
function palm(kind, near) {
  const trunk = new Geo(), leaves = new Geo(), rings = near ? 9 : 3, sides = near ? 8 : 4;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, c = bend(t, kind), r = 0.115 + 0.13 * Math.exp(-t * 9) - 0.03 * t;
    for (let s = 0; s <= sides; s++) { const a = s / sides * Math.PI * 2, n = V(Math.cos(a), 0, Math.sin(a)); trunk.v(c.clone().addScaledVector(n, r), n, s / sides, t * 5, t * 0.25); }
    if (i) for (let s = 0; s < sides; s++) { const o = i * (sides + 1) + s; trunk.quad(o - sides - 1, o, o + 1, o - sides); }
  }
  const top = bend(1, kind), n = near ? 20 : 10; let h = 7 + kind * 3;
  const rnd = () => ((h = (h * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 9; i++) rnd();
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; frond(leaves, top, i * 2.39996 + rnd() * 0.4, 1.25 - 1.5 * t + rnd() * 0.15, 3.5 + rnd() * 0.7, near ? 1.35 : 1.6, near ? 5 : 2, t > 0.9 && near ? 'dead' : 'frond', 0.55 + 0.5 * t); }
  return { trunk: trunk.build(), leaves: leaves.build() };
}
// A leaf clump: cards leaning out of a mound. Its light treats it as round.
function clump(tile, cards) {
  const g = new Geo(), [u0, v0, du, dv] = UVF[tile];
  for (let i = 0; i < cards; i++) {
    const a = i * 2.39996, t = i / cards, tilt = i === 0 ? 0 : 0.55 + 0.75 * t, c = V(Math.cos(a) * 0.55 * (i ? 1 : 0), 0.75 - 0.42 * t, Math.sin(a) * 0.55 * (i ? 1 : 0));
    const n = V(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)), s = V(-Math.sin(a), 0, Math.cos(a)), b = n.clone().cross(s), R = 1.15 - 0.2 * t;
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const p = c.clone().addScaledVector(s, x * R).addScaledVector(b, y * R); return g.v(p, p.clone().sub(V(0, -0.35, 0)).normalize(), u0 + du * (0.5 + x * 0.5), v0 + dv * (0.5 + y * 0.5), 0.35 * Math.max(0, p.y)); }); g.quad(...q);
  }
  return g.build();
}
function vine() {
  const g = new Geo(), [u0, v0, du, dv] = UVF.vine;
  for (const [x, z, r, w] of [[0, 0.12, 0, 2.6], [-0.9, 0.3, 0.7, 1.8], [0.9, 0.3, -0.7, 1.8]]) {
    const c = Math.cos(r), s = Math.sin(r), rows = [];
    for (let k = 0; k <= 2; k++) rows.push([-0.5, 0.5].map((e) => g.v(V(x + e * w * c, 0.3 - k * 1.6, z - e * w * s), V(s * 0.4, 0.2, 1).normalize(), u0 + du * (e + 0.5), v0 + dv * k / 2, k * 0.4)));
    for (let k = 0; k < 2; k++) g.quad(rows[k][0], rows[k][1], rows[k + 1][1], rows[k + 1][0]);
  }
  return g.build();
}

export async function createPlants({ env, course }) {
  const [atlas, atlasN, bark, raw] = await Promise.all([loadTexture('leaves.webp', { repeat: false }), loadTexture('leaves-normal.webp', { srgb: false, repeat: false }), loadTexture('bark.webp'), gunzip('plants.bin.gz')]);
  const i0 = attribute('i0', 'vec4'), i1 = attribute('i1', 'vec4'), w = attribute('bend', 'float');
  const turn = (v) => { const c = cos(i1.x), s = sin(i1.x); return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))); };
  const place = Fn(() => {
    const p = turn(positionGeometry).mul(i0.w).add(i0.xyz), t = env.u.time;
    const gust = sin(t.mul(0.9).add(i0.x.mul(0.05)).add(i0.z.mul(0.04))).mul(0.5).add(0.9);
    const a = t.mul(2.3).add(p.x.mul(0.7)).add(p.z.mul(0.9));
    return p.add(vec3(sin(a), sin(a.mul(1.3).add(1)).mul(0.55), cos(a.mul(0.9))).mul(w.mul(w).mul(0.10)).mul(gust));
  });
  const vN = varying(turn(attribute('normal', 'vec3')), 'vPlantN'), vL = varying(i1.zw, 'vPlantL');
  const leaf = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false, alphaTest: 0.42 });
  leaf.positionNode = place();
  leaf.colorNode = Fn(() => {
    const c = texture(atlas, uv()), nm = texture(atlasN, uv()).xyz.mul(2).sub(1);
    const N = normalize(normalize(vN).add(vec3(nm.x, 0, nm.y).mul(0.55)));
    const V = normalize(cameraPosition.sub(positionWorld));
    const L = env.lit(N, vL.x.mul(0.85).add(0.1), vL.y, float(0));
    const thr = max(dot(N, env.u.lightDir).negate(), 0).mul(0.45).add(pow(max(dot(V.negate(), env.u.sunDir), 0), 4).mul(0.7));
    const col = c.rgb.mul(1.05).mul(L).add(c.rgb.mul(vec3(0.95, 0.9, 0.35)).mul(env.u.sun).mul(vL.y).mul(thr));
    return vec4(env.finish(col.mul(0.85)), smoothstep(0.0, 0.84, c.a));
  })();
  const wood = new THREE.MeshBasicNodeMaterial({ fog: false });
  wood.positionNode = place();
  wood.colorNode = Fn(() => {
    const c = texture(bark, uv()).rgb, N = normalize(vN.add(vec3(0, c.r.sub(0.4).mul(0.8), 0)));
    return vec4(env.finish(c.mul(vec3(0.95, 0.85, 0.74)).mul(env.lit(N, vL.x.mul(0.8), vL.y, float(0)))), 1);
  })();

  const group = new THREE.Group(), cells = [];
  const add = (geo, mat, min, max) => { const m = new THREE.Mesh(geo, mat); m.matrixAutoUpdate = false; group.add(m); cells.push({ m, min, max, box: geo.boundingBox }); };
  const split = (list, size) => { const by = new Map(); for (const p of list) { const k = Math.floor(p[0] / size) + ',' + Math.floor(p[2] / size); if (!by.has(k)) by.set(k, []); by.get(k).push(p); } return [...by.values()]; };
  // [x, y, z, scale, turn, kind, sky, sun]; the shader wants kind out of the way, so meshes are made per kind.
  const nearP = [0, 1, 2].map((k) => palm(k, true)), farP = palm(1, false);
  for (const cell of split(course.palms, 110)) {
    for (let k = 0; k < 3; k++) { const l = cell.filter((p) => p[5] === k); if (!l.length) continue; add(instanced(nearP[k].trunk, l, 10), wood, 0, 100); add(instanced(nearP[k].leaves, l, 10), leaf, 0, 100); }
    add(instanced(farP.trunk, cell, 10), wood, 100, 900); add(instanced(farP.leaves, cell, 10), leaf, 100, 900);
  }
  const f = new Float32Array(raw), all = []; for (let i = 0; i < f.length; i += 8) all.push(Array.from(f.subarray(i, i + 8)));
  const [nc] = course.plants, shapes = [clump('broad', 7), clump('small', 7), clump('jungle', 6)];
  for (const cell of split(all.slice(0, nc), 92)) shapes.forEach((s, k) => { const l = cell.filter((p) => p[5] === k); if (l.length) add(instanced(s, l, 3), leaf, 0, 95); });
  const vn = vine(); for (const cell of split(all.slice(nc), 92)) add(instanced(vn, cell, 4), leaf, 0, 130);

  // Lanterns
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 12, 9), null, course.lamps.length), mt = new THREE.MeshBasicNodeMaterial({ fog: false });
  const lampId = attribute('hue', 'float'); lamps.geometry.setAttribute('hue', new THREE.InstancedBufferAttribute(new Float32Array(course.lamps.map((_, i) => i % 2)), 1));
  mt.colorNode = Fn(() => { const V = normalize(cameraPosition.sub(positionWorld)), k = max(dot(normalize(varying(attribute('normal', 'vec3'), 'vLampN')), V), 0); return vec4(env.tone(mix(vec3(1.0, 0.50, 0.12), vec3(1.0, 0.16, 0.36), lampId).mul(k.mul(1.5).add(0.5))), 1); })();
  lamps.material = mt; const m4 = new THREE.Matrix4(); course.lamps.forEach((l, i) => lamps.setMatrixAt(i, m4.makeScale(1, 1.18, 1).setPosition(...l))); lamps.frustumCulled = false; group.add(lamps);
  const p = new THREE.Vector3();
  return { group, leaf, update(eye) { p.copy(eye); for (const c of cells) { const d = c.box.distanceToPoint(p); c.m.visible = d >= c.min && d < c.max; } }, count: cells.length };
}

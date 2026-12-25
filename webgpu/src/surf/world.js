// Everything round the wave: the sea floor (sand ripples, the reef shelf and
// coral heads to steer clear of), the island (a white sand beach, jungle hills,
// leaning coconut palms), and the life under the water you meet when you fall:
// schools of fish, swaying sea grass, coral fans, and Crispy J's dolphins,
// pink and sky blue with goofy eyes, who leap and spin out back.
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, float, vec2, vec3, vec4, sin, cos, mix, smoothstep, max, abs, exp, positionLocal, positionWorld, cameraPosition, length, instanceIndex, hash,
  time, texture, uv, normalWorld, dot, pow, mx_fractal_noise_float, fract, vertexColor,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bedY } from './sea.js';

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// Where the sand comes out of the water (bedY crosses 0 there).
export const shoreZ = (x) => 192 + 0.00045 * x * x;

// ---------- the reef heads (also used for collisions) ----------
// Spread over the ride zone right of the peak, some just under the surface.
export function makeReefList() {
  const list = [];
  seed = 31;
  for (let i = 0; i < 26; i++) {
    const x = 14 + rnd() * 150, z = 2 + rnd() * 55;
    const r = 0.9 + rnd() * 1.8;
    const top = -0.25 - rnd() * 1.3;       // metres below the still surface
    list.push({ x, z, r, top });
  }
  // A few boils that nearly break the surface, so they read from far away.
  list.push({ x: 48, z: 14, r: 1.6, top: -0.15 }, { x: 96, z: 26, r: 2.0, top: -0.12 }, { x: 140, z: 34, r: 1.4, top: -0.18 });
  return list;
}

// A shared tint for things under the water: blue-green with distance from
// the eye, darker with depth, rippling light (caustics) from above.
export const underTint = Fn(([col, under]) => {
  const d = length(positionWorld.sub(cameraPosition));
  const depth = max(positionWorld.y.negate(), 0);
  const c = positionWorld.xz.mul(0.9);
  const ca = sin(c.x.add(time.mul(1.3)).add(sin(c.y.mul(1.7).add(time)))).mul(sin(c.y.add(time.mul(0.9)).add(sin(c.x.mul(1.3).sub(time.mul(0.7))))));
  const caustic = pow(abs(ca), 3).mul(1.4).mul(exp(depth.mul(-0.25)));
  const lit = col.mul(exp(vec3(0.35, 0.08, 0.05).mul(depth).negate())).add(vec3(0.6, 0.9, 1).mul(caustic).mul(0.35));
  const fog = mix(float(0), float(1).sub(exp(d.mul(-0.09))), under);
  return mix(lit, vec3(0.03, 0.32, 0.42), fog);
});

export function createWorld({ uUnder }) {
  const group = new THREE.Group();
  const under = uUnder;

  // ---------- sea floor ----------
  {
    // A grid from far out to the waterline, whose far edge follows the bay.
    const NX = 130, NZ = 110, X0 = -260, X1 = 460, Z0 = -150;
    const verts = [], ids = [];
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
      const x = X0 + (X1 - X0) * (i / NX), z1 = shoreZ(x) - 2;
      const t = j / NZ;
      verts.push(x, 0, Z0 + (z1 - Z0) * t);
    }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const a0 = j * (NX + 1) + i; ids.push(a0, a0 + NX + 1, a0 + 1, a0 + 1, a0 + NX + 1, a0 + NX + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setIndex(ids);
    const p = g.attributes.position, col = [];
    const sand = new THREE.Color(0.93, 0.86, 0.7), reef = new THREE.Color(0.55, 0.48, 0.42), grass = new THREE.Color(0.32, 0.45, 0.25), cc = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const y = bedY(x, z);
      p.setY(i, y);
      const n = Math.sin(x * 0.21) * Math.sin(z * 0.17) * 0.5 + 0.5;
      cc.copy(sand);
      if (z > -40 && z < 45) cc.lerp(reef, 0.45 + 0.3 * n);            // reef shelf: rubble and rock
      if (z > 60 && z < 150 && n > 0.6) cc.lerp(grass, (n - 0.6) * 1.8); // sea grass patches in the lagoon
      col.push(cc.r, cc.g, cc.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.MeshBasicNodeMaterial();
    m.colorNode = Fn(() => {
      const ripple = sin(positionWorld.x.mul(2.1).add(sin(positionWorld.z.mul(0.7)))).mul(0.04).add(0.96);
      const sunlit = dot(normalWorld, vec3(0.35, 0.62, -0.7)).max(0).mul(0.5).add(0.6);
      return underTint(vertexColor().rgb.mul(ripple).mul(sunlit), under);
    })();
    const bed = new THREE.Mesh(g, m);
    group.add(bed);
  }

  // ---------- coral heads ----------
  const reefs = makeReefList();
  {
    const geo = new THREE.IcosahedronGeometry(1, 3);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const k = 1 + 0.25 * Math.sin(v.x * 5 + v.y * 3) * Math.sin(v.z * 4 - v.y * 2) + 0.12 * Math.sin(v.x * 13 + v.z * 11);
      v.multiplyScalar(k); v.y *= 0.62;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    const coral = [new THREE.Color(0xc96f5a), new THREE.Color(0x8f7a5c), new THREE.Color(0xd99a6c), new THREE.Color(0x7c6a8f), new THREE.Color(0xb0566e)];
    const mesh = new THREE.InstancedMesh(geo, mat, reefs.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pp = new THREE.Vector3();
    reefs.forEach((r, i) => {
      const floor = bedY(r.x, r.z), hgt = r.top - floor;
      q.setFromEuler(new THREE.Euler(0, rnd() * 6.28, 0));
      mesh.setMatrixAt(i, m4.compose(pp.set(r.x, floor + hgt * 0.5, r.z), q, s.set(r.r, hgt / 1.24 + 0.2, r.r)));
    });
    mat.colorNode = Fn(() => {
      const bumps = mx_fractal_noise_float(positionWorld.mul(3.0), 3, 2, 0.5, 1).mul(0.25).add(0.85);
      const h = hash(instanceIndex.add(5));
      const c = mix(mix(vec3(0.79, 0.44, 0.35), vec3(0.56, 0.48, 0.36), smoothstep(0.2, 0.4, h)), mix(vec3(0.85, 0.6, 0.42), vec3(0.69, 0.34, 0.43), smoothstep(0.7, 0.9, h)), smoothstep(0.4, 0.7, h));
      return underTint(c.mul(bumps), under);
    })();
    group.add(mesh);
  }

  // ---------- sea grass and fans ----------
  {
    const COUNT = 900;
    const blade = new THREE.PlaneGeometry(0.06, 0.7, 1, 4);
    blade.translate(0, 0.35, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(blade, mat, COUNT);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pp = new THREE.Vector3();
    seed = 77;
    for (let i = 0; i < COUNT; i++) {
      const x = -20 + rnd() * 200, z = -6 + rnd() * 70;
      q.setFromEuler(new THREE.Euler(0, rnd() * 6.28, 0));
      mesh.setMatrixAt(i, m4.compose(pp.set(x, bedY(x, z), z), q, s.set(1, 0.6 + rnd() * 1.4, 1)));
    }
    mat.positionNode = Fn(() => {
      const h = positionLocal.y.div(0.7);
      const ph = hash(instanceIndex).mul(6.28);
      const sway = sin(time.mul(1.4).add(ph)).mul(h).mul(h).mul(0.18);
      return positionLocal.add(vec3(sway, 0, sway.mul(0.5)));
    })();
    mat.colorNode = Fn(() => underTint(mix(vec3(0.12, 0.3, 0.1), vec3(0.45, 0.7, 0.25), uv().y), under))();
    group.add(mesh);
  }

  // ---------- fish ----------
  // Schools that circle near the reef, each fish wiggling its tail.
  const fish = (() => {
    const COUNT = 260;
    const body = new THREE.SphereGeometry(0.1, 7, 4);
    body.scale(0.45, 0.8, 1.4);
    const tail = new THREE.ConeGeometry(0.07, 0.12, 4); tail.rotateX(Math.PI / 2); tail.translate(0, 0, 0.17);
    const geo = mergeGeos([body, tail]);
    const mat = new THREE.MeshBasicNodeMaterial();
    const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
    const center = uniform(new THREE.Vector3(20, -1.6, 8));
    mat.positionNode = Fn(() => {
      const i = float(instanceIndex);
      const school = i.mod(5);
      const ph = hash(instanceIndex).mul(6.28);
      const t = time.mul(0.25).add(ph.mul(0.05)).add(school.mul(1.3));
      // Wiggle the tail end.
      const wig = sin(time.mul(9).add(ph)).mul(positionLocal.z.max(0)).mul(0.35);
      const local = positionLocal.add(vec3(wig, 0, 0));
      // Each school circles its own spot; each fish keeps its offset in it.
      const off = vec3(hash(instanceIndex.add(11)).sub(0.5), hash(instanceIndex.add(23)).sub(0.5).mul(0.5), hash(instanceIndex.add(37)).sub(0.5)).mul(2.2);
      const R = float(3).add(school.mul(0.8));
      const a = t.mul(float(1).add(school.mul(0.12)));
      const c = center.add(vec3(school.mul(9).sub(18), school.mul(-0.3), school.mul(4).sub(6)));
      const pos = c.add(vec3(cos(a).mul(R), sin(a.mul(2)).mul(0.3), sin(a).mul(R))).add(off);
      // Face along the circle.
      const fx = sin(a).negate(), fz = cos(a);
      const rx = fz, rz = fx.negate();
      return pos.add(vec3(rx.mul(local.x).add(fx.mul(local.z).negate()), local.y, rz.mul(local.x).add(fz.mul(local.z).negate())));
    })();
    mat.colorNode = Fn(() => {
      const kind = float(instanceIndex).mod(5);
      const c0 = mix(vec3(1, 0.82, 0.2), vec3(0.3, 0.75, 1), smoothstep(0.5, 1.5, kind));
      const c1 = mix(c0, vec3(1, 0.45, 0.65), smoothstep(2.5, 3.5, kind));
      const stripe = smoothstep(0.4, 0.5, fract(positionLocal.z.mul(8))).mul(0.25);
      return underTint(c1.mul(float(1).sub(stripe)).mul(positionLocal.y.mul(3).add(0.85)), under);
    })();
    mesh.frustumCulled = false;
    for (let i = 0; i < COUNT; i++) mesh.setMatrixAt(i, new THREE.Matrix4());
    group.add(mesh);
    return { mesh, center };
  })();

  // ---------- the island ----------
  {
    const NX = 140, NZ = 56, X0 = -900, X1 = 900;
    const pos = [], col = [], idx = [];
    const sand = new THREE.Color(0.97, 0.92, 0.8), wet = new THREE.Color(0.8, 0.72, 0.56), jungle = new THREE.Color(0.16, 0.42, 0.18), jungle2 = new THREE.Color(0.3, 0.55, 0.2), rock = new THREE.Color(0.5, 0.48, 0.44), c = new THREE.Color();
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
      const x = X0 + (X1 - X0) * (i / NX), s = shoreZ(x), back = Math.pow(j / NZ, 1.7) * 480, z = s - 2 + back;
      const from = z - s;
      let y = bedY(x, z) + Math.max(0, from - 12) * 0.05;
      const hills = Math.max(0, from - 30);
      y += (40 + 40 * (Math.sin(x * 0.006) * 0.5 + 0.5)) * (1 - Math.exp(-hills / 80)) * (0.7 + 0.3 * Math.sin(x * 0.02 + z * 0.015));
      pos.push(x, y, z);
      if (y < 0.3) c.copy(wet).lerp(sand, Math.max(0, (y + 1) / 1.3)); else if (y < 2.6) c.copy(sand);
      else c.copy(jungle).lerp(jungle2, 0.5 + 0.5 * Math.sin(x * 0.05) * Math.sin(z * 0.04)).lerp(rock, Math.max(0, Math.sin(x * 0.03 + z * 0.02) - 0.7) * 2);
      col.push(c.r, c.g, c.b);
    }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i; idx.push(a, a + NX + 1, a + 1, a + 1, a + NX + 1, a + NX + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    group.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));
  }

  // ---------- palms ----------
  group.add(...makePalms(96));

  // ---------- dolphins ----------
  const dolphins = makeDolphins(4);
  group.add(dolphins.group);

  return {
    group, reefs, fish, dolphins,
    update(dt, t, near) { dolphins.update(dt, t, near); },
  };
}

function mergeGeos(list) {
  const pos = [], nor = [], idx = [];
  let base = 0;
  for (const g0 of list) {
    const g = g0.index ? g0 : g0;
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base); else for (let i = 0; i < p.count; i++) idx.push(i + base);
    base += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

function frondTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 1024;
  const g = c.getContext('2d');
  for (let y = 10; y < 1000; y += 11) {
    const len = 118 * Math.pow(Math.sin((y / 1024) * Math.PI), 0.65) + 8;
    const shade = 0.75 + 0.25 * Math.sin(y * 0.3);
    g.fillStyle = `rgb(${Math.round(60 * shade)},${Math.round(130 * shade)},${Math.round(44 * shade)})`;
    for (const sd of [-1, 1]) {
      g.beginPath(); g.moveTo(128, y); g.quadraticCurveTo(128 + sd * len * 0.6, y + 6, 128 + sd * len, y + 60);
      g.quadraticCurveTo(128 + sd * len * 0.45, y + 26, 128, y + 14); g.fill();
    }
  }
  g.strokeStyle = '#6b7a35'; g.lineWidth = 8; g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 1024); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function makePalms(count) {
  // A curved, ringed trunk (one geometry, bent by instance scale and lean).
  const segs = 10, path = [];
  for (let i = 0; i <= segs; i++) { const t = i / segs; path.push(new THREE.Vector3(Math.pow(t, 1.8) * 1.6, t * 10, 0)); }
  const curve = new THREE.CatmullRomCurve3(path);
  const trunkGeo = new THREE.TubeGeometry(curve, 12, 0.2, 6, false);
  const tp = trunkGeo.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i), k = (1 - y / 14) * (1 + 0.08 * Math.max(0, Math.sin(y * 9)));
    const cx = Math.pow(Math.max(0, y) / 10, 1.8) * 1.6;
    tp.setX(i, cx + (tp.getX(i) - cx) * k); tp.setZ(i, tp.getZ(i) * k);
  }
  trunkGeo.computeVertexNormals();
  const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x8a7258, roughness: 0.95 }), count);
  const fg = new THREE.PlaneGeometry(2.2, 5.6, 1, 6);
  fg.translate(0, 2.8, 0); fg.rotateX(-Math.PI / 2);
  const fp = fg.attributes.position;
  for (let i = 0; i < fp.count; i++) { const z = -fp.getZ(i); fp.setY(i, 0.5 * z - 0.13 * z * z); fp.setX(i, fp.getX(i) * (1 - 0.1 * z / 5.6)); }
  fg.computeVertexNormals();
  const FR = 11;
  const fronds = new THREE.InstancedMesh(fg, new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }), count * FR);
  const nutGeo = new THREE.IcosahedronGeometry(0.13, 0);
  const nuts = new THREE.InstancedMesh(nutGeo, new THREE.MeshStandardMaterial({ color: 0x5a4a22, roughness: 0.7 }), count * 3);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let n = 0, k = 0;
  seed = 5;
  for (let i = 0; i < count; i++) {
    const x = -380 + 760 * (i / count) + (rnd() - 0.5) * 8;
    const z = shoreZ(x) + 6 + rnd() * 22;
    const y = 0.1 + (z - shoreZ(x)) * 0.05;
    const hs = 0.85 + rnd() * 0.5;
    const yaw = Math.PI * 0.5 + (rnd() - 0.5) * 1.6;      // most lean out toward the sea
    e.set(0, yaw, 0); q.setFromEuler(e);
    trunk.setMatrixAt(i, m.compose(p.set(x, y, z), q, s.set(hs, hs, hs)));
    const top = new THREE.Vector3(1.6 * hs, 10 * hs, 0).applyQuaternion(q).add(p);
    for (let f = 0; f < FR; f++) {
      e.set((rnd() - 0.5) * 0.5 - 0.1, (f / FR) * Math.PI * 2 + rnd() * 0.4, 0, 'YXZ'); q.setFromEuler(e);
      fronds.setMatrixAt(n++, m.compose(top, q, s.setScalar(0.9 + rnd() * 0.4)));
    }
    for (let c = 0; c < 3; c++) nuts.setMatrixAt(k++, m.compose(p.copy(top).add(new THREE.Vector3(Math.cos(c * 2.1) * 0.22, -0.25, Math.sin(c * 2.1) * 0.22)), q.identity(), s.setScalar(1)));
  }
  return [trunk, fronds, nuts];
}

// ---------- dolphins ----------
// Chubby cartoon dolphins in Crispy J colours: a smooth body, a big friendly
// beak, googly eyes, a smile, flippers, a dorsal fin and flukes. They leap
// in arcs out back of the lineup, sometimes with a spin, and chatter.
function paint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  const col = new THREE.Color(color);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
function place(geo, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1] }) {
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
  return geo;
}

// One dolphin, one geometry with vertex colours (a single draw call).
function makeDolphinGeometry(color, belly) {
  const parts = [];
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const r = 0.36 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.8) * (1 - 0.55 * Math.max(0, t - 0.55) / 0.45);
    pts.push(new THREE.Vector2(Math.max(0.015, r), -1.0 + t * 2.0));
  }
  // Body (nose toward -z), with a pale belly painted from the normals.
  const body = new THREE.LatheGeometry(pts, 28).toNonIndexed();
  body.rotateX(Math.PI / 2);
  body.computeVertexNormals();
  {
    const n = body.attributes.normal, c = new Float32Array(n.count * 3), top = new THREE.Color(color), low = new THREE.Color(belly), m = new THREE.Color();
    for (let i = 0; i < n.count; i++) { m.copy(top).lerp(low, THREE.MathUtils.smoothstep(-n.getY(i), 0.15, 0.55)); c.set([m.r, m.g, m.b], i * 3); }
    body.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  parts.push(body);
  // A big friendly beak.
  parts.push(place(paint(new THREE.CapsuleGeometry(0.1, 0.26, 6, 14), color), { p: [0, -0.06, -1.1], r: [Math.PI / 2, 0, 0] }));
  for (const sx of [-1, 1]) {
    // Googly eyes: big whites, pupils looking a little cross-eyed, a shine.
    parts.push(place(paint(new THREE.SphereGeometry(0.11, 14, 10), 0xffffff), { p: [sx * 0.19, 0.15, -0.72] }));
    parts.push(place(paint(new THREE.SphereGeometry(0.055, 10, 8), 0x161018), { p: [sx * 0.235, 0.18, -0.8] }));
    parts.push(place(paint(new THREE.SphereGeometry(0.018, 6, 5), 0xffffff), { p: [sx * 0.25, 0.21, -0.84] }));
    // Flippers and rosy cheeks.
    parts.push(place(paint(new THREE.SphereGeometry(1, 12, 6), color), { p: [sx * 0.4, -0.2, -0.25], r: [0.3, 0, sx * -0.6], s: [0.32, 0.04, 0.14] }));
    parts.push(place(paint(new THREE.SphereGeometry(0.06, 8, 6), 0xff8fb8), { p: [sx * 0.24, -0.03, -0.92], s: [1, 0.6, 0.6] }));
  }
  // A big grin.
  parts.push(place(paint(new THREE.TorusGeometry(0.12, 0.014, 6, 16, Math.PI), 0x161018), { p: [0, -0.08, -0.97], r: [Math.PI / 2 + 0.3, 0, Math.PI] }));
  // Dorsal fin.
  const fin = new THREE.Shape(); fin.moveTo(0, 0); fin.quadraticCurveTo(0.05, 0.3, 0.3, 0.42); fin.quadraticCurveTo(0.2, 0.2, 0.45, 0); fin.lineTo(0, 0);
  const finGeo = new THREE.ExtrudeGeometry(fin, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 });
  finGeo.rotateY(Math.PI / 2); finGeo.translate(-0.025, 0.26, -0.05);
  parts.push(paint(finGeo, color));
  // Flukes, and a little Crispy J star on the side.
  parts.push(place(paint(new THREE.SphereGeometry(1, 14, 6), color), { p: [0, 0, 1.05], s: [0.44, 0.035, 0.17] }));
  for (const sx of [-1, 1]) parts.push(place(paint(new THREE.OctahedronGeometry(0.07, 0), 0xffd23f), { p: [sx * 0.3, 0.12, 0.05], s: [0.4, 1, 1] }));
  for (const g of parts) { if (!g.attributes.normal) g.computeVertexNormals(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(k)) g.deleteAttribute(k); }
  return mergeGeometries(parts);
}

function makeDolphins(count) {
  const group = new THREE.Group();
  const colors = [[0xff7fbf, 0xfff0f6], [0x5fc8ff, 0xeafaff], [0xffd23f, 0xfff8dc], [0xb48cff, 0xf3ecff]];
  const list = [];
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  for (let i = 0; i < count; i++) {
    const [c, b] = colors[i % colors.length];
    const d = new THREE.Mesh(makeDolphinGeometry(c, b), mat);
    d.scale.setScalar(0.9);
    d.frustumCulled = false;
    group.add(d);
    list.push({ obj: d, t0: 2 + i * 3.1, period: 9 + i * 1.7, x: -10 + i * 12, z: -40 - i * 6, spin: i % 2 });
  }
  const _v = new THREE.Vector3();
  return {
    group, list,
    // near: where to play (the lineup); they leap one after another.
    visitor: null,   // { x, y, z, t0 }: one dolphin comes to say hi underwater
    update(dt, t, near) {
      const vis = this.visitor;
      for (const d of list) {
        if (vis && d === list[0]) {
          // A slow lap round you, rolling over to look, then off with a flick.
          const k = t - vis.t0, a = k * 0.9 - 2.2;
          d.obj.visible = true;
          d.obj.position.set(vis.x + Math.cos(a) * 2.6, vis.y - 0.3 + Math.sin(k * 1.7) * 0.25, vis.z + Math.sin(a) * 2.6);
          d.obj.rotation.set(Math.sin(k * 3) * 0.12, Math.PI - a, Math.sin(k * 0.8) * 0.9, 'YXZ');
          continue;
        }
        const ph = ((t - d.t0) % d.period + d.period) % d.period;
        const jump = 1.6;                 // seconds in the air
        const swimY = -1.2;
        const cx = near.x + d.x + Math.sin(t * 0.05 + d.t0) * 20, cz = near.z + d.z;
        let x = cx + ph * 4, y = swimY, z = cz, pitch = 0, roll = 0;
        if (ph < jump) {
          const k = ph / jump;
          y = -0.6 + Math.sin(k * Math.PI) * 2.4;
          pitch = Math.cos(k * Math.PI) * 0.9;
          if (d.spin) roll = k * Math.PI * 2;
        }
        d.obj.visible = ph < jump + 1.5;
        d.obj.position.set(x, y, z);
        d.obj.rotation.set(pitch, -Math.PI / 2, roll, 'YXZ');
        d.splash = ph < jump && ph + dt >= jump ? _v.set(x, 0, z) : (ph < dt ? _v.set(x, 0, z) : null);
      }
    },
  };
}

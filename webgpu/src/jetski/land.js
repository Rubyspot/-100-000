// The land of the first race, finer near the course and with real stone,
// sand and leaves on it: rock and beaches in cells that are drawn when in
// view, and the painted things (gates, bunting, balloons, ramps, pool
// floats). Baked by tools/world_bake.cjs: every vertex carries its sun and sky.
import {
  Fn, abs, attribute, cameraPosition, clamp, dot, exp, float, floor, fract, length, max, mix, normalize, normalWorld, positionWorld, pow, reflect, select, sin, smoothstep, texture, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { MeshoptDecoder } from './vendor/meshopt_decoder.mjs';
import { ASSETS, THREE, loadTexture } from './env.js';

export async function createLand({ env, sand, font }) {
  const [meta, bin, rock, rockN, sandN, canopy] = await Promise.all([
    fetch(ASSETS + 'land.json').then((r) => r.json()), fetch(ASSETS + 'land.bin').then((r) => r.arrayBuffer()), loadTexture('rock.webp'), loadTexture('rock-normal.webp', { srgb: false }), loadTexture('sand-normal.webp', { srgb: false }), loadTexture('canopy.webp'), MeshoptDecoder.ready,
  ]);
  const vC = varying(attribute('c4', 'vec4'), 'vLandC'), vN = varying(attribute('n4', 'vec4'), 'vLandN');       // root of the colour, sun; normal, sky
  const kind = varying(attribute('q4', 'vec4').w.mul(5), 'vLandK'), tint = vC.xyz.mul(vC.xyz), sun = vC.w, sky = vN.w;
  const glow = (y, ny, ao) => vec3(0.05, 0.06, 0.12).mul(exp(max(y, 0).div(-5))).mul(ny.mul(-0.5).add(0.8)).mul(ao);   // light off the water on what stands low

  const stone = new THREE.MeshBasicNodeMaterial({ fog: false });
  stone.colorNode = Fn(() => {
    const P = positionWorld, Nv = normalize(vN.xyz).toVar(), dist = length(cameraPosition.sub(P)), near = smoothstep(260, 70, dist), fine = smoothstep(46, 12, dist), isSand = smoothstep(1.2, 1.8, kind);
    const flat = smoothstep(0.58, 0.78, abs(Nv.y)), ax = select(abs(Nv.x).greaterThan(abs(Nv.z)), 1, 0), uvS = mix(P.xy, P.zy, ax), uvR = mix(uvS, P.xz, select(flat.greaterThan(0.5), 1, 0)).toVar(), steep = smoothstep(0.35, 0.8, Nv.y).oneMinus();
    const big = texture(rock, P.xz.mul(0.019).add(P.y.mul(0.023))).rgb.toVar(), a = texture(rock, uvR.div(5.3)).rgb.toVar(), a2 = texture(rock, uvR.yx.div(1.9)).g, a3 = texture(rock, uvR.div(17.3).add(0.37)).g, n3 = texture(rockN, uvR.div(17.3).add(0.37)).xyz, n1 = texture(rockN, uvR.div(5.3)).xyz.toVar(), n2 = texture(rockN, uvR.div(1.45)).xyz;
    // Limestone in beds, each a shade of its own, dark in the joints; rain has streaked it and rust stained it.
    const sy = P.y.mul(0.42).add(big.r.mul(3.2)).add(dot(P.xz, vec2(0.019, 0.013))), bed = fract(sy), joint = max(smoothstep(0.94, 1.0, bed), smoothstep(0.06, 0.0, bed)).mul(steep).mul(smoothstep(0.2, 0.42, big.g));
    const run = texture(rock, vec2(uvS.x.div(7), P.y.div(31))).g, streak = smoothstep(0.14, 0.40, run);
    const lime = tint.mul(a.div(vec3(0.306, 0.277, 0.239)).mul(0.85).add(0.10)).mul(a2.mul(0.9).add(0.76)).mul(smoothstep(0.08, 0.42, a3).mul(0.42).add(0.67)).toVar();
    lime.mulAssign(fract(sin(floor(sy).mul(12.9898)).mul(43758.5453)).sub(0.5).mul(0.16).mul(steep).add(1)); lime.mulAssign(joint.mul(-0.38).add(1)); lime.mulAssign(mix(float(1), streak.mul(0.22).add(0.83), steep.mul(0.8)));
    lime.assign(mix(lime, lime.mul(vec3(1.16, 0.88, 0.62)), smoothstep(0.30, 0.52, big.b.add(run.mul(0.35))).mul(0.55)));
    const cav = mix(float(1), smoothstep(0.35, 0.96, n1.z.mul(2).sub(1).mul(mix(float(1), n2.z.mul(2).sub(1), fine))), near); lime.mulAssign(cav.mul(0.52).add(0.50));
    // Green on every ledge and top, a wet band with a pale line at the water.
    const leaf = texture(canopy, P.xz.div(6.1)).rgb, leaf2 = texture(canopy, P.zx.div(23)).g, green = leaf.mul(leaf2.mul(2.6).add(0.5)).mul(vec3(1.0, 1.0, 0.8));
    const veg = smoothstep(0.42, 0.74, Nv.y.add(a.g.sub(0.27).mul(1.1))).mul(smoothstep(2.4, 5.0, P.y)), wetY = P.y.add(big.g.sub(0.27).mul(1.6)); lime.assign(mix(lime, green, veg));
    lime.assign(mix(lime, lime.mul(vec3(0.36, 0.37, 0.36)), smoothstep(1.0, 0.2, wetY))); lime.assign(mix(lime, vec3(0.80, 0.77, 0.66), exp(pow(wetY.sub(1.2).div(0.2), 2).negate()).mul(steep).mul(0.32)));
    // Beach: dry above, dark and smooth where the sea reaches.
    const sc = texture(sand, P.xz.div(2.9)).rgb, sn = texture(sandN, P.xz.div(2.9)).xyz, wet = smoothstep(0.75, 0.15, P.y.add(big.r.sub(0.3)));
    const beach = tint.mul(sc.div(vec3(0.72, 0.57, 0.36)).mul(0.62).add(0.32)).mul(mix(vec3(1), vec3(0.60, 0.57, 0.52), wet));
    const t = mix(n1.xy.mul(2).sub(1).mul(1.15).add(n3.xy.mul(2).sub(1).mul(1.1)).add(n2.xy.mul(2).sub(1).mul(fine.mul(0.65))).mul(near.mul(0.85).add(0.15)).mul(veg.mul(-0.7).add(1)), sn.xy.mul(2).sub(1).mul(near.mul(0.6)), isSand);
    const TX = mix(mix(vec3(1, 0, 0), vec3(0, 0, 1), ax), vec3(1, 0, 0), flat), TY = mix(vec3(0, 1, 0), vec3(0, 0, 1), flat), N = normalize(Nv.add(TX.mul(t.x)).add(TY.mul(t.y)).add(vec3(0, joint.mul(-0.35).mul(isSand.oneMinus()), 0)));
    return vec4(env.finish(mix(lime, beach, isSand).mul(env.lit(N, sky, sun, float(0)).mul(mix(clamp(t.y.mul(0.8).add(1), 0.55, 1.5), float(1), sun.mul(0.6))).add(glow(P.y, N.y, sky)))), 1);
  })();

  // Inflatables and paint: soft light, the sky in the gloss, seams where the colours meet, damp at the water.
  const paint = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
  paint.colorNode = Fn(() => {
    const P = positionWorld, V = normalize(cameraPosition.sub(P)), N0 = normalize(normalWorld), dent = texture(rockN, P.xz.add(P.y).div(3.7)).xy.sub(0.5).mul(0.10), N = normalize(select(dot(N0, V).lessThan(0), N0.negate(), N0).add(vec3(dent.x, 0, dent.y))), S = env.u.sunDir;
    const plain = smoothstep(2.2, 1.8, kind), light = env.u.sun.mul(max(dot(N, S).mul(0.75).add(0.25), 0)).mul(sun).add(env.u.sky.mul(N.y.mul(0.4).add(0.6)).mul(sky)).add(env.u.bounce.mul(N.y.mul(-0.5).add(0.5)).mul(sun.mul(0.65).add(0.35))).mul(0.62).add(0.2);
    const wet = smoothstep(0.45, 0.05, P.y), F = pow(max(dot(N, V), 0).oneMinus(), 5).mul(0.96).add(0.04), glint = pow(max(dot(N, normalize(S.add(V))), 0), 110).mul(2.2);
    const col = tint.mul(light).mul(wet.mul(-0.3).add(1)).add(env.skyAt(reflect(V.negate(), N), float(3.5)).mul(F).mul(0.6).add(env.u.sun.mul(glint).mul(sun).mul(0.6)).mul(plain));
    return vec4(env.finish(col), 1);
  })();

  const group = new THREE.Group(), bytes = new Uint8Array(bin), cells = [], shapes = {}, box0 = new THREE.Box3();
  for (const c of meta) {
    const l = c.lods[0], raw = new Uint8Array(l.v * 16), ib = new Uint8Array(l.i * 2), src = new Uint16Array(raw.buffer); MeshoptDecoder.decodeVertexBuffer(raw, l.v, 16, bytes.subarray(l.vo, l.vo + l.vb)); MeshoptDecoder.decodeIndexBuffer(ib, l.i, 2, bytes.subarray(l.io, l.io + l.ib));
    const g = new THREE.BufferGeometry(), n = new Int8Array(l.v * 4), col = new Uint8Array(l.v * 4), lattice = c.name === 'stone', p = lattice ? new Uint16Array(l.v * 4) : new Float32Array(l.v * 4), nf = lattice ? null : new Float32Array(l.v * 3);
    for (let i = 0; i < l.v; i++) for (let k = 0; k < 4; k++) { const q = src[i * 8 + k]; p[i * 4 + k] = lattice ? q : k < 3 ? c.min[k] + q / 65535 * c.size[k] : q / 65535; n[i * 4 + k] = raw[i * 16 + 8 + k]; col[i * 4 + k] = raw[i * 16 + 12 + k]; if (nf && k < 3) nf[i * 3 + k] = n[i * 4 + k] / 127; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 4, lattice)); g.setAttribute('q4', g.attributes.position); g.setAttribute('n4', new THREE.BufferAttribute(n, 4, true)); g.setAttribute('c4', new THREE.BufferAttribute(col, 4, true)); if (nf) g.setAttribute('normal', new THREE.BufferAttribute(nf, 3)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(ib.buffer), 1));
    if (lattice) g.boundingBox = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(...c.max.map((v, k) => (v - c.min[k]) / c.size[k]))); else g.boundingBox = new THREE.Box3(new THREE.Vector3(...c.min), new THREE.Vector3(...c.max)); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    let far = null; if (l.far) { const e = new Uint8Array(l.far[0] * 2); MeshoptDecoder.decodeIndexBuffer(e, l.far[0], 2, bytes.subarray(l.far[1], l.far[1] + l.far[2])); far = new THREE.BufferGeometry(); for (const k in g.attributes) far.setAttribute(k, g.attributes[k]); far.setIndex(new THREE.BufferAttribute(new Uint16Array(e.buffer), 1)); far.boundingBox = g.boundingBox; far.boundingSphere = g.boundingSphere; }
    if (c.name !== 'stone' && c.name !== 'paint') { shapes[c.name] = { near: g, far: far || g }; continue; }
    const m = new THREE.Mesh(g, lattice ? stone : paint); if (lattice) { m.position.set(...c.min); m.scale.set(...c.size); } m.updateMatrix(); m.updateMatrixWorld(); m.matrixAutoUpdate = false; group.add(m);
    cells.push({ m, near: g, far, more: lattice ? 0 : 60, box: new THREE.Box3(new THREE.Vector3(...c.min), new THREE.Vector3(...c.max)) });
  }
  return { group, stone, paint, shapes, cells, rock, canopy, update(eye) { for (const c of cells) { const d = c.box.distanceToPoint(eye); c.m.renderOrder = d / 2000 - 2; /* near first: what it hides is not shaded */ if (c.far) c.m.geometry = d > (c.m.geometry === c.far ? 66 : 74) + c.more ? c.far : c.near; } } };
}

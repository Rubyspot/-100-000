// The land: limestone, jungle crowns and beaches in one closed surface, cut
// into chunks with two levels of detail (tools/world_gen.py and bake.py).
// Every vertex carries its light: sky, sun, lanterns.
import {
  Fn, abs, attribute, clamp, dot, float, max, mix, normalize, pow, positionWorld, select, smoothstep, texture, vec2, vec3, vec4, varying,
} from 'three/tsl';
import { MeshoptDecoder } from './vendor/meshopt_decoder.mjs';
import { ASSETS, THREE, loadTexture } from './env.js';

export async function createLand({ env, rect }) {
  const [meta, bin, rock, rockN, sand, sandN, canopy] = await Promise.all([
    fetch(ASSETS + 'land.json').then((r) => r.json()), fetch(ASSETS + 'land.bin').then((r) => r.arrayBuffer()),
    loadTexture('rock.webp'), loadTexture('rock-normal.webp', { srgb: false }), loadTexture('sand.webp'), loadTexture('sand-normal.webp', { srgb: false }), loadTexture('canopy.webp'), MeshoptDecoder.ready,
  ]);
  const size = [rect[2] - rect[0], 80, rect[3] - rect[1]], bytes = new Uint8Array(bin);
  const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
  const q = attribute('q', 'vec4'), n4 = attribute('n4', 'vec4'), c4 = attribute('c4', 'vec4');
  mat.positionNode = q.xyz.mul(vec3(...size)).add(vec3(rect[0], -2.4, rect[1]));
  const vN = varying(n4.xyz, 'vLandN'), vVeg = varying(n4.w, 'vVeg'), vC = varying(c4, 'vLandC');
  mat.colorNode = Fn(() => {
    const P = positionWorld, N0 = normalize(vN).toVar();
    const flat = smoothstep(0.62, 0.80, abs(N0.y));
    const wx = smoothstep(0.35, 0.65, N0.x.mul(N0.x).div(N0.x.mul(N0.x).add(N0.z.mul(N0.z)).add(1e-4)));
    // Two views of the stone: from the side along the wall's own axis, and from above for roofs and tops.
    const uvS = mix(P.xy, P.zy, select(wx.greaterThan(0.5), 1, 0)).toVar(), uvT = P.xz;
    const uv2 = mix(uvS, uvT, select(flat.greaterThan(0.5), 1, 0)).toVar();
    const a = texture(rock, uv2.div(6.3)).rgb, big = texture(rock, uv2.yx.div(31)).r;
    const nm = texture(rockN, uv2.div(6.3)).toVar(), nf = texture(rockN, uv2.div(1.7)).toVar();
    // Limestone: grey-cream, rust where water ran, dark in the wet notch.
    const streak = smoothstep(0.42, 0.62, texture(rock, vec2(uvS.x.div(11), uvS.y.div(90))).g);
    const stone = a.mul(mix(vec3(1.28, 1.20, 1.04), vec3(0.98, 0.80, 0.60), streak.mul(0.6))).mul(big.mul(1.1).add(0.52)).toVar();
    const wet = smoothstep(1.6, 0.25, P.y.add(big.sub(0.5).mul(1.6)));
    stone.assign(mix(stone, stone.mul(vec3(0.36, 0.37, 0.28)), wet));
    const moss = smoothstep(0.25, 0.7, N0.y.add(big.sub(0.5))).mul(smoothstep(2.5, 6, P.y));
    stone.assign(mix(stone, vec3(0.075, 0.115, 0.03).mul(a.g.mul(2)), moss.mul(0.85)));
    // Leaves on the crowns, sand on the beaches.
    const leaf = texture(canopy, uv2.div(7.5)).rgb, leaf2 = texture(canopy, uv2.yx.div(27)).g;
    const green = leaf.mul(leaf2.mul(2.6).add(0.55)).mul(vec3(1.02, 0.96, 0.78));
    const s = texture(sand, P.xz.div(3.1)).rgb, sn = texture(sandN, P.xz.div(3.1));
    const damp = smoothstep(0.75, 0.12, P.y);
    const beach = s.mul(mix(vec3(0.98), vec3(0.50, 0.46, 0.42), damp));
    const veg = smoothstep(0.35, 0.65, vVeg.add(leaf2.sub(0.35).mul(0.6))), sd = smoothstep(0.35, 0.65, vC.w);
    const alb = mix(mix(stone, green, veg), beach, sd);
    const t = nm.xy.mul(2).sub(1).mul(0.95).add(nf.xy.mul(2).sub(1).mul(0.55)).mul(veg.oneMinus()).add(leaf.rg.sub(0.12).mul(veg).mul(1.4)).toVar();
    t.assign(mix(t, sn.xy.mul(2).sub(1).mul(0.8), sd));
    const T = mix(mix(vec3(1, 0, 0), vec3(0, 0, 1), select(wx.greaterThan(0.5), 1, 0)), vec3(1, 0, 0), flat), B = mix(vec3(0, 1, 0), vec3(0, 0, 1), flat);
    const N = normalize(N0.add(T.mul(t.x)).add(B.mul(t.y)));
    const cav = mix(mix(nm.z.mul(0.65).add(0.35), leaf.g.mul(2.6).add(0.45), veg), float(1), sd);
    const lamp = vC.z.mul(vC.z).mul(4);
    const L = env.lit(N, vC.x.mul(cav), vC.y, lamp);
    // Sun through leaves.
    const through = env.u.sun.mul(vC.y).mul(pow(max(dot(N, env.u.lightDir).negate().add(0.3), 0), 1.5)).mul(veg).mul(0.18);
    return vec4(env.finish(alb.mul(L.add(through))), 1);
  })();
  const group = new THREE.Group(), chunks = [];
  for (const c of meta) {
    const box = new THREE.Box3(new THREE.Vector3(...c.min), new THREE.Vector3(...c.max)), meshes = c.lods.map((l) => {
      const raw = new Uint8Array(l.v * 16), ib = new Uint8Array(l.i * 2);
      MeshoptDecoder.decodeVertexBuffer(raw, l.v, 16, bytes.subarray(l.vo, l.vo + l.vb));
      MeshoptDecoder.decodeIndexBuffer(ib, l.i, 2, bytes.subarray(l.io, l.io + l.ib));
      const p = new Uint16Array(l.v * 4), n = new Int8Array(l.v * 4), col = new Uint8Array(l.v * 4), src = new Uint16Array(raw.buffer);
      for (let i = 0; i < l.v; i++) {
        for (let k = 0; k < 4; k++) { p[i * 4 + k] = src[i * 8 + k]; n[i * 4 + k] = raw[i * 16 + 8 + k]; col[i * 4 + k] = raw[i * 16 + 12 + k]; }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('q', new THREE.BufferAttribute(p, 4, true)); g.setAttribute('n4', new THREE.BufferAttribute(n, 4, true)); g.setAttribute('c4', new THREE.BufferAttribute(col, 4, true));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(ib.buffer), 1));
      g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; group.add(m); return m;
    });
    chunks.push({ box, meshes });
  }
  const p = new THREE.Vector3();
  return {
    group, material: mat, chunks, canopy,
    update(eye, near = 72) { for (const c of chunks) { const d = c.box.distanceToPoint(p.copy(eye)); c.meshes[0].visible = d < near; c.meshes[1].visible = d >= near; c.meshes[0].renderOrder = c.meshes[1].renderOrder = d / 2000 - 2; /* near first: what it hides is not shaded */ } },
  };
}

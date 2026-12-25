// What people put in the lagoon: ramps, beach huts, a bar, piers, parasols,
// buoys and the inflatable gates. One instanced draw per kind, holding only
// the ones near enough and in view.
import { Fn, attribute, cameraPosition, clamp, cos, dot, float, max, mix, normalize, normalWorld, positionGeometry, positionWorld, pow, reflect, select, sin, smoothstep, step, texture, uv, varying, vec2, vec3, vec4, normalLocal } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ASSETS, THREE, loadTexture } from './env.js';

const KIND = { wood: 0, thatch: 1, plain: 2 }, GATE_H = 7.2;
const COLORS = [0xffcf2e, 0xff3f9c].map((h) => new THREE.Color(h));

// Instances of one thing, refilled every frame.
class Batch {
  constructor(geo, mat, cap, far) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap); this.mesh.frustumCulled = false; this.cap = cap; this.far = far; this.n = 0;
    this.lt = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage); this.tn = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('lt', this.lt); geo.setAttribute('tn', this.tn); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.count = 0;
  }
  push(m, l, c, w = 0) { if (this.n >= this.cap) return; const o = this.n * 4; this.mesh.setMatrixAt(this.n++, m); this.lt.array.set([l.x, l.y, l.z, 0], o); if (c) { this.tn.array[o] = c.r; this.tn.array[o + 1] = c.g; this.tn.array[o + 2] = c.b; } this.tn.array[o + 3] = w; }
  end() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; if (this.n) this.mesh.instanceMatrix.needsUpdate = this.lt.needsUpdate = this.tn.needsUpdate = true; this.n = 0; }
}

function banner(font) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
  const row = (y, bg, fg, edge, text) => { g.fillStyle = bg; g.fillRect(0, y, 1024, 256); g.fillStyle = edge; g.fillRect(0, y, 1024, 18); g.fillRect(0, y + 238, 1024, 18); g.font = `700 178px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 26; g.strokeStyle = '#2a1030'; g.strokeText(text, 512, y + 136, 960); g.fillStyle = fg; g.fillText(text, 512, y + 136, 960); };
  row(0, '#ff3f9c', '#ffd23f', '#ffd23f', 'CRISPY J'); row(256, '#ffd23f', '#fff6e0', '#ff3f9c', '$100,000');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false; t.needsUpdate = true; return t;
}

export async function createProps({ env, course, data, font }) {
  const [glb, planks, thatch] = await Promise.all([new GLTFLoader().loadAsync(ASSETS + 'props.glb'), loadTexture('planks.webp'), loadTexture('thatch.webp')]);
  const lt = varying(attribute('lt', 'vec4'), 'vPropL'), tn = varying(attribute('tn', 'vec4'), 'vPropT');
  const mat = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
  mat.colorNode = Fn(() => {
    const c = attribute('color', 'vec4'), k = varying(attribute('kind', 'float'), 'vPropK'), V = normalize(cameraPosition.sub(positionWorld)), N0 = normalize(normalWorld), N = select(dot(N0, V).lessThan(0), N0.negate(), N0).toVar();
    const w = texture(planks, uv()).rgb, h = texture(thatch, uv()).rgb, buoy = select(k.greaterThan(2.5), 1, 0);
    const base = select(k.lessThan(0.5), w.mul(c.rgb).mul(1.5), select(k.lessThan(1.5), h.mul(c.rgb).mul(1.25), c.rgb)), paint = mix(vec3(c.g).mul(0.9).add(0.03), tn.rgb, c.r);
    const alb = mix(base, paint, buoy).toVar(), wet = smoothstep(0.5, 0.05, positionWorld.y); alb.mulAssign(wet.mul(-0.45).add(1));
    const ao = c.a.mul(0.9).add(0.1), L = env.lit(N, ao.mul(lt.x), lt.y.mul(smoothstep(0.12, 0.6, c.a)), lt.z), F = pow(max(dot(N, V), 0).oneMinus(), 5).mul(max(wet, buoy).mul(0.5).add(0.05));
    return vec4(env.finish(mix(alb.mul(L), env.skyAt(reflect(V.negate(), N), float(3)).mul(lt.x), F)), 1);
  })();
  const parts = {}; glb.scene.updateMatrixWorld(true);
  for (const o of glb.scene.children) {
    const geos = []; o.traverse((m) => { if (!m.isMesh) return; const g = m.geometry.clone(), n = g.attributes.position.count, kind = o.name === 'buoy' ? 3 : KIND[m.material.name] ?? 2; for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(a)) g.deleteAttribute(a); const src = m.geometry.attributes.color_1 || g.attributes.color, col = new Float32Array(n * 4); for (let i = 0; i < n; i++) { col[i * 4] = src.getX(i); col[i * 4 + 1] = src.getY(i); col[i * 4 + 2] = src.getZ(i); col[i * 4 + 3] = src.getW(i); } g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1)); geos.push(g); });
    if (geos.length) parts[o.name] = mergeGeometries(geos);
  }
  const group = new THREE.Group(), batches = {};
  for (const [name, cap, far] of [['ramp', 3, 210], ['hut', 4, 190], ['bar', 2, 230], ['pier', 2, 210], ['parasol', 8, 130], ['buoy', 14, 240]]) { batches[name] = new Batch(parts[name], mat, cap, far); group.add(batches[name].mesh); }

  // Gates: an inflatable arch, stretched to the width of the channel, with a sign under it.
  const tube = (() => { const U = 40, S = 14, p = [], q = [], id = []; for (let i = 0; i <= U; i++) { const a = Math.PI * i / U; for (let s = 0; s <= S; s++) { const b = Math.PI * 2 * s / S; p.push(Math.cos(a), Math.sin(a), i / U); q.push(Math.cos(b), Math.sin(b), 0); } } for (let i = 0; i < U; i++) for (let s = 0; s < S; s++) { const o = i * (S + 1) + s; id.push(o, o + 1, o + S + 1, o + 1, o + S + 2, o + S + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('ring', new THREE.Float32BufferAttribute(q, 3)); g.setIndex(id); return g; })();
  const place = (p, half) => vec3(p.x.mul(half), p.y.mul(GATE_H).sub(0.4), 0);
  const gm = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), half = attribute('tn', 'vec4').w, out = Fn(() => { const p = positionGeometry, n = normalize(vec2(p.x.mul(GATE_H), p.y.mul(half))), r = attribute('ring', 'vec3'); return vec3(n.x.mul(r.x), n.y.mul(r.x), r.y); })();
  const turn = (v) => { const y = attribute('lt', 'vec4').w, c = cos(y), s = sin(y); return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))); };
  // (The instance matrix places it; its turn is done here so that the light knows it.)
  gm.positionNode = Fn(() => { const seg = sin(positionGeometry.z.mul(Math.PI * 26)).abs().pow(0.3).mul(0.10); return positionWorldOf(turn(place(positionGeometry, half).add(out.mul(float(0.92).add(seg))))); })();
  const at = attribute('tn', 'vec4').xyz; function positionWorldOf(v) { return v.add(at); }
  const gN = varying(turn(out), 'vGateN'), gU = varying(positionGeometry.z, 'vGateU');
  gm.colorNode = Fn(() => {
    const V = normalize(cameraPosition.sub(positionWorld)), N = normalize(gN).toVar(), stripe = step(0.5, gU.mul(13).fract()), seam = sin(gU.mul(Math.PI * 26)).abs();
    const alb = mix(vec3(1.0, 0.60, 0.025), vec3(1.0, 0.055, 0.32), stripe), L = env.lit(N, lt.x.mul(smoothstep(0, 0.25, seam).mul(0.35).add(0.65)), lt.y, lt.z);
    const thr = env.u.sun.mul(lt.y).mul(max(dot(N, env.u.lightDir).negate(), 0)).mul(0.22), F = pow(max(dot(N, V), 0).oneMinus(), 5).mul(0.6).add(0.04);
    return vec4(env.finish(mix(alb.mul(L.add(thr)), env.skyAt(reflect(V.negate(), N), float(2.5)).mul(lt.x), F)), 1);
  })();
  const bn = banner(font), flag = new THREE.PlaneGeometry(1, 1, 12, 3), bm = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), spare = varying(attribute('lt', 'vec4').w, 'vFlagT');
  bm.positionNode = Fn(() => { const p = positionGeometry, wob = sin(env.u.time.mul(2.1).add(p.x.mul(7)).add(at.x)).mul(0.10).mul(float(0.5).sub(p.y)); return turn(vec3(p.x.mul(half).mul(1.16), p.y.mul(1.9).add(GATE_H - 2.75), wob.add(0.02))).add(at); })();
  const startRow = varying(attribute('start', 'float'), 'vStart');
  bm.colorNode = Fn(() => {
    const V = normalize(cameraPosition.sub(positionWorld)), f = normalize(vec3(sin(spare), 0, cos(spare))), front = select(dot(f, V).greaterThan(0), 1, 0), u = uv(), x = mix(u.x.oneMinus(), u.x, front);
    const c = texture(bn, vec2(x, u.y.oneMinus().mul(0.5).add(startRow.mul(0.5)))).rgb, N = mix(f.negate(), f, front), L = env.lit(N, lt.x, lt.y, lt.z).add(env.u.sun.mul(lt.y).mul(max(dot(N, env.u.lightDir).negate(), 0)).mul(0.45));
    return vec4(env.finish(c.mul(L).add(c.mul(0.18))), 1);
  })();
  const gates = new Batch(tube, gm, 3, 330), flags = new Batch(flag, bm, 3, 330), start = new THREE.InstancedBufferAttribute(new Float32Array(3), 1); flag.setAttribute('start', start); group.add(gates.mesh, flags.mesh);

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), I = new THREE.Matrix4(), L = { x: 1, y: 1, z: 0 }, fix = (data.props || []).map(([kind, x, y, z, yaw, sun]) => ({ kind, x, y, z, l: { x: 0.95, y: sun, z: 0 }, m: new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z) }));
  return {
    group, batches, parts,
    // eye: the head; dir: where it looks (level).
    update(t, eye, dir, water) {
      const seen = (x, z, far, r) => { const dx = x - eye.x, dz = z - eye.z, d = Math.hypot(dx, dz); return d < far && (d < r + 14 || dx * dir.x + dz * dir.z > -0.15 * d); };
      for (const p of fix) { const b = batches[p.kind]; if (seen(p.x, p.z, b.far, 6)) b.push(p.m, p.l); }
      for (const r of course.ramps) if (seen(r.x, r.z, batches.ramp.far, 5)) { water.light(r.x, r.z, L); batches.ramp.push(M.makeRotationY(Math.atan2(-r.tx, -r.tz)).setPosition(r.x, 0, r.z), L); }
      for (const o of course.things) if (o.kind === 'buoy' && seen(o.x, o.z, batches.buoy.far, 2)) {
        const y = water.heightAt(o.x, o.z, t), e = 0.6, sx = (water.heightAt(o.x + e, o.z, t) - y) / e, sz = (water.heightAt(o.x, o.z + e, t) - y) / e, k = o.side ? 1.35 : 1; water.light(o.x, o.z, L);
        E.set(sz + o.vz * 0.16 + Math.sin(t * 1.4 + o.x) * 0.05, 0, -sx - o.vx * 0.16 + Math.cos(t * 1.2 + o.z) * 0.05); batches.buoy.push(M.compose(P.set(o.x, y - 0.12, o.z), Q.setFromEuler(E), one.setScalar(k)), L, COLORS[o.color % 2]);
      }
      one.setScalar(1);
      let n = 0; for (const g of course.gates) if (n < 3 && seen(g.x, g.z, gates.far, 14)) {
        water.light(g.x, g.z, L); start.array[n] = g.start ? 1 : 0;
        for (const b of [gates, flags]) { b.push(I, L, { r: g.x, g: 0, b: g.z }, g.half); b.lt.array[n * 4 + 3] = g.yaw; } n++;
      }
      start.needsUpdate = true; for (const b of Object.values(batches)) b.end(); gates.end(); flags.end();
    },
  };
}

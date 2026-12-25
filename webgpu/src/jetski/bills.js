// The gulls and the money. A flock flies ahead along the racing line and
// drops $100 bills that flutter down and hover over the water: ride through
// them. Each bill in a row is worth $250 more, up to $2,500 ("Crispy x10");
// a golden one over every ramp is $10,000. Bills taken in a row also fill
// the boost.
//
// The bill is Ilia's twisted sheet of paper with his scan of a real note:
// its front on one side, its back on the other, both the right way up. The
// flock is one draw: the wing beat is baked into a texture (tools/gull_bake.py).
import { Fn, attribute, cameraPosition, clamp, cos, cross, dot, float, floor, fract, int, ivec2, length, max, min, mix, normalize, normalWorld, positionGeometry, positionWorld, pow, reflect, sin, smoothstep, texture, textureLoad, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ASSETS, THREE, gunzip } from './env.js';

export const MAX_COMBO = 10, STEP_VALUE = 250, GOLD_VALUE = 10000;
const SPACING = 10, BILL_LEN = 773.66, PICK = 3.2, PICK_HELP = 1.6, SPIN = 1.5, MAXI = 34, LEAD = 62, FLOCK = 5, WILD = 9;

// The photo is an atlas: front of the note in the top half, back in the
// bottom half, both upside down. The mesh's own UVs run 0..1 over each face.
function billGeometry(mesh) {
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone(), p = g.attributes.position, uv0 = g.attributes.uv, n = p.count, uvs = new Float32Array(n * 2), face = [], out = new Float32Array(n * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), at = new Map();
  for (let t = 0; t < n; t += 3) {
    a.fromBufferAttribute(p, t); b.fromBufferAttribute(p, t + 1).sub(a); c.fromBufferAttribute(p, t + 2).sub(a); const f = b.clone().cross(c), front = f.z >= 0;
    for (let i = t; i < t + 3; i++) { face.push(f); uvs[i * 2] = uv0.getX(i); uvs[i * 2 + 1] = (front ? 0.5 : 0) + 0.5 * (1 - uv0.getY(i)); const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 20)).join() + front; (at.get(k) || at.set(k, []).get(k)).push(i); }
  }
  for (const l of at.values()) for (const i of l) { c.set(0, 0, 0); for (const j of l) if (face[i].dot(face[j]) > 0.5 * face[i].length() * face[j].length()) c.add(face[j]); c.normalize().toArray(out, i * 3); }
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); g.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return g;
}

export async function createBills({ env, course, water, width = 0.9, onPickup, onMiss, onDrop }) {
  const [bill, photo, gm, graw] = await Promise.all([new GLTFLoader().loadAsync(ASSETS + 'bill.glb'), new THREE.TextureLoader().loadAsync(ASSETS + 'bill-100.jpg'), fetch(ASSETS + 'gulls.json').then((r) => r.json()), gunzip('gulls.bin.gz')]);
  photo.colorSpace = THREE.SRGBColorSpace; photo.anisotropy = 8; let src; bill.scene.traverse((o) => { if (o.isMesh) src = o; });
  const { n, step: S, length: LEN } = course, wrapI = (i) => ((i % n) + n) % n, idxAt = (d) => wrapI(Math.round(d / S)), group = new THREE.Group();

  // Runs of bills along the racing line, and a golden one over each ramp.
  const bills = [], add = (d, gold, h) => { const i = idxAt(d), ramp = gold ? course.ramps.find((r) => Math.abs(r.d - d) < 20) : null, l = ramp ? ramp.lat : course.lat[i]; bills.push({ d, i, x: course.x[i] + course.rx(i) * l, z: course.z[i] + course.rz(i) * l, h, gold, yaw: Math.atan2(-course.tx[i], -course.tz[i]), state: 0, t: 0, ph: (d * 0.37) % 6.28, fx: 0, fy: 0, fz: 0, px: 0, py: 0, pz: 0 }); };
  let run = 0; for (let d = 34; d < LEN - 26; d += SPACING) { run++; if (run % 9 >= 7 || course.ramps.some((r) => d > r.d - 9 && d < r.d + 30)) continue; add(d, false, 1.15); }
  for (const r of course.ramps) add(r.d + 12, true, 3.6); bills.sort((a, b) => a.d - b.d);

  const geo = billGeometry(src), k = width / BILL_LEN, base = new THREE.Matrix4().compose(new THREE.Vector3(0, 0, -8.54 * k), src.quaternion.clone(), new THREE.Vector3(k, k, k));
  const lt = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 4), 4).setUsage(THREE.DynamicDrawUsage); geo.setAttribute('lt', lt);
  const vL = varying(attribute('lt', 'vec4'), 'vBillL'), mat = new THREE.MeshBasicNodeMaterial({ fog: false });
  mat.colorNode = Fn(() => {
    const N = normalize(normalWorld), V = normalize(cameraPosition.sub(positionWorld)), gold = vL.w, c0 = texture(photo, uv()).rgb, c = mix(vec3(dot(c0, vec3(0.3, 0.6, 0.1))), c0, 1.35).max(0.004).pow(1.35), alb = mix(c, c.g.mul(0.9).add(0.25).mul(vec3(1.0, 0.60, 0.09)), gold);
    const thr = env.u.sun.mul(vL.y).mul(max(dot(N, env.u.lightDir).negate(), 0)).mul(0.34), L = env.lit(N, vL.x, vL.y, vL.z).add(thr).mul(0.88).add(0.10);
    const spec = pow(max(dot(N, normalize(V.add(env.u.sunDir))), 0), 18).mul(gold.mul(1.4).add(0.12)).mul(vL.y), F = pow(max(dot(N, V), 0).oneMinus(), 5).mul(0.35).add(0.03).add(gold.mul(0.25));
    return vec4(env.finish(mix(alb.mul(L), env.skyAt(reflect(V.negate(), N), float(3)).mul(vL.x), F).add(env.u.sun.mul(spec))), 1);
  })();
  const mesh = new THREE.InstancedMesh(geo, mat, MAXI); mesh.frustumCulled = false; mesh.count = 0; group.add(mesh);

  // A golden shine behind each, so the trail reads from far away; it fades as you come close.
  const gg = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(2, 2); gg.index = quad.index; gg.setAttribute('position', quad.attributes.position); const gp = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 4), 4).setUsage(THREE.DynamicDrawUsage); gg.setAttribute('gp', gp);
  const hm = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false }), gI = attribute('gp', 'vec4'), hd = length(cameraPosition.sub(gI.xyz));
  hm.positionNode = Fn(() => { const z = normalize(cameraPosition.sub(gI.xyz)), x = normalize(cross(vec3(0, 1, 0), z)), y = cross(z, x), r = max(gI.w, hd.mul(0.0085)); return gI.xyz.sub(z.mul(0.9)).add(x.mul(positionGeometry.x).add(y.mul(positionGeometry.y)).mul(r)); })();
  const vq = varying(positionGeometry.xy, 'vHaloQ'), vd = varying(hd, 'vHaloD');
  hm.colorNode = Fn(() => { const r = length(vq); return vec4(vec3(1.0, 0.80, 0.30), pow(max(r.oneMinus(), 0), 2.2).mul(mix(float(0.30), float(0.95), smoothstep(7, 34, vd))).mul(smoothstep(230, 170, vd))); })();
  const halo = new THREE.Mesh(gg, hm); halo.frustumCulled = false; halo.renderOrder = 9; group.add(halo);

  // ---------- the flock ----------
  const V0 = gm.v, FR = gm.frames, rows = FR + 1, bytes = new Uint8Array(graw), pi = new Int16Array(graw, 0, V0 * rows * 3), ni = new Int8Array(graw, V0 * rows * 6, V0 * rows * 3), co = V0 * rows * 9, tab = new Float32Array(V0 * rows * 8);
  for (let r = 0; r < rows; r++) for (let v = 0; v < V0; v++) { const s = (r * V0 + v) * 3, a = (r * 2 * V0 + v) * 4, b = ((r * 2 + 1) * V0 + v) * 4; for (let j = 0; j < 3; j++) { tab[a + j] = pi[s + j] / 32767 * gm.size; tab[b + j] = ni[s + j] / 127; } }
  const film = new THREE.DataTexture(tab, V0, rows * 2, THREE.RGBAFormat, THREE.FloatType); film.minFilter = film.magFilter = THREE.NearestFilter; film.needsUpdate = true;
  const bg = new THREE.InstancedBufferGeometry(), id = new Float32Array(V0 * 3), cc = new Uint8Array(V0 * 4); for (let v = 0; v < V0; v++) id[v * 3] = v; cc.set(bytes.subarray(co, co + V0 * 4)); const idx = new Uint16Array(gm.i); new Uint8Array(idx.buffer).set(bytes.subarray(co + V0 * 4, co + V0 * 4 + gm.i * 2));
  bg.setAttribute('position', new THREE.BufferAttribute(id, 3)); bg.setAttribute('hue', new THREE.BufferAttribute(cc, 4, true)); bg.setIndex(new THREE.BufferAttribute(idx, 1)); const TOTAL = FLOCK + WILD;
  const g0 = new THREE.InstancedBufferAttribute(new Float32Array(TOTAL * 4), 4).setUsage(THREE.DynamicDrawUsage), g1 = new THREE.InstancedBufferAttribute(new Float32Array(TOTAL * 4), 4).setUsage(THREE.DynamicDrawUsage); bg.setAttribute('g0', g0); bg.setAttribute('g1', g1); bg.instanceCount = TOTAL;
  const bm = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), a0 = attribute('g0', 'vec4'), a1 = attribute('g1', 'vec4');   // place, phase; yaw, pitch, bank, flap
  const read = (row) => { const vi = int(positionGeometry.x.add(0.5)), f = fract(a0.w).mul(FR), i0 = int(floor(f)), i1 = i0.add(1).mod(FR), at = (r) => textureLoad(film, ivec2(vi, r.mul(2).add(row))).xyz; return mix(at(int(FR)), mix(at(i0), at(i1), fract(f)), a1.w); };
  const spin = (v) => { const cb = cos(a1.z), sb = sin(a1.z), cp = cos(a1.y), sp = sin(a1.y), cy = cos(a1.x), sy = sin(a1.x), x = v.x.mul(cb).sub(v.y.mul(sb)), y = v.x.mul(sb).add(v.y.mul(cb)), y2 = y.mul(cp).sub(v.z.mul(sp)), z2 = y.mul(sp).add(v.z.mul(cp)); return vec3(x.mul(cy).add(z2.mul(sy)), y2, z2.mul(cy).sub(x.mul(sy))); };
  bm.positionNode = Fn(() => spin(read(int(0)).mul(1.35)).add(a0.xyz))();
  const bN = varying(Fn(() => spin(read(int(1))))(), 'vGullN'), hue = varying(attribute('hue', 'vec4'), 'vGullC');
  bm.colorNode = Fn(() => { const N = normalize(bN), L = env.lit(N, float(1), float(1), float(0)), thr = env.u.sun.mul(max(dot(N, env.u.lightDir).negate(), 0)).mul(0.30); return vec4(env.finish(hue.rgb.mul(0.9).mul(L.add(thr))), 1); })();
  const birds = new THREE.Mesh(bg, bm); birds.frustumCulled = false; group.add(birds);

  const flock = Array.from({ length: FLOCK }, (_, i) => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, turn: 0, bank: 0, pitch: 0, flap: 1, phase: i * 0.21, flapping: true, flapT: 0.4 + i * 0.37, dip: 0, mood: i * 1.7, along: -i * 6 + (i % 2) * 3, lat: (i - (FLOCK - 1) / 2) * 3.2, up: 8.5 + (i * 1.9) % 4 }));
  const wild = Array.from({ length: WILD }, (_, i) => { const j = (i * 263 + 90) % n; return { x: course.x[j] + course.rx(j) * 26 * (i % 2 ? 1 : -1), z: course.z[j] + course.rz(j) * 26 * (i % 2 ? 1 : -1), r: 11 + (i * 5.3) % 14, y: 27 + (i * 7.1) % 16, w: (i % 2 ? 1 : -1) * (0.26 + (i % 3) * 0.05), mood: i * 2.3 }; });
  const st = { money: 0, combo: 0, best: 0, taken: 0, total: bills.length, lead: 20, first: 0 }, _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), W = { x: 0, y: 0, z: 0 }, L = { x: 1, y: 1, z: 0 };
  const want = (g, t) => { const d = st.lead + g.along, i = idxAt(d); let up = g.up + Math.sin(t * 0.7 + g.mood) * 1.2; for (let j = -8; j <= 26; j += 4) if (course.roof[wrapI(i + j)]) up = Math.min(up, 4.6); const l = course.lat[i] + g.lat * (course.half[i] < 10 ? 0.5 : 1) + Math.sin(t * 0.45 + g.mood * 2) * 1.5; W.x = course.x[i] + course.rx(i) * l; W.y = up - g.dip; W.z = course.z[i] + course.rz(i) * l; };
  const hoverY = (b, t) => water.heightAt(b.x, b.z, t) * 0.6 + b.h + Math.sin(t * 2.1 + b.ph) * 0.07;

  function update(dt, t, c, dist, active, hands) {
    if (active) st.lead = Math.max(st.lead, Math.min(Math.min(LEN + 30, dist + LEAD), st.lead + Math.max(34, c.speed * 1.5) * dt));
    const wheel = !active || st.lead >= LEN + 29; let o = 0;
    for (const g of flock) {
      want(g, t); if (wheel) { const a = t * 0.5 + g.mood, r = 9 + (g.mood % 3) * 2.5; W.x += Math.cos(a) * r; W.z += Math.sin(a) * r; W.y += 2; }
      g.vx += ((W.x - g.x) * 3.2 - g.vx * 3) * dt; g.vy += ((W.y - g.y) * 4 - g.vy * 3.4) * dt; g.vz += ((W.z - g.z) * 3.2 - g.vz * 3) * dt; g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt; g.dip = Math.max(0, g.dip - dt * 3);
      const sp = Math.hypot(g.vx, g.vz); if (sp > 0.5) { const y = Math.atan2(g.vx, g.vz), dy = course.wrap(y - g.yaw); g.yaw = y; g.turn += (dy / dt - g.turn) * Math.min(1, dt * 4); g.bank += (Math.max(-0.95, Math.min(0.95, Math.atan(sp * g.turn / 9.8))) - g.bank) * Math.min(1, dt * 3); g.pitch += (Math.max(-0.45, Math.min(0.45, Math.atan2(g.vy, sp) * 0.8)) - g.pitch) * Math.min(1, dt * 3); }
      if ((g.flapT -= dt) <= 0) { g.flapping = !g.flapping; g.flapT = g.flapping ? 0.8 + Math.random() * 1.1 : 1.8 + Math.random() * 3.4; }
      g.flap += ((g.flapping || g.vy > 0.7 || sp < 8 ? 1 : 0.03) - g.flap) * Math.min(1, dt * 4); g.phase += dt * (2.5 + g.flap * 0.5);
      g0.array.set([g.x, g.y, g.z, g.phase % 1], o); g1.array.set([g.yaw, -g.pitch, -g.bank, g.flap], o); o += 4;
    }
    for (const w of wild) { const a = t * w.w + w.mood, f = Math.max(0, Math.sin(t * 0.31 + w.mood) * 3 - 1.8); g0.array.set([w.x + Math.cos(a) * w.r, w.y + Math.sin(t * 0.23 + w.mood) * 2, w.z + Math.sin(a) * w.r, (t * 2.4 + w.mood) % 1], o); g1.array.set([-a + (w.w > 0 ? 0 : Math.PI), 0, w.w > 0 ? 0.42 : -0.42, Math.min(1, f)], o); o += 4; }
    g0.needsUpdate = g1.needsUpdate = true;

    for (let i = st.first; i < bills.length; i++) { const b = bills[i]; if (b.d > st.lead + 4) break; if (b.state) continue; let near = flock[0], bd = 1e9; for (const g of flock) { const d = (g.x - b.x) ** 2 + (g.z - b.z) ** 2; if (d < bd) { bd = d; near = g; } } b.state = 1; b.t = 0; b.fx = near.x; b.fy = near.y - 0.4; b.fz = near.z; near.dip = 1.2; onDrop?.(near); }
    while (st.first < bills.length && bills[st.first].d < dist - 14 && bills[st.first].state >= 3) st.first++;
    let m = 0;
    for (let i = st.first; i < bills.length && m < MAXI; i++) {
      const b = bills[i]; if (b.d > dist + 215) break; if (!b.state) continue; b.t += dt; let scale = b.gold ? 1.7 : 1, turn = t * SPIN + b.d * 0.08, tilt = Math.sin(t * 1.3 + b.ph) * 0.16, shine = 0;
      if (b.state === 1) { const q = Math.min(1, b.t / 1.5), e = q * q * (3 - 2 * q), sway = Math.sin(b.t * 6 + b.ph) * (1 - e) * 1.2; b.px = b.fx + (b.x - b.fx) * e + Math.cos(b.yaw) * sway; b.py = b.fy + (hoverY(b, t) - b.fy) * e; b.pz = b.fz + (b.z - b.fz) * e - Math.sin(b.yaw) * sway; turn += (1 - e) * b.t * 7; tilt += (1 - e) * Math.sin(b.t * 9) * 0.9; if (q >= 1) b.state = 2; shine = 1; }
      else if (b.state === 2) {
        b.px = b.x; b.py = hoverY(b, t); b.pz = b.z; shine = 1; const dx = c.x - b.x, dz = c.z - b.z, r = PICK + PICK_HELP * (1 - st.combo / MAX_COMBO); let got = dx * dx + dz * dz < r * r && Math.abs(b.py - (c.y + 1.1)) < (b.gold ? 2.2 : 1.9);
        if (!got && hands) for (const h of hands) if ((h.x - b.px) ** 2 + (h.y - b.py) ** 2 + (h.z - b.pz) ** 2 < 0.3) got = true;
        if (got && active) { b.state = 3; b.t = 0; b.fx = b.px; b.fy = b.py; b.fz = b.pz; st.taken++; st.combo = Math.min(MAX_COMBO, st.combo + 1); st.best = Math.max(st.best, st.combo); const v = b.gold ? GOLD_VALUE : STEP_VALUE * st.combo; st.money += v; onPickup(b, v); }
        else if (active && dist > b.d + 8) { b.state = 4; b.t = 0; if (!b.gold) { st.combo = Math.max(0, st.combo - 1); onMiss(b); } }
      }
      if (b.state === 3) { const q = b.t / 0.2; if (q >= 1) continue; b.px = b.fx + (c.x - Math.sin(c.yaw) * 0.5 - b.fx) * q; b.py = b.fy + (c.y + 1.15 - b.fy) * q; b.pz = b.fz + (c.z - Math.cos(c.yaw) * 0.5 - b.fz) * q; scale *= 1 - 0.75 * q; turn += b.t * 30; }
      else if (b.state === 4) { const q = b.t / 0.8; if (q >= 1) continue; b.py = hoverY(b, t) + q * 1.5; scale *= 1 - q; }
      _q.setFromEuler(_e.set(tilt * 0.6, b.yaw + Math.PI + turn, tilt, 'YXZ')); mesh.setMatrixAt(m, _m.compose(_p.set(b.px, b.py, b.pz), _q, _s.setScalar(scale)).multiply(base)); water.light(b.px, b.pz, L); lt.array.set([L.x, L.y, L.z, b.gold ? 1 : 0], m * 4); gp.array.set([b.px, b.py, b.pz, shine * (b.gold ? 2.0 : 1.25)], m * 4); m++;
    }
    mesh.count = m; mesh.visible = halo.visible = m > 0; gg.instanceCount = m; mesh.instanceMatrix.needsUpdate = lt.needsUpdate = gp.needsUpdate = true;
  }
  function reset(t = 0, from = 0) { Object.assign(st, { money: 0, combo: 0, best: 0, taken: 0, lead: from + 20, first: 0 }); for (const b of bills) { b.state = b.d < from ? 5 : b.d < from + 95 ? 2 : 0; b.t = 0; } for (const g of flock) { want(g, t); g.x = W.x; g.y = W.y; g.z = W.z; g.vx = g.vy = g.vz = 0; } }
  reset(); return { group, state: st, bills, flock, wild, update, reset, knock() { st.combo = Math.max(0, st.combo - 3); } };
}

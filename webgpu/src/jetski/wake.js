// The wake, simulated: a 96 m square of water that follows the rider. Hulls
// push the surface down and leave foam; the waves run outward by themselves
// and lap at what they meet. R height now, G height before, B foam.
import { Fn, abs, clamp, dot, exp, float, length, max, min, mix, positionGeometry, smoothstep, texture, uniform, uv, vec2, vec4 } from 'three/tsl';
import { THREE } from './env.js';

// It runs in steps of its own (72 a second) whatever the frame rate: a step
// that changes length from frame to frame makes the surface shiver.
const N = 512, SIZE = 96, C = 4.6, DT = 1 / 72;
export function createWake(renderer) {
  const make = () => new THREE.RenderTarget(N, N, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const rts = [make(), make()], hulls = [0, 1].map(() => ({ a: uniform(new THREE.Vector4()), b: uniform(new THREE.Vector4()), last: null })), hits = [0, 1, 2].map(() => uniform(new THREE.Vector4()));
  const u = { shift: uniform(new THREE.Vector2()), org: uniform(new THREE.Vector2()), k: uniform(0.2), fade: uniform(0.99), dt: uniform(1 / 72) }, src = texture(rts[0].texture), e = 1 / N;
  const mat = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false, fog: false });
  mat.colorNode = Fn(() => {
    const p = uv().add(u.shift), at = (x, y) => src.sample(p.add(vec2(x * e, y * e)));
    const c = at(0, 0), l = at(-1, 0), r = at(1, 0), d = at(0, -1), t = at(0, 1), sum = l.add(r).add(d).add(t);
    const edge = smoothstep(0, 0.05, min(min(p.x, p.y), min(p.x.oneMinus(), p.y.oneMinus())));
    const h = c.r.mul(2).sub(c.g).add(sum.r.sub(c.r.mul(4)).mul(u.k)).mul(0.9965).toVar(), foam = mix(c.b, sum.b.mul(0.25), 0.10).mul(u.fade).sub(0.0004).toVar();
    const W = u.org.add(uv().mul(SIZE));
    for (const q of hulls) { // a: last x, z, now x, z; b: push (m/s), foam, half width
      const pa = W.sub(q.a.xy), ba = q.a.zw.sub(q.a.xy), k = clamp(dot(pa, ba).div(max(dot(ba, ba), 1e-4)), 0, 1), D = length(pa.sub(ba.mul(k))), w = q.b.z;
      const inn = exp(D.mul(D).div(w.mul(w)).negate()), rim = exp(D.sub(w.mul(1.5)).div(w.mul(0.45)).pow(2).negate());
      h.addAssign(rim.mul(0.55).sub(inn).mul(q.b.x).mul(u.dt)); foam.assign(max(foam, inn.mul(1.1).add(rim.mul(0.55)).mul(q.b.y)));
    }
    for (const q of hits) { const D = length(W.sub(q.xy)), w = q.z, inn = exp(D.mul(D).div(w.mul(w)).negate()); h.subAssign(inn.mul(q.w).mul(0.10)); foam.assign(max(foam, inn.mul(min(q.w, 1.2)))); }
    return vec4(clamp(h, -0.8, 0.8).mul(edge), c.r.mul(edge), clamp(foam, 0, 1.2).mul(edge), 1);
  })();
  // QuadMesh.render() swaps in a vertex stage of its own just for the draw, so what compile() made would not fit: it is set here for good.
  mat.vertexNode = vec4(positionGeometry.xy, 0, 1);
  const quad = new THREE.QuadMesh(mat), rect = new THREE.Vector4(0, 0, SIZE, 1);
  const out = texture(rts[1].texture), org = { x: NaN, y: NaN }; let k = 0, pend = [], fresh = true, acc = 0;
  const clear = new THREE.Color(0, 0, 0), keep = new THREE.Color();
  const api = {
    texture: rts[1].texture, rect,
    hit(x, z, size, power) { pend.push([x, z, size, power]); },
    reset() { fresh = true; for (const h of hulls) h.last = null; pend = []; },
    // crafts: [{ x, z, yaw, speed, wet }]
    update(dt, eye, crafts) {
      acc = Math.min(acc + dt, DT * 3); if (acc < DT && !fresh) return;
      const xr = renderer.xr.enabled, rt = renderer.getRenderTarget(); renderer.xr.enabled = false;
      if (fresh) { fresh = false; org.x = NaN; renderer.getClearColor(keep); const a = renderer.getClearAlpha(); renderer.setClearColor(clear, 0); for (const r of rts) { renderer.setRenderTarget(r); renderer.clear(); } renderer.setClearColor(keep, a); }
      do { acc -= DT; pass(eye, crafts); } while (acc >= DT);
      renderer.setRenderTarget(rt); renderer.xr.enabled = xr; api.texture = rts[k].texture; for (const n of api.nodes) n.value = api.texture;
    },
    nodes: [],
    // Makes the shader now and not in the race's first frame. The target is set only while the compile is asked for.
    async compile() { const xr = renderer.xr.enabled, rt = renderer.getRenderTarget(); renderer.xr.enabled = false; src.value = rts[0].texture; renderer.setRenderTarget(rts[1]); const done = renderer.compileAsync(quad, quad.camera); renderer.setRenderTarget(rt); renderer.xr.enabled = xr; try { await done; } finally { if (rts.includes(renderer.getRenderTarget())) renderer.setRenderTarget(rt); /* three puts back the target it found */ } },
  };
  const texel = SIZE / N; u.k.value = (C * DT / texel) ** 2; u.dt.value = DT; u.fade.value = Math.exp(-DT * 0.34);
  function pass(eye, crafts) {
    const nx = Math.round((eye.x - SIZE / 2) / texel) * texel, nz = Math.round((eye.z - SIZE / 2) / texel) * texel; if (!(Math.abs(nx - org.x) < SIZE)) { org.x = nx; org.y = nz; }
    u.shift.value.set((nx - org.x) / SIZE, (nz - org.y) / SIZE); org.x = nx; org.y = nz; u.org.value.set(nx, nz); rect.set(nx, nz, SIZE, 1);
    crafts.forEach((c, i) => {
      const h = hulls[i], bx = c.x + Math.sin(c.yaw) * 0.9, bz = c.z + Math.cos(c.yaw) * 0.9; if (!h.last) h.last = [bx, bz];
      const s = Math.min(1, c.speed / 9) * c.wet; h.a.value.set(h.last[0], h.last[1], bx, bz); h.b.value.set(0.85 * s + 0.2 * c.wet, 0.15 * c.wet * Math.min(1, c.speed / 3) + 0.80 * s * s, 0.55 + 0.25 * s, 0); h.last[0] = bx; h.last[1] = bz;
    });
    for (const q of hits) { const p = pend.shift(); if (p) q.value.set(...p); else q.value.set(0, 0, 1, 0); }
    src.value = rts[k].texture; k = 1 - k; renderer.setRenderTarget(rts[k]); renderer.render(quad, quad.camera);
  }
  return api;
}

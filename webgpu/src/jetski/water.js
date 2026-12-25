// The lagoon's water, in one opaque pass with no copy of the screen.
//
// - Swell: a sum of Gerstner-like waves that the CPU repeats exactly
//   (heightAt), calmed by a map in the canyons and near land.
// - Ripples: a looping film of a real wind-sea spectrum (tools/sea_gen.py),
//   at two sizes, with the caustics that surface throws.
// - Below: the view ray is refracted into the seabed map (height and colour),
//   lit by caustics, and dimmed by the metres of water it crosses, red first.
// - Above: the sky, or the rock that stands in the way (a baked horizon in
//   eight directions per texel), a road of sun glitter, lantern light.
// - Foam: crests, shores, and the wake texture the race draws (wake.js).
//
// Same calls as the shared water in the project's notes (heightAt, sample,
// update), so the two can be swapped.
import {
  Fn, abs, atan, attribute, cameraPosition, clamp, cos, dot, exp, float, floor, fract, length, max, min, mix, mod, normalize, positionWorld, pow, reflect, sin, smoothstep, sqrt, texture, uniform, varying, vec2, vec3, vec4, asin, step, int,
} from 'three/tsl';
import { THREE, gunzip, loadTexture } from './env.js';

export const SWELL = [ // toward (deg from +x), wavelength (m), amplitude (m)
  [25, 62, 0.42], [-12, 37, 0.34], [62, 23, 0.17], [-58, 14.5, 0.085], [112, 9, 0.042], [-145, 5.7, 0.02],
].map(([deg, L, A]) => { const a = deg * Math.PI / 180, k = 2 * Math.PI / L; return { dx: Math.cos(a), dz: Math.sin(a), k, w: Math.sqrt(9.81 * k), A }; });

const tex = (data, w, h, format, type, filter = THREE.LinearFilter) => { const t = new THREE.DataTexture(data, w, h, format, type); t.minFilter = t.magFilter = filter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; };

export async function createWater({ env, course, wake = null, swell = 1 }) {
  const [sea, bedRaw, lightRaw, horRaw, bedColor, sandTex] = await Promise.all([gunzip('sea.bin.gz'), gunzip('seabed.bin.gz'), gunzip('waterlight.bin.gz'), gunzip('horizon.bin.gz'), loadTexture('seabed.webp', { repeat: false }), loadTexture('sand.webp')]);
  const M = course.maps, rect = course.rect, size = [rect[2] - rect[0], rect[3] - rect[1]];
  const film = new THREE.DataArrayTexture(new Uint8Array(sea), 128, 128, 64);
  film.wrapS = film.wrapT = THREE.RepeatWrapping; film.minFilter = THREE.LinearMipmapLinearFilter; film.magFilter = THREE.LinearFilter; film.generateMipmaps = true; film.anisotropy = 8; film.needsUpdate = true;
  const bedT = tex(new Uint16Array(bedRaw), M.seabed[1], M.seabed[0], THREE.RedFormat, THREE.HalfFloatType);
  const lightT = tex(new Uint8Array(lightRaw), M.waterlight[1], M.waterlight[0], THREE.RGBAFormat, THREE.UnsignedByteType);
  const hor = new Uint8Array(horRaw), hn = M.horizon[0] * M.horizon[1], hA = new Uint8Array(hn * 4), hB = new Uint8Array(hn * 4);
  for (let i = 0; i < hn; i++) for (let k = 0; k < 4; k++) { hA[i * 4 + k] = hor[i * 8 + k]; hB[i * 4 + k] = hor[i * 8 + 4 + k]; }
  const horA = tex(hA, M.horizon[1], M.horizon[0], THREE.RGBAFormat, THREE.UnsignedByteType), horB = tex(hB, M.horizon[1], M.horizon[0], THREE.RGBAFormat, THREE.UnsignedByteType);
  const u = { swell: uniform(swell), center: uniform(new THREE.Vector3()), wakeRect: uniform(new THREE.Vector4(0, 0, 1, 0)), glow: uniform(0) };
  const mapUv = (p) => p.sub(vec2(rect[0], rect[1])).div(vec2(size[0], size[1]));
  const inside = (q) => smoothstep(0, 0.02, min(min(q.x, q.y), min(q.x.oneMinus(), q.y.oneMinus())));

  // Grid: rings around the eye, finest at the hull, out to the horizon.
  const R = 116, S = 128, pos = new Float32Array((R * S + 1) * 3), idx = [];
  for (let r = 0; r < R; r++) { const d = 0.35 * (Math.pow(1.0815, r) - 0.72) + r * 0.045; for (let s = 0; s < S; s++) { const a = (s + (r % 2) * 0.5) / S * Math.PI * 2, o = (r * S + s + 1) * 3; pos[o] = Math.cos(a) * d; pos[o + 2] = Math.sin(a) * d; } }
  for (let s = 0; s < S; s++) idx.push(0, 1 + (s + 1) % S, 1 + s);
  for (let r = 0; r < R - 1; r++) for (let s = 0; s < S; s++) { const a = 1 + r * S + s, b = 1 + r * S + (s + 1) % S, c = a + S, d = b + S; if (r % 2) idx.push(a, b, d, a, d, c); else idx.push(a, b, c, b, d, c); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx);

  const wakeAt = (p) => { const n = texture(wake.texture, p.sub(u.wakeRect.xy).div(u.wakeRect.z)); wake.nodes.push(n); return n; };
  const wakeMask = (p) => { const q = p.sub(u.wakeRect.xy).div(u.wakeRect.z); return smoothstep(0, 0.06, min(min(q.x, q.y), min(q.x.oneMinus(), q.y.oneMinus()))).mul(u.wakeRect.w); };

  const mat = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.FrontSide });
  const surf = Fn(() => {
    const p = attribute('position', 'vec3').add(u.center), q = mapUv(p.xz);
    const calm = mix(float(1), texture(lightT, q).level(0).a, inside(q)).mul(u.swell).toVar();
    const dist = length(p.xz.sub(cameraPosition.xz)), y = float(0).toVar(), sx = float(0).toVar(), sz = float(0).toVar();
    for (const w of SWELL) {
      const ph = p.x.mul(w.dx).add(p.z.mul(w.dz)).mul(w.k).sub(env.u.time.mul(w.w)), L = 2 * Math.PI / w.k, fade = smoothstep(L * 9, L * 4, dist), a = fade.mul(w.A), c = cos(ph).mul(w.k);
      y.addAssign(sin(ph).mul(a)); sx.addAssign(c.mul(a).mul(w.dx)); sz.addAssign(c.mul(a).mul(w.dz));
    }
    return vec4(y.mul(calm), sx.mul(calm), sz.mul(calm), calm);
  })();
  const vs = varying(surf, 'vSwell');
  mat.positionNode = Fn(() => {
    const p = attribute('position', 'vec3').add(u.center);
    let y = surf.x;
    if (wake) y = y.add(wakeAt(p.xz).level(0).r.mul(wakeMask(p.xz)));
    return vec3(p.x, y, p.z);
  })();

  const ripple = Fn(([p, layer, bias]) => texture(film, p).depth(layer).bias(bias));
  mat.colorNode = Fn(() => {
    const P = positionWorld, toEye = cameraPosition.sub(P), dist = length(toEye), V = toEye.div(dist), q = mapUv(P.xz), inn = inside(q);
    const li = mix(vec4(1, 1, 0, 1), texture(lightT, q), inn).toVar(), calm = li.a;
    // Ripples: two sizes, each blended between two frames of the film.
    const f = env.u.time.mul(10), fr = fract(f), l0 = int(mod(floor(f), 64)), l1 = int(mod(floor(f).add(1), 64)), f2 = int(mod(floor(env.u.time.mul(4.3)), 64));
    const p1 = P.xz.div(16), p2 = vec2(P.x.mul(0.8).sub(P.z.mul(0.6)), P.x.mul(0.6).add(P.z.mul(0.8))).div(61);
    const a = mix(ripple(p1, l0, 0), ripple(p1, l1, 0), fr).toVar(), f2b = int(mod(floor(env.u.time.mul(4.3)).add(1), 64)), b = mix(ripple(p2, f2, 0), ripple(p2, f2b, 0), fract(env.u.time.mul(4.3)));
    const amp = mix(float(0.42), float(1.0), calm);
    const near = smoothstep(260, 20, dist);
    const sl = a.xy.sub(0.502).mul(2.4).mul(amp).mul(mix(0.45, 1.0, near)).add(b.xy.sub(0.502).mul(2.4).mul(calm).mul(0.75)).toVar();
    // Close by, the smallest ripples too.
    const c0 = ripple(P.xz.yx.div(5.3), l0, 0).xy.sub(0.502).mul(smoothstep(38, 4, dist));
    sl.addAssign(c0.mul(1.1)); sl.addAssign(vs.yz);
    const foam = float(0).toVar();
    if (wake) {
      const wm = wakeMask(P.xz), c = wakeAt(P.xz), e = 0.28;
      const hx = wakeAt(P.xz.add(vec2(e, 0))).r, hz = wakeAt(P.xz.add(vec2(0, e))).r;
      sl.addAssign(vec2(hx.sub(c.r), hz.sub(c.r)).div(e).mul(wm));
      foam.assign(c.b.mul(wm));
    }
    const N = normalize(vec3(sl.x.negate(), 1, sl.y.negate())).toVar();
    // Far away the waves are smaller than a pixel: what they do to the light is roughness.
    const rough = mix(float(0.05), float(0.20), smoothstep(8, 420, dist)).mul(mix(0.55, 1.0, calm));
    const nv = max(dot(N, V), 0.02), F = float(0.02).add(float(0.98).mul(pow(nv.oneMinus(), 5.0))).mul(rough.mul(1.6).oneMinus()).toVar();

    // ---- below ----
    const T = normalize(V.negate().mul(1 / 1.333).add(N.mul(nv.div(1.333).sub(sqrt(max(float(1).sub(float(1).sub(nv.mul(nv)).div(1.777)), 0.02)))))).toVar();
    const out = float(-26), bedAt = (xz) => { const k = mapUv(xz); return mix(out, texture(bedT, k).r, inside(k)); };
    const down = max(T.y.negate(), 0.12), d0 = max(P.y.sub(bedAt(P.xz)), 0.02);
    const h1 = P.xz.add(T.xz.div(down).mul(min(d0, 9))), d1 = max(P.y.sub(bedAt(h1)), 0.02);
    const hit = P.xz.add(T.xz.div(down).mul(min(mix(d0, d1, 0.7), 12))).toVar(), depth = max(P.y.sub(bedAt(hit)), 0.02).toVar();
    const path = depth.div(down);
    const grain = texture(sandTex, hit.div(4.2)).r.mul(0.7).add(0.52);
    const bed = texture(bedColor, mapUv(hit)).rgb.mul(grain);
    const lh = texture(lightT, mapUv(hit)), cs = hit.add(env.u.sunDir.xz.mul(depth.mul(0.35)));
    const ca = mix(ripple(cs.div(9.5), l0, 0.4).a, ripple(cs.div(9.5), l1, 0.4).a, fr), caust = mix(float(1), ca.mul(ca).mul(4), exp(depth.mul(-0.20)).mul(0.85).mul(smoothstep(0.05, 0.8, depth)));
    const absorb = vec3(0.46, 0.088, 0.068);
    const bedLight = env.u.sun.mul(lh.r).mul(0.19).mul(caust).add(env.u.up.mul(0.50).mul(lh.g)).add(env.LAMP.mul(lh.b.mul(lh.b)).mul(2.2));
    const body = env.u.scatter.mul(env.u.up.mul(1.0).mul(li.g.mul(0.9).add(0.1)).add(env.u.sun.mul(li.r).mul(0.15)));
    const veil = exp(absorb.mul(path.mul(0.55).add(depth.mul(0.35))).negate());
    const under = bed.mul(bedLight).mul(exp(absorb.mul(path.add(depth.mul(0.9))).negate())).add(body.mul(veil.oneMinus()).mul(1.15)).toVar();
    // Light through the crests that stand against the sun.
    const back = pow(max(dot(V.negate(), normalize(vec3(env.u.sunDir.x, 0.05, env.u.sunDir.z))), 0), 3), crest = smoothstep(-0.05, 0.75, P.y);
    under.addAssign(env.u.sun.mul(env.u.scatter).mul(crest).mul(back.mul(0.9).add(0.12)).mul(li.r).mul(1.2));

    // ---- above ----
    const R0 = reflect(V.negate(), N), Rf = normalize(vec3(R0.x, sqrt(R0.y.mul(R0.y).add(0.0055)), R0.z)).toVar(), lod = rough.mul(13);
    const az = atan(Rf.z, Rf.x).div(Math.PI / 4).add(8), A = texture(horA, q), B = texture(horB, q);
    const wt = (i) => clamp(float(1).sub(abs(mod(az.sub(i).add(4), 8).sub(4))), 0, 1);
    const wA = vec4(wt(0), wt(1), wt(2), wt(3)), wB = vec4(wt(4), wt(5), wt(6), wt(7));
    const hz = dot(A, wA).add(dot(B, wB)).mul(Math.PI / 2).mul(inn).toVar(), elev = asin(clamp(Rf.y, 0, 1));
    const land = smoothstep(hz.add(0.03), hz.sub(0.05), elev).mul(smoothstep(0.02, 0.07, hz));
    const wall = normalize(vec3(Rf.x.negate(), 0.25, Rf.z.negate())), up = clamp(elev.div(max(hz, 0.05)), 0, 1);
    const stone = mix(vec3(0.36, 0.33, 0.27), vec3(0.09, 0.13, 0.04), smoothstep(0.55, 0.9, up.add(a.z.sub(0.2).mul(0.3))));
    const wallL = stone.mul(env.u.side.mul(li.g.mul(1.25).add(0.05)).add(env.u.sun.mul(max(dot(wall, env.u.lightDir), 0)).mul(0.55).mul(smoothstep(0.15, 0.8, up).mul(0.8).add(li.r.mul(0.2)))).add(env.LAMP.mul(li.b.mul(li.b)).mul(1.6)));
    const above = mix(env.skyAt(Rf, lod), wallL, land).toVar();
    // Sun glitter.
    const H = normalize(V.add(env.u.sunDir)), nh = max(dot(N, H), 0), al = rough.mul(rough).add(0.0011), dd = nh.mul(nh).mul(al.mul(al).sub(1)).add(1);
    const spec = al.mul(al).div(dd.mul(dd).mul(Math.PI)).mul(0.25).div(max(nv.mul(0.6).add(0.12), 0.12));
    const glit = min(spec.mul(float(0.02).add(float(0.98).mul(pow(max(dot(H, V), 0).oneMinus(), 5)))), 14);
    const col = mix(under, above, F).add(env.u.sun.mul(1.5).mul(glit).mul(li.r)).toVar();
    // Lanterns glint in the cave.
    col.addAssign(env.LAMP.mul(li.b.mul(li.b)).mul(pow(max(N.x.abs().add(N.z.abs()), 0), 2)).mul(3.2));

    // ---- foam ----
    const fa = a.z, bub = texture(film, P.xz.div(3.1)).depth(l0).a, fine = texture(film, P.zx.div(0.93)).depth(l1).a, lace = smoothstep(0.24, 0.66, bub.mul(0.56).add(fine.mul(0.44)));
    const shore = smoothstep(0.55, 0.05, d0.add(sin(env.u.time.mul(0.9).add(P.x.mul(0.21)).add(P.z.mul(0.17))).mul(0.16)).add(a.x.sub(0.5).mul(0.8))).mul(inn);
    const caps = smoothstep(0.42, 0.95, fa.mul(0.7).add(P.y.mul(0.42))).mul(calm).mul(smoothstep(220, 40, dist).mul(0.7).add(0.3));
    const w = foam.add(shore.mul(0.85)).add(caps.mul(0.8));
    const dense = clamp(w.mul(1.25).sub(lace.oneMinus().mul(clamp(float(1.35).sub(w), 0, 1)).mul(0.85)), 0, 1);
    const fl = env.u.sun.mul(li.r).mul(max(env.u.lightDir.y.add(dot(sl, env.u.lightDir.xz).mul(-0.8)), 0.12)).mul(0.9).add(env.u.up.mul(li.g).mul(0.75)).add(env.LAMP.mul(li.b.mul(li.b)).mul(2));
    // Bubbles just under it turn the water pale.
    col.assign(mix(col, col.add(env.u.scatter.mul(1.7).mul(fl)), clamp(foam.mul(1.3), 0, 1)));
    col.assign(mix(col, fl.mul(0.86), dense.mul(0.94)));
    return vec4(env.finish(col), 1);
  })();
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 5;

  // ---------- the same swell on the CPU ----------
  const lightBytes = new Uint8Array(lightRaw), [mh, mw] = M.waterlight, clampN = (v, a, b) => (v < a ? a : v > b ? b : v), ss = (a, b, x) => { x = clampN((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  function calmAt(x, z) {
    const qx = (x - rect[0]) / size[0], qz = (z - rect[1]) / size[1], inn = ss(0, 0.02, Math.min(qx, qz, 1 - qx, 1 - qz)); if (inn <= 0) return 1;
    const fx = clampN(qx * mw - 0.5, 0, mw - 1.001), fz = clampN(qz * mh - 0.5, 0, mh - 1.001), i = fx | 0, j = fz | 0, a = fx - i, b = fz - j, o = (jj, ii) => lightBytes[(jj * mw + ii) * 4 + 3] / 255;
    return 1 + ((o(j, i) * (1 - a) + o(j, i + 1) * a) * (1 - b) + (o(j + 1, i) * (1 - a) + o(j + 1, i + 1) * a) * b - 1) * inn;
  }
  function heightAt(x, z, t) { let y = 0; for (const w of SWELL) y += w.A * Math.sin((x * w.dx + z * w.dz) * w.k - t * w.w); return y * calmAt(x, z) * u.swell.value; }
  // Height and its rate of change, for hulls: { y, vy }.
  function sample(x, z, t, out) { let y = 0, v = 0; for (const w of SWELL) { const ph = (x * w.dx + z * w.dz) * w.k - t * w.w; y += w.A * Math.sin(ph); v -= w.A * w.w * Math.cos(ph); } const c = calmAt(x, z) * u.swell.value; out.y = y * c; out.vy = v * c; return out; }
  // The light that reaches the water at a point: sky, sun and lanterns, 0..1.
  function light(x, z, out) {
    const qx = (x - rect[0]) / size[0], qz = (z - rect[1]) / size[1]; if (qx <= 0 || qz <= 0 || qx >= 1 || qz >= 1) { out.x = out.y = 1; out.z = 0; return out; }
    const fx = clampN(qx * mw - 0.5, 0, mw - 1.001), fz = clampN(qz * mh - 0.5, 0, mh - 1.001), i = fx | 0, j = fz | 0, a = fx - i, b = fz - j, o = (k) => { const at = (jj, ii) => lightBytes[(jj * mw + ii) * 4 + k]; return ((at(j, i) * (1 - a) + at(j, i + 1) * a) * (1 - b) + (at(j + 1, i) * (1 - a) + at(j + 1, i + 1) * a) * b) / 255; };
    out.x = o(1); out.y = o(0); const l = o(2); out.z = l * l * 3; return out;
  }
  return { mesh, uniforms: u, heightAt, sample, calmAt, light, film, update(t, eye) { u.center.value.set(eye.x, 0, eye.z); if (wake) u.wakeRect.value.set(wake.rect.x, wake.rect.y, wake.rect.z, 1); } };
}

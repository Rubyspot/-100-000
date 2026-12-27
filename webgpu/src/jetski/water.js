// The sea of the first race (jetski/ocean.js) in TSL, with more in it: the
// same swell, body colours, warm sky in the faces turned away and road of
// sunlight, plus finer ripples, caustics and sand on the bed, foam that
// breaks into lace, and the simulated wake (wake.js).
//
// One opaque pass, no copy of the screen. The same sum of waves runs on the
// CPU (heightAt), so the jetskis float, jump and land on what you see.
import {
  Fn, abs, attribute, cameraPosition, clamp, cos, dot, exp, float, length, max, min, mix, normalize, positionWorld, pow, reflect, select, sin, smoothstep, sqrt, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { THREE } from './env.js';

const WAVES = [ // direction (deg), wavelength (m), amplitude (m), steepness
  [25, 62, 0.50, 0.10], [-12, 37, 0.42, 0.15], [62, 23, 0.20, 0.13], [-58, 14.5, 0.10, 0.12], [112, 9, 0.05, 0.10], [-145, 5.5, 0.026, 0.08], [165, 3.4, 0.013, 0.06],
].map(([deg, L, A, steep]) => { const a = THREE.MathUtils.degToRad(deg), k = (2 * Math.PI) / L; return { dx: Math.cos(a), dz: Math.sin(a), k, w: Math.sqrt(9.81 * k), A, steep, f0: L * 3.5, f1: L * 7 }; });
const CALM_MIN = 0.25, CALM_D0 = 2.0, CALM_D1 = 30.0;
const G0 = -430, GN = 860, REACH = 40, DEPTH = 16;       // the island's map: corner, size, metres per unit

// ripple, foam: tools/water_tex.py; sand: the beach's; map: R metres to the
// shore, G depth, B sunlight, A how high the land around stands.
export function createWater({ env, map, ripple, foam, sand, landDist, wake = null }) {
  const land = new THREE.DataTexture(new Uint8Array(map), 1024, 1024, THREE.RGBAFormat); land.minFilter = land.magFilter = THREE.LinearFilter; land.needsUpdate = true;
  const u = { eye: uniform(new THREE.Vector3()), center: uniform(new THREE.Vector3()), wakeRect: uniform(new THREE.Vector4(0, 0, 1, 0)), hullA: uniform(new THREE.Vector4(0, 0, 0, 0)), hullB: uniform(new THREE.Vector4(0, 0, 0, 0)) }, time = env.u.time;
  const landAt = (xz, lod = null) => { const q = xz.sub(G0).div(GN), n = texture(land, q), t = lod === null ? n : n.level(lod), on = min(min(q.x, q.y), min(q.x.oneMinus(), q.y.oneMinus())); return select(on.greaterThan(0), t, vec4(1, 1, 1, 0)); };
  const wakeUv = (p) => p.sub(u.wakeRect.xy).div(u.wakeRect.z), wakeAt = (p) => { const n = texture(wake.texture, wakeUv(p)); wake.nodes.push(n); return n; };
  const wakeMask = (p) => { const q = wakeUv(p); return smoothstep(0, 0.06, min(min(q.x, q.y), min(q.x.oneMinus(), q.y.oneMinus()))).mul(u.wakeRect.w); };

  const soft = (h) => h.mul(0.9).div(abs(h).mul(1.1).add(1));      // small waves as they are, big ones held down

  // Rings around the eye, half a metre apart near it, out to the horizon.
  const radii = [0]; { let r = 0, s = 0.5; while (r < 40) { r += s; radii.push(r); } while (r < 5200) { s *= 1.085; r += s; radii.push(r); } }
  // Cut like a cake, so that the slices behind you are not drawn.
  const S = 144, CUTS = 8, pos = [0, 0, 0], ring = (i, j) => 1 + (i - 1) * S + (j % S);
  for (let i = 1; i < radii.length; i++) for (let j = 0; j < S; j++) { const a = (j / S) * Math.PI * 2; pos.push(Math.cos(a) * radii[i], 0, Math.sin(a) * radii[i]); }
  const place = new THREE.Float32BufferAttribute(pos, 3), slices = Array.from({ length: CUTS }, (_, k) => {
    const idx = [], from = k * S / CUTS, to = from + S / CUTS, g = new THREE.BufferGeometry(); g.setAttribute('position', place);
    for (let j = from; j < to; j++) idx.push(0, ring(1, j + 1), ring(1, j)); for (let i = 1; i < radii.length - 1; i++) for (let j = from; j < to; j++) { const a = ring(i, j), b = ring(i, j + 1), c = ring(i + 1, j), d = ring(i + 1, j + 1); idx.push(a, b, c, b, d, c); }
    g.setIndex(idx); g.userData.angle = (from + to) / S * Math.PI; return g;
  });

  // The swell at a vertex: where it moves to, and its normal.
  const base = attribute('position', 'vec3').add(u.center);
  const swell = (out) => Fn(() => {
    const p = base.xz, dist = length(p.sub(u.eye.xz)), calm = mix(CALM_MIN, 1, smoothstep(CALM_D0, CALM_D1, landAt(p, 0).r.mul(REACH))).toVar(), d = vec3(0).toVar(), n = vec4(0, 1, 0, 0).toVar();
    for (const w of WAVES) {
      const fade = smoothstep(w.f0, w.f1, dist).oneMinus().mul(calm), ph = p.x.mul(w.dx).add(p.y.mul(w.dz)).mul(w.k).sub(time.mul(w.w)), c = cos(ph).mul(fade).toVar(), s = sin(ph).mul(fade).toVar();
      d.addAssign(vec3(c.mul(w.dx * w.steep / w.k), s.mul(w.A), c.mul(w.dz * w.steep / w.k))); n.subAssign(vec4(c.mul(w.dx * w.k * w.A), s.mul(w.steep), c.mul(w.dz * w.k * w.A), s.mul(-w.steep)));
    }
    return out === 'move' ? d : n;
  })();
  const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
  mat.positionNode = Fn(() => { const p = base.add(swell('move')); return wake ? vec3(p.x, p.y.add(soft(wakeAt(p.xz).level(0).r).mul(wakeMask(p.xz))), p.z) : p; })();
  const vn = varying(swell('normal'), 'vSea');          // xyz normal, w crest

  mat.colorNode = Fn(() => {
    const P = positionWorld, toCam = cameraPosition.sub(P), dist = length(toCam), V = toCam.div(dist).toVar(), p = P.xz, crest = vn.w;
    // Ripples: layers of one wind-sea tile, each turned and drifting its own way, down to a hand's width close by.
    const tile = (scale, turn, vx, vz) => { const c = Math.cos(turn), s = Math.sin(turn), q = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))).div(scale).add(vec2(vx, vz).mul(time)), t = texture(ripple, q), g = t.xy.sub(0.502); return { slope: vec2(g.x.mul(c).add(g.y.mul(s)), g.y.mul(c).sub(g.x.mul(s))), h: t.z }; };
    const near = smoothstep(46, 6, dist), a = tile(19, 0.0, 0.021, 0.013), b = tile(7.3, 1.1, -0.034, 0.041), c = tile(71, -0.5, 0.006, -0.010), d = tile(2.6, 2.3, 0.07, -0.055);
    const slope = a.slope.mul(0.55).add(b.slope.mul(0.38)).add(c.slope.mul(0.42)).add(d.slope.mul(near.mul(0.26))).toVar();
    const foamIn = float(0).toVar();
    if (wake) { const wm = wakeMask(p), w0 = wakeAt(p), e = 0.28, hx = wakeAt(p.add(vec2(e, 0))).r, hz = wakeAt(p.add(vec2(0, e))).r; slope.addAssign(vec2(soft(hx).sub(soft(w0.r)), soft(hz).sub(soft(w0.r))).div(e).mul(wm)); foamIn.assign(w0.b.mul(wm)); }
    const N = normalize(vec3(vn.x.sub(slope.x), vn.y, vn.z.sub(slope.y))).toVar();

    const lm = landAt(p).toVar(), shore = lm.r.mul(REACH), sun = lm.b, cover = lm.a;
    // Far away the ripples are smaller than a pixel. On average they face the eye a little, so the sea stays darker than the sky.
    const far = smoothstep(40, 600, dist), ndv = max(dot(N, V), mix(0.05, 0.13, far)), F = pow(ndv.oneMinus(), 5).mul(0.98).add(0.02);

    // Under the surface: the bed, a little this side of where the eye points.
    const cosI = max(V.y, 0.04), sinR = sqrt(cosI.mul(cosI).oneMinus()).div(1.33), cosR = sqrt(sinR.mul(sinR).oneMinus()), d0 = lm.g.mul(DEPTH);
    const bed = p.sub(normalize(V.xz.add(1e-5)).mul(d0).mul(sinR.div(cosR))).add(N.xz.mul(d0.mul(0.6))).toVar(), depth = landAt(bed).g.mul(DEPTH);
    const patch = texture(ripple, bed.div(47)).z, grass = smoothstep(0.52, 0.72, patch).mul(smoothstep(1.2, 3.0, depth)), grain = texture(sand, bed.div(3.4)).rgb;
    const bedCol = mix(vec3(0.86, 0.80, 0.63).mul(grain.g.mul(0.75).add(0.57)), vec3(0.09, 0.20, 0.14).mul(grain.g.mul(1.1).add(0.4)), grass.mul(0.75));
    const c1 = texture(foam, bed.div(9.1).add(vec2(0.017, 0.011).mul(time))).b, c2 = texture(foam, bed.yx.div(11.7).sub(vec2(0.013, -0.019).mul(time))).b, ca = min(c1, c2), caust = ca.mul(ca).mul(5.5).sub(0.45).mul(exp(depth.mul(-0.48))).mul(smoothstep(0.1, 0.9, depth)).mul(smoothstep(90, 25, dist));
    // Water takes the red out first, then the green; what is left where it is deep is the sea's own blue.
    const path = depth.mul(float(1).add(float(1).div(max(cosR, 0.4)))), T = exp(vec3(-0.85, -0.21, -0.15).mul(path));
    const under = env.u.sky.mul(0.75).add(env.u.sun.mul(sun).mul(0.18)), body = bedCol.mul(T).mul(caust.mul(sun.mul(0.55).add(0.25)).add(1)).add(vec3(0.004, 0.058, 0.130).mul(T.oneMinus())).mul(under).toVar();
    // Light glowing through the crests that stand between you and the sun.
    const Lh = normalize(vec3(env.u.sunDir.x, 0, env.u.sunDir.z)), toward = pow(max(dot(V.negate(), Lh), 0), 3), lift = clamp(crest.mul(1.8).add(0.15), 0, 1);
    body.addAssign(vec3(0.022, 0.52, 0.40).mul(env.u.sunColor).mul(toward.mul(0.9).add(0.12)).mul(lift).mul(sun).mul(0.5));

    // Reflection: sky, or the rock and trees that stand around the water.
    const R0 = reflect(V.negate(), N), R = normalize(vec3(R0.x, abs(R0.y).add(0.03).add(far.mul(0.09)), R0.z)).toVar();
    const horizon = cover.mul(1.3), landK = smoothstep(horizon.sub(0.14), horizon.add(0.1), R.y).oneMinus().mul(smoothstep(0.03, 0.2, cover));
    const rock = mix(vec3(0.16, 0.22, 0.13), vec3(0.44, 0.42, 0.36), smoothstep(0.05, 0.6, R.y)).mul(env.u.sky.mul(1.1).add(env.u.sun.mul(sun).mul(0.3)));
    const col = mix(body, mix(env.skyAt(R, mix(float(2.5), float(5.5), smoothstep(5, 260, dist))).mul(0.9), rock, landK), F).toVar();
    // Sun glitter: sparks near you, a broad road of them far off. (Softer with distance, or they would flicker.)
    const nh = max(dot(N, normalize(V.add(env.u.sunDir))), 0), mid = smoothstep(4, 120, dist);
    const spec = pow(nh, mix(float(900), float(260), mid)).mul(mix(float(26), float(8.5), mid)).add(pow(nh, mix(float(160), float(90), far)).mul(1.6));
    col.addAssign(env.u.sunColor.mul(spec).mul(sun).mul(env.u.clear).mul(landK.mul(0.7).oneMinus()));
    // The hulls keep the light off the water under them.
    const under2 = (h) => { const q = p.sub(h.xy), s = sin(h.z), k = cos(h.z), x = q.x.mul(k).sub(q.y.mul(s)).div(0.72), z = q.x.mul(s).add(q.y.mul(k)).div(1.75); return exp(x.mul(x).add(z.mul(z)).pow(1.6).negate()).mul(h.w); };
    col.mulAssign(max(under2(u.hullA), under2(u.hullB)).mul(-0.62).add(1));

    // Foam: whitecaps on the crests, a line along the shore, the wake. It thins from solid white into lace.
    const l1 = texture(foam, p.div(8.7).add(slope.mul(0.012)).add(vec2(0.004, 0.003).mul(time))).r, l2 = texture(foam, p.yx.div(3.1).sub(vec2(0.006, -0.004).mul(time))).g, lace = l1.mul(0.72).add(l2.mul(0.34));
    const caps = smoothstep(0.40, 0.72, crest.add(a.h.sub(0.5).mul(0.55))).mul(0.85), wash = sin(shore.mul(1.6).sub(time.mul(1.5)).add(a.h.mul(5))).mul(0.5).add(0.5);
    const line = smoothstep(1.4, 0.1, shore).mul(wash.mul(0.5).add(0.25)).add(smoothstep(6.5, 0.8, shore).mul(wash).mul(0.34)), amount = clamp(max(max(caps, line), foamIn), 0, 0.86);
    const white = clamp(smoothstep(amount.oneMinus().mul(0.95), amount.oneMinus().mul(0.95).add(0.5), lace.add(amount.mul(0.22))).mul(smoothstep(0.02, 0.16, amount)), 0, 1).mul(mix(float(0.95), float(0.6), smoothstep(120, 500, dist)));
    const foamLit = env.u.sky.mul(1.05).add(env.u.sun.mul(sun).mul(max(dot(N, env.u.sunDir), 0).mul(0.7).add(0.22)));
    // Bubbles under it turn the water pale.
    col.addAssign(vec3(0.05, 0.30, 0.30).mul(under).mul(clamp(foamIn, 0, 1)).mul(0.55));
    return vec4(env.finish(mix(col, foamLit, white)), 1);
  })();
  const mesh = new THREE.Group(), cake = slices.map((g) => { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 5; mesh.add(m); return { m, x: Math.cos(g.userData.angle), z: Math.sin(g.userData.angle) }; });

  // ---------- the same swell on the CPU ----------
  const cam = { x: 0, z: 0 }, d = { x: 0, y: 0, z: 0 }, ss = THREE.MathUtils.smoothstep; let calm = 1;
  function move(x, z, t) {
    d.x = d.y = d.z = 0; const dist = Math.hypot(x - cam.x, z - cam.z);
    for (const w of WAVES) {
      const fade = (1 - ss(dist, w.f0, w.f1)) * calm; if (fade <= 0) continue;
      const ph = w.k * (w.dx * x + w.dz * z) - w.w * t, c = Math.cos(ph), h = (w.steep * fade) / w.k; d.x += w.dx * h * c; d.z += w.dz * h * c; d.y += w.A * fade * Math.sin(ph);
    }
    return d;
  }
  function heightAt(x, z, t) {
    // Undo the sideways shift of the waves with two fixed-point steps.
    calm = CALM_MIN + (1 - CALM_MIN) * ss(Math.min(40, landDist(x, z)), CALM_D0, CALM_D1); let px = x, pz = z;
    for (let i = 0; i < 2; i++) { move(px, pz, t); px = x - d.x; pz = z - d.z; } return move(px, pz, t).y;
  }
  return {
    mesh, uniforms: u, heightAt, t: 0,
    // eye: the head; crafts: the two jetskis, for their shade.
    // dir: where it looks, level; level: how level (1 to the horizon, 0 straight down or up).
    update(eye, crafts, dir, level) {
      // Slices within 65 degrees of the look, and half a slice; looking down brings in the ones at your sides, then all.
      const wide = level < 0.92 ? -1 : Math.cos(Math.asin(Math.min(1, 0.907 / level)) + Math.PI / 8);
      for (const c of cake) c.m.visible = c.x * dir.x + c.z * dir.z > wide;
      cam.x = eye.x; cam.z = eye.z; u.eye.value.copy(eye); u.center.value.set(Math.round(eye.x * 2) / 2, 0, Math.round(eye.z * 2) / 2); if (wake) u.wakeRect.value.set(wake.rect.x, wake.rect.y, wake.rect.z, 1);
      [u.hullA, u.hullB].forEach((h, i) => { const c = crafts[i]; h.value.set(c.x, c.z, c.yaw, Math.max(0, 1 - Math.max(0, c.y + 0.2 - heightAt(c.x, c.z, this.t)) * 0.8)); });
    },
  };
}

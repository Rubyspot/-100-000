// The breaking waves, the clear tropical sea around them and the sea floor
// under it, in three.js's node system (TSL), for WebGPU (and its WebGL2
// fallback).
//
// A wave is a long swell rolling toward the beach (+z). Its cross-section is
// looked up from a table of shapes: a soft swell, a steep green face, a lip
// pitching forward, a barrel whose lip lands in the flats, the collapse and a
// bore of whitewater (or, on the mellow level, a crumbling spill). Each column
// along the crest is at its own stage: the wave stands up over the reef,
// breaks at its peak and peels both ways at the level's speed, so a surfer
// going right stays on the green shoulder just ahead of the curl. The same
// table runs on the CPU, so the board rides the face you see.
//
// The water is see-through: you see the sand, the coral and the fish under it,
// tinted turquoise in the shallows and deep blue where it's deep, with the sky
// mirrored at grazing angles. Thin water (the lip, the barrel's ceiling) lets
// the sun through and glows. From under the surface you see the sky through a
// bright round window overhead and the surface mirrors the deep elsewhere.
import * as THREE from 'three/webgpu';
import {
  Fn, If, uniform, float, vec2, vec3, vec4, abs, min, max, mix, clamp, smoothstep, select, exp, pow, dot, normalize, cross, length,
  sin, cos, texture, positionGeometry, positionWorld, cameraPosition, varyingProperty, equirectUV, reflect, faceDirection, time,
} from 'three/tsl';
import { makeDetailTexture } from './ripples.js';
import { bedY } from './terrain.js';
import { createWater } from '../water/index.js';
import { SUN_DIR, SUN_COLOR, HAZE } from './sky.js';
export { bedY };

export const X_BACK = -34, X_FRONT = 34;
export const BREAK_Z = 0;
const N = 160, ROWS = 81, B_MAX = 2, WAVES = 3;

// The levels: wave height, how fast the break peels, and how it breaks.
export const LEVELS = {
  mellow: { name: 'Mellow', h: 1.3, c: 5.6, peel: 4.2, spill: true, note: 'Knee-to-waist high, crumbly and slow. Learn to stand up.' },
  classic: { name: 'Classic', h: 2.2, c: 6.6, peel: 6.0, spill: false, note: 'Head high and peeling. Trim and carve.' },
  big: { name: 'Big Barrel', h: 3.2, c: 7.4, peel: 7.6, spill: false, note: 'Overhead, hollow and fast. Get barreled.' },
};

// ---------- the shapes (x forward toward the beach, y in wave heights) ----------
const BACK = [[-34, 0], [-24, 0.02], [-16, 0.12], [-10, 0.34], [-6, 0.62], [-3, 0.86], [-1.2, 0.97]];
const FRONT = [[12, -0.035], [20, -0.01], [34, 0]];
const KEYS = [
  { b: 0, pts: [[-34, 0], [-22, 0.01], [-14, 0.07], [-8, 0.25], [-4, 0.45], [0, 0.55], [4, 0.45], [8, 0.25], [14, 0.06], [22, 0.0], [34, 0]] },
  { b: 0.5, pts: [...BACK, [0, 1.0], [0.8, 0.9], [1.4, 0.66], [2.0, 0.38], [2.9, 0.16], [4.3, 0.04], [6.5, -0.02], ...FRONT] },
  { b: 0.75, pts: [...BACK, [0, 1.06], [1.1, 1.1], [2.1, 1.02], [2.7, 0.86], [2.6, 0.76], [2.0, 0.78], [1.3, 0.7], [0.95, 0.5], [1.05, 0.28], [1.7, 0.1], [3.2, 0.02], [6, -0.03], ...FRONT] },
  { b: 1.0, pts: [...BACK, [0, 1.05], [1.5, 1.12], [3.2, 0.98], [4.5, 0.6], [5.1, 0.16], [5.0, 0.04], [4.5, 0.18], [3.8, 0.5], [2.8, 0.74], [1.7, 0.78], [0.9, 0.56], [0.85, 0.3], [1.4, 0.1], [2.8, 0.0], [4.2, -0.05], [6.5, 0.02], [9, 0.0], ...FRONT] },
  { b: 1.35, pts: [...BACK.slice(0, 5), [-4, 0.66], [-1.5, 0.8], [0.5, 0.86], [2.2, 0.82], [4, 0.6], [5.8, 0.36], [7.6, 0.14], [9.5, 0.03], ...FRONT] },
  { b: 2.0, pts: [[-34, 0], [-20, 0.0], [-10, 0.06], [-5, 0.2], [-2, 0.4], [0, 0.48], [1.6, 0.46], [3.2, 0.34], [5, 0.15], [7.5, 0.04], [11, 0.0], [20, -0.005], [34, 0]] },
];

function catmull(pts, per) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}
// Resampled to N points, closer together near the crest, where the lip curls.
function resample(poly) {
  const wgt = (x) => 1 + 3 * Math.exp(-(((x - 1.5) / 6) ** 2));
  const acc = [0];
  for (let i = 1; i < poly.length; i++) {
    const [ax, ay] = poly[i - 1], [bx, by] = poly[i];
    acc.push(acc[i - 1] + Math.hypot(bx - ax, (by - ay) * 2.6) * wgt((ax + bx) / 2));
  }
  const total = acc[acc.length - 1], out = new Float32Array(N * 2);
  let j = 0;
  for (let i = 0; i < N; i++) {
    const s = (i / (N - 1)) * total;
    while (j < acc.length - 2 && acc[j + 1] < s) j++;
    const t = (s - acc[j]) / Math.max(1e-6, acc[j + 1] - acc[j]);
    out[i * 2] = poly[j][0] + (poly[j + 1][0] - poly[j][0]) * t;
    out[i * 2 + 1] = poly[j][1] + (poly[j + 1][1] - poly[j][1]) * t;
  }
  return out;
}
// How thin the water is at each point (where the curve comes back near itself).
function thinness(row) {
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const xi = row[i * 2], yi = row[i * 2 + 1] * 2.6;
    if (xi < -4 || xi > 9) continue;
    let best = 9;
    for (let j = 0; j < N; j++) {
      if (Math.abs(j - i) < 10) continue;
      const d = Math.hypot(row[j * 2] - xi, row[j * 2 + 1] * 2.6 - yi);
      if (d < best) best = d;
    }
    out[i] = 1 - THREE.MathUtils.smoothstep(best, 0.25, 2.4);
  }
  return out;
}
// The wave as a heightfield (for the shared water): for each stage, the
// lowest crossing of the cross-section at each X, on a regular grid. Where the
// lip curls over, that is the face under it; the lip itself is drawn by the
// wave mesh (see `over` below).
const M = 272;
const X_OF = (m) => X_BACK + (m / (M - 1)) * (X_FRONT - X_BACK);
function lowerEnvelope(row) {
  const out = new Float32Array(M);
  for (let m = 0; m < M; m++) {
    const X = X_OF(m);
    let best = Infinity;
    for (let i = 0; i < N - 1; i++) {
      const xa = row[i * 2], xb = row[(i + 1) * 2];
      if ((X < xa && X < xb) || (X > xa && X > xb)) continue;
      const t = xb === xa ? 0 : (X - xa) / (xb - xa);
      const y = row[i * 2 + 1] + (row[(i + 1) * 2 + 1] - row[i * 2 + 1]) * t;
      if (y < best) best = y;
    }
    out[m] = best === Infinity ? 0 : best;
  }
  return out;
}
function envAt(env, X) {
  const f = ((X - X_BACK) / (X_FRONT - X_BACK)) * (M - 1);
  if (f <= 0 || f >= M - 1) return 0;
  const i = Math.floor(f), t = f - i;
  return env[i] + (env[i + 1] - env[i]) * t;
}
function buildTable() {
  const keyRows = KEYS.map((k) => ({ b: k.b, row: resample(catmull(k.pts, 10)) }));
  const table = new Float32Array(ROWS * N * 4);
  const heights = new Float32Array(ROWS * M);
  for (let r = 0; r < ROWS; r++) {
    const b = (r / (ROWS - 1)) * B_MAX;
    let k = 0;
    while (k < keyRows.length - 2 && keyRows[k + 1].b < b) k++;
    const A = keyRows[k], B = keyRows[k + 1];
    let t = THREE.MathUtils.clamp((b - A.b) / (B.b - A.b), 0, 1);
    t = t * t * (3 - 2 * t);
    const row = new Float32Array(N * 2);
    for (let i = 0; i < N * 2; i++) row[i] = A.row[i] + (B.row[i] - A.row[i]) * t;
    const thin = thinness(row);
    const env = lowerEnvelope(row);
    heights.set(env, r * M);
    for (let i = 0; i < N; i++) {
      table[(r * N + i) * 4] = row[i * 2];
      table[(r * N + i) * 4 + 1] = row[i * 2 + 1];
      table[(r * N + i) * 4 + 2] = thin[i];
      // 1 where this point is above the heightfield: the lip, curling over.
      table[(r * N + i) * 4 + 3] = row[i * 2 + 1] > envAt(env, row[i * 2]) + 0.03 ? 1 : 0;
    }
  }
  return { table, heights };
}

// ---------- stage of each column along the crest (CPU and GPU alike) ----------
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
export function stageAt(w, x) {
  const ax = Math.abs(x - w.xPeak);
  if (w.peel <= 0) return w.pre * (1 - 0.4 * sstep(0, 90, ax));
  const d = ax - w.peel;
  if (d > 0) return 0.5 * (1 - 0.38 * sstep(0, 90, d));
  const q = -d;
  if (w.spill) return Math.min(B_MAX, 1.25 + 0.75 * q / 40);
  return q < 7 ? 0.55 + 0.45 * q / 7 : q < 21 ? 1 + 0.35 * (q - 7) / 14 : Math.min(B_MAX, 1.35 + 0.65 * (q - 21) / 30);
}
export function ampAt(w, x, b) {
  const ax = Math.abs(x - w.xPeak);
  return w.fade * (1 - sstep(80, 210, ax)) * (b > 1.35 ? 1 - 0.4 * (b - 1.35) / 0.65 : 1);
}

// Small swell everywhere (direction in degrees, 90 = toward the beach; wavelength; amplitude; steepness).
const CHOP = [[84, 41, 0.14, 0.10], [104, 23, 0.09, 0.12], [62, 12, 0.045, 0.12], [128, 6.5, 0.022, 0.10], [40, 3.6, 0.011, 0.07]]
  .map(([deg, L, A, st]) => { const a = THREE.MathUtils.degToRad(deg), k = (2 * Math.PI) / L; return { dx: Math.cos(a), dz: Math.sin(a), k, w: Math.sqrt(9.81 * k), A, st }; });

// ---------- the sea floor (terrain.js has the JS twin) ----------
const bedYNode = Fn(([x, z]) => {
  const off = float(-16).add(smoothstep(-110, -30, z).mul(13.2));
  const lagoon = smoothstep(30, 70, z).mul(-0.9);
  const beach = smoothstep(150, 205, z.sub(x.mul(x).mul(0.00045))).mul(4.2);
  const ripple = sin(x.mul(0.07).add(z.mul(0.05))).mul(sin(x.mul(0.031).sub(z.mul(0.08)))).mul(0.25);
  return off.add(lagoon).add(beach).add(ripple);
});

export function createSea({ sky, level = LEVELS.classic, renderer = null, shared = true, seabed = null }) {
  const detail = makeDetailTexture();
  const { table, heights } = buildTable();
  const half = new Uint16Array(ROWS * N * 4);
  for (let i = 0; i < ROWS * N * 4; i++) half[i] = THREE.DataUtils.toHalfFloat(table[i]);
  const hHalf = new Uint16Array(ROWS * M);
  for (let i = 0; i < ROWS * M; i++) hHalf[i] = THREE.DataUtils.toHalfFloat(heights[i]);
  const heightTex = new THREE.DataTexture(hHalf, M, ROWS, THREE.RedFormat, THREE.HalfFloatType);
  heightTex.minFilter = heightTex.magFilter = THREE.LinearFilter;
  heightTex.needsUpdate = true;
  const profile = new THREE.DataTexture(half, N, ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
  profile.minFilter = profile.magFilter = THREE.LinearFilter;
  profile.needsUpdate = true;

  const uCam = uniform(new THREE.Vector3());
  const uUnder = uniform(0);       // 1 while the eyes are under the surface
  const sunDir = sky.sun;

  // Swell and chop at a point (rest position p.xz), calmed by `calm`.
  const chop = (p, calm) => {
    let d = vec3(0), n = vec2(0);
    for (const w of CHOP) {
      const ph = dot(vec2(w.dx, w.dz), p).mul(w.k).sub(time.mul(w.w));
      const c = cos(ph), s = sin(ph);
      d = d.add(vec3(c.mul(w.dx * w.st / w.k), s.mul(w.A), c.mul(w.dz * w.st / w.k)).mul(calm));
      n = n.add(vec2(w.dx, w.dz).mul(c.mul(-w.k * w.A)).mul(calm));
    }
    return { d, n };
  };

  // Shared shading. N: surface normal; foam 0..1; thin 0..1; lift 0..1 (upper face).
  const shade = Fn(([Nb, foamIn, thin, lift]) => {
    const toCam = cameraPosition.sub(positionWorld);
    const dist = length(toCam);
    const V = toCam.div(dist);
    const p = positionWorld.xz;
    const d1 = texture(detail, p.div(13).add(vec2(0.021, 0.013).mul(time)).add(vec2(0, positionWorld.y.mul(0.07))));
    const d2 = texture(detail, p.div(4.7).add(vec2(-0.034, 0.041).mul(time)).add(vec2(0, positionWorld.y.mul(0.17))));
    const d3 = texture(detail, p.div(53).add(vec2(0.006, -0.01).mul(time)));
    const slope = d1.xy.sub(0.5).mul(0.5).add(d2.xy.sub(0.5).mul(0.32)).add(d3.xy.sub(0.5).mul(0.36));
    const Nn = normalize(Nb).toVar();
    const T = normalize(cross(Nn, vec3(0, 0, 1)).add(vec3(1e-4)));
    const B = cross(T, Nn);
    const Nr = normalize(Nn.sub(T.mul(slope.x.mul(0.9))).sub(B.mul(slope.y.mul(0.9)))).toVar();
    const under = uUnder.greaterThan(0.5);
    // Seen from below, the normal faces down.
    If(under, () => { Nr.assign(Nr.negate()); });
    const far = smoothstep(40, 600, dist);
    const ndv = max(dot(Nr, V), mix(0.05, 0.13, far));
    const F = float(0.02).add(pow(float(1).sub(ndv), 5).mul(0.98)).toVar();

    // How deep the water is under this point, and how much of the floor shows through.
    const depth = max(positionWorld.y.sub(bedYNode(positionWorld.x, positionWorld.z)), 0.0);
    const path = depth.mul(float(1).add(float(1).div(max(V.y, 0.25))));
    const trans = exp(path.mul(-0.075)).mul(float(1).sub(thin.mul(0).add(lift.mul(0.55)))).toVar();
    // Water's own colour: turquoise over sand, deep blue over the deep.
    const shallow = exp(depth.mul(-0.12));
    const body = mix(vec3(0.004, 0.07, 0.18), vec3(0.03, 0.36, 0.56), shallow).toVar();
    // The sun through the wave: the lip and the upper face glow green-turquoise.
    const Lh = normalize(vec3(sunDir.x, 0, sunDir.z));
    const behind = pow(max(dot(V.negate(), Lh), 0), 2);
    body.addAssign(vec3(0.1, 0.85, 0.62).mul(thin.mul(behind.mul(1.3).add(0.3)).add(lift.mul(behind.mul(0.5).add(0.15)))).mul(0.55));

    const R = reflect(V.negate(), Nr).toVar();
    R.y.assign(abs(R.y).add(0.02).add(far.mul(0.08)));
    const refl = texture(sky.texture, equirectUV(normalize(R))).rgb;
    const Hh = normalize(V.add(sunDir));
    const nh = max(dot(Nr, Hh), 0);
    const spec = pow(nh, mix(1600, 600, far)).mul(mix(38, 14, far)).add(pow(nh, 180).mul(0.9));

    const col = vec3(0).toVar();
    const alpha = float(1).toVar();
    If(under, () => {
      // From below: the sky through Snell's window, the deep mirrored outside it.
      const cosI = dot(Nr.negate(), V.negate());
      const window = smoothstep(0.62, 0.7, cosI);
      col.assign(mix(vec3(0.02, 0.22, 0.32), refl.mul(1.2).add(vec3(1, 0.97, 0.9).mul(spec.mul(0.3))), window));
      alpha.assign(1);
    }).Else(() => {
      // Above: the floor shows through (alpha), tinted by the water, the sky
      // mirrored on top, glitter from the sun.
      const keep = trans.mul(float(1).sub(F));
      const c = body.mul(float(1).sub(trans)).mul(float(1).sub(F)).add(refl.mul(F)).add(vec3(1, 0.96, 0.88).mul(spec));
      alpha.assign(clamp(float(1).sub(keep), 0.02, 1));
      col.assign(c.div(alpha));
    });

    // Foam: lacy where it thins out, solid in the whitewater.
    const fn = d1.z.mul(0.65).add(d2.z.mul(0.55)).add(texture(detail, p.div(1.9).sub(time.mul(vec2(0.05, 0.08)))).z.mul(0.4));
    const foam = smoothstep(0.3, 0.8, foamIn.mul(fn.mul(0.8).add(0.5)));
    const ndl = max(dot(Nb, sunDir), 0);
    const foamLit = vec3(0.78, 0.86, 0.95).add(vec3(1, 0.96, 0.88).mul(ndl.mul(0.5).add(0.25)));
    col.assign(mix(col, foamLit, foam));
    alpha.assign(max(alpha, foam));
    // Haze far out.
    const hz = float(1).sub(exp(dist.mul(-0.0009)));
    col.assign(mix(col, vec3(0.74, 0.86, 0.95), hz));
    return vec4(col, alpha);
  });

  const waves = [];
  const group = new THREE.Group();
  const wres = [];
  // Per-wave TSL: the stage of each column, the shape, the heightfield.
  function waveFns(u) {
    const stage = Fn(([x]) => {
      const ax = abs(x.sub(u.peak));
      const before = u.pre.mul(float(1).sub(smoothstep(0, 90, ax).mul(0.4)));
      const d = ax.sub(u.peel);
      const shoulder = float(0.5).mul(float(1).sub(smoothstep(0, 90, d).mul(0.38)));
      const q = d.negate();
      const plunge = select(q.lessThan(7), q.div(7).mul(0.45).add(0.55), select(q.lessThan(21), q.sub(7).div(14).mul(0.35).add(1), min(B_MAX, q.sub(21).div(30).mul(0.65).add(1.35))));
      const spillB = min(B_MAX, q.div(40).mul(0.75).add(1.25));
      const broken = select(u.spill.greaterThan(0.5), spillB, plunge);
      return select(u.peel.lessThanEqual(0), before, select(d.greaterThan(0), shoulder, broken));
    });
    const ampOf = (x, b) => u.fade.mul(float(1).sub(smoothstep(80, 210, abs(x.sub(u.peak))))).mul(select(b.greaterThan(1.35), float(1).sub(b.sub(1.35).div(0.65).mul(0.4)), float(1)));
    const rowV = (b) => b.div(B_MAX).mul(ROWS - 1).add(0.5).div(ROWS);
    // The cross-section point uu (0..1 along it) of column x: (x, y, z, thin), and its lip mask.
    const waveAt = Fn(([x, uu]) => {
      const b = stage(x);
      const a = ampOf(x, b);
      const s = texture(profile, vec2(uu.mul(N - 1).add(0.5).div(N), rowV(b))).level(0);
      const k = mix(0.55, 1.0, a);
      return vec4(x, s.y.mul(u.h).mul(a), u.z.add(s.x.mul(k)), s.z.mul(a));
    });
    const maskAt = (x, uu) => texture(profile, vec2(uu.mul(N - 1).add(0.5).div(N), rowV(stage(x)))).level(0).w;
    // The water's height from this wave at world xz (no overhang: the face under the lip).
    const heightNode = (xz) => {
      const x = xz.x, b = stage(x), a = ampOf(x, b), k = mix(0.55, 1.0, a);
      const Xs = xz.y.sub(u.z).div(k);
      const inside = Xs.greaterThan(X_BACK).and(Xs.lessThan(X_FRONT));
      const h = texture(heightTex, vec2(Xs.sub(X_BACK).div(X_FRONT - X_BACK).mul(M - 1).add(0.5).div(M), rowV(b))).level(0).r;
      return select(inside, h.mul(u.h).mul(a), float(0));
    };
    // Whitewater on the water: the bore in front of the broken part, the trail behind it.
    const foamNode = (p0, y, res) => {
      const b = stage(p0.x), xr = p0.y.sub(u.z), hgt = y.div(u.h);
      const bore = smoothstep(0.92, 1.3, b).mul(smoothstep(-4, 0, xr)).mul(float(1).sub(smoothstep(7, 12, xr)));
      const trail = smoothstep(1.05, 1.7, b).mul(smoothstep(-32, -1, xr)).mul(select(xr.lessThan(2), float(0.75), float(0)));
      const spill = smoothstep(0.42, 0.55, b).mul(smoothstep(0.85, 0.98, hgt)).mul(0.4);
      const back = u.z.add(X_BACK).sub(p0.y);
      const residue = res.mul(smoothstep(0, 4, back)).mul(exp(back.div(-40))).mul(0.6);
      return clamp(bore.add(trail).add(spill), 0, 1).mul(clamp(hgt.mul(4).add(0.4), 0, 1)).add(residue);
    };
    return { stage, waveAt, maskAt, heightNode, foamNode };
  }

  const uniformsList = [];
  for (let wi = 0; wi < WAVES; wi++) {
    uniformsList.push({ meshX: uniform(0), z: uniform(-1e5), peak: uniform(0), peel: uniform(0), pre: uniform(0), fade: uniform(0), h: uniform(level.h), spill: uniform(level.spill ? 1 : 0) });
    wres.push(uniform(0));
  }
  const fns = uniformsList.map(waveFns);

  // ---------- the sea round the waves ----------
  let water = null;
  if (shared) {
    // The shared photoreal water, with the waves' heightfield in it and the
    // reef refracted from the seabed maps. The wave meshes add only the lips.
    water = createWater({
      renderer, quality: 'quest',
      waves: { swells: [{ dir: [0.1, 1], length: 38, height: 0.26, steepness: 0.32 }, { dir: [-0.45, 1], length: 21, height: 0.14, steepness: 0.35 }], chop: { wind: 4.5, dir: [0.5, 1] } },
      seabed,
      sun: { direction: SUN_DIR, color: SUN_COLOR, intensity: 3 },
      sky: { envMap: sky.texture, fogColor: HAZE, fogDensity: 0.0009 },
      // Blue, as in the jetski race (Ilia, Dec 27): red goes first, then green; the deep is the sea's own blue.
      colors: { deep: new THREE.Color(0.004, 0.058, 0.13), shallow: new THREE.Color(0.02, 0.2, 0.42) },
      extraHeight: {
        node: (xz) => { let h = float(0); for (const f of fns) h = h.add(f.heightNode(xz)); return h; },
        js: (x, z) => extraJs(x, z),
      },
      extraColor: ({ position, p0, foam }) => {
        let f = float(0);
        for (let i = 0; i < WAVES; i++) f = f.add(fns[i].foamNode(p0, position.y, wres[i]));
        return vec3(0.85, 0.9, 0.95).mul(clamp(f, 0, 0.9)).mul(float(1).sub(foam));
      },
    });
    water.uniforms.absorb.value.set(1.1, 0.3, 0.17);
    water.mesh.renderOrder = 0;
    group.add(water.mesh);
  }

  // ---------- the wave meshes ----------
  const cols = [];
  { let x = 0, s = 0.8; cols.push(0); while (x < 220) { x += s; if (x > 26) s *= 1.07; cols.push(x); cols.unshift(-x); } }
  const waveGeo = new THREE.BufferGeometry();
  {
    const pos = new Float32Array(cols.length * N * 3);
    for (let c = 0; c < cols.length; c++) for (let i = 0; i < N; i++) { const k = (c * N + i) * 3; pos[k] = cols[c]; pos[k + 1] = i / (N - 1); }
    const idx = [];
    for (let c = 0; c < cols.length - 1; c++) for (let i = 0; i < N - 1; i++) { const a = c * N + i; idx.push(a, a + 1, a + N, a + 1, a + N + 1, a + N); }
    waveGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    waveGeo.setIndex(idx);
    waveGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  }
  const SPAN = cols[cols.length - 1] - 2;

  for (let wi = 0; wi < WAVES; wi++) {
    const u = uniformsList[wi], { stage, waveAt, maskAt } = fns[wi];
    const vN = varyingProperty('vec3', 'vN'), vFoam = varyingProperty('float', 'vFoam'), vThin = varyingProperty('float', 'vThin'), vLift = varyingProperty('float', 'vLift'), vMask = varyingProperty('float', 'vMask');
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: !shared, side: THREE.DoubleSide, depthWrite: true });
    mat.positionNode = Fn(() => {
      const x = u.meshX.add(positionGeometry.x), uu = positionGeometry.y;
      const P = waveAt(x, uu), Px = waveAt(x.add(0.6), uu), Pu = waveAt(x, uu.add(1 / (N - 1)));
      const n = normalize(cross(Pu.xyz.sub(P.xyz), Px.xyz.sub(P.xyz))).toVar();
      If(length(Pu.xyz.sub(P.xyz)).lessThan(1e-4), () => { n.assign(vec3(0, 1, 0)); });
      const face = clamp(float(1).sub(n.y), 0, 1);
      const c = chop(vec2(x, P.z), mix(1.0, 0.35, face).mul(shared ? 0 : 1));
      const b = stage(x);
      const xr = P.z.sub(u.z), hgt = P.y.div(u.h);
      vN.assign(normalize(n.add(vec3(c.n.x, 0, c.n.y).mul(n.y))));
      vThin.assign(P.w);
      vMask.assign(shared ? maskAt(x, uu) : float(1));
      vLift.assign(clamp(hgt.mul(1.4).sub(0.3), 0, 1).mul(smoothstep(-2, 1.5, xr)).mul(float(1).sub(smoothstep(0.9, 1.3, b))));
      const bore = smoothstep(0.92, 1.3, b).mul(smoothstep(-4, 0, xr)).mul(float(1).sub(smoothstep(7, 12, xr)));
      const trail = smoothstep(1.05, 1.7, b).mul(smoothstep(-32, -1, xr)).mul(select(xr.lessThan(2), float(0.75), float(0)));
      const lipEdge = P.w.mul(smoothstep(0.62, 0.95, b)).mul(0.7);
      const spill = smoothstep(0.42, 0.55, b).mul(smoothstep(0.85, 0.98, hgt)).mul(0.4);
      vFoam.assign(clamp(bore.add(trail).add(lipEdge).add(spill), 0, 1).mul(clamp(hgt.mul(4).add(0.4), 0, 1)));
      return P.xyz.add(c.d);
    })();
    const sh = shade(vN, vFoam, vThin, vLift);
    if (shared) {
      // Only the lip, opaque: what shows through thin water is the lit turquoise behind it.
      mat.colorNode = sh.rgb.mul(sh.a).add(vec3(0.04, 0.36, 0.55).mul(float(1).sub(sh.a)));
      // Cut away near the eyes, so riding in the curl you see the tube round you, not the inside of the lip.
      mat.opacityNode = vMask.mul(smoothstep(1.4, 2.6, length(positionWorld.sub(cameraPosition))));
      mat.alphaTest = 0.5;
    } else {
      mat.colorNode = sh.rgb;
      mat.opacityNode = sh.a;
    }
    const mesh = new THREE.Mesh(waveGeo, mat);
    mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 2;
    group.add(mesh);
    waves.push({ i: wi, mesh, u, active: false, t0: 0, z0: 0, xPeak: 0, tBreak: 0, z: -999, peel: 0, pre: 0, fade: 0, h: level.h, spill: level.spill, broke: false });
  }

  // The stand-in sea (?water=own): a polar grid round the eyes, hidden where a wave mesh is.
  const seaPos = uniform(new THREE.Vector3());
  if (!shared) {
    const radii = [0];
    { let r = 0, s = 0.6; while (r < 40) { r += s; radii.push(r); } while (r < 3600) { s *= 1.07; r += s; radii.push(r); } }
    const SEG = 128;
    const seaGeo = new THREE.BufferGeometry();
    {
      const v = [0, 0, 0];
      for (let i = 1; i < radii.length; i++) for (let j = 0; j < SEG; j++) { const a = (j / SEG) * Math.PI * 2; v.push(Math.cos(a) * radii[i], 0, Math.sin(a) * radii[i]); }
      const idx = [], ring = (i, j) => 1 + (i - 1) * SEG + (j % SEG);
      for (let j = 0; j < SEG; j++) idx.push(0, ring(1, j + 1), ring(1, j));
      for (let i = 1; i < radii.length - 1; i++) for (let j = 0; j < SEG; j++) { const a = ring(i, j), b = ring(i, j + 1), c = ring(i + 1, j), d = ring(i + 1, j + 1); idx.push(a, b, c, b, d, c); }
      seaGeo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      seaGeo.setIndex(idx);
      seaGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    }
    const wz = uniformsList.map((u) => u.z), wx = uniformsList.map((u) => u.meshX);
    const sN = varyingProperty('vec3', 'sN'), sRest = varyingProperty('vec2', 'sRest');
    const seaMat = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: true });
    seaMat.positionNode = Fn(() => {
      const p = positionGeometry.add(seaPos).toVar();
      sRest.assign(p.xz);
      const dist = length(p.xz.sub(uCam.xz));
      const c = chop(p.xz, float(1).sub(smoothstep(300, 900, dist)));
      sN.assign(normalize(vec3(c.n.x, 1, c.n.y)));
      return p.add(c.d);
    })();
    const seaShade = Fn(() => {
      let inWave = float(0);
      for (let i = 0; i < WAVES; i++) {
        inWave = max(inWave, select(abs(sRest.y.sub(wz[i])).lessThan(X_FRONT - 0.8).and(abs(sRest.x.sub(wx[i])).lessThan(SPAN)), float(1), float(0)));
      }
      let foam = float(0);
      for (let i = 0; i < WAVES; i++) {
        const back = wz[i].add(X_BACK).sub(sRest.y);
        foam = foam.add(wres[i].mul(smoothstep(0, 4, back)).mul(exp(back.div(-40))).mul(0.6));
      }
      const s2 = shade(sN, clamp(foam, 0, 0.8), float(0), float(0));
      return vec4(s2.rgb, select(inWave.greaterThan(0.5), float(0), s2.a));
    })();
    seaMat.colorNode = seaShade.rgb;
    seaMat.opacityNode = seaShade.a;
    seaMat.alphaTest = 0.005;
    const sea = new THREE.Mesh(seaGeo, seaMat);
    sea.frustumCulled = false; sea.renderOrder = 1;
    group.add(sea);
  }

  // ---------- CPU ----------
  // The ridden surface: the heightfield at the unbroken shape (stage up to 0.5).
  function rowHeight(b, X) {
    const f = (Math.min(b, 0.5) / B_MAX) * (ROWS - 1), r0 = Math.floor(f), t = f - r0;
    const g = ((X - X_BACK) / (X_FRONT - X_BACK)) * (M - 1);
    if (g <= 0 || g >= M - 1) return 0;
    const i = Math.floor(g), s = g - i;
    const r1 = Math.min(ROWS - 1, r0 + 1);
    const a0 = heights[r0 * M + i] + (heights[r0 * M + i + 1] - heights[r0 * M + i]) * s;
    const a1 = heights[r1 * M + i] + (heights[r1 * M + i + 1] - heights[r1 * M + i]) * s;
    return a0 + (a1 - a0) * t;
  }
  // The drawn heightfield (any stage), for the shared water's CPU twin.
  function envHeight(b, X) {
    const f = (Math.min(b, B_MAX) / B_MAX) * (ROWS - 1), r0 = Math.min(ROWS - 2, Math.floor(f)), t = f - r0;
    const g = ((X - X_BACK) / (X_FRONT - X_BACK)) * (M - 1);
    if (g <= 0 || g >= M - 1) return 0;
    const i = Math.floor(g), s = g - i;
    const a0 = heights[r0 * M + i] + (heights[r0 * M + i + 1] - heights[r0 * M + i]) * s;
    const a1 = heights[(r0 + 1) * M + i] + (heights[(r0 + 1) * M + i + 1] - heights[(r0 + 1) * M + i]) * s;
    return a0 + (a1 - a0) * t;
  }
  function extraJs(x, z) {
    let y = 0;
    for (const w of waves) {
      if (!w.active) continue;
      const b = stageAt(w, x), amp = ampAt(w, x, b), k = 0.55 + 0.45 * amp;
      const Xs = (z - w.z) / k;
      if (Xs <= X_BACK || Xs >= X_FRONT) continue;
      y += envHeight(b, Xs) * w.h * amp;
    }
    return y;
  }
  let t = 0;
  function chopAt(x, z) {
    let y = 0;
    for (const w of CHOP) y += w.A * Math.sin(w.k * (w.dx * x + w.dz * z) - w.w * t);
    return y;
  }
  const sample = { y: 0, slope: 0, b: 0, amp: 0, hFrac: 0 };
  function surfaceOn(w, x, X) {
    const b = stageAt(w, x), amp = ampAt(w, x, b), k = 0.55 + 0.45 * amp;
    const Xs = X / k;
    const y = rowHeight(b, Xs) * w.h * amp, y2 = rowHeight(b, Xs + 0.25) * w.h * amp;
    sample.y = y; sample.slope = (y2 - y) / (0.25 * k); sample.b = b; sample.amp = amp; sample.hFrac = y / (w.h || 1);
    return sample;
  }
  // The water's clock, set at the start of a frame so the board sits on this frame's surface.
  function setTime(now) { if (water) water.uniforms.time.value = now; }
  function heightAt(x, z) {
    if (water) return water.heightAt(x, z);
    let y = chopAt(x, z);
    for (const w of waves) {
      if (!w.active) continue;
      const X = z - w.z;
      if (X < X_BACK || X > X_FRONT) continue;
      y += surfaceOn(w, x, X).y;
    }
    return y;
  }
  function spawn(now, { xPeak = 0, lead = 80 } = {}) {
    const w = waves.find((v) => !v.active) || waves.reduce((a, b) => (a.z > b.z ? a : b));
    Object.assign(w, { active: true, t0: now, z0: BREAK_Z - lead, xPeak, h: level.h, spill: level.spill, tBreak: now + lead / level.c, z: BREAK_Z - lead, peel: 0, pre: 0, fade: 0, broke: false, crashed: false });
    w.u.h.value = level.h; w.u.spill.value = level.spill ? 1 : 0;
    w.mesh.visible = true;
    return w;
  }
  function setLevel(l) { level = l; }
  const fw = { time: 0, head: null };
  function update(camPos, now, head = null) {
    t = now;
    uCam.value.copy(camPos);
    seaPos.value.set(Math.round(camPos.x / 0.6) * 0.6, 0, Math.round(camPos.z / 0.6) * 0.6);
    const meshX = Math.round(camPos.x / 0.7) * 0.7;
    for (const w of waves) {
      if (!w.active) { w.u.z.value = -1e5; w.u.fade.value = 0; wres[w.i].value = 0; continue; }
      w.z = w.z0 + level.c * (now - w.t0);
      w.peel = Math.max(0, level.peel * (now - w.tBreak));
      w.broke = now >= w.tBreak;
      w.pre = 0.5 * sstep(BREAK_Z - 120, BREAK_Z, w.z);
      w.fade = sstep(w.z0, w.z0 + 45, w.z) * (1 - sstep(BREAK_Z + 105, BREAK_Z + 165, w.z));
      if (w.z > BREAK_Z + 170) { w.active = false; w.mesh.visible = false; w.u.z.value = -1e5; w.u.fade.value = 0; continue; }
      const u = w.u;
      u.meshX.value = meshX; u.z.value = w.z; u.peak.value = w.xPeak; u.peel.value = w.broke ? Math.max(0.001, w.peel) : 0; u.pre.value = w.pre; u.fade.value = w.fade;
      wres[w.i].value = w.broke ? Math.min(1, (now - w.tBreak) / 4) * w.fade : 0;
    }
    if (water) { fw.time = now; fw.head = head; water.update(fw); }
  }

  return {
    group, waves, detail, uUnder, bedYNode, water,
    get level() { return level; },
    spawn, update, setTime, heightAt, surfaceOn, setLevel, stageAt, ampAt,
  };
}

// Shared water for the jetski and surf games. Interface: README.md here (and
// project memory, webgpu-water).
//
// How it works:
// - Swell: a sum of Gerstner waves (at most 8 on Quest, 12 on 'high'). They
//   are analytic, so heightAt() and sample() on the CPU give what the GPU
//   draws. The vertices carry the displacement; the normal and the crest
//   foam are worked out again for every pixel from the same waves, so far
//   water keeps its shape in the light after its geometry has gone flat.
//   Ripples smaller than the swell are normal detail only (a tiling normal
//   map made here at start).
// - One opaque pass, with no copy of the screen or the depth buffer (both
//   break tiled rendering on Quest). The view ray is refracted into the
//   game's seabed map; the seabed's colour is tinted by the water it went
//   through, with caustics on it. That gives clear tropical shallows without
//   a transparent draw. Deep water scatters its own blue. The sky (an
//   equirect or cube picture) and the sun sit on top, mixed by Fresnel. Foam
//   on sharp crests, in the game's wake and on the shore; sunlight through
//   the tops of waves; fog with distance.
// - A disc of vertices round the camera, dense near it (a few cm) and coarse
//   far away, that follows the head in steps. Waves are evaluated at world
//   positions, so moving the disc doesn't move the sea; a wave fades out of
//   the geometry where the vertices are too far apart to carry it.
// - Seen from under the surface it draws its underside: the sky through
//   Snell's window, and the water's own blue outside it.
//
// A game adds its own: extraHeight (a TSL node and its JS twin, e.g. the surf
// game's breaking wave), extraColor, a calm map (the swell dies down in
// canals and near the shore) and a wake texture.
//
// Two looks (option `look`, or ?waterlook= on the page to try one):
// - 'clear': clear tropical water, turquoise over sand, the seabed showing
//   far down.
// - 'jetski': the sea of the submitted jetski game (jetski/ocean.js), which
//   Ilia asked for in both games on Dec 27. Water that takes the red and then
//   the green out of the light within a few metres, so it reads deep blue; a
//   deep body colour in the faces turned toward you and the sky in the faces
//   turned away, kept darker than the sky far off; teal light through the
//   crests between you and the sun; a road of sun glitter; and a broad chop
//   that keeps the far water from going flat.
import * as THREE from 'three/webgpu';
import {
  Fn, abs, cameraPosition, clamp, cos, cross, cubeTexture, dot, equirectUV, exp, float, frontFacing, fwidth, length,
  log2, max, min, mix, modelWorldMatrix, normalize, positionLocal, pow, reflect, refract, select, sin, smoothstep, texture,
  uniform, vec2, vec3, vec4, varyingProperty,
} from 'three/tsl';

const G = 9.81;
const TAU = Math.PI * 2;

export const QUALITY = {
  // segments round, smallest ring step (m), ring growth, waves, detail map size
  quest: { segments: 128, dMin: 0.06, growth: 1.05, waves: 8, detail: 256 },
  high: { segments: 192, dMin: 0.04, growth: 1.035, waves: 12, detail: 512 },
};

// Sea states the games can start from (surf levels pass their own).
export const SEA = {
  calm: { swells: [{ dir: [1, 0.25], length: 22, height: 0.18, steepness: 0.3 }], chop: { wind: 3, dir: [1, 0.5] } },
  lagoon: {
    swells: [{ dir: [1, 0.3], length: 26, height: 0.42, steepness: 0.42 }, { dir: [0.75, 1], length: 12, height: 0.2, steepness: 0.45 }],
    chop: { wind: 5.5, dir: [1, 0.4] },
  },
  choppy: {
    swells: [{ dir: [1, 0.2], length: 30, height: 0.8, steepness: 0.55 }, { dir: [0.6, 1], length: 14, height: 0.4, steepness: 0.55 }],
    chop: { wind: 9, dir: [1, 0.3], scale: 1.3 },
  },
  swell: {
    swells: [{ dir: [0, -1], length: 70, height: 1.6, steepness: 0.6 }, { dir: [0.2, -1], length: 44, height: 0.7, steepness: 0.5 }, { dir: [-0.3, -1], length: 25, height: 0.3, steepness: 0.45 }],
    chop: { wind: 4, dir: [0.4, -1] },
  },
};

// ---------- the detail normal map (tiling, made once) ----------
// Random ripples from a wind-wave spectrum, turned into a height field by an
// inverse FFT (so it tiles and looks like water, not like a few sine waves);
// its slopes become the normal. Alpha holds a softer noise for the foam.
function fft(re, im, n, stride, offset) {
  // In place, radix 2, on n values spaced `stride` apart from `offset` (inverse; scaling left out).
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = offset + i * stride, b = offset + j * stride;
      let t = re[a]; re[a] = re[b]; re[b] = t;
      t = im[a]; im[a] = im[b]; im[b] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = TAU / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = offset + (i + k) * stride, b = offset + (i + k + len / 2) * stride;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
function ifft2(re, im, n) {
  for (let y = 0; y < n; y++) fft(re, im, n, 1, y * n);
  for (let x = 0; x < n; x++) fft(re, im, n, n, x);
}
const DETAIL = new Map();
function makeDetailTexture(size) {
  if (DETAIL.has(size)) return DETAIL.get(size);
  let seed = 20261225;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(TAU * rnd());
  const n = size, nn = n * n;
  const hr = new Float64Array(nn), hi = new Float64Array(nn);
  const fr = new Float64Array(nn), fi = new Float64Array(nn);
  const kMax = n * 0.2;
  const wind = 0.5;
  for (let y = 0; y < n; y++) {
    const ky = y < n / 2 ? y : y - n;
    for (let x = 0; x < n; x++) {
      const kx = x < n / 2 ? x : x - n;
      const k = Math.hypot(kx, ky);
      const i = y * n + x;
      if (k < 1) continue;
      // Ripples: a k^-3.5 tail between soft edges, a little stronger along the wind.
      const dir = Math.cos(Math.atan2(ky, kx) - wind);
      const P = Math.pow(k, -3.5) * Math.exp(-Math.pow(3 / k, 2)) * Math.exp(-Math.pow(k / kMax, 2)) * (0.55 + 0.45 * dir * dir);
      const a = Math.sqrt(P);
      hr[i] = gauss() * a; hi[i] = gauss() * a;
      // Foam noise: soft blobs a few to twenty across the tile.
      const F = k < 2 ? 0 : Math.pow(k, -2.2) * Math.exp(-Math.pow(k / 24, 2));
      fr[i] = gauss() * Math.sqrt(F); fi[i] = gauss() * Math.sqrt(F);
    }
  }
  // Slopes: i*k*H, for x and y.
  const sxr = new Float64Array(nn), sxi = new Float64Array(nn), syr = new Float64Array(nn), syi = new Float64Array(nn);
  for (let y = 0; y < n; y++) {
    const ky = TAU * (y < n / 2 ? y : y - n);
    for (let x = 0; x < n; x++) {
      const kx = TAU * (x < n / 2 ? x : x - n);
      const i = y * n + x;
      sxr[i] = -kx * hi[i]; sxi[i] = kx * hr[i];
      syr[i] = -ky * hi[i]; syi[i] = ky * hr[i];
    }
  }
  ifft2(sxr, sxi, n); ifft2(syr, syi, n); ifft2(fr, fi, n);
  let maxS = 1e-9, minF = Infinity, maxF = -Infinity;
  for (let i = 0; i < nn; i++) {
    maxS = Math.max(maxS, Math.abs(sxr[i]), Math.abs(syr[i]));
    minF = Math.min(minF, fr[i]); maxF = Math.max(maxF, fr[i]);
  }
  // Slopes scaled so the steepest ripple tilts the normal by about 40°.
  const scale = 0.85 / maxS * 2.2;
  const data = new Uint8Array(nn * 4);
  for (let i = 0; i < nn; i++) {
    const nx = THREE.MathUtils.clamp(-sxr[i] * scale, -1.6, 1.6), ny = THREE.MathUtils.clamp(-syr[i] * scale, -1.6, 1.6);
    const l = Math.hypot(nx, ny, 1);
    data[i * 4] = Math.round((nx / l * 0.5 + 0.5) * 255);
    data[i * 4 + 1] = Math.round((ny / l * 0.5 + 0.5) * 255);
    data[i * 4 + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
    data[i * 4 + 3] = Math.round((fr[i] - minF) / (maxF - minF) * 255);
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  DETAIL.set(size, tex);
  return tex;
}

// ---------- the vertex disc ----------
// Rings dMin apart near the centre, then each `growth` times further out.
function makeDisc({ segments, dMin, growth }, rMax) {
  const radii = [0];
  for (let r = dMin; r < rMax; r += Math.max(r * (growth - 1), dMin)) radii.push(r);
  radii.push(rMax);
  const pos = new Float32Array((1 + (radii.length - 1) * segments) * 3);
  let p = 3;
  for (let j = 1; j < radii.length; j++) {
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * TAU;
      pos[p++] = Math.cos(a) * radii[j]; pos[p++] = 0; pos[p++] = Math.sin(a) * radii[j];
    }
  }
  const idx = [];
  for (let i = 0; i < segments; i++) idx.push(0, 1 + ((i + 1) % segments), 1 + i);
  for (let j = 1; j < radii.length - 1; j++) {
    const a0 = 1 + (j - 1) * segments, b0 = 1 + j * segments;
    for (let i = 0; i < segments; i++) {
      const i1 = (i + 1) % segments;
      idx.push(a0 + i, a0 + i1, b0 + i, a0 + i1, b0 + i1, b0 + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), rMax);
  return g;
}

// ---------- sea state ----------
// swells: [{ dir: [x, z], length (m), height (m, crest to trough), steepness
// (0..1, how sharp the crests are), speed? (m/s; deep-water speed by
// default), phase? }]. chop: { wind (m/s), dir: [x, z], scale? }: short wind
// waves that fill the free slots.
function waveList({ swells = [], chop = null } = {}, max) {
  const out = swells.slice(0, max).map((s, i) => {
    const d = new THREE.Vector2(s.dir?.[0] ?? 1, s.dir?.[1] ?? 0).normalize();
    const L = Math.max(0.3, s.length ?? 20);
    const k = TAU / L;
    return {
      dx: d.x, dz: d.y, k, L, omega: s.speed ? s.speed * k : Math.sqrt(G * k),
      amp: Math.max(0, s.height ?? 0.5) / 2, steep: THREE.MathUtils.clamp(s.steepness ?? 0.5, 0, 1), phase: s.phase ?? i * 1.7,
    };
  });
  if (chop && chop.wind > 0) {
    const base = Math.atan2(chop.dir?.[1] ?? 0, chop.dir?.[0] ?? 1);
    const scale = chop.scale ?? 1;
    // The peak of a young wind sea, kept short: this is chop, the swell is above.
    const peak = THREE.MathUtils.clamp(0.075 * chop.wind * chop.wind, 1.2, 10);
    for (let i = 0; out.length < max; i++) {
      const L = peak * Math.pow(0.7, i);
      const a = base + (i % 2 ? 1 : -1) * (0.3 + 0.21 * i);
      const k = TAU / L;
      out.push({ dx: Math.cos(a), dz: Math.sin(a), k, L, omega: Math.sqrt(G * k), amp: 0.017 * L * scale, steep: 0.4, phase: 0.6 + i * 2.39, chop: true });
    }
  }
  return out;
}

// Q of each wave, so that the crests can't loop over: with every crest lined
// up, the sum of Q k A is the mean steepness.
function withQ(list) {
  const n = Math.max(1, list.length);
  return list.map((w) => ({ ...w, q: w.amp > 0 ? w.steep / (w.k * w.amp * n) : 0 }));
}

const WARNED = new Set();
const warnOnce = (msg) => { if (!WARNED.has(msg)) { WARNED.add(msg); console.warn('[water]', msg); } };

// Bilinear sample of a DataTexture's first channel, for the CPU twins.
function cpuSampler(tex, rect) {
  const img = tex?.image;
  if (!img?.data || !img.width) return null;
  const { data, width: w, height: h } = img;
  const ch = Math.round(data.length / (w * h));
  const half = tex.type === THREE.HalfFloatType;
  const scale = data instanceof Uint8Array || data instanceof Uint8ClampedArray ? 1 / 255 : 1;
  const read = half ? (i) => THREE.DataUtils.fromHalfFloat(data[i]) : (i) => data[i] * scale;
  const [x0, z0, x1, z1] = rect;
  return (x, z) => {
    const u = ((x - x0) / (x1 - x0)) * w - 0.5, v = ((z - z0) / (z1 - z0)) * h - 0.5;
    if (u < -0.5 || v < -0.5 || u > w - 0.5 || v > h - 0.5) return 1;
    const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv;
    const at = (a, b) => read((Math.min(h - 1, Math.max(0, b)) * w + Math.min(w - 1, Math.max(0, a))) * ch);
    return (at(iu, iv) * (1 - fu) + at(iu + 1, iv) * fu) * (1 - fv) + (at(iu, iv + 1) * (1 - fu) + at(iu + 1, iv + 1) * fu) * fv;
  };
}

const color = (c, fallback) => new THREE.Color(c ?? fallback);
const linear = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);

// What each look starts from; colors given to createWater win.
export const LOOKS = {
  clear: { deep: 0x03304a, shallow: 0x2fe0cf, absorb: [0.42, 0.065, 0.035], sss: 0.6 },
  // jetski/ocean.js: its deep colour and absorption as they were; shallow is
  // only used from under the surface here.
  jetski: { deep: linear(0.004, 0.058, 0.130), shallow: linear(0.02, 0.2, 0.42), glow: linear(0.022, 0.52, 0.40), absorb: [1.1, 0.3, 0.17], sss: 0.5 },
};

export function createWater({
  renderer = null,
  quality = 'quest',
  waves = SEA.lagoon,
  level = 0,            // the still-water height (m)
  seabed = null,        // { height: Texture (R 0..1), albedo: Texture, rect: [minX, minZ, maxX, maxZ], heightRange: [minY, maxY] }
  calm = null,          // { map: Texture (R 0..1 swell multiplier), rect, js?: (x, z) => 0..1 }
  wake = null,          // { texture: Texture (R foam 0..1, G height in m), rect, js?: (x, z) => metres }
  sun = {},             // { direction: Vector3 (towards the sun), color, intensity }
  sky = {},             // { envMap: equirect Texture or CubeTexture, color, fogColor, fogDensity }
  colors = {},          // { deep, shallow, foam, glow }
  look = 'clear',       // 'clear' | 'jetski' (see above)
  extraHeight = null,   // { node: (xz: vec2 node, time) => float node, js: (x, z, t) => metres }
  extraColor = null,    // (inputs) => vec3 node added to the colour
  extent = 2500,        // disc radius (m); keep the camera's far plane past it
  maxWaves = null,
} = {}) {
  const Q = QUALITY[quality] ?? QUALITY.quest;
  const MAX = maxWaves ?? Q.waves;
  const SNAP = 0.5;
  if (extraHeight && (!extraHeight.node || !extraHeight.js)) warnOnce('extraHeight needs both node and js, or the CPU and GPU disagree');

  // A page can try another look: ?waterlook=jetski.
  const asked = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('waterlook') : null;
  if (asked && LOOKS[asked]) look = asked;
  if (!LOOKS[look]) { warnOnce(`no water look '${look}'`); look = 'clear'; }
  const L = LOOKS[look];
  const JETSKI = look === 'jetski';

  // ---------- uniforms ----------
  const uTime = uniform(0);
  const uSunDir = uniform((sun.direction ?? new THREE.Vector3(0.45, 0.75, -0.5)).clone().normalize());
  const uSunColor = uniform(color(sun.color, 0xfff3df).multiplyScalar(sun.intensity ?? 3));
  const uSkyColor = uniform(color(sky.color, 0x86b8ee));
  const uFogColor = uniform(color(sky.fogColor, 0xc4dcf2));
  const uFogDensity = uniform(sky.fogDensity ?? 0.0011);
  const uDeep = uniform(color(colors.deep, L.deep));         // what deep water scatters back
  const uShallow = uniform(color(colors.shallow, L.shallow)); // the turquoise of clear shallows
  const uFoamColor = uniform(color(colors.foam, 0xf6fafb));
  const uGlow = uniform(color(colors.glow, L.glow ?? uShallow.value)); // light through the crests ('jetski')
  const uAbsorb = uniform(new THREE.Vector3(...L.absorb)); // per metre: red goes first
  const uDetail = uniform(1);       // ripple strength
  const uCrest = uniform(0.55);     // crest foam where the surface squeezes below this (1 = flat)
  const uSss = uniform(L.sss);      // sunlight through the tops of waves
  const uAmpSum = uniform(1);       // sum of amplitudes, for the wave-top light
  const uLevel = uniform(level);

  // Per wave: A = (dirX, dirZ, k, 1 for chop), B = (amplitude, Q, phase now, wavelength).
  const wavesA = Array.from({ length: MAX }, () => uniform(new THREE.Vector4()));
  const wavesB = Array.from({ length: MAX }, () => uniform(new THREE.Vector4()));
  let cur = [];      // what is drawn now (CPU copy)
  let target = [];
  let fade = null;   // { t0, dur, from }

  function writeUniforms(time) {
    let sum = 0;
    for (let i = 0; i < MAX; i++) {
      const w = cur[i];
      if (!w || w.amp <= 0) { wavesA[i].value.set(1, 0, 1, 0); wavesB[i].value.set(0, 0, 0, 1); continue; }
      // The phase is wrapped here in double precision, so long sessions don't jitter.
      const ph = (((w.phase - w.omega * time) % TAU) + TAU) % TAU;
      wavesA[i].value.set(w.dx, w.dz, w.k, w.chop ? 1 : 0);
      wavesB[i].value.set(w.amp, w.q, ph, w.L);
      sum += w.amp;
    }
    uAmpSum.value = Math.max(sum, 0.01);
  }
  function setWaves(next, seconds = 3) {
    target = withQ(waveList(next, MAX));
    if (!cur.length || seconds <= 0) {
      cur = target.map((w) => ({ ...w }));
      fade = null;
      writeUniforms(uTime.value);
      return;
    }
    fade = { t0: null, dur: seconds, from: cur.map((w) => ({ ...w })) };
  }
  function easeWaves(time) {
    if (!fade) return;
    if (fade.t0 === null) fade.t0 = time;
    const u = Math.min(1, (time - fade.t0) / fade.dur);
    const n = Math.max(fade.from.length, target.length);
    const next = [];
    for (let i = 0; i < n; i++) {
      const a = fade.from[i], b = target[i];
      const same = a && b && Math.abs(a.k - b.k) < 1e-6 && Math.abs(a.dx - b.dx) < 1e-6 && Math.abs(a.dz - b.dz) < 1e-6;
      if (same) next.push({ ...b, amp: a.amp + (b.amp - a.amp) * u, q: a.q + (b.q - a.q) * u, phase: a.phase });
      else if (u < 0.5) next.push(a ? { ...a, amp: a.amp * (1 - u * 2) } : { ...b, amp: 0 });
      else next.push(b ? { ...b, amp: b.amp * (u * 2 - 1) } : { ...a, amp: 0 });
    }
    cur = next;
    if (u >= 1) { cur = target.map((w, i) => ({ ...w, phase: next[i]?.k === w.k ? next[i].phase : w.phase })); fade = null; }
  }
  setWaves(waves, 0);

  // ---------- maps ----------
  const rectU = (r) => uniform(new THREE.Vector4(r[0], r[1], 1 / (r[2] - r[0]), 1 / (r[3] - r[1])));
  const mapUV = (xz, r) => vec2(xz.x.sub(r.x).mul(r.z), xz.y.sub(r.y).mul(r.w));
  const inside = (c) => c.x.greaterThanEqual(0).and(c.x.lessThanEqual(1)).and(c.y.greaterThanEqual(0)).and(c.y.lessThanEqual(1));

  const calmRect = calm ? rectU(calm.rect) : null;
  const calmAt = calm
    ? (xz) => { const c = mapUV(xz, calmRect); return select(inside(c), texture(calm.map, c, 0).r, float(1)); }
    : () => float(1);
  const calmJs = calm ? (calm.js ?? cpuSampler(calm.map, calm.rect)) : null;
  if (calm && !calmJs) warnOnce('the calm map has no CPU data (use a DataTexture or pass calm.js); heightAt ignores it');

  const wakeRect = wake ? rectU(wake.rect) : null;
  const wakeAt = (xz, level0) => { const c = mapUV(xz, wakeRect); return select(inside(c), texture(wake.texture, c, level0), vec4(0)); };
  const wakeJs = wake?.js ?? null;
  if (wake && !wakeJs) warnOnce('the wake has no js twin; heightAt leaves out its height');

  const bedRect = seabed ? rectU(seabed.rect) : null;
  const bedTexels = seabed ? (seabed.albedo?.image?.width ?? 1024) / (seabed.rect[2] - seabed.rect[0]) : 1;
  const uBedRange = uniform(new THREE.Vector2(...(seabed?.heightRange ?? [-60, 0])));
  const bedY = seabed
    ? (xz) => { const c = mapUV(xz, bedRect); return select(inside(c), mix(uBedRange.x, uBedRange.y, texture(seabed.height, c, 0).r), uBedRange.x); }
    : () => uBedRange.x;

  const detailTex = makeDetailTexture(Q.detail);

  // ---------- vertices ----------
  const vP0 = varyingProperty('vec2', 'wP0');       // the undisplaced point (world xz)
  const vWorld = varyingProperty('vec3', 'wPos');   // the surface point
  const vCalm = varyingProperty('float', 'wCalm');
  const vExtra = varyingProperty('vec2', 'wExtraGrad'); // slope of the wake and extraHeight

  const hasExtra = !!(wake || extraHeight?.node);
  const extraAt = (xz) => {
    let h = float(0);
    if (wake) h = h.add(wakeAt(xz, 0).g);
    if (extraHeight?.node) h = h.add(extraHeight.node(xz, uTime));
    return h;
  };

  const positionNode = Fn(() => {
    const p0 = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
    // The ring's own spacing: r * (growth - 1), never under dMin.
    const spacing = max(length(positionLocal.xz).mul(Q.growth - 1), Q.dMin);
    const calmK = calmAt(p0.xz).toVar();
    let dx = float(0), dy = float(0), dz = float(0);
    for (let i = 0; i < MAX; i++) {
      const A = wavesA[i], B = wavesB[i];
      // Full height with 8 vertices per wavelength or more, gone at 4.
      const keep = float(1).sub(smoothstep(B.w.mul(0.125), B.w.mul(0.25), spacing));
      const amp = B.x.mul(keep).mul(calmK);
      const th = A.z.mul(A.x.mul(p0.x).add(A.y.mul(p0.z))).add(B.z);
      const c = cos(th), qa = B.y.mul(amp).mul(c);
      dx = dx.add(qa.mul(A.x));
      dz = dz.add(qa.mul(A.y));
      dy = dy.add(amp.mul(sin(th)));
    }
    if (hasExtra) {
      const e = max(spacing, 0.08);
      const h = extraAt(p0.xz).toVar();
      const hx = extraAt(p0.xz.add(vec2(e, 0)));
      const hz = extraAt(p0.xz.add(vec2(0, e)));
      dy = dy.add(h);
      vExtra.assign(vec2(hx.sub(h).div(e), hz.sub(h).div(e)));
    } else {
      vExtra.assign(vec2(0));
    }
    const disp = vec3(dx, dy, dz);
    vP0.assign(p0.xz);
    vWorld.assign(p0.add(disp));
    vCalm.assign(calmK);
    return positionLocal.add(disp);
  })();

  // ---------- caustics ----------
  // Bright thin lines where three warped wave trains, 120° apart at odd
  // frequencies, cancel out; two scales, so it never looks like a lattice.
  const D = [0.29, 2.38, 4.48].map((a) => [Math.cos(a), Math.sin(a)]);
  const along = (q, d) => q.x.mul(d[0]).add(q.y.mul(d[1]));
  const band = (q, t) => {
    const w1 = sin(along(q, D[0]).add(sin(along(q, D[1]).mul(1.37).add(t.mul(0.9))).mul(1.6)).add(t.mul(0.6)));
    const w2 = sin(along(q, D[1]).mul(1.13).add(sin(along(q, D[2]).mul(1.21).sub(t.mul(0.7))).mul(1.6)).sub(t.mul(0.5)));
    const w3 = sin(along(q, D[2]).mul(0.87).add(sin(along(q, D[0]).mul(1.53).add(t.mul(0.8))).mul(1.6)).add(t.mul(0.4)));
    return pow(float(1).sub(abs(w1.add(w2).add(w3).div(3))), 8);
  };
  const caustics = (xz, t) => band(xz.mul(1.6), t).mul(0.7).add(band(xz.mul(2.7).add(vec2(3.1, 1.7)), t.mul(1.13)).mul(0.5)).mul(1.5);

  // ---------- sky ----------
  const env = sky.envMap ?? null;
  const skyAt = (dir, lod) => {
    if (env?.isCubeTexture) return cubeTexture(env, dir, lod).rgb;
    if (env) return texture(env, equirectUV(dir), lod).rgb;
    return mix(uFogColor, uSkyColor, clamp(dir.y.mul(1.8), 0, 1));
  };

  // ---------- pixels ----------
  const colorNode = Fn(() => {
    const P = vWorld;
    const p0 = vP0;
    const toCam = cameraPosition.sub(P);
    const dist = length(toCam);
    const V = toCam.div(max(dist, 1e-4));
    const under = frontFacing.not();

    // The swell's normal and squeeze at this pixel, from the same waves; a
    // wave fades where a pixel covers more than a quarter of it.
    const foot = max(length(fwidth(p0)), 1e-4);
    // Gusts: patches tens of metres wide where the chop and ripples are
    // stronger or weaker (shading only), so the sea doesn't look regular.
    const gust = smoothstep(0.2, 0.85, texture(detailTex, p0.mul(0.0045).add(vec2(uTime.mul(0.0021), uTime.mul(0.0013)))).a).mul(0.95).add(0.45);
    let cx = float(0), cz = float(0), sxx = float(0), szz = float(0), sxz = float(0);
    for (let i = 0; i < MAX; i++) {
      const A = wavesA[i], B = wavesB[i];
      const keep = float(1).sub(smoothstep(B.w.mul(0.25), B.w.mul(0.5), foot));
      const ka = A.z.mul(B.x).mul(vCalm).mul(keep).mul(mix(float(1), gust, A.w));
      const th = A.z.mul(A.x.mul(p0.x).add(A.y.mul(p0.y))).add(B.z);
      const kc = ka.mul(cos(th)), qks = B.y.mul(ka).mul(sin(th));
      cx = cx.add(A.x.mul(kc));
      cz = cz.add(A.y.mul(kc));
      sxx = sxx.add(qks.mul(A.x).mul(A.x));
      szz = szz.add(qks.mul(A.y).mul(A.y));
      sxz = sxz.add(qks.mul(A.x).mul(A.y));
    }
    const tX = vec3(float(1).sub(sxx), cx.add(vExtra.x), sxz.negate());
    const tZ = vec3(sxz.negate(), cz.add(vExtra.y), float(1).sub(szz));
    const nSwell = normalize(cross(tZ, tX));
    const squeeze = float(1).sub(sxx).mul(float(1).sub(szz)).sub(sxz.mul(sxz));

    // Ripples on top, faded with distance (the mips flatten them too).
    const ripple = float(1).sub(smoothstep(25, 220, dist)).mul(uDetail).mul(gust);
    const s1 = P.xz.mul(0.125).add(vec2(uTime.mul(0.019), uTime.mul(0.011)));
    const s2 = P.xz.mul(0.34).add(vec2(uTime.mul(-0.013), uTime.mul(0.027)));
    const d1 = texture(detailTex, s1).xyz.mul(2).sub(1);
    const d2 = texture(detailTex, s2).xyz.mul(2).sub(1);
    let tilt = d1.xy.add(d2.xy.mul(0.7)).mul(ripple).mul(0.55);
    // 'jetski': a broad chop on top that isn't faded, so far water keeps a
    // texture and the sun lays a road of glitter on it.
    const far = smoothstep(40, 600, dist);
    if (JETSKI) {
      const d3 = texture(detailTex, P.xz.div(67).add(vec2(uTime.mul(0.006), uTime.mul(-0.010)))).xyz.mul(2).sub(1);
      tilt = tilt.add(d3.xy.mul(uDetail).mul(0.2));
    }
    const nUp = normalize(vec3(nSwell.x.add(tilt.x), nSwell.y, nSwell.z.add(tilt.y)));
    const N = select(under, nUp.negate(), nUp);
    const cosV = clamp(dot(N, V), 0, 1);
    // 'jetski': far off the ripples face the eye a little on average, so the
    // sea mirrors the sky above the horizon and stays darker than the sky.
    const cosF = JETSKI ? max(cosV, mix(0.05, 0.13, far)) : cosV;
    const fresnel = float(0.02).add(float(0.98).mul(pow(float(1).sub(cosF), 5)));

    // Sky and sun in the surface; far water reflects a blurrier sky.
    const R = reflect(V.negate(), N);
    const lod = mix(0.6, 4.5, smoothstep(15, 1400, dist));
    const reflected = JETSKI
      ? skyAt(normalize(vec3(R.x, abs(R.y).add(0.03).add(far.mul(0.09)), R.z)), lod).mul(0.9)
      : skyAt(vec3(R.x, abs(R.y), R.z), lod);
    let spec;
    if (JETSKI) {
      // Sun glitter: sharp sparks near you, a broad road of them far off.
      const nh = max(dot(N, normalize(V.add(uSunDir))), 0);
      spec = uSunColor.mul(pow(nh, mix(1400, 520, far)).mul(mix(28, 16, far)).add(pow(nh, mix(160, 90, far)).mul(1.0))).mul(0.34);
    } else {
      const sunDot = max(dot(R, uSunDir), 0);
      spec = uSunColor.mul(pow(sunDot, 1200).mul(9).add(pow(sunDot, 110).mul(0.22)).add(pow(sunDot, 12).mul(0.02)));
    }

    // The seabed through the water: follow the refracted ray down to the
    // seabed under the entry point, then once more under where that lands.
    const sunIn = uSunColor.mul(0.33).mul(max(uSunDir.y, 0.06));
    const ambient = uSkyColor.mul(0.3);
    const T = refract(V.negate(), N, 1 / 1.333);
    const down = max(T.y.negate(), 0.1);
    const depthHere = max(P.y.sub(bedY(P.xz)), 0);
    const hit1 = P.add(T.mul(depthHere.div(down)));
    const bedDepth = max(P.y.sub(bedY(hit1.xz)), 0);
    const path = min(bedDepth.div(down), 60);
    const hit = P.add(T.mul(path));
    let bedColor;
    if (seabed) {
      // Mip level from the pixel's size on the surface: the refracted ray
      // wobbles from pixel to pixel, so the texture's own choice would speckle.
      const c = mapUV(hit.xz, bedRect);
      const lodBed = max(log2(foot.mul(bedTexels)), 0);
      bedColor = select(inside(c), texture(seabed.albedo, c, lodBed).rgb, vec3(0.45, 0.42, 0.36));
    } else {
      bedColor = vec3(0.45, 0.42, 0.36);
    }
    const caust = caustics(hit.xz, uTime).mul(exp(bedDepth.mul(-0.13))).mul(smoothstep(0.03, 0.7, bedDepth)).mul(float(1).sub(smoothstep(0.12, 0.5, foot)));
    const bedLit = bedColor.mul(sunIn.mul(float(1).add(caust.mul(2.2))).add(ambient));
    const trans = exp(uAbsorb.mul(path.add(bedDepth.mul(0.6))).negate());
    let refracted;
    if (JETSKI) {
      // Each colour fades on its own; what is left where it is deep is the
      // sea's own blue, lit mostly by the sky.
      const lit = ambient.mul(2.5).add(sunIn.mul(0.55));
      refracted = bedLit.mul(trans).add(uDeep.mul(lit).mul(vec3(1).sub(trans)));
    } else {
      const scatter = mix(uShallow, uDeep, clamp(path.div(16), 0, 1)).mul(sunIn.mul(0.5).add(ambient.mul(0.9)));
      refracted = bedLit.mul(trans).add(scatter.mul(float(1).sub(trans.y)));
    }

    // Sunlight through the tops of waves, seen against the sun.
    const towardSun = normalize(vec3(uSunDir.x, 0, uSunDir.z).add(vec3(0, 1e-4, 0)));
    const look = normalize(vec3(V.x.negate(), 0, V.z.negate()).add(vec3(0, 1e-4, 0)));
    const crestH = clamp(P.y.sub(uLevel).div(uAmpSum), 0, 1);
    const glow = JETSKI
      // jetski/ocean.js: teal through every crest, most in front of the sun.
      ? uGlow.mul(uSunColor).mul(uSss).mul(0.17)
        .mul(pow(max(dot(look, towardSun), 0), 3).mul(0.9).add(0.12)).mul(clamp(crestH.mul(1.8).add(0.15), 0, 1))
      : uShallow.mul(uSunColor).mul(uSss).mul(0.12)
        .mul(pow(max(dot(look, towardSun), 0), 4)).mul(float(1).sub(abs(V.y))).mul(crestH.mul(crestH));

    let col = mix(refracted.add(glow), reflected, fresnel).add(spec.mul(select(under, float(0), float(1))));

    // Foam: squeezed crests, the wake and the shore, broken up by noise.
    const noise = texture(detailTex, P.xz.mul(0.29).add(vec2(uTime.mul(0.021), uTime.mul(-0.008)))).a;
    const noise2 = texture(detailTex, P.xz.mul(0.071).sub(vec2(uTime.mul(0.006), 0))).a;
    const crest = smoothstep(uCrest.add(0.06), uCrest.sub(0.12), squeeze).mul(smoothstep(0.32, 0.7, noise.mul(0.6).add(noise2.mul(0.6))));
    let foam = crest;
    if (wake) {
      const wk = wakeAt(P.xz, 0).r;
      foam = foam.add(wk.mul(smoothstep(0.15, 0.55, noise.add(wk.mul(0.4)))));
    }
    if (seabed) {
      // A thin line at the water's edge that comes and goes with the swash.
      const swash = sin(uTime.mul(0.9).add(noise2.mul(5))).mul(0.06).add(0.1);
      foam = foam.add(smoothstep(swash, swash.mul(0.3), depthHere).mul(smoothstep(0.3, 0.6, noise.mul(0.8).add(0.25))));
    }
    foam = clamp(foam, 0, 1);
    col = mix(col, uFoamColor.mul(sunIn.mul(1.9).add(uSkyColor.mul(0.55))), foam.mul(0.92));

    if (extraColor) col = col.add(extraColor({ position: P, p0, normal: N, view: V, depth: depthHere, foam, squeeze, time: uTime }));

    // From under the surface: the sky through Snell's window, the water's own blue outside it.
    const window_ = smoothstep(0.6, 0.7, cosV);
    const airDir = refract(V.negate(), N, 1.333);
    const deepUnder = uDeep.mul(0.9).add(uShallow.mul(0.18)).mul(sunIn.add(ambient));
    const throughWindow = select(window_.greaterThan(0.001), mix(deepUnder, skyAt(airDir, float(1.5)).mul(0.9).add(spec.mul(0.1)), window_), deepUnder);
    col = select(under, throughWindow, col);

    // Fog with distance (above water; the game sets its own below).
    const fog = float(1).sub(exp(dist.mul(uFogDensity).mul(dist.mul(uFogDensity)).negate()));
    return vec4(mix(col, uFogColor, fog), 1);
  })();

  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  material.fog = false;
  material.positionNode = positionNode;
  material.colorNode = colorNode;
  material.name = 'water';

  const geometry = makeDisc(Q, extent);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.name = 'water';
  mesh.position.y = level;

  // ---------- the CPU twin ----------
  const tmp = { x: 0, y: 0, z: 0 };
  function displaced(x0, z0, t) {
    const k0 = calmJs ? calmJs(x0, z0) : 1;
    let dx = 0, dy = 0, dz = 0;
    for (let i = 0; i < cur.length; i++) {
      const w = cur[i];
      if (w.amp <= 0) continue;
      const amp = w.amp * k0;
      const th = w.k * (w.dx * x0 + w.dz * z0) - w.omega * t + w.phase;
      const c = Math.cos(th);
      dx += w.q * amp * w.dx * c;
      dz += w.q * amp * w.dz * c;
      dy += amp * Math.sin(th);
    }
    tmp.x = x0 + dx; tmp.y = dy; tmp.z = z0 + dz;
    return tmp;
  }
  // The undisplaced point that lands on (x, z): a few fixed-point steps
  // (they converge because the crests never loop over).
  const src = [0, 0];
  function source(x, z, t) {
    let x0 = x, z0 = z;
    for (let i = 0; i < 4; i++) {
      const d = displaced(x0, z0, t);
      x0 -= d.x - x; z0 -= d.z - z;
    }
    src[0] = x0; src[1] = z0;
    return src;
  }
  // Surface height (m, world y) at world (x, z), time t (seconds, as passed to update()).
  function heightAt(x, z, t = uTime.value) {
    const [x0, z0] = source(x, z, t);
    let y = displaced(x0, z0, t).y + mesh.position.y;
    if (wakeJs) y += wakeJs(x0, z0);
    if (extraHeight?.js) y += extraHeight.js(x0, z0, t);
    return y;
  }
  // { height, normal, velocity } at world (x, z): for hulls and boards.
  function sample(x, z, t = uTime.value, out = { height: 0, normal: new THREE.Vector3(), velocity: new THREE.Vector3() }) {
    const [x0, z0] = source(x, z, t);
    const k0 = calmJs ? calmJs(x0, z0) : 1;
    let y = 0, cx = 0, cz = 0, sxx = 0, szz = 0, sxz = 0, vx = 0, vy = 0, vz = 0;
    for (let i = 0; i < cur.length; i++) {
      const w = cur[i];
      if (w.amp <= 0) continue;
      const amp = w.amp * k0;
      const th = w.k * (w.dx * x0 + w.dz * z0) - w.omega * t + w.phase;
      const c = Math.cos(th), s = Math.sin(th);
      const ka = w.k * amp, qks = w.q * ka * s;
      y += amp * s;
      cx += w.dx * ka * c; cz += w.dz * ka * c;
      sxx += qks * w.dx * w.dx; szz += qks * w.dz * w.dz; sxz += qks * w.dx * w.dz;
      vx += w.q * amp * w.dx * w.omega * s;
      vz += w.q * amp * w.dz * w.omega * s;
      vy -= amp * w.omega * c;
    }
    let ex = 0, ez = 0;
    const extraJs = (a, b, tt) => (wakeJs ? wakeJs(a, b) : 0) + (extraHeight?.js ? extraHeight.js(a, b, tt) : 0);
    if (wakeJs || extraHeight?.js) {
      const e = 0.08;
      const h0 = extraJs(x0, z0, t);
      y += h0;
      ex = (extraJs(x0 + e, z0, t) - h0) / e;
      ez = (extraJs(x0, z0 + e, t) - h0) / e;
      vy += (extraJs(x0, z0, t + 0.05) - h0) / 0.05;
    }
    // Normal = dP/dz0 x dP/dx0, the same as the shader's.
    const Tx = [1 - sxx, cx + ex, -sxz], Tz = [-sxz, cz + ez, 1 - szz];
    out.height = y + mesh.position.y;
    out.normal.set(
      Tz[1] * Tx[2] - Tz[2] * Tx[1],
      Tz[2] * Tx[0] - Tz[0] * Tx[2],
      Tz[0] * Tx[1] - Tz[1] * Tx[0],
    ).normalize();
    out.velocity.set(vx, vy, vz);
    return out;
  }

  // ---------- per frame ----------
  const camPos = new THREE.Vector3();
  function update(f) {
    const time = f?.time ?? uTime.value;
    uTime.value = time;
    easeWaves(time);
    writeUniforms(time);
    const head = f?.head;
    if (head) {
      head.updateMatrixWorld?.();
      camPos.setFromMatrixPosition(head.matrixWorld);
      mesh.position.x = Math.round(camPos.x / SNAP) * SNAP;
      mesh.position.z = Math.round(camPos.z / SNAP) * SNAP;
    }
    uLevel.value = mesh.position.y;
  }

  return {
    mesh,
    update,
    heightAt,
    sample,
    setWaves,
    // Metres under the surface (negative above it), for a head or any point.
    depthAt(p) {
      const v = p.isObject3D ? camPos.setFromMatrixPosition(p.matrixWorld) : p;
      return heightAt(v.x, v.z) - v.y;
    },
    get time() { return uTime.value; },
    get waves() { return cur.map((w) => ({ ...w })); },
    uniforms: {
      time: uTime, sunDirection: uSunDir, sunColor: uSunColor, skyColor: uSkyColor, fogColor: uFogColor, fogDensity: uFogDensity,
      deep: uDeep, shallow: uShallow, foam: uFoamColor, glow: uGlow, absorb: uAbsorb, detail: uDetail, crestFoam: uCrest, sss: uSss,
      seabedRange: uBedRange, level: uLevel,
    },
    nodes: {
      // float: caustic light at a world position (vec3 node), for the game's seabed and underwater materials.
      caustics: (positionWorld) => caustics(positionWorld.xz, uTime),
    },
    stats: { vertices: geometry.attributes.position.count, triangles: geometry.index.count / 3, waves: MAX },
    look,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

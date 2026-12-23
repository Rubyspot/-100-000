// The breaking waves and the sea around them.
//
// A wave is a long swell that rolls toward the beach (+z). Its cross-section
// is a curve, looked up from a table of shapes that runs from a soft swell
// through a steep green face, a lip that pitches forward, a barrel whose lip
// lands in the flats, a collapsing pile of foam and, last, a bore of
// whitewater. Each column of the wave along its crest (x) is at its own stage:
// the wave stands up as it reaches the reef, then breaks first at its peak
// and peels both ways from there at PEEL metres a second, so a surfer riding
// right (+x) stays on the steep green shoulder just ahead of the curl.
//
// The same shapes run on the CPU, so the boards ride the face you see, and
// the sea around each wave carries the same small swell, so the wave's edges
// meet it without a seam.
import * as THREE from 'three';
import { SKY_SAMPLE_GLSL } from '../jetski/sky.js';
import { makeDetailTexture } from '../jetski/ocean.js';

export const H = 3.0;          // height of a full wave face, metres
export const C = 7.0;          // how fast a wave travels toward the beach, m/s
export const PEEL = 7.0;       // how fast the break runs along the crest, m/s
export const X_BACK = -34, X_FRONT = 34;   // the cross-section, metres behind and ahead of the crest
export const BREAK_Z = 0;      // the reef: waves break when their crest gets here
const N = 224;                 // points along a cross-section
const ROWS = 81;               // stages, b = 0..2
const B_MAX = 2;
const WAVES = 3;               // waves on the water at once (a set)

// ---------- the shapes (x forward toward the beach, y in wave heights) ----------
const BACK = [[-34, 0], [-24, 0.02], [-16, 0.12], [-10, 0.34], [-6, 0.62], [-3, 0.86], [-1.2, 0.97]];
const FRONT = [[12, -0.035], [20, -0.01], [34, 0]];
const KEYS = [
  { b: 0, pts: [[-34, 0], [-22, 0.01], [-14, 0.07], [-8, 0.25], [-4, 0.45], [0, 0.55], [4, 0.45], [8, 0.25], [14, 0.06], [22, 0.0], [34, 0]] },
  // A steep green face, concave at its foot.
  { b: 0.5, pts: [...BACK, [0, 1.0], [0.8, 0.9], [1.4, 0.66], [2.0, 0.38], [2.9, 0.16], [4.3, 0.04], [6.5, -0.02], ...FRONT] },
  // The lip pitches forward over a face that has gone vertical.
  { b: 0.75, pts: [...BACK, [0, 1.06], [1.1, 1.1], [2.1, 1.02], [2.7, 0.86], [2.6, 0.76], [2.0, 0.78], [1.3, 0.7], [0.95, 0.5], [1.05, 0.28], [1.7, 0.1], [3.2, 0.02], [6, -0.03], ...FRONT] },
  // The barrel: the lip lands in the flats ahead of the face.
  { b: 1.0, pts: [...BACK, [0, 1.05], [1.5, 1.12], [3.2, 0.98], [4.5, 0.6], [5.1, 0.16], [5.0, 0.04], [4.5, 0.18], [3.8, 0.5], [2.8, 0.74], [1.7, 0.78], [0.9, 0.56], [0.85, 0.3], [1.4, 0.1], [2.8, 0.0], [4.2, -0.05], [6.5, 0.02], [9, 0.0], ...FRONT] },
  // It all comes down in a pile of foam.
  { b: 1.35, pts: [...BACK.slice(0, 5), [-4, 0.66], [-1.5, 0.8], [0.5, 0.86], [2.2, 0.82], [4, 0.6], [5.8, 0.36], [7.6, 0.14], [9.5, 0.03], ...FRONT] },
  // A bore of whitewater rolling in.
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

// Resamples a polyline to N points, closer together near the crest, where
// the lip curls, than out in the flats.
function resample(poly) {
  const wgt = (x) => 1 + 3 * Math.exp(-(((x - 1.5) / 6) ** 2));
  const acc = [0];
  for (let i = 1; i < poly.length; i++) {
    const [ax, ay] = poly[i - 1], [bx, by] = poly[i];
    const len = Math.hypot(bx - ax, (by - ay) * H);
    acc.push(acc[i - 1] + len * wgt((ax + bx) / 2));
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

// Thickness of the water at each point: how near the curve comes back to
// itself (the lip, and the barrel's ceiling over the face). Thin water glows
// when the sun is behind it.
function thinness(row) {
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const xi = row[i * 2], yi = row[i * 2 + 1] * H;
    if (xi < -4 || xi > 9) continue;
    let best = 9;
    for (let j = 0; j < N; j++) {
      if (Math.abs(j - i) < 10) continue;
      const d = Math.hypot(row[j * 2] - xi, row[j * 2 + 1] * H - yi);
      if (d < best) best = d;
    }
    // The upper face of a steep wave is thin from the side the sun is on too.
    out[i] = 1 - THREE.MathUtils.smoothstep(best, 0.25, 2.4);
  }
  return out;
}

function buildTable() {
  const keyRows = KEYS.map((k) => ({ b: k.b, row: resample(catmull(k.pts, 10)) }));
  const table = new Float32Array(ROWS * N * 3);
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
    for (let i = 0; i < N; i++) {
      table[(r * N + i) * 3] = row[i * 2];
      table[(r * N + i) * 3 + 1] = row[i * 2 + 1];
      table[(r * N + i) * 3 + 2] = thin[i];
    }
  }
  return table;
}

// ---------- the stage of each column along the crest ----------
// Shared by the CPU and the shaders (WAVE_GLSL below says the same).
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
function stageAt(w, x) {
  const ax = Math.abs(x - w.xPeak);
  if (w.peel <= 0) return w.pre * (1 - 0.4 * sstep(0, 90, ax));
  const d = ax - w.peel;
  if (d > 0) return 0.5 * (1 - 0.38 * sstep(0, 90, d));
  const q = -d;
  return q < 7 ? 0.55 + 0.45 * q / 7 : q < 21 ? 1 + 0.35 * (q - 7) / 14 : Math.min(B_MAX, 1.35 + 0.65 * (q - 21) / 30);
}
function ampAt(w, x, b) {
  const ax = Math.abs(x - w.xPeak);
  return w.fade * (1 - sstep(80, 210, ax)) * (b > 1.35 ? 1 - 0.4 * (b - 1.35) / 0.65 : 1);
}

const WAVE_GLSL = /* glsl */`
  uniform sampler2D profile;
  uniform float wZ;      // crest z
  uniform float wPeak;   // x of the peak
  uniform float wPeel;   // metres it has peeled each way (0 before it breaks)
  uniform float wPre;    // stage before it breaks
  uniform float wFade;
  uniform float wH;
  float stageAt(float x) {
    float ax = abs(x - wPeak);
    if (wPeel <= 0.0) return wPre * (1.0 - 0.4 * smoothstep(0.0, 90.0, ax));
    float d = ax - wPeel;
    if (d > 0.0) return 0.5 * (1.0 - 0.38 * smoothstep(0.0, 90.0, d));
    float q = -d;
    return q < 7.0 ? 0.55 + 0.45 * q / 7.0 : q < 21.0 ? 1.0 + 0.35 * (q - 7.0) / 14.0 : min(${B_MAX.toFixed(1)}, 1.35 + 0.65 * (q - 21.0) / 30.0);
  }
  float ampAt(float x, float b) {
    float ax = abs(x - wPeak);
    return wFade * (1.0 - smoothstep(80.0, 210.0, ax)) * (b > 1.35 ? 1.0 - 0.4 * (b - 1.35) / 0.65 : 1.0);
  }
  // xyz: the surface point; w: thinness
  vec4 waveAt(float x, float u, out float b) {
    b = stageAt(x);
    vec2 uv = vec2((u * ${(N - 1).toFixed(1)} + 0.5) / ${N.toFixed(1)}, (b / ${B_MAX.toFixed(1)} * ${(ROWS - 1).toFixed(1)} + 0.5) / ${ROWS.toFixed(1)});
    vec4 s = texture2D(profile, uv);
    float a = ampAt(x, b);
    // A small wave is a smaller copy, front to back as well as in height.
    float k = mix(0.55, 1.0, a);
    return vec4(x, s.y * wH * a, wZ + s.x * k, s.z * a);
  }
`;

// Small swell everywhere: the same on the CPU and in both shaders.
const CHOP = [ // direction (deg, 90 = toward the beach), wavelength, amplitude, steepness
  [84, 41, 0.16, 0.10], [104, 23, 0.10, 0.12], [62, 12, 0.05, 0.12], [128, 6.5, 0.025, 0.10], [40, 3.6, 0.012, 0.07],
].map(([deg, L, A, st]) => {
  const a = THREE.MathUtils.degToRad(deg), k = (2 * Math.PI) / L;
  return { dx: Math.cos(a), dz: Math.sin(a), k, w: Math.sqrt(9.81 * k), A, st };
});
const CHOP_GLSL = /* glsl */`
  uniform vec4 chopA[${CHOP.length}]; uniform vec4 chopB[${CHOP.length}];
  uniform float time;
  vec3 chop(vec2 p, float calm, inout vec3 n) {
    vec3 d = vec3(0.0);
    for (int i = 0; i < ${CHOP.length}; i++) {
      vec4 a = chopA[i]; vec4 b = chopB[i];
      float amp = b.x * calm, st = b.y * calm;
      float ph = a.z * dot(a.xy, p) - a.w * time;
      float c = cos(ph), s = sin(ph);
      d.xz += a.xy * (st / a.z) * c;
      d.y += amp * s;
      n.xz -= a.xy * a.z * amp * c;
    }
    return d;
  }
`;

const SHADE_GLSL = SKY_SAMPLE_GLSL + /* glsl */`
  uniform float time; uniform vec3 camPos;
  uniform sampler2D detailMap;
  uniform vec3 sunLight; uniform vec3 skyLight;
  varying vec3 vWorld; varying vec3 vNormal;
  varying float vFoam; varying float vThin; varying float vLift;

  vec3 shadeWater(vec3 Nbase, float foamIn, float thin, float lift) {
    vec3 toCam = camPos - vWorld;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec2 p = vWorld.xz;
    // The face is a slope: ripples scroll down it as well as across it.
    vec4 d1 = texture2D(detailMap, p / 15.0 + vec2(0.021, 0.013) * time + vec2(0.0, vWorld.y * 0.07));
    vec4 d2 = texture2D(detailMap, p / 5.3 + vec2(-0.034, 0.041) * time + vec2(0.0, vWorld.y * 0.17));
    vec4 d3 = texture2D(detailMap, p / 61.0 + vec2(0.006, -0.010) * time);
    vec2 slope = (d1.rg - 0.5) * 0.5 + (d2.rg - 0.5) * 0.32 + (d3.rg - 0.5) * 0.36;
    vec3 N = normalize(Nbase);
    // Ripples bend the normal in the surface's own plane.
    vec3 T = normalize(cross(N, vec3(0.0, 0.0, 1.0)) + vec3(1e-4));
    vec3 B = cross(T, N);
    N = normalize(N - T * slope.x * 0.9 - B * slope.y * 0.9);
    if (dot(N, V) < 0.0 && dot(Nbase, V) < 0.0) N = -N;   // the underside of the lip, seen from inside the barrel

    float far = smoothstep(40.0, 600.0, dist);
    float ndv = max(dot(N, V), mix(0.05, 0.13, far));
    float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

    // The water's own colour: deep teal over the reef, turquoise in the
    // shallow lagoon behind it.
    float shallow = smoothstep(80.0, 170.0, vWorld.z);
    vec3 deep = mix(vec3(0.004, 0.06, 0.12), vec3(0.03, 0.24, 0.27), shallow);
    vec3 lit = skyLight * 0.8 + sunLight * 0.2;
    vec3 body = deep * lit;
    // Light through the wave: the upper face and the lip glow green and
    // turquoise when the sun is behind them, and a little from any side.
    vec3 Lh = normalize(vec3(sunDir.x, 0.0, sunDir.z));
    float behind = pow(max(dot(-V, Lh), 0.0), 2.0);
    float glow = thin * (0.25 + 1.4 * behind) + lift * (0.15 + 0.6 * behind);
    body += vec3(0.05, 0.62, 0.48) * sunColor * glow * 0.55;

    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 0.03 + 0.09 * far;
    vec4 refl = skySample(normalize(R));
    // A steep face shows more of the water in it than of the sky.
    float steep = clamp(1.0 - Nbase.y, 0.0, 1.0);
    vec3 col = mix(body, refl.rgb * 0.92, F * mix(1.0, 0.45, steep));

    vec3 Hh = normalize(V + sunDir);
    float nh = max(dot(N, Hh), 0.0);
    float spec = pow(nh, mix(1400.0, 520.0, far)) * mix(40.0, 16.0, far) + pow(nh, mix(160.0, 90.0, far)) * 1.4;
    col += sunColor * spec * (1.0 - refl.a * 0.8);

    // Foam: lacy where it thins out, solid in the whitewater, and lit by
    // both the sun and the sky; it glows warm when the sun is behind it.
    float fn = d1.b * 0.65 + d2.b * 0.55 + texture2D(detailMap, p / 2.1 - time * vec2(0.05, 0.08)).b * 0.4;
    float foam = smoothstep(0.3, 0.8, foamIn * (0.5 + fn * 0.8));
    float ndl = max(dot(Nbase, sunDir), 0.0);
    vec3 foamLit = skyLight * 1.05 + sunLight * (0.25 + 0.45 * ndl) + sunColor * behind * 0.35;
    col = mix(col, foamLit, foam);

    return applyHaze(col, dist, -V);
  }
`;

export function createSea({ sky }) {
  const detail = makeDetailTexture();
  const table = buildTable();
  const half = new Uint16Array(ROWS * N * 4);
  for (let i = 0; i < ROWS * N; i++) {
    half[i * 4] = THREE.DataUtils.toHalfFloat(table[i * 3]);
    half[i * 4 + 1] = THREE.DataUtils.toHalfFloat(table[i * 3 + 1]);
    half[i * 4 + 2] = THREE.DataUtils.toHalfFloat(table[i * 3 + 2]);
    half[i * 4 + 3] = 0;
  }
  const profile = new THREE.DataTexture(half, N, ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
  profile.minFilter = profile.magFilter = THREE.LinearFilter;
  profile.wrapS = profile.wrapT = THREE.ClampToEdgeWrapping;
  profile.needsUpdate = true;

  const shared = {
    ...sky.uniforms,
    time: { value: 0 },
    camPos: { value: new THREE.Vector3() },
    detailMap: { value: detail },
    profile: { value: profile },
    chopA: { value: CHOP.map((w) => new THREE.Vector4(w.dx, w.dz, w.k, w.w)) },
    chopB: { value: CHOP.map((w) => new THREE.Vector4(w.A, w.st, 0, 0)) },
  };

  // ---------- one mesh per wave ----------
  // Columns along the crest, tight near the eye; rows along the cross-section.
  const cols = [];
  { let x = 0, s = 0.7; cols.push(0); while (x < 240) { x += s; if (x > 36) s *= 1.06; cols.push(x); cols.unshift(-x); } }
  const waveGeo = new THREE.BufferGeometry();
  {
    const pos = new Float32Array(cols.length * N * 3);
    for (let c = 0; c < cols.length; c++) for (let i = 0; i < N; i++) {
      const k = (c * N + i) * 3;
      pos[k] = cols[c]; pos[k + 1] = i / (N - 1); pos[k + 2] = 0;
    }
    const idx = [];
    for (let c = 0; c < cols.length - 1; c++) for (let i = 0; i < N - 1; i++) {
      const a = c * N + i, b = a + 1, d = a + N, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
    waveGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    waveGeo.setIndex(idx);
  }
  const SPAN = cols[cols.length - 1] - 2;

  const waveVert = CHOP_GLSL + WAVE_GLSL + /* glsl */`
    uniform float meshX;
    varying vec3 vWorld; varying vec3 vNormal;
    varying float vFoam; varying float vThin; varying float vLift;
    void main() {
      float x = meshX + position.x, u = position.y;
      float b, b1, b2;
      vec4 P = waveAt(x, u, b);
      vec4 Px = waveAt(x + 0.6, u, b1);
      vec4 Pu = waveAt(x, u + ${(1 / (N - 1)).toFixed(6)}, b2);
      vec3 n = normalize(cross(Pu.xyz - P.xyz, Px.xyz - P.xyz));
      if (length(Pu.xyz - P.xyz) < 1e-4) n = vec3(0.0, 1.0, 0.0);
      // Swell and chop ride on the wave, calmer on its steep face.
      float face = clamp(1.0 - n.y, 0.0, 1.0);
      vec3 cn = vec3(0.0);
      vec3 d = chop(vec2(x, P.z), mix(1.0, 0.35, face), cn);
      vec3 p = P.xyz + d;
      vNormal = normalize(n + vec3(cn.x, 0.0, cn.z) * n.y);
      vWorld = p;
      vThin = P.w;
      // How far up the face (the upper face glows), and how much foam.
      float xr = (P.z - wZ);
      float hgt = P.y / wH;
      vLift = clamp(hgt * 1.4 - 0.3, 0.0, 1.0) * smoothstep(-2.0, 1.5, xr) * (1.0 - smoothstep(0.9, 1.3, b));
      float bore = smoothstep(0.92, 1.3, b) * smoothstep(-4.0, 0.0, xr) * (1.0 - smoothstep(7.0, 12.0, xr));
      float trail = smoothstep(1.05, 1.7, b) * smoothstep(-32.0, -1.0, xr) * step(xr, 2.0) * 0.75;
      float lipEdge = P.w * smoothstep(0.62, 0.95, b) * 0.7;
      float spill = smoothstep(0.42, 0.55, b) * smoothstep(0.85, 0.98, hgt) * 0.4;
      float aheadFoam = smoothstep(1.0, 1.6, b) * smoothstep(9.0, 4.0, xr) * step(4.0, xr) * 0.5;
      vFoam = clamp(bore + trail + lipEdge + spill + aheadFoam, 0.0, 1.0) * clamp(P.y / wH * 4.0 + 0.4, 0.0, 1.0);
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }`;
  const waveFrag = SHADE_GLSL + /* glsl */`
    void main() {
      vec3 col = shadeWater(vNormal, vFoam, vThin, vLift);
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;

  const waves = [];
  const group = new THREE.Group();
  for (let i = 0; i < WAVES; i++) {
    const u = {
      ...shared,
      meshX: { value: 0 }, wZ: { value: -999 }, wPeak: { value: 0 }, wPeel: { value: 0 }, wPre: { value: 0 }, wFade: { value: 0 }, wH: { value: H },
    };
    const mesh = new THREE.Mesh(waveGeo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: waveVert, fragmentShader: waveFrag, side: THREE.DoubleSide }));
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    waves.push({ i, mesh, u, active: false, t0: 0, z0: 0, xPeak: 0, tBreak: 0, z: -999, peel: 0, pre: 0, fade: 0, h: H, broke: false });
  }

  // ---------- the sea around the waves ----------
  const radii = [0];
  { let r = 0, s = 0.6; while (r < 40) { r += s; radii.push(r); } while (r < 5200) { s *= 1.06; r += s; radii.push(r); } }
  const SEG = 144;
  const seaGeo = new THREE.BufferGeometry();
  {
    const v = [0, 0, 0];
    for (let i = 1; i < radii.length; i++) for (let j = 0; j < SEG; j++) { const a = (j / SEG) * Math.PI * 2; v.push(Math.cos(a) * radii[i], 0, Math.sin(a) * radii[i]); }
    const idx = [], ring = (i, j) => 1 + (i - 1) * SEG + (j % SEG);
    for (let j = 0; j < SEG; j++) idx.push(0, ring(1, j + 1), ring(1, j));
    for (let i = 1; i < radii.length - 1; i++) for (let j = 0; j < SEG; j++) { const a = ring(i, j), b = ring(i, j + 1), c = ring(i + 1, j), d = ring(i + 1, j + 1); idx.push(a, b, c, b, d, c); }
    seaGeo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    seaGeo.setIndex(idx);
  }
  const seaU = { ...shared, waveZ: { value: new THREE.Vector4(-1e5, -1e5, -1e5, 0) }, waveX: { value: new THREE.Vector4() }, residue: { value: new THREE.Vector4() } };
  const sea = new THREE.Mesh(seaGeo, new THREE.ShaderMaterial({
    uniforms: seaU,
    vertexShader: CHOP_GLSL + /* glsl */`
      uniform vec3 camPos;
      varying vec3 vWorld; varying vec3 vNormal; varying vec2 vRest;
      varying float vFoam; varying float vThin; varying float vLift;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
        vRest = p.xz;
        float dist = length(p.xz - camPos.xz);
        vec3 n = vec3(0.0, 1.0, 0.0);
        p += chop(p.xz, 1.0 - smoothstep(300.0, 900.0, dist), n);
        vWorld = p; vNormal = n; vFoam = 0.0; vThin = 0.0; vLift = 0.0;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: SHADE_GLSL + /* glsl */`
      uniform vec4 waveZ; uniform vec4 waveX; uniform vec4 residue;
      varying vec2 vRest;
      void main() {
        // The wave meshes draw here.
        for (int i = 0; i < 3; i++) {
          if (abs(vRest.y - waveZ[i]) < ${(X_FRONT - 0.8).toFixed(1)} && abs(vRest.x - waveX[i]) < ${SPAN.toFixed(1)}) discard;
        }
        // Foam left behind by the whitewater fades out over the reef.
        float foam = 0.0;
        for (int i = 0; i < 3; i++) {
          float back = waveZ[i] + ${X_BACK.toFixed(1)} - vRest.y;
          foam += residue[i] * smoothstep(0.0, 4.0, back) * exp(-back / 40.0) * smoothstep(-90.0, 140.0, vRest.y) * 0.6;
        }
        vec3 col = shadeWater(vNormal, clamp(foam, 0.0, 0.8), 0.0, 0.0);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sea.frustumCulled = false;
  group.add(sea);

  // ---------- CPU side ----------
  const rows = [];
  for (let r = 0; r < ROWS; r++) rows.push(table.subarray(r * N * 3, (r + 1) * N * 3));
  // The ridable surface: a stage's cross-section without its lip (the
  // face under a curl is where it was), as a height for each x.
  function rideRow(b) {
    const f = (Math.min(b, 0.5) / B_MAX) * (ROWS - 1), r0 = Math.floor(f), t = f - r0;
    const A = rows[r0], B = rows[Math.min(ROWS - 1, r0 + 1)];
    return { A, B, t };
  }
  function rowHeight(R, X) {
    // Linear search over a monotonic-in-x curve (stages up to 0.5).
    let y0 = 0;
    for (const [row, w] of [[R.A, 1 - R.t], [R.B, R.t]]) {
      if (w === 0) continue;
      let y = 0;
      for (let i = 0; i < N - 1; i++) {
        const xa = row[i * 3], xb = row[(i + 1) * 3];
        if (X >= xa && X <= xb) { const k = (X - xa) / Math.max(1e-6, xb - xa); y = row[i * 3 + 1] + (row[(i + 1) * 3 + 1] - row[i * 3 + 1]) * k; break; }
      }
      y0 += y * w;
    }
    return y0;
  }
  const chopD = { x: 0, y: 0, z: 0 };
  function chopAt(x, z, t, calm = 1) {
    chopD.x = chopD.y = chopD.z = 0;
    for (const w of CHOP) {
      const ph = w.k * (w.dx * x + w.dz * z) - w.w * t, c = Math.cos(ph), s = Math.sin(ph);
      const h = (w.st * calm) / w.k;
      chopD.x += w.dx * h * c; chopD.z += w.dz * h * c; chopD.y += w.A * calm * s;
    }
    return chopD;
  }

  // The wave's surface where a board is: height (m), slope along z (dy/dz),
  // its stage and amplitude.
  const sample = { y: 0, slope: 0, b: 0, amp: 0, hFrac: 0 };
  function surfaceOn(w, x, X) {
    const b = stageAt(w, x), amp = ampAt(w, x, b), k = 0.55 + 0.45 * amp;
    const R = rideRow(b), Xs = X / k;
    const y = rowHeight(R, Xs) * w.h * amp;
    const y2 = rowHeight(R, Xs + 0.25) * w.h * amp;
    sample.y = y; sample.slope = (y2 - y) / (0.25 * k); sample.b = b; sample.amp = amp; sample.hFrac = y / (w.h || 1);
    return sample;
  }

  // Height of the sea at (x, z): every wave plus the chop.
  function heightAt(x, z, t) {
    let y = chopAt(x, z, t).y;
    for (const w of waves) {
      if (!w.active) continue;
      const X = z - w.z;
      if (X < X_BACK || X > X_FRONT) continue;
      y += surfaceOn(w, x, X).y;
    }
    return y;
  }

  // Starts a wave far out at sea; it breaks on the reef at time tBreak.
  function spawn(t, { xPeak = 0, h = H, lead = 150 } = {}) {
    const w = waves.find((v) => !v.active) || waves.reduce((a, b) => (a.z > b.z ? a : b));
    Object.assign(w, { active: true, t0: t, z0: BREAK_Z - lead, xPeak, h, tBreak: t + lead / C, z: BREAK_Z - lead, peel: 0, pre: 0, fade: 0, broke: false });
    w.mesh.visible = true;
    return w;
  }

  let time = 0;
  function update(camPos, t) {
    time = t;
    shared.time.value = t;
    shared.camPos.value.copy(camPos);
    sea.position.set(Math.round(camPos.x / 0.6) * 0.6, 0, Math.round(camPos.z / 0.6) * 0.6);
    const meshX = Math.round(camPos.x / 0.7) * 0.7;
    const zs = [-1e5, -1e5, -1e5, 0], xs = [0, 0, 0, 0], res = [0, 0, 0, 0];
    for (const w of waves) {
      if (!w.active) continue;
      w.z = w.z0 + C * (t - w.t0);
      w.peel = Math.max(0, PEEL * (t - w.tBreak));
      w.broke = t >= w.tBreak;
      w.pre = 0.5 * sstep(BREAK_Z - 120, BREAK_Z, w.z);
      w.fade = sstep(w.z0, w.z0 + 45, w.z) * (1 - sstep(BREAK_Z + 105, BREAK_Z + 170, w.z));
      if (w.z > BREAK_Z + 175) { w.active = false; w.mesh.visible = false; continue; }
      w.u.meshX.value = meshX;
      w.u.wZ.value = w.z; w.u.wPeak.value = w.xPeak; w.u.wPeel.value = w.broke ? Math.max(0.001, w.peel) : 0; w.u.wPre.value = w.pre; w.u.wFade.value = w.fade; w.u.wH.value = w.h;
      zs[w.i] = w.z; xs[w.i] = meshX;
      res[w.i] = w.broke ? Math.min(1, (t - w.tBreak) / 4) * w.fade : 0;
    }
    seaU.waveZ.value.fromArray(zs); seaU.waveX.value.fromArray(xs); seaU.residue.value.fromArray(res);
  }

  return {
    group, sea, waves, detail, profile, uniforms: shared,
    spawn, update, heightAt, surfaceOn, chopAt,
    stageAt, ampAt,
    get time() { return time; },
  };
}

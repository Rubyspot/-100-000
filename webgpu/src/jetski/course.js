// The course as the game needs it: the centreline and a racing line, where
// the land is (the collision map cut from the same volume as the land you
// see), and everything that floats in the way.
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createCourse(data, collision) {
  const n = data.n, step = data.length / n, P = data.pts, [H, W] = data.maps.collision, rect = data.rect, cell = (rect[2] - rect[0]) / W;
  const x = new Float32Array(n), z = new Float32Array(n), half = new Float32Array(n), tx = new Float32Array(n), tz = new Float32Array(n), lat = new Float32Array(n), roof = new Uint8Array(n);
  for (let i = 0; i < n; i++) { x[i] = P[i][0]; z[i] = P[i][1]; half[i] = P[i][2]; }
  for (let i = 0; i < n; i++) { const a = (i + n - 2) % n, b = (i + 2) % n, l = Math.hypot(x[b] - x[a], z[b] - z[a]); tx[i] = (x[b] - x[a]) / l; tz[i] = (z[b] - z[a]) / l; }
  for (const [a, b] of data.roof) for (let i = a; i < b; i++) roof[i % n] = 1;
  const at = (cp) => { const a = Math.floor(cp), i0 = data.cp[a % data.cp.length], i1 = a + 1 >= data.cp.length ? n : data.cp[a + 1]; return Math.round(i0 + (i1 - i0) * (cp - a)) % n; };

  // Distance to the nearest solid at hull height, metres (negative inside).
  const D = new Int8Array(collision);
  function dist(px, pz) {
    const fx = (px - rect[0]) / cell, fz = (pz - rect[1]) / cell; if (fx < 1 || fz < 1 || fx > W - 2 || fz > H - 2) return 12;
    const i = fx | 0, j = fz | 0, a = fx - i, b = fz - j, o = j * W + i;
    return ((D[o] * (1 - a) + D[o + 1] * a) * (1 - b) + (D[o + W] * (1 - a) + D[o + W + 1] * a) * b) / 10;
  }
  function normal(px, pz, out) { const e = 0.6, gx = dist(px + e, pz) - dist(px - e, pz), gz = dist(px, pz + e) - dist(px, pz - e), l = Math.hypot(gx, gz) || 1; out.x = gx / l; out.z = gz / l; return out; }

  // The right of the way ahead is (-tz, tx) for a course that runs along (tx, tz).
  const rx = (i) => -tz[i], rz = (i) => tx[i];
  const RAMP_CP = [1.62, 4.12, 12.45, 23.62, 25.4], RAMP = { len: 9.5, w: 5.6, lip: 1.6 };
  const ramps = RAMP_CP.map((c) => { const i = at(c), s = c === 25.4 ? 3.5 : 0; return { i, d: i * step, x: x[i] + rx(i) * s, z: z[i] + rz(i) * s, tx: tx[i], tz: tz[i], lat: s }; });

  // Racing line: pull the lap tight inside the channel, straight before ramps.
  const free = (i) => half[i] - 3.4, near = new Uint8Array(n);
  for (const r of ramps) for (let k = -22; k < 14; k++) near[(r.i + k + n) % n] = 1;
  for (let it = 0; it < 900; it++) for (let i = 0; i < n; i++) {
    const g = 9, a = (i + n - g) % n, b = (i + g) % n, mx = (x[a] + rx(a) * lat[a] + x[b] + rx(b) * lat[b]) / 2, mz = (z[a] + rz(a) * lat[a] + z[b] + rz(b) * lat[b]) / 2;
    const want = (mx - x[i]) * rx(i) + (mz - z[i]) * rz(i), f = free(i); lat[i] += (Math.max(-f, Math.min(f, want)) - lat[i]) * 0.5;
  }
  for (const r of ramps) for (let k = -34; k < 22; k++) { const i = (r.i + k + n) % n, w = k < -20 ? (k + 34) / 14 : k > 8 ? (22 - k) / 14 : 1; lat[i] += (r.lat - lat[i]) * w; }

  // Things that float. kind: buoy (moored, gives way), post (solid).
  const things = [], buoy = (i, s, color, slalom = 0) => { const o = { kind: 'buoy', x: x[i] + rx(i) * s, z: z[i] + rz(i) * s, r: 0.62, m: 95, i, side: slalom, color }; if (dist(o.x, o.z) > 1.5) things.push(o); return o; };
  for (const c of [0.6, 1.1, 2.1, 2.6, 3.3, 3.75, 24.35, 24.8, 25.8, 26.3, 26.9, 27.5, 28.2, 28.8, 29.4]) { const i = at(c), w = half[i] - 0.6; buoy(i, -w, 0); buoy(i, w, 1); }
  // The slalom: pass the yellow ones on their right, the pink ones on their left.
  const slalom = [];
  [13.55, 13.9, 14.25, 14.6, 14.95, 15.3].forEach((c, k) => { const s = k % 2 ? 1 : -1, i = at(c), b = buoy(i, s * 1.2, k % 2, -s); b.r = 0.8; b.m = 160; slalom.push(b); });
  { // The line weaves through it, eased in and out of the racing line.
    const E = 55, knots = slalom.map((b, k) => [b.i, (k % 2 ? 1.2 : -1.2) + b.side * 3.1]), first = knots[0], end = knots[knots.length - 1], ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);
    for (let i = first[0] - E; i <= end[0] + E; i++) { const j = (i + n) % n; if (i < first[0]) lat[j] += (first[1] - lat[j]) * ease((i - first[0] + E) / E); else if (i > end[0]) lat[j] += (end[1] - lat[j]) * ease((end[0] + E - i) / E); else { let k = 0; while (k < knots.length - 2 && i > knots[k + 1][0]) k++; const [p, u] = knots[k], [q, v] = knots[k + 1]; lat[j] = u + (v - u) * ease((i - p) / (q - p)); } }
  }
  const gates = [0, 5.35, 11.4, 16.05, 23.05].map((c, k) => { const i = at(c), w = half[i] - 1.6; return { i, d: i * step, x: x[i], z: z[i], yaw: Math.atan2(-tx[i], -tz[i]), half: w, start: k === 0 }; });
  for (const g of gates) for (let k = -30; k <= 30; k++) { const i = (g.i + k + n) % n, w = 0.5 + 0.5 * Math.cos(k / 30 * Math.PI), m = Math.max(0, g.half - 3.4), to = Math.max(-m, Math.min(m, lat[i])); lat[i] += (to - lat[i]) * Math.min(1, w * 1.6); }
  for (const g of gates) for (const s of [-1, 1]) things.push({ kind: 'gate', x: g.x + rx(g.i) * s * g.half, z: g.z + rz(g.i) * s * g.half, r: 1.05, m: Infinity, i: g.i });
  for (const o of things) { o.hx = o.x; o.hz = o.z; o.vx = o.vz = 0; o.tilt = 0; }

  function nearest(px, pz, hint, span = 60) { let best = 1e9, bi = hint; for (let k = -span; k <= span; k++) { const i = (hint + k + n) % n, d = (x[i] - px) ** 2 + (z[i] - pz) ** 2; if (d < best) { best = d; bi = i; } } return bi; }
  function rampHeight(px, pz) {
    for (const r of ramps) { const dx = px - r.x, dz = pz - r.z, a = dx * r.tx + dz * r.tz + RAMP.len / 2, s = dx * -r.tz + dz * r.tx; if (a > -0.2 && a < RAMP.len && Math.abs(s) < RAMP.w / 2) { const t = Math.max(0, a / RAMP.len); return -0.35 + (RAMP.lip + 0.35) * t * (0.62 + 0.38 * t); } }
    return -99;
  }
  return { n, step, length: data.length, x, z, half, tx, tz, lat, roof, at, rx, rz, dist, normal, ramps, RAMP, things, slalom, gates, nearest, rampHeight, wrap, data };
}

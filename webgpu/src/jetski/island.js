// The first race's island as the game needs it: the centreline and racing
// line, where the land is, the ramps, and everything a hull can hit. The
// numbers come from jetski/world.js by way of tools/world_bake.cjs; the
// collisions below are that file's own.
import { THREE } from './env.js';

export const RAMP_LEN = 8, RAMP_W = 6.4, RAMP_LIP = 1.9;
const G0 = -430, GN = 860, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createIsland(data, shore, water) {
  const SAMPLES = data.samples, n = SAMPLES, { step, length, half, walled, wallF, lineLat, cpIdx } = data;
  const pts = [], tans = [], rights = [], x = new Float32Array(n), z = new Float32Array(n), tx = new Float32Array(n), tz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = data.pts[i * 2]; z[i] = data.pts[i * 2 + 1]; tx[i] = data.tans[i * 2]; tz[i] = data.tans[i * 2 + 1];
    pts.push(new THREE.Vector3(x[i], 0, z[i])); tans.push(new THREE.Vector3(tx[i], 0, tz[i])); rights.push(new THREE.Vector3(-tz[i], 0, tx[i]));
  }
  const wrap = (i) => ((i % n) + n) % n, cyc = (a, b) => { const d = Math.abs(a - b) % n; return Math.min(d, n - d); };
  const idxAt = (dist) => wrap(Math.round(dist / step));
  const idxOfCp = (cp) => { const a = Math.floor(cp), i0 = cpIdx[a % cpIdx.length]; let i1 = cpIdx[(a + 1) % cpIdx.length]; if (i1 < i0) i1 += n; return wrap(Math.round(i0 + (i1 - i0) * (cp - a))); };
  function nearest(px, pz, hint = -1, window = 60) {
    let best = 0, bestD = Infinity; const from = hint < 0 ? 0 : hint - window, to = hint < 0 ? n : hint + window;
    for (let o = from; o < to; o++) { const i = wrap(o), d = (x[i] - px) ** 2 + (z[i] - pz) ** 2; if (d < bestD) { bestD = d; best = i; } }
    return { idx: best, lat: (px - x[best]) * rights[best].x + (pz - z[best]) * rights[best].z, dist: Math.sqrt(bestD) };
  }

  // Signed distance to the shore, metres: positive over water.
  const sdf = new Int16Array(shore);
  function landDist(px, pz) {
    const fx = px - G0 - 0.5, fz = pz - G0 - 0.5; if (fx < 0 || fz < 0 || fx >= GN - 1 || fz >= GN - 1) return 999;
    const x0 = Math.floor(fx), z0 = Math.floor(fz), ax = fx - x0, az = fz - z0, i = z0 * GN + x0;
    return ((sdf[i] * (1 - ax) + sdf[i + 1] * ax) * (1 - az) + (sdf[i + GN] * (1 - ax) + sdf[i + GN + 1] * ax) * az) / 256;
  }
  // The light at the water: sky and sun, 0..1 (the same map the water draws with).
  const W = new Uint8Array(water), WN = 1024;
  function light(px, pz, out) {
    const fx = clamp((px - G0) / GN * WN - 0.5, 0, WN - 1.001), fz = clamp((pz - G0) / GN * WN - 0.5, 0, WN - 1.001), i = fx | 0, j = fz | 0, a = fx - i, b = fz - j, o = (j * WN + i) * 4, r = WN * 4;
    const at = (k) => ((W[o + k] * (1 - a) + W[o + 4 + k] * a) * (1 - b) + (W[o + r + k] * (1 - a) + W[o + r + 4 + k] * a) * b) / 255;
    out.x = 1 - at(3); out.y = at(2); out.z = 0; return out;
  }

  // Ramps rise along the way round (local -z): foot first, lip last.
  const ramps = data.ramps.map((idx) => { const t = tans[idx], start = pts[idx].clone().addScaledVector(t, -RAMP_LEN / 2); return { idx, i: idx, d: idx * step, x: x[idx], z: z[idx], lat: 0, start, t, r: rights[idx], yaw: Math.atan2(-t.x, -t.z), base: 0 }; });
  function rampHeight(px, pz) {
    for (const r of ramps) { const dx = px - r.start.x, dz = pz - r.start.z, a = dx * r.t.x + dz * r.t.z; if (a < 0 || a > RAMP_LEN || Math.abs(dx * r.r.x + dz * r.r.z) > RAMP_W / 2) continue; return r.base + 0.05 + (a / RAMP_LEN) * (RAMP_LIP - 0.05); }
    return -Infinity;
  }
  const gates = data.gates.map((g) => ({ ...g, x: x[g.idx], z: z[g.idx], pos: pts[g.idx], right: rights[g.idx] }));
  const roof = new Uint8Array(n); for (const a of data.arches) for (let i = 0; i < n; i++) if (cyc(a, i) * step < 7) roof[i] = 1;

  // ---------- things in the water you can hit ----------
  // Seen from above each is a disc, with a top that a jump can clear (a ramp's
  // side tube is a capsule, so a hull slides along it). Buoys and pool floats
  // are moored: a hull knocks them aside and they swing back.
  const things = [], TH = 12, cells = new Map();
  function addThing(o) { Object.assign(o, { ox: 0, oz: 0, vx: 0, vz: 0, dip: 0, under: 0 }); things.push(o); const key = Math.floor(o.x / TH) + ',' + Math.floor(o.z / TH); if (!cells.has(key)) cells.set(key, []); cells.get(key).push(o); }
  for (const [bx, bz, side] of data.buoys) addThing({ kind: 'buoy', x: bx, z: bz, r: 0.55, top: 0.75, mass: 80, moor: 2.4, color: side < 0 ? 1 : 0 });
  gates.forEach((g, k) => { for (const s of [-1, 1]) addThing({ kind: 'gate', x: g.x + g.right.x * s * g.half, z: g.z + g.right.z * s * g.half, r: (k === 0 ? 0.62 : 0.42) * 2.4, top: 1.0, mass: Infinity }); });
  for (const f of data.floats) addThing({ kind: 'float', x: f.x, z: f.z, r: 1.95, top: 1.2, mass: 60, moor: 5, shape: f.kind, yaw: f.yaw, ph: f.ph, spin: f.spin, spin0: f.spin });
  for (const rp of ramps) for (const s of [-1, 1]) {
    const a0 = -0.2, a1 = RAMP_LEN + 0.2, side = s * (RAMP_W / 2 + 0.2), ax = rp.start.x + rp.r.x * side + rp.t.x * a0, az = rp.start.z + rp.r.z * side + rp.t.z * a0, bx = rp.start.x + rp.r.x * side + rp.t.x * a1, bz = rp.start.z + rp.r.z * side + rp.t.z * a1;
    addThing({ kind: 'ramp', x: (ax + bx) / 2, z: (az + bz) / 2, r: 0.45, top: 0.55, rise: RAMP_LIP, mass: Infinity, ramp: rp, seg: { ax, az, dx: bx - ax, dz: bz - az, len2: (bx - ax) ** 2 + (bz - az) ** 2, a0, a1 }, half: (a1 - a0) / 2 });
  }

  // The hull seen from above: discs along its length (bow at -z).
  const HULL_DISCS = [[-1.25, 0.4], [-0.6, 0.58], [0.1, 0.62], [0.85, 0.6]];
  const I_YAW = 300, CRAFT_MASS = 350;
  const bumpResult = { hit: 0, kind: '', x: 0, z: 0 };
  // Keeps a craft out of the things in the water (water: the sea's height
  // there; buoys and floats ride it). Returns the hardest contact this step:
  // { hit: closing speed, kind, x, z (where) }.
  function bump(c, water = 0) {
    bumpResult.hit = 0; bumpResult.kind = '';
    const s = Math.sin(c.yaw), co = Math.cos(c.yaw);
    const cx = Math.floor(c.x / TH), cz = Math.floor(c.z / TH);
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cz - 1; b <= cz + 1; b++) {
      const list = cells.get(a + ',' + b);
      if (!list) continue;
      for (const o of list) {
        if (o.under > 0) continue; // pushed under the hull
        const top = o.top + (o.ramp ? o.ramp.base : o.kind === 'gate' ? 0 : water);
        if (c.y > top + (o.rise || 0)) continue; // in the air over it
        let ox = o.x + o.ox, oz = o.z + o.oz;
        const reach = o.r + (o.half || 0) + 2.2;
        if (Math.abs(c.x - ox) > reach || Math.abs(c.z - oz) > reach) continue;
        let deep = 0, nx = 0, nz = 0, lever = 0;
        for (const [zc, rc] of HULL_DISCS) {
          const px = c.x + s * zc, pz = c.z + co * zc;
          let qx = ox, qz = oz;
          if (o.seg) {
            // The nearest point of the tube's axis, and the tube's top there.
            const g = o.seg, f = clamp(((px - g.ax) * g.dx + (pz - g.az) * g.dz) / g.len2, 0, 1);
            qx = g.ax + g.dx * f; qz = g.az + g.dz * f;
            if (c.y > top + o.rise * clamp((g.a0 + (g.a1 - g.a0) * f) / RAMP_LEN, 0, 1)) continue;
          }
          const dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz);
          const pen = rc + o.r - d;
          if (pen > deep && d > 1e-4) { deep = pen; nx = dx / d; nz = dz / d; lever = zc; ox = qx; oz = qz; }
        }
        if (deep <= 0) continue;
        // A moored thing whose line is taut doesn't give any further. A buoy
        // then goes under the hull instead, and pops up again behind it.
        let iO = o.mass === Infinity ? 0 : 1 / o.mass;
        if (iO && Math.hypot(o.ox - nx * deep, o.oz - nz * deep) > o.moor) {
          if (o.kind === 'buoy') {
            const v = Math.max(0, -((c.vx - o.vx) * nx + (c.vz - o.vz) * nz));
            o.under = 0.9; o.vx = o.vz = 0;
            c.vx *= 0.72; c.vz *= 0.72; c.vy = Math.max(c.vy, 0.9);
            if (v > bumpResult.hit) { bumpResult.hit = v; bumpResult.kind = o.kind; bumpResult.x = ox + nx * o.r; bumpResult.z = oz + nz * o.r; }
            continue;
          }
          iO = 0;
        }
        const iM = 1 / CRAFT_MASS, share = iM / (iM + iO);
        c.x += nx * deep * share; c.z += nz * deep * share;
        o.ox -= nx * deep * (1 - share); o.oz -= nz * deep * (1 - share);
        const rv = (c.vx - o.vx) * nx + (c.vz - o.vz) * nz;
        if (rv >= 0) continue;
        const j = (-(1 + (iO ? 0.35 : 0.25)) * rv) / (iM + iO);
        c.vx += j * iM * nx; c.vz += j * iM * nz;
        o.vx -= j * iO * nx; o.vz -= j * iO * nz;
        o.dip = Math.min(0.5, o.dip + -rv * 0.04);
        // Scraping along it costs a little speed; off-centre it turns the hull.
        const keep = 1 - Math.min(0.12, -rv * 0.012);
        c.vx *= keep; c.vz *= keep;
        c.yawRate += clamp((j * lever * (co * nx - s * nz)) / I_YAW * 0.25, -1.2, 1.2);
        if (o.shape !== undefined) o.spin += clamp(((c.vx * nz - c.vz * nx) * 0.004), -0.05, 0.05);
        if (-rv > bumpResult.hit) {
          bumpResult.hit = -rv; bumpResult.kind = o.kind;
          bumpResult.x = ox + nx * o.r; bumpResult.z = oz + nz * o.r;
        }
      }
    }
    return bumpResult;
  }
  // The moored ones swing back on their lines, slowed by the water.
  function stepThings(dt) {
    for (const o of things) {
      if (o.mass === Infinity || (o.ox === 0 && o.oz === 0 && o.vx === 0 && o.vz === 0 && o.under <= 0 && o.dip < 1e-3)) continue;
      const k = o.kind === 'buoy' ? 9 : 2.5, dmp = o.kind === 'buoy' ? 2.2 : 1.4;
      o.vx += (-o.ox * k - o.vx * dmp) * dt; o.vz += (-o.oz * k - o.vz * dmp) * dt;
      o.ox += o.vx * dt; o.oz += o.vz * dt;
      const d = Math.hypot(o.ox, o.oz);
      if (d > o.moor) {
        o.ox *= o.moor / d; o.oz *= o.moor / d;
        const out = (o.vx * o.ox + o.vz * o.oz) / o.moor;
        if (out > 0) { o.vx -= out * o.ox / o.moor; o.vz -= out * o.oz / o.moor; }
      }
      if (o.under > 0) { o.under -= dt; o.dip += (1.1 - o.dip) * Math.min(1, dt * 12); }
      else o.dip *= Math.exp(-dt * 3);
      if (Math.abs(o.ox) + Math.abs(o.oz) < 1e-3 && Math.abs(o.vx) + Math.abs(o.vz) < 1e-3) { o.ox = o.oz = o.vx = o.vz = 0; }
    }
  }
  function resetThings() { for (const o of things) o.ox = o.oz = o.vx = o.vz = o.dip = o.under = 0; }

  // Keep a craft off the land: it slides along shores and walls. The speed
  // into the rock is removed (with a small bounce) and a little is lost.
  // Returns { hit: speed into the land, scrape: 0..1 }.
  const HULL = 1.15;
  const hitResult = { hit: 0, scrape: 0, nx: 0, nz: 0 };
  function collide(c, dt) {
    hitResult.hit = 0; hitResult.scrape = 0;
    const d = landDist(c.x, c.z);
    if (d >= HULL) return hitResult;
    let gx = landDist(c.x + 1.2, c.z) - landDist(c.x - 1.2, c.z), gz = landDist(c.x, c.z + 1.2) - landDist(c.x, c.z - 1.2);
    const gl = Math.hypot(gx, gz);
    if (gl < 1e-4) return hitResult;
    gx /= gl; gz /= gl;
    const push = Math.min(HULL - d, 12 * dt + 0.05);
    c.x += gx * push; c.z += gz * push;
    const vn = c.vx * gx + c.vz * gz;
    if (vn < 0) {
      c.vx -= gx * vn * 1.2; c.vz -= gz * vn * 1.2;
      const keep = 1 - Math.min(0.22, -vn * 0.022);
      c.vx *= keep; c.vz *= keep;
      // Turn the nose along the wall a little.
      const side = Math.sign(gx * Math.cos(c.yaw) - gz * Math.sin(c.yaw)) || 1;
      c.yawRate -= side * 0.5 * Math.min(1, -vn / 4);
    }
    const sp = Math.hypot(c.vx, c.vz);
    if (sp > 0.1) { const k = 1 - Math.min(0.4, dt * 0.5); c.vx *= k; c.vz *= k; }
    hitResult.hit = Math.max(0, -vn); hitResult.scrape = Math.min(1, sp / 15); hitResult.nx = gx; hitResult.nz = gz;
    return hitResult;
  }

  // How enclosed the water is at a sample (0 open .. 1 under an arch), for reverb and echo.
  const enclosure = (i) => (roof[i] ? 1 : walled[i] ? 0.45 + 0.4 * wallF[i] : 0);
  return { SAMPLES, n, step, length, pts, tans, rights, x, z, tx, tz, half, walled, wallF, lineLat, lat: lineLat, roof, rx: (i) => -tz[i], rz: (i) => tx[i], wrap: wrapAngle, idxAt, idxOfCp, nearest, landDist, light, ramps, rampHeight, gates, things, bump, stepThings, resetThings, collide, enclosure, data };
}

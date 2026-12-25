// A sit-down jetski: 3.3 m, 400 kg with its rider, as a rigid body on moving water.
//
// The hull is twelve patches (a keel line and two chines). Each one feels the
// water where it is: buoyancy by how deep it sits, slamming and damping by how
// fast it meets the surface, and planing lift that grows with the square of
// the speed. Nothing else holds the hull up, so the rest follows from it: the
// bow rises as you open the throttle and comes down when she planes, she skips
// over chop, flies off a wave, a wake or a ramp, and lands hard or soft
// depending on how the nose comes down.
//
// The pump pushes only while its intake is in the water, and the nozzle steers
// only while the pump pushes: let go of the throttle and she runs wide, as real
// ones do. The keel grips up to a limit, past it she slides.
const G = 9.81, MASS = 400, IP = 420, IR = 95;
const PATCH = [];
for (const [z, keel, chine, a] of [[-1.42, 0.34, 0.60, 0.55], [-0.62, 0.07, 0.27, 1], [0.25, 0, 0.17, 1.12], [1.18, 0, 0.16, 1.08]]) PATCH.push([0, keel, z, a * 1.1], [-0.46, chine, z, a * 0.75], [0.46, chine, z, a * 0.75]);
const AREA = PATCH.reduce((s, p) => s + p[3], 0), DRAFT = 0.27, KB = MASS * G / (AREA * DRAFT * 0.55), CB = 620;
export const TOP = 23.5;                       // m/s, about 85 km/h
const THRUST = MASS * 7.4, LIN = 52, QUAD = (THRUST - LIN * TOP) / (TOP * TOP);
const CG = 0.36;                               // the weight sits aft of the middle: engine, fuel, rider
const TURN = 1.35, GRIP = 15.5;                // rad/s at full lock; m/s² the keel holds
export const HULL = [[0, -1.62], [-0.42, -1.05], [0.42, -1.05], [-0.58, 0], [0.58, 0], [-0.55, 1.35], [0.55, 1.35], [0, 1.5]];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Craft {
  constructor() { this.reset(0, 0, 0, 0); }
  reset(x, z, yaw, y = 0) {
    Object.assign(this, { x, y: y - DRAFT, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, roll: 0, wy: 0, wp: 0, wr: 0, steer: 0, rpm: 0, throttle: 0, wet: 1, intake: true, air: 0, airborne: false,
      speed: 0, fwd: 0, slip: 0, boost: 0, power: 1, landing: 0, slam: 0, lat: 0, scrape: 0, bowLoad: 0 });
  }
  // ctl: { throttle 0..1, steer -1..1 (left +), lean -1..1 (left +), pitch -1..1 (back +) }
  // env: { water(x, z, out {y, vy}), ramp(x, z) }
  step(dt, ctl, env) {
    const n = Math.max(1, Math.ceil(dt * 200)), h = dt / n; this.landing = 0; this.slam = 0; for (let i = 0; i < n; i++) this.sub(h, ctl, env);
    this.boost = Math.max(0, this.boost - dt); this.speed = Math.hypot(this.vx, this.vz);
  }
  sub(h, ctl, env) {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), fx = -sy, fz = -cy, rx = cy, rz = -sy, sp = Math.sin(this.pitch), cp = Math.cos(this.pitch), sr = Math.sin(this.roll);
    const u = this.vx * fx + this.vz * fz, v = this.vx * rx + this.vz * rz, uu = Math.max(0, u);
    let Fy = 0, Tp = 0, Tr = 0, wet = 0, intake = false, ramp = false, bow = 0; const W = env.w || (env.w = { y: 0, vy: 0 });
    for (let i = 0; i < 12; i++) {
      const p = PATCH[i], zz = p[2] * cp + (p[1] - 0.4) * sp, px = this.x + rx * p[0] - fx * zz, pz = this.z + rz * p[0] - fz * zz;
      const py = this.y + p[1] * cp - p[2] * sp + p[0] * sr, vpy = this.vy - p[2] * this.wp + p[0] * this.wr;
      env.water(px, pz, W); let top = W.y, vs = W.vy, hard = 1; const r = env.ramp(px, pz);
      if (r > top) { top = r; vs = 0; hard = 5.5; ramp = true; const r2 = env.ramp(px + fx * 0.3, pz + fz * 0.3); if (r2 > -50) vs = (r2 - r) / 0.3 * uu; }
      const d = top - py; if (d <= 0) continue; wet++; if (i === 9) intake = d > 0.02;
      const a = p[3], im = Math.min(1, d / 0.10), rel = vpy - vs;
      let f = KB * hard * a * Math.min(d, 0.55) - CB * hard * a * rel * (rel < 0 ? 1 : 0.55) * im;
      // Planing: the bottom meets the water at the hull's trim plus its own curve toward the bow.
      if (hard === 1) f += 15 * a * uu * uu * im * clamp(this.pitch + 0.040 + (p[2] < 0 ? -p[2] * 0.055 : 0), 0, 0.34);
      if (f < 0) f = 0; f = Math.min(f, MASS * 26 * a / 3);
      Fy += f; Tp += (CG - p[2]) * f; Tr += p[0] * f; if (p[2] < -1) bow += f; if (rel < -2.2 && i % 3 === 0) this.slam = Math.max(this.slam, -rel);
    }
    const w = wet / 12; this.wet = w; this.intake = intake; this.bowLoad = bow / (MASS * G);
    if (!wet) { this.air += h; if (this.air > 0.1) this.airborne = true; } else { if (this.airborne) this.landing = Math.max(this.landing, Math.max(0, W.vy - this.vy) + 0.01); this.airborne = false; this.air = 0; }
    // Engine and pump.
    const want = intake || ramp ? ctl.throttle : Math.min(1.15, ctl.throttle * 1.18 + 0.06); this.rpm += (want - this.rpm) * Math.min(1, h / (intake ? (want > this.rpm ? 0.30 : 0.42) : 0.11)); this.throttle = ctl.throttle;
    const go = this.boost > 0 ? 1.5 : 1, bite = intake ? 1 : ramp ? 0.45 : 0, T = THRUST * this.power * go * Math.min(1, this.rpm) ** 1.7 * bite;
    let Fu = T; Tp += T * 0.34;                                   // the jet leaves low: the bow comes up
    if (w > 0) { Fu -= (LIN * u + QUAD * u * Math.abs(u)) * (0.45 + 0.55 * Math.min(1, w * 1.5)) * (ramp ? 0.25 : 1); Fu -= MASS * 2.3 * Math.exp(-(((u - 4.6) / 2.4) ** 2)) * Math.min(1, w * 1.4); }
    Fu -= 0.45 * u * Math.abs(u); Fu -= Math.sign(u) * MASS * 0.15 * Math.abs(this.wy * u) * w;
    // The keel: it stops a slide until the slide is too much for it.
    const hold = MASS * GRIP * (0.25 + 0.75 * Math.min(1, w * 1.6)), Fv = w > 0 ? clamp(-v * MASS * 5.2, -hold, hold) : -v * 12; this.slip = v;
    // Steering.
    this.steer += (ctl.steer - this.steer) * Math.min(1, h / 0.075);
    if (intake) { const a = 0.30 + 0.70 * Math.min(1, this.rpm), rate = Math.min(TURN * clamp(Math.abs(u) / 5, 0.32, 1), GRIP * 0.98 / Math.max(4, Math.abs(u))); this.wy += (this.steer * rate * a * (u < -0.5 ? -1 : 1) - this.wy) * Math.min(1, h / 0.17); }
    else this.wy *= 1 - Math.min(1, h * (w > 0 ? 2.5 : 0.35));
    // She banks into the turn, and with the rider.
    const bank = clamp(this.wy * uu / G * 0.62 + (ctl.lean || 0) * 0.24, -0.52, 0.52);
    if (w > 0) { Tr += (bank - this.roll) * 2400 * Math.min(1, w * 2) - this.wr * 420; Tp += -this.wp * 640 + (ctl.pitch || 0) * 260; }
    else { Tr += -this.roll * 260 - this.wr * 90; Tp += -(this.pitch + 0.03 - (ctl.pitch || 0) * 0.30) * 520 - this.wp * 260; }
    this.wp += Tp / IP * h; this.wr += Tr / IR * h; this.pitch += this.wp * h; this.roll += this.wr * h; this.yaw += this.wy * h;
    if (this.pitch > 0.7 || this.pitch < -0.5) { this.pitch = clamp(this.pitch, -0.5, 0.7); this.wp *= 0.2; } if (Math.abs(this.roll) > 0.7) { this.roll = clamp(this.roll, -0.7, 0.7); this.wr *= 0.2; }
    this.vx += (Fu * fx + Fv * rx) / MASS * h; this.vz += (Fu * fz + Fv * rz) / MASS * h; this.vy += (Fy / MASS - G) * h; if (w > 0.3) this.vy *= 1 - 0.9 * h;
    this.x += this.vx * h; this.z += this.vz * h; this.y += this.vy * h; this.fwd = u;
  }
}

// An impulse at a point of the hull: it can spin the hull as well as stop it.
function impulse(c, px, pz, nx, nz, bounce, rub, minv = Infinity) {
  const lx = px - c.x, lz = pz - c.z, vx = c.vx + c.wy * lz, vz = c.vz - c.wy * lx, vn = vx * nx + vz * nz; if (vn >= 0) return 0;
  const arm = lz * nx - lx * nz, IY = 700, j = -(1 + bounce) * vn / (1 / MASS + arm * arm / IY + 1 / minv), tx = -nz, tz = nx, vt = vx * tx + vz * tz, f = clamp(-vt * MASS * 0.25, -rub * j, rub * j);
  c.vx += (nx * j + tx * f) / MASS; c.vz += (nz * j + tz * f) / MASS; c.wy = clamp(c.wy + arm * j / IY * 0.7, -1.6, 1.6); return -vn;
}
const _n = { x: 0, z: 0 };
// The hull's outline against the land. Returns the hardest hit (m/s) and sets c.scrape.
export function hitLand(c, course) {
  if (course.dist(c.x, c.z) > 2.6) { c.scrape = 0; return 0; }
  const s = Math.sin(c.yaw), k = Math.cos(c.yaw); let hit = 0, touch = 0, px0 = 0, pz0 = 0;
  for (let it = 0; it < 2; it++) for (const [hx, hz] of HULL) {
    const px = c.x + k * hx + s * hz, pz = c.z - s * hx + k * hz, d = course.dist(px, pz); if (d >= 0) continue;
    course.normal(px, pz, _n); c.x -= _n.x * d * 0.8; c.z -= _n.z * d * 0.8; touch = 1; const v = impulse(c, px, pz, _n.x, _n.z, 0.22, 0.18); if (v > hit) { hit = v; px0 = px; pz0 = pz; }
  }
  c.scrape = touch ? Math.min(1, c.speed / 12) : 0; c.hitX = px0; c.hitZ = pz0; return hit;
}
// Against floating things: discs that give way (buoys) or not (gate feet), and the sides and back of ramps.
export function hitThings(c, course, height, report) {
  const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
  for (const o of course.things) {
    const dx = o.x - c.x, dz = o.z - c.z; if (dx * dx + dz * dz > 9 || c.y > height(o.x, o.z) + 1.1) continue;
    const a = clamp(dx * s + dz * k, -1.15, 1.05), qx = c.x + s * a, qz = c.z + k * a, ex = qx - o.x, ez = qz - o.z, d = Math.hypot(ex, ez) || 1e-3, R = o.r + (a < -0.6 ? 0.40 : 0.56); if (d > R) continue;
    const nx = ex / d, nz = ez / d, solid = o.m === Infinity; if (solid) { c.x += nx * (R - d); c.z += nz * (R - d); } else { o.x -= nx * (R - d); o.z -= nz * (R - d); }
    const v = impulse(c, qx - nx * 0.5, qz - nz * 0.5, nx, nz, solid ? 0.3 : 0.1, 0.1, o.m); if (!solid && v > 0) { const p = v * 1.1 * MASS / (MASS + o.m); o.vx -= nx * p; o.vz -= nz * p; } if (v > 0.6) report(o.kind, v, o.x, o.z);
  }
  for (const r of course.ramps) {
    const dx = c.x - r.x, dz = c.z - r.z, L = course.RAMP; if (dx * dx + dz * dz > 80) continue;
    const a = dx * r.tx + dz * r.tz, b = -dx * r.tz + dz * r.tx, inA = L.len / 2 + 0.5 - Math.abs(a), inB = L.w / 2 + 0.5 - Math.abs(b), top = course.rampHeight(c.x, c.z);
    if (inA <= 0 || inB <= 0 || (top > -50 && c.y > top - 0.55) || (a < -L.len / 2 + 2.2 && Math.abs(b) < L.w / 2)) continue; if (c.y > -0.35 + (L.lip + 0.35) * (a / L.len + 0.5) - 0.35) continue;
    let nx, nz, p; if (inB < inA || a < 0) { const q = Math.sign(b); nx = -r.tz * q; nz = r.tx * q; p = inB; } else { nx = r.tx; nz = r.tz; p = inA; }
    c.x += nx * p; c.z += nz * p; const v = impulse(c, c.x - nx * 0.5, c.z - nz * 0.5, nx, nz, 0.2, 0.1); if (v > 0.6) report('ramp', v, c.x - nx, c.z - nz);
  }
}
export function moveThings(course, dt) { for (const o of course.things) { if (o.m === Infinity) continue; o.vx += (o.hx - o.x) * 2.2 * dt; o.vz += (o.hz - o.z) * 2.2 * dt; const k = Math.exp(-1.1 * dt); o.vx *= k; o.vz *= k; o.x += o.vx * dt; o.z += o.vz * dt; } }
// Two hulls: discs along both. Returns the closing speed.
export function bump(a, b) {
  let best = 0, nx = 0, nz = 0; for (const p of [-0.95, 0, 0.9]) for (const q of [-0.95, 0, 0.9]) { const dx = a.x + Math.sin(a.yaw) * p - b.x - Math.sin(b.yaw) * q, dz = a.z + Math.cos(a.yaw) * p - b.z - Math.cos(b.yaw) * q, d = Math.hypot(dx, dz) || 1e-3; if (1.2 - d > best) { best = 1.2 - d; nx = dx / d; nz = dz / d; } }
  if (!best || Math.abs(a.y - b.y) > 0.9) return 0; a.x += nx * best / 2; a.z += nz * best / 2; b.x -= nx * best / 2; b.z -= nz * best / 2; const v = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz; if (v >= 0) return 0;
  a.vx -= nx * v * 0.6; a.vz -= nz * v * 0.6; b.vx += nx * v * 0.6; b.vz += nz * v * 0.6; return -v;
}

// Rides the racing line: Jane, and the test rider.
export function pilot(c, course, s, side = 0, skill = 1) {
  const n = course.n, look = 5.5 + c.speed * 0.52, i = (s.i + Math.round(look / course.step)) % n; let lat = course.lat[i] + side;
  const f = course.half[i] - 2.4; lat = clamp(lat, -f, f); let tx = course.x[i] + course.rx(i) * lat, tz = course.z[i] + course.rz(i) * lat;
  for (const r of course.ramps) { let d = r.d - s.i * course.step; if (d < -course.length / 2) d += course.length; if (d > 1 && d < 34) { const k = Math.min(clamp(side, -1, 1), 1); tx = r.x + r.tx * 4.7 - r.tz * k; tz = r.z + r.tz * 4.7 + r.tx * k; } }
  const o = s.i, l0 = clamp(course.lat[o] + side, 2.4 - course.half[o], course.half[o] - 2.4), cross = clamp((c.x - course.x[o] - course.rx(o) * l0) * course.rx(o) + (c.z - course.z[o] - course.rz(o) * l0) * course.rz(o), -4, 4);
  const rel = course.wrap(Math.atan2(-(tx - c.x), -(tz - c.z)) - c.yaw);
  // How sharp it gets ahead, and the speed that allows.
  let worst = 0; for (let k = 4; k < 34; k += 5) { const a = (s.i + k) % n, b = (a + 9) % n, q = Math.abs(course.wrap(Math.atan2(course.tx[b], course.tz[b]) - Math.atan2(course.tx[a], course.tz[a]))) / (9 * course.step); worst = Math.max(worst, q); }
  const vmax = Math.sqrt(GRIP * 0.95 * skill / Math.max(worst, 0.012)); return { steer: clamp(rel * 2.9 + cross * 0.07 - c.wy * 0.22, -1, 1), throttle: clamp((vmax - c.speed) * 0.5 + 0.7, 0.25, 1), lean: 0, pitch: 0 };
}

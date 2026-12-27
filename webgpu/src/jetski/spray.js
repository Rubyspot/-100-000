// Spray: water thrown up as sheets and drops, one instanced draw. Drops fly
// on their own on the CPU, fall back and fade; they glow when the sun is
// behind them, as real spray does.
import { Fn, attribute, cameraPosition, clamp, cross, dot, float, max, mix, normalize, positionGeometry, positionWorld, pow, smoothstep, sub, texture, uniform, uv, varying, vec2, vec3, vec4, length } from 'three/tsl';
import { THREE } from './env.js';

function atlas() {
  const S = 256, c = document.createElement('canvas'); c.width = S * 2; c.height = S; const g = c.getContext('2d'); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const blob = (x, y, r, a) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(255,255,255,${a})`); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); };
  for (let i = 0; i < 70; i++) { const a = rnd() * 6.28, d = rnd() ** 0.8 * 76; blob(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 10 + rnd() * 34 * (1 - d / 110), 0.20); }        // mist
  for (let i = 0; i < 260; i++) { const a = rnd() * 6.28, d = rnd() ** 0.6 * 112; blob(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 1.2 + rnd() * 4.2, 0.9); }
  for (let i = 0; i < 120; i++) { const a = rnd() * 6.28, d = rnd() ** 0.7 * 110; blob(S * 1.5 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 2 + rnd() * 7, 1); }                          // drops
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; return t;
}

export function createSpray({ env, max: N = 420 }) {
  const map = atlas(), geo = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1); geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
  const a = new Float32Array(N * 4), b = new Float32Array(N * 4), aA = new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage), bA = new THREE.InstancedBufferAttribute(b, 4).setUsage(THREE.DynamicDrawUsage); geo.setAttribute('ps', aA); geo.setAttribute('fx', bA);
  const ps = attribute('ps', 'vec4'), fx = attribute('fx', 'vec4');            // place, size; opacity, turn, kind, sunlight
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  mat.positionNode = Fn(() => { const z = normalize(cameraPosition.sub(ps.xyz)), x = normalize(cross(vec3(0, 1, 0), z)), y = cross(z, x), c = fx.y.cos(), s = fx.y.sin(), q = positionGeometry; return ps.xyz.add(x.mul(q.x.mul(c).sub(q.y.mul(s))).add(y.mul(q.x.mul(s).add(q.y.mul(c)))).mul(ps.w)); })();
  const vF = varying(fx, 'vSprayFx');
  mat.colorNode = Fn(() => {
    const m = texture(map, vec2(uv().x.mul(0.5).add(vF.z.mul(0.5)), uv().y)).a, V = normalize(cameraPosition.sub(positionWorld)), back = pow(max(dot(V.negate(), env.u.sunDir), 0), 5), near = smoothstep(0.5, 1.6, length(cameraPosition.sub(positionWorld)));
    const c = env.u.up.mul(0.95).add(env.u.side.mul(0.45)).add(env.u.sun.mul(vF.w).mul(back.mul(0.9).add(0.20)));
    return vec4(env.finish(c), m.mul(vF.x).mul(near));
  })();
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 12;
  const P = Array.from({ length: N }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0, g: 0, t: 0, life: 1, o: 1, r: 0, k: 0, sun: 1 })); let next = 0, floor = () => 0;
  const R = Math.random;
  function put(x, y, z, vx, vy, vz, s, g, life, o, k, sun) { const p = P[next]; next = (next + 1) % N; Object.assign(p, { on: true, x, y, z, vx, vy, vz, s, g, t: 0, life, o, r: R() * 6.28, k, sun }); }
  const carry = new Map();
  return {
    mesh, put, set surface(f) { floor = f; },
    // A round splash: how hard in m/s.
    burst(x, y, z, power, sun = 1, vx = 0, vz = 0) { const n = Math.min(64, 6 + power * 10 | 0), v = 1.4 + power * 0.62; for (let i = 0; i < n; i++) { const an = R() * 6.28, h = 0.35 + R(); put(x + Math.cos(an) * 0.7, y, z + Math.sin(an) * 0.7, vx * 0.6 + Math.cos(an) * v * h, v * (0.7 + R() * 0.9), vz * 0.6 + Math.sin(an) * v * h, 0.28 + R() * 0.35, 0.9 + R(), 0.55 + R() * 0.55, 0.62, i % 3 ? 1 : 0, sun); } },
    // What a hull throws: sheets off both chines, and the jet behind.
    craft(id, dt, c, water, sun, rich = 1) {
      if (c.wet <= 0 && c.airborne) return; const slip = c.vx * Math.cos(c.yaw) - c.vz * Math.sin(c.yaw), k = Math.min(1, c.speed / 16), s = Math.sin(c.yaw), q = Math.cos(c.yaw), st = carry.get(id) || carry.set(id, { side: 0, jet: 0 }).get(id);
      const turn = Math.min(1, Math.abs(slip) / 3), slam = Math.min(1, c.slam / 4); st.side += dt * rich * (c.wet * k * (80 + 140 * turn + 160 * slam)); st.jet += dt * rich * (c.intakeWet ? Math.min(1.1, c.rpm) * 80 * k : 0);
      while (st.side > 1) { st.side--; const sd = R() < 0.5 + 0.32 * Math.sign(slip) * turn ? 1 : -1, along = -0.95 + R() * 1.7, lx = sd * (0.52 + 0.1 * R()), x = c.x + q * lx + s * along, z = c.z - s * lx + q * along, y = water.heightAt(x, z, water.t) + 0.05, out = (1.4 + 2.6 * R()) * (0.5 + k) * (1 + turn * 0.9), up = (0.8 + 2.0 * R()) * (0.4 + k + slam);
        put(x, y, z, c.vx * 0.62 + q * sd * out, up, c.vz * 0.62 - s * sd * out, 0.26 + 0.34 * R(), 1.3, 0.34 + 0.42 * R(), 0.62, R() < 0.55 ? 1 : 0, sun); }
      while (st.jet > 1) { st.jet--; const lx = (R() - 0.5) * 0.35, x = c.x + q * lx + s * 1.65, z = c.z - s * lx + q * 1.65, y = water.heightAt(x, z, water.t) + 0.08, boost = c.boost > 0 ? 1.7 : 1;
        put(x, y, z, c.vx * 0.42 + (R() - 0.5) * 1.5, (2.3 + 2.4 * R()) * (0.4 + k) * boost, c.vz * 0.42 + (R() - 0.5) * 1.5, 0.36 + 0.42 * R(), 1.8, 0.45 + 0.55 * R(), 0.66, R() < 0.4 ? 1 : 0, sun); }
    },
    update(dt, t) {
      let n = 0; for (const p of P) { if (!p.on) continue; p.t += dt; if (p.t > p.life) { p.on = false; continue; }
        const drag = Math.exp(-1.4 * dt); p.vx *= drag; p.vz *= drag; p.vy -= 9.81 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.vy < 0 && p.y < floor(p.x, p.z, t) - 0.05) { p.on = false; continue; }
        const k = p.t / p.life, o = n * 4; a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = p.s * (1 + p.g * k); b[o] = p.o * Math.min(1, k * 8) * (1 - k) ** 1.2; b[o + 1] = p.r + p.t; b[o + 2] = p.k; b[o + 3] = p.sun; n++; }
      geo.instanceCount = n; mesh.visible = n > 0; aA.needsUpdate = bA.needsUpdate = true;
    },
    reset() { for (const p of P) p.on = false; },
  };
}

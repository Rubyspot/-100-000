// What the ride feels like, on top of how it moves (Dec 25 2026, item 5 of
// the wow plan):
//
// - time: off a ramp the world slows down while you hang over it, long enough
//   to look round and take the golden bill, and comes back before the water;
//   and side by side at the finish the last metres stretch out too;
// - water in your face: drops on the inside of the view after a hard landing
//   or in Jane's spray, that run down and dry in a second or two;
// - Jane's wake: two ridges her jetski leaves behind, that yours hops over;
// - buzz in the controllers (../haptics.js) for all of it.
//
// Switches: ?slowmo=0, ?drops=0, ?wakes=0, ?buzz=0 on the race page and the
// opening.
import * as THREE from 'three';

const JUMP_SCALE = 0.36;   // how fast time runs over a ramp
const DUEL_SCALE = 0.42;   // and in a close finish
const JUMP_LONG = 0.7;     // s of the jump (its own time) that are slow; the jump takes about 1.1
const AFTER_GOLD = 0.4;    // s of its own time still slow once the golden bill is taken

// The clock of the ride. step() turns a frame's real time into the ride's.
export function createTime({ on = true } = {}) {
  const st = { scale: 1, jump: null, duel: false, slow: false };
  return {
    // Off the lip of a ramp.
    leap() { if (on) st.jump = { t: 0, end: JUMP_LONG }; },
    gold() { if (st.jump) st.jump.end = Math.min(st.jump.end, st.jump.t + AFTER_GOLD); },
    land() { st.jump = null; },
    duel(yes) { st.duel = on && yes; },
    reset() { st.scale = 1; st.jump = null; st.duel = false; },
    step(dt) {
      let want = 1;
      if (st.jump) {
        st.jump.t += dt * st.scale;
        if (st.jump.t < st.jump.end) want = JUMP_SCALE; else st.jump = null;
      }
      if (st.duel) want = Math.min(want, DUEL_SCALE);
      st.scale += (want - st.scale) * (1 - Math.exp(-dt * (want < st.scale ? 11 : 5)));
      if (Math.abs(want - st.scale) < 0.004) st.scale = want;
      return dt * st.scale;
    },
    // 0..1: how deep in slow motion.
    get slow() { return Math.min(1, (1 - st.scale) / (1 - JUMP_SCALE)); },
    get wanted() { return !!st.jump || st.duel; },
  };
}

// Jane's wake as the player's hull meets it: a ridge along each edge of the
// foam ribbon (effects.js createWake) and a shallow trough between them,
// highest just behind her and gone after a few seconds. Returns the height to
// add to the sea at x, z.
export function wakeHeight(points, x, z) {
  let best = 0;
  for (let i = 3; i < points.length; i++) { // (the first ones are still under her hull)
    const p = points[i];
    if (p.age > 4.2 || p.v <= 0) continue;
    const dx = x - p.x, dz = z - p.z;
    const along = dx * -p.rz + dz * p.rx;     // her heading is across her right-hand side
    if (Math.abs(along) > 1.1) continue;
    const side = Math.abs(dx * p.rx + dz * p.rz), half = 0.45 + p.age * p.spread;
    if (side > half + 1.6) continue;
    const old = Math.exp(-p.age / 2.2) * p.v, near = 1 - Math.abs(along) / 1.1;
    const ridge = Math.exp(-(((side - half * 0.85) / 0.62) ** 2)), trough = side < half * 0.6 ? 1 - side / (half * 0.6) : 0;
    const h = (0.3 * ridge - 0.1 * trough) * old * Math.min(1, p.age / 0.25) * (0.4 + 0.6 * near);
    if (Math.abs(h) > Math.abs(best)) best = h;
  }
  return best;
}

// Drops of sea water on the visor. Each is a little lens: the bright sky at
// the bottom of it, the dark water at the top, and a glint of the sun. They
// sit about arm's length away, at the edges of the view more than in the
// middle, run down, shrink and dry.
export function createVisor(camera, { on = true, count = 22 } = {}) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const body = g.createRadialGradient(32, 30, 4, 32, 32, 30);
  body.addColorStop(0, 'rgba(255,236,214,.10)'); body.addColorStop(0.62, 'rgba(255,232,208,.22)');
  body.addColorStop(0.86, 'rgba(70,50,84,.42)'); body.addColorStop(1, 'rgba(40,26,54,0)');
  g.fillStyle = body; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
  const sky = g.createLinearGradient(0, 30, 0, 60);
  sky.addColorStop(0, 'rgba(255,214,170,0)'); sky.addColorStop(1, 'rgba(255,226,196,.62)');
  g.fillStyle = sky; g.beginPath(); g.arc(32, 32, 25, 0, Math.PI); g.fill();
  const glint = g.createRadialGradient(23, 20, 0, 23, 20, 7);
  glint.addColorStop(0, 'rgba(255,255,255,.95)'); glint.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glint; g.fillRect(14, 11, 18, 18);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage); // x, y (radians), size (radians), alpha
  geo.setAttribute('at', at);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { map: { value: tex } },
    vertexShader: /* glsl */`
      attribute vec4 at; varying vec2 vUv; varying float vA;
      void main() {
        vUv = uv; vA = at.w;
        vec3 dir = normalize(vec3(tan(at.x), tan(at.y), -1.0));
        vec3 p = dir * 0.62 + vec3(position.x * 0.92, position.y * 1.12, 0.0) * at.z * 0.62;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying float vA; void main() { vec4 c = texture2D(map, vUv); gl_FragColor = vec4(c.rgb, c.a * vA); if (gl_FragColor.a < 0.004) discard;\n#include <colorspace_fragment>\n}',
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 90; mesh.visible = false;
  camera.add(mesh);
  const drops = Array.from({ length: count }, () => ({ life: 0, x: 0, y: 0, size: 0, run: 0, sec: 1, wait: 0 }));
  let next = 0;
  const R = Math.random;
  return {
    mesh,
    // n drops, up to `big` radians across.
    splash(n, big = 0.05) {
      if (!on) return;
      for (let k = 0; k < n; k++) {
        const d = drops[next]; next = (next + 1) % count;
        const a = R() * Math.PI * 2, r = 0.2 + 0.46 * Math.sqrt(R()); // a ring, clear in the middle
        Object.assign(d, { life: 1, x: Math.cos(a) * r * 1.1, y: Math.sin(a) * r * 0.85, size: big * (0.25 + 0.75 * R() * R()), run: R() < 0.45 ? 0.05 + R() * 0.16 : 0, sec: 0.8 + R() * 1.1, wait: R() * 0.06 });
      }
    },
    clear() { for (const d of drops) d.life = 0; },
    update(dt) {
      let any = false;
      for (let i = 0; i < count; i++) {
        const d = drops[i], a = at.array, j = i * 4;
        if (d.life <= 0) { a[j + 3] = 0; continue; }
        any = true;
        if (d.wait > 0) { d.wait -= dt; a[j + 3] = 0; continue; }
        d.life -= dt / d.sec;
        d.y -= d.run * dt * (0.4 + d.life);
        const k = Math.max(0, d.life);
        a[j] = d.x; a[j + 1] = d.y; a[j + 2] = d.size * (0.55 + 0.45 * k); a[j + 3] = Math.min(1, k * 1.8);
      }
      mesh.visible = any;
      if (any) at.needsUpdate = true;
    },
  };
}

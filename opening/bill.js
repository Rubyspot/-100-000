// The $100 bill: paper, not a card. It is a sheet that bends the way paper
// can (rolled along one direction at a time, never stretched), with a soft
// crease from having been in a wallet, and the bend has a life of its own: a
// damped spring pushed by the air and by the hand that holds it.
//
// It slips through the ceiling, end first, with a line of gold where it comes
// through, and falls the way a note falls, in slow motion: swinging from side
// to side on the air, tilted up at the end of each swing, rolling over once on
// the way. Up there it is as quick as it has to be, within the player's reach
// slow. It stays in a column in front of their face and never sinks below the
// height it is given: there it rides on the air until someone takes it.
//
//   drop({ from, column, top, lowest })        through the ceiling at `from`, then falls
//   fall({ at, speed, column, lowest })        let go
//   hold(grip, u, v)                           held; grip(out) gives { pos, normal, along }
//   pointAt(u, v, out), distanceTo(point)      for hands and the gull's beak
import * as THREE from 'three';
import { uniform } from './portal.js';

export const LENGTH = 0.156, WIDTH = 0.0663; // a real note, metres
const NX = 30, NY = 8, STEPS = 48;
const HALF_L = LENGTH / 2, HALF_W = WIDTH / 2;

const SINK = 0.175;        // m/s on average, within reach: a real one takes about 1
const SINK_HIGH = [0.26, 0.60], HIGH_SEC = 2.2; // above that: so fast that it takes this long
const SLIP_SEC = 0.85;     // to slip through the ceiling
const SWING = 0.105;       // metres to each side
const SWING_SEC = 1.85;    // there and back
const TILT = 0.62;         // radians at the end of a swing
const LEAN = 0.4;          // it leans this much toward the player, so its face shows
const LEAN_LOW = 0.2;      // and this much more once it is below their eyes, where it is caught
const REST = 0.05;         // this close to the lowest height it counts as down

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

// Smooth wandering between -1 and 1.
const drift = (t, seed) => Math.sin(t * 0.83 + seed * 7.1) * 0.55 + Math.sin(t * 1.37 + seed * 3.7) * 0.3 + Math.sin(t * 2.21 + seed) * 0.15;

export function createBill({ parent, url, light }) {
  const root = new THREE.Group();
  root.name = 'opening-bill';
  root.visible = false;
  parent.add(root);

  // ---------- paper ----------

  const geometry = new THREE.BufferGeometry();
  const count = (NX + 1) * (NY + 1);
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uvs = new Float32Array(count * 2), index = [];
  const flat = new Float32Array(count * 2);
  for (let j = 0, k = 0; j <= NY; j++) {
    for (let i = 0; i <= NX; i++, k++) {
      const x = (i / NX - 0.5) * LENGTH, y = (j / NY - 0.5) * WIDTH;
      flat.set([x, y], k * 2);
      uvs.set([i / NX, j / NY], k * 2);
      if (i < NX && j < NY) index.push(k, k + 1, k + NX + 1, k + 1, k + NX + 2, k + NX + 1);
    }
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.12);

  // The shape: how much it is rolled (1/m) at the middle and how that changes
  // along it (1/m2), and the direction it is rolled in (radians off its length).
  // Two holders that hold it each their own way twist it (rad/m, from `twistAt`).
  const shape = { bend: 2, slope: 0, turn: 0.12, weight: 0, bendV: 0, slopeV: 0, weightV: 0, free: HALF_L, side: 0, twist: 0, twistAt: 0 };
  // Rolled paper, along the direction of the roll: place and slope.
  const REACH = HALF_L + HALF_W * 0.6, tab = { s: new Float32Array(STEPS + 1), z: new Float32Array(STEPS + 1), a: new Float32Array(STEPS + 1) };
  function roll() {
    const ds = (2 * REACH) / STEPS, mid = STEPS / 2;
    const { bend, slope, weight, side, free } = shape;
    // weight: what hangs from a grip at `side` * free bends the more, the nearer to it.
    const curve = (s) => {
      let k = bend + slope * s;
      if (weight) { const left = clamp01((free - s * side) / (2 * free)); k += weight * left * left; }
      return k;
    };
    tab.s[mid] = tab.z[mid] = tab.a[mid] = 0;
    for (const way of [1, -1]) {
      let s = 0, z = 0, a = 0;
      for (let i = 1; i <= mid; i++) {
        const at = way * (i - 0.5) * ds;
        a += way * curve(at) * ds;
        s += way * Math.cos(a) * ds; z += way * Math.sin(a) * ds;
        const k = mid + way * i;
        tab.s[k] = s; tab.z[k] = z; tab.a[k] = a;
      }
    }
  }
  // The crease of the wallet: a soft fold across the middle, and a corner
  // that never lies flat again.
  const FOLD = 0.055, SOFT = 0.004;
  const foldZ = (x) => FOLD * (Math.sqrt(x * x + SOFT * SOFT) - SOFT);
  const foldA = (x) => (FOLD * x) / Math.sqrt(x * x + SOFT * SOFT);
  const corner = (x, y) => { const c = Math.max(0, (x + y * 1.4 - 0.092) / 0.03); return c * c * 0.0035; };

  // A point of the sheet in the bill's own frame, and its normal.
  function onSheet(x, y, out, normal) {
    const ct = Math.cos(shape.turn), st = Math.sin(shape.turn);
    const s = x * ct + y * st, w = -x * st + y * ct;
    const f = Math.min(STEPS - 1e-3, Math.max(0, ((s + REACH) / (2 * REACH)) * STEPS)), i = Math.floor(f), k = f - i;
    const S = tab.s[i] + (tab.s[i + 1] - tab.s[i]) * k, H = tab.z[i] + (tab.z[i + 1] - tab.z[i]) * k, a = tab.a[i] + (tab.a[i + 1] - tab.a[i]) * k;
    out.set(S * ct - w * st, S * st + w * ct, H + foldZ(x) + corner(x, y));
    if (normal) {
      const sa = Math.sin(a);
      normal.set(-sa * ct - foldA(x), -sa * st, Math.cos(a)).normalize();
    }
    if (shape.twist) {
      const by = shape.twist * (x - shape.twistAt), c = Math.cos(by), n = Math.sin(by), { y: oy, z: oz } = out;
      out.y = oy * c - oz * n; out.z = oy * n + oz * c;
      if (normal) { const { y: ny, z: nz } = normal; normal.y = ny * c - nz * n; normal.z = ny * n + nz * c; }
    }
    return out;
  }
  function bake() {
    roll();
    for (let k = 0; k < count; k++) {
      onSheet(flat[k * 2], flat[k * 2 + 1], _a, _n);
      pos[k * 3] = _a.x; pos[k * 3 + 1] = _a.y; pos[k * 3 + 2] = _a.z;
      nor[k * 3] = _n.x; nor[k * 3 + 1] = _n.y; nor[k * 3 + 2] = _n.z;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.normal.needsUpdate = true;
  }

  // ---------- how it looks ----------

  const map = new THREE.Texture();
  const ready = new THREE.TextureLoader().loadAsync(url).then((tex) => {
    map.image = tex.image;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.needsUpdate = true;
  });
  // Lit by the room as a whole (it hangs in real light): bright from above,
  // some from the side it faces, light through the paper, and the portal's
  // gold on the side turned to it.
  // Above `ceiling` it isn't drawn; `burn`: the line of gold where it is cut.
  const NONE = 1000;
  const lamp = { level: uniform(1), glow: uniform(0), hint: uniform(0), ceiling: uniform(NONE), burn: uniform(0) };
  const inRoom = uniform(new THREE.Matrix3());
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, toneMapped: false,
    uniforms: { map: { value: map }, inRoom, glowAt: light.center, billAt: light.at, lampLevel: lamp.level, lampGlow: lamp.glow, lampHint: lamp.hint, ceiling: lamp.ceiling, burn: lamp.burn },
    vertexShader: /* glsl */`
      uniform mat3 inRoom; varying vec2 vAt; varying vec3 vN; varying float vY;
      void main() { vAt = uv; vN = inRoom * normal; vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D map; uniform vec3 glowAt, billAt; uniform float lampLevel, lampGlow, lampHint, ceiling, burn;
      varying vec2 vAt; varying vec3 vN; varying float vY;
      void main() {
        float under = ceiling - vY; // metres under the ceiling
        // Front of the note in the top half of the picture, back in the lower
        // half; the back is seen from behind, so it runs the other way.
        vec2 front = vec2(vAt.x, vAt.y * 0.4922 + 0.5078), back = vec2(1.0 - vAt.x, vAt.y * 0.4922);
        vec3 paper = gl_FrontFacing ? texture2D(map, front).rgb : texture2D(map, back).rgb;
        if (under <= 0.0) discard;
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0), key = normalize(vec3(0.35, 0.86, 0.38));
        float direct = max(dot(n, key), 0.0), through = max(dot(-n, key), 0.0);
        float room = mix(0.50, 0.86, n.y * 0.5 + 0.5) + direct * 0.34 + through * 0.20;
        vec3 toGlow = normalize(glowAt - billAt);
        float gold = (max(dot(n, toGlow), 0.0) * 0.8 + max(dot(-n, toGlow), 0.0) * 0.35) * lampGlow;
        // The paper is a little warm where light comes through it.
        vec3 tint = mix(vec3(1.0), vec3(1.05, 0.98, 0.86), through);
        // Close to a hand the edge catches light: it can be taken.
        float edge = max(abs(vAt.x - 0.5) * 2.0, abs(vAt.y - 0.5) * 2.0), rim = smoothstep(0.90, 1.0, edge) * lampHint;
        float cut = pow(clamp(1.0 - under / 0.032, 0.0, 1.0), 1.5) * burn;
        vec3 lit = paper * room * lampLevel * tint + paper * vec3(1.0, 0.56, 0.2) * gold + vec3(1.0, 0.72, 0.3) * rim * 0.55;
        gl_FragColor = vec4(mix(lit, mix(vec3(1.0, 0.42, 0.07), vec3(1.0, 0.90, 0.62), cut * cut), cut), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  root.add(mesh);

  // ---------- state ----------

  const state = {
    mode: 'none',            // none | slip | fall | held
    t: 0, seed: 0, phase: 0, y: 0, sink: 0, high: SINK, top: -100, lowest: 0, since: 0, atLowest: 0, roll: 0, rollAt: 0,
    column: new THREE.Vector3(), toPlayer: new THREE.Vector3(0, 0, 1), eyes: 1.6, centre: new THREE.Vector3(), centreV: new THREE.Vector3(), swingAngle: 0,
    gust: new THREE.Vector3(), gustV: new THREE.Vector3(),
    grip: null, ease: 1, easeSec: 0.2, u: 0, v: 0, taut: 0, twist: 0,
  };
  const velocity = new THREE.Vector3(), last = new THREE.Vector3(), accel = new THREE.Vector3(), lastV = new THREE.Vector3();
  const from = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  const pose = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  const held = { pos: new THREE.Vector3(), normal: new THREE.Vector3(0, 0, 1), along: new THREE.Vector3(1, 0, 0) };
  let fresh = true;

  // Let go at `from` (or where it is), moving at `velocity`. column: where it
  // comes down (its y is not used), kept up to date by the caller; lowest:
  // the height its middle never sinks under.
  function fall({ at = null, speed = null, column, lowest, keep = false }) {
    state.mode = 'fall';
    state.grip = null;
    if (at) root.position.copy(at);
    from.pos.copy(root.position); from.quat.copy(root.quaternion);
    state.ease = 0; state.easeSec = 0.7;
    state.centre.copy(root.position);
    state.centreV.copy(speed || velocity).clampLength(0, 1.2);
    state.y = root.position.y;
    state.sink = Math.max(-0.5, Math.min(0.5, -state.centreV.y));
    state.column.copy(column);
    state.lowest = lowest;
    state.high = SINK; state.top = -100;
    state.since = 0; state.atLowest = 0;
    if (!keep) state.seed = Math.random() * 10;
    state.phase = -Math.PI / 2 + 0.6;
    state.roll = 0;
    // It rolls over once, still above the player's eyes: where they catch it,
    // it only rocks, its face to them.
    state.rollAt = keep ? 1e9 : 0.4 + Math.random() * 0.5;
    state.gust.set(0, 0, 0); state.gustV.set(0, 0, 0);
    state.twist = 0;
    shape.weight = 0;
    root.visible = true;
  }

  // Through the ceiling at `from`, and down to the column, quickly to the
  // height `top`, slowly from there.
  function drop({ from: at, column, top, lowest }) {
    state.mode = 'slip';
    state.grip = null;
    state.ease = 1;
    state.centre.copy(at);
    state.y = at.y;
    state.column.copy(column);
    state.top = top; state.lowest = lowest;
    state.high = THREE.MathUtils.clamp((at.y - top) / HIGH_SEC, ...SINK_HIGH);
    state.since = 0; state.atLowest = 0;
    state.seed = Math.random() * 10;
    shape.weight = 0;
    lamp.ceiling.value = at.y; lamp.burn.value = 1;
    fresh = true;
    root.visible = true;
  }
  function slipStep(dt) {
    const s = state;
    s.since += dt;
    // Its own weight draws it out, a short edge first, its face to the player.
    const way = LENGTH + 0.012, k = Math.min(1, s.since / SLIP_SEC);
    pose.pos.copy(s.centre);
    pose.pos.y += HALF_L + 0.006 - way * k * k;
    pose.quat.setFromRotationMatrix(_m.makeBasis(_a.set(0, -1, 0), _b.crossVectors(_n.copy(s.toPlayer), _a).normalize(), _n));
    // It hangs in the slit as on a hinge and sways a little.
    pose.quat.premultiply(_q.setFromAxisAngle(s.toPlayer, 0.10 * Math.sin(s.since * 5.2 + s.seed) * k));
    pose.quat.premultiply(_q.setFromAxisAngle(_b, 0.16 * k * k));
    if (k < 1) return;
    root.position.copy(pose.pos); root.quaternion.copy(pose.quat);
    const { column, lowest, high, top } = s;
    fall({ speed: _d.set(0, (-2 * way) / SLIP_SEC, 0), column, lowest });
    s.high = high; s.top = top;
  }

  // Held at the point (u, v) of the sheet (metres from its middle) by
  // something that says where it is: grip(out) fills { pos, normal, along },
  // with `along` pointing from the grip over the rest of the note.
  function hold(grip, u, v, { seconds = 0.2 } = {}) {
    state.mode = 'held';
    state.grip = grip; state.u = u; state.v = v; state.taut = 0; state.twist = 0;
    from.pos.copy(root.position); from.quat.copy(root.quaternion);
    state.ease = 0; state.easeSec = seconds;
    root.visible = true;
  }

  // The frame that puts the sheet's point (u, v) at `pos`, its paper facing
  // `normal` there, and the sheet's own direction `dir` (angle in its plane)
  // along `along`.
  function frameAt(u, v, target, out) {
    onSheet(u, v, _a, _n);
    // the sheet's axes at that point: normal, and toward its middle
    _b.set(-u, -v, 0);
    if (_b.lengthSq() < 1e-6) _b.set(1, 0, 0);
    _b.addScaledVector(_n, -_b.dot(_n)).normalize();
    _c.crossVectors(_n, _b);
    const own = _m.makeBasis(_b, _c, _n);
    _q.setFromRotationMatrix(own).invert();
    _n.copy(target.normal).normalize();
    _b.copy(target.along).addScaledVector(_n, -target.along.dot(_n)).normalize();
    _c.crossVectors(_n, _b);
    out.quat.setFromRotationMatrix(_m.makeBasis(_b, _c, _n)).multiply(_q);
    out.pos.copy(target.pos).sub(_d.copy(_a).applyQuaternion(out.quat));
    return out;
  }

  function fallStep(dt) {
    const s = state;
    s.since += dt;
    const w = ((Math.PI * 2) / SWING_SEC) * (1 + 0.16 * drift(s.since * 1.3, s.seed)) * (1 + 0.25 * smooth((s.y - s.top) / 0.3));
    s.phase += w * dt;
    // Quick up there, at an even pace within reach, slower and slower just
    // above the lowest height.
    const room = s.y - s.lowest, above = smooth((s.y - s.top + 0.06) / 0.34);
    const want = (SINK + (s.high - SINK) * above) * smooth((room + 0.01) / 0.24);
    s.sink = damp(s.sink, want, 3.2, dt);
    s.y = Math.max(s.y - s.sink * dt, s.lowest);
    if (room < REST) s.atLowest += dt;
    // Its column: eased toward, so it follows the player's face gently.
    _a.subVectors(s.column, s.centre).setY(0);
    s.centreV.x += (_a.x * 5.5 - s.centreV.x * 4.2) * dt; s.centreV.z += (_a.z * 5.5 - s.centreV.z * 4.2) * dt;
    s.centre.x += s.centreV.x * dt; s.centre.z += s.centreV.z * dt;
    // The swing: tilted like a cradle, highest at both ends.
    const grow = smooth(s.since / 1.1);
    const amp = SWING * grow * (0.82 + 0.3 * drift(s.since, s.seed + 1)) * (0.65 + 0.35 * smooth(room / 0.2)) * (1 + 0.35 * above);
    const yaw = s.swingAngle + 0.5 * drift(s.since * 0.7, s.seed + 2);
    const sn = Math.sin(s.phase), cs = Math.cos(s.phase);
    _d.set(Math.cos(yaw), 0, Math.sin(yaw)); // the way it swings
    const lift = 0.05 * grow * sn * sn;
    // Air from hands and wings.
    s.gustV.addScaledVector(s.gust, -5.5 * dt).multiplyScalar(Math.exp(-2.6 * dt));
    s.gust.addScaledVector(s.gustV, dt).clampLength(0, 0.16);
    pose.pos.set(s.centre.x, s.y + lift, s.centre.z).addScaledVector(_d, amp * sn).add(s.gust);
    pose.pos.y = Math.max(pose.pos.y, s.lowest);
    // One roll over its length, in step with a swing.
    if (s.since > s.rollAt && s.roll < 1 && room > 0.3) s.roll = Math.min(1, s.roll + dt / 1.05);
    else if (s.roll > 0 && s.roll < 1) s.roll = Math.min(1, s.roll + dt / 1.05);
    const over = smooth(s.roll) * Math.PI * 2;
    // Across the swing lies its length; it leans a little to the player, so
    // its face shows. Up at the outer end of each swing, a little less so at
    // the near one, which would turn its back to the player.
    const tilt = TILT * grow * sn * (0.86 + 0.14 * sn) * (0.8 + 0.25 * drift(s.since, s.seed + 3)) + over;
    pose.quat.setFromRotationMatrix(_m.makeBasis(_c.set(-_d.z, 0, _d.x), _d, Y));
    pose.quat.multiply(_q.setFromAxisAngle(X, tilt));
    pose.quat.multiply(_q.setFromAxisAngle(Y, 0.24 * drift(s.since * 1.6, s.seed + 4) + 0.12 * cs));
    const lean = LEAN + LEAN_LOW * smooth((s.eyes + 0.05 - s.y) / 0.25);
    pose.quat.premultiply(_q.setFromAxisAngle(_c.crossVectors(Y, s.toPlayer).normalize(), lean));
  }

  const spring = (value, speed, target, hz, ring, dt) => {
    const w = 2 * Math.PI * hz;
    const a = (target - value) * w * w - speed * 2 * ring * w;
    speed += a * dt;
    return [value + speed * dt, speed];
  };

  // Each frame.
  function update(dt) {
    if (state.mode === 'none') return;
    dt = Math.min(dt, 1 / 30);
    state.t += dt;
    if (state.mode === 'slip') slipStep(dt);
    else if (state.mode === 'fall') fallStep(dt);
    else if (state.grip) {
      state.grip(held);
      frameAt(state.u, state.v, held, pose);
    }
    if (state.ease < 1) {
      state.ease = Math.min(1, state.ease + dt / state.easeSec);
      const k = smooth(state.ease);
      if (state.mode === 'fall') { root.position.lerpVectors(from.pos.addScaledVector(state.centreV, dt * (1 - k)), pose.pos, k); } else root.position.lerpVectors(from.pos, pose.pos, k);
      root.quaternion.slerpQuaternions(from.quat, pose.quat, k);
    } else {
      root.position.copy(pose.pos);
      root.quaternion.copy(pose.quat);
    }
    // How it moves, for the air's push on it.
    if (fresh) { last.copy(root.position); fresh = false; velocity.set(0, 0, 0); }
    if (dt > 0) {
      _a.subVectors(root.position, last).divideScalar(dt).clampLength(0, 6);
      velocity.lerp(_a, 1 - Math.exp(-22 * dt));
      accel.subVectors(velocity, lastV).divideScalar(dt).clampLength(0, 30);
      lastV.copy(velocity);
    }
    last.copy(root.position);
    // Clear of the ceiling the gold goes out, and nothing is cut off any more.
    if (lamp.burn.value > 0 && state.mode !== 'slip') {
      lamp.burn.value = Math.max(0, lamp.burn.value - dt / 0.5);
      if (!lamp.burn.value) lamp.ceiling.value = NONE;
    }
    // Air on its face rolls it; in a hand its own weight does too.
    _n.copy(Z).applyQuaternion(root.quaternion);
    const air = velocity.dot(_n);
    let bend = 1.6 - THREE.MathUtils.clamp(air * 16, -7, 7), slope = 0, weight = 0;
    if (state.mode !== 'held') {
      slope = 26 * drift(state.t * 1.9, state.seed + 5);
      shape.turn = damp(shape.turn, 0.32 * drift(state.t * 0.9, state.seed + 6), 3, dt);
    } else {
      // Bends down (or back, when it's swung) from where it is held.
      _a.set(0, -9.8, 0).addScaledVector(accel, -0.55).addScaledVector(velocity, -5.5);
      weight = THREE.MathUtils.clamp(_a.dot(_n) * 1.25, -26, 26);
      bend *= 0.35;
      const long = Math.abs(state.u) > 0.3 * HALF_L;
      shape.side = long ? -Math.sign(state.u) : 0;
      shape.turn = damp(shape.turn, long ? 0.08 : 0, 6, dt);
      if (!long) weight *= 0.2;
      // Pulled tight between two holders it lies flat.
      bend *= 1 - state.taut; weight *= 1 - state.taut;
    }
    [shape.bend, shape.bendV] = spring(shape.bend, shape.bendV, bend, state.mode === 'held' ? 4.2 : 1.7, 0.24, dt);
    [shape.slope, shape.slopeV] = spring(shape.slope, shape.slopeV, slope, 2.2, 0.3, dt);
    [shape.weight, shape.weightV] = spring(shape.weight, shape.weightV, weight, 3.6, 0.2, dt);
    shape.twist = damp(shape.twist, state.twist, 26, dt);
    if (Math.abs(shape.twist) < 0.02) shape.twist = 0;
    shape.bend = THREE.MathUtils.clamp(shape.bend, -11, 11);
    shape.slope = THREE.MathUtils.clamp(shape.slope, -70, 70);
    shape.weight = THREE.MathUtils.clamp(shape.weight, -30, 30);
    bake();
    if (state.mode === 'held' && state.ease >= 1) { frameAt(state.u, state.v, held, pose); root.position.copy(pose.pos); root.quaternion.copy(pose.quat); }
    root.updateMatrixWorld(true);
    inRoom.value.setFromMatrix4(_m.makeRotationFromQuaternion(root.quaternion));
    light.at.value.copy(root.position);
  }

  return {
    root, mesh, ready, state, shape, velocity, lamp,
    fall, drop, hold, update,
    get mode() { return state.mode; },
    get visible() { return root.visible; },
    set visible(on) { root.visible = on; },
    hide() { root.visible = false; state.mode = 'none'; state.grip = null; fresh = true; lamp.ceiling.value = NONE; lamp.burn.value = 0; },
    // Puts it somewhere at once.
    place(p, q) { root.position.copy(p); if (q) root.quaternion.copy(q); fresh = true; bake(); root.updateMatrixWorld(true); },
    // Pulled tight, 0..1, and slipping through the fingers: a new place on the
    // sheet for the grip.
    set taut(k) { state.taut = k; },
    slip(u) { state.u = u; },
    // Twisted along its length (radians a metre) from where it is gripped.
    twist(by) { state.twist = by; shape.twistAt = state.u; },
    // Where the falling bill comes down, and how low.
    set column(p) { state.column.copy(p); },
    set lowest(y) { state.lowest = y; },
    // The way it swings (radians, round y), where the player is from it, and
    // how high their eyes are.
    swing(angle, toPlayer, eyes) { state.swingAngle = angle; state.toPlayer.copy(toPlayer).setY(0).normalize(); state.eyes = eyes; },
    // Air pushed at it by a hand or a wing at `at`, moving at `v`.
    blow(at, v, dt, reach = 0.28) {
      if (state.mode !== 'fall') return;
      const d = at.distanceTo(root.position);
      if (d < reach) state.gustV.addScaledVector(v, (1 - d / reach) ** 2 * 2.4 * dt);
    },
    // A point of the sheet (metres from its middle) in the parent's space.
    pointAt(u, v, out) { return onSheet(u, v, out).applyQuaternion(root.quaternion).add(root.position); },
    normalAt(u, v, out) { onSheet(u, v, _a, out); return out.applyQuaternion(root.quaternion); },
    // How far `point` is from the paper; `out` gets the nearest place on it (u, v).
    distanceTo(point, out) {
      _a.copy(point).sub(root.position).applyQuaternion(_q.copy(root.quaternion).invert());
      const u = THREE.MathUtils.clamp(_a.x, -HALF_L, HALF_L), v = THREE.MathUtils.clamp(_a.y, -HALF_W, HALF_W);
      if (out) { out.u = u; out.v = v; }
      return onSheet(u, v, _b).distanceTo(_a);
    },
    dispose() { parent.remove(root); geometry.dispose(); material.dispose(); map.dispose(); },
  };
}

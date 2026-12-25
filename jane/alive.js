// What makes Jane's scans live (Dec 25 2026, item 4 of the wow plan). A scan
// is one still moment of her; this bends it a little, on the GPU, for every
// splat, on top of the particle effect in splat-jane.js:
//
// - she breathes, and shifts her weight from foot to foot;
// - she dances to the song that is playing: her knees give on the beat, her
//   hips go side to side, the free arm of the singing pose floats;
// - she faces the player: her head goes first, then her shoulders, and if
//   they walk round her she turns on the spot;
// - she looks at something else for a moment (the gull, the button she talks
//   about), nods while she talks, takes one deep breath with the guest,
//   wiggles her shaka and beats her hand-heart.
//
// The movements are small (a few millimetres to a few centimetres) because a
// scan has no back sides or inner surfaces to show. Every pose says which of
// them it takes, and where its neck, arm and hands are (SHAPES).
//
// Cost: none that wasn't there. Spark rebuilds its splat list whenever the
// viewer's head has moved a millimetre since the last sort, which in a headset
// is nearly always; this asks for the same rebuild 36 times a second at most,
// and adds a few lines to it. ?alive=0 leaves her still.
import * as THREE from 'three';
import { dyno } from '@sparkjsdev/spark';

// Per pose, in metres from her body's axis on the floor, x to her left, y up,
// z to her front, at 1.75 m tall (measured on the scans):
//   twist: how far her shoulders turn after the player (radians), stiff: with
//   the whole scan turning as one (she holds a surfboard, which can't bend);
//   head: how far her head turns on top of that, about `neck`;
//   groove, hips: how much of the dance the pose takes;
//   arm: a free arm out to her left from x = arm, that floats with the song;
//   shaka: her hand's middle, that wiggles; heart: her hands in front.
export const SHAPES = {
  sing: { twist: 0.3, head: 0, neck: [0.01, 1.47, -0.04], groove: 1, hips: 1, arm: 0.21 },
  surf: { twist: 0.14, stiff: true, head: 0.42, neck: [-0.05, 1.47, -0.02], groove: 0.45, hips: 0.25, shaka: [-0.29, 1.43, 0.1] },
  heart: { twist: 0.3, head: 0.42, neck: [0, 1.48, -0.03], groove: 0.6, hips: 0.7, heart: [0, 1.25, 0.2] },
  new: { twist: 0.2, head: 0.3, neck: [0, 1.47, -0.03], groove: 0.6, hips: 0.6 },
  other: { twist: 0, head: 0, neck: [0, 1.47, 0], groove: 0.3, hips: 0 },
};
const TALL = 1.75; // m, the height the numbers above are for

const f = (x) => { const s = x.toFixed(5); return s === '-0.00000' ? '0.00000' : s; };

// The GLSL that moves one splat: `c` (its middle, in the scan's own units, y
// down, her front -z) and `turn` (a quaternion, in the scan's space).
// scan: { height, feetY, cx, cz }, k: metres per scan unit at TALL.
export function aliveGlsl(shape, scan, { a, b, c: d }) {
  const k = TALL / scan.height, n = shape.neck;
  return /* glsl */`
      {
        vec3 p = vec3(c.x - ${f(scan.cx)}, ${f(scan.feetY)} - c.y, ${f(scan.cz)} - c.z) * ${f(k)};
        float up = p.y / ${f(TALL)};
        float mid = length(p.xz);
        vec4 q = vec4(0.0, 0.0, 0.0, 1.0);
        ${shape.head ? `
        // Her head, from the neck up, hair and all.
        vec3 neck = vec3(${n.map(f).join(', ')});
        float wh = smoothstep(0.80, 0.875, up) * (1.0 - smoothstep(0.165, 0.225, length(p.xz - neck.xz)));
        if (wh > 0.0) {
          q = normalize(vec4(0.5 * wh * ${b}.w, 0.5 * wh * ${b}.z, 0.0, 1.0));
          p = neck + quatVec(q, p - neck);
        }` : ''}
        ${shape.arm ? `
        // The free arm: a wing from the shoulder out.
        float wa = smoothstep(${f(shape.arm)}, ${f(shape.arm + 0.12)}, p.x) * smoothstep(0.55, 0.6, up);
        if (wa > 0.0) {
          p.y += ${d}.x * (p.x - ${f(shape.arm)}) * wa;
          q = normalize(vec4(0.0, 0.0, 0.5 * ${d}.x * wa, 1.0));
        }` : ''}
        ${shape.shaka ? `
        // The shaka: her hand rolls about her forearm.
        vec3 hand = vec3(${shape.shaka.map(f).join(', ')});
        float ws = 1.0 - smoothstep(0.075, 0.105, length(p - hand));
        if (ws > 0.0) {
          vec4 qs = normalize(vec4(0.0, 0.5 * ${d}.y * ws, 0.0, 1.0));
          p = hand + quatVec(qs, p - hand);
          q = quatQuat(qs, q);
        }` : ''}
        ${shape.heart ? `
        // The hand-heart comes out to you and back.
        p.z += ${d}.z * smoothstep(0.085, 0.16, p.z) * smoothstep(0.6, 0.64, up) * (1.0 - smoothstep(0.76, 0.8, up));` : ''}
        // Breath: her ribs open and her shoulders rise.
        float ribs = exp(-pow((up - 0.74) / 0.075, 2.0)) * (1.0 - smoothstep(0.16, 0.24, mid));
        p.xz *= 1.0 + 0.026 * ${b}.x * ribs;
        p.y += 0.0045 * ${b}.x * smoothstep(0.62, 0.8, up) * (1.0 - smoothstep(0.24, 0.34, mid));
        // Shoulders after the player, about her own axis.
        vec4 qt = normalize(vec4(0.0, 0.5 * ${b}.y * ${shape.stiff ? '1.0' : 'smoothstep(0.2, 0.78, up)'}, 0.0, 1.0));
        p = quatVec(qt, p);
        q = quatQuat(qt, q);
        // Hips out, shoulders a little the other way; knees; weight.
        p.x += ${a}.z * (sin(3.14159 * clamp(up / 0.92, 0.0, 1.0)) - 0.3 * smoothstep(0.6, 0.9, up));
        p.y -= ${a}.w * smoothstep(0.02, 0.5, up);
        p.xz += ${a}.xy * up;
        c = vec3(${f(scan.cx)} + p.x * ${f(1 / k)}, ${f(scan.feetY)} - p.y * ${f(1 / k)}, ${f(scan.cz)} - p.z * ${f(1 / k)});
        turn = vec4(q.x, -q.y, -q.z, q.w);
      }`;
}

const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const clamp = THREE.MathUtils.clamp;
const smooth01 = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };
// Slow, never quite repeating wander, -1..1.
const wander = (t, a, b, c) => (Math.sin(t * a) + 0.6 * Math.sin(t * b + 1.7) + 0.35 * Math.sin(t * c + 4.1)) / 1.95;

const BREATH_SEC = 4.4;    // one calm breath
const DEEP_SEC = 6.2;      // "take one big breath with me"
const TURN_AT = 0.62;      // rad: past this she steps round to the player
const EVERY = 1 / 36;      // s between rebuilds of her splats

export function createAlive() {
  const A = dyno.dynoVec4(new THREE.Vector4()); // weight x, weight z, hips, knees (metres)
  const B = dyno.dynoVec4(new THREE.Vector4()); // breath, shoulders, head yaw, head pitch (radians)
  const C = dyno.dynoVec4(new THREE.Vector4()); // arm (radians), shaka (radians), hand-heart (metres), -
  const st = {
    body: 0, bodyV: 0, yaw: 0, pitch: 0, breath: 0, groove: 0, talk: 0, off: 0, turning: false, step: 0,
    deepAt: -99, wiggleAt: -99, nodAt: -99, danceAt: -99, look: null, lookUntil: 0, lookW: 0, bumped: -1,
  };
  const _p = new THREE.Vector3(), _l = new THREE.Vector3();

  // One frame. root: her group (turned here when the player walks round her),
  // shape: the pose's entry in SHAPES, eyes: the player's (world),
  // look: { at: Vector3 (world), weight } something else to look at,
  // beat: { phase: beats since the song began, level: 0..1 } or null,
  // talking: she is speaking. Returns true when her splats should be rebuilt.
  function update(t, dt, root, shape, { eyes = null, look = null, beat = null, talking = false } = {}) {
    st.talk += ((talking ? 1 : 0) - st.talk) * Math.min(1, dt * 4);

    // --- who she looks at ---
    let err = 0, rise = 0, seen = false;
    const parent = root.parent;
    const bearing = (at, out) => {
      parent.worldToLocal(_p.copy(at)).sub(root.position);
      const flat = Math.hypot(_p.x, _p.z);
      if (flat < 0.3) return false; // right on top of her: keep the last one
      out.err = wrap(Math.atan2(_p.x, _p.z) - root.rotation.y);
      out.rise = Math.atan2(_p.y - 1.6, flat);
      return true;
    };
    const one = { err: 0, rise: 0 };
    if (eyes && bearing(eyes, one)) {
      seen = true; ({ err, rise } = one);
      // Walked round her: she turns on the spot, after a moment.
      st.off = Math.abs(err) > TURN_AT ? st.off + dt : 0;
      if (st.off > 0.5) st.turning = true;
      if (Math.abs(err) < 0.05) st.turning = false;
      st.bodyV += ((st.turning ? clamp(err * 2.4, -1.2, 1.2) : 0) - st.bodyV) * Math.min(1, dt * 5);
      root.rotation.y += st.bodyV * dt;
      st.step += Math.abs(st.bodyV) * dt;
    }
    // A glance somewhere else, asked for by lookAt() or by the scene.
    let gaze = look && look.weight > 0 ? look : null;
    if (!gaze && st.look && t < st.lookUntil) gaze = { at: st.look, weight: 1 };
    st.lookW += ((gaze ? gaze.weight : 0) - st.lookW) * Math.min(1, dt * 5);
    if (gaze) _l.copy(gaze.at);
    if (st.lookW > 0.01 && bearing(_l, one)) {
      err += wrap(one.err - err) * st.lookW;
      rise += (one.rise - rise) * st.lookW;
      seen = true;
    }
    // Eyes and head first, the shoulders after them.
    const twist = seen ? clamp(err * 0.55, -shape.twist, shape.twist) : 0;
    B.value.y += (twist - B.value.y) * Math.min(1, dt * 1.8);
    const idle = 0.035 * wander(t, 0.43, 0.71, 1.13), nodding = clamp((t - st.nodAt) / 0.9, 0, 1);
    const yaw = seen ? clamp(err - B.value.y, -shape.head, shape.head) : 0;
    const pitch = seen ? clamp(-rise, -0.24, 0.24) : 0;
    st.yaw += (yaw + idle - st.yaw) * Math.min(1, dt * 4.5);
    st.pitch += (pitch - st.pitch) * Math.min(1, dt * 4.5);
    B.value.z = st.yaw + 0.03 * st.talk * Math.sin(t * 3.7);
    B.value.w = st.pitch + 0.02 * wander(t, 0.57, 0.93, 1.61)
      + 0.032 * st.talk * Math.sin(t * 7.9) * (0.5 + 0.5 * Math.sin(t * 2.3))
      + (nodding < 1 ? 0.12 * Math.sin(nodding * Math.PI * 2) * (1 - nodding) : 0);

    // --- breath ---
    const deep = (t - st.deepAt) / DEEP_SEC;
    if (deep >= 0 && deep < 1) {
      // In for two seconds, held a moment, a long way out.
      const u = deep * DEEP_SEC;
      B.value.x = u < 2.2 ? 3.2 * smooth01(u / 2.2) : u < 2.7 ? 3.2 : 3.2 * (1 - smooth01((u - 2.7) / 3.3));
      st.breath = t;
    } else {
      const u = (((t - st.breath) / BREATH_SEC) % 1 + 1) % 1;
      B.value.x = u < 0.42 ? smooth01(u / 0.42) : 1 - smooth01((u - 0.42) / 0.58);
    }

    // --- dance ---
    const hype = 1 + 0.9 * (1 - smooth01((t - st.danceAt - 2.5) / 1.5));
    const want = beat ? beat.level * (1 - 0.45 * st.talk) * (t - st.danceAt < 4 ? hype : 1) * (deep >= 0 && deep < 1 ? 0.15 : 1) : 0;
    st.groove += (want - st.groove) * Math.min(1, dt * 1.6);
    const g = st.groove * shape.groove, ph = beat ? beat.phase : 0;
    const down = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * ph), 1.4); // lowest on the beat
    const step = 0.008 * Math.abs(Math.sin(st.step * 5)) * Math.min(1, Math.abs(st.bodyV) * 3);
    A.value.w = 0.013 * g * down + step;
    A.value.z = 0.021 * g * shape.hips * Math.sin(Math.PI * ph);
    // Weight from foot to foot, slowly; the dance carries it along.
    A.value.x = 0.011 * wander(t, 0.61, 0.97, 0.29) + 0.006 * g * Math.sin(Math.PI * ph + 0.6);
    A.value.y = 0.007 * wander(t, 0.47, 0.83, 0.37);
    C.value.x = (0.03 + 0.09 * st.groove) * Math.sin(Math.PI * 0.5 * ph + 0.4) + 0.03 * wander(t, 0.7, 1.1, 0.4);
    const wig = (t - st.wiggleAt) / 1.7;
    C.value.y = wig > 0 && wig < 1 ? 0.42 * Math.sin(wig * 1.7 * 2 * Math.PI * 3.1) * Math.sin(Math.PI * wig) : 0;
    // Two soft beats and a rest, like a heart; with the song when there is one.
    const hb = beat && st.groove > 0.1 ? (ph / 2) % 1 : (t / 1.05) % 1;
    C.value.z = 0.011 * (Math.exp(-Math.pow((hb - 0.12) / 0.07, 2)) + 0.7 * Math.exp(-Math.pow((hb - 0.36) / 0.08, 2)));

    if (t - st.bumped < EVERY && t >= st.bumped) return false;
    st.bumped = t;
    return true;
  }

  return {
    uniforms: { a: A, b: B, c: C },
    update,
    // Look at a point (world) for a few seconds instead of at the player.
    lookAt(at, t, seconds = 1.8) { st.look = at.clone(); st.lookUntil = t + seconds; },
    // What a line asks of her body, as far as a scan can do it.
    gesture(name, t) {
      if (name === 'meditate') st.deepAt = t;
      else if (name === 'dance') st.danceAt = t;
      else if (name === 'wave') { st.wiggleAt = t; st.nodAt = t; }
      else if (name === 'heart' || name === 'shrug') st.nodAt = t;
    },
    get breathing() { return B.value.x; },
    get state() { return st; },
  };
}

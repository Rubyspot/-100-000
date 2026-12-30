// The portal: four arms of light spiral out from a spark, throw sparks off
// their tips and wind themselves into a thin braided ring, while the hole
// opens behind them. It opens on a real wall (the hole then has the wall's
// thickness, and light spills over the wall) or hangs free in the air.
//
// It is stateless: where an arm, a strand or a spark is at a moment is a
// formula of the time since the portal lit, worked out in the vertex shader,
// so it costs the CPU nothing. The sparks that fall bounce off the real floor
// and the desk. (From the WebGPU build's opening, in GLSL for this page.)
//
// Masking: `mask` writes stencil 1 where the hole is; what is behind it draws
// only there. `wall` writes depth around the hole, so the gull and the bill
// are cut off cleanly by the wall while they pass through it.
import * as THREE from 'three';

export const ARMS = 4;
const STRANDS = 3;        // fine lines in each arm
const SPARKS = 1200;
const HEADS_SEC = 0.95;   // the arms' tips reach the full radius
const HOLE_FROM = 0.55, HOLE_TO = 1.75; // the hole opens behind them
export const PORTAL_OPEN_SEC = HOLE_TO;
const SPIN_FAST = 15, SPIN_SLOW = 1.25, SPIN_DROP = 0.75; // rad/s at first and at last, and how fast it calms
const GRAVITY = 5.4;      // light sparks: a little slower than real ones

export const uniform = (value) => ({ value });

// Light that also covers what is behind it, by `cover` times its brightness:
// 0 only adds, which washes out on a white wall; 1 keeps gold gold there.
export const GLOW = {
  transparent: true, depthWrite: false, fog: false, toneMapped: false, premultipliedAlpha: true,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
};
// The real room is dimmed by a black sheet over it, this dense. Light is
// turned into sRGB before it is laid over the sheet, so faint light would come
// out less than half as bright there. It is made up for in lightOut.
export const sheet = uniform(0);

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
// For every shader of the opening. eyeAt: the eye in the opening's own space;
// put: from there to the screen.
export const VERTEX = /* glsl */`
  const float TAU = 6.283185307179586;
  vec3 eyeAt() { return transpose(mat3(modelMatrix)) * (cameraPosition - modelMatrix[3].xyz); }
  vec4 put(vec3 p) { return projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0); }
`;
export const HASH = /* glsl */`
  float hash(uint seed) {
    uint st = seed * 747796405u + 2891336453u;
    uint word = ((st >> ((st >> 28u) + 4u)) ^ st) * 277803737u;
    return float((word >> 22u) ^ word) * (1.0 / 4294967296.0);
  }
`;
export const LIGHT = /* glsl */`
  const float TAU = 6.283185307179586;
  const vec3 WHITE_HOT = vec3(1.0, 0.90, 0.68), GOLD = vec3(1.0, 0.58, 0.14), EMBER = vec3(1.0, 0.20, 0.03), PINK = vec3(1.0, 0.09, 0.36);
  uniform float sheet;
  // rgb: light, already times alpha. Into the screen's colours by itself, without it.
  void screenOut(vec3 rgb, float alpha) {
    float a = max(alpha, 0.0001);
    gl_FragColor = vec4(max(rgb, 0.0) / a, 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, alpha);
  }
  void lightOut(vec3 rgb, float alpha) { float a = max(alpha, 0.0001); screenOut(rgb * pow(mix(sheet, 1.0, a) / a, 1.2), alpha); }
  void glowOut(vec3 rgb, float cover) { lightOut(rgb, clamp(max(rgb.x, max(rgb.y, rgb.z)) * cover, 0.0, 1.0)); }
`;
const PORTAL = /* glsl */`
  uniform float pTime, pBorn, pRadius, pHole, pLevel, pPixel, pKick, pSolid, pFloor;
  uniform vec3 pCenter, pRight, pNormal, pMove, pDeskSize; uniform vec4 pDesk;
  float headOf(float a) { return 1.0 - pow(1.0 - clamp(a / ${f(HEADS_SEC)}, 0.0, 1.0), 3.0); }
  float spinOf(float a) { return a * ${f(SPIN_SLOW)} + (1.0 - exp(-a / ${f(SPIN_DROP)})) * ${f((SPIN_FAST - SPIN_SLOW) * SPIN_DROP)}; }
`;
// A point on an arm. k: 0 at its tip, 1 at its tail; a: age. Each arm runs
// from the hole's edge out to its tip, one turn long, so when the hole has
// caught up with the tips it lies on the rim all the way round.
const ARM = /* glsl */`
  vec3 onDisk(float angle, float r) { return pCenter + pRight * (cos(angle) * r) + vec3(0.0, sin(angle) * r, 0.0); }
  vec3 armPoint(float arm, float k, float a, float dr, float dz, float phase) {
    float angle = arm * ${f(Math.PI * 2 / ARMS)} + spinOf(a) - k * TAU;
    float tip = max(headOf(a), pHole), reach = mix(pHole, tip, 1.0 - k);
    // Wound up, the strands weave around each other.
    float settled = pHole * pHole, weave = angle * 3.0 + phase + a * 1.7;
    float r = pRadius * reach + (dr + sin(weave) * 0.009) * settled;
    return onDisk(angle, r) + pNormal * ((dz + cos(weave) * 0.011) * settled + 0.004);
  }
`;

// The same easings for the code.
const c01 = (x) => Math.min(1, Math.max(0, x));
const headJs = (a) => 1 - (1 - c01(a / HEADS_SEC)) ** 3;
const holeJs = (a) => { const k = c01((a - HOLE_FROM) / (HOLE_TO - HOLE_FROM)); return k * k * (3 - 2 * k) * (1 + 0.06 * Math.sin(Math.PI * k)); };

// n copies of a shape, told apart by gl_InstanceID and by `extra` attributes.
export function copies(shape, n, extra = {}) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', shape.attributes.position);
  if (shape.index) g.setIndex(shape.index);
  for (const [name, a] of Object.entries(extra)) g.setAttribute(name, a);
  g.instanceCount = n;
  return g;
}

export function createPortal({ parent }) {
  const group = new THREE.Group();
  group.name = 'opening-portal';
  group.visible = false;
  parent.add(group);

  // The portal's place, in the parent's space (y up).
  const place = { center: new THREE.Vector3(0, 1.5, -2), normal: new THREE.Vector3(0, 0, 1), radius: 0.8, onWall: true };
  const u = {
    time: uniform(0), born: uniform(1e4), center: uniform(new THREE.Vector3()), right: uniform(new THREE.Vector3(1, 0, 0)),
    normal: uniform(new THREE.Vector3(0, 0, 1)), radius: uniform(0.8), hole: uniform(0), level: uniform(0),
    move: uniform(new THREE.Vector3()), pixel: uniform(0.0008), kick: uniform(-10),
    solid: uniform(1), floor: uniform(0),
    // The desk's top for the sparks: centre x, z and its axis (cos, sin); half sizes and height.
    desk: uniform(new THREE.Vector4(0, 0, 1, 0)), deskSize: uniform(new THREE.Vector3(-1, -1, 0)),
  };
  const uniforms = {
    sheet, pTime: u.time, pBorn: u.born, pCenter: u.center, pRight: u.right, pNormal: u.normal, pRadius: u.radius, pHole: u.hole, pLevel: u.level,
    pMove: u.move, pPixel: u.pixel, pKick: u.kick, pSolid: u.solid, pFloor: u.floor, pDesk: u.desk, pDeskSize: u.deskSize,
  };
  const make = (options, vertex, fragment) => new THREE.ShaderMaterial({
    side: THREE.DoubleSide, toneMapped: false, ...options, uniforms,
    vertexShader: VERTEX + PORTAL + vertex, fragmentShader: LIGHT + PORTAL + fragment,
  });

  // ---------- the hole ----------

  const segments = 128;
  const mask = new THREE.Mesh(new THREE.CircleGeometry(1, segments), new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: false, side: THREE.DoubleSide,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  }));
  mask.renderOrder = -100;
  const holeFrame = new THREE.Group(); // scaled to the hole's radius
  holeFrame.add(mask);
  // The wall, from the hole's edge to nine radii out. All there from the first
  // spark on, when there is no hole: the gull is on her way behind it already.
  const wallDepth = make({ colorWrite: false, depthWrite: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 }, /* glsl */`
    ${ARM}
    void main() { gl_Position = put(onDisk(position.x * TAU, mix(pHole, 9.0, position.y * 0.5 + 0.5) * pRadius)); }`, /* glsl */`
    void main() { gl_FragColor = vec4(0.0); }`);
  const wall = new THREE.Mesh(strip(segments), wallDepth);
  wall.frustumCulled = false;
  wall.renderOrder = -99;
  group.add(holeFrame, wall);

  // ---------- the arms and the ring ----------

  // Strips of light: position.x runs along (0 the tip), position.y across.
  function strip(length_) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array((length_ + 1) * 6), index = [];
    for (let i = 0; i <= length_; i++) {
      pos.set([i / length_, -1, 0, i / length_, 1, 0], i * 6);
      if (i < length_) { const v = i * 2; index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(index);
    return g;
  }
  const strandCount = ARMS * STRANDS;
  const strandData = new Float32Array(strandCount * 4); // arm, radius offset, depth offset, phase
  for (let i = 0; i < strandCount; i++) {
    const s = i % STRANDS;
    strandData.set([Math.floor(i / STRANDS) + s * 0.045, (s - 1) * 0.006, (s - 1) * 0.007, i * 2.39], i * 4);
  }
  const strandMaterial = make(GLOW, /* glsl */`
    ${ARM}
    attribute vec4 seed; varying vec2 vAt; varying float vPhase;
    void main() {
      vAt = position.xy; vPhase = seed.w;
      float a = pTime - pBorn;
      vec3 p = armPoint(seed.x, position.x, a, seed.y, seed.z, seed.w), q = armPoint(seed.x, position.x + 0.004, a, seed.y, seed.z, seed.w);
      vec3 eye = eyeAt() - p;
      float w = max(0.0042, length(eye) * pPixel * 2.2);
      gl_Position = put(p + normalize(cross(q - p, eye)) * position.y * w);
    }`, /* glsl */`
    varying vec2 vAt; varying float vPhase;
    void main() {
      // Bright at the tip, fading along the arm; a light runs through it.
      float along = vAt.x, a = pTime - pBorn;
      float line = exp(vAt.y * vAt.y * -7.0);
      float fade = (pow(max(1.0 - along, 0.0), 1.6) * 0.95 + pHole * 0.16) * clamp(along * 60.0, 0.0, 1.0);
      float run = sin(along * 44.0 + a * 9.0 + vPhase) * 0.5 + 0.5;
      float heat = pow(clamp(1.0 - along * 1.25, 0.0, 1.0), 2.2);
      glowOut(mix(GOLD, WHITE_HOT, heat) * line * fade * (run * 0.45 + 0.7) * pLevel * 2.6, 0.42);
    }`);
  const strands = new THREE.Mesh(copies(strip(150), strandCount, { seed: new THREE.InstancedBufferAttribute(strandData, 4) }), strandMaterial);
  strands.frustumCulled = false;
  strands.renderOrder = 12;
  group.add(strands);

  // The ring's own body: one thin steady line and a soft halo on the rim.
  const rimMaterial = make(GLOW, /* glsl */`
    varying vec2 vRim;
    void main() {
      float angle = position.x * TAU;
      vRim = vec2(position.y, angle);
      vec3 up = vec3(0.0, 1.0, 0.0), dir = pRight * cos(angle) + up * sin(angle), c = pCenter + dir * (pRadius * pHole) + pNormal * 0.003;
      vec3 tangent = up * cos(angle) - pRight * sin(angle);
      gl_Position = put(c + normalize(cross(tangent, eyeAt() - c)) * position.y * 0.05);
    }`, /* glsl */`
    varying vec2 vRim;
    void main() {
      float a = pTime - pBorn, d = abs(vRim.x) * 0.05; // metres from the line
      float edge = clamp(1.0 - abs(vRim.x), 0.0, 1.0);
      float core = exp(d * d * ${f(-1 / (0.0017 * 0.0017))}), halo = exp(d / -0.0085) * edge * edge;
      float breathe = sin(vRim.y * 5.0 - a * 2.1) * sin(vRim.y * 2.0 + a * 1.3) * 0.25 + 0.8;
      // Pink on the inside of the halo, gold on the outside.
      vec3 tint = mix(GOLD, PINK, clamp(vRim.x * 0.9 + 0.25, 0.0, 1.0) * 0.55);
      glowOut((WHITE_HOT * core * 1.15 + tint * halo * 0.75 * breathe) * pLevel * clamp(pHole * 4.0, 0.0, 1.0), 0.42);
    }`);
  const rim = new THREE.Mesh(strip(128), rimMaterial);
  rim.frustumCulled = false;
  rim.renderOrder = 11;
  group.add(rim);

  // The spark it starts from, and a hot point on each arm's tip.
  const tipMaterial = make(GLOW, /* glsl */`
    ${ARM}
    varying vec2 vTip;
    void main() {
      float i = float(gl_InstanceID), a = pTime - pBorn; // the arms' tips, then the first spark
      float first = step(${f(ARMS - 0.5)}, i);
      vec3 c = mix(armPoint(i, 0.0, a, 0.0, 0.0, 0.0), pCenter + pNormal * 0.01, first), eye = eyeAt() - c;
      vec3 x = normalize(cross(vec3(0.0, 1.0, 0.0), eye)), y = normalize(cross(eye, x));
      float flash = exp(a * -5.0) * 0.34 * clamp(a * 16.0, 0.0, 1.0);
      float size = mix(mix(0.075, 0.03, pHole), flash, first);
      vTip = position.xy;
      gl_Position = put(c + x * position.x * size + y * position.y * size);
    }`, /* glsl */`
    varying vec2 vTip;
    void main() {
      float r = length(vTip);
      float glow = exp(r * r * -26.0) + pow(clamp(1.0 - r, 0.0, 1.0), 3.0) * 0.22;
      glowOut(mix(GOLD, WHITE_HOT, exp(r * -5.0)) * glow * pLevel * 2.0, 0.4);
    }`);
  const tips = new THREE.Mesh(copies(new THREE.PlaneGeometry(2, 2), ARMS + 1), tipMaterial);
  tips.frustumCulled = false;
  tips.renderOrder = 13;
  group.add(tips);

  // ---------- sparks ----------

  const sparkMaterial = make(GLOW, /* glsl */`
    ${HASH}
    varying vec3 vSpark; varying float vHeat; // across, along, brightness
    uint ID; float cycle;
    float rnd(uint n) { return hash(ID * 17u + n + uint(cycle) * 7919u); }
    float slide(float t) { return (1.0 - exp(t * -1.25)) / 1.25; }
    // When it comes down to a height.
    float downAt(float h, float vy, float y) { return (vy + sqrt(max(vy * vy + (y - h) * ${f(2 * GRAVITY)}, 0.0))) / ${f(GRAVITY)}; }
    vec3 at(float t, vec3 start, vec3 flat_, float vy, float ground, float tDown) {
      float t1 = max(t - tDown, 0.0), vUp = (tDown * ${f(GRAVITY)} - vy) * 0.4;
      float fall = start.y + vy * t - t * t * ${f(GRAVITY / 2)}, hop = ground + max(vUp * t1 - t1 * t1 * ${f(GRAVITY / 2)}, 0.0);
      float spread = slide(min(t, tDown)) + slide(t1) * 0.35;
      return vec3(start.x + flat_.x * spread, t > tDown ? hop : fall, start.z + flat_.z * spread);
    }
    void main() {
      ID = uint(gl_InstanceID);
      // Each lives over and over; 'cycle' counts its lives, so none repeats.
      float life = pow(hash(ID + 40961u), 1.7) + 0.32, beat = pTime / life + hash(ID + 9973u);
      cycle = floor(beat);
      float tau = fract(beat) * life, birth = pTime - tau, a = birth - pBorn; // the portal's age when it was born
      float r1 = rnd(1u), r2 = rnd(2u), r3 = rnd(3u), r4 = rnd(4u), r5 = rnd(5u), r6 = rnd(6u);
      // Most fly off the arms' tips, the rest from anywhere on the rim.
      float offRim = step(0.62, r1), arm = floor(r2 * ${f(ARMS)});
      float angle = mix(arm * ${f(Math.PI * 2 / ARMS)} + spinOf(a) - r3 * r3 * 0.5, r2 * ${f(Math.PI * 2 * 7.31)}, offRim);
      float holeThen = min(pHole, clamp((a - ${f(HOLE_FROM)}) / ${f(HOLE_TO - HOLE_FROM)}, 0.0, 1.0));
      float r = pRadius * mix(max(headOf(a), 0.02), holeThen, offRim);
      // How busy it is: a shower while it opens, a steady few after, a burst
      // when something passes through it (kick).
      float opening = 1.0 - clamp((a - 1.5) / 1.3, 0.0, 1.0), since = birth - pKick, kicked = step(0.0, since) * step(since, 0.35);
      float busy = max(max(opening, 0.2), kicked * 0.8);
      float alive = step(0.0, a) * step(r4, busy) * step(0.12, mix(1.0, holeThen, offRim));
      // Off along the turn, a little outward and away from the wall.
      float rush = opening * 1.75 + kicked * 0.7 + 0.55, speed = (r5 * 1.25 + 0.45) * rush * mix(1.0, 0.42, offRim);
      float ct = cos(angle), st = sin(angle), vR = (r6 - 0.25) * 0.55 * speed + 0.05;
      float vx = ct * vR - st * speed, vy = st * vR + ct * speed, vz = (r3 * 0.85 + 0.06) * rush * 0.55;
      vec3 up = vec3(0.0, 1.0, 0.0), start = pCenter - pMove * tau + pRight * (ct * r) + up * (st * r) + pNormal * 0.008, flat_ = pRight * vx + pNormal * vz;
      // Where on the desk it comes down, if it does.
      vec3 onDesk = start + flat_ * slide(downAt(pDeskSize.z, vy, start.y)) - vec3(pDesk.x, 0.0, pDesk.y);
      float lx = onDesk.x * pDesk.z + onDesk.z * pDesk.w, lz = onDesk.z * pDesk.z - onDesk.x * pDesk.w;
      float hitsDesk = step(abs(lx), pDeskSize.x) * step(abs(lz), pDeskSize.y) * step(pDeskSize.z, start.y);
      float ground = mix(pFloor, pDeskSize.z, hitsDesk) + 0.002, tDown = downAt(ground, vy, start.y);
      vec3 head = at(tau, start, flat_, vy, ground, tDown), tail = at(max(tau - (r6 * 0.022 + 0.022), 0.0), start, flat_, vy, ground, tDown);
      vec3 eye = eyeAt() - head;
      float px = length(eye) * pPixel, wide = r5 * 0.0007 + 0.0008, w = max(wide, px * 1.05);
      vec3 dir = head - tail;
      float len = length(dir);
      dir = len > 1e-5 ? dir / len : up;
      vec3 side = normalize(cross(dir, eye));
      float u01 = position.x + 0.5, v = position.y * 2.0, heat = 1.0 - tau / life;
      float twinkle = sin(pTime * 47.0 * (r5 + 0.6) + r3 * 60.0) * 0.22 + 0.8;
      float thin = min(1.0, wide / (px * 1.05) * 1.4); // no bigger than a pixel: dimmer instead
      vSpark = vec3(v, u01, alive * twinkle * thin * clamp(heat * 3.0, 0.0, 1.0) * clamp(tau * 40.0, 0.0, 1.0));
      vHeat = heat + (r4 - 0.5) * 0.15;
      vec3 p = mix(tail - dir * w, head + dir * w, u01) + side * (v * w * 1.6);
      gl_Position = alive > 0.5 ? put(p) : vec4(0.0, 0.0, 2.0, 1.0);
    }`, /* glsl */`
    varying vec3 vSpark; varying float vHeat;
    void main() {
      float line = exp(vSpark.x * vSpark.x * -4.5), along = pow(max(vSpark.y, 0.0), 1.4) * clamp((1.0 - vSpark.y) * 9.0, 0.0, 1.0);
      float heat = clamp(vHeat, 0.0, 1.0);
      vec3 hue = mix(mix(EMBER, GOLD, clamp(heat * 2.0, 0.0, 1.0)), WHITE_HOT, clamp(heat * 2.6 - 1.5, 0.0, 1.0));
      // Hardly covers: a spark in front of a bright sky must not look dark.
      glowOut(hue * line * along * vSpark.z * (heat * 1.6 + 0.5) * pLevel * 4.2, 0.2);
    }`);
  const sparks = new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1), SPARKS), sparkMaterial);
  sparks.frustumCulled = false;
  sparks.renderOrder = 14;
  group.add(sparks);

  // ---------- the cut in the wall ----------

  // The hole's inside edge: a hand's breadth of wall, glowing where it was
  // cut and dark further in. In the air there is no wall: only the glow.
  const lipMaterial = make({ ...GLOW, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc }, /* glsl */`
    ${ARM}
    varying vec2 vLip;
    void main() {
      float angle = position.x * TAU, deep = position.y * 0.5 + 0.5;
      vLip = vec2(deep, angle);
      gl_Position = put(onDisk(angle, pRadius * pHole * 1.002) - pNormal * (deep * mix(0.05, 0.12, pSolid)));
    }`, /* glsl */`
    varying vec2 vLip;
    void main() {
      float k = vLip.x, t = vLip.y, a = pTime - pBorn;
      float grain = sin(t * 61.0 + k * 9.0) * sin(t * 23.0 - k * 17.0) * 0.5 + 0.5;
      float hot = exp(k * -7.0) * (sin(t * 9.0 - a * 2.6) * 0.16 + 0.9);
      float lit = clamp(sin(t) * -0.35 + 0.65, 0.0, 1.0); // brighter below, where the light falls
      vec3 stone = vec3(0.075, 0.052, 0.040) * (grain * 0.35 + 0.8) * lit * (1.0 - k * 0.75);
      float cover = pSolid * clamp((1.0 - k) * 9.0, 0.0, 1.0), on = pLevel * clamp(pHole * 3.0, 0.0, 1.0);
      vec3 light = mix(GOLD, WHITE_HOT, exp(k * -16.0)) * hot * 0.85;
      screenOut((stone * cover + light) * on, clamp(cover + hot * 0.4, 0.0, 1.0) * on);
    }`);
  const lip = new THREE.Mesh(strip(96), lipMaterial);
  lip.frustumCulled = false;
  lip.renderOrder = 9; // over the world in the hole
  group.add(lip);

  // Light on the wall itself, around the hole and, before there is one, where
  // the arms are drawing it.
  const wallMaterial = make({ ...GLOW, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc }, /* glsl */`
    varying vec2 vWall; // the disk to 2.7 radii
    void main() {
      vWall = position.xy;
      gl_Position = put(pCenter + pRight * (position.x * pRadius * 2.7) + vec3(0.0, position.y * pRadius * 2.7, 0.0) + pNormal * 0.004);
    }`, /* glsl */`
    varying vec2 vWall;
    void main() {
      float a = pTime - pBorn, r = length(vWall) * 2.7, angle = atan(vWall.y, vWall.x), tip = max(headOf(a), pHole);
      float outside = max(r - tip, 0.0) * pRadius; // metres outside the light
      float wave = sin((angle - spinOf(a)) * ${f(ARMS)}) * 0.5 + 0.5, sweep = wave * wave * clamp((r - 0.35) * 2.0, 0.0, 1.0) * 0.35 + 0.75;
      float flick = sin(pTime * 13.0) * sin(pTime * 7.3) * 0.07 + 0.95;
      float light = (exp(outside / -0.075) * 0.62 + exp(outside / -0.30) * 0.20) * clamp((r - tip) * 14.0 + 1.0, 0.0, 1.0) * sweep * pSolid;
      // Inside, each arm trails its light behind it, until the hole is open.
      if (pHole < 1.0) {
        float k = clamp(1.0 - (r - pHole) / max(tip - pHole, 0.03), 0.0, 1.0);
        float turn = fract((angle - spinOf(a)) / ${f(Math.PI * 2 / ARMS)} + k * ${f(ARMS)});
        float trail = exp((1.0 - turn) * -3.4) + exp(turn * -16.0), drawing = 1.0 - clamp((pHole - 0.8) * 5.0, 0.0, 1.0);
        light += trail * pow(1.0 - k, 0.9) * 0.62 * clamp((tip - r) * 18.0, 0.0, 1.0) * drawing * mix(0.4, 1.0, pSolid);
      }
      float edge = clamp((2.7 - r) / 0.9, 0.0, 1.0), fade = edge * edge * (3.0 - edge * 2.0) * pLevel;
      // The wall also darkens a little around the light, as a camera turning
      // down for it would show it: on a white wall the gold needs that.
      float shade = (clamp((tip - r) * 4.0 + 0.5, 0.0, 1.0) * 0.20 + exp(outside / -0.45) * 0.30) * fade * pSolid * clamp(a * 4.0, 0.0, 1.0);
      vec3 color = mix(GOLD, vec3(1.0, 0.42, 0.10), clamp(outside * 3.0, 0.0, 1.0)) * light * flick * fade;
      // So wide and soft a light shows the 256 steps of the headset's picture
      // as rings. Each pixel is up to half a step off, which dissolves them.
      float grain = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      color *= grain * 2.0 / sqrt(max(color.x * shade * mix(sheet, 1.0, shade), 0.00001)) + 1.0; // red is the brightest of it
      lightOut(color, max(shade - grain * 1.4 * clamp(fade * 30.0, 0.0, 1.0), 0.0));
    }`);
  const spill = new THREE.Mesh(new THREE.CircleGeometry(1, 64), wallMaterial);
  spill.frustumCulled = false;
  spill.renderOrder = 8;
  group.add(spill);

  // The room's lights go down a little while the portal burns.
  const dimMaterial = make({ ...GLOW, depthTest: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc }, /* glsl */`
    void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`, /* glsl */`
    void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, sheet); }`);
  const dim = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), dimMaterial);
  dim.frustumCulled = false;
  dim.renderOrder = -60;
  dim.visible = false;
  parent.add(dim);

  // ---------- driving it ----------

  const x = new THREE.Vector3(), basis = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), last = new THREE.Vector3();
  let lit = false, moved = false;

  function put() {
    x.crossVectors(UP, place.normal).normalize();
    u.center.value.copy(place.center);
    u.right.value.copy(x);
    u.normal.value.copy(place.normal);
    u.radius.value = place.radius;
    basis.makeBasis(x, UP, place.normal);
    holeFrame.quaternion.setFromRotationMatrix(basis);
    holeFrame.position.copy(place.center);
  }

  return {
    group, place, uniforms: u, mask, wall, dimMesh: dim,
    meshes: { strands, rim, tips, sparks, lip, spill },
    // Lights the spark at `site` ({ center, normal, radius }), at time t.
    open(site, t, { onWall = true } = {}) {
      place.center.copy(site.center);
      place.normal.copy(site.normal);
      place.radius = site.radius;
      place.onWall = onWall;
      u.solid.value = onWall ? 1 : 0;
      u.born.value = t;
      u.level.value = 1;
      u.move.value.set(0, 0, 0);
      u.kick.value = -10;
      lit = true; moved = false;
      group.visible = true;
      put();
    },
    // Where sparks bounce: the floor's height and the desk's top
    // ({ x, z, cos, sin, halfX, halfZ, y }) or null.
    ground(floorY, desk) {
      u.floor.value = floorY;
      if (desk) { u.desk.value.set(desk.x, desk.z, desk.cos, desk.sin); u.deskSize.value.set(desk.halfX, desk.halfZ, desk.y); }
      else u.deskSize.value.set(-1, -1, -5);
    },
    // A burst of sparks: something passes through.
    kick(t) { u.kick.value = t; },
    // Each frame, after `place` was changed. pixel: a pixel's size, radians.
    update(t, dt, pixel) {
      if (!lit) return;
      u.time.value = t;
      if (pixel) u.pixel.value = pixel;
      if (moved && dt > 0) u.move.value.subVectors(place.center, last).divideScalar(dt).clampLength(0, 4);
      last.copy(place.center); moved = true;
      const hole = holeJs(t - u.born.value);
      u.hole.value = hole;
      put();
      holeFrame.scale.setScalar(Math.max(1e-4, place.radius * hole));
      holeFrame.visible = hole > 0.001;
    },
    // 0: the room as it is; 1: black.
    set dim(v) { sheet.value = v; dim.visible = v > 0.004; },
    get dim() { return sheet.value; },
    set level(v) { u.level.value = v; },
    get level() { return u.level.value; },
    get hole() { return u.hole.value; },
    close() { lit = false; group.visible = false; u.born.value = 1e4; u.hole.value = 0; },
    age: (t) => t - u.born.value,
    head: headJs,
    dispose() { parent.remove(group, dim); dim.geometry.dispose(); dimMaterial.dispose(); group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); },
  };
}

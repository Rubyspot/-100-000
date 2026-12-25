// The portal: four arms of light spiral out from a spark, throw sparks off
// their tips and wind themselves into a thin braided ring, while the hole
// opens behind them. It opens on a real wall (the hole then has the wall's
// thickness, and light spills over the wall) or hangs free in the air.
//
// All of it is TSL and stateless: where an arm, a strand or a spark is at a
// moment is a formula of the time since the portal lit, worked out in the
// vertex shader, so it runs the same on WebGPU and on WebGL2 and costs the
// CPU nothing. The sparks that fall bounce off the real floor and the desk.
//
// Masking: `mask` writes stencil 1 where the hole is; what is behind it draws
// only there. `wall` writes depth around the hole, so the gull and the bill
// are cut off cleanly by the wall while they pass through it.
import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, atan, attribute, cameraPosition, clamp, cos, cross, dot, exp, float, floor, fract, hash, instanceIndex,
  instancedBufferAttribute, interleavedGradientNoise, length, max, min, mix, normalize, positionGeometry, pow, screenCoordinate, select, sin, sqrt, step,
  uint, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';

export const ARMS = 4;
const STRANDS = 3;        // fine lines in each arm
const SPARKS = 1200;
const HEADS_SEC = 0.95;   // the arms' tips reach the full radius
const HOLE_FROM = 0.55, HOLE_TO = 1.75; // the hole opens behind them
export const PORTAL_OPEN_SEC = HOLE_TO;
const SPIN_FAST = 15, SPIN_SLOW = 1.25, SPIN_DROP = 0.75; // rad/s at first and at last, and how fast it calms
const GRAVITY = 5.4;      // light sparks: a little slower than real ones

// Light that also covers what is behind it, by `cover` times its brightness:
// 0 only adds, which washes out on a white wall; 1 keeps gold gold there.
export const GLOW = {
  transparent: true, depthWrite: false, fog: false, toneMapped: false, premultipliedAlpha: true,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
};
// The real room is dimmed by a black sheet over it, this dense. Three adds the
// light to the sheet and turns the sum into sRGB; with ?direct=1
// (core/direct.js) each does that alone, and faint light on the sheet would
// come out less than half as bright. It is made up for here.
const sheet = uniform(0);
export const lightOut = Fn(([rgb, alpha], builder) => {
  if (!builder.context.getOutput) return vec4(rgb, alpha);
  const a = max(alpha, 0.0001);
  return vec4(rgb.mul(pow(mix(sheet, 1, a).div(a), 1.2)), alpha);
});
export const glowOut = (rgb, cover = 0.5) => lightOut(rgb, clamp(max(rgb.x, max(rgb.y, rgb.z)).mul(cover), 0, 1));

export const WHITE_HOT = vec3(1.0, 0.90, 0.68), GOLD = vec3(1.0, 0.58, 0.14), EMBER = vec3(1.0, 0.20, 0.03);
export const PINK = vec3(1.0, 0.09, 0.36);

// The same easings for the shaders and for the code.
const c01 = (x) => Math.min(1, Math.max(0, x));
const headJs = (a) => 1 - (1 - c01(a / HEADS_SEC)) ** 3;
const holeJs = (a) => { const k = c01((a - HOLE_FROM) / (HOLE_TO - HOLE_FROM)); return k * k * (3 - 2 * k) * (1 + 0.06 * Math.sin(Math.PI * k)); };
const headTsl = (a) => float(1).sub(pow(float(1).sub(clamp(a.div(HEADS_SEC), 0, 1)), 3));
const spinTsl = (a) => a.mul(SPIN_SLOW).add(float(1).sub(exp(a.div(-SPIN_DROP))).mul((SPIN_FAST - SPIN_SLOW) * SPIN_DROP));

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
    move: uniform(new THREE.Vector3()), pixel: uniform(0.0008), kick: uniform(-10), kickAt: uniform(0),
    solid: uniform(1), floor: uniform(0),
    // The desk's top for the sparks: centre x, z and its axis (cos, sin); half sizes and height.
    desk: uniform(new THREE.Vector4(0, 0, 1, 0)), deskSize: uniform(new THREE.Vector3(-1, -1, 0)),
  };
  const age = u.time.sub(u.born);
  const up = vec3(0, 1, 0);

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
  const wallDepth = new THREE.MeshBasicNodeMaterial({
    colorWrite: false, depthWrite: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4,
  });
  {
    const angle = positionGeometry.x.mul(Math.PI * 2), r = mix(u.hole, float(9), positionGeometry.y.mul(0.5).add(0.5)).mul(u.radius);
    wallDepth.positionNode = u.center.add(u.right.mul(cos(angle).mul(r))).add(up.mul(sin(angle).mul(r)));
  }
  const wall = new THREE.Mesh(strip(segments), wallDepth);
  wall.frustumCulled = false;
  wall.renderOrder = -99;
  group.add(holeFrame, wall);

  // ---------- the arms and the ring ----------

  // A point on an arm. k: 0 at its tip, 1 at its tail; a: age. Each arm runs
  // from the hole's edge out to its tip, one turn long, so when the hole has
  // caught up with the tips it lies on the rim all the way round.
  const armPoint = (arm, k, a, dr, dz, phase) => {
    const angle = arm.mul(Math.PI * 2 / ARMS).add(spinTsl(a)).sub(k.mul(Math.PI * 2));
    const tip = max(headTsl(a), u.hole);
    const reach = mix(u.hole, tip, float(1).sub(k));
    // Wound up, the strands weave around each other.
    const settled = u.hole.mul(u.hole);
    const weave = angle.mul(3).add(phase).add(a.mul(1.7));
    const r = u.radius.mul(reach).add(dr.add(sin(weave).mul(0.009)).mul(settled));
    const z = dz.add(cos(weave).mul(0.011)).mul(settled).add(0.004);
    return u.center.add(u.right.mul(cos(angle).mul(r))).add(up.mul(sin(angle).mul(r))).add(u.normal.mul(z));
  };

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
  const strandMaterial = new THREE.MeshBasicNodeMaterial({ ...GLOW, side: THREE.DoubleSide });
  {
    const seed = instancedBufferAttribute(new THREE.InstancedBufferAttribute(strandData, 4));
    const k = positionGeometry.x, side = positionGeometry.y;
    const across = varying(side, 'vAcross'), along = varying(k, 'vAlong');
    const at = Fn(() => {
      const p = armPoint(seed.x, k, age, seed.y, seed.z, seed.w).toVar();
      const q = armPoint(seed.x, k.add(0.004), age, seed.y, seed.z, seed.w).toVar();
      const eye = cameraPosition.sub(p).toVar();
      const w = max(float(0.0042), length(eye).mul(u.pixel).mul(2.2));
      return p.add(normalize(cross(q.sub(p), eye)).mul(side.mul(w)));
    });
    strandMaterial.positionNode = at();
    // Bright at the tip, fading along the arm; a light runs through it.
    const line = exp(across.mul(across).mul(-7));
    const fade = pow(float(1).sub(along), 1.6).mul(0.95).add(u.hole.mul(0.16)).mul(clamp(along.mul(60), 0, 1));
    const run = sin(along.mul(44).add(age.mul(9)).add(seed.w)).mul(0.5).add(0.5);
    const heat = pow(clamp(float(1).sub(along.mul(1.25)), 0, 1), 2.2);
    const bright = line.mul(fade).mul(run.mul(0.45).add(0.7)).mul(u.level);
    strandMaterial.colorNode = glowOut(mix(GOLD, WHITE_HOT, heat).mul(bright).mul(2.6), 0.42);
  }
  const strands = new THREE.Mesh(strip(150), strandMaterial);
  strands.count = strandCount;
  strands.frustumCulled = false;
  strands.renderOrder = 12;
  group.add(strands);

  // The ring's own body: one thin steady line and a soft halo on the rim.
  const rimMaterial = new THREE.MeshBasicNodeMaterial({ ...GLOW, side: THREE.DoubleSide });
  {
    const angle = positionGeometry.x.mul(Math.PI * 2), side = positionGeometry.y;
    const across = varying(side, 'vRimAcross'), around = varying(angle, 'vRimAngle');
    const p = Fn(() => {
      const r = u.radius.mul(u.hole);
      const dir = u.right.mul(cos(angle)).add(up.mul(sin(angle)));
      const c = u.center.add(dir.mul(r)).add(u.normal.mul(0.003)).toVar();
      const tangent = up.mul(cos(angle)).sub(u.right.mul(sin(angle)));
      const eye = cameraPosition.sub(c).toVar();
      return c.add(normalize(cross(tangent, eye)).mul(side.mul(0.05)));
    });
    rimMaterial.positionNode = p();
    const d = abs(across).mul(0.05); // metres from the line
    const edge = clamp(float(1).sub(abs(across)), 0, 1);
    const core = exp(d.mul(d).mul(-1 / (0.0017 * 0.0017)));
    const halo = exp(d.div(-0.0085)).mul(edge).mul(edge);
    const breathe = sin(around.mul(5).sub(age.mul(2.1))).mul(sin(around.mul(2).add(age.mul(1.3)))).mul(0.25).add(0.8);
    const on = u.level.mul(clamp(u.hole.mul(4), 0, 1));
    // Pink on the inside of the halo, gold on the outside.
    const tint = mix(GOLD, PINK, clamp(across.mul(0.9).add(0.25), 0, 1).mul(0.55));
    rimMaterial.colorNode = glowOut(WHITE_HOT.mul(core).mul(1.15).add(tint.mul(halo).mul(0.75).mul(breathe)).mul(on), 0.42);
  }
  const rim = new THREE.Mesh(strip(128), rimMaterial);
  rim.frustumCulled = false;
  rim.renderOrder = 11;
  group.add(rim);

  // The spark it starts from, and a hot point on each arm's tip.
  const tipMaterial = new THREE.MeshBasicNodeMaterial({ ...GLOW, side: THREE.DoubleSide });
  {
    const i = float(instanceIndex); // the arms' tips, then the first spark
    const first = step(ARMS - 0.5, i);
    const corner = positionGeometry.xy;
    const p = Fn(() => {
      const tip = armPoint(i, float(0), age, float(0), float(0), float(0));
      const c = mix(tip, u.center.add(u.normal.mul(0.01)), first).toVar();
      const eye = cameraPosition.sub(c).toVar();
      const x = normalize(cross(up, eye)).toVar(), y = normalize(cross(eye, x));
      const flash = exp(age.mul(-5)).mul(0.34).mul(clamp(age.mul(16), 0, 1));
      const size = mix(mix(float(0.075), float(0.03), u.hole), flash, first);
      return c.add(x.mul(corner.x.mul(size))).add(y.mul(corner.y.mul(size)));
    });
    tipMaterial.positionNode = p();
    const q = varying(corner, 'vTip');
    const r = length(q);
    const glow = exp(r.mul(r).mul(-26)).add(pow(clamp(float(1).sub(r), 0, 1), 3).mul(0.22));
    tipMaterial.colorNode = glowOut(mix(GOLD, WHITE_HOT, exp(r.mul(-5))).mul(glow).mul(u.level).mul(2.0), 0.4);
  }
  const tips = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), tipMaterial);
  tips.count = ARMS + 1;
  tips.frustumCulled = false;
  tips.renderOrder = 13;
  group.add(tips);

  // ---------- sparks ----------

  const sparkMaterial = new THREE.MeshBasicNodeMaterial({ ...GLOW, side: THREE.DoubleSide });
  {
    const id = instanceIndex;
    const rnd = (n, cycle) => hash(id.mul(uint(17)).add(uint(n)).add(uint(cycle).mul(uint(7919))));
    // Each lives over and over; `cycle` counts its lives, so none repeats.
    const vCore = varying(vec3(0), 'vSpark');   // across, along, brightness
    const vHeat = varying(float(0), 'vSparkHeat');
    const place_ = Fn(() => {
      const life = hash(id.add(uint(40961))).pow(1.7).mul(1.0).add(0.32).toVar();
      const beat = u.time.div(life).add(hash(id.add(uint(9973)))).toVar();
      const cycle = floor(beat).toVar();
      const tau = fract(beat).mul(life).toVar();
      const birth = u.time.sub(tau).toVar();
      const a = birth.sub(u.born).toVar(); // the portal's age when it was born
      const r1 = rnd(1, cycle), r2 = rnd(2, cycle), r3 = rnd(3, cycle), r4 = rnd(4, cycle), r5 = rnd(5, cycle), r6 = rnd(6, cycle);
      // Most fly off the arms' tips, the rest from anywhere on the rim.
      const offRim = step(0.62, r1);
      const arm = floor(r2.mul(ARMS));
      const lag = r3.mul(r3).mul(0.5);
      const free = r2.mul(Math.PI * 2 * 7.31);
      const born = step(0, a);
      const angle = mix(arm.mul(Math.PI * 2 / ARMS).add(spinTsl(a)).sub(lag), free, offRim).toVar();
      const holeThen = min(u.hole, clamp(a.sub(HOLE_FROM).div(HOLE_TO - HOLE_FROM), 0, 1));
      const r = u.radius.mul(mix(max(headTsl(a), 0.02), holeThen, offRim)).toVar();
      // How busy it is: a shower while it opens, a steady few after, a burst
      // when something passes through it (kick).
      const opening = float(1).sub(clamp(a.sub(1.5).div(1.3), 0, 1));
      const since = birth.sub(u.kick);
      const kicked = step(0, since).mul(step(since, 0.35));
      const busy = max(max(opening, 0.2), kicked.mul(0.8));
      const alive = born.mul(step(r4, busy)).mul(step(0.12, mix(float(1), holeThen, offRim)));
      // Off along the turn, a little outward and away from the wall.
      const rush = opening.mul(1.75).add(kicked.mul(0.7)).add(0.55);
      const speed = r5.mul(1.25).add(0.45).mul(rush).mul(mix(float(1), float(0.42), offRim));
      const ct = cos(angle), st = sin(angle);
      const outX = ct, outY = st;
      const vR = r6.sub(0.25).mul(0.55).mul(speed).add(0.05), vT = speed;
      const vx = outX.mul(vR).sub(outY.mul(vT)), vy = outY.mul(vR).add(outX.mul(vT)).toVar();
      const vz = r3.mul(0.85).add(0.06).mul(rush).mul(0.55);
      const start = u.center.sub(u.move.mul(tau)).add(u.right.mul(outX.mul(r))).add(up.mul(outY.mul(r))).add(u.normal.mul(0.008)).toVar();
      const flat = u.right.mul(vx).add(u.normal.mul(vz)).toVar();
      const drag = 1.25;
      const slide = (t) => float(1).sub(exp(t.mul(-drag))).div(drag);
      // When it comes down to a height, and where on the desk that is.
      const downAt = (h) => vy.add(sqrt(max(vy.mul(vy).add(start.y.sub(h).mul(2 * GRAVITY)), 0))).div(GRAVITY);
      const tDesk = downAt(u.deskSize.z);
      const onDesk = start.add(flat.mul(slide(tDesk))).sub(vec3(u.desk.x, 0, u.desk.y)).toVar();
      const lx = onDesk.x.mul(u.desk.z).add(onDesk.z.mul(u.desk.w)), lz = onDesk.z.mul(u.desk.z).sub(onDesk.x.mul(u.desk.w));
      const hitsDesk = step(abs(lx), u.deskSize.x).mul(step(abs(lz), u.deskSize.y)).mul(step(u.deskSize.z, start.y));
      const ground = mix(u.floor, u.deskSize.z, hitsDesk).add(0.002).toVar();
      const tDown = downAt(ground).toVar();
      const at = (t) => {
        const t1 = max(t.sub(tDown), 0);
        const vUp = tDown.mul(GRAVITY).sub(vy).mul(0.4);
        const fall = start.y.add(vy.mul(t)).sub(t.mul(t).mul(GRAVITY / 2));
        const hop = ground.add(max(vUp.mul(t1).sub(t1.mul(t1).mul(GRAVITY / 2)), 0));
        const spread = slide(min(t, tDown)).add(slide(t1).mul(0.35));
        return vec3(start.x.add(flat.x.mul(spread)), select(t.greaterThan(tDown), hop, fall), start.z.add(flat.z.mul(spread)));
      };
      const head = at(tau).toVar();
      const tail = at(max(tau.sub(r6.mul(0.022).add(0.022)), 0)).toVar();
      const eye = cameraPosition.sub(head).toVar();
      const dist = length(eye);
      const px = dist.mul(u.pixel).toVar();
      const w = max(r5.mul(0.0007).add(0.0008), px.mul(1.05)).toVar();
      const dir = head.sub(tail).toVar();
      const len = length(dir).toVar();
      dir.assign(select(len.greaterThan(1e-5), dir.div(max(len, 1e-5)), up));
      const side = normalize(cross(dir, eye));
      const u01 = positionGeometry.x.add(0.5), v = positionGeometry.y.mul(2);
      const heat = float(1).sub(tau.div(life)).toVar();
      const twinkle = sin(u.time.mul(47).mul(r5.add(0.6)).add(r3.mul(60))).mul(0.22).add(0.8);
      const thin = min(float(1), r5.mul(0.0007).add(0.0008).div(px.mul(1.05)).mul(1.4)); // no bigger than a pixel: dimmer instead
      vCore.assign(vec3(v, u01, alive.mul(twinkle).mul(thin).mul(clamp(heat.mul(3), 0, 1)).mul(clamp(tau.mul(40), 0, 1))));
      vHeat.assign(heat.add(r4.sub(0.5).mul(0.15)));
      const p = mix(tail.sub(dir.mul(w)), head.add(dir.mul(w)), u01).add(side.mul(v.mul(w).mul(1.6)));
      return mix(vec3(0, -50, 0), p, alive);
    });
    sparkMaterial.positionNode = place_();
    const line = exp(vCore.x.mul(vCore.x).mul(-4.5));
    const along = pow(vCore.y, 1.4).mul(clamp(float(1).sub(vCore.y).mul(9), 0, 1));
    const heat = clamp(vHeat, 0, 1);
    const hue = mix(mix(EMBER, GOLD, clamp(heat.mul(2), 0, 1)), WHITE_HOT, clamp(heat.mul(2.6).sub(1.5), 0, 1));
    const k = line.mul(along).mul(vCore.z).mul(heat.mul(1.6).add(0.5)).mul(u.level);
    sparkMaterial.colorNode = glowOut(hue.mul(k).mul(4.2), 0.2); // hardly covers: a spark in front of a bright sky must not look dark
  }
  const sparks = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sparkMaterial);
  sparks.count = SPARKS;
  sparks.frustumCulled = false;
  sparks.renderOrder = 14;
  group.add(sparks);

  // ---------- the cut in the wall ----------

  // The hole's inside edge: a hand's breadth of wall, glowing where it was
  // cut and dark further in. In the air there is no wall: only the glow.
  const lipMaterial = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false, toneMapped: false, premultipliedAlpha: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc,
  });
  {
    const angle = positionGeometry.x.mul(Math.PI * 2), deep = positionGeometry.y.mul(0.5).add(0.5);
    const depth = mix(float(0.05), float(0.12), u.solid);
    const r = u.radius.mul(u.hole).mul(1.002);
    lipMaterial.positionNode = u.center.add(u.right.mul(cos(angle).mul(r))).add(up.mul(sin(angle).mul(r))).sub(u.normal.mul(deep.mul(depth)));
    const k = varying(deep, 'vLip'), t = varying(angle, 'vLipAngle');
    const grain = sin(t.mul(61).add(k.mul(9))).mul(sin(t.mul(23).sub(k.mul(17)))).mul(0.5).add(0.5);
    const hot = exp(k.mul(-7)).mul(sin(t.mul(9).sub(age.mul(2.6))).mul(0.16).add(0.9));
    const lit = clamp(sin(t).mul(-0.35).add(0.65), 0, 1); // brighter below, where the light falls
    const stone = vec3(0.075, 0.052, 0.040).mul(grain.mul(0.35).add(0.8)).mul(lit).mul(float(1).sub(k.mul(0.75)));
    const cover = u.solid.mul(clamp(float(1).sub(k).mul(9), 0, 1));
    const on = u.level.mul(clamp(u.hole.mul(3), 0, 1));
    const light = mix(GOLD, WHITE_HOT, exp(k.mul(-16))).mul(hot).mul(0.85);
    lipMaterial.colorNode = vec4(stone.mul(cover).add(light).mul(on), clamp(cover.add(hot.mul(0.4)), 0, 1).mul(on));
  }
  const lip = new THREE.Mesh(strip(96), lipMaterial);
  lip.frustumCulled = false;
  lip.renderOrder = 9; // over the world in the hole
  group.add(lip);

  // Light on the wall itself, around the hole and, before there is one, where
  // the arms are drawing it.
  const wallMaterial = new THREE.MeshBasicNodeMaterial({ ...GLOW, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc });
  {
    const q = positionGeometry.xy; // the disk to 2.7 radii
    const reach = 2.7;
    wallMaterial.positionNode = u.center.add(u.right.mul(q.x.mul(u.radius).mul(reach))).add(up.mul(q.y.mul(u.radius).mul(reach))).add(u.normal.mul(0.004));
    const v = varying(q, 'vWall');
    wallMaterial.colorNode = Fn(() => {
      const r = length(v).mul(reach).toVar(); // in radii
      const angle = atan(v.y, v.x).toVar();
      const tip = max(headTsl(age), u.hole).toVar();
      const out = max(r.sub(tip), 0).mul(u.radius).toVar(); // metres outside the light
      const sweep = pow(sin(angle.sub(spinTsl(age)).mul(ARMS)).mul(0.5).add(0.5), 2).mul(clamp(r.sub(0.35).mul(2), 0, 1)).mul(0.35).add(0.75);
      const flick = sin(u.time.mul(13)).mul(sin(u.time.mul(7.3))).mul(0.07).add(0.95);
      const near = exp(out.div(-0.075)).mul(0.62).add(exp(out.div(-0.30)).mul(0.20)).mul(clamp(r.sub(tip).mul(14).add(1), 0, 1));
      const light = near.mul(sweep).mul(u.solid).toVar();
      // Inside, each arm trails its light behind it, until the hole is open.
      If(u.hole.lessThan(1), () => {
        const k = clamp(float(1).sub(r.sub(u.hole).div(max(tip.sub(u.hole), 0.03))), 0, 1);
        const turn = fract(angle.sub(spinTsl(age)).div(Math.PI * 2 / ARMS).add(k.mul(ARMS)));
        const trail = exp(float(1).sub(turn).mul(-3.4)).add(exp(turn.mul(-16)));
        const drawing = float(1).sub(clamp(u.hole.sub(0.8).mul(5), 0, 1));
        const inside = trail.mul(pow(float(1).sub(k), 0.9)).mul(0.62).mul(clamp(tip.sub(r).mul(18), 0, 1)).mul(drawing);
        light.addAssign(inside.mul(mix(float(0.4), float(1), u.solid)));
      });
      const edge = clamp(float(reach).sub(r).div(0.9), 0, 1);
      const fade = edge.mul(edge).mul(float(3).sub(edge.mul(2))).mul(u.level).toVar();
      // The wall also darkens a little around the light, as a camera turning
      // down for it would show it: on a white wall the gold needs that.
      const shade = clamp(tip.sub(r).mul(4).add(0.5), 0, 1).mul(0.20).add(exp(out.div(-0.45)).mul(0.30)).mul(fade).mul(u.solid).mul(clamp(age.mul(4), 0, 1)).toVar();
      const color = mix(GOLD, vec3(1.0, 0.42, 0.10), clamp(out.mul(3), 0, 1)).mul(light.mul(flick).mul(fade)).toVar();
      // So wide and soft a light shows the 256 steps of the headset's picture
      // as rings. Each pixel is up to half a step off, which dissolves them.
      const grain = interleavedGradientNoise(screenCoordinate.xy).sub(0.5).div(255).toVar();
      color.mulAssign(grain.mul(2).div(sqrt(max(color.x.mul(shade).mul(mix(sheet, 1, shade)), 0.00001))).add(1)); // red is the brightest of it
      return lightOut(color, max(shade.sub(grain.mul(1.4).mul(clamp(fade.mul(30), 0, 1))), 0));
    })();
  }
  const spill = new THREE.Mesh(new THREE.CircleGeometry(1, 64), wallMaterial);
  spill.frustumCulled = false;
  spill.renderOrder = 8;
  group.add(spill);

  // The room's lights go down a little while the portal burns.
  const dimMaterial = new THREE.MeshBasicNodeMaterial({
    ...GLOW, depthTest: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc,
  });
  dimMaterial.vertexNode = vec4(positionGeometry.xy.mul(2), 0.5, 1);
  dimMaterial.colorNode = vec4(vec3(0), sheet);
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

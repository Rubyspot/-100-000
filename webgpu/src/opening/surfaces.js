// What the opening draws on the real room's own surfaces: the scan's golden
// ripple running out over the floor, the walls and the furniture, small rings
// where the scan touched something, the portal's light, the soft shadows of
// the gull and the bill, and the glow where the bill comes through the
// ceiling. The floor is always there (the headset knows its height); the rest
// comes from scan.js as the headset finds it.
//
// All geometry is in the opening's space (metres, y up, floor at 0).
import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, atan, clamp, cos, cross, dFdx, dFdy, dot, exp, float, floor, fract, hash, instanceIndex, instancedBufferAttribute,
  fwidth, length, max, min, mix, normalize, positionGeometry, pow, select, sin, smoothstep, step, uniform, uniformArray, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { GLOW, GOLD, PINK, WHITE_HOT, glowOut, lightOut } from './portal.js';

const MARKS = 160;      // rings at most
const SHADOWS = 4;
const WAVE_RANGE = 5.5; // metres the ripple runs

export function createSurfaces({ parent, portal }) {
  const group = new THREE.Group();
  group.name = 'opening-surfaces';
  parent.add(group);
  const p = portal.uniforms;
  const u = {
    time: uniform(0), origin: uniform(new THREE.Vector3()), wave: uniform(-1), waveLevel: uniform(0), light: uniform(0),
    gather: uniform(0), target: uniform(new THREE.Vector3()), marks: uniform(1),
    // The portal as the room sees it: they part when the flight begins.
    from: uniform(new THREE.Vector3()), fromNormal: uniform(new THREE.Vector3(0, 0, 1)),
  };

  // ---------- ripple and light, one material for every surface ----------

  // One side only: light on the back of a sofa would shine through the sofa.
  const material = new THREE.MeshBasicNodeMaterial({
    ...GLOW, side: THREE.FrontSide, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc,
  });
  {
    const at = varying(positionGeometry, 'vSurface');
    material.colorNode = Fn(() => {
      const n = normalize(cross(dFdx(at), dFdy(at))).toVar();
      const cells = at.div(0.2).toVar(), wide = max(fwidth(cells), 0.0001).toVar();
      const color = vec3(0).toVar();
      // This covers most of the picture, so each part is worked out only while
      // there is something of it: first the ripple, then the portal's light.
      If(u.waveLevel.greaterThan(0), () => {
        // The ripple: a thin bright front with finer ones after it, and glitter.
        const dist = length(at.sub(u.origin));
        const x = u.wave.sub(dist);
        const passed = smoothstep(-0.004, 0.004, x);
        const front = exp(x.mul(x).mul(-1 / (0.021 * 0.021))).add(exp(abs(x).div(-0.075)).mul(0.22));
        const after = pow(cos(x.mul(Math.PI * 2 / 0.13)).mul(0.5).add(0.5), 26).mul(exp(x.div(-0.22))).mul(passed);
        const veil = exp(x.div(-0.3)).mul(passed).mul(0.09);
        // Measuring lines behind it, 20 cm apart: they show the shape of things.
        const off = abs(fract(cells.sub(0.5)).sub(0.5));
        const line = smoothstep(wide.mul(1.5).add(0.006), wide.mul(0.3).add(0.004), off)
          .mul(smoothstep(0.9, 0.6, abs(n))).mul(min(vec3(1), float(0.06).div(wide)));
        const grid = max(line.x, max(line.y, line.z)).mul(exp(x.div(-0.62))).mul(passed);
        const cell = at.div(0.042);
        const id = floor(cell).toVar();
        const seed = hash(id.x.add(id.y.mul(157)).add(id.z.mul(113)).add(40000));
        const bead = smoothstep(0.30, 0.12, length(fract(cell).sub(0.5)));
        const glitter = bead.mul(step(0.86, seed)).mul(exp(x.div(-0.55))).mul(passed).mul(sin(u.time.mul(9).add(seed.mul(90))).mul(0.4).add(0.6));
        const reach = clamp(float(1).sub(dist.div(WAVE_RANGE)).mul(1.9), 0, 1).mul(smoothstep(0.15, 0.5, dist));
        const ripple = WHITE_HOT.mul(front.mul(0.95)).add(GOLD.mul(after.mul(0.6).add(veil).add(glitter.mul(0.9)).add(grid.mul(0.42)))).add(PINK.mul(veil.mul(0.35)));
        color.addAssign(ripple.mul(reach).mul(u.waveLevel));
      });
      If(u.light.greaterThan(0), () => {
        // The portal's light: warm, from the ring's whole width, only to its front.
        const L = u.from.sub(at).toVar();
        const d = max(length(L), 0.05);
        const l = L.div(d);
        const facing = abs(dot(n, l)).mul(0.8).add(0.2);
        const ahead = smoothstep(-0.05, 0.3, dot(l.negate(), u.fromNormal));
        const fall = p.radius.mul(p.radius).mul(p.hole.mul(0.8).add(0.2)).div(d.mul(d).add(0.35));
        const flick = sin(u.time.mul(11.3).add(at.x.mul(2))).mul(sin(u.time.mul(7.1).add(at.z.mul(3)))).mul(0.09).add(0.95);
        const lit = clamp(fall.mul(facing).mul(ahead).mul(flick).mul(u.light).mul(0.34), 0, 0.5);
        color.addAssign(vec3(1.0, 0.52, 0.17).mul(lit));
      });
      return glowOut(color, 0.35);
    })();
  }

  // Places only, like the headset's own surfaces below: with normals it would
  // be another shader.
  const plain = (g) => { g.deleteAttribute('normal'); g.deleteAttribute('uv'); return g; };
  const floorMesh = new THREE.Mesh(plain(new THREE.PlaneGeometry(9, 9, 1, 1).rotateX(-Math.PI / 2)), material);
  floorMesh.renderOrder = 6;
  floorMesh.frustumCulled = false;
  group.add(floorMesh);
  // Drawn before the ripple, unseen: what stands in front hides the ripple on
  // what is behind it. Only while there is a ripple.
  const coverMaterial = new THREE.MeshBasicNodeMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
  // Nothing has this material until the headset knows its surfaces; this one,
  // never drawn, is there so that the shader is made with the others.
  const spare = new THREE.Mesh(floorMesh.geometry, coverMaterial);
  spare.visible = false;
  group.add(spare);
  let built = [];      // the meshes of the headset's surfaces
  let covers = [];
  let version = -1;

  let ownFloor = true; // the headset's mesh has no floor

  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  // Draws `positions` too, each triangle from the side it is wound for.
  function addMesh(positions, index) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setIndex(new THREE.BufferAttribute(positions.length / 3 > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1));
    const mesh = new THREE.Mesh(g, material);
    mesh.renderOrder = 6;
    const cover = new THREE.Mesh(g, coverMaterial);
    cover.renderOrder = 4;
    group.add(mesh, cover);
    built.push(mesh);
    covers.push(cover);
  }
  // The same triangles wound the other way round.
  function turned(index) {
    const out = Array.from(index);
    for (let i = 0; i < out.length; i += 3) { const k = out[i + 1]; out[i + 1] = out[i + 2]; out[i + 2] = k; }
    return out;
  }
  // A mesh's corners in the opening's space.
  function placed({ vertices, matrix: { elements: e } }) {
    const out = new Float32Array(vertices.length);
    for (let i = 0; i < out.length; i += 3) {
      const x = vertices[i], y = vertices[i + 1], z = vertices[i + 2];
      out[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
      out[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      out[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    return out;
  }
  // The floor in a mesh of the whole room: about how large it is, and how much
  // of it is wound to be seen from above. Some 4000 triangles tell enough: a
  // room can have 90,000.
  function floorIn(positions, index) {
    const every = Math.ceil(index.length / 3 / 4000);
    let area = 0, up = 0;
    for (let i = 0; i < index.length; i += 3 * every) {
      const p0 = index[i] * 3, p1 = index[i + 1] * 3, p2 = index[i + 2] * 3;
      if (Math.max(positions[p0 + 1], positions[p1 + 1], positions[p2 + 1]) > 0.15) continue;
      a.fromArray(positions, p0);
      c.crossVectors(b.fromArray(positions, p1).sub(a), v.fromArray(positions, p2).sub(a));
      const size = c.length() / 2;
      if (Math.abs(c.y) < size * 1.8) continue;
      area += size;
      if (c.y > 0) up += size;
    }
    return { area: area * every, up: area ? up / area : 0.5 };
  }
  // Takes over what the scan knows, when that has changed.
  function sync(scan) {
    floorMesh.position.y = 0.004; // just over the quiet room's own floor, or the two fight
    if (scan.version === version) return;
    version = scan.version;
    for (const m of built) { group.remove(m); m.geometry.dispose(); }
    for (const m of covers) group.remove(m);
    built = []; covers = []; ownFloor = true;
    // The headset's mesh of the whole room if there is one, else its planes.
    const whole = [...scan.meshes.values()].filter((m) => /global/i.test(m.label));
    const meshes = whole.length ? whole : [...scan.meshes.values()];
    for (const m of meshes.slice(0, 24)) {
      const out = placed(m);
      // Which way round the triangles go, the floor tells: it is only ever
      // seen from above. Where that isn't clear, both sides are drawn.
      const ground = whole.length ? floorIn(out, m.indices) : { area: 0, up: 0.5 };
      if (ground.area > 4) ownFloor = false; // two floors would be lit twice
      addMesh(out, ground.up > 0.9 ? m.indices : ground.up < 0.1 ? turned(m.indices) : [...m.indices, ...turned(m.indices)]);
    }
    if (whole.length) return;
    for (const s of scan.surfaces.values()) {
      if (s.kind === 'floor' || s.drawn === false || s.polygon.length < 6) continue; // the floor is here already
      if (s.kind === 'gap' || (s.kind === 'thing' && Math.abs(s.normal.y) < 0.5)) continue; // lies on a wall, which is drawn
      const outline = [];
      for (let i = 0; i < s.polygon.length; i += 2) outline.push(new THREE.Vector2(s.polygon[i], s.polygon[i + 1]));
      const faces = THREE.ShapeUtils.triangulateShape(outline, []).flat();
      const out = new Float32Array(outline.length * 3);
      outline.forEach((q, i) => v.set(q.x, 0, q.y).applyMatrix4(s.matrix).addScaledVector(s.normal, 0.003).toArray(out, i * 3));
      addMesh(out, [...faces, ...turned(faces)]);
    }
  }

  // ---------- marks: a small ring wherever a ray touched something ----------

  const markA = new THREE.InstancedBufferAttribute(new Float32Array(MARKS * 4), 4); // place, birth
  const markB = new THREE.InstancedBufferAttribute(new Float32Array(MARKS * 4), 4); // normal, seed
  markA.setUsage(THREE.DynamicDrawUsage); markB.setUsage(THREE.DynamicDrawUsage);
  let marks = 0;
  const markMaterial = new THREE.MeshBasicNodeMaterial({ ...GLOW, side: THREE.DoubleSide, depthTest: false });
  {
    const a = instancedBufferAttribute(markA), b = instancedBufferAttribute(markB);
    const life = varying(float(0), 'vMarkLife'), q = varying(positionGeometry.xy, 'vMarkAt');
    markMaterial.positionNode = Fn(() => {
      const n = b.xyz;
      const t1 = normalize(cross(n, select(abs(n.y).greaterThan(0.9), vec3(1, 0, 0), vec3(0, 1, 0)))).toVar();
      const t2 = cross(n, t1);
      const age = u.time.sub(a.w).toVar();
      const pop = clamp(age.mul(5), 0, 1).toVar();
      const size = float(0.032).mul(pop.mul(float(2).sub(pop))).mul(float(1).add(exp(age.mul(-9)).mul(0.8)));
      // Drawn together: all of them swirl in to where the portal lights.
      const g = clamp(u.gather.mul(1.5).sub(b.w.mul(0.5)), 0, 1).toVar();
      const e = g.mul(g).mul(float(3).sub(g.mul(2)));
      const rel = a.xyz.sub(u.target).toVar();
      const turn = e.mul(2.6);
      const x = dot(rel, p.right), y = rel.y, z = dot(rel, p.normal);
      const swirled = p.right.mul(x.mul(cos(turn)).sub(y.mul(sin(turn)))).add(vec3(0, 1, 0).mul(x.mul(sin(turn)).add(y.mul(cos(turn))))).add(p.normal.mul(z));
      const place = u.target.add(swirled.mul(float(1).sub(e)));
      life.assign(clamp(age.mul(8), 0, 1).mul(exp(max(age.sub(0.7), 0).mul(-0.9)).max(u.gather.mul(0.9))).mul(smoothstep(1.0, 0.86, g)));
      const s = size.mul(float(1).sub(e.mul(0.6)));
      return place.add(n.mul(0.006)).add(t1.mul(positionGeometry.x.mul(s))).add(t2.mul(positionGeometry.y.mul(s)));
    })();
    const r = length(q);
    const off = r.sub(0.74).mul(9.5), band = exp(off.mul(off).negate());
    const dash = smoothstep(0.12, 0.2, abs(fract(atan(q.y, q.x).div(Math.PI * 2).mul(3).add(u.time.mul(0.5))).sub(0.5)));
    const dot_ = smoothstep(0.24, 0.12, r);
    markMaterial.colorNode = glowOut(mix(GOLD, WHITE_HOT, dot_).mul(band.mul(dash).mul(1.1).add(dot_.mul(1.3))).mul(life).mul(u.marks), 0.6);
  }
  const markMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), markMaterial);
  markMesh.count = 0;
  markMesh.frustumCulled = false;
  markMesh.renderOrder = 7;
  group.add(markMesh);

  // Marks a point, unless there is one close by.
  const APART = 0.24; // metres between marks: a few, not a trail of them after a head that turns
  function mark(point, t) {
    if (marks >= MARKS) return false;
    const { p: at, n } = point;
    for (let i = 0; i < marks; i++) {
      const dx = markA.array[i * 4] - at.x, dy = markA.array[i * 4 + 1] - at.y, dz = markA.array[i * 4 + 2] - at.z;
      if (dx * dx + dy * dy + dz * dz < APART * APART) return false;
    }
    markA.array.set([at.x, at.y, at.z, t], marks * 4);
    markB.array.set([n.x, n.y, n.z, Math.random()], marks * 4);
    markA.needsUpdate = markB.needsUpdate = true;
    marks++;
    markMesh.count = marks;
    return true;
  }

  // ---------- shadows ----------

  const shadowAt = Array.from({ length: SHADOWS }, () => new THREE.Vector4(0, -10, 0, 0.1)); // centre, radius
  const shadowDark = Array.from({ length: SHADOWS }, () => new THREE.Vector4());             // strength (under 0: light), long, cos, sin
  const shadowMaterial = new THREE.MeshBasicNodeMaterial({ ...GLOW, side: THREE.DoubleSide });
  {
    const a = uniformArray(shadowAt, 'vec4').element(instanceIndex), b = uniformArray(shadowDark, 'vec4').element(instanceIndex);
    const q = positionGeometry.xy;
    const lx = q.x.mul(a.w).mul(b.y), lz = q.y.mul(a.w);
    shadowMaterial.positionNode = vec3(a.x.add(lx.mul(b.z)).sub(lz.mul(b.w)), a.y, a.z.add(lx.mul(b.w)).add(lz.mul(b.z)));
    const r = varying(q, 'vShadow'), dark = varying(b.x, 'vShadowDark');
    const k = clamp(float(1).sub(length(r)), 0, 1), soft = k.mul(k).mul(float(3).sub(k.mul(2))).toVar();
    const light = soft.mul(max(dark.negate(), 0));
    shadowMaterial.colorNode = lightOut(mix(vec3(1.0, 0.45, 0.10), GOLD, soft).mul(light), soft.mul(max(dark, 0)).add(light.mul(0.35)));
  }
  const shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shadowMaterial);
  shadowMesh.count = SHADOWS;
  shadowMesh.frustumCulled = false;
  shadowMesh.renderOrder = 5;
  group.add(shadowMesh);
  let shadows = 0;

  return {
    group, uniforms: u, meshes: { floorMesh, markMesh, shadowMesh }, sync, mark,
    get marks() { return marks; },
    // One soft shadow on a level surface at height y, under `at`. size: the
    // thing's half width; long: how much longer than wide; angle: its turn.
    shadow(at, y, size, strength, long = 1, angle = 0) {
      if (shadows >= SHADOWS) return;
      const up = Math.max(0, at.y - y);
      const radius = size * 1.15 + up * 0.42;
      const dark = strength * Math.min(1, (size * size * 1.3) / (radius * radius)) ;
      shadowAt[shadows].set(at.x, y + 0.004, at.z, radius);
      shadowDark[shadows].set(dark, 1 + (long - 1) * (size / radius), Math.cos(angle), Math.sin(angle));
      shadows++;
    },
    // A soft gold light on the ceiling at `at`, instead of a shadow.
    glow(at, radius, level) {
      if (shadows >= SHADOWS || level < 0.004) return;
      shadowAt[shadows].set(at.x, at.y - 0.004, at.z, radius);
      shadowDark[shadows].set(-level, 1, 1, 0);
      shadows++;
    },
    // Call before the frame's shadows are given.
    begin(t) {
      u.time.value = t;
      shadows = 0;
      for (const d of shadowDark) d.x = 0;
    },
    end() { shadowMesh.visible = shadows > 0; },
    // Where the portal is, in the room's space.
    lightFrom(center, normal) { u.from.value.copy(center); u.fromNormal.value.copy(normal); },
    // Starts the ripple at `origin`; its front runs with setWave(metres).
    startWave(origin) { u.origin.value.copy(origin); u.wave.value = 0; u.waveLevel.value = 1; },
    setWave(front, level) { u.wave.value = front; u.waveLevel.value = level; },
    set light(k) { u.light.value = k; },
    get light() { return u.light.value; },
    // Draws the marks together into the place the portal lights; k 0..1.
    gather(target, k) { u.target.value.copy(target); u.gather.value = k; },
    // Nothing to draw: leaves the whole group out.
    rest() {
      const on = u.light.value > 0.003 || u.waveLevel.value > 0.003;
      floorMesh.visible = on && ownFloor;
      for (const m of built) m.visible = on;
      for (const m of covers) m.visible = u.waveLevel.value > 0.003;
      markMesh.visible = marks > 0 && u.gather.value < 1 && u.marks.value > 0;
    },
    clear() {
      version = -1; // the next scan may have its floor and its middle elsewhere
      marks = 0; markMesh.count = 0; u.gather.value = 0; u.marks.value = 1; u.wave.value = -1; u.waveLevel.value = 0; u.light.value = 0;
    },
    dispose() {
      parent.remove(group);
      for (const m of built) m.geometry.dispose();
      coverMaterial.dispose();
      for (const m of [floorMesh, markMesh, shadowMesh]) { m.geometry.dispose(); m.material.dispose(); }
    },
  };
}

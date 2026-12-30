// Over the real room (bare) nothing of the room itself is drawn, no ripple, no
// marks, no light on walls and furniture (Ilia, Dec 29); only the soft shadows
// and the glow the bill comes through. The rest is for the stand-in room.
//
// What the opening draws on the room's own surfaces: the scan's golden
// ripple running out over the floor, the walls and the furniture, small rings
// where the scan touched something, the portal's light, the soft shadows of
// the gull and the bill, and the glow where the bill comes through the
// ceiling. The floor is always there (the headset knows its height); the rest
// comes from scan.js as the headset finds it.
//
// All geometry is in the opening's space (metres, y up, floor at 0).
import * as THREE from 'three';
import { GLOW, HASH, LIGHT, VERTEX, copies, sheet, uniform } from './portal.js';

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

  const uniforms = {
    sheet, sTime: u.time, sOrigin: u.origin, sWave: u.wave, sWaveLevel: u.waveLevel, sLight: u.light, sGather: u.gather, sTarget: u.target, sMarks: u.marks,
    sFrom: u.from, sFromNormal: u.fromNormal, pRadius: p.radius, pHole: p.hole, pTime: p.time, pRight: p.right, pNormal: p.normal,
  };

  // ---------- ripple and light, one material for every surface ----------

  // One side only: light on the back of a sofa would shine through the sofa.
  const material = new THREE.ShaderMaterial({
    ...GLOW, side: THREE.FrontSide, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, uniforms,
    vertexShader: VERTEX + /* glsl */`
      varying vec3 vAt;
      void main() { vAt = position; gl_Position = put(position); }`,
    fragmentShader: LIGHT + HASH + /* glsl */`
      uniform float sTime, sWave, sWaveLevel, sLight, pRadius, pHole; uniform vec3 sOrigin, sFrom, sFromNormal; varying vec3 vAt;
      void main() {
        vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt))), cells = vAt / 0.2, wide = max(fwidth(cells), 0.0001), color = vec3(0.0);
        // This covers most of the picture, so each part is worked out only while
        // there is something of it: first the ripple, then the portal's light.
        if (sWaveLevel > 0.0) {
          // The ripple: a thin bright front with finer ones after it, and glitter.
          float dist = length(vAt - sOrigin), x = sWave - dist, passed = smoothstep(-0.004, 0.004, x);
          float front = exp(x * x * -${1 / (0.021 * 0.021)}) + exp(abs(x) / -0.075) * 0.22;
          float after = pow(cos(x * TAU / 0.13) * 0.5 + 0.5, 26.0) * exp(x / -0.22) * passed;
          float veil = exp(x / -0.3) * passed * 0.09;
          // Measuring lines behind it, 20 cm apart: they show the shape of things.
          vec3 off = abs(fract(cells - 0.5) - 0.5);
          vec3 line = (1.0 - smoothstep(wide * 0.3 + 0.004, wide * 1.5 + 0.006, off)) * (1.0 - smoothstep(0.6, 0.9, abs(n))) * min(vec3(1.0), 0.06 / wide);
          float grid = max(line.x, max(line.y, line.z)) * exp(x / -0.62) * passed;
          vec3 cell = vAt / 0.042, id = floor(cell);
          float seed = hash(uint(int(id.x + id.y * 157.0 + id.z * 113.0) + 40000)), bead = 1.0 - smoothstep(0.12, 0.30, length(fract(cell) - 0.5));
          float glitter = bead * step(0.86, seed) * exp(x / -0.55) * passed * (sin(sTime * 9.0 + seed * 90.0) * 0.4 + 0.6);
          float reach = clamp((1.0 - dist / ${WAVE_RANGE}) * 1.9, 0.0, 1.0) * smoothstep(0.15, 0.5, dist);
          color += (WHITE_HOT * front * 0.95 + GOLD * (after * 0.6 + veil + glitter * 0.9 + grid * 0.42) + PINK * veil * 0.35) * reach * sWaveLevel;
        }
        if (sLight > 0.0) {
          // The portal's light: warm, from the ring's whole width, only to its front.
          vec3 L = sFrom - vAt; float d = max(length(L), 0.05); vec3 l = L / d;
          float facing = abs(dot(n, l)) * 0.8 + 0.2, ahead = smoothstep(-0.05, 0.3, dot(-l, sFromNormal));
          float fall = pRadius * pRadius * (pHole * 0.8 + 0.2) / (d * d + 0.35);
          float flick = sin(sTime * 11.3 + vAt.x * 2.0) * sin(sTime * 7.1 + vAt.z * 3.0) * 0.09 + 0.95;
          color += vec3(1.0, 0.52, 0.17) * clamp(fall * facing * ahead * flick * sLight * 0.34, 0.0, 0.5);
        }
        glowOut(color, 0.35);
      }`,
  });

  // Places only, like the headset's own surfaces below: with normals it would
  // be another shader.
  const plain = (g) => { g.deleteAttribute('normal'); g.deleteAttribute('uv'); return g; };
  const floorMesh = new THREE.Mesh(plain(new THREE.PlaneGeometry(9, 9, 1, 1).rotateX(-Math.PI / 2)), material);
  floorMesh.renderOrder = 6;
  floorMesh.frustumCulled = false;
  group.add(floorMesh);
  // Drawn before the ripple, unseen: what stands in front hides the ripple on
  // what is behind it. Only while there is a ripple.
  const coverMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
  // Nothing has this material until the headset knows its surfaces; this one,
  // never drawn, is there so that the shader is made with the others.
  const spare = new THREE.Mesh(floorMesh.geometry, coverMaterial);
  spare.visible = false;
  group.add(spare);
  let built = [];      // the meshes of the headset's surfaces
  let covers = [];
  let version = -1;

  let ownFloor = true; // the headset's mesh has no floor
  let bare = false;    // the real room is seen: leave it as it is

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
    if (bare || scan.version === version) return;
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
  const markMaterial = new THREE.ShaderMaterial({
    ...GLOW, side: THREE.DoubleSide, depthTest: false, uniforms,
    vertexShader: VERTEX + /* glsl */`
      attribute vec4 markA, markB; uniform float sTime, sGather; uniform vec3 sTarget, pRight, pNormal; varying float vLife; varying vec2 vQ;
      void main() {
        vec3 n = markB.xyz, up = vec3(0.0, 1.0, 0.0), t1 = normalize(cross(n, abs(n.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : up)), t2 = cross(n, t1);
        float age = sTime - markA.w, pop = clamp(age * 5.0, 0.0, 1.0), size = 0.032 * pop * (2.0 - pop) * (1.0 + exp(age * -9.0) * 0.8);
        // Drawn together: all of them swirl in to where the portal lights.
        float g = clamp(sGather * 1.5 - markB.w * 0.5, 0.0, 1.0), e = g * g * (3.0 - g * 2.0), turn = e * 2.6;
        vec3 rel = markA.xyz - sTarget;
        float x = dot(rel, pRight), y = rel.y, z = dot(rel, pNormal);
        vec3 swirled = pRight * (x * cos(turn) - y * sin(turn)) + up * (x * sin(turn) + y * cos(turn)) + pNormal * z, place = sTarget + swirled * (1.0 - e);
        vLife = clamp(age * 8.0, 0.0, 1.0) * max(exp(max(age - 0.7, 0.0) * -0.9), sGather * 0.9) * (1.0 - smoothstep(0.86, 1.0, g));
        vQ = position.xy;
        float s = size * (1.0 - e * 0.6);
        gl_Position = put(place + n * 0.006 + t1 * position.x * s + t2 * position.y * s);
      }`,
    fragmentShader: LIGHT + /* glsl */`
      uniform float sTime, sMarks; varying float vLife; varying vec2 vQ;
      void main() {
        float r = length(vQ), off = (r - 0.74) * 9.5, band = exp(-off * off);
        float dash = smoothstep(0.12, 0.2, abs(fract(atan(vQ.y, vQ.x) / TAU * 3.0 + sTime * 0.5) - 0.5)), middle = 1.0 - smoothstep(0.12, 0.24, r);
        glowOut(mix(GOLD, WHITE_HOT, middle) * (band * dash * 1.1 + middle * 1.3) * vLife * sMarks, 0.6);
      }`,
  });
  const markShape = copies(new THREE.PlaneGeometry(2, 2), 0, { markA, markB });
  const markMesh = new THREE.Mesh(markShape, markMaterial);
  markMesh.frustumCulled = false;
  markMesh.renderOrder = 7;
  group.add(markMesh);

  // Marks a point, unless there is one close by.
  const APART = 0.24; // metres between marks: a few, not a trail of them after a head that turns
  function mark(point, t) {
    if (bare || marks >= MARKS) return false;
    const { p: at, n } = point;
    for (let i = 0; i < marks; i++) {
      const dx = markA.array[i * 4] - at.x, dy = markA.array[i * 4 + 1] - at.y, dz = markA.array[i * 4 + 2] - at.z;
      if (dx * dx + dy * dy + dz * dz < APART * APART) return false;
    }
    markA.array.set([at.x, at.y, at.z, t], marks * 4);
    markB.array.set([n.x, n.y, n.z, Math.random()], marks * 4);
    markA.needsUpdate = markB.needsUpdate = true;
    marks++;
    markShape.instanceCount = marks;
    return true;
  }

  // ---------- shadows ----------

  const shadowAt = Array.from({ length: SHADOWS }, () => new THREE.Vector4(0, -10, 0, 0.1)); // centre, radius
  const shadowDark = Array.from({ length: SHADOWS }, () => new THREE.Vector4());             // strength (under 0: light), long, cos, sin
  const shadowMaterial = new THREE.ShaderMaterial({
    ...GLOW, side: THREE.DoubleSide, uniforms: { sheet, shadowAt: { value: shadowAt }, shadowDark: { value: shadowDark } },
    vertexShader: VERTEX + /* glsl */`
      uniform vec4 shadowAt[${SHADOWS}], shadowDark[${SHADOWS}]; varying vec2 vQ; varying float vDark;
      void main() {
        vec4 a = shadowAt[gl_InstanceID], b = shadowDark[gl_InstanceID];
        float lx = position.x * a.w * b.y, lz = position.y * a.w;
        vQ = position.xy; vDark = b.x;
        gl_Position = put(vec3(a.x + lx * b.z - lz * b.w, a.y, a.z + lx * b.w + lz * b.z));
      }`,
    fragmentShader: LIGHT + /* glsl */`
      varying vec2 vQ; varying float vDark;
      void main() {
        float k = clamp(1.0 - length(vQ), 0.0, 1.0), soft = k * k * (3.0 - k * 2.0), light = soft * max(-vDark, 0.0);
        lightOut(mix(vec3(1.0, 0.45, 0.10), GOLD, soft) * light, soft * max(vDark, 0.0) + light * 0.35);
      }`,
  });
  const shadowMesh = new THREE.Mesh(copies(new THREE.PlaneGeometry(2, 2), SHADOWS), shadowMaterial);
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
    set bare(k) { bare = k; },
    // Starts the ripple at `origin`; its front runs with setWave(metres).
    startWave(origin) { u.origin.value.copy(origin); u.wave.value = 0; u.waveLevel.value = 1; },
    setWave(front, level) { u.wave.value = front; u.waveLevel.value = level; },
    set light(k) { u.light.value = k; },
    get light() { return u.light.value; },
    // Draws the marks together into the place the portal lights; k 0..1.
    gather(target, k) { u.target.value.copy(target); u.gather.value = k; },
    // Nothing to draw: leaves the whole group out.
    rest() {
      const on = !bare && (u.light.value > 0.003 || u.waveLevel.value > 0.003);
      floorMesh.visible = on && ownFloor;
      for (const m of built) m.visible = on;
      for (const m of covers) m.visible = on && u.waveLevel.value > 0.003;
      markMesh.visible = marks > 0 && u.gather.value < 1 && u.marks.value > 0;
    },
    clear() {
      version = -1; // the next scan may have its floor and its middle elsewhere
      marks = 0; markShape.instanceCount = 0; u.gather.value = 0; u.marks.value = 1; u.wave.value = -1; u.waveLevel.value = 0; u.light.value = 0;
    },
    dispose() {
      parent.remove(group);
      for (const m of built) m.geometry.dispose();
      coverMaterial.dispose();
      for (const m of [floorMesh, markMesh, shadowMesh]) { m.geometry.dispose(); m.material.dispose(); }
    },
  };
}

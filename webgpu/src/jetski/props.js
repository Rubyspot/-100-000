// What people put in the lagoon: ramps, pool floats, the start sign, a beach
// bar, parasols and buoys. Many of one kind are one instanced draw that holds
// only the ones near enough and in view.
import { Fn, attribute, cameraPosition, dot, float, max, mix, normalize, normalWorld, positionGeometry, positionWorld, pow, reflect, select, sin, smoothstep, texture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ASSETS, THREE, loadTexture } from './env.js';

const KIND = { wood: 0, thatch: 1, plain: 2 }, clamp1 = (v) => Math.max(-0.75, Math.min(0.75, v));
const COLORS = [0xffcf2e, 0xff3f9c].map((h) => new THREE.Color(h));

// Instances of one thing, refilled every frame.
class Batch {
  constructor(geo, mat, cap, far) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap); this.mesh.frustumCulled = false; this.cap = cap; this.far = far; this.n = 0;
    this.lt = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage); this.tn = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('lt', this.lt); geo.setAttribute('tn', this.tn); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.count = 0;
  }
  push(m, l, c, w = 0) { if (this.n >= this.cap) return; const o = this.n * 4; this.mesh.setMatrixAt(this.n++, m); this.lt.array.set([l.x, l.y, l.z, 0], o); if (c) { this.tn.array[o] = c.r; this.tn.array[o + 1] = c.g; this.tn.array[o + 2] = c.b; } this.tn.array[o + 3] = w; }
  end() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; if (this.n) this.mesh.instanceMatrix.needsUpdate = this.lt.needsUpdate = this.tn.needsUpdate = true; this.n = 0; }
}

function banner(font) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 384; const g = c.getContext('2d'); g.fillStyle = '#ff4fa3'; g.fillRect(0, 0, 2048, 384); g.fillStyle = '#ffd23f'; g.fillRect(0, 0, 2048, 26); g.fillRect(0, 358, 2048, 26);
  g.font = `700 230px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 34; g.strokeStyle = '#2a1030'; const text = 'CRISPY J  ·  $100,000'; g.strokeText(text, 1024, 204, 1960); g.fillStyle = '#ffd23f'; g.fillText(text, 1024, 204, 1960);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false; t.needsUpdate = true; return t;
}

export async function createProps({ env, course, data, land, font }) {
  const [glb, planks, thatch] = await Promise.all([new GLTFLoader().loadAsync(ASSETS + 'props.glb'), loadTexture('planks.webp'), loadTexture('thatch.webp')]);
  const lt = varying(attribute('lt', 'vec4'), 'vPropL'), tn = varying(attribute('tn', 'vec4'), 'vPropT');
  const mat = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
  mat.colorNode = Fn(() => {
    const c = attribute('color', 'vec4'), k = varying(attribute('kind', 'float'), 'vPropK'), V = normalize(cameraPosition.sub(positionWorld)), N0 = normalize(normalWorld), N = select(dot(N0, V).lessThan(0), N0.negate(), N0).toVar();
    const w = texture(planks, uv()).rgb, h = texture(thatch, uv()).rgb, buoy = select(k.greaterThan(2.5), 1, 0);
    const base = select(k.lessThan(0.5), w.mul(c.rgb).mul(1.5), select(k.lessThan(1.5), h.mul(c.rgb).mul(2.2), c.rgb)), paint = mix(vec3(c.g).mul(0.9).add(0.03), tn.rgb, c.r);
    const alb = mix(base, paint, buoy).toVar(), wet = smoothstep(0.5, 0.05, positionWorld.y); alb.mulAssign(wet.mul(-0.45).add(1));
    const ao = c.a.mul(0.9).add(0.1), L = env.lit(N, ao.mul(lt.x), lt.y.mul(smoothstep(0.12, 0.6, c.a)), lt.z), F = pow(max(dot(N, V), 0).oneMinus(), 5).mul(max(wet, buoy).mul(0.5).add(0.05));
    return vec4(env.finish(mix(alb.mul(L), env.skyAt(reflect(V.negate(), N), float(3)).mul(lt.x), F)), 1);
  })();
  const parts = {}; glb.scene.updateMatrixWorld(true);
  for (const o of glb.scene.children) {
    const geos = []; o.traverse((m) => { if (!m.isMesh) return; const g = m.geometry.clone(), n = g.attributes.position.count, kind = o.name === 'buoy' ? 3 : KIND[m.material.name] ?? 2; for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(a)) g.deleteAttribute(a); const src = m.geometry.attributes.color_1 || g.attributes.color, col = new Float32Array(n * 4); for (let i = 0; i < n; i++) { col[i * 4] = src.getX(i); col[i * 4 + 1] = src.getY(i); col[i * 4 + 2] = src.getZ(i); col[i * 4 + 3] = src.getW(i); } g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1)); geos.push(g); });
    if (geos.length) parts[o.name] = mergeGeometries(geos);
  }
  { // The first race's buoy: a round float in its colour, with a white band and a loop on top.
    const ball = new THREE.SphereGeometry(0.55, 20, 12), loop = new THREE.TorusGeometry(0.10, 0.028, 5, 10).translate(0, 0.60, 0); ball.translate(0, 0.12, 0);
    parts.buoy = mergeGeometries([ball, loop].map((g, k) => { const p = g.attributes.position, c = new Float32Array(p.count * 4); for (let i = 0; i < p.count; i++) { const band = k || Math.abs(p.getY(i) - 0.2) < 0.045; c.set([band ? 0 : 1, 0.92, 0.92, 1], i * 4); } g.setAttribute('color', new THREE.BufferAttribute(c, 4)); g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(p.count).fill(3), 1)); return g; }));
  }
  const group = new THREE.Group(), batches = {};
  for (const [name, cap, far] of [['bar', 1, 420], ['parasol', 12, 420], ['buoy', 24, 280]]) { batches[name] = new Batch(parts[name], mat, cap, far); group.add(batches[name].mesh); }

  // The sign under the start arch: the same words on both sides.
  const g0 = course.gates[0], sign = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.8, 24, 4), new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide })), art = banner(font);
  sign.position.set(g0.x, 7.2, g0.z); sign.rotation.y = Math.atan2(-course.tx[g0.idx], -course.tz[g0.idx]);
  sign.material.positionNode = Fn(() => { const p = positionGeometry; return p.add(vec3(0, 0, sin(env.u.time.mul(2.1).add(p.x.mul(0.9))).mul(0.10).mul(float(0.9).sub(p.y)))); })();
  sign.material.colorNode = Fn(() => { const front = select(dot(cameraPosition.sub(positionWorld), normalWorld).greaterThan(0), 1, 0), u = uv(); return vec4(env.finish(texture(art, vec2(mix(u.x.oneMinus(), u.x, front), u.y.oneMinus())).rgb.mul(1.25)), 1); })();
  group.add(sign);

  // Ramps and pool floats: the first race's own shapes (tools/world_bake.cjs).
  const ramps = course.ramps.map((r) => { const m = new THREE.Mesh(land.shapes.ramp.near, land.paint); m.position.copy(r.start); m.rotation.y = r.yaw; group.add(m); return { r, m }; });
  const floats = course.things.filter((o) => o.kind === 'float').map((o) => { const shape = land.shapes['float' + o.shape], m = new THREE.Mesh(shape.near, land.paint); m.position.set(o.x, 0, o.z); m.rotation.y = o.yaw; group.add(m); return { o, m, shape }; });

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), I = new THREE.Matrix4(), L = { x: 1, y: 1, z: 0 }, fix = [...data.things, ['bar', data.hut[0], 1.5, data.hut[1]]].map(([kind, x, y, z], i) => ({ kind, x, y, z, l: { x: 0.95, y: 0.9, z: 0 }, m: new THREE.Matrix4().makeRotationY(i * 1.9).setPosition(x, y - 0.1, z) }));
  return {
    group, batches, parts,
    // eye: the head; dir: where it looks (level).
    update(t, dt, eye, dir, water) {
      const seen = (x, z, far, r) => { const dx = x - eye.x, dz = z - eye.z, d = Math.hypot(dx, dz); return d < far && (d < r + 14 || dx * dir.x + dz * dir.z > -0.15 * d); };
      for (const p of fix) { const b = batches[p.kind]; if (seen(p.x, p.z, b.far, 6)) b.push(p.m, p.l); }
      // Ramps, floats and buoys ride the swell; a knocked one leans away and dips.
      for (const { r, m } of ramps) { m.geometry = Math.hypot(r.x - eye.x, r.z - eye.z) > 45 ? land.shapes.ramp.far : land.shapes.ramp.near; m.position.y = r.base = water.heightAt(r.x, r.z, t) - 0.12; }
      for (const { o, m, shape } of floats) { const x = o.x + o.ox, z = o.z + o.oz; m.geometry = Math.hypot(x - eye.x, z - eye.z) > 30 ? shape.far : shape.near; o.spin += (o.spin0 - o.spin) * Math.min(1, dt * 0.4); o.yaw += o.spin * dt; m.position.set(x, water.heightAt(x, z, t) - 0.05 - o.dip * 0.5, z); m.rotation.set(0, o.yaw, Math.sin(t * 0.9 + o.ph) * 0.05); }
      for (const o of course.things) if (o.kind === 'buoy' && seen(o.x, o.z, batches.buoy.far, 2)) {
        const x = o.x + o.ox, z = o.z + o.oz, y = water.heightAt(x, z, t), e = 0.6, sx = (water.heightAt(x + e, z, t) - y) / e, sz = (water.heightAt(x, z + e, t) - y) / e; water.light(x, z, L);
        E.set(clamp1(sz + o.vz * 0.14) + Math.sin(t * 1.4 + o.x) * 0.05, 0, clamp1(-sx - o.vx * 0.14) + Math.cos(t * 1.2 + o.z) * 0.05); batches.buoy.push(M.compose(P.set(x, y - 0.12 - o.dip, z), Q.setFromEuler(E), one), L, COLORS[o.color]);
      }
      for (const b of Object.values(batches)) b.end();
    },
  };
}

// The jetskis (tools/ski.py: hull and handlebar, two draws) and Jane, who
// rides hers as a splat. The paint is a clear coat over colour: it mirrors
// the sky above and the water below, so it belongs to the place it is in.
import {
  Fn, abs, attribute, cameraPosition, clamp, dot, float, max, mix, modelWorldMatrix, normalize, normalLocal, positionLocal, positionWorld, pow, reflect, select, smoothstep, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { ASSETS, THREE } from './env.js';

// Where the rider's eyes are from the grips: this far above and behind them.
export const SEAT = { below: 0.36, ahead: 0.42, riser: 0.12 };
export const PAINTS = {
  player: { paint: 0xffc21f, trim: 0x0c0d10, seat: 0x17161a, ink: '#101114' },      // yellow and black
  jane: { paint: 0xff3f9c, trim: 0xf6f3ef, seat: 0x2b2430, ink: '#ffffff' },        // pink, white trim
};
const OTHER = [0x1b1d21, 0x0d0d0e, 0xb9bec6];                                       // dark, rubber, metal
//               paint trim seat dark rubber metal
const COAT = [1.0, 0.9, 0.16, 0.34, 0.10, 1.0];

let data = null;
export const loadSki = () => (data ||= Promise.all([fetch(ASSETS + 'ski.json').then((r) => r.json()), fetch(ASSETS + 'ski.bin').then((r) => r.arrayBuffer())]).then(([meta, bin]) => {
  let o = 0; const take = (n) => { const b = bin.slice(o, o + n); o += n; return b; };
  return { pivot: meta.pivot, geos: meta.parts.map(({ v, i }) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(take(v * 12)), 3));
    const n = new Int8Array(take(v * 4)), nn = new Float32Array(v * 3), part = new Float32Array(v), s = new Uint8Array(take(v * 4)), ps = new Float32Array(v * 2);
    for (let k = 0; k < v; k++) { nn[k * 3] = n[k * 4] / 127; nn[k * 3 + 1] = n[k * 4 + 1] / 127; nn[k * 3 + 2] = n[k * 4 + 2] / 127; ps[k * 2] = n[k * 4 + 3]; ps[k * 2 + 1] = s[k * 4] / 255; }
    g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('part', new THREE.BufferAttribute(ps, 2)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(take(i * 4)), 1)); return g;
  }).map((g, k) => { const far = new THREE.BufferGeometry(); for (const a in g.attributes) far.setAttribute(a, g.attributes[a]); far.setIndex(new THREE.BufferAttribute(new Uint32Array(take(meta.parts[k].far * 4)), 1)); return { near: g, far }; }) };
}));

// The name down the side.
function decal(ink, font) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = ink; g.font = `700 104px ${font}`; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText('CRISPY J', 610, 70);
  g.beginPath(); g.moveTo(0, 100); g.lineTo(270, 40); g.lineTo(330, 40); g.lineTo(90, 118); g.fill(); g.beginPath(); g.moveTo(120, 118); g.lineTo(355, 40); g.lineTo(375, 40); g.lineTo(170, 118); g.fill();
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; return t;
}

export async function createSki({ env, paint, font, riser = SEAT.riser }) {
  const { geos, pivot } = await loadSki(), light = uniform(new THREE.Vector4(1, 1, 0, 0)), P = PAINTS[paint], col = (h) => uniform(new THREE.Color(h));
  const cols = [col(P.paint), col(P.trim), col(P.seat), ...OTHER.map(col)], art = decal(P.ink, font), ink = col(P.ink);
  const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
  const part = varying(attribute('part', 'vec2'), 'vPart'), lp = varying(positionLocal, 'vLp'), ln = varying(normalLocal, 'vLn');
  mat.colorNode = Fn(() => {
    const k = part.x, N = normalize(varying(modelWorldMatrix.mul(vec4(normalLocal, 0)).xyz, 'vWn')).toVar(), toEye = cameraPosition.sub(positionWorld), V = normalize(toEye);
    const pick = (list) => { let n = list[5]; for (let i = 4; i >= 0; i--) n = select(k.lessThan(i + 0.5), list[i], n); return n; };
    const alb = vec3(pick(cols)).toVar(), coat = pick(COAT.map((c) => float(c))).toVar();
    // Name on the flanks, not on the bar.
    const side = select(lp.x.greaterThan(0), float(1), float(-1)), uvD = vec2(lp.z.add(0.95).div(2.2).mul(side).mul(-1).add(select(side.greaterThan(0), float(1), float(0))), lp.y.sub(0.175).div(0.27));
    const on = smoothstep(0.55, 0.75, abs(ln.x)).mul(select(k.lessThan(0.5), 1, 0)).mul(smoothstep(0, 0.01, uvD.y)).mul(smoothstep(1, 0.99, uvD.y)).mul(smoothstep(0, 0.01, uvD.x)).mul(smoothstep(1, 0.99, uvD.x));
    alb.assign(mix(alb, ink, texture(art, uvD).a.mul(on)));
    const ao = part.y.mul(0.85).add(0.15), wet = smoothstep(0.34, 0.12, lp.y);
    alb.mulAssign(wet.mul(-0.25).add(1)); coat.assign(max(coat, wet));
    const nv = max(dot(N, V), 0.03), F = float(0.045).add(float(0.955).mul(pow(nv.oneMinus(), 5))).mul(coat).toVar(), metal = select(k.greaterThan(4.5), 1, 0);
    F.assign(mix(F, float(0.75), metal));
    const R = reflect(V.negate(), N), up = env.skyAt(normalize(vec3(R.x, max(R.y, 0.03), R.z)), mix(float(5.5), float(1.2), coat)).mul(light.x.mul(0.85).add(0.1));
    const sea = env.u.scatter.mul(1.6).mul(light.x).add(env.u.side.mul(0.05)), mirror = mix(sea, up, smoothstep(-0.12, 0.10, R.y)).mul(ao);
    const H = normalize(V.add(env.u.sunDir)), nh = max(dot(N, H), 0), sun = pow(nh, mix(float(24), float(420), coat)).mul(mix(float(0.05), float(5), coat)).mul(ao);
    const L = env.lit(N, ao.mul(light.x), light.y.mul(smoothstep(0.1, 0.5, ao)), light.z);
    const c = alb.mul(L).mul(F.oneMinus()).add(mirror.mul(F)).add(env.u.sun.mul(light.y).mul(sun).mul(0.35));
    return vec4(env.finish(c), 1);
  })();
  const root = new THREE.Group(), body = new THREE.Group(), bar = new THREE.Group(); root.add(body);
  const hull = new THREE.Mesh(geos[0].near, mat), stick = new THREE.Mesh(geos[1].near, mat); hull.position.z = -(pivot[2] + SEAT.ahead);
  stick.position.set(0, -pivot[1], -pivot[2]); bar.position.set(0, pivot[1] + riser, -SEAT.ahead); bar.add(stick); body.add(hull, bar);
  const grips = [-0.300, 0.300].map((x) => { const g = new THREE.Object3D(); g.position.set(x, -0.021, 0.071); bar.add(g); return g; });
  const sample = { x: 1, y: 1, z: 0 }, splash = { y: 0, vy: 0, p: 0, vp: 0 };
  return { root, body, bar, grips, mat, light, eye: new THREE.Vector3(0, bar.position.y + SEAT.below, 0),
    // Hitting the water after a jump: the hull plunges, then rears up out of its own splash. (For the eye only: the ride is craft.js.)
    lod(d) { const k = d > 11 ? 'far' : 'near'; hull.geometry = geos[0][k]; stick.geometry = geos[1][k]; },
    plunge(v) { splash.vy = -Math.min(4, v * 0.8); splash.vp = Math.min(2.6, v * 0.55); },
    // steady: how much of the hull's lean shows (less for the one you sit on).
    place(c, water, dt, steady = 1) {
      for (let h = Math.min(dt, 0.05), k = 0; k < 4; k++) { const e = h / 4; splash.vy += (-26 * splash.y - 5 * splash.vy) * e; splash.y += splash.vy * e; splash.vp += (-17 * splash.p - 4 * splash.vp) * e; splash.p += splash.vp * e; }
      root.position.set(c.x, c.y + splash.y, c.z); root.rotation.y = c.yaw; body.rotation.set(c.pitch + splash.p, 0, c.lean * steady, 'YXZ'); bar.rotation.y = c.steer * 0.42;
      water.light(c.x, c.z, sample); const k = Math.min(1, dt * 7), l = light.value; l.x += (sample.x - l.x) * k; l.y += (sample.y - l.y) * k; l.z += (sample.z - l.z) * k;
    } };
}

// Jane's jetski scan (Ilia, Nov 18): she stands in the footwells, leaning on
// the bar with both hands. Scan units, y down, facing -z: the middle of her
// hands. The rigged Jane takes this place when she is ready.
const SCAN = { file: 'jane-jetski-40k.spz', unit: 1.75 / 1.80, hands: [-0.068, -1.1505, -0.478] };
export async function createJane({ renderer, ski }) {
  const { GpuArrays, SplatCollection, SplatGenerator, SplatRenderer, loadSplats } = await import('@sparkjsdev/radix');
  const arrays = GpuArrays.fromData(renderer, await loadSplats(ASSETS + SCAN.file)), anchor = new THREE.Object3D(), k = SCAN.unit, [hx, hy, hz] = SCAN.hands;
  anchor.rotation.z = Math.PI; anchor.scale.setScalar(k); anchor.position.set(hx * k, ski.bar.position.y + hy * k, ski.bar.position.z - hz * k); ski.body.add(anchor);
  // Her own colours, as in the room and the first race.
  const generator = SplatGenerator.forArrays(arrays, { sh: 0 });
  const on = new SplatCollection([{ count: arrays.count, generator, data: { splats: arrays }, matrixWorld: () => anchor.matrixWorld }]);
  const splats = new SplatRenderer({ renderer, collection: on, params: { maxStdDev: 2.4 }, objectParams: { blurAmount: 0.1, clipXY: 1.2, minPixelRadius: 0.5, maxPixelRadius: 256 } });
  splats.frustumCulled = false; splats.renderOrder = 8; let shown = true;
  return { splats, anchor, show(v) { if (v === shown) return; shown = v; splats.collection = v ? on : SplatCollection.EMPTY; } };
}

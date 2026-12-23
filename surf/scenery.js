// The island behind the reef: a crescent of pale sand, jungle hills with
// palms along the beach, and limestone stacks out at sea on both sides, lit by
// the same low sun as the water and fading into the same haze.
import * as THREE from 'three';
import { SKY_SAMPLE_GLSL } from '../jetski/sky.js';

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, z) => { let s = 0, a = 0.5; for (let i = 0; i < 5; i++) { s += a * noise(x, z); x = x * 2.03 + 7.1; z = z * 2.03 - 3.3; a *= 0.5; } return s; };

// Where the beach is: a gentle crescent, closest to the reef in the middle.
export const shoreZ = (x) => 195 + 0.00042 * x * x;

function landMaterial(sky) {
  return new THREE.ShaderMaterial({
    uniforms: { ...sky.uniforms, camPos: { value: new THREE.Vector3() } },
    vertexColors: true,
    vertexShader: /* glsl */`
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor;
      void main() {
        vColor = color; vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: SKY_SAMPLE_GLSL + /* glsl */`
      uniform vec3 camPos; uniform vec3 sunLight; uniform vec3 skyLight; uniform vec3 bounceLight;
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor;
      void main() {
        vec3 N = normalize(vNormal);
        float ndl = dot(N, sunDir);
        vec3 light = sunLight * max(ndl, 0.0) * 0.9 + skyLight * (0.55 + 0.45 * N.y) + bounceLight * (0.5 - 0.5 * N.y);
        vec3 col = vColor * light;
        vec3 toCam = camPos - vWorld; float d = length(toCam);
        col = applyHaze(col, d, -toCam / d);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function makeIsland(mat) {
  const NX = 220, NZ = 70, X0 = -1100, X1 = 1100;
  const pos = [], col = [], idx = [];
  const sand = new THREE.Color(0xf0dcb0), wet = new THREE.Color(0xb9a27a), jungle = new THREE.Color(0x2f6a3a), jungle2 = new THREE.Color(0x4f8a3c), rock = new THREE.Color(0x8d8478);
  const c = new THREE.Color();
  for (let j = 0; j <= NZ; j++) {
    for (let i = 0; i <= NX; i++) {
      const x = X0 + (X1 - X0) * (i / NX);
      const s = shoreZ(x);
      // Rows: dense on the beach, sparse up the hills.
      const v = j / NZ, back = Math.pow(v, 1.7) * 520;
      const z = s - 14 + back;
      const fromShore = z - s;
      let y = -1.2 + fromShore * 0.055;                       // the beach slope
      const hills = Math.max(0, fromShore - 28);
      const ridge = (55 + 45 * fbm(x * 0.004 + 3, 1.7)) * (1 - Math.exp(-hills / 90));
      y += ridge * (0.65 + 0.5 * fbm(x * 0.012, z * 0.012)) + hills * 0.02;
      y += Math.max(0, 1 - Math.abs(x) / 1100) * 0;
      pos.push(x, y, z);
      const h = y, steep = fbm(x * 0.03, z * 0.03);
      if (h < 0.15) c.copy(wet).lerp(sand, Math.max(0, (h + 1.2) / 1.35));
      else if (h < 2.4) c.copy(sand);
      else c.copy(jungle).lerp(jungle2, fbm(x * 0.05, z * 0.05)).lerp(rock, Math.max(0, steep - 0.62) * 2.2 * Math.min(1, h / 30));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const a = j * (NX + 1) + i, b = a + 1, d = a + NX + 1, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

function makeStack(mat, x, z, r, h) {
  const geo = new THREE.CylinderGeometry(r * 0.75, r, h, 28, 14, false);
  const p = geo.attributes.position, col = [];
  const top = new THREE.Color(0x3c6b38), stone = new THREE.Color(0x9a8f80), dark = new THREE.Color(0x5c544c), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const a = Math.atan2(vz, vx), k = 1 + 0.22 * (fbm(a * 2 + x, vy * 0.08) - 0.5) + 0.1 * Math.sin(vy * 0.6 + a * 3);
    const bulge = 1 + 0.12 * Math.sin((vy / h + 0.5) * Math.PI);
    p.setXYZ(i, vx * k * bulge, vy, vz * k * bulge);
    const u = (vy / h) + 0.5;
    c.copy(dark).lerp(stone, Math.min(1, u * 1.6)).lerp(top, THREE.MathUtils.smoothstep(u, 0.86, 0.95));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, h / 2 - 3, z);
  return m;
}

function frondTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 512;
  const g = c.getContext('2d');
  // Leaflets fanning off a midrib, filled so the frond reads from afar.
  for (let y = 6; y < 500; y += 7) {
    const len = 60 * Math.pow(Math.sin((y / 512) * Math.PI), 0.7) + 4;
    g.fillStyle = (y / 7) % 2 < 1 ? '#3f7a2a' : '#4c8c30';
    for (const sd of [-1, 1]) {
      g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(64 + sd * len * 0.7, y + 4, 64 + sd * len, y + 34);
      g.quadraticCurveTo(64 + sd * len * 0.5, y + 16, 64, y + 9); g.fill();
    }
  }
  g.strokeStyle = '#5a6a2a'; g.lineWidth = 5; g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 512); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function makePalms(count) {
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 1, 7, 6, true);
  trunkGeo.translate(0, 0.5, 0);
  const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x7a6248 }), count);
  // A frond: a bent strip.
  const fg = new THREE.PlaneGeometry(1.9, 5.2, 1, 8);
  fg.translate(0, 2.6, 0); fg.rotateX(-Math.PI / 2);
  const fp = fg.attributes.position;
  for (let i = 0; i < fp.count; i++) { const z = -fp.getZ(i); fp.setY(i, -0.07 * z * z + 0.35 * z); }
  fg.computeVertexNormals();
  const FR = 10;
  const fronds = new THREE.InstancedMesh(fg, new THREE.MeshLambertMaterial({ map: frondTexture(), alphaTest: 0.5, side: THREE.DoubleSide }), count * FR);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < count; i++) {
    const x = -420 + 840 * (i / count) + (rnd() - 0.5) * 9;
    const z = shoreZ(x) + 7 + rnd() * 18;
    const y = -1.2 + (z - shoreZ(x)) * 0.055;
    const h = 9 + rnd() * 8, lean = (rnd() - 0.3) * 0.35;
    e.set(lean * 0.6, 0, lean); q.setFromEuler(e);
    trunk.setMatrixAt(i, m.compose(p.set(x, y, z), q, s.set(1.4, h, 1.4)));
    const top = new THREE.Vector3(0, h, 0).applyQuaternion(q).add(p);
    for (let f = 0; f < FR; f++) {
      e.set((rnd() - 0.5) * 0.4 - 0.15, (f / FR) * Math.PI * 2 + rnd(), 0, 'YXZ'); q.setFromEuler(e);
      fronds.setMatrixAt(n++, m.compose(top, q, s.setScalar(1.1 + rnd() * 0.5)));
    }
  }
  return [trunk, fronds];
}

export function createScenery({ sky }) {
  const group = new THREE.Group();
  const mat = landMaterial(sky);
  group.add(makeIsland(mat));
  for (const [x, z, r, h] of [[-330, -60, 34, 95], [-410, 40, 22, 60], [-260, -230, 18, 70], [380, -120, 40, 110], [470, 10, 24, 72], [300, -330, 16, 52], [640, -260, 30, 90]]) {
    group.add(makeStack(mat, x, z, r, h));
  }
  group.add(...makePalms(110));
  return {
    group,
    update(camPos) { mat.uniforms.camPos.value.copy(camPos); },
  };
}

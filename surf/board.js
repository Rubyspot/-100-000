// Surfboards: a shortboard outline with nose and tail rocker, a rounded rail,
// three fins, a painted deck (Crispy J pink and yellow, or Jane's turquoise)
// and a gloss that picks up the sunset. Nose toward -Z, the deck's top at
// y = 0 at its middle, length in metres.
import * as THREE from 'three';

function deckTexture({ base, stripe, accent, logo = true }) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 1024);
  // A stringer down the middle and two stripes across.
  g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(126, 0, 4, 1024);
  g.fillStyle = stripe; g.fillRect(0, 300, 256, 40); g.fillRect(0, 352, 256, 14);
  g.fillStyle = accent; g.fillRect(0, 700, 256, 22);
  if (logo) {
    g.save(); g.translate(128, 520); g.rotate(-Math.PI / 2);
    g.font = '700 64px Fredoka, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = '#2a1030'; g.strokeText('CRISPY J', 0, 0);
    g.fillStyle = stripe; g.fillText('CRISPY J', 0, 0);
    g.restore();
  }
  // A tail pad with grooves.
  g.fillStyle = 'rgba(30,14,36,.85)'; g.fillRect(40, 860, 176, 140);
  g.fillStyle = 'rgba(255,255,255,.12)';
  for (let y = 870; y < 1000; y += 14) g.fillRect(48, y, 160, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function makeBoard({ length = 1.95, width = 0.52, thick = 0.065, base = '#ff4fa3', stripe = '#ffd23f', accent = '#fff6e0', env = null, logo = true } = {}) {
  const L = 48, R = 14;   // stations along the board, points round the rail
  // Half-width along the board: a pointed nose, widest just ahead of the
  // middle, a squash tail.
  const halfW = (t) => {
    const nose = Math.pow(Math.sin(Math.min(1, t / 0.62) * Math.PI / 2), 0.75);
    const tail = 1 - 0.32 * THREE.MathUtils.smoothstep(t, 0.7, 1.0);
    return Math.max(0.006, (width / 2) * nose * tail * (t > 0.985 ? 0.86 : 1));
  };
  const rocker = (t) => 0.13 * Math.pow(Math.max(0, 0.42 - t) / 0.42, 2.2) + 0.05 * Math.pow(Math.max(0, t - 0.62) / 0.38, 2);
  const thickAt = (t) => thick * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, Math.max(0.02, t * 0.92 + 0.04))));
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= L; i++) {
    const t = i / L, z = -length / 2 + t * length, w = halfW(t), h = thickAt(t), y0 = rocker(t);
    for (let j = 0; j <= R; j++) {
      // Round the rail: an ellipse-ish section, flatter on the deck and bottom.
      const a = (j / R) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const x = Math.sign(c) * Math.pow(Math.abs(c), 0.45) * w;
      const y = Math.sign(s) * Math.pow(Math.abs(s), 0.6) * h * 0.5;
      pos.push(x, y0 + y - h * 0.5, z);
      uv.push(0.5 + x / width, 1 - t);
    }
  }
  for (let i = 0; i < L; i++) for (let j = 0; j < R; j++) {
    const a = i * (R + 1) + j, b = a + 1, c = a + R + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const map = deckTexture({ base, stripe, accent, logo });
  const mat = new THREE.MeshPhysicalMaterial({
    map, roughness: 0.28, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12, envMap: env, envMapIntensity: 1.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  const root = new THREE.Group();
  root.add(mesh);
  // Fins: a thruster set under the tail.
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0); finShape.lineTo(0.11, 0); finShape.quadraticCurveTo(0.06, 0.05, 0.1, 0.12); finShape.quadraticCurveTo(0.02, 0.07, 0, 0);
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.008, bevelEnabled: false });
  finGeo.rotateY(Math.PI / 2); finGeo.rotateX(Math.PI);
  const finMat = new THREE.MeshStandardMaterial({ color: 0x2a1030, roughness: 0.4, envMap: env });
  for (const [x, z, toe] of [[0, length / 2 - 0.1, 0], [-0.17, length / 2 - 0.33, 0.06], [0.17, length / 2 - 0.33, -0.06]]) {
    const f = new THREE.Mesh(finGeo, finMat);
    const t = (z + length / 2) / length;
    f.position.set(x, rocker(t) - thickAt(t) * 0.5, z - 0.05);
    f.rotation.y = toe;
    root.add(f);
  }
  return { root, mesh, length, width, deckAt: (z) => { const t = (z + length / 2) / length; return rocker(t) + thickAt(t) * 0.5 - thick * 0.5; } };
}

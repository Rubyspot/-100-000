// The Crispy J surfboard: a shortboard with a real outline (pointed nose,
// widest just ahead of centre, a squash tail), nose and tail rocker, a domed
// deck, soft rails, a channel-free bottom and a thruster fin set. The deck
// art is drawn here: a pink to yellow fade with a wavy plum stripe, the
// CRISPY J logo, stars, a smiling sun and a grippy tail pad; the bottom has a
// big seahorse wave and the logo again. Gloss clearcoat over it all.
// Nose toward -Z, deck top at y = 0 amidships, metres.
import * as THREE from 'three/webgpu';

const PLUM = '#2a1030', PINK = '#ff4fa3', YELLOW = '#ffd23f', CREAM = '#fff6e0', SKY = '#4fd6ff', MINT = '#7ef0c8';

function star(g, x, y, r, fill) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fillStyle = fill; g.fill(); g.lineWidth = r * 0.18; g.strokeStyle = PLUM; g.stroke();
}

// Deck (u across, v nose 0 .. tail 1) and bottom art in one 1024x2048 canvas:
// left half deck, right half bottom.
function artTexture({ deck = [PINK, YELLOW], logo = 'CRISPY J' } = {}) {
  const W = 1024, Hh = 2048, c = document.createElement('canvas');
  c.width = W; c.height = Hh;
  const g = c.getContext('2d');
  const draw = () => {
    const half = W / 2;
    // ---- deck ----
    const grad = g.createLinearGradient(0, 0, 0, Hh);
    grad.addColorStop(0, deck[0]); grad.addColorStop(0.55, deck[0]); grad.addColorStop(1, deck[1]);
    g.fillStyle = grad; g.fillRect(0, 0, half, Hh);
    // Wavy stripe down the board.
    g.beginPath();
    for (let y = 0; y <= Hh; y += 16) g.lineTo(half / 2 + Math.sin(y / 120) * 70, y);
    for (let y = Hh; y >= 0; y -= 16) g.lineTo(half / 2 + Math.sin(y / 120) * 70 + 46, y);
    g.closePath(); g.fillStyle = PLUM; g.fill();
    g.beginPath();
    for (let y = 0; y <= Hh; y += 16) g.lineTo(half / 2 + Math.sin(y / 120) * 70 + 10, y);
    for (let y = Hh; y >= 0; y -= 16) g.lineTo(half / 2 + Math.sin(y / 120) * 70 + 36, y);
    g.closePath(); g.fillStyle = SKY; g.fill();
    // A smiling sun near the nose.
    const sx = half / 2, sy = 420;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; g.beginPath(); g.moveTo(sx + Math.cos(a) * 92, sy + Math.sin(a) * 92); g.lineTo(sx + Math.cos(a + 0.13) * 130, sy + Math.sin(a + 0.13) * 130); g.lineTo(sx + Math.cos(a - 0.13) * 130, sy + Math.sin(a - 0.13) * 130); g.fillStyle = YELLOW; g.fill(); g.lineWidth = 6; g.strokeStyle = PLUM; g.stroke(); }
    g.beginPath(); g.arc(sx, sy, 88, 0, Math.PI * 2); g.fillStyle = YELLOW; g.fill(); g.lineWidth = 10; g.strokeStyle = PLUM; g.stroke();
    g.fillStyle = PLUM; g.beginPath(); g.arc(sx - 30, sy - 18, 11, 0, Math.PI * 2); g.arc(sx + 30, sy - 18, 11, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(sx, sy + 8, 40, 0.15 * Math.PI, 0.85 * Math.PI); g.lineWidth = 10; g.stroke();
    g.fillStyle = 'rgba(255,79,163,.6)'; g.beginPath(); g.arc(sx - 52, sy + 18, 14, 0, Math.PI * 2); g.arc(sx + 52, sy + 18, 14, 0, Math.PI * 2); g.fill();
    // The logo, along the board.
    g.save(); g.translate(half / 2, 1050); g.rotate(-Math.PI / 2);
    g.font = '700 150px Fredoka, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = 34; g.strokeStyle = PLUM; g.strokeText(logo, 0, 0);
    g.lineWidth = 14; g.strokeStyle = YELLOW; g.strokeText(logo, 0, 0);
    g.fillStyle = CREAM; g.fillText(logo, 0, 0);
    g.restore();
    for (const [x, y, r] of [[110, 700, 34], [400, 760, 26], [90, 1380, 28], [420, 1330, 36], [140, 1520, 20]]) star(g, x, y, r, CREAM);
    // Tail pad with grooves and a kick.
    g.fillStyle = PLUM; g.beginPath(); g.roundRect(70, 1700, half - 140, 300, 40); g.fill();
    g.fillStyle = 'rgba(255,79,163,.55)';
    for (let y = 1720; y < 1990; y += 22) { g.beginPath(); g.roundRect(90, y, half - 180, 8, 4); g.fill(); }
    // ---- bottom ----
    const bg = g.createLinearGradient(half, 0, W, Hh);
    bg.addColorStop(0, SKY); bg.addColorStop(1, MINT);
    g.fillStyle = bg; g.fillRect(half, 0, half, Hh);
    // A big curling wave.
    g.save(); g.translate(half, 0);
    g.fillStyle = CREAM;
    g.beginPath(); g.moveTo(0, 1500);
    for (let y = 1500; y > 500; y -= 20) g.lineTo(180 + Math.sin(y / 90) * 60 + (1500 - y) * 0.12, y);
    g.quadraticCurveTo(470, 380, 360, 640); g.quadraticCurveTo(300, 760, 220, 700); g.lineTo(0, 700); g.closePath(); g.fill();
    g.lineWidth = 14; g.strokeStyle = PLUM; g.stroke();
    g.font = '700 84px Fredoka, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.translate(half / 2, 1700); g.rotate(-Math.PI / 2);
    g.lineWidth = 26; g.strokeStyle = PLUM; g.strokeText('SURF WITH JANE', 0, 0); g.fillStyle = PINK; g.fillText('SURF WITH JANE', 0, 0);
    g.restore();
  };
  draw();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // Again once the Fredoka font is in, for the logo and the lettering.
  if (document.fonts) document.fonts.load('700 84px Fredoka').then(() => { g.clearRect(0, 0, W, Hh); draw(); tex.needsUpdate = true; }).catch(() => {});
  return tex;
}

export function makeBoard({ length = 1.95, width = 0.52, thick = 0.065, deck, logo } = {}) {
  const L = 64, R = 24;
  const halfW = (t) => {
    const nose = Math.pow(Math.sin(Math.min(1, t / 0.6) * Math.PI / 2), 0.7);
    const tail = 1 - 0.34 * THREE.MathUtils.smoothstep(t, 0.68, 1.0);
    return Math.max(0.004, (width / 2) * nose * tail * (t > 0.985 ? 0.85 : 1));
  };
  const rocker = (t) => 0.14 * Math.pow(Math.max(0, 0.42 - t) / 0.42, 2.2) + 0.055 * Math.pow(Math.max(0, t - 0.6) / 0.4, 2);
  const thickAt = (t) => thick * Math.pow(Math.sin(Math.PI * Math.min(0.985, Math.max(0.015, t))), 0.55) * (t > 0.6 ? 1 - 0.35 * (t - 0.6) / 0.4 : 1);
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= L; i++) {
    const t = i / L, z = -length / 2 + t * length, w = halfW(t), h = thickAt(t), y0 = rocker(t);
    for (let j = 0; j <= R; j++) {
      // Round the section: domed deck, soft rail tucked low, flat-ish bottom.
      const a = (j / R) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const x = Math.sign(c) * Math.pow(Math.abs(c), 0.35) * w;
      const top = s > 0;
      const y = top ? Math.pow(s, 0.7) * h * 0.62 : -Math.pow(-s, 1.6) * h * 0.38;
      pos.push(x, y0 + y - h * 0.62 + 0.0, z);
      // Deck art on the left half of the texture, bottom art on the right.
      uv.push(top ? 0.25 + (x / width) * 0.5 : 0.75 - (x / width) * 0.5, 1 - t);
    }
  }
  for (let i = 0; i < L; i++) for (let j = 0; j < R; j++) {
    const a = i * (R + 1) + j, b = a + 1, c = a + R + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({ map: artTexture({ deck, logo }), roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(geo, mat);
  root.add(mesh);
  // Fins.
  const fin = new THREE.Shape();
  fin.moveTo(0, 0); fin.lineTo(0.115, 0); fin.quadraticCurveTo(0.065, 0.045, 0.105, 0.125); fin.quadraticCurveTo(0.02, 0.075, 0, 0);
  const finGeo = new THREE.ExtrudeGeometry(fin, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 });
  finGeo.rotateY(Math.PI / 2); finGeo.rotateX(Math.PI);
  const finMat = new THREE.MeshPhysicalMaterial({ color: 0xff4fa3, roughness: 0.25, transmission: 0, clearcoat: 1 });
  for (const [x, z, toe] of [[0, length / 2 - 0.1, 0], [-0.17, length / 2 - 0.34, 0.07], [0.17, length / 2 - 0.34, -0.07]]) {
    const f = new THREE.Mesh(finGeo, finMat);
    const t = (z + length / 2) / length;
    f.position.set(x, rocker(t) - thickAt(t) * 0.95, z - 0.055);
    f.rotation.y = toe;
    root.add(f);
  }
  // A leash plug.
  const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 12), new THREE.MeshStandardMaterial({ color: 0x2a1030 }));
  plug.position.set(0, rocker(0.97) + 0.002, length / 2 - 0.07);
  root.add(plug);
  return { root, mesh, length, width };
}

// $100 bills hanging over the wave's face down the line, as the gulls left
// them in the jetski race: ride through them. They keep their place on the
// face as the wave rolls in, spin slowly, and sit in a soft golden glow so
// they read against the bright water.
import * as THREE from 'three';

const MAX = 18;
const W = 0.95, Hb = W / 2.35;

export async function createBills({ scene, sky }) {
  const tex = await new THREE.TextureLoader().loadAsync(new URL('../jetski/assets/bill/bill-100.jpg', import.meta.url).href).catch(() => null);
  if (tex) { tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; }
  // A bill with a gentle curl.
  const geo = new THREE.PlaneGeometry(W, Hb, 8, 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) / W; p.setZ(i, 0.06 * Math.sin(x * Math.PI * 2) + 0.03 * Math.cos(p.getY(i) * 9)); }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: tex, color: tex ? 0xffffff : 0x8fbf7a, roughness: 0.55, side: THREE.DoubleSide, emissive: 0x3a4a2a, emissiveIntensity: 0.35, envMapIntensity: 0.6 });
  const mesh = new THREE.InstancedMesh(geo, mat, MAX);
  mesh.frustumCulled = false; mesh.count = 0;
  // Glow behind each bill.
  const gc = document.createElement('canvas'); gc.width = gc.height = 128;
  const g = gc.getContext('2d'), grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,226,120,0.9)'); grad.addColorStop(0.35, 'rgba(255,190,60,0.35)'); grad.addColorStop(1, 'rgba(255,160,40,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const glowTex = new THREE.CanvasTexture(gc);
  const glows = [];
  for (let i = 0; i < MAX; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
    s.scale.setScalar(1.8); s.visible = false;
    scene.add(s); glows.push(s);
  }
  scene.add(mesh);

  let list = [], wave = null, lastMissed = -1e9;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();

  return {
    clear() { list = []; wave = null; mesh.count = 0; for (const s of glows) s.visible = false; },
    // Lays a line of bills down the face ahead of x0.
    layout(w, x0) {
      wave = w; list = [];
      let x = x0 + 16;
      for (let i = 0; i < MAX; i++) {
        const X = 2.6 + 1.5 * Math.sin(i * 0.7 + 0.6);
        list.push({ x, X, got: false, gone: 0, y: 0, z: 0, ph: i * 1.3, missed: false });
        x += 6.5 + (i % 4 === 3 ? 7 : 0);
      }
    },
    update(dt, t, sea) {
      if (!wave) return;
      let n = 0;
      list.forEach((b, i) => {
        if (b.got) b.gone += dt;
        const s = sea.surfaceOn(wave, b.x, b.X);
        b.z = wave.z + b.X;
        b.y = s.y + 0.95 + 0.08 * Math.sin(t * 2 + b.ph) + b.gone * 3;
        const vis = !b.got || b.gone < 0.45;
        glows[i].visible = vis && !b.got;
        glows[i].position.set(b.x, b.y, b.z + 0.25);
        if (!vis) return;
        const k = b.got ? Math.max(0.01, 1 - b.gone / 0.45) : 1;
        e.set(0.2 * Math.sin(t * 1.5 + b.ph), t * 1.2 + b.ph, 0.25);
        q.setFromEuler(e);
        mesh.setMatrixAt(n++, m.compose(pos.set(b.x, b.y, b.z), q, sc.setScalar(k * (b.got ? 1 + b.gone * 2 : 1))));
      });
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    },
    collect(px, pz, py) {
      const got = [];
      for (const b of list) {
        if (b.got) continue;
        if (Math.abs(b.x - px) < 1.0 && Math.abs(b.z - pz) < 1.25 && Math.abs(b.y - py) < 1.4) { b.got = true; got.push(b); }
      }
      return got;
    },
    // True once for each bill that has fallen behind without being picked up.
    missedSince(px) {
      let any = false;
      for (const b of list) if (!b.got && !b.missed && b.x < px - 2) { b.missed = true; any = true; }
      return any;
    },
  };
}

// Hearts from Jane's hand-heart (Dec 25 2026): small puffy hearts in her
// colours that leave her hands, float over to the player and drift past them,
// turning. A fingertip that touches one pops it with a bell note.
import * as THREE from 'three';

const MAX = 28;
const SIZE = 0.034;      // m, a heart's width
const POP_R = 0.06;      // m from a fingertip

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { const u = clamp01(x); return u * u * (3 - 2 * u); };

function heartGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.bezierCurveTo(-0.16, -0.32, -0.5, -0.12, -0.5, 0.16);
  s.bezierCurveTo(-0.5, 0.4, -0.32, 0.5, -0.2, 0.5);
  s.bezierCurveTo(-0.08, 0.5, 0, 0.42, 0, 0.3);
  s.bezierCurveTo(0, 0.42, 0.08, 0.5, 0.2, 0.5);
  s.bezierCurveTo(0.32, 0.5, 0.5, 0.4, 0.5, 0.16);
  s.bezierCurveTo(0.5, -0.12, 0.16, -0.32, 0, -0.5);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.17, bevelSize: 0.13, bevelOffset: -0.13, bevelSegments: 5, curveSegments: 8 });
  g.center();
  g.scale(SIZE, SIZE, SIZE);
  return g;
}

// A glossy sweet, white: each heart's own colour goes on top.
function candyMatcap() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const base = g.createRadialGradient(56, 48, 4, 64, 64, 66);
  base.addColorStop(0, '#ffffff'); base.addColorStop(0.5, '#f6eef2'); base.addColorStop(0.82, '#d8c2cf'); base.addColorStop(1, '#b08fa6');
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  const hi = g.createRadialGradient(44, 34, 0, 44, 34, 20);
  hi.addColorStop(0, 'rgba(255,255,255,1)'); hi.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hi; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createHearts({ scene, ambience }) {
  const mesh = new THREE.InstancedMesh(heartGeometry(), new THREE.MeshMatcapMaterial({ matcap: candyMatcap(), fog: false }), MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 12; // over the splats, which write no depth
  mesh.visible = false;
  const palette = [0xff4fa3, 0xff4fa3, 0xff7fbd, 0xffd23f, 0xfff0d8].map((c) => new THREE.Color(c));
  for (let i = 0; i < MAX; i++) mesh.setColorAt(i, palette[i % palette.length]);
  scene.add(mesh);

  const H = Array.from({ length: MAX }, () => ({ on: false, t: 0, wait: 0, life: 3, a: new THREE.Vector3(), b: new THREE.Vector3(), p: new THREE.Vector3(), up: 0, ph: 0, spin: 0, size: 1, pop: -1 }));
  let next = 0, note = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), side = new THREE.Vector3(), eyeLine = new THREE.Vector3();

  return {
    mesh,
    // n hearts from a point to the player (both world); over: seconds they
    // take to leave her hands.
    burst(from, eyes, n = 10, over = 1.4) {
      eyeLine.copy(eyes).sub(from).setY(0).normalize();
      side.set(-eyeLine.z, 0, eyeLine.x);
      for (let i = 0; i < n; i++) {
        const h = H[next]; next = (next + 1) % MAX;
        const way = (i % 2 ? 1 : -1) * (0.2 + Math.random() * 0.5);
        h.on = true; h.t = 0; h.wait = (i / n) * over; h.pop = -1;
        h.life = 3 + Math.random() * 1.4;
        h.a.copy(from).addScaledVector(side, (Math.random() - 0.5) * 0.05);
        // Past the player's shoulder, never into their face.
        h.b.copy(eyes).addScaledVector(side, way).addScaledVector(eyeLine, 0.1 + Math.random() * 0.5);
        h.b.y += -0.25 + Math.random() * 0.45;
        h.up = 0.08 + Math.random() * 0.22; h.ph = Math.random() * 6.28;
        h.spin = (Math.random() - 0.5) * 2.4; h.size = 0.7 + Math.random() * 0.8;
      }
      mesh.visible = true;
    },
    clear() { for (const h of H) h.on = false; mesh.visible = false; },
    // eyes: the player's (world), which the hearts turn to; tips: fingertips.
    update(t, dt, eyes, tips = []) {
      if (!mesh.visible) return;
      let live = false;
      for (let i = 0; i < MAX; i++) {
        const h = H[i];
        let k = 0;
        if (h.on) {
          live = true;
          if (h.wait > 0) h.wait -= dt;
          else {
            h.t += dt;
            const u = h.t / h.life;
            if (u >= 1 || (h.pop >= 0 && t - h.pop > 0.16)) h.on = false;
            else {
              if (h.pop < 0) {
                h.p.lerpVectors(h.a, h.b, u * u * (1.7 - 0.7 * u));
                h.p.y += h.up * Math.sin(Math.PI * u) + 0.02 * Math.sin(h.t * 2.6 + h.ph);
                h.p.x += 0.025 * Math.sin(h.t * 1.9 + h.ph); h.p.z += 0.025 * Math.cos(h.t * 1.7 + h.ph);
                for (const tip of tips) {
                  if (tip.distanceToSquared(h.p) > POP_R * POP_R) continue;
                  h.pop = t;
                  ambience.play('pop', h.p, 0.5, [1, 1.125, 1.25, 1.5, 1.667][note++ % 5]);
                  break;
                }
              }
              k = h.size * smooth(u / 0.16) * (1 - smooth((u - 0.8) / 0.2));
              if (h.pop >= 0) k = h.size * (1 + 5 * (t - h.pop)) * (1 - (t - h.pop) / 0.16);
            }
          }
        }
        if (k <= 0) { mesh.setMatrixAt(i, m.makeScale(0, 0, 0)); continue; }
        // Facing the player, rocking and turning a little.
        const yaw = eyes ? Math.atan2(eyes.x - h.p.x, eyes.z - h.p.z) : 0;
        e.set(0.15 * Math.sin(h.t * 2.1 + h.ph), yaw + 0.7 * Math.sin(h.t * h.spin + h.ph), 0.22 * Math.sin(h.t * 1.7 + h.ph), 'YXZ');
        mesh.setMatrixAt(i, m.compose(h.p, q.setFromEuler(e), s.setScalar(k)));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (!live) mesh.visible = false;
    },
  };
}

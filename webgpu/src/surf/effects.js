// Small particle effects, one draw call each and no allocations per frame:
// white spray (paddle splashes, the rail's spray in a carve, the burst of a
// wipeout, dolphins landing) and bubbles under the water.
import * as THREE from 'three/webgpu';
import { Fn, vec3, float, mix, uv, length, smoothstep, instanceIndex, hash, positionWorld, cameraPosition, exp } from 'three/tsl';

export function createParticles({ count = 240, size = 0.06, color = 0xffffff, gravity = -9.8, drag = 1.2, life = 1.0, under = false } = {}) {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshBasicNodeMaterial({ color, transparent: under, opacity: under ? 0.6 : 1 });
  mat.colorNode = Fn(() => {
    const k = hash(instanceIndex).mul(0.25).add(0.75);
    return vec3(1).mul(k);
  })();
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  const p = new Float32Array(count * 3), v = new Float32Array(count * 3), age = new Float32Array(count).fill(1e9), sz = new Float32Array(count);
  const m = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, zero);
  let next = 0, alive = 0;
  return {
    mesh,
    // A burst at (x, y, z), n particles, speed, mostly upward with spread; dir biases it.
    burst(x, y, z, n, speed = 2, dx = 0, dy = 1, dz = 0, spread = 0.8, scale = 1) {
      for (let k = 0; k < n; k++) {
        const i = next; next = (next + 1) % count;
        p[i * 3] = x + (Math.random() - 0.5) * 0.15; p[i * 3 + 1] = y; p[i * 3 + 2] = z + (Math.random() - 0.5) * 0.15;
        const s = speed * (0.5 + Math.random() * 0.7);
        v[i * 3] = (dx + (Math.random() * 2 - 1) * spread) * s;
        v[i * 3 + 1] = (dy + Math.random() * spread * 0.5) * s;
        v[i * 3 + 2] = (dz + (Math.random() * 2 - 1) * spread) * s;
        age[i] = 0; sz[i] = size * scale * (0.5 + Math.random());
      }
      alive = count;
    },
    update(dt, surfaceAt = null) {
      if (!alive) return;
      let any = 0;
      const dk = Math.exp(-drag * dt);
      for (let i = 0; i < count; i++) {
        if (age[i] > life) continue;
        age[i] += dt;
        if (age[i] > life) { mesh.setMatrixAt(i, zero); continue; }
        any++;
        v[i * 3 + 1] += gravity * dt;
        v[i * 3] *= dk; v[i * 3 + 1] *= dk; v[i * 3 + 2] *= dk;
        if (under) { v[i * 3] += Math.sin(age[i] * 9 + i) * 0.4 * dt; }
        p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
        // Bubbles end at the surface; spray ends in the water.
        if (surfaceAt) {
          const sy = surfaceAt(p[i * 3], p[i * 3 + 2]);
          if (under ? p[i * 3 + 1] > sy : (v[i * 3 + 1] < 0 && p[i * 3 + 1] < sy)) { age[i] = life + 1; mesh.setMatrixAt(i, zero); continue; }
        }
        const s = sz[i] * (under ? 1 + age[i] * 0.6 : 1 - (age[i] / life) * 0.6);
        m.makeScale(s, s, s); m.setPosition(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (!any) alive = 0;
    },
    clear() { age.fill(1e9); for (let i = 0; i < count; i++) mesh.setMatrixAt(i, zero); mesh.instanceMatrix.needsUpdate = true; alive = 0; },
    dispose() { geo.dispose(); mat.dispose(); mesh.dispose(); },
  };
}

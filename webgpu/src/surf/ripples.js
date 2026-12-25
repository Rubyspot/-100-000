// Tileable ripple and foam texture (from the jetski race's ocean.js).
import * as THREE from 'three/webgpu';

// Tileable detail: random waves with whole-number wave vectors over a
// 256² tile. RG hold the surface slope, B a pattern of thin bright veins
// (foam).
export function makeDetailTexture() {
  const N = 256;
  const waves = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 40; i++) {
    let kx = 0, ky = 0;
    while (kx === 0 && ky === 0) { kx = Math.round((rnd() - 0.5) * 40); ky = Math.round((rnd() - 0.5) * 40); }
    const k = Math.hypot(kx, ky);
    waves.push({ kx, ky, amp: 1 / Math.pow(k, 1.5), ph: rnd() * Math.PI * 2 });
  }
  const foamWaves = [];
  for (let i = 0; i < 20; i++) {
    const kx = Math.round((rnd() - 0.5) * 24) || 3, ky = Math.round((rnd() - 0.5) * 24) || 2;
    foamWaves.push({ kx, ky, amp: 1 / Math.hypot(kx, ky), ph: rnd() * Math.PI * 2 });
  }
  // cos and sin of every whole multiple of the tile angle, looked up instead of recomputed.
  const cosT = new Float32Array(N), sinT = new Float32Array(N);
  for (let i = 0; i < N; i++) { cosT[i] = Math.cos((i / N) * Math.PI * 2); sinT[i] = Math.sin((i / N) * Math.PI * 2); }
  const sx = new Float32Array(N * N), sy = new Float32Array(N * N), fo = new Float32Array(N * N);
  let maxS = 0, minF = Infinity, maxF = -Infinity;
  const cph = waves.map((w) => [Math.cos(w.ph), Math.sin(w.ph)]), fph = foamWaves.map((w) => [Math.cos(w.ph), Math.sin(w.ph)]);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let dx = 0, dy = 0, f = 0;
      for (let n = 0; n < waves.length; n++) {
        const w = waves[n], a = (((w.kx * x + w.ky * y) % N) + N) % N;
        const c = (cosT[a] * cph[n][0] - sinT[a] * cph[n][1]) * w.amp;
        dx += c * w.kx; dy += c * w.ky;
      }
      for (let n = 0; n < foamWaves.length; n++) {
        const w = foamWaves[n], a = (((w.kx * x + w.ky * y) % N) + N) % N;
        f += (sinT[a] * fph[n][0] + cosT[a] * fph[n][1]) * w.amp;
      }
      const i = y * N + x;
      sx[i] = dx; sy[i] = dy; fo[i] = Math.abs(f);
      maxS = Math.max(maxS, Math.abs(dx), Math.abs(dy));
      minF = Math.min(minF, fo[i]); maxF = Math.max(maxF, fo[i]);
    }
  }
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    data[i * 4] = Math.round((sx[i] / maxS) * 127 + 128);
    data[i * 4 + 1] = Math.round((sy[i] / maxS) * 127 + 128);
    const f = 1 - (fo[i] - minF) / (maxF - minF);
    data[i * 4 + 2] = Math.round(Math.pow(f, 3) * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

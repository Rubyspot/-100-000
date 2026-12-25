// The ground under the surf break, in plain JS: the sea floor's height, the
// coral heads to avoid, and the maps the shared water refracts into (height
// and colour), so the reef shows through the water from above.
import * as THREE from 'three/webgpu';

const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// Deep blue offshore, a reef shelf where the waves break, a sandy lagoon, the beach.
export function bedY(x, z) {
  const off = -16 + 13.2 * sstep(-110, -30, z);              // up onto the reef shelf
  const lagoon = -0.9 * sstep(30, 70, z);                    // a little deeper in the lagoon
  const beach = 4.2 * sstep(150, 205, z - 0.00045 * x * x);  // up the beach, which curves round the bay
  const ripple = 0.25 * Math.sin(x * 0.07 + z * 0.05) * Math.sin(x * 0.031 - z * 0.08);
  return off + lagoon + beach + ripple;
}

// Where the sand comes out of the water (bedY crosses 0 there).
export const shoreZ = (x) => 192 + 0.00045 * x * x;

// The coral heads, spread over the ride zone right of the peak; a few come
// within a hand of the surface (those are the ones you can hit).
export function makeReefList() {
  let seed = 31;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const list = [];
  for (let i = 0; i < 26; i++) {
    const x = 14 + rnd() * 150, z = 2 + rnd() * 55;
    const r = 0.9 + rnd() * 1.8;
    const top = -0.25 - rnd() * 1.3;       // metres below the still surface
    list.push({ x, z, r, top, hue: rnd() });
  }
  list.push({ x: 48, z: 14, r: 1.6, top: -0.15, hue: 0.2 }, { x: 96, z: 26, r: 2.0, top: -0.12, hue: 0.6 }, { x: 140, z: 34, r: 1.4, top: -0.18, hue: 0.9 });
  return list;
}
export const REEFS = makeReefList();

const CORAL = [[0.79, 0.44, 0.35], [0.56, 0.48, 0.36], [0.85, 0.6, 0.42], [0.69, 0.34, 0.43], [0.49, 0.42, 0.56]];

// Height and colour maps of the floor (coral heads included) for the shared
// water: RedFormat half-float height (0..1 over heightRange) and sRGB colour.
// The textures exist at once (empty); fill() computes them a few rows at a
// time, yielding between slices, so making the game never blocks a frame.
export function bakeSeabed({ rect = [-260, -150, 460, 290], width = 1024, height = 640, heightRange = [-20, 6] } = {}) {
  const [x0, z0, x1, z1] = rect, [h0, h1] = heightRange;
  const H = new Uint16Array(width * height), C = new Uint8Array(width * height * 4);
  const sand = [0.93, 0.86, 0.7], rubble = [0.6, 0.53, 0.45], grass = [0.3, 0.42, 0.22];
  // Coral heads by cell, so each texel checks only those near it.
  const cell = 8, cells = new Map();
  for (const r of REEFS) {
    for (let cx = Math.floor((r.x - r.r) / cell); cx <= Math.floor((r.x + r.r) / cell); cx++)
      for (let cz = Math.floor((r.z - r.r) / cell); cz <= Math.floor((r.z + r.r) / cell); cz++) {
        const k = cx + ',' + cz; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(r);
      }
  }
  const toS = (v) => Math.round(255 * Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2));
  const row = (j) => {
    const z = z0 + ((j + 0.5) / height) * (z1 - z0);
    for (let i = 0; i < width; i++) {
      const x = x0 + ((i + 0.5) / width) * (x1 - x0);
      let y = bedY(x, z);
      const n = Math.sin(x * 0.21) * Math.sin(z * 0.17) * 0.5 + 0.5;
      let c = sand.slice();
      const mix = (a, t) => { for (let k = 0; k < 3; k++) c[k] += (a[k] - c[k]) * t; };
      if (z > -40 && z < 45) mix(rubble, 0.45 + 0.3 * n);
      if (z > 60 && z < 150 && n > 0.6) mix(grass, (n - 0.6) * 1.8);
      const list = cells.get(Math.floor(x / cell) + ',' + Math.floor(z / cell));
      if (list) for (const r of list) {
        const d = Math.hypot(x - r.x, z - r.z) / r.r;
        if (d >= 1.15) continue;
        const floor = bedY(r.x, r.z);
        const yy = r.top - (r.top - floor) * Math.min(1, d * d);
        if (yy > y) {
          y = yy;
          const col = CORAL[Math.floor(r.hue * CORAL.length) % CORAL.length];
          c = col.map((v) => v * (0.85 + 0.3 * Math.sin(x * 3.1 + z * 2.3) * Math.sin(x * 1.7 - z * 2.9)));
        }
      }
      const o = j * width + i;
      H[o] = THREE.DataUtils.toHalfFloat((y - h0) / (h1 - h0));
      C[o * 4] = toS(c[0]); C[o * 4 + 1] = toS(c[1]); C[o * 4 + 2] = toS(c[2]); C[o * 4 + 3] = 255;
    }
  };
  const heightTex = new THREE.DataTexture(H, width, height, THREE.RedFormat, THREE.HalfFloatType);
  heightTex.minFilter = heightTex.magFilter = THREE.LinearFilter;
  heightTex.needsUpdate = true;
  const albedo = new THREE.DataTexture(C, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.minFilter = THREE.LinearMipmapLinearFilter; albedo.magFilter = THREE.LinearFilter;
  albedo.generateMipmaps = true;
  async function fill(sliceMs = 6) {
    let j = 0;
    while (j < height) {
      const t0 = performance.now();
      while (j < height && performance.now() - t0 < sliceMs) row(j++);
      await new Promise((r) => setTimeout(r, 0));
    }
    heightTex.needsUpdate = true;
    albedo.needsUpdate = true;
  }
  return { height: heightTex, albedo, rect, heightRange, fill };
}

// The water test scene as a shell module: a tropical lagoon with a beach,
// coral, a reef with a channel, deep water past it and an island, all made
// here from noise, so the shared water can be judged without a game (in the
// headset too). Floating buoys sit where water.sample() says the surface is.
// It is also the example of how a game uses the water: seabed maps, its own
// ground with the water's caustics, and the switch to underwater fog.
//
//   const lagoon = createLagoon(ctx);     // ctx: { renderer, rig, camera, params, ... }
//   await lagoon.ready;
//   lagoon.start({ view: 'boat', sea: 'lagoon' });
//   lagoon.update(f); renderer.render(lagoon.scene, camera);
import * as THREE from 'three/webgpu';
import { exp, float, max, positionWorld, smoothstep, texture, vec2 } from 'three/tsl';
import { createWater, SEA } from './index.js';

// ---------- noise ----------
const PERM = new Uint8Array(512);
{
  let s = 1234567;
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}
const fade = (t) => t * t * (3 - 2 * t);
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const X = xi & 255, Y = yi & 255;
  const h = (a, b) => PERM[PERM[a] + b] / 255;
  const u = fade(xf), v = fade(yf);
  const a = h(X, Y), b = h(X + 1, Y), c = h(X, Y + 1), d = h(X + 1, Y + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 5) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) { sum += vnoise(x * f, y * f) * amp; norm += amp; amp *= 0.5; f *= 2.03; }
  return sum / norm;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- sky (equirect, sRGB) ----------
const SUN = new THREE.Vector3(0.45, 0.62, -0.64).normalize();
function makeSky(w = 1024, h = 512) {
  const data = new Uint8Array(w * h * 4);
  const zen = [0.16, 0.42, 0.86], hor = [0.74, 0.87, 0.97];
  for (let y = 0; y < h; y++) {
    const el = ((y + 0.5) / h - 0.5) * Math.PI;
    const dy = Math.sin(el), ce = Math.cos(el);
    for (let x = 0; x < w; x++) {
      const az = ((x + 0.5) / w - 0.5) * 2 * Math.PI;
      const dx = ce * Math.cos(az), dz = ce * Math.sin(az);
      const up = Math.max(dy, 0);
      const t = Math.exp(-up * 5);
      let r = lerp(zen[0], hor[0], t), g = lerp(zen[1], hor[1], t), b = lerp(zen[2], hor[2], t);
      const sd = Math.max(dx * SUN.x + dy * SUN.y + dz * SUN.z, 0);
      const glow = Math.pow(sd, 7) * 0.2 + Math.pow(sd, 90) * 0.45;
      r += glow; g += glow * 0.9; b += glow * 0.72;
      if (dy > 0.005) {
        // Cumulus on a plane overhead, thinner towards the horizon.
        const k = 0.9 / (dy + 0.08);
        const n = fbm(dx * k + 11.3, dz * k + 4.1, 6);
        const dens = smooth(0.5, 0.74, n) * smooth(0.0, 0.18, dy);
        if (dens > 0) {
          const top = smooth(0.5, 0.9, n);
          const lit = 0.82 + 0.18 * top + Math.pow(sd, 3) * 0.15;
          r = lerp(r, 0.93 * lit, dens); g = lerp(g, 0.94 * lit, dens); b = lerp(b, 0.97 * lit, dens);
        }
      } else {
        const t2 = smooth(0, -0.35, dy);
        r = lerp(hor[0] * 0.92, 0.3, t2); g = lerp(hor[1] * 0.92, 0.42, t2); b = lerp(hor[2] * 0.92, 0.5, t2);
      }
      if (sd > 0.99975) { r = g = b = 1; }
      const i = (y * w + x) * 4;
      data[i] = Math.min(255, r * 255); data[i + 1] = Math.min(255, g * 255); data[i + 2] = Math.min(255, b * 255); data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.wrapS = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// ---------- the lagoon ----------
const RECT = [-320, -320, 320, 320];
const RANGE = [-30, 4];
function groundAt(x, z) {
  const shore = 6 + (fbm(x * 0.012, 3.7) - 0.5) * 14;
  let h;
  if (z > shore) {
    h = Math.min(2.6, (z - shore) * 0.13) + (fbm(x * 0.05, z * 0.05, 3) - 0.5) * 0.6 * smooth(shore, shore + 8, z);
  } else {
    h = -Math.min(4.2, (shore - z) * 0.038) + (fbm(x * 0.07, z * 0.07, 3) - 0.5) * 0.5;
    // coral heads
    const c = fbm(x * 0.045 + 50, z * 0.045 - 20, 4);
    // (kept under the lowest trough of the lagoon sea, or the ground would poke through)
    if (c > 0.6) h = Math.min(-0.8, h + (c - 0.6) * 9);
  }
  // The reef crest, with a channel, and the drop-off past it.
  const zr = -165 + (fbm(x * 0.01, 9.1) - 0.5) * 30;
  const gap = smooth(30, 16, Math.abs(x - 12 + (fbm(z * 0.02, 2.2) - 0.5) * 20));
  const crest = -0.45 - Math.abs(z - zr) * 0.1 + (fbm(x * 0.08, z * 0.08, 3) - 0.5) * 0.8;
  h = Math.max(h, lerp(crest, -3.5, gap));
  if (z < zr - 8) h = Math.min(h, -4.2 - (zr - 8 - z) * 0.5 + (fbm(x * 0.03, z * 0.03, 3) - 0.5) * 3);
  // An island.
  const d = Math.hypot(x + 110, z + 70);
  h = Math.max(h, 3.4 - Math.pow(d / 30, 2) * 6 + (fbm(x * 0.06, z * 0.06, 3) - 0.5) * 0.8);
  return Math.max(RANGE[0], Math.min(RANGE[1], h));
}
function albedoAt(x, z, h) {
  const v = (fbm(x * 0.21, z * 0.21, 3) - 0.5) * 0.08;
  let c = [0.92 + v, 0.88 + v, 0.76 + v]; // coral sand
  if (h > -0.25 && h < 0.5) c = [0.8 + v, 0.74 + v, 0.6 + v];
  if (h >= 0.5) {
    c = [0.95 + v, 0.91 + v, 0.8 + v];
    const g = smooth(1.5, 2.1, h + (fbm(x * 0.1, z * 0.1, 3) - 0.5) * 0.8);
    c = c.map((a, i) => lerp(a, [0.33, 0.5, 0.2][i] + v, g));
  }
  if (h < -0.3) {
    const coral = smooth(0.6, 0.66, fbm(x * 0.045 + 50, z * 0.045 - 20, 4));
    if (coral > 0) {
      const kind = fbm(x * 0.08, z * 0.08, 3);
      const col = kind < 0.45 ? [0.6, 0.45, 0.34] : kind < 0.56 ? [0.6, 0.44, 0.52] : [0.42, 0.52, 0.34];
      const crev = 0.7 + 0.3 * fbm(x * 0.35, z * 0.35, 2);
      c = c.map((a, i) => lerp(a, col[i] * crev, coral));
    }
    const grass = smooth(0.56, 0.62, fbm(x * 0.03 - 7, z * 0.03 + 3, 4)) * smooth(-0.8, -1.4, h) * smooth(-5, -3.5, h);
    c = c.map((a, i) => lerp(a, [0.2, 0.34, 0.17][i], grass * 0.85));
  }
  if (h < -6) c = c.map((a, i) => lerp(a, [0.58, 0.6, 0.56][i], smooth(-6, -14, h)));
  return c;
}
function makeLagoon(size) {
  const hData = new Uint16Array(size * size);
  const hJs = new Float32Array(size * size);
  const aData = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    const z = RECT[1] + ((j + 0.5) / size) * (RECT[3] - RECT[1]);
    for (let i = 0; i < size; i++) {
      const x = RECT[0] + ((i + 0.5) / size) * (RECT[2] - RECT[0]);
      const h = groundAt(x, z);
      const k = j * size + i;
      hJs[k] = h;
      hData[k] = THREE.DataUtils.toHalfFloat((h - RANGE[0]) / (RANGE[1] - RANGE[0]));
      const c = albedoAt(x, z, h);
      aData[k * 4] = Math.max(0, Math.min(255, c[0] * 255));
      aData[k * 4 + 1] = Math.max(0, Math.min(255, c[1] * 255));
      aData[k * 4 + 2] = Math.max(0, Math.min(255, c[2] * 255));
      aData[k * 4 + 3] = 255;
    }
  }
  const height = new THREE.DataTexture(hData, size, size, THREE.RedFormat, THREE.HalfFloatType);
  height.magFilter = THREE.LinearFilter; height.minFilter = THREE.LinearFilter;
  height.needsUpdate = true;
  const albedo = new THREE.DataTexture(aData, size, size, THREE.RGBAFormat);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.magFilter = THREE.LinearFilter; albedo.minFilter = THREE.LinearMipmapLinearFilter;
  albedo.generateMipmaps = true; albedo.anisotropy = 4;
  albedo.needsUpdate = true;
  const at = (x, z) => {
    const u = ((x - RECT[0]) / (RECT[2] - RECT[0])) * size - 0.5, v = ((z - RECT[1]) / (RECT[3] - RECT[1])) * size - 0.5;
    const i = Math.max(0, Math.min(size - 2, Math.floor(u))), j = Math.max(0, Math.min(size - 2, Math.floor(v)));
    const fu = Math.min(1, Math.max(0, u - i)), fv = Math.min(1, Math.max(0, v - j));
    const g = (a, b) => hJs[b * size + a];
    return lerp(lerp(g(i, j), g(i + 1, j), fu), lerp(g(i, j + 1), g(i + 1, j + 1), fu), fv);
  };
  return { height, albedo, at };
}


// Views: eye position and a point to look at. In the headset the rig goes
// there, standing (eyes 1.6 m over the rig).
export const VIEWS = {
  shore: (at) => { const g = at(0, 10); return [[0, g + 1.65, 10], [0, 0.4, -40]]; },
  boat: () => [[0, 1.2, -28], [12, 0, -85]],
  reef: () => [[4, 1.4, -140], [12, -0.5, -175]],
  deep: () => [[30, 2.0, -250], [0, 0, -420]],
  under: () => [[0, -1.3, -40], [0, 0.6, -52]],
  top: () => [[70, 48, 45], [-10, 0, -90]],
  buoy: () => [[0.8, 0.3, -2.3], [0.8, 0.02, -4]],
};

export function createLagoon(ctx) {
  const { renderer, rig } = ctx;
  const params = ctx.params ?? new URLSearchParams(location.search);
  const quality = params.get('quality') === 'high' ? 'high' : 'quest';
  const fixedTime = params.has('time') ? parseFloat(params.get('time')) : null;

  const scene = new THREE.Scene();
  scene.name = 'lagoon';
  const skyTex = makeSky();
  scene.background = skyTex;
  const lagoon = makeLagoon(1024);

  const water = createWater({
    renderer, quality,
    waves: SEA[params.get('sea')] ?? SEA.lagoon,
    seabed: { height: lagoon.height, albedo: lagoon.albedo, rect: RECT, heightRange: RANGE },
    sun: { direction: SUN, intensity: 3 },
    sky: { envMap: skyTex, fogColor: 0xc8def2, fogDensity: 0.0009 },
  });
  scene.add(water.mesh);

  // The ground above and under the water, with the water's caustics on it.
  const sunLight = new THREE.DirectionalLight(0xfff3df, 2.4);
  sunLight.position.copy(SUN).multiplyScalar(100);
  scene.add(sunLight, new THREE.HemisphereLight(0xa8cdf5, 0xd8c8a0, 1.0));
  {
    const seg = quality === 'high' ? 383 : 255;
    const g = new THREE.PlaneGeometry(RECT[2] - RECT[0], RECT[3] - RECT[1], seg, seg);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, lagoon.at(p.getX(i), p.getZ(i)));
    g.computeVertexNormals();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
    // The same mapping as the water's (row 0 at minZ), not the plane's own uv.
    const albedo = texture(lagoon.albedo, positionWorld.xz.sub(vec2(RECT[0], RECT[1])).div(vec2(RECT[2] - RECT[0], RECT[3] - RECT[1])));
    m.colorNode = albedo;
    const depth = max(float(0).sub(positionWorld.y), 0);
    m.emissiveNode = albedo.rgb.mul(water.nodes.caustics(positionWorld)).mul(water.uniforms.sunColor).mul(0.12)
      .mul(smoothstep(0.05, 0.4, depth)).mul(exp(depth.mul(-0.12)));
    const ground = new THREE.Mesh(g, m);
    ground.name = 'ground';
    scene.add(ground);
  }

  // Buoys: each frame they go where water.sample() puts the surface.
  const buoys = [];
  {
    const geo = new THREE.SphereGeometry(0.22, 24, 16);
    const mat = new THREE.MeshStandardNodeMaterial({ color: 0xff6a1a, roughness: 0.5 });
    const spots = [[0.8, -4], [-2.5, -9], [4, -16], [-7, -32], [10, -60], [-20, -110], [18, -200], [-6, -260]];
    for (const [x, z] of spots) {
      const b = new THREE.Mesh(geo, mat);
      b.userData.xz = [x, z];
      b.userData.s = { height: 0, normal: new THREE.Vector3(), velocity: new THREE.Vector3() };
      scene.add(b);
      buoys.push(b);
    }
  }
  const UP = new THREE.Vector3(0, 1, 0);

  // Under the surface: fog and background turn to water.
  const above = { fog: water.uniforms.fogColor.value.clone(), density: water.uniforms.fogDensity.value };
  const underFog = new THREE.FogExp2(0x0a4a66, 0.085);
  let under = false;
  const headPos = new THREE.Vector3();
  function setUnder(u) {
    if (u === under) return;
    under = u;
    scene.fog = u ? underFog : null;
    scene.background = u ? underFog.color : skyTex;
    water.uniforms.fogColor.value.copy(u ? underFog.color : above.fog);
    water.uniforms.fogDensity.value = u ? 0.06 : above.density;
  }

  const viewPose = (name) => (VIEWS[name] ?? VIEWS.shore)(lagoon.at);
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3();

  return {
    scene, water, buoys, lagoon, views: Object.keys(VIEWS), viewPose,
    // Shaders compile before the first frame, so nothing stalls later.
    ready: renderer.compileAsync(scene, ctx.camera ?? new THREE.PerspectiveCamera()),
    get under() { return under; },
    start({ view = params.get('view') || 'boat', sea = null } = {}) {
      if (sea && SEA[sea]) water.setWaves(SEA[sea], 0);
      this.setView(view);
    },
    setView(name) {
      const [p, look] = viewPose(name);
      v0.set(...p); v1.set(...look);
      if (renderer.xr.isPresenting) {
        rig.position.set(v0.x, v0.y - 1.6, v0.z);
        rig.rotation.set(0, Math.atan2(-(v1.x - v0.x), -(v1.z - v0.z)), 0);
      } else if (ctx.setFlatView) {
        ctx.setFlatView(v0, v1);
      }
    },
    setSea(name, seconds = 4) { if (SEA[name]) water.setWaves(SEA[name], seconds); },
    update(f) {
      const t = fixedTime ?? f.time;
      water.update({ time: t, head: f.head });
      for (const b of buoys) {
        const s = water.sample(b.userData.xz[0], b.userData.xz[1], t, b.userData.s);
        b.position.set(b.userData.xz[0], s.height, b.userData.xz[1]);
        b.quaternion.setFromUnitVectors(UP, s.normal);
      }
      headPos.setFromMatrixPosition(f.head.matrixWorld);
      setUnder(water.depthAt(headPos) > 0.02);
    },
    stop() {},
    dispose() {
      water.dispose();
      scene.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      skyTex.dispose(); lagoon.height.dispose(); lagoon.albedo.dispose();
    },
  };
}

// Light, sky and haze shared by everything in the race: the sunset of the
// first race (jetski/sky.js), baked once into a picture (tools/world_bake.cjs).
//
// Shadows and the sky's reach are baked into the land, so the materials here
// are unlit ones that add up light themselves. Tone mapping is part of each
// material: no post pass, which Quest's tiled GPU can't afford.
import * as THREE from 'three/webgpu';
import {
  Fn, acesFilmicToneMapping, asin, atan, cameraPosition, clamp, dot, exp, float, length, max, mix, normalize, positionWorld, pow, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';

export const ASSETS = new URL('../../assets/jetski/', import.meta.url).href;

export async function gunzip(name) {
  const res = await fetch(ASSETS + name);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  // Some hosts unpack .gz on the way: look before unpacking.
  const raw = await res.arrayBuffer(), b = new Uint8Array(raw, 0, 2); if (b[0] !== 0x1f || b[1] !== 0x8b) return raw;
  return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

const loader = new THREE.TextureLoader();
export async function loadTexture(name, { srgb = true, repeat = true, aniso = 4, mips = true } = {}) {
  const t = await loader.loadAsync(ASSETS + name);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso; t.flipY = false; t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createEnv({ sunDir, skyTexture, cloudAtSun = 0 }) {
  skyTexture.wrapT = THREE.ClampToEdgeWrapping;
  const c3 = (r, g, b, k = 1) => uniform(new THREE.Vector3(r * k, g * k, b * k));
  const u = {
    time: uniform(0), sunDir: uniform(sunDir.clone()), lightDir: uniform(sunDir.clone()), sunColor: c3(1.0, 0.62, 0.36),
    sun: c3(1.0, 0.62, 0.36, 2.1), sky: c3(0.42, 0.38, 0.64, 0.8), bounce: c3(0.30, 0.22, 0.30, 0.6),   // sun on a surface, sky from above, light from below
    up: c3(0.46, 0.41, 0.62), side: c3(0.42, 0.33, 0.44), hazeSun: c3(1.0, 0.55, 0.25), scatter: c3(0.004, 0.058, 0.130), hazeK: uniform(0.0015), exposure: uniform(1), clear: uniform(1 - cloudAtSun * 0.85),
  };
  const sky = texture(skyTexture);
  // Radiance of the sky in a direction; lod blurs it. (Stored as the square root of a quarter.)
  const skyAt = Fn(([d, lod]) => {
    const c = sky.sample(vec2(atan(d.z, d.x).div(Math.PI * 2).add(0.5), clamp(asin(clamp(d.y, -1, 1)).add(0.15).div(Math.PI / 2 + 0.15), 0.002, 0.998))).level(lod).rgb;
    return c.mul(c).mul(4);
  });
  // Far things fade into the sky low over the horizon behind them, so fog and sky meet without a seam.
  const hazed = Fn(([col, wp]) => {
    const v = wp.sub(cameraPosition), d = length(v);
    return mix(col, skyAt(normalize(vec3(v.x, d.mul(0.035), v.z)), float(5)), float(1).sub(exp(d.mul(u.hazeK).negate())));
  });
  const tone = (rgb) => acesFilmicToneMapping(rgb, u.exposure);
  const finish = (rgb, wp = positionWorld) => tone(hazed(rgb, wp));

  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  mat.colorNode = Fn(() => {
    const d = normalize(positionWorld.sub(cameraPosition)), s = max(dot(d, u.sunDir), 0);
    const disc = smoothstep(0.99935, 0.99965, s).mul(30).add(pow(s, 900).mul(4)).add(pow(s, 90).mul(0.5));
    return vec4(tone(skyAt(d, float(0)).add(u.sunColor.mul(disc).mul(u.clear))), 1);
  })();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), mat);
  dome.frustumCulled = false; dome.renderOrder = 6;
  // Light at a surface: baked sun and sky, light off the water below, and what the sunlit rock throws into the shade.
  const LAMP = vec3(1.0, 0.52, 0.20);
  const lit = Fn(([N, ao, sunVis, lamp]) => {
    const fill = max(dot(N, normalize(vec3(u.sunDir.x.negate(), 0.35, u.sunDir.z.negate()))), 0);
    return u.sun.mul(max(dot(N, u.lightDir), 0)).mul(sunVis).add(u.sky.mul(N.y.mul(0.4).add(0.6)).mul(ao)).add(u.bounce.mul(N.y.mul(-0.5).add(0.5)).mul(sunVis.mul(0.65).add(0.35)))
      .add(vec3(0.24, 0.15, 0.12).mul(sunVis.oneMinus()).mul(ao.mul(0.45).add(0.55)).mul(fill.mul(1.2).add(0.25))).add(LAMP.mul(lamp));
  });
  return { u, skyAt, hazed, tone, finish, lit, LAMP, dome };
}
export { THREE };

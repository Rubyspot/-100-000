// Light, sky, haze and data shared by everything in the race.
//
// The sun's shadows and the sky's reach are baked (tools/bake.py), so the
// materials here are unlit ones that add up baked light themselves. Tone
// mapping is part of each material: no post pass, which Quest's tiled GPU
// can't afford.
import * as THREE from 'three/webgpu';
import {
  Fn, acesFilmicToneMapping, atan, clamp, dot, exp, float, length, max, mix, normalize, positionWorld, cameraPosition,
  pow, smoothstep, texture, uniform, vec2, vec3, vec4, asin, abs,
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

// The two skies. Sunset is the default (Ilia, Nov 17); ?time=day is a clear
// tropical noon. The baked shadows are the same in both, softened by day.
export const LIGHT = {
  sunset: {
    sky: 'sky-sunset.webp', skyGain: 1.25, sun: [1.0, 0.58, 0.30], sunGain: 4.3, up: [0.46, 0.50, 0.84], side: [0.78, 0.56, 0.62], haze: [0.50, 0.40, 0.47], hazeSun: [1.35, 0.72, 0.36],
    haze_k: 0.00125, disc: 9, elevation: 0.10, scatter: [0.005, 0.066, 0.082], exposure: 1.02,
  },
  day: {
    sky: 'sky-day.webp', skyGain: 1.35, sun: [1.0, 0.93, 0.82], sunGain: 4.6, up: [0.62, 0.82, 1.25], side: [0.72, 0.84, 1.0], haze: [0.50, 0.66, 0.86], hazeSun: [0.95, 0.95, 0.95],
    haze_k: 0.0010, disc: 14, elevation: 0.62, scatter: [0.006, 0.17, 0.20], exposure: 0.88,
  },
};

export function createEnv({ sunDir, skyTexture, light }) {
  const L = light, c3 = (a) => new THREE.Vector3(...a);
  // Where the disc and its glitter are: the baked direction, at this sky's height.
  const h = Math.hypot(sunDir.x, sunDir.z), el = L.elevation;
  const disc = new THREE.Vector3(sunDir.x / h * Math.cos(el), Math.sin(el), sunDir.z / h * Math.cos(el));
  const u = {
    time: uniform(0), sunDir: uniform(disc), lightDir: uniform(new THREE.Vector3().copy(sunDir).lerp(disc, 0.5).normalize()),
    sun: uniform(c3(L.sun).multiplyScalar(L.sunGain)), up: uniform(c3(L.up)), side: uniform(c3(L.side)),
    haze: uniform(c3(L.haze)), hazeSun: uniform(c3(L.hazeSun)), hazeK: uniform(L.haze_k), scatter: uniform(c3(L.scatter)),
    exposure: uniform(L.exposure), skyGain: uniform(L.skyGain), disc: uniform(L.disc),
  };
  const sky = texture(skyTexture);
  // Radiance of the sky in a direction; lod blurs it.
  const skyAt = Fn(([d, lod]) => {
    const uvw = vec2(atan(d.z, d.x).div(Math.PI * 2).add(0.5), float(1).sub(clamp(asin(clamp(d.y, -1, 1)).div(Math.PI / 2), 0.004, 1)));
    const base = sky.sample(uvw).level(lod).rgb.mul(u.skyGain);
    const s = max(dot(d, u.sunDir), 0);
    return base.add(u.hazeSun.mul(pow(s, 14).mul(0.18).add(pow(s, 180).mul(0.7))));
  });
  const hazeColor = Fn(([d]) => {
    const s = max(dot(d, u.sunDir), 0);
    return mix(u.haze, u.hazeSun, pow(s, 5).mul(0.55));
  });
  // Distance haze, thicker low over the water.
  const hazed = Fn(([col, wp]) => {
    const v = wp.sub(cameraPosition), d = length(v), dir = v.div(max(d, 0.001));
    const thick = u.hazeK.mul(mix(1.0, 0.45, clamp(wp.y.div(60), 0, 1)));
    const k = float(1).sub(exp(d.mul(thick).negate()));
    return mix(col, hazeColor(dir), k);
  });
  const tone = (rgb) => acesFilmicToneMapping(rgb, u.exposure);
  const finish = (rgb, wp = positionWorld) => tone(hazed(rgb, wp));

  // Sky dome
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  mat.colorNode = Fn(() => {
    const d = normalize(positionWorld.sub(cameraPosition));
    const low = smoothstep(0.10, -0.005, d.y);
    const c = skyAt(vec3(d.x, max(d.y, 0.002), d.z), float(0));
    const sunDisc = smoothstep(0.99990, 0.99997, dot(d, u.sunDir)).mul(u.disc);
    return vec4(tone(mix(c, hazeColor(d), low.mul(0.55)).add(u.hazeSun.mul(sunDisc))), 1);
  })();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), mat);
  dome.frustumCulled = false; dome.renderOrder = 6;
  // Light at a surface: baked sun and sky, light off the water, lanterns.
  const LAMP = vec3(1.0, 0.52, 0.20);
  const lit = Fn(([N, ao, sunVis, lamp]) => {
    const amb = mix(u.side, u.up, N.y.mul(0.5).add(0.5)).mul(0.92).mul(ao.mul(ao).mul(0.3).add(ao.mul(0.7)));
    const off = u.scatter.mul(3.4).mul(clamp(float(0.35).sub(N.y.mul(0.65)), 0, 1)).mul(ao);
    return u.sun.mul(sunVis).mul(max(dot(N, u.lightDir), 0)).add(amb).add(off).add(LAMP.mul(lamp));
  });
  return { u, L, skyAt, hazeColor, hazed, tone, finish, lit, LAMP, dome, sunDisc: disc };
}
export { THREE };

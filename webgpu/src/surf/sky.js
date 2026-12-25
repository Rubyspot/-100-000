// A bright tropical afternoon sky, baked once into an equirectangular
// texture: deep blue overhead, pale and hazy at the horizon, a warm sun
// with a glow, and soft cumulus clouds. The dome, the water's reflections and
// the image-based lighting of everything else all read that one texture.
import * as THREE from 'three/webgpu';
import { Fn, uv, vec2, vec3, vec4, float, mix, smoothstep, pow, max, dot, normalize, cos, sin, clamp, exp, mx_fractal_noise_float, uniform, positionWorld, cameraPosition, texture, equirectUV } from 'three/tsl';

// The sun: 38 degrees up, out to sea (-Z) and a little to the right of a
// rider going down the line (+X), so the wave's lip glows with it behind.
export const SUN_DIR = new THREE.Vector3(0.35, 0.62, -0.7).normalize();
export const SUN_COLOR = new THREE.Color(1.0, 0.93, 0.82);
export const HAZE = new THREE.Color(0.72, 0.84, 0.93);

const sunU = uniform(SUN_DIR);

// The sky colour in direction d (TSL), clouds included.
const skyColor = Fn(([d]) => {
  const h = max(d.y, 0.0);
  const s = max(dot(d, sunU), 0.0);
  const zenith = vec3(0.09, 0.3, 0.72);
  const mid = vec3(0.32, 0.58, 0.9);
  const horizon = vec3(0.74, 0.86, 0.95);
  const col = mix(horizon, mid, smoothstep(0.0, 0.18, h)).toVar();
  col.assign(mix(col, zenith, smoothstep(0.15, 0.85, h)));
  // Glow round the sun and a brighter horizon toward it.
  col.addAssign(vec3(1.0, 0.85, 0.6).mul(pow(s, 8.0).mul(0.45).add(pow(s, 64.0).mul(0.6))));
  // Below the horizon: the haze colour, a little darker.
  col.assign(mix(col, horizon.mul(0.86), smoothstep(0.0, -0.08, d.y)));
  // Clouds on a plane overhead.
  const p = d.xz.div(d.y.add(0.06)).mul(0.55);
  const n = mx_fractal_noise_float(vec3(p.x, p.y, 0.3), 5, 2.0, 0.5, 1.0).mul(0.5).add(0.5);
  const cover = smoothstep(0.52, 0.78, n).mul(smoothstep(0.02, 0.16, d.y));
  const lit = mix(vec3(0.78, 0.82, 0.9), vec3(1.0, 0.99, 0.96), smoothstep(0.55, 0.9, n));
  const rim = pow(s, 6.0).mul(0.6);
  col.assign(mix(col, lit.add(rim), cover.mul(0.9)));
  return vec4(col, cover);
});

export function createSky(renderer) {
  // Bake: a quad whose uv is the equirect uv.
  const W = 2048, Hh = 1024;
  const target = new THREE.RenderTarget(W, Hh, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  target.texture.mapping = THREE.EquirectangularReflectionMapping;
  target.texture.wrapS = THREE.RepeatWrapping;
  const flip = true; // both of three's backends put row 0 of a render target at the top
  const bake = new THREE.MeshBasicNodeMaterial();
  bake.colorNode = Fn(() => {
    // WebGPU's render targets have row 0 at the top (NDC +y), WebGL's at the bottom.
    const u = flip ? vec2(uv().x, uv().y.oneMinus()) : uv();
    // three's equirect lookup: u = atan(z, x) / 2pi + 0.5, v = asin(y) / pi + 0.5
    const lon = u.x.sub(0.5).mul(Math.PI * 2), lat = u.y.sub(0.5).mul(Math.PI);
    const d = normalize(vec3(cos(lat).mul(cos(lon)), sin(lat), cos(lat).mul(sin(lon))));
    return skyColor(d);
  })();
  bake.toneMapped = false;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bake);
  const bakeScene = new THREE.Scene();
  bakeScene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  quad.position.z = -0.5;
  // Baked by bake(), after its pipeline is compiled, so nothing compiles or
  // renders mid-session when the game is made.
  async function bakeSky() {
    // Prepare against the target, but put the target back before awaiting:
    // the shell keeps drawing frames meanwhile.
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    const compiled = renderer.compileAsync(bakeScene, cam);
    renderer.setRenderTarget(prev);
    await compiled.catch(() => {});
    // three's own compileAsync puts back, when it ends, the target it found: undo that.
    if (renderer.getRenderTarget() === target) renderer.setRenderTarget(prev);
    // Then the bake, with no await in between.
    const prevXr = renderer.xr.enabled, prevTarget = renderer.getRenderTarget();
    renderer.xr.enabled = false;
    renderer.setRenderTarget(target);
    renderer.render(bakeScene, cam);
    renderer.setRenderTarget(prevTarget);
    renderer.xr.enabled = prevXr;
    bake.dispose(); quad.geometry.dispose();
  }

  const tex = target.texture;
  // The dome: the baked sky plus the sun's disc.
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }));
  dome.material.colorNode = Fn(() => {
    const d = normalize(positionWorld.sub(cameraPosition));
    const s = dot(d, sunU);
    const c = texture(tex, equirectUV(d)).level(0).rgb;
    const disc = smoothstep(0.99955, 0.99975, s).mul(18.0).add(pow(max(s, 0.0), 1200.0).mul(3.0));
    return c.add(vec3(1.0, 0.95, 0.85).mul(disc));
  })();
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return { dome, texture: tex, sun: sunU, target, bake: bakeSky };
}

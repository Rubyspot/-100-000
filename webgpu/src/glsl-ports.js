// WebGPU versions of the GLSL shaders in the submitted build's modules.
//
// The rebuild uses the old build's modules as they are (video, play button,
// room sense, Jane's toy jetski, the race...). Most of them draw with three's
// standard materials, which WebGPURenderer turns into node materials by
// itself. A few have a THREE.ShaderMaterial with GLSL, which it can't run on
// either of its backends. installGlslPorts() hooks the renderer's material
// library so each of those gets a TSL port written here, matched by a line
// of its fragment shader. The port reads the module's own uniform objects
// (reference nodes), so the module keeps setting `uniforms.time.value` and
// so on as before, and the draw state (blending, depth, stencil, side) stays
// the original material's, which is what the renderer draws with.
//
// Old shaders that wrote their colour straight out (no colorspace_fragment)
// get their colour turned to linear here (toLinear), so after the renderer's
// sRGB output they look as they did.
import * as THREE from 'three/webgpu';
import {
  Fn, abs, atan, clamp, cos, dot, exp, float, fract, length, max, min, mix, normalWorld, normalize,
  positionLocal, positionWorld, reference, sin, sRGBTransferEOTF, texture, uv, vec2, vec3, vec4,
} from 'three/tsl';

// smoothstep that also runs edges high to low, as GLSL's did in practice.
export const smooth = (e0, e1, x) => {
  const t = clamp(float(x).sub(e0).div(float(e1).sub(e0)), 0, 1);
  return t.mul(t).mul(float(3).sub(t.mul(2)));
};
export const toLinear = (rgb) => sRGBTransferEOTF(max(rgb, vec3(0)));
const maxOf = (v) => max(v.x, max(v.y, v.z));

const PORTS = [];
// marker: a line that only that shader has. build(material, u) returns
// { color: vec3 node, alpha?: float node, depth?: float node }, where u(name,
// type) reads the material's uniform `name`. raw: the old shader wrote its
// colour without colour management.
function port(marker, build, { raw = true } = {}) {
  PORTS.push({ marker, build, raw });
}

const STATE_KEYS = [
  'side', 'transparent', 'opacity', 'blending', 'blendSrc', 'blendDst', 'blendEquation',
  'blendSrcAlpha', 'blendDstAlpha', 'blendEquationAlpha', 'premultipliedAlpha',
  'depthTest', 'depthWrite', 'depthFunc', 'colorWrite',
  'stencilWrite', 'stencilFunc', 'stencilRef', 'stencilFuncMask', 'stencilWriteMask',
  'stencilFail', 'stencilZFail', 'stencilZPass',
  'alphaTest', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits',
  'forceSinglePass', 'alphaToCoverage', 'visible', 'name',
];

function makePort(material, p) {
  const nm = new THREE.MeshBasicNodeMaterial();
  for (const k of STATE_KEYS) if (k in material) nm[k] = material[k];
  nm.fog = false;
  nm.lights = false;
  nm.toneMapped = /tonemapping_fragment/.test(material.fragmentShader);
  const u = (name, type = 'float') => reference('value', type, material.uniforms[name]);
  const out = p.build(material, u);
  const rgb = p.raw ? toLinear(out.color) : out.color;
  nm.colorNode = vec4(rgb, out.alpha ?? float(1));
  if (out.depth) nm.depthNode = out.depth;
  // three reads an object's uniforms and textures again only after a change it
  // can see, and it can't see into a ShaderMaterial's. A node on the material
  // makes it read them every frame. (Without it the video stayed black on a
  // computer's screen, where its half sphere never moves.)
  material._port = nm.colorNode;
  return nm;
}

// Hooks the renderer once, before anything is drawn.
export function installGlslPorts(renderer) {
  const lib = renderer.library;
  if (lib.__glslPorts) return;
  lib.__glslPorts = true;
  const base = lib.fromMaterial.bind(lib);
  const made = new WeakMap();
  lib.fromMaterial = (material) => {
    if (!material || material.isNodeMaterial || !material.isShaderMaterial) return base(material);
    if (!made.has(material)) {
      const p = PORTS.find((q) => material.fragmentShader.includes(q.marker));
      if (!p) console.warn('[glsl-ports] no WebGPU version of this shader:', material.fragmentShader.slice(0, 160));
      made.set(material, p ? makePort(material, p) : null);
    }
    return made.get(material);
  };
}

// ---------- video.js (the 180 picture's flat-screen fallback) ----------

// One eye's half of the side-by-side picture on a half sphere seen from inside.
port('Seen from inside, u runs right to left', (m, u) => ({
  color: texture(m.uniforms.map.value, vec2(float(1).sub(uv().x).mul(0.5).add(u('offset')), uv().y)).rgb,
}), { raw: false });

// The dark surround behind the viewer, fading into the picture's rim.
port('Cosine of the angle from straight ahead', (m, u) => {
  const c = normalize(positionLocal).z.negate();
  return { color: u('color', 'color'), alpha: float(1).sub(smooth(u('outer'), u('inner'), c)) };
}, { raw: false });

// ---------- play-button.js ----------

// The glow that breathes behind the button and the ring that ripples out.
port('one ripple every 2.4 s', (m, u) => {
  const time = u('time'), level = u('level'), rim = u('rim');
  const r = length(uv().mul(2).sub(1));
  const out = max(0, r.sub(rim));
  const halo = exp(out.mul(-9)).mul(smooth(rim.sub(0.04), rim.add(0.01), r)).mul(sin(time.mul(2.4)).mul(0.12).add(0.42));
  const k = fract(time.div(2.4));
  const rr = rim.add(k.mul(float(1).sub(rim)).mul(0.92));
  const ripple = smooth(0.035, 0, abs(r.sub(rr))).mul(float(1).sub(k).pow(2)).mul(0.7);
  const g = halo.add(ripple).mul(level).mul(smooth(1, 0.9, r));
  return { color: vec3(1.0, 0.76, 0.32).mul(g), alpha: g };
});

// ---------- room-sense.js ----------

// The portal's warm light on the real room's surfaces.
port('Facing the light (either side of a surface', (m, u) => {
  const center = u('center', 'vec3'), normalP = u('normalP', 'vec3');
  const radius = u('radius'), strength = u('strength'), time = u('time'), color = u('color', 'color');
  const L = center.sub(positionWorld);
  const d = length(L);
  const l = L.div(max(d, 1e-4));
  const face = abs(dot(normalize(normalWorld), l)).mul(0.7).add(0.3);
  const front = smooth(-0.1, 0.25, dot(l.negate(), normalP));
  const fall = radius.mul(radius).mul(2.2).div(d.mul(d).add(0.2));
  const flick = sin(time.mul(2.3).add(positionWorld.x.mul(3))).mul(sin(time.mul(1.7).add(positionWorld.z.mul(2)))).mul(0.14).add(0.86);
  const k = clamp(strength.mul(fall).mul(face).mul(front).mul(flick), 0, 0.6);
  const c = color.mul(k);
  return { color: c, alpha: maxOf(c).mul(0.6) };
});

// Inside the portal's disk the depth goes back to far away.
port('gl_FragDepth = 0.9999999', () => ({ color: vec3(0), alpha: float(0), depth: float(0.9999999) }));

// ---------- jane/ui.js (the toy jetski's puddle) ----------

port('vec3 water = mix(vec3(0.04, 0.55, 0.74)', (m, u) => {
  const time = u('time'), glow = u('glow');
  const r = length(positionLocal.xy.div(0.2));
  const ring = sin(r.mul(24).sub(time.mul(4.5))).mul(0.5).add(0.5);
  const water = mix(vec3(0.04, 0.55, 0.74), vec3(0.55, 0.95, 0.96), ring.mul(ring).mul(float(1).sub(r.mul(0.6))));
  const rim = smooth(0.74, 0.84, r).mul(smooth(1.0, 0.9, r));
  const col = mix(water, vec3(1.0, 0.31, 0.64), rim).add(vec3(0.5, 0.42, 0.1).mul(glow));
  return { color: col, alpha: smooth(1.0, 0.93, r).mul(mix(0.62, 1.0, rim)) };
});

// ---------- jane/avatar.js (the stand-in figure's floor glow) ----------

port('float ring = exp(-pow((r - 0.8 - 0.05 * sin(time * 3.0)) * 9.0, 2.0));', (m, u) => {
  const level = u('level'), time = u('time');
  const r = length(uv().sub(0.5)).mul(2);
  const x = r.sub(0.8).sub(sin(time.mul(3)).mul(0.05)).mul(9);
  const ring = exp(x.mul(x).negate());
  const a = ring.mul(0.9).add(float(1).sub(r).mul(0.25)).mul(level);
  return { color: vec3(0.55, 1.0, 0.75).mul(a), alpha: float(1) };
});

// Registered from other files (the race's shaders, in race-ports.js).
export { port as addGlslPort };
export const glsl = { Fn, abs, atan, clamp, cos, dot, exp, float, fract, length, max, min, mix, normalWorld, normalize, positionLocal, positionWorld, reference, sin, texture, uv, vec2, vec3, vec4 };

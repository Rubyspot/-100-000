// The one renderer of the WebGPU experience: three r187's WebGPURenderer
// (made by Spark Radix, so its splats can share it), on WebGPU where the page
// can also run it in the headset, else on three's WebGL2 backend
// (src/backend.js picks; ?gpu=webgpu|webgl forces).
//
// What is set up here for every module:
// - a stencil buffer on both backends (the portal is a stencil mask): the
//   WebGL2 canvas gets its context first, with stencil; on WebGPU the XR
//   layer's depth target is patched to have one, and three's drawing for two
//   eyes to use it (xr-webgpu.js, with what else sessions need there);
// - the XR projection layer's resolution (three r187 leaves out scaleFactor
//   on WebGPU) and foveation, from the test options;
// - TSL versions of the old modules' few GLSL shaders (src/glsl-ports.js),
//   while the stand-in still uses them;
// - compileAsync makes everything the session will need: for the headset's
//   two eyes, and also what is hidden or out of view (prepareAhead below);
// - draw(scene, camera), what the shell shows a frame with: three's render, or
//   with ?direct=1 straight into the headset's layer (direct.js);
// - one final picture pass for each tone mapping, kept (keepOutputPasses);
// - shims for depth sensing, which three r187's WebGPU XR doesn't have.
import * as THREE from 'three/webgpu';
import { createRenderer } from '@sparkjsdev/radix';
import { pickBackend } from '../backend.js';
import { installGlslPorts } from '../glsl-ports.js';
import { completeWebGPUSessions } from './xr-webgpu.js';
import { createDirect } from './direct.js';

const xrScale = { value: 0.8 };

export async function createShellRenderer({ params, fb = 0.8, ffr = 1, antialias = false, multiview = false, straight = false }) {
  const pick = await pickBackend(params);
  const canvas = document.createElement('canvas');
  if (pick.backend === 'webgpu-gl') {
    canvas.getContext('webgl2', { alpha: true, depth: true, stencil: true, antialias, xrCompatible: true });
  }
  const renderer = await createRenderer({
    backend: pick.backend, canvas, xr: pick.xrModes.length > 0, directCanvas: false, antialias, multiview,
  });
  renderer.stencil = true; // read lazily: render targets and XR layers get one
  const isWebGPU = renderer.backend.isWebGPUBackend === true;
  installGlslPorts(renderer);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  setXrResolution(renderer, fb);
  renderer.xr.setFoveation(ffr);

  if (globalThis.XRGPUBinding && !XRGPUBinding.prototype.crispyScaled) {
    const make = XRGPUBinding.prototype.createProjectionLayer;
    XRGPUBinding.prototype.createProjectionLayer = function (init = {}) {
      return make.call(this, { ...init, scaleFactor: xrScale.value });
    };
    XRGPUBinding.prototype.crispyScaled = true;
  }
  if (renderer.xr._initWebGPUSession && !renderer.xr.crispyStencil) {
    const init = renderer.xr._initWebGPUSession.bind(renderer.xr);
    renderer.xr._initWebGPUSession = async (session) => {
      await init(session);
      // The layer has a stencil where three gives it depth: not while the
      // picture is made in the renderer's own buffer and only copied there.
      const layer = renderer.xr._xrRenderTarget;
      if (layer) Object.defineProperty(layer, 'stencilBuffer', { get: () => layer.depthBuffer, set() {} });
    };
    renderer.xr.crispyStencil = true;
  }
  completeWebGPUSessions(renderer);
  if (pick.xrModes.length) withHeadset.add(renderer);
  const direct = straight ? createDirect(renderer, { headset: withHeadset.has(renderer) }) : null;
  prepareAhead(renderer, direct);
  keepOutputPasses(renderer);
  renderer.xr.getDepthSensingMesh ??= () => null;
  renderer.xr.hasDepthSensing ??= () => false;
  const draw = direct ? direct.draw : (scene, camera) => renderer.render(scene, camera);
  return { renderer, pick, isWebGPU, draw };
}

// three r187 copies its own buffer to the screen or headset with one quad per
// buffer, and when the tone mapping changes it rebuilds that quad's shader and
// deletes the old one. The surf is tone mapped (ACES) and Jane's world isn't,
// so every switch between them made a new program on its first frame (found
// on WebGL2, Dec 27). Here each tone mapping (and colour space, and in or out
// of a session: three's own key) keeps a quad of its own, made once.
function keepOutputPasses(renderer) {
  if (typeof renderer._renderOutput !== 'function' || !renderer._nodes?.getOutputCacheKey || !renderer._renderOutputLayers) return;
  const quads = new WeakMap(); // buffer -> Map(three's output key -> quad)
  renderer._renderOutput = function (target) {
    const key = this._nodes.getOutputCacheKey();
    let byKey = quads.get(target);
    if (!byKey) quads.set(target, (byKey = new Map()));
    let quad = byKey.get(key);
    if (!quad) {
      quad = new THREE.QuadMesh(new THREE.NodeMaterial());
      quad.name = 'Output Color Transform';
      quad.material.name = 'outputColorTransform';
      quad.material.fragmentNode = this._nodes.getOutputNode(target.texture);
      byKey.set(key, quad);
    }
    // As three does: a clear here would clear its buffer, not the screen.
    const { autoClear } = this, xr = this.xr.enabled;
    this.autoClear = false;
    this.xr.enabled = false;
    try { this._renderOutputLayers(quad, target); } finally { this.autoClear = autoClear; this.xr.enabled = xr; }
  };
}

// Makes renderer.compileAsync(object, camera, scene) prepare all that the
// session will draw of `object`, so that nothing has to be made in the middle
// of the play, where each new shader stops the headset for a moment:
// - before a session, for the headset's two eyes (forSession);
// - all of it, also what is hidden or out of the camera's view, which three
//   leaves out. That is put back before the next frame;
// - one call after the other: two at a time get in each other's way in r187;
// - during a session (the games load while the player is with Jane), for the
//   buffer three draws in and not for the headset's layer, which it leaves
//   set between two frames;
// - with ?direct=1, the way direct.js draws;
// - what is drawn into a texture (a bake), for that texture and its camera:
//   set the render target, call compileAsync, set the target back, then await.
function prepareAhead(renderer, direct) {
  const compile = renderer.compileAsync.bind(renderer), { _beginPreCompile: begin, _finishPreCompile: finish } = renderer;
  const bakes = new WeakSet(); // render targets of bakes
  const isBake = (state) => bakes.has(state?.renderTarget);
  // It works in slices between the frames and puts back the target it found at
  // first. In a session that was the headset's layer: if the session ends
  // meanwhile, the page and the next session would be drawn into the old
  // layer, so nowhere. null is the output, whichever it is by then.
  renderer._beginPreCompile = function (state) {
    if (state.useFrameBufferTarget) state.outputRenderTarget = null;
    if (!isBake(state)) direct?.enter();
    begin.call(this, state);
  };
  renderer._finishPreCompile = function () {
    const state = this._precompilationState;
    finish.call(this);
    if (!isBake(state)) direct?.leave();
  };
  let last = Promise.resolve();
  renderer.compileAsync = (object, camera, ...more) => {
    const target = renderer.getRenderTarget();
    const bake = target !== null && target !== renderer.getOutputRenderTarget();
    if (bake) bakes.add(target);
    const run = () => {
      const was = [];
      const see = (o, shown) => {
        const on = shown && o.visible;
        was.push([o, o.visible, o.frustumCulled]);
        o.visible = o.isLight ? on : true; // which lights are on is part of a shader
        o.frustumCulled = false;
        for (const child of o.children) see(child, on);
      };
      see(object, true);
      const before = renderer.getRenderTarget(), { depth, stencil } = renderer;
      if (bake) {
        renderer.setRenderTarget(target);
        // three r187's compileAsync takes depth and stencil from the renderer,
        // where render() takes them from the target: a bake without them
        // (most) would be prepared with them and made again at its draw.
        renderer.depth = target.depthBuffer;
        renderer.stencil = target.stencilBuffer;
      } else {
        if (before === renderer.getOutputRenderTarget()) renderer.setRenderTarget(null);
        direct?.enter(more[0] ?? object);
      }
      const made = compile(object, bake ? camera : forSession(renderer, camera), ...more);
      if (bake) {
        renderer.setRenderTarget(before);
        renderer.depth = depth;
        renderer.stencil = stencil;
      } else direct?.leave();
      for (const [o, visible, culled] of was) { o.visible = visible; o.frustumCulled = culled; }
      return made;
    };
    const done = last.then(run);
    // The next one starts in a task of its own. three's slices await between
    // setting the renderer up for a compile and putting it back, so a caller
    // resumed in the same go (draw the bake now that it's prepared) would
    // find it still set up for the next compile: with ?direct=1 its context,
    // and the bake's shader would be made again for that.
    last = done.catch(() => direct?.reset()).then(nextTask);
    return done;
  };
}

// A task after the current one, without the timers' slowdown in a page that
// isn't shown (as during a headset session).
function nextTask() {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
    channel.port2.postMessage(null);
  });
}

// The camera to prepare for: where there is a headset, one with two eyes. In a
// session every shader takes its matrices from a list with one entry for each
// eye, so it isn't the shader of a flat page, and what was made for an ordinary
// camera would all be made again. (During a session three takes its own.)
const withHeadset = new WeakSet(); // renderers
const twoEyed = new WeakMap();     // one for each camera: the splats keep an order for every camera they see
export function forSession(renderer, camera) {
  if (!withHeadset.has(renderer) || renderer.xr.isPresenting || camera.isArrayCamera || !camera.isPerspectiveCamera) return camera;
  let both = twoEyed.get(camera);
  if (!both) {
    both = new THREE.ArrayCamera([0, 1].map(() => { const eye = new THREE.PerspectiveCamera(); eye.viewport = new THREE.Vector4(); return eye; }));
    both.add(...both.cameras);
    twoEyed.set(camera, both);
  }
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  both.cameras.forEach((eye, i) => {
    eye.copy(camera, false);
    eye.position.set(i ? 0.032 : -0.032, 0, 0);
    eye.quaternion.identity();
    eye.scale.setScalar(1);
    eye.viewport.set((i * size.x) / 2, 0, size.x / 2, size.y);
  });
  both.copy(camera, false);
  camera.updateWorldMatrix(true, false);
  camera.matrixWorld.decompose(both.position, both.quaternion, both.scale);
  both.updateMatrixWorld(true);
  return both;
}

// Resolution of the headset's picture, as a share of its native size. Takes
// effect at the next session.
export function setXrResolution(renderer, scale) {
  xrScale.value = scale;
  renderer.xr.setFramebufferScaleFactor(scale);
}

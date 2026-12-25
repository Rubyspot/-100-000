// ?direct=1 (a test option): the picture goes straight into the headset.
//
// Three draws the whole scene into a 16-bit buffer of its own and copies that
// to the headset's layer in a second pass over every pixel, which does the
// tone mapping and the sRGB encoding. With three's DirectRenderPipeline each
// material does both itself and draws into the layer: no second pass, no
// 16-bit blending (splats are nothing but blending), 45 MB less on a Quest 3
// at 80% resolution, and foveation right on the layer. What is see-through
// then mixes in sRGB: the splats as they were trained, additive glows weaker.
//
// The tone mapping is part of every shader then. So each kind has a pipeline
// of its own, as one that changes it makes all its shaders again, and shaders
// made ahead must know which world they are for (setToneMapping).
import * as THREE from 'three/webgpu';

const toneMappings = new WeakMap(); // by scene

// The tone mapping this scene is going to be shown with, if not none.
export function setToneMapping(scene, toneMapping = THREE.NoToneMapping) { toneMappings.set(scene, toneMapping); }

export function createDirect(renderer, { headset = false } = {}) {
  // Nothing needs three's own buffer now. It would still be made for the
  // foveation, and a WebGPU layer has a depth buffer only without it.
  Object.defineProperty(renderer, 'needsFrameBufferTarget', { get: () => false });

  const pipelines = new Map(); // by tone mapping
  function pipelineFor(toneMapping) {
    let pipeline = pipelines.get(toneMapping);
    if (!pipeline) pipelines.set(toneMapping, pipeline = new THREE.DirectRenderPipeline(renderer));
    return pipeline;
  }

  // On WebGPU what is made ahead also depends on the format it draws in: here
  // is a target like the headset's layer, which doesn't exist before a session.
  const layer = headset && renderer.backend.isWebGPUBackend ? layerLike(renderer) : null;

  // What the pipeline sets while it draws, for three's compileAsync, which
  // doesn't know of it and works in slices between the frames.
  let context = null, was = null, depth = 0;
  function set(state) {
    [renderer.contextNode, renderer.toneMapping, renderer.outputColorSpace] = state;
    renderer.setOutputRenderTarget(state[3]);
  }
  const direct = {
    draw(scene, camera) { pipelineFor(renderer.toneMapping).render(scene, camera); },
    // scene: the world this is for; without one, as last time.
    enter(scene) {
      if (scene) {
        const shown = renderer.toneMapping;
        renderer.toneMapping = toneMappings.get(scene) ?? THREE.NoToneMapping;
        const pipeline = pipelineFor(renderer.toneMapping);
        pipeline._update(); // makes its context, once
        context = pipeline._contextNode;
        renderer.toneMapping = shown;
      }
      if (depth++) return;
      const output = renderer.getOutputRenderTarget();
      was = [renderer.contextNode, renderer.toneMapping, renderer.outputColorSpace, output];
      set([context, THREE.NoToneMapping, THREE.ColorManagement.workingColorSpace, renderer.xr.isPresenting ? output : layer]);
    },
    leave() { if (depth && !--depth) set(was); },
    // After an error in the middle.
    reset() { if (depth) { depth = 1; direct.leave(); } },
  };
  return direct;
}

function layerLike(renderer) {
  const target = new THREE.RenderTarget(4, 4, { depth: 2, depthBuffer: true, stencilBuffer: true, useArrayDepthTexture: true });
  target.texture.isArrayTexture = true;
  renderer._textures.updateRenderTarget(target);
  renderer.backend.get(target.texture).format = renderer.backend.utils.getPreferredCanvasFormat();
  return target;
}

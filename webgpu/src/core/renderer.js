// The one renderer of the WebGPU experience: three r187's WebGPURenderer
// (made by Spark Radix, so its splats can share it), on WebGPU where the page
// can also run it in the headset, else on three's WebGL2 backend
// (src/backend.js picks; ?gpu=webgpu|webgl forces).
//
// What is set up here for every module:
// - a stencil buffer on both backends (the portal is a stencil mask): the
//   WebGL2 canvas gets its context first, with stencil; on WebGPU the XR
//   layer's depth target is patched to have one;
// - the XR projection layer's resolution (three r187 leaves out scaleFactor
//   on WebGPU) and foveation, from the test options;
// - TSL versions of the old modules' few GLSL shaders (src/glsl-ports.js),
//   while the stand-in still uses them;
// - shims for depth sensing, which three r187's WebGPU XR doesn't have.
import * as THREE from 'three/webgpu';
import { createRenderer } from '@sparkjsdev/radix';
import { pickBackend } from '../backend.js';
import { installGlslPorts } from '../glsl-ports.js';

const xrScale = { value: 0.8 };

export async function createShellRenderer({ params, fb = 0.8, ffr = 1, antialias = false, multiview = false }) {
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
      if (renderer.xr._xrRenderTarget) renderer.xr._xrRenderTarget.stencilBuffer = true;
    };
    renderer.xr.crispyStencil = true;
  }
  renderer.xr.getDepthSensingMesh ??= () => null;
  renderer.xr.hasDepthSensing ??= () => false;
  return { renderer, pick, isWebGPU };
}

// Resolution of the headset's picture, as a share of its native size. Takes
// effect at the next session.
export function setXrResolution(renderer, scale) {
  xrScale.value = scale;
  renderer.xr.setFramebufferScaleFactor(scale);
}

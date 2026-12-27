// Picks the graphics backend before the renderer is made.
//
// The whole app is written once, in three.js's node system (TSL), and runs on
// either backend of three's WebGPURenderer:
// - "webgpu": real WebGPU, with compute shaders. Splats are sorted on the GPU
//   and the money rain is simulated on the GPU.
// - "webgpu-gl": three's WebGL2 backend, for browsers or headsets without
//   WebGPU, or without WebGPU inside WebXR (the XRGPUBinding API).
//
// A headset needs WebGPU *in XR*, which is newer than WebGPU itself: Quest
// Browser has had WebGPU for a while and added it to WebXR in late 2026. When
// the page can enter XR but XRGPUBinding is missing, WebGL2 is the safe pick,
// since the backend can't change once the renderer exists.
//
// ?gpu=webgpu or ?gpu=webgl forces one (for tests on the headset).

export async function pickBackend(params) {
  const forced = (params.get('gpu') || '').toLowerCase();
  const xrModes = await supportedXrModes();
  const hasWebGPU = !!navigator.gpu && !!(await navigator.gpu.requestAdapter().catch(() => null));
  const hasXrGpu = typeof globalThis.XRGPUBinding !== 'undefined';

  let backend;
  let why;
  if (forced === 'webgl' || forced === 'gl') {
    backend = 'webgpu-gl'; why = 'forced by ?gpu=webgl';
  } else if (forced === 'webgpu') {
    backend = hasWebGPU ? 'webgpu' : 'webgpu-gl';
    why = hasWebGPU ? 'forced by ?gpu=webgpu' : 'no WebGPU here, so WebGL2';
  } else if (!hasWebGPU) {
    backend = 'webgpu-gl'; why = 'this browser has no WebGPU';
  } else if (xrModes.length && !hasXrGpu) {
    backend = 'webgpu-gl'; why = 'WebGPU is here, but not inside WebXR yet';
  } else if (xrModes.length) {
    // On hold (Dec 25): WebGPU sessions draw since core/xr-webgpu.js (three
    // r187 recorded each eye in a render bundle, which can't set the stencil
    // reference the portal needs), but only an emulator has run them, and
    // three foveates its own buffer only on WebGL2, so WebGPU may be slower
    // on a Quest. Headsets get WebGL2 until a real one has measured
    // ?gpu=webgpu, which still tries WebGPU.
    backend = 'webgpu-gl'; why = 'WebGL2 in headsets until WebGPU is measured on one';
  } else {
    backend = 'webgpu'; why = xrModes.length ? 'WebGPU in WebXR' : 'WebGPU';
  }
  return { backend, why, xrModes, hasWebGPU, hasXrGpu };
}

async function supportedXrModes() {
  if (!navigator.xr) return [];
  const modes = [];
  for (const mode of ['immersive-ar', 'immersive-vr']) {
    if (await navigator.xr.isSessionSupported(mode).catch(() => false)) modes.push(mode);
  }
  return modes;
}

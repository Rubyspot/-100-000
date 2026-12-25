// One set of loaders for every module, so the Basis transcoder and the Draco
// decoder start once (each runs in its own workers) and KTX2 picks the
// compressed formats the headset supports.
//
//   import { gltfLoader, ktx2Loader } from '../core/loaders.js';
//   const gltf = await gltfLoader(renderer).loadAsync(new URL('../../assets/gull/gull.glb', import.meta.url).href);
//
// The shell passes the same objects as ctx.loaders.gltf and ctx.loaders.ktx2.
// Call them after `await renderer.init()` (KTX2 asks the renderer which
// formats it has).
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const LIBS = new URL('../../vendor/three/addons/libs/', import.meta.url).href;
let ktx2 = null, draco = null, gltf = null;

export function ktx2Loader(renderer) {
  if (!ktx2) {
    ktx2 = new KTX2Loader().setTranscoderPath(`${LIBS}basis/`).setWorkerLimit(2);
    ktx2.detectSupport(renderer);
  }
  return ktx2;
}

export function dracoLoader() {
  if (!draco) draco = new DRACOLoader().setDecoderPath(`${LIBS}draco/gltf/`).setWorkerLimit(2);
  return draco;
}

// A GLTFLoader with KTX2, Meshopt and Draco set up. Shared: don't change its
// path or resource path; make your own GLTFLoader for that.
export function gltfLoader(renderer) {
  if (!gltf) {
    gltf = new GLTFLoader();
    gltf.setKTX2Loader(ktx2Loader(renderer));
    gltf.setMeshoptDecoder(MeshoptDecoder);
    gltf.setDRACOLoader(dracoLoader());
  }
  return gltf;
}

export function disposeLoaders() {
  ktx2?.dispose();
  draco?.dispose();
  ktx2 = draco = gltf = null;
}

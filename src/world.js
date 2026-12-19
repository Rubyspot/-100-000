// The room scan and splat Jane, drawn by Spark Radix.
//
// Radix sorts the splats of every object together and draws them in one call.
// On WebGPU the sort runs on the GPU every frame; in XR it projects and sorts
// once for both eyes. On the WebGL2 backend it sorts on a worker instead.
//
// Placement is the same as the submitted build (main.js there): the scans are
// stored y-down with the floor at y = 0, so they are flipped upright, and the
// room is turned so the end of the old flight (1.4 m short of the coffee
// table, looking at it) is the origin, facing -z.
//
// The splat files can be swapped while running (setSizes), to compare splat
// counts without leaving the headset. Only the files on show stay on the GPU.

import * as THREE from 'three/webgpu';
import { GpuArrays, SplatCollection, SplatRenderer, loadSplats } from '@sparkjsdev/radix';
import { ROOM_SIZES, JANE_SIZES } from './options.js';

// Room scan landmarks, as (x, z) in the scan's own coordinates.
const ENTRANCE = new THREE.Vector2(2.25, 0.2);
const TABLE = new THREE.Vector2(-0.47, -3.0);
const STOP = 1.4;
const FLY_DIR = new THREE.Vector2().subVectors(TABLE, ENTRANCE).normalize();
export const ARRIVAL = TABLE.clone().addScaledVector(FLY_DIR, -STOP);
const JANE_SPOT = new THREE.Vector2(-0.68, -1.93);
const FLOOR_LIFT = 0.07; // the scan's floor sits 7 cm low

// Measured on the files in the old build (jane/splat-jane.js): scan height
// feet to head, feet height and the body's vertical axis, in scan units. The
// cuts of one scan share its numbers.
const JANE_FIT = {
  sing: { height: 1.80, feetY: -0.065, cx: -0.098, cz: -0.193 },
  surf: { height: 1.634, feetY: -0.065, cx: -0.003, cz: -0.19 },
  heart: { height: 1.80, feetY: -0.066, cx: -0.105, cz: -0.188 },
};
export const POSES = ['sing', 'surf', 'heart'];
const JANE_HEIGHT = 1.75;

export async function createWorld({ renderer, assetBase = './assets/', sizes, splatParams = {}, onProgress }) {
  const root = new THREE.Group();
  root.name = 'world';
  const align = new THREE.Group();
  align.quaternion.setFromUnitVectors(new THREE.Vector3(FLY_DIR.x, 0, -FLY_DIR.y), new THREE.Vector3(0, 0, -1));
  root.add(align);
  const scan = new THREE.Group();
  scan.position.set(-ARRIVAL.x, 0, ARRIVAL.y); // scan (x, z) is (x, -z) here
  align.add(scan);

  const roomAnchor = new THREE.Object3D();
  roomAnchor.rotation.x = Math.PI;
  roomAnchor.position.y = FLOOR_LIFT;
  scan.add(roomAnchor);

  // A plain dark floor under the scan's own (Ilia, Nov 18), so the outside
  // picture doesn't show through where the scanned floor is thin.
  const underFloor = new THREE.Mesh(new THREE.PlaneGeometry(5.3, 12.98), new THREE.MeshBasicNodeMaterial({ color: 0x22170c }));
  underFloor.rotation.x = -Math.PI / 2;
  underFloor.position.set(-0.76, -0.005, -0.26);
  scan.add(underFloor);

  // Jane stands at her spot, turned toward the player.
  const janeRoot = new THREE.Group();
  janeRoot.position.set(JANE_SPOT.x, 0, -JANE_SPOT.y);
  janeRoot.rotation.y = Math.atan2(ARRIVAL.x - JANE_SPOT.x, -ARRIVAL.y + JANE_SPOT.y);
  scan.add(janeRoot);
  const janeAnchors = Object.fromEntries(POSES.map((pose) => {
    const s = JANE_FIT[pose];
    const anchor = new THREE.Object3D();
    const k = JANE_HEIGHT / s.height;
    anchor.rotation.x = Math.PI;
    anchor.scale.setScalar(k);
    anchor.position.set(-s.cx * k, s.feetY * k, s.cz * k);
    janeRoot.add(anchor);
    return [pose, anchor];
  }));

  // url -> Promise<item>, item = { url, arrays, count, refs }. An item is
  // freed from the GPU once it's no longer on show and Radix has released
  // every collection object made from it (on WebGL2 the drawn order can lag a
  // few frames behind the newest collection, so it can't go at once).
  const cache = new Map();
  const items = new Map(); // url -> item, for loaded ones
  const load = (file, progress) => {
    const url = assetBase + file;
    if (!cache.has(url)) {
      cache.set(url, loadSplats(url, { onProgress: (f) => progress?.(typeof f === 'number' ? f : 0) })
        .then((data) => {
          const item = { url, arrays: GpuArrays.fromData(renderer, data), count: data.count, refs: 0 };
          items.set(url, item);
          return item;
        })
        .catch((err) => { cache.delete(url); throw err; }));
    }
    return cache.get(url);
  };
  const isCurrent = (item) => item === state.roomItem || item === state.janeItem;
  function freeUnused() {
    if (pending) return;
    for (const item of items.values()) {
      if (item.refs > 0 || isCurrent(item)) continue;
      items.delete(item.url);
      cache.delete(item.url);
      item.arrays.dispose();
    }
  }
  function objectFor(item, anchor) {
    item.refs++;
    let released = false;
    return SplatCollection.arrays(item.arrays, {
      matrixWorld: () => anchor.matrixWorld,
      release: () => {
        if (released) return;
        released = true;
        item.refs--;
        freeUnused();
      },
    });
  }

  const splats = new SplatRenderer({
    renderer,
    collection: SplatCollection.EMPTY,
    params: { maxStdDev: splatParams.maxStdDev ?? 2.4 },
    // The submitted build's Spark settings: blur 0.1 for Ilia's anti-aliased
    // Postshot scans, a tighter clip, no specks under half a pixel and no
    // splat wider than 256 px.
    objectParams: { blurAmount: 0.1, clipXY: 1.2, minPixelRadius: 0.5, maxPixelRadius: 256 },
  });
  splats.frustumCulled = false;
  root.add(splats);

  const state = { room: null, jane: null, pose: POSES[0], roomItem: null, janeItem: null };
  let token = 0;   // the latest request wins
  let pending = 0; // requests still loading

  function show() {
    const objects = [];
    if (state.roomItem) objects.push(objectFor(state.roomItem, roomAnchor));
    if (state.janeItem) objects.push(objectFor(state.janeItem, janeAnchors[state.pose]));
    splats.collection = new SplatCollection(objects);
    freeUnused();
  }

  async function request(apply, ...files) {
    const my = ++token;
    pending++;
    try {
      const items = await Promise.all(files);
      if (my !== token) return false;
      apply(...items);
      return true;
    } finally {
      pending--;
      if (my === token) show();
    }
  }

  // Loads a room size and a Jane size, then shows them together.
  function setSizes({ room, jane }, progress) {
    const parts = [0, 0];
    const report = () => progress?.((parts[0] * 3 + parts[1]) / 4);
    return request((roomItem, janeItem) => Object.assign(state, { room, jane, roomItem, janeItem }),
      load(ROOM_SIZES[room].file, (f) => { parts[0] = f; report(); }),
      load(JANE_SIZES[jane][state.pose], (f) => { parts[1] = f; report(); }));
  }

  // Jane's next pose, at the current size.
  async function nextPose() {
    const pose = POSES[(POSES.indexOf(state.pose) + 1) % POSES.length];
    await request((janeItem) => Object.assign(state, { pose, janeItem }), load(JANE_SIZES[state.jane][pose]));
    return state.pose;
  }

  await setSizes(sizes, onProgress);

  return {
    root,
    splats,
    setSizes,
    nextPose,
    get pose() { return state.pose; },
    get loading() { return pending > 0; },
    get sizes() { return { room: state.room, jane: state.jane }; },
    get roomCount() { return state.roomItem?.count ?? 0; },
    get janeCount() { return state.janeItem?.count ?? 0; },
    get splatCount() { return (state.roomItem?.count ?? 0) + (state.janeItem?.count ?? 0); },
    setStdDev(v) { splats.params.maxStdDev = v; },
  };
}

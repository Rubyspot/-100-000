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

import * as THREE from 'three/webgpu';
import { GpuArrays, SplatCollection, SplatRenderer, loadSplats } from '@sparkjsdev/radix';

// Room scan landmarks, as (x, z) in the scan's own coordinates.
const ENTRANCE = new THREE.Vector2(2.25, 0.2);
const TABLE = new THREE.Vector2(-0.47, -3.0);
const STOP = 1.4;
const FLY_DIR = new THREE.Vector2().subVectors(TABLE, ENTRANCE).normalize();
export const ARRIVAL = TABLE.clone().addScaledVector(FLY_DIR, -STOP);
const JANE_SPOT = new THREE.Vector2(-0.68, -1.93);
const FLOOR_LIFT = 0.07; // the scan's floor sits 7 cm low

// Measured on the files in the old build (jane/splat-jane.js): scan height
// feet to head, feet height and the body's vertical axis, in scan units.
export const JANE_SCANS = {
  sing: { url: './assets/jane/sing-150k.spz', height: 1.80, feetY: -0.065, cx: -0.098, cz: -0.193 },
  surf: { url: './assets/jane/surf-150k.spz', height: 1.634, feetY: -0.065, cx: -0.003, cz: -0.19 },
  heart: { url: './assets/jane/heart-150k.spz', height: 1.80, feetY: -0.066, cx: -0.105, cz: -0.188 },
};
const JANE_HEIGHT = 1.75;

export async function createWorld({ renderer, roomUrl = './assets/room-400k.spz', poses = ['sing', 'surf', 'heart'], onProgress }) {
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

  const files = [roomUrl, ...poses.map((p) => JANE_SCANS[p].url)];
  const loaded = new Array(files.length).fill(0);
  const report = () => onProgress?.(loaded.reduce((a, b) => a + b, 0) / files.length);
  const datas = await Promise.all(files.map((url, k) => loadSplats(url, {
    onProgress: (f) => { loaded[k] = typeof f === 'number' ? f : 0; report(); },
  })));

  const roomObject = SplatCollection.arrays(GpuArrays.fromData(renderer, datas[0]), { matrixWorld: () => roomAnchor.matrixWorld });
  const janeObjects = poses.map((name, k) => {
    const s = JANE_SCANS[name];
    const anchor = new THREE.Object3D();
    const kk = JANE_HEIGHT / s.height;
    anchor.rotation.x = Math.PI;
    anchor.scale.setScalar(kk);
    anchor.position.set(-s.cx * kk, s.feetY * kk, s.cz * kk);
    janeRoot.add(anchor);
    return SplatCollection.arrays(GpuArrays.fromData(renderer, datas[k + 1]), { matrixWorld: () => anchor.matrixWorld });
  });

  const splats = new SplatRenderer({ renderer, collection: new SplatCollection([roomObject, janeObjects[0]]) });
  splats.frustumCulled = false;
  root.add(splats);

  let pose = 0;
  return {
    root,
    splats,
    // Splats on screen: the room and one pose of Jane.
    splatCount: datas[0].count + datas[1].count,
    poses,
    get pose() { return poses[pose]; },
    // Switch Jane to the next pose (the particle swirl comes in a later step).
    nextPose() {
      pose = (pose + 1) % janeObjects.length;
      splats.collection = new SplatCollection([roomObject, janeObjects[pose]]);
      return poses[pose];
    },
  };
}

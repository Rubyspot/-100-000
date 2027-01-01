// The stand-in room for headsets without passthrough (Apple Vision Pro's
// Safari) and for a flat screen: the page draws it (fakeRoom in main.js); this
// gives the scan its surfaces, so everything else is the same as in mixed
// reality. The portal opens on the wall in front of the player.
import * as THREE from 'three';

const HIGH = 2.6, HALF = 3, WALL = 2.9; // metres: the box, and its front wall from the player (2.4 until Ilia, Jan 1 2027: portal half a metre back)

export function createQuietRoom({ parent }) {
  const group = new THREE.Group();
  group.name = 'opening-quiet-room';
  parent.add(group);
  let on = false;
  return {
    group, level: { value: 1 }, here: false, wall: WALL, half: HALF, high: HIGH,
    load: () => Promise.resolve(),
    surfaces(scan) {
      group.updateMatrix();
      const mid = HALF - WALL;
      const add = (name, label, x, y, z, rx, rz, w, d) => {
        const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)).setPosition(x, y, z).premultiply(group.matrix);
        scan.addVirtual(name, m, [-w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2], label);
      };
      add('front', 'wall', 0, HIGH / 2, -WALL, Math.PI / 2, 0, HALF * 2, HIGH);
      add('left', 'wall', -HALF, HIGH / 2, mid, 0, -Math.PI / 2, HIGH, HALF * 2);
      add('right', 'wall', HALF, HIGH / 2, mid, 0, Math.PI / 2, HIGH, HALF * 2);
      add('floor', 'floor', 0, 0, mid, 0, 0, HALF * 2, HALF * 2);
      add('ceiling', 'ceiling', 0, HIGH, mid, Math.PI, 0, HALF * 2, HALF * 2);
    },
    // Turned so its front wall is straight ahead of the player.
    place(eye, ahead) {
      group.position.set(eye.x, 0, eye.z);
      group.rotation.set(0, Math.atan2(-ahead.x, -ahead.z), 0);
      group.updateMatrixWorld(true);
    },
    update() {},
    set visible(v) { on = v; }, get visible() { return on; },
    dispose() { parent.remove(group); },
  };
}

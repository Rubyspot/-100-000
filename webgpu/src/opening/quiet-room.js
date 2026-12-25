// The room for headsets without passthrough (Apple Vision Pro's Safari, and a
// flat screen): a quiet evening room with a wall in front of the player, for
// the portal to open on. It stands where the real room would, moves with the
// player like the real one, and gives the scan its surfaces, so everything
// else is the same as in mixed reality.
//
// Nothing is loaded: plaster, floorboards and the light on them are worked
// out in the shader. The light is soft and low, so the portal's gold is what
// lights the place.
import * as THREE from 'three/webgpu';
import {
  Fn, abs, clamp, dot, exp, float, floor, fract, hash, length, max, mix, normalize, positionGeometry, sin, smoothstep, step, uniform, varying, vec2, vec3,
} from 'three/tsl';

const HIGH = 2.75;                         // metres
const WALL = 2.2;                          // the front wall, from the player
const HALF = { x: 2.6, back: 3.2 };        // side walls, and the wall behind

export function createQuietRoom({ parent, portal, light }) {
  const group = new THREE.Group();
  group.name = 'opening-quiet-room';
  group.visible = false;
  parent.add(group);
  const level = uniform(1);

  // Smooth noise from the positions, no textures.
  const noise = Fn(([p]) => {
    const i = floor(p), f = fract(p), k = f.mul(f).mul(float(3).sub(f.mul(2)));
    const h = (x, y) => hash(i.x.add(x).add(i.y.add(y).mul(157)).add(50000));
    return mix(mix(h(0, 0), h(1, 0), k.x), mix(h(0, 1), h(1, 1), k.x), k.y);
  });

  const material = (kind) => {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, toneMapped: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc });
    const p = varying(positionGeometry, `vQuiet${kind}`); // the room's own space
    // Where on the wall or the floor, and which way it faces.
    const at = kind === 'floor' || kind === 'ceiling' ? p.xz : kind === 'side' ? p.zy : p.xy;
    const n = kind === 'floor' ? vec3(0, 1, 0) : kind === 'ceiling' ? vec3(0, -1, 0) : kind === 'side' ? vec3(p.x.sign().negate(), 0, 0) : vec3(0, 0, p.z.sign().negate());
    let paint;
    if (kind === 'floor') {
      // Oak boards, 14 cm wide, each its own tone, with a fine dark joint.
      const across = at.x.div(0.14), board = floor(across);
      const along = at.y.add(hash(board.add(900)).mul(1.9)).div(1.9), piece = floor(along);
      const tone = hash(board.mul(31).add(piece).add(700));
      const grain = noise(vec2(at.x.mul(95), at.y.mul(3.2)).add(tone.mul(40))).mul(0.6).add(noise(vec2(at.x.mul(230), at.y.mul(9))).mul(0.4));
      const joint = smoothstep(0, 0.018, fract(across).min(float(1).sub(fract(across)))).mul(smoothstep(0, 0.0014, fract(along).min(float(1).sub(fract(along)))));
      paint = mix(vec3(0.155, 0.093, 0.052), vec3(0.235, 0.150, 0.088), tone.mul(0.7).add(grain.mul(0.3))).mul(grain.mul(0.25).add(0.86)).mul(joint.mul(0.6).add(0.4));
    } else {
      const rough = noise(at.mul(7)).mul(0.5).add(noise(at.mul(31)).mul(0.3)).add(noise(at.mul(120)).mul(0.2));
      const base = kind === 'ceiling' ? vec3(0.30, 0.285, 0.27) : vec3(0.265, 0.225, 0.205);
      paint = base.mul(rough.mul(0.10).add(0.95));
      if (kind !== 'ceiling') {
        // A skirting board, 9 cm.
        const skirt = step(p.y, 0.09), line = smoothstep(0.0, 0.006, abs(p.y.sub(0.09)));
        paint = mix(paint, vec3(0.33, 0.30, 0.28), skirt).mul(line.mul(0.5).add(0.5));
      }
    }
    // Two soft lamps behind the player, and corners that go dark.
    const lamp = (x, y, z, power, tint) => {
      const L = vec3(x, y, z).sub(p), d2 = dot(L, L);
      return vec3(...tint).mul(max(dot(normalize(L), n), 0).mul(0.75).add(0.25)).mul(power).div(d2.add(1.1));
    };
    const corner = (d, k) => float(1).sub(exp(d.div(-k)).mul(0.45));
    let shut = float(1);
    if (kind !== 'side') shut = shut.mul(corner(float(HALF.x).sub(abs(p.x)), 0.32));
    if (kind !== 'front') shut = shut.mul(corner(p.z.add(WALL), 0.32)).mul(corner(float(HALF.back).sub(p.z), 0.32));
    if (kind !== 'floor') shut = shut.mul(corner(p.y, 0.26));
    if (kind !== 'ceiling') shut = shut.mul(corner(float(HIGH).sub(p.y), 0.30));
    const sun = lamp(-1.7, 1.9, 1.6, 3.1, [1.0, 0.80, 0.60]).add(lamp(1.9, 1.5, 0.4, 1.9, [1.0, 0.72, 0.62])).add(vec3(0.16, 0.17, 0.22));
    m.colorNode = paint.mul(sun).mul(shut).mul(level);
    return m;
  };

  const add = (geometry, kind) => {
    const mesh = new THREE.Mesh(geometry, material(kind));
    mesh.renderOrder = -99.5; // after the hole's mask, before the wall's depth round it (portal.js)
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };
  const deep = WALL + HALF.back, mid = (HALF.back - WALL) / 2;
  add(new THREE.PlaneGeometry(HALF.x * 2, deep).rotateX(-Math.PI / 2).translate(0, 0, mid), 'floor');
  add(new THREE.PlaneGeometry(HALF.x * 2, deep).rotateX(Math.PI / 2).translate(0, HIGH, mid), 'ceiling');
  const front = new THREE.PlaneGeometry(HALF.x * 2, HIGH).translate(0, HIGH / 2, -WALL);
  const back = new THREE.PlaneGeometry(HALF.x * 2, HIGH).rotateY(Math.PI).translate(0, HIGH / 2, HALF.back);
  add(merge(front, back), 'front');
  const left = new THREE.PlaneGeometry(deep, HIGH).rotateY(Math.PI / 2).translate(-HALF.x, HIGH / 2, mid);
  const right = new THREE.PlaneGeometry(deep, HIGH).rotateY(-Math.PI / 2).translate(HALF.x, HIGH / 2, mid);
  add(merge(left, right), 'side');

  // Its surfaces for the scan, in the opening's space.
  function surfaces(scan) {
    group.updateMatrix();
    const place = (x, y, z, rx, rz, w, d) => {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)).setPosition(x, y, z).premultiply(group.matrix);
      return [m, [-w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2]];
    };
    scan.addVirtual('front', ...place(0, HIGH / 2, -WALL, Math.PI / 2, 0, HALF.x * 2, HIGH), 'wall');
    scan.addVirtual('left', ...place(-HALF.x, HIGH / 2, mid, 0, -Math.PI / 2, HIGH, deep), 'wall');
    scan.addVirtual('right', ...place(HALF.x, HIGH / 2, mid, 0, Math.PI / 2, HIGH, deep), 'wall');
    scan.addVirtual('floor', ...place(0, 0, mid, 0, 0, HALF.x * 2, deep), 'floor');
  }

  return {
    group, surfaces, level,
    // Turned so its front wall is straight ahead of the player.
    place(eye, ahead) {
      group.position.set(eye.x, 0, eye.z);
      group.rotation.set(0, Math.atan2(-ahead.x, -ahead.z), 0);
      group.updateMatrixWorld(true);
    },
    set visible(on) { group.visible = on; },
    get visible() { return group.visible; },
    dispose() { parent.remove(group); group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); },
  };
}

function merge(a, b) {
  const g = new THREE.BufferGeometry(), n = a.attributes.position.count;
  const pos = new Float32Array([...a.attributes.position.array, ...b.attributes.position.array]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex([...a.index.array, ...[...b.index.array].map((i) => i + n)]);
  return g;
}

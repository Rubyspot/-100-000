// The room for headsets without passthrough (Apple Vision Pro's Safari) and
// for a flat screen: a living room in the evening, with a free wall in front
// of the player for the portal to open on. It stands where the real room
// would, moves with the player like the real one, and gives the scan its
// surfaces, so everything else is the same as in mixed reality.
//
// Modelled and lit in Blender (assets/opening/make-room.py). The walls and
// the floor are tiled plaster and oak under a baked light map; the furniture
// is one mesh with one picture, light and all. Added here: the portal's gold
// light on everything, its reflection in the floor, and the lamps going down.
// Three draws, 25,000 triangles, 1.8 MB, loaded only where it is needed.
import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, dFdx, dFdy, dot, exp, faceDirection, float, length, max, min, normalWorld, normalize, positionGeometry, positionWorld, pow, select, sin, smoothstep, texture, uniform, uv, varying, vec2, vec3,
} from 'three/tsl';

const HIGH = 2.75;                         // metres
const WALL = 2.2;                          // the front wall, from the player
const HALF = { x: 2.6, back: 3.2 };        // side walls, and the wall behind
const GOLD_LIGHT = vec3(1.0, 0.52, 0.17);  // as on the real room's surfaces
const SHOW_SEC = 0.7;                      // how it fades in, if it comes late

export function createQuietRoom({ parent, portal, renderer, assets }) {
  const group = new THREE.Group();
  group.name = 'opening-quiet-room';
  group.visible = false;
  parent.add(group);
  const p = portal.uniforms;
  // The lamps and the window, 0..1; the portal's light; how much of it shows.
  const level = uniform(1), gold = uniform(0), shown = uniform(0);
  const pictures = [];
  let loading = null, here = false, shapes = null; // shapes: the furniture for the ripple

  // ---------- light ----------

  // The light of the ring of sparks at a point, on a surface that faces n.
  const golden = (at, n) => {
    const L = p.center.sub(at).toVar(), l = normalize(L);
    const facing = max(dot(n, l).mul(0.85).add(0.15), 0);
    const ahead = smoothstep(-0.05, 0.3, dot(l.negate(), p.normal)); // only to its front
    const flick = sin(p.time.mul(11.3).add(at.x.mul(2))).mul(sin(p.time.mul(7.1).add(at.z.mul(3)))).mul(0.09).add(0.95);
    return GOLD_LIGHT.mul(facing.mul(ahead).mul(flick).mul(gold).div(dot(L, L).add(0.35)));
  };
  // The portal in the varnish of the floor: where the reflected look meets
  // the portal's plane, the ring and what is in it, blurred by the distance.
  const mirrored = (at) => {
    const V = normalize(at.sub(cameraPosition)).toVar(), R = vec3(V.x, V.y.negate(), V.z);
    const run = dot(p.center.sub(at), p.normal).div(min(dot(R, p.normal), -0.02)).toVar();
    const blur = run.mul(0.13).add(0.03).toVar();
    const off = length(at.add(R.mul(run)).sub(p.center)).sub(p.radius.mul(p.hole)).div(blur).toVar();
    const ring = exp(off.mul(off).negate()).mul(0.38).div(blur);
    const world = smoothstep(1, -1, off).mul(p.hole).mul(0.7);
    const fresnel = pow(float(1).add(V.y), 5).mul(0.96).add(0.04);
    return GOLD_LIGHT.mul(ring).add(vec3(0.62, 0.36, 0.20).mul(world)).mul(fresnel).mul(gold).mul(smoothstep(0, 0.1, run));
  };
  // From light to the screen: the curve that the furniture's picture has.
  const show = (light) => float(1).sub(exp(light.negate())).mul(shown);

  const material = (colorNode, side = THREE.FrontSide) => {
    const m = new THREE.MeshBasicNodeMaterial({ side, fog: false, toneMapped: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc });
    m.colorNode = colorNode;
    return m;
  };

  // ---------- its files ----------

  const picture = async (name, { flip = false, tiles = false, sharp = 4 } = {}) => {
    const t = await new THREE.TextureLoader().loadAsync(new URL(name, assets).href);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = flip;
    if (tiles) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(sharp, renderer.getMaxAnisotropy?.() ?? 1);
    pictures.push(t);
    return t;
  };

  async function build() {
    const [{ EXRLoader }, { gltfLoader }] = await Promise.all([import('three/addons/loaders/EXRLoader.js'), import('../core/loaders.js')]);
    const light = async (name) => { const t = await new EXRLoader().loadAsync(new URL(name, assets).href); pictures.push(t); return t; };
    const [gltf, lamps, shine, wood, plaster, furniture, paint] = await Promise.all([
      gltfLoader(renderer).loadAsync(new URL('room.glb', assets).href),
      light('room-light.exr'), light('room-shine.exr'),
      picture('room-wood.jpg', { tiles: true, flip: true, sharp: 8 }), picture('room-plaster.jpg', { tiles: true, flip: true }),
      picture('room-things.jpg'), picture('room-paint.jpg'),
    ]);
    const mesh = {};
    gltf.scene.traverse((o) => { if (o.isMesh) mesh[o.name] = o; });
    const at = positionWorld, here_ = positionGeometry; // the second in the room's own space
    const baked = texture(lamps, vec2(uv().x, float(1).sub(uv().y))).rgb.mul(level); // EXR pictures come bottom row first

    // The floor, as it was laid in Blender: 2 m to a picture of boards.
    const metres = vec2(here_.x.add(HALF.x), float(HALF.back).sub(here_.z));
    const boards = texture(wood, metres.div(2)).rgb.toVar();
    const varnish = smoothstep(0.012, 0.07, boards.g); // none in the joints
    const mirror = texture(shine, metres.div(vec2(HALF.x * 2, HALF.back + WALL))).rgb.mul(level);
    mesh.floor.material = material(show(boards.mul(baked.add(golden(at, vec3(0, 1, 0)))).add(mirror.add(mirrored(at)).mul(varnish))));

    const n = normalWorld;
    const wall = texture(plaster, vec2(here_.x.add(here_.z), here_.y).div(2.6)).rgb;
    mesh.walls.material = material(show(select(n.y.lessThan(-0.5), vec3(0.72, 0.69, 0.64), wall).mul(baked.add(golden(at, n)))));

    // The furniture's picture is what the screen shows: 1 - exp(-light).
    // Read finely, and inside the triangle (centroid): on an edge seen from
    // the side, what lies next to it in the picture would glitter.
    const spot = varying(uv()).setInterpolation(THREE.InterpolationSamplingType.PERSPECTIVE, THREE.InterpolationSamplingMode.CENTROID);
    const most = vec2(2 / 4096, 2 / 2048);
    const read = (map) => texture(map, spot).grad(clamp(dFdx(spot), most.negate(), most), clamp(dFdy(spot), most.negate(), most)).rgb;
    const still = max(float(1).sub(read(furniture)), 0.003);
    const own = read(paint);
    mesh.things.material = material(float(1).sub(pow(still, vec3(level)).mul(exp(own.mul(golden(at, n.mul(faceDirection))).negate()))).mul(shown), THREE.DoubleSide);

    for (const m of [mesh.walls, mesh.floor, mesh.things]) {
      m.removeFromParent();
      m.renderOrder = -99.5; // after the hole's mask, before the wall's depth round it (portal.js)
      m.frustumCulled = m === mesh.things;
      group.add(m);
    }
    const { position } = mesh.things.geometry.attributes, vertices = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) vertices.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
    shapes = { vertices, indices: mesh.things.geometry.index.array, label: 'furniture' };
    here = true;
  }

  // ---------- its surfaces for the scan, in the opening's space ----------

  function surfaces(scan) {
    group.updateMatrix();
    const deep = WALL + HALF.back, mid = (HALF.back - WALL) / 2;
    const add = (name, label, x, y, z, rx, rz, w, d, drawn) => {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)).setPosition(x, y, z).premultiply(group.matrix);
      scan.addVirtual(name, m, [-w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2], label, drawn);
    };
    add('front', 'wall', 0, HIGH / 2, -WALL, Math.PI / 2, 0, HALF.x * 2, HIGH);
    add('left', 'wall', -HALF.x, HIGH / 2, mid, 0, -Math.PI / 2, HIGH, deep);
    add('right', 'wall', HALF.x, HIGH / 2, mid, 0, Math.PI / 2, HIGH, deep);
    add('floor', 'floor', 0, 0, mid, 0, 0, HALF.x * 2, deep);
    add('ceiling', 'ceiling', 0, HIGH, mid, Math.PI, 0, HALF.x * 2, deep, false);
    // What stands before the walls; the ripple runs over the real shapes.
    add('window', 'window', 1.87, 1.28, -WALL + 0.03, Math.PI / 2, 0, 1.40, 2.56, false);
    add('print', 'wall art', -HALF.x + 0.03, 1.58, 0.10, 0, -Math.PI / 2, 0.90, 0.65, false);
    add('sideboard', 'table', -2.37, 0.664, 0.18, 0, 0, 0.46, 1.63, false);
    add('lamp table', 'table', -1.78, 0.52, -1.84, 0, 0, 0.40, 0.40, false);
    load().then(() => { if (here) scan.addMesh('quiet room', { ...shapes, matrix: group.matrix.clone() }); });
  }

  // Once; asks for nothing where the real room can be seen.
  function load() {
    loading ||= build().catch((err) => { console.warn('The quiet room stays dark:', err); });
    return loading;
  }

  return {
    group, level, load, surfaces,
    // Is it lit by the portal itself? If it isn't there (yet), the opening's
    // patches of light do it.
    get here() { return here; },
    // Turned so its front wall is straight ahead of the player.
    place(eye, ahead) {
      group.position.set(eye.x, 0, eye.z);
      group.rotation.set(0, Math.atan2(-ahead.x, -ahead.z), 0);
      group.updateMatrixWorld(true);
    },
    // Each frame. lit: the portal's light, 0..1.
    update(dt, lit) {
      if (!group.visible || !here) return;
      shown.value = Math.min(1, shown.value + dt / SHOW_SEC);
      const r = p.radius.value;
      gold.value = lit * r * r * (p.hole.value * 0.8 + 0.2) * 1.9;
    },
    set visible(on) { group.visible = on; if (!on) { shown.value = 0; gold.value = 0; } },
    get visible() { return group.visible; },
    dispose() {
      parent.remove(group);
      group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      for (const t of pictures) t.dispose();
    },
  };
}

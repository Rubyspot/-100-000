// Jane's room behind the opening's portal: the room scan and splat Jane
// (Spark Radix, ../splat-world.js), Ilia's 360 render all round and a plain
// dark floor under the scan. A module of the shell's scene (contract: project
// memory webgpu-shell-contract).
//
//   const room = createRoom(ctx);
//   await room.ready;
//   room.place(entry);     // opening.onPortal: the world at `entry` (the real floor
//                          // under the portal, -Z the way in)
//   room.setMasked(true);  // only inside the portal (stencil ref 1) until onEnter
//   room.start();          // on show, Jane singing in her first pose
//   room.arrive();         // opening.onDone: Jane goes through her poses
//   room.arrival;          // { position, forward } where the player stands (world)
//   room.onLastPose = () => {};  // she changes into her last pose: offer the video
//
// The flight of the opening ends BEYOND past its portal; here that is the
// stand-in's arrival spot, 1.4 m short of the coffee table, facing it, with
// Jane at (-0.39, -2.21) of the scan turned to the player.
//
// Test options: ?splats=s|m|l|xl|xxl|max, ?room=<size>, ?jane=<size>,
// ?poses=sing,surf,heart, ?spot=x,z, ?arrive=x,z, ?floor=0.07, ?height=1.75,
// ?outside=<url>|off, ?outsideturn=<deg>, ?underfloor=0, ?assets=<url>.
import * as THREE from 'three/webgpu';
import { createSplatWorld, JANE_FIT } from '../splat-world.js';
import { readOptions } from '../options.js';
import { forSession } from '../core/renderer.js';

// The scan's landmarks, as (x, z) in its own frame (y down, floor y = 0).
const ENTRANCE = new THREE.Vector2(2.25, 0.2); // the doorway in the long wall
const TABLE = new THREE.Vector2(-0.47, -3.0);  // the coffee table between the pink poufs
const STOP = 1.4;                              // the flight ends this far short of it
export const BEYOND = 1.35;                    // the opening's flight goes this far past the portal
const JANE_SPOT = new THREE.Vector2(-0.39, -2.21); // seen whole through the 1 m portal (was -0.68, -1.93: the rim cut her from 2.2 m)
const OUTSIDE = new URL('../../../assets/outside.jpg', import.meta.url).href;

export function createRoom(ctx) {
  const { renderer, scene, params } = ctx;
  const num = (k, d) => (params.has(k) && Number.isFinite(+params.get(k)) ? +params.get(k) : d);
  const pair = (k, d) => {
    const v = (params.get(k) || '').split(',').map(Number);
    return v.length === 2 && v.every(Number.isFinite) ? new THREE.Vector2(v[0], v[1]) : d;
  };
  const opts = readOptions(params);

  // The way in runs from the doorway toward the table; the player stops
  // STOP short of it, BEYOND past the portal.
  const flyDir = new THREE.Vector2().subVectors(TABLE, ENTRANCE).normalize();
  const arrive = pair('arrive', TABLE.clone().addScaledVector(flyDir, -STOP));
  const portalAt = arrive.clone().addScaledVector(flyDir, -BEYOND);
  const janeSpot = pair('spot', JANE_SPOT);

  // root: at the opening's entry. align: the way in along -Z. scan: the
  // scan upright, its (x, z) at (x, -z), the portal's point at the origin.
  const root = new THREE.Group();
  root.name = 'room';
  root.visible = false;
  scene.add(root);
  const align = new THREE.Group();
  align.quaternion.setFromUnitVectors(new THREE.Vector3(flyDir.x, 0, -flyDir.y), new THREE.Vector3(0, 0, -1));
  root.add(align);
  const scanGroup = new THREE.Group();
  scanGroup.position.set(-portalAt.x, 0, portalAt.y);
  align.add(scanGroup);

  // ---------- the stencil mask ----------
  const masked = [];
  let isMasked = false;
  // One test for both states, so stepping through the portal makes no new
  // GPU pipeline (the reference value isn't part of one): it passes where
  // ref <= stencil. Ref 1 draws only inside the portal (stencil 1), ref 0
  // everywhere.
  const STENCIL = { stencilWrite: true, stencilFunc: THREE.LessEqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp };
  function mask(m) {
    Object.assign(m, STENCIL, { stencilRef: isMasked ? 1 : 0 });
    masked.push(m);
    return m;
  }
  // Radix can remake its material, so the splats get it every frame.
  function maskSplats() {
    const m = world?.splats.material;
    if (m) Object.assign(m, STENCIL, { stencilRef: isMasked ? 1 : 0 });
  }
  function setMasked(on) {
    isMasked = on;
    for (const m of masked) m.stencilRef = on ? 1 : 0;
    maskSplats();
  }

  // ---------- outside: a soft sky, then Ilia's 360 render ----------
  const skyGeo = new THREE.SphereGeometry(60, 48, 24);
  {
    const pos = skyGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const zenith = new THREE.Color(0x3b7fd0), horizon = new THREE.Color(0xbfe6f5), ground = new THREE.Color(0x6f8a7a);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 60;
      if (y >= 0) c.copy(horizon).lerp(zenith, Math.pow(y, 0.6));
      else c.copy(horizon).lerp(ground, Math.min(1, -y * 4));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  const sky = new THREE.Mesh(skyGeo, mask(new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
  })));
  sky.renderOrder = -50;
  sky.position.y = 1.5; // its horizon at eye height
  sky.frustumCulled = false;
  root.add(sky);
  // The middle of the picture lies ahead along the way in, as in the stand-in.
  const turn = new THREE.Euler().setFromQuaternion(align.quaternion, 'YXZ').y;
  const outsideUrl = params.get('outside') || OUTSIDE;
  const outsideReady = outsideUrl === 'off' ? Promise.resolve() : new THREE.TextureLoader().loadAsync(outsideUrl).then((tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false; // ~17 texels a degree is what the headset shows
    tex.minFilter = THREE.LinearFilter;
    const geo = new THREE.SphereGeometry(60, 64, 32);
    geo.scale(-1, 1, 1);
    sky.geometry.dispose();
    sky.geometry = geo;
    Object.assign(sky.material, { map: tex, vertexColors: false, side: THREE.FrontSide });
    sky.material.needsUpdate = true;
    sky.rotation.y = turn + THREE.MathUtils.degToRad(num('outsideturn', 0));
  }).catch(() => console.info(`room: no ${outsideUrl}, the plain sky stays`));

  // A plain dark floor just under the scan's (Ilia, Nov 18: "just cover
  // floor underneath"), the size of the scan's floor.
  if (params.get('underfloor') !== '0') {
    const under = new THREE.Mesh(new THREE.PlaneGeometry(5.3, 12.98), mask(new THREE.MeshBasicMaterial({ color: 0x22170c, toneMapped: false })));
    under.rotation.x = -Math.PI / 2;
    under.position.set(-0.76, -0.005, -0.26);
    scanGroup.add(under);
  }

  // ---------- the scan and splat Jane ----------
  const poseList = (params.get('poses') || '').split(',').map((s) => s.trim()).filter((k) => JANE_FIT[k]);
  const poses = params.get('jane') === 'off' ? [] : (poseList.length ? poseList : ['sing', 'surf', 'heart']);
  const assetBase = (() => {
    if (params.get('assets')) return new URL(params.get('assets'), location.href).href;
    // raw.githack.com (the branch preview) can't serve the big splat files;
    // raw.githubusercontent.com serves the same ones with CORS.
    const u = new URL(ctx.assetBase);
    if (u.hostname === 'raw.githack.com') u.hostname = 'raw.githubusercontent.com';
    return u.href;
  })();
  let world = null;
  let room = null; // the module object, made below (the loader's callbacks may come first)
  let progress = 0;
  let arrived = false;
  const worldReady = createSplatWorld({
    renderer, assetBase,
    sizes: { room: opts.room, jane: opts.jane },
    splatParams: { maxStdDev: +opts.stddev },
    scanGroup,
    floor: num('floor', 0.07),
    janeSpot: new THREE.Vector3(janeSpot.x, 0, -janeSpot.y),
    faceTo: new THREE.Vector3(arrive.x, 0, -arrive.y),
    poses,
    height: num('height', 1.75),
    sparks: num('sparks', 0.35),
    hold: Math.max(0.5, num('hold', 3)),
    morph: Math.max(0.5, num('morph', 2)),
    onLastPose: () => { if (arrived) room?.onLastPose?.(); },
    onMorph: () => room?.onMorph?.(),
    onProgress: (f) => { progress = f; },
  }).then((w) => {
    world = w;
    w.splats.visible = false;
    w.splats.renderOrder = 0;
    scene.add(w.splats);
    maskSplats();
    return w;
  });

  const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
  // Runs the splats' sorting and projecting once for each thing they read (the
  // room alone, Jane forming, one pose turning into the next), for the
  // headset's two eyes where there is one. Not while the room is on show, nor
  // once Jane is in use (she may only be out of sight, behind a game).
  // Each state is taken at the end where her first pose is whole and nothing
  // of the next shows: on WebGL2 the last order found is drawn until the next
  // is in, and by then the portal may be open.
  async function warmSorting() {
    if (!world?.splats.prepare || world.jane.mode !== 'hidden') return;
    const { splats, jane } = world, cam = forSession(renderer, ctx.camera);
    // Every pose file has its own generator, so its own sorting programs:
    // each pose turning into the next brings the next one's in (Dec 27: her
    // last pose made its programs when she changed into it, mid-room).
    const states = [['room'], ['form', 1, 0], ...poses.slice(1).map((_, i) => ['morph', 0, i])];
    for (const [state, at, i] of states) {
      if (root.visible) return;
      if (state !== 'room') jane.freeze(state, at, i);
      splats.prepare(cam);
      // WebGL2: a worker finds the order first; only then do the rest run.
      for (let k = 0; !ctx.isWebGPU && k < 60 && splats.viewFor(cam).order?.collection !== splats.collection; k++) {
        await new Promise((r) => setTimeout(r, 50));
        if (root.visible) return;
        splats.prepare(cam);
      }
    }
    jane.hide();
  }
  function setShown(on) {
    root.visible = on;
    if (world) world.splats.visible = on;
  }

  // One object literal: its getters must stay getters.
  room = {
    root, scanGroup,
    onLastPose: null,  // Jane changes into her last pose
    onMorph: null,     // each change of pose (a sparkle sound, say)
    get progress() { return progress; }, // 0..1, loading the splats
    // The room and Jane's first pose in, the outside picture, shaders made.
    // Every GPU pipeline is made here, not when the portal opens: the
    // splats' sorting passes by running them, then the drawing ones (the
    // splats are in the shell's scene, not under root). None of it is on show
    // meanwhile: a frame drawn on the page would make it all again for that.
    ready: Promise.all([worldReady, outsideReady]).then(async () => {
      try {
        await warmSorting();
        await renderer.compileAsync(root, ctx.camera, scene);
        if (world) await renderer.compileAsync(world.splats, ctx.camera, scene);
      } catch (err) { console.warn('room: shaders will be made as they are drawn:', err.message || err); }
      // Jane's later poses make the sorting passes bigger: again once they
      // are all in, if the room isn't on show yet.
      world?.jane.ready?.then(warmSorting).catch(() => {});
    }),
    get world() { return world; },
    get jane() { return world?.jane ?? null; },
    get shown() { return root.visible; },
    // Puts the world at the opening's entry (its world matrix, scale left out).
    place(entry) {
      entry.updateWorldMatrix(true, false);
      entry.matrixWorld.decompose(_v, _q, _s);
      root.position.copy(_v);
      root.quaternion.copy(_q);
      root.updateMatrixWorld(true);
    },
    setMasked,
    get masked() { return isMasked; },
    // Where the opening's flight leaves the player: world position on the
    // floor and the way they face.
    get arrival() {
      root.updateMatrixWorld(true);
      return {
        position: root.localToWorld(new THREE.Vector3(0, 0, -BEYOND)),
        forward: new THREE.Vector3(0, 0, -1).transformDirection(root.matrixWorld).setY(0).normalize(),
      };
    },
    janePosition: () => world?.jane.position() ?? root.localToWorld(new THREE.Vector3()),
    // payload.pose: which pose to stand in (default her first, no swirl).
    start(payload = {}) {
      setShown(true);
      if (!payload.back) {
        arrived = false;
        world?.jane.appear(payload.pose ?? 0, false, false);
      }
    },
    // The player is in: her poses run, the last one calls onLastPose.
    arrive() {
      arrived = true;
      world?.jane.chain();
    },
    // After the video: she swirls into her last pose and stays.
    afterVideo() {
      arrived = true;
      world?.jane.appear(poses.length, false);
    },
    hide() { setShown(false); },
    show() { setShown(true); },
    update(f) {
      if (!world) return;
      world.update(f.time);
      maskSplats();
    },
    stop() {
      setShown(false);
      arrived = false;
      world?.jane.hide();
      setMasked(false);
    },
    dispose() {
      scene.remove(root);
      if (world) scene.remove(world.splats);
      skyGeo.dispose();
      sky.geometry.dispose();
      sky.material.map?.dispose();
      sky.material.dispose();
    },
  };
  return room;
}

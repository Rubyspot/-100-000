// The room scan and splat Jane for the opening, drawn by Spark Radix: the
// old build's SplatMesh room and jane/splat-jane.js in one.
//
// Radix sorts the splats of every object together and draws them in one
// call (on WebGPU it sorts on the GPU every frame), so the room and Jane's
// poses are objects of one SplatRenderer. Jane goes through her poses as in
// the old build: each change is a swirl, the old scan's splats shrinking to
// golden points that spiral up and away while the next scan's points spiral
// down into place. Here that is a Radix generator modifier (TSL), a port of
// the old Spark dyno, driven by two uniforms per pose, `form` and `gone`:
// waves that sweep from her feet (0) to her head (1).
//
// The splat files can be swapped while running (setSizes), to compare splat
// counts in the headset. Only the files on show stay on the GPU.
import * as THREE from 'three/webgpu';
import { Fn, If, clamp, cos, float, fract, length, max, mix, select, sin, uint, uniform, vec2, vec3 } from 'three/tsl';
import { GpuArrays, SplatCollection, SplatGenerator, SplatRenderer, loadSplats } from '@sparkjsdev/radix';
import { ROOM_SIZES, JANE_SIZES } from './options.js';
import { smooth } from './glsl-ports.js';

// Measured on the files (old build, jane/splat-jane.js): scan height feet to
// head, feet height and the body's vertical axis, in scan units (y down).
// Every cut of one scan shares its numbers.
export const JANE_FIT = {
  sing: { height: 1.80, feetY: -0.065, cx: -0.098, cz: -0.193 },
  surf: { height: 1.634, feetY: -0.065, cx: -0.003, cz: -0.19 },
  heart: { height: 1.80, feetY: -0.066, cx: -0.105, cz: -0.188 },
};

const FORM_SEC = 2.2;   // forming out of particles
const HOLD_SEC = 3;     // each pose on show before the next (Ilia, Nov 17: 3 s)
const MORPH_SEC = 2.0;  // one scan out, the next in
const LIFE = 0.45;      // how far behind the wave a particle settles (in body heights)
const WAVE_START = -0.12, WAVE_END = 1 + LIFE + 0.12;
const PARTICLE_M = 0.0028; // particle size (Gaussian sigma) in metres
const SPARKS = 0.35;    // share of splats that fly as glowing sparks; the rest dissolve in place

const smoothJs = (x) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
const wave = (u) => WAVE_START + (WAVE_END - WAVE_START) * smoothJs(u);

// Integer hash (pcg3d): stable per-splat randoms, as in the old shader.
const pcg3d = Fn(([index]) => {
  const i = uint(index);
  const x = i.mul(1664525).add(1013904223).toVar();
  const y = i.bitXor(uint(0x9E3779B9)).mul(1664525).add(1013904223).toVar();
  const z = i.mul(uint(0x85EBCA6B)).mul(1664525).add(1013904223).toVar();
  x.addAssign(y.mul(z)); y.addAssign(z.mul(x)); z.addAssign(x.mul(y));
  x.assign(x.bitXor(x.shiftRight(16))); y.assign(y.bitXor(y.shiftRight(16))); z.assign(z.bitXor(z.shiftRight(16)));
  x.addAssign(y.mul(z)); y.addAssign(z.mul(x)); z.addAssign(x.mul(y));
  return vec3(float(x), float(y), float(z)).mul(1 / 4294967296);
});

// The swirl, in the scan's own units. unit: scan units per metre.
function swirlModifier(fit, unit, form, gone, sparks) {
  return (splat) => {
    const s = splat.toVar();
    const c = s.get('center').toVar();
    const r = pcg3d(s.get('index')).toVar();
    // Height on the body, 0 at the feet to 1 at the head (the scan is y down).
    const h = clamp(float(fit.feetY).sub(c.y).div(fit.height), 0, 1);
    const th = h.add(r.x.sub(0.5).mul(0.16)).toVar();
    const sf = clamp(form.sub(th).div(LIFE), 0, 1).toVar(); // 1 = in place
    const sg = clamp(gone.sub(th).div(LIFE), 0, 1).toVar(); // 1 = blown away
    const k = max(float(1).sub(sf), sg).toVar(); // 0 = in place, 1 = far out in the swirl
    // Only some splats fly as sparks; the rest shrink and fade on the first stretch.
    const isSpark = fract(r.x.mul(97.31).add(r.z.mul(41.17))).lessThan(sparks).toVar();
    If(k.greaterThanEqual(1).or(isSpark.not().and(k.greaterThanEqual(0.3))), () => {
      s.get('opacity').assign(0);
    }).ElseIf(k.greaterThan(0), () => {
      // Spiral round her vertical axis, out and up. Incoming particles run
      // the path backwards, so the whole swirl keeps turning the same way.
      const spin = select(float(1).sub(sf).greaterThanEqual(sg), float(-1), float(1));
      const ax = float(fit.cx), az = float(fit.cz);
      const rel = vec2(c.x.sub(ax), c.z.sub(az)).toVar();
      const ang = spin.mul(k).mul(r.y.mul(2.4).add(1.4)).toVar();
      const cs = cos(ang), sn = sin(ang);
      rel.assign(vec2(rel.x.mul(cs).sub(rel.y.mul(sn)), rel.x.mul(sn).add(rel.y.mul(cs))));
      const rad = length(rel).toVar();
      const dir = select(rad.greaterThan(1e-5), rel.div(max(rad, 1e-5)), vec2(cos(r.z.mul(6.2832)), sin(r.z.mul(6.2832))));
      rel.addAssign(dir.mul(k).mul(r.z.mul(0.32).add(0.10)).mul(unit));
      const rise = k.mul(k).mul(r.x.mul(0.65).add(0.25)).mul(unit);
      s.get('center').assign(vec3(ax.add(rel.x), c.y.sub(rise), az.add(rel.y)));
      const p = smooth(0, 0.3, k).toVar();
      s.get('scales').assign(mix(s.get('scales'), vec3(PARTICLE_M * unit), p));
      s.get('rgb').assign(mix(s.get('rgb'), vec3(1.0, 0.84, 0.48), p.mul(0.75)));
      const a = mix(s.get('opacity'), max(s.get('opacity'), 0.85), p);
      s.get('opacity').assign(a.mul(float(1).sub(select(isSpark, smooth(0.55, 1, k), smooth(0, 0.3, k)))));
    });
    return s;
  };
}

// scanGroup: the group the room scan lives in (upright, y = 0 at the floor,
// scan (x, z) at (x, -z)). floor: how far the scan's floor is lifted.
// janeSpot / faceTo: where she stands and the point she turns to face, in
// scanGroup. poses: her chain, in order (names in JANE_FIT); onLastPose and
// onMorph as in the old jane/splat-jane.js.
export async function createSplatWorld({
  renderer, assetBase = './assets/', sizes, splatParams = {}, scanGroup, floor = 0.07,
  janeSpot, faceTo, poses: poseNames = ['sing', 'surf', 'heart'], height = 1.75, sparks = SPARKS,
  hold = HOLD_SEC, morph = MORPH_SEC, onLastPose = null, onMorph = null, onProgress = null,
}) {
  const lag = morph * 0.2; // the incoming scan's wave trails the outgoing one's
  const chainEnd = poseNames.length - 1;

  const roomAnchor = new THREE.Object3D();
  roomAnchor.rotation.x = Math.PI;
  roomAnchor.position.y = floor;
  scanGroup.add(roomAnchor);

  const janeRoot = new THREE.Group();
  janeRoot.position.set(janeSpot.x, 0, janeSpot.z);
  janeRoot.rotation.y = Math.atan2(faceTo.x - janeSpot.x, faceTo.z - janeSpot.z);
  scanGroup.add(janeRoot);

  const poses = poseNames.map((name) => {
    const fit = JANE_FIT[name];
    const k = height / fit.height;
    const anchor = new THREE.Object3D();
    anchor.rotation.x = Math.PI;
    anchor.scale.setScalar(k);
    anchor.position.set(-fit.cx * k, fit.feetY * k, fit.cz * k);
    janeRoot.add(anchor);
    return {
      name, fit, anchor, unit: 1 / k,
      form: uniform(WAVE_START), gone: uniform(WAVE_START),
      visible: false, item: null, state: 'loading',
    };
  });

  // url -> Promise<item>, item = { url, arrays, count, refs, generator }. An
  // item is freed from the GPU once it's no longer on show and Radix has
  // released every collection object made from it (on WebGL2 the drawn order
  // can lag a few frames behind the newest collection).
  const cache = new Map();
  const items = new Map();
  const load = (file, progress) => {
    const url = assetBase + file;
    if (!cache.has(url)) {
      cache.set(url, loadSplats(url, { onProgress: (f) => progress?.(typeof f === 'number' ? f : 0) })
        .then((data) => {
          const item = { url, arrays: GpuArrays.fromData(renderer, data), count: data.count, refs: 0, generator: null };
          items.set(url, item);
          return item;
        })
        .catch((err) => { cache.delete(url); throw err; }));
    }
    return cache.get(url);
  };
  const current = () => new Set([state.roomItem, ...poses.map((p) => p.item)]);
  function freeUnused() {
    if (pending) return;
    const keep = current();
    for (const item of items.values()) {
      if (item.refs > 0 || keep.has(item)) continue;
      items.delete(item.url);
      cache.delete(item.url);
      item.arrays.dispose();
    }
  }
  function objectFor(item, anchor, pose = null) {
    item.refs++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      item.refs--;
      freeUnused();
    };
    if (!pose) return SplatCollection.arrays(item.arrays, { matrixWorld: () => anchor.matrixWorld, release });
    // One generator (one shader program) per file, with its pose's uniforms.
    item.generator ??= SplatGenerator.forArrays(item.arrays, {
      sh: 0, modifiers: [swirlModifier(pose.fit, pose.unit, pose.form, pose.gone, Math.min(1, Math.max(0, sparks)))],
    });
    return {
      count: item.arrays.count, generator: item.generator, data: { splats: item.arrays },
      matrixWorld: () => anchor.matrixWorld, release,
    };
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

  const state = { room: null, jane: null, roomItem: null };
  let dirty = true;
  let token = 0;   // the latest size request wins
  let pending = 0; // size requests still loading

  function rebuild() {
    dirty = false;
    const objects = [];
    if (state.roomItem) objects.push(objectFor(state.roomItem, roomAnchor));
    for (const p of poses) if (p.visible && p.item) objects.push(objectFor(p.item, p.anchor, p));
    splats.collection = new SplatCollection(objects);
    freeUnused();
  }

  // Loads a room size and a Jane size (every pose), then shows them. The
  // first pose comes before the others (firstReady).
  let firstDone;
  const firstReady = new Promise((done) => { firstDone = done; });
  function setSizes({ room, jane }, progress) {
    const my = ++token;
    pending++;
    const parts = poses.map(() => 0);
    let roomPart = 0;
    const report = () => progress?.((roomPart * 3 + parts[0]) / 4);
    const roomP = load(ROOM_SIZES[room].file, (f) => { roomPart = f; report(); });
    const poseP = poses.map((p, i) => {
      const file = JANE_SIZES[jane]?.[p.name];
      if (!file) return Promise.reject(new Error(`no ${p.name} scan at size ${jane}`));
      return load(file, (f) => { parts[i] = f; report(); });
    });
    // Each pose takes its new file as soon as it's in.
    poseP.forEach((pp, i) => pp.then((item) => {
      if (my !== token) return;
      poses[i].item = item;
      poses[i].state = 'ready';
      dirty = true;
      if (i === 0) firstDone(true);
    }, (err) => {
      if (my !== token) return;
      if (!poses[i].item) poses[i].state = 'failed';
      console.info('splat Jane:', err.message || err, '(that pose is skipped)');
      if (i === 0) firstDone(false);
    }));
    if (!poses.length) firstDone(false);
    const done = Promise.allSettled([roomP, ...poseP]).finally(() => {
      pending--;
      if (my === token) dirty = true;
    });
    lastRoom = roomP.then((roomItem) => {
      if (my === token) { Object.assign(state, { room, jane, roomItem }); dirty = true; }
    });
    return lastRoom.then(() => done);
  }
  let lastRoom = null;

  // ---------- Jane's poses (the old jane/splat-jane.js) ----------
  // mode: hidden | forming | hold | morph | still | frozen
  const st = { mode: 'hidden', t0: 0, now: 0, current: 0, next: -1, chain: false, want: null, ended: false };
  const atEnd = () => {
    if (!st.chain || st.ended) return;
    st.ended = true;
    onLastPose?.();
  };
  const nextOf = (i) => {
    if (!st.chain) return -1;
    for (let j = i + 1; j <= chainEnd; j++) if (poses[j].state !== 'failed') return j;
    return -1;
  };
  const usable = (i) => {
    if (poses[i] && poses[i].state !== 'failed') return i;
    for (let j = i + 1; j <= chainEnd; j++) if (poses[j].state !== 'failed') return j;
    for (let j = Math.min(i, poses.length) - 1; j >= 0; j--) if (poses[j].state !== 'failed') return j;
    return -1;
  };
  // A pose that is out of use is left with form at WAVE_START, where none of it
  // shows: on WebGL2 the order found for an older collection, with that pose
  // in it, can still be drawn (or even be made) after she has changed.
  function set(pose, { visible, form, gone }) {
    if (visible !== undefined && visible !== pose.visible) { pose.visible = visible; dirty = true; }
    if (form !== undefined) pose.form.value = form;
    if (gone !== undefined) pose.gone.value = gone;
  }
  const whenLoaded = (i, fn) => {
    const check = () => {
      if (poses[i].state === 'loading') setTimeout(check, 100);
      else fn();
    };
    check();
  };

  function appear(i = 0, then = true, form = true) {
    const w = { i: Math.min(Math.max(0, i), poses.length - 1), then, form };
    st.want = w;
    const show = () => {
      if (st.want !== w) return;
      const k = usable(w.i);
      if (k < 0) return;
      if (poses[k].state === 'loading') { whenLoaded(k, show); return; }
      st.want = null;
      poses.forEach((p, j) => set(p, { visible: j === k, form: j === k && !w.form ? WAVE_END : WAVE_START, gone: WAVE_START }));
      st.current = k;
      st.chain = w.then;
      st.ended = false;
      st.next = nextOf(k);
      st.mode = w.form ? 'forming' : (st.next >= 0 ? 'hold' : 'still');
      st.t0 = st.now;
      if (w.form) onMorph?.();
      if (st.next < 0) atEnd();
    };
    show();
  }
  function chain() {
    if (st.want) { st.want.then = true; return; }
    if (st.mode === 'hidden') { appear(0, true); return; }
    st.chain = true;
    st.ended = false;
    if (st.mode === 'still' || st.mode === 'hold') {
      st.next = nextOf(st.current);
      st.mode = st.next >= 0 ? 'hold' : 'still';
      st.t0 = st.now;
      if (st.next < 0) atEnd();
    }
  }
  function hide() {
    st.want = null;
    st.mode = 'hidden';
    poses.forEach((p) => set(p, { visible: false, form: WAVE_START, gone: WAVE_START }));
  }

  function update(t) {
    st.now = t;
    const a = poses[st.current];
    const e = t - st.t0;
    if (st.mode === 'forming') {
      a.form.value = wave(e / FORM_SEC);
      if (e >= FORM_SEC) {
        st.next = nextOf(st.current);
        st.mode = st.next >= 0 ? 'hold' : 'still';
        st.t0 = t;
        if (st.next < 0) atEnd();
      }
    } else if (st.mode === 'hold' && e >= hold) {
      if (st.next >= 0 && poses[st.next].state === 'failed') st.next = nextOf(st.current);
      if (st.next < 0) { st.mode = 'still'; atEnd(); }
      else if (poses[st.next].state === 'ready') {
        set(poses[st.next], { visible: true, form: WAVE_START, gone: WAVE_START });
        st.mode = 'morph';
        st.t0 = t;
        onMorph?.();
        if (nextOf(st.next) < 0) atEnd(); // the change into the last one
      }
    } else if (st.mode === 'morph') {
      const b = poses[st.next];
      a.gone.value = wave(e / morph);
      b.form.value = wave((e - lag) / morph);
      if (e >= morph + lag) {
        set(b, { visible: true, form: WAVE_END });
        set(a, { visible: false, gone: WAVE_START, form: WAVE_START });
        st.current = st.next;
        st.next = nextOf(st.current);
        st.mode = st.next >= 0 ? 'hold' : 'still';
        st.t0 = t;
        if (st.next < 0) atEnd();
      }
    }
    if (dirty) rebuild();
  }

  // Test hook: freeze the effect. what = 'form' (pose i forming) or 'morph'
  // (pose i into pose i + 1), u = 0..1 through it.
  function freeze(what, u, i = 0) {
    st.want = null;
    st.mode = 'frozen';
    poses.forEach((p) => set(p, { visible: false, form: WAVE_START, gone: WAVE_START }));
    const a = poses[i], b = poses[i + 1];
    if (what === 'form' || !b) {
      set(a, { visible: true, form: wave(u), gone: WAVE_START });
    } else {
      const e = u * (morph + lag);
      set(a, { visible: true, form: WAVE_END, gone: wave(e / morph) });
      set(b, { visible: true, form: wave((e - lag) / morph), gone: WAVE_START });
    }
    rebuild();
  }

  const position = () => janeRoot.getWorldPosition(new THREE.Vector3());
  // Ready once the room and Jane's first pose are in; the others keep loading.
  const ready = setSizes(sizes, onProgress);
  await Promise.all([lastRoom, firstReady]);
  rebuild();

  return {
    splats, roomAnchor, janeRoot, firstReady,
    // Jane, as the old createSplatJane
    jane: {
      ready, firstReady, appear, chain, hide, update, position, freeze,
      get mode() { return st.mode; },
      get current() { return st.current; },
      get states() { return poses.map((p) => p.state); },
    },
    setSizes,
    get loading() { return pending > 0; },
    get sizes() { return { room: state.room, jane: state.jane }; },
    get roomCount() { return state.roomItem?.count ?? 0; },
    get janeCount() { return poses.reduce((n, p) => n + (p.visible && p.item ? p.item.count : 0), 0); },
    get splatCount() { return (state.roomItem?.count ?? 0) + this.janeCount; },
    setStdDev(v) { splats.params.maxStdDev = v; },
    update,
  };
}

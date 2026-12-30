// Reads the real room for the opening, quickly: is there a wall to open the
// portal on, how high is the ceiling the bill comes from, and is there a desk
// it must stay above?
//
// Three sources, whichever the headset gives (all optional):
// - hit tests: a fan of rays from the eyes, live, without any room setup
//   (Quest answers them from its depth sensor), and a few more at the very
//   place the portal would take;
// - planes and meshes from the headset's own room setup, if it was ever done;
//   they come in two or three seconds after the session starts;
// - virtual surfaces (addVirtual), for the stand-in room where there is no
//   passthrough. They answer the rays too, so the same code runs everywhere.
//
// Everything is kept in the opening's space: metres, y up, floor at 0, fixed
// to the real room. toRoom turns the reference space into it.
import { Matrix4, Quaternion, Vector3 } from 'three';

const deg = Math.PI / 180;

// The fan, in degrees from straight ahead: [right, up]. Eleven rays for the
// walls before the player, four down for a desk, two up for the ceiling.
const RAYS = [
  [0, -4], [-17, -4], [17, -4], [0, 9], [-13, 8], [13, 8], [0, -17], [-15, -16], [15, -16],
  [0, -32], [-18, -40], [18, -40], [0, -54], [-33, 0], [33, 0], [-9, 38], [9, 47],
];
// The rays that check the portal's place: its middle and round it, in radii.
const PROBES = [[0, 0], ...[0, 1, 2, 3, 4, 5].map((i) => [0.8 * Math.cos(i * 1.047 + 0.52), 0.8 * Math.sin(i * 1.047 + 0.52)])];

export const RADIUS = 0.75;              // the portal is always 1.5 metres across (Ilia, Dec 29)
const WALL_MIN = 0.85, WALL_MAX = 4.2;   // how far off a wall can be, metres: further off the portal would look small
const TURN_MAX = 40 * deg;               // how far to the side of straight ahead: in view as it opens
const SLANT_MAX = 8 * deg;               // the most it may be off square to the player: nobody sees that
const FLOOR_GAP = 0.12;                  // the portal keeps this far off the floor
const OFF_MAX = 0.36;                    // a screen on its bracket stands this far off a wall at most
const HIDDEN_MAX = 0.24;                 // more of it behind furniture, and this is no place for it
// Where a desk or a sofa hides some of the wall, the portal goes up: metres.
const LIFTS = [0, 0.08, 0.16, 0.24, 0.32];
// Places in the disk to look at, in its radius: one in the middle, two rings.
const DISK = [0, 0, ...[0, 1, 2, 3, 4, 5].flatMap((i) => [0.5 * Math.cos(i * 1.047), 0.5 * Math.sin(i * 1.047)]), ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((i) => [0.95 * Math.cos(i * 0.6283 + 0.3), 0.95 * Math.sin(i * 0.6283 + 0.3)])];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3();
const _p = new Vector3(), _n = new Vector3(), _d = new Vector3(), _v = new Vector3();

export function createRoomScan({ toRoom }) {
  // Flat surfaces, by the headset's plane object or a virtual one's name:
  // { kind, label, matrix (surface to room, y = normal), polygon [x, z, ...], normal, center, area }
  const surfaces = new Map();
  // Triangle surfaces, by the headset's mesh object: { kind, label, matrix, vertices, indices }
  const meshes = new Map();
  // Where rays hit: { p, n, ray, t }. One a ray and place, the newest kept.
  const points = [];
  const virtual = [];
  let session = null, sources = [], refresh = 0, stamp = 0;
  const probe = { at: null, normal: null, sources: [], since: 0, dead: false };
  let version = 0; // counts changes in surfaces and meshes, for what draws them

  // ---------- reading ----------

  function begin(s) {
    session = s;
    if (!s?.requestHitTestSource || typeof XRRay === 'undefined') return;
    s.requestReferenceSpace('viewer').then((viewer) => Promise.all(RAYS.map(async ([yaw, pitch], ray) => {
      const x = Math.sin(yaw * deg) * Math.cos(pitch * deg), y = Math.sin(pitch * deg), z = -Math.cos(yaw * deg) * Math.cos(pitch * deg);
      try {
        const source = await s.requestHitTestSource({ space: viewer, offsetRay: new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x, y, z, w: 0 }) });
        if (session === s) sources.push({ source, ray }); else source.cancel?.();
      } catch { /* this headset has no hit tests, or no more of them */ }
    }))).catch(() => {});
  }

  function end() {
    stopProbe();
    for (const { source } of sources) { try { source.cancel?.(); } catch { /* gone with its session */ } }
    sources = [];
    session = null;
  }

  // Rays from the eyes to the very place the portal would take: is it wall all
  // over, and does nothing stand before it? toScene: the reference space.
  function check(site, eye, ref, time) {
    if (!session?.requestHitTestSource || typeof XRRay === 'undefined' || !ref || probe.dead) return;
    if (probe.at && probe.at.distanceTo(site.center) < 0.12 && probe.normal.dot(site.normal) > 0.98) return;
    stopProbe();
    probe.at = site.center.clone(); probe.normal = site.normal.clone(); probe.since = time;
    const s = session, own = probe.sources, back = _m.copy(toRoom).invert().clone();
    const side = new Vector3(site.normal.z, 0, -site.normal.x), from = eye.clone().applyMatrix4(back);
    PROBES.forEach(async ([x, y], i) => {
      const to = site.center.clone().addScaledVector(side, x * RADIUS);
      to.y += y * RADIUS;
      const d = to.applyMatrix4(back).sub(from).normalize();
      try {
        const source = await s.requestHitTestSource({ space: ref, offsetRay: new XRRay({ x: from.x, y: from.y, z: from.z, w: 1 }, { x: d.x, y: d.y, z: d.z, w: 0 }) });
        if (session === s && probe.sources === own) own.push({ source, ray: 100 + i }); else source.cancel?.();
      } catch { probe.dead = true; /* this headset has none that stand still, or no more of them */ }
    });
  }
  function stopProbe() {
    for (const { source } of probe.sources) { try { source.cancel?.(); } catch { /* gone with its session */ } }
    probe.sources = []; probe.at = null;
  }

  // Hits closer than this to an older one of the same ray replace it.
  function addPoint(p, n, ray, t) {
    for (let i = points.length - 1; i >= 0; i--) {
      const q = points[i];
      if (q.ray === ray && q.p.distanceToSquared(p) < 0.03 * 0.03) { q.p.copy(p); q.n.copy(n); q.t = t; q.hits++; return q; }
    }
    if (points.length > 420) points.shift();
    const point = { p: p.clone(), n: n.clone(), ray, t, hits: 1 };
    points.push(point);
    return point;
  }

  function kindOf(label, vertical, y) {
    const l = (label || '').toLowerCase();
    if (/floor/.test(l)) return 'floor';
    if (/ceiling/.test(l)) return 'ceiling';
    if (/table|desk|counter/.test(l)) return 'desk';
    if (/door|window|opening/.test(l)) return 'gap';
    if (/wall(?!.*art)/.test(l)) return 'wall';
    if (vertical) return l && l !== 'other' ? 'thing' : 'wall';
    if (y < 0.12) return 'floor';
    if (y > 1.9) return 'ceiling';
    return l && !/other|unknown/.test(l) ? 'thing' : 'desk';
  }

  function measure(surface) {
    const { polygon: g, matrix } = surface;
    let area = 0, cx = 0, cz = 0;
    for (let i = 0, k = g.length; i < k; i += 2) {
      const j = (i + 2) % k, c = g[i] * g[j + 1] - g[j] * g[i + 1];
      area += c / 2; cx += (g[i] + g[j]) * c; cz += (g[i + 1] + g[j + 1]) * c;
    }
    const k = Math.abs(area) > 1e-6 ? 1 / (6 * area) : 0;
    surface.area = Math.abs(area);
    surface.center = new Vector3(cx * k, 0, cz * k).applyMatrix4(matrix);
    surface.normal = new Vector3(0, 1, 0).transformDirection(matrix);
    return surface;
  }

  function readPlanes(frame, ref) {
    const planes = frame.detectedPlanes;
    if (!planes) return;
    for (const plane of planes) {
      const old = surfaces.get(plane);
      if (old && old.changed === plane.lastChangedTime) continue;
      const pose = frame.getPose(plane.planeSpace, ref);
      if (!pose || !plane.polygon || plane.polygon.length < 3) continue;
      const matrix = new Matrix4().fromArray(pose.transform.matrix).premultiply(toRoom);
      const polygon = new Float32Array(plane.polygon.length * 2);
      plane.polygon.forEach((v, i) => polygon.set([v.x, v.z], i * 2));
      const surface = measure({ matrix, polygon, label: plane.semanticLabel || '', changed: plane.lastChangedTime });
      const vertical = plane.orientation ? plane.orientation === 'vertical' : Math.abs(surface.normal.y) < 0.4;
      surface.kind = kindOf(surface.label, vertical, surface.center.y);
      surfaces.set(plane, surface);
      version++;
    }
    for (const key of surfaces.keys()) if (typeof key === 'object' && !planes.has(key)) { surfaces.delete(key); version++; }
  }

  function readMeshes(frame, ref) {
    const list = frame.detectedMeshes;
    if (!list) return;
    for (const mesh of list) {
      const old = meshes.get(mesh);
      if (old && old.changed === mesh.lastChangedTime) continue;
      const pose = frame.getPose(mesh.meshSpace, ref);
      if (!pose || !mesh.vertices?.length || !mesh.indices?.length) continue;
      meshes.set(mesh, {
        matrix: new Matrix4().fromArray(pose.transform.matrix).premultiply(toRoom),
        vertices: mesh.vertices, indices: mesh.indices, label: mesh.semanticLabel || '', changed: mesh.lastChangedTime,
      });
      version++;
    }
    for (const key of meshes.keys()) if (typeof key === 'object' && !list.has(key)) { meshes.delete(key); version++; }
  }

  // Each frame while scanning. head: the eyes' pose in the room (Matrix4).
  // onPoint(point): a ray touched something new.
  function update({ frame, ref, time, head }, onPoint) {
    if (frame && ref) {
      if (time > refresh) { // the room's shapes change seldom
        refresh = time + 0.2;
        try { readPlanes(frame, ref); readMeshes(frame, ref); } catch { /* a surface that just went away */ }
      }
      for (const { source, ray } of probe.sources.length ? [...sources, ...probe.sources] : sources) {
        let hit = null;
        try { hit = frame.getHitTestResults(source)[0]?.getPose(ref); } catch { /* cancelled under us */ }
        if (!hit) continue;
        _m.fromArray(hit.transform.matrix).premultiply(toRoom).decompose(_p, _q, _s);
        _n.set(0, 1, 0).applyQuaternion(_q);
        const point = addPoint(_p, _n, ray, time);
        if (point.hits === 1) onPoint?.(point);
      }
    }
    if (virtual.length && head) {
      // A few of the fan's rays a frame, answered by the stand-in room.
      for (let k = 0; k < 3; k++) {
        const ray = stamp++ % RAYS.length, [yaw, pitch] = RAYS[ray];
        _d.set(Math.sin(yaw * deg) * Math.cos(pitch * deg), Math.sin(pitch * deg), -Math.cos(yaw * deg) * Math.cos(pitch * deg)).transformDirection(head);
        const hit = castVirtual(_v.setFromMatrixPosition(head), _d);
        if (!hit) continue;
        const point = addPoint(hit.p, hit.n, ray, time);
        if (point.hits === 1) onPoint?.(point);
      }
    }
  }

  // A flat surface of the stand-in room: name, matrix (y = normal), polygon.
  // drawn false: known, but the ripple doesn't run over it.
  function addVirtual(name, matrix, polygon, label, drawn = true) {
    const surface = measure({ matrix, polygon: Float32Array.from(polygon), label, changed: 0 });
    surface.kind = kindOf(label, Math.abs(surface.normal.y) < 0.4, surface.center.y);
    surface.virtual = true;
    surface.drawn = drawn;
    surface.inverse = matrix.clone().invert();
    surfaces.set(name, surface);
    virtual.push(surface);
    version++;
  }
  // Its furniture: { matrix, vertices, indices, label }, only to be drawn on.
  function addMesh(name, mesh) { meshes.set(name, mesh); version++; }
  function castVirtual(from, dir) {
    let best = null, at = Infinity;
    for (const s of virtual) {
      const down = dir.dot(s.normal);
      if (Math.abs(down) < 1e-4) continue;
      const t = -(_p.subVectors(from, s.center).dot(s.normal)) / down;
      if (t < 0.05 || t >= at) continue;
      _p.copy(from).addScaledVector(dir, t).applyMatrix4(s.inverse);
      if (!inside(s.polygon, _p.x, _p.z)) continue;
      at = t; best = s;
    }
    return best && { p: from.clone().addScaledVector(dir, at), n: best.normal.clone() };
  }

  // ---------- a wall for the portal ----------

  // How the live hits agree with a disk on a wall: how many of the rays that
  // go through it (or `wide` times as large a one) end on the wall, short of
  // it or beyond it.
  function support(site, eye, wide = 1.05) {
    let on = 0, near = 0, far = 0;
    for (const { p, n } of points) {
      _d.subVectors(p, eye);
      const down = _d.dot(site.normal);
      if (down > -1e-3) continue; // looks away from this wall
      const k = _v.subVectors(site.center, eye).dot(site.normal) / down; // 1: the hit is on the wall's plane
      if (_v.copy(eye).addScaledVector(_d, k).distanceTo(site.center) > RADIUS * wide) continue;
      const gap = _v.subVectors(p, site.center).dot(site.normal); // toward the player
      if (gap < 0.1 && gap > -0.1 - site.out) { if (Math.abs(n.y) < 0.5) on++; } else if (gap > 0) near++; else far++;
    }
    return { on, near, far, all: on + near + far };
  }

  // The share of a disk on a wall that furniture hides from the eyes: by the
  // tops of what stands in the room (solid down to the floor), and by the live
  // hits. Hits beyond the wall mean that the wall isn't there: counted too.
  const blocks = [];
  function hidden(site, eye) {
    blocks.length = 0;
    for (const o of surfaces.values()) {
      if (!(o.kind === 'desk' || o.kind === 'thing') || Math.abs(o.normal.y) < 0.8 || o.area < 0.05) continue;
      if (o.center.y < site.center.y - RADIUS) continue;
      o.inverse ||= o.matrix.clone().invert();
      blocks.push(o);
    }
    let behind = 0;
    const count = DISK.length / 2, side = _s.set(site.normal.z, 0, -site.normal.x);
    if (blocks.length) for (let i = 0; i < DISK.length; i += 2) {
      const x = DISK[i] * RADIUS, y = DISK[i + 1] * RADIUS;
      _d.copy(site.center).addScaledVector(side, x); _d.y += y;
      _d.sub(eye);
      let shut = false;
      for (const o of blocks) {
        const top = o.center.y, k0 = eye.y > top ? (eye.y - top) / Math.max(1e-6, -_d.y) : 0;
        if (k0 >= 1) continue; // looks over it
        for (let j = 0; j < 7 && !shut; j++) {
          _p.copy(eye).addScaledVector(_d, k0 + (0.97 - k0) * (j / 6)).setY(top).applyMatrix4(o.inverse);
          shut = inside(o.polygon, _p.x, _p.z);
        }
        if (shut) break;
      }
      if (shut) behind++;
    }
    const s = support(site, eye);
    return Math.max(behind / count, s.all >= 5 ? (s.near + s.far) / s.all : 0);
  }
  // How far off the wall a disk must stand to be in front of what hangs there,
  // a screen or a picture: metres, 0 for a bare wall.
  function standOff(site, eye) {
    let out = 0, hits = 0;
    for (const { p, n } of points) {
      if (n.dot(site.normal) < 0.85) continue;
      const gap = _v.subVectors(p, site.center).dot(site.normal);
      if (gap < 0.05 || gap > OFF_MAX) continue;
      _d.subVectors(p, eye);
      const down = _d.dot(site.normal);
      if (down > -1e-3) continue;
      if (_p.copy(eye).addScaledVector(_d, _v.subVectors(site.center, eye).dot(site.normal) / down).distanceTo(site.center) > RADIUS * 1.05) continue;
      hits++; out = Math.max(out, gap);
    }
    if (hits < 3) out = 0;
    for (const o of surfaces.values()) {
      if (o.kind !== 'thing' || Math.abs(o.normal.dot(site.normal)) < 0.9) continue;
      _d.subVectors(o.center, site.center);
      const gap = _d.dot(site.normal);
      if (gap > 0.02 && gap < OFF_MAX && _d.addScaledVector(site.normal, -gap).length() < RADIUS + Math.sqrt(o.area) / 2) out = Math.max(out, gap);
    }
    return out && out + 0.015;
  }
  // Is it over a door, a window, a screen or a picture?
  function covers({ center, normal }) {
    for (const o of surfaces.values()) {
      if (!(o.kind === 'gap' || o.kind === 'thing') || Math.abs(o.normal.dot(normal)) < 0.9) continue;
      const depth = Math.abs(_d.subVectors(o.center, center).dot(normal)), reach = RADIUS + Math.sqrt(o.area) / 2;
      if (depth < 0.35 && Math.hypot(_d.x, _d.z) < reach && Math.abs(_d.y) < reach) return true;
    }
    return false;
  }

  // The place on one wall from which the portal faces the player squarely: the
  // point nearest to them, where the line from their eyes meets the wall at a
  // right angle. Something in the way there: up a little, or to the side by as
  // much as nobody sees. wall: { normal (to the player), at (any point of it),
  // free(u, y) (how far the wall goes on round a point u along it from the
  // nearest one, metres), source }.
  function placeOn(wall, eye, ahead) {
    const { normal } = wall, away = _d.subVectors(eye, wall.at).dot(normal);
    const turn = Math.acos(clamp(-ahead.dot(normal), -1, 1));
    if (away < WALL_MIN || away > WALL_MAX || turn > TURN_MAX) return null;
    const side = new Vector3(normal.z, 0, -normal.x), low = Math.max(eye.y - 0.12, RADIUS + FLOOR_GAP);
    const spots = [];
    for (let i = -4; i <= 4; i++) for (const up of LIFTS) {
      const slant = (i / 4) * SLANT_MAX, u = Math.tan(slant) * away, y = low + up;
      if (wall.free(u, y) < RADIUS + 0.02) continue;
      const center = eye.clone().addScaledVector(normal, -away).addScaledVector(side, u).setY(y);
      spots.push({ center, normal, radius: RADIUS, dist: away, turn, slant: Math.abs(slant), out: 0, source: wall.source,
        cost: 0.5 * (turn / TURN_MAX) ** 2 + 0.35 * Math.abs(away - 1.7) / 1.5 + 0.35 * (i / 4) ** 2 + up });
    }
    spots.sort((a, b) => a.cost - b.cost);
    let best = null;
    for (const spot of spots) {
      if (best && spot.cost >= best.cost) break; // the rest can't be better
      const off = standOff(spot, eye);
      for (const out of off && away - off > WALL_MIN ? [0, off] : [0]) {
        const it = { ...spot, out, dist: away - out, center: spot.center.clone().addScaledVector(normal, out) };
        it.hidden = hidden(it, eye);
        if (it.hidden > HIDDEN_MAX) continue;
        it.cost += 0.9 * out + 1.6 * Math.max(0, it.hidden - 0.04) + (covers(it) ? 0.5 : 0);
        if (!best || it.cost < best.cost) best = it;
      }
    }
    return best;
  }

  // Walls the headset knows.
  function wallsFromPlanes(eye) {
    const out = [];
    for (const wall of surfaces.values()) {
      if (wall.kind !== 'wall' || wall.area < 0.8 || Math.abs(wall.normal.y) > 0.25) continue;
      const normal = wall.normal.clone().setY(0).normalize();
      if (_d.subVectors(eye, wall.center).dot(normal) < 0) normal.negate(); // it faces the player
      // Its outline in its own upright coordinates: along the wall from the
      // point nearest to the player, and height.
      const outline = [];
      for (let i = 0; i < wall.polygon.length; i += 2) {
        _v.set(wall.polygon[i], 0, wall.polygon[i + 1]).applyMatrix4(wall.matrix);
        outline.push((_v.x - eye.x) * normal.z - (_v.z - eye.z) * normal.x, _v.y);
      }
      out.push({ normal, at: wall.center, free: (u, y) => edgeDistance(outline, u, y), source: wall.virtual ? 'stand-in' : 'room setup' });
    }
    return out;
  }

  // A wall seen by the rays alone: the upright plane most hits agree on.
  function wallFromHits(eye) {
    const up = points.filter(({ n }) => Math.abs(n.y) < 0.35);
    if (up.length < 6) return null;
    let best = null, most = 0;
    const flat = (n, out) => out.copy(n).setY(0).normalize(), every = Math.ceil(up.length / 80);
    for (let i = 0; i < up.length; i += every) {
      const a = up[i];
      flat(a.n, _n);
      const d = a.p.dot(_n);
      const rays = new Set();
      let score = 0;
      for (const b of up) {
        if (Math.abs(b.p.dot(_n) - d) > 0.06 || flat(b.n, _v).dot(_n) < 0.88) continue;
        rays.add(b.ray); score++;
      }
      score *= Math.min(1, rays.size / 5);
      if (rays.size >= 3 && score > most) { most = score; best = { n: _n.clone(), d }; }
    }
    if (!best) return null;
    // Fit it to its hits: their mean, and the way they line up seen from above.
    const own = up.filter((b) => Math.abs(b.p.dot(best.n) - best.d) < 0.08 && flat(b.n, _v).dot(best.n) > 0.8);
    const mean = own.reduce((s, b) => s.add(b.p), new Vector3()).divideScalar(own.length);
    let xx = 0, xz = 0, zz = 0;
    for (const { p } of own) { const x = p.x - mean.x, z = p.z - mean.z; xx += x * x; xz += x * z; zz += z * z; }
    const along = 0.5 * Math.atan2(2 * xz, xx - zz);
    const right = new Vector3(Math.cos(along), 0, Math.sin(along));
    const normal = own.reduce((s, b) => s.add(flat(b.n, _v)), new Vector3()).normalize();
    const span = own.map(({ p }) => _d.subVectors(p, mean).dot(right));
    if (Math.max(...span) - Math.min(...span) > 0.45) {
      const n = new Vector3(-right.z, 0, right.x);
      if (n.dot(normal) < 0) n.negate();
      if (n.dot(normal) > 0.85) normal.copy(n);
    }
    if (_d.subVectors(eye, mean).dot(normal) < 0) normal.negate();
    return { normal, at: mean, free: () => Infinity, source: 'rays' };
  }

  // The place for the portal: { center, normal, radius, dist, source, sure }, or
  // null where there's no free wall. eye: Vector3; ahead: level unit vector.
  // sure: enough was seen of that very place; a wall out of the headset's room
  // setup always is.
  function pickWall(eye, ahead) {
    let best = null;
    for (const wall of wallsFromPlanes(eye)) {
      const site = placeOn(wall, eye, ahead);
      if (site && (!best || site.cost < best.cost)) best = site;
    }
    if (best) { best.sure = true; return best; }
    const wall = wallFromHits(eye);
    const site = wall && placeOn(wall, eye, ahead);
    if (!site) return null;
    const s = support(site, eye);
    // No rays to the place itself: what the fan saw round it has to do.
    site.seen = s.on;
    site.sure = s.on >= 4 || (probe.dead && support(site, eye, 1.7).on >= 6);
    return site;
  }

  // How high the ceiling is over a point: metres, or null if nothing tells.
  function pickCeiling(eye, over) {
    let best = null, off = 1.5;
    for (const s of surfaces.values()) {
      if (s.kind !== 'ceiling' || Math.abs(s.normal.y) < 0.9 || s.area < 0.5 || s.center.y < eye.y + 0.3) continue;
      if (s.normal.y > 0 && !/ceiling/i.test(s.label)) continue; // the top of a wardrobe
      const inv = s.inverse || (s.inverse = s.matrix.clone().invert());
      _p.copy(over).setY(s.center.y).applyMatrix4(inv);
      const d = inside(s.polygon, _p.x, _p.z) ? 0 : -edgeDistance(s.polygon, _p.x, _p.z);
      if (d < off || (d === off && s.center.y < best)) { off = d; best = s.center.y; }
    }
    if (best !== null) return best;
    // By the rays: the height that half of them are under. A lamp is lower.
    const high = points.filter(({ p, n }) => n.y < -0.8 && p.y > eye.y + 0.3).map(({ p }) => p.y).sort((a, b) => a - b);
    if (high.length >= 2) return high[Math.floor(high.length / 2)];
    // Walls out of a room setup reach up to it.
    for (const s of surfaces.values()) {
      if (s.kind !== 'wall' || s.area < 0.8) continue;
      for (let i = 0; i < s.polygon.length; i += 2) best = Math.max(best ?? 0, _p.set(s.polygon[i], 0, s.polygon[i + 1]).applyMatrix4(s.matrix).y);
    }
    return best > eye.y + 0.3 ? best : null;
  }

  // The desk in front of the player: { y, center, normal, polygon? }, or null.
  function pickDesk(eye, ahead) {
    const near = _s.copy(eye).addScaledVector(ahead, 0.5);
    let best = null;
    for (const s of surfaces.values()) {
      if (s.kind !== 'desk' || s.area < 0.08 || Math.abs(s.normal.y) < 0.9) continue;
      const y = s.center.y;
      if (y < 0.35 || y > eye.y - 0.12) continue;
      const inv = s.inverse || (s.inverse = s.matrix.clone().invert());
      _p.set(near.x, y, near.z).applyMatrix4(inv);
      const off = inside(s.polygon, _p.x, _p.z) ? 0 : -edgeDistance(s.polygon, _p.x, _p.z);
      if (off < 0.55 && (!best || y > best.y)) best = { y, surface: s, center: s.center.clone(), source: s.virtual ? 'stand-in' : 'room setup' };
    }
    if (best) return best;
    // Rays: level hits at desk height within reach, the height most agree on.
    const level = points.filter(({ p, n }) => Math.abs(n.y) > 0.85 && p.y > 0.35 && p.y < eye.y - 0.15
      && Math.hypot(p.x - near.x, p.z - near.z) < 0.6);
    if (level.length < 3) return null;
    level.sort((a, b) => a.p.y - b.p.y);
    const y = level[Math.floor(level.length / 2)].p.y;
    const own = level.filter(({ p }) => Math.abs(p.y - y) < 0.04);
    if (own.length < 3) return null;
    const center = own.reduce((s, { p }) => s.add(p), new Vector3()).divideScalar(own.length);
    return { y, surface: null, center, source: 'rays' };
  }

  return {
    surfaces, meshes, points, begin, end, update, addVirtual, addMesh, pickWall, pickDesk, pickCeiling, check, stopProbe,
    // How long the rays have been on the portal's place (s), -1: no such rays.
    checked: (time) => (probe.dead || !probe.at ? -1 : time - probe.since),
    get version() { return version; },
    get rays() { return sources.length || (virtual.length ? RAYS.length : 0); },
    // Has the headset's own room setup come in?
    get known() { for (const s of surfaces.values()) if (!s.virtual) return true; return false; },
  };
}

// Is (x, y) inside the polygon [x, y, ...]?
function inside(g, x, y) {
  let odd = false;
  for (let i = 0, j = g.length - 2; i < g.length; j = i, i += 2) {
    if ((g[i + 1] > y) !== (g[j + 1] > y) && x < ((g[j] - g[i]) * (y - g[i + 1])) / (g[j + 1] - g[i + 1]) + g[i]) odd = !odd;
  }
  return odd;
}
// Distance from (x, y) to the polygon's edge, negative outside.
function edgeDistance(g, x, y) {
  let d = Infinity;
  for (let i = 0, j = g.length - 2; i < g.length; j = i, i += 2) {
    const ax = g[j], ay = g[j + 1], bx = g[i] - ax, by = g[i + 1] - ay;
    const k = clamp(((x - ax) * bx + (y - ay) * by) / Math.max(1e-9, bx * bx + by * by), 0, 1);
    d = Math.min(d, Math.hypot(x - ax - k * bx, y - ay - k * by));
  }
  return inside(g, x, y) ? d : -d;
}

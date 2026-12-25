// Reads the real room for the opening, quickly: is there a wall to open the
// portal on, and a desk the bill must stay above?
//
// Three sources, whichever the headset gives (all optional):
// - hit tests: a fan of rays from the eyes, live, without any room setup
//   (Quest answers them from its depth sensor);
// - planes and meshes from the headset's own room setup, if it was ever done;
//   they come in two or three seconds after the session starts;
// - virtual surfaces (addVirtual), for the stand-in room where there is no
//   passthrough. They answer the rays too, so the same code runs everywhere.
//
// Everything is kept in the opening's space: metres, y up, floor at 0, fixed
// to the real room. toRoom turns the reference space into it.
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';

const deg = Math.PI / 180;

// The fan, in degrees from straight ahead: [right, up]. Nine rays spread over
// the size of the portal on a wall two metres off, four more down for a desk.
const RAYS = [
  [0, -4], [-17, -4], [17, -4], [0, 9], [-13, 8], [13, 8], [0, -17], [-15, -16], [15, -16],
  [0, -32], [-18, -40], [18, -40], [0, -54],
];

const WALL_MIN = 0.62, WALL_MAX = 4.8;   // how far off a wall can be, metres
const TURN_MAX = 58 * deg;               // how far to the side of straight ahead
const SLANT_MAX = 60 * deg;              // how much from the side a wall can be seen
const FLOOR_GAP = 0.12;                  // the portal keeps this far off the floor
const RADIUS_MIN = 0.45;
const OFF_MAX = 0.36;                    // a screen on its bracket stands this far off a wall at most
// Where the wall is half hidden by a desk or a sofa, the portal goes up and
// gets smaller: [share of its radius, metres up].
const LIFTS = [[1, 0], [0.88, 0.09], [0.76, 0.18], [0.66, 0.27], [0.6, 0.38]];
// Places in the disk to look at, in its radius: one in the middle, two rings.
const DISK = [0, 0, ...[0, 1, 2, 3, 4, 5].flatMap((i) => [0.5 * Math.cos(i * 1.047), 0.5 * Math.sin(i * 1.047)]), ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((i) => [0.95 * Math.cos(i * 0.6283 + 0.3), 0.95 * Math.sin(i * 0.6283 + 0.3)])];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3();
const _p = new Vector3(), _n = new Vector3(), _d = new Vector3(), _v = new Vector3();

// The radius a portal wants at a distance: about a doorway at two metres.
export const portalRadiusAt = (dist) => clamp(0.32 + 0.24 * dist, 0.50, 1.08);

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
    for (const { source } of sources) { try { source.cancel?.(); } catch { /* gone with its session */ } }
    sources = [];
    session = null;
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
      for (const { source, ray } of sources) {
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

  // Scores a disk on a wall by where it is seen: straight ahead, about two
  // metres off, not from the side, big. null if it can't be there.
  function rate(center, normal, radius, eye, ahead) {
    _d.subVectors(center, eye).setY(0);
    const dist = _d.length();
    if (dist < WALL_MIN || dist > WALL_MAX) return null;
    _d.divideScalar(dist);
    const turn = Math.acos(clamp(_d.dot(ahead), -1, 1));
    const slant = Math.acos(clamp(-_d.dot(normal), -1, 1));
    if (turn > TURN_MAX || slant > SLANT_MAX) return null;
    const cost = turn / TURN_MAX + 0.55 * (slant / SLANT_MAX) ** 2 + 0.35 * Math.abs(dist - 2) / 2 - 0.8 * Math.min(radius, 0.92);
    return { center, normal, radius, dist, turn, cost };
  }

  // How the live hits agree with a disk on a wall: the share of the rays
  // that go through it and end on it, short of it or beyond it.
  function support(site, eye) {
    let on = 0, near = 0, far = 0;
    for (const { p, n } of points) {
      _d.subVectors(p, eye);
      const down = _d.dot(site.normal);
      if (down > -1e-3) continue; // looks away from this wall
      const k = _v.subVectors(site.center, eye).dot(site.normal) / down; // 1: the hit is on the wall's plane
      if (_v.copy(eye).addScaledVector(_d, k).distanceTo(site.center) > site.radius * 1.05) continue;
      const gap = _v.subVectors(p, site.center).dot(site.normal); // toward the player
      if (gap < 0.1 && gap > -0.1 - (site.out || 0)) { if (Math.abs(n.y) < 0.5) on++; } else if (gap > 0) near++; else far++;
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
      if (o.center.y < site.center.y - site.radius) continue;
      o.inverse ||= o.matrix.clone().invert();
      blocks.push(o);
    }
    let behind = 0;
    const count = DISK.length / 2, side = _s.set(site.normal.z, 0, -site.normal.x);
    if (blocks.length) for (let i = 0; i < DISK.length; i += 2) {
      const x = DISK[i] * site.radius, y = DISK[i + 1] * site.radius;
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
      if (_p.copy(eye).addScaledVector(_d, _v.subVectors(site.center, eye).dot(site.normal) / down).distanceTo(site.center) > site.radius * 1.05) continue;
      hits++; out = Math.max(out, gap);
    }
    if (hits < 3) out = 0;
    for (const o of surfaces.values()) {
      if (o.kind !== 'thing' || Math.abs(o.normal.dot(site.normal)) < 0.9) continue;
      _d.subVectors(o.center, site.center);
      const gap = _d.dot(site.normal);
      if (gap > 0.02 && gap < OFF_MAX && _d.addScaledVector(site.normal, -gap).length() < site.radius + Math.sqrt(o.area) / 2) out = Math.max(out, gap);
    }
    return out && out + 0.015;
  }
  // The best size and height for a site: clear of the furniture before it, and
  // in front of a screen on the wall. room(y): how big a disk the wall takes there.
  function settle(site, eye, room) {
    const { radius, center, cost } = site;
    let best = null, least = Infinity;
    const off = standOff(site, eye);
    for (const out of off && site.dist - off > WALL_MIN ? [0, off] : [0]) for (const [share, up] of LIFTS) {
      const dist = site.dist - out, r = Math.max(RADIUS_MIN, Math.min(radius, portalRadiusAt(dist)) * share), y = center.y + up;
      if (room && room(y) < r) continue;
      const it = { ...site, out, dist, radius: r, center: center.clone().setY(y).addScaledVector(site.normal, out) };
      it.hidden = hidden(it, eye);
      it.cost = cost + 0.8 * Math.max(0, Math.min(radius, 0.92) - r) + 0.5 * up + 0.9 * out + 1.6 * Math.max(0, it.hidden - 0.04);
      if (it.cost < least) { least = it.cost; best = it; }
      if (it.hidden < 0.05 || r === RADIUS_MIN) break;
    }
    return best;
  }

  // Walls the headset knows: slide a disk along each and take the best spot.
  function wallsFromPlanes(eye, ahead) {
    const out = [], right = new Vector3(), up = new Vector3(0, 1, 0), c = new Vector3();
    const flats = [...surfaces.values()];
    for (const wall of flats) {
      if (wall.kind !== 'wall' || wall.area < 0.8 || Math.abs(wall.normal.y) > 0.25) continue;
      const normal = wall.normal.clone().setY(0).normalize();
      if (_d.subVectors(eye, wall.center).dot(normal) < 0) normal.negate(); // it faces the player
      right.crossVectors(up, normal);
      // Its outline in its own upright coordinates: along the wall, and height.
      const outline = [];
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < wall.polygon.length; i += 2) {
        c.set(wall.polygon[i], 0, wall.polygon[i + 1]).applyMatrix4(wall.matrix);
        const u = _d.subVectors(c, wall.center).dot(right);
        outline.push(u, c.y);
        lo = Math.min(lo, u); hi = Math.max(hi, u);
      }
      for (let u = lo + 0.5; u <= hi - 0.5 + 1e-6; u += 0.08) {
        const flat = _v.copy(wall.center).addScaledVector(right, u).setY(0).distanceTo(_d.copy(eye).setY(0));
        let radius = portalRadiusAt(flat);
        // As high as the eyes, almost; lower or smaller where the wall ends.
        let y = Math.max(eye.y - 0.12, radius + FLOOR_GAP);
        for (let k = 0; k < 4; k++) {
          const room = edgeDistance(outline, u, y) - 0.05;
          if (room >= radius) break;
          radius = Math.max(RADIUS_MIN, room);
          y = clamp(eye.y - 0.12, radius + FLOOR_GAP, eye.y + 0.2);
        }
        if (edgeDistance(outline, u, y) < radius) continue;
        c.copy(wall.center).addScaledVector(right, u).setY(y);
        const site = rate(c.clone(), normal.clone(), radius, eye, ahead);
        if (!site) continue;
        // Not over a door, a window, a screen or a picture, if there's a choice.
        for (const o of flats) {
          if (o === wall || !(o.kind === 'gap' || o.kind === 'thing') || Math.abs(o.normal.dot(normal)) < 0.9) continue;
          const depth = Math.abs(_d.subVectors(o.center, c).dot(normal));
          if (depth < 0.35 && Math.abs(_d.dot(right)) < radius + Math.sqrt(o.area) / 2 && Math.abs(_d.y) < radius + Math.sqrt(o.area) / 2) site.cost += 0.5;
        }
        site.source = wall.virtual ? 'stand-in' : 'room setup';
        site.room = (h) => edgeDistance(outline, u, h);
        out.push(site);
      }
    }
    return out;
  }

  // A wall seen by the rays alone: the upright plane most hits agree on.
  function wallFromHits(eye, ahead) {
    const up = points.filter(({ n }) => Math.abs(n.y) < 0.35);
    if (up.length < 6) return null;
    let best = null, most = 0;
    const flat = (n, out) => out.copy(n).setY(0).normalize();
    for (const a of up) {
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
    const lo = Math.min(...span), hi = Math.max(...span);
    if (hi - lo > 0.45) {
      const n = new Vector3(-right.z, 0, right.x);
      if (n.dot(normal) < 0) n.negate();
      if (n.dot(normal) > 0.85) normal.copy(n);
    }
    if (_d.subVectors(eye, mean).dot(normal) < 0) normal.negate();
    right.set(normal.z, 0, -normal.x);
    // Where the player looks at it, but not past what was seen of it.
    const toward = -ahead.dot(normal);
    const dist = _d.subVectors(eye, mean).dot(normal);
    const look = toward > 0.3 ? _p.copy(eye).addScaledVector(ahead, dist / toward) : _p.copy(eye).addScaledVector(normal, -dist);
    const us = own.map(({ p }) => _d.subVectors(p, mean).dot(right));
    const u = clamp(_d.subVectors(look, mean).dot(right), Math.min(...us) + 0.12, Math.max(...us) - 0.12);
    const radius = Math.min(0.8, portalRadiusAt(dist / Math.max(0.4, toward)));
    const center = mean.clone().addScaledVector(right, Number.isFinite(u) ? u : 0);
    center.y = Math.max(eye.y - 0.12, radius + FLOOR_GAP);
    const rough = rate(center, normal, radius, eye, ahead);
    const site = rough && settle(rough, eye);
    if (!site) return null;
    const s = support(site, eye);
    if (s.on < 4 || site.hidden > 0.3) return null;
    site.source = 'rays';
    site.seen = s.on;
    return site;
  }

  // The place for the portal: { center, normal, radius, dist, source }, or
  // null where there's no free wall. eye: Vector3; ahead: level unit vector.
  function pickWall(eye, ahead) {
    const known = wallsFromPlanes(eye, ahead).sort((a, b) => a.cost - b.cost);
    let best = null;
    for (let i = 0; i < known.length && i < 90; i++) {
      if (best && known[i].cost >= best.cost) break; // the rest can't be better
      const site = settle(known[i], eye, known[i].room);
      if (site && site.hidden <= 0.35 && (!best || site.cost < best.cost)) best = site;
    }
    return best || wallFromHits(eye, ahead);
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
    surfaces, meshes, points, begin, end, update, addVirtual, addMesh, pickWall, pickDesk,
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

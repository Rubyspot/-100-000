// The mixed reality opening of the $100,000 experience:
//
//   1. The scan: a golden ripple runs out over the real floor, walls and
//      furniture while the headset looks for a free wall and the desk.
//   2. The portal: a spark, a spiral of sparks, and the hole opens behind it,
//      1.5 metres across and squarely facing the player: on the wall, or
//      1.8 m in front of them where there is none.
//   3. As soon as it is open the gull is there: it lands on the rim, looks at
//      the player, then up to the ceiling.
//   4. A $100 bill comes through the ceiling and falls: "catch! catch!" It
//      glides over to half a metre in front of the face and sinks slowly from
//      there, never lower than the belly or the desk.
//   5. The player catches it. The gull flies over, clicks its beak and pulls
//      it out of the fingers. (Not caught: the gull picks it out of the air.)
//   6. It turns round, flies home through the portal, and the player follows.
//
// Space: its own, metres, y up, the real floor at 0, the way the headset
// measures it. `rig` is the player's place in it; the flight moves it at the
// end. The page puts `root` where the house is right behind the portal, and
// the player's real rig with it. What
// belongs to the real room (the light on its floor, the quiet room where
// there is no passthrough) goes along with the rig then, as the real room does.
import * as THREE from 'three';
import { RADIUS, createRoomScan } from './scan.js';
import { createPortal, PORTAL_OPEN_SEC, uniform } from './portal.js';
import { createSurfaces } from './surfaces.js';
import { createBill } from './bill.js';
import { createGrab } from './grab.js';
import { createBird } from './bird.js';
import { createGull } from './gull.js';
import { createSounds } from './sounds.js';
import { createQuietRoom } from './quiet-room.js';

// What to ask the XR session for (all optional but local-floor).
export const OPENING_FEATURES = ['local-floor', 'hand-tracking', 'plane-detection', 'mesh-detection', 'hit-test'];

const ASSETS = new URL('../assets/opening/', import.meta.url);

// ---------- the timing and the distances ----------

const SCAN_MIN = 1.5;        // s: a sure wall (from the room setup) is taken from here on
const SCAN_SURE = 2.3;       // a wall seen by the rays alone
const SCAN_MAX = 3.1;        // no wall by now: the portal opens in the air
const SCAN_LATE = 1.6;       // but this much later if the headset reads rooms and nothing of this one has come yet
const WAVE_SPEED = 3.3;      // m/s, the ripple
const GATHER_SEC = 0.42;     // the scan's marks run together into the spark
const CHECK_SEC = 0.3;       // the rays look at the portal's very place this long
const AIR_DIST = 1.80;       // m from the eyes to a portal in the air (Ilia, Jan 1 2027: half a metre further back than 1.30)
const GULL_LANDS = 2.0;      // s after the spark, the gull is on the rim: the hole has just opened
const GULL_LOOKS_UP = 0.45;  // s after it lands: something is coming
const BILL_AFTER = 0.80;     // s after it lands: the bill comes through the ceiling
const CEILING = 2.5;         // m, where nothing tells how high it is
const HEADROOM = 0.75, HIGHEST = 1.8; // m above the eyes, the least and the most the bill falls from
const AHEAD_MAX = 1.5;       // m in front of the player, the furthest it comes through the ceiling
const CATCH_DIST = 0.50;     // m from the eyes to the falling bill (Ilia: around 50 cm)
const TOP = 0.27;            // m above the eyes: from here on it sinks slowly (28 degrees up: in every headset's view)
const BELLY = 0.50;          // m below the eyes: never lower
const OVER_DESK = 0.12;      // m above the desk: never lower
const FETCH_AFTER = 0.6;     // s the player has the bill before the gull sets off
const FLIGHT_AFTER = 0.95;   // s after the gull took it
const FAST = 0.9, SLOW = 0.32; // m/s: over the room to the portal, and through it
const BEYOND = 1.35;         // m the flight goes on past the portal
const OPEN_AHEAD = 0.25;     // m before the portal's plane, the world opens all round: its rim is out of view by then

const clamp = THREE.MathUtils.clamp;
const smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const UP = new THREE.Vector3(0, 1, 0);

// ctx: { renderer, scene, rig, camera, listener, platform, options, makeGull,
//        onPortal, onCaught, onTaken, onEnter, onDone }
export function createOpening(ctx) {
  const { renderer, scene, listener = null } = ctx;
  // The player in the opening's own space: `rig` is where their reference space
  // stands in it, `camera` the page's camera there (for a flat screen).
  const rig = new THREE.Group(), camera = new THREE.PerspectiveCamera();
  rig.add(camera);
  function readCamera() {
    const c = ctx.camera;
    if (camera.fov !== c.fov || camera.aspect !== c.aspect) { camera.fov = c.fov; camera.aspect = c.aspect; camera.near = c.near; camera.far = c.far; camera.updateProjectionMatrix(); }
    camera.position.copy(c.position); camera.quaternion.copy(c.quaternion);
  }
  const root = new THREE.Group();
  root.name = 'opening';
  root.visible = false;
  scene.add(root);
  const room = new THREE.Group(); // what is fixed to the real room
  root.add(room);

  const toRoom = new THREE.Matrix4();     // the reference space (or the camera's parent) in the scene
  const roomInv = new THREE.Matrix4();
  const stood = new THREE.Vector3();      // where the rig is at the start
  const scanMake = () => createRoomScan({ toRoom });
  let scan = scanMake();
  const portal = createPortal({ parent: root });
  const surfaces = createSurfaces({ parent: room, portal });
  const quiet = createQuietRoom({ parent: room });
  const bill = createBill({ parent: root, url: new URL('bill.jpg', ASSETS).href, light: { center: portal.uniforms.center, at: uniform(new THREE.Vector3()) } });
  const grab = createGrab({ parent: root, toRoom, element: renderer.domElement });
  grab.camera = camera;
  const sounds = createSounds({ listener, url: new URL('opening.mp3', ASSETS).href, table: new URL('opening.json', ASSETS).href, space: root });

  // Where the world behind the portal belongs: at the floor under its middle,
  // -Z the way the player flies in. And the portal itself: its middle, +Z to
  // the player, scaled to the open hole's radius.
  const entry = new THREE.Object3D(), hole = new THREE.Object3D();
  entry.name = 'opening-entry'; hole.name = 'opening-portal';
  root.add(entry, hole);

  let gull = null, bird = null;

  // ---------- the player ----------

  const head = new THREE.Matrix4();        // the eyes' pose in the scene
  const player = { eye: new THREE.Vector3(0, 1.6, 0), look: new THREE.Vector3(0, 0, -1), ahead: new THREE.Vector3(0, 0, -1), forward: new THREE.Vector3(0, 0, -1) };
  let seen = false; // a pose has come in
  function readHead(f) {
    readCamera();
    rig.updateMatrixWorld(true);
    toRoom.copy(rig.matrixWorld);
    let ok = false;
    if (f.frame && f.ref) {
      const pose = f.frame.getViewerPose(f.ref);
      if (pose) { head.fromArray(pose.transform.matrix).premultiply(toRoom); ok = true; }
    } else if (!f.session) { camera.updateWorldMatrix(true, false); head.copy(camera.matrixWorld); ok = true; }
    if (!ok) return seen;
    seen = true;
    player.eye.setFromMatrixPosition(head);
    player.look.set(0, 0, -1).transformDirection(head);
    // Level and ahead, also for someone who looks at their feet.
    _a.copy(player.look).setY(0);
    if (_a.lengthSq() < 0.09) { _b.set(0, 1, 0).transformDirection(head).setY(0); _a.addScaledVector(_b, player.look.y < 0 ? 1 : -1); }
    if (_a.lengthSq() > 1e-4) player.ahead.copy(_a).normalize();
    return true;
  }
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion();

  // ---------- the state ----------

  const s = {
    phase: 'idle', t: 0, at: 0, started: 0, wave: 0, next: 0, ticks: 0, marked: 0,
    site: null, onWall: false, lit: 0, landed: 0, dropped: 0, called: 0, caught: 0, taken: 0, flying: 0, entered: 0, shut: false,
    dim: 0, dimTo: 0, lowest: 1, desk: null, grounded: null, deskAt: 0, passthrough: true, warm: 0, paper: 0, swing: 0,
    holder: null, missed: false, told: false, rushed: false, looked: false,
  };
  const column = new THREE.Vector3();   // where the bill comes down
  const above = new THREE.Vector3();    // where it came through the ceiling
  const go = (phase) => { s.phase = phase; s.at = s.t; };
  // The gull speaks up from far away, so its words carry over the sparks.
  const say = (words, level = 1) => gull.say(words, { level: level * clamp(bird.pos.distanceTo(player.eye) / 1.1, 1, 2.4) });
  const since = (moment) => (moment ? s.t - moment : -1);

  // ---------- 1. the scan ----------

  function beginScan(f) {
    // Passthrough only where the session says so: Vision Pro's Safari doesn't
    // say (no environmentBlendMode), and there the depth-only hands showed as
    // black skeletons over an empty room (Ilia, Jan 1 2027).
    const blend = f.session?.environmentBlendMode;
    s.passthrough = blend === 'alpha-blend' || blend === 'additive';
    quiet.visible = !s.passthrough;
    grab.occlude = s.passthrough; // until the portal is behind the player: the page draws hands from there
    if (!s.passthrough) {
      quiet.place(player.eye, player.ahead);
      quiet.surfaces(scan);
    }
    scan.begin(f.session);
    s.started = s.t;
    surfaces.startWave(_a.copy(player.eye).setY(0).addScaledVector(player.ahead, 0.35));
    s.wave = s.t;
    s.next = 0; s.marked = 0;
    sounds.play('scan', { gain: 0.45 });
    s.dimTo = 0.14;
    go('scan');
  }

  function runScan(f) {
    const k = s.t - s.started;
    const max = SCAN_MAX + (!scan.surfaces.size && !scan.points.length && /plane-detection|mesh-detection|hit-test/.test(f.session?.enabledFeatures?.join() ?? '') ? SCAN_LATE : 0);
    scan.update({ frame: f.frame, ref: f.ref, time: s.t, head });
    surfaces.sync(scan);
    // The ripple; a second one if the room takes longer to read. It ends as
    // the portal's place is settled.
    let w = s.t - s.wave;
    if (w > 1.75 && k < max - 0.6 && s.phase === 'scan') {
      surfaces.startWave(_a.copy(player.eye).setY(0).addScaledVector(player.ahead, 0.35));
      s.wave = s.t; w = 0;
    }
    const end = s.phase === 'gather' ? 1 - smooth((s.t - s.at) / (GATHER_SEC * 0.75)) : 1;
    surfaces.setWave(w * WAVE_SPEED * (0.75 + 0.25 * smooth(w)), end * (1 - smooth((w - 1.05) / 0.65)));
    // What the rays touched lights up when the first ripple gets there.
    const front = (s.t - s.started) * WAVE_SPEED * 0.9;
    for (; s.marked < scan.points.length && s.marked < 900; s.marked++) {
      const point = scan.points[s.marked];
      if (point.p.distanceTo(surfaces.uniforms.origin.value) > front) break;
      if (surfaces.mark(point, s.t) && s.t > s.ticks) {
        s.ticks = s.t + 0.07;
        sounds.play('tick', { at: point.p, gain: 0.10 + 0.06 * Math.random(), rate: 0.75 + 0.6 * Math.random() });
      }
    }
    if (s.phase !== 'scan' || k < 0.5 || s.t < s.next) return;
    s.next = s.t + 0.15;
    // Is there a wall? What looks like one is looked at more closely.
    let site = null;
    if (ctx.options?.wall !== false) { // false, for tests: as if there were none
      try {
        site = scan.pickWall(player.eye, player.ahead);
        if (site) scan.check(site, player.eye, f.ref, s.t);
      } catch (err) { console.warn('Reading the room failed:', err); }
    } else if (k >= SCAN_MIN) return choose(null);
    if (k < SCAN_MIN) return;
    const checked = scan.checked(s.t);
    const sure = site?.sure && (checked < 0 || checked > CHECK_SEC) && (site.source !== 'rays' || k > SCAN_SURE || site.seen > 9);
    if (sure || k > max) choose(site?.sure ? site : null);
  }

  // The portal's place is settled: the marks run together there.
  function choose(site) {
    s.onWall = !!site;
    findDesk(true);
    if (!site) {
      // In the air, straight ahead, clear of the desk they sit at.
      const center = player.eye.clone().addScaledVector(player.ahead, AIR_DIST);
      center.y = clamp((s.desk?.y ?? 0) + RADIUS + 0.04, Math.max(player.eye.y - 0.10, RADIUS + 0.12), player.eye.y + 0.22);
      site = { center, normal: player.ahead.clone().negate(), radius: RADIUS, dist: AIR_DIST, source: 'air' };
    }
    s.site = site;
    player.forward.subVectors(site.center, player.eye).setY(0).normalize();
    entry.position.copy(site.center).setY(0);
    entry.quaternion.setFromAxisAngle(UP, Math.atan2(-player.forward.x, -player.forward.z));
    portal.uniforms.center.value.copy(site.center);
    portal.uniforms.normal.value.copy(site.normal);
    portal.uniforms.right.value.crossVectors(UP, site.normal).normalize();
    sounds.play('gather', { at: site.center, gain: 0.7 });
    s.dimTo = 0.3;
    go('gather');
  }

  // The desk, for the bill's lowest height and for the sparks that bounce on it.
  function findDesk(now = false) {
    if (!now && s.t < s.deskAt) return;
    s.deskAt = s.t + 0.5;
    let desk = null;
    try { desk = scan.pickDesk(player.eye, player.ahead); } catch { /* none, then */ }
    if (desk) s.desk = desk;
    s.lowest = Math.max(player.eye.y - BELLY, s.desk ? s.desk.y + OVER_DESK : 0);
    s.lowest = Math.min(s.lowest, player.eye.y - 0.12);
    if (!now && s.desk === s.grounded) return;
    s.grounded = s.desk;
    portal.ground(0, s.desk ? deskBox(s.desk) : null);
  }
  function deskBox(desk) {
    const g = desk.surface?.polygon;
    if (!g) return { x: desk.center.x, z: desk.center.z, cos: 1, sin: 0, halfX: 0.32, halfZ: 0.26, y: desk.y };
    // The box round its outline, in its own directions.
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < g.length; i += 2) { x0 = Math.min(x0, g[i]); x1 = Math.max(x1, g[i]); z0 = Math.min(z0, g[i + 1]); z1 = Math.max(z1, g[i + 1]); }
    const m = desk.surface.matrix;
    _a.set((x0 + x1) / 2, 0, (z0 + z1) / 2).applyMatrix4(m);
    _b.set(1, 0, 0).transformDirection(m).setY(0).normalize();
    return { x: _a.x, z: _a.z, cos: _b.x, sin: _b.z, halfX: (x1 - x0) / 2, halfZ: (z1 - z0) / 2, y: desk.y };
  }

  // ---------- 2. the portal ----------

  function light() {
    scan.end(); // no more rays: all of the headset's time is the portal's now
    surfaces.setWave(0, 0);
    portal.open(s.site, s.t, { onWall: s.onWall });
    findDesk(true);
    s.lit = s.t;
    s.dimTo = 0.42;
    sounds.play('ignite', { at: s.site.center, gain: 1.5 });
    go('open');
    tell();
  }
  // The world can be put behind the portal now.
  function tell() {
    if (s.told) return;
    s.told = true;
    ctx.onPortal?.({ entry, portal: hole, center: s.site.center, normal: s.site.normal, radius: s.site.radius, onWall: s.onWall, source: s.site.source });
  }

  // ---------- 3 to 5. the gull and the bill ----------

  const events = {
    onLand() { s.landed = s.t; portal.kick(s.t); },
    onClick() {},
    onSnap(fromHand) {
      if (fromHand) sounds.play('tug1', { at: bill.root.position, gain: 0.8 });
      s.holder?.pulse(0.7, 40);
    },
    onTug(k) { sounds.play(k > 0.5 ? 'tug2' : 'tug1', { at: bill.root.position, gain: 0.55 + 0.35 * k, rate: 0.95 + 0.2 * k }); },
    onTaken(fromHand) {
      s.taken = s.t;
      sounds.play(fromHand ? 'snatch' : 'catch', { at: bill.root.position, gain: fromHand ? 0.95 : 0.6 });
      s.holder?.pulse(1, 90);
      s.holder = null;
      s.missed = !fromHand;
      go('taken');
      ctx.onTaken?.({ fromHand });
    },
    onThrough() { portal.kick(s.t); say('laugh', 0.75); },
    onGone() {},
  };

  // On the rim: a look at the player, then up to where the bill will come.
  function runRim(f) {
    if (since(s.landed) < GULL_LOOKS_UP) return bird.watch(player.eye);
    if (!s.looked) { s.looked = true; findCeiling(f); say('call'); }
    bird.watch(above);
    if (since(s.landed) > BILL_AFTER) drop();
  }

  // Where the bill comes through the ceiling: before the portal, so far from
  // the player that they see it without looking straight up; on a flat screen,
  // where nobody can look up, just inside the picture.
  function findCeiling(f) {
    const { eye, forward } = player;
    const slope = f.session ? 1.5 : 1 / Math.tan(Math.max(20, camera.fov / 2 - 5) * (Math.PI / 180)), most = f.session ? AHEAD_MAX : 9;
    _b.crossVectors(forward, UP).multiplyScalar(Math.random() < 0.5 ? 0.14 : -0.14);
    const put = (high) => {
      const far = Math.min(most, _a.subVectors(portal.place.center, eye).dot(forward) - (s.onWall ? 0.3 : 0.1));
      above.copy(eye).addScaledVector(forward, Math.max(CATCH_DIST, Math.min(far, (high - eye.y) * slope))).add(_b).setY(high);
    };
    put(Math.max(CEILING, eye.y + HEADROOM));
    let high = null;
    try { high = scan.pickCeiling(eye, above); } catch { /* as if nothing told */ }
    if (high !== null) put(Math.min(high, eye.y + HIGHEST));
  }

  function drop() {
    s.dropped = s.t;
    column.copy(player.eye).addScaledVector(player.forward, CATCH_DIST);
    findDesk(true);
    // A note swings across its length: slantwise to the player, so that both
    // the swing and its face show. Its top edge is the far one, so it comes
    // down the right way up for the player.
    const slant = 0.75 + 0.25 * Math.random();
    s.swing = Math.atan2(player.forward.x, -player.forward.z) + (Math.random() < 0.5 ? slant + Math.PI : -slant);
    bill.swing(s.swing, _c.subVectors(player.eye, above), player.eye.y);
    bill.drop({ from: above, column: above, top: player.eye.y + TOP, lowest: s.lowest });
    sounds.play('bright', { at: above, gain: 0.4, rate: 0.84 });
    sounds.play('paper2', { at: above, gain: 0.7, rate: 0.85, delay: 0.25 });
    s.called = 0;
    ctx.onBill?.();
    s.dimTo = 0.16;
    go('fall');
  }

  function runFall(dt) {
    findDesk();
    // Its column stays half a metre from the face, but never hurries.
    _a.copy(player.eye).addScaledVector(player.forward, CATCH_DIST).sub(column).setY(0);
    const off = _a.length();
    if (off > 0.03) column.addScaledVector(_a, (Math.min(off, 0.15) * dt) / off);
    // It glides over there on its way down.
    const { y } = bill.state, top = player.eye.y + TOP;
    bill.column = s.caught ? column : _b.lerpVectors(above, column, smooth((above.y - y) / Math.max(0.1, above.y - top)));
    bill.lowest = s.lowest;
    bird?.watch(bill.root.position);
    // A hand close by: the paper's edge catches the light, and the air of it.
    const near = grab.nearest(bill.root.position);
    bill.lamp.hint.value = damp(bill.lamp.hint.value, smooth((0.24 - near) / 0.14), 9, dt);
    for (const h of grab.list) if (h.kind === 'hand' || h.kind === 'controller') bill.blow(h.kind === 'hand' ? h.palm : h.at, h.velocity, dt);
    // Its rustle at the end of each swing.
    if (bill.mode === 'fall' && s.t > s.paper) {
      const v = Math.hypot(bill.velocity.x, bill.velocity.z);
      if (v < 0.09 || s.t > s.paper + 1.4) {
        s.paper = s.t + 0.62;
        sounds.play(`paper${1 + Math.floor(Math.random() * 3)}`, { at: bill.root.position, gain: 0.5 + 0.2 * Math.random(), rate: 0.9 + 0.25 * Math.random() });
      }
    }
    // "Catch! Catch!" as it comes within reach, and again half way down.
    if (!bird.busy && !bird.fetching) {
      if (!s.called) { if (y < top + 0.32) { say('catch'); s.called = s.t; } } else if (since(s.called) > 3.0 && y - s.lowest > 0.2) { say('catch2'); s.called = s.t; }
    }
    if (bill.mode === 'fall') {
      const holder = grab.tryCatch(bill);
      if (holder) return take(holder);
    }
    // Nobody caught it: the gull does, as it gets to its lowest.
    if (!bird.busy && !bird.fetching && bird.mode === 'perch' && bill.mode === 'fall' && y - s.lowest < 0.10) bird.fetch();
  }

  function take(holder) {
    s.holder = holder;
    bird.holder = holder;
    // From further off (a look and a pinch, a press on the screen) it takes longer.
    bill.hold(holder.grip, holder.u, holder.v, { seconds: clamp(bill.root.position.distanceTo(holder.at) / 2.5, 0.13, 0.5) });
    bill.lamp.hint.value = 1;
    holder.pulse(0.6, 60);
    sounds.play('catch', { at: bill.root.position, gain: 1 });
    if (!s.caught) {
      sounds.play('bright', { at: bill.root.position, gain: 0.5, delay: 0.05 });
      ctx.onCaught?.({ how: holder.how, side: holder.side });
    }
    s.caught = s.t;
    go('held');
  }

  function runHeld(dt) {
    bird.watch(bill.root.position);
    bill.lamp.hint.value = damp(bill.lamp.hint.value, 0, 4, dt);
    if (!bird.busy && !bird.fetching && since(s.caught) > FETCH_AFTER) bird.fetch();
    if (s.holder && !s.holder.held(dt) && !bird.tugging) {
      // Let go: it falls on from there.
      column.copy(bill.root.position);
      s.holder = null; bird.holder = null;
      bill.fall({ speed: bill.velocity, column, lowest: Math.min(s.lowest, bill.root.position.y), keep: true });
      go('fall');
    }
  }

  // ---------- 6. the flight ----------

  const way = { from: new THREE.Vector3(), to: new THREE.Vector3(), home: new THREE.Vector3(), near: 1, gone: 0, speed: 0, length: 1, out: new THREE.Vector3(), n0: new THREE.Vector3(), c0: new THREE.Vector3(), table: new Float32Array(33) };
  // The way over the room: from the eyes to the middle of the hole, coming
  // round to go square through it. k: 0..1.
  function wayPoint(k, out) {
    const m = way.near, k2 = k * k, k3 = k2 * k;
    const h0 = 2 * k3 - 3 * k2 + 1, h1 = k3 - 2 * k2 + k, h2 = -2 * k3 + 3 * k2, h3 = k3 - k2;
    out.copy(way.from).multiplyScalar(h0).addScaledVector(way.out, h1 * m).addScaledVector(way.to, h2).addScaledVector(player.forward, h3 * m);
    return out;
  }
  function beginFlight() {
    way.home.copy(rig.position);
    way.from.copy(player.eye).setY(0);
    way.to.copy(portal.place.center).setY(0);
    way.out.subVectors(way.to, way.from);
    way.near = Math.max(0.05, way.out.length());
    way.out.normalize();
    // Someone who walked up to the portal, or past it, just goes straight on.
    if (way.out.dot(player.forward) < 0.3) way.out.copy(player.forward);
    way.n0.copy(portal.place.normal); way.c0.copy(portal.place.center);
    let d = 0;
    wayPoint(0, _a);
    for (let i = 1; i <= 32; i++) { wayPoint(i / 32, _b); d += _a.distanceTo(_b); way.table[i] = d; _a.copy(_b); }
    way.length = d;
    way.gone = 0; way.speed = 0;
    s.flying = s.t;
    s.dimTo = 0.3;
    portal.ground(0, null);
    go('flight');
  }
  function runFlight(dt) {
    // Quicker over the room, then slow and even through the portal and on.
    const left = way.length - way.gone, all = way.length + BEYOND;
    const cruise = SLOW + (FAST - SLOW) * smooth((left - 0.55) / 1.1);
    const stop = Math.sqrt(Math.max(0, 2 * 0.24 * (all - way.gone)));
    const want = Math.min(cruise, stop);
    way.speed += clamp(want - way.speed, -0.7 * dt, 0.45 * dt);
    way.gone = Math.min(all, way.gone + way.speed * dt);
    if (way.gone < way.length) {
      let i = 1;
      while (i < 32 && way.table[i] < way.gone) i++;
      const a = way.table[i - 1], b = way.table[i];
      wayPoint((i - 1 + (way.gone - a) / Math.max(1e-6, b - a)) / 32, _a);
    } else _a.copy(way.to).addScaledVector(player.forward, way.gone - way.length);
    rig.position.x = way.home.x + _a.x - way.from.x;
    rig.position.z = way.home.z + _a.z - way.from.z;
    rig.updateMatrixWorld(true);
    // The portal comes off the wall, turns square to the flight, and its
    // middle meets the player's head, wherever they lean. It stays as it is
    // in size: 1.5 metres across.
    const k = smooth((s.t - s.flying) / 1.1), near = smooth(1 - (left - 0.25) / Math.max(0.6, way.length - 0.25));
    portal.uniforms.solid.value = s.onWall ? 1 - smooth((s.t - s.flying) / 0.5) : 0;
    portal.place.normal.copy(way.n0).lerp(_b.copy(player.forward).negate(), k).normalize();
    _c.crossVectors(player.forward, UP);
    const aside = clamp(_b.subVectors(player.eye, way.c0).dot(_c), -0.6, 0.6) * near;
    portal.place.center.copy(way.c0).addScaledVector(_c, aside);
    portal.place.center.y += (player.eye.y - 0.06 - way.c0.y) * Math.max(near, 0.5 * k);
    // Through: from here the world is all round.
    const ahead = _b.subVectors(portal.place.center, player.eye).dot(player.forward);
    if (!s.rushed && ahead < 0.62) { s.rushed = true; sounds.play('through', { gain: 0.5 }); portal.kick(s.t); }
    if (!s.entered && ahead < OPEN_AHEAD) {
      s.entered = s.t;
      s.dimTo = 0; s.dim = 0; portal.dim = 0;
      surfaces.group.visible = false;
      quiet.visible = false;
      grab.occlude = false;
      ctx.onEnter?.();
    }
    // Once through, the portal closes at once (Ilia, Jan 1 2027: "close right
    // after viewer get in"): a quick fade, then it is gone.
    if (s.entered && !s.shut) {
      portal.level = 1 - smooth(since(s.entered) / 0.3);
      if (since(s.entered) >= 0.3) { s.shut = true; portal.close(); }
    }
    if (way.gone > all - 0.004) finish();
  }
  function finish() {
    if (s.phase === 'done') return;
    if (!s.entered) { s.entered = s.t; ctx.onEnter?.(); }
    grab.occlude = false;
    go('done');
    portal.close();
    bird?.hide();
    bill.hide();
    quiet.visible = false;
    surfaces.group.visible = false;
    sounds.stop();
    root.visible = false;
    ctx.onDone?.({ entry, caught: !!s.caught && !s.missed });
  }

  // ---------- each frame ----------

  // Every material is drawn once, unseen, in the scan's first moments: a
  // headset builds its version of a shader when it first draws it, and that
  // must not happen while something moves.
  function warmUp() {
    if (s.warm > 12) return;
    s.warm++;
    if (s.warm === 2) { portal.group.visible = true; portal.level = 0; portal.uniforms.hole.value = 0; }
    if (s.warm === 4) { bill.place(_a.set(0, -60, 0)); bill.visible = true; }
    if (s.warm === 6) { bill.visible = false; if (gull) { gull.object.visible = true; gull.object.position.set(0, -60, 0); } }
    if (s.warm === 8 && gull) gull.object.visible = false;
  }

  const roomPoint = (p, out) => out.copy(p).applyMatrix4(roomInv);
  function shadows() {
    const outside = (p) => _c.subVectors(p, portal.place.center).dot(portal.place.normal) > 0.02;
    if (gull?.object.visible && bird.mode !== 'perch' && s.lit && outside(bird.pos)) {
      _q.copy(gull.object.quaternion);
      _b.set(1, 0, 0).applyQuaternion(_q);
      shadow(bird.pos, 0.30, 0.55, 1.5, Math.atan2(_b.z, _b.x));
    }
    if (bill.visible && s.dropped && bill.mode !== 'slip' && outside(bill.root.position)) shadow(bill.root.position, 0.075, 0.5, 1.5, s.swing);
    // The ceiling glows where it comes through.
    if (s.phase === 'fall' && !s.caught) {
      const k = since(s.dropped);
      surfaces.glow(roomPoint(above, _a), 0.10 + 0.13 * smooth(k / 0.5), 0.75 * smooth(k / 0.25) * (1 - smooth((k - 0.7) / 0.9)));
    }
  }
  function shadow(at, size, dark, long, angle) {
    roomPoint(at, _a);
    surfaces.shadow(_a, 0, size, dark, long, angle);
    if (s.desk) {
      const d = s.desk, box = d.box || (d.box = deskBox(d));
      const x = _a.x - box.x, z = _a.z - box.z, lx = x * box.cos + z * box.sin, lz = z * box.cos - x * box.sin;
      if (_a.y > d.y && Math.abs(lx) < box.halfX && Math.abs(lz) < box.halfZ) surfaces.shadow(_a, d.y, size, dark, long, angle);
    }
  }

  function update(f) {
    if (s.phase === 'idle' || s.phase === 'done') return;
    const dt = Math.min(0.1, Math.max(0, f.dt ?? 0));
    s.t = f.time;
    if (!readHead(f)) return;
    grab.update({ frame: f.frame, ref: f.ref, session: f.session, dt }, head);
    // The real room goes along with the rig.
    room.position.subVectors(rig.position, stood);
    roomInv.makeTranslation(-room.position.x, -room.position.y, -room.position.z);
    surfaces.begin(s.t);

    if (s.phase === 'wait') beginScan(f);
    if (s.phase === 'scan' || s.phase === 'gather') {
      warmUp();
      runScan(f);
      if (s.phase === 'gather') {
        const k = (s.t - s.at) / GATHER_SEC;
        surfaces.gather(s.site.center, clamp(k, 0, 1));
        if (k >= 1) light();
      }
    } else if (s.phase === 'open') {
      scan.update({ frame: f.frame, ref: f.ref, time: s.t }); // the room setup may come in only now
      if (bird?.mode === 'gone' && since(s.lit) > GULL_LANDS - bird.needs) bird.arrive(player, bird.needs);
      if (since(s.lit) > PORTAL_OPEN_SEC + 0.3) s.dimTo = 0.26;
      if (s.landed) runRim(f);
      if (!bird && since(s.lit) > PORTAL_OPEN_SEC + 0.8) { s.taken = s.t; go('taken'); } // no gull at all: straight on
    } else if (s.phase === 'fall') runFall(dt);
    else if (s.phase === 'held') runHeld(dt);
    else if (s.phase === 'taken') { bird?.watch(null); if (since(s.taken) > FLIGHT_AFTER) beginFlight(); }
    if (s.phase === 'flight') runFlight(dt);
    if (s.phase === 'done') return;

    // The bill first where a hand or the air has it, the gull first where the
    // beak has it.
    const beakHas = !!bird?.has;
    if (!beakHas) bill.update(dt);
    if (bird) { bird.holder = s.holder; bird.update(s.t, dt, player); }
    if (beakHas || bird?.has) bill.update(dt);

    // Light and dark.
    s.dim = damp(s.dim, s.dimTo, s.dimTo > s.dim ? 3.2 : 1.8, dt);
    portal.dim = s.passthrough ? s.dim : 0;
    quiet.level.value = 1 - s.dim * 0.9;
    const lit = s.lit && !s.entered ? smooth((s.t - s.lit) / 0.5) : 0;
    quiet.update(dt, lit);
    // The portal's light on walls and furniture is for the stand-in room only: on
    // the real ones it looked like yellow highlights that never went (Ilia, Dec 29).
    surfaces.light = s.passthrough ? 0 : lit;
    surfaces.lightFrom(roomPoint(portal.uniforms.center.value, _a), _b.copy(portal.uniforms.normal.value).transformDirection(roomInv));
    bill.lamp.glow.value = lit * clamp(1.6 - 0.45 * bill.root.position.distanceTo(portal.place.center), 0.15, 1);
    if (s.lit) portal.update(s.t, dt, f.pixel ?? pixel(f));
    // On its way through: a burst of sparks.
    shadows();
    surfaces.end();
    surfaces.rest();
    hole.position.copy(portal.place.center);
    hole.quaternion.setFromRotationMatrix(_m.makeBasis(portal.uniforms.right.value, UP, portal.uniforms.normal.value));
    hole.scale.setScalar(Math.max(1e-4, portal.place.radius * portal.hole));
    // The ring burns on, quieter once it is open.
    if (s.lit) {
      const open = smooth((s.t - s.lit) / 0.6) * (s.entered ? 1 - smooth(since(s.entered) / 0.8) : 1);
      sounds.loop('sparks', open * (0.85 - 0.5 * smooth((s.t - s.lit - 2) / 2)), portal.place.center, 0.3);
      sounds.loop('hum', open * 0.24, portal.place.center, 0.6);
    }
  }
  const _m = new THREE.Matrix4();

  // The size of a pixel in radians, for lines that must not get thinner.
  function pixel(f) {
    if (!f.session) return (camera.fov * Math.PI) / 180 / Math.max(1, renderer.domElement.height);
    const v = f.frame.getViewerPose(f.ref)?.views[0];
    if (!v || px) return px || 0.0009;
    const layer = f.session.renderState.baseLayer || f.session.renderState.layers?.[0];
    const high = layer?.textureHeight || layer?.framebufferHeight || 1700;
    px = (2 / v.projectionMatrix[5]) / high;
    return px;
  }
  let px = 0;

  // ---------- outside ----------

  function reset() {
    s.phase = 'idle';
    Object.assign(s, { started: 0, lit: 0, landed: 0, dropped: 0, called: 0, caught: 0, taken: 0, flying: 0, entered: 0, shut: false, dim: 0, dimTo: 0, desk: null, grounded: null, deskAt: 0, warm: 0, paper: 0, holder: null, missed: false, site: null, ticks: 0, told: false, rushed: false, looked: false });
    seen = false; px = 0;
    scan.end();
    scan = scanMake();
    portal.close(); portal.dim = 0; portal.level = 1;
    surfaces.clear(); surfaces.group.visible = true;
    quiet.visible = false;
    bird?.hide();
    bill.hide();
    sounds.stop();
    room.position.set(0, 0, 0);
    root.visible = false;
  }

  const ready = Promise.all([
    bill.ready,
    sounds.ready,
    (ctx.makeGull || createGull)(ctx, { add: false }).then((g) => {
      gull = g;
      gull.object.visible = false;
      root.add(gull.object);
      const { gate } = ctx.options || {};
      bird = createBird({ gull, bill, portal, events, space: root, gate: gate ? (out) => entry.localToWorld(out.fromArray(gate)) : null });
    }).catch((err) => { console.warn('The opening goes on without its gull:', err); }),
    // Where no session can show the real room, the quiet one is loaded now;
    // else only if a session turns out to be without it.
    Promise.resolve(navigator.xr?.isSessionSupported?.('immersive-ar')).catch(() => false).then((ar) => (ar ? null : quiet.load())),
  ]).then(() => {});

  // Every shader of the opening, made before it starts: a headset stands still
  // for a moment for each one it has to make while it plays. What is hidden or
  // out of view would be left out, so for this all of it counts as seen (`make`
  // makes them for whatever is seen); that is put back before the next frame.
  function compile(make = ctx.compile) {
    const was = [];
    root.traverse((o) => { was.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
    try { make?.(root); } catch (err) { console.warn('Shaders will be made as they are drawn:', err.message || err); }
    for (const [o, visible, culled] of was) { o.visible = visible; o.frustumCulled = culled; }
  }

  return {
    ready, compile,
    // The world goes at `entry` (floor level, -Z the way in); `portal` is the
    // open hole: its middle, +Z to the player, scale = its radius now.
    entry, portal: hole, features: OPENING_FEATURES, root, rig, player, beyond: BEYOND,
    start() { reset(); stood.copy(rig.position); root.visible = true; s.phase = 'wait'; },
    update,
    // Straight to the end, as if it had all been played.
    skip() {
      if (s.phase === 'idle' || s.phase === 'done') return;
      if (!s.site) choose(null);
      tell();
      const { forward } = player;
      rig.position.x += s.site.center.x + forward.x * BEYOND - player.eye.x;
      rig.position.z += s.site.center.z + forward.z * BEYOND - player.eye.z;
      rig.updateMatrixWorld(true);
      finish();
    },
    stop() { reset(); },
    dispose() {
      reset();
      grab.dispose(); portal.dispose(); surfaces.dispose(); quiet.dispose(); bill.dispose(); sounds.dispose(); gull?.dispose?.();
      scene.remove(root);
    },
    get phase() { return s.phase; },
    // Is the real room behind it all? Where it isn't, the shell shows its
    // drawn hands from the start.
    get passthrough() { return s.passthrough; },
    get lowest() { return s.lowest; },
    // For tests and tuning.
    parts: { state: s, player, column, get scan() { return scan; }, portal, surfaces, quiet, bill, grab, sounds, get bird() { return bird; }, get gull() { return gull; } },
  };
}

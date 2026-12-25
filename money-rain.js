// Money rain (Dec 23 2026, Ilia: "1:49-2:01" of the song, the moment the
// money should rain). Hundreds of $100 bills pour down around the viewer
// while the 180 video plays that part of the song, each tumbling like a
// falling leaf: sinking slowly, swinging side to side, banking with each
// swing and turning. They can be caught: a fingertip (or a controller) that
// touches one takes it with a cash-register ring and a buzz in that hand,
// and a counter shows what has been caught. The rest settle on the floor
// and stay there, back in Jane's room too, until the race or a restart
// takes them away.
import * as THREE from 'three';

const MAX = 480;          // bills drawn at most
const RATE = 40;          // new bills a second while it rains
const CATCH_R = 0.09;     // m from a fingertip or a controller
const BILL_SCALE = 0.77;  // the opening's bill is drawn 1.3x; these are real size

const clamp01 = (x) => Math.min(1, Math.max(0, x));

function makeCounter() {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 160;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, opacity: 0 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.094), mat);
  mesh.renderOrder = 30;
  mesh.visible = false;
  mesh.userData.draw = (big, small) => {
    const g = cv.getContext('2d');
    g.clearRect(0, 0, 512, 160);
    g.fillStyle = 'rgba(42,16,48,0.78)';
    g.beginPath(); g.roundRect(6, 6, 500, 148, 40); g.fill();
    g.strokeStyle = '#ffd23f'; g.lineWidth = 5; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffd23f'; g.font = '800 72px system-ui, sans-serif';
    g.fillText(big, 256, small ? 66 : 82, 470);
    if (small) { g.fillStyle = '#fff6e0'; g.font = '600 34px system-ui, sans-serif'; g.fillText(small, 256, 124, 470); }
    tex.needsUpdate = true;
  };
  return mesh;
}

// bill: the opening's bill mesh (its geometry is turned into metres here),
// texture: the $100 photo. ambience: ambience.js (rustle, chaching).
// onCatch: called for every bill caught, with its worth.
export function createMoneyRain({ scene, bill, texture, ambience, onCatch = null }) {
  const geo = bill.geometry.clone();
  bill.updateMatrix();
  geo.applyMatrix4(bill.matrix);
  geo.scale(BILL_SCALE, BILL_SCALE, BILL_SCALE);
  geo.computeVertexNormals();
  const material = new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide, transparent: true });
  const mesh = new THREE.InstancedMesh(geo, material, MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  scene.add(mesh);
  const counter = makeCounter();
  scene.add(counter);

  // Per bill: state 0 unused, 1 falling, 2 caught (flying to the hand), 3 on the floor.
  const B = Array.from({ length: MAX }, () => ({
    state: 0, pos: new THREE.Vector3(), base: new THREE.Vector3(), t: 0, vy: 0,
    sway: 0, freq: 0, phase: 0, yaw: 0, spin: 0, roll: 0, target: null, caughtAt: 0,
    floorQ: new THREE.Quaternion(),
  }));
  const st = {
    raining: false, until: 0, spawnAcc: 0, used: 0, now: 0, center: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    caught: 0, lastRing: 0, counterAt: -10, fadeFrom: -1, rustle: null, endShown: false,
  };
  const dir = new THREE.Vector3(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1);

  function spawn(b, t) {
    // Mostly ahead of the viewer, where the picture is, some all round.
    const ahead = Math.random() < 0.7;
    const a = ahead ? (Math.random() - 0.5) * Math.PI * 1.1 : Math.random() * Math.PI * 2;
    const r = 0.25 + Math.pow(Math.random(), 0.7) * 2.0;
    const f = st.forward, side = new THREE.Vector3(-f.z, 0, f.x);
    b.base.copy(st.center).addScaledVector(f, Math.cos(a) * r).addScaledVector(side, Math.sin(a) * r);
    b.base.y = st.center.y + 0.9 + Math.random() * 1.1;
    b.pos.copy(b.base);
    b.t = 0;
    b.vy = 0.45 + Math.random() * 0.3;
    b.sway = 0.12 + Math.random() * 0.14;
    b.freq = 1.8 + Math.random() * 1.6;
    b.phase = Math.random() * Math.PI * 2;
    b.yaw = Math.random() * Math.PI * 2;
    b.spin = (Math.random() - 0.5) * 2.4;
    b.roll = 0.4 + Math.random() * 0.5;
    b.state = 1;
    b.born = t;
  }

  // center: the viewer's eyes (world), forward: the way the picture faces.
  function start(center, forward, seconds = 12) {
    st.center.copy(center);
    st.center.y = Math.max(1.0, center.y);
    st.forward.copy(forward).setY(0).normalize();
    st.until = st.now + seconds;
    st.fadeFrom = -1;
    st.endShown = false;
    // A new shower, also with bills of the last one still on the floor (the
    // viewer went back in the video): all of them are free to fall again. What
    // was caught in the first one stays caught until the floor is cleared.
    if (!mesh.visible) st.caught = 0;
    if (!st.raining) { st.used = 0; st.spawnAcc = 0; for (const b of B) b.state = 0; }
    st.raining = true;
    mesh.visible = true;
    material.opacity = 1;
    if (!st.rustle && ambience.enabled) st.rustle = ambience.loop('rustle', { level: 0 });
    st.rustle?.set(0.35, null, 1.5);
  }

  // Everything goes, fading out over `seconds`.
  function clear(seconds = 1.5) {
    st.raining = false;
    st.rustle?.set(0, null, 0.5);
    if (!mesh.visible) return;
    if (seconds <= 0) { mesh.visible = false; counter.visible = false; for (const b of B) b.state = 0; st.used = 0; return; }
    if (st.fadeFrom < 0) { st.fadeFrom = st.now; st.fadeLen = seconds; }
  }

  // catchers: [{ position: Vector3 (world), pulse(): buzz that hand }].
  // eyes: the viewer's head (world), to turn the counter to.
  function update(t, dt, catchers = [], eyes = null) {
    st.now = t;
    if (!mesh.visible) return;
    if (st.raining && t >= st.until) { st.raining = false; st.rustle?.set(0, null, 3); }
    if (st.raining) {
      st.spawnAcc += dt * RATE * (0.5 + 0.5 * clamp01((st.until - t) / 2)); // thins out at the end
      while (st.spawnAcc >= 1 && st.used < MAX) { st.spawnAcc -= 1; spawn(B[st.used++], t); }
    }
    let fade = 1;
    if (st.fadeFrom >= 0) {
      fade = 1 - clamp01((t - st.fadeFrom) / st.fadeLen);
      if (fade <= 0) { clear(0); return; }
    }
    material.opacity = fade;
    let n = 0;
    for (let i = 0; i < st.used; i++) {
      const b = B[i];
      if (b.state === 1) {
        b.t += dt;
        // Falling leaf: sinks, swings side to side along its own heading,
        // dips at each end of the swing, banks into it and slowly turns.
        const sw = Math.sin(b.freq * b.t + b.phase);
        dir.set(Math.cos(b.yaw), 0, Math.sin(b.yaw));
        b.base.y -= b.vy * dt * (0.75 + 0.5 * Math.abs(Math.cos(b.freq * b.t + b.phase)));
        b.yaw += b.spin * dt;
        b.pos.copy(b.base).addScaledVector(dir, sw * b.sway);
        e.set(sw * b.roll, -b.yaw, 0.25 * Math.cos(b.freq * b.t * 0.7 + b.phase), 'YXZ');
        q.setFromEuler(e);
        // Caught?
        for (const c of catchers) {
          if (c.position.distanceToSquared(b.pos) < CATCH_R * CATCH_R) {
            b.state = 2; b.caughtAt = t; b.target = c.position; b.from = b.pos.clone(); b.q = q.clone();
            st.caught += 100;
            if (onCatch) onCatch(100);
            st.counterAt = t;
            counter.position.copy(c.position).add(new THREE.Vector3(0, 0.12, 0));
            counter.userData.draw(`+$100`, `$${st.caught.toLocaleString('en-US')}`);
            if (t - st.lastRing > 0.07) { ambience.play('chaching', c.position, 0.55, 0.94 + Math.random() * 0.12); st.lastRing = t; }
            c.pulse?.();
            break;
          }
        }
        if (b.state === 1 && b.pos.y <= 0.004 + (i % 7) * 0.0006) {
          b.state = 3;
          b.pos.y = 0.004 + (i % 7) * 0.0006;
          b.floorQ.setFromEuler(e.set(-Math.PI / 2 + (Math.random() - 0.5) * 0.15, b.yaw, 0, 'YXZ'));
        }
        if (b.state === 1) { mesh.setMatrixAt(n++, m4.compose(b.pos, q, s)); continue; }
      }
      if (b.state === 2) {
        const k = clamp01((t - b.caughtAt) / 0.3);
        if (k >= 1) { b.state = 0; continue; }
        b.pos.lerpVectors(b.from, b.target, k * k);
        const sc = 1 - k;
        mesh.setMatrixAt(n++, m4.compose(b.pos, b.q, s.set(sc, sc, sc)));
        s.set(1, 1, 1);
      } else if (b.state === 3) {
        mesh.setMatrixAt(n++, m4.compose(b.pos, b.floorQ, s));
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;

    // The counter: up for a moment after each catch; when the rain is over,
    // what was caught in all.
    if (!st.raining && !st.endShown && st.used > 0 && t > st.until + 1.5 && st.fadeFrom < 0) {
      st.endShown = true;
      if (st.caught > 0 && eyes) {
        counter.position.copy(eyes).addScaledVector(st.forward, 0.7).add(new THREE.Vector3(0, -0.12, 0));
        counter.userData.draw(`$${st.caught.toLocaleString('en-US')}`, 'caught in the rain');
        st.counterAt = t + 1.5; // stays a little longer
      }
    }
    const shown = 1 - clamp01((t - st.counterAt - 1.2) / 0.5);
    counter.visible = shown > 0 && fade > 0;
    counter.material.opacity = shown * fade;
    if (counter.visible && eyes) counter.lookAt(eyes);
  }

  return {
    start, clear, update, mesh, counter,
    get raining() { return st.raining; },
    get active() { return mesh.visible; },
    get caught() { return st.caught; },
  };
}

// Jane, coaching: her head floats in the lineup beside you, turns to you and
// tells you, out loud, when to paddle, when to stand and how to keep your
// balance. A caption under her says the same thing (for no sound, and for
// Vision Pro's quiet start).
//
// Her head is cut from her heart-pose scan (assets/surf/jane-head.spz, 70k
// splats, centred on the middle of her head). Her voice is the browser's
// speech until Ilia's recorded phrases come: drop a file per line in
// assets/surf/voice/<id>.mp3 and list it in RECORDED, and that file plays
// instead.
//
// Also the lesson's ghost arms: two glowing see-through arms in front of you
// that show a paddle stroke, the push to stand and the hand moves that lean
// and turn the board. They draw in the body frame (x right, y up, -z ahead
// of the eyes), which the game places at the eyes each frame.
import * as THREE from 'three/webgpu';
import { uniform, vec3, float, normalView, positionViewDirection, dot, abs, pow, clamp as tclamp, mix } from 'three/tsl';

const ASSET = (p) => new URL(`../../assets/surf/${p}`, import.meta.url).href;
const FONT = 'Fredoka, system-ui, sans-serif';
const PLUM = '#2a1030', PINK = '#ff4fa3', CREAM = '#fff6e0';

// What Jane says. Ids stay fixed: recorded files are named after them.
export const LINES = {
  hello: "Hi, I'm Jane! Let's go surfing.",
  lessonPaddle: 'Lie on your board. Reach forward and pull your hands back through the water, like this.',
  lessonPaddleGo: 'Your turn. Paddle!',
  lessonNice: 'Nice strokes!',
  lessonStand: 'When the wave lifts you, push both hands down and jump up.',
  lessonStandGo: 'Try it. Push up!',
  lessonUp: "That's it!",
  lessonBalance: 'Standing, hold your hands out. One up, one down leans the board.',
  lessonTurn: 'One forward, one back turns it. Lean into your turns.',
  lessonReady: 'Ready? Here comes your first wave.',
  wave: 'Wave coming! Look back.',
  paddle: 'Paddle, paddle, paddle!',
  harder: 'Harder! Faster!',
  stand: 'Now! Push up and stand!',
  ride: "You're up! Keep your balance.",
  steady: 'Easy! Hands level.',
  turnDown: 'Turn down the line!',
  barrel: 'Barrel! Stay low!',
  missed: 'Too slow. Paddle sooner next time.',
  wipe: 'Ouch! Shake it off, try again.',
  ok: 'Wow, what a ride!',
  best: "New best! You're a natural!",
  reef: 'Watch the reef!',
};
// Ilia's recordings, as they arrive: id -> file under assets/surf/voice/.
const RECORDED = {};

let fontsAsked = null;
function loadFont() {
  if (fontsAsked) return fontsAsked;
  const face = new FontFace('Fredoka', `url(${new URL('../../../jetski/assets/fonts/fredoka-latin-600-normal.woff2', import.meta.url)})`, { weight: '600' });
  fontsAsked = face.load().then((f) => document.fonts.add(f)).catch(() => null);
  return fontsAsked;
}

// ---------- ghost arms ----------
// One arm: an upper arm and a forearm (capsules stretched between joints)
// and an open hand (palm and four fingers and a thumb, merged).
function handGeometry() {
  const parts = [];
  const add = (g, x, y, z, rx = 0) => { g.rotateX(rx); g.translate(x, y, z); parts.push(g); };
  // Palm: flat box with soft edges, fingers toward -z.
  add(new THREE.CapsuleGeometry(0.032, 0.03, 3, 8).scale(1.25, 0.42, 1), 0, 0, -0.035, Math.PI / 2);
  const fingers = [[-0.03, 0.062], [-0.01, 0.07], [0.01, 0.066], [0.029, 0.055]];
  for (const [x, len] of fingers) add(new THREE.CapsuleGeometry(0.0085, len - 0.017, 3, 6), x, 0, -0.07 - len / 2, Math.PI / 2);
  const thumb = new THREE.CapsuleGeometry(0.01, 0.035, 3, 6); thumb.rotateX(Math.PI / 2); thumb.rotateY(0.7); thumb.translate(-0.05, -0.004, -0.04); parts.push(thumb);
  return mergeGeometries(parts);
}
function mergeGeometries(list) {
  let nV = 0, nI = 0;
  for (const g of list) { nV += g.attributes.position.count; nI += g.index.count; }
  const pos = new Float32Array(nV * 3), nor = new Float32Array(nV * 3), idx = new Uint32Array(nI);
  let v = 0, i = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, v * 3); nor.set(g.attributes.normal.array, v * 3);
    for (let k = 0; k < g.index.count; k++) idx[i++] = g.index.array[k] + v;
    v += g.attributes.position.count; g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function ghostMaterial(opacity) {
  // Glows at the edges, nearly clear face-on: reads as a guide, not a body.
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false });
  const rim = pow(float(1).sub(abs(dot(normalView, positionViewDirection))), 2.0);
  m.colorNode = mix(vec3(0.55, 1.0, 0.86), vec3(1.0, 0.85, 0.95), rim);
  m.opacityNode = tclamp(rim.mul(0.85).add(0.16), 0, 1).mul(opacity);
  return m;
}

function createGhostArms() {
  const group = new THREE.Group();
  const opacity = uniform(0);
  const mat = ghostMaterial(opacity);
  const limb = new THREE.CapsuleGeometry(1, 1, 3, 10);   // rescaled per frame: radius in x/z, length in y
  const handGeo = handGeometry();
  const arms = [-1, 1].map((side) => {
    // Floating forearms and hands (no upper arms): a guide, not a second body.
    const fore = new THREE.Mesh(limb, mat), hand = new THREE.Mesh(handGeo, mat);
    for (const m of [fore, hand]) { m.renderOrder = 65; m.frustumCulled = false; group.add(m); }
    if (side > 0) hand.scale.x = -1;   // the right hand is the left one mirrored
    return { side, fore, hand, shoulder: new THREE.Vector3(side * 0.2, -0.24, 0.06), target: new THREE.Vector3(side * 0.28, -0.35, -0.4), palm: 0, pitch: 0 };
  });
  const up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), elbow = new THREE.Vector3(), mid = new THREE.Vector3(), bend = new THREE.Vector3(), q = new THREE.Quaternion();
  const UPPER = 0.29, FORE = 0.27;

  function place(mesh, a, b, r) {
    d.subVectors(b, a); const len = d.length();
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(up, d.multiplyScalar(1 / Math.max(len, 1e-4)));
    mesh.scale.set(r, Math.max(0.001, (len - 2 * r)), r);
  }
  function solve(arm) {
    const s = arm.shoulder, t = arm.target;
    d.subVectors(t, s); let dist = d.length();
    const reach = UPPER + FORE - 0.005;
    if (dist > reach) { t.copy(s).addScaledVector(d, reach / dist); dist = reach; }
    // Law of cosines; the elbow bends out and down.
    const a = (UPPER * UPPER - FORE * FORE + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, UPPER * UPPER - a * a));
    d.normalize();
    mid.copy(s).addScaledVector(d, a);
    bend.set(arm.side * 0.35, -1, 0.15); bend.addScaledVector(d, -bend.dot(d)).normalize();
    elbow.copy(mid).addScaledVector(bend, h);
    // The forearm starts a little past the elbow and tapers into the wrist.
    mid.lerpVectors(elbow, t, 0.25);
    place(arm.fore, mid, t, 0.028);
    // Hand: continues the forearm, palm down, tipped by pitch (fingers down for a stroke).
    arm.hand.position.copy(t);
    d.subVectors(t, s); d.y = 0;
    const yaw = Math.atan2(-d.x, -d.z) + arm.side * 0.15;
    arm.hand.rotation.set(arm.pitch, yaw, arm.palm * arm.side, 'YXZ');
  }

  // The moves, in the body frame. Each sets both targets from a time t (s).
  const ease = (u) => u * u * (3 - 2 * u);
  const lerp3 = (out, a, b, k) => out.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
  // A crawl stroke: reach ahead, catch, pull back under, lift out, swing forward.
  const STROKE = [[0.28, -0.27, -0.72], [0.31, -0.43, -0.62], [0.33, -0.47, -0.3], [0.34, -0.33, -0.17], [0.31, -0.2, -0.45]];
  const strokeAt = (out, arm, u) => {
    const seg = u * STROKE.length, i = Math.floor(seg) % STROKE.length, k = ease(seg - Math.floor(seg));
    const a = STROKE[i], b = STROKE[(i + 1) % STROKE.length];
    lerp3(out, a, b, k); out.x *= arm.side;
    arm.pitch = i === 1 || i === 2 ? -0.9 : -0.25; arm.palm = 0;
  };
  const moves = {
    rest(t, arm) { arm.target.set(arm.side * 0.26, -0.42 + Math.sin(t * 1.4 + arm.side) * 0.01, -0.32); arm.pitch = -0.2; arm.palm = 0.2; },
    paddle(t, arm) { strokeAt(arm.target, arm, ((t / 1.4) + (arm.side > 0 ? 0.5 : 0)) % 1); },
    stand(t, arm) {
      // Hands flat beside the chest, press down, then rise as you stand.
      const u = (t % 2.6) / 2.6;
      const press = u < 0.35 ? ease(u / 0.35) : 1, rise = u > 0.5 ? ease(Math.min(1, (u - 0.5) / 0.3)) : 0;
      arm.target.set(arm.side * (0.2 + 0.1 * rise), -0.3 - 0.13 * press + 0.18 * rise, -0.36 - 0.06 * rise);
      arm.pitch = -0.1 * (1 - rise); arm.palm = 0.1 + rise * 0.3;
    },
    balance(t, arm) {
      // Arms out: left up while right goes down, and back.
      const s = Math.sin(t * 1.9);
      arm.target.set(arm.side * 0.32, -0.27 + s * 0.12 * -arm.side, -0.44);
      arm.pitch = 0; arm.palm = 0.15;
    },
    turn(t, arm) {
      // Arms out: one forward while the other goes back.
      const s = Math.sin(t * 1.6);
      arm.target.set(arm.side * 0.32, -0.27, -0.44 + s * 0.13 * arm.side);
      arm.pitch = 0; arm.palm = 0.15;
    },
  };

  let move = 'rest', t0 = 0, shown = 0, goal = 0;
  return {
    group, opacity,
    show(name, now) { if (name !== move) { move = name; t0 = now; } goal = 1; },
    hide() { goal = 0; },
    update(now, dt) {
      shown += Math.sign(goal - shown) * Math.min(Math.abs(goal - shown), dt * 2.5);
      opacity.value = shown;
      group.visible = shown > 0.01;
      if (!group.visible) return;
      for (const arm of arms) { moves[move](now - t0, arm); solve(arm); }
    },
    // For compileAsync: make them drawable once.
    prime() { group.visible = true; opacity.value = 0.001; for (const arm of arms) solve(arm); },
    dispose() { limb.dispose(); handGeo.dispose(); mat.dispose(); },
  };
}

// ---------- caption ----------
function createCaption() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 320;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.225), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  mesh.renderOrder = 66; mesh.frustumCulled = false;
  let text = '';
  function draw() {
    g.clearRect(0, 0, c.width, c.height);
    if (!text) { tex.needsUpdate = true; return; }
    g.font = `600 50px ${FONT}`;
    // Wrap to two lines at most.
    const words = text.split(' '), lines = [''];
    for (const w of words) { const tryL = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${w}` : w; if (g.measureText(tryL).width > 900 && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = tryL; }
    const shown = lines.slice(0, 3), lh = 60, h = shown.length * lh + 44;
    const wMax = Math.max(...shown.map((l) => g.measureText(l).width)) + 70;
    const x0 = (c.width - wMax) / 2, y0 = Math.max(30, (c.height - h) / 2);
    g.fillStyle = 'rgba(42,16,48,0.86)'; g.strokeStyle = PINK; g.lineWidth = 8;
    g.beginPath(); g.roundRect(x0, y0, wMax, h, 36); g.fill(); g.stroke();
    // The bubble's tail, up toward her chin.
    g.beginPath(); g.moveTo(c.width / 2 - 22, y0 + 4); g.lineTo(c.width / 2, y0 - 26); g.lineTo(c.width / 2 + 22, y0 + 4); g.closePath(); g.fillStyle = PINK; g.fill();
    g.fillStyle = CREAM; g.textAlign = 'center'; g.textBaseline = 'middle';
    shown.forEach((l, i) => g.fillText(l, c.width / 2, y0 + 20 + lh * (i + 0.5)));
    tex.needsUpdate = true;
  }
  loadFont().then(draw);
  return { mesh, set(t) { if (t === text) return; text = t; draw(); }, dispose() { tex.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); } };
}

// ---------- voice ----------
function createVoice(listener) {
  const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
  let voice = null, el = null;
  const pick = () => {
    if (!synth) return;
    const vs = synth.getVoices();
    voice = vs.find((v) => /samantha|zira|jenny|aria|female|google us english/i.test(v.name) && /^en/.test(v.lang)) || vs.find((v) => /^en/.test(v.lang)) || null;
  };
  if (synth) { pick(); synth.addEventListener?.('voiceschanged', pick); }
  let speakingUntil = 0;
  return {
    say(id, text, now, muted = false) {
      // A rough length, for the nods and the caption: ~14 characters a second.
      speakingUntil = now + 0.6 + text.length / 14;
      if (muted) return;
      if (RECORDED[id]) {
        if (el) el.pause();
        el = new Audio(ASSET(`voice/${RECORDED[id]}`)); el.play().catch(() => {});
        el.onloadedmetadata = () => { speakingUntil = now + el.duration; };
        return;
      }
      if (!synth) return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      if (voice) u.voice = voice;
      u.rate = 1.05; u.pitch = 1.15; u.volume = 1;
      synth.speak(u);
    },
    speaking(now) { return now < speakingUntil; },
    until() { return speakingUntil; },
    stop() { if (synth) synth.cancel(); if (el) el.pause(); speakingUntil = 0; },
  };
}

// ---------- Jane ----------
export function createCoach({ renderer, listener, params }) {
  const group = new THREE.Group();     // in the body frame
  const headPivot = new THREE.Group(); // where her head floats; turns to you
  group.add(headPivot);
  const caption = createCaption();
  group.add(caption.mesh);
  const arms = createGhostArms();
  group.add(arms.group);
  const voice = createVoice(listener);
  const quiet = params && params.has('quiet');


  let splats = null, anchor = null;
  const ready = (async () => {
    try {
      const { GpuArrays, SplatCollection, SplatGenerator, SplatRenderer, loadSplats } = await import('@sparkjsdev/radix');
      const arrays = GpuArrays.fromData(renderer, await loadSplats(ASSET('jane-head.spz')));
      anchor = new THREE.Object3D();
      // The scan is y down and faces -z: turn it upright, facing +z (toward the player once the pivot looks at you).
      anchor.rotation.set(0, Math.PI, Math.PI);
      headPivot.add(anchor);
      const generator = SplatGenerator.forArrays(arrays, { sh: 0 });
      const collection = new SplatCollection([{ count: arrays.count, generator, data: { splats: arrays }, matrixWorld: () => anchor.matrixWorld }]);
      splats = new SplatRenderer({ renderer, collection, params: { maxStdDev: 2.4 }, objectParams: { blurAmount: 0.1, clipXY: 1.2, minPixelRadius: 0.5, maxPixelRadius: 256 } });
      splats.frustumCulled = false; splats.renderOrder = 8;
    } catch (e) { console.warn('[surf] Jane head', e); }
  })();

  // Where she floats, in the body frame: ahead and to your left, a little above the eyes.
  const SPOT = { lying: [-0.5, 0.1, -1.15], standing: [-0.85, 0.05, -1.5] };
  const pos = new THREE.Vector3(...SPOT.lying), want = new THREE.Vector3();
  let lastId = '', lastAt = -99, queued = null;
  let visible = true;

  return {
    group, arms, ready,
    get caption() { return lastId; },
    get splats() { return splats; },
    // Say a line now; a repeat of the same line inside `gap` seconds is dropped.
    say(id, now, { gap = 3, force = false } = {}) {
      const text = LINES[id]; if (!text) return false;
      if (!force && id === lastId && now - lastAt < gap) return false;
      // Don't cut herself off mid-line unless asked.
      if (!force && voice.speaking(now)) { queued = { id, at: now }; return false; }
      lastId = id; lastAt = now; queued = null;
      caption.set(text);
      voice.say(id, text, now, quiet);
      return true;
    },
    talking(now) { return voice.speaking(now); },
    lineEnds() { return voice.until(); },
    setVisible(v) { visible = v; group.visible = v; if (!v) { voice.stop(); caption.set(''); } },
    // pose: 'lying' or 'standing'; eyeWorld: the player's eyes (world), to face.
    update(now, dt, pose, eyeWorld) {
      if (!visible) return;
      if (queued && !voice.speaking(now) && now - queued.at < 2.5) { const q = queued; queued = null; this.say(q.id, now, { force: true }); }
      if (!voice.speaking(now) && now > voice.until() + 4) caption.set('');
      want.set(...SPOT[pose] || SPOT.lying);
      pos.lerp(want, Math.min(1, dt * 1.5));
      const talk = voice.speaking(now);
      headPivot.position.set(pos.x, pos.y + Math.sin(now * 1.3) * 0.025, pos.z);
      // Face the eyes, with a small tilt and a nod while she talks.
      group.updateMatrixWorld();
      headPivot.lookAt(eyeWorld);
      headPivot.rotateX(talk ? Math.sin(now * 7.5) * 0.05 : 0);
      headPivot.rotateZ(Math.sin(now * 0.7) * 0.06);
      caption.mesh.position.set(pos.x, pos.y - 0.34, pos.z + 0.02);
      caption.mesh.lookAt(eyeWorld);
      arms.update(now, dt);
    },
    prime() { arms.prime(); caption.set(' '); },
    stop() { voice.stop(); caption.set(''); arms.hide(); },
    dispose() {
      voice.stop(); arms.dispose(); caption.dispose();
      if (splats) { splats.removeFromParent(); splats.dispose?.(); }
    },
  };
}

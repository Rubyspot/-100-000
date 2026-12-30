// Palm-sized controls for the 180° video: back 10 s, pause / play, close.
// Three round gold buttons, 8.4 cm across, float in the middle in front of the
// viewer, at 60 degrees to the floor, with the soft glow of the room's play button behind them
// (Ilia, Dec 30: "flowing in the center like play button in the room", "not
// vertical, 60 degrees tilt"). They are gone while the video plays: they show
// for the first seconds, so it is known where they are, then at once whenever a
// hand or a controller is near them or points at them, and while it is paused.
//
// A press is instant (Ilia, Dec 30: "make them instant"): a fingertip that comes
// from the front and touches the button, or the trigger / pinch while pointing
// at it. A hand that sweeps through from the side does nothing, and one touch is
// one press. Under them: how far the video has played.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

const R = 0.042;           // button radius: 8.4 cm across, about a palm
const GAP = 0.13;          // button centre to centre
const DEPTH = 0.016;       // button thickness
const HIT_R = 0.058;       // hit radius, a little bigger than the button
const PLATE_W = 0.44, PLATE_H = 0.19; // what the labels and the time are drawn on
const BTN_Y = 0.03;        // button centres, plate coordinates (y up from its middle)
const LABEL_Y = -0.034, BAR_Y = -0.071;
const GOLD = '#f2c45a';
const INTRO = 3, STAY = 1;  // seconds they show at the start, and after the hand has left
const NEAR = 0.12;         // a hand this close to the plate's frame brings them up
const TOUCH = DEPTH + 0.014; // a fingertip this near a button's back touches it
const GLOW_SIZE = 2.1;     // the glow's radius, in buttons
const TILT = 60;           // degrees between the buttons and the floor (90: upright)
const FRONT = 0.3;         // seconds: how lately a touching finger was in front of the button

// Additive glow that leaves alpha alone (see GLOW_BLEND in main.js).
const GLOW = {
  transparent: true, depthWrite: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
};

function canvasTexture(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData.redraw = (...args) => { draw(cv.getContext('2d'), w, h, ...args); tex.needsUpdate = true; };
  tex.userData.redraw();
  return tex;
}

// Button faces: white icon on a deep teal disc.
function drawIcon(g, w, h, icon) {
  g.clearRect(0, 0, w, h);
  const c = w / 2;
  const grad = g.createRadialGradient(c, c * 0.8, c * 0.1, c, c, c);
  grad.addColorStop(0, '#24433d'); grad.addColorStop(1, '#0b1513');
  g.fillStyle = grad;
  g.beginPath(); g.arc(c, c, c - 2, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffffff'; g.strokeStyle = '#ffffff';
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (icon === 'pause') {
    g.beginPath(); g.roundRect(c - 52, c - 62, 36, 124, 10); g.roundRect(c + 16, c - 62, 36, 124, 10); g.fill();
  } else if (icon === 'play') {
    g.beginPath(); g.moveTo(c - 38, c - 66); g.lineTo(c + 66, c); g.lineTo(c - 38, c + 66); g.closePath(); g.fill();
  } else if (icon === 'close') {
    g.lineWidth = 30;
    g.beginPath(); g.moveTo(c - 50, c - 50); g.lineTo(c + 50, c + 50); g.moveTo(c + 50, c - 50); g.lineTo(c - 50, c + 50); g.stroke();
  } else if (icon === 'back') {
    // Counter-clockwise arrow around "10".
    g.lineWidth = 20;
    g.beginPath(); g.arc(c, c, 76, -Math.PI * 0.62, Math.PI * 1.05); g.stroke();
    const a = -Math.PI * 0.62, ax = c + 76 * Math.cos(a), ay = c + 76 * Math.sin(a);
    g.beginPath(); g.moveTo(ax + 34, ay - 12); g.lineTo(ax - 14, ay - 4); g.lineTo(ax + 18, ay + 34); g.closePath(); g.fill();
    g.font = '700 70px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('10', c + 2, c + 6);
  }
}

const fmt = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function drawPlate(g, w, h, st = {}) {
  g.clearRect(0, 0, w, h);
  const px = w / PLATE_W; // pixels per metre
  const pill = (cx, cy, pw, ph) => {
    g.fillStyle = 'rgba(9, 15, 14, 0.8)'; g.strokeStyle = 'rgba(242, 196, 90, 0.55)'; g.lineWidth = 3;
    g.beginPath(); g.roundRect(cx - pw / 2, cy - ph / 2, pw, ph, ph / 2); g.fill(); g.stroke();
  };
  pill(w / 2, h / 2 - BAR_Y * px, 0.4 * px, 0.032 * px);
  // Progress bar and time along the bottom, with the playing source's tag
  // ("8K", "4K") between them when there is one.
  const y = h / 2 - BAR_Y * px, x0 = w / 2 - 0.16 * px, x1 = w / 2 + (st.label ? 0.036 : 0.07) * px;
  const k = st.duration ? Math.min(1, Math.max(0, st.time / st.duration)) : 0;
  g.lineCap = 'round'; g.lineWidth = 10;
  g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
  g.strokeStyle = GOLD;
  g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + (x1 - x0) * Math.max(0.001, k), y); g.stroke();
  g.fillStyle = 'rgba(255, 255, 255, 0.85)';
  g.font = '600 34px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText(`${fmt(st.time)} / ${fmt(st.duration)}`, w / 2 + 0.084 * px, y + 1);
  if (st.label) {
    const cx = w / 2 + 0.0605 * px, tw = 0.026 * px, th = 40;
    g.lineWidth = 3; g.strokeStyle = GOLD; g.fillStyle = GOLD;
    g.beginPath(); g.roundRect(cx - tw / 2, y - th / 2, tw, th, 10); g.stroke();
    g.font = '700 27px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(String(st.label).slice(0, 3), cx, y + 2);
  }
  // Labels under the buttons.
  g.font = '600 32px system-ui, sans-serif'; g.textAlign = 'center';
  const labels = ['Back 10 s', st.paused ? 'Play' : 'Pause', 'Close'];
  labels.forEach((text, i) => {
    pill(w / 2 + (i - 1) * GAP * px, h / 2 - LABEL_Y * px, 0.092 * px, 0.026 * px);
    g.fillStyle = st.hover === i ? GOLD : 'rgba(255, 255, 255, 0.82)';
    g.fillText(text, w / 2 + (i - 1) * GAP * px, h / 2 - LABEL_Y * px + 1);
  });
}

// The glow behind a button, as on the play button (play-button.js): it breathes,
// and a ring ripples outward.
function glowMaterial() {
  return new THREE.ShaderMaterial({
    ...GLOW, fog: false, toneMapped: false,
    uniforms: { time: { value: 0 }, level: { value: 0 }, rim: { value: 1 / GLOW_SIZE } },
    vertexShader: `varying vec2 vPos;
      void main() { vPos = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float time, level, rim; varying vec2 vPos;
      void main() {
        float r = length(vPos);
        float halo = exp(-max(0.0, r - rim) * 7.0) * smoothstep(rim - 0.04, rim + 0.01, r) * (0.42 + 0.12 * sin(time * 2.4));
        float k = fract(time / 2.4), rr = rim + k * (1.0 - rim) * 0.92;
        float ripple = smoothstep(0.035, 0.0, abs(r - rr)) * (1.0 - k) * (1.0 - k) * 0.6;
        float g = (halo + ripple) * level * smoothstep(1.0, 0.8, r);
        gl_FragColor = vec4(vec3(1.0, 0.76, 0.32) * g, g);
      }`,
  });
}

export class VideoControls {
  // onBack / onToggle / onClose are called when a button is pressed.
  // below / ahead / angle: where the plate's middle sits in the headset,
  // metres under the eyes, metres out from them (level), and degrees round to
  // the right of the middle of the picture.
  constructor({ scene, listener, onBack, onToggle, onClose, below = 0.28, ahead = 0.42, angle = 0 }) {
    this.actions = [onBack, onToggle, onClose];
    this.spot = { below, ahead, angle };
    // root: on while a video plays. body: the plate and buttons.
    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.ctx = listener.context;
    this.out = listener.getInput();

    this.plateTex = canvasTexture(1024, Math.round(1024 * PLATE_H / PLATE_W), drawPlate);
    this.plateMat = new THREE.MeshBasicMaterial({ map: this.plateTex, transparent: true, depthWrite: false });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(PLATE_W, PLATE_H), this.plateMat);
    plate.renderOrder = 30;
    this.body.add(plate);

    this.icons = { back: canvasTexture(256, 256, (g, w, h) => drawIcon(g, w, h, 'back')),
      pause: canvasTexture(256, 256, (g, w, h) => drawIcon(g, w, h, 'pause')),
      play: canvasTexture(256, 256, (g, w, h) => drawIcon(g, w, h, 'play')),
      close: canvasTexture(256, 256, (g, w, h) => drawIcon(g, w, h, 'close')) };
    const bodyGeo = new THREE.CylinderGeometry(R, R * 1.04, DEPTH, 48);
    bodyGeo.rotateX(Math.PI / 2);
    const faceGeo = new THREE.CircleGeometry(R * 0.93, 48);
    const haloGeo = new THREE.RingGeometry(R + 0.003, R + 0.016, 64);
    this.buttons = ['back', 'pause', 'close'].map((icon, i) => {
      const group = new THREE.Group();
      group.position.set((i - 1) * GAP, BTN_Y, DEPTH / 2 + 0.002);
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf2c45a, metalness: 0.7, roughness: 0.3, emissive: 0x7a5216, transparent: true });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.renderOrder = 31;
      const faceMat = new THREE.MeshBasicMaterial({ map: this.icons[icon], transparent: true, color: 0xd8d8d8 });
      const face = new THREE.Mesh(faceGeo, faceMat);
      face.position.z = DEPTH / 2 + 0.0006;
      face.renderOrder = 32;
      const halo = new THREE.Mesh(haloGeo, new THREE.MeshBasicMaterial({ color: 0xffc860, ...GLOW }));
      halo.position.z = -DEPTH / 2 + 0.001;
      halo.renderOrder = 33;
      halo.visible = false;
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(R * 2.08 * GLOW_SIZE, R * 2.08 * GLOW_SIZE), glowMaterial());
      glow.position.z = -DEPTH / 2 - 0.001;
      glow.renderOrder = 29;
      group.add(glow, body, face, halo);
      this.body.add(group);
      return { group, body, face, halo, glow, frontAt: -9, bodyMat, faceMat, pressT: -1, hover: false };
    });

    this.click = this.makeClick();
    this.state = { hover: -1, paused: false, time: 0, duration: 0, label: '', drawn: '' };
    this.opacity = 0;
    this.xr = true;
    this.cooldownUntil = 0;
    this.armed = false; // the hand has been off the buttons since the last press
    this.now = 0;
  }

  makeClick() {
    const sr = this.ctx.sampleRate, n = Math.round(sr * 0.05);
    const buf = this.ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] = (Math.sin(2 * Math.PI * 1750 * t) * 0.5 + Math.sin(2 * Math.PI * 900 * t) * 0.3) * Math.exp(-t / 0.012) * 0.5;
    }
    return buf;
  }

  // head: the viewer's head (camera) object. forward: the direction the
  // picture faces (world space); without it, the way the head faces. In the
  // headset the plate sits low at the right, within reach; on a flat screen
  // under the middle of the picture and further out, so it is on the screen.
  show(head, xr = true, forward = null) {
    this.xr = xr;
    this.place(head, forward);
    this.root.visible = true;
    this.opacity = 0;
  }

  // Put them below the eyes, `angle` degrees right of `forward`, turned
  // toward the viewer and leaning back.
  place(head, forward = null) {
    head.updateMatrixWorld(true);
    const pos = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
    const fwd = forward ? forward.clone() : new THREE.Vector3(0, 0, -1).transformDirection(head.matrixWorld);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const { ahead, below, angle } = this.xr ? this.spot : { ahead: 0.62, below: 0.26, angle: 0 };
    fwd.applyAxisAngle(UP, -THREE.MathUtils.degToRad(angle));
    this.root.position.copy(pos).addScaledVector(fwd, ahead);
    this.root.position.y -= below;
    this.root.lookAt(pos.setY(this.root.position.y)); // facing them,
    this.root.rotateX(-THREE.MathUtils.degToRad(90 - TILT)); // leaning back
    this.root.updateMatrixWorld(true);
    this.wakeUntil = null; // the first seconds: counted from the first update
    this.cooldownUntil = this.now + 0.6; // ignore the finger that just touched the play ball
    this.armed = false; // and one that is there already has to come off first
    this.buttons.forEach((b) => { b.frontAt = -9; });
  }

  hide() {
    this.root.visible = false;
    this.setHover(-1);
  }

  // visible: a video is playing and the controls are there for it.
  // shown: the plate has faded in.
  get visible() { return this.root.visible; }
  get shown() { return this.root.visible && this.opacity > 0.6; }

  // Keeps them up for a while (a mouse that moves, on a flat screen).
  wake(sec = STAY + 1) { this.wakeUntil = Math.max(this.wakeUntil ?? 0, this.now + sec); }

  // Which button a ray (world space) points at: index or -1, and the hit distance.
  hitRay(ray) {
    if (!this.root.visible) return { index: -1, distance: Infinity, near: false };
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const local = ray.clone().applyMatrix4(inv);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(DEPTH + 0.002));
    const p = local.intersectPlane(plane, new THREE.Vector3());
    if (!p) return { index: -1, distance: Infinity, near: false };
    const distance = p.clone().applyMatrix4(this.root.matrixWorld).distanceTo(ray.origin);
    const on = Math.abs(p.x) < PLATE_W / 2 && Math.abs(p.y) < PLATE_H / 2; // on the plate itself
    const near = Math.abs(p.x) < PLATE_W / 2 + 0.12 && Math.abs(p.y) < PLATE_H / 2 + 0.12;
    for (let i = 0; i < 3; i++) {
      if (Math.hypot(p.x - (i - 1) * GAP, p.y - BTN_Y) < HIT_R) return { index: i, distance, near, on };
    }
    return { index: -1, distance, near, on };
  }

  // A click along a ray on a flat screen: presses at once. Returns true if it pressed a button.
  pressRay(ray) {
    if (!this.root.visible) return false;
    const hit = this.hitRay(ray);
    if (hit.index < 0) return false;
    this.press(hit.index);
    return true;
  }

  press(i) {
    if (this.now < this.cooldownUntil || !this.shown) return;
    this.cooldownUntil = this.now + 0.35;
    this.buttons[i].pressT = this.now;
    if (this.ctx.state === 'running') {
      const src = this.ctx.createBufferSource();
      src.buffer = this.click;
      src.connect(this.out);
      src.start();
    }
    this.actions[i]?.();
  }

  setHover(i) {
    if (this.state.hover === i) return;
    this.state.hover = i;
    this.buttons.forEach((b, j) => {
      b.halo.visible = j === i;
      b.faceMat.color.setHex(j === i ? 0xffffff : 0xd8d8d8);
    });
  }

  // fingertips: world positions of index fingertips. rayHits: results of
  // hitRay for the pointing controllers this frame. held: button indexes that
  // a trigger or a pinch is held on. hands: fingertips and controllers
  // (world positions) that bring the plate up when they come close.
  update(t, dt, { fingertips = [], rayHits = [], held = [], hands = [], paused = false, time = 0, duration = 0, label = '' }) {
    this.now = t;
    if (!this.root.visible) return;
    let hover = -1;
    // Down: a fingertip on a button's face or pushed into it, having come from
    // in front of it, or a ray's trigger.
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const on = new Set(held.filter((i) => i >= 0));
    let touching = false;
    const over = new Set(); // buttons with a fingertip before or on them
    for (const tip of fingertips) {
      const p = tip.clone().applyMatrix4(inv);
      for (let i = 0; i < 3; i++) {
        if (Math.hypot(p.x - (i - 1) * GAP, p.y - BTN_Y) > HIT_R) continue;
        if (p.z > -0.05 && p.z < 0.2) over.add(i);
        if (p.z > -0.05 && p.z < 0.07) hover = i;
        if (p.z >= TOUCH && p.z < 0.2) { if (this.shown) this.buttons[i].frontAt = t; }
        else if (p.z < TOUCH && p.z > -0.05) { touching = true; if (t - this.buttons[i].frontAt < FRONT) on.add(i); }
      }
    }
    this.buttons.forEach((b, i) => { if (!over.has(i)) b.frontAt = -9; }); // it left: a new approach
    // Up or away?
    this.wakeUntil ??= t + INTRO;
    const close = hands.some((h) => {
      const p = h.clone().applyMatrix4(inv);
      return Math.abs(p.x) < PLATE_W / 2 + NEAR && p.y < PLATE_H / 2 + NEAR && p.y > -PLATE_H / 2 - 0.04 && p.z > -0.06 && p.z < 0.18; // (not from below: hands at rest)
    });
    if (paused || close || on.size || rayHits.some((h) => h.on)) this.wakeUntil = Math.max(this.wakeUntil, t + STAY);
    const up = t < this.wakeUntil;
    if (!this.shown) this.armed = false; // what brings them up doesn't press them
    else if (!on.size && !touching) this.armed = true;
    // Two at once is a hand resting on them, not a press.
    if (on.size === 1 && this.armed && this.shown && t >= this.cooldownUntil) {
      hover = [...on][0];
      this.armed = false;
      this.press(hover);
    }
    if (!this.root.visible) return; // that was Close
    for (const h of rayHits) if (h.index >= 0) hover = h.index;
    this.setHover(hover);

    if (up) this.opacity = 1; // there at once
    else this.opacity -= this.opacity * Math.min(1, dt * 8);
    if (this.opacity < 0.01) this.opacity = 0;
    this.body.visible = this.opacity > 0;
    this.plateMat.opacity = this.opacity;
    this.buttons.forEach((b, i) => {
      b.bodyMat.opacity = b.faceMat.opacity = this.opacity;
      const k = b.pressT >= 0 ? Math.min(1, (t - b.pressT) / 0.22) : 1;
      const sink = Math.sin(Math.PI * k) * 0.009;
      b.glow.material.uniforms.time.value = t;
      b.glow.material.uniforms.level.value = this.opacity * (1 + (b.halo.visible ? 0.8 : 0) + 1.6 * (1 - k));
      b.group.position.y = BTN_Y + 0.004 * Math.sin(t * 1.5 + i * 0.9); // they float
      b.group.position.z = DEPTH / 2 + 0.002 - sink;
      b.group.scale.setScalar(b.halo.visible ? 1.06 : 1);
    });

    // Redraw the plate only when what it shows changes.
    this.state.paused = paused; this.state.time = time; this.state.duration = duration; this.state.label = label;
    const key = `${this.state.hover}|${paused}|${Math.floor(time)}|${Math.floor(duration)}|${label}`;
    if (key !== this.state.drawn) {
      this.state.drawn = key;
      this.plateTex.userData.redraw(this.state);
      this.buttons[1].face.material.map = this.icons[paused ? 'play' : 'pause'];
    }
  }
}

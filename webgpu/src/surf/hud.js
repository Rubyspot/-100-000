// What the player reads: a callout card low in front of the eyes (the big
// word and a line under it), a small strip with the ride clock, the best ride
// and the level, and a paddle meter while a wave is coming. In the style of
// the rest of the site: Fredoka, cream on plum, pink and yellow.
// Also the level picker: three big floating buttons you poke with a finger
// or a controller (or press 1, 2, 3, or click).
import * as THREE from 'three/webgpu';

const PLUM = '#2a1030', PINK = '#ff4fa3', YELLOW = '#ffd23f', CREAM = '#fff6e0', MINT = '#7ef0c8', SKY = '#4fd6ff';
const FONT = 'Fredoka, system-ui, sans-serif';

let fontsAsked = null;
function loadFonts() {
  if (fontsAsked) return fontsAsked;
  const faces = [600, 700].map((w) => new FontFace('Fredoka', `url(${new URL(`../../../jetski/assets/fonts/fredoka-latin-${w}-normal.woff2`, import.meta.url)})`, { weight: String(w) }));
  fontsAsked = Promise.all(faces.map((f) => f.load().then((ff) => document.fonts.add(ff)).catch(() => null)));
  return fontsAsked;
}

function canvasPlane(w, h, metresW) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(metresW, metresW * h / w), mat);
  mesh.renderOrder = 100;
  mesh.frustumCulled = false;
  return { c, g: c.getContext('2d'), tex, mesh };
}

function round(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

export const fmtTime = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}` : `${s.toFixed(1)} s`);

export function createHud(camera) {
  loadFonts();
  const root = new THREE.Group();
  camera.add(root);

  // Callout: 0.9 m wide at 1.3 m, a little below the eye line.
  const call = canvasPlane(1024, 400, 0.78);
  call.mesh.position.set(0, -0.12, -1.3);
  root.add(call.mesh);
  // Strip: top of the view.
  const strip = canvasPlane(1024, 128, 0.62);
  strip.mesh.position.set(0, 0.36, -1.3);
  root.add(strip.mesh);

  let msg = { title: '', sub: '', color: YELLOW, until: 0 }, msgDirty = true;
  let stripKey = '';
  let meter = null, meterLabel = '';

  function drawCall() {
    const { g, c } = call;
    g.clearRect(0, 0, c.width, c.height);
    const has = msg.title || msg.sub;
    if (has) {
      g.textAlign = 'center'; g.textBaseline = 'middle';
      if (msg.title) {
        g.font = `700 120px ${FONT}`;
        g.lineJoin = 'round'; g.lineWidth = 22; g.strokeStyle = PLUM; g.strokeText(msg.title, 512, 120);
        g.fillStyle = PINK; g.fillText(msg.title, 518, 126);
        g.fillStyle = msg.color; g.fillText(msg.title, 512, 120);
      }
      if (msg.sub) {
        g.font = `600 50px ${FONT}`;
        const w = Math.min(980, g.measureText(msg.sub).width + 60);
        round(g, 512 - w / 2, 205, w, 76, 38); g.fillStyle = 'rgba(42,16,48,0.82)'; g.fill();
        g.fillStyle = CREAM; g.fillText(msg.sub, 512, 245);
      }
    }
    if (meter !== null) {
      const x = 212, y = 318, w = 600, h = 44;
      round(g, x - 6, y - 6, w + 12, h + 12, 28); g.fillStyle = PLUM; g.fill();
      round(g, x, y, Math.max(h, w * Math.min(1, meter)), h, 22);
      g.fillStyle = meter >= 1 ? MINT : meter > 0.75 ? YELLOW : PINK; g.fill();
      // The mark you need to reach.
      g.fillStyle = CREAM; g.fillRect(x + w * 0.8 - 3, y - 10, 6, h + 20);
      g.font = `700 30px ${FONT}`; g.textAlign = 'center'; g.fillStyle = CREAM; g.fillText(meterLabel, 512, y + h + 32);
    }
    call.tex.needsUpdate = true;
  }

  function drawStrip(parts) {
    const { g, c } = strip;
    g.clearRect(0, 0, c.width, c.height);
    if (!parts) { strip.tex.needsUpdate = true; return; }
    g.textBaseline = 'middle';
    const items = parts.filter(Boolean);
    g.font = `700 44px ${FONT}`;
    const widths = items.map((p) => g.measureText(p.text).width + 56);
    let x = 512 - (widths.reduce((a, b) => a + b, 0) + (items.length - 1) * 14) / 2;
    items.forEach((p, i) => {
      round(g, x, 22, widths[i], 84, 42); g.fillStyle = 'rgba(42,16,48,0.85)'; g.fill();
      g.lineWidth = 5; g.strokeStyle = p.color || PINK; g.stroke();
      g.fillStyle = p.color || CREAM; g.textAlign = 'center'; g.fillText(p.text, x + widths[i] / 2, 66);
      x += widths[i] + 14;
    });
    strip.tex.needsUpdate = true;
  }

  return {
    root,
    COLORS: { PLUM, PINK, YELLOW, CREAM, MINT, SKY },
    message(title, sub = '', { color = YELLOW, hold = 0, now = 0 } = {}) {
      msg = { title, sub, color, until: hold ? now + hold : Infinity }; msgDirty = true;
    },
    meter(v, label = '') {
      const q = v === null ? null : Math.round(v * 40) / 40;
      if (q !== meter || label !== meterLabel) { meter = q; meterLabel = label; msgDirty = true; }
    },
    // parts: [{ text, color }] or null; redrawn only when the text changes.
    strip(parts) {
      const key = parts ? parts.map((p) => p && p.text + p.color).join('|') : '';
      if (key !== stripKey) { stripKey = key; drawStrip(parts); }
    },
    update(now) {
      if (msg.until !== Infinity && now > msg.until && (msg.title || msg.sub)) { msg = { title: '', sub: '', color: YELLOW, until: Infinity }; msgDirty = true; }
      if (msgDirty) { drawCall(); msgDirty = false; }
    },
    setVisible(v) { root.visible = v; },
    dispose() { camera.remove(root); for (const p of [call, strip]) { p.tex.dispose(); p.mesh.geometry.dispose(); p.mesh.material.dispose(); } },
  };
}

// Floating buttons: poke them (a fingertip or controller within 7 cm), or
// click with the mouse. Each is a rounded card with a title and a line.
export function createButtons(defs) {
  loadFonts();
  const group = new THREE.Group();
  const list = defs.map((d) => {
    const p = canvasPlane(512, 300, d.width || 0.24);
    p.mesh.material.depthTest = true;
    p.mesh.renderOrder = 10;
    p.mesh.position.set(...d.pos);
    p.mesh.userData.button = d.id;
    group.add(p.mesh);
    const b = { ...d, ...p, hot: 0, armed: true, drawnHot: -1 };
    return b;
  });
  function draw(b) {
    const { g, c } = b;
    g.clearRect(0, 0, c.width, c.height);
    const hot = b.hot > 0.5;
    round(g, 14, 14, 484, 272, 46);
    g.fillStyle = hot ? YELLOW : 'rgba(42,16,48,0.9)'; g.fill();
    g.lineWidth = 12; g.strokeStyle = b.color || PINK; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 76px ${FONT}`; g.fillStyle = hot ? PLUM : (b.color || YELLOW); g.fillText(b.title, 256, b.sub ? 108 : 150);
    if (b.sub) { g.font = `600 34px ${FONT}`; g.fillStyle = hot ? PLUM : CREAM; wrap(g, b.sub, 256, 186, 440, 40); }
    b.tex.needsUpdate = true;
    b.drawnHot = hot ? 1 : 0;
  }
  function wrap(g, text, x, y, maxW, lh) {
    const words = text.split(' '); let line = '', lines = [];
    for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
    lines.push(line);
    lines.slice(0, 3).forEach((l, i) => g.fillText(l, x, y + i * lh));
  }
  fontsAsked.then(() => list.forEach(draw));
  list.forEach(draw);
  const wp = new THREE.Vector3(), lp = new THREE.Vector3();
  return {
    group, list,
    // tips: world positions of fingertips / controllers. Returns the id pressed this frame, or null.
    update(tips, dt) {
      let pressed = null;
      group.updateMatrixWorld(true);
      for (const b of list) {
        let near = false;
        for (const t of tips) {
          lp.copy(t); b.mesh.worldToLocal(lp);
          const w = b.mesh.geometry.parameters.width / 2, h = b.mesh.geometry.parameters.height / 2;
          if (Math.abs(lp.x) < w && Math.abs(lp.y) < h && lp.z < 0.07 && lp.z > -0.12) near = true;
        }
        b.hot = near ? 1 : Math.max(0, b.hot - dt * 4);
        if (near && b.armed) { pressed = b.id; b.armed = false; }
        if (!near) b.armed = true;
        if ((b.hot > 0.5 ? 1 : 0) !== b.drawnHot) draw(b);
      }
      return pressed;
    },
    pick(raycaster) {
      const hit = raycaster.intersectObjects(list.map((b) => b.mesh), false)[0];
      return hit ? hit.object.userData.button : null;
    },
    dispose() { for (const b of list) { b.tex.dispose(); b.mesh.geometry.dispose(); b.mesh.material.dispose(); } },
  };
}

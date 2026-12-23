// The surf HUD, in the Crispy J look of the jetski race: sticker lettering
// in yellow and pink on plum. Everything floats in the board's space (it turns
// with the board), at arm's length or more so the eyes rest on it easily:
//   - a big message ahead ("PADDLE!", "BARREL!"),
//   - the cash and the waves left, low on the left,
//   - the balance bubble, low in the middle, while riding,
//   - the catch meter, while a wave is under you,
//   - an arrow at your feet that points back at a wave coming in,
//   - Jane's speech bubble, over Jane.
import * as THREE from 'three';
import { COLORS as C, money } from '../jetski/hud.js';

function canvasTexture(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return { canvas, g: canvas.getContext('2d'), tex, w, h };
}
const flat = (map, extra = {}) => new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, ...extra });

export function createHud({ holder, font, goal = 100000 }) {
  const F = (weight, px) => `${weight} ${px}px ${font}`;
  const sticker = (g, text, x, y, px, fill, { stroke = C.plum, width = px * 0.18, weight = 700, align = 'center', maxWidth, shadow = null } = {}) => {
    g.font = F(weight, px); g.textAlign = align; g.textBaseline = 'middle'; g.lineJoin = 'round';
    if (shadow) { g.strokeStyle = shadow; g.lineWidth = width; g.strokeText(text, x + px * 0.05, y + px * 0.07, maxWidth); }
    g.lineWidth = width; g.strokeStyle = stroke; g.strokeText(text, x, y, maxWidth);
    g.fillStyle = fill; g.fillText(text, x, y, maxWidth);
  };
  const pill = (g, x, y, w, h, fill, stroke = null, lw = 6) => {
    g.beginPath(); g.roundRect(x, y, w, h, Math.min(w, h) / 2);
    g.fillStyle = fill; g.fill();
    if (stroke) { g.lineWidth = lw; g.strokeStyle = stroke; g.stroke(); }
  };
  const root = new THREE.Group();
  holder.add(root);
  let eyeY = 1.2;

  // ---------- message ----------
  const msg = canvasTexture(1024, 384);
  const msgMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), flat(msg.tex));
  msgMesh.renderOrder = 30; msgMesh.visible = false;
  root.add(msgMesh);
  let msgKey = '', msgPop = 1, msgUntil = 0;
  function message(text = '', sub = '', { color = C.yellow, hold = 0, now = 0 } = {}) {
    const key = text + '|' + sub + '|' + color;
    msgUntil = hold ? now + hold : 0;
    if (key === msgKey) return;
    msgKey = key;
    msgMesh.visible = !!text;
    if (!text) return;
    const g = msg.g;
    g.clearRect(0, 0, msg.w, msg.h);
    const px = text.length <= 4 ? 230 : text.length <= 9 ? 160 : 112;
    sticker(g, text, 512, sub ? 150 : 192, px, color, { width: px * 0.16, shadow: color === C.pink ? C.yellow : C.pink, maxWidth: 980 });
    if (sub) sticker(g, sub, 512, 322, 50, C.cream, { width: 12, weight: 600, maxWidth: 990 });
    msg.tex.needsUpdate = true;
    msgPop = 0;
  }

  // ---------- cash ----------
  const cash = canvasTexture(512, 200);
  const cashMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.156), flat(cash.tex));
  cashMesh.renderOrder = 20;
  root.add(cashMesh);
  let cashKey = '';
  function drawCash(total, ridesLeft, rideCash) {
    const key = Math.round(total) + '|' + ridesLeft + '|' + Math.round(rideCash);
    if (key === cashKey) return;
    cashKey = key;
    const g = cash.g, w = cash.w, h = cash.h;
    g.clearRect(0, 0, w, h);
    g.beginPath(); g.roundRect(6, 6, w - 12, h - 12, 40); g.fillStyle = 'rgba(42,16,48,.86)'; g.fill(); g.lineWidth = 9; g.strokeStyle = C.pink; g.stroke();
    const rich = total >= goal;
    sticker(g, money(total), 34, 66, 64, rich ? C.mint : C.yellow, { align: 'left', width: 9, maxWidth: 300 });
    const k = Math.min(1, total / goal);
    pill(g, 34, 112, 300, 18, 'rgba(255,255,255,.15)');
    if (k > 0.03) { const gr = g.createLinearGradient(34, 0, 334, 0); gr.addColorStop(0, C.pink); gr.addColorStop(1, C.yellow); pill(g, 34, 112, Math.max(18, 300 * k), 18, gr); }
    g.font = F(600, 22); g.fillStyle = 'rgba(255,246,224,.8)'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(rideCash > 0 ? `this wave ${money(rideCash)}` : `to ${money(goal)}`, 34, 158);
    // Waves left: little wave icons.
    g.textAlign = 'right'; g.font = F(700, 26); g.fillStyle = C.cream; g.fillText('WAVES', 470, 52);
    for (let i = 0; i < 3; i++) {
      const x = 400 + i * 30, y = 100, on = i < ridesLeft;
      g.beginPath(); g.moveTo(x - 12, y + 12); g.quadraticCurveTo(x - 10, y - 14, x + 10, y - 10); g.quadraticCurveTo(x, y - 6, x + 2, y + 2); g.quadraticCurveTo(x + 6, y + 10, x + 14, y + 12); g.closePath();
      g.fillStyle = on ? C.sky : 'rgba(255,255,255,.15)'; g.fill(); g.lineWidth = 3; g.strokeStyle = C.plum; g.stroke();
    }
    cash.tex.needsUpdate = true;
  }

  // ---------- balance bubble ----------
  const bal = canvasTexture(512, 160);
  const balMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.1375), flat(bal.tex));
  balMesh.renderOrder = 21; balMesh.visible = false;
  root.add(balMesh);
  let balT = 0;
  function drawBalance(tilt, wobble, crouch) {
    const g = bal.g, w = bal.w, h = bal.h;
    g.clearRect(0, 0, w, h);
    // An arc like a spirit level: the ball is where your weight is.
    const cx = w / 2, cy = -330, r = 420;
    g.lineCap = 'round';
    g.lineWidth = 34; g.strokeStyle = 'rgba(42,16,48,.85)';
    g.beginPath(); g.arc(cx, cy, r, Math.PI / 2 - 0.5, Math.PI / 2 + 0.5); g.stroke();
    // Danger at both ends.
    g.lineWidth = 20;
    g.strokeStyle = 'rgba(255,79,163,.9)';
    g.beginPath(); g.arc(cx, cy, r, Math.PI / 2 + 0.36, Math.PI / 2 + 0.48); g.stroke();
    g.beginPath(); g.arc(cx, cy, r, Math.PI / 2 - 0.48, Math.PI / 2 - 0.36); g.stroke();
    g.strokeStyle = 'rgba(126,240,200,.55)';
    g.beginPath(); g.arc(cx, cy, r, Math.PI / 2 - 0.12, Math.PI / 2 + 0.12); g.stroke();
    const a = Math.PI / 2 - THREE.MathUtils.clamp(tilt, -1.35, 1.35) * 0.36;
    const bx = cx + Math.cos(a) * r, by = cy + Math.sin(a) * r;
    const hot = Math.abs(tilt) > 1;
    g.beginPath(); g.arc(bx, by, 24, 0, Math.PI * 2); g.fillStyle = hot ? C.pink : C.yellow; g.fill(); g.lineWidth = 6; g.strokeStyle = C.plum; g.stroke();
    g.font = F(700, 22); g.textAlign = 'center'; g.fillStyle = 'rgba(255,246,224,.75)';
    g.fillText(crouch > 0.5 ? 'CROUCHED' : 'LEAN WITH YOUR ARMS', cx, 140);
    bal.tex.needsUpdate = true;
  }

  // ---------- catch meter ----------
  const meter = canvasTexture(512, 96);
  const meterMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.094), flat(meter.tex));
  meterMesh.renderOrder = 21; meterMesh.visible = false;
  root.add(meterMesh);
  function drawMeter(k, label) {
    const g = meter.g;
    g.clearRect(0, 0, meter.w, meter.h);
    pill(g, 6, 40, 500, 44, 'rgba(42,16,48,.85)', C.pink, 6);
    if (k > 0.02) { const gr = g.createLinearGradient(12, 0, 500, 0); gr.addColorStop(0, C.sky); gr.addColorStop(0.6, C.yellow); gr.addColorStop(1, C.mint); pill(g, 14, 48, Math.max(28, 486 * Math.min(1, k)), 28, gr); }
    sticker(g, label, 256, 20, 30, C.cream, { width: 6 });
    meter.tex.needsUpdate = true;
  }

  // ---------- the arrow back to a wave ----------
  const arrow = canvasTexture(256, 256);
  {
    const g = arrow.g;
    g.lineJoin = 'round';
    for (const [y, a] of [[70, 1], [140, 0.6]]) {
      g.beginPath(); g.moveTo(40, y + 60); g.lineTo(128, y); g.lineTo(216, y + 60);
      g.lineWidth = 46; g.strokeStyle = C.plum; g.globalAlpha = a; g.stroke();
      g.lineWidth = 26; g.strokeStyle = C.yellow; g.stroke();
    }
    g.globalAlpha = 1;
  }
  const arrowMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), flat(arrow.tex));
  arrowMesh.renderOrder = 22; arrowMesh.visible = false;
  root.add(arrowMesh);

  // ---------- Jane's bubble ----------
  const bub = canvasTexture(1024, 300);
  const bubMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.234), flat(bub.tex));
  root.add(bubMesh);
  bubMesh.renderOrder = 25; bubMesh.visible = false;
  let bubUntil = 0, bubKey = '';
  function say(text, now, hold = 4) {
    bubUntil = now + hold;
    if (text === bubKey) { bubMesh.visible = true; return; }
    bubKey = text;
    const g = bub.g, w = bub.w;
    g.clearRect(0, 0, w, bub.h);
    g.beginPath(); g.roundRect(10, 10, w - 20, 220, 60); g.fillStyle = C.cream; g.fill(); g.lineWidth = 10; g.strokeStyle = C.pink; g.stroke();
    g.beginPath(); g.moveTo(w / 2 - 40, 226); g.lineTo(w / 2, 290); g.lineTo(w / 2 + 40, 226); g.fillStyle = C.cream; g.fill();
    g.beginPath(); g.moveTo(w / 2 - 40, 230); g.lineTo(w / 2, 290); g.lineTo(w / 2 + 40, 230); g.lineWidth = 10; g.strokeStyle = C.pink; g.stroke();
    g.font = F(700, 30); g.fillStyle = C.pink; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('JANE', 50, 52);
    g.font = F(600, 44); g.fillStyle = C.plum;
    // Wrap into two lines at most.
    const words = text.split(' '), lines = [''];
    for (const wd of words) { const l = lines[lines.length - 1]; if (g.measureText(l + ' ' + wd).width > w - 110 && l) lines.push(wd); else lines[lines.length - 1] = l ? l + ' ' + wd : wd; }
    lines.slice(0, 3).forEach((l, i) => g.fillText(l, 50, 110 + i * 50));
    bub.tex.needsUpdate = true;
    bubMesh.visible = true;
  }

  return {
    root, message, say, bubble: bubMesh,
    setEye(y) { eyeY = y; },
    update(dt, now, s) {
      // Layout, in the board's space around the eyes (s.eye: holder-space eye).
      const e = s.eye;
      msgMesh.position.set(e.x, e.y + 0.12, e.z - 2.3);
      msgPop = Math.min(1, msgPop + dt * 5);
      const pop = 1 + 0.25 * Math.sin(msgPop * Math.PI) * (1 - msgPop);
      msgMesh.scale.setScalar(pop);
      if (msgUntil && now > msgUntil) { message(''); msgUntil = 0; }
      cashMesh.position.set(e.x - 0.48, e.y - 0.42, e.z - 0.95);
      cashMesh.rotation.set(-0.42, 0.42, 0);
      drawCash(s.total, s.ridesLeft, s.rideCash);
      balMesh.visible = !!s.riding;
      if (s.riding) {
        balMesh.position.set(e.x, e.y - 0.5, e.z - 0.95);
        balMesh.rotation.set(-0.5, 0, 0);
        balT += dt;
        if (balT > 1 / 24) { balT = 0; drawBalance(s.tilt, s.wobble, s.crouch); }
      }
      meterMesh.visible = s.meter != null;
      if (s.meter != null) {
        meterMesh.position.set(e.x, e.y - 0.3, e.z - 1.2);
        meterMesh.rotation.set(-0.25, 0, 0);
        drawMeter(s.meter, s.meterLabel || 'CATCH IT');
      }
      arrowMesh.visible = !!s.waveBehind;
      if (s.waveBehind) {
        arrowMesh.position.set(e.x, e.y - 0.62, e.z - 0.75);
        arrowMesh.rotation.set(-1.0, 0, Math.PI);
        arrowMesh.material.opacity = 0.6 + 0.4 * Math.sin(now * 8);
      }
      if (bubMesh.visible && now > bubUntil) bubMesh.visible = false;
      // Jane's words float up on the left, clear of her and of the messages.
      bubMesh.position.set(e.x - 0.42, e.y + 0.3, e.z - 1.5);
      bubMesh.rotation.set(0.15, 0.28, 0);
    },
  };
}

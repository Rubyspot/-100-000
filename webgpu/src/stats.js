// Frame-time statistics and a board that shows them inside the headset.
//
// FrameStats keeps the last second of frames: frames per second, the average
// and worst frame time, how many frames came late (over 1.5x the refresh
// interval, which on a Quest means a repeated or reprojected frame), and how
// long the page's own JavaScript took per frame (CPU), which tells a CPU
// bottleneck from a GPU one.
//
// StatsBoard is a text board standing in the room, to the left of Jane, facing
// the player. It's fixed in the world rather than stuck to the head, so it
// doesn't lag or swim; look left to read it.

import * as THREE from 'three/webgpu';

export class FrameStats {
  constructor() {
    this.frames = [];
    this.last = 0;
  }

  // Call once per frame with the frame's start time and the CPU time spent.
  add(now, cpuMs) {
    if (this.last) this.frames.push({ at: now, dt: now - this.last, cpu: cpuMs });
    this.last = now;
    // The last second, but at least a few frames when the frame rate is very low.
    while (this.frames.length > 3 && now - this.frames[0].at > 1000) this.frames.shift();
  }

  reset() { this.frames.length = 0; this.last = 0; }

  summary(targetHz) {
    const f = this.frames;
    if (f.length < 1) return null;
    const span = f[f.length - 1].at - f[0].at + f[0].dt;
    const late = 1.5 * (1000 / (targetHz || 72));
    let sum = 0, worst = 0, cpu = 0, lateCount = 0;
    for (const x of f) {
      sum += x.dt; cpu += x.cpu;
      if (x.dt > worst) worst = x.dt;
      if (x.dt > late) lateCount++;
    }
    return {
      fps: (f.length * 1000) / span,
      avgMs: sum / f.length,
      worstMs: worst,
      cpuMs: cpu / f.length,
      late: lateCount,
      frames: f.length,
    };
  }
}

export class StatsBoard {
  constructor({ width = 0.62, position = new THREE.Vector3(-0.62, 1.22, -1.1), lookAt = new THREE.Vector3(0, 1.45, 0) } = {}) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 640;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const material = new THREE.MeshBasicNodeMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false });
    const h = width * (this.canvas.height / this.canvas.width);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, h), material);
    this.mesh.renderOrder = 999;
    this.mesh.position.copy(position);
    this.mesh.lookAt(lookAt);
    this.mesh.name = 'stats-board';
  }

  // lines: [{ text, color?, size? }]
  draw(title, lines, footer) {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(42, 16, 48, 0.9)';
    roundRect(ctx, 6, 6, canvas.width - 12, canvas.height - 12, 36);
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#ff4fa3';
    ctx.stroke();
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '700 50px Fredoka, system-ui, sans-serif';
    ctx.fillText(title, 40, 30);
    let y = 102;
    for (const line of lines) {
      const size = line.size || 40;
      ctx.font = `600 ${size}px Fredoka, system-ui, sans-serif`;
      ctx.fillStyle = line.color || '#fff6e0';
      ctx.fillText(line.text, 40, y);
      y += size * 1.22;
    }
    if (footer) {
      ctx.font = '600 28px Fredoka, system-ui, sans-serif';
      ctx.fillStyle = '#e7c9dc';
      footer.split('\n').forEach((t, i, all) => ctx.fillText(t, 40, canvas.height - 40 - 34 * (all.length - i)));
    }
    this.texture.needsUpdate = true;
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Sound, all made here except the song: the sea's hush, the roar of the
// breaking wave (it comes from where the wave breaks), wind as you ride,
// paddle splashes, the cash for each bill, and the thump and muffle of a
// wipeout. Buffers are made at the context's own rate (Quest runs at 48 kHz).
import * as THREE from 'three';

function noiseBuffer(ctx, seconds, color = 0.02, channels = 2) {
  const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(channels, n, ctx.sampleRate);
  for (let c = 0; c < channels; c++) {
    const d = buf.getChannelData(c);
    let b = 0;
    for (let i = 0; i < n; i++) { b = b * (1 - color) + (Math.random() * 2 - 1) * color; d[i] = b * (6 / Math.sqrt(color * 40 + 1)); }
    // Fade the loop's ends together.
    const f = Math.floor(ctx.sampleRate * 0.05);
    for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); }
  }
  return buf;
}

export function createAudio(listener, { music = true } = {}) {
  const ctx = listener.context;
  const master = ctx.createGain(); master.gain.value = 0.9;
  const muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 20000;
  master.connect(muffle); muffle.connect(listener.getInput());
  const pink = noiseBuffer(ctx, 4, 0.03), white = noiseBuffer(ctx, 2, 0.6), brown = noiseBuffer(ctx, 5, 0.006);

  const loop = (buf, type, freq, q, gain, dest = master) => {
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(dest);
    return { src, f, g };
  };
  let started = false;
  const sea = loop(pink, 'lowpass', 700, 0.4, 0.0);
  const wind = loop(white, 'bandpass', 900, 0.6, 0.0);
  const swoosh = loop(pink, 'bandpass', 1800, 0.9, 0.0);

  // The wave's roar, placed where it breaks.
  const roarObj = new THREE.Object3D();
  const roar = new THREE.PositionalAudio(listener);
  roar.setBuffer(brown); roar.setLoop(true); roar.setRefDistance(12); roar.setRolloffFactor(1.1); roar.setVolume(0);
  const roarHiss = new THREE.PositionalAudio(listener);
  roarHiss.setBuffer(pink); roarHiss.setLoop(true); roarHiss.setRefDistance(8); roarHiss.setVolume(0);
  roar.setFilter(Object.assign(ctx.createBiquadFilter(), { type: 'lowpass' })); roar.getFilter().frequency.value = 500;
  roarObj.add(roar, roarHiss);

  let song = null;
  if (music) {
    song = new Audio(new URL('../jetski/audio/seagulls-love-too.mp3', import.meta.url).href);
    song.loop = true; song.volume = 0.32; song.crossOrigin = 'anonymous';
  }

  const tone = (freq, at, dur, type = 'sine', gain = 0.15) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    const t = ctx.currentTime + at;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  };
  const burst = (buf, type, freq, q, gain, dur, rate = 1) => {
    const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  };

  return {
    roarObj,
    start() {
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      if (!started) {
        started = true;
        for (const l of [sea, wind, swoosh]) l.src.start();
        roar.play(); roarHiss.play();
      }
      if (song) song.play().catch(() => {});
    },
    stop() { if (song) song.pause(); },
    // speed m/s, riding: on a board on a face; roarLevel 0..1 (how much wave is breaking)
    update(dt, { speed = 0, riding = false, roarLevel = 0, under = false, carve = 0 }) {
      if (!started) return;
      const t = ctx.currentTime;
      sea.g.gain.setTargetAtTime(0.22, t, 0.5);
      wind.g.gain.setTargetAtTime(riding ? Math.min(0.12, speed * 0.011) : 0.01, t, 0.15);
      wind.f.frequency.setTargetAtTime(500 + speed * 70, t, 0.2);
      swoosh.g.gain.setTargetAtTime(riding ? Math.min(0.22, 0.03 + carve * 0.18 + speed * 0.006) : 0, t, 0.08);
      roar.setVolume(roarLevel * 2.6); roarHiss.setVolume(roarLevel * 0.9);
      muffle.frequency.setTargetAtTime(under ? 380 : 20000, t, under ? 0.05 : 0.4);
      if (song) song.volume = under ? 0.12 : 0.32;
    },
    splash(k = 1) { burst(pink, 'bandpass', 900 + Math.random() * 600, 0.8, 0.25 * k, 0.35, 0.8 + Math.random() * 0.4); },
    crash() { burst(brown, 'lowpass', 300, 0.5, 0.9, 2.4); burst(pink, 'lowpass', 2400, 0.4, 0.4, 1.8); },
    wipeout() { burst(brown, 'lowpass', 220, 0.7, 1.2, 1.6); burst(pink, 'bandpass', 600, 0.5, 0.5, 1.2); },
    cash(level = 0) {
      const f = 880 * Math.pow(2, Math.min(12, level) / 12);
      tone(f, 0, 0.18, 'triangle', 0.09); tone(f * 1.5, 0.06, 0.32, 'sine', 0.07); tone(f * 2, 0.12, 0.4, 'sine', 0.04);
    },
    cheer() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.09, 0.5, 'triangle', 0.07)); },
    blip() { tone(660, 0, 0.12, 'sine', 0.06); },
    lose() { tone(392, 0, 0.25, 'triangle', 0.06); tone(293.7, 0.14, 0.4, 'triangle', 0.06); },
  };
}

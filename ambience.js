// The opening's sound design beyond the gull and the songs (Dec 23 2026,
// Ilia: "wow effect, giving emotions"). Everything is synthesized at startup
// into AudioBuffers at the audio context's own rate (Quest runs at 48 kHz;
// see audio.js for why that matters), so nothing extra is downloaded:
//
// - surf: waves breaking on the island, heard through the open portal from
//   where it stands (HRTF), and all round, quieter, once inside.
// - the song through the portal: "Seagulls Love Too" is muffled a little
//   while it plays in the real room, as if it came from the island, and opens
//   up to full brightness as the player flies through.
// - shimmer: a rising bell arpeggio as the portal opens.
// - whoosh: the rush of air through the portal.
// - sparkle: Jane's particle change, from where she stands.
// - rustle: paper flutter on the falling bill, and the money rain.
// - chaching: a bright cash-register ring for each bill caught.
// - breath: one big breath with Jane, in and a long way out, from her mouth.
// - pop: a heart touched, a little bell in a bubble.
//
// ?ambience=0 turns all of it off (the songs then play as before).
import * as THREE from 'three';

let SR = 48000;

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2147483648 - 1; };
}

function makeBuffer(ctx, seconds, fill, channels = 1) {
  const buf = ctx.createBuffer(channels, Math.ceil(seconds * SR), SR);
  for (let c = 0; c < channels; c++) fill(buf.getChannelData(c), c);
  return buf;
}

// Loop seam: the last `fade` seconds are mixed into the start, then cut off.
function seamless(ctx, seconds, fade, fill, channels = 1) {
  const full = makeBuffer(ctx, seconds + fade, fill, channels);
  const n = Math.ceil(seconds * SR), f = Math.ceil(fade * SR);
  const out = ctx.createBuffer(channels, n, SR);
  for (let c = 0; c < channels; c++) {
    const src = full.getChannelData(c), dst = out.getChannelData(c);
    for (let i = 0; i < n; i++) dst[i] = src[i];
    for (let i = 0; i < f; i++) {
      const k = i / f;
      dst[i] = src[i] * Math.sqrt(k) + src[n + i] * Math.sqrt(1 - k);
    }
  }
  return out;
}

function normalize(d, peak) {
  let m = 0;
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
  if (m > 0) for (let i = 0; i < d.length; i++) d[i] *= peak / m;
}

// Waves: a bed of low noise that swells as each wave rises, crashes bright and
// washes out in a hiss. 12 s, four waves at uneven spacing.
function surf(ctx) {
  const waves = [0.4, 3.3, 6.9, 9.6];
  return seamless(ctx, 12, 1.5, (d, ch) => {
    const r = rng(11 + ch * 97);
    let lo = 0, lo2 = 0, hp = 0, prev = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / SR;
      let e = 0;
      for (const w of waves) {
        for (const tw of [w, w + 12]) {
          const x = t - tw - (ch ? 0.07 : 0);
          if (x > -1.4 && x < 0) e += 0.5 * (1 + Math.cos(Math.PI * x / 1.4)) * 0.6;
          else if (x >= 0) e += Math.exp(-x / 1.3) * (0.6 + 0.4 * Math.exp(-x * 4));
        }
      }
      const w = r();
      // Brightness follows the wave: dull rumble between, bright at the crash.
      const fc = 180 + 2600 * Math.min(1, e);
      const a = Math.exp((-2 * Math.PI * fc) / SR);
      lo = a * lo + (1 - a) * w;
      lo2 = 0.995 * lo2 + 0.005 * w; // the sea's steady low roar
      hp = 0.92 * (hp + w - prev); prev = w; // fizz of the wash
      d[i] = lo * (0.25 + 0.9 * e) + lo2 * 3.2 + hp * 0.05 * e * e;
    }
    normalize(d, 0.7);
  }, 2);
}

// Bell partials (a small glassy bell) at f, decaying with `decay` per second.
function bell(d, at, f, level, decay, rand) {
  const parts = [[1, 1], [2.76, 0.45], [5.4, 0.22], [8.93, 0.1]];
  const start = Math.floor(at * SR);
  const n = Math.min(d.length - start, Math.floor((6 / decay) * SR));
  const ph = parts.map(() => rand() * Math.PI);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let s = 0;
    for (let k = 0; k < parts.length; k++) {
      const [m, g] = parts[k];
      s += g * Math.sin(2 * Math.PI * f * m * t + ph[k]) * Math.exp(-t * decay * (1 + k * 0.6));
    }
    const attack = Math.min(1, t / 0.004);
    d[start + i] += s * level * attack;
  }
}

// Pentatonic notes from C6 (Hz).
const PENTA = [1046.5, 1174.7, 1318.5, 1568.0, 1760.0, 2093.0, 2349.3, 2637.0, 3136.0, 3520.0];

// The portal opening: a soft swell of air with a rising arpeggio over it.
function shimmer(ctx) {
  return makeBuffer(ctx, 3.2, (d) => {
    const r = rng(5);
    let lo = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / SR;
      const env = Math.sin(Math.PI * Math.min(1, t / 3.2)) ** 2;
      const fc = 400 + 2200 * Math.min(1, t / 1.6);
      const a = Math.exp((-2 * Math.PI * fc) / SR);
      lo = a * lo + (1 - a) * r();
      d[i] = lo * env * 0.9;
    }
    [0, 2, 4, 5, 7, 9].forEach((k, j) => bell(d, 0.12 + j * 0.16, PENTA[k], 0.22, 1.6, r));
    normalize(d, 0.6);
  });
}

// Air rushing past as the player goes through the portal.
function whoosh(ctx) {
  return makeBuffer(ctx, 2.0, (d, ch) => {
    const r = rng(23 + ch);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / SR, u = t / 2.0;
      const f = 250 + 2600 * Math.sin(Math.PI * Math.min(1, u * 1.2)) ** 1.5;
      const w = (2 * Math.PI * f) / SR, alpha = Math.sin(w) / (2 * 0.9), a0 = 1 + alpha;
      const x = r();
      const y = (alpha / a0) * x - (alpha / a0) * x2 - (-2 * Math.cos(w) / a0) * y1 - ((1 - alpha) / a0) * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      const env = Math.sin(Math.PI * Math.min(1, u)) ** 2 * (ch ? 0.9 + 0.1 * Math.sin(t * 9) : 1);
      d[i] = y * env;
    }
    normalize(d, 0.8);
  }, 2);
}

// Jane's particles: a quick cascade of tiny high bells, like glitter.
function sparkle(ctx) {
  return makeBuffer(ctx, 2.4, (d) => {
    const r = rng(41);
    for (let j = 0; j < 26; j++) {
      const at = 0.02 + Math.pow(j / 26, 1.3) * 1.5 + r() * 0.03;
      bell(d, at, PENTA[4 + Math.floor((r() * 0.5 + 0.5) * 6)] * (j % 3 ? 1 : 2), 0.12 * (1 - j / 34), 4.5, r);
    }
    normalize(d, 0.55);
  });
}

// Paper flutter: crisp little crackles, irregular, a soft bed of air under them.
function rustle(ctx) {
  return seamless(ctx, 2.0, 0.3, (d) => {
    const r = rng(77);
    let hp = 0, prev = 0, burst = 0;
    for (let i = 0; i < d.length; i++) {
      const w = r();
      hp = 0.7 * (hp + w - prev); prev = w;
      if (Math.abs(r()) > 0.9993) burst = 1;
      burst *= 0.9975;
      const t = i / SR;
      const flap = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3.1 * t) * Math.sin(2 * Math.PI * 0.7 * t + 1);
      d[i] = hp * (0.05 + 0.6 * burst + 0.12 * flap);
    }
    normalize(d, 0.5);
  });
}

// Cash register: a click and two bright bell strikes.
function chaching(ctx) {
  return makeBuffer(ctx, 1.1, (d) => {
    const r = rng(3);
    for (let i = 0; i < 0.012 * SR; i++) d[i] += r() * (1 - i / (0.012 * SR)) * 0.6;
    bell(d, 0.03, 2093, 0.5, 5, r);
    bell(d, 0.15, 2637, 0.6, 3.2, r);
    bell(d, 0.15, 3951, 0.18, 4, r);
    normalize(d, 0.7);
  });
}

// One big breath, timed like jane/alive.js's: in for 2.2 s, held for half a
// second, out for 3.3 s. Air through the lips: noise through a band that
// rises going in and sinks going out.
function breath(ctx) {
  return makeBuffer(ctx, 6.2, (d) => {
    const r = rng(61);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / SR, into = t < 2.45;
      const u = into ? t / 2.3 : (t - 2.7) / 3.3;
      const f = into ? 1300 + 1100 * Math.min(1, u) : 1250 - 650 * Math.min(1, Math.max(0, u));
      const w = (2 * Math.PI * f) / SR, alpha = Math.sin(w) / (2 * 1.1), a0 = 1 + alpha;
      const x = r();
      const y = (alpha / a0) * (x - x2) + (2 * Math.cos(w) / a0) * y1 - ((1 - alpha) / a0) * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      const env = u <= 0 || u >= 1 ? 0 : into ? Math.sin(Math.PI * Math.pow(u, 1.4)) * 0.8 : Math.sin(Math.PI * Math.pow(u, 0.55));
      d[i] = y * env;
    }
    normalize(d, 0.45);
  });
}

// A heart popped: a bubble's quick upward chirp with a small bell on top.
function pop(ctx) {
  return makeBuffer(ctx, 0.9, (d) => {
    const r = rng(9);
    let ph = 0;
    for (let i = 0; i < 0.09 * SR; i++) {
      const t = i / SR;
      ph += (2 * Math.PI * (380 + 9000 * t)) / SR;
      d[i] += Math.sin(ph) * Math.min(1, t / 0.003) * Math.exp(-t / 0.022) * 0.8;
    }
    bell(d, 0.025, 1046.5, 0.4, 6, r);
    normalize(d, 0.6);
  });
}

export function createAmbience({ listener, enabled = true }) {
  const off = {
    enabled: false, routeSong() {}, setSongOpen() {}, update() {},
    play() {}, loop: () => ({ set() {}, stop() {} }),
  };
  if (!enabled) return off;
  try {
    const ctx = listener.context;
    SR = ctx.sampleRate;
    const out = listener.getInput();
    const buffers = {
      surf: surf(ctx), shimmer: shimmer(ctx), whoosh: whoosh(ctx),
      sparkle: sparkle(ctx), rustle: rustle(ctx), chaching: chaching(ctx),
      breath: breath(ctx), pop: pop(ctx),
    };

    const panner = (pos) => {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 0.8;
      p.rolloffFactor = 1;
      if (pos) setPos(p, pos);
      return p;
    };
    const setPos = (p, v) => {
      if (p.positionX) {
        const t = ctx.currentTime;
        p.positionX.setTargetAtTime(v.x, t, 0.02);
        p.positionY.setTargetAtTime(v.y, t, 0.02);
        p.positionZ.setTargetAtTime(v.z, t, 0.02);
      } else p.setPosition(v.x, v.y, v.z);
    };

    // One-shot: at a world position (HRTF), or all round (null).
    function play(name, at = null, level = 1, rate = 1) {
      if (ctx.state !== 'running') return;
      const src = ctx.createBufferSource();
      src.buffer = buffers[name];
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = level;
      src.connect(g);
      if (at) g.connect(panner(at)).connect(out); else g.connect(out);
      src.start();
    }

    // A looping sound whose level and place can change: set(level, at, fade s).
    function loop(name, { at = null, level = 0 } = {}) {
      const src = ctx.createBufferSource();
      src.buffer = buffers[name];
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = level;
      src.connect(g);
      const p = at ? panner(at) : null;
      if (p) g.connect(p).connect(out); else g.connect(out);
      src.start();
      return {
        set(lv, pos = null, fade = 0.3) {
          g.gain.setTargetAtTime(Math.max(0, lv), ctx.currentTime, Math.max(0.01, fade / 3));
          if (p && pos) setPos(p, pos);
        },
        stop() { try { src.stop(); } catch { /* already */ } },
      };
    }

    // The intro song through the portal: a low-pass that opens on the way in.
    let songFilter = null;
    function routeSong(el) {
      try {
        const src = ctx.createMediaElementSource(el);
        songFilter = ctx.createBiquadFilter();
        songFilter.type = 'lowpass';
        songFilter.Q.value = 0.5;
        songFilter.frequency.value = 20000;
        src.connect(songFilter).connect(ctx.destination);
      } catch (err) {
        console.info('Song stays unfiltered:', err.message || err);
      }
    }
    // open 0: muffled (from the island, through the portal), 1: all of it.
    function setSongOpen(open, seconds = 1.5) {
      if (!songFilter) return;
      const f = 2400 * Math.pow(20000 / 2400, Math.min(1, Math.max(0, open)));
      songFilter.frequency.setTargetAtTime(f, ctx.currentTime, Math.max(0.01, seconds / 3));
    }

    return { enabled: true, play, loop, routeSong, setSongOpen, update() {} };
  } catch (err) {
    console.warn('Ambience is off:', err);
    return off;
  }
}

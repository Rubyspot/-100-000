// The surf game's sound, all made here with Web Audio (no files to load):
// the sea's wash, the roar of the breaking wave behind you (louder as it
// nears), paddle splashes, the rush of speed while riding, a deep muffled
// world with bubbles when you fall in, and the dolphins' giggling clicks.
// Everything goes through the shell's AudioListener when there is one.

export function createAudio(listener) {
  const ac = listener ? listener.context : new (window.AudioContext || window.webkitAudioContext)();
  const out = ac.createGain();
  out.gain.value = 0.9;
  if (listener) out.connect(listener.getInput()); else out.connect(ac.destination);

  // Underwater: everything through a low-pass that closes when you go under.
  const muffle = ac.createBiquadFilter();
  muffle.type = 'lowpass'; muffle.frequency.value = 18000; muffle.Q.value = 0.4;
  muffle.connect(out);

  // Two seconds of noise, reused by everything.
  const noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  { const d = noise.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.5 + b * 3; } }
  const loop = (freq, q, type = 'bandpass') => {
    const src = ac.createBufferSource(); src.buffer = noise; src.loop = true;
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain(); g.gain.value = 0;
    src.connect(f).connect(g).connect(muffle);
    src.start(0, Math.random() * 2);
    return { g, f };
  };
  const wash = loop(700, 0.4, 'lowpass');     // the sea all round
  const roar = loop(260, 0.5, 'lowpass');     // the breaking wave
  const hiss = loop(2400, 0.6);               // whitewater fizz
  const rush = loop(1400, 0.5);               // wind and spray at speed
  const deep = loop(180, 0.7, 'lowpass');     // under the water
  const set = (p, v, k = 0.12) => p.setTargetAtTime(v, ac.currentTime, k);

  function burst({ freq = 1200, q = 0.8, dur = 0.35, vol = 0.5, type = 'bandpass', sweep = 0.5 }) {
    const t = ac.currentTime;
    const src = ac.createBufferSource(); src.buffer = noise;
    const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * sweep), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(muffle);
    src.start(t, Math.random() * 1.5, dur + 0.05);
  }
  function tone({ f0 = 600, f1 = 900, dur = 0.2, vol = 0.2, type = 'sine', at = 0 }) {
    const t = ac.currentTime + at;
    const o = ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(muffle); o.start(t); o.stop(t + dur + 0.05);
  }

  return {
    context: ac,
    resume() { if (ac.state !== 'running') ac.resume().catch(() => {}); },
    // Each frame: how near the breaking wave is (0..1), speed m/s, riding, under water, whitewater nearby (0..1).
    update({ roarLevel = 0, speed = 0, riding = false, under = false, white = 0 }) {
      set(wash.g.gain, under ? 0.05 : 0.22);
      set(roar.g.gain, Math.min(1, roarLevel) * 0.9);
      set(hiss.g.gain, Math.min(1, white) * 0.35);
      set(rush.g.gain, riding ? Math.min(0.5, speed / 22) : 0, 0.2);
      rush.f.frequency.value = 900 + speed * 90;
      set(deep.g.gain, under ? 0.55 : 0, 0.3);
      set(muffle.frequency, under ? 520 : 18000, under ? 0.05 : 0.4);
    },
    splash(power = 1) { burst({ freq: 1500 + Math.random() * 600, q: 0.7, dur: 0.28 + power * 0.12, vol: 0.18 + power * 0.25, sweep: 0.35 }); },
    popUp() { burst({ freq: 900, q: 0.5, dur: 0.6, vol: 0.4, sweep: 2.5, type: 'lowpass' }); tone({ f0: 520, f1: 1040, dur: 0.25, vol: 0.12, type: 'triangle' }); tone({ f0: 780, f1: 1560, dur: 0.3, vol: 0.1, type: 'triangle', at: 0.1 }); },
    caught() { tone({ f0: 660, f1: 990, dur: 0.18, vol: 0.12, type: 'triangle' }); tone({ f0: 880, f1: 1320, dur: 0.22, vol: 0.12, type: 'triangle', at: 0.12 }); },
    missed() { tone({ f0: 500, f1: 260, dur: 0.45, vol: 0.12, type: 'triangle' }); },
    carve(power) { burst({ freq: 2600, q: 0.6, dur: 0.4, vol: 0.12 + power * 0.25, sweep: 0.4 }); },
    wipeout() { burst({ freq: 500, q: 0.4, dur: 1.4, vol: 0.9, type: 'lowpass', sweep: 0.2 }); },
    bubbles() { for (let i = 0; i < 9; i++) tone({ f0: 300 + Math.random() * 500, f1: 900 + Math.random() * 900, dur: 0.06 + Math.random() * 0.05, vol: 0.08, at: i * 0.07 + Math.random() * 0.05 }); },
    // A dolphin's giggle: a fast run of clicks and two rising whistles.
    dolphin(vol = 0.18) {
      for (let i = 0; i < 12; i++) tone({ f0: 2600, f1: 2200, dur: 0.012, vol: vol * 0.7, type: 'square', at: i * (0.03 - i * 0.0012) });
      tone({ f0: 1800, f1: 3800, dur: 0.22, vol, type: 'sine', at: 0.32 });
      tone({ f0: 2400, f1: 4600, dur: 0.18, vol: vol * 0.8, type: 'sine', at: 0.58 });
    },
    best() { [0, 4, 7, 12].forEach((s, i) => tone({ f0: 523 * 2 ** (s / 12), f1: 523 * 2 ** (s / 12) * 1.01, dur: 0.3, vol: 0.12, type: 'triangle', at: i * 0.11 })); },
    click() { tone({ f0: 1200, f1: 1800, dur: 0.06, vol: 0.1, type: 'triangle' }); },
    dispose() { try { out.disconnect(); } catch { /* gone */ } },
  };
}

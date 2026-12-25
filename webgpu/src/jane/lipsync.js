// Lip-sync from Jane's voice as it plays: the spectrum of her audio is split
// into a few formant-ish bands each frame and turned into mouth shapes (jaw,
// round, spread, fricative). Works with any Web Audio source (a decoded line,
// the ElevenLabs agent's output) through an AnalyserNode, or with a bare level
// function when only loudness is known (then it "babbles" in syllable rhythm).
import { A } from './arkit.js';

const BANDS = { f1: [250, 900], f2lo: [900, 1500], f2hi: [1500, 3000], fric: [3800, 9000] };

export class LipSync {
  constructor() {
    this.analyser = null;
    this.levelFn = null;
    this.bins = null;
    this.ranges = null;
    this.state = { open: 0, round: 0, spread: 0, fric: 0, close: 0 };
    this.phase = 0;
    this.active = false;
  }

  // Attach a Web Audio node carrying her voice (it is not connected to output here).
  attachNode(node) {
    const ctx = node.context;
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    an.smoothingTimeConstant = 0.35;
    node.connect(an);
    this.useAnalyser(an);
    return an;
  }

  useAnalyser(an) {
    this.analyser = an;
    this.levelFn = null;
    this.bins = new Uint8Array(an.frequencyBinCount);
    const hz = an.context.sampleRate / an.fftSize;
    this.ranges = {};
    for (const k in BANDS) this.ranges[k] = [Math.max(1, Math.round(BANDS[k][0] / hz)), Math.min(this.bins.length - 1, Math.round(BANDS[k][1] / hz))];
    this.active = true;
  }

  // level(): 0..1 loudness of her voice right now (e.g. the agent's getOutputVolume).
  useLevel(level) {
    this.analyser = null;
    this.levelFn = level;
    this.active = true;
  }

  detach() {
    this.analyser = null;
    this.levelFn = null;
    this.active = false;
  }

  band(k) {
    const [a, b] = this.ranges[k];
    let s = 0;
    for (let i = a; i <= b; i++) s += this.bins[i];
    return s / ((b - a + 1) * 255);
  }

  // Adds mouth weights into w (Float32Array of 52) scaled by gain; returns loudness.
  update(dt, w, gain = 1) {
    const st = this.state;
    let open = 0, round = 0, spread = 0, fric = 0, level = 0;
    if (this.analyser) {
      this.analyser.getByteFrequencyData(this.bins);
      const f1 = this.band('f1'), lo = this.band('f2lo'), hi = this.band('f2hi'), fr = this.band('fric');
      level = Math.min(1, (f1 * 1.6 + lo + hi * 0.8 + fr * 0.6) * 0.9);
      const voiced = smooth(0.06, 0.32, level);
      const tot = f1 + lo + hi + fr + 1e-4;
      open = voiced * Math.min(1, 0.25 + 1.3 * (f1 / tot));
      round = voiced * clamp01((lo - hi) / (lo + hi + 1e-4) * 1.6);
      spread = voiced * clamp01((hi - lo) / (lo + hi + 1e-4) * 1.6);
      fric = smooth(0.03, 0.12, fr) * clamp01(fr / tot * 3 - 0.3);
    } else if (this.levelFn) {
      level = clamp01(this.levelFn());
      const voiced = smooth(0.04, 0.3, level);
      // syllables at ~5 Hz with a little drift, so the mouth doesn't flap evenly
      this.phase += dt * (4.2 + 1.6 * Math.sin(this.phase * 0.37));
      const syl = 0.5 + 0.5 * Math.sin(this.phase * Math.PI * 2);
      open = voiced * (0.25 + 0.75 * syl);
      round = voiced * 0.3 * Math.max(0, Math.sin(this.phase * 1.7));
      spread = voiced * 0.3 * Math.max(0, Math.sin(this.phase * 2.3 + 1));
    }
    const atk = 1 - Math.exp(-dt / 0.035), rel = 1 - Math.exp(-dt / 0.09);
    st.open += (open - st.open) * (open > st.open ? atk : rel);
    st.round += (round - st.round) * (round > st.round ? atk : rel);
    st.spread += (spread - st.spread) * (spread > st.spread ? atk : rel);
    st.fric += (fric - st.fric) * (fric > st.fric ? atk : rel);
    const g = gain;
    w[A.jawOpen] += g * (st.open * 0.6 + st.fric * 0.03);
    w[A.mouthLowerDownLeft] += g * st.open * 0.25;
    w[A.mouthLowerDownRight] += g * st.open * 0.25;
    w[A.mouthFunnel] += g * st.round * 0.55;
    w[A.mouthPucker] += g * st.round * 0.35;
    w[A.mouthStretchLeft] += g * (st.spread * 0.35 + st.fric * 0.3);
    w[A.mouthStretchRight] += g * (st.spread * 0.35 + st.fric * 0.3);
    w[A.mouthSmileLeft] += g * st.spread * 0.12;
    w[A.mouthSmileRight] += g * st.spread * 0.12;
    w[A.mouthUpperUpLeft] += g * st.fric * 0.15;
    w[A.mouthUpperUpRight] += g * st.fric * 0.15;
    return level;
  }
}

function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
function smooth(a, b, x) { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }

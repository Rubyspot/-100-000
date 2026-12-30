// The opening's sounds: the scan running out over the room, the portal
// catching fire and burning on, the note in the wind, in the fingers and out
// of them, and the rush through the portal. (The gull brings its own voice and
// wings.) One file, assets/opening/opening.mp3, mostly CC0 recordings: a
// sparkler, a spinning firework, a harp, paper (make-sounds.py there). Without
// it, or before the browser lets sound play, everything stays silent.
//
//   play(name, { at, gain, rate, delay })   once; at: a point in the scene
//   loop(name, level, at, seconds)          sets a loop's level and place
import * as THREE from 'three';

const VOICES = 10; // places in space at once

// space: the object whose own space `at` is in (it stands somewhere in the house's).
export function createSounds({ listener, url, table, space }) {
  const _at = new THREE.Vector3();
  const ctx = listener?.context;
  const parts = new Map(), loops = new Map();
  let data = null, map = null, decoding = null, out = null, level = 1;

  const ready = ctx ? Promise.all([
    fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`)))),
    fetch(table).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`)))),
  ]).then(([bytes, json]) => { data = bytes; map = json; return decode(); }).catch((err) => { console.warn('The opening has no sound:', err.message || err); }) : Promise.resolve();

  async function decode() {
    if (!data || decoding) return decoding;
    decoding = ctx.decodeAudioData(data).then((buffer) => {
      out = ctx.createGain();
      out.gain.value = level;
      out.connect(listener.getInput());
      for (const [name, [start, seconds, kind]] of Object.entries(map)) parts.set(name, { buffer, start, seconds, loop: kind === 'loop' });
    });
    return decoding;
  }

  // Voices in space are made once and used again.
  const voices = [];
  let next = 0;
  function voice(at) {
    if (!voices.length) {
      for (let i = 0; i < VOICES; i++) {
        const p = ctx.createPanner();
        p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 0.9; p.rolloffFactor = 0.9;
        p.connect(out);
        voices.push(p);
      }
    }
    const p = voices[next++ % VOICES];
    put(p, at);
    return p;
  }
  function put(p, place) {
    const at = space.localToWorld(_at.copy(place));
    if (p.positionX) { p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z; } else p.setPosition(at.x, at.y, at.z);
  }

  function play(name, { at = null, gain = 1, rate = 1, delay = 0 } = {}) {
    const part = parts.get(name);
    if (!part || ctx.state !== 'running' || gain < 0.003) return;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = part.buffer;
    src.playbackRate.value = rate;
    g.gain.value = gain;
    src.connect(g).connect(at ? voice(at) : out);
    src.start(ctx.currentTime + delay, part.start, part.seconds);
  }

  function loop(name, want, at = null, seconds = 0.15) {
    const part = parts.get(name);
    if (!part || ctx.state !== 'running') return;
    let l = loops.get(name);
    if (!l) {
      if (want < 0.003) return;
      const src = ctx.createBufferSource(), gain = ctx.createGain(), place = ctx.createPanner();
      src.buffer = part.buffer; src.loop = true; src.loopStart = part.start; src.loopEnd = part.start + part.seconds;
      gain.gain.value = 0;
      place.panningModel = 'HRTF'; place.distanceModel = 'inverse'; place.refDistance = 0.9; place.rolloffFactor = 0.9;
      src.connect(gain).connect(place).connect(out);
      src.start(0, part.start);
      loops.set(name, (l = { src, gain, place, want: 0 }));
    }
    if (at) put(l.place, at);
    if (Math.abs(want - l.want) < 0.004 && !(want === 0 && l.want !== 0)) return;
    l.want = want;
    l.gain.gain.setTargetAtTime(want, ctx.currentTime, Math.max(0.01, seconds / 3));
  }

  return {
    ready, play, loop,
    // All of it, 0..1.
    set level(v) { level = v; if (out) out.gain.setTargetAtTime(v, ctx.currentTime, 0.08); },
    stop() {
      for (const l of loops.values()) { l.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05); l.src.stop(ctx.currentTime + 0.4); }
      loops.clear();
    },
    dispose() { this.stop(); for (const p of voices) p.disconnect(); out?.disconnect(); parts.clear(); },
  };
}

// Jane's voiceover: recorded sound files, one per line she says, looked up by
// the line's words in voice/lines.json ({ "the words": "file.mp3" }). A line
// without a file falls back to the browser's own speech voice (jane.js).
//
//   const voice = createVoice(listener);        // the scene's THREE.AudioListener
//   voice.load();                               // fetches the files ahead of time
//   if (voice.has(text)) voice.play(text, { onEnd, at });  // at: world position she speaks from
//   voice.time                                  // seconds of the line played so far (below 0: about to start)
//   voice.level                                 // how loud she is right now, 0..1, for her mouth
import * as THREE from 'three';

export const keyOf = (text) => text.toLowerCase().replace(/\*[^*]*\*/g, '').replace(/[’‘]/g, "'").replace(/[^a-z0-9$%']+/g, ' ').trim();

export function createVoice(listener) {
  const base = new URL('./voice/', import.meta.url).href;
  const ctx = listener.context, files = new Map(), buffers = new Map();
  const gain = ctx.createGain(), panner = ctx.createPanner(), analyser = ctx.createAnalyser();
  Object.assign(panner, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 2.5, rolloffFactor: 0.6 });
  analyser.fftSize = 512;
  gain.gain.value = 1.25;
  gain.connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);
  let source = null, level = 0, startsAt = Infinity;

  const ready = fetch(base + 'lines.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((map) => {
    for (const [text, file] of Object.entries(map)) files.set(keyOf(text), file);
  });
  function fetchLine(key) {
    if (!files.has(key)) return Promise.resolve(null);
    if (!buffers.has(key)) {
      buffers.set(key, fetch(base + files.get(key)).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then((b) => ctx.decodeAudioData(b)).catch((err) => { console.warn('Jane voice:', key, err.message || err); files.delete(key); buffers.delete(key); return null; }));
    }
    return buffers.get(key);
  }
  async function load() { // one after another, so it never competes with the video
    await ready;
    for (const key of [...files.keys()]) await fetchLine(key);
  }
  function stop() {
    const s = source;
    source = null; level = 0;
    if (s) { s.onended = null; try { s.stop(); } catch { /* not started */ } s.disconnect(); }
  }
  // at: where her mouth is in the world; without it the voice is in the head (the race).
  // after: seconds of silence first, while she draws breath and lifts a hand.
  async function play(text, { at = null, onEnd, after = 0 } = {}) {
    stop();
    startsAt = Infinity;
    const mine = (source = ctx.createBufferSource());
    const buffer = await fetchLine(keyOf(text));
    if (source !== mine) return; // something newer took over
    if (!buffer) { source = null; onEnd?.(); return; }
    analyser.disconnect(); panner.disconnect();
    if (at) {
      if (panner.positionX) { panner.positionX.value = at.x; panner.positionY.value = at.y; panner.positionZ.value = at.z; } else panner.setPosition(at.x, at.y, at.z);
      analyser.connect(panner); panner.connect(listener.getInput());
    } else analyser.connect(listener.getInput());
    mine.buffer = buffer;
    mine.connect(gain);
    mine.onended = () => { if (source === mine) { source = null; level = 0; onEnd?.(); } };
    startsAt = ctx.currentTime + after;
    mine.start(startsAt);
  }
  function update() {
    if (!source) { level = 0; return 0; }
    analyser.getByteTimeDomainData(samples);
    let sum = 0;
    for (const v of samples) sum += (v - 128) * (v - 128);
    const now = Math.min(1, Math.sqrt(sum / samples.length) / 26);
    level += (now - level) * (now > level ? 0.6 : 0.25);
    return level;
  }
  return { ready, load, play, stop, update, has: (text) => files.has(keyOf(text)), get time() { return startsAt === Infinity ? -9 : ctx.currentTime - startsAt; }, get playing() { return !!source; }, get level() { return level; } };
}

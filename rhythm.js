// Where the song that is playing is in its beat, for everything that moves
// with the music (Jane's dance and changes of pose, the opening's sparkles).
// Songs carry their tempo: { el, bpm, beatAt } with the time (seconds) of a
// beat in the file, measured on the files; `now` / `level` is how loud the
// song is right now (main.js fades them).
//
//   const rhythm = createRhythm(songs);
//   rhythm.update(dt);                 // once a frame
//   rhythm.phase                       // beats since the song's first, 12.5 = halfway to beat 13
//   rhythm.level                       // 0 no song .. 1 at its full level
export function createRhythm(songs) {
  let song = null, at = 0;
  const out = { phase: 0, level: 0 };
  return {
    get phase() { return out.phase; },
    get level() { return out.level; },
    update(dt) {
      let best = null;
      for (const s of songs) if (s.bpm && !s.el.paused && s.now > 0.01 && (!best || s.now > best.now)) best = s;
      if (!best) { out.level = Math.max(0, out.level - dt * 2); return; }
      const heard = best.el.currentTime;
      // The element's clock steps (tens of milliseconds on some browsers):
      // run a steady one and pull it gently to the element's.
      at += dt;
      if (best !== song || Math.abs(heard - at) > 0.2) at = heard;
      else at += (heard - at) * Math.min(1, dt * 2);
      song = best;
      out.phase = ((at - best.beatAt) * best.bpm) / 60;
      // (Turned down while Jane talks, a song still counts as playing.)
      out.level += (Math.min(1, best.now / Math.max(0.01, best.full * 0.4)) - out.level) * Math.min(1, dt * 3);
    },
  };
}

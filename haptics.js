// Buzz in the controllers, for everything the player should feel: bills,
// wakes, landings, a wave taking the board. (Tracked hands have nothing to
// buzz, and flat screens no controllers; every call is then a no-op.)
//
//   const haptics = createHaptics(renderer);
//   haptics.pulse('right', 0.4, 30);   // one hand: how hard (0..1), how long (ms)
//   haptics.both(0.8, 120);
//   haptics.pattern([[0, 0.5, 60], [140, 1, 160]]);   // at ms, strength, length
//   haptics.rumble(0.2);               // each frame: a steady hum at this level
export function createHaptics(renderer) {
  const RUMBLE_MS = 60;      // each hum is a string of short pulses, a little overlapped
  let nextHum = 0, busyUntil = 0;
  const later = new Set();

  function send(side, strength, ms) {
    const session = renderer.xr.getSession();
    if (!session) return;
    for (const src of session.inputSources) {
      if (src.hand || (side && src.handedness !== side)) continue;
      const pad = src.gamepad;
      const motor = pad && ((pad.hapticActuators && pad.hapticActuators[0]) || pad.vibrationActuator);
      try {
        if (motor && motor.pulse) motor.pulse(Math.min(1, strength), ms)?.catch?.(() => {});
        else if (motor && motor.playEffect) motor.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength })?.catch?.(() => {});
      } catch { /* no motor */ }
    }
  }
  const api = {
    pulse(side, strength, ms) {
      if (strength <= 0.01) return;
      busyUntil = performance.now() + ms; // the hum waits, so the pulse isn't cut short
      send(side, strength, ms);
    },
    both(strength, ms) { api.pulse(null, strength, ms); },
    pattern(steps, side = null) {
      for (const [at, strength, ms] of steps) {
        const id = setTimeout(() => { later.delete(id); api.pulse(side, strength, ms); }, at);
        later.add(id);
      }
    },
    rumble(level, side = null) {
      const now = performance.now();
      if (level < 0.015 || now < nextHum || now < busyUntil) return;
      nextHum = now + RUMBLE_MS * 0.8;
      send(side, level, RUMBLE_MS);
    },
    stop() { for (const id of later) clearTimeout(id); later.clear(); },
  };
  return api;
}

// Test options: every one is a URL parameter, so a setting can be shared as a
// link, and the start card shows them as menus.
//
// Splat presets pair a room scan with a Jane scan. All files are cut from
// Ilia's raw scans with splat-transform and have no spherical harmonics, like
// the submitted build's files (room 400k + Jane 150k):
// - room: "Room splat.sog", 4,383,834 splats. 2M is a uniform cut of it,
//   800k and 1.2M adaptive cuts of the 2M, 200k and 400k the submitted
//   build's own cuts.
// - Jane: Sing.ply and surf.ply at 100k to their full 677k and 900k. Her
//   heart pose only exists at 150k, so it stays 150k in every preset.

export const ROOM_SIZES = {
  200: { file: 'room/room-200k.spz', count: 200000 },
  400: { file: 'room/room-400k.spz', count: 400000 },
  800: { file: 'room/room-800k.spz', count: 800000 },
  1200: { file: 'room/room-1200k.spz', count: 1200000 },
  2000: { file: 'room/room-2000k.spz', count: 2000000 },
  full: { file: 'room/room-4384k.spz', count: 4383834 },
};

// Jane's files at each level, by pose. 'full' is each scan's whole splat set.
export const JANE_SIZES = {
  100: { sing: 'jane/sing-100k.spz', surf: 'jane/surf-100k.spz', heart: 'jane/heart-150k.spz' },
  150: { sing: 'jane/sing-150k.spz', surf: 'jane/surf-150k.spz', heart: 'jane/heart-150k.spz' },
  200: { sing: 'jane/sing-200k.spz', surf: 'jane/surf-200k.spz', heart: 'jane/heart-150k.spz' },
  300: { sing: 'jane/sing-300k.spz', surf: 'jane/surf-300k.spz', heart: 'jane/heart-150k.spz' },
  full: { sing: 'jane/sing-677k.spz', surf: 'jane/surf-900k.spz', heart: 'jane/heart-150k.spz' },
};

export const SPLAT_PRESETS = [
  { id: 's', label: '0.3M: room 200k + Jane 100k (5 MB)', room: '200', jane: '100' },
  { id: 'm', label: '0.55M: room 400k + Jane 150k, as submitted (9 MB)', room: '400', jane: '150' },
  { id: 'l', label: '1M: room 800k + Jane 200k (16 MB)', room: '800', jane: '200' },
  { id: 'xl', label: '1.5M: room 1.2M + Jane 300k (23 MB)', room: '1200', jane: '300' },
  { id: 'xxl', label: '2.3M: room 2M + Jane 300k (35 MB)', room: '2000', jane: '300' },
  { id: 'max', label: '5M: full room 4.4M + full Jane 677k (72 MB)', room: 'full', jane: 'full' },
];

// Each option: its URL key, default, the choices the start card offers, and
// whether changing it needs a reload (the backend, multiview and the number
// of bills are fixed once the renderer and the rain exist).
export const OPTIONS = [
  { key: 'splats', label: 'Splats', def: 'm', choices: SPLAT_PRESETS.map((p) => [p.id, p.label]) },
  { key: 'hz', label: 'Refresh rate', def: '72', choices: [['72', '72 Hz (Quest default)'], ['80', '80 Hz'], ['90', '90 Hz'], ['120', '120 Hz']] },
  { key: 'fb', label: 'Resolution', def: '0.8', choices: [['0.5', '50%'], ['0.65', '65%'], ['0.8', '80% (submitted build)'], ['1', '100%'], ['1.2', '120%']] },
  { key: 'ffr', label: 'Foveation', def: '1', choices: [['0', 'Off'], ['0.5', 'Medium'], ['1', 'Strongest (submitted build)']] },
  { key: 'gpu', label: 'Graphics', def: 'auto', reload: true, choices: [['auto', 'Auto (WebGPU when the headset has it in VR)'], ['webgpu', 'WebGPU'], ['webgl', 'WebGL2']] },
  { key: 'bills', label: 'Money rain', def: 'auto', reload: true, choices: [['0', 'Off'], ['auto', 'Auto (12,000 on WebGPU, 3,000 on WebGL2)'], ['3000', '3,000 bills'], ['12000', '12,000 bills'], ['30000', '30,000 bills']] },
  { key: 'stddev', label: 'Splat size cut-off', def: '2.4', choices: [['2', '2.0 σ (fastest)'], ['2.4', '2.4 σ (submitted build)'], ['2.83', '2.83 σ (Radix default)']] },
  { key: 'multiview', label: 'Multiview (WebGL2 only)', def: '0', reload: true, choices: [['0', 'Off'], ['1', 'On (both eyes in one pass)']] },
];

export function readOptions(params) {
  const out = {};
  for (const o of OPTIONS) {
    const v = params.get(o.key);
    out[o.key] = v !== null && o.choices.some(([id]) => id === v) ? v : o.def;
  }
  // ?room= and ?jane= override the preset's parts (any size in the tables).
  const preset = SPLAT_PRESETS.find((p) => p.id === out.splats);
  out.room = ROOM_SIZES[params.get('room')] ? params.get('room') : preset.room;
  out.jane = JANE_SIZES[params.get('jane')] ? params.get('jane') : preset.jane;
  return out;
}

// The URL for a set of options: only the ones that differ from the defaults.
export function optionsUrl(opts) {
  const p = new URLSearchParams(location.search);
  for (const o of OPTIONS) {
    if (opts[o.key] === o.def) p.delete(o.key); else p.set(o.key, opts[o.key]);
  }
  p.delete('room'); p.delete('jane');
  const q = p.toString();
  return location.pathname + (q ? `?${q}` : '');
}

export function presetIndex(id) {
  return Math.max(0, SPLAT_PRESETS.findIndex((p) => p.id === id));
}

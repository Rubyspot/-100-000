// How smoothly a headset really showed each part of the experience (?hud=1).
//
// A headset asks for a picture at every refresh of its display, 72 times a
// second on a Quest. One that isn't ready in time is left out, and the gap
// until the loop runs again grows by a whole refresh. createFrameLog() adds
// this up for each part while a session runs; showRuns() puts it on the start
// page, next to the runs before it, with links to test the same again drawn
// another way (?direct=1, ?gpu=webgpu). The runs are kept in this browser.
const KEY = 'crispy-j-frame-runs';
const KEEP = 4;

function readRuns() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}

// name: how this page draws ("WebGL2 direct"). onRun: a session's numbers are
// in (they aren't yet when the page hears of its end).
export function createFrameLog(name, onRun) {
  let run = null, last = null;

  function begin(session) {
    const layer = session.renderState.layers?.[0] ?? session.renderState.baseLayer;
    run = { name, at: Date.now(), width: layer?.textureWidth ?? layer?.framebufferWidth ?? 0, parts: {} };
    last = null;
    // The headset taken off, or its menu open: that gap is nobody's fault.
    session.addEventListener('visibilitychange', () => { last = null; });
    session.addEventListener('end', end);
  }

  function end() {
    if (run && Object.keys(run.parts).length) {
      try { localStorage.setItem(KEY, JSON.stringify([run, ...readRuns()].slice(0, KEEP))); } catch { /* not kept, then */ }
    }
    run = null;
    onRun?.();
  }

  return {
    // Once a frame. part: what the table calls the part that is on (nothing:
    // not counted), js: how long the last frame kept the processor, in ms.
    frame(part, f, js) {
      const { session, time } = f;
      if (!session) return;
      if (!run) begin(session);
      const gap = last === null ? 0 : time - last;
      last = time;
      if (!part || gap <= 0 || session.visibilityState === 'hidden') return;
      const p = run.parts[part] ??= { sec: 0, frames: 0, due: 0, js: 0, gap: 0 };
      p.sec += gap;
      p.frames++;
      p.due += gap * (session.frameRate || 0); // refreshes in that time
      p.js += js;
      if (gap > p.gap) p.gap = gap;
    },
  };
}

// The ways to draw that a headset can compare, as the page's address asks for
// them, named like shell.backend.
const WAYS = [
  { name: 'WebGL2', gpu: 'webgl', direct: null },
  { name: 'WebGL2 direct', gpu: 'webgl', direct: '1' },
  { name: 'WebGPU', gpu: 'webgpu', direct: null },
  { name: 'WebGPU direct', gpu: 'webgpu', direct: '1' },
];

function add(parent, tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  parent.append(el);
  return el;
}

// box: the element on the page. shell: for the ways this headset has.
export function showRuns(box, shell) {
  const runs = readRuns();
  box.hidden = !runs.length;
  box.replaceChildren();
  if (!runs.length) return;
  add(box, 'h2', 'Headset test');

  const table = add(box, 'table');
  const head = add(add(table, 'thead'), 'tr');
  add(head, 'th', '');
  for (const run of runs) {
    const th = add(head, 'th', run.name);
    const at = new Date(run.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    add(th, 'small', run.width ? `${at} · ${run.width} px wide` : at);
  }
  const body = add(table, 'tbody');
  for (const part of new Set(runs.flatMap((run) => Object.keys(run.parts)))) {
    const row = add(body, 'tr');
    add(row, 'th', part);
    for (const run of runs) {
      const p = run.parts[part];
      if (!p) { add(row, 'td', '–'); continue; }
      const late = p.due ? Math.max(0, 1 - p.frames / p.due) : 0;
      const cell = add(row, 'td', `${(p.frames / p.sec).toFixed(0)} fps`, late > 0.05 ? 'late' : '');
      add(cell, 'small', `${(late * 100).toFixed(late < 0.095 ? 1 : 0)}% late · ${(p.gap * 1000).toFixed(0)} ms · js ${(p.js / p.frames).toFixed(1)}`);
    }
  }
  add(box, 'p', 'Late: pictures that missed their turn. Then the longest gap between two pictures, and the processor\'s work for one.');

  const again = add(box, 'p', 'Test again with: ');
  for (const way of WAYS) {
    if (way.gpu === 'webgpu' && !(shell.pick.hasWebGPU && shell.pick.hasXrGpu)) continue;
    if (way.name === shell.backend) { add(again, 'b', way.name); continue; }
    const url = new URL(location.href);
    url.searchParams.set('gpu', way.gpu);
    if (way.direct) url.searchParams.set('direct', way.direct); else url.searchParams.delete('direct');
    add(again, 'a', way.name).href = url.href;
  }
}

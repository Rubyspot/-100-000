// Test recorder for headset runs (Dec 23 2026, "wow" plan item 0). It notes
// how smoothly each part of the experience ran (frames per second, late
// frames, the worst frame), when each part started, which room and depth
// features the headset granted, which video copy played, and any errors.
// With ?test the start card shows the report after each session, with a
// button that copies it, to paste back into the project thread. The last
// report is also kept in the browser (localStorage 'quest-log').
const PART_ORDER = [];

export function createQuestLog({ show = false } = {}) {
  const t0 = performance.now();
  const log = {
    page: location.href.replace(/^https?:\/\//, ''),
    ua: navigator.userAgent,
    loadedAt: null, sessionAt: null,
    features: [], depth: '', marks: [], parts: {}, errors: [], notes: {},
  };
  let part = 'start-card', last = 0, hz = 0;
  const since = () => +((performance.now() - (log.sessionAt ?? t0)) / 1000).toFixed(1);

  const keep = (kind, args) => {
    if (log.errors.length > 40) return;
    log.errors.push(`${since()}s ${kind}: ${[...args].map((a) => (a && a.message) || String(a)).join(' ').slice(0, 300)}`);
  };
  addEventListener('error', (e) => keep('error', [e.message || e.error]));
  addEventListener('unhandledrejection', (e) => keep('rejection', [e.reason]));
  for (const k of ['warn', 'error']) {
    const orig = console[k].bind(console);
    console[k] = (...args) => { keep(k, args); orig(...args); };
  }

  function partStats(name) {
    if (!log.parts[name]) { log.parts[name] = { frames: 0, seconds: 0, late: 0, worstMs: 0 }; PART_ORDER.push(name); }
    return log.parts[name];
  }

  return {
    loaded() { log.loadedAt = +((performance.now() - t0) / 1000).toFixed(1); },
    session(session) {
      log.sessionAt = performance.now();
      log.features = [...(session.enabledFeatures || [])];
      log.depth = session.depthUsage ? `${session.depthUsage} ${session.depthDataFormat || ''}`.trim() : '';
      hz = session.frameRate || 0;
      last = 0;
    },
    // The part of the experience now running: its frames are counted under it.
    mark(name) {
      if (name === part) return;
      part = name;
      log.marks.push(`${since()}s ${name}`);
    },
    note(key, value) { log.notes[key] = value; },
    frame(nowMs, session) {
      if (session?.frameRate) hz = session.frameRate;
      if (last) {
        const dt = nowMs - last;
        if (dt > 0 && dt < 1000) {
          const s = partStats(part);
          s.frames++;
          s.seconds += dt / 1000;
          if (dt > 1.5 * (1000 / (hz || 72))) s.late++;
          s.worstMs = Math.max(s.worstMs, Math.round(dt));
        }
      }
      last = nowMs;
    },
    report() {
      const lines = [
        `$100,000 test report`, `page: ${log.page}`, `browser: ${log.ua}`,
        `loaded in ${log.loadedAt ?? '?'} s · display ${hz || '?'} Hz`,
        `features: ${log.features.join(', ') || 'none'}${log.depth ? ` · depth ${log.depth}` : ''}`,
        '', 'part: fps · late frames · worst frame',
      ];
      for (const name of PART_ORDER) {
        const s = log.parts[name];
        if (!s.frames) continue;
        lines.push(`${name}: ${(s.frames / s.seconds).toFixed(0)} fps · ${s.late} late of ${s.frames} · ${s.worstMs} ms`);
      }
      lines.push('', 'timeline:', ...log.marks);
      const notes = Object.entries(log.notes);
      if (notes.length) lines.push('', ...notes.map(([k, v]) => `${k}: ${v}`));
      if (log.errors.length) lines.push('', 'errors:', ...log.errors);
      return lines.join('\n');
    },
    // Session over: keep the report, and on ?test show it on the start card.
    end() {
      this.mark('ended');
      const text = this.report();
      try { localStorage.setItem('quest-log', text); } catch { /* private mode */ }
      if (!show) return;
      let box = document.getElementById('testReport');
      if (!box) {
        box = document.createElement('div');
        box.id = 'testReport';
        box.style.cssText = 'margin-top:14px;text-align:left';
        box.innerHTML = '<button type="button" style="padding:10px 18px;border-radius:999px;border:0;background:#ffd23f;font-weight:700">Copy test report</button>'
          + '<pre style="max-height:40vh;overflow:auto;white-space:pre-wrap;font-size:12px;background:rgba(0,0,0,.35);color:#fff6e0;padding:10px;border-radius:12px"></pre>';
        (document.querySelector('#ui .card') || document.getElementById('ui') || document.body).appendChild(box);
        box.querySelector('button').addEventListener('click', async (e) => {
          const pre = box.querySelector('pre');
          try { await navigator.clipboard.writeText(pre.textContent); e.target.textContent = 'Copied'; } catch {
            const r = document.createRange(); r.selectNodeContents(pre);
            getSelection().removeAllRanges(); getSelection().addRange(r);
            e.target.textContent = 'Selected: copy it';
          }
        });
      }
      box.querySelector('pre').textContent = text;
      box.querySelector('button').textContent = 'Copy test report';
    },
  };
}

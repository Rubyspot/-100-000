// Jane's words as pink 3D letters floating in the room, in place of a voice.
// letters.json holds every letter of Fredoka (the race's font) as a puffy
// mesh, made with tools/letters/glyphs.py; the letters of one phrase are put
// into a single mesh, so a whole subtitle is one draw call.
//
//   const letters = makeLetters();
//   letters.say(text) -> seconds the whole text stays up; it comes in phrases
//   letters.say(text, starts, ends)   // the same, each phrase as its first word is spoken
//   letters.update(t, janePosition, headPosition) every frame; letters.clear()
import * as THREE from 'three';

const CAP = 0.085;        // height of a capital, metres
const LINE = 1.42;        // line distance, in capitals
const WIDE = 14.8;        // longest line, in capitals (about 1.25 m)
const GAP = 0.05;         // extra room between letters, in capitals
const IN_FRONT = 1;       // metres from Jane towards the guest
const WAIST = 1.02;       // height of the middle of the text
const MAX_GLYPHS = 64;
// Jane's desk, a little larger than it is: the words keep out of it.
const DESK = { x0: -0.9, x1: 1.3, z0: -1.75, z1: -0.84 };

// Phrases of at most two lines, broken after a sentence or a comma if possible.
// Names that belong together never part (Ilia, Dec 30: "don't cut Crispy and J").
// Every phrase knows how many words came before it (.from).
const TOGETHER = [['Crispy J', 'Crispy\u00a0J'], ['you’re ready', 'you’re\u00a0ready']];
export function phrases(text, measure, wide = WIDE, starts = null) {
  for (const [a, b] of TOGETHER) text = text.replaceAll(a, b);
  const words = text.trim().split(/[ \n]+/), before = [0];
  for (const w of words) before.push(before.at(-1) + w.split('\u00a0').length);
  const width = (a, b) => measure(words.slice(a, b).join(' '));
  // How good it is to break in front of word i: after a comma best, never after a small word that leads to the next.
  const cost = (i) => (/[.!?…,]$/.test(words[i - 1]) ? -5 : /^(a|an|the|my|your|of|to|for|in|on|and|or|i|i’m|it’s|we’re|that’s|you|little|one|had|never|hundred|music|you’re|whenever|first|still|hop|floating|dear|thank|come|officially)$/i.test(words[i - 1]) ? 7 : 0)
    - (/^(and|but|for|to|on|in|that|what|whenever|just|or)$/i.test(words[i]) ? 3 : 0);
  const best = (a, b, worth) => { let at = a + 1, low = Infinity; for (let i = a + 1; i < b; i++) { const c = worth(i) + cost(i); if (c < low) { low = c; at = i; } } return at; };
  const uneven = (a, b) => (i) => Math.abs(width(a, i) - width(i, b)) * 0.8;
  // One line, or two that fit, or null when it needs more than one phrase.
  const card = (a, b) => {
    if (b - a < 2 && width(a, b) > wide) return null;
    if (width(a, b) <= wide * 0.93) return [words.slice(a, b).join(' ')];
    const i = best(a, b, (k) => uneven(a, b)(k) + (width(a, k) > wide || width(k, b) > wide ? 1e3 : 0));
    return width(a, i) <= wide && width(i, b) <= wide ? [words.slice(a, i).join(' '), words.slice(i, b).join(' ')] : null;
  };
  // Sentences; very short ones share a phrase, unless she pauses between them.
  const parts = []; let from = 0;
  words.forEach((w, i) => { if (/[.!?…]$/.test(w) || i === words.length - 1) { parts.push([from, i + 1]); from = i + 1; } });
  for (let i = 0; i + 1 < parts.length;) {
    const [a, m] = parts[i], b = parts[i + 1][1], pause = starts ? starts[before[m]] - starts[before[m - 1]] : 0;
    if (Math.min(width(a, m), width(m, b)) < 6.5 && pause < 1.1 && card(a, b)) parts.splice(i, 2, [a, b]); else i++;
  }
  const out = [];
  const put = (a, b) => {
    const lines = card(a, b) || (b - a < 2 ? [words[a]] : null); // (one long word stands alone)
    if (lines) { lines.from = before[a]; out.push(lines); return; }
    // As few phrases as possible: both sides should fit a card.
    const i = best(a, b, (k) => uneven(a, b)(k) * 0.35 + (card(a, k) ? 0 : 60) + (card(k, b) ? 0 : 60)); put(a, i); put(i, b);
  };
  for (const [a, b] of parts) put(a, b);
  return out;
}

export function makeLetters() {
  let font = null, pending = null, queue = [], endsAt = 0, shown = false, now = 0;
  const uniforms = { time: { value: 0 }, gone: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 letter; // its middle (x, y), its number, how far along the text
      uniform float time, gone;
      varying vec3 vN, vV; varying float vY, vZ;
      void main() {
        // One after another they pop up with a little bounce, then sway.
        float a = clamp((time - letter.z * 0.028) / 0.38, 0.0, 1.0), b = a - 1.0;
        float s = (1.0 + 2.7 * b * b * b + 1.7 * b * b) * (1.0 - gone);
        vec3 p = position;
        float turn = sin(time * 1.7 + letter.z * 0.45) * 0.09 + (1.0 - a) * 0.9;
        vec3 q = vec3(p.xy - letter.xy, p.z) * s;
        float c = cos(turn), d = sin(turn);
        q.xz = mat2(c, -d, d, c) * q.xz;
        vec3 n = normal; n.xz = mat2(c, -d, d, c) * n.xz;
        p = vec3(letter.xy, 0.0) + q;
        p.y += sin(time * 2.1 + letter.z * 0.5) * 0.045;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * n); vV = -mv.xyz; vY = position.y - letter.y; vZ = position.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vN, vV; varying float vY, vZ;
      void main() {
        // Soft, powdery pink with its own light, so it reads anywhere in the room.
        vec3 n = normalize(vN), v = normalize(vV), l = normalize(vec3(-0.35, 0.8, 0.6));
        float front = smoothstep(0.13, 0.19, vZ);
        vec3 face = mix(vec3(0.90, 0.24, 0.40), vec3(1.0, 0.44, 0.58), smoothstep(-0.5, 0.6, vY));
        vec3 side = vec3(0.42, 0.10, 0.19);
        vec3 col = mix(side, face, front) * (0.62 + 0.5 * max(dot(n, l), 0.0));
        col += vec3(1.0, 0.75, 0.86) * pow(max(dot(reflect(-l, n), v), 0.0), 18.0) * 0.28;
        col += vec3(1.0, 0.62, 0.74) * pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.16;
        gl_FragColor = vec4(min(col, 1.0), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  let half = 0; // half the text's width, metres
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.scale.setScalar(CAP);

  const glyph = (ch) => font.glyphs[ch] || font.glyphs[{ '’': "'", '‘': "'", '–': '-', '—': '-' }[ch]] || null;
  const blank = (ch) => ch === ' ' || ch === '\u00a0';
  const measure = (s) => { let w = 0; for (const ch of s) w += blank(ch) ? font.space : (glyph(ch)?.w || 0) + GAP; return w; };
  // A letter's normals, worked out once. Smooth: the bevel looks round.
  function normals(g) {
    if (!g.n) {
      const one = new THREE.BufferGeometry();
      one.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); one.setIndex(g.i); one.computeVertexNormals();
      g.n = one.attributes.normal.array;
    }
    return g.n;
  }
  function build(lines) {
    const put = []; // glyph, x, y: every letter is copied as it is, ready made
    let corners = 0, faces = 0;
    half = Math.max(...lines.map(measure)) / 2 * CAP;
    lines.forEach((line, row) => {
      let x = -measure(line) / 2;
      const y = ((lines.length - 1) / 2 - row) * LINE - 0.5;
      for (const ch of line) {
        const g = blank(ch) ? null : glyph(ch);
        if (g && put.length < MAX_GLYPHS) { put.push([g, x, y]); corners += g.p.length / 3; faces += g.i.length; }
        x += blank(ch) ? font.space : (g?.w || 0) + GAP;
      }
    });
    const pos = new Float32Array(corners * 3), normal = new Float32Array(corners * 3), letter = new Float32Array(corners * 4), index = new Uint16Array(faces);
    let at = 0, face = 0;
    put.forEach(([g, x, y], n) => {
      normal.set(normals(g), at * 3);
      for (let i = 0; i < g.i.length; i++) index[face++] = at + g.i[i];
      for (let i = 0; i < g.p.length; i += 3, at++) {
        pos[at * 3] = g.p[i] + x; pos[at * 3 + 1] = g.p[i + 1] + y; pos[at * 3 + 2] = g.p[i + 2];
        letter[at * 4] = x + g.w / 2; letter[at * 4 + 1] = y + 0.5; letter[at * 4 + 2] = n;
      }
    });
    mesh.geometry.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geo.setAttribute('letter', new THREE.BufferAttribute(letter, 4));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    mesh.geometry = geo;
  }

  const ready = fetch(new URL('./letters.json', import.meta.url)).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((j) => { font = j; Object.values(j.glyphs).forEach(normals); // now, not in the middle of a sentence
      if (pending) { const p = pending; pending = null; say(...p); } })
    .catch((err) => console.warn('Jane letters:', err));

  const hold = (lines) => 1.5 + lines.join(' ').length * 0.062;
  function say(text, starts = null, ends = 0) {
    if (!font) { pending = [text, starts, ends]; return ends || 1.5 + text.length * 0.075; }
    endsAt = 0;
    if (starts) { // a phrase shows a touch before its first word; the last one stays until her next line, or a moment longer
      const cards = phrases(text, measure, WIDE, starts), at = cards.map((lines) => Math.max(0, (starts[lines.from] ?? 0) - 0.12));
      queue = cards.map((lines, i) => ({ lines, at: at[i], sec: (i + 1 < cards.length ? at[i + 1] : Math.max(ends, at[i] + hold(lines)) + 1.2) - at[i] }));
      saidAt = -1;
      return ends;
    }
    queue = phrases(text, measure).map((lines) => ({ lines, sec: hold(lines) }));
    return queue.reduce((s, q) => s + q.sec, 0);
  }
  function clear() { queue = []; pending = null; endsAt = Math.min(endsAt, now + 0.2); }

  const to = new THREE.Vector3(), want = new THREE.Vector3();
  let startedAt = 0, saidAt = -1;
  // over: something small in front of the words (the toy jetski): they rise just enough to be read above it.
  // beside: the play button on the left: they step to the right of it.
  function update(t, jane, head, over = null, beside = null) {
    now = t;
    if (t >= endsAt) {
      if (saidAt < 0) saidAt = t;
      const q = queue[0]?.at > t - saidAt + 1e-3 ? null : queue.shift();
      if (q) { build(q.lines); startedAt = t; endsAt = t + q.sec; } else endsAt = 0;
      shown = !!q;
    }
    const was = mesh.visible;
    mesh.visible = shown;
    if (!shown) return;
    uniforms.time.value = t - startedAt;
    uniforms.gone.value = Math.max(0, 1 - (endsAt - t) / 0.18);
    // Between her and the guest, never closer to the guest than an arm's length.
    to.set(head.x - jane.x, 0, head.z - jane.z);
    const far = to.length();
    if (far > 0.01) to.divideScalar(far); else to.set(0, 0, 1);
    want.copy(jane).addScaledVector(to, Math.max(0.3, Math.min(IN_FRONT, far - 0.75)));
    want.y = WAIST;
    if (over) {
      const near = Math.hypot(over.x - head.x, over.z - head.z), away = Math.hypot(want.x - head.x, want.z - head.z);
      if (near > 0.2 && near < away) want.y = Math.min(1.3, Math.max(want.y, head.y + (over.y + 0.1 - head.y) * away / near + 0.13));
    }
    const yaw = Math.atan2(head.x - want.x, head.z - want.z);
    if (beside) {
      const near = Math.hypot(beside.x - head.x, beside.z - head.z), k = near > 0.2 ? Math.hypot(want.x - head.x, want.z - head.z) / near : 0;
      if (k > 1 && head.y + (beside.y + 0.12 - head.y) * k > want.y - 0.14) { // only when it would hide some of them
        const c = Math.cos(yaw), s = Math.sin(yaw), at = (head.x + (beside.x - head.x) * k - want.x) * c - (head.z + (beside.z - head.z) * k - want.z) * s;
        const step = at < 0 ? Math.min(0.5, Math.max(0, at + 0.115 * k + half)) : 0;
        want.x += c * step; want.z -= s * step;
      }
    }
    let inside = 0;
    for (let k = -1; k <= 1; k += 0.25) {
      const x = want.x + Math.cos(yaw) * half * k, z = want.z - Math.sin(yaw) * half * k;
      if (x > DESK.x0 && x < DESK.x1 && z > DESK.z0 && z < DESK.z1) inside = Math.max(inside, DESK.z1 - z);
    }
    if (inside > 0) { if (to.z > 0.5 && inside < 0.4) want.z += inside; else want.y = WAIST + 0.24; } // step out of it, or float over it
    if (was) mesh.position.lerp(want, 0.08); else mesh.position.copy(want);
    // Turned to the guest and tipped back a little, like a sign to be read from above.
    mesh.rotation.set(-0.16, Math.atan2(head.x - mesh.position.x, head.z - mesh.position.z), 0, 'YXZ');
  }
  return { mesh, ready, say, clear, update, get text() { return shown ? mesh.geometry : null; } };
}

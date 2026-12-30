// Jane's words as pink 3D letters floating in the room, in place of a voice.
// letters.json holds every letter of Fredoka (the race's font) as a puffy
// mesh, made with tools/letters/glyphs.py; the letters of one phrase are put
// into a single mesh, so a whole subtitle is one draw call.
//
//   const letters = makeLetters();
//   letters.say(text) -> seconds the whole text stays up; it comes in phrases
//   letters.update(t, janePosition, headPosition) every frame; letters.clear()
import * as THREE from 'three';

const CAP = 0.085;        // height of a capital, metres
const LINE = 1.42;        // line distance, in capitals
const WIDE = 13.2;        // longest line, in capitals (about 1.1 m)
const GAP = 0.05;         // extra room between letters, in capitals
const IN_FRONT = 1;       // metres from Jane towards the guest
const WAIST = 1.02;       // height of the middle of the text
const MAX_GLYPHS = 64;
// Jane's desk, a little larger than it is: the words keep out of it.
const DESK = { x0: -0.9, x1: 1.3, z0: -1.75, z1: -0.84 };

// Phrases of at most two lines, broken after a sentence or a comma if possible.
export function phrases(text, measure, wide = WIDE) {
  const out = [];
  let lines = [''];
  const flush = () => { if (lines[0]) out.push(lines); lines = ['']; };
  const words = text.trim().split(/\s+/);
  words.forEach((word, i) => {
    const line = lines[lines.length - 1], next = line ? `${line} ${word}` : word;
    if (line && measure(next) > wide) {
      if (lines.length === 2) { flush(); lines[0] = word; } else lines.push(word);
    } else lines[lines.length - 1] = next;
    const rest = words.slice(i + 1).join(' ');
    if (/[.!?…]$/.test(word) && measure(lines.join(' ')) > 6 && measure(rest) > 6) flush();
  });
  flush();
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
  const measure = (s) => { let w = 0; for (const ch of s) w += ch === ' ' ? font.space : (glyph(ch)?.w || 0) + GAP; return w; };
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
        const g = ch === ' ' ? null : glyph(ch);
        if (g && put.length < MAX_GLYPHS) { put.push([g, x, y]); corners += g.p.length / 3; faces += g.i.length; }
        x += ch === ' ' ? font.space : (g?.w || 0) + GAP;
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
      if (pending) { const p = pending; pending = null; say(p); } })
    .catch((err) => console.warn('Jane letters:', err));

  const hold = (lines) => 1.5 + lines.join(' ').length * 0.062;
  function say(text) {
    if (!font) { pending = text; return 1.5 + text.length * 0.075; }
    queue = phrases(text, measure).map((lines) => ({ lines, sec: hold(lines) }));
    endsAt = 0;
    return queue.reduce((s, q) => s + q.sec, 0);
  }
  function clear() { queue = []; pending = null; endsAt = Math.min(endsAt, now + 0.2); }

  const to = new THREE.Vector3(), want = new THREE.Vector3();
  let startedAt = 0;
  function update(t, jane, head) {
    now = t;
    if (t >= endsAt) {
      const q = queue.shift();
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
    const yaw = Math.atan2(head.x - want.x, head.z - want.z);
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

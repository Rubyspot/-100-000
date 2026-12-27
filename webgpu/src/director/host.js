// Jane's part between the opening and the games, until the rigged Jane
// (src/jane/) takes over: her lines as a caption over her head, read by the
// browser's own voice (the old scripted Jane), and the golden buttons she
// offers: the video first, then the jetski race and the surf game, and after
// a game all three.
//
//   const host = createHost({ ctx, room, onChoose: (id) => {}, onQuit: () => {} });
//   host.welcome(eyes);         // the player is in; eyes: their head (world)
//   host.offerVideo();          // her last pose: the video button comes up
//   host.afterVideo();          // back from the video: the two games
//   host.back(game, result);    // back from a game: all three
//   host.wait(game);            // a picked game is still loading
//   host.update(f);             // each frame while the room is on show
//   host.hide();                // before the video or a game
//   host.talking                // to duck the music
import * as THREE from 'three/webgpu';
import { createPlayButton } from '../../../play-button.js';
import { createQuitButton } from '../../../quit-button.js';

const LINES = {
  welcome: [
    "Greetings, magical being! You made it! Welcome to my world. I'm Jane, but you can call me Crispy J.",
    'Take one big breath with me. In… and out. Oh yeah, now we are getting crispy.',
    "I made a little music video for you. It's called a hundred thousand dollars. Touch the golden button whenever you're ready, and enjoy the flow.",
  ],
  after: [
    'Woo! Welcome back! Did you feel those good vibes? Abundance comes with ease, my friend.',
    "Now let's go outside. The ocean is calling.",
    'Race me on a jetski around the island, or paddle out and catch a wave. Touch the one you like!',
  ],
};
const WAIT = {
  jetski: "One second, I'm getting the jetskis ready!",
  surf: "One second, I'm waxing your board!",
};
const dollars = (n) => `$${Math.round(n || 0).toLocaleString('en-US')}`;
function backLines(game, r) {
  if (game === 'surf') {
    const t = r?.last?.time ?? 0;
    const first = r?.last?.isBest && t > 0
      ? `${t.toFixed(1)} seconds on the wave, your best ride yet! So crispy!`
      : t > 0 ? `You rode that wave for ${t.toFixed(1)} seconds. The ocean likes you!` : 'Back already? The waves are not going anywhere.';
    return [first, 'Surf again, race the jetski, or watch the video one more time. Your call!'];
  }
  if (!r?.finished) return ['Back already? No worries, the ocean is not going anywhere.', 'Touch the jetski or the surfboard button whenever you want another round.'];
  const first = r.money >= 100000
    ? `A hundred thousand dollars! ${dollars(r.money)}, and it happened with ease. You are officially crispy!`
    : r.won ? `Woo! You beat me on my own island, and you caught ${dollars(r.money)} on the way. So crispy!`
      : `That was so fun! You caught ${dollars(r.money)} out there. The seagulls like you.`;
  return [first, 'One more ride, a wave, or the video again. Touch the one you like!'];
}

const CHOICES = {
  video: ['Play the video', 'Touch the button'],
  jetski: ['Jetski race', 'Touch to ride'],
  surf: ['Surf a wave', 'Touch to paddle out'],
};
const TOUCH = 0.13;     // m from a fingertip to the button's middle
const POINT = 0.12;     // m from a ray to it
const PRESS_SEC = 0.45;

// The caption: Jane's words on a dark rounded plate over her head.
function makeCaption() {
  const W = 1024, H = 300;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.82 * H / W),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  mesh.renderOrder = 3;
  mesh.visible = false;
  const wrap = (g, text, width) => {
    const lines = [];
    let line = '';
    for (const w of text.split(/\s+/)) {
      const next = line ? `${line} ${w}` : w;
      if (g.measureText(next).width > width && line) { lines.push(line); line = w; } else line = next;
    }
    if (line) lines.push(line);
    return lines.slice(-4);
  };
  mesh.userData.set = (text) => {
    const g = cv.getContext('2d');
    g.clearRect(0, 0, W, H);
    mesh.visible = !!text;
    if (!text) return;
    g.font = '500 40px system-ui, sans-serif';
    const lines = wrap(g, text, W - 96);
    const h = 40 + lines.length * 52 + 24;
    g.fillStyle = 'rgba(13,20,18,0.72)';
    g.beginPath(); g.roundRect(8, H - h, W - 16, h - 8, 30); g.fill();
    g.fillStyle = '#eef3ea'; g.textAlign = 'center';
    lines.forEach((l, i) => g.fillText(l, W / 2, H - h + 52 + i * 52));
    tex.needsUpdate = true;
  };
  return mesh;
}

export function createHost({ ctx, room, onChoose, onQuit }) {
  const { renderer, scene, camera } = ctx;
  const group = new THREE.Group();
  group.name = 'host';
  scene.add(group);

  const caption = makeCaption();
  group.add(caption);

  const buttons = Object.fromEntries(Object.entries(CHOICES).map(([id, [title, hint]]) => {
    const b = createPlayButton();
    b.setText(title, hint);
    b.root.visible = false;
    group.add(b.root);
    return [id, { id, b, title, hint, shownAt: -1, pressedAt: -1, hover: 0, armed: false, pos: new THREE.Vector3() }];
  }));

  const quit = createQuitButton();
  quit.root.visible = false;
  group.add(quit.root);

  const st = { phase: 'idle', talking: false, run: 0, now: 0, eyes: new THREE.Vector3(0, 1.6, 0), offered: false, lastPose: false };
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _ray = new THREE.Ray();

  // ---------- her lines ----------
  let timer = 0;
  function speak(lines, onLast) {
    const run = ++st.run;
    let i = 0;
    const next = () => {
      if (run !== st.run) return;
      if (i >= lines.length) { st.talking = false; caption.userData.set(''); return; }
      if (i === lines.length - 1) onLast?.();
      const line = lines[i++];
      caption.userData.set(line);
      st.talking = true;
      const readBy = performance.now() + 1200 + line.length * 45;
      let finished = false;
      const done = () => {
        if (finished || run !== st.run) return;
        finished = true;
        st.talking = false;
        setTimeout(next, Math.max(0, readBy - performance.now()) + 450);
      };
      clearTimeout(timer);
      timer = setTimeout(done, 2500 + line.length * 80);
      if (!('speechSynthesis' in window)) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(line);
      const voices = speechSynthesis.getVoices();
      u.voice = voices.find((v) => /female|samantha|zira|jenny|aria|google us english/i.test(v.name) && /^en/.test(v.lang))
        || voices.find((v) => /^en/.test(v.lang)) || null;
      u.rate = 1.04; u.pitch = 1.12;
      u.onend = done; u.onerror = done;
      speechSynthesis.speak(u);
    };
    next();
  }
  function hush() {
    st.run++;
    clearTimeout(timer);
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    st.talking = false;
    caption.userData.set('');
  }

  // ---------- the buttons ----------
  // On an arc in front of where the flight left the player, below the eyes,
  // left of Jane (who stands to the right: about 30 degrees and 0.9 m since
  // Dec 27, when she moved to be seen whole through the 1 m portal).
  const flat = () => !renderer.xr.isPresenting;
  function show(ids) {
    const { position, forward } = room.arrival;
    // On a flat page: under her, where the view has turned to.
    if (flat()) camera.getWorldDirection(forward).setY(0).normalize();
    const dist = flat() ? 1 : 0.62, drop = flat() ? 0.5 : 0.2;
    // 28 cm between their middles: their name plates are 25 cm wide.
    const step = 2 * Math.asin(0.14 / dist);
    const half = (ids.length - 1) / 2;
    let shift = THREE.MathUtils.degToRad(ids.length > 1 && !flat() ? 6 : 0);
    if (!flat()) {
      // The arc's right end stops 3 degrees short of her left side (she is
      // about 50 cm wide), wherever she stands (?spot).
      const jane = room.janePosition();
      _w.set(jane.x - position.x, 0, jane.z - position.z);
      const d = Math.max(_w.length(), 0.4);
      const toJane = Math.atan2(_w.x * -forward.z + _w.z * forward.x, _w.x * forward.x + _w.z * forward.z); // > 0: to the right
      const clear = half * step + Math.atan(0.125 / dist) + THREE.MathUtils.degToRad(3) + Math.atan(0.25 / d) - toJane;
      if (toJane > 0) shift = Math.max(shift, clear);
    }
    for (const b of Object.values(buttons)) b.b.root.visible = false;
    ids.forEach((id, i) => {
      const b = buttons[id];
      const a = (i - half) * step - shift;
      _v.copy(forward).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -a);
      b.b.root.position.set(position.x + _v.x * dist, st.eyes.y - drop, position.z + _v.z * dist);
      b.b.root.visible = true;
      b.b.face(_w.set(position.x, st.eyes.y, position.z));
      b.b.setText(id === 'video' && st.phase !== 'welcome' ? 'Watch again' : b.title, b.hint);
      b.shownAt = st.now; b.pressedAt = -1; b.hover = 0; b.armed = false;
      b.b.root.getWorldPosition(b.pos);
    });
  }
  function hideButtons() { for (const b of Object.values(buttons)) b.b.root.visible = false; }
  function press(b) {
    if (b.pressedAt >= 0 || st.now - b.shownAt < 0.7) return;
    b.pressedAt = st.now;
    for (const o of Object.values(buttons)) if (o !== b) o.b.root.visible = false;
  }

  // Flat page: a click on a button.
  const rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
  renderer.domElement.addEventListener('click', (e) => {
    if (!flat()) return;
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    rc.setFromCamera(ndc, camera);
    for (const b of Object.values(buttons)) if (b.b.root.visible && rc.intersectObjects(b.b.hits, false).length) press(b);
  });

  function placeQuit() {
    if (flat()) { quit.root.visible = false; return; }
    const { forward } = room.arrival;
    quit.place(st.eyes, forward, { angle: 95 });
    quit.show?.();
    quit.root.visible = true;
  }

  return {
    group,
    get talking() { return st.talking; },
    get phase() { return st.phase; },
    welcome(eyes) {
      if (eyes) st.eyes.copy(eyes);
      st.phase = 'welcome'; st.offered = false;
      group.visible = true;
      placeQuit();
      speak(LINES.welcome, () => this.offerVideo());
    },
    offerVideo() {
      if (st.phase !== 'welcome' || st.offered) return;
      st.offered = true;
      show(['video']);
    },
    afterVideo() {
      st.phase = 'after';
      group.visible = true;
      placeQuit();
      hideButtons();
      speak(LINES.after, () => show(['jetski', 'surf']));
    },
    back(game, result) {
      st.phase = 'back';
      group.visible = true;
      placeQuit();
      hideButtons();
      speak(backLines(game, result), () => show(['video', 'jetski', 'surf']));
    },
    wait(game) {
      st.phase = 'wait';
      group.visible = true;
      hideButtons();
      speak([WAIT[game] ?? 'One second!']);
    },
    hide() {
      hush();
      hideButtons();
      quit.root.visible = false;
      group.visible = false;
      st.phase = 'away';
    },
    reset() { this.hide(); st.phase = 'idle'; },
    update(f) {
      st.now = f.time;
      if (!group.visible) return;
      const head = _w.setFromMatrixPosition(f.head.matrixWorld);
      if (caption.visible) {
        caption.position.copy(room.janePosition()).setY(2.02);
        caption.lookAt(head);
      }
      const tips = f.input.tips;
      for (const b of Object.values(buttons)) {
        if (!b.b.root.visible) continue;
        const appear = Math.min(1, (f.time - b.shownAt) / 0.9);
        const pressing = b.pressedAt >= 0 ? Math.min(1, (f.time - b.pressedAt) / PRESS_SEC) : 0;
        let near = Infinity;
        for (const p of tips) near = Math.min(near, p.distanceTo(b.pos));
        let aimed = false;
        for (const s of f.input.rays) if (s.ray.distanceSqToPoint(b.pos) < POINT * POINT) aimed = true;
        b.hover = THREE.MathUtils.damp(b.hover, near < 0.3 || aimed ? 1 : 0, 10, f.dt);
        b.b.update(f.time, { appear, press: pressing, hover: b.hover });
        if (b.pressedAt < 0) {
          if (near > TOUCH * 1.6) b.armed = true;
          if (appear > 0.9 && near < TOUCH && b.armed) press(b);
          for (const e of f.input.selects) {
            if (e.type === 'select' && e.ray && appear > 0.9 && _ray.copy(e.ray).distanceSqToPoint(b.pos) < POINT * POINT) press(b);
          }
        } else if (pressing >= 1) {
          b.pressedAt = -1;
          b.b.root.visible = false;
          hush();
          onChoose?.(b.id);
        }
      }
      if (quit.root.visible) {
        const pointers = [...tips];
        let pressed = false;
        for (const s of f.input.sources) {
          if (s.hasGrip && !s.hand) pointers.push(_v.setFromMatrixPosition(s.grip).clone());
          if (s.selecting && s.hasRay && quit.hitRay(s.ray).hit) pressed = true;
        }
        if (quit.update(pointers, pressed, f.dt, f.time)) onQuit?.();
      }
    },
    dispose() { hush(); scene.remove(group); },
  };
}

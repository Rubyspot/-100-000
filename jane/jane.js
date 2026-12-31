// Jane, the host. Listens for the opening scene's events and runs the
// conversation around them:
//   scene:arrived     -> she appears, welcomes the player, offers the video
//   scene:video-start -> she steps out (the conversation is closed)
//   scene:video-end   -> she's back, chats, offers the jetski ride: a toy
//                        jetski stands at once where the play button first
//                        stood (api.buttonSpot), touching it starts the race
//                        (api.startJetski, in this same session)
//   scene:jetski-end  -> back in the room, the toy jetski is there at once,
//                        with the video's play button beside it, the two
//                        side by side at that spot, so the guest can ride
//                        again or watch again; she reacts to the result
//   scene:session-end -> the headset session is over (Quit, or the Meta
//                        button): she stops talking and goes
//
// Live mode talks through an ElevenLabs agent (speech-to-text, LLM and her
// voice, all streamed, so she starts answering the moment you stop talking).
// Without an agent id she runs the scripted lines in persona.js with the
// browser's own speech voice, so the flow can be tested with no keys.
import * as THREE from 'three';
import { createAvatar } from './avatar.js';
import { AGENT_ID, MODE, STAND_DISTANCE, STAND_OFFSET } from './config.js';
import { systemPrompt, FIRST_MESSAGES, SCRIPTED, backLines, WAITING, TOUCHED, VIDEO_START, CATCH } from './persona.js';
import { makeCaption, makeJetskiButton } from './ui.js';
import { createVoice } from './voice.js';
import { makeLetters } from './letters.js';

const JETSKI_URL = './jetski/';

export function createJane(api) {
  const { scene, renderer, camera } = api;
  const avatar = createAvatar();
  const root = new THREE.Group();
  root.add(avatar.object);
  // With her Gaussian splat in the scene (api.janeSpot), the stand-in figure
  // stays hidden and only the caption shows, above the splat's head.
  if (api.janeSpot) avatar.object.visible = false;
  root.visible = false;
  scene.add(root);

  // Her recorded voice, and her body in the house (house/house.js): it talks
  // with her hands and face for as long as a line plays.
  const voice = createVoice(api.listener);
  const body = api.janeBody || null;
  const mouth = new THREE.Vector3();
  // Ilia, Dec 29: subtitles in place of the voice for now. ?voice=1 plays the
  // voice files too.
  const VOICE = new URLSearchParams(location.search).get('voice') === '1';
  const letters = body ? makeLetters() : null; // pink 3D words in front of her
  if (letters) api.scene.add(letters.mesh);

  const caption = makeCaption();
  // (In the house she stands further away: bigger, and clear of her head.)
  caption.position.set(0, body ? 2.32 : 2.02, 0);
  if (body) caption.scale.setScalar(1.7);
  root.add(caption);

  // The floating jetski she offers after the video.
  const jetskiBtn = makeJetskiButton('Touch to ride');
  scene.add(jetskiBtn);
  jetskiBtn.userData.onPress = () => goJetski('button');
  // Where it stands (Ilia, Nov 18: the buttons must not move about; the jetski
  // appears where the play button first stood, and after a race the two stand
  // still side by side): the opening's button spot, at its middle after the
  // video, to the right of it after a race with the play button on the left.
  // It is put there once and turned to the player once.
  let jetskiAt = 0; // metres right of the spot's middle
  // Without that spot: within reach, straight in front of where the player is
  // looking and below eye level (they may have sat down or moved). Straight
  // ahead, so they touch it facing forward: the race seats them the way they
  // face then.
  function showJetski() {
    if (st.leaving || jetskiBtn.visible || (st.phase !== 'after' && st.phase !== 'back')) return;
    if (api.buttonSpot) {
      // Side by side after a race, and after the video when the play button
      // comes back by itself (no Jane to offer it).
      const pair = st.phase === 'back' || api.autoPlayBall;
      jetskiAt = pair ? api.buttonSpot().gap : 0;
      const spot = api.buttonSpot(jetskiAt);
      jetskiBtn.position.copy(spot.position);
      jetskiBtn.userData.face(spot.eyes);
      jetskiBtn.userData.show();
      if (pair) showVideoBall();
      return;
    }
    jetskiBtn.userData.face(null);
    const head = headWorld();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cameraObj().getWorldQuaternion(new THREE.Quaternion())).setY(0);
    // Looking straight up or down: toward Jane instead.
    if (dir.lengthSq() < 0.05) dir.set(root.position.x - head.x, 0, root.position.z - head.z);
    if (dir.lengthSq() < 0.0001) dir.set(0, 0, -1);
    dir.normalize();
    // (On a flat screen it sits further out and higher, to be in the picture.)
    const flat = !renderer.xr.isPresenting;
    jetskiBtn.position.copy(head).addScaledVector(dir, flat ? 0.8 : 0.52);
    jetskiBtn.position.y = Math.max(0.55, head.y - (flat ? 0.14 : 0.3));
    jetskiBtn.userData.show();
    // Back from a ride: the video can be played again from right beside it.
    if (st.phase === 'back') showVideoBall();
  }
  // The play button: beside the toy jetski when that is up (on its left, Jane
  // stands to the right), otherwise at its own spot ahead of the guest. With
  // the opening's button spot the jetski stays where it is and the ball takes
  // the place one gap to the left of the spot's middle (after a race), or two
  // gaps left of the jetski when it stands in the middle (asked for after the
  // video): side by side either way, nothing moves.
  function showVideoBall() {
    if (!api.showPlayBall) return;
    if (!jetskiBtn.visible) { api.showPlayBall(true); return; }
    if (api.buttonSpot) {
      const { gap } = api.buttonSpot();
      api.showPlayBall(true, api.buttonSpot(jetskiAt - 2 * gap).position);
      return;
    }
    const head = headWorld();
    const dir = jetskiBtn.position.clone().sub(head).setY(0).normalize();
    const left = new THREE.Vector3(dir.z, 0, -dir.x);
    api.showPlayBall(true, jetskiBtn.position.clone().addScaledVector(left, renderer.xr.isPresenting ? 0.36 : 0.42));
  }

  const st = {
    phase: 'idle', // idle | welcome | video | after | jetski | back
    shownAt: -1, t: 0, quietAt: Infinity, history: [], talking: false, offeredVideo: false,
    conv: null, connecting: false, leaving: false, result: null,
  };

  // ---------- placement ----------

  function place() {
    const pose = api.arrivalPose ? api.arrivalPose() : null;
    const head = headWorld();
    const pos = pose ? pose.position.clone() : new THREE.Vector3(head.x, 0, head.z);
    const fwd = pose ? pose.forward.clone() : new THREE.Vector3(0, 0, -1).applyQuaternion(cameraObj().quaternion);
    fwd.y = 0; fwd.normalize();
    const left = new THREE.Vector3(fwd.z, 0, -fwd.x);
    if (api.janeSpot) root.position.copy(api.janeSpot());
    else root.position.copy(pos).addScaledVector(fwd, STAND_DISTANCE).addScaledVector(left, STAND_OFFSET);
    root.position.y = 0;
    root.lookAt(head.x, 0, head.z);
  }
  const cameraObj = () => (renderer.xr.isPresenting ? renderer.xr.getCamera() : camera);
  function headWorld() {
    const c = cameraObj();
    // The headset's matrix on the rig: the guest walks and teleports in the house.
    if (renderer.xr.isPresenting && api.rig) { api.rig.updateMatrixWorld(true); return new THREE.Vector3().setFromMatrixPosition(c.matrix).applyMatrix4(api.rig.matrixWorld); }
    c.updateMatrixWorld(true);
    return new THREE.Vector3().setFromMatrixPosition(c.matrixWorld);
  }

  // ---------- conversation ----------

  let sayFor = 0; // how long the 3D words of her last line stay up, seconds
  // act: { pre, dur, words } of a line with a performance of its own (house.js):
  // its words come up as she says them.
  function say(text, who = 'jane', act = null) {
    if (!text) return;
    st.history.push(`${who === 'jane' ? 'Jane' : 'Guest'}: ${text}`);
    if (st.history.length > 24) st.history.shift();
    if (letters && who === 'jane') sayFor = letters.say(text, act && act.words.map((s) => s + act.pre), act && act.pre + act.dur);
    else caption.userData.set(who === 'jane' ? text : null, who === 'user' ? text : undefined);
  }

  const tools = {
    play_video: () => {
      setTimeout(() => api.playVideo && api.playVideo(), 2500); // let her finish the sentence
      return 'The video is starting now. Stop talking; you will continue after it ends.';
    },
    show_video_button: () => { showVideoBall(); return 'The play button is floating in front of the guest.'; },
    start_jetski: () => { setTimeout(() => goJetski('agent'), 3500); return 'Loading the jetski race now. Say a quick see-you-on-the-water.'; },
    show_jetski_button: () => { showJetski(); return 'The little toy jetski is floating in front of the guest. Touching it starts the race.'; },
    gesture: ({ name } = {}) => { avatar.gesture(name, st.t); return 'ok'; },
    set_mood: ({ mood } = {}) => { avatar.setMood(mood); return 'ok'; },
  };

  async function startLive(phase) {
    if (st.conv || st.connecting) return;
    st.connecting = true;
    caption.userData.status('Connecting to Jane…');
    try {
      const { Conversation } = await import('../vendor/elevenlabs-client.js');
      st.conv = await Conversation.startSession({
        agentId: AGENT_ID,
        connectionType: 'webrtc',
        overrides: {
          agent: {
            prompt: { prompt: systemPrompt(phase, st.history, st.result) },
            firstMessage: typeof FIRST_MESSAGES[phase] === 'function' ? FIRST_MESSAGES[phase](st.result) : FIRST_MESSAGES[phase],
          },
        },
        clientTools: tools,
        onMessage: ({ source, message }) => say(message, source === 'user' ? 'user' : 'jane'),
        onModeChange: ({ mode }) => {
          st.talking = mode === 'speaking';
          avatar.setListening(mode === 'listening');
          caption.userData.status(mode === 'speaking' ? '' : 'Listening… just talk');
          // Once the welcome is said, the play button shows up as well.
          if (mode === 'listening' && phase === 'welcome' && !st.offeredVideo) {
            st.offeredVideo = true;
            api.showPlayBall && api.showPlayBall(true);
          }
          if (mode === 'listening' && (phase === 'after' || phase === 'back')) showJetski();
        },
        onError: (message) => console.warn('Jane:', message),
        onDisconnect: () => { st.conv = null; st.talking = false; avatar.setListening(false); },
      });
    } catch (err) {
      console.warn('Jane live mode failed, falling back to scripted:', err);
      caption.userData.status('');
      st.conv = null;
      startScripted(phase);
    } finally {
      st.connecting = false;
    }
  }

  async function stopLive() {
    const c = st.conv;
    st.conv = null;
    if (c) await c.endSession().catch(() => {});
  }

  // Scripted fallback: the same beats, spoken with the browser voice.
  let scriptTimer = 0;
  const GAP = 0.18; // breath between two of her lines, seconds
  // What she glances at when a line points to it: the button she speaks about.
  const pointedAt = () => (jetskiBtn.visible ? jetskiBtn.position : api.playAt?.() || null);
  function speak(line, then) {
    // Lips, face, hands and body made for this very line, on the voice's clock when it plays.
    body?.look?.(pointedAt());
    const act = body?.say?.(line, VOICE && voice.has(line) ? () => voice.time : null) || null;
    say(line, 'jane', act);
    st.talking = true;
    st.quietAt = Infinity;
    // Where the browser has no voice the speech ends at once: the caption
    // still stays up long enough to read before the next line.
    const readBy = act ? 0 : performance.now() + 1200 + line.length * 45;
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      st.talking = false;
      st.quietAt = st.t;
      const wait = readBy - performance.now();
      if (!then) return;
      if (wait > 0) setTimeout(then, wait); else then();
    };
    if (!VOICE && letters) { // silent: she "talks" for as long as her words are up
      clearTimeout(scriptTimer);
      scriptTimer = setTimeout(done, (act ? act.pre + act.dur : sayFor) * 1000);
      return;
    }
    if (voice.has(line)) {
      if ('speechSynthesis' in window) speechSynthesis.cancel();
      voice.play(line, { at: mouth.copy(root.position).setY(1.6), onEnd: done, after: act ? act.pre : 0 });
      clearTimeout(scriptTimer);
      scriptTimer = setTimeout(() => { if (st.talking) done(); }, 6000 + line.length * 110);
      return;
    }
    voice.stop();
    if (!('speechSynthesis' in window)) { setTimeout(done, 1000 + line.length * 55); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(line.replace(/\*[^*]*\*/g, ''));
    const voices = speechSynthesis.getVoices();
    u.voice = voices.find((v) => /female|samantha|zira|jenny|aria|google us english/i.test(v.name) && /^en/.test(v.lang))
      || voices.find((v) => /^en/.test(v.lang)) || null;
    u.rate = 1.04; u.pitch = 1.12;
    u.onend = done; u.onerror = done;
    speechSynthesis.speak(u);
    // Some browsers (and Quest when the page isn't focused) never fire onend.
    clearTimeout(scriptTimer);
    scriptTimer = setTimeout(() => { if (st.talking) done(); }, 2500 + line.length * 80);
  }
  let scriptRun = 0;
  function startScripted(phase) {
    const lines = phase === 'back' ? backLines(st.result) : SCRIPTED[phase] || [];
    const run = ++scriptRun;
    let i = 0;
    const next = () => {
      if (run !== scriptRun) return; // a newer script has taken over
      if (st.phase !== phase || i >= lines.length) {
        if (phase === 'welcome' && st.phase === 'welcome') api.showPlayBall && api.showPlayBall(true);
        if (st.phase === phase) showJetski();
        return;
      }
      // The jetski is up from the start of the phase; this only catches a
      // phase that began without it.
      if (i === lines.length - 1) showJetski();
      const { text, gesture, mood } = lines[i++];
      if (gesture) avatar.gesture(gesture, st.t);
      if (mood) avatar.setMood(mood);
      speak(text, () => setTimeout(next, GAP * 1000));
      if (gesture) body?.gesture(gesture); // (only for a line without its own performance)
    };
    next();
  }

  // Stops whatever she is saying.
  function hush() {
    scriptRun++;
    clearTimeout(scriptTimer);
    voice.stop();
    body?.quiet?.();
    letters?.clear();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    st.talking = false;
  }
  // Something short outside the script: she never talks over herself.
  function remark({ text, gesture }) {
    if (st.talking || st.conv || MODE !== 'scripted') return false;
    if (gesture) avatar.gesture(gesture, st.t);
    speak(text);
    if (gesture) body?.gesture(gesture);
    return true;
  }
  const next = { waiting: 0, touched: 0 };

  function begin(phase, result = null) {
    if (phase !== 'welcome') hush();
    st.phase = phase;
    st.result = result;
    st.quietAt = Infinity;
    st.leaving = false;
    if (MODE === 'off') {
      // No host: the jetski still shows up after the video and after a ride.
      if (phase === 'after' || phase === 'back') { place(); showJetski(); }
      return;
    }
    place();
    // Back from the video or from a ride, the toy jetski is there at once,
    // before she says a word (Ilia, Nov 18: "make jetski appear immediately
    // right after come back from video"); after a ride the play button stands
    // beside it.
    if (phase === 'after' || phase === 'back') showJetski();
    root.visible = true;
    st.shownAt = st.t;
    avatar.gesture('wave', st.t);
    if (MODE === 'live' && AGENT_ID) startLive(phase);
    else startScripted(phase);
  }

  // Off to the race. It runs inside this page and this session
  // (api.startJetski); if the race could not be loaded, its own page opens.
  function goJetski(why) {
    if (st.leaving) return;
    st.leaving = true;
    console.info('Jane: off to the jetski via', why);
    stopLive();
    clearTimeout(scriptTimer);
    hush();
    jetskiBtn.userData.hide();
    if (api.startJetski && api.startJetski()) {
      st.phase = 'jetski';
      root.visible = false;
      return;
    }
    const session = renderer.xr.getSession();
    const go = () => { location.href = JETSKI_URL + '?from=jane'; };
    if (session) session.end().then(go, go); else go();
  }

  // ---------- scene events ----------

  if (MODE !== 'off' && api) api.autoPlayBall = false;
  // Flat preview: click the jetski.
  renderer.domElement.addEventListener('click', (e) => {
    if (renderer.xr.isPresenting || !jetskiBtn.visible || st.phase === 'jetski') return;
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    if (rc.intersectObject(jetskiBtn.userData.hit).length) jetskiBtn.userData.click();
  });
  addEventListener('scene:arrived', () => begin('welcome'));
  addEventListener('scene:video-start', () => {
    st.phase = 'video';
    hush();
    if (VOICE) voice.play(VIDEO_START); // over the picture's first moment
    stopLive();
    root.visible = false;
    jetskiBtn.userData.hide();
  });
  addEventListener('scene:video-end', () => begin('after'));
  // The race ends inside its own frame, drawn in its own world, so the
  // headset's camera is still out on the course: wait until the room has
  // been drawn once before placing anything by where the player's head is.
  addEventListener('scene:jetski-end', (e) => { st.backResult = e.detail || null; st.backIn = 2; });
  // The session is over: no more talking on the page left behind.
  addEventListener('scene:session-end', () => {
    st.phase = 'idle'; st.backIn = 0; st.leaving = false; st.talking = false;
    hush();
    stopLive();
    root.visible = false;
    jetskiBtn.userData.hide();
  });

  // Pointing at her, or touching her: she answers.
  addEventListener('scene:jane-touched', () => { if (root.visible && remark(TOUCHED[next.touched % TOUCHED.length])) next.touched++; });
  addEventListener('scene:bill-falls', () => { if (VOICE && voice.has(CATCH)) voice.play(CATCH); });
  // Her words during the race (jetski/race.js).
  addEventListener('scene:race-says', (e) => { if (VOICE && voice.has(e.detail)) voice.play(e.detail); });
  api.renderer.domElement.addEventListener('pointerdown', () => api.listener.context.resume(), { once: true });
  voice.ready.then(() => { if (VOICE) voice.load(); });

  // ---------- per frame ----------

  const head = new THREE.Vector3();
  function update(t, dt, frame) {
    st.t = t;
    if (st.backIn > 0 && --st.backIn === 0) begin('back', st.backResult);
    const loud = voice.update();
    body?.talk(st.talking && root.visible, voice.playing ? loud : 0.5);
    // Nobody has said or touched anything for a while: she keeps the guest company.
    if (root.visible && !st.talking && st.t - st.quietAt > 14) { if (remark(WAITING[next.waiting % WAITING.length])) next.waiting++; }
    // The sequence was replayed: step out until the player arrives again.
    if ((root.visible || jetskiBtn.visible) && api.state && api.state.running && !api.state.arrived) {
      st.phase = 'idle';
      root.visible = false;
      jetskiBtn.userData.hide();
      hush();
      stopLive();
    }
    if (letters && !root.visible) letters.mesh.visible = false;
    if (!root.visible && !jetskiBtn.visible) return;
    head.copy(headWorld());
    avatar.lookAt(head);

    // Mouth: live audio level, or a speech-like flap for the browser voice.
    let level = 0;
    if (st.conv && st.talking) {
      try { level = Math.min(1, st.conv.getOutputVolume() * 3.2); } catch { level = 0; }
    } else if (voice.playing) {
      level = loud;
    } else if (st.talking) {
      level = 0.35 + 0.35 * Math.sin(t * 17) * Math.sin(t * 6.3 + 1);
    }
    avatar.setMouth(Math.max(0, level));

    // Pop in with a little bounce when she appears.
    const a = Math.min(1, (t - st.shownAt) / 0.7);
    avatar.object.scale.setScalar(a < 1 ? 1 + 2.2 * Math.pow(a - 1, 3) + 1.2 * Math.pow(a - 1, 2) : 1);
    avatar.update(t, dt);
    caption.lookAt(head);
    caption.userData.update(t);
    if (letters && root.visible) letters.update(t, root.position, head, jetskiBtn.visible ? jetskiBtn.position : null, st.phase === 'welcome' && api.playUp?.() ? api.playAt() : null);

    if (jetskiBtn.visible) jetskiBtn.userData.update(t, head, renderer, frame, api.rig);
  }

  // Ask for the microphone while the page still has focus (from the Enter
  // button), so the permission prompt never pops up inside the headset.
  async function prepareMic() {
    if (MODE !== 'live' || !AGENT_ID || !navigator.mediaDevices) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((tr) => tr.stop());
    } catch (err) {
      console.warn('Jane: no microphone, she will use scripted lines.', err);
    }
  }

  window.__jane = { voice, letters, st, begin, tools, avatar, root, jetskiBtn, goJetski };
  return { update, prepareMic };
}

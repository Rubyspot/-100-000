// The herring gull: a life-size rigged bird (webgpu/assets/gull/gull.glb) with
// its own voice. The mesh and rig are Ilia's seagull (SK_Mesh_Seagull.FBX in
// assets/gull/source/), re-rigged, textured and animated in Blender by
// tools/build_fbx.py.
//
//   const gull = makeGull(ctx);          // or: const gull = await createGull(ctx)
//   await gull.ready;
//   ctx.scene.add(gull.object);           // makeGull adds it to ctx.scene itself unless options.add === false
//   each frame: gull.update(f)            // f = { dt } or a number of seconds
//
// Size: 1.45 m wing to wing, 0.55 m beak to tail. Units are metres, the beak
// points +Z and up is +Y in gull.object's frame; its origin is the middle of
// the body.
//
// Flight. gull.steer(position, velocity, dt, { face }) puts the body's middle
// at `position` and turns the bird along `velocity`, banking into turns and
// picking the clip from speed and climb: hover when slow (facing `face`, a
// horizontal direction), flapping flight, gliding when level and fast, a
// flare when it brakes hard, `carry` instead of `fly` while it holds
// something. Any clip can also be played by hand: gull.play(name).
//
// Clips (gull.clips[name] = { duration, loop, hit? }):
//   body: fly, carry, hover, glide, flare, tuck, perch, takeoff
//   head (neck, head and jaw only, layered over the body): look (default),
//   reach (neck out, beak open, holds), snap (beak shuts at clips.snap.hit
//   seconds), call (head up, used by say()).
//
// Head. gull.lookAt(point | null): the head and neck turn to a world point
// (limited and eased); null looks along the flight, level, like a real bird
// keeping its head steady while the body rocks.
// Beak. gull.beak = 0..1 opens the jaw. gull.beakClick() opens and snaps it
// shut with a clack and returns the seconds until the clack is heard;
// beakClick({ level }) scales its loudness (1 = default).
// gull.beakTip: an Object3D between the mandible tips (where a bill is held).
// gull.hold(object) / gull.release().
// Voice. gull.say('catch') "Catch, catch!", say('catch2') "Catch! Catch it!",
// say('call'|'laugh'|'chatter'); returns the duration. The beak moves with
// the voice. Wing beats sound by themselves, timed to the clips.
// gull.feet: offset from the origin to the soles in the perch pose.
// gull.reset(): start over. 'takeoff' (0.37 s) leaves a perch, then flies on.
// gull.materials: [body, feathers] (MeshStandardMaterial).
import * as THREE from 'three/webgpu';
import { gltfLoader } from '../core/loaders.js';

const ASSETS = new URL('../../assets/gull/', import.meta.url);
const BODY_CLIPS = ['fly', 'carry', 'hover', 'glide', 'flare', 'tuck', 'perch', 'takeoff'];
const HEAD_CLIPS = ['look', 'reach', 'snap', 'call'];
const VOICES = {
  catch: ['catch_1'], catch2: ['catch_2'],
  call: ['call_1', 'call_2', 'call_3'], laugh: ['laugh'], chatter: ['chatter_1', 'chatter_2', 'chatter_3'],
};
const JAW_MAX = THREE.MathUtils.degToRad(30);
const GAZE_MAX = THREE.MathUtils.degToRad(80);
const UP = new THREE.Vector3(0, 1, 0);

export function makeGull(ctx = {}, options = {}) {
  const renderer = ctx.renderer;
  const listener = ctx.listener || null;
  const object = new THREE.Group();
  object.name = 'gull';
  const beakTip = new THREE.Object3D();
  beakTip.name = 'gull-beak-tip';

  const gull = {
    object, beakTip, materials: [], clips: {}, feet: new THREE.Vector3(0, -0.12, 0),
    ready: null, auto: true, carrying: false, volume: options.volume ?? 1,
    get beak() { return beakParam; }, set beak(v) { beakParam = THREE.MathUtils.clamp(v, 0, 1); },
    play, update, steer, lookAt, beakClick, say, hold, release, reset, dispose,
    start() {}, stop() { stopAudio(); },
    get state() { return bodyName; },
  };

  let mixer = null, model = null, meta = null;
  const actions = {};
  let bodyName = null, headName = null, bodyAction = null, headAction = null;
  let oneShotUntil = 0, now = 0, lastSwitch = -10;
  let beakParam = 0;
  let bones = {};
  const rest = {};          // bone -> rest local quaternion
  const posed = {};         // bones that are turned by hand after the clips -> what the clips made of them
  const jawAxis = new THREE.Vector3(1, 0, 0), neckAxis = new THREE.Vector3(1, 0, 0);
  const headRestInModel = new THREE.Quaternion();
  let lookTarget = null;
  const gazeQ = new THREE.Quaternion();
  let gazeInit = false;
  let held = null;

  // scratch
  const v3 = new THREE.Vector3(), v3b = new THREE.Vector3(), v3c = new THREE.Vector3();
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), q4 = new THREE.Quaternion();
  const m4 = new THREE.Matrix4();
  const ORIGIN = new THREE.Vector3(), negDir = new THREE.Vector3();
  const g1 = new THREE.Quaternion(), g2 = new THREE.Quaternion(), g3 = new THREE.Quaternion(), ID = new THREE.Quaternion();

  // ------------------------------------------------------------ loading --
  async function load() {
    const loader = ctx.loaders?.gltf ?? gltfLoader(renderer);
    const [gltf, info] = await Promise.all([
      loader.loadAsync(new URL(options.model || 'gull.glb', ASSETS).href),
      fetch(new URL('gull.json', ASSETS)).then((r) => r.json()),
    ]);
    meta = info;
    model = gltf.scene;
    object.add(model);
    model.traverse((o) => {
      if (o.isBone) bones[o.name] = o;
      if (o.isMesh) {
        o.frustumCulled = false;
        o.castShadow = !!options.castShadow;
        const m = o.material;
        if (!gull.materials.includes(m)) gull.materials.push(m);
        for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 4;
        if (m.alphaTest > 0 && options.alphaToCoverage) m.alphaToCoverage = true;
      }
    });
    gull.materials.sort((a, b) => (a.name === 'GullBody' ? -1 : b.name === 'GullBody' ? 1 : 0));
    for (const [n, b] of Object.entries(bones)) rest[n] = b.quaternion.clone();
    for (const n of ['neck', 'head', 'jaw']) posed[n] = bones[n].quaternion.clone();
    bones.beak_grip.add(beakTip);
    beakTip.position.set(0, -0.002, 0.004);

    // jaw opening axis (the model's +X) in the jaw's own frame, from the bind pose
    object.updateMatrixWorld(true);
    const modelInv = q1.copy(model.getWorldQuaternion(q4)).invert();
    const jawRest = bones.jaw.getWorldQuaternion(q2).premultiply(modelInv);
    jawAxis.set(1, 0, 0).applyQuaternion(jawRest.invert());
    const neckRest = bones.neck.getWorldQuaternion(q2).premultiply(modelInv);
    neckAxis.set(1, 0, 0).applyQuaternion(neckRest.invert());
    bones.head.getWorldQuaternion(headRestInModel).premultiply(modelInv);

    mixer = new THREE.AnimationMixer(model);
    const head = new Set(meta.headBones);
    for (const clip of gltf.animations) {
      const isHead = HEAD_CLIPS.includes(clip.name);
      // keep only this layer's bones (the file already does; this is a guard)
      clip.tracks = clip.tracks.filter((t) => head.has(t.name.split('.')[0]) === isHead);
      const a = mixer.clipAction(clip);
      const c = meta.clips[clip.name] || { loop: true };
      if (!c.loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      actions[clip.name] = a;
      gull.clips[clip.name] = { duration: clip.duration, loop: !!c.loop, ...(c.hit != null ? { hit: c.hit } : {}) };
    }
    if (gull.clips.perch) gull.clips.perch.hit = 0;

    // soles in the perch pose
    actions.perch.reset().play();
    mixer.update(0);
    object.updateMatrixWorld(true);
    const fl = bones.foot_L.getWorldPosition(v3), fr = bones.foot_R.getWorldPosition(v3b);
    gull.feet.copy(fl).add(fr).multiplyScalar(0.5);
    object.worldToLocal(gull.feet);
    gull.feet.y -= 0.004;
    actions.perch.stop();

    play('glide', { fade: 0 });
    play('look', { fade: 0 });

    await loadSounds();
    if (renderer && renderer.compileAsync && ctx.camera) {
      const s = new THREE.Scene();
      s.add(object);
      try { await renderer.compileAsync(s, ctx.camera); } catch (e) { /* compiled on first draw */ }
      s.remove(object);
    }
    if (options.add !== false && ctx.scene) ctx.scene.add(object);
  }

  // ------------------------------------------------------------- sounds --
  const buffers = {};
  let voice = null, flapSrc = [], clickSrc = null, flapI = 0;
  let voiceJaw = null, voiceT = 0;
  async function loadSounds() {
    if (!listener) return;
    const ac = listener.context;
    const names = Object.keys(meta.sounds);
    await Promise.all(names.map(async (n) => {
      try {
        const r = await fetch(new URL(`sounds/${n}.mp3`, ASSETS));
        buffers[n] = await ac.decodeAudioData(await r.arrayBuffer());
      } catch (e) { console.warn('gull sound', n, e); }
    }));
    const mk = (parent, ref = 0.5) => {
      const p = new THREE.PositionalAudio(listener);
      p.setRefDistance(ref); p.setRolloffFactor(1.4); p.setDistanceModel('inverse');
      p.panner.panningModel = 'HRTF';
      parent.add(p);
      return p;
    };
    voice = mk(bones.head, 0.6);
    clickSrc = mk(bones.head, 0.35);
    flapSrc = [mk(bones.body, 0.5), mk(bones.body, 0.5)];
  }
  function playOn(src, name, level = 1, rate = 1) {
    const b = buffers[name];
    if (!src || !b) return 0;
    if (src.isPlaying) src.stop();
    src.setBuffer(b);
    src.setPlaybackRate(rate);
    src.setVolume(level * gull.volume);
    src.play();
    return b.duration / rate;
  }
  function stopAudio() { for (const s of [voice, clickSrc, ...flapSrc]) if (s && s.isPlaying) s.stop(); }

  function say(kind = 'catch', { level = 1 } = {}) {
    const list = VOICES[kind] || [kind];
    const name = list[(Math.random() * list.length) | 0];
    const s = meta && meta.sounds[name];
    if (!s) return 0;
    const rate = kind.startsWith('catch') ? 1 : 0.94 + Math.random() * 0.12;
    playOn(voice, name, level, rate);
    // with something in its beak it can only mumble
    voiceJaw = s.jaw ? { env: s.jaw, rate, max: gull.carrying ? 0.12 : 1 } : null;
    voiceT = 0;
    if (kind.startsWith('catch') || kind === 'call' || kind === 'laugh') play('call', { fade: 0.08 });
    return s.duration / rate;
  }

  // click: jaw opens ~0.06 s then shuts; the clack is at the shut
  const CLICK_OPEN = 0.06, CLICK_SHUT = 0.035;
  let clickT = -1;
  function beakClick({ level = 1 } = {}) {
    clickT = 0;
    setTimeout(() => playOn(clickSrc, `click_${1 + ((Math.random() * 3) | 0)}`, 2.2 * level, 0.95 + Math.random() * 0.1),
      (CLICK_OPEN + CLICK_SHUT) * 1000);
    return CLICK_OPEN + CLICK_SHUT;
  }
  function clickOpen(dt) {
    if (clickT < 0) return 0;
    clickT += dt;
    const t = clickT;
    if (t > CLICK_OPEN + CLICK_SHUT) { clickT = -1; return 0; }
    return t < CLICK_OPEN ? 0.55 * Math.sin((Math.PI / 2) * t / CLICK_OPEN) : 0.55 * (1 - (t - CLICK_OPEN) / CLICK_SHUT);
  }

  // ------------------------------------------------------------- clips ----
  function play(name, { fade = 0.25, timeScale = 1, auto } = {}) {
    const a = actions[name];
    if (!a) return 0;
    const isHead = HEAD_CLIPS.includes(name);
    const cur = isHead ? headAction : bodyAction;
    if (cur === a && a.isRunning() && gull.clips[name].loop) return gull.clips[name].duration;
    a.reset();
    a.timeScale = timeScale;
    a.setEffectiveWeight(1);
    if (cur && cur !== a && fade > 0) a.crossFadeFrom(cur, fade, false);
    else if (cur && cur !== a) cur.stop();
    a.play();
    if (isHead) { headAction = a; headName = name; } else {
      bodyAction = a; bodyName = name; lastSwitch = now;
      if (auto !== undefined) gull.auto = auto;
      else if (!gull.clips[name].loop) oneShotUntil = now + gull.clips[name].duration;
    }
    if (name === 'snap') setTimeout(() => playOn(clickSrc, 'snap', 2), gull.clips.snap.hit * 1000 / timeScale);
    return gull.clips[name].duration / timeScale;
  }

  // ------------------------------------------------------------- steering --
  const prevVel = new THREE.Vector3();
  const bodyQ = new THREE.Quaternion();
  let bank = 0, steerInit = false;
  const faceDir = new THREE.Vector3(0, 0, 1);
  function steer(position, velocity, dt, { face } = {}) {
    dt = Math.max(dt || 0.016, 1e-4);
    object.position.copy(position);
    const speed = velocity.length();
    const hspeed = Math.hypot(velocity.x, velocity.z);
    if (face) faceDir.set(face.x, 0, face.z).normalize();
    // heading: along the velocity when moving, else the given facing
    const k = THREE.MathUtils.smoothstep(hspeed, 0.25, 0.8);
    v3.set(velocity.x, 0, velocity.z);
    if (v3.lengthSq() > 1e-8) v3.normalize(); else v3.copy(faceDir);
    v3.lerp(faceDir, 1 - k).normalize();
    // pitch with the climb (at speed only), bank from sideways acceleration
    const pitch = k * THREE.MathUtils.clamp(Math.atan2(velocity.y, Math.max(hspeed, 0.3)) * 0.6, -0.5, 0.45);
    const acc = v3b.copy(velocity).sub(prevVel).divideScalar(dt);
    prevVel.copy(velocity);
    const side = v3c.crossVectors(UP, v3).normalize();     // bird's left
    const lat = acc.dot(side);
    const targetBank = k * THREE.MathUtils.clamp(Math.atan2(-lat, 9.8) * 1.6, -0.9, 0.9);
    bank += (targetBank - bank) * Math.min(1, dt * 4);
    m4.lookAt(ORIGIN, negDir.copy(v3).negate(), UP);
    q1.setFromRotationMatrix(m4);
    q2.setFromAxisAngle(v3c.set(1, 0, 0), -pitch);
    q3.setFromAxisAngle(v3c.set(0, 0, 1), bank);
    q1.multiply(q2).multiply(q3);
    if (!steerInit) { bodyQ.copy(q1); steerInit = true; } else bodyQ.slerp(q1, Math.min(1, dt * 6));
    object.quaternion.copy(bodyQ);
    // clip choice
    if (!gull.auto || now < oneShotUntil) return;
    const forwardAcc = speed > 0.05 ? acc.dot(v3b.copy(velocity).divideScalar(speed)) : 0;
    let want;
    if (speed < 0.5) want = 'hover';
    else if (forwardAcc < -1.8 && speed < 2.5) want = 'flare';
    else if (velocity.y > 0.15 || speed < 1.3 || forwardAcc > 0.6) want = gull.carrying ? 'carry' : 'fly';
    else want = velocity.y < -0.05 || bodyName === 'glide' ? 'glide' : (gull.carrying ? 'carry' : 'fly');
    if (want === 'fly' && gull.carrying) want = 'carry';
    if (want !== bodyName && now - lastSwitch > 0.5) {
      if (want === 'flare') { play('flare', { fade: 0.2 }); oneShotUntil = now + 0.45; } else play(want, { fade: 0.3 });
    }
  }

  // ------------------------------------------------------------- gaze ------
  function lookAt(p) {
    if (p && p.isVector3) { lookTarget = lookTarget || new THREE.Vector3(); lookTarget.copy(p); } else lookTarget = null;
  }
  function boneWorldRotate(bone, r) {
    // bone world orientation := r * world  ->  local := parent^-1 * r * parent * local
    bone.parent.getWorldQuaternion(q3);
    q4.copy(q3).invert().multiply(r).multiply(q3);
    bone.quaternion.premultiply(q4);
    bone.updateMatrixWorld(true);
  }
  function gaze(dt) {
    object.updateMatrixWorld(true);
    const head = bones.head;
    const headPos = head.getWorldPosition(v3);
    const objQ = object.getWorldQuaternion(q1);
    // where to look: the target, or ahead along the body, level
    if (lookTarget) v3b.copy(lookTarget).sub(headPos);
    else { v3b.set(0, 0, 1).applyQuaternion(objQ); v3b.y *= 0.25; }
    if (v3b.lengthSq() < 1e-6) v3b.set(0, 0, 1).applyQuaternion(objQ);
    v3b.normalize();
    // a bird looks down with its head, not by curling its neck under
    const pitchY = THREE.MathUtils.clamp(v3b.y, -0.6, 0.55);
    if (pitchY !== v3b.y) { const h = Math.sqrt(1 - pitchY * pitchY) / (Math.hypot(v3b.x, v3b.z) || 1); v3b.set(v3b.x * h, pitchY, v3b.z * h); }
    // limit relative to the body's forward
    const fwd = v3c.set(0, 0, 1).applyQuaternion(objQ);
    const ang = fwd.angleTo(v3b);
    if (ang > GAZE_MAX) v3b.lerp(fwd, 1 - GAZE_MAX / ang).normalize();
    m4.lookAt(ORIGIN, negDir.copy(v3b).negate(), UP);
    q2.setFromRotationMatrix(m4).multiply(headRestInModel);   // wanted head world orientation
    if (!gazeInit) { gazeQ.copy(q2); gazeInit = true; } else gazeQ.slerp(q2, Math.min(1, dt * (lookTarget ? 10 : 6)));
    // share the turn: 40% neck, the rest head
    head.getWorldQuaternion(g1).invert();
    g2.copy(gazeQ).multiply(g1);                 // remaining turn, world
    g3.copy(ID).slerp(g2, 0.4);
    boneWorldRotate(bones.neck, g3);
    head.getWorldQuaternion(g1).invert();
    g2.copy(gazeQ).multiply(g1);
    boneWorldRotate(head, g2);
  }

  // ------------------------------------------------------------- jaw -------
  function jaw(dt) {
    const j = bones.jaw;
    // the clip's own opening
    q1.copy(rest.jaw).invert().multiply(j.quaternion);
    const clipAng = 2 * Math.acos(Math.min(1, Math.abs(q1.w)));
    let open = beakParam;
    if (voiceJaw) {
      voiceT += dt;
      const i = voiceT * 60 * voiceJaw.rate;
      const e = voiceJaw.env;
      if (i >= e.length - 1) voiceJaw = null;
      else { const i0 = Math.floor(i); open = Math.max(open, voiceJaw.max * (e[i0] + (e[i0 + 1] - e[i0]) * (i - i0))); }
    }
    open = Math.max(open, clickOpen(dt));
    const ang = open * JAW_MAX;
    if (ang > clipAng) j.quaternion.copy(rest.jaw).multiply(q2.setFromAxisAngle(jawAxis, ang));
  }

  // ------------------------------------------------------------- flaps -----
  const FLAP_AT = 0.16;        // phase of the downstroke that sounds
  let lastPhase = 0;
  function flaps() {
    if (!bodyAction || !flapSrc.length) return;
    const n = bodyName;
    if (n !== 'fly' && n !== 'carry' && n !== 'hover') return;
    const d = bodyAction.getClip().duration;
    const ph = (bodyAction.time / d) % 1;
    if (lastPhase < FLAP_AT && ph >= FLAP_AT && bodyAction.getEffectiveWeight() > 0.5) {
      const lvl = n === 'hover' ? 0.9 : n === 'carry' ? 0.6 : 0.45;
      playOn(flapSrc[flapI++ % 2], `flap_${1 + ((Math.random() * 4) | 0)}`, lvl, 0.92 + Math.random() * 0.16);
    }
    lastPhase = ph;
  }

  // ------------------------------------------------------------- frame -----
  function update(f) {
    if (!mixer) return;
    const dt = Math.min(typeof f === 'number' ? f : (f && f.dt) || 0.016, 0.1);
    now += dt;
    if (headAction && !gull.clips[headName].loop && headName !== 'reach' && !headAction.isRunning()) play('look', { fade: 0.25 });
    if (bodyAction && !gull.clips[bodyName].loop && !bodyAction.isRunning() && gull.auto && now >= oneShotUntil && bodyName !== 'perch') {
      play(gull.carrying ? 'carry' : 'fly', { fade: 0.3 });
    }
    // The mixer writes a bone only when its clip's value changes, so what was
    // turned by hand last time has to be put back first.
    for (const n in posed) bones[n].quaternion.copy(posed[n]);
    mixer.update(dt);
    for (const n in posed) posed[n].copy(bones[n].quaternion);
    // standing, a gull holds its neck up
    const pw = actions.perch.isRunning() ? actions.perch.getEffectiveWeight() : 0;
    if (pw > 0 && meta.perchNeck !== 0) bones.neck.quaternion.multiply(q1.setFromAxisAngle(neckAxis, (meta.perchNeck ?? -0.75) * pw));
    gaze(dt);
    jaw(dt);
    flaps();
  }

  // Start over (e.g. the opening plays again): the next steer() and gaze take
  // their directions at once, back to gliding, silent, beak shut, empty-beaked.
  function reset() {
    if (!mixer) return;
    stopAudio();
    if (held) release();
    mixer.stopAllAction();
    bodyAction = headAction = null; bodyName = headName = null;
    steerInit = false; gazeInit = false; bank = 0; prevVel.set(0, 0, 0);
    voiceJaw = null; clickT = -1; beakParam = 0; lookTarget = null;
    oneShotUntil = 0; lastSwitch = -10; gull.auto = true; lastPhase = 0;
    for (const n of Object.keys(rest)) bones[n].quaternion.copy(rest[n]);
    for (const n in posed) posed[n].copy(rest[n]);
    play('glide', { fade: 0 });
    play('look', { fade: 0 });
  }

  function hold(obj, { keepWorld = false } = {}) {
    held = obj;
    gull.carrying = true;
    if (keepWorld) beakTip.attach(obj); else beakTip.add(obj);
    return obj;
  }
  function release(parent) {
    const o = held;
    held = null;
    gull.carrying = false;
    if (o) (parent || object.parent || object).attach(o);
    return o;
  }

  function dispose() {
    stopAudio();
    object.removeFromParent();
    object.traverse((o) => {
      if (o.isMesh) { o.geometry.dispose(); for (const t of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) o.material[t]?.dispose(); o.material.dispose(); }
    });
    mixer?.stopAllAction();
  }

  gull.ready = load().then(() => gull);
  return gull;
}

export async function createGull(ctx, options) {
  const g = makeGull(ctx, options);
  await g.ready;
  return g;
}

export { makeGull as createX };

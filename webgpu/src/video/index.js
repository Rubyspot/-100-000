// The 180° music video as a module of the shell, with no money rain (Ilia,
// Dec 24: the bills fell behind the viewer and showed both sides of the note
// on one face).
//
//   const video = createVideo(ctx);
//   video.unlock();              // inside the gesture that enters VR, so play() may have sound
//   video.preload();             // start filling ahead of time
//   video.start({ facing });     // facing: Quaternion the picture faces (default: where the head looks)
//   ... ctx.onExit({ watched, duration, label }) when it ends or is closed
//
// It lives in the shell's scene (no scene of its own): the picture is drawn
// over everything, so the page should hide whatever else is heavy while it
// plays. On Quest it shows as a WebXR media layer (sharpest, decoded straight
// to the display); where there are no layers (Vision Pro, flat screens) it
// draws the video on a half sphere per eye.
//
// The player is a copy of the submitted build's video.js (player.js; it also
// streams with ManagedMediaSource where Safari has only that). It plays Ilia's
// 8K master or its lighter 8K copy from raw.githubusercontent.com on a
// headset and the 4K copy in /video/ elsewhere (?video=original|light|8k|4k
// picks). Its palm-sized controls (back 10 s, pause, close) are the Dec 23
// ones, centred under the picture.
import * as THREE from 'three/webgpu';
import { Video180 } from './player.js';
import { VideoControls } from '../legacy/video-controls.js';

const ORIGINAL_SRC = 'https://raw.githubusercontent.com/Rubyspot/-100-000/video-8k/full/';
const LIGHT_SRC = `${ORIGINAL_SRC}light/`;
const COPY_SRC = new URL('../../../video/', import.meta.url).href;

export function createVideo(ctx) {
  const { renderer, scene, rig, listener, params, platform } = ctx;
  const num = (k, d) => (params.has(k) && Number.isFinite(+params.get(k)) ? +params.get(k) : d);
  const headset = platform !== 'flat';
  const src = (() => {
    const named = { original: [ORIGINAL_SRC], light: [LIGHT_SRC], '8k': [ORIGINAL_SRC, LIGHT_SRC], '4k': [COPY_SRC] };
    const asked = (params.get('video') || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (asked.length) return asked.flatMap((s) => named[s.toLowerCase()] || [s]);
    return headset ? [ORIGINAL_SRC, LIGHT_SRC] : [COPY_SRC];
  })();
  const video = new Video180({
    renderer, scene, src,
    edge: num('edge', 6),
    hz: params.has('videohz') ? num('videohz', 0) : undefined,
    keepFrom: num('disk', 700) * 1e6,
    known: [...new Set([ORIGINAL_SRC, LIGHT_SRC, COPY_SRC, ...src])],
    lastResort: headset && !params.get('video') ? [COPY_SRC] : [],
  });
  const controls = new VideoControls({
    scene, listener,
    onBack: () => video.seekBy(-10),
    onToggle: () => video.togglePause(),
    onClose: () => video.stop(),
  });

  let playing = false;
  const forward = new THREE.Vector3();
  const pose = new THREE.Object3D();
  const rayHits = [];
  const tips = [];

  video.onEnded = () => {
    controls.hide();
    if (!playing) return;
    playing = false;
    ctx.onExit?.({ watched: video.currentTime, duration: video.duration, label: video.label });
  };

  return {
    // The picture's and the controls' shaders are made here, not as the video
    // starts (the shell's compileAsync includes hidden parts).
    ready: video.ready.then(async () => {
      for (const o of [video.root, controls.root]) {
        if (o) await renderer.compileAsync(o, ctx.camera, scene).catch((err) => console.warn('[video] shaders will be made as they are drawn:', err.message || err));
      }
    }).catch((err) => { console.warn('[video] not available:', err.message || err); }),
    video,
    controls,
    get playing() { return playing; },
    unlock() { video.unlock(); },
    preload() { video.preload(); },

    // facing: the way the picture faces (Quaternion); by default the head's
    // heading, level. head: where to centre it (default: the shell's head).
    start({ facing = null, head = null } = {}) {
      const h = head ?? ctx.camera;
      h.updateMatrixWorld?.(true);
      pose.position.setFromMatrixPosition(h.matrixWorld);
      if (facing) {
        pose.quaternion.copy(facing);
      } else {
        forward.set(0, 0, -1).transformDirection(h.matrixWorld);
        pose.rotation.set(0, Math.atan2(-forward.x, -forward.z), 0);
      }
      pose.updateMatrixWorld(true);
      playing = true;
      video.prime();
      forward.set(0, 0, -1).applyQuaternion(pose.quaternion);
      controls.show(h, renderer.xr.isPresenting, forward);
      video.play(pose, rig).catch((err) => {
        console.warn('[video] failed:', err);
        if (video.playing) video.stop(); else video.onEnded();
      });
    },

    update(f) {
      video.update(f.head);
      if (!controls.visible) return;
      // Controllers point at the buttons; fingertips press them; a pinch or
      // a trigger on one presses it (Vision Pro: look and pinch).
      rayHits.length = 0;
      tips.length = 0;
      for (const e of f.input.rays) {
        if (e.mode === 'tracked-pointer' && !e.hand) rayHits.push(controls.hitRay(e.ray));
      }
      for (const t of f.input.tips) tips.push(t);
      for (const s of f.input.selects) if (s.type === 'select' && s.ray) controls.pressRay(s.ray);
      controls.update(f.time, f.dt, {
        fingertips: tips, rayHits,
        paused: video.paused, time: video.currentTime, duration: video.duration, label: video.label,
      });
    },

    stop() {
      const was = playing;
      playing = false;
      if (video.playing) video.stop();
      controls.hide();
      return was;
    },

    dispose() {
      this.stop();
      video.root.removeFromParent();
    },
  };
}

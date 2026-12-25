// Jane's face: mixes every face source into the 52 ARKit weights each frame
// (mood, mocap clip, lip-sync, blinks, gaze) and writes them to all morph
// meshes of the baked head. Eyes turn by their bones; the lids follow through
// the eyeLook shapes. Nothing here allocates per frame.
import * as THREE from 'three/webgpu';
import { ARKIT, A, MOODS, poseArray } from './arkit.js';
import { LipSync } from './lipsync.js';

const N = ARKIT.length;
const DEG = Math.PI / 180;
const EYE_YAW = 32 * DEG, EYE_UP = 22 * DEG, EYE_DOWN = 28 * DEG;
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();

// A recorded face performance: { fps, frames, names, weights[[52]], head?[[p,y,r]], eyes?[[ly,lp,ry,rp]] }
export class FaceClip {
  constructor(data) {
    this.fps = data.fps || 24;
    this.frames = data.frames || data.weights.length;
    this.duration = this.frames / this.fps;
    const map = data.names.map(n => (n in A ? A[n] : -1));
    this.w = new Float32Array(this.frames * N);
    for (let f = 0; f < this.frames; f++) {
      const row = data.weights[f];
      for (let i = 0; i < map.length; i++) if (map[i] >= 0) this.w[f * N + map[i]] = row[i];
    }
    this.head = data.head ? Float32Array.from(data.head.flat()) : null;
    this.eyes = data.eyes ? Float32Array.from(data.eyes.flat()) : null;
  }

  static async load(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`face clip ${url}: ${r.status}`);
    return new FaceClip(await r.json());
  }

  // Adds the clip's weights at time t (seconds) into out, times gain.
  sample(t, out, gain, headOut) {
    const x = Math.min(Math.max(t * this.fps, 0), this.frames - 1);
    const f0 = Math.floor(x), f1 = Math.min(f0 + 1, this.frames - 1), u = x - f0;
    const a = f0 * N, b = f1 * N;
    for (let i = 0; i < N; i++) out[i] += gain * (this.w[a + i] * (1 - u) + this.w[b + i] * u);
    if (headOut && this.head) {
      for (let k = 0; k < 3; k++) headOut[k] = gain * (this.head[f0 * 3 + k] * (1 - u) + this.head[f1 * 3 + k] * u);
    }
  }
}

export class Face {
  constructor(root) {
    this.root = root;
    this.meshes = [];
    root.traverse(o => {
      if (o.isMesh && o.morphTargetDictionary) {
        const idx = new Int16Array(N);
        for (let i = 0; i < N; i++) idx[i] = o.morphTargetDictionary[ARKIT[i]] ?? -1;
        this.meshes.push({ mesh: o, idx });
      }
    });
    this.w = new Float32Array(N);
    this.mood = new Float32Array(N);
    this.moodTarget = new Float32Array(N);
    this.moodName = 'neutral';
    this.extra = new Float32Array(N); // one-off expressions (gestures), decays
    this.lipsync = new LipSync();
    this.speechGain = 1;
    this.clip = null; this.clipTime = 0; this.clipGain = 0; this.clipTarget = 0; this.clipLoop = false; this.onClipEnd = null;
    this.clipHead = new Float32Array(3);
    this.blinkT = 2; this.blinkPhase = -1; this.blinkScale = 1;
    this.lookTarget = new THREE.Vector3(0, 1.6, 2);
    this.hasTarget = false;
    this.saccade = new THREE.Vector2(); this.saccadeT = 0;
    this.eyeL = root.getObjectByName('FACIAL_L_Eye');
    this.eyeR = root.getObjectByName('FACIAL_R_Eye');
    this.eyeYaw = 0; this.eyePitch = 0;
    this.eyes = [this.eyeL, this.eyeR].filter(Boolean).map(b => this.#restBasis(b));
    this.time = 0;
  }

  // Rest pose of a bone, plus the character's up/right/forward axes seen from
  // its parent, so rotations can be built in character terms whatever the
  // bone's own axes are.
  #restBasis(bone) {
    bone.parent.updateWorldMatrix(true, false);
    this.root.updateWorldMatrix(true, false);
    const toParent = _m.copy(bone.parent.matrixWorld).invert().multiply(this.root.matrixWorld);
    const rot = new THREE.Matrix3().setFromMatrix4(toParent);
    const up = new THREE.Vector3(0, 1, 0).applyMatrix3(rot).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyMatrix3(rot).normalize();
    return { bone, rest: bone.quaternion.clone(), up, right };
  }

  setMood(name, seconds = 0.6) {
    if (!MOODS[name]) return;
    this.moodName = name;
    poseArray(MOODS[name], this.moodTarget);
    this.moodRate = 1 / Math.max(0.05, seconds);
  }

  // A short expression on top (e.g. raised brows for a hello), fading out.
  flash(pose, strength = 1) {
    for (const k in pose) this.extra[A[k]] = Math.max(this.extra[A[k]], pose[k] * strength);
  }

  playClip(clip, { loop = false, fade = 0.25, at = 0, onEnd = null } = {}) {
    this.clip = clip; this.clipTime = at; this.clipTarget = 1; this.clipLoop = loop; this.onClipEnd = onEnd;
    this.clipFade = 1 / Math.max(0.01, fade);
  }

  stopClip(fade = 0.3) { this.clipTarget = 0; this.clipFade = 1 / Math.max(0.01, fade); }

  lookAt(worldPos) { if (worldPos) { this.lookTarget.copy(worldPos); this.hasTarget = true; } else this.hasTarget = false; }

  blink() { if (this.blinkPhase < 0) this.blinkPhase = 0; }

  update(dt) {
    this.time += dt;
    const w = this.w;
    // mood eases toward its target
    const k = 1 - Math.exp(-dt * (this.moodRate || 3) * 2.5);
    for (let i = 0; i < N; i++) { this.mood[i] += (this.moodTarget[i] - this.mood[i]) * k; w[i] = this.mood[i] + this.extra[i]; this.extra[i] *= Math.exp(-dt * 1.8); }

    // mocap clip, faded in and out over whatever is under it
    if (this.clip) {
      this.clipGain += Math.sign(this.clipTarget - this.clipGain) * Math.min(Math.abs(this.clipTarget - this.clipGain), dt * this.clipFade);
      if (this.clipGain > 0) {
        for (let i = 0; i < N; i++) w[i] *= 1 - this.clipGain;
        this.clip.sample(this.clipTime, w, this.clipGain, this.clipHead);
      }
      this.clipTime += dt;
      if (this.clipTime >= this.clip.duration) {
        if (this.clipLoop) this.clipTime %= this.clip.duration;
        else if (this.clipTarget) { this.clipTarget = 0; this.clipFade = 4; const cb = this.onClipEnd; this.onClipEnd = null; cb && cb(); }
      }
      if (this.clipGain <= 0 && !this.clipTarget) { this.clip = null; this.clipHead.fill(0); }
    }
    const fromClip = this.clipGain;

    // speech adds on top (mocap already has its own mouth)
    this.level = this.lipsync.active ? this.lipsync.update(dt, w, this.speechGain * (1 - fromClip)) : 0;
    if (this.level > 0.1) {
      // brows lift a little on stressed syllables
      const b = (this.level - 0.1) * 0.35 * (1 - fromClip);
      w[A.browInnerUp] += b; w[A.browOuterUpLeft] += b * 0.6; w[A.browOuterUpRight] += b * 0.6;
    }

    // blinks: every 2-6 s, sometimes double, ~150 ms close, slower open
    if (fromClip < 0.5) {
      this.blinkT -= dt;
      if (this.blinkT <= 0 && this.blinkPhase < 0) { this.blinkPhase = 0; this.blinkT = 1.8 + Math.random() * 4.2; if (Math.random() < 0.15) this.blinkT = 0.35; }
      if (this.blinkPhase >= 0) {
        this.blinkPhase += dt;
        const p = this.blinkPhase;
        const c = p < 0.07 ? p / 0.07 : p < 0.1 ? 1 : p < 0.26 ? 1 - (p - 0.1) / 0.16 : 0;
        if (p >= 0.26) this.blinkPhase = -1;
        const s = c * (1 - fromClip);
        w[A.eyeBlinkLeft] = Math.max(w[A.eyeBlinkLeft], s);
        w[A.eyeBlinkRight] = Math.max(w[A.eyeBlinkRight], s);
      }
    }

    this.#gaze(dt, w, fromClip);

    for (const { mesh, idx } of this.meshes) {
      const inf = mesh.morphTargetInfluences;
      for (let i = 0; i < N; i++) if (idx[i] >= 0) { const v = w[i]; inf[idx[i]] = v < 0 ? 0 : v > 1 ? 1 : v; }
    }
  }

  #gaze(dt, w, fromClip) {
    if (!this.eyes.length) return;
    // small saccades while looking at something, bigger drift when idle
    this.saccadeT -= dt;
    if (this.saccadeT <= 0) {
      const amp = this.hasTarget ? 1.6 * DEG : 6 * DEG;
      this.saccade.set((Math.random() - 0.5) * 2 * amp, (Math.random() - 0.5) * amp);
      this.saccadeT = 0.4 + Math.random() * (this.hasTarget ? 1.6 : 2.5);
    }
    let yaw = this.saccade.x, pitch = this.saccade.y;
    const e0 = this.eyes[0].bone;
    if (this.hasTarget) {
      // direction to the target in the eyes' parent (head) space, in character axes
      e0.parent.updateWorldMatrix(true, false);
      _m.copy(e0.parent.matrixWorld).invert();
      _v.copy(this.lookTarget).applyMatrix4(_m).sub(e0.position).normalize();
      const { up, right } = this.eyes[0];
      const fwdx = right.y * up.z - right.z * up.y, fwdy = right.z * up.x - right.x * up.z, fwdz = right.x * up.y - right.y * up.x; // right x up = forward (+Z)
      const f = _v.x * fwdx + _v.y * fwdy + _v.z * fwdz;
      yaw += Math.atan2(_v.dot(right), f);
      pitch += Math.asin(Math.max(-1, Math.min(1, _v.dot(up))));
    }
    yaw = Math.max(-EYE_YAW, Math.min(EYE_YAW, yaw));
    pitch = Math.max(-EYE_DOWN, Math.min(EYE_UP, pitch));
    const s = 1 - Math.exp(-dt * 28); // eyes are fast
    this.eyeYaw += (yaw - this.eyeYaw) * s;
    this.eyePitch += (pitch - this.eyePitch) * s;
    const g = 1 - fromClip * 0.5;
    for (const e of this.eyes) {
      _q.setFromAxisAngle(e.up, this.eyeYaw * g);
      _q2.setFromAxisAngle(e.right, -this.eyePitch * g);
      e.bone.quaternion.copy(_q).multiply(_q2).multiply(e.rest);
    }
    // lids and brows follow the gaze (character's left = +x)
    const yl = this.eyeYaw / EYE_YAW, pu = this.eyePitch / (this.eyePitch > 0 ? EYE_UP : EYE_DOWN);
    const lookLeft = Math.max(0, yl), lookRight = Math.max(0, -yl);
    w[A.eyeLookOutLeft] += lookLeft * 0.6; w[A.eyeLookInRight] += lookLeft * 0.6;
    w[A.eyeLookInLeft] += lookRight * 0.6; w[A.eyeLookOutRight] += lookRight * 0.6;
    w[A.eyeLookUpLeft] += Math.max(0, pu) * 0.6; w[A.eyeLookUpRight] += Math.max(0, pu) * 0.6;
    w[A.eyeLookDownLeft] += Math.max(0, -pu) * 0.6; w[A.eyeLookDownRight] += Math.max(0, -pu) * 0.6;
  }
}

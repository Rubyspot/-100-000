// The 52 ARKit face shapes, in Apple's order. Jane's baked head carries one
// morph target per name (tools/dna_bake.py), and every face source here (mocap
// clips, lip-sync, moods, blinks) speaks in these weights.
export const ARKIT = [
  'eyeBlinkLeft', 'eyeLookDownLeft', 'eyeLookInLeft', 'eyeLookOutLeft', 'eyeLookUpLeft', 'eyeSquintLeft', 'eyeWideLeft',
  'eyeBlinkRight', 'eyeLookDownRight', 'eyeLookInRight', 'eyeLookOutRight', 'eyeLookUpRight', 'eyeSquintRight', 'eyeWideRight',
  'jawForward', 'jawLeft', 'jawRight', 'jawOpen', 'mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthLeft', 'mouthRight',
  'mouthSmileLeft', 'mouthSmileRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthDimpleLeft', 'mouthDimpleRight',
  'mouthStretchLeft', 'mouthStretchRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper',
  'mouthPressLeft', 'mouthPressRight', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
  'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'cheekPuff',
  'cheekSquintLeft', 'cheekSquintRight', 'noseSneerLeft', 'noseSneerRight', 'tongueOut',
];

export const A = Object.fromEntries(ARKIT.map((n, i) => [n, i]));

// Facial moods as partial ARKit poses (0..1). Mixed in under speech and mocap.
export const MOODS = {
  neutral: {},
  warm: { mouthSmileLeft: 0.35, mouthSmileRight: 0.35, cheekSquintLeft: 0.15, cheekSquintRight: 0.15, browInnerUp: 0.08 },
  happy: { mouthSmileLeft: 0.75, mouthSmileRight: 0.75, cheekSquintLeft: 0.45, cheekSquintRight: 0.45, eyeSquintLeft: 0.2, eyeSquintRight: 0.2, mouthDimpleLeft: 0.2, mouthDimpleRight: 0.2 },
  excited: { mouthSmileLeft: 0.8, mouthSmileRight: 0.8, jawOpen: 0.18, browInnerUp: 0.35, browOuterUpLeft: 0.45, browOuterUpRight: 0.45, eyeWideLeft: 0.25, eyeWideRight: 0.25, cheekSquintLeft: 0.3, cheekSquintRight: 0.3 },
  teasing: { mouthSmileLeft: 0.6, mouthSmileRight: 0.2, mouthLeft: 0.15, browOuterUpRight: 0.35, browDownLeft: 0.15, eyeSquintLeft: 0.25, cheekSquintLeft: 0.3 },
  curious: { browInnerUp: 0.45, browOuterUpLeft: 0.3, browOuterUpRight: 0.3, eyeWideLeft: 0.15, eyeWideRight: 0.15, mouthPucker: 0.1 },
  listening: { browInnerUp: 0.2, mouthSmileLeft: 0.15, mouthSmileRight: 0.15, mouthClose: 0.0 },
  sad: { browInnerUp: 0.6, mouthFrownLeft: 0.45, mouthFrownRight: 0.45, mouthShrugLower: 0.25, eyeSquintLeft: 0.1, eyeSquintRight: 0.1 },
};

// Visemes (Oculus set) as ARKit poses, used by text-timed lip-sync.
export const VISEMES = {
  sil: {},
  PP: { mouthClose: 0.0, mouthPressLeft: 0.55, mouthPressRight: 0.55, mouthRollLower: 0.25, mouthRollUpper: 0.15 },
  FF: { mouthRollLower: 0.55, mouthUpperUpLeft: 0.2, mouthUpperUpRight: 0.2, jawOpen: 0.06 },
  TH: { jawOpen: 0.12, tongueOut: 0.25, mouthStretchLeft: 0.1, mouthStretchRight: 0.1 },
  DD: { jawOpen: 0.15, mouthStretchLeft: 0.15, mouthStretchRight: 0.15 },
  kk: { jawOpen: 0.2, mouthStretchLeft: 0.2, mouthStretchRight: 0.2 },
  CH: { jawOpen: 0.1, mouthFunnel: 0.45, mouthPucker: 0.2, mouthShrugUpper: 0.2 },
  SS: { jawOpen: 0.05, mouthStretchLeft: 0.35, mouthStretchRight: 0.35, mouthSmileLeft: 0.15, mouthSmileRight: 0.15 },
  nn: { jawOpen: 0.12, mouthStretchLeft: 0.1, mouthStretchRight: 0.1 },
  RR: { jawOpen: 0.12, mouthFunnel: 0.3, mouthPucker: 0.15 },
  aa: { jawOpen: 0.55, mouthLowerDownLeft: 0.2, mouthLowerDownRight: 0.2 },
  E: { jawOpen: 0.3, mouthStretchLeft: 0.35, mouthStretchRight: 0.35, mouthSmileLeft: 0.15, mouthSmileRight: 0.15 },
  I: { jawOpen: 0.18, mouthStretchLeft: 0.4, mouthStretchRight: 0.4, mouthSmileLeft: 0.25, mouthSmileRight: 0.25 },
  O: { jawOpen: 0.35, mouthFunnel: 0.6, mouthPucker: 0.25 },
  U: { jawOpen: 0.12, mouthPucker: 0.75, mouthFunnel: 0.35 },
};

export function poseArray(pose, out = new Float32Array(ARKIT.length)) {
  out.fill(0);
  for (const k in pose) out[A[k]] = pose[k];
  return out;
}

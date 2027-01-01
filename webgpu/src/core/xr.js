// The headset session, one for the whole experience.
//
// - Quest and Pico: immersive-ar (passthrough for the opening; VR scenes draw
//   an opaque background over it), immersive-vr if AR is missing.
// - Apple Vision Pro: Safari has immersive-vr only (no passthrough in WebXR),
//   hands and gaze-and-pinch, no controllers, no layers.
// - WebGPU in XR needs the 'webgpu' feature (XRGPUBinding); the backend was
//   picked for that already (src/backend.js).
// - local-floor where the browser grants it; otherwise 'local', and the rig
//   is lifted to a standing eye height so the floor still sits at y = 0.

export const EYE_HEIGHT = 1.6;

export function detectPlatform(pick) {
  const ua = navigator.userAgent;
  if (/OculusBrowser|Quest/i.test(ua)) return 'quest';
  if (/Pico/i.test(ua)) return 'pico';
  // visionOS Safari says Macintosh; only it has touch points and WebXR there.
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1 && pick.xrModes.includes('immersive-vr')) return 'avp';
  return pick.xrModes.length ? 'xr' : 'flat';
}

// features: extra optional features the modules ask for (e.g. OPENING_FEATURES).
// prefer: 'ar' or 'vr'.
export async function startSession({ renderer, pick, isWebGPU, platform, prefer = 'ar', features = [], ffr = 1, hz = 0 }) {
  const modes = pick.xrModes;
  const mode = prefer === 'ar' && platform !== 'avp' && modes.includes('immersive-ar')
    ? 'immersive-ar'
    : (modes.includes('immersive-vr') ? 'immersive-vr' : modes[0]);
  if (!mode) throw new Error('This browser has no WebXR headset mode.');
  const required = isWebGPU ? ['webgpu'] : [];
  const base = ['local-floor', 'hand-tracking'];
  const tries = [
    { requiredFeatures: required, optionalFeatures: [...new Set([...base, 'layers', ...features])] },
    { requiredFeatures: required, optionalFeatures: base },
  ];
  let session = null;
  for (let i = 0; i < tries.length && !session; i++) {
    try {
      session = await navigator.xr.requestSession(mode, tries[i]);
    } catch (err) {
      if (i === tries.length - 1) throw err;
      console.info('[shell] features turned down, asking for fewer:', err.message || err);
    }
  }
  const floor = !session.enabledFeatures || session.enabledFeatures.includes('local-floor');
  renderer.xr.setReferenceSpaceType(floor ? 'local-floor' : 'local');
  renderer.xr.setFoveation(ffr);
  await renderer.xr.setSession(session);
  renderer.xr.setFoveation(ffr); // the WebGPU path doesn't apply it itself
  if (hz) setRefreshRate(session, hz);
  return { session, mode, floor, layers: !!session.enabledFeatures?.includes('layers') };
}

export async function setRefreshRate(session, hz) {
  if (!session?.updateTargetFrameRate) return;
  const rates = Array.from(session.supportedFrameRates || []);
  if (rates.length && !rates.some((r) => Math.abs(r - hz) < 0.5)) return;
  try { await session.updateTargetFrameRate(hz); } catch (err) { console.warn('[shell] frame rate', hz, err); }
}

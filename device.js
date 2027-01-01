// Which headset this is, where the page needs to know.
//
// Apple Vision Pro's Safari says it is a Mac; unlike a Mac (or an iPad) it has
// a touch screen AND WebXR, which is how it is told apart. Everything done only
// for Vision Pro hangs on this, so Quest is never touched by it (Ilia, Jan 1 2027).
export const IS_VISION_PRO = typeof navigator !== 'undefined'
  && /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && 'xr' in navigator;

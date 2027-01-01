# Old modules for the stand-in

The stand-in opening (`webgpu/index.html`, `src/experience.js`) still uses a few
modules of the old site. On Dec 25 2026 the site's root went back to the build
submitted to Meta (Nov 18), so the modules it lost or changed since Dec 23 are
copied here as they were on Dec 23 (commit 8fb35ac):

- `ambience.js`, `room-sense.js`, `money-rain.js`, `quest-log.js`: gone from the root.
- `video-controls.js`: the root's copy has the controls at the side again; this one centres them.

The rest (video.js, audio.js, hands.js, quit-button.js, play-button.js, jane/)
are the same at the root as on Dec 23 and are imported from there. All of this
goes away as the rebuilt modules (src/opening, src/gull, src/room, src/jane,
src/video) replace the stand-in.

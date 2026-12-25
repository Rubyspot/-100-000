# The mixed reality opening

One module of the WebGPU rebuild: it plays from the moment the session starts
until the player floats in Jane's world. Nothing here is specific to a
renderer backend (three's WebGPU and WebGL2 both work).

| Seconds | What happens |
| --- | --- |
| 0 | **Scan.** A golden ripple with measuring lines runs over the real floor, walls and furniture; small rings mark what the rays touch. |
| 1.5 to 3.1 | The place for the portal is settled: a free wall, or 70 cm in front of the eyes where there is none. The rings run together there. |
| +0.4 | **Portal.** A spark, a spiral of sparks, and the hole opens behind it (1.5 s). |
| +2.65 | The gull has flown in from the far side with a $100 bill and lands on the rim. |
| +0.55 | "Catch, catch!": a gust carries the bill over to the player. |
| about 6.5 | **The bill falls**, slowly, 50 cm in front of the face, down to the belly (50 cm below the eyes) or 12 cm above the desk, whichever is higher. |
| caught +0.6 | The gull flies over, hangs in front of the hand, clicks its beak twice, bites the bill by its nearest edge and tugs it out of the fingers (the paper twists between them). Not caught: it picks the bill out of the air before the lowest point. |
| +0.95 | It backs off, turns round on the level with its wings in, flies home, and **the player follows** through the portal (0.9 m/s over the room, 0.32 m/s through it). |
| about 22 | `onDone`: 1.35 m past the portal, standing still. |

## Using it

```js
import { createOpening, OPENING_FEATURES } from './opening/index.js';

const opening = createOpening({
  renderer, scene, rig, camera, listener,   // the shell's (THREE.AudioListener on the camera)
  onPortal({ entry, portal, center, normal, radius, onWall, source }) {
    // Put the world at `entry` now (it has 1 s until it can be seen), masked
    // with stencil ref 1.
  },
  onCaught({ how, side }) {},               // 'pinch' | 'palm' | 'controller' | 'gaze' | 'screen'
  onTaken({ fromHand }) {},
  onEnter() {},                             // drop the mask: the world is all round now
  onDone({ entry, caught }) {},             // the rig stands still, Jane may begin
});
await opening.ready;                        // files in, shaders compiled
// ask the session for OPENING_FEATURES (all optional but local-floor)
opening.start();
// each frame, before rendering:
opening.update({ time, dt, frame, ref, session });   // the contract's f
```

- `opening.entry` is an Object3D on the real floor under the portal, turned so
  that -Z is the way in. The player starts the world 1.35 m past it and comes
  from up to 5 m before it. Copy its world matrix in `onPortal`; it doesn't
  move afterwards.
- `opening.portal` is the hole as it is now: its middle, +Z to the player,
  scale = its radius in metres (0 while shut).
- The stencil: this module's disk writes 1 inside the hole (render order
  -100). Draw the world with `stencilFunc: EqualStencilFunc, stencilRef: 1`
  from `onPortal` to `onEnter`, then without. Render orders used: -100 to -98
  and -60 (mask, quiet room, wall, hands, dimming), 4 to 14 (light, marks,
  portal, sparks). Keep the world between -50 and 3.
- `opening.passthrough` is false where the real room can't be seen (Vision
  Pro, a VR session, a flat page). The module then shows its own living room
  (1.8 MB, loaded only there); show drawn hands from the start. With
  passthrough the real hands are in front of the bill and the gull by
  themselves (a depth-only copy), so don't draw hands before `onEnter`. From
  there on the copy is gone, and your drawn hands take over.
- `skip()` goes straight to the end (all callbacks come), `stop()` puts
  everything away, `start()` plays it again, `dispose()` frees it.
- The gull is lit by the scene's lights. It is `../gull/`; pass
  `makeGull: async (ctx, options) => gull` for another one.
- `options.gate = [x, y, z]`: a window or a door in the world behind the
  portal, from `entry` (metres). The gull comes in and leaves by it; without
  one it comes out of the open and flies off into it.
- `options.wall === false`: as if there were no wall, for tests.
- The rig must not be turned at `start()`, and the real floor must be at y = 0
  in the scene. The flight moves the rig; put it back before the next start.

## Files

| | |
| --- | --- |
| `index.js` | the timeline, the scan's effects, the flight |
| `scan.js` | finds the wall and the desk: live hit tests, the headset's planes and meshes |
| `surfaces.js` | what is drawn on the real room: ripple, rings, the portal's light, shadows |
| `portal.js` | spiral, ring, sparks, the hole and its cut edge |
| `bill.js` | the note: paper that bends, its fall, how it hangs from a hand or a beak |
| `bird.js` | where the gull goes and when it does what |
| `grab.js` | hands, controllers, gaze and pinch, mouse |
| `sounds.js` | the one-file sound sprite, placed in the room |
| `quiet-room.js` | the living room where there is no passthrough: baked light, plus the portal's own |
| `demo.html`, `demo.js` | the opening on its own, a beach behind the portal: `?gpu=webgl`, `?wall=0` |

How the wall is chosen (`scan.js`): straight ahead and about two metres away
is best; it must be seen from less than 60 degrees to the side, fit the wall's
outline and stay clear of furniture. Before a desk or a sofa the portal goes
up and gets smaller; over a screen or a picture it stands just in front of it.
Walls come from the headset's room setup when there is one, otherwise from
the rays alone, so no setup is needed.

## With `?direct=1`

There (`core/direct.js`) each material writes the finished picture into the
headset's layer. Light over the dimmed real room then comes out weaker than in
three's own 16-bit buffer; `lightOut` in `portal.js` sees which of the two its
shader is made for and makes up for it, so both look the same.

## Cost

34 draw calls and 37,000 triangles at most with the gull (15,000 of them the
sparks, ring and note), no render targets, no screen copies. `update()` takes
0.1 to 0.6 ms on a desktop CPU; it makes no garbage worth a pause.

On a Quest whose room setup was done, the ripple and the portal's light also
run over the headset's mesh of the room: 17,000 to 87,000 triangles in Meta's
sample rooms, twice while the ripple runs. That light covers most of the
picture and is the dearest part of it all, so its shader works out the ripple
only while there is one, and only the fronts of things are lit. At a Quest 3's
picture size every pixel is shaded 2.3 to 2.7 times on average while the
portal opens, the world behind it not counted.

Without passthrough the living room adds 3 draw calls, 25,000 triangles and
some 80 MB of textures (two more passes over its furniture while the ripple
runs).

## The living room

`../../assets/opening/room.*` and `room-*` are made by `make-room.py` there:
modelled in code and lit in Blender (Cycles), with CC0 textures from Poly
Haven. The walls and the floor are tiled pictures under a light map in half
floats; the furniture is one mesh with one picture, light and all, as seen
from where the player stands. The portal's light on all of it and its
reflection in the floor are worked out in the shader.

## Sound

`../../assets/opening/opening.mp3` is made by `make-sounds.py` there, from CC0
recordings in FSD50K (Freesound ids in that file): a hand-held sparkler, a
spinning firework, a harp, wind chimes, paper. Free to use, no credit needed.
The gull brings its own voice and wing beats.

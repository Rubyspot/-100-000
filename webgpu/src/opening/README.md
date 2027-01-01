# The mixed reality opening

One module of the WebGPU rebuild: it plays from the moment the session starts
until the player floats in Jane's world. Nothing here is specific to a
renderer backend (three's WebGPU and WebGL2 both work).

| Seconds | What happens |
| --- | --- |
| 0 | **Scan.** A golden ripple with measuring lines runs over the real floor, walls and furniture; small rings mark what the rays touch. |
| 1.5 to 3.1 | The place for the portal is settled: a free wall, or 70 cm in front of the eyes where there is none. The rings run together there. |
| +0.4 | **Portal.** A spark, a spiral of sparks, and the hole opens behind it (1.75 s). It is always one metre across, upright and squarely facing the player. |
| +2.0 | **The gull is there**: it has flown in through the opening hole and lands on the rim. It looks at the player, then up to the ceiling, and calls. |
| +0.8 | **A $100 bill slips through the ceiling**, 1 to 1.5 m in front of the player, and glides down toward them (3 s to within reach). The gull's eyes follow it. |
| +2.5 | "Catch, catch!" From 27 cm above the eyes the bill sinks slowly, 50 cm in front of the face, down to the belly (50 cm below the eyes) or 12 cm above the desk, whichever is higher. |
| caught +0.6 | The gull flies over, hangs in front of the hand, clicks its beak twice, bites the bill by its nearest edge and tugs it out of the fingers (the paper twists between them). Not caught: it picks the bill out of the air before the lowest point. |
| +0.95 | It peels off in a steep bank, the wing on the player's side up, flies home and closes its wings to pass the hole, and **the player follows** through the portal (0.9 m/s over the room, 0.32 m/s through it). |
| about 24 | `onDone`: 1.35 m past the portal, standing still. |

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
  scale = its radius in metres (0 while shut, 0.5 open). The hole is small and
  up to 3.2 m away, so what should be seen through it from the start must be
  near the line from the player through its middle: 2 m behind it, at most
  40 cm to the side.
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
  one it comes out of the open and flies off into it. It is on the rim 2 s
  after the spark, so the window can be some 5.5 m from the portal at most.
- `options.wall === false`: as if there were no wall, for tests.
- The rig must not be turned at `start()`, and the real floor must be at y = 0
  in the scene. The flight moves the rig; put it back before the next start.

## Files

| | |
| --- | --- |
| `index.js` | the timeline, the scan's effects, the flight |
| `scan.js` | finds the wall, the desk and the ceiling: live hit tests, the headset's planes and meshes |
| `surfaces.js` | what is drawn on the real room: ripple, rings, the portal's light, shadows, the glow on the ceiling |
| `portal.js` | spiral, ring, sparks, the hole and its cut edge |
| `bill.js` | the note: paper that bends, how it comes through the ceiling and falls, how it hangs from a hand or a beak |
| `bird.js` | where the gull goes and when it does what |
| `grab.js` | hands, controllers, gaze and pinch, mouse |
| `sounds.js` | the one-file sound sprite, placed in the room |
| `quiet-room.js` | the living room where there is no passthrough: baked light, plus the portal's own |
| `demo.html`, `demo.js` | the opening on its own, a beach behind the portal: `?gpu=webgl`, `?wall=0` |

How the portal's place is chosen (`scan.js`): on each wall there is one point
from which the portal faces the player squarely, the one nearest to them,
where the line from their eyes meets the wall at a right angle. It counts if
it is 0.6 to 3.2 m away, less than 40 degrees to the side of where they look,
on the wall's outline with 50 cm to spare all round, and clear of furniture.
With a sofa, a desk or a lamp in the way the portal goes up by 32 cm at most,
or to the side by 8 degrees at most, which nobody sees; over a screen or a
picture it stands just in front of it. The wall nearest to straight ahead
wins. No such point: 70 cm in front of the eyes, square to them, above the
desk they sit at. Walls come from the headset's room setup when there is one,
otherwise from the rays alone (17 from the eyes, and 7 more at the very place
as soon as there is one), so no setup is needed.

In Meta's five scanned sample rooms, from every free spot and in every
direction, that gives a wall for 40 to 66 of 100, the rest is in the air. By
the rays alone it finds the same places.

The ceiling's height comes from the room setup, else from two rays that look
up, else from the tops of the walls, else it is taken as 2.5 m. The bill
starts at most 1.8 m above the eyes, also in a higher room. Where it comes
through it is cut off at that height with a line of gold, so it also looks
meant where the height is a little off.

## With `?direct=1`

There (`core/direct.js`) each material writes the finished picture into the
headset's layer. Light over the dimmed real room then comes out weaker than in
three's own 16-bit buffer; `lightOut` in `portal.js` sees which of the two its
shader is made for and makes up for it, so both look the same.

## Cost

About 35 draw calls and 60,000 triangles at most with the gull (44,000 of them
the gull, 15,000 the sparks, ring and note), no render targets, no screen
copies. The rays stop as the portal lights. `update()` takes 0.1 to 0.8 ms on a
desktop CPU; it makes no garbage worth a pause.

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

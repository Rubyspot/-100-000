# The jetski race (WebGPU)

`createJetski(ctx)` in `index.js` is the module the shell runs; `index.html` is a page of its own for tests
(`?gpu=webgl`, `?auto=1|wander|sloppy`, `?at=8.6`, `?scale=0.8`, `?ffr=1`, `?fps=1`, `?music=0`, `?splat=0`, `?steer=1.3`, `?heave=0`).

It is the first race (`/jetski/`, the submitted one) with its handling (`craft.js` is that file unchanged), course, rules and
sunset. Better than there: stone, sand and leaf textures, finer rock near the course, rounder ramps and pool toys, the water's
ripples, seabed, foam and wake. From the first WebGPU version it keeps how a jetski hits the water after a jump.

| File | What |
| --- | --- |
| `env.js` | light, sky, haze and tone mapping shared by every material (no post pass) |
| `land.js`, `plants.js`, `props.js` | the island in two levels of detail; palms and bushes; ramps, pool floats, buoys, parasols, start sign |
| `water.js`, `wake.js` | the first race's sea in TSL: swell the CPU repeats exactly, warm sky and sun glitter, seabed, foam; the simulated wake, in fixed steps |
| `island.js`, `craft.js` | the lap, shore distance, ramps, buoys and what a hull can hit; hull physics |
| `models.js`, `hands.js`, `bills.js`, `spray.js` | jetskis and Jane, hands, bills and gulls, spray |
| `controls.js`, `hud.js`, `back-button.js`, `sfx.js` | input, interface, sound |
| `tools/` | how `assets/jetski/` is made. The island: `world_bake.cjs` (runs `/jetski/world.js` once), `world_pack.py`, `pack.mjs`. Water: `water_tex.py`. `foliage.py`, `props.py`, `ski.py` (source: `/jetski/assets/kawasaki-st15f.glb`), `ski_far.mjs` (the jetski from afar, after `ski.py`), `gull_bake.py` (Blender's `bpy`), `sound.py`. `play.cjs` rides and takes pictures headless, `xr.cjs` runs an emulated Quest 3 |

Controls: right fist, right trigger or W is the throttle; turn a fist, tilt a controller, the stick or A/D steers.

Budget, measured headless: 35 to about 100 draws and 140k to 248k triangles a view (Jane's 40k splats, two triangles each, included). The recordings (FSD50K / freesound),
textures and skies are CC0.

# The jetski race (WebGPU)

`createJetski(ctx)` in `index.js` is the module the shell runs; `index.html` is a page of its own for tests
(`?gpu=webgl`, `?time=day`, `?auto=1`, `?at=16.3`, `?scale=0.8`, `?ffr=1`, `?fps=1`, `?music=0`, `?splat=0`, `?steer=1.3`, `?assist=0.35`).

| File | What |
| --- | --- |
| `env.js` | light, sky, haze and tone mapping shared by every material (no post pass) |
| `land.js`, `plants.js`, `props.js` | the baked landscape in two levels of detail, leaves and palms, ramps, huts, buoys, gates |
| `water.js`, `wake.js` | swell the CPU repeats exactly, refraction, caustics, cliff reflections; the simulated wake |
| `course.js`, `craft.js` | the lap, collision map, racing line; hull physics, impacts, the rider that drives Jane |
| `models.js`, `hands.js`, `bills.js`, `spray.js` | jetskis and Jane, hands, bills and gulls, spray |
| `controls.js`, `hud.js`, `back-button.js`, `sfx.js` | input, interface, sound |
| `tools/` | how `assets/jetski/` is made, in order: `world_gen.py`, `simplify.mjs`, `bake.py`, `pack.mjs`, `place.py`; `foliage.py`, `props.py`, `ski.py`, `gull_bake.py` (Blender's `bpy`), `sea_gen.py`, `sky_prep.py`, `sound.py`. `play.cjs` rides and takes pictures headless, `xr.cjs` runs an emulated Quest 3 |

Controls: right fist, right trigger or W is the throttle; turn a fist, tilt a controller, the stick or A/D steers; leaning helps.
Boost: lift and squeeze the left index finger, left trigger, or Shift.

Budget, measured headless: 32 to 97 draws and 86k to 256k triangles a view, 16 MB of assets. The recordings (FSD50K / freesound),
textures and skies are CC0.

# $100,000 · Crispy J — WebGPU rebuild

The next version of the "$100,000" musical experience, rebuilt on WebGPU and
meant for its own domain (rubyspot.xyz; add a `CNAME` file only once the
domain's DNS points at GitHub Pages, or github.io redirects to a dead domain). The Devpost entry stays
as submitted at https://rubyspot.github.io/-100-000/ (repo `Rubyspot/-100-000`).

## Stack

- **three.js r187 `WebGPURenderer`** (`vendor/three/`). It runs WebXR on
  WebGPU through `XRGPUBinding` (the session needs the `webgpu` feature), and
  falls back to its WebGL2 backend from the same code.
- **Spark Radix 0.0.2** (`vendor/radix/`, World Labs, MIT): WebGPU Gaussian
  splat renderer. On WebGPU it projects and sorts every splat on the GPU each
  frame, once for both eyes in XR. On WebGL2 it sorts on a worker. Reads PLY,
  SPZ, RAD and RDX (not SOG: the old build's `.sog` files are converted with
  `npx @playcanvas/splat-transform in.sog out.spz`, same axes).
- No build step: static files and an import map, like the old build.

`src/backend.js` picks the backend: WebGPU when the browser has it and, on a
headset, when WebXR has it too (`XRGPUBinding`); otherwise WebGL2.
`?gpu=webgpu` / `?gpu=webgl` force one.

## What's here (milestone 1)

- Start card, Enter VR (or preview on a flat screen: drag to look, WASD).
- The room scan (400k) and splat Jane (sing, surf, heart), placed as in the
  submitted build. Grip / `J`: next pose.
- **Money rain** (`src/money-rain.js`): 12,000 $100 bills (3,000 on WebGL2)
  simulated by a compute shader, fluttering down and piling on the floor.
  Trigger / `R` toggles. `?bills=N`, `?pile=1` (they stay), `?rain=0`.
- HUD: backend, fps, splats, bills.

## Test options (splat count and frame rate)

Every option is a URL parameter and a menu on the start card, which also
shows a link to copy. `src/options.js` has the tables.

| key | values | default |
| --- | --- | --- |
| `splats` | `s` 0.3M, `m` 0.55M (submitted build), `l` 1M, `xl` 1.5M, `xxl` 2.3M, `max` 5M | `m` |
| `hz` | 72, 80, 90, 120 (target refresh rate in the headset) | 72 |
| `fb` | 0.5 to 1.2 (render resolution) | 0.8 |
| `ffr` | 0, 0.5, 1 (fixed foveation) | 1 |
| `gpu` | auto, webgpu, webgl | auto |
| `bills` | 0, auto, 3000, 12000, 30000 | auto |
| `stddev` | 2, 2.4, 2.83 (splat size cut-off) | 2.4 |
| `multiview` | 0, 1 (WebGL2 only) | 0 |

`?room=` (200, 400, 800, 1200, 2000, full) and `?jane=` (100, 150, 200, 300,
full) override a preset's parts. In the headset a board left of Jane shows fps,
late frames, frame and CPU time, splat counts and settings. A/X: next splat
preset (loaded in place), B/Y: next refresh rate, thumbstick press: next
foveation level, trigger: money rain, grip: Jane's next pose.

Room files are cut from Ilia's "Room splat.sog" (4,383,834 splats) with
splat-transform 3.13 on the CPU (`-g cpu`): 2M uniform (`-d`), 800k and 1.2M
adaptive (`--decimate-adaptive`) from the 2M, 200k and 400k the submitted
build's. All without SH (`-H 0`), like the submitted build's files.

## Roadmap

1. Port the opening: mixed-reality start, the falling bill, seagull, portal, flight, Jane's pose chain with a GPU particle swirl (a Radix modifier in TSL).
2. 180 video (8K) with the video controls centered (post-Dec-11 todo).
3. Jetski race, with Jane's jetski pink (post-Dec-11 todo); GPU water, wake and spray.
4. Denser splats now that sorting is on the GPU (room 1M+, Jane 300k+), measured on Quest 3.

## Testing

`python3 -m http.server 8124` here, then `node tests/shot.cjs "" out.png` or
`node tests/sim.cjs` (Playwright; headless WebGPU needs
`--enable-unsafe-webgpu --enable-features=Vulkan --use-vulkan=swiftshader --use-angle=vulkan`).

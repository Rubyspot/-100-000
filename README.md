# $100,000 · Crispy J — WebGPU rebuild

The next version of the "$100,000" musical experience, rebuilt on WebGPU and
served on its own domain (rubyspot.xyz, see `CNAME`). The Devpost entry stays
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

## Roadmap

1. Port the opening: mixed-reality start, the falling bill, seagull, portal, flight, Jane's pose chain with a GPU particle swirl (a Radix modifier in TSL).
2. 180 video (8K) with the video controls centered (post-Dec-11 todo).
3. Jetski race, with Jane's jetski pink (post-Dec-11 todo); GPU water, wake and spray.
4. Denser splats now that sorting is on the GPU (room 1M+, Jane 300k+), measured on Quest 3.

## Testing

`python3 -m http.server 8124` here, then `node tests/shot.cjs "" out.png` or
`node tests/sim.cjs` (Playwright; headless WebGPU needs
`--enable-unsafe-webgpu --enable-features=Vulkan --use-vulkan=swiftshader --use-angle=vulkan`).

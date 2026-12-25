# Shared water (jetski and surf)

`createWater()` gives one opaque mesh of photoreal tropical water and a CPU
twin of its surface. Test page: `webgpu/water.html` (a lagoon made from noise;
`?view=shore|boat|reef|deep|under|top|buoy`, `?sea=calm|lagoon|choppy|swell`,
`?quality=quest|high`, `?gpu=webgl`, `?time=12` stops the clock).

```js
import { createWater, SEA } from '../water/index.js';

const water = createWater({
  renderer,
  quality: 'quest',                 // 'quest': 8 waves, 23k vertices; 'high': 12 waves, 49k vertices
  waves: SEA.lagoon,                // or { swells: [{ dir: [x, z], length, height, steepness, speed?, phase? }], chop: { wind, dir, scale? } }
  level: 0,                         // still-water height (m)
  seabed: { height, albedo, rect: [minX, minZ, maxX, maxZ], heightRange: [minY, maxY] },
  calm: { map, rect, js? },         // R 0..1: how much swell (canals, near shore)
  wake: { texture, rect, js? },     // world-space: R foam 0..1, G height (m); the game draws it
  sun: { direction, color, intensity },
  sky: { envMap, color, fogColor, fogDensity },   // envMap: equirect Texture or CubeTexture
  colors: { deep, shallow, foam },
  extraHeight: { node: (xz, time) => float, js: (x, z, t) => metres },  // e.g. a breaking wave
  extraColor: ({ position, p0, normal, view, depth, foam, squeeze, time }) => vec3,
  extent: 2500,                     // disc radius: keep camera.far past it
});
scene.add(water.mesh);

water.update(f);                    // every frame: f.time (s) and f.head (the camera)
water.heightAt(x, z, t?);           // surface y at world (x, z)
water.sample(x, z, t?, out?);       // { height, normal, velocity } for hulls and boards
water.depthAt(headOrVector3);       // metres under the surface (negative above)
water.setWaves(SEA.choppy, 4);      // new sea state, eased over 4 s
water.uniforms.fogColor.value.set(...); // time, sunDirection, sunColor, skyColor, fogColor, fogDensity,
                                    // deep, shallow, foam, absorb, detail, crestFoam, sss, seabedRange, level
water.nodes.caustics(positionWorld); // float caustic light, for the game's seabed and underwater materials
water.stats;                        // { vertices, triangles, waves }
water.dispose();
```

## How it draws

- **Swell**: a sum of Gerstner waves. The vertices carry the displacement; the
  normal and the crest foam are computed again per pixel from the same waves,
  so distant water keeps its shading after its geometry fades flat. Ripples are
  a tiling normal map made at start.
- **One opaque pass**, with no copy of the screen or depth (both break tiled
  rendering on Quest). The view ray is refracted into the seabed height map and
  the seabed colour is tinted by the water it crosses, with caustics. Sky and
  sun are mixed in by Fresnel. Foam appears on squeezed crests, in the wake and
  on the shore. Sunlight shows through wave tops, with fog by distance.
- **Geometry**: a disc round the camera, a few cm between vertices near it and
  metres far away. It follows the head in 0.5 m steps. A wave fades out of the
  geometry where fewer than 8 vertices fall on one wavelength.
- **From below** (after a surf wipeout) it draws its underside: the sky through
  Snell's window, and the water's blue outside it.

## What the game does

- `heightAt`/`sample` match the drawn surface near the camera exactly. Far from
  the camera the drawn geometry drops short waves, so they differ by a few cm.
- The seabed height texture is sampled with filtering: use `RedFormat` with
  `HalfFloatType` (or 8-bit if a coarse depth is enough). The calm map needs CPU
  data for `heightAt`: a `DataTexture`, or pass `calm.js`. The wake is usually
  a render target: pass `wake.js` if its height should move hulls.
- The water does not draw the seabed mesh: above water it only refracts into
  the height map. Draw your own terrain (it shows above water and when the
  camera is under). Add `water.nodes.caustics(positionWorld)` to it as emissive
  light below the surface (see `demo.js`).
- Under water: set `scene.fog`, `scene.background`, `water.uniforms.fogColor`
  and `fogDensity` to the water colour (see `demo.js`, `underwater()`).
- Budget on Quest 3: one draw, about 45k triangles, aimed at 3 ms or less of GPU
  at 0.8 resolution with foveation. This is not yet measured on a headset.

// The sea: clear turquoise water over the swell the jetskis ride. A Gerstner
// swell on a camera-following polar grid carries ripples of a real wind sea.
// You look into the water: its colour comes from the way the light takes
// through it, thin crests light up from behind, milky streaks of air drift
// under the surface where waves have broken, the ripples focus the sun into a
// moving net on the sand, and lacy foam stays behind on the water when a
// crest runs on. Rough water mirrors less sky at a low angle than a calm pond,
// so the colour carries far out. The pictures it reads are computed by
// tools/water_maps.py. Depth, the cliffs' shadows and what stands around the
// water come from the world's water map. The same wave sum runs on the CPU, so
// the jetskis float, jump and land on the surface you see.
// (ocean-classic.js is the sea before this one: ?water=classic.)
import * as THREE from 'three';
import { SKY_SAMPLE_GLSL } from './sky.js';

const WAVES = [ // direction (deg), wavelength (m), amplitude (m), steepness
  [25, 62, 0.50, 0.10],
  [-12, 37, 0.42, 0.15],
  [62, 23, 0.20, 0.13],
  [-58, 14.5, 0.10, 0.12],
  [112, 9, 0.05, 0.10],
  [-145, 5.5, 0.026, 0.08],
  [165, 3.4, 0.013, 0.06],
].map(([deg, L, A, steep]) => {
  const a = THREE.MathUtils.degToRad(deg), k = (2 * Math.PI) / L;
  return { dx: Math.cos(a), dz: Math.sin(a), k, w: Math.sqrt(9.81 * k), A, steep, f0: L * 3.5, f1: L * 7 };
});

// ripples: RG slope, B height, 24 m across. foam: R sunlight on the sand,
// G foam lace, B milky streaks; G and B are spread evenly over 0..1.
export async function loadWaterTextures() {
  const loader = new THREE.TextureLoader();
  const [ripples, foam] = await Promise.all(['ripples.png', 'foam.png'].map((f) => loader.loadAsync(new URL('./assets/water/' + f, import.meta.url).href)));
  for (const t of [ripples, foam]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
  return { ripples, foam };
}

function makeGridGeometry() {
  const radii = [0];
  let r = 0, step = 0.5;
  while (r < 40) { r += step; radii.push(r); }
  while (r < 5200) { step *= 1.05; r += step; radii.push(r); }
  const SEG = 160;
  const verts = [0, 0, 0];
  for (let i = 1; i < radii.length; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      verts.push(Math.cos(a) * radii[i], 0, Math.sin(a) * radii[i]);
    }
  }
  const idx = [];
  const ring = (i, j) => 1 + (i - 1) * SEG + (j % SEG);
  for (let j = 0; j < SEG; j++) idx.push(0, ring(1, j + 1), ring(1, j));
  for (let i = 1; i < radii.length - 1; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = ring(i, j), b = ring(i, j + 1), c = ring(i + 1, j), d = ring(i + 1, j + 1);
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  return g;
}

const CALM_MIN = 0.25, CALM_D0 = 2.0, CALM_D1 = 30.0;

export function createOcean({ sky, landTexture, landBounds, landDist, textures }) {
  const uniforms = {
    ...sky.uniforms,
    time: { value: 0 },
    camPos: { value: new THREE.Vector3() },
    waveA: { value: WAVES.map((w) => new THREE.Vector4(w.dx, w.dz, w.k, w.w)) },
    waveB: { value: WAVES.map((w) => new THREE.Vector4(w.A, w.steep, w.f0, w.f1)) },
    rippleMap: { value: textures.ripples },
    foamMap: { value: textures.foam },
    landMap: { value: landTexture },
    landBounds: { value: landBounds }, // minX, minZ, size, metres per unit of distance
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      #define WAVES ${WAVES.length}
      uniform float time; uniform vec3 camPos;
      uniform vec4 waveA[WAVES]; uniform vec4 waveB[WAVES];
      uniform sampler2D landMap; uniform vec4 landBounds;
      varying vec3 vWorld; varying vec3 vNormal; varying float vCrest; varying float vFoam;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
        float dist = length(p.xz - camPos.xz);
        // Swell calms down in narrow water and near shores.
        vec2 luv = (p.xz - landBounds.xy) / landBounds.z;
        float ld = (luv.x > 0.0 && luv.x < 1.0 && luv.y > 0.0 && luv.y < 1.0) ? texture2D(landMap, luv).r * landBounds.w : 999.0;
        float calm = mix(${CALM_MIN.toFixed(3)}, 1.0, smoothstep(${CALM_D0.toFixed(1)}, ${CALM_D1.toFixed(1)}, ld));
        vec3 disp = vec3(0.0), n = vec3(0.0, 1.0, 0.0);
        float crest = 0.0;
        vec3 past = vec3(0.0); // the crest that stood here a moment ago, and before
        for (int i = 0; i < WAVES; i++) {
          vec4 a = waveA[i]; vec4 b = waveB[i];
          float fade = (1.0 - smoothstep(b.z, b.w, dist)) * calm;
          float amp = b.x * fade, st = b.y * fade;
          float ph = a.z * dot(a.xy, p.xz) - a.w * time;
          float c = cos(ph), s = sin(ph);
          disp.xz += a.xy * (st / a.z) * c;
          disp.y += amp * s;
          n.xz -= a.xy * a.z * amp * c;
          n.y -= st * s;
          crest += st * s;
          if (i < 5) past += st * sin(ph + a.w * vec3(0.7, 1.5, 2.6));
        }
        p += disp;
        vWorld = p; vNormal = n; vCrest = crest;
        vec4 broke = smoothstep(0.34, 0.68, vec4(crest, past)) * vec4(1.0, 0.8, 0.55, 0.32);
        vFoam = max(max(broke.x, broke.y), max(broke.z, broke.w));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: SKY_SAMPLE_GLSL + /* glsl */`
      uniform float time; uniform vec3 camPos;
      uniform sampler2D rippleMap; uniform sampler2D foamMap; uniform sampler2D landMap; uniform vec4 landBounds;
      uniform vec3 sunLight; uniform vec3 skyLight;
      varying vec3 vWorld; varying vec3 vNormal; varying float vCrest; varying float vFoam;

      vec4 landAt(vec2 xz) {
        vec2 uv = (xz - landBounds.xy) / landBounds.z;
        return (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) ? texture2D(landMap, uv) : vec4(1.0, 1.0, 1.0, 0.0);
      }

      void main() {
        vec3 toCam = camPos - vWorld;
        float dist = length(toCam);
        vec3 V = toCam / dist;
        vec2 p = vWorld.xz;
        float far = smoothstep(40.0, 600.0, dist);

        // Ripples: the same wind sea at three sizes, each running downwind as
        // fast as waves of its size do, so they cross and never repeat.
        const mat2 ra = mat2(0.921, 0.391, -0.391, 0.921), rb = mat2(0.839, -0.545, 0.545, 0.839);
        vec2 r1 = texture2D(rippleMap, p / 24.0 - vec2(0.070, 0.033) * time).rg - 0.5;
        vec2 r2 = texture2D(rippleMap, ra * p / 7.3 - vec2(0.150, 0.026) * time).rg - 0.5;
        vec2 r3 = texture2D(rippleMap, rb * p / 83.0 - vec2(0.030, 0.040) * time).rg - 0.5;
        vec2 slope = r1 * 0.72 + (r2 * ra) * 0.36 + (r3 * rb) * 0.80;
        vec3 N = normalize(vNormal + vec3(-slope.x, 0.0, -slope.y));

        vec4 lm = landAt(p);
        float land = lm.r * landBounds.w;  // metres to the shore
        float sun = lm.b;                  // 1 in sunlight, 0 in a cliff's shadow
        float cover = lm.a;                // how high the land stands around

        // How much is mirrored. Up close every ripple counts for itself; far
        // off they are smaller than a pixel and the rough sea mirrors less.
        float ndv = dot(normalize(vNormal + vec3(-slope.x, 0.0, -slope.y) * mix(0.75, 0.40, smoothstep(6.0, 60.0, dist))), V);
        ndv = 0.5 * (ndv + sqrt(ndv * ndv + 0.022)); // no hard edge where a ripple turns away
        float F = 0.02 + 0.98 * mix(pow(max(1.0 - ndv, 0.0), 5.0), pow(max(1.0 - ndv, 0.0), 3.8) * 0.50, 0.55 + 0.45 * far);

        // Under the surface: the view bends down, and wobbles with the ripples.
        float cosI = max(V.y, 0.04);
        float sinR = sqrt(1.0 - cosI * cosI) / 1.33;
        float cosR = sqrt(1.0 - sinR * sinR);
        vec2 away = -normalize(V.xz + vec2(1e-5));
        float deep0 = lm.g * 16.0;
        vec2 bed = p + away * deep0 * (sinR / cosR) + N.xz * deep0 * 0.6;
        float depth = landAt(bed).g * 16.0;

        // The light down there: what the sky and the low sun send in.
        vec3 lit = skyLight * vec3(0.62, 0.86, 0.80) + sunLight * vec3(0.16, 0.30, 0.42) * (0.25 + 0.75 * sun);

        // The sand, with the net of sunlight the ripples throw on it.
        vec4 b1 = texture2D(foamMap, bed / 13.0 + vec2(0.013, 0.021) * time);
        float net = min(b1.r, texture2D(foamMap, ra * bed / 10.5 - vec2(0.022, 0.009) * time).r) * 5.0;
        float focus = smoothstep(0.1, 1.2, depth) * (1.0 - smoothstep(5.0, 11.0, depth)) * (1.0 - smoothstep(30.0, 110.0, dist));
        vec3 bedCol = vec3(0.86, 0.80, 0.63) * (1.0 + (net * 1.5 - 0.75) * focus * (0.35 + 0.65 * sun));
        float path = depth * (1.0 + 1.0 / max(cosR, 0.4));
        vec3 T = exp(-vec3(0.62, 0.115, 0.13) * path);

        // The water's own colour. A steep face turned to you is a window into
        // the wave: the light has come only a little way through it.
        float lift = smoothstep(-0.30, 0.42, vCrest + slope.x * 0.12);
        float window = clamp(dot(normalize(vNormal + vec3(-slope.x, 0.0, -slope.y) * 0.6), V) * 1.6 - V.y * 1.2, 0.0, 1.0);
        vec3 deepCol = mix(vec3(0.003, 0.036, 0.095), vec3(0.012, 0.205, 0.245), lift * (0.45 + 0.55 * window));
        vec3 body = bedCol * T + deepCol * (1.0 - T);

        // Air the breaking waves have beaten into it: milky streaks a little
        // way down, so they slide against the surface as you pass.
        vec2 under = p + away * 0.9 * (sinR / cosR) + N.xz * 0.9;
        vec2 drift = vec2(0.010, 0.006) * time;
        float m1 = texture2D(foamMap, under / 31.0 + drift).b;
        vec4 f1 = texture2D(foamMap, p / 9.0 + N.xz * 0.06 + drift * 0.6); // milk near the surface, and the foam on it
        float m2 = f1.b;
        float shoal = (1.0 - smoothstep(1.0, 9.0, land));
        float air = clamp(vFoam * 0.9 + shoal * 0.4 + 0.10 + lift * 0.22, 0.0, 1.0);
        float milk = smoothstep(0.98 - air * 0.85, 1.55 - air * 0.60, m1 * 0.72 + m2 * 0.38) * (1.0 - 0.75 * far);
        body = mix(body, vec3(0.095, 0.54, 0.52), milk * 0.58);
        body *= lit;

        // Light through the crests that stand between you and the sun, and a
        // little of it through every thin crest.
        vec3 Lh = normalize(vec3(sunDir.x, 0.0, sunDir.z));
        float toward = pow(max(dot(-V, Lh), 0.0), 3.0);
        float thin = smoothstep(0.45, 1.05, lift + (m1 - 0.5) * 0.25) * (0.35 + 0.65 * window);
        body += vec3(0.030, 0.50, 0.42) * (sunColor * vec3(0.8, 1.15, 1.7)) * (toward * 0.85 + 0.20) * thin * 0.62 * (0.2 + 0.8 * sun);

        // Reflection: sky, or the rock and trees that stand around the water.
        vec3 R = reflect(-V, N);
        R.y = abs(R.y) + 0.03 + 0.09 * far;
        R = normalize(R);
        vec4 refl = skySample(R);
        float horizon = cover * 1.3;
        float landRefl = (1.0 - smoothstep(horizon - 0.14, horizon + 0.1, R.y)) * smoothstep(0.03, 0.2, cover);
        vec3 rockRefl = mix(vec3(0.16, 0.22, 0.13), vec3(0.44, 0.42, 0.36), smoothstep(0.05, 0.6, R.y)) * (skyLight * 1.1 + sunLight * 0.3 * sun);
        vec3 col = mix(body, mix(refl.rgb * 0.9, rockRefl, landRefl), F);

        // Sun glitter: sharp sparks near you, a broad road of them far off.
        vec3 Hh = normalize(V + sunDir);
        float nh = max(dot(N, Hh), 0.0);
        float spec = pow(nh, mix(1400.0, 420.0, far)) * mix(40.0, 14.0, far) + pow(nh, mix(160.0, 80.0, far)) * 1.4;
        col += sunColor * spec * sun * (1.0 - refl.a * 0.8) * (1.0 - landRefl * 0.7);

        // Foam: it breaks on the crests, thins to lace where they have been,
        // and washes along the shore.
        float l1 = f1.g;

        float shore = 1.0 - smoothstep(0.1, 1.5, land);
        float wash = smoothstep(0.35, 0.85, 0.5 + 0.5 * sin(land * 1.6 - time * 1.5) + l1 * 0.5 - 0.25);
        float share = clamp(vFoam * (0.34 + 0.9 * r3.r + 0.34 * m1) + shore * (0.35 + 0.65 * wash) + (1.0 - smoothstep(0.8, 6.0, land)) * wash * 0.30, 0.0, 0.92);
        float lace = mix(l1 * 0.62 + texture2D(foamMap, rb * p / 3.1 + N.xz * 0.08).g * 0.38, l1, smoothstep(25.0, 80.0, dist));
        float foam = smoothstep(1.0 - share, 1.22 - share * 0.75, lace) * smoothstep(0.02, 0.15, share);
        vec3 foamLit = vec3(0.50, 0.50, 0.60) * dot(skyLight, vec3(0.9)) + sunLight * 0.42 * sun;
        col = mix(col, foamLit * mix(vec3(0.62, 0.92, 0.90), vec3(1.0), smoothstep(0.15, 0.8, foam)), foam * 0.94);

        col = applyHaze(col, dist, -V);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  const mesh = new THREE.Mesh(makeGridGeometry(), material);
  mesh.frustumCulled = false;

  // CPU wave sum. Heights are relative to the camera, matching the faded
  // waves that are drawn.
  const cam = new THREE.Vector2();
  const d = { x: 0, y: 0, z: 0 };
  let calm = 1;
  function displacement(x, z, t) {
    d.x = d.y = d.z = 0;
    const dist = Math.hypot(x - cam.x, z - cam.y);
    for (const w of WAVES) {
      const fade = (1 - THREE.MathUtils.smoothstep(dist, w.f0, w.f1)) * calm;
      if (fade <= 0) continue;
      const ph = w.k * (w.dx * x + w.dz * z) - w.w * t;
      const c = Math.cos(ph), s = Math.sin(ph);
      const h = (w.steep * fade) / w.k;
      d.x += w.dx * h * c;
      d.z += w.dz * h * c;
      d.y += w.A * fade * s;
    }
    return d;
  }
  function heightAt(x, z, t) {
    // Undo the horizontal Gerstner shift with two fixed-point steps.
    calm = landDist ? CALM_MIN + (1 - CALM_MIN) * THREE.MathUtils.smoothstep(Math.min(40, landDist(x, z)), CALM_D0, CALM_D1) : 1;
    let px = x, pz = z;
    for (let i = 0; i < 2; i++) {
      displacement(px, pz, t);
      px = x - d.x; pz = z - d.z;
    }
    return displacement(px, pz, t).y;
  }

  return {
    mesh, uniforms, detail: textures.foam, lace: 'g', heightAt,
    update(camPos, t) {
      cam.set(camPos.x, camPos.z);
      mesh.position.set(Math.round(camPos.x / 0.5) * 0.5, 0, Math.round(camPos.z / 0.5) * 0.5);
      uniforms.camPos.value.copy(camPos);
      uniforms.time.value = t;
    },
  };
}

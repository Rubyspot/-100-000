// Jane's house for rubyspot.xyz: the room, the 360 view and Jane herself, as
// one group for the opening's scene. GENERATED from the tested house page
// (WebXR/test72.html in the Unreal project) by Scripts/webxr_build/site; the
// surface shader carries its own lights and tone mapping, so nothing here
// depends on (or changes) the lights and renderer settings of the other scenes.
//
//   const house = await createHouse({ renderer, camera, rig });
//   scene.add(house.root); each frame: house.update(dt, headWorld)
//   house.jane: position(), appear(), chain(), hide(), talk(on), gesture(name), hit(ray)
//   house.move: { tick(dt, blocked), stop() }: teleport and walking in VR
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { IS_VISION_PRO } from '../device.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const JANE_AT = new THREE.Vector3(-1.65, 0, -1.7), START = new THREE.Vector3(-0.827, 0, 0.977); // beside the red table; where the flight ends, straight in through the open doorway, facing her

export async function createHouse({ renderer, camera, rig, onProgress = () => {} }) {
const A = new URL('./assets/', import.meta.url).href, Q = new URLSearchParams(), LITE = true, QUICK = true, FX = false, ENV = 0.9;
const JANE_YAW = THREE.MathUtils.degToRad(5), PANO_YAW = THREE.MathUtils.degToRad(114), SAND_Y = -1.25;
const SOLE = { stand: 0.006, shaka: 0.045, heart: 0.041, sing: 0.041, dance: -0.008, talk1: 0.008, talk2: 0.007, talk3: 0.009, talk4: 0.005, talk5: 0.007, talk6: 0.008, chat1: 0.009, chat2: 0.008, warrior2: 0.008, mountain: 0.008, stretch: 0.008, namaste: 0.008 }; // how far each pose has to move for the soles to rest on the carpet
const scene = new THREE.Group(); scene.name = 'house';
const got = {}, size = {};
const tick = (name, e) => { got[name] = e.loaded; size[name] = e.total || e.loaded; const s = (o) => Object.values(o).reduce((a, b) => a + b, 0); onProgress(s(got) / Math.max(1, s(size))); };
const packed = name => fetch(`${A}${name}.json`).then(r => { if (!r.ok) throw new Error(name + ' ' + r.status); return r.json(); }).then(j => { const t = atob(j.data), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u.buffer; });   // binary data as base64 (Scripts/webxr_build/pack_json.py)
const grid = await packed('house_grid').then(b => {
  const n = new DataView(b).getUint32(0, true), g = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), u = new Uint8Array(b, 4 + n), a = g.an[0] * g.an[1] * g.an[2], f = g.n[0] * g.n[2];
  g.ao = u.slice(0, a); g.floor = u.slice(a, a + f); g.solid = u.slice(a + f); return g;
});
const aoTex = new THREE.Data3DTexture(grid.ao, ...grid.an);
aoTex.format = THREE.RedFormat; aoTex.minFilter = aoTex.magFilter = THREE.LinearFilter; aoTex.unpackAlignment = 1; aoTex.needsUpdate = true;
const aoU = { uAO: { value: aoTex }, uAOo: { value: new THREE.Vector3(...grid.o) }, uAOs: { value: new THREE.Vector3(...grid.an).multiplyScalar(grid.ah) }, uAOk: { value: 1 } };

const pano = await new THREE.TextureLoader().loadAsync(new URL('../assets/outside.jpg', import.meta.url).href);
pano.mapping = THREE.EquirectangularReflectionMapping; pano.colorSpace = THREE.SRGBColorSpace; pano.anisotropy = 4;
const pmrem = new THREE.PMREMGenerator(renderer), envMap = pmrem.fromEquirectangular(pano).texture; pmrem.dispose();
{ const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, uniforms: { p: { value: pano }, turn: { value: new THREE.Vector2(Math.cos(PANO_YAW), Math.sin(PANO_YAW)) } },
    vertexShader: 'varying vec3 d; void main() { d = position; vec4 q = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ); gl_Position = q.xyww; }',
    fragmentShader: `uniform sampler2D p; uniform vec2 turn; varying vec3 d; void main() { vec3 n = normalize( d ); n.xz = vec2( turn.x * n.x - turn.y * n.z, turn.y * n.x + turn.x * n.z );
      gl_FragColor = textureLod( p, vec2( atan( n.z, n.x ) * 0.15915494 + 0.5, asin( clamp( n.y, -1.0, 1.0 ) ) * 0.31830989 + 0.5 ), 0.0 );
      #include <colorspace_fragment>
    }` });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), m); sky.frustumCulled = false; sky.renderOrder = 50; sky.name = 'sky'; scene.add(sky);
}
const quickU = { uSH: { value: null }, uPano: { value: pano }, uPanoTurn: { value: new THREE.Vector2(Math.cos(PANO_YAW), Math.sin(PANO_YAW)) }, uPanoK: { value: new THREE.Vector3(10.3, ENV, 1) } };
// the small props mirror the room itself (Scripts/webxr_build/room.js), not the sky outside
const roomTex = await new THREE.TextureLoader().loadAsync(A + 'room_mirror.jpg');
if (roomTex) { roomTex.colorSpace = THREE.SRGBColorSpace; roomTex.wrapS = THREE.RepeatWrapping; roomTex.minFilter = THREE.LinearMipmapLinearFilter; }
const roomU = { uPano: { value: roomTex }, uPanoTurn: { value: new THREE.Vector2(1, 0) }, uPanoK: { value: new THREE.Vector3(7.7, 1, 0) } };
if (QUICK) {                                              // cosine-filtered ambient light of the 360 picture, as spherical harmonics
  const W = 64, H = 32, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(pano.image, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data, sh = Array.from({ length: 9 }, () => new THREE.Vector3()), k = new THREE.Color(), cs = Math.cos(PANO_YAW), sn = Math.sin(PANO_YAW);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const la = (0.5 - (j + 0.5) / H) * Math.PI, lo = ((i + 0.5) / W - 0.5) * 2 * Math.PI, X = Math.cos(la) * Math.cos(lo), y = Math.sin(la), Z = Math.cos(la) * Math.sin(lo), x = cs * X + sn * Z, z = -sn * X + cs * Z;
    const w = Math.cos(la) * (Math.PI / H) * (2 * Math.PI / W), o = (j * W + i) * 4; k.setRGB(px[o] / 255, px[o + 1] / 255, px[o + 2] / 255, THREE.SRGBColorSpace);
    [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)].forEach((b, n) => { sh[n].x += k.r * b * w; sh[n].y += k.g * b * w; sh[n].z += k.b * b * w; });
  }
  [0.282095, 0.488603 * 2 / 3, 0.488603 * 2 / 3, 0.488603 * 2 / 3, 1.092548 / 4, 1.092548 / 4, 0.315392 / 4, 1.092548 / 4, 0.546274 / 4].forEach((b, n) => sh[n].multiplyScalar(b * ENV));
  quickU.uSH.value = sh;
}

const QUICK_HEAD = `
#define QUICK
varying vec3 vViewPosition; uniform vec3 diffuse, emissive; uniform float roughness, metalness, opacity;
uniform vec3 uSH[ 9 ]; uniform sampler2D uPano; uniform vec2 uPanoTurn; uniform vec3 uPanoK; varying vec3 vWp;
const vec3 LAMP_P[ 3 ] = vec3[ 3 ]( vec3( 0.0, 2.7, -0.3 ), vec3( -4.3, 2.7, -0.3 ), vec3( 4.3, 2.7, -0.3 ) );
const vec3 LAMP_C[ 3 ] = vec3[ 3 ]( vec3( 9.00000, 5.80032, 3.16379 ), vec3( 6.00000, 2.87592, 1.12692 ), vec3( 6.00000, 2.87592, 1.12692 ) );
const vec3 H_SKY = vec3( 0.80000, 0.60842, 0.44161 ), H_GND = vec3( 0.20332, 0.11530, 0.05782 );
vec4 houseTone( vec4 o ) {                                 // grade + Khronos neutral tone mapping, done here so the renderer's own setting (the race's) stays out of it
  vec3 c = o.rgb; float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = max( mix( vec3( l ), c, 1.12 ), 0.0 ); c *= mix( 0.88, 1.06, smoothstep( 0.0, 0.55, l ) ); c *= mix( vec3( 0.97, 0.99, 1.04 ), vec3( 1.03, 1.0, 0.95 ), smoothstep( 0.05, 0.7, l ) );
  float x = min( c.r, min( c.g, c.b ) ); c -= x < 0.08 ? x - 6.25 * x * x : 0.04; float peak = max( c.r, max( c.g, c.b ) ); if ( peak < 0.76 ) return vec4( c, o.a );
  float np = 1.0 - 0.0576 / ( peak - 0.52 ); c *= np / peak; return vec4( mix( c, vec3( np ), 1.0 - 1.0 / ( 0.15 * ( peak - np ) + 1.0 ) ), o.a ); }
#include <common>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphatest_pars_fragment>
#include <emissivemap_pars_fragment>
#include <normal_pars_fragment>
#include <normalmap_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
vec3 quickAmbient( vec3 n ) { return max( uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * ( n.x * n.y ) + uSH[5] * ( n.y * n.z ) + uSH[6] * ( 3.0 * n.z * n.z - 1.0 ) + uSH[7] * ( n.x * n.z ) + uSH[8] * ( n.x * n.x - n.y * n.y ), 0.0 ); }
vec3 quickMirror( vec3 d, float rough ) { d.xz = vec2( uPanoTurn.x * d.x - uPanoTurn.y * d.z, uPanoTurn.y * d.x + uPanoTurn.x * d.z );
  return textureLod( uPano, vec2( atan( d.z, d.x ) * RECIPROCAL_PI2 + 0.5, asin( clamp( d.y, -1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5 ), clamp( uPanoK.x + 2.0 * log2( rough + 0.02 ), 0.0, 9.5 ) ).rgb * uPanoK.y; }
void quickLight( vec3 L, vec3 color, vec3 N, vec3 V, float a2, float k, inout vec3 dif, inout vec3 spe ) {   // Lambert + GGX with the short visibility term
  float nl = dot( N, L ), lv = 1.0 + dot( L, V ), q = max( nl + dot( N, V ), 0.0 ), d = min( q * q / max( 2.0 * lv, 1e-5 ), 1.0 ) * ( a2 - 1.0 ) + 1.0; vec3 e = color * saturate( nl );
  dif += e; spe += e * ( a2 / ( d * d * max( 0.1, 0.5 * lv ) * k ) ); }
`;
const QUICK_MAIN = `
void main() {
  vec4 diffuseColor = vec4( diffuse, opacity ); vec3 totalEmissiveRadiance = emissive;
  #include <map_fragment>
  #include <color_fragment>
  #include <alphatest_fragment>
  #include <roughnessmap_fragment>
  #include <metalnessmap_fragment>
  #include <normal_fragment_begin>
  #include <normal_fragment_maps>
  #include <emissivemap_fragment>
  vec3 V = normalize( vViewPosition ), Nw = inverseTransformDirection( normal, viewMatrix ), Vw = inverseTransformDirection( V, viewMatrix );
  vec3 bend = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );      // tight curves: wider highlights, no sparkle
  float rough = min( max( roughnessFactor, 0.0525 ) + max( max( bend.x, bend.y ), bend.z ), 1.0 ), a = rough * rough, a2 = a * a, nv = saturate( dot( normal, V ) ), k = ( a * 4.0 + 2.0 ) * PI;
  vec3 base = diffuseColor.rgb * ( 1.0 - metalnessFactor ), f0 = mix( vec3( 0.04 ), diffuseColor.rgb, metalnessFactor ), dif = vec3( 0.0 ), spe = vec3( 0.0 ), lamp;
  for ( int i = 0; i < 3; i ++ ) { lamp = LAMP_P[ i ] - vWp; float d2 = dot( lamp, lamp ), q = d2 / 81.0, f = saturate( 1.0 - q * q ); quickLight( lamp * inversesqrt( d2 ), LAMP_C[ i ] * ( f * f / max( d2, 0.01 ) ), Nw, Vw, a2, k, dif, spe ); }
  { float lit = 1.0;
    lit = smoothstep( 2.3, 2.9, vAoP.z ); dif += vec3( 3.2, 2.294, 1.462 ) * lit * saturate( dot( Nw, vec3( -0.6106, 0.2850, 0.7463 ) ) ); }
  vec3 g = ( vAoP + inverseTransformDirection( nonPerturbedNormal, viewMatrix ) * 0.11 - uAOo ) / uAOs;
  float open = all( greaterThan( g, vec3( 0.0 ) ) ) && all( lessThan( g, vec3( 1.0 ) ) ) ? smoothstep( 0.18, 0.78, texture( uAO, g ).r ) : 1.0;
  vec3 shade = mix( vec3( 1.0 ), mix( vec3( 0.34, 0.25, 0.2 ), vec3( 1.0 ), open ), uAOk );
  vec3 Rw = reflect( - Vw, Nw );
  vec4 r4 = rough * vec4( -1.0, -0.0275, -0.572, 0.022 ) + vec4( 1.0, 0.0425, 1.04, -0.04 ); float a004 = min( r4.x * r4.x, exp2( -9.28 * nv ) ) * r4.x + r4.y; vec2 ab = vec2( -1.04, 1.04 ) * a004 + r4.zw;
  vec3 hemi = mix( H_GND, H_SKY, 0.5 * Nw.y + 0.5 ), mirror = quickMirror( normalize( mix( Rw, Nw, a * a ) ), rough ) + mix( H_GND, H_SKY, 0.5 * Rw.y + 0.5 ) * RECIPROCAL_PI * uPanoK.z;
  vec3 outgoingLight = base * ( dif * RECIPROCAL_PI * mix( vec3( 1.0 ), shade, 0.45 ) + ( hemi * RECIPROCAL_PI + quickAmbient( Nw ) ) * shade ) + f0 * spe + mirror * ( f0 * ab.x + ab.y ) * shade + totalEmissiveRadiance;
  #include <opaque_fragment>
  gl_FragColor = houseTone( gl_FragColor );
  #include <colorspace_fragment>
}`;

const KEY = `const vec3 KEY_P = vec3( -0.75, 2.65, 0.9 ), KEY_D = normalize( vec3( 0.9, 1.4, 2.6 ) ), KEY_C = vec3( 16.0, 14.04, 12.08 );\n`;   // Jane's key light, from the viewer's side
const oneMap = m => !!m.metalnessMap && m.metalnessMap === m.roughnessMap;
const VERT = v => 'varying vec3 vWp;\n' + v.replace('#include <project_vertex>', '#include <project_vertex>\n\tvWp = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
function occluded(m) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    prev?.call(m, s, r); Object.assign(s.uniforms, aoU, quickU, m.name === 'props' ? roomU : null); s.vertexShader = VERT(s.vertexShader);
    let main = QUICK_MAIN.replaceAll('vAoP', 'vWp'), head = 'uniform sampler3D uAO; uniform vec3 uAOo, uAOs; uniform float uAOk;\n' + QUICK_HEAD;
    if (m.name === 'plain') { head += 'varying vec2 vRM;\n'; main = main.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRM.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y;'); }
    if (m.name === 'sand') { head += '#include <alphamap_pars_fragment>\n'; main = main.replace('#include <alphatest_fragment>', 'diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv / 90.0 ).g;').replace(/    lit = smoothstep[^\n]*\n/, '  }\n'); }
    if (oneMap(m)) main = main.replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * texelRoughness.b;'); // both are in one picture: read it once
    s.fragmentShader = head + main;
  };
  m.customProgramCacheKey = () => key + 'house' + (m.name === 'plain' || m.name === 'sand' ? m.name : '') + (oneMap(m) ? 'one' : '');
}

function canvasTex(n, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  draw(c.getContext('2d'), n);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
let seed = 7;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const sandMap = canvasTex(512, (g, n) => {
  const img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) { const v = 185 + (rnd() - 0.5) * 46; img.data.set([v + 18, v - 4, v - 52, 255], i * 4); }
  g.putImageData(img, 0, 0);
});
sandMap.repeat.set(90, 90);
const sandFade = canvasTex(256, (g, n) => {
  const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  r.addColorStop(0, '#fff'); r.addColorStop(0.62, '#fff'); r.addColorStop(1, '#000');
  g.fillStyle = r; g.fillRect(0, 0, n, n);
}, false);
sandFade.wrapS = sandFade.wrapT = THREE.ClampToEdgeWrapping;
const sandMat = new THREE.MeshStandardMaterial({ color: 0xd9b48a, map: sandMap, roughness: 0.95, transparent: true, alphaMap: sandFade, depthWrite: true });
sandMat.name = 'sand'; occluded(sandMat);
const sand = new THREE.Mesh(new THREE.CircleGeometry(75, 96).rotateX(-Math.PI / 2), sandMat);
sand.position.y = SAND_Y;
sand.receiveShadow = true;
sand.renderOrder = -1;
scene.add(sand);


const cell = (x, y, z) => { const { o, h, n } = grid, i = Math.floor((x - o[0]) / h), j = Math.floor((y - o[1]) / h), k = Math.floor((z - o[2]) / h); return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? -1 : i + n[0] * (j + n[1] * k); };
const solid = (x, y, z) => { const c = cell(x, y, z); return c >= 0 && (grid.solid[c >> 3] >> (c & 7) & 1) === 1; };
const shafts = new THREE.Group(); shafts.name = 'shafts';
const PROJ = [[-3.849, -1.884, 1], [-3.849, 1.374, 1], [-1.099, -1.942, -1], [-1.132, 1.375, 1], [1.638, -1.942, -1], [1.638, 1.317, -1], [3.665, -1.884, 1], [3.665, 1.375, 1]];   // lens x, z, side it is turned to
const beamTime = { value: 0 };
{
  const col = new THREE.Color(1.0, 0.76, 0.48), additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false };
  const mat = new THREE.ShaderMaterial({ ...additive, side: QUICK ? THREE.BackSide : THREE.DoubleSide, uniforms: { col: { value: col }, k: { value: FX ? 0.11 : QUICK ? 0.3 : 0.16 }, t: beamTime },
    vertexShader: `uniform float t; varying float vK; varying vec3 vN, vV;
      void main() { vec4 w = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -w.xyz; vec3 p = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * w;
        float d = 1. - uv.y, haze = .82 + .18 * sin(p.x * 5. + t * .35) * sin(p.y * 4. - t * .25) * sin(p.z * 5. + t * .3);      // d: 0 at the lens, 1 at the far end
        vK = haze * exp(-2.6 * d) * smoothstep(1., .55, d); }`,
    fragmentShader: `uniform vec3 col; uniform float k; varying float vK; varying vec3 vN, vV;
      void main() { float e = dot(vN, vV), v = dot(vV, vV); gl_FragColor = vec4(col * (k * vK * e * e / (dot(vN, vN) * v) * smoothstep(.0, .3, sqrt(v))), 1.); }` });
  const soft = canvasTex(64, (g, n) => { const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); r.addColorStop(0, '#fff'); r.addColorStop(0.18, 'rgba(255,255,255,.55)'); r.addColorStop(0.5, 'rgba(255,255,255,.12)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, n, n); });
  const glow = new THREE.SpriteMaterial({ ...additive, map: soft, color: col.clone().multiplyScalar(0.55) }), lens = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.9, 0.74), toneMapped: false, fog: false });
  const pool = new THREE.MeshBasicMaterial({ ...additive, map: soft, color: col.clone().multiplyScalar(0.2) });
  const dust = [], down = new THREE.Vector3(0, -1, 0), a = new THREE.Vector3(), T = Math.tan(0.17);
  for (const [x, z, s] of PROJ) {
    const dir = new THREE.Vector3(0.75 * s, -0.553, 0.364 * s).normalize(), top = new THREE.Vector3(x, 2.54, z).addScaledVector(dir, 0.012);
    let L = 0.35; while (L < 6 && !solid(a.copy(top).addScaledVector(dir, L).x, a.y, a.z) && a.y > 0) L += 0.05;
    const r0 = 0.055, g = new THREE.CylinderGeometry(r0, r0 + L * T, L, 32, 24, true); g.translate(0, -L / 2, 0);
    const m = new THREE.Mesh(g, mat); m.position.copy(top); m.quaternion.setFromUnitVectors(down, dir); m.renderOrder = 3; m.userData.dir = dir;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r0, 24), lens); disc.position.copy(top); disc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const sp = new THREE.Sprite(glow); sp.position.copy(top).addScaledVector(dir, 0.05); sp.scale.setScalar(0.5); sp.renderOrder = 4;
    shafts.add(m, disc, sp);
    if (!QUICK && a.y < 0.12) { const o = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), pool), w = (r0 + L * T) * 1.5; o.scale.set(w / -dir.y, 1, w); o.rotation.y = Math.atan2(-dir.z, dir.x); o.position.set(a.x, 0.012, a.z); o.renderOrder = 1; shafts.add(o); }
    for (let i = 0; i < 26; i++) { const u = 0.15 + rnd() * Math.min(L - 0.3, 2.6), r = Math.sqrt(rnd()) * (r0 + u * T), h = rnd() * 6.283, e = new THREE.Vector3(1, 0, 0).cross(dir).normalize(), f = dir.clone().cross(e); a.copy(top).addScaledVector(dir, u).addScaledVector(e, r * Math.cos(h)).addScaledVector(f, r * Math.sin(h)); dust.push(a.x, a.y, a.z); }
  }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(dust, 3));
  const motes = new THREE.Points(dg, new THREE.ShaderMaterial({ ...additive, uniforms: { col: { value: col }, t: beamTime },          // dust caught in the beams
    vertexShader: `uniform float t; varying float vA; void main() { float s = fract(sin(dot(position, vec3(12.9, 78.2, 37.7))) * 43758.5) * 6.283;
      vec3 q = position + .05 * vec3(sin(t * .31 + s), sin(t * .23 + s * 2.), cos(t * .27 + s * 3.)); vec4 w = modelViewMatrix * vec4(q, 1.); vA = .35 + .35 * sin(t * .9 + s * 5.); gl_Position = projectionMatrix * w; gl_PointSize = clamp(7. / -w.z, 1.5, 7.); }`,
    fragmentShader: `uniform vec3 col; varying float vA; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(col * vA * smoothstep(1., .2, d), 1.); }` }));
  motes.renderOrder = 4; if (!IS_VISION_PRO) shafts.add(motes); // Vision Pro's Safari draws them as hard dots (Ilia, Jan 1 2027)
  scene.add(shafts);
}

const blob = new THREE.Mesh(new THREE.CircleGeometry(0.42, 32), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false,
  map: canvasTex(128, (g, n) => { const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); r.addColorStop(0, 'rgba(0,0,0,0.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, n, n); }) }));
blob.rotation.x = -Math.PI / 2; blob.position.set(JANE_AT.x, 0.012, JANE_AT.z); blob.renderOrder = 1; scene.add(blob);

let statue = null, mixer, actions = {}, current, jane, head, eyes = [], lids = [], headBase = new THREE.Quaternion(), headRest, houseRoot;
const loader = new GLTFLoader(), load = (name) => loader.loadAsync(`${A}${name}.glb`, (e) => tick(name, e));
const janeHit = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 1.15), new THREE.MeshBasicMaterial({ visible: false }));
const microN = new THREE.TextureLoader().load(A + 'skin_micro_n.jpg'); microN.wrapS = microN.wrapT = THREE.RepeatWrapping;
// MeshStandard -> MeshPhysical, keeping every map
function physical(m, extra) {
  const p = new THREE.MeshPhysicalMaterial();
  for (const k of ['name', 'map', 'normalMap', 'normalScale', 'roughnessMap', 'roughness', 'metalness', 'color', 'side', 'alphaTest', 'transparent', 'opacity', 'depthWrite', 'alphaToCoverage', 'emissive', 'emissiveMap', 'emissiveIntensity', 'aoMap', 'vertexColors'])
    if (m[k] !== undefined) p[k] = m[k]?.clone && !m[k].isTexture ? m[k].clone() : m[k];
  p.metalness = 0; p.metalnessMap = null;
  return Object.assign(p, extra);
}
// Skin: wrapped diffuse with a red terminator (a cheap subsurface look) and tiled pore normals for close-ups.
function skin(m, tile) {
  const p = physical(m, { specularIntensity: 0.6, sheen: 0.18, sheenRoughness: 0.55, roughness: 1 });
  p.sheenColor.setRGB(1.0, 0.62, 0.52);
  p.onBeforeCompile = s => {
    s.uniforms.microN = { value: microN };
    s.fragmentShader = 'uniform sampler2D microN;\n' + s.fragmentShader
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;',
        `mapN.xy *= normalScale;\n\tmapN.xy += ( texture2D( microN, vNormalMapUv * ${tile.toFixed(1)} ).xy * 2.0 - 1.0 ) * 0.22;`))
      .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace('vec3 irradiance = dotNL * directLight.color;',
        `vec3 irradiance = dotNL * directLight.color;
	{ float w = saturate( ( dot( geometryNormal, directLight.direction ) + 0.55 ) / 1.55 );
	  reflectedLight.directDiffuse += max( w * w - dotNL, 0.0 ) * vec3( 0.62, 0.17, 0.09 ) * directLight.color * BRDF_Lambert( material.diffuseColor ); }`));
  };
  p.customProgramCacheKey = () => 'skin' + tile;
  return p;
}
function upgrade(o) {
  const m = o.material, n = m.name || '';
  if (n === 'skin_face') o.material = skin(m, 44);
  else if (n === 'skin_body') o.material = skin(m, 70);
  else if (n === 'eyeL' || n === 'eyeR') o.material = physical(m, { roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 0.4 });
  else if (n === 'hair' || n === 'brows') {                // opaque core for depth + a blended fringe on top: soft card edges without MSAA
    const hair = n === 'hair';
    o.material = physical(m, hair ? { roughness: 0.42, sheen: 0.6, sheenRoughness: 0.32, specularIntensity: 0.55, alphaTest: 0.5, transparent: false, depthWrite: true } : { alphaTest: 0.5, transparent: false, depthWrite: true });
    if (hair) o.material.sheenColor.setRGB(1.0, 0.82, 0.55);
    const fringe = o.clone(); fringe.bind(o.skeleton, o.bindMatrix);
    fringe.material = o.material.clone(); Object.assign(fringe.material, { alphaTest: 0.04, transparent: true, depthWrite: false, alphaToCoverage: false });
    fringe.castShadow = false; fringe.renderOrder = 2; fringe.userData.fringe = true; o.userData.addFringe = fringe;
  }
  else if (n === 'shirt') { o.material = physical(m, { sheen: 0.9, sheenRoughness: 0.7, roughness: 0.9 }); o.material.sheenColor.setRGB(1, 0.92, 0.55); }
  else if (n === 'pants') o.material = physical(m, { clearcoat: 0.35, clearcoatRoughness: 0.35 });
  else if (n === 'teeth') o.material = physical(m, { roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.1 });
}
// Jane in the short shader: the same maps, Jane's key light, the soft red edge of the skin and a rim for cloth and hair
const QUICK_JANE = QUICK_MAIN.replace(/    lit = smoothstep[^\n]*\n/, '  }\n').replace(/  vec3 g = \( vAoP[\s\S]*?uAOk \);/, '  vec3 shade = vec3( 1.0 );').replace('  { float lit = 1.0;', `  { vec3 l = KEY_P - vWp; float d2 = dot( l, l ), q = d2 / ( 9.0 * 9.0 ), f = saturate( 1.0 - q * q ); l *= inversesqrt( d2 );
    quickLight( l, KEY_C * ( smoothstep( 0.955336, 1.0, dot( l, KEY_D ) ) * f * f / max( d2, 0.01 ) ), Nw, Vw, a2, k, dif, spe ); }
  { float lit = 1.0;`).replace('+ totalEmissiveRadiance;', '+ sheen * ( dif * RECIPROCAL_PI + hemi * RECIPROCAL_PI ) * pow4( 1.0 - nv ) + totalEmissiveRadiance;');
function quickJane(m) {
  const n = m.name, isSkin = /^skin/.test(n), p = new THREE.MeshStandardMaterial();
  for (const k of ['name', 'map', 'normalMap', 'normalScale', 'roughnessMap', 'metalnessMap', 'roughness', 'metalness', 'color', 'side', 'alphaTest', 'transparent', 'opacity', 'depthWrite', 'alphaToCoverage', 'vertexColors']) if (m[k] !== undefined) p[k] = m[k]?.clone && !m[k].isTexture ? m[k].clone() : m[k];
  const sheen = new THREE.Color(0, 0, 0); if (m.sheen) sheen.copy(m.sheenColor).multiplyScalar(m.sheen * 1.2);
  p.onBeforeCompile = s => {
    Object.assign(s.uniforms, quickU, { sheen: { value: sheen }, microN: { value: microN } });
    s.vertexShader = VERT(s.vertexShader); let head = KEY + 'uniform vec3 sheen; uniform sampler2D microN;\n' + QUICK_HEAD, main = QUICK_JANE;
    if (isSkin) {
      head = head.replace('dif += e; spe', 'float w = saturate( ( dot( N, L ) + 0.55 ) / 1.55 ); dif += e + max( w * w - nl, 0.0 ) * vec3( 0.62, 0.17, 0.09 ) * color; spe').replace('d * d * max( 0.1, lh * lh ) * k )', 'd * d * max( 0.1, lh * lh ) * k ) * 0.6');
      main = main.replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', `mapN.xy *= normalScale;\n\tmapN.xy += ( texture2D( microN, vNormalMapUv * ${n === 'skin_face' ? '44.0' : '70.0'} ).xy * 2.0 - 1.0 ) * 0.22;`)).replace('vec3( 0.04 )', 'vec3( 0.024 )');
    }
    s.fragmentShader = head + main;
  };
  p.customProgramCacheKey = () => 'quickJane' + (isSkin ? n : '');
  return p;
}
function tune(root, isJane) {
  const max = renderer.capabilities.getMaxAnisotropy();
  root.traverse(o => {
    if (!o.isMesh) return;
    if (o.userData.fringe) return;
    if (isJane) { upgrade(o); if (QUICK && /^(skin_face|skin_body|shirt|pants|hair|chain)$/.test(o.material.name)) { if (o.userData.addFringe) o.userData.addFringe.material = quickJane(o.userData.addFringe.material); o.material = quickJane(o.material); } }
    const m = o.material;
    o.castShadow = !m.transparent;
    o.receiveShadow = true;
    for (const k of ['roughnessMap', 'emissiveMap', 'normalMap', 'map']) if (m[k]) m[k].anisotropy = Math.min(k === 'roughnessMap' ? 2 : 8, max); // finer roughness can't be seen
    if (m.alphaTest > 0 && !m.transparent) {
      m.alphaToCoverage = true;
      Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); // its cut-out alpha stays out of the picture: the real room would shine through
      o.renderOrder = 51; // after the sky (50)
    }       // soft hair and leaf edges with MSAA
    if (m.transparent) m.depthWrite = false;
    if (!isJane && !m.userData.ao) { m.userData.ao = true; m.userData.fast = LITE && Q.get('fast') !== 'off' && m.metalness < 0.5 && !m.metalnessMap && (m.roughness >= 0.5 || !!m.roughnessMap); occluded(m); }
  });
  root.traverse(o => { if (o.userData.addFringe) { o.parent.add(o.userData.addFringe); delete o.userData.addFringe; } });
}


const fans = [];
function spinFans(root) {
  root.updateMatrixWorld(true);
  const parts = [], blades = [];
  root.traverse(o => { if (o.isMesh && /WoodVeneer_(RawOak|TintedOak)/.test(o.material.name)) parts.push(o); });
  const w = new THREE.Vector3();
  for (const o of parts) if (/TintedOak/.test(o.material.name)) { const a = o.geometry.attributes.position; for (let i = 0; i < a.count; i++) { w.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); if (w.y > 3.5) blades.push(w.clone()); } }
  const centres = [];
  for (const side of [-1, 1]) {
    const pts = blades.filter(p => Math.sign(p.x) === side); if (!pts.length) continue;
    const b = new THREE.Box3().setFromPoints(pts); centres.push(b.getCenter(new THREE.Vector3()));
  }
  for (const c of centres) { const pivot = new THREE.Object3D(); pivot.position.set(c.x, 0, c.z); scene.add(pivot); pivot.updateMatrixWorld(); fans.push(pivot); }
  for (const o of parts) {
    const g = o.geometry, a = g.attributes.position, idx = g.index ? g.index.array : [...Array(a.count).keys()];
    const keep = [], mine = centres.map(() => []), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    for (let t = 0; t < idx.length; t += 3) {
      A.fromBufferAttribute(a, idx[t]).applyMatrix4(o.matrixWorld); B.fromBufferAttribute(a, idx[t + 1]).applyMatrix4(o.matrixWorld); C.fromBufferAttribute(a, idx[t + 2]).applyMatrix4(o.matrixWorld);
      const m = A.add(B).add(C).divideScalar(3); let k = -1;
      if (m.y > 3.5 && m.y < 3.8) centres.forEach((c, i) => { if (Math.hypot(m.x - c.x, m.z - c.z) < 0.95) k = i; });
      (k < 0 ? keep : mine[k]).push(idx[t], idx[t + 1], idx[t + 2]);
    }
    if (keep.length === idx.length) continue;
    g.setIndex(keep);
    mine.forEach((tris, i) => {
      if (!tris.length) return;
      const fg = new THREE.BufferGeometry(); for (const [k2, at] of Object.entries(g.attributes)) fg.setAttribute(k2, at); fg.setIndex(tris);
      const fm = new THREE.Mesh(fg, o.material); fm.matrixAutoUpdate = false;
      fm.matrix.copy(fans[i].matrixWorld).invert().multiply(o.matrixWorld); fm.castShadow = true; fm.receiveShadow = true; fans[i].add(fm);
    });
  }
}
// ---- the shelf clock reads 4:20: the clock's own digits (Animated_clocks T_00, T_02, T_04) at their own
// size and place, but as real shapes instead of pictures, so their edges stay sharp from any distance ----
function clock420(root) {
  let digits = null, dots = null; root.traverse(m => { if (m.isMesh && m.material.name === 'MID_MI_00_0') digits = m; if (m.isMesh && m.material.name === 'MID_MI_dot_0') dots = m; });
  if (!digits || !dots) return;
  // Bars measured in the clock's 512 pixel pictures.
  const lie = y => [[191, y], [210, y - 19], [303, y - 19], [322, y], [303, y + 19], [210, y + 19]];
  const stand = (x, y0, y1) => [[x, y0], [x + 19, y0 + 19], [x + 19, y1 - 19], [x, y1], [x - 19, y1 - 19], [x - 19, y0 + 19]];
  const box = y => [[244, y - 12], [268, y - 12], [268, y + 12], [244, y + 12]];
  const bars = { a: lie(105), g: lie(255), d: lie(405), f: stand(183, 111, 249), b: stand(328, 111, 249), e: stand(183, 261, 399), c: stand(328, 261, 399) };
  const shapes = { 4: 'fgbc', 2: 'abged', 0: 'abcdef' }, out = [], tint = [], v = new THREE.Vector3();
  // One picture's corners in the room, from the points and picture coordinates of its square.
  const squares = m => {
    m.updateWorldMatrix(true, false); const p = m.geometry.attributes.position, t = m.geometry.attributes.uv, all = [];
    for (let i = 0; i + 3 < p.count; i += 4) {
      const q = [0, 1, 2, 3].map(k => ({ u: t.getX(i + k), v: t.getY(i + k), p: new THREE.Vector3().fromBufferAttribute(p, i + k).applyMatrix4(m.matrixWorld) }));
      const at = (u, w) => q.reduce((a, b) => Math.hypot(b.u - u, b.v - w) < Math.hypot(a.u - u, a.v - w) ? b : a);
      const o = at(0, 0), r = at(1, 0), b = at(0, 1);
      all.push({ o, x: r.p.clone().sub(o.p).divideScalar(r.u - o.u), y: b.p.clone().sub(o.p).divideScalar(b.v - o.v) });
    }
    return all;
  };
  const put = (sq, poly, color) => {
    const n = sq.y.clone().cross(sq.x).normalize().multiplyScalar(0.0006);
    const pts = poly.map(([x, y]) => sq.o.p.clone().addScaledVector(sq.x, x / 512 - sq.o.u).addScaledVector(sq.y, y / 512 - sq.o.v).add(n));
    for (let k = 1; k + 1 < pts.length; k++) for (const p of [pts[0], pts[k + 1], pts[k]]) { out.push(p.x, p.y, p.z); tint.push(color.r, color.g, color.b); }
  };
  const row = squares(digits), along = row[0].x; row.sort((a, b) => a.o.p.dot(along) - b.o.p.dot(along));
  [null, 4, 2, 0].forEach((d, i) => { if (d !== null) for (const b of shapes[d]) put(row[i], bars[b], digits.material.emissive); });
  for (const y of [215, 298]) put(squares(dots)[0], box(y), dots.material.emissive);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ name: 'clock', vertexColors: true, fog: false })));
  digits.visible = dots.visible = false;
}

// ---- face capture (AS_Face_fromvideo): Unreal's 870 face bones reduced to blend shapes by Scripts/webxr_build/face_morph.py, loaded with the scene (shapes at zero cost nothing) ----
const faceU = { value: new THREE.Vector2(0, 0) };       // x: blend between the two finished faces, y: how strong
const cap = { slim: LITE && Q.get('face') !== 'gpu', parts: [], buf: [-1, -1], next: { i: -1, k: 0 }, on: false, t: 0, gain: 0, data: null, meshes: [], w: [], head: [0, 0, 0, 0], load: null };
const loadFace = () => cap.load ??= packed('jane_face').then(b => {
  const n = new DataView(b).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), o = 4 + n;
  h.w = new Int16Array(b, o + h.weights, h.frames * h.k); h.h = new Int16Array(b, o + h.head, h.frames * 4);
  const done = new Set();
  jane.traverse(m => {
    const pt = m.isSkinnedMesh && h.parts[m.material.name]; if (!pt) return;
    const g = m.geometry, N = g.attributes.position.count; if (N !== pt.verts) throw new Error('face data is for another Jane: ' + m.material.name);
    if (cap.slim) {
      if (!done.has(g)) {
        done.add(g); const lit = m.material.name === 'skin_face', q = { n: pt.n, ix: new Uint32Array(b.slice(o + pt.index, o + pt.index + pt.n * 4)), at: [], add: [] };      // the soft normals only matter on the skin
        for (const [name, src, scale] of [['Pos', new Int16Array(b, o + pt.pos, h.k * pt.n * 3), h.posScale / 32767], ...(lit ? [['Nrm', new Int8Array(b, o + pt.nrm, h.k * pt.n * 3), h.nrmScale / 127]] : [])]) {
          const two = [0, 1].map(j => { const a = new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute('face' + name + j, a); return a; });
          q.add.push({ src, scale, sum: new Float32Array(pt.n * 3), two });
        }
        cap.parts.push(q);
      }
      const mt = m.material; if (!mt.userData.slimFace) {
        const old = mt.onBeforeCompile, key = mt.customProgramCacheKey(), lit = mt.name === 'skin_face'; mt.userData.slimFace = true;
        mt.onBeforeCompile = function (sh, r) { old.call(this, sh, r); sh.uniforms.uFace = faceU;
          sh.vertexShader = 'uniform vec2 uFace; attribute vec3 facePos0, facePos1' + (lit ? ', faceNrm0, faceNrm1' : '') + ';\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\ttransformed += mix( facePos0, facePos1, uFace.x ) * uFace.y;');
          if (lit) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n\tobjectNormal += mix( faceNrm0, faceNrm1, uFace.x ) * uFace.y;'); };
        mt.customProgramCacheKey = () => key + 'slimFace' + lit; mt.needsUpdate = true;
      }
      cap.meshes.push(m); return;
    }
    if (!done.has(g)) {
      done.add(g); const ix = new Uint32Array(b, o + pt.index, pt.n), P = new Int16Array(b, o + pt.pos, h.k * pt.n * 3), D = new Int8Array(b, o + pt.nrm, h.k * pt.n * 3);
      g.morphTargetsRelative = true; g.morphAttributes.position = []; g.morphAttributes.normal = [];
      for (let k = 0; k < h.k; k++) {
        const a = new Float32Array(N * 3), c = new Float32Array(N * 3);
        for (let i = 0; i < pt.n; i++) for (let j = 0; j < 3; j++) { const q = (k * pt.n + i) * 3 + j; a[ix[i] * 3 + j] = P[q] / 32767 * h.posScale; c[ix[i] * 3 + j] = D[q] / 127 * h.nrmScale; }
        g.morphAttributes.position.push(new THREE.BufferAttribute(a, 3)); g.morphAttributes.normal.push(new THREE.BufferAttribute(c, 3));
      }
    }
    m.updateMorphTargets(); m.material.needsUpdate = true; cap.meshes.push(m);
  });
  cap.data = h; cap.w = new Array(h.k).fill(0);
}).catch(e => { cap.load = null; cap.on = false; console.error('face: ' + e.message); });
function sumFace(i, k0, k1) {                             // adds blend shapes k0..k1 of recorded frame i into the working face
  const h = cap.data;
  for (const q of cap.parts) for (const a of q.add) {
    const { sum, src } = a, L = q.n * 3; if (k0 === 0) sum.fill(0);
    for (let k = k0; k < k1; k += 4) {                      // four shapes per pass: a quarter of the memory traffic
      const c = [0, 1, 2, 3].map(e => k + e < k1 ? h.w[i * h.k + k + e] / 32767 * a.scale : 0), s0 = k * L, s1 = c[1] ? s0 + L : s0, s2 = c[2] ? s0 + 2 * L : s0, s3 = c[3] ? s0 + 3 * L : s0, w0 = c[0], w1 = c[1], w2 = c[2], w3 = c[3];
      for (let j = 0; j < L; j++) sum[j] += w0 * src[s0 + j] + w1 * src[s1 + j] + w2 * src[s2 + j] + w3 * src[s3 + j];
    }
  }
}
function faceFrames(f0, f1, u, next, dt) {               // the two faces to blend sit in two buffers; the one after is prepared a slice at a time
  const h = cap.data, nx = cap.next;
  for (const [f, other] of [[f0, f1], [f1, f0]]) {
    if (cap.buf[0] === f || cap.buf[1] === f) continue;
    const b = cap.buf[0] === other ? 1 : cap.buf[1] === other ? 0 : cap.buf[0] < 0 ? 0 : 1;
    if (nx.i === f) sumFace(f, nx.k, h.k); else sumFace(f, 0, h.k);
    nx.i = -1; cap.buf[b] = f;
    for (const q of cap.parts) for (const a of q.add) { const at = a.two[b], d = at.array, { sum } = a, ix = q.ix; for (let v = 0; v < q.n; v++) { const t = ix[v] * 3, j = v * 3; d[t] = sum[j]; d[t + 1] = sum[j + 1]; d[t + 2] = sum[j + 2]; } at.needsUpdate = true; }
  }
  if (next >= 0 && cap.buf[0] !== next && cap.buf[1] !== next) {
    if (nx.i !== next) { nx.i = next; nx.k = 0; }
    if (nx.k < h.k) { const k = Math.min(h.k, nx.k + 4 * Math.ceil(h.k / 4 * Math.min(1, dt * h.fps))); sumFace(next, nx.k, k); nx.k = k; }
  }
  faceU.value.set(f0 === f1 ? (cap.buf[1] === f0 ? 1 : 0) : cap.buf[0] === f0 ? u : 1 - u, 1);
}
const faceClip = (id, t) => { if (id !== faceNow.id) { faceNow.from = faceNow.at; faceNow.k = faceNow.id ? 0 : 1; faceNow.id = id; } faceNow.t = t; };
function playFace(dt) {
  const h = cap.data, c = FACES[faceNow.id]; if (!h || !c) return;
  cap.gain = 1;
  const f = clamp(faceNow.t * h.fps, 0, c.n - 1), i = Math.min(Math.floor(f), c.n - 2), u = f - i, a = c.at + i, near = c.at + Math.round(f);
  faceNow.at = near;
  if (faceNow.k < 1) { faceNow.k = Math.min(1, faceNow.k + dt / 0.2); const k = faceNow.k; faceFrames(faceNow.from, near, k * k * (3 - 2 * k), -1, dt); }   // from one phrase's face into the next
  else faceFrames(a, a + 1, u, i + 2 < c.n ? a + 2 : -1, dt);
  const soft = 1 - Math.exp(-dt * 14);
  for (let k = 0; k < 4; k++) cap.head[k] += ((h.h[a * 4 + k] * (1 - u) + h.h[(a + 1) * 4 + k] * u) / 32767 - cap.head[k]) * (faceNow.k < 1 ? soft : 1 - Math.exp(-dt * 40));
}


function mergePlain(root) {
  root.updateMatrixWorld(true); const pick = [], geos = [];
  root.traverse(o => { const m = o.material; if (o.isMesh && !o.isSkinnedMesh && !Array.isArray(m) && m.type === 'MeshStandardMaterial' && !m.transparent && !m.alphaTest && !m.vertexColors && m.side === THREE.FrontSide && !m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.emissiveMap && !m.aoMap && m.emissive.getHex() === 0) pick.push(o); });
  if (pick.length < 2) return 0;
  const p = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const o of pick) {
    const g = o.geometry, a = g.attributes.position, n = g.attributes.normal, N = a.count, P = new Float32Array(N * 3), D = new Float32Array(N * 3), C = new Float32Array(N * 3), M = new Float32Array(N * 2), m = o.material; nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < N; i++) { p.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld).toArray(P, i * 3); p.fromBufferAttribute(n, i).applyMatrix3(nm).normalize().toArray(D, i * 3); m.color.toArray(C, i * 3); M[i * 2] = m.roughness; M[i * 2 + 1] = m.metalness; }
    const ix = Uint32Array.from(g.index ? g.index.array : { length: N }, (x, i) => g.index ? x : i);
    if (o.matrixWorld.determinant() < 0) for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; }
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(P, 3)); q.setAttribute('normal', new THREE.BufferAttribute(D, 3)); q.setAttribute('color', new THREE.BufferAttribute(C, 3)); q.setAttribute('aRM', new THREE.BufferAttribute(M, 2)); q.setIndex(new THREE.BufferAttribute(ix, 1)); geos.push(q);
  }
  const mat = new THREE.MeshStandardMaterial({ name: 'plain', vertexColors: true, roughness: 1, metalness: 1 });
  mat.onBeforeCompile = s => {
    s.vertexShader = 'attribute vec2 aRM; varying vec2 vRM;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvRM = aRM;');
    s.fragmentShader = 'varying vec2 vRM;\n' + s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRM.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y;');
  };
  mat.customProgramCacheKey = () => 'plain'; mat.userData.ao = true; occluded(mat);
  const all = new THREE.Mesh(mergeGeometries(geos), mat); all.castShadow = all.receiveShadow = true; scene.add(all);
  for (const o of pick) { o.removeFromParent(); o.geometry.dispose(); }
  return pick.length;
}


{
  const [house, j] = await Promise.all([load('house_72'), load('jane_72')]);
  houseRoot = house.scene; tune(houseRoot); scene.add(houseRoot); spinFans(houseRoot); clock420(houseRoot);
  { const st = []; houseRoot.updateMatrixWorld(true); houseRoot.traverse(o => { if (o.isMesh && /^statue_/.test(o.material.name)) st.push(o); });
    if (st.length) { statue = new THREE.Object3D(); statue.position.set(-3.509, 0, -2.411); scene.add(statue); statue.updateMatrixWorld(); for (const o of st) { statue.attach(o); o.castShadow = false; } } }
  if (LITE && Q.get('fast') !== 'off') mergePlain(houseRoot);
  if (statue) scene.children.filter(o => o.isMesh && o.material.name === 'plain').forEach(o => {      // the red letters around the globe are part of the merged plain mesh: they turn with it
    const a = o.geometry.attributes.position, idx = o.geometry.index.array, stay = [], go = [], on = i => Math.hypot(a.getX(i) + 3.509, a.getZ(i) + 2.411) < 0.29 && a.getY(i) > 1.2 && a.getY(i) < 1.7;
    for (let t = 0; t < idx.length; t += 3) (on(idx[t]) && on(idx[t + 1]) && on(idx[t + 2]) ? go : stay).push(idx[t], idx[t + 1], idx[t + 2]);
    if (!go.length) return;
    const g = new THREE.BufferGeometry(), used = [...new Set(go)], at = new Map(used.map((v, i) => [v, i]));
    for (const [n, b] of Object.entries(o.geometry.attributes)) { const q = new Float32Array(used.length * b.itemSize); used.forEach((v, i) => { for (let k = 0; k < b.itemSize; k++) q[i * b.itemSize + k] = b.getComponent(v, k); }); g.setAttribute(n, new THREE.BufferAttribute(q, b.itemSize)); }
    g.setIndex(go.map(v => at.get(v))); o.geometry.setIndex(stay); const m = new THREE.Mesh(g, o.material); m.receiveShadow = true; m.name = 'letters'; statue.attach(m);
  });
  if (QUICK) houseRoot.traverse(o => { if (o.isMesh && !o.material.transparent) o.renderOrder = o.material.alphaTest > 0 ? 51 : /^KB3D|Polypropylene_Blue|Carpet|WoodVeneer/.test(o.material.name) ? 2 : /^MI_Parquet/.test(o.material.name) ? 3 : 1; });      // small things first, walls and floor behind them are then skipped

  jane = j.scene; tune(jane, true);
  jane.traverse((o) => { if (o.isSkinnedMesh) o.frustumCulled = false; });
  jane.position.copy(JANE_AT); jane.rotation.y = JANE_YAW;
  { const h = new THREE.Box3().setFromObject(jane, true).getSize(new THREE.Vector3()).y; jane.scale.setScalar((h + 0.1) / h); }
  scene.add(jane); janeHit.position.set(0, 0.88, 0); jane.add(janeHit);
  head = jane.getObjectByName('head'); headBase.copy(head.quaternion);
  for (const s of ['L', 'R']) {
    const e = jane.getObjectByName(`FACIAL_${s}_Eye`), l = jane.getObjectByName(`FACIAL_${s}_EyelidUpperA`);
    eyes.push({ node: e, rest: e.quaternion.clone() }); if (l) lids.push({ node: l, rest: l.quaternion.clone() });
  }
  headRest = eyes[0].rest.clone();
  mixer = new THREE.AnimationMixer(jane);
  for (const a of j.animations) actions[a.name] = mixer.clipAction(a);
}
const viewer = new THREE.Vector3(START.x, 1.6, START.z);
const FACES = {}, faceNow = { id: '', t: 0, from: -1, k: 1, at: 0 };
const v = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YXZ');
const clamp = THREE.MathUtils.clamp, look = { yaw: 0, pitch: 0 };
let nextBlink = 2, blinkT = -1;
function aim(node, rest, parentQuat, target) {            // yaw / pitch from node's rest frame to a world point
  node.getWorldPosition(p);
  q.copy(parentQuat).multiply(rest).invert();
  v.copy(target).sub(p).applyQuaternion(q);
  return [Math.atan2(v.x, v.z), -Math.atan2(v.y, Math.hypot(v.x, v.z))];
}
const dart = { x: 0, y: 0, at: 0 };                       // eyes never hold perfectly still: small jumps around what they look at
const eyePos = new THREE.Vector3(), headQ = new THREE.Quaternion();
function face(dt, time) {
  eyePos.copy(viewer); if (live.target && cap.head[3] > 0.001) eyePos.lerp(live.target, clamp(cap.head[3], 0, 1));
  if (time > dart.at) { dart.at = time + 0.5 + Math.random() * 1.8; dart.x = (Math.random() - 0.5) * 0.035; dart.y = (Math.random() - 0.5) * 0.06; }
  headBase.copy(head.quaternion);
  jane.updateMatrixWorld(true);
  head.getWorldQuaternion(headQ);
  const [yaw, pitch] = aim(eyes[0].node, headRest, headQ, eyePos);
  const seen = Math.abs(yaw) < 1.7;
  const k = 1 - Math.exp(-dt * 3.5);
  playFace(dt);
  look.yaw += ((seen ? clamp(yaw * 0.6, -0.65, 0.65) : 0) - look.yaw) * k;
  look.pitch += ((seen ? clamp(pitch * 0.5, -0.3, 0.3) : 0) - look.pitch) * k;
  q2.setFromEuler(eul.set(look.pitch + cap.head[0], look.yaw + cap.head[1], -cap.head[2]));
  head.quaternion.multiply(q.copy(headRest).multiply(q2).multiply(q2.copy(headRest).invert()));
  head.updateMatrixWorld(true);
  head.getWorldQuaternion(headQ);
  for (const e of eyes) {
    let [y, x] = aim(e.node, e.rest, headQ, eyePos);
    if (Math.abs(y) > 1.2) y = x = 0;
    e.node.quaternion.copy(e.rest).multiply(q2.setFromEuler(eul.set(clamp(x + dart.x, -0.3, 0.35), clamp(y + dart.y, -0.5, 0.5), 0)));
  }
  if (time > nextBlink) { blinkT = 0; nextBlink = time + 2.2 + Math.random() * 3.5; }
  let c = 0;
  if (blinkT >= 0) { blinkT += dt; c = Math.sin(Math.min(blinkT / 0.2, 1) * Math.PI); if (blinkT > 0.2) blinkT = -1; }
  if (Q.has('blink')) c = +Q.get('blink');
  for (const l of lids) l.node.quaternion.copy(l.rest).multiply(q2.setFromEuler(eul.set((0.07 + c * 0.55) * (1 - cap.gain), 0, 0)));
}


const floorAt = (x, z) => { const { o, h, n } = grid, i = Math.floor((x - o[0]) / h), k = Math.floor((z - o[2]) / h); const f = i < 0 || k < 0 || i >= n[0] || k >= n[2] ? 0 : grid.floor[i + n[0] * k]; return f && Math.hypot(x - JANE_AT.x, z - JANE_AT.z) > 0.45 ? f / 200 - 0.5 : null; };
function nearestSpot(x, z, max) {
  let best = null, d = max; const h = grid.h, R = Math.ceil(max / h);
  for (let i = -R; i <= R; i++) for (let k = -R; k <= R; k++) { const a = (Math.floor(x / h) + i + 0.5) * h, c = (Math.floor(z / h) + k + 0.5) * h, e = Math.hypot(a - x, c - z); if (e < d && floorAt(a, c) !== null) { d = e; best = [a, c]; } }
  return best;
}

await loadFace();
// Her brows lie a hair's breadth in front of the skin (one of them had sunk into it), and her teeth get a little more light.
jane.traverse((o) => {
  if (!o.isMesh) return; const m = o.material, g = o.geometry;
  if (m.name === 'brows' && !g.userData.lifted) { g.userData.lifted = true; const a = g.attributes.position; for (let i = 0; i < a.count; i++) a.setZ(i, a.getZ(i) + (a.getX(i) > 0 ? 0.0022 : 0.0004)); a.needsUpdate = true; }
  if (m.name === 'teeth' && !m.userData.bright) { m.userData.bright = true; m.color.setRGB(1.55, 1.44, 1.3); }
});
// Her few parts that keep three's own shader (eyes, teeth, lashes, brows, stones) mirror the 360 view and get the same grade.
scene.traverse((o) => {
  if (!o.isMesh || Array.isArray(o.material)) return;
  const m = o.material;
  if ((m.isMeshStandardMaterial) && !/^(quickJane|.*house)/.test(m.customProgramCacheKey()) && !m.userData.graded) {
    m.userData.graded = true; m.envMap = envMap; m.envMapIntensity = ENV; m.envMapRotation.y = PANO_YAW;
    const old = m.onBeforeCompile, key = m.customProgramCacheKey(), tone = QUICK_HEAD.slice(QUICK_HEAD.indexOf('vec4 houseTone'), QUICK_HEAD.indexOf('#include <common>'));
    m.onBeforeCompile = function (s, r) { old.call(this, s, r); s.fragmentShader = tone + s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.directDiffuse *= 0.6; reflectedLight.indirectDiffuse *= 0.75;').replace('#include <tonemapping_fragment>', 'gl_FragColor = houseTone( gl_FragColor );'); };
    m.customProgramCacheKey = () => key + 'graded';
  }
});

// ---- Jane is never still: she goes from one move to the next, with a groove on top, and moves her hands and face while she talks ----
// Motion capture of real people in conversation (BEAT dataset, Apache-2.0,
// tools/talk/retarget.py): lively takes for talking, calmer ones in between.
// Between them she does yoga (the Unreal project's clips, tools/talk/yoga.py):
// hands together and breathing with a slow bow, the warrior, the long side
// stretch to one side and to the other.
const PHRASES = new Map(), keyOf = (s) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9$%']+/g, ' ').trim();
const YOGA = { namaste: 8.1, warrior2: 18.1, mountain: 17.7, stretch: 19.8 };  // seconds: each begins and ends standing
const MOVES = [['chat1', 7.2], ['namaste', 8.1], ['mountain', 17.7], ['talk6', 7.2], ['chat2', 7.2], ['warrior2', 18.1], ['namaste', 8.1], ['talk4', 7.2], ['stretch', 19.8], ['talk5', 7.2]];
const TALK = ['talk1', 'talk5', 'talk2', 'talk3', 'talk6', 'talk4'];           // while she speaks
const GESTURE = { wave: 'talk1', dance: 'talk2', heart: 'talk5', point: 'talk3', meditate: 'namaste', shrug: 'talk6', sing: 'talk4', shaka: 'talk2' };
for (const bin of await Promise.all(['talk', 'yoga', 'speech'].map((f) => fetch(new URL(`./assets/${f}.bin`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(`${f}.bin ${r.status}`); return r.arrayBuffer(); })))) {
  const n = new DataView(bin).getUint32(0, true), info = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, n))), at = 4 + n;
  for (const c of info.clips) {
    if (c.id) FACES[c.id] = { at: c.at, n: c.n }; // where its face starts in jane_face.json
    if (c.id && !c.key) continue;
    c.name ??= 'say_' + c.id;
    const times = Float32Array.from({ length: c.n }, (_, i) => i / info.fps);
    const tracks = info.bones.map((b, i) => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, Float32Array.from(new Int16Array(bin.slice(at + c.q + i * c.n * 8, at + c.q + (i + 1) * c.n * 8)), (v) => v / 32767)));
    tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, new Float32Array(bin.slice(at + c.p, at + c.p + c.n * 12))));
    const a = actions[c.name] = mixer.clipAction(new THREE.AnimationClip(c.name, (c.n - 1) / info.fps, tracks));
    if (c.key) { // a phrase: its body, face and words run on one clock (tools/speech)
      a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; a.timeScale = 0; SOLE[c.name] = SOLE[c.base]; PHRASES.set(c.key, c);
    } else a.setLoop(THREE.LoopPingPong, Infinity);
  }
}
const live = { said: 0, breath: 0, calm: 0, move: 0, until: 0, t: 0, talk: 0, talking: false, level: 0, clip: '', chainAt: -1, line: null, target: null, calmFace: 0 };
// Moves are blended by their own weights, always adding up to 1, so a change in
// the middle of another change does not make her jump.
const mix = {}; let fadeFor = 0.7;
function play(name, secs = 5, fade = 0.7) {
  live.until = live.t + secs;
  const next = actions[name]; if (!next || next === current) return;
  if (!(mix[name] > 0)) { next.reset().play(); mix[name] = current ? 0.0001 : 1; next.setEffectiveWeight(mix[name]); }
  current = next; live.clip = name; fadeFor = fade;
}
function blend(dt) {
  let sum = 0;
  for (const n in mix) { mix[n] = n === live.clip ? Math.min(1, mix[n] + dt / fadeFor) : Math.max(0, mix[n] - dt / fadeFor); sum += mix[n]; }
  for (const n in mix) { if (mix[n] > 0) actions[n].setEffectiveWeight(mix[n] / sum); else { actions[n].stop(); delete mix[n]; } }
}
const GROOVE = [['spine_01', 0.035, 0.05, 0], ['spine_03', 0.045, 0.07, 0.4], ['spine_05', 0.035, 0.05, 0.8], ['clavicle_l', 0.05, 0.02, 0.2], ['clavicle_r', 0.05, -0.02, 1.4], ['neck_01', 0.03, 0.04, 1.2],
  ['upperarm_l', 0.07, 0.05, 0.3], ['upperarm_r', 0.07, 0.05, 1.9], ['lowerarm_l', 0.13, 0.05, 0.9], ['lowerarm_r', 0.13, 0.05, 2.6], ['hand_l', 0.12, 0.1, 1.5], ['hand_r', 0.12, 0.1, 3.1]]
  .map(([n, a, b, ph]) => ({ node: jane.getObjectByName(n), a, b, ph, arm: /arm|hand/.test(n), base: new THREE.Quaternion() }));
for (const g of GROOVE) g.base.copy(g.node.quaternion);
// Breathing, on top of everything: the chest opens and rises, the shoulders
// lift a little and the head stays level. Deeper and slower in the yoga.
// Each bone turns about the room's own sideways or forward axis.
const BREATH = [['spine_04', 'x', -0.020], ['spine_05', 'x', -0.026], ['neck_01', 'x', 0.024], ['neck_02', 'x', 0.016], ['clavicle_l', 'z', 0.034], ['clavicle_r', 'z', -0.034]]
  .map(([n, ax, a]) => {
    const node = jane.getObjectByName(n), q = new THREE.Quaternion(), up = [];
    for (let o = node; o && o !== jane; o = o.parent) up.push(o);
    for (const o of up.reverse()) q.multiply(o.quaternion);
    return { node, a, axis: new THREE.Vector3(ax === 'x' ? 1 : 0, 0, ax === 'z' ? 1 : 0).applyQuaternion(q.invert()), base: GROOVE.find((g) => g.node === node)?.base || new THREE.Quaternion().copy(node.quaternion) };
  });
const gq = new THREE.Quaternion(), ge = new THREE.Euler();
function animate(dt) {
  live.t += dt; const t = live.t;
  if (live.line) {
    const l = live.line; l.t = l.clock ? Math.max(0, l.pre + l.clock()) : l.t + dt;
    if (l.t > l.n / l.fps + 0.1) { live.line = null; live.until = t; }
  }
  for (const n in mix) if (n.startsWith('say_')) { const a = actions[n]; a.time = Math.min(a.getClip().duration, live.line?.name === n ? live.line.t : a.time + dt); }
  head.quaternion.copy(headBase); for (const g of GROOVE) g.node.quaternion.copy(g.base); for (const b of BREATH) b.node.quaternion.copy(b.base);   // undo last frame's additions: the mixer skips unchanged tracks
  if (t > live.until && !live.line) {
    if (live.talking) play(TALK[live.said++ % TALK.length], 7.2, live.clip in YOGA ? 1.2 : 0.7);
    else { const [n, s] = MOVES[live.move++ % MOVES.length]; play(n, s, n in YOGA || live.clip in YOGA ? 1.2 : 0.7); }
  }
  live.talk += ((live.talking ? 1 : 0) - live.talk) * Math.min(1, dt * 4);
  // Listening, she smiles, blinks and breathes; in the hands together pose her eyes close.
  if (live.line) faceClip(live.line.id, live.line.t);
  else if (live.clip === 'namaste' || (faceNow.id === 'calm1' && faceNow.t < 9)) faceClip('calm1', faceNow.id === 'calm1' ? faceNow.t + dt : 0);
  else if (live.talking) faceClip('q4', faceNow.id === 'q4' ? (faceNow.t + dt) % 6 : 0.3); // words that have no face of their own
  else faceClip('idle1', faceNow.id === 'idle1' ? (faceNow.t + dt) % (FACES.idle1.n / 30) : 0);
  blend(dt); mixer.update(dt);
  const said = Object.keys(mix).reduce((s, n) => s + (n.startsWith('say_') ? actions[n].getEffectiveWeight() : 0), 0), danced = actions.dance?.isRunning() ? actions.dance.getEffectiveWeight() : 0, yoga = Object.keys(YOGA).reduce((s, n) => s + (actions[n].isRunning() ? actions[n].getEffectiveWeight() : 0), 0), k = 0.22 * (1 - danced) * (1 - 0.75 * yoga) * (1 - 0.85 * said), W = 2 * Math.PI * 0.8;     // a slow beat, 96 bpm in half time
  for (const g of GROOVE) {
    g.base.copy(g.node.quaternion);
    const up = g.arm ? 1 + live.talk * (0.9 + 0.8 * live.level) : 1, s = Math.sin(t * W + g.ph), c = Math.sin(t * W * 0.5 + g.ph * 1.7), n = Math.sin(t * 1.37 + g.ph * 3.1);
    g.node.quaternion.multiply(gq.setFromEuler(ge.set(g.a * k * up * (0.7 * s + 0.3 * n), g.b * k * up * c, g.a * k * up * (0.6 * c + 0.4 * n))));
  }
  live.calm += (yoga - live.calm) * Math.min(1, dt);
  live.breath = (live.breath + dt / (3.7 + 1.5 * live.calm)) % 1;                       // one breath: in for two fifths of it, out for the rest
  const f = live.breath, air = (f < 0.4 ? 0.5 - 0.5 * Math.cos(Math.PI * f / 0.4) : 0.5 + 0.5 * Math.cos(Math.PI * (f - 0.4) / 0.6)) * (0.8 + 0.5 * live.calm) * (1 - danced);
  for (const b of BREATH) { if (!GROOVE.some((g) => g.node === b.node)) b.base.copy(b.node.quaternion); b.node.quaternion.multiply(gq.setFromAxisAngle(b.axis, b.a * air)); }
  let y = 0, w = 0; for (const n in actions) { const e = actions[n].isRunning() ? actions[n].getEffectiveWeight() : 0; y += e * (SOLE[n] || 0); w += e; } if (w > 0) jane.position.y = y / w;
}
play('chat1', 7.2);

const janeApi = {
  root: jane, live, ready: Promise.resolve(), firstReady: Promise.resolve(), onLastPose: null,
  position: () => JANE_AT.clone(),
  appear() { jane.visible = blob.visible = true; live.chainAt = -1; },
  hide() { jane.visible = blob.visible = false; live.chainAt = -1; janeApi.quiet(); janeApi.talk(false); },
  chain() { live.chainAt = live.t + 8; },                   // the play button comes up this long after the player arrived, as before
  talk(on, level = 0) { if (on && !live.talking && (live.clip.startsWith('chat') || live.clip in YOGA)) live.until = Math.min(live.until, live.t + 0.4); live.talking = on; live.level += (level - live.level) * 0.35; },
  // One of her phrases, with the body, hands and lips made for it. clock: how
  // far a recording of it has played, in seconds; without one it runs by itself.
  say(text, clock = null) {
    const c = PHRASES.get(keyOf(text)); if (!c) return null;
    live.line = { id: c.id, name: c.name, t: 0, n: c.n, fps: 30, pre: c.pre, clock };
    actions[c.name].time = 0; play(c.name, 60, 0.38);
    return { pre: c.pre, dur: c.dur, words: c.words };
  },
  quiet() { if (live.line) { live.line = null; live.until = live.t; } },
  look(at) { live.target = at ? (live.target || new THREE.Vector3()).copy(at) : null; },   // what she glances at when a phrase points to it
  gesture(name) { if (live.line) return; const n = GESTURE[name]; if (n) play(n, 7.2, 0.6); },
  hit: (ray) => jane.visible && ray.intersectObject(janeHit).length > 0,
};
const eul0 = new THREE.Vector3();
function update(dt, headWorld) {
  viewer.copy(headWorld || eul0.setFromMatrixPosition(camera.matrixWorld));
  beamTime.value += dt;
  for (const f of fans) f.rotation.y += dt * 2.4;
  if (statue) statue.rotation.y -= dt * 0.35;
  if (!jane.visible) { live.t += dt; return; }
  animate(dt); face(dt, live.t);
  if (live.chainAt >= 0 && live.t > live.chainAt) { live.chainAt = -1; janeApi.onLastPose?.(); }
}

// ---- moving about in VR: point at the floor and pull the trigger (or pinch) to teleport, right stick turns, left stick walks ----
const me = new THREE.Vector3(), ray = new THREE.Raycaster();
const GOLD = 0xf2b33d, marker = new THREE.Group();
marker.add(new THREE.Mesh(new THREE.RingGeometry(0.22, 0.28, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, depthTest: false, toneMapped: false })),
  new THREE.Mesh(new THREE.CircleGeometry(0.09, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.7, depthTest: false, toneMapped: false })));
marker.visible = false; marker.renderOrder = 5;
scene.add(marker);
const ARC = 48, hit = new THREE.Vector3(), arcP = new THREE.Vector3(), arcV = new THREE.Vector3();
function throwArc(line, from, dir) {                      // follows the arc until it meets something solid; returns the landing spot or null
  const a = line.geometry.attributes.position; arcP.copy(from); arcV.copy(dir).multiplyScalar(6.5);
  let n = 0, to = null, end = false;
  for (; n < ARC; n++) {
    a.setXYZ(n, arcP.x, arcP.y, arcP.z); if (end) { n++; break; }
    for (let s = 0; s < 4 && !end; s++) {
      arcV.y -= 9.8 * 0.0075; arcP.addScaledVector(arcV, 0.0075);
      const f = floorAt(arcP.x, arcP.z), far = arcP.distanceTo(from) > 0.35;
      if (arcP.y <= (f ?? -0.015) + 0.02) { end = true; if (f !== null) to = [arcP.x, arcP.z]; else to = nearestSpot(arcP.x, arcP.z, 0.7); }
      else if (far && arcP.y > 0.12 && solid(arcP.x, arcP.y, arcP.z)) { end = true; to = nearestSpot(arcP.x, arcP.z, 0.7); }      // a wall or furniture: the free floor beside it
    }
  }
  line.geometry.setDrawRange(0, n); a.needsUpdate = true;
  return to && hit.set(to[0], floorAt(...to), to[1]);
}
function lookSpot(line, from, dir) {                      // Vision Pro: a straight line from your eyes to the floor you look at
  line.geometry.setDrawRange(0, 0); arcP.copy(from); let to = null;
  for (let s = 0; s < 12; s += 0.04) {
    arcP.addScaledVector(dir, 0.04); const f = floorAt(arcP.x, arcP.z);
    if (arcP.y <= (f ?? -0.015) + 0.02) { to = f !== null ? [arcP.x, arcP.z] : nearestSpot(arcP.x, arcP.z, 0.7); break; }
    if (s > 0.5 && arcP.y > 0.12 && solid(arcP.x, arcP.y, arcP.z)) { to = nearestSpot(arcP.x, arcP.z, 0.7); break; }
  }
  return to && hit.set(to[0], floorAt(...to), to[1]);
}

const where = () => me.setFromMatrixPosition((renderer.xr.isPresenting ? renderer.xr.getCamera() : camera).matrixWorld);
function putAt(x, z) { rig.position.x += x - me.x; rig.position.z += z - me.z; rig.updateMatrixWorld(true); me.x = x; me.z = z; }
function turnBy(a) { rig.position.sub(me).applyAxisAngle(THREE.Object3D.DEFAULT_UP, a).add(me); rig.position.y = 0; rig.rotation.y += a; rig.updateMatrixWorld(true); }
function step(dx, dz) {
  const { x, z } = me, go = (a, b) => putAt(x + a, z + b);
  if (floorAt(x, z) === null) { if (nearestSpot(x + dx, z + dz, 0.6)) go(dx, dz); return; }
  if (floorAt(x + dx, z + dz) !== null) go(dx, dz); else if (floorAt(x + dx, z) !== null) go(dx, 0); else if (floorAt(x, z + dz) !== null) go(0, dz);
}
const gaze = (c) => c.userData.moveSrc?.targetRayMode === 'transient-pointer';
let allowed = false, onJane = null; const goFwd = new THREE.Vector3();
const movers = [0, 1, 2, 3].map((i) => {
  const c = renderer.xr.getController(i); rig.add(c);
  const beam = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(ARC * 3), 3)), new THREE.LineBasicMaterial({ color: GOLD, toneMapped: false }));
  beam.frustumCulled = false; beam.visible = false; scene.add(beam);
  const h = { c, beam, aim: false, fresh: false, to: null, jane: false, turned: false, stick: false };
  c.addEventListener('connected', (e) => { c.userData.moveSrc = e.data; });
  c.addEventListener('disconnected', () => { c.userData.moveSrc = null; h.aim = false; beam.visible = false; });
  c.addEventListener('selectstart', () => { if (allowed) h.fresh = true; });
  c.addEventListener('selectend', () => release(h));
  return h;
});
function release(h) {
  if (allowed && h.aim) { if (h.jane) onJane?.(); else if (h.to) { where(); putAt(h.to.x, h.to.z); } }
  h.aim = h.fresh = h.jane = false; h.to = null; h.beam.visible = false;
}
const move = {
  set onJane(f) { onJane = f; },
  // Back to where the flight ended (while the house is out of sight), so the
  // buttons that come up next are in front of the player wherever they went.
  home(yaw) { rig.rotation.y = yaw; rig.updateMatrixWorld(true); const c = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera; me.setFromMatrixPosition(c.matrix).applyMatrix4(rig.matrixWorld); putAt(START.x, START.z); },
  stop() { allowed = false; marker.visible = false; for (const h of movers) { h.aim = h.fresh = false; h.beam.visible = false; } },
  tick(dt, blocked = () => false) {                        // blocked(ray): something with its own use of the trigger is there
    allowed = true; marker.visible = false; where();
    for (const h of movers) {
      const { c, beam } = h, src = c.userData.moveSrc; if (!src) continue;
      const ax = src.gamepad?.axes ?? [], sx = ax[2] ?? 0, sy = ax[3] ?? 0;
      if (src.handedness === 'left') {
        if (Math.hypot(sx, sy) > 0.15) { goFwd.set(0, 0, -1).transformDirection((renderer.xr.isPresenting ? renderer.xr.getCamera() : camera).matrixWorld).setY(0).normalize(); const k = 1.6 * dt; step((goFwd.x * -sy - goFwd.z * sx) * k, (goFwd.z * -sy + goFwd.x * sx) * k); }
      } else {
        if (Math.abs(sx) > 0.7 && Math.abs(sx) > Math.abs(sy) && !h.turned && !h.stick) { h.turned = true; turnBy(-Math.sign(sx) * Math.PI / 6); } else if (Math.abs(sx) < 0.3) h.turned = false;
        if (sy < -0.7 && !h.stick && !h.turned) { h.stick = h.aim = true; } else if (h.stick && sy > -0.3) { h.stick = false; release(h); }
      }
      c.updateWorldMatrix(true, false);
      ray.ray.origin.setFromMatrixPosition(c.matrixWorld); ray.ray.direction.set(0, 0, -1).transformDirection(c.matrixWorld);
      if (h.fresh) { h.fresh = false; if (!blocked(ray.ray)) h.aim = true; }
      if (!h.aim) continue;
      h.to = null; h.jane = !h.stick && janeApi.hit(ray); beam.visible = !gaze(c);
      if (h.jane) { const a = beam.geometry.attributes.position; a.setXYZ(0, ...ray.ray.origin); a.setXYZ(1, JANE_AT.x, 1.2, JANE_AT.z); a.needsUpdate = true; beam.geometry.setDrawRange(0, 2); continue; }
      const to = (gaze(c) ? lookSpot : throwArc)(beam, ray.ray.origin, ray.ray.direction); beam.material.color.setHex(to ? GOLD : 0xd8503c);
      if (to) { h.to = to.clone(); marker.position.copy(to).y += 0.02; marker.visible = true; }
    }
  },
};
return { root: scene, jane: janeApi, update, move, floorAt, debug: { cap, actions, fans, movers, get statue() { return statue; } } };
}

// Bakes the first race's island (jetski/world.js, which grows it in code)
// into files, so the headset only loads it: node tools/world_bake.cjs OUTDIR
// Writes raw arrays and a JSON of their names; world_pack.mjs packs them.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), http = require('http');
const root = path.resolve(__dirname, '../../../..'), out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
let src = fs.readFileSync(root + '/jetski/world.js', 'utf8');
const put = (find, add, after = true) => { if (src.split(find).length !== 2) throw new Error('not once: ' + find); src = src.replace(find, after ? find + add : add + find); };
// Leaves, palms and beach things are ours now: note where they stood and leave them out of the mesh.
put('if (sunk) continue;', ' W.leaves.push(x, y, z, s, 0, 0, 0, 0); continue;');
put('const y = Math.max(0.6, heightAt(x, z) - 0.2, y0 - 0.6);', ' W.palms.push(x, y - 0.3, z, s, dir, hgt, lean, 0);');
put('  function parasol(x, z, a, b) {', ' W.things.push(["parasol", x, Math.max(0.5, heightAt(x, z)), z]); if (x) { rnd(); return; }');
src = src.replace(/deco\.add\(new THREE\.(CylinderGeometry\(2\.2|ConeGeometry\(3\.6|BoxGeometry\(3\.4)/g, '0 && $&');
put('  // Bunting across the canals.', '  W.decoGates = [deco.idx.length];\n', false);
src = src.replace("for (let i = 0; i < 3; i++) {\n        const a = rnd() * 6.28, rr = 0.3 * s;", 'for (let i = 0; i < 0; i++) {\n        const a = rnd() * 6.28, rr = 0.3 * s;');
// Rounder pool toys and ramps, the flamingo with eyes.
for (const [a, b] of [['TorusGeometry(1.5, 0.55, 16, 44)', 'TorusGeometry(1.5, 0.55, 26, 80)'], ['TubeGeometry(neck, 28, 0.3, 14, false)', 'TubeGeometry(neck, 52, 0.3, 24, false)'], ['SphereGeometry(0.46, 18, 12), M4(0, 3.3, -2.2), pink);', 'SphereGeometry(0.46, 32, 22), M4(0, 3.3, -2.2), pink); for (const s of [-1, 1]) { fl.add(new THREE.SphereGeometry(0.115, 14, 10), M4(s * 0.37, 3.42, -2.42), cream); fl.add(new THREE.SphereGeometry(0.075, 12, 8), M4(s * 0.44, 3.43, -2.46), plum); }'],
  ['ConeGeometry(0.2, 0.75, 14)', 'ConeGeometry(0.2, 0.75, 24, 5)'], ['SphereGeometry(1.7, 26, 16)', 'SphereGeometry(1.7, 48, 32)'], ['SphereGeometry(1.0, 22, 14)', 'SphereGeometry(1.0, 40, 26)'], ['ConeGeometry(0.42, 0.9, 14)', 'ConeGeometry(0.42, 0.9, 26, 4)'],
  ['const N = 16;\n    for (let i = 0; i <= N; i++) {\n      const f', 'const N = 64;\n    for (let i = 0; i <= N; i++) {\n      const f'], ['Math.floor(i / 2) % 2 ? pink : yellow;\n      for (const [x, yy]', 'Math.floor(i / 8) % 2 ? pink : yellow;\n      for (const [x, yy]'], ['CylinderGeometry(0.42, 0.42, Math.hypot(RAMP_LEN, RAMP_LIP) + 0.4, 20)', 'CapsuleGeometry(0.42, Math.hypot(RAMP_LEN, RAMP_LIP), 10, 30)']]) { if (src.split(a).length !== 2) throw new Error('not once: ' + a); src = src.replace(a, b); }
src = src.replace('let seed = 4242;', 'const W = (globalThis.W = { leaves: [], palms: [], things: [] });\nlet seed = 4242;');
put('  const course = { SAMPLES, length,', '  Object.assign(W, { landGeo, decoGeo, farGeo, rampGeo, floats, sdf, H, landData, buoyPos, gates, ramps, arches, startBeach, lagoonIsle, sunAt, skyAt, fbm3, noise3, courseNear, land, deco, course: { SAMPLES, length, step, pts, tans, half, walled, wallF, lineLat, cpIdx } });\n', false);
const type = { '.js': 'text/javascript', '.html': 'text/html', '.webp': 'image/webp' };
const server = http.createServer((q, r) => { const p = q.url.split('?')[0]; if (p === '/') { r.setHeader('content-type', 'text/html'); return r.end('<script type="importmap">{"imports":{"three":"/vendor/three.module.js","three/addons/":"/vendor/addons/"}}</script>'); } r.setHeader('content-type', type[path.extname(p)] || 'application/octet-stream'); if (p === '/jetski/world.js') return r.end(src); if (p === '/jetski/sky.js') return r.end(fs.readFileSync(root + p, 'utf8').replace('const BAKE_FRAG', 'export const BAKE_FRAG')); fs.readFile(root + p, (e, d) => (e ? (r.statusCode = 404, r.end()) : r.end(d))); }).listen(0);
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage(); p.on('pageerror', (e) => console.log(e.message)); p.on('console', (m) => console.log(m.text())); await p.goto(`http://localhost:${server.address().port}/`);
  const list = await p.evaluate(async () => {
    const { buildWorld } = await import('/jetski/world.js'), t = performance.now(), world = buildWorld({ sky: { uniforms: {} } }), W = globalThis.W, F = (globalThis.F = {}), add = (n, a) => { F[n] = a; };
    // The light where a plant stands.
    for (const [l, up] of [[W.leaves, 0.6], [W.palms, 6]]) for (let i = 0; i < l.length; i += 8) { const s = W.sunAt(l[i], l[i + 1] + up, l[i + 2], 2.5), k = 0.3 + 0.7 * Math.max(0, Math.min(1, W.skyAt(l[i], l[i + 1] + up, l[i + 2], [2.5, 6, 12]) * 1.5 - 0.1)); if (l === W.leaves) { l[i + 6] = k; l[i + 7] = s; } else l[i + 7] = s; }
    add('leaves', new Float32Array(W.leaves)); add('palms', new Float32Array(W.palms));
    // Rock near the course gets finer: edges are split by one rule for both faces that share them, so it stays closed.
    const refine = (g) => {
      let P = [...g.attributes.position.array], N = [...g.attributes.normal.array], C = [...g.attributes.color.array], K = []; for (let i = 2; i < g.attributes.bake.array.length; i += 3) K.push(g.attributes.bake.array[i]); let I = [...g.index.array]; const base = K.length;
      for (let round = 0; round < 2; round++) {
        const mid = new Map(), next = [], cut = (a, b) => {
          const key = a < b ? a * 1e6 + b : b * 1e6 + a, had = mid.get(key); if (had !== undefined) return had; let v = -1;
          if (K[a] === 0 && K[b] === 0) {
            const x = (P[a * 3] + P[b * 3]) / 2, y = (P[a * 3 + 1] + P[b * 3 + 1]) / 2, z = (P[a * 3 + 2] + P[b * 3 + 2]) / 2, l = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]), d = W.courseNear(x, z, 3).clear, want = y < -0.6 ? 99 : d < 10 ? 1.25 : d < 28 ? 2.0 : 99;
            if (l > want) {
              let nx = N[a * 3] + N[b * 3], ny = N[a * 3 + 1] + N[b * 3 + 1], nz = N[a * 3 + 2] + N[b * 3 + 2]; const q = Math.hypot(nx, ny, nz) || 1; nx /= q; ny /= q; nz /= q;
              const ridge = 1 - Math.abs(W.noise3(x * 0.55, y * 0.22, z * 0.55) * 2 - 1), h = (ridge - 0.62) * 0.9 + (W.fbm3(x * 0.9, y * 0.9, z * 0.9, 2) - 0.5) * 0.7, k = y > 2 ? Math.min(0.6, l * 0.22) * h : 0; v = K.length;
              P.push(x + nx * k, y + ny * k * 0.5, z + nz * k); N.push(nx, ny, nz); K.push(0); for (let j = 0; j < 3; j++) C.push((C[a * 3 + j] + C[b * 3 + j]) / 2);
            }
          }
          mid.set(key, v); return v;
        };
        for (let t = 0; t < I.length; t += 3) {
          const a = I[t], b = I[t + 1], c = I[t + 2], e = cut(a, b), f = cut(b, c), g = cut(c, a), n = (e >= 0) + (f >= 0) + (g >= 0);
          if (n === 0) next.push(a, b, c); else if (n === 3) next.push(a, e, g, e, b, f, g, f, c, e, f, g);
          else if (n === 1) { if (e >= 0) next.push(a, e, c, e, b, c); else if (f >= 0) next.push(a, b, f, a, f, c); else next.push(a, b, g, b, c, g); }
          else if (e < 0) next.push(c, g, f, a, b, f, a, f, g); else if (f < 0) next.push(a, e, g, e, b, c, e, c, g); else next.push(b, f, e, a, e, f, a, f, c);
        }
        I = next;
      }
      // Normals from the faces around each point, then its light.
      const A = new Float64Array(P.length); for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; for (const o of [a, b, c]) for (let j = 0; j < 3; j++) A[o + j] += n[j]; }
      const B = new Float32Array(K.length * 3), old = g.attributes.bake.array;
      for (let i = 0; i < K.length; i++) { const l = Math.hypot(A[i * 3], A[i * 3 + 1], A[i * 3 + 2]) || 1; for (let j = 0; j < 3; j++) A[i * 3 + j] /= l; if (i < base) { for (let j = 0; j < 3; j++) B[i * 3 + j] = old[i * 3 + j]; continue; } const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; B[i * 3] = W.sunAt(x, y + 0.4, z, 1.6); B[i * 3 + 1] = 0.3 + 0.7 * Math.max(0, Math.min(1, W.skyAt(x, y + 0.3, z, [2.5, 6, 12]) * 1.5 - 0.1)); B[i * 3 + 2] = 0; }
      const at = (a) => ({ array: a }); return { attributes: { position: at(new Float32Array(P)), normal: at(new Float32Array(A)), color: at(new Float32Array(C)), bake: at(B) }, index: at(I) };
    };
    const geo = (n, g) => { for (const a of ['position', 'normal', 'color', 'bake']) add(`${n}.${a}`, g.attributes[a].array); add(`${n}.index`, new Uint32Array(g.index.array)); };
    geo('land', refine(W.landGeo)); geo('deco', W.decoGeo); geo('far', W.farGeo); geo('ramp', W.rampGeo); const seen = new Map(); for (const f of W.floats) if (!seen.has(f.geometry)) { const n = 'float' + seen.size; seen.set(f.geometry, n); geo(n, f.geometry); }
    add('sdf', W.sdf); add('landData', new Uint8Array(W.landData)); add('H', W.H);
    const c = W.course, r2 = (v, k = 1e4) => Math.round(v * k) / k, v3 = (v) => [r2(v.x), r2(v.y), r2(v.z)];
    F.meta = { samples: c.SAMPLES, length: c.length, step: c.step, pts: c.pts.flatMap((p) => [r2(p.x), r2(p.z)]), tans: c.tans.flatMap((p) => [r2(p.x, 1e6), r2(p.z, 1e6)]), half: [...c.half].map((v) => r2(v)), walled: [...c.walled], wallF: [...c.wallF].map((v) => r2(v)), lineLat: [...c.lineLat].map((v) => r2(v)), cpIdx: c.cpIdx, buoys: W.buoyPos.map(([x, z, s]) => [r2(x), r2(z), s]), gates: W.gates.map((g) => ({ idx: g.idx, half: r2(g.half), height: g.height })), ramps: W.ramps.map((r) => r.idx), arches: W.arches.map((a) => a.idx), floats: W.floats.map((f) => ({ kind: +seen.get(f.geometry).slice(5), x: f.position.x, z: f.position.z, yaw: r2(f.rotation.y), ph: r2(f.userData.ph), spin: r2(f.userData.base, 1e6) })), things: W.things, hut: [W.startBeach.x + 4, W.startBeach.z - 6], isles: [[W.lagoonIsle.x, W.lagoonIsle.z], [W.startBeach.x, W.startBeach.z]] };
    // The sunset, drawn once at twice the size: square roots of a quarter of the light.
    const T = await import('three'), { BAKE_FRAG, SUN_DIR } = await import('/jetski/sky.js'), R = new T.WebGLRenderer({ preserveDrawingBuffer: true }), SW = 4096, SH = 1024; R.setPixelRatio(1); R.setSize(SW, SH);
    const rt = new T.WebGLRenderTarget(SW, SH, { type: T.FloatType, depthBuffer: false }), sc = new T.Scene(), q = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: { sunDir: { value: SUN_DIR } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: BAKE_FRAG, depthTest: false })); q.frustumCulled = false; sc.add(q);
    R.setRenderTarget(rt); R.render(sc, new T.Camera()); const px = new Float32Array(SW * SH * 4); R.readRenderTargetPixels(rt, 0, 0, SW, SH, px); const sky = new Uint8Array(SW * SH * 4); let top = 0; for (let i = 0; i < px.length; i++) { const v = i % 4 === 3 ? px[i] : Math.sqrt(Math.max(0, px[i]) / 4); top = Math.max(top, v); sky[i] = Math.max(0, Math.min(255, v * 255 + Math.random())); } add('sky', sky); console.log('sky max', top);
    const sd = SUN_DIR, su = Math.atan2(sd.z, sd.x) / 6.28318 + 0.5, sv = (Math.asin(sd.y) + 0.15) / 1.7208; F.meta.sun = [sd.x, sd.y, sd.z]; F.meta.cloudAtSun = px[(Math.floor(sv * SH) * SW + Math.floor(su * SW)) * 4 + 3];
    console.log('built in', Math.round(performance.now() - t), JSON.stringify(world.stats));
    return Object.entries(F).filter(([k]) => k !== 'meta').map(([k, a]) => [k, a.constructor.name, a.length]);
  });
  for (const [k, , n] of list) { const s = await p.evaluate((k) => { const a = F[k], u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }, k); fs.writeFileSync(`${out}/${k}.raw`, Buffer.from(s, 'base64')); }
  fs.writeFileSync(out + '/meta.json', JSON.stringify(await p.evaluate(() => F.meta))); fs.writeFileSync(out + '/arrays.json', JSON.stringify(list)); console.log(list.map((l) => l[0] + ' ' + l[2]).join(', ')); await b.close(); server.close();
})().catch((e) => { console.log(e); process.exit(1); });

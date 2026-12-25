// Simplifies the marching-cubes surface chunk by chunk (two levels of detail).
// Chunk borders are locked, so chunks and levels always meet.
//   node simplify.mjs DIR       reads v.bin, f.bin, chunks.json; writes lod.json, lod.bin
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { MeshoptSimplifier: S } = await import(createRequire(process.env.NPM_DIR + '/').resolve('meshoptimizer'));
await S.ready;
const dir = process.argv[2];
const buf = (n) => { const b = fs.readFileSync(`${dir}/${n}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const V = new Float32Array(buf('v.bin')), F = new Uint32Array(buf('f.bin')), chunks = JSON.parse(fs.readFileSync(`${dir}/chunks.json`));
const out = [], bins = []; let off = 0, total = [0, 0];
for (const c of chunks) {
  const map = new Map(), loc = [], idx = new Uint32Array((c.b - c.a) * 3);
  for (let i = c.a * 3, j = 0; i < c.b * 3; i++, j++) {
    let k = map.get(F[i]); if (k === undefined) { k = loc.length; loc.push(F[i]); map.set(F[i], k); }
    idx[j] = k;
  }
  const P = new Float32Array(loc.length * 3);
  loc.forEach((g, i) => { P[i * 3] = V[g * 3]; P[i * 3 + 1] = V[g * 3 + 1]; P[i * 3 + 2] = V[g * 3 + 2]; });
  // Detail where the rider passes, less where nobody gets close.
  const e0 = Math.min(0.75, 0.10 + Math.max(0, c.near - 12) * 0.006);
  const run = (src, err) => S.simplify(src, P, 3, 0, err, ['ErrorAbsolute', 'LockBorder', 'Prune'])[0];
  const lods = [run(idx, e0)]; lods.push(run(lods[0], Math.max(0.55, e0 * 2.6)));
  const rec = { near: c.near, lods: [] };
  lods.forEach((ix, l) => {
    const m = new Map(), g = []; const o = new Uint32Array(ix.length);
    ix.forEach((k, i) => { let q = m.get(k); if (q === undefined) { q = g.length; g.push(loc[k]); m.set(k, q); } o[i] = q; });
    const gb = Buffer.from(Uint32Array.from(g).buffer), ob = Buffer.from(o.buffer);
    rec.lods.push({ v: g.length, i: o.length, off }); off += gb.length + ob.length; bins.push(gb, ob); total[l] += o.length / 3;
  });
  out.push(rec);
}
fs.writeFileSync(`${dir}/lod.bin`, Buffer.concat(bins)); fs.writeFileSync(`${dir}/lod.json`, JSON.stringify(out));
console.log('chunks', out.length, 'tris', total, 'max verts', Math.max(...out.map((c) => c.lods[0].v)));

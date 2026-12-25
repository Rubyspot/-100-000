// Compresses the baked land with meshoptimizer: node pack.mjs DIR ASSET_DIR
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { MeshoptEncoder: E } = await import(createRequire(process.env.NPM_DIR + '/').resolve('meshoptimizer'));
await E.ready;
const [, , dir, A] = process.argv, meta = JSON.parse(fs.readFileSync(`${dir}/land.json`)), raw = fs.readFileSync(`${dir}/land.raw`);
let at = 0, off = 0; const bins = [];
for (const c of meta) for (const l of c.lods) {
  const v = new Uint8Array(raw.subarray(at, at + l.v * 16)); at += l.v * 16;
  const i = new Uint8Array(raw.subarray(at, at + l.i * 2)); at += l.i * 2; if (at % 4) at += 2;
  let ix = new Uint32Array(new Uint16Array(i.buffer, 0, l.i));
  const [remap, n] = E.reorderMesh(ix, true, true), v2 = new Uint8Array(v.length);
  for (let k = 0; k < l.v; k++) if (remap[k] !== 0xffffffff) v2.set(v.subarray(k * 16, k * 16 + 16), remap[k] * 16);
  const ev = E.encodeVertexBuffer(v2.subarray(0, n * 16), n, 16), ei = E.encodeIndexBuffer(new Uint8Array(new Uint16Array(ix).buffer), l.i, 2);
  l.v = n; l.vo = off; l.vb = ev.length; off += ev.length; l.io = off; l.ib = ei.length; off += ei.length; bins.push(ev, ei);
}
fs.writeFileSync(`${A}/land.bin`, Buffer.concat(bins)); fs.writeFileSync(`${A}/land.json`, JSON.stringify(meta));
console.log('land.bin', off);

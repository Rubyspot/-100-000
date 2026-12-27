// Compresses the baked land with meshoptimizer: node pack.mjs DIR ASSET_DIR
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { MeshoptEncoder: E, MeshoptSimplifier: S } = await import(createRequire(process.env.NPM_DIR + '/').resolve('meshoptimizer'));
await E.ready; await S.ready;
const [, , dir, A] = process.argv, meta = JSON.parse(fs.readFileSync(`${dir}/land.json`)), raw = fs.readFileSync(`${dir}/land.raw`);
let at = 0, off = 0; const sum = [0, 0]; const bins = [];
for (const c of meta) for (const l of c.lods) {
  const v = Uint8Array.from(raw.subarray(at, at + l.v * 16)); at += l.v * 16;
  const i = Uint8Array.from(raw.subarray(at, at + l.i * 2)); at += l.i * 2; if (at % 4) at += 2;
  let ix = new Uint32Array(new Uint16Array(i.buffer, 0, l.i));
  if (c.name === 'stone') { // Only as many triangles as the shape and its baked light need.
    const q = new Uint16Array(v.buffer, v.byteOffset), P = new Float32Array(l.v * 3), T = new Float32Array(l.v * 5), i8 = new Int8Array(v.buffer, v.byteOffset); for (let k = 0; k < l.v; k++) { for (let a = 0; a < 3; a++) { P[k * 3 + a] = q[k * 8 + a] / 65535 * c.size[a]; T[k * 5 + a] = i8[k * 16 + 8 + a] / 127; } T[k * 5 + 3] = v[k * 16 + 15] / 255; T[k * 5 + 4] = i8[k * 16 + 11] / 127; }
    ix = S.simplifyWithAttributes(ix, P, 3, T, 5, [0.12, 0.12, 0.12, 0.5, 0.25], null, 0, 0.10, ['ErrorAbsolute', 'LockBorder'])[0]; l.i = ix.length;
  }
  const [remap, n] = E.reorderMesh(ix, true, true), v2 = new Uint8Array(v.length);
  for (let k = 0; k < l.v; k++) if (remap[k] !== 0xffffffff) v2.set(v.subarray(k * 16, k * 16 + 16), remap[k] * 16);
  const ev = E.encodeVertexBuffer(v2.subarray(0, n * 16), n, 16), ei = E.encodeIndexBuffer(new Uint8Array(new Uint16Array(ix).buffer), l.i, 2);
  // Seen from afar: fewer triangles over the same corners. The cell's edge stays, so cells still meet.
  let f = null; if (c.name === 'stone') { const P = new Float32Array(n * 3), q = new Uint16Array(v2.buffer, v2.byteOffset); for (let k = 0; k < n; k++) for (let a = 0; a < 3; a++) P[k * 3 + a] = q[k * 8 + a] / 65535 * c.size[a]; f = new Uint16Array(S.simplify(new Uint32Array(ix), P, 3, 0, 0.45, ['ErrorAbsolute', 'LockBorder'])[0]); }
  l.v = n; l.vo = off; l.vb = ev.length; off += ev.length; l.io = off; l.ib = ei.length; off += ei.length; bins.push(ev, ei); if (f) { const e = E.encodeIndexBuffer(new Uint8Array(f.buffer), f.length, 2); l.far = [f.length, off, e.length]; off += e.length; bins.push(e); sum[0] += l.i / 3; sum[1] += f.length / 3; }
}
fs.writeFileSync(`${A}/land.bin`, Buffer.concat(bins)); fs.writeFileSync(`${A}/land.json`, JSON.stringify(meta));
console.log('land.bin', off, 'triangles near, far', sum);

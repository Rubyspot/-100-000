// The jetski seen from ten metres and more: fewer triangles over the same
// corners, added to the end of ski.bin. After ski.py: node ski_far.mjs ASSET_DIR
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { MeshoptSimplifier: S } = await import(createRequire(process.env.NPM_DIR + '/').resolve('meshoptimizer')); await S.ready;
const A = process.argv[2], meta = JSON.parse(fs.readFileSync(`${A}/ski.json`)), size = meta.parts.reduce((n, p) => n + p.v * 20 + p.i * 4, 0), raw = fs.readFileSync(`${A}/ski.bin`).subarray(0, size), out = [raw]; let o = 0;
for (const p of meta.parts) {
  const at = (n) => { const b = raw.subarray(o, o + n); o += n; return b.buffer.slice(b.byteOffset, b.byteOffset + n); }, P = new Float32Array(at(p.v * 12)), N = new Int8Array(at(p.v * 4)), C = new Uint8Array(at(p.v * 4)), I = new Uint32Array(at(p.i * 4)), T = new Float32Array(p.v * 5);
  for (let k = 0; k < p.v; k++) { for (let a = 0; a < 3; a++) T[k * 5 + a] = N[k * 4 + a] / 127; T[k * 5 + 3] = N[k * 4 + 3]; T[k * 5 + 4] = C[k * 4] / 255; }
  const far = S.simplifyWithAttributes(I, P, 3, T, 5, [0.02, 0.02, 0.02, 1, 0.02], null, 0, 0.018, ['ErrorAbsolute'])[0]; p.far = far.length; out.push(Buffer.from(Uint32Array.from(far).buffer)); console.log(p.i / 3, p.far / 3);
}
fs.writeFileSync(`${A}/ski.bin`, Buffer.concat(out)); fs.writeFileSync(`${A}/ski.json`, JSON.stringify(meta));

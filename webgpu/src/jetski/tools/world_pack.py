"""Cuts the baked island into cells and writes the race's data files:
python world_pack.py RAW_DIR WORK_DIR ASSET_DIR, then node pack.mjs WORK_DIR ASSET_DIR"""
import json, gzip, sys, numpy as np
from PIL import Image
R, W, A = sys.argv[1:4]
types = {'Float32Array': np.float32, 'Uint32Array': np.uint32, 'Uint8Array': np.uint8}
D = {k: np.fromfile(f'{R}/{k}.raw', types[t]) for k, t, n in json.load(open(R + '/arrays.json'))}
meta = json.load(open(R + '/meta.json'))
def mesh(n): return [D[f'{n}.{a}'].reshape(-1, 3) for a in ('position', 'normal', 'color', 'bake')], D[f'{n}.index'].reshape(-1, 3)
(land, li), (deco, di) = mesh('land'), mesh('deco')
rock = deco[3][di[:, 0], 2] == 0                                   # the arches are rock: they join the land
far, fi = mesh('far')
def join(parts):
    v = [np.concatenate([p[0][k] for p in parts]) for k in range(4)]; o = np.cumsum([0] + [len(p[0][0]) for p in parts]); return v, np.concatenate([p[1].astype(np.int64) + o[i] for i, p in enumerate(parts)])
stone, si = join([(land, li), (deco, di[rock])]); paint, pi = join([(deco, di[~rock]), (far, fi)])
out, raws, LIM = [], [], 40000
def emit(name, v, idx, cell):
    P, N, C, B = v; idx = idx[np.linalg.norm(np.cross(P[idx[:, 1]] - P[idx[:, 0]], P[idx[:, 2]] - P[idx[:, 0]]), axis=1) > 1e-7]
    # Rock deep under the sea is never seen.
    idx = idx[(P[idx, 1].max(1) > -3.0)]; c = P[idx].mean(1).clip(-429, 429); key = np.zeros(len(idx), int) if not cell else (np.floor(c[:, 0] / cell).astype(int) + 500) * 1000 + np.floor(c[:, 2] / cell).astype(int) + 500
    for k in np.unique(key):
        t = idx[key == k]
        for s in range(0, len(t), LIM):
            u, r = np.unique(t[s:s + LIM], return_inverse=True); p = P[u]; lo, hi = p.min(0), p.max(0); lo = np.floor(lo / STEP) * STEP; size = np.full(3, STEP * 65535) if name == 'stone' else np.maximum(hi - lo, 1e-3); assert (hi - lo <= size + 1e-3).all(), (hi - lo); n = len(u); b = np.zeros(n, [('q', '<u2', 4), ('n', 'i1', 4), ('c', 'u1', 4)])
            nn = N[u] / np.maximum(np.linalg.norm(N[u], axis=1, keepdims=True), 1e-6)
            b['q'][:, :3] = np.round((p - lo) / size * 65535); b['q'][:, 3] = np.round(B[u, 2] / 5 * 65535); b['n'][:, :3] = np.round(nn * 127); b['n'][:, 3] = np.round(np.clip(B[u, 1], 0, 1) * 127)
            b['c'][:, :3] = np.round(np.sqrt(np.clip(C[u], 0, 1)) * 255); b['c'][:, 3] = np.round(np.clip(B[u, 0], 0, 1) * 255)
            assert n < 65536; raws.append(b.tobytes()); i = r.reshape(-1).astype('<u2').tobytes(); raws.append(i + b'\0' * (-len(i) % 4)); out.append(dict(name=name, min=[float(x) for x in lo], max=[float(x) for x in hi], size=[float(x) for x in size], lods=[dict(v=n, i=len(t[s:s + LIM]) * 3)]))
# Every cell counts in the same 2.2 mm steps, so neighbours meet exactly.
STEP = 0.0022
def snap(v): v[0][:] = np.round(v[0] / STEP) * STEP
snap(stone); emit('stone', stone, si, 110); emit('paint', paint, pi, 330)
for n in ('ramp', 'float0', 'float1'): v, i = mesh(n); emit(n, v, i, 0)
open(W + '/land.raw', 'wb').write(b''.join(raws)); json.dump(out, open(W + '/land.json', 'w')); print(len(out), 'cells', sum(o['lods'][0]['i'] for o in out) // 3, 'triangles')
gz = lambda n, a: open(f'{A}/{n}.bin.gz', 'wb').write(gzip.compress(a.tobytes(), 9, mtime=0))
gz('shore', np.round(np.clip(D['sdf'], -40, 60) * 256).astype('<i2')); gz('watermap', D['landData']); gz('plants', np.concatenate([D['palms'], D['leaves']])); meta['palms'] = len(D['palms']) // 8; meta['leaves'] = len(D['leaves']) // 8
json.dump(meta, open(A + '/course.json', 'w'), separators=(',', ':'))
Image.fromarray(D['sky'].reshape(1024, 4096, 4)[:, :, :3]).save(A + '/sky.webp', quality=99, method=6)

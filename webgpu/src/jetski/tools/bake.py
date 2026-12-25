"""Bakes light into the simplified land and writes the game's world files.
   python bake.py DIR ASSET_DIR      (after world_gen.py and simplify.mjs)"""
import sys, json, gzip, re
import numpy as np
from numba import njit, prange
from scipy import ndimage as ndi
from PIL import Image
DIR, A = sys.argv[1:3]
src = open(__file__.replace('bake.py', 'world_gen.py')).read()
# The ray marchers live in world_gen.py; take them from there.
ns = {'np': np, 'njit': lambda **k: njit(parallel=True), 'prange': prange}
for name in ('rays', 'lamps', 'sphere'):
    m = re.search(r'(@njit\(parallel=True, cache=True\)\n)?def '+name+r'\(.*?(?=\n@njit|\n\S)', src, re.S); exec(m.group(0), ns)
D = np.load(f'{DIR}/D.npy', mmap_mode='r'); D = np.ascontiguousarray(D); M = np.load(f'{DIR}/M.npy')
C = json.load(open(f'{DIR}/course.json')); lod = json.load(open(f'{DIR}/lod.json')); raw = open(f'{DIR}/lod.bin', 'rb').read()
V = np.fromfile(f'{DIR}/v.bin', '<f4').reshape(-1, 3); H = .6; X0, Z0, X1, Z1 = C['rect']; Y0 = -2.4; O = np.array([X0, Y0, Z0])
SUN = np.array(C['sun']); L = np.array(C['lamps'])
def grad(P):
    g = np.stack([ndi.map_coordinates(D, ((P+e-O)/H).T, order=1, mode='nearest')-ndi.map_coordinates(D, ((P-e-O)/H).T, order=1, mode='nearest') for e in np.eye(3)*.55], 1)
    return -g/np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-6)
used = np.unique(np.concatenate([np.frombuffer(raw, '<u4', l['v'], l['off']) for c in lod for l in c['lods']]))
P = V[used].astype(np.float32); N = grad(P).astype(np.float32)
ao, sun = ns['rays'](P, N, D, X0, Y0, Z0, H, SUN, ns['sphere'](220), None, 60.0)
lamp = ns['lamps'](P, N, D, L, X0, Y0, Z0, H)
ij = np.clip(((P-N*.2-O)/H).round().astype(int), 0, np.array(D.shape)-1); mat = M[ij[:, 0], ij[:, 1], ij[:, 2]]
print('baked', len(P), 'ao', ao.mean().round(2), 'sun', sun.mean().round(2), 'lamp max', lamp.max().round(2), 'mat', np.bincount(mat))
lut = np.zeros(len(V), np.int64); lut[used] = np.arange(len(used))
q = np.round((P-O)/np.array([X1-X0, 80, Z1-Z0])*65535).clip(0, 65535).astype('<u2')
b8 = lambda x: np.clip(np.round(x*255), 0, 255).astype(np.uint8)
rec = np.zeros(len(P), [('p', '<u2', 3), ('s', '<u2'), ('n', 'i1', 3), ('v', 'i1'), ('c', 'u1', 4)])
rec['p'] = q; rec['n'] = np.round(N*127); rec['v'] = (mat == 2)*127
rec['c'] = np.stack([b8(ao), b8(sun), b8(np.sqrt(lamp/4)), b8(mat == 1)], 1)
out = b''; meta = []
for c in lod:
    m = {'lods': []}
    for l in c['lods']:
        g = lut[np.frombuffer(raw, '<u4', l['v'], l['off'])]; ix = np.frombuffer(raw, '<u4', l['i'], l['off']+4*l['v'])
        m['lods'].append({'v': l['v'], 'i': l['i']}); out += rec[g].tobytes()+ix.astype('<u2').tobytes()
        if len(out) % 4: out += b'\0\0'
        if l is c['lods'][0]:
            p = P[g]; m['min'] = p.min(0).round(2).tolist(); m['max'] = p.max(0).round(2).tolist()
    meta.append(m)
open(f'{DIR}/land.raw', 'wb').write(out); json.dump(meta, open(f'{DIR}/land.json', 'w'))
print('land', len(out)//1000, 'KB raw')

# ---------- 2D maps ----------
Z = np.load(f'{DIR}/maps.npz'); rng = np.random.default_rng(5)
def gz(name, arr): open(f'{A}/{name}.gz', 'wb').write(gzip.compress(arr.tobytes(), 9)); print(name, arr.shape, arr.dtype, len(gzip.compress(arr.tobytes(), 6))//1000, 'KB')
col = Z['col']; gz('collision.bin', np.clip(np.round(col*10), -127, 127).astype(np.int8).T)           # rows are z
depth = Z['depth']; half = lambda a: a[::2, ::2]
gz('seabed.bin', half(ndi.uniform_filter(depth, 2)).T.astype('<f2'))
calm = np.clip(ndi.gaussian_filter(np.clip(Z['shore'], 0, 60), 4)/26, 0, 1)
roofy = np.zeros_like(calm)
calm = np.clip(.13+.87*calm, 0, 1)
hor = Z['hor']; n0, n1 = Z['wao'].shape
fit = lambda a, s: np.asarray(ndi.zoom(a, (s[0]/a.shape[0], s[1]/a.shape[1]), order=1))
s = half(depth).shape
li = np.stack([Z['wsun'], Z['wao'], np.sqrt(Z['wlamp']/4), fit(calm, (n0, n1))], -1); li[..., :3] = np.stack([ndi.gaussian_filter(li[..., i], .7) for i in range(3)], -1)
gz('waterlight.bin', b8(li).transpose(1, 0, 2))
h2 = np.stack([ndi.uniform_filter(hor[..., i], 2)[::2, ::2] for i in range(8)], -1); gz('horizon.bin', b8(h2).transpose(1, 0, 2))
C['maps'] = {'collision': list(col.T.shape), 'seabed': list(half(depth).T.shape), 'waterlight': [n1, n0], 'horizon': list(h2.transpose(1, 0, 2).shape[:2])}
# Seabed colour: pale sand, darker reef with coral tints, weed patches.
def noise(shape, step, seed): r = np.random.default_rng(seed); return ndi.zoom(r.normal(size=(shape[0]//step+4, shape[1]//step+4)), step, order=3)[:shape[0], :shape[1]]
S = depth.shape; reef = Z['reef'][..., None]; wv = noise(S, 26, 1)+.6*noise(S, 9, 2); weed = np.clip((wv-.75)*1.6, 0, 1)*np.clip((-depth-1.4)/2, 0, 1)
sand = np.array([.80, .70, .52])*(1+.05*noise(S, 5, 3)[..., None]+.05*noise(S, 40, 4)[..., None])
cor = np.stack([.30+.16*noise(S, 3, 6), .27+.08*noise(S, 4, 7), .20+.09*noise(S, 3, 8)], -1)*(.8+.35*rng.normal(size=S)[..., None]*.5)
a = sand*(1-weed[..., None]*.72)+np.array([.10, .16, .07])*weed[..., None]*.72; a = a*(1-reef)+np.clip(cor, .05, .8)*reef
rock = np.clip(1-(col/3.0), 0, 1)[..., None]*(Z['sand'] < -1.5)[..., None]; a = a*(1-rock*.75)+np.array([.26, .25, .19])*rock*.75
wet = np.clip(1-(depth+.1)/.5, .62, 1)[..., None]; a = a*np.where(depth[..., None] > -.1, 1, 1)
im = Image.fromarray(b8(np.clip(a, 0, 1)**(1/2.2)).transpose(1, 0, 2)); im.resize((1024, 1024), Image.LANCZOS).save(f'{A}/seabed.webp', quality=88)

# ---------- plants ----------
dC, hf, xs, zs = Z['dC'], Z['half'], Z['xs'], Z['zs']
at = lambda a, x, z: a[np.clip(((x-X0)/H).astype(int), 0, a.shape[0]-1), np.clip(((z-Z0)/H).astype(int), 0, a.shape[1]-1)]
def ground(x, z):
    i = np.clip(((x-X0)/H).astype(int), 0, D.shape[0]-1); k = np.clip(((z-Z0)/H).astype(int), 0, D.shape[2]-1)
    colm = D[i, :, k] > 0; top = D.shape[1]-1-np.argmax(colm[:, ::-1], 1); return np.where(colm.any(1), Y0+top*H, -9.)
def poisson(x, z, r):
    from scipy.spatial import cKDTree
    t = cKDTree(np.stack([x, z], 1)); keep = np.ones(len(x), bool)
    for i in range(len(x)):
        if keep[i]:
            for j in t.query_ball_point((x[i], z[i]), r[i]):
                if j > i: keep[j] = False
    return keep
x = rng.uniform(X0, X1, 60000); z = rng.uniform(Z0, Z1, 60000)
sd = at(Z['sand'], x, z); ok = (sd > .75) & (at(dC, x, z)-at(hf, x, z) > 5) & (at(Z['land'], x, z) < -2.5); x, z, sd = x[ok], z[ok], sd[ok]
k = poisson(x, z, rng.uniform(3.2, 9, len(x))); palms = np.stack([x[k], sd[k]-.1, z[k], rng.uniform(.78, 1.25, k.sum()), rng.uniform(0, 6.283, k.sum()), rng.integers(0, 3, k.sum())], 1)
if len(palms) > 150: palms = palms[rng.permutation(len(palms))[:150]]
# leaf clumps along the rims and ledges you can see from the water, and trees on the crowns
pick = np.nonzero((mat == 2) & (P[:, 1] > 5) & (N[:, 1] > .1))[0]; pick = pick[rng.permutation(len(pick))]
d = at(dC, P[pick, 0], P[pick, 2]); pick = pick[d < 75][:60000]
k = poisson(P[pick, 0], P[pick, 2], np.interp(at(dC, P[pick, 0], P[pick, 2]), [8, 25, 75], [1.5, 2.4, 4.6])); pk = pick[k]
clumps = np.concatenate([P[pk]-N[pk]*.25, np.interp(at(dC, P[pk, 0], P[pk, 2]), [8, 75], [1.0, 1.7])[:, None]*rng.uniform(.7, 1.3, (len(pk), 1)), rng.uniform(0, 6.283, (len(pk), 1)), rng.integers(0, 3, (len(pk), 1))], 1)
# vines and shrubs that hang from ledges in the canyons
pick = np.nonzero((mat == 0) & (N[:, 1] < -.05) & (P[:, 1] > 4) & (P[:, 1] < 26))[0]; pick = pick[rng.permutation(len(pick))]; pick = pick[at(dC, P[pick, 0], P[pick, 2]) < 26]
k = poisson(P[pick, 0]+P[pick, 1]*.5, P[pick, 2]+P[pick, 1]*.5, rng.uniform(3.5, 9.5, len(pick))); vk = pick[k]
vines = np.concatenate([P[vk], rng.uniform(.45, 1.25, (len(vk), 1)), np.arctan2(N[vk, 0], N[vk, 2])[:, None], rng.integers(0, 2, (len(vk), 1))], 1)
def lit(p, off, push=None):
    q = p[:, :3].astype(np.float32)+(0 if push is None else push.astype(np.float32))+np.array([0, off, 0], np.float32); n = np.zeros_like(q); n[:, 1] = 1
    a, s = ns['rays'](q, n, D, X0, Y0, Z0, H, SUN, ns['sphere'](90), None, 60.0); return np.concatenate([p, a[:, None], s[:, None]], 1)
palms, clumps, vines = lit(palms, 6), lit(clumps, .6), lit(vines, -1.0, N[vk]*np.array([1.6, 0, 1.6]))
vines = vines[vines[:, 6] > .3]; vines[:, 7] *= .45            # none in the dark of the cave
C['palms'] = np.round(palms, 2).tolist(); print('palms', len(palms), 'clumps', len(clumps), 'vines', len(vines))
gz('plants.bin', np.concatenate([clumps, vines]).astype('<f2') if 0 else np.concatenate([clumps, vines]).astype('<f4')); C['plants'] = [len(clumps), len(vines)]
C['pts'] = np.round(np.array(C['pts']), 2).tolist()
json.dump(C, open(f'{A}/course.json', 'w'), separators=(',', ':'))

"""Stands the huts, the bar, parasols and piers on the beaches: finds dry sand
with room round it near the course, turns each one to the water and writes
`props` into course.json with the sun and sky it gets.
  python place.py WORKDIR ASSETS"""
import sys, json, numpy as np
from scipy import ndimage as nd
W, A = sys.argv[1:3]
m = np.load(f'{W}/maps.npz'); C = json.load(open(f'{A}/course.json')); P = np.array(C['pts'])
sand, land, top, dC, half, xs, zs = (m[k] for k in ('sand', 'land', 'top', 'dC', 'half', 'xs', 'zs')); H = xs[1]-xs[0]
sun = np.array(C['sun']); rng = np.random.default_rng(4)
palms = np.array([[p[0], p[2]] for p in C['palms']])
wall = nd.distance_transform_edt(land < -1.5)*H                      # metres to the nearest rock
gx, gz = np.gradient(nd.gaussian_filter(sand, 3), H); slope = np.hypot(gx, gz)
used = []                                                            # x, z, radius
def light(x, y, z):
    t = np.arange(2, 140, 1.5); i = np.clip(((x+sun[0]*t-xs[0])/H).astype(int), 0, len(xs)-1); k = np.clip(((z+sun[2]*t-zs[0])/H).astype(int), 0, len(zs)-1)
    h = np.where(land[i, k] > -1, np.maximum(top[i, k], 0), 0); over = (h-(y+sun[1]*t)).max(); return float(np.clip(0.5-over/3, 0, 1))
def find(kind, n, lo, hi, room, near, far, apart, grade=0.4):
    out = []; d = dC-half; ok = (sand > lo) & (sand < hi) & (wall > room) & (d > near) & (d < far) & (slope < grade); I = np.argwhere(ok); rng.shuffle(I)
    for i, k in I:
        x, z = float(xs[i]), float(zs[k])
        if any(np.hypot(x-a, z-b) < r+room+(apart if q == kind else 0) for a, b, r, q in used): continue
        if len(palms) and np.hypot(palms[:, 0]-x, palms[:, 1]-z).min() < min(room, 2.2): continue
        c = int(np.argmin(np.hypot(P[:, 0]-x, P[:, 1]-z))); used.append((x, z, room, kind)); a = np.arctan2(P[c, 0]-x, P[c, 1]-z)
        out.append([kind, round(x, 2), round(float(sand[i, k]), 2), round(z, 2), round(float(a+rng.normal(0, .15)), 3), round(light(x, sand[i, k]+1.5, z), 2)])
        if len(out) == n: break
    print(kind, len(out), 'of', ok.sum()); return out
props = find('bar', 2, 0.9, 2.6, 4.2, 5, 34, 120)+find('hut', 7, 0.9, 2.8, 3.8, 6, 40, 30)
# Piers start on the beach and run out toward the channel, but never into it.
piers = []
for i, k in rng.permutation(np.argwhere((np.abs(sand-0.35) < 0.12) & (wall > 5) & (dC-half > 11.5) & (dC-half < 26))):
    x, z = float(xs[i]), float(zs[k]); c = int(np.argmin(np.hypot(P[:, 0]-x, P[:, 1]-z))); dx, dz = P[c, 0]-x, P[c, 1]-z; l = np.hypot(dx, dz); dx, dz = dx/l, dz/l; e = 5.5
    if any(np.hypot(x-a, z-b) < (90 if q == 'pier' else r+4) for a, b, r, q in used): continue
    ex, ez = x+dx*12, z+dz*12; i2, k2 = int((ex-xs[0])/H), int((ez-zs[0])/H)
    if sand[i2, k2] > -0.7 or land[i2, k2] > -3: continue
    used.append((x+dx*e, z+dz*e, 3, 'pier')); piers.append(['pier', round(x+dx*e, 2), 0, round(z+dz*e, 2), round(float(np.arctan2(dx, dz)), 3), round(light(x, 1.5, z), 2)])
    if len(piers) == 3: break
props += piers+find('parasol', 16, 0.5, 1.9, 1.9, 2.5, 30, 3)
C['props'] = props; json.dump(C, open(f'{A}/course.json', 'w'), separators=(',', ':')); print(len(props), props[:3], piers)

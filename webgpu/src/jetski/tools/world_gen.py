"""Builds the jetski lagoon as one solid volume and everything cut from it.

The land is a density field on a 0.6 m grid: limestone canyon walls, a sea
cave, an arch, free-standing stacks and sand islets, with the race channel
carved out of it. One marching-cubes surface comes out of that field, so the
land is closed everywhere, and the collision map is cut from the same field
at hull height, so what you see is what you hit.

  python world_gen.py OUT_DIR      (numpy, scipy, numba, scikit-image)

Writes raw.npz (surface before simplification, simplify.mjs takes it from
there), course.json, and the 2D maps (collision, seabed, water light).
"""
import sys, json, time
import numpy as np
from numba import njit, prange
from scipy.spatial import cKDTree
from scipy import ndimage as ndi
from skimage import measure

OUT = sys.argv[1]
T0 = time.time()
def log(*a): print(f'{time.time()-T0:6.1f}s', *a, flush=True)

# ---------- course ----------
# x, z, half width. y is up, -z is ahead at the start.
CP = np.array([
    (0, 0, 14), (0, -90, 14), (15, -180, 13), (60, -255, 13), (135, -287, 12), (205, -252, 10.5),   # 0-5 start, round the stack
    (240, -185, 9), (224, -115, 8.5), (264, -50, 8.5), (248, 25, 8.5), (284, 95, 9), (264, 170, 12),  # 6-11 east canyon, arch
    (200, 215, 16), (120, 202, 16), (45, 238, 16), (-35, 218, 14), (-105, 246, 11.5),                 # 12-16 slalom bay
    (-170, 222, 8), (-206, 162, 7.8), (-186, 96, 12), (-226, 35, 8.5), (-190, -25, 8.5), (-216, -90, 9), # 17-22 cave, sinkhole, west canyon
    (-165, -142, 10), (-102, -118, 14), (-72, -45, 15), (-66, 35, 14), (-46, 98, 13), (-12, 104, 13), (3, 62, 14), # 23-29 home
], float)
NS = 2400
def catmull(P, n):
    """Closed centripetal-ish Catmull-Rom, resampled to n even steps."""
    m = len(P); out = []
    for i in range(m):
        p0, p1, p2, p3 = P[i-1], P[i], P[(i+1) % m], P[(i+2) % m]
        t = np.linspace(0, 1, 200, endpoint=False)[:, None]
        out.append(.5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t**2+(-p0+3*p1-3*p2+p3)*t**3))
    q = np.concatenate(out); cps = np.arange(m)*200
    d = np.r_[0, np.cumsum(np.hypot(*(np.roll(q, -1, 0)-q)[:, :2].T))]
    L = d[-1]; s = np.linspace(0, L, n, endpoint=False)
    qq = np.vstack([q, q[:1]])
    return np.stack([np.interp(s, d, qq[:, k]) for k in range(q.shape[1])], 1), L, d[cps]/L*n
C, LEN, CPI = catmull(CP, NS)
def idx(c):
    a = int(np.floor(c)); f = c-a; m = len(CP)
    i0 = CPI[a % m]; i1 = CPI[(a+1) % m] + (NS if (a+1) % m == 0 else 0)
    return i0+(i1-i0)*f
log('course length', round(LEN))

# ---------- grid ----------
H = 0.6
X0, X1, Z0, Z1, Y0, Y1 = -318, 372, -366, 330, -2.4, 64
nx, nz, ny = int((X1-X0)/H), int((Z1-Z0)/H), int((Y1-Y0)/H)
xs = X0+np.arange(nx)*H; zs = Z0+np.arange(nz)*H; ys = Y0+np.arange(ny)*H
GX, GZ = np.meshgrid(xs, zs, indexing='ij')
log('grid', nx, ny, nz)

@njit(cache=True)
def h3(x, y, z, s):
    h = (x*374761393) ^ (y*668265263) ^ (z*1440662683) ^ (s*982451653)
    h &= 0xffffffff
    h = ((h ^ (h >> 13))*1274126177) & 0xffffffff
    return ((h ^ (h >> 16)) & 0xffffff)/16777215.0
@njit(cache=True)
def vn(x, y, z, s):
    """Value noise, -1..1, quintic."""
    ix, iy, iz = int(np.floor(x)), int(np.floor(y)), int(np.floor(z))
    fx, fy, fz = x-ix, y-iy, z-iz
    u = fx*fx*fx*(fx*(fx*6-15)+10); v = fy*fy*fy*(fy*(fy*6-15)+10); w = fz*fz*fz*(fz*(fz*6-15)+10)
    r = 0.0
    for a in range(2):
        for b in range(2):
            for c in range(2):
                r += h3(ix+a, iy+b, iz+c, s)*(u if a else 1-u)*(v if b else 1-v)*(w if c else 1-w)
    return r*2-1
@njit(cache=True)
def fbm(x, y, z, s, o):
    r = 0.0; a = 1.0; n = 0.0
    for i in range(o):
        r += a*vn(x, y, z, s+i); n += a; a *= .5; x = x*2.03+17.1; y = y*2.03+3.7; z = z*2.03+9.2
    return r/n
@njit(cache=True)
def worley(x, z, s):
    ix, iz = int(np.floor(x)), int(np.floor(z)); d = 9.0
    for a in range(-1, 2):
        for b in range(-1, 2):
            px = ix+a+h3(ix+a, 1, iz+b, s); pz = iz+b+h3(ix+a, 2, iz+b, s)
            d = min(d, (px-x)**2+(pz-z)**2)
    return np.sqrt(d)

# ---------- plan: where land is ----------
tree = cKDTree(C[:, :2])
dC, iC = tree.query(np.stack([GX.ravel(), GZ.ravel()], 1), workers=-1)
dC = dC.reshape(nx, nz).astype(np.float32); iC = iC.reshape(nx, nz)
half = C[:, 2][iC].astype(np.float32)

def dist_to(a, b):
    i = np.arange(int(idx(a)), int(idx(b))) % NS
    d, _ = cKDTree(C[i, :2]).query(np.stack([GX.ravel(), GZ.ravel()], 1), workers=-1)
    return d.reshape(nx, nz)
eastD, westD = dist_to(5.75, 10.7), dist_to(16.7, 22.7)
# land: metres inside the shore (rough), top: height of the rock
land = np.full((nx, nz), -1e3, np.float32); top = np.zeros((nx, nz), np.float32)
def add(l, t):
    global land, top
    w = np.clip((l+6)/12, 0, 1)
    top = np.maximum(top, np.where(l > -12, t*w, 0)).astype(np.float32); land = np.maximum(land, l).astype(np.float32)
add(40-eastD, 21); add(38-westD, 20)

# Karst towers: x, z, radius, height. Rock that stands in the channel's way is carved.
TOWERS = [
    (128, -205, 30, 52), (165, -190, 20, 36), (105, -168, 15, 24),                  # the stack you round after the start
    (200, -150, 22, 44), (278, -150, 26, 50), (190, -70, 24, 40), (302, -60, 26, 56), (212, 10, 20, 36),
    (292, 20, 26, 46), (240, 90, 24, 42), (318, 105, 24, 38), (228, 140, 13, 24), (268, -205, 20, 34),
    (-160, 185, 24, 40), (-220, 215, 26, 52), (-240, 140, 24, 44), (-158, 125, 22, 38), (-236, 85, 20, 48),
    (-150, 40, 24, 46), (-262, 20, 26, 40), (-182, 30, 12, 26), (-232, -40, 22, 52), (-155, -45, 22, 38), (-252, -95, 20, 36), (-178, -95, 14, 26),
    (160, 176, 6.5, 19), (158, 246, 8, 24), (84, 190, 6, 15), (82, 262, 9, 27), (4, 200, 6.5, 18), (5, 262, 10, 30), (-72, 206, 8, 24), # slalom stacks
    (-120, -190, 17, 40), (-60, -225, 13, 30), (70, -330, 20, 44), (205, -320, 24, 48), (-30, -310, 16, 28),
    (120, -20, 13, 30), (145, 45, 17, 38), (92, 88, 9, 17),
]
_r = np.random.default_rng(11)
def smooth_noise(step, seed):
    r = np.random.default_rng(seed)
    return ndi.zoom(r.normal(size=(int(nx*H/step)+4, int(nz*H/step)+4)), step/H, order=3)[:nx, :nz].astype(np.float32)
warpx, warpz = smooth_noise(17, 5), smooth_noise(17, 6)
warpx2, warpz2 = smooth_noise(6, 7), smooth_noise(6, 8)
spire = smooth_noise(9, 9)
for n, (x, z, r, h) in enumerate(TOWERS):
    # Warped outlines and a tilted crown, so no two stacks are cones.
    wx_, wz_ = GX-x+warpx*r*.26+warpx2*min(r, 14)*.09, GZ-z+warpz*r*.26+warpz2*min(r, 14)*.09
    a = _r.uniform(0, np.pi); sq = _r.uniform(.78, 1.0)
    u, w = wx_*np.cos(a)+wz_*np.sin(a), -wx_*np.sin(a)+wz_*np.cos(a)
    d = np.hypot(u*sq, w/sq); q = d/(r*1.1)
    tilt = 1+.16*u/r
    add(r-d, h*tilt*(1+.16*spire)*np.sqrt(np.clip(1-q**4.5, 0, 1)))
# Sand: x, z, radius x, radius z, height
SAND = [(-31, 34, 13, 40, 2.3), (-10, 158, 78, 21, 2.9), (62, -60, 30, 44, 2.7), (96, 62, 26, 30, 2.4), (150, 100, 40, 34, 2.6),
        (-118, 100, 16, 34, 2.3), (-112, -62, 15, 34, 2.4), (-60, -165, 34, 13, 2.2), (120, -238, 34, 12, 1.6), (160, 20, 34, 40, 2.6)]
sand = np.full((nx, nz), -50., np.float32)
wob = ndi.zoom(np.random.default_rng(3).normal(size=(nx//40+3, nz//40+3)), 40, order=3)[:nx, :nz].astype(np.float32)
for x, z, rx, rz, h in SAND:
    q = np.hypot((GX-x)/rx, (GZ-z)/rz); m = min(rx, rz)
    e = (1-q)*m+wob*2.2                               # metres in from the shore
    sand = np.maximum(sand, np.where(e > 0, h*(1-np.exp(-e/7)), e*0.16))
# A narrow shelf of sand at the foot of some cliffs, and never sand in the channel.
sand = np.minimum(sand, (dC-half-1.5)*0.22).astype(np.float32)

# ---------- roofs: the cave and the arch ----------
roof_s = np.full(NS, 99., np.float32)
def roof(a, b, h):
    i = np.arange(int(idx(a)), int(idx(b)))
    u = np.minimum(np.arange(len(i)), np.arange(len(i))[::-1])           # the mouths open upward
    roof_s[i % NS] = h+16*np.exp(-u/2.2)
roof(8.55, 8.95, 11.0)      # arch in the east canyon
roof(16.85, 18.45, 8.5)     # the sea cave
roof(21.35, 21.6, 10.0)     # a low arch in the west canyon
sky_hole = C[int(idx(17.7)) % NS]
rf = roof_s[iC]
rf = np.where(np.hypot(GX-sky_hole[0]-2, GZ-sky_hole[1]) < 9+2*wob, 99, rf).astype(np.float32)
arc = iC.astype(np.float32)

@njit(parallel=True, cache=True)
def fill(land, top, sand, dC, half, rf, xs, ys, zs):
    nx, nz, ny = len(xs), len(zs), len(ys)
    D = np.empty((nx, ny, nz), np.float32); M = np.zeros((nx, ny, nz), np.uint8)   # 0 rock, 1 sand, 2 leaves
    for i in prange(nx):
        x = xs[i]
        for k in range(nz):
            z = zs[k]; l0 = land[i, k]; s = sand[i, k]
            if l0 < -9:
                for j in range(ny): D[i, j, k] = min(4.0, max(s-ys[j], -4.0)); M[i, j, k] = 1
                continue
            t = top[i, k]
            big = fbm(x*.045, 3.3, z*.045, 11, 2)
            crown = t*(1+.22*big)
            # jungle crowns: round clumps standing on the rock
            wl = worley(x*.24, z*.24, 5); wl2 = worley(x*.55+9, z*.55, 8)
            canopy = 2.6*(1-min(1.0, wl))+1.1*(1-min(1.0, wl2))
            hc = half[i, k]; dc = dC[i, k]
            for j in range(ny):
                y = ys[j]
                if y > crown+7: D[i, j, k] = -4.0; continue
                # Limestone: big bulges and overhangs, flutes that run down the face, blocks.
                n = 4.2*fbm(x*.07, y*.075, z*.07, 21, 2)
                fl = 1-abs(vn(x*.42, y*.045, z*.42, 31)); n += 1.7*(fl*fl-.55)
                n += .85*fbm(x*.55, y*.38, z*.55, 41, 2)
                ledge = vn(x*.05, y*.33, z*.05, 51); n += 1.0*max(0.0, ledge)
                # The notch the sea cuts at the waterline.
                n -= 1.7*np.exp(-((y-.55)/1.0)**2)
                side = l0+n-.035*y
                # The race channel. It keeps its width at hull height and opens upward.
                wall = dc-hc-.10*max(0.0, y)+.55*n+.9
                # Below about 3 m nothing may stick out into the channel.
                lim = dc-hc-.6+.35*min(n, 2.0)+1.1*max(0.0, y-1.6-1.4*vn(x*.06, 0.0, z*.06, 77))
                if wall > lim and y < 7: wall = lim
                r = rf[i, k]
                if r < 90:
                    roofd = (y-r+(2.3*(dc/hc)**2)+.9*n)*.8
                    # hanging points of rock under the roof
                    st = vn(x*.9, 1.0, z*.9, 61)
                    if st > .55: roofd += (st-.55)*6
                    wall = max(wall, roofd)
                rock = min(min(side, wall), (crown-y)*.75)
                # canopy only over rock that is open to the sky and not on faces
                veg = min(min(l0-1.0+.4*n, dc-hc-1.6), (crown+canopy-y)*.8)
                if r < 90: veg = min(min(min(l0-1.0, 9.0), (crown+canopy-y)*.8), y-r-7+3*n*.3)
                if y < 5: veg = -4.0
                D[i, j, k] = max(-4.0, min(4.0, max(max(rock, veg), s-y)))
                M[i, j, k] = 1 if s-y > max(rock, veg) else 2 if veg > rock-.15 else 0
    return D, M
D, M = fill(land, top, sand, dC, half, rf, xs, ys, zs)
log('volume', D.nbytes/1e6, 'MB')
D[0], D[-1] = -4, -4; D[:, :, 0], D[:, :, -1] = -4, -4; D[:, -1] = -4
# Bits that hang in the air: keep pieces that reach the sea floor of the grid.
lab, n = ndi.label(D > 0)
keep = np.zeros(n+1, bool); keep[np.unique(lab[:, 0])] = True; keep[np.unique(lab[:, 3])] = True; keep[0] = False
D[(lab > 0) & ~keep[lab]] = -1.0
# (and pebbles that would stick out of the water on their own)
s2, n2 = ndi.label((D > 0).any(1)); area = ndi.sum_labels(np.ones_like(s2), s2, np.arange(n2+1))
small = (area*H*H < 6)[s2] & (s2 > 0); D[np.broadcast_to(small[:, None, :], D.shape)] = -1.0
del lab
log('pieces', n, 'small', int(small.sum()))

v, f, nrm, _ = measure.marching_cubes(D, 0.0)
v = (v*H+np.array([X0, Y0, Z0])).astype(np.float32); f = f[:, ::-1].astype(np.uint32); nrm = (-nrm).astype(np.float32)
log('surface', len(v), 'verts', len(f), 'tris')
# Nothing below the water is drawn as land (the water draws its own bed): cut at -1.2 m.
f = f[(v[f, 1] > -1.2).any(1)]
CH = 69.0
cc = v[f].mean(1); cid = (np.floor((cc[:, 0]-X0)/CH)*64+np.floor((cc[:, 2]-Z0)/CH)).astype(int)
o = np.argsort(cid, kind='stable'); f = f[o]; cid = cid[o]
ids, st = np.unique(cid, return_index=True); st = np.r_[st, len(f)]
dv = dC[np.clip(((v[:, 0]-X0)/H).astype(int), 0, nx-1), np.clip(((v[:, 2]-Z0)/H).astype(int), 0, nz-1)]
v.astype('<f4').tofile(f'{OUT}/v.bin'); f.astype('<u4').tofile(f'{OUT}/f.bin')
json.dump([{'a': int(st[i]), 'b': int(st[i+1]), 'near': float(np.percentile(dv[f[st[i]:st[i+1]]], 3))} for i in range(len(ids))], open(f'{OUT}/chunks.json', 'w'))
log('kept', len(f), 'tris in', len(ids), 'chunks')

# ---------- collision: hull height, from the same field ----------
j0, j1 = int((-.45-Y0)/H), int((1.5-Y0)/H)
solid = (D[:, j0:j1+1] > 0).any(1)
S = D[:, j0:j1+1].max(1)
def sdf(m): return (ndi.distance_transform_edt(~m)-ndi.distance_transform_edt(m))*H
col = sdf(solid)
# Sub-voxel at the edge: take the field itself there.
g = np.hypot(*np.gradient(S, H)); near = np.abs(col) < 1.0
col = np.where(near, np.clip(-S/np.maximum(g, .35), col-.6, col+.6), col).astype(np.float32)
clear = [float(col[int((C[i, 0]-X0)/H), int((C[i, 1]-Z0)/H)]) for i in range(NS)]
bad = [(i, round(c, 1)) for i, c in enumerate(clear) if c < 5.0]
log('narrowest on the centreline', min(clear), 'below 5 m:', len(bad), bad[:6])

# ---------- seabed, light on the water ----------
shore = sdf((D[:, int((0-Y0)/H)] > 0))
sea = ndi.gaussian_filter(np.clip(shore, 0, 300), 2/H)
dunes = np.zeros((nx, nz), np.float32)
@njit(parallel=True)
def bed(sand, sea, xs, zs, dC, land):
    out = np.empty((len(xs), len(zs)), np.float32); reef = np.empty_like(out)
    for i in prange(len(xs)):
        for k in range(len(zs)):
            x, z = xs[i], zs[k]; r = np.hypot(x-20, z+20)
            n = fbm(x*.02, 5, z*.02, 71, 3)
            lagoon = 5.6+2.6*n                               # inside the ring of rock
            open_ = min(26.0, max(0.0, (r-245)*.16))           # it falls away outside
            d = -(lagoon*(1-np.exp(-sea[i, k]/11))+open_*(1-np.exp(-sea[i, k]/60)))
            d = max(d, sand[i, k]) if sand[i, k] > -2.5 else d
            c = fbm(x*.09, 8, z*.09, 81, 3)                    # coral heads
            q = max(0.0, min(1.0, (c-.12)*5))*min(1.0, sea[i, k]/6)*min(1.0, max(0.0, (-d-1.6)/1.2))
            d += q*(.5+.9*max(0.0, fbm(x*.5, 2, z*.5, 91, 2)))
            out[i, k] = d+.07*np.sin(x*1.1+2*n*6)*np.exp(-q*4); reef[i, k] = q
    return out, reef
depth, reef = bed(sand, sea.astype(np.float32), xs, zs, dC, land)

# Lanterns that hang in the cave and under the arches (x, y, z), warm light baked into the rock and water.
LAMPS = []
for a, b, h in ((16.88, 17.55, 6.1), (17.9, 18.42, 6.1), (8.6, 8.92, 8.2)):
    ii = np.arange(int(idx(a)), int(idx(b)), 13)
    for m, i in enumerate(ii):
        c = C[i % NS]; t = C[(i+4) % NS]-c; t = t/np.hypot(t[0], t[1]); side = (-1)**m*c[2]*.62
        LAMPS.append((c[0]-t[1]*side, h, c[1]+t[0]*side))
LAMPS = np.array(LAMPS)
for q in LAMPS:                                             # hang each one just under the rock above it
    i, k = int((q[0]-X0)/H), int((q[2]-Z0)/H); j = int((2.5-Y0)/H)
    while j < ny-1 and D[i, j, k] <= 0 and Y0+j*H < 9: j += 1
    q[1] = max(3.0, Y0+j*H-1.0)
SUN = np.array([-.42, .27, -.866]); SUN /= np.linalg.norm(SUN)
@njit(parallel=True, cache=True)
def rays(P, N, D, X0, Y0, Z0, H, sun, dirs, wts, maxd):
    """Sky cover and sun for points, marched through the field."""
    nx, ny, nz = D.shape; ao = np.zeros(len(P), np.float32); sv = np.zeros(len(P), np.float32)
    def march(px, py, pz, d, off):
        t = off
        while t < maxd:
            x = (px+d[0]*t-X0)/H; y = (py+d[1]*t-Y0)/H; z = (pz+d[2]*t-Z0)/H
            if y >= ny-1 or x < 0 or z < 0 or x >= nx-1 or z >= nz-1: return 1.0
            if y < 0: return 0.35
            v = D[int(x), int(y), int(z)]
            if v > .12: return 0.0
            t += max(H*.8, -v*.75)
        return 1.0
    for i in prange(len(P)):
        n = N[i]; p = P[i]+n*.7; s = 0.0; w = 0.0
        for q in range(len(dirs)):
            c = dirs[q, 0]*n[0]+dirs[q, 1]*n[1]+dirs[q, 2]*n[2]
            if c <= .02: continue
            wt = c; w += wt
            s += wt*march(p[0], p[1], p[2], dirs[q], .3)*(1.0 if dirs[q, 1] > 0 else .45)
        ao[i] = s/max(w, 1e-6)
        a = 0.0
        for q in range(5):
            o = (q-2)*.022; d = np.array([sun[0]+o*sun[2], sun[1]+((q*2) % 5-2)*.012, sun[2]-o*sun[0]])
            a += march(p[0], p[1], p[2], d, .4)
        sv[i] = a/5
    return ao, sv
def sphere(n):
    i = np.arange(n)+.5; y = 1-2*i/n; r = np.sqrt(1-y*y); a = np.pi*(1+5**.5)*i
    return np.stack([np.cos(a)*r, y, np.sin(a)*r], 1)

# Water map, 1.2 m texels: sun, sky, and how high the land stands in 8 directions.
W = 1.2; wx = np.arange(X0, X1, W); wz = np.arange(Z0, Z1, W)
P = np.stack([a.ravel() for a in np.meshgrid(wx, [0.3], wz, indexing='ij')], 1).astype(np.float32)
Nn = np.zeros_like(P); Nn[:, 1] = 1
wao, wsun = rays(P, Nn, D, X0, Y0, Z0, H, SUN, sphere(160), None, 90.0)
@njit(parallel=True, cache=True)
def lamps(P, N, D, L, X0, Y0, Z0, H):
    out = np.zeros(len(P), np.float32)
    for i in prange(len(P)):
        s = 0.0
        for q in range(len(L)):
            dx, dy, dz = L[q, 0]-P[i, 0], L[q, 1]-P[i, 1], L[q, 2]-P[i, 2]; d2 = dx*dx+dy*dy+dz*dz
            if d2 > 900: continue
            d = np.sqrt(d2)+1e-6; c = (dx*N[i, 0]+dy*N[i, 1]+dz*N[i, 2])/d
            c = .25+.75*max(0.0, c); ok = True; t = 1.0
            while t < d-.8:
                if D[int((P[i, 0]+N[i, 0]*.7+dx/d*t-X0)/H), max(0, int((P[i, 1]+N[i, 1]*.7+dy/d*t-Y0)/H)), int((P[i, 2]+N[i, 2]*.7+dz/d*t-Z0)/H)] > .15: ok = False; break
                t += H
            if ok: s += c*14/(d2+3)
        out[i] = s
    return out
@njit(parallel=True, cache=True)
def horizon(P, D, X0, Y0, Z0, H):
    nx, ny, nz = D.shape; out = np.zeros((len(P), 8), np.float32)
    for i in prange(len(P)):
        for a in range(8):
            ang = a*np.pi/4; dx, dz = np.cos(ang), np.sin(ang); best = 0.0; t = 1.0
            while t < 120:
                x = int((P[i, 0]+dx*t-X0)/H); z = int((P[i, 2]+dz*t-Z0)/H)
                if x < 0 or z < 0 or x >= nx or z >= nz: break
                j = int((best*t-Y0)/H)+1
                if j < 0: j = 0
                # climb while the column is solid above the best line so far
                while j < ny and D[x, j, z] > 0:
                    best = max(best, (Y0+j*H)/t); j += 1
                t += max(.8, t*.035)
            out[i, a] = np.arctan(best)/(np.pi/2)
    return out
hor = horizon(P, D, X0, Y0, Z0, H)
sh = (len(wx), len(wz))
log('water light')
np.savez(f'{OUT}/raw.npz', v=v, f=f, n=nrm, sun=SUN, rect=[X0, Z0, X1, Z1])
np.savez(f'{OUT}/maps.npz', col=col, depth=depth, reef=reef, sand=sand, land=land, shore=shore.astype(np.float32), dC=dC, half=half, xs=xs, zs=zs,
         wao=wao.reshape(sh), wsun=wsun.reshape(sh), wlamp=lamps(P, Nn, D, LAMPS, X0, Y0, Z0, H).reshape(sh), hor=hor.reshape(sh+(8,)), top=top)
np.save(f'{OUT}/D.npy', D); np.save(f'{OUT}/M.npy', M)
json.dump({'length': LEN, 'n': NS, 'pts': np.round(C, 3).tolist(), 'cp': [float(c) for c in CPI], 'sun': SUN.tolist(), 'lamps': np.round(LAMPS, 2).tolist(), 'rect': [X0, Z0, X1, Z1],
           'roof': [[int(idx(8.55)), int(idx(8.95))], [int(idx(16.85)), int(idx(18.45))], [int(idx(21.35)), int(idx(21.6))]]}, open(f'{OUT}/course.json', 'w'))
log('done')

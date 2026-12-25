"""Paints the gull's textures (adult herring gull in breeding plumage).

body_*: 2048x2048 atlas for body, head, beak, eyes, legs and feet.
feather_*: 2048x1024 atlas of flight feathers (upper and under sides) and
the wing's covert sheets, with alpha for the cut-outs.
Each atlas gets a colour map (sRGB), a normal map (OpenGL / glTF) and an
ORM map (R occlusion, G roughness, B metal).

Run: python textures.py OUTDIR
"""
import sys
import math
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
import gull_shape as G

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
rng = np.random.default_rng(7)


def srgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255


WHITE = srgb('#ebeae5')
GREY = srgb('#8d98a3')
GREY_UNDER = srgb('#d9dde0')
BLACK = srgb('#19191b')
BLACK_UNDER = srgb('#2c2c2f')
YELLOW = srgb('#f1c43a')
ORANGE = srgb('#ee9a2a')
RED = srgb('#d8351f')
MOUTH = srgb('#6a3432')
PINK = srgb('#e2a99c')
IRIS = srgb('#e9dfa0')
RING = srgb('#e8722c')


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t)[..., None]
    return a * (1 - t) + b * t


def normal_from_height(h, strength):
    """Height (0..1 image) to an OpenGL normal map; strength in height per px."""
    gy, gx = np.gradient(h * strength)
    n = np.stack([-gx, gy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n


def to8(a):
    return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)


def worley3(p, s, seed):
    """Nearest and second-nearest feature distance (F1, F2) and the offset to
    the nearest feature, for a 3D jittered grid of spacing s. p: (N,3)."""
    g = np.floor(p / s).astype(np.int64)
    f1 = np.full(len(p), 1e9)
    f2 = np.full(len(p), 1e9)
    off = np.zeros_like(p)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = g + np.array([dx, dy, dz])
                hsh = (c[:, 0] * 73856093) ^ (c[:, 1] * 19349663) ^ (c[:, 2] * 83492791) ^ seed
                hsh = (hsh * 2654435761) & 0xffffffff
                j = np.stack([(hsh & 1023) / 1023.0, ((hsh >> 10) & 1023) / 1023.0, ((hsh >> 20) & 1023) / 1023.0], -1)
                q = (c + 0.1 + 0.8 * j) * s
                d = np.linalg.norm(q - p, axis=1)
                closer = d < f1
                f2 = np.where(closer, f1, np.minimum(f2, d))
                off = np.where(closer[:, None], q - p, off)
                f1 = np.where(closer, d, f1)
    return f1, f2, off


# ============================================================ body atlas ===
W = H = 2048
BODY_W = 1536
col = np.zeros((H, W, 3), np.float32)
hgt = np.zeros((H, W), np.float32)
rough = np.full((H, W), 0.8, np.float32)
occ = np.ones((H, W), np.float32)

# --- body, head and neck: pixel -> (theta, t) -> rest position
ys, xs = np.mgrid[0:H, 0:BODY_W]
th = (xs - 8) / 1520 * 2 * math.pi   # 8 px gutters each side, wrapping
t = ys / (H - 1)
P = G.body_point(t, th).reshape(-1, 3)
z = P[:, 2]
topness = (-np.cos(th)).reshape(-1)

feather_h = np.zeros(len(P), np.float32)
for s, lo, hi, seed in ((0.0095, -1, 0.11, 11), (0.0060, 0.09, 0.15, 23)):
    wgt = smooth(lo - 0.02, lo + 0.02, z) * (1 - smooth(hi - 0.02, hi + 0.02, z))
    sel = wgt > 0.001
    out = np.zeros(sel.sum(), np.float32)
    idx = np.nonzero(sel)[0]
    for a in range(0, len(idx), 400000):
        b = idx[a:a + 400000]
        f1, f2, off = worley3(P[b] * np.array([1.0, 1.0, 0.62]), s, seed)
        edge = smooth(0.0, 0.22, (f2 - f1) / s)
        rear = np.clip(off[:, 2] / s * 1.6, -1, 1)   # feature ahead of us -> we are near its rear edge
        out[a:a + 400000] = edge * (0.55 + 0.45 * rear)
    feather_h[sel] += out * wgt[sel]
feather_h = feather_h.reshape(H, BODY_W)

# barbs: fine streaks running along the body (texture y)
streak = gaussian_filter(rng.standard_normal((H, 1520)).astype(np.float32), (3.0, 0.6), mode='wrap')[:, (np.arange(BODY_W) - 8) % 1520]
streak /= streak.std() + 1e-6

zt = z.reshape(H, BODY_W)
top = topness.reshape(H, BODY_W)
mantle = smooth(0.12, 0.55, top + 0.15 * np.exp(-((zt - 0.02) / 0.05) ** 2)) * smooth(-0.12, -0.085, zt) * (1 - smooth(0.07, 0.098, zt))
base = mix(np.broadcast_to(WHITE, (H, BODY_W, 3)), GREY, mantle)
shade = 1.0 + 0.004 * streak
c = base * shade[..., None]
# a faint cool tint under the belly and chin, warm on the back of the head
col[:, :BODY_W] = c
hgt[:, :BODY_W] = 0.025 * streak
occ[:, :BODY_W] = 1.0
rough[:, :BODY_W] = 0.78 - 0.06 * feather_h

# --- beak, upper (x 1536..2048, y 0..512) and lower (y 512..1024)
by, bx = np.mgrid[0:512, 0:512]
a = (bx + 0.5) / 512            # around: 0..0.8 the horny sheath, 0.8..1 palate / mouth
u = by / 511                    # along: base -> tip
side = np.abs(a / 0.8 * 2 - 1)  # 0 on the culmen, 1 at the cutting edge
noise = gaussian_filter(rng.standard_normal((512, 512)).astype(np.float32), 2) * 0.6
for k, (x0, y0) in enumerate(((1536, 0), (1536, 512))):
    c = mix(np.broadcast_to(YELLOW, (512, 512, 3)), ORANGE, 0.25 * smooth(0.6, 1.0, u))
    c = mix(c, srgb('#f6dc8c'), 0.5 * smooth(0.92, 1.0, u))           # paler horn tip
    c = mix(c, srgb('#c9b24a'), 0.25 * (1 - smooth(0.0, 0.15, u)))     # greenish base
    if k == 1:
        # red gonys spot on the lower mandible, mostly on its underside
        spot = np.exp(-(((u - 0.80) / 0.075) ** 2 + ((side - 0.15) / 0.55) ** 2) ** 1.5)
        c = mix(c, RED, np.clip(spot * 1.6, 0, 1))
        c = mix(c, srgb('#e86b2c'), 0.7 * (1 - smooth(0.0, 0.07, u)))  # gape
    else:
        # nostril slit
        nos = np.exp(-(((u - 0.30) / 0.07) ** 2 + ((side - 0.55) / 0.05) ** 2))
        c = mix(c, srgb('#3a3020'), np.clip(nos * 1.4, 0, 0.9))
    c = mix(c, srgb('#8a7030'), 0.35 * smooth(0.9, 1.0, side))         # darker cutting edge
    c *= (1 + 0.035 * noise)[..., None]
    mouth = a > 0.8
    c[mouth] = MOUTH * (0.9 + 0.1 * noise[mouth, None])
    col[y0:y0 + 512, x0:x0 + 512] = c
    hgt[y0:y0 + 512, x0:x0 + 512] = 0.15 * noise
    rough[y0:y0 + 512, x0:x0 + 512] = np.where(mouth, 0.5, 0.36 + 0.06 * noise)

# --- eye (x 1536..1792, y 1024..1280): planar map, radius 1 at the sphere's rim
ey, ex = np.mgrid[0:256, 0:256]
dx, dy = (ex + 0.5) / 128 - 1, (ey + 0.5) / 128 - 1
r = np.hypot(dx, dy)
ang = np.arctan2(dy, dx)
radial = gaussian_filter(rng.standard_normal(720).astype(np.float32), 2, mode='wrap')
rad = radial[((ang + math.pi) / (2 * math.pi) * 719).astype(int)]
c = mix(np.broadcast_to(IRIS, (256, 256, 3)), srgb('#b8a860'), np.clip(0.3 * rad + 0.5 * smooth(0.3, 0.55, r), 0, 1))
c = mix(c, srgb('#6b6040'), smooth(0.48, 0.56, r) * 0.6)        # dark limbal ring
c = mix(c, BLACK * 0.3, 1 - smooth(0.17, 0.20, r))                # pupil
c = mix(c, RING, smooth(0.56, 0.60, r))                           # orbital ring
c = mix(c, WHITE, smooth(0.76, 0.82, r))
col[1024:1280, 1536:1792] = c
rough[1024:1280, 1536:1792] = np.where(r < 0.56, 0.05, np.where(r < 0.8, 0.45, 0.78))
hgt[1024:1280, 1536:1792] = 0.3 * smooth(0.56, 0.62, r) * (1 - smooth(0.74, 0.8, r))

# --- legs (x 1792..2048, y 1024..1280): around x, along y; scutes in rows
ly, lx = np.mgrid[0:256, 0:256]
scute = np.abs(np.sin(ly / 256 * math.pi * 18 + 0.6 * np.sin(lx / 256 * 2 * math.pi * 3))) ** 0.3
c = PINK * (0.9 + 0.1 * scute)[..., None]
col[1024:1280, 1792:2048] = c
hgt[1024:1280, 1792:2048] = 0.35 * scute
rough[1024:1280, 1792:2048] = 0.55

# --- feet (x 1536..2048, y 1280..1536): planar, a little darker at the joints
fy, fx = np.mgrid[0:256, 0:512]
fn = gaussian_filter(rng.standard_normal((256, 512)).astype(np.float32), 1.5)
c = PINK * (0.88 + 0.06 * fn + 0.06 * np.abs(np.sin(fy / 256 * math.pi * 9)))[..., None]
col[1280:1536, 1536:2048] = c
hgt[1280:1536, 1536:2048] = 0.2 * fn
rough[1280:1536, 1536:2048] = 0.55

col[1536:, BODY_W:] = WHITE
nrm = normal_from_height(hgt, 2.2)
Image.fromarray(to8(col)).save(f'{OUT}/body_color.png')
Image.fromarray(to8(nrm * 0.5 + 0.5)).save(f'{OUT}/body_normal.png')
Image.fromarray(to8(np.stack([occ, rough, np.zeros_like(occ)], -1))).save(f'{OUT}/body_orm.png')
print('body atlas done')

# ========================================================= feather atlas ===
FW, FH = 2048, 1024
fcol = np.zeros((FH, FW, 4), np.float32)
fhgt = np.zeros((FH, FW), np.float32)
frough = np.full((FH, FW), 0.78, np.float32)

SLOT_W, SLOT_H = 128, 512
ORDER = ['P10', 'P9', 'P8', 'P7', 'P6', 'P5', 'P4', 'S']   # row 0, top and under side each
SLOTS = {}
for i, n in enumerate(ORDER):
    SLOTS[n + 't'] = (2 * i * SLOT_W, 0)
    SLOTS[n + 'b'] = ((2 * i + 1) * SLOT_W, 0)
for i, n in enumerate(['Tt', 'Tb', 'Rt', 'Rb']):
    SLOTS[n] = (i * SLOT_W, 512)
COVERT_TOP = (512, 512, 768, 512)       # x, y, w, h
COVERT_BOT = (1280, 512, 768, 512)

# black extent per primary: (black from t on the outer web, inner tongue to t,
# mirror start, mirror end, white tip from t, black band end for P5/P6)
PAT = {
    'P10': (0.18, 0.42, 0.76, 0.92, 0.975, 2),
    'P9': (0.30, 0.50, 0.82, 0.90, 0.955, 2),
    'P8': (0.42, 0.58, 2, 2, 0.935, 2),
    'P7': (0.52, 0.66, 2, 2, 0.925, 2),
    'P6': (0.60, 0.74, 2, 2, 0.905, 0.905),
    'P5': (0.74, 0.80, 2, 2, 0.900, 0.900),
}


def feather_sprite(kind, under, rachis, tip_round=0.20, seed=0):
    r = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:SLOT_H, 0:SLOT_W]
    tt = 1 - (yy + 0.5) / SLOT_H                    # 0 base .. 1 tip
    ww = (xx + 0.5) / SLOT_W                        # 0 leading edge .. 1 trailing edge
    rx = rachis
    outer = ww < rx
    d = np.where(outer, (rx - ww) / rx, (ww - rx) / (1 - rx))   # 0 at rachis .. 1 at vane edge
    env = smooth(0.03, 0.20, tt)
    t0 = 1 - tip_round
    tipz = np.clip((tt - t0) / tip_round, 0, 1)
    env = env * np.sqrt(np.clip(1 - tipz ** 2, 0, 1))
    # ragged edges: barbs slightly separated
    rag = gaussian_filter(r.standard_normal(SLOT_H), 1.2)[:, None] * 0.05
    edge = env * (0.97 + rag) - d
    alpha = smooth(-0.015, 0.015, edge)
    # a few splits between barbs
    split_t = []
    for st in split_t:
        sd = np.abs(tt - st - 0.25 * d) < 0.004
        alpha = np.where(sd & (d > 0.75), alpha * 0.2, alpha)
    rach_w = 0.025 * (1 - 0.7 * tt)
    rach = 1 - smooth(rach_w * 0.6, rach_w, np.abs(ww - rx))
    alpha = np.maximum(alpha, rach * (tt < 0.995))
    # barbs: lines leaving the rachis toward the tip
    barb = np.sin((tt * SLOT_H * 0.55 - d * 22) * 1.0)
    barbn = gaussian_filter(r.standard_normal((SLOT_H, SLOT_W)).astype(np.float32), (2.5, 0.5))
    # colour pattern
    c = np.broadcast_to(GREY if not under else GREY_UNDER, (SLOT_H, SLOT_W, 3)).copy()
    blk = BLACK_UNDER if under else BLACK
    if kind in PAT:
        bo, tongue, m0, m1, tip, band_end = PAT[kind]
        black = np.where(outer, smooth(bo - 0.03, bo + 0.03, tt), smooth(tongue - 0.03, tongue + 0.03, tt + 0.08 * (1 - d)))
        if band_end < 1:   # P5/P6: black band only
            black = black * (1 - smooth(band_end - 0.01, band_end + 0.01, tt))
        c = mix(c, blk, black)
        mirror = smooth(m0 - 0.02, m0 + 0.01, tt) * (1 - smooth(m1 - 0.01, m1 + 0.02, tt))
        if kind == 'P9':
            mirror = mirror * (~outer)
        c = mix(c, WHITE, mirror)
        c = mix(c, WHITE, smooth(tip - 0.01, tip + 0.01, tt))
    elif kind == 'P4':
        c = mix(c, WHITE, smooth(0.90, 0.93, tt))
    elif kind == 'S':
        c = mix(c, WHITE, smooth(0.83, 0.88, tt))
    elif kind == 'T':
        c = mix(c, WHITE, smooth(0.80, 0.86, tt))
    elif kind == 'R':
        c = np.broadcast_to(WHITE, c.shape).copy()
    # downy, paler base hidden under the coverts
    c = mix(c, WHITE * 0.95, 0.5 * (1 - smooth(0.05, 0.25, tt)))
    shade = 0.93 + 0.035 * barb + 0.03 * barbn - 0.05 * d ** 3 - 0.025 * smooth(0.8, 1.0, d) * (tt < 0.97)
    c = c * shade[..., None]
    rach_col = WHITE * 0.92 if kind not in PAT else mix(np.broadcast_to(WHITE * 0.9, c.shape), blk * 1.3, 0.7)
    c = mix(c, rach_col, rach * (0.85 if kind in PAT else 0.25))
    h = 0.5 * (1 - d) * (alpha > 0.5) + 0.15 * barb + 0.3 * rach
    return np.concatenate([c, alpha[..., None]], -1), h


seed = 100
for n in ORDER:
    for under in (False, True):
        x0, y0 = SLOTS[n + ('b' if under else 't')]
        rx = 0.30 if n in ('P10', 'P9', 'P8', 'P7') else 0.40
        tip = 0.16 if n.startswith('P') else 0.06
        sprite, h = feather_sprite(n, under, rx, tip, seed)
        seed += 1
        fcol[y0:y0 + SLOT_H, x0:x0 + SLOT_W] = sprite
        fhgt[y0:y0 + SLOT_H, x0:x0 + SLOT_W] = h
for n, kind, under, rx in (('Tt', 'T', False, 0.45), ('Tb', 'T', True, 0.45), ('Rt', 'R', False, 0.5), ('Rb', 'R', True, 0.5)):
    x0, y0 = SLOTS[n]
    sprite, h = feather_sprite(kind, under, rx, 0.3, seed)
    seed += 1
    fcol[y0:y0 + SLOT_H, x0:x0 + SLOT_W] = sprite
    fhgt[y0:y0 + SLOT_H, x0:x0 + SLOT_W] = h


def covert_sheet(under):
    """Rows of covert feathers over the wing; x = span root->tip, y = chord
    leading edge->trailing edge. The trailing edge is cut along the greater
    coverts' rounded tips."""
    x, y, w, h = COVERT_TOP if not under else COVERT_BOT
    yy, xx = np.mgrid[0:h, 0:w]
    s = (xx + 0.5) / w
    cc = (yy + 0.5) / h
    span_m = 0.42                                   # metres the sheet spans
    rows = [(0.00, 0.30, 0.007), (0.30, 0.55, 0.011), (0.55, 1.0, 0.024)]  # lesser, median, greater
    hh = np.zeros((h, w), np.float32)
    for (c0, c1, fw) in rows:
        n = span_m / fw
        k = s * n
        cell = np.floor(k + (np.floor(cc * 30) % 2) * 0.5 * (c1 < 0.6))
        fx = (k - cell) * 2 - 1
        rowsel = (cc >= c0) & (cc < c1)
        loc = (cc - c0) / (c1 - c0)
        # each feather's rounded tip toward the trailing edge
        sc = 1 - smooth(0.6, 1.0, np.abs(fx)) * smooth(0.5, 1.0, loc)
        hh = np.where(rowsel, 0.4 + 0.6 * loc * sc, hh)
    # trailing edge scallops of the greater coverts
    n = span_m / 0.024
    fx = (s * n % 1) * 2 - 1
    edge = 0.93 - 0.06 * fx ** 2
    alpha = smooth(-0.006, 0.006, edge - cc)
    base = GREY_UNDER * 1.05 if under else GREY
    c = np.broadcast_to(base, (h, w, 3)).copy()
    if under:
        c = mix(c, WHITE, 0.8)
        c = mix(c, srgb('#c4c9cd'), smooth(0.7, 1.0, s) * 0.5)
    noise = gaussian_filter(rng.standard_normal((h, w)).astype(np.float32), (1.5, 0.6))
    if under:
        hh = gaussian_filter(hh, 6) * 0.3 + 0.7
    else:
        hh = gaussian_filter(hh, 1.2)
    c = c * (0.86 + 0.14 * hh + 0.02 * noise)[..., None]
    fcol[y:y + h, x:x + w] = np.concatenate([c, alpha[..., None]], -1)
    fhgt[y:y + h, x:x + w] = 0.6 * hh + 0.1 * noise


covert_sheet(False)
covert_sheet(True)
fn = normal_from_height(fhgt, 2.0)
# feathers: colour with straight alpha; bleed colour into transparent texels so
# mip levels don't darken the edges
a = fcol[..., 3:4]
blur_c = gaussian_filter(fcol[..., :3] * a, (6, 6, 0))
blur_a = gaussian_filter(a, (6, 6, 0))
fill = blur_c / np.maximum(blur_a, 1e-4)
fcol[..., :3] = np.where(a > 0.5, fcol[..., :3], fill)
Image.fromarray(to8(fcol), 'RGBA').save(f'{OUT}/feather_color.png')
Image.fromarray(to8(fn * 0.5 + 0.5)).save(f'{OUT}/feather_normal.png')
Image.fromarray(to8(np.stack([np.ones_like(frough), frough, np.zeros_like(frough)], -1))).save(f'{OUT}/feather_orm.png')

import json
json.dump({'slots': {k: [v[0] / FW, v[1] / FH, SLOT_W / FW, SLOT_H / FH] for k, v in SLOTS.items()},
           'covert_top': [COVERT_TOP[0] / FW, COVERT_TOP[1] / FH, COVERT_TOP[2] / FW, COVERT_TOP[3] / FH],
           'covert_bot': [COVERT_BOT[0] / FW, COVERT_BOT[1] / FH, COVERT_BOT[2] / FW, COVERT_BOT[3] / FH]},
          open(f'{OUT}/feather_slots.json', 'w'), indent=1)
print('feather atlas done')

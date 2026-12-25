"""Shape of the herring gull, shared by textures.py and build_gull.py.

Coordinates are glTF's: metres, +Y up, +Z forward (the beak), +X the bird's
left. The bird is built at life size: about 0.6 m beak to tail, 1.3 m wing to
wing. Rest pose: wings spread as in a glide, legs hanging.
"""
import math
import numpy as np
from scipy.interpolate import PchipInterpolator

# ---------------------------------------------------------------- body ----
# Cross-section keys along the body: z, centre height, half width,
# half height above the centre, half height below it.
PROFILE = np.array([
    # z       cy      w      hu     hl
    [-0.180, 0.012, 0.004, 0.003, 0.003],
    [-0.168, 0.012, 0.017, 0.009, 0.010],
    [-0.150, 0.011, 0.029, 0.017, 0.020],
    [-0.120, 0.009, 0.042, 0.027, 0.032],
    [-0.085, 0.006, 0.054, 0.036, 0.045],
    [-0.040, 0.005, 0.063, 0.042, 0.055],
    [0.000, 0.006, 0.066, 0.045, 0.060],
    [0.040, 0.011, 0.063, 0.046, 0.060],
    [0.072, 0.021, 0.055, 0.042, 0.054],
    [0.098, 0.035, 0.044, 0.035, 0.046],
    [0.120, 0.049, 0.035, 0.029, 0.040],
    [0.140, 0.059, 0.032, 0.028, 0.034],
    [0.160, 0.066, 0.032, 0.030, 0.031],
    [0.181, 0.069, 0.032, 0.030, 0.028],
    [0.200, 0.067, 0.028, 0.027, 0.025],
    [0.215, 0.065, 0.020, 0.020, 0.019],
    [0.225, 0.064, 0.010, 0.011, 0.011],
    [0.229, 0.064, 0.002, 0.002, 0.002],
])
Z0, Z1 = PROFILE[0, 0], PROFILE[-1, 0]
_interp = [PchipInterpolator(PROFILE[:, 0], PROFILE[:, i]) for i in range(1, 5)]

EYE_C = np.array([0.0270, 0.0742, 0.1890])   # left eye centre (x mirrored for right)
EYE_R = 0.0058


def profile(z):
    return [f(z) for f in _interp]


def body_point(t, th):
    """t in [0,1] tail->face, th in [0,2pi) from the belly's middle, up the
    bird's left side (+x) to the back (pi) and down the right."""
    t = np.asarray(t, float)
    th = np.asarray(th, float)
    z = Z0 + (Z1 - Z0) * t
    cy, w, hu, hl = profile(z)
    s = np.sin(th)
    c = -np.cos(th)
    # rounder on the back, a little squarer on the flanks of the body
    n = 2.0 + 0.45 * np.clip(1 - np.abs(z - 0.0) / 0.12, 0, 1)
    x = w * np.sign(s) * np.abs(s) ** (2 / n)
    hh = np.where(c > 0, hu, hl)
    y = cy + hh * np.sign(c) * np.abs(c) ** (2 / n)
    p = np.stack([x, y, z], -1)
    return p + head_detail(p)


def head_detail(p):
    """Brow over the eyes, eye sockets, a flatter crown sloping to the beak."""
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    d = np.zeros_like(p)
    ax = np.abs(x)
    side = np.sign(x)
    # brow: a ridge just above and in front of the eye, pushing out sideways
    bz, by = EYE_C[2] + 0.003, EYE_C[1] + 0.0085
    g = np.exp(-(((z - bz) / 0.011) ** 2 + ((y - by) / 0.004) ** 2))
    d[..., 0] += side * 0.0022 * g
    d[..., 1] += 0.0010 * g
    # socket the eye sits in
    g2 = np.exp(-(((z - EYE_C[2]) / 0.0075) ** 2 + ((y - EYE_C[1]) / 0.0075) ** 2))
    d[..., 0] -= side * 0.0024 * g2 * (ax > 0.012)
    # flat forehead sloping into the culmen
    g3 = np.exp(-(((z - 0.212) / 0.012) ** 2)) * np.clip((y - 0.070) / 0.012, 0, 1)
    d[..., 1] -= 0.0025 * g3
    return d


# ---------------------------------------------------------------- beak ----
BEAK_BASE, BEAK_TIP = 0.206, 0.284


def upper_beak(z):
    """Upper mandible at z: (culmen top y, tomium y, half width)."""
    u = np.clip((z - BEAK_BASE) / (BEAK_TIP - BEAK_BASE), 0, 1)
    top = 0.0768 - 0.0105 * u ** 0.8 - 0.004 * np.clip((u - 0.80) / 0.20, 0, 1) ** 2
    tom = 0.0595 + 0.0010 * u - 0.0035 * np.clip((u - 0.84) / 0.16, 0, 1) ** 1.5
    hw = 0.0078 * (1 - u) ** 0.5 + 0.0014
    hook = np.clip((u - 0.86) / 0.14, 0, 1)
    top = top - 0.0045 * hook ** 2
    return top, tom, hw


def lower_beak(z):
    """Lower mandible at z: (tomium y, bottom y, half width)."""
    u = np.clip((z - 0.198) / (0.279 - 0.198), 0, 1)
    tom = 0.0595 + 0.0010 * u
    # bottom: thick base, thinning, the gonys bulge near the tip
    bot = 0.0500 + 0.0040 * u - 0.0042 * np.exp(-((u - 0.78) / 0.08) ** 2) + 0.0045 * np.clip((u - 0.86) / 0.14, 0, 1) ** 1.3
    hw = 0.0076 * (1 - u) ** 0.5 + 0.0013
    return tom, bot, hw


# ---------------------------------------------------------------- bones ---
# Left side; the right is mirrored in x.
SHOULDER = np.array([0.046, 0.032, 0.046])
ELBOW = np.array([0.150, 0.036, 0.004])
WRIST = np.array([0.292, 0.040, 0.070])
HANDTIP = np.array([0.455, 0.034, 0.030])
HIP = np.array([0.026, -0.028, -0.030])
ANKLE = np.array([0.028, -0.058, -0.020])
FOOT = np.array([0.030, -0.120, -0.008])
TOE = np.array([0.030, -0.124, 0.042])


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def lerp(a, b, t):
    return a + (b - a) * t


def dir_xz(deg, dy=0.0):
    """Unit vector in the wing plane: 0 deg = straight out (+x), -90 = back."""
    a = math.radians(deg)
    return unit([math.cos(a), dy, math.sin(a)])


# Flight feathers. Each: name, base point, direction, length, width, parent
# bone, texture slot, layer (higher sits on top), rachis position across the
# width (0 = leading edge).
def feathers():
    out = []
    # primaries P1 (inner, by the wrist) .. P10 (outer)
    plen = [0.150, 0.155, 0.165, 0.178, 0.192, 0.207, 0.222, 0.236, 0.246, 0.238]
    pang = [-82, -76, -70, -63, -56, -49, -42, -36, -30, -25]
    pslot = ['P4', 'P4', 'P4', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10']
    for i in range(10):
        s = 0.06 + 0.92 * i / 9
        base = lerp(WRIST, HANDTIP, s) + np.array([0, 0, -0.004])
        out.append(dict(name=f'prim{i + 1}', base=base, dir=dir_xz(pang[i], -0.02 * (i / 9)),
                        length=plen[i], width=0.040 if i < 8 else 0.034, bone='hand',
                        slot=pslot[i], layer=10 - i, rachis=0.30 if i > 5 else 0.40))
    # secondaries S1 (outer, by the wrist) .. S10 (inner, by the elbow)
    for i in range(10):
        s = 1.0 - (0.04 + 0.92 * i / 9)
        base = lerp(ELBOW, WRIST, s) + np.array([0, 0, -0.009])
        ang = -84 - 10 * (i / 9)
        out.append(dict(name=f'sec{i + 1}', base=base, dir=dir_xz(ang), length=0.128 - 0.006 * (i / 9),
                        width=0.042, bone='forearm', slot='S', layer=20 + i, rachis=0.40))
    # tertials, along the upper arm by the body
    for i in range(3):
        s = 0.85 - 0.25 * i
        base = lerp(SHOULDER, ELBOW, s) + np.array([0, 0.002, -0.006])
        out.append(dict(name=f'ter{i + 1}', base=base, dir=dir_xz(-100 - 8 * i), length=0.115 - 0.01 * i,
                        width=0.036, bone='upperarm', slot='T', layer=30 + i, rachis=0.45))
    return out


TAIL_N = 12


def tail_feathers():
    out = []
    for i in range(TAIL_N):
        k = (i + 0.5) / TAIL_N * 2 - 1      # -1 right .. +1 left
        ang = -90 + 20 * k                  # fanned a little
        base = np.array([0.030 * k, 0.012 + 0.002 * (1 - abs(k)), -0.150])
        out.append(dict(name=f'tail{i + 1}', base=base, dir=dir_xz(ang, -0.03), length=0.135 - 0.008 * abs(k),
                        width=0.034, k=k, layer=int(round((1 - abs(k)) * 6)), rachis=0.5))
    return out

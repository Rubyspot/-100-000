"""Tileable water detail, 512 texels to a 14 m tile: python water_tex.py ASSET_DIR
ripple.webp RG: slope of a wind sea with the real spectrum. foam.webp R: the lace foam
breaks into as it dies, G: fine bubbles, B: the light such a surface throws on the bed."""
import sys, numpy as np
from numba import njit, prange
from PIL import Image
A = sys.argv[1]; N, L = 512, 14.0
rng = np.random.default_rng(7); k1 = np.fft.fftfreq(N, 1 / N) * 2 * np.pi / L; KX, KZ = np.meshgrid(k1, k1); K = np.hypot(KX, KZ); K[0, 0] = 1
d = (KX * .8 + KZ * .6) / K; S = np.exp(-(2 * np.pi / 7) ** 2 / K ** 2 * .6) / K ** 4 * (.35 + .65 * d ** 2) * np.exp(-(K * .022) ** 2); S[0, 0] = 0
h = (rng.normal(size=(N, N)) + 1j * rng.normal(size=(N, N))) * np.sqrt(S); g = lambda a: np.fft.ifft2(a).real
H, SX, SZ = g(h), g(1j * KX * h), g(1j * KZ * h); s = 1 / np.sqrt((SX ** 2 + SZ ** 2).mean()); H, SX, SZ = H * s, SX * s, SZ * s     # rms slope 1; 3.2 fills the range
u8 = lambda a: (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)
Image.fromarray(np.stack([u8(SX / 6.4 + .5), u8(SZ / 6.4 + .5), u8(H / H.std() / 6 + .5)], -1)).save(A + '/ripple.webp', lossless=True)
@njit(parallel=True)
def caustic(sx, sz, M, k):
    N = sx.shape[0]; out = np.zeros((N, N))
    for a in range(N * M):
        for b in range(N * M):
            y = a / M; x = b / M; i = int(y); j = int(x); u = x - j; v = y - i; i1 = (i + 1) % N; j1 = (j + 1) % N
            gx = (sx[i, j] * (1 - u) + sx[i, j1] * u) * (1 - v) + (sx[i1, j] * (1 - u) + sx[i1, j1] * u) * v; gz = (sz[i, j] * (1 - u) + sz[i, j1] * u) * (1 - v) + (sz[i1, j] * (1 - u) + sz[i1, j1] * u) * v
            px = (x - gx * k) % N; pz = (y - gz * k) % N; i = int(pz); j = int(px); u = px - j; v = pz - i; i1 = (i + 1) % N; j1 = (j + 1) % N; i %= N; j %= N
            out[i, j] += (1 - u) * (1 - v); out[i, j1] += u * (1 - v); out[i1, j] += (1 - u) * v; out[i1, j1] += u * v
    return out / (M * M)
lo = np.exp(-(K * .10) ** 2); q = g(np.fft.fft2(SX) * lo), g(np.fft.fft2(SZ) * lo); m = 1 / np.sqrt((q[0] ** 2 + q[1] ** 2).mean()); C = caustic(q[0] * m, q[1] * m, 4, 15.0)
# Foam: cells between bubbles, their walls thick and thin, warped by the flow, at three sizes.
yy, xx = np.mgrid[0:N, 0:N].astype(float); f = lambda c, seed: g(np.fft.fft2(np.random.default_rng(seed).normal(size=(N, N))) * np.exp(-(K * c) ** 2)); nz = lambda a: a / a.std(); wx, wy = nz(f(.55, 1)) * 13 + nz(f(.16, 3)) * 4, nz(f(.55, 2)) * 13 + nz(f(.16, 4)) * 4
@njit(parallel=True)
def walls(X, Y, n, px, py, N):
    out = np.zeros(X.shape); c = N / n
    for a in prange(X.shape[0]):
        for b in range(X.shape[1]):
            x = X[a, b]; y = Y[a, b]; i = int(np.floor(x / c)); j = int(np.floor(y / c)); d1 = d2 = 1e9
            for di in range(-2, 3):
                for dj in range(-2, 3):
                    r = (px[(j + dj) % n, (i + di) % n] + i + di) * c - x; s = (py[(j + dj) % n, (i + di) % n] + j + dj) * c - y; d = np.sqrt(r * r + s * s)
                    if d < d1: d2 = d1; d1 = d
                    elif d < d2: d2 = d
            out[a, b] = (d2 - d1) / c
    return out
def lace(n, seed, w): r = np.random.default_rng(seed); return np.exp(-(walls(xx + wx * w, yy + wy * w, n, r.random((n, n)), r.random((n, n)), N) / .16) ** 1.3)
big, mid, small = lace(11, 5, 1.0), lace(27, 6, .8), lace(74, 7, .4); patch = np.clip(nz(f(.45, 8)) * .28 + .55, 0, 1)
F1 = np.clip(big * (.45 + .55 * mid) * (.55 + .7 * patch) + mid * patch * .45, 0, 1); F2 = np.clip(small * .75 + nz(f(.018, 9)) * .10 + .12, 0, 1)
Image.fromarray(np.stack([u8(F1), u8(F2), u8((C / 5) ** .5)], -1)).save(A + '/foam.webp', quality=92, method=6); print('caustic', C.max(), C.std())
im = Image.fromarray(np.concatenate([u8(SX / 6.4 + .5), u8(F1), u8(F2), u8((C / 5) ** .5)], 1)); im.save('/tmp/w2/water.png')

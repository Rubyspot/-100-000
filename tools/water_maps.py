"""The race's water pictures, computed: python tools/water_maps.py jetski/assets/water
ripples.png  RG surface slope (0.5 = flat, full scale = SLOPE), B height, of a wind sea 12 m across, its crests drawn up sharp
foam.png     R sunlight the ripples focus on the sand, G foam lace, B milky streaks of air in the water
Everything tiles. G and B are spread evenly over 0..1, so a threshold is the share they cover."""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.stats import rankdata

N, L, WIND, HEAD = 512, 12.0, 4.0, np.radians(25)  # HEAD: the big swell's heading in ocean.js
SLOPE = 0.8
rng = np.random.default_rng(12)
k1 = np.fft.fftfreq(N, L / N) * 2 * np.pi
kx, kz = np.meshgrid(k1, k1); k = np.hypot(kx, kz); k[0, 0] = 1

def field(lo, hi, spread=2.0):
    """A sea surface of waves lo..hi metres long: wind-sea spectrum (k^-4), running with the wind."""
    c = np.cos(np.arctan2(kz, kx) - HEAD)
    kp = 0.7 * 9.81 / WIND ** 2
    e = k ** -4.0 * np.exp(-1.25 * (kp / k) ** 2) * (0.12 + np.abs(c) ** spread)
    e *= (k < 2 * np.pi / lo) * (k > 2 * np.pi / hi); e[0, 0] = 0
    return np.sqrt(e) * (rng.normal(size=(N, N)) + 1j * rng.normal(size=(N, N)))
real = lambda s: np.fft.ifft2(s).real
even = lambda a: (rankdata(a) / a.size).reshape(a.shape)
def save(name, *ch): Image.fromarray((np.clip(np.stack(ch, -1), 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{sys.argv[1]}/{name}', optimize=True)
def noise(scale, stretch=1.0): return gaussian_filter(rng.normal(size=(N, N)), (scale / stretch, scale * stretch), mode='wrap')
def warp(a, dx, dy): y, x = np.mgrid[:N, :N]; return map_coordinates(a, [y + dy, x + dx], order=1, mode='grid-wrap')
unit = lambda a: (a - a.mean()) / a.std()

# Ripples: the water is also moved toward the crests, as real waves do, so
# crests come out narrow and troughs wide and smooth, like glass.
h = field(0.22, 6.0, 3.0); rms = lambda a, b: np.sqrt((a ** 2 + b ** 2).mean() / 2)
h *= 0.17 / rms(real(1j * kx * h), real(1j * kz * h))
dx, dz = (real(1j * q / k * h) * 1.25 * N / L for q in (kx, kz)); up = real(h)
ex, ez = np.zeros((N, N)), np.zeros((N, N))
for _ in range(12): ex, ez = 0.5 * ex + 0.5 * warp(dx, -ex, -ez), 0.5 * ez + 0.5 * warp(dz, -ex, -ez)
up = gaussian_filter(warp(up, -ex, -ez), 0.7, mode='wrap')
sx = (np.roll(up, -1, 1) - np.roll(up, 1, 1)) * N / L / 2; sz = (np.roll(up, -1, 0) - np.roll(up, 1, 0)) * N / L / 2
print('slope per axis', sx.std(), sz.std(), 'clipped', (np.maximum(abs(sx), abs(sz)) > SLOPE).mean(), 'crests sharper than troughs:', ((up - up.mean()) ** 3).mean() / up.std() ** 3)
save('ripples.png', sx / SLOPE / 2 + 0.5, sz / SLOPE / 2 + 0.5, even(up))

# Sunlight bent at each point of the surface lands somewhere on the sand.
c = field(0.55, 3.5, 0.6); cx, cz = real(1j * kx * c), real(1j * kz * c)
M = 4; y, x = np.mgrid[:N * M, :N * M] / M
up = lambda a: map_coordinates(a, [y, x], order=1, mode='grid-wrap')
g = 0.13 / np.sqrt((cx ** 2 + cz ** 2).mean() / 2); d = 0.25 * 4.2 * N / 24  # bend, over 4.2 m of water, in pixels
hx, hy = (x - up(cx) * g * d) % N, (y - up(cz) * g * d) % N
light = np.histogram2d(hy.ravel(), hx.ravel(), bins=N, range=[[0, N], [0, N]])[0] / M ** 2
light = gaussian_filter(light, 0.8, mode='wrap')

# Lace: the walls between bubbles of open water, pulled about by the current, over finer lace.
def cells(n):
    p = rng.random((n, 2)) * N; near = np.full((2, N, N), 1e9); yy, xx = np.mgrid[:N, :N]
    for q in p:
        a = np.abs(yy - q[0]); b = np.abs(xx - q[1]); r = np.hypot(np.minimum(a, N - a), np.minimum(b, N - b))
        near[1] = np.where(r < near[0], near[0], np.minimum(near[1], r)); near[0] = np.minimum(near[0], r)
    return (near[1] - near[0]) / np.sqrt(N * N / n)
wx, wy = unit(noise(22)), unit(noise(22)); fx, fy = unit(noise(6)), unit(noise(6))
lace = np.zeros((N, N))
for n, a, w in ((90, 1.0, 16), (420, 0.75, 9), (1900, 0.45, 5)): lace += a * np.exp(-warp(cells(n), wx * w + fx * 3, wy * w + fy * 3) * 7)
lace = unit(lace) + 0.55 * unit(noise(26)) + 0.18 * unit(noise(1.2))
# Milk: soft clouds drawn out into curls.
milk = unit(noise(9, 1.7)) + 0.55 * unit(noise(4, 1.5)) + 0.25 * unit(noise(2))
for w in (20, 8): milk = warp(milk, unit(noise(20)) * w, unit(noise(20)) * w)
save('foam.png', light / 5, even(lace), even(milk))
print('light on the sand: mean', light.mean(), 'peak', light.max())

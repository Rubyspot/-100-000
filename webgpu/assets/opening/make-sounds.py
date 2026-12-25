#!/usr/bin/env python3
"""Makes opening.mp3 and opening.json, the sounds of the mixed reality opening.

All recordings are CC0 clips of Freesound, from the FSD50K data set:
  316682  a sparkler burning close to the microphone
  140720  a spinning firecracker
  415438  a harp run upward (swar sangam)
  398495  wind chimes; 398496 one of their tubes
  398897, 398898, 405320, 390864  paper crumpled, handled and torn by hand
  60002   a stick through the air; 361672 a clap
The rest (thump, hum, glass, air) is synthesized here.

  for id in ...; curl -L -o wav/$id.wav \
    https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/main/clips/dev/$id.wav
  python3 make-sounds.py wav .        (needs numpy and ffmpeg)

One file holds every sound, with silence between them; opening.json says
where each one is: [start, seconds], and for loops [start, seconds, "loop"]:
a loop runs on for 0.3 s on both sides of its part, so a player that is off by
a few milliseconds still loops without a click.
"""
import json, subprocess, sys
import numpy as np

SR = 44100
src, out = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(7)


def load(name, start=0.0, seconds=None, rate=1.0):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{src}/{name}.wav', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    a = int(start * SR)
    x = x[a:a + int(seconds * SR)] if seconds else x[a:]
    return speed(x, rate)


def speed(x, rate):
    """Played `rate` times as fast; rate can be one number or change along x."""
    if np.isscalar(rate):
        if rate == 1:
            return x
        at = np.arange(0, len(x) - 1, rate)
    else:
        at = np.cumsum(rate)
        at = at[at < len(x) - 1]
    return np.interp(at, np.arange(len(x)), x)


def band(x, lo, hi, soft=0.25):
    """Keeps lo..hi Hz, with slopes that wide (in octaves times four)."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    g = np.ones_like(f)
    with np.errstate(divide='ignore'):
        o = np.log2(np.maximum(f, 1e-3))
    if lo:
        g *= 1 / (1 + np.exp(-(o - np.log2(lo)) / soft * 2))
    if hi:
        g *= 1 / (1 + np.exp((o - np.log2(hi)) / soft * 2))
    return np.fft.irfft(np.fft.rfft(x) * g, len(x))


def secs(t):
    return np.arange(int(t * SR)) / SR


def fade(x, a=0.005, b=0.03):
    x = x.copy()
    n, m = min(len(x), int(a * SR)), min(len(x), int(b * SR))
    if n:
        x[:n] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n)
    if m:
        x[-m:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(m) / m)
    return x


def mix(seconds, *parts):
    """parts: (start in seconds, signal, gain)."""
    y = np.zeros(int(seconds * SR))
    for at, x, g in parts:
        a = int(at * SR)
        n = min(len(x), len(y) - a)
        y[a:a + n] += x[:n] * g
    return y


def peak(x, level):
    return x * (level / max(1e-9, np.max(np.abs(x))))


def loud(x, level_db):
    """To an average loudness, over its louder half."""
    w = SR // 50
    e = np.sqrt((x[:len(x) // w * w].reshape(-1, w) ** 2).mean(1))
    r = np.sqrt((np.sort(e)[len(e) // 2:] ** 2).mean())
    return x * (10 ** (level_db / 20) / max(r, 1e-9))


def noise(t):
    return rng.standard_normal(int(t * SR))


def sweep_noise(t, freq, q=1.6):
    """Noise with a resonance that moves along freq (one value a sample)."""
    n = int(t * SR)
    x = rng.standard_normal(n)
    f = np.asarray(freq(np.arange(n) / SR))
    y, lp, bp = np.zeros(n), 0.0, 0.0
    k = 2 * np.sin(np.pi * np.minimum(f, SR / 7) / SR)
    d = 1 / q
    for i in range(n):  # a state variable filter
        lp += k[i] * bp
        hp = x[i] - lp - d * bp
        bp += k[i] * hp
        y[i] = bp
    return y


def bell(f, t, decay, parts=((1, 1), (2.76, .42), (5.4, .2), (8.9, .08))):
    s = secs(t)
    y = sum(g * np.sin(2 * np.pi * f * m * s + rng.uniform(0, 6)) * np.exp(-s * decay * (1 + 0.7 * i)) for i, (m, g) in enumerate(parts) if f * m < 18000)
    return y * np.minimum(1, s / 0.002)


def echo(x, tail=0.9, amount=0.2, lo=300, hi=7000):
    """A soft room."""
    s = secs(tail)
    h = band(rng.standard_normal(len(s)), lo, hi) * np.exp(-s / (tail / 5.5)) * np.minimum(1, s / 0.012)
    h /= np.sqrt((h ** 2).sum())
    n = len(x) + len(h)
    w = np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(h, n), n)
    y = np.concatenate([x, np.zeros(len(h))])
    return y + w * amount


sounds, loops = {}, set()

# ---------- the scan: air and glass running out over the room ----------
t = 2.1
s = secs(t)
air = sweep_noise(t, lambda x: 700 + 5200 * np.clip(x / 1.6, 0, 1) ** 1.4, 2.2) * np.sin(np.pi * np.clip(s / t, 0, 1)) ** 1.3
chimes = band(load('398495', 6.0, 2.1), 1800, None) * np.clip(s / 0.5, 0, 1)[:int(2.1 * SR)] * np.exp(-np.maximum(0, s - 1.0) * 1.6)
glass = np.zeros(len(s))
for i in range(26):
    at = 0.05 + 1.5 * (i / 26) ** 0.8
    b = bell(float(rng.choice([2093, 2349, 2637, 3136, 3520, 4186, 4699])), 0.5, 13) * (0.25 + 0.5 * rng.random())
    a = int(at * SR)
    glass[a:a + len(b)] += b[:len(glass) - a]
sounds['scan'] = fade(echo(fade(mix(t, (0, peak(air, 1), 0.34), (0, peak(chimes, 1), 0.30), (0, peak(glass, 1), 0.34)), 0.05, 0.7), 0.9, 0.25)[:int(2.7 * SR)], 0.001, 0.5) * 0.8

# One touch of the scan on a surface.
sounds['tick'] = fade(bell(3136, 0.22, 26, ((1, 1), (2.4, .3))), 0.001, 0.08) * 0.5

# ---------- the marks drawn together, then the spark ----------
t = 0.55
s = secs(t)
pull = sweep_noise(t, lambda x: 500 + 6500 * (x / t) ** 2.2, 2.4) * (s / t) ** 2.4
ring = load('398495', 9.0, t)[::-1] * (s / t) ** 1.8
sounds['gather'] = fade(mix(t, (0, peak(pull, 1), 0.55), (0, peak(band(ring, 1500, None), 1), 0.4)), 0.02, 0.012)

# The arms of the spiral pass at the pace the picture has (portal.js: SPIN_*).
t = 3.6
s = secs(t)
angle = 1.25 * s + (1 - np.exp(-s / 0.75)) * (15 - 1.25) * 0.75
passing = 0.5 + 0.5 * np.sin(4 * angle)
spin = band(load('140720', 0.62, t), 700, 14000)
spin = spin[:len(s)] * (0.35 + 0.95 * passing ** 1.6) * np.exp(-np.maximum(0, s - 0.35) / 0.95) * np.minimum(1, s / 0.015)
spit = band(load('316682', 3.0, t), 900, None) * np.exp(-np.maximum(0, s - 0.6) / 1.1)
air = sweep_noise(t, lambda x: 260 + 1500 * np.exp(-x / 0.7), 1.3) * (0.3 + 0.9 * passing) * np.exp(-s / 1.0) * np.minimum(1, s / 0.03)
thump = np.sin(2 * np.pi * np.cumsum(36 + 60 * np.exp(-s / 0.055)) / SR) * np.exp(-s / 0.24) * np.minimum(1, s / 0.004)
snap = band(noise(t), 1500, 12000) * np.exp(-s / 0.022)
harp = load('415438', 0.17, t, 1.12)
harp = np.concatenate([harp, np.zeros(max(0, len(s) - len(harp)))])[:len(s)]
glow = sum(np.sin(2 * np.pi * f * s + rng.uniform(0, 6)) * g for f, g in ((164.8, 1), (246.9, .7), (329.6, .5), (415.3, .32), (493.9, .22))) * np.clip(s / 0.9, 0, 1) ** 1.5 * np.exp(-np.maximum(0, s - 1.2) / 0.9)
body = mix(t, (0, peak(spin, 1), 0.62), (0, peak(spit, 1), 0.34), (0, peak(air, 1), 0.42), (0, thump, 0.62), (0, snap, 0.10), (0.05, peak(harp, 1), 0.34), (0, peak(glow, 1), 0.10))
sounds['ignite'] = fade(echo(fade(body, 0.001, 1.3), 1.3, 0.22)[:int(4.2 * SR)], 0.002, 1.2)


def looped(x, seconds, blend):
    """Seamless: the end runs into the start; 0.3 s more of it on both sides."""
    n, b = int(seconds * SR), int(blend * SR)
    y = x[b:b + n].copy()
    k = np.linspace(0, 1, b)
    y[-b:] = y[-b:] * np.sqrt(1 - k) + x[:b] * np.sqrt(k)
    e = int(0.3 * SR)
    return np.concatenate([y[-e:], y, y[:e]])


# The sparks that go on flying off the ring.
crackle = band(load('316682', 4.0, 7.2), 1100, None, 0.35)
crackle = np.sign(crackle) * np.abs(crackle) ** 0.86  # the loudest cracks a little softer
sounds['sparks'] = looped(loud(crackle, -24), 6.0, 0.6)
loops.add('sparks')
# The ring's own warm tone, beating slowly. Whole periods, so it needs no blend.
t = 6.0
s = secs(t)
f0 = lambda f: round(f * t) / t
hum = sum(np.sin(2 * np.pi * f0(f) * s + p) * g for f, g, p in ((82.4, 1, 0), (82.9, .8, 1), (123.5, .55, 2), (124.0, .4, .3), (164.8, .42, 1.1), (247.1, .16, .4), (329.3, .10, 2.2), (330.0, .08, 0)))
e = int(0.3 * SR)
sounds['hum'] = np.concatenate([hum[-e:], hum, hum[:e]]) * (0.32 / np.max(np.abs(hum)))
loops.add('hum')

# ---------- paper ----------
# A new note is crisp: short cracks and a dry flutter, no crumpling.
def rustle(name, start, t, rate, a=0.4, lo=900):
    x = band(load(name, start, t, rate), lo, 13000)
    k = np.arange(len(x)) / len(x)
    return x * np.sin(np.pi * k ** a) ** 1.2


sounds['paper1'] = fade(loud(rustle('398897', 0.15, 0.36, 1.12), -27), 0.01, 0.08)
sounds['paper2'] = fade(loud(rustle('398898', 1.0, 0.40, 1.18), -27), 0.01, 0.08)
sounds['paper3'] = fade(loud(rustle('405320', 0.98, 0.42, 1.22), -27), 0.01, 0.08)
# Blown off the beak: the gust, and the note fluttering in it, fast to slow.
t = 1.7
s = secs(t)
gust = fade(speed(load('60002'), 0.3), 0.02, 0.5)
gust = np.concatenate([gust, np.zeros(max(0, len(s) - len(gust)))])[:len(s)]
beat = np.cumsum(23 - 13 * np.clip(s / 1.3, 0, 1)) / SR
flap = np.maximum(0, np.sin(2 * np.pi * beat)) ** 3 * np.sin(np.pi * np.clip(s / 1.55, 0, 1)) ** 0.7
leaf = band(np.concatenate([load('405320', 0.1, 1.5, 1.15), load('398898', 0.1, 1.4, 1.2)])[:len(s)], 1100, 13000)
leaf = np.concatenate([leaf, np.zeros(max(0, len(s) - len(leaf)))])
leaf /= np.maximum(0.02, np.sqrt(np.convolve(leaf ** 2, np.ones(1500) / 1500, 'same')))  # even it out
sounds['gust'] = fade(mix(t, (0, peak(band(gust, 90, 5000), 1), 0.75), (0.06, peak(leaf * flap[:len(leaf)], 1), 0.42)), 0.02, 0.4)
# Caught: the paper cracks once between the fingers, with a soft pat of the hand.
crack = band(load('390864', 2.12, 0.22, 1.1), 1200, None)
crack = crack * np.exp(-np.arange(len(crack)) / SR / 0.055)
pat = band(load('361672', 0.345, 0.14), 160, 1900) * 1.0
pat = pat * np.exp(-np.arange(len(pat)) / SR / 0.03)
settle = rustle('398898', 0.30, 0.34, 1.15, 0.35)
sounds['catch'] = fade(mix(0.6, (0.0, peak(crack, 1), 0.62), (0.0, peak(pat, 1), 0.40), (0.05, peak(settle, 1), 0.34)), 0.001, 0.15)
# Joy of catching it: two soft bells.
sounds['bright'] = fade(echo(mix(1.3, (0, bell(1568, 1.2, 4.2), 0.30), (0.085, bell(2349.3, 1.2, 4.6), 0.26)), 0.8, 0.25)[:int(1.6 * SR)], 0.001, 0.5) * 0.9
# The tug: it slips through the fingers in jerks, then it's gone.
sounds['tug1'] = fade(loud(rustle('405320', 0.68, 0.13, 1.0, 0.5, 1300), -21), 0.002, 0.03)
sounds['tug2'] = fade(loud(rustle('405320', 1.36, 0.14, 1.05, 0.5, 1300), -20), 0.002, 0.03)
zip_ = band(load('390864', 1.42, 0.55, np.linspace(1.0, 2.1, int(0.42 * SR))), 1300, None)
zip_ *= np.linspace(0.25, 1, len(zip_)) ** 1.5
pop = band(load('60002', 0.03, 0.2, 1.5), 250, 6000)
sounds['snatch'] = fade(mix(0.62, (0, peak(zip_[:int(0.24 * SR)], 1), 0.6), (0.17, peak(pop, 1), 0.5), (0.25, peak(rustle('398897', 0.7, 0.3, 1.2), 1), 0.22)), 0.003, 0.12)

# ---------- through the portal ----------
t = 2.8
s = secs(t)
near = np.exp(-((s - 1.15) / 0.42) ** 2)
rush = sweep_noise(t, lambda x: 160 + 1500 * np.exp(-((x - 1.15) / 0.5) ** 2), 1.0) * (0.25 * np.sin(np.pi * s / t) + near)
fizz = band(load('140720', 9.0, t), 1500, 13000) * near ** 1.5
low = np.sin(2 * np.pi * np.cumsum(46 + 26 * near) / SR) * near
sounds['through'] = fade(mix(t, (0, peak(rush, 1), 0.62), (0, peak(fizz, 1), 0.26), (0, low, 0.34)), 0.3, 0.8)

# ---------- one file ----------
gap = np.zeros(int(0.25 * SR))
track, table, at = [gap], {}, len(gap) / SR
for name, x in sounds.items():
    m = np.max(np.abs(x))
    if m > 0.95:
        x = x * (0.95 / m)
    if name in loops:
        table[name] = [round(at + 0.3, 4), round(len(x) / SR - 0.6, 4), 'loop']
    else:
        table[name] = [round(at, 4), round(len(x) / SR, 4)]
    track += [x, gap]
    at += (len(x) + len(gap)) / SR
    e = 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)
    print(f'{name:8s} {len(x) / SR:5.2f} s  peak {np.max(np.abs(x)):.2f}  rms {e:6.1f} dB')
y = np.concatenate(track).astype(np.float32)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '112k', f'{out}/opening.mp3'], input=y.tobytes(), check=True)
json.dump(table, open(f'{out}/opening.json', 'w'), indent=1)
print(f'{len(y) / SR:.1f} s in all')

"""Makes the gull's sounds (48 kHz), written as WAV for encode step.

- catch_1, catch_2: the gull says "Catch! Catch!". A TTS voice (Piper,
  en_US-ryan-high) gives the words' spectral envelope (LPC, formants lifted
  ~18% for a small throat); a gull's voice is the source: a bright, nasal
  harmonic yelp whose pitch jumps up and sags, breaking into subharmonics.
- call_1..3: long "kyow" yelps; laugh: "kyow-ha-ha-ha"; chatter_1..3: soft
  conversational "kek"/"mew" notes.
- flap_1..4: wing beats (low thump + feather rustle); flap_soft_1..2.
- click_1..3: beak clacks; snap: the hard clack when it takes the bill.

Also writes sounds.json: per sound the jaw-opening envelope at 60 Hz (0..1),
used by gull.js to move the beak with the voice.

Run: /opt/tts/bin/python sounds.py OUTDIR TTS_DIR
"""
import sys
import os
import json
import math
import subprocess
import numpy as np
import soundfile as sf
from scipy.signal import lfilter, resample_poly, butter, sosfilt
from scipy.linalg import solve_toeplitz

OUT = sys.argv[1]
SR = 48000
rng = np.random.default_rng(3)
os.makedirs(OUT, exist_ok=True)


def biquad_bp(f, q):
    w = 2 * math.pi * f / SR
    al = math.sin(w) / (2 * q)
    b = np.array([al, 0, -al]) / (1 + al)
    a = np.array([1, -2 * math.cos(w) / (1 + al), (1 - al) / (1 + al)])
    return b, a


def peaking(x, f, gain_db, q):
    A = 10 ** (gain_db / 40)
    w = 2 * math.pi * f / SR
    al = math.sin(w) / (2 * q)
    b = [1 + al * A, -2 * math.cos(w), 1 - al * A]
    a = [1 + al / A, -2 * math.cos(w), 1 - al / A]
    return lfilter(np.array(b) / a[0], np.array(a) / a[0], x)


def tv_bandpass(x, freqs, q):
    """Band-pass with a per-sample centre frequency (array)."""
    y = np.zeros_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i in range(len(x)):
        w = 2 * math.pi * freqs[i] / SR
        al = math.sin(w) / (2 * q)
        a0 = 1 + al
        b0, b2 = al / a0, -al / a0
        a1, a2 = -2 * math.cos(w) / a0, (1 - al) / a0
        yy = b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1, y2, y1 = x1, x[i], y1, yy
        y[i] = yy
    return y


def gull_source(f0, harsh=0.45, bright=0.75, breath=0.06, seed=0):
    """Harmonic source following f0 (Hz per sample): period doubling makes the
    voice break the way a gull's does when it yells."""
    r = np.random.default_rng(seed)
    n = len(f0)
    jit = np.cumsum(r.standard_normal(n)) * 0.00025
    jit -= np.convolve(jit, np.ones(2000) / 2000, 'same')
    f = f0 * (1 + jit + 0.010 * np.sin(2 * math.pi * 27 * np.arange(n) / SR))
    ph = np.cumsum(f / SR)
    out = np.zeros(n)
    kmax = int(11000 / max(f0.min(), 200))
    for k in range(1, kmax + 1):
        amp = k ** -bright * (np.minimum(1, (11000 - k * f) / 1500).clip(0, 1))
        out += amp * np.sin(2 * math.pi * k * ph)
    # subharmonic: every other period louder/softer
    sub = np.sin(math.pi * ph)
    out *= 1 + harsh * sub
    out += breath * r.standard_normal(n) * np.abs(out).mean() * 3
    return out / (np.abs(out).max() + 1e-9)


def env_adsr(n, a, d_end, curve=1.5):
    t = np.arange(n) / SR
    dur = n / SR
    e = np.minimum(1, t / a) * (1 - np.clip((t - (dur - d_end)) / d_end, 0, 1)) ** curve
    return e


def jaw_envelope(y, open_gain=1.0):
    """Amplitude at 60 Hz -> 0..1 jaw opening."""
    hop = SR // 60
    m = max(1, len(y) // hop)
    e = np.array([np.sqrt(np.mean(y[i * hop:(i + 1) * hop] ** 2) + 1e-12) for i in range(m)])
    e = e / (e.max() + 1e-9)
    e = np.clip((e - 0.06) / 0.6, 0, 1) ** 0.7 * open_gain
    # the beak leads the sound a little and closes a touch slower
    e = np.maximum(np.roll(e, -2), np.concatenate([[0], e[:-1]]) * 0.85)
    return [round(float(v), 3) for v in e]


SOUNDS = {}


def save(name, y, jaw=False, peak=0.89):
    y = y / (np.abs(y).max() + 1e-9) * peak
    fade = int(0.004 * SR)
    y[:fade] *= np.linspace(0, 1, fade)
    y[-fade:] *= np.linspace(1, 0, fade)
    sf.write(os.path.join(OUT, name + '.wav'), y.astype(np.float32), SR)
    SOUNDS[name] = {'duration': round(len(y) / SR, 3)}
    if jaw:
        SOUNDS[name]['jaw'] = jaw_envelope(y)


# ------------------------------------------------------- "Catch! Catch!" ---
def lpc(frame, order):
    r = np.correlate(frame, frame, 'full')[len(frame) - 1:len(frame) + order]
    if r[0] <= 1e-9:
        return np.r_[1, np.zeros(order)], 0.0
    r[0] *= 1.0001
    a = solve_toeplitz(r[:-1], -r[1:])
    A = np.r_[1, a]
    err = r[0] + np.dot(a, r[1:])
    return A, max(err, 0)


def talking_gull(tts_wav, contours, shift=1.18, seed=0):
    sp, sr = sf.read(tts_wav)
    if sp.ndim > 1:
        sp = sp.mean(1)
    # formants up by `shift`, words a little quicker: play the TTS faster
    up, down = int(round(SR / 100)), int(round(sr * shift / 100))
    x = resample_poly(sp, up, down)
    x = lfilter([1, -0.92], [1], x)          # pre-emphasis
    n = len(x)
    N, hop, order = 1024, 256, 40
    win = np.hanning(N)
    # voicing per frame from the TTS: low-band energy share and periodicity
    frames = range(0, n - N, hop)
    voiced = []
    for s in frames:
        f = x[s:s + N] * win
        spec = np.abs(np.fft.rfft(f)) ** 2
        lo = spec[: int(1500 / SR * N)].sum()
        tot = spec.sum() + 1e-12
        voiced.append(lo / tot)
    voiced = np.array(voiced)
    v = np.clip((voiced - 0.25) / 0.35, 0, 1)
    # syllables = runs of voiced frames; give each its own gull contour
    energy = np.array([np.sqrt(np.mean(x[s:s + N] ** 2)) for s in frames])
    act = (v > 0.5) & (energy > energy.max() * 0.08)
    runs, start = [], None
    for i, a in enumerate(act):
        if a and start is None:
            start = i
        if not a and start is not None:
            if i - start > 3:
                runs.append((start, i))
            start = None
    if start is not None:
        runs.append((start, len(act)))
    f0 = np.full(n, 600.0)
    for k, (a, b) in enumerate(runs[:len(contours)]):
        s0, s1 = a * hop, b * hop + N
        lo, pk, hi, rise = contours[k]
        u = np.linspace(0, 1, s1 - s0)
        c = np.where(u < rise, lo + (pk - lo) * np.sin(math.pi / 2 * u / rise),
                     pk + (hi - pk) * ((u - rise) / (1 - rise)) ** 0.8)
        f0[s0:s1] = c
    src = gull_source(f0, harsh=0.5, bright=0.7, seed=seed)
    noise = rng.standard_normal(n)
    y = np.zeros(n + N)
    for i, s in enumerate(frames):
        f = x[s:s + N] * win
        A, err = lpc(f, order)
        g = math.sqrt(err / N)
        ex = src[s:s + N] * (v[i]) + noise[s:s + N] * (1 - v[i]) * 0.6
        ex = ex / (np.sqrt(np.mean(ex ** 2)) + 1e-9)
        seg = lfilter([g], A, ex * win)
        y[s:s + N] += seg
    y = lfilter([1], [1, -0.92], y)          # de-emphasis
    y = peaking(y, 2600, 5, 1.2)             # nasal ring
    y = peaking(y, 350, -6, 0.8)             # thinner, smaller body
    y = np.tanh(2.2 * y / (np.abs(y).max() + 1e-9))
    return y


def tts(text, path, model):
    subprocess.run([os.path.join(os.path.dirname(sys.executable), 'piper'), '-m', model, '-f', path,
                    '--length-scale', '0.92'], input=text.encode(), check=True, capture_output=True)


MODEL = sys.argv[2] if len(sys.argv) > 2 else '/opt/voices/en_US-ryan-high.onnx'
tts('Catch, catch!', '/tmp/tts_catch1.wav', MODEL)
tts('Catch!  Catch it!', '/tmp/tts_catch2.wav', MODEL)
save('catch_1', talking_gull('/tmp/tts_catch1.wav', [(480, 760, 560, 0.3), (520, 840, 600, 0.28)], seed=1), jaw=True)
save('catch_2', talking_gull('/tmp/tts_catch2.wav', [(500, 800, 580, 0.25), (520, 780, 560, 0.3), (540, 860, 620, 0.3)], seed=2), jaw=True)
print('catch done')


# ------------------------------------------------------- calls -------------
def note(dur, f0, peak, f1, rise=0.22, harsh=0.45, open_=1.0, seed=0):
    n = int(dur * SR)
    u = np.linspace(0, 1, n)
    f = np.where(u < rise, f0 + (peak - f0) * np.sin(math.pi / 2 * u / rise),
                 peak + (f1 - peak) * ((u - rise) / (1 - rise)) ** 0.8)
    s = gull_source(f, harsh=harsh, seed=seed)
    # "ky" (high resonance) opening to "ow"
    op = np.clip(u / 0.35, 0, 1) * open_
    r1 = tv_bandpass(s, 1700 + 900 * (1 - op) + 0 * u, 3.5)
    r2 = tv_bandpass(s, 3100 + 600 * (1 - op), 4.0)
    r3 = tv_bandpass(s, 900 + 400 * op, 2.5)
    y = r1 + 0.6 * r2 + 0.7 * r3 + 0.15 * s
    y *= env_adsr(n, 0.015, dur * 0.45, 1.6)
    return y


def place(total, parts):
    y = np.zeros(int(total * SR))
    for at, p, lvl in parts:
        i = int(at * SR)
        m = min(len(p), len(y) - i)
        y[i:i + m] += p[:m] * lvl
    return y


def click_tr(level=1.0, seed=0, hard=1.0):
    r = np.random.default_rng(seed)
    n = int(0.06 * SR)
    t = np.arange(n) / SR
    y = np.zeros(n)
    for f, d, a in ((2900, 0.006, 1.0), (4700, 0.004, 0.7), (7300, 0.0025, 0.5), (950, 0.014, 0.6 * hard)):
        y += a * np.sin(2 * math.pi * f * (1 + 0.02 * r.standard_normal()) * t) * np.exp(-t / d)
    y[:30] += r.standard_normal(30) * np.linspace(1.5, 0, 30)
    j = int(0.007 * SR)
    y[j:] += 0.35 * y[:n - j]                  # second, softer contact
    return y * level


save('call_1', place(1.0, [(0.02, click_tr(0.3, 1), 1), (0.03, note(0.62, 620, 1250, 900, seed=11), 1)]), jaw=True)
save('call_2', place(1.0, [(0.02, note(0.42, 700, 1350, 1050, rise=0.18, seed=12), 1), (0.50, note(0.36, 760, 1300, 950, seed=13), 0.8)]), jaw=True)
save('call_3', place(0.8, [(0.02, note(0.55, 560, 1100, 780, rise=0.3, harsh=0.6, seed=14), 1)]), jaw=True)
laugh = [(0.02, note(0.50, 650, 1300, 950, seed=21), 1)]
for i in range(5):
    laugh.append((0.60 + i * 0.17, note(0.12, 820, 1000, 760, rise=0.3, harsh=0.35, open_=0.8, seed=30 + i), 0.75 - 0.06 * i))
save('laugh', place(1.55, laugh), jaw=True)
save('chatter_1', place(0.6, [(0.02, note(0.09, 900, 1050, 850, rise=0.3, harsh=0.25, open_=0.5, seed=41), 1),
                             (0.20, note(0.09, 950, 1080, 870, rise=0.3, harsh=0.25, open_=0.5, seed=42), 0.8),
                             (0.36, note(0.11, 880, 1000, 820, rise=0.3, harsh=0.25, open_=0.5, seed=43), 0.7)]), jaw=True)
save('chatter_2', place(0.7, [(0.02, note(0.55, 700, 880, 620, rise=0.5, harsh=0.15, open_=0.3, seed=44), 1)]), jaw=True)  # mew
save('chatter_3', place(0.5, [(0.02, note(0.10, 1000, 1150, 950, rise=0.3, harsh=0.3, open_=0.4, seed=45), 1),
                             (0.16, note(0.14, 900, 1100, 800, rise=0.3, harsh=0.3, open_=0.6, seed=46), 0.9)]), jaw=True)
print('calls done')


# ------------------------------------------------------- wings -------------
def flap(dur=0.22, power=1.0, seed=0):
    r = np.random.default_rng(seed)
    n = int(dur * SR)
    t = np.arange(n) / SR
    nz = r.standard_normal(n)
    env = (t / 0.03).clip(0, 1) ** 1.5 * np.exp(-np.clip(t - 0.03, 0, None) / (0.06 + 0.03 * power))
    thump = sosfilt(butter(2, [60, 380], 'band', fs=SR, output='sos'), nz) * 3.0
    air = sosfilt(butter(2, [400, 1800], 'band', fs=SR, output='sos'), nz)
    # feathers: crackly rustle, many tiny grains
    grains = (r.random(n) < 0.012).astype(float) * r.standard_normal(n)
    rustle = sosfilt(butter(2, [1800, 7500], 'band', fs=SR, output='sos'), nz * 0.4 + grains * 6)
    y = (thump * power + 0.8 * air + 0.55 * rustle) * env
    return y


for i in range(4):
    save(f'flap_{i + 1}', flap(0.24, 1.0 + 0.15 * i, seed=50 + i))
for i in range(2):
    save(f'flap_soft_{i + 1}', flap(0.30, 0.4, seed=60 + i), peak=0.5)
for i in range(3):
    save(f'click_{i + 1}', click_tr(1.0, 70 + i, hard=0.8 + 0.2 * i))
save('snap', place(0.12, [(0, click_tr(1.0, 80, hard=1.6), 1), (0.004, click_tr(0.6, 81), 1)]))
print('wings and clicks done')

json.dump(SOUNDS, open(os.path.join(OUT, 'sounds.json'), 'w'))

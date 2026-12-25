"""Cuts the race's sounds from CC0 field recordings (FSD50K, freesound.org ids
in the names).   python sound.py WAV_DIR ASSETS/sound
Loops carry 0.2 s of their own start at the end, so that a player can loop
between 0.1 s and 0.1 s + length whatever padding MP3 adds."""
import sys, subprocess, numpy as np, json
from scipy.signal import butter, sosfiltfilt
src, out = sys.argv[1:3]; R = 44100
def load(i, a=0, b=None, hp=60):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{src}/{i}.wav', '-ac', '2', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True).stdout
    x = np.nan_to_num(np.frombuffer(r, '<f4').reshape(-1, 2)).astype(np.float64)[int(a*R):None if b is None else int(b*R)]; return sosfiltfilt(butter(3, hp, 'high', fs=R, output='sos'), x, axis=0)
def save(name, x, peak=None, rms=None, kbps=96, mono=False):
    x = x*(10**(rms/20)/np.sqrt((x**2).mean()) if rms else 10**(peak/20)/np.abs(x).max()); x = np.tanh(x*1.0)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '2', '-i', '-', *(['-ac', '1'] if mono else []), '-b:a', f'{kbps}k', f'{out}/{name}.mp3'], input=x.astype('<f4').tobytes(), check=True); print(name, round(len(x)/R, 2), 's')
def loop(x, fade=1.2, even=0):
    if even:                                                         # level the slow swells of a bed
        n = int(even*R); e = np.sqrt(np.convolve((x**2).mean(1), np.ones(n)/n, 'same')+1e-9); x = x/(e/e.mean())[:, None]**.7
    f = int(fade*R); w = np.linspace(0, np.pi/2, f)[:, None]; y = x[:-f].copy(); y[:f] = x[:f]*np.sin(w)+x[-f:]*np.cos(w); return np.concatenate([y, y[:int(.2*R)]])
def shot(x, thr=.02, tail=.15):
    e = np.abs(x).max(1); a = max(0, int(np.argmax(e > thr*e.max())-.004*R)); x = x[a:]; f = int(tail*R); x[-f:] *= np.linspace(1, 0, f)[:, None]**2; return x
L = {}
def bed(name, x, rms, **k): y = loop(x, **k); L[name] = round(len(y)/R-.2, 4); save(name, y, rms=rms)
bed('ocean', load(77468), -21, even=4); bed('rush', load(387955, 1, 13), -19, even=.6); bed('cave', load(279047, 0, 19, hp=120), -26); bed('wind', load(407010, 1, 13.5, hp=140), -22, even=1.5)
save('splash1', shot(load(320330, 2.1, 5.0)), peak=-1, kbps=128); save('splash2', shot(load(320330, 5.9, 8.8)), peak=-1, kbps=128); save('splash3', shot(load(243519, .9, 3.6)), peak=-1, kbps=128)
# Gull calls: the loudest stretches of two recordings.
n = 0
for i, k in ((166703, 3), (345024, 1)):
    x = load(i, hp=500); w = int(1.3*R); e = np.sqrt(np.convolve((x**2).mean(1), np.ones(w)/w, 'valid'))
    for _ in range(k):
        a = int(np.argmax(e)); c = x[max(0, a-1000):a+w].copy(); f = int(.12*R); c[:600] *= np.linspace(0, 1, 600)[:, None]; c[-f:] *= np.linspace(1, 0, f)[:, None]; n += 1; save(f'gull{n}', c, peak=-3, kbps=80, mono=True); e[max(0, a-w):a+w] = 0
json.dump(L, open(f'{out}/loops.json', 'w')); print(L)

"""The fine sea surface as a looping film: 64 frames of a 16 m tile, from a wind-sea
spectrum with the real dispersion of water, plus the caustics it throws on a
bed 2.5 m down. RG slope, B crest foam, A caustics.   python sea_gen.py ASSET_DIR"""
import sys, gzip, numpy as np
from numba import njit, prange
A = sys.argv[1]; N, F, L, T = 128, 64, 16.0, 6.4
rng = np.random.default_rng(4); k1 = np.fft.fftfreq(N, 1/N)*2*np.pi/L; KX, KZ = np.meshgrid(k1, k1, indexing='xy'); K = np.hypot(KX, KZ); K[0, 0] = 1
w0 = 2*np.pi/T; W = np.maximum(1, np.round(np.sqrt(9.81*K+7.3e-5*K**3)/w0))*w0
d = (KX*.8+KZ*.6)/K; S = np.exp(-(2*np.pi/9)**2/K**2*.6)/K**4*(.25+.75*np.clip(d, 0, 1)**2)*np.exp(-(K*.035)**2); S[0, 0] = 0
h0 = (rng.normal(size=(N, N))+1j*rng.normal(size=(N, N)))*np.sqrt(S/2); conj = np.conj(np.roll(h0[::-1, ::-1], (1, 1), (0, 1)))
H, SX, SZ, DX = [], [], [], []
for f in range(F):
    t = f/F*T; h = h0*np.exp(1j*W*t)+conj*np.exp(-1j*W*t); g = lambda a: np.fft.ifft2(a).real*N*N
    H.append(g(h)); SX.append(g(1j*KX*h)); SZ.append(g(1j*KZ*h)); DX.append(g(K*h))
H, SX, SZ, DX = map(np.array, (H, SX, SZ, DX)); s = .17/np.sqrt((SX**2+SZ**2).mean()); H, SX, SZ, DX = H*s, SX*s, SZ*s, DX*s
print('slope rms', np.sqrt((SX**2+SZ**2).mean()), 'height rms', H.std(), 'max slope', abs(SX).max())
@njit(parallel=True)
def caustic(sx, sz, depth, L, M):
    F, N, _ = sx.shape; out = np.zeros((F, N, N))
    for f in prange(F):
        for a in range(N*M):
            for b in range(N*M):
                y = a/M; x = b/M; i = int(y); j = int(x); u = x-j; v = y-i; i1 = (i+1) % N; j1 = (j+1) % N
                gx = (sx[f, i, j]*(1-u)+sx[f, i, j1]*u)*(1-v)+(sx[f, i1, j]*(1-u)+sx[f, i1, j1]*u)*v
                gz = (sz[f, i, j]*(1-u)+sz[f, i, j1]*u)*(1-v)+(sz[f, i1, j]*(1-u)+sz[f, i1, j1]*u)*v
                px = (x-gx*.25*depth*N/L*1.6) % N; pz = (y-gz*.25*depth*N/L*1.6) % N
                i = int(pz); j = int(px); u = px-j; v = pz-i; i1 = (i+1) % N; j1 = (j+1) % N; i %= N; j %= N
                out[f, i, j] += (1-u)*(1-v); out[f, i, j1] += u*(1-v); out[f, i1, j] += (1-u)*v; out[f, i1, j1] += u*v
    return out/(M*M)
c = caustic(SX, SZ, 2.5, L, 5); print('caustic max', c.max(), c.std())
foam = np.clip((DX-DX.std()*1.2)/(DX.std()*2.2), 0, 1)
o = np.stack([SX/1.2*.5+.5, SZ/1.2*.5+.5, foam, np.clip(c/4, 0, 1)**.5], -1); o = (o.clip(0, 1)*255+.5).astype(np.uint8)
b = gzip.compress(o.tobytes(), 9); open(f'{A}/sea.bin.gz', 'wb').write(b); print('KB', len(b)//1000)
from PIL import Image; Image.fromarray(np.concatenate([np.tile(o[0, ..., i], (2, 2)) for i in (0, 2, 3)], 1)).save('/tmp/w/sea.jpg')

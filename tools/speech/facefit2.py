import sys,numpy as np; sys.path.insert(0,'sp'); from knobs import *
Z=np.load('sp/facelib.npz',allow_pickle=True); X,W=Z['X0'],Z['ws']; N=X.shape[1]
ey=[NAMES.index(n) for n in EYES if n not in('cheek','nose')]
pairs=[(i,j) for i in range(N) for j in range(i,N) if not((i in ey)!=(j in ey))]
def feat(x): return np.concatenate([x]+[x[:,[i]]*x[:,[j]] for i,j in pairs],1)
r=np.random.default_rng(0); te=r.random(len(X))<.12; te[:165]=False; f=feat(X); print(f.shape)
for lam in(1e-3,1e-2,1e-1,.5):
    A=f[~te]; C=np.linalg.solve(A.T@A+lam*np.eye(f.shape[1]),A.T@W[~te]); e=f[te]@C-W[te]; print(lam,'test R2 %.4f'%(1-(e**2).sum()/((W[te])**2).sum()),'rms mm %.3f'%(np.sqrt((e**2).sum(1).mean()/Z['V'].shape[1])*1e3),'typical %.3f'%(np.sqrt((W[te]**2).sum(1).mean()/Z['V'].shape[1])*1e3))
A=f; C=np.linalg.solve(A.T@A+.05*np.eye(f.shape[1]),A.T@W); np.savez('sp/faceform.npz',C=C,pairs=np.array(pairs))

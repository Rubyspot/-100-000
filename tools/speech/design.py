import json,numpy as np,sys; sys.path.insert(0,'sp'); from knobs import *
r=np.random.default_rng(4); N=len(NAMES); ix={n:i for i,n in enumerate(NAMES)}; X=[np.zeros(N)]
for i in range(N):
    for v in(.25,.5,.75,1.): x=np.zeros(N); x[i]=v; X.append(x)
lim=dict(jaw=.8,fwd=.5,jawL=.3,jawR=.3,mouthL=.4,mouthR=.4,tongueOut=.5,nose=.5,sad=.5)
while len(X)<3420:
    x=np.zeros(N)
    for grp,k in((MOUTH,r.integers(2,7)),(EYES,r.integers(0,4))):
        for n in r.choice(grp,k,False): x[ix[n]]=r.beta(1.3,1.5)*lim.get(n,1.)
    if r.random()<.6: x[ix['jaw']]=r.random()*.75
    if r.random()<.5: s=r.random()*.8; x[ix['pullL']]=s; x[ix['pullR']]=np.clip(s+r.normal()*.12,0,1)
    if r.random()<.3: s=r.random(); x[ix['browInL']]=x[ix['browInR']]=s; x[ix['browOutL']]=x[ix['browOutR']]=np.clip(s+r.normal()*.2,0,1)
    X.append(x)
X=np.array(X); cols=sorted({c for v in KNOBS.values() for c in v}); W=np.zeros((len(X),len(cols)))
for n,v in KNOBS.items():
    for c in v: W[:,cols.index(c)]=np.maximum(W[:,cols.index(c)],X[:,ix[n]])
np.save('sp/design.npy',X); json.dump(dict(fps=24.,names=['CTRL_expressions_'+c for c in cols],weights=W.round(4).tolist(),frames=len(X)),open('sp/design.json','w')); print(X.shape,W.shape)

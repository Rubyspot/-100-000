import sys,json; sys.path.insert(0,'sp'); A=sys.argv[1].split(','); sys.argv=['x',A[0]]
import numpy as np
from body import *; from words import words; from build_anchor import anchor
from acting import A as ACT
for id in A:
    d=json.load(open(f'sp/v/{id}.json')); W=words(d); pre=ACT[id].get('pre',.25)
    Q,pel,hd,lk,n=solve(id,anchor(W,d['dur'],pre),d['dur'],pre); G,P=fk({k:q2m(v) for k,v in Q.items()},pel,len(pel)); o=id
    for s in 'rl':
        v=np.diff(P['hand_'+s],axis=0)*30; sp=np.linalg.norm(v,axis=1); a=np.linalg.norm(np.diff(v,axis=0),axis=1)*30; o+=f'  {s}: speed {sp.max():.1f} m/s at {sp.argmax()/30:.1f}s, push {a.max():.0f} m/s2'
    print(o)

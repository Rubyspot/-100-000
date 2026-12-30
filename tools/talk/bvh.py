import numpy as np,re,sys
def rot(ax,a):
    c,s=np.cos(a),np.sin(a); o=np.zeros_like(a); i=np.ones_like(a)
    return np.stack({'X':[i,o,o,o,c,-s,o,s,c],'Y':[c,o,s,o,i,o,-s,o,c],'Z':[c,-s,o,s,c,o,o,o,i]}[ax],-1).reshape(a.shape+(3,3))
def load(p,step=4):
    t=open(p,encoding='ascii',errors='ignore').read(); h,m=t.split('MOTION',1); J=[];st=[];n=0
    for l in h.splitlines():
        w=l.split()
        if not w: continue
        if w[0] in('ROOT','JOINT'): J.append(dict(name=w[1],parent=st[-1] if st else -1)); cur=len(J)-1; end=False
        elif w[0]=='End': end=True
        elif w[0]=='{': st.append(-2 if end else cur)
        elif w[0]=='}': st.pop(); end=False
        elif w[0]=='OFFSET' and st[-1]!=-2: J[cur]['off']=np.array(w[1:],float)
        elif w[0]=='CHANNELS': J[cur]['ch']=w[2:]; J[cur]['at']=n; n+=int(w[1])
    L=m.split('\n')[3:]; L=[l for l in L if l.strip()][:-1][::step]
    D=np.array([np.fromstring(l,sep=' ') for l in L]); G=[];P=[]
    for j in J:
        R=np.tile(np.eye(3),(len(D),1,1)); T=np.tile(j['off'],(len(D),1))
        for k,c in enumerate(j['ch']):
            v=D[:,j['at']+k]
            if 'position' in c: T=T.copy(); T[:,'XYZ'.index(c[0])]=v if c[0]=='X' or 1 else v
            else: R=R@rot(c[0],np.radians(v))
        if j['parent']<0: G.append(R);P.append(T)
        else: q=j['parent']; G.append(G[q]@R); P.append(P[q]+np.einsum('nij,nj->ni',G[q],T))
    return [j['name'] for j in J],[j['parent'] for j in J],np.array([j['off'] for j in J]),np.stack(G,1),np.stack(P,1)
def words(p):
    t=open(p,encoding='utf-8',errors='ignore').read().split('name = "phones"')[0]
    return [(float(a),float(b),c) for a,b,c in re.findall(r'xmin = ([\d.]+)\s+xmax = ([\d.]+)\s+text = "([^"]*)"',t)]

"""Words + sound timing -> her speech for the site: house/assets/face_anim.json (face) and speech.bin (body). build.py [ids]"""
import sys,json,struct,base64,re,numpy as np
sys.path.insert(0,'sp'); from lines import L; from words import words,textwords; from acting import A as ACT; import lips,body; from knobs import NAMES
FPS=30; only=sys.argv[1].split(',') if len(sys.argv)>1 and sys.argv[1]!='all' else None
Z=np.load('sp/facelib.npz',allow_pickle=True); FF=np.load('sp/faceform.npz'); C,pairs=FF['C'],FF['pairs']; V=Z['V']
feat=lambda x:np.concatenate([x]+[x[:,[i]]*x[:,[j]] for i,j in pairs],1)
key=lambda s:re.sub(r"[^a-z0-9$%']+",' ',s.lower().replace('’',"'")).strip()
faces=[];heads=[];clips=[];bodyb=b'';info={}
def put(a):
    global bodyb; r=len(bodyb); bodyb+=a.tobytes(); return r
def anchor(W,dur,pre):
    def when(a):
        if isinstance(a,tuple): return when(a[0])+a[1]
        if isinstance(a,(int,np.integer)): return W[a][3]
        if a.startswith('t'): return float(a[1:])
        return dur+float(a)
    return when
for id,text,_ in L:
    if only and id not in only: continue
    d=json.load(open(f'sp/v/{id}.json')); W=words(d); dur=d['dur']; S=ACT[id]; pre=S.get('pre',.25); when=anchor(W,dur,pre)
    Q,pel,hd,lk,nfo=body.solve(id,when,dur,pre); T=len(pel); t=np.arange(T)/FPS-pre
    ev=sorted([(when(k[1]),k[2]) for k in S['do'] if k[0]=='E'],key=lambda e:e[0])
    st=[(w[3],.16 if 'ˈ' in w[0] else 0) for w in W][::2]
    X=lips.face(d['ph'],dur,t,ev,seed=sum(map(ord,id)),stress=st); faces.append(feat(X)@C)
    h=np.c_[hd,lk]; heads.append(h)
    q=np.stack([Q[b] for b in body.BONES],0); clips.append(dict(id=id,key=key(text),base=S['base'][0],n=T,pre=pre,dur=round(dur,3),at=sum(len(f) for f in faces[:-1]),words=textwords(d),q=put(np.round(q*32767).astype('<i2')),p=None)); 
    bodyb+=b'\0'*(-len(bodyb)%4); clips[-1]['p']=put(pel.astype('<f4')); print(id,T,nfo,'hd',np.degrees(hd).min(0).round(),np.degrees(hd).max(0).round(),flush=True)
# faces for listening: a soft smile that lives, blinks, small brow moves; loops
for id,n,ev in (('idle1',360,[(0,dict(smile=.42,brow=.1)),(2.2,dict(smile=.5,brow=.25)),(4.5,dict(smile=.36,brow=.08)),(7,dict(smile=.6,brow=.35,squint=.15)),(9.4,dict(smile=.42,brow=.1))]),
                ('calm1',300,[(0,dict(smile=.42,brow=.1)),(1.6,dict(smile=.34,relax=.55)),(3.2,dict(smile=.36,relax=1)),(7.0,dict(smile=.45,relax=1)),(8.4,dict(smile=.42,brow=.1))])):
    t=np.arange(n)/FPS; X=lips.face([],0,t,ev,seed=len(faces)+3); m=15; w=np.linspace(0,1,m)[:,None]; X[-m:]=X[-m:]*(1-w)+X[:1]*w
    faces.append(feat(X)@C); hz=np.zeros((n,4)); a=2*np.pi*t/(n/FPS); hz[:,0]=.02*np.sin(a*2)+.012*np.sin(a*3+1)-.012*np.sin(1); hz[:,1]=.03*np.sin(a); hz[:,2]=.045*np.sin(a+.6)-.045*np.sin(.6); heads.append(hz)
    clips.append(dict(id=id,n=n,at=sum(len(f) for f in faces[:-1])))
ws=np.concatenate(faces); H=np.concatenate(heads); print('frames',ws.shape)
# the shapes these faces need: as few as carry them
K=24; ev,U=np.linalg.eigh(ws.T@ws); U=U[:,::-1][:,:K]; w=ws@U; Vk=(U.T@V); E=ws-w@U.T; act=Z['act']; print('K',K,'left out: rms mm %.3f worst frame %.3f'%(np.sqrt((E**2).sum(1).mean()/V.shape[1])*1e3,np.sqrt((E**2).sum(1).max()/V.shape[1])*1e3))
sc=np.abs(w).max(0); w/=sc; dp=(Vk*sc[:,None]).reshape(K,-1,3); P0=Z['P0'].copy(); T_=Z['T']; base=Z['base'].reshape(-1,3); 
k_,inv=np.unique(np.round(P0*1e5).astype(np.int64),axis=0,return_inverse=True); inv=inv.ravel()
def vn(p):
    a,b,c=p[T_[:,0]],p[T_[:,1]],p[T_[:,2]]; f=np.cross(b-a,c-a); N=np.zeros((len(k_),3))
    for j in range(3):
        for x in range(3): N[:,x]+=np.bincount(inv[T_[:,j]],f[:,x],len(k_))
    N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-12); return N[inv]
print('neutral face of the rig against the model: mm',np.abs(base).max()*1e3)
n0=vn(P0); dn=np.empty_like(dp)
for k in range(K): p=P0.copy(); p[act]+=dp[k]*.5; dn[k]=((vn(p)-n0)/.5)[act]
keep=np.abs(dp).max((0,2))>3e-5; act,dp,dn=act[keep],dp[:,keep],dn[:,keep]; ps=float(np.abs(dp).max()); ns=min(2.,float(np.percentile(np.abs(dn),99.99)))
hdr=dict(k=K,frames=len(w),fps=float(FPS),posScale=ps,nrmScale=ns,parts={}); blobs=[]; pos=0
def pb(a):
    global pos; d=a.tobytes(); d+=b'\0'*(-len(d)%4); blobs.append(d); r=pos; pos+=len(d); return r
hdr['weights']=pb(np.round(np.clip(w,-1,1)*32767).astype('<i2')); hdr['head']=pb(np.round(np.clip(H,-1,1)*32767).astype('<i2')); hdr['tracks']=4
for m,a,c in Z['parts']:
    s=(act>=a)&(act<a+c); hdr['parts'][m]=dict(verts=int(c),n=int(s.sum()),index=pb((act[s]-a).astype('<u4')),pos=pb(np.round(dp[:,s]/ps*32767).astype('<i2')),nrm=pb(np.round(np.clip(dn[:,s]/ns,-1,1)*127).astype('i1')))
hj=json.dumps(hdr).encode(); hj+=b' '*(-(len(hj)+4)%4); raw=struct.pack('<I',len(hj))+hj+b''.join(blobs)
import os; O='sp/out'; os.makedirs(O,exist_ok=True)
json.dump(dict(data=base64.b64encode(raw).decode()),open(O+'/face_anim.json','w'))
h=json.dumps(dict(fps=FPS,bones=body.BONES,clips=clips),separators=(',',':'),ensure_ascii=True).encode(); h+=b' '*(-(len(h)+4)%4); open(O+'/speech.bin','wb').write(struct.pack('<I',len(h))+h+bodyb)
print('face MB %.2f speech MB %.2f'%(len(raw)*4/3e6,(len(h)+len(bodyb))/1e6))

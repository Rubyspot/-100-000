"""Yoga from the Unreal project (Scripts/webxr_export_yoga.py writes the .glb files) for the site's Jane: yoga.py <jane.glb> <folder with the .glb> <out.bin>.
Her collar bones keep her shoulders wide, planted feet stay flat and still on the floor."""
import sys,json,struct,numpy as np
DIR,OUTF=sys.argv[2:4]; sys.argv=[sys.argv[0],sys.argv[1],OUTF]
exec(open(__file__.replace('yoga.py','retarget.py')).read().split("z=np.load(")[0])   # her bind pose and the helpers
KEEP=.35   # share of the collar bones' own movement that stays
def load(fn):
    f=open(f'{DIR}/{fn}.glb','rb'); f.read(12); n,_=struct.unpack('<II',f.read(8)); j=json.loads(f.read(n)); f.read(8); base=f.tell(); N=j['nodes']
    def acc(i):
        a=j['accessors'][i]; b=j['bufferViews'][a['bufferView']]; k={'SCALAR':1,'VEC3':3,'VEC4':4}[a['type']]; f.seek(base+b.get('byteOffset',0)+a.get('byteOffset',0)); return np.fromfile(f,'<f4',a['count']*k).reshape(-1,k).astype(float)
    A=j['animations'][0]; tr={}
    for c in A['channels']: tr[N[c['target']['node']]['name'],c['target']['path']]=(acc(A['samplers'][c['sampler']]['input'])[:,0],acc(A['samplers'][c['sampler']]['output']))
    T=max(len(v[0]) for v in tr.values()); pr={c:i for i,x in enumerate(N) for c in x.get('children',[])}; R={};P={}; full=lambda v:v if len(v)==T else np.tile(v[:1],(T,1))
    def go(i,r0,p0):
        nm=N[i].get('name'); l=q2m(full(tr[nm,'rotation'][1])) if (nm,'rotation') in tr else np.tile(q2m(np.array(N[i].get('rotation',[0,0,0,1.]))),(T,1,1)); p=full(tr[nm,'translation'][1]) if (nm,'translation') in tr else np.tile(np.array(N[i].get('translation',[0,0,0.])),(T,1))
        R[nm]=r0@l; P[nm]=p0+np.einsum('nij,nj->ni',r0,p)
        for c in N[i].get('children',[]): go(c,R[nm],P[nm])
    for r in range(len(N)):
        if r not in pr: go(r,np.tile(np.eye(3),(T,1,1)),np.zeros((T,3)))
    return R,P
def smooth(v,n): k=np.hanning(n+2)[1:-1]; k/=k.sum(); w=np.pad(v,((n//2,n//2),)+((0,0),)*(v.ndim-1),mode='edge'); return np.stack([np.convolve(w[:,i],k,'valid') for i in range(v.shape[1])],1) if v.ndim==2 else np.convolve(w,k,'valid')
cache={}
def get(fn,a,b):
    if fn not in cache: cache[fn]=load(fn)
    R,P=cache[fn]; s=slice(int(a*30),int(b*30)+1); return {k:v[s].copy() for k,v in R.items()},{k:v[s].copy() for k,v in P.items()}
# name, clip, from, to; how wide the stance and how far the hips move aside and down, as shares of the recording (its deep lunges looked like rubber in her wide trousers)
CL=[('warrior2','ASWarrior2',.3,18.6,.6,.25,.3),('mountain','AS_ExtendetMountain',25.0,42.9,.9,.25,1.),('stretch','AS_ExtendetMountain',2.6,22.6,.62,.25,1.),('namaste','AS_Warrior',.3,.4,1.,1.,1.)]
aT=(hp('foot_l')[1]+hp('foot_r')[1])/2; feetT=(hp('foot_l')+hp('foot_r'))/2; clips={}
def ry(a): c,s=np.cos(a),np.sin(a); return np.array([[c,0,s],[0,1,0],[-s,0,c]])
for cn,fn,t0,t1,WIDE,ASIDE,DOWN in CL:
    R,P=get(fn,t0,t1); T=len(P['pelvis'])
    if cn=='namaste': T=247; R={k:np.tile(v[:1],(T,1,1)) for k,v in R.items()}; P={k:np.tile(v[:1],(T,1)) for k,v in P.items()}   # standing still; the bow and the hands are made below
    # facing: the way her hips look while she stands at the beginning is straight ahead
    s=slice(0,8); v=(P['thigh_l']-P['thigh_r'])[s].mean(0); Y=ry(np.arctan2(v[2],v[0])); R={k:Y@v_ for k,v_ in R.items()}; P={k:v_@Y.T for k,v_ in P.items()}
    # legs: planted feet flat, still and on the floor
    foot={}; Rf={}
    for sd in 'lr':
        p=P['foot_'+sd]; sp=np.linalg.norm(np.gradient(smooth(p,7),1/30,axis=0),axis=1); still=smooth((sp<.10).astype(float),9)>.6
        # runs of stillness, each with one place and one heading
        fwd_=R['ball_'+sd] if 'ball_'+sd in R else R['foot_'+sd]; rel=R['foot_'+sd]@H['foot_'+sd][:3,:3].T; yaw=np.unwrap(np.arctan2(rel[:,0,2],rel[:,2,2])); tgt=p.copy(); flat=np.zeros(T); hd=yaw.copy(); i=0; runs=[]
        while i<T:
            if still[i]:
                e=i
                while e<T and still[e]: e+=1
                if e-i>8: runs.append((i,e))
                i=e
            else: i+=1
        joined=[]
        for r_ in runs: # a wobble of a few centimetres is not a step
            if joined and np.hypot(*(np.median(p[r_[0]:r_[1]],0)-np.median(p[joined[-1][0]:joined[-1][1]],0))[[0,2]])<.06: joined[-1]=(joined[-1][0],r_[1])
            else: joined.append(r_)
        runs=joined
        for a_,b_ in runs: flat[a_:b_]=1; m=np.median(p[a_:b_],0); tgt[a_:b_]=m; tgt[a_:b_,1]=aT; hd[a_:b_]=np.median(yaw[a_:b_])
        # between them the foot travels in its own arc from one place to the next
        for (a0,b0),(a1,b1) in zip(runs,runs[1:]):
            n=a1-b0; f=(np.arange(n)+1)/(n+1); f=f*f*(3-2*f); lift=np.clip(p[b0:a1,1]-min(p[b0-1,1],p[a1,1]),0.0,.2); w=np.sin(np.pi*(np.arange(n)+1)/(n+1)); q0,q1=tgt[b0-1],tgt[a1]; far=np.hypot(*(q1-q0)[[0,2]]); tgt[b0:a1]=q0+(q1-q0)*f[:,None]; tgt[b0:a1,1]=aT+np.maximum(lift*w,min(.07,far*.25)*w); hd[b0:a1]=hd[b0-1]+(hd[a1]-hd[b0-1])*f
        if runs:
            tgt[:runs[0][0]]=tgt[runs[0][0]]; hd[:runs[0][0]]=hd[runs[0][0]]; tgt[runs[-1][1]:]=tgt[runs[-1][1]-1]; hd[runs[-1][1]:]=hd[runs[-1][1]-1]
        foot[sd]=smooth(tgt,5); hd=smooth(hd,5); Rf[sd]=np.stack([ry(x) for x in hd]); base=np.median(p[still][:,1]) if still.any() else p[:,1].min(); print(cn,sd,'steps',len(runs)-1,'base %.3f'%base,'heading',np.degrees(hd[[0,T//2,-1]]).round(),end=' | ')
        foot[sd+'b']=base
    drop=aT-(foot['lb']+foot['rb'])/2; mid=(foot['l'][:8]+foot['r'][:8]).mean(0)/2; off=np.array([feetT[0]-mid[0],0,feetT[2]-mid[2]])
    pel=P['pelvis']+off; pel[:,1]+=drop; A={}
    c0=(foot['l']+foot['r'])/2+off; cm=c0.copy(); cm[:]=np.array([feetT[0],0,feetT[2]]); stand=pel[:8,1].mean() # the stance about her own spot
    for sd in 'lr':
        d=foot[sd]+off-c0; d[:,[0,2]]*=WIDE; y=foot[sd][:,1].copy(); foot[sd]=cm+d+(c0-cm)*[.5,0,.5]-off; foot[sd][:,1]=y
    side=pel-c0; pel[:,[0,2]]=(cm+(c0-cm)*.5+side*[ASIDE,0,ASIDE])[:,[0,2]]; pel[:,1]=stand+(pel[:,1]-stand)*DOWN
    for k in B:
        if k in R: A[k]=R[k]
    for sd in 'lr':
        k='clavicle_'+sd; bl=H['spine_05'][:3,:3].T@H[k][:3,:3]; A[k]=A['spine_05']@slerp(np.tile(bl,(T,1,1)),np.swapaxes(A['spine_05'],1,2)@A[k],KEEP)
    if cn=='namaste':
        t_=np.arange(T)/30; bow=np.radians(15)*smooth(np.clip((t_-2.4)/1.4,0,1)*np.clip((6.6-t_)/1.4,0,1),15); rx=lambda a_:np.stack([np.array([[1,0,0],[0,np.cos(x),-np.sin(x)],[0,np.sin(x),np.cos(x)]]) for x in a_])
        for k,w in(('spine_02',.1),('spine_03',.22),('spine_04',.38),('spine_05',.52),('neck_01',.7),('neck_02',.85),('head',1.)): A[k]=rx(bow*w)@A[k]
        for sd in 'lr': A['clavicle_'+sd]=np.einsum('nij,njk->nik',rx(bow*.52),A['clavicle_'+sd])
        # where the shoulders are now
        pos={'pelvis':pel}
        for k in ['spine_01','spine_02','spine_03','spine_04','spine_05','clavicle_l','clavicle_r','upperarm_l','upperarm_r']: q=Pn[k]; pos[k]=pos[q]+np.einsum('nij,j->ni',A[q]@H[q][:3,:3].T,hp(k)-hp(q))
        CH=A['spine_05']@H['spine_05'][:3,:3].T
        for sd,x_ in(('l',1),('r',-1)):
            X=lambda b:f'{b}_{sd}'; d_=np.array([0,.93,.37]); n_=np.array([-x_,0,0.]); s_=np.cross(n_,d_)*x_   # palms together, fingers up, thumbs to the chest
            wr=pos['spine_05']+np.einsum('nij,j->ni',CH,np.array([x_*.024,1.165,.205])-hp('spine_05')); sh=pos[X('upperarm')]; l1=np.linalg.norm(hp(X('lowerarm'))-hp(X('upperarm'))); l2=np.linalg.norm(hp(X('hand'))-hp(X('lowerarm')))
            v=wr-sh; D=np.linalg.norm(v,axis=1,keepdims=True); dn=v/D; kn=np.einsum('nij,j->ni',CH,np.array([x_,-.55,-.1])); kn=u(kn-(kn*dn).sum(1,keepdims=True)*dn); ca=(l1*l1+D*D-l2*l2)/(2*l1*D); el=sh+dn*l1*ca+kn*l1*np.sqrt(1-ca*ca)
            b0=hp(X('hand'))-hp(X('upperarm')); k0=hp(X('lowerarm'))-hp(X('upperarm')); k0=k0-b0*(k0@b0)/(b0@b0); fk_=lambda dv:np.stack([fr(a_,b_) for a_,b_ in zip(dv,kn)])
            A[X('upperarm')]=fk_(el-sh)@fr(hp(X('lowerarm'))-hp(X('upperarm')),k0).T@H[X('upperarm')][:3,:3]; A[X('lowerarm')]=fk_(wr-el)@fr(hp(X('hand'))-hp(X('lowerarm')),k0).T@H[X('lowerarm')][:3,:3]
            HR=CH@(fr(d_,s_)@fr(hp(X('middle_01'))-hp(X('hand')),hp(X('index_01'))-hp(X('pinky_01'))).T); A[X('hand')]=HR@H[X('hand')][:3,:3]
            for fg in('index','middle','ring','pinky'):
                b1=hp(X(fg+'_02'))-hp(X(fg+'_01')); 
                for i_ in(1,2,3):
                    b=X(f'{fg}_0{i_}'); nx=X(f'{fg}_0{i_+1}'); dt=hp(nx)-hp(b) if nx in H else hp(b)-hp(X(fg+'_02')); W0=fr(d_,s_)@fr(hp(X('middle_01'))-hp(X('hand')),hp(X('index_01'))-hp(X('pinky_01'))).T; tilt=u(d_+np.array([0,0,{'index':-.05,'middle':0,'ring':.05,'pinky':.1}[fg]]))
                    A[b]=CH@(turn(W0@dt,tilt)@W0@H[b][:3,:3])
            for i_ in(1,2,3): b=X(f'thumb_0{i_}'); A[b]=HR@H[b][:3,:3]
        print('elbow',el[0].round(2),'reach %.2f of %.2f'%(D[0,0],l1+l2),end=' ')
    legT=np.linalg.norm(hp('thigh_l')-hp('calf_l'))+np.linalg.norm(hp('calf_l')-hp('foot_l')); hj={}
    hip=lambda sd:pel+np.einsum('nij,j->ni',A['pelvis']@H['pelvis'][:3,:3].T,hp('thigh_'+sd)-hp('pelvis'))
    if cn!='namaste':   # the legs straight, as tall as the stance lets her
        rise=[]
        for sd in 'lr': v=hip(sd)-(foot[sd]+off); rise.append(np.sqrt(np.maximum((legT*(.990 if cn!='warrior2' else .992))**2-v[:,0]**2-v[:,2]**2,0))-v[:,1])
        pel[:,1]+=smooth(np.maximum(0,np.minimum(*rise)),15)
    for _ in range(4):
        for sd in 'lr': v=hip(sd)-(foot[sd]+off); over=np.maximum(0,np.linalg.norm(v,axis=1)-legT*.997); pel[:,1]-=over
    pel[:,1]=np.minimum(pel[:,1],smooth(pel[:,1],7)); bendmax=[]
    for sd in 'lr':
        l1=np.linalg.norm(hp('calf_'+sd)-hp('thigh_'+sd)); l2=np.linalg.norm(hp('foot_'+sd)-hp('calf_'+sd)); h_=hip(sd); v=foot[sd]+off-h_; D=np.minimum(np.linalg.norm(v,axis=1,keepdims=True),(l1+l2)*.9995); dn=u(v)
        kn=u((P['calf_'+sd]-(P['thigh_'+sd]+P['foot_'+sd])/2)*6+Rf[sd][:,:,2]*.35); kn=u(kn-(kn*dn).sum(1,keepdims=True)*dn); ca=np.clip((l1*l1+D*D-l2*l2)/(2*l1*D),-1,1); knee=h_+dn*l1*ca+kn*l1*np.sqrt(1-ca*ca); ft=h_+dn*D
        bend=lambda dv:np.stack([fr(x,y) for x,y in zip(dv,kn)]); r0=lambda a_,b:fr(hp(b)-hp(a_),np.array([0,0,1.]))
        A['thigh_'+sd]=bend(knee-h_)@r0('thigh_'+sd,'calf_'+sd).T@H['thigh_'+sd][:3,:3]; A['calf_'+sd]=bend(ft-knee)@r0('calf_'+sd,'foot_'+sd).T@H['calf_'+sd][:3,:3]
        for b in('foot_','ball_'): A[b+sd]=Rf[sd]@H[b+sd][:3,:3]
        bendmax.append(np.linalg.norm(ft-(foot[sd]+off),axis=1).max())
    CORE=['pelvis']+[f'spine_0{i}' for i in range(1,6)]+['neck_01','neck_02','head']+[b+'_'+s_ for s_ in 'lr' for b in ['clavicle','upperarm','lowerarm','hand','thigh','calf','foot','ball']+[f'{x}_0{i}' for x in('thumb','index','middle','ring','pinky') for i in(1,2,3)]]
    A={k:v for k,v in A.items() if k in CORE}; W_={}; loc={}
    for k_ in order:
        q=Pn[k_]; bl=(H[q][:3,:3].T@H[k_][:3,:3]) if q in H else H[k_][:3,:3]; W_[k_]=A[k_] if k_ in A else (W_[q]@bl if q in W_ else np.tile(bl,(T,1,1)))
        if k_ in A: loc[k_]=np.swapaxes(W_[q],1,2)@W_[k_]
    X=lambda an:(lambda c,s_,o,i1:np.stack([i1,o,o,o,c,-s_,o,s_,c],-1).reshape(T,3,3))(np.cos(an),np.sin(an),np.zeros(T),np.ones(T))
    def tw(M): dq=m2q(M); dq=np.where(dq[:,3:]<0,-dq,dq); a_=2*np.arctan2(dq[:,0],dq[:,3]); return (a_+np.pi)%(2*np.pi)-np.pi
    for sd in 'lr':
        an=tw(loc['hand_'+sd]@(H['lowerarm_'+sd][:3,:3].T@H['hand_'+sd][:3,:3]).T)
        for b,w in(('lowerarm_twist_01_',.7),('lowerarm_twist_02_',.35)): loc[b+sd]=X(an*w)@(H['lowerarm_'+sd][:3,:3].T@H[b+sd][:3,:3])
        au=tw((H['clavicle_'+sd][:3,:3].T@H['upperarm_'+sd][:3,:3]).T@loc['upperarm_'+sd])
        for b,w in(('upperarm_twist_01_',-.8),('upperarm_twist_02_',-.2)): loc[b+sd]=(H['upperarm_'+sd][:3,:3].T@H[b+sd][:3,:3])@X(au*w)
        print('arm twist',np.degrees([au.min(),au.max()]).round(),'wrist',np.degrees([an.min(),an.max()]).round(),end=' ')
    root=B['root'][:3,:3]; loc['pelvis']=root.T@A['pelvis']; rp=(root.T@(pel-B['root'][:3,3]).T).T; qs={k_:m2q(v) for k_,v in loc.items()}
    for v in qs.values():
        sg=np.cumprod(np.r_[1,np.where((v[1:]*v[:-1]).sum(1)<0,-1,1)]); v*=sg[:,None]; v[:]=u(smooth(v,5))
    clips[cn]=(qs,rp); print('\n   %.1f s, pelvis y %.2f..%.2f, foot misses its place by %.3f m, feet apart %.2f..%.2f'%((T-1)/30,rp[:,1].min(),rp[:,1].max(),max(bendmax),*(lambda d:(d.min(),d.max()))(np.linalg.norm(foot['l']-foot['r'],axis=1))))
FPS=10; bones=sorted(clips['warrior2'][0]); head=dict(fps=FPS,bones=bones,clips=[]); body=b''
for cn,(qs,rp) in clips.items():
    ix=np.arange(0,len(rp),30//FPS); Q=np.stack([qs[b][ix] for b in bones],0); p_=rp[ix].astype('<f4'); head['clips'].append(dict(name=cn,n=Q.shape[1],q=len(body))); body+=(np.round(Q*32767).astype('<i2')).tobytes(); head['clips'][-1]['p']=len(body); body+=p_.tobytes()
h=json.dumps(head,separators=(',',':')).encode(); h+=b' '*(-(len(h)+4)%4); open(OUTF,'wb').write(struct.pack('<I',len(h))+h+body); print('bones',len(bones),'file kB',(len(h)+len(body))//1024)

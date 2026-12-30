"""Puts BEAT conversation capture (Apache-2.0) on Jane's skeleton: retarget.py <jane.glb> <out.bin>. Rotations follow the speaker, feet are pinned by leg IK."""
import json,struct,sys,numpy as np
GLB,OUT=sys.argv[1:3]
CL=[('talk1','9_miranda',84,8),('talk2','9_miranda',92,8),('talk3','9_miranda',40,8),('talk4','9_miranda',138,8),('talk5','7_sophie',36,8),('talk6','9_miranda',120,8),('chat1','9_miranda',72,8),('chat2','7_sophie',108,8)]
f=open(GLB,'rb'); f.read(12); n,_=struct.unpack('<II',f.read(8)); j=json.loads(f.read(n)); f.read(8); base=f.tell(); nodes=j['nodes']
par={c:i for i,x in enumerate(nodes) for c in x.get('children',[])}; s=j['skins'][0]; a=j['accessors'][s['inverseBindMatrices']]; f.seek(base+j['bufferViews'][a['bufferView']].get('byteOffset',0)); IB=np.fromfile(f,'<f4',a['count']*16).reshape(-1,4,4).transpose(0,2,1)
B={nodes[k]['name']:np.linalg.inv(m.astype(float)) for k,m in zip(s['joints'],IB)}; names=[nodes[k]['name'] for k in s['joints']]; Pn={nodes[k]['name']:(nodes[par[k]].get('name') if k in par else None) for k in s['joints']}
for k in B: B[k][:3,:3]/=np.linalg.norm(B[k][:3,:3],axis=0)
order=[]; 
def add(k):
    if k in order: return
    if Pn[k] in B: add(Pn[k])
    order.append(k)
for k in names: add(k)
u=lambda v:v/np.linalg.norm(v,axis=-1,keepdims=True); bp=lambda k:B[k][:3,3]
def m2q(M):
    M=np.asarray(M); K=np.zeros(M.shape[:-2]+(4,4)); a=lambda i,k:M[...,i,k]
    K[...,0,0]=a(0,0)-a(1,1)-a(2,2);K[...,1,1]=a(1,1)-a(0,0)-a(2,2);K[...,2,2]=a(2,2)-a(0,0)-a(1,1);K[...,3,3]=a(0,0)+a(1,1)+a(2,2)
    for (i,k),v in {(0,1):a(0,1)+a(1,0),(0,2):a(0,2)+a(2,0),(1,2):a(1,2)+a(2,1),(0,3):a(2,1)-a(1,2),(1,3):a(0,2)-a(2,0),(2,3):a(1,0)-a(0,1)}.items(): K[...,i,k]=K[...,k,i]=v
    return np.linalg.eigh(K)[1][...,-1]
def q2m(q):
    x,y,z,w=np.moveaxis(u(q),-1,0); return np.stack([1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)],-1).reshape(q.shape[:-1]+(3,3))
def slerp(A,Bm,t):
    a,b=m2q(A),m2q(Bm); b=np.where((a*b).sum(-1,keepdims=True)<0,-b,b); return q2m(a*(1-t)+b*t)
def fr(d,w): # frame from a direction and a second, roughly sideways one
    x=u(d); z=u(np.cross(x,w)); return np.stack([x,np.cross(z,x),z],-1)
def turn(a,b): a,b=u(a),u(b); return fr(b,np.array([.31,.52,.79]))@fr(a,np.array([.31,.52,.79])).T if 0 else (lambda v,c:np.eye(3)+K(v)+K(v)@K(v)/(1+c))(np.cross(a,b),np.sum(a*b))
K=lambda v:np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]])
fwd=u((bp('ball_l')-bp('foot_l')+bp('ball_r')-bp('foot_r'))*[1,0,1]); F=np.stack([np.cross([0,1,0],fwd),[0,1,0],fwd],0) # model -> speaker axes (faces +Z)
print('Jane faces',fwd.round(2),'left hand x',(F@bp('hand_l')).round(2))
H={k:np.block([[F@B[k][:3,:3],(F@B[k][:3,3])[:,None]],[np.zeros((1,3)),1]]) for k in B}; hp=lambda k:H[k][:3,3]
z=np.load('dl/7_sophie_1_1_1.npz')
S1=[('Middle',['middle_01','middle_02','middle_03'],[1,2,3]),('Ring',['ring_01','ring_02','ring_03'],[1,2,3]),('Pinky',['pinky_01','pinky_02','pinky_03'],[1,2,3]),('Index',['index_01','index_02','index_03'],[1,2,3])]
clips={}
def ex(v): return np.einsum
for cn,who,t0,dur in CL:
    d=np.load(f'dl/{who}_1_1_1.npz'); N=list(d['N']); O=d['O']; Pa=d['Pa']; a=t0*30; G=d['G'][a:a+dur*30+1].astype(float); P=d['P'][a:a+dur*30+1].astype(float); g=lambda n:G[:,N.index(n)]; p=lambda n:P[:,N.index(n)]; T=len(G)
    rest=np.zeros_like(O)
    for i in range(1,len(N)): rest[i]=rest[Pa[i]]+O[i]
    r=lambda n:rest[N.index(n)]
    # she faces the guest: the take's average heading is taken out, and its middle put on her spot
    h=g('Hips')[:,:,2]+g('Spine3')[:,:,2]; yw=np.arctan2(h[:,0].mean(),h[:,2].mean()); c,q=np.cos(-yw),np.sin(-yw); Y=np.array([[c,0,q],[0,1,0],[-q,0,c]]); G=Y@G; P=P@Y.T
    A={} # wanted rotation of each of her bones, speaker axes
    def dl(k,R): A[k]=R@H[k][:3,:3]
    def al(k,kid,R,sd): A[k]=R@(turn(hp(kid)-hp(k),sd)@H[k][:3,:3])
    dl('pelvis',g('Hips')); dl('spine_01',slerp(g('Hips'),g('Spine'),.5)); dl('spine_02',g('Spine')); dl('spine_03',g('Spine1')); dl('spine_04',g('Spine2')); dl('spine_05',g('Spine3')); dl('neck_01',g('Neck')); dl('neck_02',g('Neck1')); dl('head',g('Head'))
    for sd,L in(('l','Left'),('r','Right')):
        X=lambda b:f'{b}_{sd}'
        # her own collar bones keep their width: only a third of the speaker's shoulder lift and swing is taken over (all of it squeezed her shoulders together)
        dl(X('clavicle'),slerp(g('Spine3'),g(L+'Shoulder'),.3))
        al(X('upperarm'),X('lowerarm'),g(L+'Arm'),r(L+'ForeArm')-r(L+'Arm')); al(X('lowerarm'),X('hand'),g(L+'ForeArm'),r(L+'Hand')-r(L+'ForeArm'))
        ac=lambda q1,q2:q1-q2
        hs=fr(r(L+'HandMiddle1')-r(L+'Hand'),r(L+'HandIndex1')-r(L+'HandPinky1')); ht=fr(hp(X('middle_01'))-hp(X('hand')),hp(X('index_01'))-hp(X('pinky_01'))); W=hs@ht.T
        A[X('hand')]=g(L+'Hand')@W@H[X('hand')][:3,:3]
        for sn,tb,ix in S1:
            for b,i in zip(tb,ix):
                R0=W@H[X(b)][:3,:3]; nx=X(b[:-1]+str(int(b[-1])+1)); dt=W@(hp(nx)-hp(X(b)) if nx in H else hp(X(b))-hp(X(b[:-1]+'2'))); ds=r(f'{L}Hand{sn}{i+1}')-r(f'{L}Hand{sn}{i}')
                A[X(b)]=g(f'{L}Hand{sn}{i}')@turn(dt,ds)@R0
        for i in(1,2,3):
            b=f'thumb_0{i}'; nx=X(f'thumb_0{i+1}'); dt=W@(hp(nx)-hp(X(b)) if nx in H else hp(X(b))-hp(X('thumb_02'))); ds=r(f'{L}HandThumb{i+1}')-r(f'{L}HandThumb{i}'); A[X(b)]=g(f'{L}HandThumb{i}')@turn(dt,ds)@W@H[X(b)][:3,:3]
        fy=np.arctan2(g(L+'Foot')[:,0,2],g(L+'Foot')[:,2,2]); fy=fy-0; Rf=np.zeros((T,3,3)); Rf[:,0,0]=Rf[:,2,2]=np.cos(fy); Rf[:,0,2]=np.sin(fy); Rf[:,2,0]=-np.sin(fy); Rf[:,1,1]=1 # soles flat on the floor, only their heading
        dl(X('foot'),Rf); dl(X('ball'),Rf)
    # legs: the speaker's ankles scaled to her size, floor to floor
    legS=sum(np.linalg.norm(r(b)-r(a_)) for a_,b in(('LeftUpLeg','LeftLeg'),('LeftLeg','LeftFoot'))); legT=np.linalg.norm(hp('thigh_l')-hp('calf_l'))+np.linalg.norm(hp('calf_l')-hp('foot_l')); k=legT/legS
    fl=np.percentile(np.minimum(p('LeftFoot')[:,1],p('RightFoot')[:,1]),20); mid=(p('LeftFoot')+p('RightFoot')).mean(0)/2; org=np.array([mid[0],fl,mid[2]]); aT=(hp('foot_l')[1]+hp('foot_r')[1])/2; feetT=(hp('foot_l')+hp('foot_r'))/2
    to=lambda v:(v-org)*k+[feetT[0],aT,feetT[2]]
    hipS=(p('LeftUpLeg')+p('RightUpLeg'))/2; hipT=np.einsum('nij,j->ni',A['pelvis']@H['pelvis'][:3,:3].T,(hp('thigh_l')+hp('thigh_r'))/2-hp('pelvis')); pel=to(hipS)-hipT
    # never overstretch: lower the hips a little where a leg would not reach
    for _ in range(3):
        for sd,L in(('l','Left'),('r','Right')):
            hj=pel+np.einsum('nij,j->ni',A['pelvis']@H['pelvis'][:3,:3].T,hp('thigh_'+sd)-hp('pelvis')); v=hj-to(p(L+'Foot')); over=np.maximum(0,np.linalg.norm(v,axis=1)-legT*.996); pel[:,1]-=over
    kr=np.ones(9)/9; pel[:,1]=np.minimum(pel[:,1],np.convolve(np.pad(pel[:,1],4,mode='edge'),kr,'valid')) 
    loc={}; W_={}; pos={}
    for sd,L in(('l','Left'),('r','Right')):
        l1=np.linalg.norm(hp('calf_'+sd)-hp('thigh_'+sd)); l2=np.linalg.norm(hp('foot_'+sd)-hp('calf_'+sd)); hj=pel+np.einsum('nij,j->ni',A['pelvis']@H['pelvis'][:3,:3].T,hp('thigh_'+sd)-hp('pelvis')); tg=to(p(L+'Foot')); v=tg-hj; D=np.minimum(np.linalg.norm(v,axis=1,keepdims=True),(l1+l2)*.9995); dn=u(v)
        kn=u(p(L+'Leg')-(p(L+'UpLeg')+p(L+'Foot'))/2+g(L+'Foot')[:,:,2]*3); kn=u(kn-(kn*dn).sum(1,keepdims=True)*dn); ca=np.clip((l1*l1+D*D-l2*l2)/(2*l1*D),-1,1); knee=hj+dn*l1*ca+kn*l1*np.sqrt(1-ca*ca); ft=hj+dn*D
        bend=lambda dv:np.stack([fr(x,y) for x,y in zip(dv,kn)]); r0=lambda a_,b:fr(hp(b)-hp(a_),np.array([0,0,1.]))
        A['thigh_'+sd]=bend(knee-hj)@r0('thigh_'+sd,'calf_'+sd).T@H['thigh_'+sd][:3,:3]; A['calf_'+sd]=bend(ft-knee)@r0('calf_'+sd,'foot_'+sd).T@H['calf_'+sd][:3,:3]
    for k_ in order:
        q=Pn[k_]; bl=(H[q][:3,:3].T@H[k_][:3,:3]) if q in H else H[k_][:3,:3]
        W_[k_]=A[k_] if k_ in A else (W_[q]@bl if q in W_ else np.tile(bl,(T,1,1)))
        if k_ in A: loc[k_]=np.swapaxes(W_[q],1,2)@W_[k_]
    # the forearm twists with the hand, as MetaHuman's twist bones do
    for sd in 'lr':
        lh=loc['hand_'+sd]; bl=H['lowerarm_'+sd][:3,:3].T@H['hand_'+sd][:3,:3]; dq=m2q(lh@bl.T); dq=np.where(dq[:,3:]<0,-dq,dq); ang=2*np.arctan2(dq[:,0],dq[:,3])
        for b,w in(('lowerarm_twist_01_',.7),('lowerarm_twist_02_',.35)):
            if b+sd in H: c,s_=np.cos(ang*w),np.sin(ang*w); o=np.zeros(T); i1=np.ones(T); loc[b+sd]=np.stack([i1,o,o,o,c,-s_,o,s_,c],-1).reshape(T,3,3)@(H['lowerarm_'+sd][:3,:3].T@H[b+sd][:3,:3])
        # the skin at the shoulder stays with the chest while the arm turns, in the shares MetaHuman's own rig uses
        lh=loc['upperarm_'+sd]; bl=H['clavicle_'+sd][:3,:3].T@H['upperarm_'+sd][:3,:3]; dq=m2q(bl.T@lh); dq=np.where(dq[:,3:]<0,-dq,dq); an=2*np.arctan2(dq[:,0],dq[:,3]); an=(an+np.pi)%(2*np.pi)-np.pi
        for b,w in(('upperarm_twist_01_',-.8),('upperarm_twist_02_',-.2)):
            c,s_=np.cos(an*w),np.sin(an*w); o=np.zeros(T); i1=np.ones(T); loc[b+sd]=(H['upperarm_'+sd][:3,:3].T@H[b+sd][:3,:3])@np.stack([i1,o,o,o,c,-s_,o,s_,c],-1).reshape(T,3,3)
        print(cn,sd,'arm twist',np.degrees([an.min(),an.max()]).round(),'wrist twist deg',np.degrees([ang.min(),ang.max()]).round(),end=' ')
    # back to the model's own axes: only the pelvis (its parent is the root) changes
    root=B['root'][:3,:3]; loc['pelvis']=root.T@F.T@A['pelvis']; rp=(root.T@((pel@F)-B['root'][:3,3]).T).T
    qs={k_:m2q(v) for k_,v in loc.items()}
    for v in qs.values():
        sg=np.cumprod(np.r_[1,np.where((v[1:]*v[:-1]).sum(1)<0,-1,1)]); v*=sg[:,None]
        w=np.array([1,2,3,2,1.])/9; x=np.pad(v,((2,2),(0,0)),mode='edge'); v[:]=u(sum(w[i]*x[i:i+T] for i in range(5)))
    clips[cn]=(qs,rp); foot=[to(p(L+'Foot')) for L in('Left','Right')]; print('\n  pelvis y %.2f..%.2f bind %.2f, feet travel cm'%(rp[:,1].min(),rp[:,1].max(),bp('pelvis')[1]),[int(100*np.ptp(x[:,[0,2]],0).max()) for x in foot],'scale %.4f'%k)
# file: json header, then int16 quaternions (15 a second) and float positions
bones=sorted(clips['talk1'][0]); step=2; head=dict(fps=15,bones=bones,clips=[]); body=b''
for cn,(qs,rp) in clips.items():
    Q=np.stack([qs[b][::step] for b in bones],0); p_=rp[::step].astype('<f4'); head['clips'].append(dict(name=cn,n=Q.shape[1],q=len(body))); body+=(np.round(Q*32767).astype('<i2')).tobytes(); head['clips'][-1]['p']=len(body); body+=p_.tobytes()
h=json.dumps(head,separators=(',',':')).encode(); h+=b' '*(-(len(h)+4)%4); open(OUT,'wb').write(struct.pack('<I',len(h))+h+body); print('bones',len(bones),'file kB',(len(h)+len(body))//1024)

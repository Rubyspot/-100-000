"""Her body for every phrase: hips, legs and spine from the conversation capture, arms and hands solved to the poses in acting.py. Used by build.py"""
import sys,json,struct,numpy as np
sys.path.insert(0,'sp'); from acting import A as ACT,POSES
_av=sys.argv; sys.argv=['x','site/house/assets/jane_72.glb','-']
exec(open('site/tools/talk/retarget.py',encoding='utf-8').read().split("z=np.load(")[0])     # her bind pose H (speaker axes: x her left, y up, z forward) and helpers
sys.argv=_av
FPS=30
def loadbin(fn):
    b=open(fn,'rb').read(); n=struct.unpack_from('<I',b)[0]; h=json.loads(b[4:4+n]); o=4+n; C={}
    for c in h['clips']:
        q=np.frombuffer(b,'<i2',len(h['bones'])*c['n']*4,o+c['q']).reshape(len(h['bones']),c['n'],4)/32767.; p=np.frombuffer(b,'<f4',c['n']*3,o+c['p']).reshape(-1,3)
        C[c['name']]=({k:q[i] for i,k in enumerate(h['bones'])},p.astype(float))
    return C,h['fps'],h['bones']
TALK,TF,BONES=loadbin('site/house/assets/talk.bin')
Fr=F@B['root'][:3,:3]
def fk(loc,pel,T):
    """local rotations (model) -> rotations and places in speaker axes"""
    W={};P={}
    for k in order:
        q=Pn[k]
        if k=='root' : W[k]=np.tile(F@B[k][:3,:3],(T,1,1)); P[k]=np.tile(F@B[k][:3,3],(T,1)); continue
        if q not in W: continue
        bl=H[q][:3,:3].T@H[k][:3,:3]; W[k]=W[q]@(loc[k] if k in loc else bl)
        off=H[q][:3,:3].T@(hp(k)-hp(q)); P[k]=P[q]+np.einsum('nij,j->ni',W[q],off) if k!='pelvis' else (F@B['root'][:3,3])+np.einsum('ij,nj->ni',F@B['root'][:3,:3],pel)
    return W,P
def sample(cl,t):
    """capture `cl` at the times t (there and back again at its ends)"""
    q,p=TALK[cl]; n=len(p); f=np.abs((t*TF+(n-1))%(2*(n-1))-(n-1)); i=np.minimum(f.astype(int),n-2); u_=(f-i)[:,None]
    def l(v): a,b=v[i],v[i+1]; b=np.where((a*b).sum(1,keepdims=True)<0,-b,b); return u(a*(1-u_)+b*u_)
    return {k:q2m(l(v)) for k,v in q.items()},p[i]*(1-u_)+p[i+1]*u_
mj=lambda x:(lambda x:x*x*x*(10-15*x+6*x*x))(np.clip(x,0,1))
def spring(x,f,z):
    """second-order follow-through: a little late, a little over"""
    w=2*np.pi*f; y=x[0].copy(); v=np.zeros_like(y); o=np.empty_like(x); n=4; dt=1/FPS/n
    for i in range(len(x)):
        a=x[max(i-1,0)]
        for s in range(n): tg=a+(x[i]-a)*(s+1)/n; v=v+(w*w*(tg-y)-2*z*w*v)*dt; y=y+v*dt
        o[i]=y
    return o
rx=lambda a:np.stack([np.stack([np.ones_like(a),0*a,0*a],-1),np.stack([0*a,np.cos(a),-np.sin(a)],-1),np.stack([0*a,np.sin(a),np.cos(a)],-1)],-2)
ry=lambda a:np.stack([np.stack([np.cos(a),0*a,np.sin(a)],-1),np.stack([0*a,np.ones_like(a),0*a],-1),np.stack([-np.sin(a),0*a,np.cos(a)],-1)],-2)
rz=lambda a:np.stack([np.stack([np.cos(a),-np.sin(a),0*a],-1),np.stack([np.sin(a),np.cos(a),0*a],-1),np.stack([0*a,0*a,np.ones_like(a)],-1)],-2)
def axisang(ax,a): x,y,z=ax; K_=np.array([[0,-z,y],[z,0,-x],[-y,x,0]]); return np.eye(3)+np.sin(a)[...,None,None]*K_+(1-np.cos(a))[...,None,None]*(K_@K_)
# hand shapes: bend of the knuckle, middle and end joints for index, middle, ring, little finger; spread; thumb in and thumb bend (degrees)
SH={'relax':([22,24,14],[27,30,17],[32,34,20],[36,34,22],0,12,14),'open':([4,8,5],[7,10,6],[10,12,8],[12,14,9],5,-4,4),'flat':([9,8,5],[9,9,5],[10,10,6],[12,11,6],0,6,6),
    'fist':([72,88,50],[78,92,52],[80,92,52],[80,90,52],0,34,42),'point':([2,4,3],[74,90,50],[78,92,52],[78,90,52],0,30,40),'pinch':([42,40,22],[36,34,20],[40,38,24],[42,38,24],0,28,20),
    'shaka':([74,90,50],[80,94,52],[78,92,50],[2,3,2],0,-26,-8)}
LIVE={'relax':.9,'open':.72,'flat':.55,'pinch':.45,'point':.12,'fist':.15,'shaka':.0}
FG=['index','middle','ring','pinky']; AX={}
for sd,x_ in(('l',1),('r',-1)):
    X=lambda b:f'{b}_{sd}'; d_=u(hp(X('middle_01'))-hp(X('hand'))); a_=u(hp(X('index_01'))-hp(X('pinky_01'))); a_=u(a_-d_*(a_@d_)); pn=np.cross(d_,a_); pn*=np.sign(pn@np.array([-x_*.6,-.8,0]))
    AX[sd]=(d_,a_,pn)
    for fg in FG:
        c=u(hp(X(fg+'_02'))-hp(X(fg+'_01'))); print(sd,fg,'natural bend %.0f'%np.degrees(np.arcsin(np.clip(c@pn,-1,1))),end=' ')
print()
def shape(name,sd):
    """finger rotations relative to the hand's own bind, for one hand shape -> {bone: 3x3 local extra in speaker bind axes}"""
    d_,a_,pn=AX[sd]; s=SH[name]; o=[]
    for i in range(4): o+=list(s[i])
    return np.array(o+[s[4],s[5],s[6],LIVE[name]],float)
def fingers(v,sd,T):
    """v: T x 15 -> global rotations of the finger bones for a hand in its bind pose"""
    d_,a_,pn=AX[sd]; ax=np.cross(d_,pn); out={}; X=lambda b:f'{b}_{sd}'
    for i,fg in enumerate(FG):
        f0=u(hp(X(fg+'_02'))-hp(X(fg+'_01'))); nat=np.arcsin(np.clip(f0@pn,-1,1)); lat=f0@a_
        spr=np.radians(v[:,12]*[1,.25,-.5,-1.3][i]); acc=0
        for j in range(3):
            acc=acc+np.radians(v[:,i*3+j]); e=acc-(nat if j==0 else 0)
            b0=u(hp(X(f'{fg}_0{min(j+2,3)}'))-hp(X(f'{fg}_0{min(j+1,2)}'))) ; n_=np.arcsin(np.clip(b0@pn,-1,1))
            out[X(f'{fg}_0{j+1}')]=axisang(ax,acc-n_*.85)@axisang(pn,spr*np.sign(np.cross(pn,d_)@a_))@H[X(f'{fg}_0{j+1}')][:3,:3]
    t0=u(hp(X('thumb_02'))-hp(X('thumb_01'))); tx=u(np.cross(t0,pn*.55-a_*.85)); acc=0
    for j in range(3): acc=acc+np.radians(v[:,13] if j==0 else v[:,14]); out[X(f'thumb_0{j+1}')]=axisang(tx,acc)@H[X(f'thumb_0{j+1}')][:3,:3]
    return out
OSC={ # kind: (t, strength) -> move of the hand (out, up, forward), roll of the hand about the forearm-ish axes (deg: side to side, bend, twist), finger bend
 'wave':lambda p,k:((.050*np.sin(p),.012*np.cos(2*p),0*p),(22*np.sin(p-.55),0*p,8*np.sin(p-.9)),0),
 'shaka':lambda p,k:((.012*np.sin(p),0*p,0*p),(5*np.sin(p),0*p,24*np.sin(p-.3)),0),
 'shake':lambda p,k:((.010*np.sin(p),.022*np.sin(2*p),0*p),(6*np.sin(p-.5),0*p,10*np.sin(p-.6)),0),
 'money':lambda p,k:((.018*np.sin(p),.022*np.sin(2*p),0*p),(5*np.sin(p),0*p,8*np.sin(p-.5)),0),
 'tiny':lambda p,k:((0*p,.010*np.sin(p),0*p),(2*np.sin(p),4*np.sin(p-.4),0*p),0),
 'flutter':lambda p,k:((.022*np.sin(p*.42),0*p,0*p),(5*np.sin(p*.42-.4),6*np.sin(p*.5),10*np.sin(p*.42)),1),
 'rev':lambda p,k:((0*p,.006*np.sin(p*3),0*p),(0*p,13*np.sin(p),0*p),0),
 'circle':lambda p,k:((.055*np.sin(p),0*p,.050*np.cos(p)),(6*np.sin(p),7*np.cos(p),0*p),0),
 'write':lambda p,k:((-.030*np.sin(p*.5),.008*np.sin(2*p),.016*np.sin(p)),(4*np.sin(p),5*np.sin(2*p),0*p),0),
 'pump':lambda p,k:((0*p,-.050*np.maximum(0,np.sin(p)),.012*np.sin(p)),(0*p,6*np.sin(p-.5),0*p),0),
}
def solve(id,when,dur,pre,post=.75):
    """when(anchor) -> seconds of speech. Returns local rotations {bone: T x 4}, pelvis places, extra (head, look) tracks"""
    S=ACT[id]; T=int(round((pre+dur+post)*FPS))+1; t=np.arange(T)/FPS-pre; calm=S.get('calm',0)
    cl,t0=S['base']; loc,pel=sample(cl,(t+pre)*(1-.35*calm)+t0)
    # body lean, twist, tilt on top of the capture, spread over the spine
    def track(kind,n,lead=0,f=1.9,z=.85,width=.5):
        ks=sorted([(when(k[1]),np.array(k[2],float)) for k in S['do'] if k[0]==kind],key=lambda k:k[0]); v=np.zeros((T,n)); cur=np.zeros(n)
        for a,b in ks: v+= (b-cur)*mj((t-(a-width-lead))/width)[:,None]; cur=b
        return spring(v,f,z)
    bd=np.radians(track('B',3)); hd=np.radians(track('N',3,f=2.6,z=.62,width=.34)); 
    W0,_=fk(loc,pel,T)
    SP=[('spine_01',.10),('spine_02',.28),('spine_03',.5),('spine_04',.75),('spine_05',1.)]; pv=Pn
    sm=lambda M,n:M
    glob={k:W0[k].copy() for k in W0}
    # the capture's own hands swing her chest; keep a share of it so the new arms sit on a living but quiet chest
    ref={k:H[k][:3,:3] for k in H}
    keep=.62-.3*calm
    for k,w in SP: glob[k]=rx(bd[:,0]*w)@ry(bd[:,1]*w)@rz(-bd[:,2]*w)@slerp(np.tile(ref[k],(T,1,1)),W0[k],keep)
    for k,w in(('neck_01',.55),('neck_02',.4),('head',.35)): glob[k]=rx(bd[:,0]*w*.5)@ry(bd[:,1]*w)@rz(-bd[:,2]*w*.5)@slerp(np.tile(ref[k],(T,1,1)),W0[k],keep*.55)
    CH=glob['spine_05']@ref['spine_05'].T
    # arms
    arm={}
    for sd,x_ in(('l',1),('r',-1)):
        mir=np.array([x_,1,1.]); ks=[]
        for k in S['do']:
            if k[0]!='K' or k[3]!=sd: continue
            p=k[2]; p=dict(POSES[p]) if isinstance(p,str) else {**POSES[p['base']],**{a:b for a,b in p.items() if a!='base'}}; p.update(k[6]); ks.append((when(k[1]),k[4],p,k[5]))
        ks.sort(key=lambda k:k[0]); st=dict(POSES['home']); 
        if not ks or ks[0][0]-ks[0][1]>-pre+.02 : ks=[(-pre-.5,.1,st,None)]+ks
        else: ks=[(ks[0][0]-ks[0][1]-.02,.1,st,None)]+ks
        def full(p):
            d=u(np.array(p['d'],float)); n=np.array(p['n'],float); n=u(n-d*(n@d)); return np.array(p['p'],float)*mir,fr(d*mir,n*mir),shape(p['h'],sd)
        P0,R0,S0=full(ks[0][2]); pos=np.tile(P0,(T,1)); rot=np.tile(R0,(T,1,1)); sh=np.tile(S0,(T,1)); lastt=ks[0][0]; pc,rc,sc=P0,R0,S0; ex=np.zeros((T,3)); rl=np.zeros((T,3)); fb=np.zeros(T)
        for i,(a,d,p,osc) in enumerate(ks):
            if i:
                P1,R1,S1=full(p); d=min(d,max(.2,a-ks[i-1][0]-.03)) ; x=(t-(a-d-.05))/d; s=mj(x); on=x>0
                dist=np.linalg.norm(P1-pc); mid=np.sin(np.pi*np.clip(s,0,1))*.13*dist    # hands travel in arcs: out and forward
                arc=u(np.array([.55*x_,.25,1.])); pos[on]=(pc+(P1-pc)*s[:,None]+arc*mid[:,None])[on]
                rot[on]=slerp(np.tile(rc,(T,1,1)),np.tile(R1,(T,1,1)),mj((t-(a-d-.01))/d)[:,None])[on]; sh[on]=(sc+(S1-sc)*mj((t-(a-d-.03))/d)[:,None])[on]; pc,rc,sc=P1,R1,S1
            if osc:
                e=ks[i+1][0]-min(ks[i+1][1],max(.2,ks[i+1][0]-a-.03)) if i+1<len(ks) else dur+.35
                env=mj((t-(a-.12))/.25)*(1-mj((t-(e-.12))/.28)); env=env*(1-.7*np.clip((t-a)/max(.3,min(1.6,e-a)),0,1)); ph=2*np.pi*osc[1]*(t-a); m,r,fl=OSC[osc[0]](ph,osc[2]); k_=env*osc[2]
                ex+=np.stack(m,1)*k_[:,None]*mir; rl+=np.stack(r,1)*k_[:,None]
                if fl: 
                    for j in range(4): sh[:,j*3]+=k_*13*np.sin(ph+j*.9); sh[:,j*3+1]+=k_*9*np.sin(ph+j*.9-.5)
        # alive while held: slow drift, never frozen, different for each hand
        dr=np.stack([.0055*np.sin(2*np.pi*.41*t+x_)+.003*np.sin(2*np.pi*.93*t+2*x_),.006*np.sin(2*np.pi*.33*t+1.7*x_)+.003*np.sin(2*np.pi*.81*t),.0055*np.sin(2*np.pi*.37*t+.6+x_)],1)
        pos=spring(pos,3.4,.74)+ex+dr
        q=m2q(rot); 
        for i in range(1,T):
            if (q[i]*q[i-1]).sum()<0: q[i:]*=-1
        R=q2m(u(spring(q,2.9,.72)))
        # fingers follow the hand one after another, the little finger last, and never hold still
        sh=np.concatenate([spring(sh[:,i*3:i*3+3],[3.3,2.9,2.5,2.2][i],.62) for i in range(4)]+[spring(sh[:,12:],2.8,.8)],1)
        for i in range(4):
            br=3.2*np.sin(2*np.pi*(.23+.05*i)*t+i*1.3+2*x_)+2.0*np.sin(2*np.pi*(.61+.07*i)*t+i*.8+x_); sh[:,i*3]+=br; sh[:,i*3+1]+=br*1.25
        sh[:,13]+=2.5*np.sin(2*np.pi*.29*t+x_); sh[:,14]+=3*np.sin(2*np.pi*.37*t+2*x_)
        n_,d_=R[...,2],R[...,0]
        X=lambda b:f'{b}_{sd}'
        # collar bone: rises a little when the hand goes above the shoulder, follows a hand reaching forward; never narrows
        rel=pos; lift=np.radians(np.clip((rel[:,1]+.12)*42,0,11)); fwd_=np.radians(np.clip((rel[:,2]-.25)*30,0,4)); c0=CH@ref[X('clavicle')]; capt=np.swapaxes(W0['spine_05'],1,2)@W0[X('clavicle')]; c1=glob['spine_05']@slerp(np.tile(ref['spine_05'].T@ref[X('clavicle')],(T,1,1)),capt,.35)
        glob[X('clavicle')]=CH@rz(x_*lift)@ry(-x_*fwd_)@np.swapaxes(CH,1,2)@c1
        arm[sd]=(pos,R,sh,rl,x_)
    # places of the chest and shoulders
    P={}; P['pelvis']=(F@B['root'][:3,3])+pel@(F@B['root'][:3,:3]).T
    for k in ['spine_01','spine_02','spine_03','spine_04','spine_05','clavicle_l','clavicle_r','upperarm_l','upperarm_r','neck_01','neck_02','head']:
        q=Pn[k]; P[k]=P[q]+np.einsum('nij,j->ni',glob[q]@ref[q].T,hp(k)-hp(q))
    for sd in 'lr':
        pos,R,sh,rl,x_=arm[sd]; X=lambda b:f'{b}_{sd}'
        s0=P['spine_05']+np.einsum('nij,j->ni',CH,hp(X('upperarm'))-hp('spine_05')); wr=s0+np.einsum('nij,nj->ni',CH,pos); s1=P[X('upperarm')]
        l1=np.linalg.norm(hp(X('lowerarm'))-hp(X('upperarm'))); l2=np.linalg.norm(hp(X('hand'))-hp(X('lowerarm'))); v=wr-s1; D=np.linalg.norm(v,axis=1,keepdims=True); dn=v/D; m=(l1+l2)*.985; soft=m*.93; D=np.where(D>soft,soft+(m-soft)*(1-np.exp(-(D-soft)/(m-soft))),D); wr=s1+dn*D
        hi=np.clip((pos[:,1]+.32)/.45,0,1); pole=np.stack([x_*(.42+.5*hi),-1+.25*hi,-.42+.12*hi],1); kn=np.einsum('nij,nj->ni',CH,pole); kn=u(kn-(kn*dn).sum(1,keepdims=True)*dn)
        ca=np.clip((l1*l1+D*D-l2*l2)/(2*l1*D),-1,1); el=s1+dn*l1*ca+kn*l1*np.sqrt(1-ca*ca)
        b0=hp(X('hand'))-hp(X('upperarm')); k0=hp(X('lowerarm'))-hp(X('upperarm')); k0=k0-b0*(k0@b0)/(b0@b0); fv=lambda dv:np.stack([fr(a,b) for a,b in zip(dv,kn)])
        glob[X('upperarm')]=fv(el-s1)@fr(hp(X('lowerarm'))-hp(X('upperarm')),k0).T@ref[X('upperarm')]; glob[X('lowerarm')]=fv(wr-el)@fr(hp(X('hand'))-hp(X('lowerarm')),k0).T@ref[X('lowerarm')]
        # the hand: wanted finger direction and palm, then side to side / bend / twist of the small movements
        d_,a_,pn=AX[sd]; Rb=fr(d_,pn); r=np.radians(rl); hw=CH@R; HR=hw@np.stack([axisang((0,0,1.),np.array([a]))[0]@axisang((0,1.,0),np.array([b]))[0]@axisang((1.,0,0),np.array([c]))[0] for a,b,c in np.stack([0*r[:,0],0*r[:,1],r[:,2]*x_],1)])@Rb.T
        side=axisang_seq(CH[:,:,2],-x_*r[:,0]); bend=axisang_seq(CH[:,:,0],r[:,1]); HR=side@bend@HR
        # wrists stop where wrists stop: at most 62 degrees away from the forearm's own line
        fore=glob[X('lowerarm')]@ref[X('lowerarm')].T; relq=m2q(np.swapaxes(fore,1,2)@HR); relq=np.where(relq[:,3:]<0,-relq,relq); hd_=np.einsum('nij,j->ni',HR,d_); fd=u(wr-el); ang=np.arccos(np.clip((hd_*fd).sum(1),-1,1)); ex_=np.maximum(0,ang-np.radians(62)); ax_=np.cross(hd_,fd); HR=axisang_seq(u(ax_+1e-9),ex_)@HR
        glob[X('hand')]=HR@ref[X('hand')]
        FI=fingers(sh,sd,T); hb=np.swapaxes(W0[X('hand')]@ref[X('hand')].T,1,2); lv=np.clip(sh[:,15],0,1)[:,None]
        for b,g in FI.items(): glob[b]=HR@slerp(np.broadcast_to(g,(T,3,3)),hb@W0[b],lv)
        for fg in FG:
            m_=Pn[X(fg+'_01')]
            if m_!=X('hand'): glob[m_]=HR@ref[m_]
        arm[sd]+=(np.degrees(ang).max(),)
    L_={}
    for k in order:
        if k in BONES and k in glob and 'twist' not in k: L_[k]=np.swapaxes(glob[Pn[k]],1,2)@glob[k] if Pn[k] in glob and k!='pelvis' else loc[k]
    for k in ('thigh_l','thigh_r','calf_l','calf_r','foot_l','foot_r','ball_l','ball_r','pelvis'): L_[k]=loc[k]
    L_['spine_01']=np.swapaxes(W0['pelvis'],1,2)@glob['spine_01']; tw={}
    for sd in 'lr':
        lh=L_['hand_'+sd]; bl=ref['lowerarm_'+sd].T@ref['hand_'+sd]; dq=m2q(lh@bl.T); dq=np.where(dq[:,3:]<0,-dq,dq); an=2*np.arctan2(dq[:,0],dq[:,3]); an=np.unwrap(an); tw[sd]=np.degrees([an.min(),an.max()]).round()
        X_=lambda c,s:np.stack([np.ones(T),0*c,0*c,0*c,c,-s,0*c,s,c],-1).reshape(T,3,3)
        for b,w in(('lowerarm_twist_01_',.7),('lowerarm_twist_02_',.35)): L_[b+sd]=X_(np.cos(an*w),np.sin(an*w))@(ref['lowerarm_'+sd].T@ref[b+sd])
        lh=L_['upperarm_'+sd]; bl=ref['clavicle_'+sd].T@ref['upperarm_'+sd]; dq=m2q(bl.T@lh); dq=np.where(dq[:,3:]<0,-dq,dq); an=2*np.arctan2(dq[:,0],dq[:,3]); an=(an+np.pi)%(2*np.pi)-np.pi
        for b,w in(('upperarm_twist_01_',-.8),('upperarm_twist_02_',-.2)): L_[b+sd]=(ref['upperarm_'+sd].T@ref[b+sd])@X_(np.cos(an*w),np.sin(an*w))
    Q={}
    for k in BONES:
        q=m2q(L_[k]); sg=np.cumprod(np.r_[1,np.where((q[1:]*q[:-1]).sum(1)<0,-1,1)]); Q[k]=q*sg[:,None]
    g=sorted([(when(k[1]),k[2]) for k in S['do'] if k[0]=='G'],key=lambda k:k[0]); lk=np.zeros(T); c=0.
    for a,b in g: lk+=(b-c)*mj((t-a)/.16); c=b
    return Q,pel,hd,lk,dict(twist=tw,wrist=[round(float(arm[s][5])) for s in 'lr'])
def axisang_seq(ax,a):
    K_=np.zeros(ax.shape[:-1]+(3,3)); x,y,z=np.moveaxis(ax,-1,0); K_[...,0,1]=-z;K_[...,0,2]=y;K_[...,1,0]=z;K_[...,1,2]=-x;K_[...,2,0]=-y;K_[...,2,1]=x
    return np.eye(3)+np.sin(a)[...,None,None]*K_+(1-np.cos(a))[...,None,None]*(K_@K_)

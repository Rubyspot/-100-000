"""Sounds -> face controls. Every sound has a mouth shape; shapes run into each other the way real speech does:
lips start early for round sounds, always close fully for m b p, touch the teeth for f v; the jaw is slower than the lips."""
import sys,numpy as np
sys.path.insert(0,'sp'); from knobs import NAMES
HZ=120
# jaw: how open; the rest are lip and tongue controls
V={ # vowels
 'i':dict(jaw=.13,stretch=.30,pull=.16,up=.16,down=.26),'ɪ':dict(jaw=.19,stretch=.18,pull=.08,up=.12,down=.24),'e':dict(jaw=.25,stretch=.24,pull=.12,up=.16,down=.30),'ɛ':dict(jaw=.33,stretch=.18,pull=.06,up=.15,down=.30),
 'æ':dict(jaw=.44,stretch=.26,pull=.08,up=.20,down=.34),'a':dict(jaw=.46,stretch=.10,up=.14,down=.30),'ɑ':dict(jaw=.48,up=.10,down=.26),'ɔ':dict(jaw=.40,funnel=.38,purse=.12,down=.16),
 'o':dict(jaw=.27,funnel=.46,purse=.42),'ʊ':dict(jaw=.17,funnel=.34,purse=.42),'u':dict(jaw=.12,funnel=.34,purse=.78),'ʌ':dict(jaw=.32,up=.09,down=.22),'ə':dict(jaw=.20,up=.06,down=.16),'ɐ':dict(jaw=.23,up=.07,down=.18),
 'ɜ':dict(jaw=.22,funnel=.36,purse=.24,down=.12),'ɚ':dict(jaw=.18,funnel=.34,purse=.22,down=.10),'ᵻ':dict(jaw=.18,stretch=.14,down=.18)}
C={ # consonants. lock: the shape must be reached
 'm':dict(jaw=.05,close=1,press=.12,lock=1),'b':dict(jaw=.05,close=1,press=.26,lock=1),'p':dict(jaw=.05,close=1,press=.30,lock=1),
 'f':dict(jaw=.08,bite=.78,up=.22,lock=1),'v':dict(jaw=.09,bite=.70,up=.20,lock=1),
 'w':dict(jaw=.09,funnel=.30,purse=.86,lock=.8),'ɹ':dict(jaw=.13,funnel=.40,purse=.34),
 'ʃ':dict(jaw=.07,funnel=.62,purse=.20,up=.10,down=.20,lock=.7),'ʒ':dict(jaw=.07,funnel=.60,purse=.20,up=.10,down=.20,lock=.7),
 's':dict(jaw=.05,stretch=.20,up=.13,down=.30,lock=.7),'z':dict(jaw=.05,stretch=.18,up=.12,down=.28,lock=.7),
 'θ':dict(jaw=.12,tongueOut=.30,down=.22,up=.08),'ð':dict(jaw=.12,tongueOut=.26,down=.20,up=.07),
 't':dict(jaw=.10,tipUp=.7,down=.16,weak=1),'d':dict(jaw=.10,tipUp=.7,down=.16,weak=1),'n':dict(jaw=.11,tipUp=.7,down=.14,weak=1),'l':dict(jaw=.17,tipUp=.8,down=.14,weak=1),'ɾ':dict(jaw=.13,tipUp=.6,down=.12,weak=1),
 'k':dict(jaw=.15,tongueUp=.4,weak=1),'ɡ':dict(jaw=.15,tongueUp=.4,weak=1),'ŋ':dict(jaw=.14,tongueUp=.4,weak=1),'h':dict(jaw=.22,weak=1),'j':dict(jaw=.12,stretch=.22,down=.18,weak=1),'ʔ':dict(jaw=.10,weak=1)}
KEYS=['jaw','close','press','bite','funnel','purse','stretch','pull','up','down','tongueOut','tipUp','tongueUp']
def mouth(ph,dur,t):
    """ph: [sound, start, end]. t: seconds of speech -> {knob: track}"""
    seq=[]; stress=0
    for p,a,b in ph:
        if p=='ˈ': stress=1; st=a; continue
        if p=='ˌ': stress=.5; st=a; continue
        if p=='ː':
            if seq: seq[-1][2]=b
            continue
        if p in V or p in C: seq.append([p,a,b,stress if p in V else 0]); stress=0 if p in V else stress
        elif p in ' ,.!?…' : seq.append(['_',a,b,0])
    n=len(t); num={k:np.zeros(n) for k in KEYS}; den={k:np.full(n,.05) for k in KEYS}; lockc=np.zeros(n)
    cos=lambda x:.5-.5*np.cos(np.pi*np.clip(x,0,1))
    for i,(p,a,b,s) in enumerate(seq):
        if p=='_':
            if b-a<.09: continue
            sh={}; w0=1.; an,re=.10,.14     # a pause: lips come back near each other
        else:
            sh=V.get(p) or C[p]; w0=1.
        lk=sh.get('lock',0) if sh else 0; weak=sh.get('weak',0) if sh else 0; vow=p in V
        for k in KEYS:
            v=sh.get(k,0) if sh else 0
            # how early and how long each part of the mouth prepares
            if k=='jaw': an,re,w=.095,.115,(1.0 if vow else .55 if not lk else 1.3)
            elif k in('funnel','purse'): an,re,w=.15,.12,(1.0 if (v>0 or lk) else .22 if weak else .7)
            elif k in('close','press','bite'): an,re,w=.075,.075,1.
            elif k in('tongueOut','tipUp','tongueUp'): an,re,w=.07,.07,1.
            else: an,re,w=.09,.10,(.18 if weak else 1.0 if not lk else 1.2)
            if vow:
                am=(1.0+.22*s) if s else .82
                if k in('jaw','up','down','stretch'): v=v*am
                w*=1+.5*s
            if b-a<.05 and vow and not s: v*=.8
            e=cos((t-(a-an))/an)*(1-cos((t-(b-.02))/re)); w=w*w0*e
            num[k]+=w*v; den[k]+=w
        if lk==1:
            m_=(a+b)/2; hw=max(.022,(b-a)/2-.012); e=cos((t-(m_-hw-.062))/.062)*(1-cos((t-(m_+hw))/.070)); lockc=np.maximum(lockc,e*(1 if sh.get('close') else .75))
            tgt='close' if sh.get('close') else 'bite'
            num[tgt]=np.maximum(num[tgt],e*sh[tgt]*den[tgt])
    o={k:num[k]/den[k] for k in KEYS}
    # while the lips are shut nothing else may hold them open
    for k in('up','down','stretch'): o[k]=o[k]*(1-.92*lockc)
    for k in('funnel',): o[k]=o[k]*(1-.7*lockc)
    o['jaw']=o['jaw']*(1-.72*lockc)
    return o
def face(ph,dur,t,ev,seed=1,stress=()):
    """all face controls, frames x knobs. ev: [(seconds, {smile, brow, wide, relax, squint, down, sadbrow})]"""
    tt=np.arange(int((t[-1]-t[0])*HZ)+2)/HZ+t[0]; m=mouth(ph,dur,tt) if ph else {k:0*tt for k in KEYS}; r=np.random.default_rng(seed); X=np.zeros((len(tt),len(NAMES))); ix={n:i for i,n in enumerate(NAMES)}
    mj=lambda x:(lambda x:x*x*x*(10-15*x+6*x*x))(np.clip(x,0,1))
    E={}
    for k in('smile','brow','wide','relax','squint','down','sadbrow'):
        v=np.zeros(len(tt)); c=0.; w=dict(smile=.42,brow=.26,wide=.2,relax=.5).get(k,.35)
        c=ev[0][1].get(k,0) if ev else 0; v+=c
        for a,e in ev[1:]:
            if k in e or k in('wide','squint','relax','down','sadbrow'): nv=e.get(k,0); v+=(nv-c)*mj((tt-(a-w*.75))/w); c=nv
        E[k]=v
    talk=np.clip(np.convolve(m['jaw'],np.hanning(41)/np.hanning(41).sum(),'same')*3,0,1)
    n1=lambda f,p:np.sin(2*np.pi*f*tt+p)*.6+np.sin(2*np.pi*f*1.73*tt+2.1*p)*.4
    smile=np.clip(E['smile']+.035*n1(.23,seed),0,1); lip=smile*(1-.42*talk)          # a smile gives way to the words, the cheeks and eyes keep it
    round_=np.clip(m['purse']+.6*m['funnel'],0,1); lip=lip*(1-.72*round_)*(1-.25*m['bite'])
    put=lambda n,v: X.__setitem__((slice(None),ix[n]),X[:,ix[n]]+v)
    put('jaw',m['jaw']*1.0+.012); put('close',m['close']); put('press',m['press']); put('bite',m['bite']); put('funnel',m['funnel']); put('purse',m['purse']); put('stretch',m['stretch']*(1-.4*smile)); put('up',m['up']*1.35+.22*lip*(1-m['close'])*(.35+.65*talk)); put('down',m['down']*.55); put('tongueOut',m['tongueOut']); put('tipUp',m['tipUp']); put('tongueUp',m['tongueUp'])
    asym=.025*n1(.17,seed+1); put('pullL',lip*(.80+asym)+m['pull']); put('pullR',lip*(.86-asym)+m['pull']); put('sharp',lip*.16); put('dimple',lip*.12+.05*m['close']); put('nasal',lip*.18)
    put('cheek',np.clip(smile*.62+E['squint']*.35,0,1)); put('squint',np.clip(smile*.08+E['squint']*.5+E['down']*.15,0,1))
    # brows: the level of each moment, a flick on stressed words, small life
    b=E['brow'].copy(); 
    for a,g in stress: b+=g*mj((tt-(a-.14))/.13)*(1-mj((tt-(a+.09))/.26))
    b=np.clip(b*.62+.03*n1(.31,seed+2),0,1); a2=.07*n1(.21,seed+3)
    put('browInL',np.clip(b*.80+E['sadbrow'],0,1)); put('browInR',np.clip(b*.80+E['sadbrow'],0,1)); put('browOutL',np.clip(b*(1+a2),0,1)); put('browOutR',np.clip(b*(.88-a2),0,1)); put('browDown',np.clip(E['down']*.6,0,1)); put('browLat',np.clip(E['sadbrow']*.25,0,1)); put('wide',np.clip(.16+E['wide']+.16*np.clip(b-.3,0,1),0,1))
    # blinks: at the start of pauses and every two to four seconds, quick down, slower up
    bl=np.zeros(len(tt)); at=tt[0]+.5+r.random()*.9; gaps=[(x[1]+.03) for x in ph if x[0] in ',.!?' and x[2]-x[1]>.1] if ph else []
    while at<tt[-1]-.45:
        g=[x for x in gaps if abs(x-at)<.8]; a=min(g,key=lambda x:abs(x-at)) if g else at
        bl=np.maximum(bl,mj((tt-a)/.085)*(1-mj((tt-a-.105)/.17))); at=a+1.9+r.random()*2.3
    rel=np.clip(E['relax'],0,1); lid=np.maximum(bl,rel*.97+(rel>.9)*.03); put('blink',np.clip(lid,0,1)); X[:,ix['wide']]*=(1-lid); X[:,ix['cheek']]*=1-.35*bl
    X=np.clip(X,0,1); X[:,ix['jaw']]=np.minimum(X[:,ix['jaw']],.75)
    f=np.empty((len(t),X.shape[1])); 
    for j in range(X.shape[1]): f[:,j]=np.interp(t,tt,X[:,j])
    return f

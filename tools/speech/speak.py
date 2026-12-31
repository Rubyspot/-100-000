import sys,json,wave,numpy as np; sys.path.insert(0,'sp'); from lines import L
from kokoro_onnx import Kokoro
k=Kokoro('sp/kokoro_t.onnx','tts/dl/voices-v1.0.bin'); print(k.has_timings)
for id,t,sp in [x for x in L if len(sys.argv)<2 or x[0] in sys.argv[1].split(',')]:
    s=t.replace('’',"'").replace('In… and out.','In... and out.').replace('…',',').replace('Woo!','Woo hoo!').replace('Aww,','Aw,')
    a,sr,tm=k.create_timed(s,voice='af_heart',speed=sp,lang='en-us',sentence_pause=.55 if id in('a2','q2','q6') else .3,clause_pause=.12); a=np.asarray(a).squeeze(); a=a/np.abs(a).max()*.9
    with wave.open(f'sp/v/{id}.wav','wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((a*32767).astype('<i2').tobytes())
    if id=='w1': print(tm[:3])
    P=[[getattr(x,'phoneme',None) or x[0],float(getattr(x,'start',0) if hasattr(x,'start') else x[1]),float(getattr(x,'end',0) if hasattr(x,'end') else x[2])] for x in tm]
    json.dump(dict(text=t,dur=len(a)/sr,ph=P),open(f'sp/v/{id}.json','w')); print(id,'%.2f'%(len(a)/sr),''.join(p[0] for p in P),flush=True)

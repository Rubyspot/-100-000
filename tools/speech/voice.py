"""Exact sound timing for every phrase: the voice model with its hidden length output switched on. voice.py <lines.json> <outdir>"""
import sys,json,os,wave,re,hashlib,numpy as np
S='tts/dl/kokoro-v1.0.onnx'; M='sp/kokoro_t.onnx'
if not os.path.exists(M):
    b=open(S,'rb').read()
    def vi(p):
        r=s=0
        while 1:
            c=b[p]; p+=1; r|=(c&127)<<s; s+=7
            if c<128: return r,p
    def enc(n):
        o=b''
        while n>127: o+=bytes([n&127|128]); n>>=7
        return o+bytes([n])
    f=lambda k,v:enc(k<<3|2)+enc(len(v))+v
    node=f(1,f(1,b'/encoder/Clip_output_0')+f(2,b'duration')+f(3,b'dur_out')+f(4,b'Identity'))
    out=f(12,f(1,b'duration')+f(2,f(1,enc(8)+enc(1))))
    p=0; o=b''
    while p<len(b):
        q=p; k,p=vi(p)
        if k&7==0: _,p=vi(p); o+=b[q:p]; continue
        n,p=vi(p)
        if k>>3==7: g=b[p:p+n]+node+out; o+=enc(k)+enc(len(g))+g
        else: o+=b[q:p+n]
        p+=n
    open(M,'wb').write(o)
import kokoro_onnx,inspect
from kokoro_onnx import Kokoro
k=Kokoro(M,'tts/dl/voices-v1.0.bin'); print('timings',k.has_timings,[m for m in dir(k) if 'time' in m or 'create' in m])
print(inspect.getsource(Kokoro)[6500:])

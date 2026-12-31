"""Her real face rig -> a big set of shapes and a formula from face controls to those shapes. facelib.py -> sp/facelib.npz"""
import sys,os,numpy as np,time
sys.path.insert(0,'sp'); from knobs import *
P=sys.argv[1]; GLB=P+'/WebXR/assets/jane_lite.glb'
src=open(P+'/Scripts/webxr_build/face_morph.py',encoding='utf-8').read(); src=src[:src.index('X = skin_all(')]
sys.argv=['x','sp/W','sp/ue/AS_Face_fromvideo',GLB,'','','90']; exec(src)
X0=np.load('sp/design.npy'); F=min(F,len(X0)); X0=X0[:F]; print('frames',F,'verts',len(act),flush=True); t=time.time()
sub=np.r_[0:165,np.arange(165,F,3)]; X=np.concatenate([skin_all(sub[i:i+100]) for i in range(0,len(sub),100)]); base=X[0].copy(); X-=base; print('skinned',X.shape,round(time.time()-t),flush=True)
K=90; ev,U=np.linalg.eigh(X.astype('f8')@X.T.astype('f8')); U=U[:,::-1][:,:K]; S=np.sqrt(np.maximum(ev[::-1][:K],0)); V=((U/S).T@X).astype('f4')
E=X-(X@V.T)@V; print('K',K,'error mm rms %.4f max %.2f'%(np.sqrt((E**2).mean())*1e3,np.abs(E).max()*1e3),flush=True); del X,E
ws=np.concatenate([(skin_all(range(i,min(F,i+100)))-base)@V.T for i in range(0,F,100)]); print('all',round(time.time()-t),flush=True)
np.savez('sp/facelib.npz',V=V,ws=ws,act=act,P0=P0,T=T,base=base,X0=X0,parts=np.array([(m,a,c) for m,(a,c) in span.items()],object),allow_pickle=True)

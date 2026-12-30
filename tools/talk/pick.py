import sys,numpy as np; from bvh import *
f=sys.argv[1]; N,Pa,O,G,P=load('dl/'+f+'.bvh'); W=words('dl/'+f+'.TextGrid'); np.savez('dl/'+f+'.npz',N=N,Pa=Pa,O=O,G=G.astype('f4'),P=P.astype('f4'))
i={n:k for k,n in enumerate(N)}; n=len(P); fps=30
fwd=G[:,i['Hips'],:,2]; yaw=np.degrees(np.unwrap(np.arctan2(fwd[:,0],fwd[:,2])))
hy=np.maximum(P[:,i['RightHand'],1],P[:,i['LeftHand'],1])-P[:,i['Hips'],1]
rel=P[:,[i['RightHand'],i['LeftHand']]]-P[:,[i['Spine2']]]; v=np.linalg.norm(np.diff(rel,axis=0),axis=2).mean(1)*fps
sp=np.zeros(n)
for a,b,w in W:
    if w: sp[int(a*fps):int(b*fps)]=1
print(f,'frames',n,'hip height %.0f'%np.median(P[:,0,1]),'yaw med %.0f'%np.median(yaw)); S=8*fps
for s in range(0,n-S,S//2):
    e=slice(s,s+S); print('%3ds speak %.2f hands %4.1f cm/s up %.2f both %.2f hipmove %4.1f yaw %4.0f±%2.0f'%(s/fps,sp[e].mean(),v[e].mean(),(hy[e]>8).mean(),((P[e][:,i['RightHand'],1]-P[e][:,0,1]>5)&(P[e][:,i['LeftHand'],1]-P[e][:,0,1]>5)).mean(),np.ptp(P[e][:,0,[0,2]],0).max(),yaw[e].mean(),yaw[e].std()))

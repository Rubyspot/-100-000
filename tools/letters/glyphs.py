# blender --background --factory-startup --python glyphs.py -- font.woff2 letters.json
# Every letter as a puffy extruded mesh, 1 unit = capital height. The font's
# outlines overlap themselves (e, t, g...), which breaks bevels, so each letter
# is first filled on a fine grid and its outer edge traced again.
import bpy,sys,json,bmesh,numpy as np
src,out=sys.argv[sys.argv.index('--')+1:]; f=bpy.data.fonts.load(src)
CH="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?'$…-:"
def obj(t):
    c=bpy.data.curves.new('g','FONT'); c.font=f; c.size=1; c.body=t; c.resolution_u=8
    o=bpy.data.objects.new('g',c); bpy.context.collection.objects.link(o); bpy.context.view_layer.update(); return o
def width(t): o=obj(t); w=o.dimensions.x; bpy.data.objects.remove(o); return w
def polys(t):
    o=obj(t); c=o.to_curve(bpy.context.evaluated_depsgraph_get()); R=[]
    for s in c.splines:
        P=[np.array(p.co[:2]) for p in s.bezier_points]; n=len(P); L=[]
        for i in range(n):
            a,b=s.bezier_points[i],s.bezier_points[(i+1)%n]; p0,p1,p2,p3=[np.array(v[:2]) for v in (a.co,a.handle_right,b.handle_left,b.co)]
            for u in np.arange(8)/8: L.append((1-u)**3*p0+3*u*(1-u)**2*p1+3*u*u*(1-u)*p2+u**3*p3)
        R.append(np.array(L))
    o.to_curve_clear(); bpy.data.objects.remove(o); return R
N=150
def trace(P,cap):
    P=[p/cap for p in P]; al=np.concatenate(P); lo=al.min(0)-.05; hi=al.max(0)+.05; nx,ny=(np.ceil((hi-lo)*N)).astype(int)+1
    X,Y=np.meshgrid(lo[0]+np.arange(nx)/N,lo[1]+np.arange(ny)/N); W=np.zeros(X.shape,int); D=np.full(X.shape,9.)
    for p in P:
        for a,b in zip(p,np.roll(p,-1,0)):
            d=b-a; q=d@d
            if q<1e-14: continue
            s=(X-a[0])*d[1]-(Y-a[1])*d[0]; up=(a[1]<=Y)&(b[1]>Y); dn=(a[1]>Y)&(b[1]<=Y); W+=(up&(s<0)).astype(int)-(dn&(s>0)).astype(int)
            u=np.clip(((X-a[0])*d[0]+(Y-a[1])*d[1])/q,0,1); D=np.minimum(D,np.hypot(X-a[0]-u*d[0],Y-a[1]-u*d[1]))
    IN=W!=0
    # distance to the merged edge: edges inside the shape do not count
    V=np.where(IN,1.,-1.); k=np.array([1,4,6,4,1])/16.
    for _ in range(2):
        V=np.apply_along_axis(lambda r:np.convolve(np.pad(r,2,mode='edge'),k,'valid'),0,V); V=np.apply_along_axis(lambda r:np.convolve(np.pad(r,2,mode='edge'),k,'valid'),1,V)
    seg={}
    def pt(i,j,i2,j2):
        a,b=V[j,i],V[j2,i2]; u=a/(a-b); return (i+(i2-i)*u,j+(j2-j)*u)
    for j,i in zip(*np.nonzero((np.abs(np.sign(V[:-1,:-1])+np.sign(V[1:,:-1])+np.sign(V[:-1,1:])+np.sign(V[1:,1:]))<4))):
        c=[V[j,i]>0,V[j,i+1]>0,V[j+1,i+1]>0,V[j+1,i]>0]; e=[((i,j),(i+1,j)),((i+1,j),(i+1,j+1)),((i+1,j+1),(i,j+1)),((i,j+1),(i,j))]
        cr=[q for q in range(4) if c[q]!=c[(q+1)%4]]
        ins=[q for q in cr if c[q]]; outs=[q for q in cr if not c[q]]
        for a in ins: # walk with the inside on the left
            b=min(outs,key=lambda q:(q-a)%4) if len(outs)>1 else outs[0]
            seg[tuple(sorted(e[a]))]=(tuple(sorted(e[b])),pt(*e[a][0],*e[a][1]))
    L=[]
    while seg:
        k0=next(iter(seg)); k=k0; loop=[]
        while k in seg: k,p=seg.pop(k); loop.append(p)
        if len(loop)>12: L.append(np.array(loop)/N+lo)
    return L
def simplify(p,tol):
    def rdp(a,b):
        if b-a<2: return []
        d=p[b]-p[a]; n=np.hypot(*d) or 1e-9; h=np.abs((p[a+1:b,0]-p[a,0])*d[1]-(p[a+1:b,1]-p[a,1])*d[0])/n; m=h.argmax()+a+1
        return rdp(a,m)+[m]+rdp(m,b) if h.max()>tol else []
    k=int(np.hypot(*(p-p[0]).T).argmax()); q=p; r=[0]+rdp(0,k)+[k]; p=np.vstack([p,p[:1]]); r+=rdp(k,len(p)-1); return p[r]
def mesh(L):
    c=bpy.data.curves.new('m','CURVE'); c.dimensions='2D'; c.fill_mode='BOTH'; c.extrude=.13; c.bevel_depth=.045; c.bevel_resolution=1; c.offset=-.02
    for p in L:
        s=c.splines.new('POLY'); s.points.add(len(p)-1); s.use_cyclic_u=True
        for q,v in zip(s.points,p): q.co=(v[0],v[1],0,1)
    o=bpy.data.objects.new('m',c); bpy.context.collection.objects.link(o); bpy.context.view_layer.update(); m=bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    b=bmesh.new(); b.from_mesh(m); bmesh.ops.remove_doubles(b,verts=b.verts,dist=.0008); bmesh.ops.triangulate(b,faces=b.faces); b.to_mesh(m); b.free(); return m
cap=max(p[:,1].max() for p in polys('H')); I=width('||'); R={}
for ch in CH:
    L=[simplify(p,.007) for p in trace(polys(ch),cap)]; m=mesh(L); zmin=min(v.co.z for v in m.vertices); P=[];ix={};T=[]
    for p in m.polygons: # the flat back is never seen
        if all(abs(m.vertices[i].co.z-zmin)<1e-5 for i in p.vertices): continue
        for i in p.vertices:
            if i not in ix: ix[i]=len(P)//3; P+=[round(x,3) for x in m.vertices[i].co]
            T.append(ix[i])
    R[ch]={'w':round((width('|'+ch+'|')-I)/cap,3),'p':P,'i':T}
json.dump({'space':round((width('| |')-I)/cap,3),'glyphs':R},open(out,'w'),ensure_ascii=False,separators=(',',':'))
print('GLYPHS',len(R),'tris',sum(len(g['i'])//3 for g in R.values()),'max',max((len(g['i'])//3,c) for c,g in R.items()),'z',max(R['H']['p'][2::3]))

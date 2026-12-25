"""The jetski as two draws: hull and handlebar, each corner with its part and
baked shade.   python ski.py kawasaki.glb ASSETS
ski.bin: hull then bar; per vertex position (3 float), normal (3 int8), part
(0 paint 1 trim 2 seat 3 dark 4 rubber 5 metal), shade, then indices."""
import sys, json, math, bpy, bmesh, numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
src, out = sys.argv[1:3]; PART = {'paint': 0, 'trim': 1, 'seat': 2, 'dark': 3, 'bar': 3}
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
up = lambda v: Vector((v.x, v.z, -v.y)); hull, bar = [], []           # corners: position, normal, part
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    me = o.data; me.calc_loop_triangles(); names = [m.name for m in me.materials]
    for t in me.loop_triangles:
        n = names[t.material_index]; (bar if n == 'bar' else hull).append([(up(o.matrix_world@me.vertices[me.loops[l].vertex_index].co), up(me.corner_normals[l].vector), PART[n]) for l in t.loops])
C = Vector((0, 1.05018, -0.33288))                                    # the bar's pivot
def solid(make, part, into, smooth=True):
    bm = bmesh.new(); make(bm); bm.normal_update()
    for f in list(bm.faces):
        if len(f.verts) > 4: bmesh.ops.triangulate(bm, faces=[f])
    for f in bm.faces:
        v = f.verts
        for k in range(1, len(v)-1): into.append([(w.co.copy(), (w.normal if smooth and abs(w.normal.dot(f.normal)) > .5 else f.normal).copy(), part) for w in (v[0], v[k], v[k+1])])
    bm.free()
def tube(a, b, r0, r1, part, into, seg=14):
    a, b = Vector(a), Vector(b); d = b-a; q = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    solid(lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=d.length, matrix=Matrix.Translation((a+b)/2)@q), part, into)
def box(c, s, part, into, bev=0.008):
    def mk(bm):
        bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(C+Vector(c))@Matrix.Diagonal((*s, 1))); bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bev, segments=2, affect='EDGES')
    solid(mk, part, into)
foot = C+Vector((0, -0.34, -0.085)); tube(C, foot, .034, .046, 3, bar); tube(C+(foot-C)*.62, foot, .056, .092, 4, bar)       # column and boot
box((0, -.03, .01), (.11, .055, .085), 3, bar); box((0, .012, .002), (.17, .05, .062), 1, bar, .02)                         # clamp, pad
G = lambda s, k, r=0: Vector((s*(.243+.122*k), 1.031-.006*k, -.283+.051*k))          # along the model's own grips
for s in (-1, 1):
    tube(G(s, .02), G(s, 1.02), .0205, .0205, 4, bar); tube(G(s, .97), G(s, 1.10), .026, .024, 5, bar)
    for k in range(6): tube(G(s, .12+k*.14), G(s, .17+k*.14), .0222, .0222, 4, bar, 12)
    d = Vector((0, -.006, -.043)); tube(G(s, -.06)+d*.8, G(s, .82)+d*1.15, .0062, .0045, 5, bar, 8)                        # throttle and brake levers
tube(C+Vector((-.2, .02, .004)), C+Vector((-.2, .032, .006)), .010, .010, 0, bar, 10)                                       # start button
allT = hull+bar; tree = BVHTree.FromPolygons([c[0] for t in allT for c in t], [(i*3, i*3+1, i*3+2) for i in range(len(allT))]); rng = np.random.default_rng(2); D = [Vector(d).normalized() for d in rng.normal(size=(96, 3))]; memo = {}
def shade(p, n):
    k = (round(p.x, 3), round(p.y, 3), round(p.z, 3), round(n.x, 1), round(n.y, 1), round(n.z, 1))
    if k in memo: return memo[k]
    s = w = 0
    for d in D:
        c = d.dot(n)
        if c <= .02: continue
        h = tree.ray_cast(p+n*.004, d, .9); w += c; s += c*(1 if h[0] is None else min(1, h[3]/.9)**.8*.7)
    memo[k] = s/w if w else 0; return memo[k]
raw = b''; meta = []
for tris in (hull, bar):
    seen, V, I = {}, [], []
    for t in tris:
        for p, n, part in t:
            n = n.normalized(); k = (round(p.x, 5), round(p.y, 5), round(p.z, 5), round(n.x, 2), round(n.y, 2), round(n.z, 2), part)
            if k not in seen: seen[k] = len(V); V.append((p, n, part, shade(p, n)))
            I.append(seen[k])
    P = np.array([v[0] for v in V], '<f4'); N = np.array([[*(v[1]*127), v[2]] for v in V]).round().astype('i1'); S = np.array([[v[3]*255]*4 for v in V]).round().astype('u1')
    meta.append({'v': len(V), 'i': len(I)}); raw += P.tobytes()+N.tobytes()+S.tobytes()+np.array(I, '<u4').tobytes()
open(f'{out}/ski.bin', 'wb').write(raw); json.dump({'parts': meta, 'pivot': list(C)}, open(f'{out}/ski.json', 'w')); print(meta, len(raw), 'shade', np.mean(list(memo.values())))
P = np.array([list(c[0]) for t in hull for c in t if c[2] == 0]); print('paint side', P[np.abs(P[:, 0]) > .5].min(0), P[np.abs(P[:, 0]) > .5].max(0))

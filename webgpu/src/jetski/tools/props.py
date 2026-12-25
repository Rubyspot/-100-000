"""Things people built on the lagoon, modelled in Blender with baked shade: a plank jump ramp on
barrels, thatched beach huts, a pier, parasols and loungers, a race buoy.
   python props.py ASSET_DIR      writes props.glb (vertex colour: tint, alpha channel of COLOR = shade)
Materials by name: wood, thatch, plain (tint only)."""
import bpy, bmesh, sys, math
import numpy as np
from mathutils import Vector, Matrix, Euler
A = sys.argv[1]; rng = np.random.default_rng(3)
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
MAT = {k: bpy.data.materials.new(k) for k in ('wood', 'thatch', 'plain')}
class B:
    """Blender is z up; the exporter turns it to y up, -y ahead becomes +z."""
    def __init__(s, name): s.name, s.bm = name, bmesh.new(); s.col = s.bm.loops.layers.float_color.new('Col'); s.uv = s.bm.loops.layers.uv.new('UVMap')
    def _done(s, geom, tint, mat, scale, lengthwise, off):
        k = list(MAT).index(mat); fs = {f for v in geom for f in v.link_faces}
        for f in fs:
            f.material_index = k; f.smooth = False; n = f.normal; f.normal_update(); n = f.normal
            for l in f.loops:
                l[s.col] = (*tint, 1); c = l.vert.co
                u, v = (c.y, c.z) if abs(n.x) > max(abs(n.y), abs(n.z)) else (c.x, c.z) if abs(n.y) > abs(n.z) else (c.x, c.y)
                if lengthwise == 'y' and abs(n.y) < .7: u, v = (c.y, c.z if abs(n.x) > .7 else c.x)
                l[s.uv].uv = ((u+off)*scale, (v+off*1.7)*scale)
    def box(s, c, size, rot=(0, 0, 0), tint=(1, 1, 1), mat='wood', bevel=.012, scale=.55, lengthwise='x'):
        r = bmesh.ops.create_cube(s.bm, size=1); vs = r['verts']; bmesh.ops.scale(s.bm, vec=size, verts=vs)
        if bevel: vs = list({v for f in bmesh.ops.bevel(s.bm, geom=list({e for v in vs for e in v.link_edges}), offset=bevel, segments=1, affect='EDGES')['faces'] for v in f.verts} | {v for v in vs if v.is_valid})
        s._done(vs, tint, mat, scale, lengthwise, float(rng.uniform(0, 5))); bmesh.ops.transform(s.bm, matrix=Matrix.Translation(c) @ Euler(rot).to_matrix().to_4x4(), verts=vs); return vs
    def cyl(s, c, r1, r2, h, rot=(0, 0, 0), tint=(1, 1, 1), mat='plain', seg=12, smooth=True, scale=.5):
        r = bmesh.ops.create_cone(s.bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=h); vs = r['verts']; s._done(vs, tint, mat, scale, 'x', float(rng.uniform(0, 5)))
        for f in {f for v in vs for f in v.link_faces}: f.smooth = smooth and len(f.verts) < 5
        bmesh.ops.transform(s.bm, matrix=Matrix.Translation(c) @ Euler(rot).to_matrix().to_4x4(), verts=vs); return vs
    def end(s, floor=True):
        me = bpy.data.meshes.new(s.name); s.bm.to_mesh(me); s.bm.free(); [me.materials.append(m) for m in MAT.values()]
        o = bpy.data.objects.new(s.name, me); S.collection.objects.link(o)
        # shade: rays over the hemisphere of each corner
        from mathutils.bvhtree import BVHTree
        co = [v.co.copy() for v in me.vertices]; t = BVHTree.FromPolygons(co, [tuple(p.vertices) for p in me.polygons]); dirs = [Vector(d).normalized() for d in rng.normal(size=(64, 3))]; c = me.color_attributes['Col']
        for p in me.polygons:
            n = p.normal
            for li in p.loop_indices:
                q = co[me.loops[li].vertex_index].lerp(p.center, .12)+n*.012; hit = tot = 0
                for d in dirs:
                    k = d.dot(n)
                    if k < .05: continue
                    tot += k; h = t.ray_cast(q, d, 3.5)
                    if h[0] is not None or (floor and d.z < 0 and (q.z+d.z*3.5) < 0): hit += k*(1 if h[0] is None else max(.35, 1-h[3]/3.5))
                sh = 1-hit/max(tot, 1e-6); a = c.data[li].color; c.data[li].color = (a[0], a[1], a[2], max(.08, sh)); 
        return o
W1, W2 = (.95, .82, .66), (.78, .70, .60)
# ---- ramp: rises toward -y in Blender (+z here is up). 9.5 long, 5.6 wide, lip 1.6; the top follows the physics' curve.
b = B('ramp'); L, Wd, LIP = 9.5, 5.6, 1.6; top = lambda t: -.35+(LIP+.35)*t*(.62+.38*t)
n = 40
for i in range(n):
    t = (i+.5)/n; y = L/2-t*L; h = top(t); sl = math.atan((top(t+.01)-top(t-.01))/(.02*L)); c = float(rng.uniform(.82, 1.08)); col = tuple(k*c for k in W1)
    b.box((float(rng.uniform(-.03, .03)), y, h-.03), (Wd, L/n*1.04, .055), (-sl, 0, 0), col, scale=.42)
for sx in (-1, 1):
    for k in range(8):
        t0, t1 = k/8, (k+1)/8; y0, y1 = L/2-t0*L, L/2-t1*L; h0, h1 = top(t0), top(t1); b.box((sx*(Wd/2-.05), (y0+y1)/2, (h0+h1)/2+.02), (.13, L/8*1.03, .20), (-math.atan((h1-h0)/(L/8)), 0, 0), (1.0, .23, .42) if k % 2 else (1.0, .74, .10), 'plain', .02)
for t in (.42, .68, .97):
    y = L/2-t*L; h = top(t)
    for x in (-2.4, -.8, .8, 2.4): b.box((x, y, h/2-.35), (.14, .14, h+.62), (0, 0, 0), W2, lengthwise='x')
    b.box((0, y, h-.13), (Wd-.1, .12, .16), (0, 0, 0), W2)
    if t > .5: b.box((0, y+.02, h*.5-.1), (5.3, .07, .13), (0, math.atan(h*.8/5), 0), W2); b.box((0, y-.02, h*.5-.1), (5.3, .07, .13), (0, -math.atan(h*.8/5), 0), W2)
for x in (-2.1, 0, 2.1):
    for y in (-3.9, -1.2, 1.4): b.cyl((x, y, -.28), .36, .36, 1.5, (0, math.pi/2, 0), (.10, .32, .62), seg=12)
b.end(False)
# ---- hut: 4.4 x 3.6 m platform on stilts, half walls, thatched roof
def hut(name, bar):
    b = B(name); W, D = (5.2, 3.4) if bar else (4.2, 3.6)
    for x in np.linspace(-W/2+.15, W/2-.15, 3):
        for y in (-D/2+.15, D/2-.15): b.cyl((x, y, 1.1), .085, .075, 3.6, tint=(.62, .47, .33), mat='wood', seg=8)
    for i in range(18): b.box((0, -D/2+(i+.5)*D/18, .62), (W+.2, D/18*.95, .05), tint=tuple(k*rng.uniform(.8, 1.05) for k in W1))
    for i in range(24):
        x = -W/2+(i+.5)*W/24; b.box((x, D/2-.1, 1.35 if not bar else 1.5), (W/24*.92, .05, 1.4 if not bar else 1.75), tint=tuple(k*rng.uniform(.7, 1.0) for k in W2), lengthwise='x')
    if bar:
        b.box((0, -D/2+.15, 1.72), (W+.3, .6, .07), tint=(.9, .62, .38)); [b.box((-W/2+(i+.5)*W/20, -D/2+.25, 1.16), (W/20*.93, .05, 1.05), tint=[(1, .33, .55), (1, .80, .22), (.96, .92, .82)][i % 3], lengthwise='x') for i in range(20)]
        for i in range(4): x = -1.8+i*1.2; b.cyl((x, -D/2-.55, 1.02), .17, .17, .06, tint=(.8, .5, .3), mat='wood'); b.cyl((x, -D/2-.55, .82), .04, .05, .42, tint=(.5, .4, .3), mat='wood', seg=6)
        for i in range(14): b.cyl((-2+i*.3, D/2-.28, 1.78), .035, .03, .24, tint=[(.1, .4, .25), (.55, .25, .08), (.7, .75, .8)][i % 3], seg=6)
        b.box((0, D/2-.28, 1.62), (4.6, .25, .04))
    else:
        for sx in (-1, 1): [b.box((sx*(W/2-.05), -D/2+(i+.5)*D/18, 1.05), (.05, D/18*.9, .85), tint=tuple(k*rng.uniform(.7, 1.) for k in W2)) for i in range(5, 18)]
        for i in range(3): b.box((0, -D/2-.2-.3*i, .48-.17*i), (1.3, .3, .05))
    # roof: layers of thatch, each a skirt with a ragged edge
    for k in range(5):
        t = k/5; r = 1-t*.86; z = 2.72+t*1.55
        vs = b.cyl((0, 0, z+.22), 1.0*r, .80*r-.02, .50, (0, 0, math.pi/4), (.86, .74, .52), 'thatch', 28, True, .5)
        for v in vs:
            v.co.x *= (W/2+.75)*1.12; v.co.y *= (D/2+.75)*1.12
            if v.co.z < z+.1: v.co.z += float(rng.uniform(-.12, .06)); v.co.x *= float(rng.uniform(.96, 1.04)); v.co.y *= float(rng.uniform(.96, 1.04))
    b.cyl((0, 0, 4.42), .30, .05, .45, tint=(.8, .68, .46), mat='thatch', seg=10)
    return b.end()
hut('hut', False); hut('bar', True)
# ---- pier: 14 m
b = B('pier')
for i in range(52): b.box((float(rng.uniform(-.03, .03)), -7+(i+.5)*14/52, .95+float(rng.uniform(-.008, .008))), (1.9, 14/52*.93, .05), tint=tuple(k*rng.uniform(.75, 1.05) for k in W1))
for y in np.linspace(-6.7, 6.7, 6):
    for x in (-.85, .85): b.cyl((x, y, -.6), .09, .09, 4.3 if x*y > 0 else 3.4, tint=(.6, .48, .36), mat='wood', seg=8)
    b.box((0, y, .84), (1.9, .1, .14), tint=W2)
b.end(False)
# ---- parasol with two loungers
b = B('parasol'); b.cyl((0, 0, 1.2), .03, .03, 2.4, tint=(.9, .85, .75), seg=6)
vs = b.cyl((0, 0, 2.32), 1.5, .03, .55, seg=16, smooth=False)
for f in {f for v in vs for f in v.link_faces}:
    k = int((math.atan2(f.calc_center_median().y, f.calc_center_median().x)/math.pi*8+16) % 16)
    for l in f.loops: l[b.col] = (1, .32, .54, 1) if k % 2 else (1, .95, .84, 1)
for sx in (-1, 1):
    x = sx*1.05; b.box((x, .1, .30), (.62, 1.35, .05), tint=(.95, .92, .86), mat='plain'); b.box((x, 1.0, .52), (.62, .75, .05), (.72, 0, 0), (.95, .92, .86), 'plain')
    b.box((x, .1, .335), (.5, 1.25, .03), tint=(1, .76, .18) if sx > 0 else (.18, .72, .75), mat='plain')
    for dx in (-.27, .27): [b.box((x+dx, y, .14), (.05, .05, .28), tint=W2, bevel=0) for y in (-.5, .6)]
b.end()
# ---- race buoy: an inflated drum with a cone top, skirts and a tether ring
b = B('buoy')
prof = [(0, -.42), (.36, -.42), (.50, -.33), (.56, -.15), (.56, .10), (.53, .26), (.46, .40), (.34, .74), (.20, 1.06), (.12, 1.22), (.05, 1.28), (0, 1.29)]
seg = 20; rings = [[b.bm.verts.new((r*math.cos(a), r*math.sin(a), z)) for a in np.linspace(0, 2*math.pi, seg, endpoint=False)] for r, z in prof[1:-1]]
for i in range(len(rings)-1):
    for k in range(seg):
        f = b.bm.faces.new((rings[i][k], rings[i][(k+1) % seg], rings[i+1][(k+1) % seg], rings[i+1][k])); f.smooth = True; f.material_index = 2; z = f.calc_center_median().z
        for l in f.loops: l[b.col] = (1, 1, 1, 1) if .45 < z < .80 else (1, 0, 0, 1) if z > -.2 else (.05, .05, .06, 1)
b.end(False)
bpy.ops.export_scene.gltf(filepath=f'{A}/props.glb', export_format='GLB', export_vertex_color='ACTIVE', export_all_vertex_colors=True, export_yup=True, export_image_format='NONE', export_materials='EXPORT')
print({o.name: sum(len(p.vertices)-2 for p in o.data.polygons) for o in S.objects})

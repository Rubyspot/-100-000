"""Builds the herring gull in Blender (bpy) and exports gull-raw.glb.

Mesh, rig (one bone per flight and tail feather), skin weights, UVs for the
two atlases from textures.py, and the animation clips. Textures and
compression are added afterwards by pack.mjs.

Run: /opt/bvenv/bin/python build_gull.py OUTDIR
"""
import sys
import os
import math
import json
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Matrix, Vector, Quaternion  # noqa: E402
import gull_shape as G  # noqa: E402

OUT = sys.argv[-1] if len(sys.argv) > 1 else '.'
SLOTS = json.load(open(os.path.join(OUT, 'feather_slots.json')))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 60

C = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)   # glTF -> Blender axes


def B(p):
    return Vector(C @ np.asarray(p, float))


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ============================================================== meshes ====
class MB:
    """Vertices (glTF space), faces with per-corner UVs, skin weights."""

    def __init__(self):
        self.v, self.f, self.uv, self.w = [], [], [], []

    def vert(self, p, w):
        self.v.append(np.asarray(p, float))
        self.w.append(dict(w))
        return len(self.v) - 1

    def face(self, idx, uvs):
        self.f.append(tuple(idx))
        self.uv.append(tuple(uvs))

    def mirror_copy(self, swap):
        """Append a mirrored copy (x -> -x), bones renamed _L -> _R."""
        n = len(self.v)
        for i in range(n):
            p = self.v[i].copy()
            p[0] = -p[0]
            self.v.append(p)
            self.w.append({swap(k): x for k, x in self.w[i].items()})
        for f, uv in list(zip(self.f, self.uv)):
            self.f.append(tuple(i + n for i in reversed(f)))
            self.uv.append(tuple(reversed(uv)))


def img_uv(x, y, W=2048, H=2048):
    """Pixel position in an atlas -> Blender UV (origin bottom left)."""
    return (x / W, 1 - y / H)


body = MB()

# ---- body, neck and head as one surface
zs = list(np.arange(G.Z0 + 0.004, 0.10, 0.0075)) + list(np.arange(0.10, G.Z1 - 0.001, 0.0032))
ts = [(z - G.Z0) / (G.Z1 - G.Z0) for z in zs]
NA = 56
rings = []
for t in ts:
    z = G.Z0 + (G.Z1 - G.Z0) * t
    w_tail = 1 - smooth(-0.135, -0.100, z)
    w_head = smooth(0.128, 0.150, z)
    w_neck = smooth(0.070, 0.112, z) * (1 - w_head)
    w_body = max(0.0, 1 - w_tail - w_neck - w_head)
    wts = {k: v for k, v in (('tail', w_tail), ('neck', w_neck), ('head', w_head), ('body', w_body)) if v > 1e-3}
    ring = []
    for j in range(NA + 1):
        th = 2 * math.pi * j / NA
        p = G.body_point(t, th)
        ring.append((body.vert(p, wts), img_uv(8 + 1520 * j / NA, t * 2047)))
    rings.append(ring)
for a, b in zip(rings[:-1], rings[1:]):
    for j in range(NA):
        (i0, u0), (i1, u1), (i2, u2), (i3, u3) = a[j], a[j + 1], b[j + 1], b[j]
        body.face((i0, i1, i2, i3), (u0, u1, u2, u3))
for ring, tip_t, rev in ((rings[0], 0.0, True), (rings[-1], 1.0, False)):
    p = G.body_point(tip_t, 0.0)
    p[0] = 0
    p[1] = G.profile(p[2])[0]
    z = p[2]
    c = body.vert(p, body.w[ring[0][0]])
    cu = img_uv(768, tip_t * 2047)
    for j in range(NA):
        (i0, u0), (i1, u1) = ring[j], ring[j + 1]
        if rev:
            body.face((c, i1, i0), (cu, u1, u0))
        else:
            body.face((i0, i1, c), (u0, u1, cu))


# ---- beak: upper mandible (head) and lower mandible (jaw)
def mandible(upper):
    na_arc, na_flat = 16, 4
    z0 = G.BEAK_BASE - 0.006 if upper else 0.196
    z1 = G.BEAK_TIP if upper else 0.279
    nz = 26
    region_y = 0 if upper else 512
    rws = []
    for k in range(nz + 1):
        u = k / nz
        z = z0 + (z1 - z0) * (1 - (1 - u) ** 1.25)
        if upper:
            top, tom, hw = G.upper_beak(z)
        else:
            tom, bot, hw = G.lower_beak(z)
        if k == nz:
            hw = 0.0002
        pts = []
        for j in range(na_arc + 1):
            ph = -math.pi / 2 + math.pi * j / na_arc
            x = hw * math.sin(ph)
            cph = max(math.cos(ph), 0)
            if upper:
                y = tom + (top - tom) * cph ** 0.75
            else:
                y = tom - (tom - bot) * cph ** 0.8
            pts.append(((x if upper else -x), y, j / na_arc * 0.8))
        for j in range(1, na_flat):
            f = j / na_flat
            x = (hw - 2 * hw * f) * (-1 if upper else 1)
            y = tom + (0.0012 if upper else -0.0012) * math.sin(math.pi * f)
            pts.append((x, y, 0.8 + 0.2 * f))
        bone = 'head' if upper else 'jaw'
        rw = []
        for (x, y, a) in pts:
            rw.append((body.vert((x, y, z), {bone: 1.0}), img_uv(1536 + 511 * a, region_y + 511 * u)))
        rws.append(rw)
    n = len(rws[0])
    for a, b in zip(rws[:-1], rws[1:]):
        for j in range(n):
            j2 = (j + 1) % n
            (i0, u0), (i1, u1), (i2, u2), (i3, u3) = a[j], a[j2], b[j2], b[j]
            if j2 == 0:
                u1 = (u0[0], u1[1])
                u2 = (u3[0], u2[1])
            body.face((i3, i2, i1, i0), (u3, u2, u1, u0))


mandible(True)
mandible(False)


# ---- eyes
def eye(side):
    c = G.EYE_C * np.array([side, 1, 1])
    pole = np.array([side * 0.93, 0.06, 0.36])
    pole /= np.linalg.norm(pole)
    e1 = np.cross([0, 1, 0], pole)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(pole, e1)
    nr, ns = 10, 18
    idx = {}
    for i in range(nr + 1):
        a = math.pi * i / nr
        for j in range(ns):
            b = 2 * math.pi * j / ns
            d = pole * math.cos(a) + (e1 * math.cos(b) + e2 * math.sin(b)) * math.sin(a)
            p = c + G.EYE_R * d
            pu, pv = np.dot(d, e1) * side, np.dot(d, e2)
            if i > nr // 2:
                pu, pv = pu * 0.2, pv * 0.2
            idx[i, j] = (body.vert(p, {'head': 1.0}), img_uv(1664 + 127 * pu, 1152 - 127 * pv))
    for i in range(nr):
        for j in range(ns):
            j2 = (j + 1) % ns
            q = [idx[i, j], idx[i, j2], idx[i + 1, j2], idx[i + 1, j]][::-1]   # (e1, e2, pole) is right-handed on both sides
            body.face([a for a, _ in q], [b for _, b in q])


eye(1)
eye(-1)


# ---- legs: tarsus tube, three webbed toes (left; mirrored later)
legs = MB()


def tube(mb, p0, p1, r0, r1, n, rings_, w0, w1, uvx0, uvy0, uvw, uvh, cap=True):
    d = G.unit(p1 - p0)
    a = G.unit(np.cross(d, [0, 0, 1]) if abs(d[2]) < 0.9 else np.cross(d, [1, 0, 0]))
    b = np.cross(d, a)
    rs = []
    for k in range(rings_ + 1):
        t = k / rings_
        c = p0 + (p1 - p0) * t
        r = r0 + (r1 - r0) * t
        w = {kk: (1 - t) * w0.get(kk, 0) + t * w1.get(kk, 0) for kk in set(w0) | set(w1)}
        rw = []
        for j in range(n + 1):
            ang = 2 * math.pi * j / n
            p = c + r * (a * math.cos(ang) + b * math.sin(ang))
            rw.append((mb.vert(p, w), img_uv(uvx0 + uvw * j / n, uvy0 + uvh * t)))
        rs.append(rw)
    for r0_, r1_ in zip(rs[:-1], rs[1:]):
        for j in range(n):
            (i0, u0), (i1, u1), (i2, u2), (i3, u3) = r0_[j], r0_[j + 1], r1_[j + 1], r1_[j]
            mb.face((i0, i3, i2, i1), (u0, u3, u2, u1))
    if cap:
        cidx = mb.vert(p1 + d * r1 * 0.5, w1)
        cu = img_uv(uvx0 + uvw / 2, uvy0 + uvh)
        for j in range(n):
            (i0, u0), (i1, u1) = rs[-1][j], rs[-1][j + 1]
            mb.face((i0, cidx, i1), (u0, cu, u1))
    return rs


tube(legs, G.ANKLE + np.array([0, 0.012, 0]), G.FOOT, 0.0052, 0.0040, 8, 5,
     {'thigh_L': 0.5, 'tarsus_L': 0.5}, {'tarsus_L': 1.0}, 1792, 1024, 255, 255, cap=False)
toe_dirs = []
for ang in (-30, 0, 30):
    a = math.radians(ang)
    d = np.array([math.sin(a), -0.08, math.cos(a)])
    toe_dirs.append(G.unit(d))
toe_len = [0.044, 0.050, 0.042]
tips = []
for d, L in zip(toe_dirs, toe_len):
    tip = G.FOOT + d * L
    tips.append(tip)
    tube(legs, G.FOOT, tip, 0.0032, 0.0014, 6, 4, {'tarsus_L': 0.3, 'foot_L': 0.7}, {'foot_L': 1.0},
         1536, 1280, 120, 255)
# webs between neighbouring toes, both faces
for a in range(2):
    for side in (1, -1):
        pts = []
        for k in range(6):
            t = k / 5 * 0.92
            pa = G.FOOT + toe_dirs[a] * toe_len[a] * t
            pb = G.FOOT + toe_dirs[a + 1] * toe_len[a + 1] * t
            sag = np.array([0, -0.0025 * math.sin(math.pi * t) - 0.0004 * side, 0])
            pts.append((pa + sag, pb + sag, t))
        rw = []
        for pa, pb, t in pts:
            ia = legs.vert(pa, {'foot_L': 1.0})
            ib = legs.vert(pb, {'foot_L': 1.0})
            mid = legs.vert((pa + pb) / 2 + np.array([0, -0.0008, 0]), {'foot_L': 1.0})
            def fuv(p):
                q = p - G.FOOT
                return img_uv(1792 + q[0] * 4000, 1408 - q[2] * 2400)
            rw.append(((ia, fuv(pa)), (mid, fuv((pa + pb) / 2)), (ib, fuv(pb))))
        for r0_, r1_ in zip(rw[:-1], rw[1:]):
            for j in range(2):
                q = [r0_[j], r0_[j + 1], r1_[j + 1], r1_[j]]
                if side < 0:
                    q = q[::-1]
                legs.face([x for x, _ in q], [y for _, y in q])

swapLR = lambda k: k[:-2] + '_R' if k.endswith('_L') else k  # noqa: E731
legs.mirror_copy(swapLR)
off = len(body.v)
for i, p in enumerate(legs.v):
    body.v.append(p)
    body.w.append(legs.w[i])
for f, uv in zip(legs.f, legs.uv):
    body.f.append(tuple(i + off for i in f))
    body.uv.append(uv)

# ============================================================ feathers ====
fe = MB()
FEATHERS = G.feathers()
TAIL = G.tail_feathers()


def slot_uv(slot, ww, tt):
    """ww 0 leading edge .. 1 trailing, tt 0 base .. 1 tip, in a feather slot."""
    x, y, w, h = SLOTS['slots'][slot]
    return (x + ww * w, 1 - (y + (1 - tt) * h))


def card(f, bone, lift, slot_t, slot_b, curl_up=0.0, curl_back=0.0, n=None):
    """A feather as two single-sided sheets (upper and under side)."""
    b, d, L, W, r = f['base'], f['dir'], f['length'], f['width'], f['rachis']
    n = np.array([0, 1.0, 0]) if n is None else n
    e = G.unit(np.cross(d, n))          # toward the leading edge (left wing)
    n = G.unit(np.cross(e, d))
    NL, cols = 9, (0.0, r * 0.5, r, r + (1 - r) * 0.5, 1.0)
    for side, slot in ((1, slot_t), (-1, slot_b)):
        grid = []
        for i in range(NL + 1):
            t = i / NL
            row = []
            for wv in cols:
                lat = (r - wv) * W
                camber = -0.10 * W * ((wv - r) / max(r, 1 - r)) ** 2
                p = (b + d * L * t + e * lat + n * (lift + camber + curl_up * L * t * t + side * 0.00035)
                     - e * curl_back * L * t * t)
                row.append((fe.vert(p, {bone: 1.0}), slot_uv(slot, wv, t)))
            grid.append(row)
        for i in range(NL):
            for j in range(len(cols) - 1):
                q = [grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]]
                # facing +n for the upper sheet
                if side > 0:
                    q = q[::-1]
                fe.face([x for x, _ in q], [y for _, y in q])


for f in FEATHERS:
    nm = f['name']
    if nm.startswith('prim'):
        i = int(nm[4:]) - 1
        lift = -0.0045 + 0.0008 * (9 - i)
        card(f, nm + '_L', lift, f['slot'] + 't', f['slot'] + 'b', curl_up=0.035, curl_back=0.03)
    elif nm.startswith('sec'):
        i = int(nm[3:]) - 1
        rv = np.random.default_rng(200 + i)
        f = dict(f, length=f['length'] * (1 + rv.uniform(-0.03, 0.03)))
        card(f, nm + '_L', 0.0035 + 0.0006 * i, 'St', 'Sb', curl_up=0.012)
    else:
        i = int(nm[3:]) - 1
        card(f, nm + '_L', 0.0105 + 0.0006 * i, 'Tt', 'Tb', curl_up=0.01)

# covert sheets over the arm and hand: upper (grey) and under (white)
LE = np.array([[0.030, 0.041, 0.080], [0.150, 0.045, 0.083], [0.292, 0.049, 0.090],
               [0.380, 0.043, 0.066], [0.452, 0.037, 0.040]])
TE = np.array([[0.030, 0.034, -0.050], [0.150, 0.038, -0.054], [0.292, 0.043, -0.010],
               [0.380, 0.038, -0.012], [0.450, 0.035, 0.026]])
NS, NCH = 30, 7


def polyline(P, s):
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    acc = np.concatenate([[0], np.cumsum(seg)]) / seg.sum()
    i = min(np.searchsorted(acc, s, side='right') - 1, len(P) - 2)
    t = (s - acc[i]) / (acc[i + 1] - acc[i])
    return P[i] + (P[i + 1] - P[i]) * t


def wing_weights(x):
    sx, ex, wx = G.SHOULDER[0], G.ELBOW[0], G.WRIST[0]
    w_fore = smooth(ex - 0.025, ex + 0.025, x) - smooth(wx - 0.02, wx + 0.02, x)
    w_hand = smooth(wx - 0.02, wx + 0.02, x)
    w_up = 1 - w_fore - w_hand
    w_body = 1 - smooth(0.035, 0.075, x)
    w = {'covU_L': w_up * (1 - w_body), 'covF_L': w_fore * (1 - w_body), 'covH_L': w_hand * (1 - w_body), 'body': w_body}
    return {k: v for k, v in w.items() if v > 1e-3}


for side, key in ((1, 'covert_top'), (-1, 'covert_bot')):
    x0, y0, w, h = SLOTS[key]
    grid = []
    for i in range(NS + 1):
        s = i / NS
        le, te = polyline(LE, s), polyline(TE, s)
        row = []
        for j in range(NCH + 1):
            c = j / NCH
            p = le + (te - le) * c
            th = 0.0085 * math.sqrt(max(1 - c, 0)) * (1 - 0.4 * s) * math.sin(math.pi / 2 * min(c / 0.22, 1)) ** 0.7
            if side > 0:
                p = p + np.array([0, th + 0.0105 * c, 0])
            else:
                p = p + np.array([0, -0.6 * th - 0.009 * c, 0])
            row.append((fe.vert(p, wing_weights(p[0])), (x0 + s * w, 1 - (y0 + c * h))))
        grid.append(row)
    for i in range(NS):
        for j in range(NCH):
            q = [grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]]
            if side > 0:
                q = q[::-1]
            fe.face([a for a, _ in q], [b for _, b in q])

fe.mirror_copy(swapLR)

# tail feathers (already both sides of the body)
for f in TAIL:
    nm = f['name']
    card(f, nm, 0.0007 * f['layer'], 'Rt', 'Rb', curl_up=0.02)


# ============================================================== armature ==
arm_data = bpy.data.armatures.new('GullRig')
arm = bpy.data.objects.new('Gull', arm_data)
scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones
BONES = {}


def bone(name, head, tail, parent=None, deform=True):
    b = eb.new(name)
    b.head, b.tail = B(head), B(tail)
    b.roll = 0
    if parent:
        b.parent = eb[parent]
        b.use_connect = False
    b.use_deform = deform
    BONES[name] = (np.asarray(head, float), np.asarray(tail, float), parent)


bone('root', (0, 0, 0), (0, 0, 0.05), deform=False)
bone('body', (0, 0.004, -0.06), (0, 0.012, 0.07), 'root')
bone('neck', (0, 0.022, 0.072), (0, 0.056, 0.140), 'body')
bone('head', (0, 0.056, 0.140), (0, 0.068, 0.205), 'neck')
bone('jaw', (0, 0.0595, 0.204), (0, 0.0560, 0.270), 'head')
bone('beak_grip', (0, 0.0615, 0.252), (0, 0.0615, 0.262), 'head', deform=False)
bone('tail', (0, 0.010, -0.110), (0, 0.010, -0.150), 'body')
for f in TAIL:
    bone(f['name'], f['base'], f['base'] + f['dir'] * f['length'], 'tail')
for s, sx in (('_L', 1), ('_R', -1)):
    m = np.array([sx, 1, 1])
    bone('upperarm' + s, G.SHOULDER * m, G.ELBOW * m, 'body')
    bone('forearm' + s, G.ELBOW * m, G.WRIST * m, 'upperarm' + s)
    bone('hand' + s, G.WRIST * m, G.HANDTIP * m, 'forearm' + s)
    # the covert sheet rides on its own copies of the arm bones, so a folded
    # wing can shrink it out of the way
    bone('covU' + s, G.SHOULDER * m, G.ELBOW * m, 'upperarm' + s)
    bone('covF' + s, G.ELBOW * m, G.WRIST * m, 'forearm' + s)
    bone('covH' + s, G.WRIST * m, G.HANDTIP * m, 'hand' + s)
    for f in FEATHERS:
        bone(f['name'] + s, f['base'] * m, (f['base'] + f['dir'] * f['length']) * m, f['bone'] + s)
    bone('thigh' + s, G.HIP * m, G.ANKLE * m, 'body')
    bone('tarsus' + s, G.ANKLE * m, G.FOOT * m, 'thigh' + s)
    bone('foot' + s, G.FOOT * m, G.TOE * m, 'tarsus' + s)
bpy.ops.object.mode_set(mode='OBJECT')


def make_object(name, mb, mat_name):
    me = bpy.data.meshes.new(name)
    verts = [tuple(B(p)) for p in mb.v]
    me.from_pydata(verts, [], mb.f)
    me.update()
    uvl = me.uv_layers.new(name='UVMap')
    li = 0
    for poly, uvs in zip(me.polygons, mb.uv):
        for k, loop in enumerate(poly.loop_indices):
            uvl.data[loop].uv = uvs[k]
    me.shade_smooth()
    mat = bpy.data.materials.get(mat_name) or bpy.data.materials.new(mat_name)
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    groups = {}
    for i, w in enumerate(mb.w):
        for k, x in w.items():
            if k not in groups:
                groups[k] = ob.vertex_groups.new(name=k)
            groups[k].add([i], float(x), 'REPLACE')
    ob.parent = arm
    mod = ob.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    return ob


make_object('GullBody', body, 'GullBody')
make_object('GullFeathers', fe, 'GullFeathers')
print('verts body', len(body.v), 'tris', sum(len(f) - 2 for f in body.f))
print('verts feathers', len(fe.v), 'tris', sum(len(f) - 2 for f in fe.f))

# ============================================================ animation ===
REST = {pb.name: pb.bone.matrix_local.to_3x3() for pb in arm.pose.bones}
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
MIRROR = np.diag([-1.0, 1, 1])
CB = Matrix(C.tolist())


def rot(axis, deg):
    a = np.asarray(axis, float)
    a = a / np.linalg.norm(a)
    q = Quaternion(Vector(a), math.radians(deg))
    return np.array(q.to_matrix())


def Rx(d): return rot([1, 0, 0], d)
def Ry(d): return rot([0, 1, 0], d)
def Rz(d): return rot([0, 0, 1], d)


def bone_dir(name):
    h, t, _ = BONES[name]
    return G.unit(t - h)


def local_quat(name, R):
    """R: rotation in glTF armature axes, relative to the parent's posed
    frame -> the pose bone's local quaternion."""
    Rb = Matrix((C @ R @ C.T).tolist())
    M = REST[name]
    q = (M.inverted() @ Rb @ M).to_quaternion()
    return q


def wing(e, s, p, d):
    """Rotation for a left wing bone: twist p about its own axis d, then
    elevation e (tip up), then sweep s (tip back)."""
    return Ry(s) @ Rz(e) @ rot(d, p)


ACTIONS = []


def make_action(name, frames, fps, pose_fn, loop):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    step = 60 // fps
    for k in range(frames + 1):
        u = k / frames
        pose = pose_fn(u)
        for pb in arm.pose.bones:
            R = pose.get(pb.name)
            if R is None:
                if pb.name in HEAD_BONES and name not in HEAD_CLIPS:
                    continue
                R = np.eye(3)
            pb.rotation_quaternion = local_quat(pb.name, R)
            pb.keyframe_insert('rotation_quaternion', frame=1 + k * step)
            if pb.name.startswith('cov'):
                pb.scale = (pose.get('_scale', {}).get(pb.name, 1.0),) * 3
                pb.keyframe_insert('scale', frame=1 + k * step)
            if pb.name in pose.get('_loc', {}):
                t = np.asarray(pose['_loc'][pb.name])
                M = REST[pb.name]
                pb.location = M.inverted() @ Vector(C @ t)
                pb.keyframe_insert('location', frame=1 + k * step)
        for pb in arm.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
            pb.scale = (1, 1, 1)
    ACTIONS.append(dict(name=name, duration=frames / fps, loop=loop))
    return act


HEAD_BONES = {'neck', 'head', 'jaw', 'beak_grip'}
HEAD_CLIPS = {'reach', 'snap', 'call', 'look'}
LEFT_FEATHERS = [f['name'] for f in FEATHERS]


def mirror_pose(pose):
    """Copy every _L rotation to _R, mirrored."""
    for k in list(pose.keys()):
        if k.endswith('_L'):
            pose[k[:-2] + '_R'] = MIRROR @ pose[k] @ MIRROR
    sc = pose.get('_scale', {})
    for k in list(sc):
        if k.endswith('_L'):
            sc[k[:-2] + '_R'] = sc[k]
    return pose


def legs_tucked(pose, amount=1.0):
    pose['thigh_L'] = Rx(78 * amount)
    pose['tarsus_L'] = Rx(8 * amount)
    pose['foot_L'] = Rx(95 * amount) @ Rz(0)
    return pose


def legs_down(pose, fwd=10, spread=0.0):
    pose['thigh_L'] = Rx(-fwd) @ Rz(-4)
    pose['tarsus_L'] = Rx(-6)
    pose['foot_L'] = Rx(-10 - spread)
    return pose


def flap_pose(u, top=38, bot=-32, D=0.55, fold=1.0, twist=1.0, spread=1.2, slot=18,
              bob=0.008, pitch=0.0, sweep0=6):
    """One wingbeat, u in [0,1): 0 is the top of the stroke."""
    psi = u / D * 0.5 if u < D else 0.5 + (u - D) / (1 - D) * 0.5
    c = math.cos(2 * math.pi * psi)
    mid, amp = (top + bot) / 2, (top - bot) / 2
    up = math.sin(math.pi * min(max((psi - 0.5) / 0.5, 0), 1))       # 0..1 over the upstroke
    e_s = mid + amp * c
    e_f = 8 * math.cos(2 * math.pi * (psi - 0.08)) - 2
    e_h = 14 * math.cos(2 * math.pi * (psi - 0.15)) - 4
    pose = {}
    pose['upperarm_L'] = wing(e_s, sweep0 + 10 * up * fold, 0, bone_dir('upperarm_L'))
    pose['forearm_L'] = wing(e_f, -24 * up * fold, 6 * twist * math.sin(2 * math.pi * psi), bone_dir('forearm_L'))
    pose['hand_L'] = wing(e_h, 34 * up * fold, twist * (12 * math.sin(2 * math.pi * (psi - 0.05)) + 3), bone_dir('hand_L'))
    open_ = 0.5 + 0.5 * c
    for i in range(10):
        nm = f'prim{i + 1}_L'
        sp = (i - 9) * spread * (0.4 + 0.6 * open_)
        tw = slot * up * max(0, (i - 5) / 4)
        pose[nm] = Ry(sp) @ rot(FEATHERS[i]['dir'], tw)
    for i in range(10):
        pose[f'sec{i + 1}_L'] = Ry(-1.5 * up * (i / 9))
    pose['_loc'] = {'root': [0, -bob * math.cos(2 * math.pi * psi), 0]}
    pose['root'] = Rx(-pitch + 2.0 * math.sin(2 * math.pi * psi))
    pose['tail'] = Rx(1.5 * math.sin(2 * math.pi * psi + 1))
    return pose


def tail_fan(pose, deg, pitch=0.0, yaw=0.0):
    for f in TAIL:
        pose[f['name']] = Ry(-f['k'] * deg)
    pose['tail'] = pose.get('tail', np.eye(3)) @ Rx(pitch) @ Ry(yaw)
    return pose


def fly(u):
    p = flap_pose(u)
    legs_tucked(p)
    tail_fan(p, 0)
    return mirror_pose(p)


def carry(u):
    p = flap_pose(u, top=40, bot=-36, pitch=3, bob=0.010)
    legs_tucked(p)
    tail_fan(p, 4, pitch=-3)
    return mirror_pose(p)


def hover(u):
    p = flap_pose(u, top=55, bot=-42, D=0.52, fold=1.5, twist=2.0, spread=2.6, slot=24, bob=0.012,
                  pitch=20, sweep0=-2)
    legs_down(p, fwd=18)
    tail_fan(p, 15, pitch=-14 + 3 * math.sin(2 * math.pi * u))
    return mirror_pose(p)


def glide_pose(u, amt=1.0):
    s1 = math.sin(2 * math.pi * u)
    s2 = math.sin(4 * math.pi * u + 0.5)
    p = {}
    p['upperarm_L'] = wing(6 + 1.5 * s1, 4, 0, bone_dir('upperarm_L'))
    p['forearm_L'] = wing(-2 + 1.0 * s2, -6, 0, bone_dir('forearm_L'))
    p['hand_L'] = wing(-7 + 1.5 * math.sin(2 * math.pi * u + 1), 12, 2, bone_dir('hand_L'))
    for i in range(10):
        p[f'prim{i + 1}_L'] = Ry((i - 9) * 0.5)
    p['root'] = Rx(-3) @ Rz(1.5 * s1)
    p['_loc'] = {'root': [0, 0.002 * s2, 0]}
    legs_tucked(p)
    tail_fan(p, 5 + 2 * s2, pitch=1.5 * s1, yaw=2 * math.sin(2 * math.pi * u + 2))
    return p


def glide(u):
    return mirror_pose(glide_pose(u))


def blend_pose(a, b, t):
    """Slerp every rotation and lerp root location between two poses."""
    out = {}
    for k in set(a) | set(b):
        if k in ('_loc', '_scale'):
            continue
        qa = Matrix(a.get(k, np.eye(3)).tolist()).to_quaternion()
        qb = Matrix(b.get(k, np.eye(3)).tolist()).to_quaternion()
        out[k] = np.array(qa.slerp(qb, t).to_matrix())
    la = a.get('_loc', {}).get('root', [0, 0, 0])
    lb = b.get('_loc', {}).get('root', [0, 0, 0])
    out['_loc'] = {'root': list(np.array(la) * (1 - t) + np.array(lb) * t)}
    sa, sb = a.get('_scale', {}), b.get('_scale', {})
    out['_scale'] = {k: sa.get(k, 1.0) * (1 - t) + sb.get(k, 1.0) * t for k in set(sa) | set(sb)}
    return out


def brake_pose():
    p = {}
    p['upperarm_L'] = wing(26, -16, 0, bone_dir('upperarm_L'))
    p['forearm_L'] = wing(4, 2, -12, bone_dir('forearm_L'))
    p['hand_L'] = wing(-6, 6, -20, bone_dir('hand_L'))
    for i in range(10):
        p[f'prim{i + 1}_L'] = Ry((i - 9) * 2.6)
    p['root'] = Rx(-42)
    legs_down(p, fwd=35, spread=10)
    tail_fan(p, 26, pitch=-20)
    return p


def flare(u):
    t = u * u * (3 - 2 * u)
    p = blend_pose(glide_pose(0), brake_pose(), t)
    return mirror_pose(p)


# ---- head layer: neck, head and jaw only
def head_pose(neck=(0, 0), head=(0, 0), jaw=0.0, stretch=0.0):
    p = {'neck': Ry(neck[1]) @ Rx(neck[0]), 'head': Ry(head[1]) @ Rx(head[0]), 'jaw': Rx(jaw)}
    p['_loc'] = {'neck': [0, -0.2 * stretch, stretch]}
    return p


def ease(x):
    x = min(max(x, 0), 1)
    return x * x * (3 - 2 * x)


REACH = dict(neck=(18, 0), head=(-8, 0), jaw=27, stretch=0.022)


def reach(u):
    t = ease(u)
    return head_pose((REACH['neck'][0] * t, 0), (REACH['head'][0] * t, 0), REACH['jaw'] * ease(u * 1.4), REACH['stretch'] * t)


SNAP_HIT = 0.075


def snap(u):
    T = 0.36
    s = u * T
    jaw = REACH['jaw'] * (1 - ease(s / SNAP_HIT))
    lunge = math.exp(-((s - SNAP_HIT) / 0.03) ** 2)
    back = ease((s - SNAP_HIT) / (T - SNAP_HIT - 0.04))
    k = 1 - back
    return head_pose((REACH['neck'][0] * k + 4 * lunge, 0), (REACH['head'][0] * k - 6 * lunge, 0), jaw,
                     REACH['stretch'] * k + 0.006 * lunge)


CALL_SYL = [(0.08, 0.30), (0.46, 0.70)]   # "catch!" "catch!" (seconds)
CALL_T = 1.0


def call(u):
    s = u * CALL_T
    jaw, lift = 0.0, 0.0
    for (a, b) in CALL_SYL:
        if a - 0.04 <= s <= b + 0.06:
            x = (s - a + 0.04) / (b - a + 0.10)
            jaw = max(jaw, 30 * math.sin(math.pi * x) ** 0.7)
            lift = max(lift, math.sin(math.pi * x))
    env = ease(s / 0.08) * (1 - ease((s - 0.85) / 0.15))
    return head_pose((-8 * env - 6 * lift, 0), (-10 * lift + 4 * env, 0), jaw, 0.004 * env)


def look(u):
    a = 2 * math.pi * u
    return head_pose((1.5 * math.sin(a), 7 * math.sin(a) + 3 * math.sin(3 * a)), (2 * math.sin(2 * a + 1), 4 * math.sin(a + 0.4)), 0, 0)


def azimuth(d):
    return math.degrees(math.atan2(d[2], d[0]))


def fold_pose(k=1.0, breathe=0.0):
    """Wings folded along the body (k=1), primaries crossing over the tail.
    Each feather is turned back to lie along the folded arm."""
    s_up, s_fo, s_ha = 75 * k, -147 * k, 151 * k   # wrists in at the breast
    p = {}
    p['upperarm_L'] = wing(-8 * k, s_up, float(os.environ.get('TW', 30)) * k, bone_dir('upperarm_L'))
    p['_scale'] = {'covU_L': 1 - 0.12 * k, 'covF_L': 1 - 0.40 * k, 'covH_L': 1 - 0.70 * k}
    p['forearm_L'] = wing(4 * k, s_fo, 0, bone_dir('forearm_L'))
    p['hand_L'] = wing(-3 * k, s_ha, -6 * k, bone_dir('hand_L'))
    tot = {'upperarm': s_up, 'forearm': s_up + s_fo, 'hand': s_up + s_fo + s_ha}
    for i, f in enumerate(FEATHERS):
        az = azimuth(f['dir']) - tot[f['bone']]
        nm = f['name']
        target = -96 - (0.7 * i if nm.startswith('prim') else 0)
        if nm.startswith('sec'):
            target = -93 - 0.6 * (int(nm[3:]))
        if nm.startswith('ter'):
            target = -98
        corr = (az - target) * k
        p[nm + '_L'] = Ry(corr)
    return p


def perch(u):
    a = 2 * math.pi * u
    p = fold_pose(1.0)
    p['root'] = Rx(-8 + 0.6 * math.sin(a))
    p['_loc'] = {'root': [0, 0.0012 * math.sin(2 * a), 0]}
    p['thigh_L'] = Rx(8)
    p['tarsus_L'] = Rx(0)
    p['foot_L'] = Rx(0)
    tail_fan(p, -4, pitch=-6 + 0.8 * math.sin(a + 1))
    return mirror_pose(p)


def takeoff(u):
    """Leaving a perch: crouch, legs push, wings open high, first deep beat
    with the legs trailing (0.36 s)."""
    T1 = 0.35
    if u < T1:
        w = blend_pose(fold_pose(1.0), flap_pose(0.0, top=62, bot=-45), ease(u / T1))
    else:
        w = flap_pose((u - T1) / (1 - T1) * 0.55, top=62, bot=-45, fold=0.6, bob=0.0)
    crouch = math.sin(math.pi * min(u / 0.32, 1))
    push = ease((u - 0.22) / 0.2)
    trail = ease((u - 0.45) / 0.5)
    w['thigh_L'] = Rx(8 + 22 * crouch + 60 * trail)
    w['tarsus_L'] = Rx(-30 * crouch * (1 - push) + 8 * trail)
    w['foot_L'] = Rx(80 * trail)
    w['root'] = Rx(-8 + 14 * push - 10 * trail)
    w['_loc'] = {'root': [0, -0.018 * crouch * (1 - push) + 0.006 * push * (1 - trail), 0]}
    tail_fan(w, 12 * push, pitch=-10 * push)
    return mirror_pose(w)


def tuck(u):
    t = ease(u)
    w = blend_pose(glide_pose(0), fold_pose(0.55), t)
    legs_tucked(w)
    tail_fan(w, -3 * t)
    return mirror_pose(w)


make_action('fly', 22, 60, fly, True)
make_action('carry', 20, 60, carry, True)
make_action('hover', 18, 60, hover, True)
make_action('glide', 90, 30, glide, True)
make_action('flare', 42, 60, flare, False)
make_action('reach', 24, 60, reach, False)
make_action('snap', 22, 60, snap, False)
make_action('call', 60, 60, call, False)
make_action('look', 120, 30, look, True)
make_action('perch', 120, 30, perch, True)
make_action('tuck', 18, 60, tuck, False)
make_action('takeoff', 22, 60, takeoff, False)

arm.animation_data.action = None
for pb in arm.pose.bones:
    pb.rotation_quaternion = (1, 0, 0, 0)
    pb.location = (0, 0, 0)

meta = {
    'clips': {a['name']: {'duration': round(a['duration'], 4), 'loop': a['loop']} for a in ACTIONS},
    'headBones': sorted(HEAD_BONES), 'headClips': sorted(HEAD_CLIPS),
    'snapHit': SNAP_HIT, 'callSyllables': CALL_SYL,
    'wingspan': round(2 * max(abs(f['base'][0] + f['dir'][0] * f['length']) for f in FEATHERS), 3),
}
meta['clips']['snap']['hit'] = SNAP_HIT
json.dump(meta, open(os.path.join(OUT, 'gull-meta.json'), 'w'), indent=1)

bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'gull-raw.glb'), export_format='GLB', export_yup=True,
    export_animations=True, export_animation_mode='ACTIONS', export_skins=True,
    export_force_sampling=True, export_optimize_animation_size=False,
    export_materials='PLACEHOLDER', export_apply=False)
print('exported', meta)

"""The gull on Ilia's seagull mesh (SK_Mesh_Seagull.FBX): rig clean-up
(fbx_rig.py), clips authored here, glTF export with the clip meta.

Blender as a Python module:
  python build_fbx.py MESH.fbx OUTDIR            -> OUTDIR/gull-raw.glb, gull-meta.json
  python build_fbx.py MESH.fbx OUTDIR --pose perch 0.3   (Cycles stills of one pose)

Poses are written in glTF axes (x = the bird's left, y = up, z = forward),
each bone's rotation relative to its parent's posed frame. Left side only;
mirror_pose() copies it to the right.
"""
import bpy, math, json, os, sys
import numpy as np
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fbx_rig

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
SRC, OUT = args[0], args[1]
POSE = args[args.index('--pose') + 1:args.index('--pose') + 3] if '--pose' in args else None
os.makedirs(OUT, exist_ok=True)

arm, OBJS, K = fbx_rig.load(SRC, span=1.45)
scene = bpy.context.scene
scene.render.fps = 60          # clips are keyed at 60 fps; glTF export uses this
C = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)   # glTF -> Blender axes
REST = {pb.name: pb.bone.matrix_local.to_3x3() for pb in arm.pose.bones}
HEADPOS = {b.name: C.T @ np.array(b.head_local) for b in arm.data.bones}   # glTF axes
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
MIRROR = np.diag([-1.0, 1, 1])


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def rot(axis, deg):
    q = Quaternion(Vector(unit(axis)), math.radians(deg))
    return np.array(q.to_matrix())


def Rx(d): return rot([1, 0, 0], d)
def Ry(d): return rot([0, 1, 0], d)
def Rz(d): return rot([0, 0, 1], d)


def local_quat(name, R):
    Rb = Matrix((C @ R @ C.T).tolist())
    M = REST[name]
    return (M.inverted() @ Rb @ M).to_quaternion()


# wing bone axes (shoulder -> elbow -> wrist -> hand tip), glTF, left side
AX = {
    'upperarm_L': unit(HEADPOS['forearm_L'] - HEADPOS['upperarm_L']),
    'forearm_L': unit(HEADPOS['hand_L'] - HEADPOS['forearm_L']),
    'hand_L': unit(HEADPOS['primO_L'] - HEADPOS['hand_L']),
}


def wing(e, s, p, d):
    """Left wing bone: twist p about its axis d (leading edge down = +),
    then elevation e (tip up), then sweep s (tip back)."""
    return Ry(s) @ Rz(e) @ rot(d, p)


def ease(x):
    x = min(max(x, 0.0), 1.0)
    return x * x * (3 - 2 * x)


def mirror_pose(p):
    for k in list(p):
        if k.endswith('_L'):
            p[k[:-2] + '_R'] = MIRROR @ p[k] @ MIRROR
    return p


def blend_pose(a, b, t):
    out = {}
    for k in set(a) | set(b):
        if k.startswith('_'):
            continue
        qa = Matrix(a.get(k, np.eye(3)).tolist()).to_quaternion()
        qb = Matrix(b.get(k, np.eye(3)).tolist()).to_quaternion()
        out[k] = np.array(qa.slerp(qb, t).to_matrix())
    la = np.array(a.get('_loc', {}).get('root', [0, 0, 0]), float)
    lb = np.array(b.get('_loc', {}).get('root', [0, 0, 0]), float)
    out['_loc'] = {'root': list(la * (1 - t) + lb * t)}
    return out


# ---------------------------------------------------------------- body --
def legs_tucked(p, k=1.0):
    # thighs forward-up into the belly feathers, tarsi back, toes folded
    p['thigh_L'] = Rx(45 * k)
    p['shin_L'] = Rx(-75 * k)
    p['tarsus_L'] = Rx(120 * k)
    p['foot_L'] = Rx(55 * k)
    p['toeIn_L'] = Rz(-6 * k)
    p['toeOut_L'] = Rz(6 * k)
    return p


def legs_down(p, fwd=10, spread=0.0):
    p['thigh_L'] = Rx(-fwd)
    p['shin_L'] = Rx(-8)
    p['tarsus_L'] = Rx(10 + fwd * 0.5)
    p['foot_L'] = Rx(-20 - spread)
    p['toeIn_L'] = Rz(-8 - spread * 0.4)
    p['toeOut_L'] = Rz(8 + spread * 0.4)
    return p


def tail_fan(p, deg, pitch=0.0, yaw=0.0):
    p['tailO_L'] = Ry(-deg)
    p['tailI_L'] = Ry(-deg * 0.45)
    p['tail'] = p.get('tail', np.eye(3)) @ Rx(pitch) @ Ry(yaw)
    return p


def flap_pose(u, top=40, bot=-34, D=0.55, fold=1.0, twist=1.0, spread=1.0, bob=0.010,
              pitch=0.0, sweep0=4):
    """One wingbeat, u in [0,1): 0 = top of the stroke. Downstroke the
    longer part (D), wrist leads, hand lags; upstroke folds the hand back
    and the primaries open into slots."""
    psi = u / D * 0.5 if u < D else 0.5 + (u - D) / (1 - D) * 0.5
    c = math.cos(2 * math.pi * psi)
    mid, amp = (top + bot) / 2, (top - bot) / 2
    up = math.sin(math.pi * min(max((psi - 0.5) / 0.5, 0), 1))
    e_s = mid + amp * c
    e_f = 9 * math.cos(2 * math.pi * (psi - 0.08)) - 2
    e_h = 16 * math.cos(2 * math.pi * (psi - 0.16)) - 4
    p = {}
    p['clav_L'] = Rz(4 * c)
    p['upperarm_L'] = wing(e_s, sweep0 + 12 * up * fold, 0, AX['upperarm_L'])
    p['forearm_L'] = wing(e_f, -30 * up * fold, 6 * twist * math.sin(2 * math.pi * psi), AX['forearm_L'])
    p['hand_L'] = wing(e_h, 40 * up * fold, twist * (12 * math.sin(2 * math.pi * (psi - 0.05)) + 3), AX['hand_L'])
    p['primO_L'] = Ry(-1.5 * spread * up) @ rot(AX['hand_L'], 10 * up * twist)
    p['primI_L'] = Ry(1.0 * spread * up)
    p['secO_L'] = Ry(-3 * up)
    p['_loc'] = {'root': [0, -bob * c, 0]}
    p['root'] = Rx(-pitch + 2.0 * math.sin(2 * math.pi * psi))
    p['tail'] = Rx(2 * math.sin(2 * math.pi * psi + 1))
    p['neck'] = Rx(-1.5 * math.sin(2 * math.pi * psi + 0.6))
    return p


# the rest pose stands upright; in flight the body lies level
LEVEL = 0


def flight_body(p, extra=0.0):
    """Body level (nose down LEVEL+extra); the wings, horizontal in the rest
    pose, are pitched back up at the shoulder by the same amount."""
    p['root'] = Rx(LEVEL + extra) @ p.get('root', np.eye(3))
    p['clav_L'] = Rx(-(LEVEL + extra) * 0.92) @ p.get('clav_L', np.eye(3))
    return p


def fly(u):
    p = flight_body(flap_pose(u))
    legs_tucked(p)
    tail_fan(p, 2)
    return mirror_pose(p)


def carry(u):
    p = flight_body(flap_pose(u, top=44, bot=-38, bob=0.012), -4)
    legs_tucked(p)
    tail_fan(p, 6, pitch=-4)
    return mirror_pose(p)


def hover(u):
    p = flight_body(flap_pose(u, top=58, bot=-44, D=0.52, fold=1.4, twist=2.0, spread=2.0, bob=0.012,
                              sweep0=-4), -24)
    legs_down(p, fwd=10)
    tail_fan(p, 22, pitch=-16 + 3 * math.sin(2 * math.pi * u))
    return mirror_pose(p)


def glide_pose(u):
    s1 = math.sin(2 * math.pi * u)
    s2 = math.sin(4 * math.pi * u + 0.5)
    p = {}
    p['upperarm_L'] = wing(7 + 1.5 * s1, 3, 0, AX['upperarm_L'])
    p['forearm_L'] = wing(-2 + 1.0 * s2, -4, 0, AX['forearm_L'])
    p['hand_L'] = wing(-8 + 1.5 * math.sin(2 * math.pi * u + 1), 14, 2, AX['hand_L'])
    p['primO_L'] = Ry(2)
    p['root'] = Rx(-2) @ Rz(1.5 * s1)
    p['_loc'] = {'root': [0, 0.002 * s2, 0]}
    flight_body(p)
    legs_tucked(p)
    tail_fan(p, 4 + 2 * s2, pitch=1.5 * s1, yaw=2 * math.sin(2 * math.pi * u + 2))
    return p


def glide(u):
    return mirror_pose(glide_pose(u))


def brake_pose():
    p = {}
    p['upperarm_L'] = wing(28, -14, 0, AX['upperarm_L'])
    p['forearm_L'] = wing(4, 2, -12, AX['forearm_L'])
    p['hand_L'] = wing(-6, 8, -20, AX['hand_L'])
    p['primO_L'] = Ry(-6)
    p['primI_L'] = Ry(4)
    flight_body(p, -40)
    legs_down(p, fwd=30, spread=12)
    tail_fan(p, 26, pitch=-22)
    return p


def flare(u):
    return mirror_pose(blend_pose(glide_pose(0), brake_pose(), ease(u)))


# folded wing: upper arm back along the flank, forearm forward, hand back
FOLD = dict(up=(-25, 90, 0), fo=(6, -160, 0), ha=(8, 160, -8))


def fold_pose(k=1.0):
    e, s, t = FOLD['up']
    p = {'upperarm_L': wing(e * k, s * k, t * k, AX['upperarm_L'])}
    e, s, t = FOLD['fo']
    p['forearm_L'] = wing(e * k, s * k, t * k, AX['forearm_L'])
    e, s, t = FOLD['ha']
    p['hand_L'] = wing(e * k, s * k, t * k, AX['hand_L'])
    p['primO_L'] = Ry(FOLD.get('pO', 20) * k)
    p['primI_L'] = Ry(FOLD.get('pI', -20) * k)
    p['secO_L'] = Ry(FOLD.get('sO', 140) * k)
    p['secI_L'] = Ry(FOLD.get('sI', -30) * k)
    return p


def perch(u):
    a = 2 * math.pi * u
    p = fold_pose(1.0)
    p['root'] = Rx(-STAND + 2 + 0.6 * math.sin(a))
    p['tail'] = Rx(20)
    p['clav_L'] = Rx(STAND * 0.92)
    p['_loc'] = {'root': [0, 0.0012 * math.sin(2 * a), 0]}
    tail_fan(p, -12, pitch=4 + 0.8 * math.sin(a + 1))
    return mirror_pose(p)


def takeoff(u):
    T1 = 0.35
    if u < T1:
        w = blend_pose(fold_pose(1.0), flap_pose(0.0, top=64, bot=-46), ease(u / T1))
    else:
        w = flap_pose((u - T1) / (1 - T1) * 0.55, top=64, bot=-46, fold=0.6, bob=0.0)
    crouch = math.sin(math.pi * min(u / 0.32, 1))
    push = ease((u - 0.22) / 0.2)
    trail = ease((u - 0.45) / 0.5)
    w['root'] = Rx(-STAND * (1 - push) + 2 + 12 * trail)
    w['clav_L'] = Rx(STAND * 0.92 * (1 - push)) @ w.get('clav_L', np.eye(3))
    w['thigh_L'] = Rx(-30 * crouch + (-40) * trail)
    w['shin_L'] = Rx(-30 * crouch * (1 - push) - 60 * trail)
    w['tarsus_L'] = Rx(40 * crouch * (1 - push) + 110 * trail)
    w['foot_L'] = Rx(60 * trail)
    w['_loc'] = {'root': [0, -0.02 * crouch * (1 - push), 0]}
    tail_fan(w, 14 * push, pitch=-10 * push)
    return mirror_pose(w)


def tuck(u):
    t = ease(u)
    w = blend_pose(glide_pose(0), fold_pose(float(os.environ.get('TUCK', 0.85))), t)
    flight_body(w)
    legs_tucked(w)
    tail_fan(w, -2 * t)
    return mirror_pose(w)


# ---------------------------------------------------------------- head --
HEAD_BONES = {'neck', 'neck2', 'neck3', 'head', 'jaw', 'beak_grip', 'lidUp_L', 'lidLo_L', 'lidUp_R', 'lidLo_R'}
HEAD_CLIPS = {'reach', 'snap', 'call', 'look'}


def head_pose(neck=(0, 0), head=(0, 0), jaw=0.0, stretch=0.0, blink=0.0):
    """neck: (pitch down +, yaw left +) spread over the three neck bones."""
    p = {}
    for n, w in (('neck', 0.45), ('neck2', 0.3), ('neck3', 0.25)):
        p[n] = Ry(neck[1] * w) @ Rx(neck[0] * w - (stretch * 900 * (w - 0.33)))
    p['head'] = Ry(head[1]) @ Rx(head[0])
    p['jaw'] = Rx(jaw)
    if blink:
        p['lidUp_L'] = Rx(28 * blink)
        p['lidLo_L'] = Rx(-14 * blink)
        p['lidUp_R'] = Rx(28 * blink)
        p['lidLo_R'] = Rx(-14 * blink)
    return p


REACH = dict(neck=(26, 0), head=(-12, 0), jaw=28, stretch=0.02)
SNAP_HIT = 0.075
CALL_SYL = [(0.08, 0.30), (0.46, 0.70)]
CALL_T = 1.0


def reach(u):
    t = ease(u)
    return head_pose((REACH['neck'][0] * t, 0), (REACH['head'][0] * t, 0), REACH['jaw'] * ease(u * 1.4), REACH['stretch'] * t)


def snap(u):
    T = 0.36
    s = u * T
    jaw = REACH['jaw'] * (1 - ease(s / SNAP_HIT))
    lunge = math.exp(-((s - SNAP_HIT) / 0.03) ** 2)
    k = 1 - ease((s - SNAP_HIT) / (T - SNAP_HIT - 0.04))
    return head_pose((REACH['neck'][0] * k + 5 * lunge, 0), (REACH['head'][0] * k - 6 * lunge, 0), jaw,
                     REACH['stretch'] * k + 0.005 * lunge)


def call(u):
    s = u * CALL_T
    jaw, lift = 0.0, 0.0
    for (a, b) in CALL_SYL:
        if a - 0.04 <= s <= b + 0.06:
            x = (s - a + 0.04) / (b - a + 0.10)
            jaw = max(jaw, 32 * math.sin(math.pi * x) ** 0.7)
            lift = max(lift, math.sin(math.pi * x))
    env = ease(s / 0.08) * (1 - ease((s - 0.85) / 0.15))
    return head_pose((-10 * env - 8 * lift, 0), (-12 * lift + 5 * env, 0), jaw, 0.0)


def look(u):
    a = 2 * math.pi * u
    t = u * 4.0                                         # seconds
    blink = max(math.exp(-((t - 1.3) / 0.05) ** 2), math.exp(-((t - 3.35) / 0.05) ** 2))
    return head_pose((2 * math.sin(a), 9 * math.sin(a) + 3 * math.sin(3 * a)),
                     (3 * math.sin(2 * a + 1), 6 * math.sin(a + 0.4)), 0, 0, blink)


# ------------------------------------------------------------- actions --
ACTIONS = []


def apply_pose(pose, keyframe=None, head_layer=None):
    for pb in arm.pose.bones:
        R = pose.get(pb.name)
        if head_layer is not None and ((pb.name in HEAD_BONES) != head_layer):
            continue
        pb.rotation_quaternion = local_quat(pb.name, R if R is not None else np.eye(3))
        if keyframe is not None:
            pb.keyframe_insert('rotation_quaternion', frame=keyframe)
        if pb.name in pose.get('_loc', {}):
            t = np.asarray(pose['_loc'][pb.name])
            pb.location = REST[pb.name].inverted() @ Vector(C @ t)
            if keyframe is not None:
                pb.keyframe_insert('location', frame=keyframe)


def clear_pose():
    for pb in arm.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)


def rerest(pose):
    """Make a pose the new rest pose: meshes baked to it, bones re-seated."""
    global REST, HEADPOS
    apply_pose(pose)
    bpy.context.view_layer.update()
    for o in OBJS.values():
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier='Armature')
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.armature_apply(selected=False)
    # the grip point: just behind the hook, between the mandibles
    bpy.ops.object.mode_set(mode='EDIT')
    body = OBJS['GullBody'].data
    hook = min((v.co for v in body.vertices if abs(v.co.x) < 0.004), key=lambda c: c.y)
    g = arm.data.edit_bones['beak_grip']
    g.head = hook + Vector((0, 0.022, -0.004))
    g.tail = g.head + Vector((0, -0.01, 0))
    print('beak hook', tuple(round(x, 4) for x in hook))
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in OBJS.values():
        m = o.modifiers.new('Armature', 'ARMATURE')
        m.object = arm
    REST = {pb.name: pb.bone.matrix_local.to_3x3() for pb in arm.pose.bones}
    HEADPOS = {b.name: C.T @ np.array(b.head_local) for b in arm.data.bones}


# The FBX stands upright with the wings out flat. The rest pose here is level
# flight, like the module's previous gull: body level, wings level, head level.
STAND = 36
rerest({'root': Rx(STAND), 'clav_L': Rx(-STAND * 0.92), 'clav_R': Rx(-STAND * 0.92),
        'neck': Rx(-STAND * 0.45), 'neck2': Rx(-STAND * 0.3), 'neck3': Rx(-STAND * 0.25), 'tail': Rx(-24)})

def flatten_gape():
    """The lower jaw's feathered cheek in the FBX flares out sideways under
    the gape like a moustache: pull it in toward the beak and smooth it
    into the face."""
    import bmesh
    ob = OBJS['GullBody']
    names = {g.index: g.name for g in ob.vertex_groups}
    jw = {}
    for v in ob.data.vertices:
        jw[v.index] = sum(g.weight for g in v.groups if names[g.group] == 'jaw')
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    sel, k = [], {}
    for v in bm.verts:
        p = C.T @ np.array(v.co)
        w = jw[v.index]
        if w < 0.25 or abs(p[0]) < 0.006 or not (0.165 < p[2] < 0.222) or p[1] > 0.126:
            continue
        f = min(1.0, (w - 0.25) / 0.1) * min(1.0, (0.222 - p[2]) / 0.01) * min(1.0, (p[2] - 0.165) / 0.01)
        sel.append(v)
        k[v.index] = f
    for _ in range(4):
        bmesh.ops.smooth_vert(bm, verts=sel, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    # after the smoothing, so the unmoved border can't pull the flap back out
    gk = float(os.environ.get('GAPEK', 0.6))
    for v in sel:
        v.co.x *= 1 - gk * k[v.index]
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    print('gape verts', len(sel))
    if os.environ.get('GAPESTAT'):
        allp = np.array([C.T @ np.array(v.co) for v in ob.data.vertices])
        J = np.array([jw[i] for i in range(len(allp))])
        m = (J > 0.3) & (np.abs(allp[:, 0]) > 0.006)
        q = allp[m]
        print('jaw side verts', m.sum(), 'x', q[:,0].min(), q[:,0].max(), 'y', q[:,1].min(), q[:,1].max(), 'z', q[:,2].min(), q[:,2].max())
        for zz in np.arange(0.15, 0.27, 0.01):
            mm = m & (allp[:,2] >= zz) & (allp[:,2] < zz + 0.01)
            if mm.any():
                r = allp[mm]
                print('z %.2f n %4d |x|max %.4f y %.4f..%.4f' % (zz, mm.sum(), np.abs(r[:,0]).max(), r[:,1].min(), r[:,1].max()))


flatten_gape()
if os.environ.get('GAPEDBG'):
    ob = OBJS['GullBody']; names = {g.index: g.name for g in ob.vertex_groups}
    import collections
    hist = collections.Counter()
    for v in ob.data.vertices:
        p = C.T @ np.array(v.co)
        if 0.09 < p[1] < 0.12 and 0.17 < p[2] < 0.215 and abs(p[0]) > 0.012:
            gs = tuple(sorted((names[g.group], round(g.weight, 1)) for g in v.groups if g.weight > 0.05))
            hist[(round(p[2], 2), round(abs(p[0]), 3) // 0.004 * 0.004, gs)] += 1
    for k, c in sorted(hist.items())[:60]:
        print('G', k, c)
    sys.exit(0)

AX.update({
    'upperarm_L': unit(HEADPOS['forearm_L'] - HEADPOS['upperarm_L']),
    'forearm_L': unit(HEADPOS['hand_L'] - HEADPOS['forearm_L']),
    'hand_L': unit(HEADPOS['primO_L'] - HEADPOS['hand_L']),
})


def make_action(name, frames, fps, fn, loop):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    step = 60 // fps
    for k in range(frames + 1):
        apply_pose(fn(k / frames), keyframe=k * step, head_layer=name in HEAD_CLIPS)
        clear_pose()
    ACTIONS.append(dict(name=name, duration=frames / fps, loop=loop))


import paint_fbx
if not POSE and not os.environ.get('NOPAINT'):
    paint_fbx.paint(OBJS, C, OUT)

if os.environ.get('STATS'):
    import collections
    for n, o in OBJS.items():
        names = {g.index: g.name for g in o.vertex_groups}
        dom = collections.defaultdict(list)
        for v in o.data.vertices:
            if not v.groups: continue
            g = max(v.groups, key=lambda g: g.weight)
            dom[names[g.group]].append(C.T @ np.array(v.co))
        print('==', n)
        for k_, pts in sorted(dom.items()):
            pts = np.array(pts)
            print(f'{k_:10s} {len(pts):5d} min {np.round(pts.min(0),3)} max {np.round(pts.max(0),3)}')
    sys.exit(0)

if os.environ.get('STATS'):
    import collections
    for n, o in OBJS.items():
        names = {g.index: g.name for g in o.vertex_groups}
        dom = collections.defaultdict(list)
        for v in o.data.vertices:
            if not v.groups: continue
            g = max(v.groups, key=lambda g: g.weight)
            dom[names[g.group]].append(C.T @ np.array(v.co))
        print('==', n)
        for k_, pts in sorted(dom.items()):
            pts = np.array(pts)
            print(f'{k_:10s} {len(pts):5d} min {np.round(pts.min(0),3)} max {np.round(pts.max(0),3)}')
    sys.exit(0)

CLIPS = {
    'fly': (22, 60, fly, True), 'carry': (20, 60, carry, True), 'hover': (18, 60, hover, True),
    'glide': (90, 30, glide, True), 'flare': (42, 60, flare, False), 'reach': (24, 60, reach, False),
    'snap': (22, 60, snap, False), 'call': (60, 60, call, False), 'look': (120, 30, look, True),
    'perch': (120, 30, perch, True), 'tuck': (18, 60, tuck, False), 'takeoff': (22, 60, takeoff, False),
}

if os.environ.get('MEASURE'):
    # half-span of the posed bird (feathers + body), for the tuck and perch checks
    if os.environ.get('FOLD'):
        FOLD.update(json.loads(os.environ['FOLD']))
    for name, u in [('tuck', 1.0), ('perch', 0.0)]:
        apply_pose(CLIPS[name][2](u))
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        xs = []
        for o in OBJS.values():
            ev = o.evaluated_get(dg)
            xs += [abs(v.co.x) for v in ev.data.vertices]
        fx = [abs(v.co.x) for v in OBJS['GullFeathers'].evaluated_get(dg).data.vertices]
        fz = [v.co.z for v in OBJS['GullFeathers'].evaluated_get(dg).data.vertices]
        fo = OBJS['GullFeathers']; evd = fo.evaluated_get(dg).data
        gn = {g.index: g.name for g in fo.vertex_groups}
        top = sorted(range(len(evd.vertices)), key=lambda i: -abs(evd.vertices[i].co.x))[:6]
        print('  widest', [(gn[max(fo.data.vertices[i].groups, key=lambda g: g.weight).group], round(evd.vertices[i].co.x, 3), round(evd.vertices[i].co.z, 3)) for i in top])
        print('MEASURE', name, round(max(xs), 3), 'feathers', round(max(fx), 3), 'lowest', round(min(fz), 3))
        clear_pose()
    sys.exit(0)

if POSE:
    # stills of one pose, for checking deformation
    name, u = POSE[0], float(POSE[1])
    if os.environ.get('FOLD'):
        FOLD.update(json.loads(os.environ['FOLD']))
    pose = CLIPS[name][2](u) if name in CLIPS else (mirror_pose(fold_pose(u)) if name == 'fold' else {})
    apply_pose(pose)
    bpy.context.view_layer.update()
    for o in OBJS.values():
        mat = o.data.materials[0]
        mat.use_nodes = True
        b = mat.node_tree.nodes.get('Principled BSDF')
        b.inputs['Base Color'].default_value = {'GullBody': (0.8, 0.8, 0.8, 1), 'GullEyes': (0.9, 0.8, 0.2, 1), 'GullFeathers': (0.25, 0.25, 0.3, 1)}[o.name]
        pre = {'GullBody': 'body', 'GullEyes': 'eye', 'GullFeathers': 'feather'}[o.name]
        f = os.path.join(OUT, pre + '_color.png')
        if os.path.exists(f):
            t = mat.node_tree.nodes.new('ShaderNodeTexImage')
            t.image = bpy.data.images.load(f)
            mat.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
            if pre == 'feather':
                mat.node_tree.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 12
    scene.render.resolution_x, scene.render.resolution_y = 640, 420
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.6, 0.7, 0.8, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3
    scene.collection.objects.link(sun); sun.rotation_euler = (0.6, 0.2, 0.5)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
    # bird centre after posing
    import itertools
    dg = bpy.context.evaluated_depsgraph_get()
    ev = OBJS['GullBody'].evaluated_get(dg)
    pts = np.array([v.co[:] for v in ev.data.vertices])
    ctr = Vector(((pts.min(0) + pts.max(0)) / 2).tolist())
    views = {'side': (1.3, 0, 0.1), 'front': (0.05, -1.3, 0.2), 'top': (0.02, 0.1, 1.3), 'back': (0.5, 1.1, 0.4),
             'below': (0.1, -0.2, -1.3), 'q': (0.8, -0.8, 0.4)}
    only = os.environ.get('VIEWS')
    for n, d in views.items():
        if only and n not in only.split(','):
            continue
        cam.location = ctr + Vector(d)
        cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(OUT, f'p_{n}.png')
        bpy.ops.render.render(write_still=True)
    sys.exit(0)

for n, (f, fps, fn, loop) in CLIPS.items():
    make_action(n, f, fps, fn, loop)
arm.animation_data.action = None
clear_pose()

meta = {
    'clips': {a['name']: {'duration': round(a['duration'], 4), 'loop': a['loop']} for a in ACTIONS},
    'headBones': sorted(HEAD_BONES), 'headClips': sorted(HEAD_CLIPS),
    'snapHit': SNAP_HIT, 'callSyllables': CALL_SYL, 'wingspan': 1.45, 'source': 'SK_Mesh_Seagull.FBX', 'perchNeck': 0,
}
meta['clips']['snap']['hit'] = SNAP_HIT
json.dump(meta, open(os.path.join(OUT, 'gull-meta.json'), 'w'), indent=1)

bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'gull-raw.glb'), export_format='GLB', export_yup=True,
    export_animations=True, export_animation_mode='ACTIONS', export_skins=True,
    export_force_sampling=True, export_optimize_animation_size=False,
    export_materials='PLACEHOLDER', export_apply=False)
print('exported', meta)

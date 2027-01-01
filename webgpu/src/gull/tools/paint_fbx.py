"""Paints adult herring-gull textures onto the UV layout of Ilia's seagull
mesh (its own T_Seagull_* PNGs never reached the project). Each mesh is
rasterised in UV space with its rest-pose position, normal and bone
weights per texel, and the plumage is a function of those.

paint(objs, C, OUT) writes body_*, feather_*, eye_* (color, normal, orm).
"""
import math
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt

rng = np.random.default_rng(11)


def srgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255


WHITE = srgb('#ecebe6')
GREY = srgb('#8d98a3')
GREY_UNDER = srgb('#d6dade')
BLACK = srgb('#18181a')
YELLOW = srgb('#f0c53c')
BEAK_TIP = srgb('#f3dc8a')
RED = srgb('#d3341f')
PINK = srgb('#dda497')
PINK_DARK = srgb('#b97f74')
IRIS = srgb('#ece2a2')
RING = srgb('#e8722c')
CLAW = srgb('#3a3230')


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t, np.float32)[..., None]
    return a * (1 - t) + b * t


def to8(a):
    return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)


def normal_from_height(h, strength):
    gy, gx = np.gradient(h * strength)
    n = np.stack([-gx, gy, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def rasterise(ob, C, W, H, groups):
    """Per texel: position, normal (glTF axes, rest pose), the summed weight
    of each named group set, the polygon's UV island id, coverage."""
    me = ob.data
    me.calc_loop_triangles()
    uv = me.uv_layers.active.data
    names = {g.index: g.name for g in ob.vertex_groups}
    nv = len(me.vertices)
    P = np.array([C.T @ np.array(v.co) for v in me.vertices], np.float32)
    N = np.array([C.T @ np.array(v.normal) for v in me.vertices], np.float32)
    G = np.zeros((nv, len(groups)), np.float32)
    for v in me.vertices:
        for g in v.groups:
            n = names[g.group]
            for k, (gname, members) in enumerate(groups.items()):
                if any(n.startswith(m) for m in members):
                    G[v.index, k] += g.weight
    attr = np.concatenate([P, N, G], 1)
    A = attr.shape[1]
    out = np.zeros((H, W, A), np.float32)
    cov = np.zeros((H, W), bool)
    poly = np.full((H, W), -1, np.int32)
    for tri in me.loop_triangles:
        uvs = np.array([uv[l].uv[:] for l in tri.loops], np.float64) * [W, H]
        uvs[:, 1] = H - uvs[:, 1]
        x0, y0 = np.floor(uvs.min(0)).astype(int) - 1
        x1, y1 = np.ceil(uvs.max(0)).astype(int) + 1
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, W - 1), min(y1, H - 1)
        if x1 < x0 or y1 < y0:
            continue
        ys, xs = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        px, py = xs + 0.5, ys + 0.5
        (ax, ay), (bx, by), (cx, cy) = uvs
        d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-12:
            continue
        l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d
        l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d
        l3 = 1 - l1 - l2
        m = (l1 >= -0.02) & (l2 >= -0.02) & (l3 >= -0.02)
        if not m.any():
            continue
        va = attr[list(tri.vertices)]
        val = l1[..., None] * va[0] + l2[..., None] * va[1] + l3[..., None] * va[2]
        out[ys[m], xs[m]] = val[m]
        cov[ys[m], xs[m]] = True
        poly[ys[m], xs[m]] = tri.polygon_index
    # fill the gutters with the nearest covered texel, so mips don't bleed
    idx = distance_transform_edt(~cov, return_distances=False, return_indices=True)
    out = out[idx[0], idx[1]]
    n = out[..., 3:6]
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    return out, cov, poly


def streaks(H, W, s=(0.8, 2.6), seed=0):
    r = np.random.default_rng(seed)
    a = gaussian_filter(r.standard_normal((H, W)).astype(np.float32), s, mode='wrap')
    return a / (a.std() + 1e-6)


# ------------------------------------------------------------------ body --
def paint_body(ob, C, OUT, S=2048):
    groups = {
        'leg': ['tarsus', 'foot', 'toe'], 'shin': ['shin'],
        'wing': ['upperarm', 'forearm', 'hand', 'prim', 'sec'],
        'beak': ['beak'], 'jaw': ['jaw'], 'lid': ['lid'],
    }
    A, cov, _ = rasterise(ob, C, S, S, groups)
    P, N = A[..., 0:3], A[..., 3:6]
    leg, shin, wingw, beakw, jaww, lid = (A[..., 6 + k] for k in range(6))
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    ax = np.abs(x)
    ny = N[..., 1]
    noise = streaks(S, S, seed=1)
    fine = streaks(S, S, (0.6, 1.2), seed=2)

    col = np.broadcast_to(WHITE, (S, S, 3)).copy()
    # mantle: the back between the wings, grey, fading to the white rump,
    # neck and flanks
    mantle = smooth(0.0, 0.35, ny) * smooth(0.035, 0.06, y) * smooth(-0.10, -0.03, z) * (1 - smooth(0.09, 0.13, z))
    mantle *= (1 - smooth(0.10, 0.16, y))
    # wing membrane: grey on top, white below with a pale grey wash
    top = smooth(-0.15, 0.25, ny)
    wing = smooth(0.25, 0.6, wingw) * smooth(0.05, 0.08, ax)
    col = mix(col, GREY, np.maximum(mantle, wing * top) * 0.97)
    col = mix(col, GREY_UNDER, wing * (1 - top) * 0.35)
    # white leading edge of the arm (the marginal coverts), thin
    lead = wing * smooth(0.0, 1.0, (z - (0.08 + 0.22 * np.clip((ax - 0.06) / 0.36, 0, 1)) + 0.012) / 0.012) * top
    col = mix(col, WHITE * 0.97, np.clip(lead, 0, 1) * 0.6)
    # outer hand: the base of the black wingtip shows on the membrane
    col = mix(col, BLACK, wing * smooth(0.37, 0.42, ax) * top * 0.8)
    # soft streaking: feathers, a faint winter wash on the head and hind-neck
    head = smooth(0.11, 0.13, y) * smooth(0.12, 0.15, z)
    col *= (1 + 0.025 * noise + 0.012 * fine)[..., None]
    col = mix(col, srgb('#c9c4bc'), head * smooth(0.6, 2.4, noise) * 0.25)
    # eye ring on the skin around the eye
    for sgn, (c, eax, rad) in EYES.items():
        d = P - c
        r = np.linalg.norm(d - (d @ eax)[..., None] * eax, axis=-1)
        near = (np.sign(x) == sgn) * (np.abs(d @ eax) < rad * 1.5)
        ring = smooth(rad * 1.20, rad * 1.10, r) * near
        col = mix(col, srgb('#d9502a'), ring * 0.9)
        # inside the ring: the lid's wet edge, so no white shows
        col = mix(col, srgb('#7a3a26'), smooth(rad * 1.08, rad * 1.02, r) * near)
    # beak: yellow horn ahead of the feathering, red spot near the gonys,
    # paler tip; gape line darker
    horn = smooth(0.204, 0.212, z + 0.10 * (0.118 - y)) * smooth(0.3, 0.6, beakw + jaww)
    # the jaw flange tucked against the cheek stays feathered
    horn *= 1 - smooth(0.013, 0.017, ax) * smooth(0.216, 0.206, z)
    # the gape flange along each side of the beak's root is bare skin, not
    # feathers: yellow running into an orange corner
    gape = smooth(0.80, 0.92, jaww) * smooth(0.197, 0.203, z) * smooth(0.005, 0.008, ax) * (1 - smooth(0.011, 0.014, ax)) * (1 - smooth(0.207, 0.214, z + 0.10 * (0.118 - y)))
    horn = np.maximum(horn, gape)
    gonys = smooth(0.010, 0.002, np.linalg.norm((P - np.array([0.0, 0.101, 0.250])) * [0.8, 1.6, 0.7], axis=-1))
    bk = mix(np.broadcast_to(YELLOW, (S, S, 3)), BEAK_TIP, smooth(0.25, 0.268, z) * 0.6)
    bk = mix(bk, RED, gonys * smooth(0.3, 0.6, jaww))
    bk = mix(bk, srgb('#e88a2a'), gape * smooth(0.205, 0.19, z) * 0.8)
    bk *= (1 + 0.03 * fine)[..., None]
    col = mix(col, bk, horn)
    # legs and feet: pink, darker in the creases
    legm = np.clip(leg + shin * smooth(-0.025, -0.045, y), 0, 1)
    lg = mix(np.broadcast_to(PINK, (S, S, 3)), PINK_DARK, smooth(0.5, 2.0, -fine) * 0.6)
    col = mix(col, lg, smooth(0.35, 0.65, legm))

    # height: feather-tip ridges on the plumage, scutes on the legs
    hgt = 0.22 * fine + 0.10 * noise
    scutes = 0.5 + 0.5 * np.sin(P[..., 1] * 1400)
    hgt = hgt * (1 - legm) + legm * (0.5 * scutes + 0.2 * fine)
    hgt = hgt * (1 - horn) + horn * 0.1 * fine
    nrm = normal_from_height(gaussian_filter(hgt, 0.6), 0.16)
    rough = 0.82 - 0.40 * horn - 0.18 * smooth(0.35, 0.65, legm)
    occ = np.ones((S, S), np.float32)
    return col, nrm, rough, occ, cov


# -------------------------------------------------------------- feathers --
def paint_feathers(ob, C, OUT, S=2048):
    groups = {'prim': ['prim'], 'sec': ['sec', 'forearm', 'upperarm', 'clav'], 'tail': ['tail'], 'hand': ['hand']}
    A, cov, poly = rasterise(ob, C, S, S, groups)
    P = A[..., 0:3]
    me = ob.data
    uvl = me.uv_layers.active.data
    col = np.zeros((S, S, 4), np.float32)
    hgt = np.zeros((S, S), np.float32)
    # one card = one polygon island; find root and tip in UV from the 3D ends
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    uvk = bm.loops.layers.uv.active
    seen, islands = set(), []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, isl = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop()
            isl.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        islands.append(isl)
    names = {g.index: g.name for g in ob.vertex_groups}
    cards = []
    for isl in islands:
        verts = {l.vert.index: l for fc in isl for l in fc.loops}
        pts = np.array([C.T @ np.array(bm.verts[i].co) for i in verts])
        uvs = np.array([verts[i][uvk].uv[:] for i in verts])
        # dominant group of the card
        wsum = {}
        for i in verts:
            for g in me.vertices[i].groups:
                n = names[g.group]
                wsum[n] = wsum.get(n, 0) + g.weight
        dom = max(wsum, key=wsum.get)
        # root: the end nearest the body's centre line
        dist = np.abs(pts[:, 0]) * 1.0 + np.abs(np.minimum(pts[:, 2], 0)) * (1.6 if dom.startswith('tail') else 0.0)
        if dom.startswith('tail'):
            dist = -pts[:, 2]
        tip = np.argmax(dist if not dom.startswith('tail') else dist)
        if not dom.startswith(('tail',)):
            # wing feathers: the tip is farthest from the bone line, i.e.
            # toward the trailing edge or the wingtip
            c = pts.mean(0)
            tip = np.argmax(np.linalg.norm(pts - (c + np.array([0, 0, 0.3])), axis=1))
        root_uv = uvs[np.argmin(np.linalg.norm(uvs - uvs[tip], axis=1) * -1)]
        cards.append(dict(dom=dom, uv=uvs, tip_uv=uvs[tip], root_uv=root_uv, tip3=pts[tip], ctr=pts.mean(0),
                          span=np.abs(pts[:, 0]).max(), faces=[fc.index for fc in isl]))
    bm.free()
    prims = sorted([c for c in cards if c['dom'].startswith(('prim', 'hand')) and c['ctr'][0] > 0], key=lambda c: -c['span'])
    rank = {}
    for side in (1, -1):
        lst = sorted([c for c in cards if c['dom'].startswith(('prim', 'hand')) and np.sign(c['ctr'][0]) == side],
                     key=lambda c: -c['span'])
        for i, c in enumerate(lst):
            rank[id(c)] = i
    face_card = {}
    for c in cards:
        for fi in c['faces']:
            face_card[fi] = c
    yy, xx = np.mgrid[0:S, 0:S]
    noise = streaks(S, S, (0.5, 0.5), seed=5)
    for c in cards:
        sel = np.isin(poly, c['faces'])
        if not sel.any():
            continue
        tip = np.array([c['tip_uv'][0] * S, (1 - c['tip_uv'][1]) * S])
        uvp = np.stack([c['uv'][:, 0] * S, (1 - c['uv'][:, 1]) * S], 1)
        root = uvp[np.argmax(np.linalg.norm(uvp - tip, axis=1))]
        ax_ = tip - root
        L = np.linalg.norm(ax_) + 1e-6
        ax_ /= L
        pr = np.array([-ax_[1], ax_[0]])
        px, py = xx[sel] + 0.5, yy[sel] + 0.5
        rel = np.stack([px - root[0], py - root[1]], 1)
        t = rel @ ax_ / L                                    # 0 root .. 1 tip
        sv = rel @ pr
        half = np.max(np.abs((uvp - root) @ pr)) + 1e-6
        s = sv / half                                        # -1 .. 1 across
        dom = c['dom']
        if dom.startswith(('prim', 'hand')):
            i = rank.get(id(c), 5)
            base = GREY
            black_from = 0.62 - 0.07 * max(0, 5 - i) if i < 6 else 1.2
            colr = mix(np.broadcast_to(base, (len(t), 3)), BLACK, smooth(black_from - 0.03, black_from + 0.03, t))
            # white apical spot, larger mirror on the outer two
            colr = mix(colr, WHITE, smooth(0.93, 0.97, t) * (i < 7))
            if i < 2:
                m = smooth(0.06, 0.03, np.abs(t - (0.84 if i == 0 else 0.86)))
                colr = mix(colr, WHITE, m * smooth(0.95, 0.6, np.abs(s)))
            # grey tongue on the inner web
            colr = mix(colr, GREY, (s < -0.2) * smooth(black_from + 0.05, black_from + 0.18, t) * smooth(0.85, 0.75, t) * 0.6 * (i < 6))
        elif dom.startswith('tail'):
            colr = np.broadcast_to(WHITE * 1.03, (len(t), 3)).copy()
        else:
            colr = np.broadcast_to(GREY, (len(t), 3)).copy()
            colr = mix(colr, WHITE, smooth(0.80, 0.88, t))      # white trailing edge band
        # rachis, vane barbs, edge darkening
        rach = smooth(0.06, 0.0, np.abs(s)) * smooth(0.0, 0.1, t)
        colr = colr * (1 + 0.05 * rach[:, None])
        barbs = 0.5 + 0.5 * np.sin((t * L * 0.9 - np.abs(s) * half * 0.6) * 1.6)
        colr = colr * (1 + 0.02 * noise[sel][:, None] - 0.03 * smooth(0.75, 1.0, np.abs(s))[:, None])
        # rounded tip cut out of the card
        tipcut = smooth(1.0, 0.97, t + 0.35 * (np.abs(s) ** 2) * smooth(0.6, 1.0, t))
        alpha = tipcut * smooth(1.0, 0.94, np.abs(s))
        if dom.startswith('tail'):
            alpha = alpha * smooth(1.0, 0.80, np.abs(s)) * smooth(1.0, 0.90, t) + 0.0
            alpha = np.clip(alpha + 0.25 * noise[sel] * smooth(0.6, 1.0, np.abs(s)), 0, 1)
        col[sel, :3] = colr
        col[sel, 3] = alpha
        hgt[sel] = 0.5 * rach + 0.15 * barbs + 0.1 * noise[sel]
    # bleed colour into transparent texels
    a = col[..., 3:4]
    bc = gaussian_filter(col[..., :3] * a, (6, 6, 0))
    ba = gaussian_filter(a, (6, 6, 0))
    col[..., :3] = np.where(a > 0.5, col[..., :3], bc / np.maximum(ba, 1e-4))
    nrm = normal_from_height(gaussian_filter(hgt, 0.6), 1.5)
    rough = np.full((S, S), 0.78, np.float32)
    return col, nrm, rough


# ------------------------------------------------------------------- eyes --
def paint_eyes(ob, C, OUT, S=512):
    groups = {'toe': ['toe']}
    A, cov, _ = rasterise(ob, C, S, S, groups)
    P, N, toe = A[..., 0:3], A[..., 3:6], A[..., 6]
    col = np.zeros((S, S, 3), np.float32)
    hgt = np.zeros((S, S), np.float32)
    for sgn in (1, -1):
        c, axis, rad = EYES[sgn]
        d = P - c
        r = np.linalg.norm(d - (d @ axis)[..., None] * axis, axis=-1) / rad
        sel = (np.sign(P[..., 0]) == sgn) & (toe < 0.5)
        e = mix(np.broadcast_to(IRIS, (S, S, 3)), srgb('#c9a040'), smooth(0.45, 0.7, r) * 0.5)
        e = mix(e, BLACK * 0.4, smooth(0.25, 0.21, r))
        e = mix(e, srgb('#8a6a30'), smooth(0.90, 1.0, r) * 0.6)
        col = np.where(sel[..., None], e, col)
    col = np.where((toe > 0.5)[..., None], CLAW, col)
    nrm = np.zeros((S, S, 3), np.float32)
    nrm[..., 2] = 1
    rough = np.where(toe > 0.5, 0.55, 0.08).astype(np.float32)
    return col, nrm, rough


def save(OUT, prefix, col, nrm, rough, occ=None):
    mode = 'RGBA' if col.shape[-1] == 4 else 'RGB'
    Image.fromarray(to8(col), mode).save(f'{OUT}/{prefix}_color.png')
    Image.fromarray(to8(nrm * 0.5 + 0.5)).save(f'{OUT}/{prefix}_normal.png')
    o = np.ones_like(rough) if occ is None else occ
    Image.fromarray(to8(np.stack([o, rough, np.zeros_like(rough)], -1))).save(f'{OUT}/{prefix}_orm.png')


EYES = {}


def find_eyes(ob, C):
    names = {g.index: g.name for g in ob.vertex_groups}
    for sgn in (1, -1):
        pts, nrs = [], []
        for v in ob.data.vertices:
            if any(names[g.group].startswith('toe') and g.weight > 0.5 for g in v.groups):
                continue
            p = C.T @ np.array(v.co)
            if np.sign(p[0]) == sgn:
                pts.append(p)
                nrs.append(C.T @ np.array(v.normal))
        pts, nrs = np.array(pts), np.array(nrs)
        axis = np.array([sgn * 0.92, 0.08, 0.38])
        axis /= np.linalg.norm(axis)
        apex = pts[np.argmax(pts @ axis)]
        near = pts[(pts - apex) @ axis > -0.003]
        rad = np.max(np.linalg.norm((near - apex) - ((near - apex) @ axis)[:, None] * axis, axis=1))
        EYES[sgn] = (apex, axis, rad)
        print('eye', sgn, np.round(apex, 4), np.round(axis, 3), round(float(rad), 4))


def paint(objs, C, OUT):
    find_eyes(objs['GullEyes'], C)
    col, nrm, rough, occ, cov = paint_body(objs['GullBody'], C, OUT)
    save(OUT, 'body', col, nrm, rough, occ)
    col, nrm, rough = paint_feathers(objs['GullFeathers'], C, OUT)
    save(OUT, 'feather', col, nrm, rough)
    col, nrm, rough = paint_eyes(objs['GullEyes'], C, OUT)
    save(OUT, 'eye', col, nrm, rough)

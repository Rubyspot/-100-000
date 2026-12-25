"""The living room for headsets without passthrough: model, light, bake.

Runs in Blender's Python module: uv venv -p 3.13 v; uv pip install -p
v/bin/python bpy==5.3.1 pillow OpenEXR. The textures are Poly Haven's (CC0, 1k):
wood_floor, painted_plaster_wall, walnut_veneer, rough_linen and
poly_wool_herringbone, one folder each in $ROOM_TEXTURES (they are also at
huggingface.co/datasets/hanshuo123i/polyhaven-textures-1k).

  python make-room.py preview OUT.png [yaw pitch fov w h spp]
  python make-room.py bake OUTDIR NAME=SPP[@SEED] ...    raw bakes, OUTDIR/NAME-SEED.npy
      (several seeds of one name are averaged: a long bake in short pieces)
      light (the shell's light, 2048 x 1024), shine (the floor's reflections
      as seen from the player's head), things (the furniture, seen from
      there), round (the same, each point seen from right in front of it, for
      what the head can't see), paint (its own colours), facing (its normals),
      where (its places)
  python make-room.py export OUTDIR ASSETS   denoise them; room.glb, pictures

As used: facing=2, where=1, paint=8, light=40 with seeds 1 to 4, shine=48 and
round=24 with seeds 1 and 2, things=24 with seeds 1 to 3 (about 15 minutes on
4 cores). Then
`gltf-transform draco room.glb room.glb --quantize-position 14
--quantize-normal 8 --quantize-texcoord 14`.

Coordinates here are the opening's: x right, y up, the front wall at z = -2.2,
the player at the origin. Blender gets (x, -z, y).
"""
import math, os, sys, tempfile, time
import bpy
import numpy as np

TEX = os.environ.get('ROOM_TEXTURES', './room-textures').rstrip('/') + '/'
WORK = tempfile.mkdtemp() + '/'
HIGH, WALL, HALF, BACK = 2.75, 2.2, 2.6, 3.2
rng = np.random.default_rng(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------- materials ----------

def load(path, color=True):
    img = bpy.data.images.load(path, check_existing=True)
    if not color:
        img.colorspace_settings.name = 'Non-Color'
    return img

def material(name, color=(0.8, 0.8, 0.8), rough=0.6, tex=None, scale=1.0, gain=(1, 1, 1), gray=False, contrast=1.0, bump=None, bump_strength=0.2,
             translucent=0.0, emit=None, emit_strength=0.0, spec=0.5, sheen=0.0, coat=0.0, rot=0.0, light_only=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    if emit is not None:
        e = nt.nodes.new('ShaderNodeEmission')
        e.inputs['Color'].default_value = (*emit, 1); e.inputs['Strength'].default_value = emit_strength
        nt.links.new(e.outputs[0], out.inputs['Surface'])
        return m
    b = nt.nodes.new('ShaderNodeBsdfPrincipled')
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular IOR Level'].default_value = spec
    if sheen: b.inputs['Sheen Weight'].default_value = sheen
    if coat: b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = 0.25
    col = None
    if tex:
        uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'metres'
        mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (1 / scale, 1 / scale, 1); mp.inputs['Rotation'].default_value = (0, 0, rot)
        nt.links.new(uv.outputs[0], mp.inputs[0])
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = load(os.path.join(TEX, tex))
        nt.links.new(mp.outputs[0], t.inputs[0])
        col = t.outputs[0]
        if gray:
            g = nt.nodes.new('ShaderNodeRGBToBW'); nt.links.new(col, g.inputs[0]); col = g.outputs[0]
        if contrast != 1.0:
            # around the picture's own mean
            px = np.empty(len(t.image.pixels), np.float32); t.image.pixels.foreach_get(px)
            mean = px.reshape(-1, 4)[:, :3].mean(0)
            mean = np.where(mean <= 0.04045, mean / 12.92, ((mean + 0.055) / 1.055) ** 2.4)
            if gray: mean = np.repeat(mean @ [0.2126, 0.7152, 0.0722], 3)
            mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs['Factor'].default_value = contrast
            mx.inputs[6].default_value = (*mean, 1); nt.links.new(col, mx.inputs[7]); col = mx.outputs[2]
        ml = nt.nodes.new('ShaderNodeMix'); ml.data_type = 'RGBA'; ml.blend_type = 'MULTIPLY'; ml.inputs['Factor'].default_value = 1
        nt.links.new(col, ml.inputs[6]); ml.inputs[7].default_value = (*gain, 1); col = ml.outputs[2]
        nt.links.new(col, b.inputs['Base Color'])
        if bump:
            nm = nt.nodes.new('ShaderNodeTexImage'); nm.image = load(TEX + bump, False); nt.links.new(mp.outputs[0], nm.inputs[0])
            n = nt.nodes.new('ShaderNodeNormalMap'); n.uv_map = 'metres'; n.inputs['Strength'].default_value = bump_strength
            nt.links.new(nm.outputs[0], n.inputs['Color']); nt.links.new(n.outputs[0], b.inputs['Normal'])
    else:
        b.inputs['Base Color'].default_value = (*color, 1)
    surf = b.outputs[0]
    if translucent:
        tr = nt.nodes.new('ShaderNodeBsdfTranslucent')
        if col: nt.links.new(col, tr.inputs['Color'])
        else: tr.inputs['Color'].default_value = (*color, 1)
        mix = nt.nodes.new('ShaderNodeMixShader'); mix.inputs[0].default_value = translucent
        nt.links.new(surf, mix.inputs[1]); nt.links.new(tr.outputs[0], mix.inputs[2]); surf = mix.outputs[0]
    nt.links.new(surf, out.inputs['Surface'])
    return m

# ---------- geometry: every surface is a grid, with its own chart in metres ----------

class Part:
    """Points of a grid (n+1, m+1, 3), a material, how fine its picture is."""
    def __init__(self, p, mat, fine=1.0, smooth=True, flip=False, group='things', keep=True, tile=None):
        p = np.asarray(p, float)
        if flip: p = p[:, ::-1]
        self.p, self.mat, self.fine, self.smooth, self.group, self.keep = p, mat, fine, smooth, group, keep
        # chart: arc length along the middle lines
        a = np.linalg.norm(np.diff(p, axis=0), axis=2).mean(1); b = np.linalg.norm(np.diff(p, axis=1), axis=2).mean(0)
        self.s = np.concatenate([[0], np.cumsum(a)]); self.t = np.concatenate([[0], np.cumsum(b)])
        self.tile = tile  # offset in metres for the material's picture
        self.turned = False  # its faces are wound the other way round

    def face(self, way=None):
        """Turns its front outward, or toward `way`: a bake looks only at the front."""
        p = self.p; a, b, c, d = p[:-1, :-1], p[1:, :-1], p[1:, 1:], p[:-1, 1:]
        n = np.cross(c - a, d - b) / 2  # area and direction of each face
        m = (a + b + c + d) / 4 - p.reshape(-1, 3).mean(0)
        self.turned = float((n * (m if way is None else np.asarray(way))).sum()) < 0
        return self
parts = []
add = lambda *a, **k: (parts.append(Part(*a, **k)), parts[-1])[1]

def plane(o, u, v, n=1, m=1):
    o, u, v = map(np.asarray, (o, u, v))
    a, b = np.linspace(0, 1, n + 1)[:, None, None], np.linspace(0, 1, m + 1)[None, :, None]
    return o + a * u + b * v

def box(c, size, mat, bevel=0.004, fine=1.0, faces='xXyYzZ', keep=True):
    """A box with small round edges: six faces, each reaching round its edges."""
    c, h = np.asarray(c, float), np.asarray(size, float) / 2
    r = min(bevel, *(h * 0.9))
    for f in faces:
        ax = 'xyz'.index(f.lower()); s = 1 if f.isupper() else -1
        i, j = (ax + 1) % 3, (ax + 2) % 3
        def line(half):
            k = np.linspace(0, np.pi / 4, 3)
            edge = [(-half + r - r * math.sin(a), r - r * math.cos(a)) for a in k[::-1]]
            return np.array(edge + [(-x, d) for x, d in edge[::-1]])
        A, B = line(h[i]), line(h[j])
        p = np.zeros((len(A), len(B), 3))
        p[..., i] = A[:, None, 0]; p[..., j] = B[None, :, 0]
        p[..., ax] = s * (h[ax] - np.maximum(A[:, None, 1], B[None, :, 1]))
        add(p + c, mat, fine, flip=s < 0, keep=keep)

def lathe(c, profile, mat, n=28, fine=1.0, flip=False):
    prof = np.asarray(profile, float); a = np.linspace(0, 2 * np.pi, n + 1)
    p = np.stack([np.stack([np.cos(x) * prof[:, 0], prof[:, 1], np.sin(x) * prof[:, 0]], 1) for x in a])
    q = add(p + np.asarray(c), mat, fine).face()
    if flip: q.turned = not q.turned
    return q

def cushion(c, size, mat, turn=(0, 0, 0), puff=2.6, n=14, fine=1.0, seam=0.0, wob=0.0):
    """A soft box: front and back meet along a seam."""
    w, h, d = np.asarray(size, float) / 2
    u = np.linspace(-1, 1, n + 1)
    U, V = np.meshgrid(np.sin(u * np.pi / 2), np.sin(u * np.pi / 2), indexing='ij')
    z = (np.clip(1 - np.abs(U) ** puff, 0, 1) * np.clip(1 - np.abs(V) ** puff, 0, 1)) ** 0.42
    pull = 1 - 0.05 * (1 - np.abs(U) ** 2) * np.abs(V) ** 6
    pull2 = 1 - 0.05 * (1 - np.abs(V) ** 2) * np.abs(U) ** 6
    k = wob * (np.sin(U * 5 + V * 3 + rng.random() * 6) + np.sin(V * 7 - U * 2 + rng.random() * 6)) * z
    x, y, zt = (math.radians(a) for a in turn)
    R = np.array([[math.cos(y), 0, math.sin(y)], [0, 1, 0], [-math.sin(y), 0, math.cos(y)]]) @ np.array([[1, 0, 0], [0, math.cos(x), -math.sin(x)], [0, math.sin(x), math.cos(x)]]) @ np.array([[math.cos(zt), -math.sin(zt), 0], [math.sin(zt), math.cos(zt), 0], [0, 0, 1]])
    for s in (1, -1):
        p = np.stack([U * w * pull2, V * h * pull, s * (z * d + seam + k * d)], -1)
        add(p @ R.T + np.asarray(c), mat, fine, flip=s < 0)

def tube(path, radius, mat, n=8, fine=1.0):
    P = np.asarray(path, float); T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1)[:, None]
    ref = np.array([0.3, 0.1, 1.0]); N = np.cross(T, ref); N /= np.linalg.norm(N, axis=1)[:, None]; B = np.cross(T, N)
    a = np.linspace(0, 2 * np.pi, n + 1); r = np.broadcast_to(np.asarray(radius, float), (len(P),))
    p = np.stack([P + (np.cos(x) * N + np.sin(x) * B) * r[:, None] for x in a])
    return add(p, mat, fine).face()

# ---------- the room ----------

GREIGE = (0.92, 0.80, 0.68)
M = {}
def make_materials():
    M['wall'] = material('wall', tex='painted_plaster_wall/painted_plaster_wall_diff_1k.jpg', scale=2.6, gray=True, contrast=0.45, gain=tuple(1.12 * g for g in GREIGE), rough=0.9, spec=0.2)
    M['ceiling'] = material('ceiling', (0.72, 0.69, 0.64), 0.95, spec=0.1)
    M['floor'] = material('floor', tex='wood_floor/wood_floor_diff_1k.jpg', scale=2.0, rough=0.42, bump='wood_floor/wood_floor_nor_gl_1k.jpg', bump_strength=0.3)
    M['trim'] = material('trim', (0.62, 0.57, 0.51), 0.45)
    M['walnut'] = material('walnut', tex='walnut_veneer/walnut_veneer_diff_1k.jpg', scale=0.9, gain=(0.72, 0.62, 0.55), rough=0.38, bump='walnut_veneer/walnut_veneer_nor_gl_1k.jpg', bump_strength=0.15)
    M['walnut_h'] = material('walnut_h', tex='walnut_veneer/walnut_veneer_diff_1k.jpg', scale=0.9, gain=(0.72, 0.62, 0.55), rough=0.38, rot=math.pi / 2)
    M['dark'] = material('dark', (0.03, 0.028, 0.027), 0.35)
    M['brass'] = material('brass', (0.52, 0.33, 0.12), 0.3, spec=1.0)
    M['shade'] = material('shade', (0.86, 0.76, 0.62), 0.9, translucent=0.42, spec=0.1)
    M['clay'] = material('clay', (0.60, 0.50, 0.41), 0.55)
    M['pot'] = material('pot', (0.40, 0.33, 0.28), 0.7)
    M['soil'] = material('soil', (0.035, 0.024, 0.016), 0.95)
    M['leaf'] = material('leaf', (0.050, 0.118, 0.036), 0.36, translucent=0.22)
    M['leaf2'] = material('leaf2', (0.070, 0.150, 0.042), 0.36, translucent=0.22)
    M['stem'] = material('stem', (0.10, 0.17, 0.06), 0.5)
    M['sheer'] = material('sheer', tex='rough_linen/rough_linen_diff_1k.jpg', scale=0.5, gray=True, gain=(1.9, 1.84, 1.72), rough=0.95, translucent=0.62, spec=0.05)
    M['drape'] = material('drape', tex='poly_wool_herringbone/poly_wool_herringbone_diff_1k.jpg', scale=0.45, gray=True, gain=(1.45, 1.15, 0.95), rough=0.9, sheen=0.3, spec=0.1)
    M['sofa'] = material('sofa', tex='poly_wool_herringbone/poly_wool_herringbone_diff_1k.jpg', scale=0.35, gray=True, gain=(1.9, 1.72, 1.5), rough=0.95, sheen=0.4, spec=0.1, bump='poly_wool_herringbone/poly_wool_herringbone_nor_gl_1k.jpg', bump_strength=0.5)
    M['pillow'] = material('pillow', tex='rough_linen/rough_linen_diff_1k.jpg', scale=0.35, gray=True, gain=(0.95, 0.52, 0.22), rough=0.95, spec=0.1)
    M['pillow2'] = material('pillow2', tex='rough_linen/rough_linen_diff_1k.jpg', scale=0.35, gray=True, gain=(0.24, 0.44, 0.46), rough=0.95, spec=0.1)
    M['paper'] = material('paper', (0.80, 0.77, 0.70), 0.8)
    for i, c in enumerate([(0.46, 0.17, 0.09), (0.10, 0.20, 0.24), (0.62, 0.52, 0.36), (0.20, 0.16, 0.13)]):
        M[f'book{i}'] = material(f'book{i}', c, 0.6)
    M['art'] = material('art', tex=WORK + 'art.png', scale=1.0, rough=0.7)
    M['sky'] = material('sky', emit=(0.24, 0.44, 1.0), emit_strength=6.5)
    M['bulb'] = material('bulb', emit=(1.0, 0.56, 0.25), emit_strength=700)
    M['bulb2'] = material('bulb2', emit=(1.0, 0.58, 0.28), emit_strength=1000)

def make_art():
    """A small print: the sun over the sea, in three colours."""
    H, W = 900, 640
    y, x = np.mgrid[0:H, 0:W].astype(np.float32); y = 1 - y / H; x = x / W
    paper = np.array([0.83, 0.76, 0.64]); teal = np.array([0.08, 0.34, 0.38]); gold = np.array([0.88, 0.50, 0.14]); deep = np.array([0.05, 0.17, 0.22])
    img = np.broadcast_to(paper, (H, W, 3)).copy()
    sun = np.hypot((x - 0.5) * W / H, y - 0.56) < 0.165
    img[sun] = gold
    for i in range(7):
        top = 0.46 - i * 0.058 + 0.014 * np.sin(x * (8 + i) + i * 1.7) + 0.006 * np.sin(x * 23 + i)
        img[(y < top) & (y > top - 0.036)] = teal * (1 - i / 8) + deep * i / 8
    edge = (x < 0.09) | (x > 0.91) | (y < 0.075) | (y > 0.925)
    img[edge] = paper
    img *= (1 + 0.03 * rng.standard_normal((H, W, 1)))
    from PIL import Image
    Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(WORK + 'art.png')

def folds(z0, z1, y0, y1, x, waves, depth, mat, fine, seed, gather=0.35, n=8, front=False):
    """Cloth hanging from a rail along z (front: along x): folds that open downward."""
    k = np.random.default_rng(seed); m = int(waves * n); s = np.linspace(0, 1, m + 1)
    ph = np.cumsum(1 + 0.35 * k.standard_normal(m + 1)); ph = (ph - ph[0]) / (ph[-1] - ph[0]) * waves * 2 * np.pi
    amp = 1 + 0.3 * np.sin(s * 9 + k.random() * 6); lean = k.random(3) * 6
    ys = np.concatenate([[y1, y1 - 0.02], np.linspace(y1 - 0.10, y0 + 0.15, 9), [y0]])
    p = np.zeros((m + 1, len(ys), 3))
    for j, yy in enumerate(ys):
        f = (y1 - yy) / (y1 - y0)
        a = depth * (gather + (1 - gather) * min(1, f * 2.2)) * amp
        w = ph + 0.5 * f * np.sin(s * 5 + lean[0]) + 0.25 * f * np.sin(s * 11 + lean[1])
        p[:, j, 2] = z0 + (z1 - z0) * s + 0.012 * f * np.sin(w * 2 + 0.7) + 0.02 * f * np.sin(s * 3 + lean[2])
        p[:, j, 0] = x + a * np.sin(w) + 0.25 * a * np.sin(2 * w + 0.9)
        p[:, j, 1] = yy
    if front: p = p[..., [2, 1, 0]]
    add(p, mat, fine).face((0, 0, 1) if front else (-np.sign(x), 0, 0))

def leaf(base, out, length, width, rise, droop, mat, twist=0.0):
    """A stalk from the pot and a broad blade that bends over."""
    d = np.array([math.cos(out), 0, math.sin(out)]); side = np.array([-math.sin(out), 0, math.cos(out)])
    n = 12; s = np.linspace(0, 1, 15)
    a = math.radians(84) - np.linspace(0, 1, 15) * rise
    stalk = np.zeros((15, 3)); L = length * 1.15 / 14
    for i in range(1, 15): stalk[i] = stalk[i - 1] + L * (math.cos(a[i]) * d + math.sin(a[i]) * np.array([0, 1, 0]))
    tube(np.asarray(base) + stalk, np.linspace(0.008, 0.004, 15), M['stem'], 6, 0.6)
    at = np.asarray(base) + stalk[-1]; ang = a[-1]
    mid = [at]; dirs = []
    for i in range(n):
        ang -= droop / n * (0.6 + 0.8 * i / n)
        dirs.append(math.cos(ang) * d + math.sin(ang) * np.array([0, 1, 0]))
        mid.append(mid[-1] + dirs[-1] * length / n)
    mid = np.array(mid); dirs = np.array(dirs + [dirs[-1]])
    k = np.linspace(0, 1, n + 1); half = width / 2 * np.sin(np.pi * np.clip(k, 0.0, 1) ** 0.72) ** 0.75 * (1 - 0.15 * k); half[0] = 0.004; half[-1] = 0.001
    side = side * math.cos(twist) + np.array([0, 1, 0]) * math.sin(twist)
    v = np.linspace(-1, 1, 9); p = np.zeros((n + 1, 9, 3))
    for i in range(n + 1):
        up = np.cross(side, dirs[i]); up = -up if up[1] < 0 else up
        wave = 0.05 * width * np.sin(k[i] * 17 + v * 2) * np.abs(v) ** 1.5
        p[i] = mid[i] + np.outer(v * half[i], side) + np.outer(np.abs(v) * half[i] * 0.34 + wave, up)
    add(p, mat, 1.0).face(np.array([0, 1.6, 0]) - p.reshape(-1, 3).mean(0))  # the side the player sees

def furniture():
    # The window, in the front wall on the right: dusk behind glass bars, a
    # sheer, two drapes on a rail.
    z = -WALL; x0, x1 = 1.44, 2.32
    add(plane((x0, 0.10, z + 0.012), (x1 - x0, 0, 0), (0, 2.30, 0)), M['sky'], 0.05, keep=False)
    for xx in (x0 - 0.02, (x0 + x1) / 2, x1 + 0.02): box((xx, 1.25, z + 0.035), (0.055, 2.36, 0.05), M['trim'], keep=False)
    for y in (0.08, 0.95, 2.41): box(((x0 + x1) / 2, y, z + 0.035), (x1 - x0 + 0.08, 0.055, 0.05), M['trim'], keep=False)
    folds(1.33, 2.43, 0.012, 2.555, z + 0.115, 10, 0.026, M['sheer'], 1.0, 3, front=True)
    folds(1.17, 1.44, 0.012, 2.56, z + 0.165, 3.5, 0.050, M['drape'], 1.0, 4, n=10, front=True)
    folds(2.30, 2.565, 0.012, 2.56, z + 0.165, 3.5, 0.050, M['drape'], 1.0, 5, n=10, front=True)
    tube([(xx, 2.585, z + 0.13) for xx in np.linspace(1.09, 2.59, 6)], 0.011, M['brass'], 10, 0.7)
    lathe((1.085, 2.585, z + 0.13), [(0.0001, -0.022), (0.018, -0.014), (0.022, 0), (0.018, 0.014), (0.0001, 0.022)], M['brass'], 12, 0.7)
    # A small round table in the front left corner, with a lamp.
    lx, lz = -1.78, -1.84; top = 0.52
    lathe((lx, 0, lz), [(0.0001, 0), (0.150, 0), (0.150, 0.010), (0.030, 0.022), (0.014, 0.05), (0.014, 0.47), (0.05, 0.495), (0.0001, 0.496)], M['brass'], 28, 0.8)
    lathe((lx, 0, lz), [(0.0001, 0.494), (0.222, 0.494), (0.230, 0.499), (0.230, 0.514), (0.224, top), (0.12, top), (0.0001, top)], M['walnut'], 40, 1.2)
    lathe((lx, top, lz), [(0.0001, 0), (0.058, 0), (0.062, 0.006), (0.075, 0.03), (0.098, 0.075), (0.103, 0.115), (0.092, 0.160), (0.062, 0.196), (0.030, 0.214), (0.022, 0.222), (0.012, 0.226), (0.010, 0.285), (0.0001, 0.286)], M['clay'], 36, 1.4)
    lathe((lx, top + 0.232, lz), [(0.182, 0), (0.137, 0.235)], M['shade'], 40, 1.3)
    lathe((lx, top + 0.232, lz), [(0.179, 0.0), (0.134, 0.235)], M['shade'], 40, 0.5, flip=True)
    lathe((lx, top + 0.33, lz), [(0.0001, -0.03), (0.021, -0.021), (0.03, 0), (0.021, 0.021), (0.0001, 0.03)], M['bulb'], 12, 0.3)
    # Sideboard on the left wall.
    cx, z0, z1 = -2.37, -0.62, 0.98
    zc, w = (z0 + z1) / 2, z1 - z0
    box((cx, 0.415, zc), (0.43, 0.45, w), M['walnut'], 0.006, 1.0, 'zZ')
    box((cx, 0.415, zc), (0.43, 0.45, w), M['walnut'], 0.006, 0.35, 'X')
    box((cx, 0.415, zc), (0.43, 0.45, w), M['walnut'], 0.006, faces='xy', keep=False)
    box((cx, 0.652, zc), (0.46, 0.024, w + 0.03), M['walnut'], 0.004, 1.0, 'XYzZ')
    box((cx, 0.652, zc), (0.46, 0.024, w + 0.03), M['walnut'], 0.004, faces='y', keep=False)
    for i in range(3):
        box((cx + 0.222, 0.415, z0 + w * (i + 0.5) / 3), (0.018, 0.425, w / 3 - 0.008), M['walnut_h'], 0.003, 1.0)
        box((cx + 0.238, 0.52, z0 + w * (i + 0.5) / 3 + (0.18 if i < 2 else -0.18)), (0.014, 0.10, 0.012), M['brass'], 0.004, 0.9)
    for z in (z0 + 0.10, z1 - 0.10):
        for xx in (cx - 0.16, cx + 0.16): lathe((xx, 0, z), [(0.0001, 0), (0.011, 0), (0.016, 0.19), (0.0001, 0.19)], M['dark'], 12, 0.6)
    top = 0.664
    # Books, a bowl and a bottle.
    y = top
    for i, (h, d, l, r) in enumerate([(0.032, 0.205, 0.285, 0.05), (0.024, 0.19, 0.26, -0.12), (0.028, 0.165, 0.235, 0.16)]):
        book((cx + 0.01, y + h / 2, 0.42), (d, h, l), r, M[f'book{i}']); y += h
    lathe((cx + 0.01, y, 0.42), [(0.0001, 0), (0.032, 0), (0.036, 0.006), (0.066, 0.034), (0.074, 0.052), (0.071, 0.052), (0.060, 0.034), (0.030, 0.010), (0.0001, 0.008)], M['brass'], 28, 1.0)
    lathe((cx - 0.02, top, -0.42), [(0.0001, 0), (0.040, 0), (0.046, 0.01), (0.052, 0.09), (0.044, 0.17), (0.026, 0.215), (0.024, 0.25), (0.030, 0.262), (0.024, 0.262), (0.019, 0.25), (0.0001, 0.20)], M['dark'], 28, 1.0)
    # The print above it.
    az, ay, aw, ah = 0.10, 1.58, 0.62, 0.87
    fx = -HALF + 0.018
    for dz in (-aw / 2 - 0.009, aw / 2 + 0.009): box((fx, ay, az + dz), (0.034, ah + 0.036, 0.018), M['dark'], 0.002, 0.8)
    for dy in (-ah / 2 - 0.009, ah / 2 + 0.009): box((fx, ay + dy, az), (0.034, 0.018, aw), M['dark'], 0.002, 0.8)
    a = add(plane((-HALF + 0.022, ay - ah / 2, az + aw / 2), (0, 0, -aw), (0, ah, 0), 1, 1), M['art'], 1.6)
    a.art = True
    # A door in the right wall.
    dz, dw, dh = 1.35, 0.86, 2.06
    x = HALF
    box((x - 0.012, dh / 2, dz), (0.024, dh, dw), M['trim'], 0.003, 0.5, 'xyYzZ')
    for y, h in ((0.52, 0.72), (1.47, 0.92)): box((x - 0.024, y, dz), (0.014, h, dw - 0.24), M['trim'], 0.006, 0.5, 'xyYzZ')
    for s in (-1, 1): box((x - 0.018, dh / 2, dz + s * (dw / 2 + 0.035)), (0.036, dh, 0.07), M['trim'], 0.004, 0.5, 'xzZ')
    box((x - 0.018, dh + 0.035, dz), (0.036, 0.07, dw + 0.14), M['trim'], 0.004, 0.5, 'xyYzZ')
    tube([(x - 0.03, 1.02, dz + 0.36), (x - 0.055, 1.02, dz + 0.36), (x - 0.062, 1.02, dz + 0.352), (x - 0.062, 1.02, dz + 0.30), (x - 0.062, 1.02, dz + 0.245)], 0.0085, M['brass'], 10, 1.0)
    # The plant between the two.
    px, pz = -2.24, -1.16
    lathe((px, 0, pz), [(0.0001, 0.004), (0.125, 0.004), (0.135, 0.02), (0.168, 0.30), (0.174, 0.335), (0.160, 0.335), (0.153, 0.30), (0.150, 0.285)], M['pot'], 36, 0.9)
    lathe((px, 0.285, pz), [(0.152, 0), (0.09, 0.012), (0.0001, 0.018)], M['soil'], 24, 0.6)
    k = np.random.default_rng(12)
    for i, (o, l, w_, r, d) in enumerate([(20, 0.50, 0.20, 0.30, 1.0), (75, 0.44, 0.19, 0.55, 1.3), (-30, 0.52, 0.21, 0.42, 1.2), (150, 0.40, 0.17, 0.10, 0.8), (48, 0.60, 0.22, 0.12, 0.9), (-70, 0.42, 0.18, 0.18, 0.9), (110, 0.55, 0.20, 0.22, 0.7), (5, 0.38, 0.17, 0.85, 1.5), (62, 0.36, 0.16, 0.98, 1.4), (215, 0.40, 0.17, 0.02, 0.45), (-8, 0.62, 0.21, 0.05, 0.75)]):
        o = math.radians(o) + 0.15 * k.standard_normal(); b = (px + 0.045 * math.cos(o), 0.29, pz + 0.045 * math.sin(o))
        leaf(b, o, l, w_, r, d, M['leaf'] if i % 3 else M['leaf2'], 0.35 * k.standard_normal())
    # Sofa and floor lamp behind the player.
    sx, sz = -0.45, 2.72
    box((sx, 0.235, sz), (2.05, 0.17, 0.84), M['sofa'], 0.03, 0.4, 'xXyz')
    for s in (-1, 1):
        cushion((sx + s * 1.03, 0.36, sz), (0.17, 0.50, 0.88), M['sofa'], puff=9, n=10, fine=0.4)
        for dz in (-0.34, 0.34): lathe((sx + s * 0.92, 0, sz + dz), [(0.0001, 0), (0.014, 0), (0.02, 0.15), (0.0001, 0.15)], M['dark'], 10, 0.4)
        cushion((sx + s * 0.475, 0.385, sz - 0.03), (0.93, 0.70, 0.17), M['sofa'], (90, 0, 0), 7, 14, 0.45, wob=0.05)
        cushion((sx + s * 0.475, 0.66, sz + 0.30), (0.93, 0.50, 0.20), M['sofa'], (12, 0, 0), 5, 14, 0.45, wob=0.05)
    box((sx, 0.52, sz + 0.40), (2.05, 0.62, 0.12), M['sofa'], 0.03, 0.35, 'xXYzZ')
    cushion((sx - 0.70, 0.66, sz + 0.12), (0.44, 0.44, 0.17), M['pillow'], (18, 12, 8), 2.4, 12, 0.9, wob=0.06)
    cushion((sx + 0.72, 0.65, sz + 0.13), (0.42, 0.42, 0.16), M['pillow2'], (18, -14, -6), 2.4, 12, 0.9, wob=0.06)
    fxx, fz = 1.38, 2.72
    lathe((fxx, 0, fz), [(0.0001, 0), (0.135, 0), (0.135, 0.012), (0.02, 0.022), (0.009, 0.03), (0.009, 1.42), (0.0001, 1.42)], M['dark'], 24, 0.6)
    lathe((fxx, 1.34, fz), [(0.225, 0), (0.180, 0.27)], M['shade'], 40, 0.7)
    lathe((fxx, 1.34, fz), [(0.222, 0), (0.177, 0.27)], M['shade'], 40, 0.3, flip=True)
    lathe((fxx, 1.47, fz), [(0.0001, -0.035), (0.025, -0.025), (0.035, 0), (0.025, 0.025), (0.0001, 0.035)], M['bulb2'], 12, 0.3)
    # Skirting boards, broken at the window and the door.
    h, t = 0.095, 0.014
    box(((-HALF + 1.42) / 2, h / 2, -WALL + t / 2), (HALF + 1.42, h, t), M['trim'], 0.003, 0.8, 'YZ')
    box((0, h / 2, BACK - t / 2), (2 * HALF, h, t), M['trim'], 0.003, 0.4, 'Yz')
    box((-HALF + t / 2, h / 2, (BACK - WALL) / 2), (t, h, WALL + BACK), M['trim'], 0.003, 0.6, 'YX')
    a, b = dz - dw / 2 - 0.07, dz + dw / 2 + 0.07
    box((HALF - t / 2, h / 2, (a - WALL) / 2), (t, h, a + WALL), M['trim'], 0.003, 0.6, 'Yx')
    box((HALF - t / 2, h / 2, (b + BACK) / 2), (t, h, BACK - b), M['trim'], 0.003, 0.5, 'Yx')

def book(c, size, turn, mat):
    n0 = len(parts); box(c, size, mat, 0.002, 1.2)
    d, h, l = size
    box((c[0] + 0.004, c[1], c[2]), (d - 0.002, h - 0.007, l - 0.008), M['paper'], 0.001, 1.2, 'XzZ')
    ca, sa = math.cos(turn), math.sin(turn); C = np.asarray(c)
    for q in parts[n0:]:
        v = q.p - C; q.p = np.stack([v[..., 0] * ca + v[..., 2] * sa, v[..., 1], -v[..., 0] * sa + v[..., 2] * ca], -1) + C

# The room itself: six planes, seen from inside. (name, corner, u, v, material)
SHELL = [
    ('floor', (-HALF, 0, BACK), (2 * HALF, 0, 0), (0, 0, -(WALL + BACK)), 'floor'),
    ('front', (-HALF, 0, -WALL), (2 * HALF, 0, 0), (0, HIGH, 0), 'wall'),
    ('left', (-HALF, 0, BACK), (0, 0, -(WALL + BACK)), (0, HIGH, 0), 'wall'),
    ('right', (HALF, 0, -WALL), (0, 0, WALL + BACK), (0, HIGH, 0), 'wall'),
    ('back', (HALF, 0, BACK), (-2 * HALF, 0, 0), (0, HIGH, 0), 'wall'),
    ('ceiling', (-HALF, HIGH, -WALL), (2 * HALF, 0, 0), (0, 0, WALL + BACK), 'ceiling'),
]

# ---------- to Blender ----------

B = lambda p: np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)

def mesh_object(name, pieces):
    """pieces: [(grid points, chart uv (n,m,2) 0..1, metres uv, material, smooth)]"""
    V, F, U, W, K, mats = [], [], [], [], [], []
    base = 0
    for p, chart, metres, mat, turned in pieces:
        n, m = p.shape[0] - 1, p.shape[1] - 1
        V.append(B(p).reshape(-1, 3)); idx = np.arange((n + 1) * (m + 1)).reshape(n + 1, m + 1) + base
        q = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], -1).reshape(-1, 4)
        if turned: q = q[:, ::-1]
        F.append(q); c = chart.reshape(-1, 2); w = metres.reshape(-1, 2)
        U.append(c[(q - base).reshape(-1)]); W.append(w[(q - base).reshape(-1)])
        if mat not in mats: mats.append(mat)
        K.append(np.full(len(q), mats.index(mat))); base += (n + 1) * (m + 1)
    V, F = np.concatenate(V), np.concatenate(F)
    me = bpy.data.meshes.new(name); me.from_pydata(V.tolist(), [], F.tolist())
    a = me.uv_layers.new(name='chart'); a.data.foreach_set('uv', np.concatenate(U).astype(np.float32).ravel())
    b = me.uv_layers.new(name='metres'); b.data.foreach_set('uv', np.concatenate(W).astype(np.float32).ravel())
    for mt in mats: me.materials.append(mt)
    me.polygons.foreach_set('material_index', np.concatenate(K).astype(np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
    me.update()
    ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob)
    return ob

def pack(sizes, wide, high, gap):
    """Shelves by height, on a wide x high sheet. Returns places or None."""
    order = sorted(range(len(sizes)), key=lambda i: -sizes[i][1]); at = [None] * len(sizes)
    shelves = []; y = gap
    for i in order:
        w, h = sizes[i]
        for s in shelves:
            if h <= s[1] and s[2] + w + gap <= wide: at[i] = (s[2], s[0]); s[2] += w + gap; break
        else:
            if y + h + gap > high or w + 2 * gap > wide: return None
            shelves.append([y, h, gap + w + gap]); at[i] = (gap, y); y += h + gap
    return at

LIGHT = (2048, 1024)
SHEET = (4096, 2048)   # the furniture's own colours; its light is baked at half that
charts = []            # where each piece lies on it: x0, y0, x1, y1 in pixels, y up
def build():
    make_art(); make_materials(); furniture()
    # The shell, in the light map's own layout (pixels on 2048 x 1024).
    K = 144; layout = {'floor': (4, 4, K, 0), 'front': (762, 4, K, 0), 'left': (762, 408, K, 0), 'right': (1548, 4, K, 1), 'back': (4, 790, 72, 0), 'ceiling': (384, 790, 38, 0)}
    shell = []; rects = {}
    for name, o, u, v, mat in SHELL:
        x, y, k, turned = layout[name]; lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        n, m = max(1, int(lu * 2)), max(1, int(lv * 2)); p = plane(o, u, v, n, m)
        a, b = np.meshgrid(np.linspace(0, lu, n + 1), np.linspace(0, lv, m + 1), indexing='ij')
        c = np.stack([x + b * k, y + a * k], -1) if turned else np.stack([x + a * k, y + b * k], -1)
        rects[name] = [float(x), float(y), float(lu * k), float(lv * k), turned]
        shell.append((p, c / np.array(LIGHT), np.stack([a, b], -1), M[mat], False))
    ground, walls = mesh_object('floor', shell[:1]), mesh_object('walls', shell[1:])
    # The things.
    kept = [q for q in parts if q.keep]
    lo, hi = 100.0, 1200.0
    for _ in range(18):
        mid = (lo + hi) / 2; sizes = []
        for q in kept:
            w, h = q.s[-1] * mid * q.fine, q.t[-1] * mid * q.fine; q.turn = h > w
            sizes.append((max(h, w) + 1, min(h, w) + 1))
        at = pack(sizes, *SHEET, 6)
        if at: lo, best = mid, (at, [q.turn for q in kept])
        else: hi = mid
    print('things: %d charts, %.0f pixels a metre' % (len(kept), lo))
    pieces, hidden = [], []
    for q, place, turned in zip(kept, *best):
        a, b = np.meshgrid(q.s, q.t, indexing='ij'); k = lo * q.fine
        c = np.stack([b, a] if turned else [a, b], -1) * k + np.array(place) + 0.5
        charts.append((*c.reshape(-1, 2).min(0), *c.reshape(-1, 2).max(0)))
        metres = np.stack([a, b], -1) + (np.array(q.tile) if q.tile else np.array([rng.random(), rng.random()]) * 3)
        if hasattr(q, 'art'): metres = np.stack([a / q.s[-1], b / q.t[-1]], -1)
        pieces.append((q.p, c / np.array(SHEET), metres, q.mat, q.turned))
    things = mesh_object('things', pieces)
    for q in parts:
        if not q.keep:
            a, b = np.meshgrid(q.s, q.t, indexing='ij'); g = np.stack([a, b], -1); hidden.append((q.p, g * 0, g, q.mat, q.turned))
    lights = mesh_object('lights', hidden)
    print('things %d faces' % len(things.data.polygons))
    return ground, walls, things, lights, rects

def settings(spp, bounces=7):
    scene.render.engine = 'CYCLES'
    c = scene.cycles
    c.device = 'CPU'; c.samples = spp; c.use_adaptive_sampling = False
    c.max_bounces = bounces; c.diffuse_bounces = bounces; c.glossy_bounces = 3; c.transmission_bounces = 4
    c.sample_clamp_indirect = 4.0; c.caustics_reflective = False; c.caustics_refractive = False
    scene.render.threads_mode = 'AUTO'
    w = bpy.data.worlds.new('dark'); scene.world = w; w.use_nodes = True
    for n in w.node_tree.nodes:
        if n.type == 'BACKGROUND': n.inputs[0].default_value = (0, 0, 0, 1)
    scene.view_settings.view_transform = 'Raw'

def pixels(path):
    img = bpy.data.images.load(path); a = np.empty(len(img.pixels), np.float32); img.pixels.foreach_get(a)
    w, h = img.size; bpy.data.images.remove(img)
    return a.reshape(h, w, -1)[::-1, :, :3]

srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-6) ** (1 / 2.4) - 0.055)
EXPOSE = 1.0
tone = lambda c: 1 - np.exp(-np.maximum(c, 0) * EXPOSE)

def camera(yaw, pitch, fov, eye=(0, 1.6, 0)):
    cam = bpy.data.cameras.new('eye'); ob = bpy.data.objects.new('eye', cam); scene.collection.objects.link(ob); scene.camera = ob
    ob.location = (eye[0], -eye[2], eye[1]); ob.rotation_euler = (math.radians(90 + pitch), 0, math.radians(yaw))
    cam.sensor_fit = 'VERTICAL'; cam.angle = math.radians(fov); cam.clip_start = 0.02
    return ob

def bake(name, spp, ground, walls, things, rects, seed=1):
    """One raw picture, rows from the top."""
    settings(spp); scene.cycles.seed = seed
    if name in ('light', 'shine'):
        # The small bumps are the pictures' business; here they are only noise.
        for m in (M['floor'], M['wall']):
            for n in m.node_tree.nodes:
                if n.type == 'NORMAL_MAP': n.inputs['Strength'].default_value = 0
    obs, size, kind, passes, seen = {
        'light': ([ground, walls], LIGHT, 'DIFFUSE', {'DIRECT', 'INDIRECT'}, 'ABOVE_SURFACE'),
        'shine': ([ground], LIGHT, 'GLOSSY', {'DIRECT', 'INDIRECT', 'COLOR'}, 'ACTIVE_CAMERA'),
        'things': ([things], (SHEET[0] // 2, SHEET[1] // 2), 'COMBINED', {'DIRECT', 'INDIRECT', 'DIFFUSE', 'GLOSSY', 'TRANSMISSION', 'EMIT'}, 'ACTIVE_CAMERA'),
        'round': ([things], (SHEET[0] // 2, SHEET[1] // 2), 'COMBINED', {'DIRECT', 'INDIRECT', 'DIFFUSE', 'GLOSSY', 'TRANSMISSION', 'EMIT'}, 'ABOVE_SURFACE'),
        'where': ([things], (SHEET[0] // 2, SHEET[1] // 2), 'POSITION', set(), 'ABOVE_SURFACE'),
        'paint': ([things], SHEET, 'DIFFUSE', {'COLOR'}, 'ABOVE_SURFACE'),
        'facing': ([things], SHEET, 'NORMAL', set(), 'ABOVE_SURFACE'),
    }[name]
    img = bpy.data.images.new(name, *size, alpha=False, float_buffer=True, is_data=True)
    for ob in obs:
        for m in ob.data.materials:
            nt = m.node_tree; t = nt.nodes.get('bake') or nt.nodes.new('ShaderNodeTexImage'); t.name = 'bake'; t.image = img
            for n in nt.nodes: n.select = False
            t.select = True; nt.nodes.active = t
    b = scene.render.bake
    b.view_from = seen; b.use_clear = False; b.margin = 4; b.margin_type = 'EXTEND'; b.target = 'IMAGE_TEXTURES'
    b.normal_space = 'OBJECT'
    for ob in obs:
        bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
        ob.data.uv_layers.active = ob.data.uv_layers['chart']
        bpy.ops.object.bake(type=kind, pass_filter=passes, uv_layer='chart', use_clear=False, margin=4, margin_type='EXTEND', target='IMAGE_TEXTURES', save_mode='INTERNAL')
    a = np.empty(size[0] * size[1] * 4, np.float32); img.pixels.foreach_get(a)
    return a.reshape(size[1], size[0], 4)[::-1, :, :3].copy()

# ---------- the finished files ----------

def denoise(a, paint=None, facing=None):
    """Open Image Denoise, by way of Blender's compositor."""
    h, w = a.shape[:2]
    tree = bpy.data.node_groups.new('clean', 'CompositorNodeTree')
    tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    out = tree.nodes.new('NodeGroupOutput'); clean = tree.nodes.new('CompositorNodeDenoise')
    clean.inputs['HDR'].default_value = True
    tree.links.new(clean.outputs[0], out.inputs[0])
    made = []
    for name, x in (('Image', a), ('Albedo', paint), ('Normal', facing)):
        if x is None: continue
        img = bpy.data.images.new('clean ' + name, w, h, alpha=False, float_buffer=True, is_data=True)
        img.pixels.foreach_set(np.concatenate([x[::-1], np.ones((h, w, 1), np.float32)], -1).astype(np.float32).ravel()); img.update()
        node = tree.nodes.new('CompositorNodeImage'); node.image = img; made.append(img)
        tree.links.new(node.outputs[0], clean.inputs[name])
    scene.compositing_node_group = tree
    r = scene.render; r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100; r.compositor_device = 'CPU'; r.compositor_denoise_device = 'CPU'
    r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_depth = '32'; r.filepath = WORK + 'clean.exr'
    bpy.ops.render.render(write_still=True)
    scene.compositing_node_group = None
    for img in made: bpy.data.images.remove(img)
    return pixels(r.filepath)

def mend(a, boxes, wide, how):
    """Fills the gaps round the charts from the charts themselves. The bake
    repeats their last, noisy pixels there, often from one row further in; no
    denoiser takes such streaks out."""
    h, w = a.shape[:2]; out = np.zeros_like(a); inner = []
    def span(lo, hi):
        i, k = math.ceil(lo - 0.5), math.floor(hi - 0.5) + 1
        if k - i > 6: i, k = i + 1, k - 1
        return slice(i, max(i + 1, k))
    for x0, y0, x1, y1 in boxes: inner.append((span(h - y1, h - y0), span(x0, x1)))  # pixels, y up
    wide += 1
    for j, i in inner:
        t, l = min(wide, j.start), min(wide, i.start); b, r = min(wide, h - j.stop), min(wide, w - i.stop)
        out[j.start - t:j.stop + b, i.start - l:i.stop + r] = np.pad(a[j, i], ((t, b), (l, r), (0, 0)), mode=how)
    for j, i in inner: out[j, i] = a[j, i]
    return out

def resize(a, w, h, how=None):
    from PIL import Image
    how = how or Image.LANCZOS
    return np.stack([np.asarray(Image.fromarray(a[..., i].astype(np.float32), 'F').resize((w, h), how)) for i in range(3)], -1)

def save_exr(path, a):
    import OpenEXR
    a = np.clip(a, 0, 60000).astype(np.float16)
    OpenEXR.File({'compression': OpenEXR.DWAA_COMPRESSION, 'type': OpenEXR.scanlineimage}, {'RGB': OpenEXR.Channel(np.ascontiguousarray(a))}).write(path)

def save_jpg(path, a, quality, tone_it=False):
    from PIL import Image
    a = tone(a) if tone_it else a
    x = srgb(np.clip(a, 0, 1)) * 255
    x += np.random.default_rng(1).random(x.shape[:2])[..., None]  # rounds up or down by chance: no steps in the dark
    Image.fromarray(np.clip(x, 0, 255).astype(np.uint8)).save(path, quality=quality, subsampling=0 if quality > 85 else 2, optimize=False, progressive=True)

def linear(path, size=None):
    from PIL import Image
    im = Image.open(path).convert('RGB')
    if size: im = im.resize((size, size), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)

def export(raw, to, ground, walls, things, rects):
    settings(1)
    os.makedirs(to, exist_ok=True)
    files = lambda n: sorted(f for f in os.listdir(raw) if f.startswith(n + '-') and f.endswith('.npy'))
    have = lambda n: bool(files(n))
    get = lambda n: sum(np.load(f'{raw}/{f}') / len(files(n)) for f in files(n))
    if have('light'):
        boxes = [(x, y, x + (h if t else w), y + (w if t else h)) for x, y, w, h, t in rects.values()]
        save_exr(f'{to}/room-light.exr', mend(denoise(mend(get('light'), boxes, 4, 'reflect')), boxes, 4, 'edge'))
    if have('shine'):
        x, y, w, h, _ = rects['floor']; H = LIGHT[1]
        a = denoise(mend(get('shine'), [(x, y, x + w, y + h)], 4, 'reflect'))[int(H - y - h):int(H - y) + 1, int(x):int(x + w) + 1]
        save_exr(f'{to}/room-shine.exr', resize(np.minimum(a, 20), 512, 512))
    if have('paint'):
        paint = get('paint')
        save_jpg(f'{to}/room-paint.jpg', resize(paint, 1024, 512), 80)
    if have('things') and have('paint'):
        a = get('things'); h, w = a.shape[:2]
        low = resize(paint, w, h); facing = resize(get('facing'), w, h) if have('facing') else None
        half = [tuple(v / 2 for v in box) for box in charts]
        a = denoise(mend(a, half, 3, 'reflect'), np.clip(low, 0, 1), facing)
        if have('round') and have('where'):
            # A bake from the head is black where a surface faces away from it,
            # and the player comes past the furniture on the way to the portal.
            n = facing * 2 - 1; eye = B(np.array([0, 1.6, 0.0])) - get('where')
            cos = (n * eye).sum(-1) / np.maximum(np.linalg.norm(n, axis=-1) * np.linalg.norm(eye, axis=-1), 1e-6)
            k = np.clip((cos - 0.02) / 0.20, 0, 1)[..., None]; k = k * k * (3 - 2 * k)
            a = a * k + denoise(mend(get('round'), half, 3, 'reflect'), np.clip(low, 0, 1), facing) * (1 - k)
        a = mend(a, half, 3, 'edge')
        # The light at half size, the paint at full size.
        W, H = SHEET; e = 0.03
        a = np.maximum(resize(a, W, H), 0) * (np.maximum(paint, 0) + e) / (np.maximum(resize(low, W, H), 0) + e)
        save_jpg(f'{to}/room-things.jpg', a, 88, True)
    save_jpg(f'{to}/room-wood.jpg', linear(TEX + 'wood_floor/wood_floor_diff_1k.jpg'), 86)
    a = linear(TEX + 'painted_plaster_wall/painted_plaster_wall_diff_1k.jpg', 1024) @ np.array([0.2126, 0.7152, 0.0722])
    a = (a.mean() + 0.45 * (a - a.mean()))[..., None] * np.array([1.12 * g for g in GREIGE])
    save_jpg(f'{to}/room-plaster.jpg', a, 86)
    # The meshes, without materials: the opening makes its own.
    for ob in (ground, walls, things):
        if ob is things: ob.data.uv_layers.remove(ob.data.uv_layers['metres'])
    bpy.ops.object.select_all(action='DESELECT')
    for ob in (ground, walls, things): ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f'{to}/room.glb', export_format='GLB', use_selection=True, export_materials='NONE', export_yup=True, export_normals=True, export_texcoords=True,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=14, export_draco_normal_quantization=8, export_draco_texcoord_quantization=14)
    for f in sorted(os.listdir(to)):
        if f.startswith('room'): print('%8d %s' % (os.path.getsize(f'{to}/{f}'), f))

if __name__ == '__main__':
    mode, out = sys.argv[1], sys.argv[2]
    t0 = time.time(); ground, walls, things, lights, rects = build(); print('built in %.1f s' % (time.time() - t0))
    if mode == 'preview':
        yaw, pitch, fov, w, h, spp = [float(x) for x in (sys.argv[3:] + ['0', '-4', '78', '880', '560', '48'][len(sys.argv) - 3:])]
        settings(int(spp)); camera(yaw, pitch, fov)
        scene.cycles.use_denoising = True; scene.cycles.denoiser = 'OPENIMAGEDENOISE'
        r = scene.render; r.resolution_x, r.resolution_y, r.resolution_percentage = int(w), int(h), 100
        r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_depth = '32'; r.filepath = out + '.exr'
        t0 = time.time(); bpy.ops.render.render(write_still=True); print('rendered in %.1f s' % (time.time() - t0))
        a = pixels(out + '.exr'); from PIL import Image
        Image.fromarray((srgb(np.clip(tone(a), 0, 1)) * 255 + 0.5).astype(np.uint8)).save(out)

    if mode == 'bake':
        os.makedirs(out, exist_ok=True)
        camera(0, 0, 60)
        for job in sys.argv[3:]:
            name, spp = job.split('='); spp, seed = (spp.split('@') + ['1'])[:2]
            t0 = time.time()
            np.save(f'{out}/{name}-{seed}.npy', bake(name, int(spp), ground, walls, things, rects, int(seed)))
            print('%s: %d samples, %.1f s' % (name, int(spp), time.time() - t0), flush=True)
    if mode == 'export':
        export(out, sys.argv[3], ground, walls, things, rects)

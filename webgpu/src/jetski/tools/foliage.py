"""Models leaves in Blender and renders them to one atlas (colour + alpha, normals).
   python foliage.py WORK_DIR ASSET_DIR
Tiles (2048 x 1024): palm frond 0-512 full height; then 512 px tiles:
row 0: broad-leaf clump, small-leaf clump, fern clump; row 1: hanging vine, big jungle leaves, dead frond."""
import bpy, sys, math, os
import numpy as np
from mathutils import Matrix, Vector, Euler
W, A = sys.argv[1:3]; rng = np.random.default_rng(7)
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
    S.render.engine = 'CYCLES'; S.cycles.samples = 48; S.cycles.use_denoising = False; S.cycles.max_bounces = 4; S.render.film_transparent = True
    S.view_settings.view_transform = 'Standard'; S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'
    w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; o = bpy.data.objects.new('c', c); S.collection.objects.link(o); o.location = (0, 0, 10); S.camera = o
    return S, c
class Mesh:
    def __init__(s): s.v, s.f, s.c = [], [], []
    def blade(s, base, direc, up, length, width, col, droop=.25, fold=.25, n=6, shape='blade', wave=0):
        d = Vector(direc).normalized(); u = Vector(up).normalized(); side = d.cross(u).normalized(); u = side.cross(d); b = len(s.v); base = Vector(base)
        for i in range(n+1):
            t = i/n
            w = {'blade': min(1, t*9+.35)*(1-t**2.2), 'broad': math.sin(math.pi*min(1, t*.93+.05)**.75), 'oval': math.sin(math.pi*min(1, t*.96+.04))**.8}[shape]*width/2
            p = base+d*length*t*(1-.25*droop*t)-Vector((0, 0, 1))*0-u*length*droop*t*t+side*wave*math.sin(t*5)*width
            k = .82+.18*t
            for q, e in ((-1, fold), (0, 0), (1, fold)):
                s.v.append(p+side*q*w+u*abs(q)*w*e); mid = 1.28 if q == 0 else 1
                s.c.append((min(1, col[0]*k*mid), min(1, col[1]*k*mid), min(1, col[2]*k*mid), 1))
        for i in range(n):
            for q in (0, 1): a = b+i*3+q; s.f.append((a, a+1, a+4, a+3))
    def tube(s, pts, r0, r1, col):
        b = len(s.v); n = len(pts)
        for i, p in enumerate(pts):
            d = (pts[min(i+1, n-1)]-pts[max(i-1, 0)]).normalized(); a = d.cross(Vector((0, 0, 1))); a = a.normalized() if a.length > .1 else Vector((1, 0, 0)); c = d.cross(a); r = r0+(r1-r0)*i/(n-1)
            for k in range(6): an = k*math.pi/3; s.v.append(p+(a*math.cos(an)+c*math.sin(an))*r); s.c.append((*col, 1))
        for i in range(n-1):
            for k in range(6): s.f.append((b+i*6+k, b+i*6+(k+1) % 6, b+i*6+6+(k+1) % 6, b+i*6+6+k))
    def obj(s, S):
        m = bpy.data.meshes.new('m'); m.from_pydata([tuple(v) for v in s.v], [], s.f); a = m.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.array(s.c, np.float32).ravel())
        m.polygons.foreach_set('use_smooth', [True]*len(s.f)); m.update(); o = bpy.data.objects.new('m', m); S.collection.objects.link(o); return o
def mats():
    a = bpy.data.materials.new('a'); a.use_nodes = True; t = a.node_tree; b = t.nodes['Principled BSDF']; c = t.nodes.new('ShaderNodeVertexColor'); c.layer_name = 'c'
    t.links.new(c.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .7; b.inputs['Specular IOR Level'].default_value = .15
    n = bpy.data.materials.new('n'); n.use_nodes = True; t = n.node_tree; t.nodes.clear(); g = t.nodes.new('ShaderNodeNewGeometry')
    # face the camera, then pack to 0..1
    sep = t.nodes.new('ShaderNodeSeparateXYZ'); sg = t.nodes.new('ShaderNodeMath'); sg.operation = 'SIGN'; mul = t.nodes.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'; ma = t.nodes.new('ShaderNodeVectorMath'); ma.operation = 'MULTIPLY_ADD'
    ma.inputs[1].default_value = ma.inputs[2].default_value = (.5, .5, .5); e = t.nodes.new('ShaderNodeEmission'); o = t.nodes.new('ShaderNodeOutputMaterial')
    L = t.links; L.new(g.outputs['Normal'], sep.inputs[0]); L.new(sep.outputs[2], sg.inputs[0]); L.new(g.outputs['Normal'], mul.inputs[0]); L.new(sg.outputs[0], mul.inputs['Scale']); L.new(mul.outputs[0], ma.inputs[0]); L.new(ma.outputs[0], e.inputs[0]); L.new(e.outputs[0], o.inputs[0]); return a, n
def render(S, cam, o, name, w, h, scale):
    S.render.resolution_x, S.render.resolution_y = w, h; cam.ortho_scale = scale; a, n = mats()
    for m, s, v, spp in ((a, '', 'Standard', 48), (n, '_n', 'Raw', 16)):
        o.data.materials.clear(); o.data.materials.append(m); S.view_settings.view_transform = v; S.cycles.samples = spp; S.render.filepath = f'{W}/fol_{name}{s}.png'; bpy.ops.render.render(write_still=True)
G = lambda r, g, b, j=.18: tuple(np.array([r, g, b])*(1+rng.uniform(-j, j))*np.array([1+rng.uniform(-j, j), 1, 1]))
def frond(name, col, tip, dead=False):
    S, cam = reset(); m = Mesh(); n = 64
    m.tube([Vector((.02*math.sin(t*3), -1+2*t*.985, .03)) for t in np.linspace(0, 1, 24)], .017, .003, (.35, .33, .12) if not dead else (.3, .2, .1))
    for i in range(n):
        t = i/n; y = -.84+1.8*t
        L = .47*(math.sin(math.pi*(t*.86+.12))**.6)*(1-.25*t)
        for sd in (-1, 1):
            if rng.random() < (.3 if dead else .04): continue
            a = math.radians(62-34*t+rng.uniform(-7, 7)); c = np.array(col)*(1-t)+np.array(tip)*t
            m.blade((.02*math.sin(t*3), y+rng.uniform(-.008, .008), .02), (sd*math.sin(a), math.cos(a), rng.uniform(-.16, .2)), (0, 0, 1), L*rng.uniform(.88, 1.06), .034*(1-.3*t), G(*c), rng.uniform(.02, .3), rng.uniform(.2, .7), 7, wave=rng.uniform(-.3, .3))
    render(S, cam, m.obj(S), name, 512, 1024, 2.0)
def clump(name, kinds, n, L, Wd, cols, shape, droop, twig=26):
    S, cam = reset(); m = Mesh()
    for i in range(twig):
        a = i*2.399+rng.uniform(-.3, .3); r = .74*math.sqrt((i+.5)/twig); z = .5*(1-r*r)
        tip = Vector((math.cos(a)*r, math.sin(a)*r*.96, z)); st = Vector((0, -.25, -.3)); mid = st.lerp(tip, .5)+Vector((0, 0, .1))
        pts = [st*(1-t)**2+mid*2*t*(1-t)+tip*t*t for t in np.linspace(0, 1, 7)]; m.tube(pts, .009, .003, (.16, .12, .06))
        for k in range(n):
            t = rng.uniform(.35, 1); p = st*(1-t)**2+mid*2*t*(1-t)+tip*t*t; b = rng.uniform(0, 6.283); el = rng.uniform(-.1, .75)
            d = Vector((math.cos(b)*math.cos(el), math.sin(b)*math.cos(el), math.sin(el)*.8))+(tip-st).normalized()*.6
            m.blade(p, d, (rng.uniform(-.4, .4), rng.uniform(-.4, .4), 1), L*rng.uniform(.65, 1.15), Wd*rng.uniform(.8, 1.15), G(*cols[rng.integers(len(cols))], .22), droop, .22, 6, shape)
    render(S, cam, m.obj(S), name, 512, 512, 2.0)
def vine():
    S, cam = reset(); m = Mesh()
    for i in range(30):
        x = rng.uniform(-.85, .85); L = rng.uniform(.7, 1.9); ph = rng.uniform(0, 6)
        pts = [Vector((x+.05*math.sin(t*5+ph), .97-L*t, rng.uniform(0, .02))) for t in np.linspace(0, 1, 20)]; m.tube(pts, .007, .003, (.16, .13, .06))
        for k in range(int(38*L)):
            p = pts[rng.integers(0, 20)]; b = rng.uniform(-2.6, -.5); m.blade(p, (math.cos(b), math.sin(b), rng.uniform(.05, .5)), (0, 0, 1), rng.uniform(.06, .13), rng.uniform(.045, .08), G(.10, .22, .045, .25), .3, .2, 5, 'broad')
    render(S, cam, m.obj(S), 'vine', 512, 512, 2.0)
which = sys.argv[3] if len(sys.argv) > 3 else 'all'
J = {'frond': lambda: frond('frond', (.13, .25, .05), (.26, .36, .08)), 'dead': lambda: frond('dead', (.36, .23, .11), (.45, .32, .17), True),
     'broad': lambda: clump('broad', 0, 11, .30, .15, [(.085, .20, .035), (.13, .27, .05), (.20, .31, .06)], 'broad', .3), 'small': lambda: clump('small', 0, 30, .15, .07, [(.09, .19, .04), (.14, .24, .05), (.22, .29, .07)], 'oval', .2, 34),
     'fern': lambda: clump('fern', 0, 13, .42, .05, [(.12, .27, .05), (.18, .33, .07)], 'blade', .5), 'jungle': lambda: clump('jungle', 0, 4, .62, .34, [(.07, .19, .035), (.12, .27, .05)], 'broad', .4, 22), 'vine': vine}
for k in ([which] if which != 'all' else J):
    if k != 'atlas': J[k]()
if which in ('all', 'atlas'):
    from PIL import Image
    from scipy import ndimage as ndi
    col = np.zeros((1024, 2048, 4), np.float32); nor = np.zeros((1024, 2048, 3), np.float32)
    for name, x, y in (('frond', 0, 0), ('broad', 512, 0), ('small', 1024, 0), ('fern', 1536, 0), ('vine', 512, 512), ('jungle', 1024, 512), ('dead', 1536, 512)):
        for s, dst in (('', col), ('_n', nor)):
            im = Image.open(f'{W}/fol_{name}{s}.png').convert('RGBA')
            if name == 'dead': im = im.resize((256, 512), Image.LANCZOS)
            a = np.asarray(im).astype(np.float32)/255
            # spread the edge colours outward, so mipmaps don't pull in black
            idx = ndi.distance_transform_edt(a[..., 3] < .6, return_distances=False, return_indices=True); rgb = a[..., :3][tuple(idx)]
            h, w = a.shape[:2]; dst[y:y+h, x:x+w, :3] = rgb
            if not s: dst[y:y+h, x:x+w, 3] = a[..., 3]
    Image.fromarray((col*255).astype(np.uint8)).save(f'{A}/leaves.webp', quality=90, alpha_quality=95, exact=True); Image.fromarray((nor*255).astype(np.uint8)).save(f'{A}/leaves-normal.webp', quality=88)
    bg = np.ones((1024, 2048, 3))*np.array([.45, .55, .8]); Image.fromarray(((col[..., :3]*col[..., 3:]+bg*(1-col[..., 3:]))*255).astype(np.uint8)).save(f'{W}/atlas.jpg')

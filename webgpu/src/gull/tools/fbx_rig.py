"""Loads Ilia's seagull (SK_Mesh_Seagull.FBX, 74-bone rig) into Blender and
turns it into the rig the gull module expects: metres, a 'root' bone, short
bone names (body, neck, head, jaw, beak_grip, foot_L ...), no end bones,
the body subdivided once, and three meshes: GullBody, GullEyes, GullFeathers.

import fbx_rig; arm, objs = fbx_rig.load(path, span)
"""
import bpy, bmesh
from mathutils import Vector, Matrix

NAMES = {
    'Spine1': 'body', 'Spine2': 'chest', 'Neck1': 'neck', 'Neck2': 'neck2', 'Neck3': 'neck3',
    'Head': 'head', 'Beak': 'beak', 'Bone020': 'beak2', 'Mandible': 'jaw',
    'Tail': 'tail', 'TF': 'tailC',
}
SIDE = {
    'TF_1': 'tailO', 'TF_2': 'tailI', 'Thigh': 'thigh', 'Knee': 'shin', 'Ankle': 'tarsus', 'Toe': 'foot',
    'DigitII': 'toeIn', 'DigitIV': 'toeOut', 'Clav': 'clav', 'Humerus': 'upperarm', 'Ulna': 'forearm',
    'Aula': 'hand', 'PF_1': 'primO', 'PF_2': 'primI', 'SF_1': 'secO', 'SF_2': 'secI',
    'UpperEyelid': 'lidUp', 'LowerEyelid': 'lidLo',
}


def short(n):
    n = n.replace('(mirrored)', '').replace('Seagull_', '').replace('_bone', '')
    if n.startswith(('l_', 'r_')):
        s = '_L' if n[0] == 'l' else '_R'
        return SIDE[n[2:]] + s
    return NAMES[n]


def load(path, span=1.45, subdivide=1):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False)
    arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    arm.name = arm.data.name = 'Gull'
    me = [o for o in bpy.data.objects if o.type == 'MESH'][0]
    # bake every transform into the data, mesh parented to the armature
    for o in (arm, me):
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in list(bpy.data.objects):
        if o.type == 'EMPTY':
            bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    xs = [v.co.x for v in me.data.vertices]
    k = span / (max(xs) - min(xs))
    arm.scale = (k, k, k)
    me.scale = (k, k, k)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    # origin at the middle of the body (between the spine bones), so the
    # module's object sits at the bird's centre and turns about it
    b1, b2 = arm.data.bones['Seagull_Spine1_bone'], arm.data.bones['Seagull_Spine2_bone']
    ctr = (b1.head_local + b2.head_local) / 2
    ctr.x = 0
    for o in (arm, me):
        o.location = -ctr
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    # bones: rename, drop the end bones, add root and beak_grip
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.data.edit_bones
    for b in list(eb):
        if '-nub' in b.name:
            eb.remove(b)
    for b in eb:
        b.name = short(b.name)
    root = eb.new('root')
    root.head, root.tail = Vector((0, 0, 0)), Vector((0, 0, 0.05))
    root.use_deform = False
    for b in eb:
        if b.parent is None and b.name != 'root':
            b.parent = root
    # beak tip: between the mandible tips, a little behind the hook
    hook = min((v.co for v in me.data.vertices if abs(v.co.x) < 0.01), key=lambda c: c.y)
    g = eb.new('beak_grip')
    g.head = hook + Vector((0, 0.014, -0.008))
    g.tail = g.head + Vector((0, -0.01, 0))
    g.parent = eb['head']
    g.use_deform = False
    bpy.ops.object.mode_set(mode='OBJECT')
    # vertex groups follow bone renames only through the armature; rename here
    for vg in me.vertex_groups:
        try:
            vg.name = short(vg.name)
        except KeyError:
            pass

    # the FBX body is several shells with coincident edges (head, neck, wings,
    # legs); weld them, or subdivision pulls the open edges apart into cracks
    bpy.ops.object.select_all(action='DESELECT')
    me.select_set(True)
    bpy.context.view_layer.objects.active = me
    bm = bmesh.new()
    bm.from_mesh(me.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(me.data)
    bm.free()
    # split by material
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.separate(type='MATERIAL')
    bpy.ops.object.mode_set(mode='OBJECT')
    objs = {}
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        mn = o.material_slots[0].material.name
        name = {'M_Seagull': 'GullBody', 'M_SeagullEyes': 'GullEyes', 'M_SeagullFeathers': 'GullFeathers'}[mn]
        o.name = name
        o.data.name = name
        mat = bpy.data.materials.new(name)
        o.data.materials.clear()
        o.data.materials.append(mat)
        objs[name] = o
    if subdivide:
        for n in ('GullBody', 'GullEyes'):
            o = objs[n]
            bpy.context.view_layer.objects.active = o
            m = o.modifiers.new('sub', 'SUBSURF')
            m.levels = subdivide
            m.render_levels = subdivide
            m.uv_smooth = 'PRESERVE_BOUNDARIES'
            m.boundary_smooth = 'PRESERVE_CORNERS'
            # applied before the armature modifier: weights are interpolated
            bpy.ops.object.modifier_move_to_index(modifier='sub', index=0)
            bpy.ops.object.modifier_apply(modifier='sub')
    for o in objs.values():
        for a in list(o.data.color_attributes):     # the FBX's vertex colours are black
            o.data.color_attributes.remove(a)
        o.data.shade_smooth() if o.name != 'GullFeathers' else None
        for m in list(o.modifiers):
            if m.type == 'ARMATURE':
                o.modifiers.remove(m)
        mod = o.modifiers.new('Armature', 'ARMATURE')
        mod.object = arm
        o.parent = arm
    return arm, objs, k

"""Bakes the rigged seagull's wing beat into frames for a one-draw flock:
decimates the bird, plays its `fly` clip and writes positions and normals per
frame, plus colour.   python gull_bake.py seagull.glb ASSETS [triangles]"""
import sys, bpy, numpy as np, gzip, json
src, out = sys.argv[1:3]; want = int(sys.argv[3]) if len(sys.argv) > 3 else 1000; F = 16
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); meshes = [o for o in bpy.data.objects if o.type == 'MESH' and len(o.data.polygons) > 100]
print([(o.name, len(o.data.polygons), [m.name for m in o.data.materials], [a.name for a in o.data.color_attributes]) for o in meshes], [a.name for a in bpy.data.actions])
total = sum(len(o.data.polygons) for o in meshes)
for o in meshes:
    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = want/total; bpy.context.view_layer.objects.active = o
    while o.modifiers[0] != d: bpy.ops.object.modifier_move_up(modifier='d')
def play(name):
    a = next(x for x in bpy.data.actions if x.name.lower().startswith(name)); arm.animation_data_create(); arm.animation_data.action = a
    if hasattr(arm.animation_data, 'action_slot') and a.slots: arm.animation_data.action_slot = a.slots[0]
    for t in arm.animation_data.nla_tracks: t.mute = True
    return a.frame_range
def grab(frame):
    bpy.context.scene.frame_set(int(frame), subframe=frame % 1); dg = bpy.context.evaluated_depsgraph_get(); P, N, C, I = [], [], [], []; base = 0
    for o in meshes:
        e = o.evaluated_get(dg); m = e.to_mesh(); m.calc_loop_triangles(); n = len(m.vertices); mw = np.array(o.matrix_world)
        p = np.empty(n*3); m.vertices.foreach_get('co', p); p = p.reshape(-1, 3)@mw[:3, :3].T+mw[:3, 3]; q = np.empty(n*3); m.vertex_normals.foreach_get('vector', q); q = q.reshape(-1, 3)@mw[:3, :3].T; q /= np.linalg.norm(q, axis=1)[:, None]+1e-9
        t = np.empty(len(m.loop_triangles)*3, np.int32); m.loop_triangles.foreach_get('vertices', t); mt = np.empty(len(m.loop_triangles), np.int32); m.loop_triangles.foreach_get('material_index', mt)
        c = np.ones((n, 4)); ca = m.color_attributes[0] if len(m.color_attributes) else None
        if ca:
            v = np.empty(len(ca.data)*4); ca.data.foreach_get('color', v); v = v.reshape(-1, 4)
            if ca.domain == 'POINT': c = v
            else: li = np.empty(len(m.loops), np.int32); m.loops.foreach_get('vertex_index', li); c[li] = v
        P.append(p); N.append(q); C.append(c); I.append(t+base); base += n; e.to_mesh_clear()
    return np.concatenate(P), np.concatenate(N), np.concatenate(C), np.concatenate(I)
a, b = play('fly'); frames = [grab(a+(b-a)*k/F) for k in range(F)]; a, b = play('glide'); frames.append(grab(a))
P = np.stack([f[0] for f in frames]); N = np.stack([f[1] for f in frames]); C = frames[0][2]; I = frames[0][3]
to = lambda v: np.stack([v[..., 0], v[..., 2], -v[..., 1]], -1)     # Blender's z up to y up
P, N = to(P), to(N); s = np.abs(P).max(); print('verts', P.shape, 'tris', len(I)//3, 'size', s, P[0].min(0), P[0].max(0), 'colour', C.min(0), C.max(0), C.mean(0))
raw = (P/s*32767).round().astype('<i2').tobytes()+(N*127).round().astype('i1').tobytes()+(C.clip(0, 1)*255).round().astype('u1').tobytes()+I.astype('<u2').tobytes()
open(f'{out}/gulls.bin.gz', 'wb').write(gzip.compress(raw, 9)); json.dump({'v': P.shape[1], 'frames': F, 'i': len(I), 'size': float(s)}, open(f'{out}/gulls.json', 'w')); print(len(raw))

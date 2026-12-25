"""Bake a MetaHuman head DNA into a light glTF head for WebXR.

The face's joint-driven rig (RigLogic: raw controls -> PSD correctives -> joint
deltas, plus LOD0 blend shapes) is evaluated here, offline, for each ARKit-52
pose, and stored as morph targets on one LOD. What stays skinned is only the
neck chain, the head and the two eyes, so the runtime cost is a handful of bones
plus 52 morph targets.

Usage: python3 -I dna_bake.py head.dna out.glb [--lod 1] [--textures dir]
Needs PyDNA (MetaHuman-DNA-Calibration, built from source) on PYDNA_PATH.
"""
import argparse, json, math, os, struct, sys

import numpy as np

for p in os.environ.get('PYDNA_PATH', '').split(':'):
    if p:
        sys.path.insert(0, p)
import dna  # noqa: E402

from arkit_map import ARKIT_NAMES, ARKIT_TO_CTRL, BASE_POSE  # noqa: E402

KEEP_JOINTS = ['spine_04', 'spine_05', 'neck_01', 'neck_02', 'head', 'FACIAL_L_Eye', 'FACIAL_R_Eye']
MESH_PARTS = ['head', 'teeth', 'eyeLeft', 'eyeRight', 'eyelashes', 'saliva', 'eyeshell', 'eyeEdge', 'cartilage']
EYE_PARTS = {'eyeLeft', 'eyeRight'}  # rotate rigidly with their bones, so no gaze morphs on them
GAZE = {n for n in ARKIT_NAMES if n.startswith('eyeLook')}
CM = 0.01


def read_dna(path):
    s = dna.FileStream(path, dna.FileStream.AccessMode_Read, dna.FileStream.OpenMode_Binary)
    r = dna.BinaryStreamReader(s, dna.DataLayer_All)
    r.read()
    if not dna.Status.isOk():
        raise SystemExit(dna.Status.get().message)
    return r


def euler_xyz(rx, ry, rz):
    """Maya rotate order xyz (X first), degrees, column vectors."""
    rx, ry, rz = map(math.radians, (rx, ry, rz))
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Rz @ Ry @ Rx


class Rig:
    def __init__(self, r, lod):
        self.r = r
        self.lod = lod
        self.nraw = r.getRawControlCount()
        self.npsd = r.getPSDCount()
        self.raw_index = {r.getRawControlName(i).replace('CTRL_expressions.', ''): i for i in range(self.nraw)}
        self.nj = r.getJointCount()
        self.parent = [r.getJointParentIndex(i) for i in range(self.nj)]
        self.names = [r.getJointName(i) for i in range(self.nj)]
        self.nt = np.array([r.getNeutralJointTranslation(i) for i in range(self.nj)])
        self.nr = np.array([r.getNeutralJointRotation(i) for i in range(self.nj)])
        # PSD
        self.psd_rows = np.array(r.getPSDRowIndices(), dtype=np.int64)
        self.psd_cols = np.array(r.getPSDColumnIndices(), dtype=np.int64)
        self.psd_vals = np.array(r.getPSDValues(), dtype=np.float64)
        # Joint matrix, only rows used by this LOD
        self.groups = []
        for g in range(r.getJointGroupCount()):
            lods = list(r.getJointGroupLODs(g))
            if not lods or lods[0] == 0:
                continue
            nrows = lods[min(lod, len(lods) - 1)]
            ins = np.array(r.getJointGroupInputIndices(g), dtype=np.int64)
            outs = np.array(r.getJointGroupOutputIndices(g), dtype=np.int64)[:nrows]
            vals = np.array(r.getJointGroupValues(g), dtype=np.float64).reshape(-1, len(ins))[:nrows]
            self.groups.append((ins, outs, vals))
        # Blend shape channels (LOD0 only on MetaHumans)
        n = r.getBlendShapeChannelLODs()[min(lod, r.getLODCount() - 1)] if r.getBlendShapeChannelCount() else 0
        self.bs_in = np.array(r.getBlendShapeChannelInputIndices(), dtype=np.int64)[:n]
        self.bs_out = np.array(r.getBlendShapeChannelOutputIndices(), dtype=np.int64)[:n]

    def inputs(self, ctrl):
        v = np.zeros(self.nraw + self.npsd)
        for k, w in ctrl.items():
            if k not in self.raw_index:
                raise KeyError('unknown control ' + k)
            v[self.raw_index[k]] = w
        prod = {}
        for row, col, w in zip(self.psd_rows, self.psd_cols, self.psd_vals):
            prod[row] = prod.get(row, 1.0) * v[col] * w
        for row, p in prod.items():
            v[row] = min(max(p, 0.0), 1.0)
        return v

    def joint_deltas(self, v):
        out = np.zeros(self.nj * 9)
        for ins, outs, vals in self.groups:
            out[outs] += vals @ v[ins]
        return out.reshape(self.nj, 9)

    def world(self, deltas=None):
        W = np.zeros((self.nj, 4, 4))
        for j in range(self.nj):
            t = self.nt[j].copy()
            rot = self.nr[j].copy()
            sc = np.ones(3)
            if deltas is not None:
                t += deltas[j, 0:3]
                rot += deltas[j, 3:6]
                sc += deltas[j, 6:9]
            L = np.eye(4)
            L[:3, :3] = euler_xyz(*rot) * sc
            L[:3, 3] = t
            p = self.parent[j]
            W[j] = L if p == j or p < 0 else W[p] @ L
        return W

    def bs_weights(self, v):
        w = {}
        for i, o in zip(self.bs_in, self.bs_out):
            w[int(o)] = float(v[i])
        return w


class Mesh:
    def __init__(self, r, m):
        self.name = r.getMeshName(m)
        self.part = self.name.split('_lod')[0]
        P = np.stack([r.getVertexPositionXs(m), r.getVertexPositionYs(m), r.getVertexPositionZs(m)], 1)
        U = np.stack([r.getVertexTextureCoordinateUs(m), r.getVertexTextureCoordinateVs(m)], 1)
        pi = np.array(r.getVertexLayoutPositionIndices(m))
        ti = np.array(r.getVertexLayoutTextureCoordinateIndices(m))
        self.layout_pos = pi
        self.P = P
        self.pos = P[pi]
        self.uv = U[ti]
        tris = []
        for f in range(r.getFaceCount(m)):
            idx = list(r.getFaceVertexLayoutIndices(m, f))
            for k in range(1, len(idx) - 1):
                tris.append((idx[0], idx[k], idx[k + 1]))
        self.tris = np.array(tris, dtype=np.uint32)
        # skin per position vertex
        n = r.getVertexPositionCount(m)
        self.skin = [(list(r.getSkinWeightsJointIndices(m, i)), list(r.getSkinWeightsValues(m, i))) for i in range(n)]
        # blend shape targets: channel -> (indices, deltas)
        self.targets = []
        for t in range(r.getBlendShapeTargetCount(m)):
            ch = r.getBlendShapeChannelIndex(m, t)
            vi = np.array(r.getBlendShapeTargetVertexIndices(m, t), dtype=np.int64)
            d = np.stack([r.getBlendShapeTargetDeltaXs(m, t), r.getBlendShapeTargetDeltaYs(m, t), r.getBlendShapeTargetDeltaZs(m, t)], 1)
            self.targets.append((ch, vi, d))
        # dense skin matrix for speed
        self.sk_j, self.sk_w, self.sk_v = [], [], []
        for vi, (js, ws) in enumerate(self.skin):
            for j, w in zip(js, ws):
                self.sk_v.append(vi); self.sk_j.append(j); self.sk_w.append(w)
        self.sk_v = np.array(self.sk_v); self.sk_j = np.array(self.sk_j); self.sk_w = np.array(self.sk_w)

    def deform(self, W, Winv_bind, bsw=None):
        P = self.P.copy()
        if bsw:
            for ch, vi, d in self.targets:
                w = bsw.get(ch, 0.0)
                if w:
                    P[vi] += d * w
        M = np.einsum('jab,jbc->jac', W, Winv_bind)  # skinning matrices
        Ph = np.concatenate([P, np.ones((len(P), 1))], 1)
        out = np.zeros_like(P)
        contrib = np.einsum('kab,kb->ka', M[self.sk_j][:, :3, :], Ph[self.sk_v]) * self.sk_w[:, None]
        np.add.at(out, self.sk_v, contrib)
        return out[self.layout_pos]


def vertex_normals(pos, tris):
    n = np.zeros_like(pos)
    a, b, c = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
    fn = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(n, tris[:, k], fn)
    l = np.linalg.norm(n, axis=1, keepdims=True)
    return n / np.maximum(l, 1e-12)


def weld_normals(pos, tris):
    """Normals shared across UV seams (same position)."""
    key = np.round(pos * 1e4).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    n = np.zeros((inv.max() + 1, 3))
    a, b, c = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
    fn = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(n, inv[tris[:, k]], fn)
    n = n[inv]
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


# ---------------------------------------------------------------- glTF writer
class GLB:
    def __init__(self):
        self.bin = bytearray()
        self.j = {'asset': {'version': '2.0', 'generator': 'crispy-j dna_bake'}, 'buffers': [], 'bufferViews': [],
                  'accessors': [], 'meshes': [], 'nodes': [], 'skins': [], 'materials': [], 'scenes': [{'nodes': []}], 'scene': 0}

    def view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        off = len(self.bin)
        self.bin += data
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            bv['target'] = target
        self.j['bufferViews'].append(bv)
        return len(self.j['bufferViews']) - 1

    def acc(self, arr, ctype, typ, target=None, minmax=False, normalized=False):
        arr = np.ascontiguousarray(arr)
        bv = self.view(arr.tobytes(), target)
        a = {'bufferView': bv, 'componentType': ctype, 'count': int(arr.shape[0]), 'type': typ}
        if normalized:
            a['normalized'] = True
        if minmax:
            a['min'] = arr.min(0).astype(float).tolist() if arr.ndim > 1 else [float(arr.min())]
            a['max'] = arr.max(0).astype(float).tolist() if arr.ndim > 1 else [float(arr.max())]
        self.j['accessors'].append(a)
        return len(self.j['accessors']) - 1

    def image(self, path):
        data = open(path, 'rb').read()
        bv = self.view(data)
        mime = 'image/png' if path.endswith('.png') else 'image/jpeg'
        self.j.setdefault('images', []).append({'bufferView': bv, 'mimeType': mime})
        self.j.setdefault('textures', []).append({'source': len(self.j['images']) - 1, 'sampler': 0})
        self.j.setdefault('samplers', [{'magFilter': 9729, 'minFilter': 9987}])
        return len(self.j['textures']) - 1

    def write(self, path):
        while len(self.bin) % 4:
            self.bin.append(0)
        self.j['buffers'] = [{'byteLength': len(self.bin)}]
        js = json.dumps(self.j, separators=(',', ':')).encode()
        while len(js) % 4:
            js += b' '
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(self.bin)))
            f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
            f.write(struct.pack('<II', len(self.bin), 0x004E4942)); f.write(self.bin)


MATERIALS = {
    'head': dict(baseColorFactor=[0.80, 0.62, 0.52, 1], roughnessFactor=0.55),
    'teeth': dict(baseColorFactor=[0.92, 0.90, 0.85, 1], roughnessFactor=0.3),
    'eye': dict(baseColorFactor=[0.9, 0.9, 0.9, 1], roughnessFactor=0.1),
    'eyelashes': dict(baseColorFactor=[0.05, 0.04, 0.035, 1], roughnessFactor=0.7),
    'saliva': dict(baseColorFactor=[1, 1, 1, 0.15], roughnessFactor=0.05),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('dna'); ap.add_argument('out')
    ap.add_argument('--lod', type=int, default=1)
    ap.add_argument('--textures', help='folder with head/eye/teeth color + normal maps (DCC export)')
    ap.add_argument('--parts', default='head,teeth,eyeLeft,eyeRight,eyelashes')
    ap.add_argument('--json', help='also write morph names and joint info here')
    a = ap.parse_args()
    r = read_dna(a.dna)
    rig = Rig(r, a.lod)
    parts = a.parts.split(',')
    meshes = [Mesh(r, m) for m in r.getMeshIndicesForLOD(a.lod) if r.getMeshName(m).split('_lod')[0] in parts]
    # blend shapes live only on LOD0 meshes; LOD>0 rely on joints (as in UE)
    W0 = rig.world()
    Winv = np.linalg.inv(W0)
    neutral = {m.name: m.deform(W0, Winv) for m in meshes}

    keep = [rig.names.index(n) for n in KEEP_JOINTS]
    keep_set = set(keep)

    def kept_ancestor(j):
        while j not in keep_set:
            p = rig.parent[j]
            if p == j or p < 0:
                return keep[0]
            j = p
        return j
    remap = {j: kept_ancestor(j) for j in range(rig.nj)}

    poses = {}
    base_cache = {}
    for name in ARKIT_NAMES:
        ctrl = ARKIT_TO_CTRL[name]
        base = BASE_POSE.get(name)
        v = rig.inputs({**(base or {}), **ctrl})
        W = rig.world(rig.joint_deltas(v))
        bsw = rig.bs_weights(v)
        res = {}
        if base:
            key = json.dumps(base, sort_keys=True)
            if key not in base_cache:
                vb = rig.inputs(base)
                Wb = rig.world(rig.joint_deltas(vb))
                base_cache[key] = {m.name: m.deform(Wb, Winv, rig.bs_weights(vb)) for m in meshes}
            ref = base_cache[key]
        else:
            ref = neutral
        for m in meshes:
            if m.part in EYE_PARTS and name in GAZE:
                res[m.name] = np.zeros_like(neutral[m.name])
                continue
            res[m.name] = m.deform(W, Winv, bsw) - ref[m.name]
        poses[name] = res
        print('pose', name, 'max delta mm', round(max(float(np.abs(d).max()) for d in res.values()) * 10, 2), flush=True)

    g = GLB()
    # skeleton nodes (meters), local transforms from kept-joint world matrices
    node_of = {}
    for j in keep:
        Wj = W0[j].copy(); Wj[:3, 3] *= CM
        p = rig.parent[j]
        while p not in keep_set and p != rig.parent[p] and p >= 0:
            p = rig.parent[p]
        if p in node_of and p != j:
            Wp = W0[p].copy(); Wp[:3, 3] *= CM
            L = np.linalg.inv(Wp) @ Wj
        else:
            L = Wj
        q = mat_to_quat(L[:3, :3])
        node = {'name': rig.names[j], 'translation': L[:3, 3].tolist(), 'rotation': q}
        g.j['nodes'].append(node)
        node_of[j] = len(g.j['nodes']) - 1
        if p in node_of and p != j:
            g.j['nodes'][node_of[p]].setdefault('children', []).append(node_of[j])
    root_joint = node_of[keep[0]]
    ibm = []
    for j in keep:
        Wj = W0[j].copy(); Wj[:3, 3] *= CM
        ibm.append(np.linalg.inv(Wj).T.reshape(-1))
    ibm_acc = g.acc(np.array(ibm, dtype=np.float32), 5126, 'MAT4')
    g.j['skins'].append({'joints': [node_of[j] for j in keep], 'inverseBindMatrices': ibm_acc, 'skeleton': root_joint})
    jslot = {j: i for i, j in enumerate(keep)}

    mat_index = {}
    for key, pbr in MATERIALS.items():
        mat = {'name': key, 'pbrMetallicRoughness': {**pbr, 'metallicFactor': 0}}
        if key == 'saliva':
            mat['alphaMode'] = 'BLEND'
        if key == 'eyelashes':
            mat['doubleSided'] = True
        g.j['materials'].append(mat)
        mat_index[key] = len(g.j['materials']) - 1
    if a.textures:
        attach_textures(g, a.textures, mat_index)

    prims = []
    for m in meshes:
        pos = neutral[m.name]
        nrm = weld_normals(pos, m.tris)
        # remapped skin, top 4
        J = np.zeros((len(pos), 4), np.uint16); Wt = np.zeros((len(pos), 4), np.float32)
        for li, pi in enumerate(m.layout_pos):
            acc = {}
            for j, w in zip(*m.skin[pi]):
                k = remap[j]
                acc[k] = acc.get(k, 0) + w
            top = sorted(acc.items(), key=lambda kv: -kv[1])[:4]
            s = sum(w for _, w in top) or 1
            for t, (k, w) in enumerate(top):
                J[li, t] = jslot[k]; Wt[li, t] = w / s
        attrs = {
            'POSITION': g.acc((pos * CM).astype(np.float32), 5126, 'VEC3', 34962, minmax=True),
            'NORMAL': g.acc(nrm.astype(np.float32), 5126, 'VEC3', 34962),
            'TEXCOORD_0': g.acc(np.stack([m.uv[:, 0], 1 - m.uv[:, 1]], 1).astype(np.float32), 5126, 'VEC2', 34962),
            'JOINTS_0': g.acc(J, 5123, 'VEC4', 34962),
            'WEIGHTS_0': g.acc(Wt, 5126, 'VEC4', 34962),
        }
        targets = []
        for name in ARKIT_NAMES:
            d = (poses[name][m.name] * CM).astype(np.float32)
            dn = (weld_normals(pos + poses[name][m.name], m.tris) - nrm).astype(np.float32)
            d[np.abs(d) < 1e-6] = 0
            targets.append({'POSITION': g.acc(d, 5126, 'VEC3', 34962, minmax=True), 'NORMAL': g.acc(dn, 5126, 'VEC3', 34962)})
        mk = 'eye' if m.part in EYE_PARTS else m.part if m.part in MATERIALS else 'head'
        prims.append({'name': m.part, 'attributes': attrs, 'indices': g.acc(m.tris.reshape(-1), 5125, 'SCALAR', 34963),
                      'material': mat_index[mk], 'targets': targets})
    for p in prims:
        name = p.pop('name')
        g.j['meshes'].append({'name': name, 'primitives': [p], 'weights': [0] * len(ARKIT_NAMES),
                              'extras': {'targetNames': ARKIT_NAMES}})
        g.j['nodes'].append({'name': name + '_mesh', 'mesh': len(g.j['meshes']) - 1, 'skin': 0})
    holder = {'name': 'JaneHead', 'children': [root_joint] + [i for i, n in enumerate(g.j['nodes']) if 'mesh' in n]}
    g.j['nodes'].append(holder)
    g.j['scenes'][0]['nodes'] = [len(g.j['nodes']) - 1]
    g.write(a.out)
    tris = sum(len(m.tris) for m in meshes)
    print('wrote', a.out, 'triangles', tris, 'bytes', os.path.getsize(a.out))
    if a.json:
        json.dump({'morphs': ARKIT_NAMES, 'joints': KEEP_JOINTS, 'lod': a.lod, 'triangles': tris}, open(a.json, 'w'), indent=1)


def attach_textures(g, folder, mat_index):
    """Link color/normal maps from a DCC export folder when names match."""
    files = os.listdir(folder)

    def find(*keys):
        for f in sorted(files):
            fl = f.lower()
            if all(k in fl for k in keys) and fl.endswith(('.png', '.jpg', '.jpeg')):
                return os.path.join(folder, f)
    table = {'head': ('head', 'color'), 'teeth': ('teeth', 'color'), 'eye': ('eye', 'color')}
    for key, keys in table.items():
        p = find(*keys)
        if p:
            m = g.j['materials'][mat_index[key]]
            m['pbrMetallicRoughness']['baseColorTexture'] = {'index': g.image(p)}
            m['pbrMetallicRoughness']['baseColorFactor'] = [1, 1, 1, 1]
        n = find(keys[0], 'normal')
        if n:
            g.j['materials'][mat_index[key]]['normalTexture'] = {'index': g.image(n)}


def mat_to_quat(R):
    U, _, Vt = np.linalg.svd(R)
    R = U @ Vt
    t = np.trace(R)
    if t > 0:
        s = math.sqrt(t + 1) * 2
        w = 0.25 * s; x = (R[2, 1] - R[1, 2]) / s; y = (R[0, 2] - R[2, 0]) / s; z = (R[1, 0] - R[0, 1]) / s
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
        s = math.sqrt(1 + R[0, 0] - R[1, 1] - R[2, 2]) * 2
        w = (R[2, 1] - R[1, 2]) / s; x = 0.25 * s; y = (R[0, 1] + R[1, 0]) / s; z = (R[0, 2] + R[2, 0]) / s
    elif R[1, 1] > R[2, 2]:
        s = math.sqrt(1 + R[1, 1] - R[0, 0] - R[2, 2]) * 2
        w = (R[0, 2] - R[2, 0]) / s; x = (R[0, 1] + R[1, 0]) / s; y = 0.25 * s; z = (R[1, 2] + R[2, 1]) / s
    else:
        s = math.sqrt(1 + R[2, 2] - R[0, 0] - R[1, 1]) * 2
        w = (R[1, 0] - R[0, 1]) / s; x = (R[0, 2] + R[2, 0]) / s; y = (R[1, 2] + R[2, 1]) / s; z = 0.25 * s
    return [float(x), float(y), float(z), float(w)]


if __name__ == '__main__':
    main()

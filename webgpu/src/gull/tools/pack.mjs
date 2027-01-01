// Adds materials and textures to gull-raw.glb (from build_fbx.py), keeps only
// the animation channels each clip needs, and writes gull-tex.glb (PNG
// textures). compress.sh then turns it into the shipped KTX2 + Meshopt file.
//
// node pack.mjs OUTDIR
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { resample, prune, dedup } from '@gltf-transform/functions';
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || '.';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(path.join(dir, 'gull-raw.glb'));
const root = doc.getRoot();
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'gull-meta.json'), 'utf8'));

const tex = (file, mime = 'image/png') => doc.createTexture(file).setImage(fs.readFileSync(path.join(dir, file))).setMimeType(mime).setURI(file);

function material(name, prefix, alpha) {
  const m = doc.createMaterial(name)
    .setBaseColorTexture(tex(`${prefix}_color.png`))
    .setNormalTexture(tex(`${prefix}_normal.png`))
    .setMetallicRoughnessTexture(tex(`${prefix}_orm.png`))
    .setMetallicFactor(1).setRoughnessFactor(1)
    .setDoubleSided(prefix === 'feather');
  if (prefix === 'body') m.setOcclusionTexture(m.getMetallicRoughnessTexture());
  if (alpha) m.setAlphaMode('MASK').setAlphaCutoff(0.42);
  return m;
}
const mats = { GullBody: material('GullBody', 'body', false), GullFeathers: material('GullFeathers', 'feather', true) };
if (fs.existsSync(path.join(dir, 'eye_color.png'))) mats.GullEyes = material('GullEyes', 'eye', false);
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) prim.setMaterial(mats[mesh.getName()]);
}

// Body clips leave the neck, head and jaw to the head clips (and to gull.js's
// gaze), head clips touch nothing else. Only the root and neck move.
const headBones = new Set(meta.headBones);
const headClips = new Set(meta.headClips);
for (const anim of root.listAnimations()) {
  const isHead = headClips.has(anim.getName());
  for (const ch of anim.listChannels()) {
    const node = ch.getTargetNode();
    const name = node ? node.getName() : '';
    const p = ch.getTargetPath();
    const keep = (isHead ? headBones.has(name) : !headBones.has(name))
      && (p === 'rotation' || (p === 'translation' && (name === 'root' || name === 'neck')) || (p === 'scale' && name.startsWith('cov')));
    if (!keep) {
      const s = ch.getSampler();
      ch.dispose();
      if (s && s.listParents().every((x) => x === anim)) s.dispose();
    }
  }
}
await doc.transform(resample({ tolerance: 1e-5 }), dedup(), prune({ keepLeaves: true, keepAttributes: true }));
await io.write(path.join(dir, 'gull-tex.glb'), doc);
console.log('wrote gull-tex.glb');

#!/bin/sh
# gull-tex.glb (from pack.mjs) -> gull.glb: UASTC KTX2 textures (Zstandard),
# Meshopt geometry and animation. Needs toktx (KTX-Software 4.4) on PATH.
# sh compress.sh OUTDIR
set -e
D=${1:-.}
cd "$(dirname "$0")"
npx gltf-transform uastc "$D/gull-tex.glb" "$D/gull-k.glb" --level 2 --rdo 1 --zstd 18 --slots "{normalTexture,metallicRoughnessTexture,occlusionTexture}"
npx gltf-transform uastc "$D/gull-k.glb" "$D/gull-k2.glb" --level 2 --rdo 2 --zstd 18 --slots "baseColorTexture"
npx gltf-transform meshopt "$D/gull-k2.glb" "$D/gull.glb" --level medium
rm "$D/gull-k.glb" "$D/gull-k2.glb"
ls -la "$D/gull.glb"

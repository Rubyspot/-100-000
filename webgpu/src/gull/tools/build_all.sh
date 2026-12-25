#!/bin/sh
# Rebuilds the gull from scratch: textures, Blender model and clips, packing,
# compression, sounds. Output goes to webgpu/assets/gull/.
# Needs: Blender as a Python module (pip install bpy==5.3.1) in $BPY_PY,
# Piper TTS + faster-whisper venv in $TTS_PY, toktx on PATH, node with
# @gltf-transform/cli 4.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${OUT:-/tmp/gullout}; SND=${SND:-/tmp/gullsnd}
BPY_PY=${BPY_PY:-/opt/bvenv/bin/python}; TTS_PY=${TTS_PY:-/opt/tts/bin/python}
ASSETS=$HERE/../../../assets/gull
mkdir -p "$OUT" "$SND" "$ASSETS/sounds"
cd "$HERE"
$BPY_PY textures.py "$OUT"
$BPY_PY build_gull.py "$OUT"
node pack.mjs "$OUT"
sh compress.sh "$OUT"
$TTS_PY sounds.py "$SND"
cp "$OUT/gull.glb" "$ASSETS/gull.glb"
for f in "$SND"/*.wav; do n=$(basename "$f" .wav); ffmpeg -loglevel error -y -i "$f" -ac 1 -ar 48000 -c:a libmp3lame -b:a 96k "$ASSETS/sounds/$n.mp3"; done
python3 - "$OUT" "$SND" "$ASSETS" <<'PY'
import json, sys
o, s, a = sys.argv[1:4]
m = json.load(open(f'{o}/gull-meta.json')); m['sounds'] = json.load(open(f'{s}/sounds.json'))
t = json.dumps(m, separators=(',', ':')); assert 'NaN' not in t
open(f'{a}/gull.json', 'w').write(t)
PY
ls -la "$ASSETS"

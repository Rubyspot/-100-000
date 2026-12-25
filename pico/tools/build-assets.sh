#!/usr/bin/env bash
# Builds pico/app/src/main/assets from the website's own assets (../assets).
# PICO's Spatial SDK loads .spz/.ply splats, .glb models, .jpg and .mp3 from
# the APK's assets, so the .sog splats are converted to upright .spz here.
# Needs Node (npx fetches @playcanvas/splat-transform).
set -euo pipefail
cd "$(dirname "$0")/.."
SITE=..
OUT=app/src/main/assets
mkdir -p "$OUT/jane" "$OUT/world" "$OUT/models" "$OUT/audio"
ST="npx -y @playcanvas/splat-transform@3.13.1 -w"

# Jane's scans are y-down. Flip upright, scale to 1.75 m, feet at the origin,
# body axis on the origin (numbers from jane/splat-jane.js JANE_SCANS).
jane() { # name src height feetY cx cz
  local k; k=$(python3 -c "print(1.75/$3)")
  local tx ty tz
  tx=$(python3 -c "print(-($5)*$k)"); ty=$(python3 -c "print(($4)*$k)"); tz=$(python3 -c "print(($6)*$k)")
  $ST "$2" -r 180,0,0 -s "$k" -t "$tx,$ty,$tz" "$OUT/jane/$1.spz"
}
jane sing    $SITE/assets/jane/sing-677k.spz 1.80  -0.065 -0.098 -0.193
jane surf    $SITE/assets/jane/surf-500k.sog 1.634 -0.065 -0.003 -0.19
jane heart   $SITE/assets/jane/heart-150k.sog 1.80 -0.066 -0.105 -0.188
jane jetski  $SITE/assets/jane/jetski-75k.sog 1.634 -0.065 -0.003 -0.19

# The room scan behind the portal (Ilia's pick, Nov 18: Room splat 2), upright.
$ST $SITE/assets/room2-400k.sog -r 180,0,0 "$OUT/world/room.spz"
cp $SITE/assets/outside.jpg "$OUT/world/outside.jpg"

cp $SITE/assets/seagull/seagull.glb $SITE/assets/seagull/bill.glb "$OUT/models/"
cp $SITE/jetski/audio/seagulls-love-too.mp3 $SITE/jetski/audio/on-my-own.mp3 "$OUT/audio/"
ls -la "$OUT"/*

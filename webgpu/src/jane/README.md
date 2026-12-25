# Rigged Jane (work in progress)

Jane as a MetaHuman mesh with face and body animation, for the WebGPU rebuild.
Waiting on Ilia's MetaHuman export (Unreal: Assemble, DCC Export pipeline: head
and body `.dna` plus textures; hair cards and clothes as FBX).

- `tools/dna_bake.py`: evaluates the MetaHuman face rig (raw controls, PSD
  correctives, joint matrix, LOD0 blend shapes) offline and bakes the 52 ARKit
  shapes as morph targets on one LOD. Only the neck chain, head and eyes stay
  skinned. Needs PyDNA from Epic's MetaHuman-DNA-Calibration repo, built from
  source (`cmake` + `pip install swig`; the PyDNACalib target can fail, PyDNA is
  enough), on `PYDNA_PATH`. Checked on Epic's sample head: jaw, smile, blink and
  brows deform correctly at LOD1 (32k triangles with teeth, eyes, lashes).
- `tools/arkit_map.py`: ARKit-52 to MetaHuman `CTRL_expressions` table.
- `arkit.js`: ARKit names, moods, visemes.
- `face.js`: mixes mood, mocap clip (the face thread's JSON), lip-sync, blinks
  and gaze into the morphs; eyes turn by their bones.
- `lipsync.js`: mouth shapes from her voice's spectrum (AnalyserNode) or a level.
- `viewer.html?glb=...&w=jawOpen:1`: still render of a baked head with weights.

Next: body (MetaHuman body DNA, two-bone IK gestures, breathing, head look-at),
`index.js` with `createJane(ctx)` per the shell contract, greeting flow, voice.

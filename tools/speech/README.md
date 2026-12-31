# How Jane speaks

Every phrase has lips, face, hands and body of its own, on one clock with its sound:

1. `lines.py`: the phrases. `speak.py` says them with the stand-in voice (Kokoro, on this computer) and writes down when every sound starts and ends; `words.py` finds the words and their stressed vowels.
2. `lips.py`: sounds to mouth shapes (full closures for m b p, teeth on lip for f v, early rounding, jaw and lips apart), plus smile, eyebrows on stressed words and blinks.
3. `acting.py`: what she does on which word: hand poses, body, head, mood, glances. `body.py` turns that into motion: captured hips, legs and spine, arms by inverse kinematics.
4. `build.py all`: writes `house/assets/jane_face.json` and `house/assets/speech.bin`, which `house/house.js` plays (`jane.say(text)`).

`ue_face.py`, `design.py`, `facelib.py`, `facefit2.py`: how her MetaHuman face rig was sampled in Unreal and turned into a formula. `visit.py` films the real page frame by frame, `cards.py` lists the subtitle breaks, `speed.py` checks how fast her hands move.

The scripts run from a working folder with this folder's files in `sp/`; the working copy with its data is in the Unreal project, `Scripts/webxr_build/site/speech`.

With a recording of a phrase, step 1 takes its timing from the recording instead; the rest stays the same. `?voice=1` plays the sound files in `jane/voice`.

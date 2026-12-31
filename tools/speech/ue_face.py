"""
The Google GNM face capture (jane/face-anim/face_animation_metahuman81.json) on Jane's real MetaHuman face rig -> bone transforms for the WebXR Jane.
Puts the capture's curves into AS_Face_fromvideo IN MEMORY of this commandlet only (never saved), then runs webxr_export_facepose.py on it.

    UnrealEditor-Cmd.exe "<project>.uproject" -run=pythonscript "-script=<this> <out dir> <metahuman81.json>" -nullrhi -unattended
"""
import json, os, sys, traceback
import unreal
OUT, SRC = sys.argv[1], sys.argv[2]; PATH = "/Game/FaceANIM/AS_Face_fromvideo"; FLT = unreal.RawCurveTrackTypes.RCT_FLOAT
try:
    d = json.load(open(SRC)); anim = unreal.load_asset(PATH); ctl = anim.controller; fps = d["fps"]; W = d["weights"]
    have = [str(n) for n in unreal.AnimationLibrary.get_animation_curve_names(anim, FLT)]; col = {n: i for i, n in enumerate(d["names"])}
    L = anim.get_play_length(); F = min(len(W), int(L * fps) + 1); done = 0
    for n, i in col.items():                               # GNM reads closed eyes as half closed when she leans back: 0.55 already means shut
        if False:
            for r in W: x = min(1.0, max(0.0, (r[i] - 0.08) / 0.5)); r[i] = x * x * (3 - 2 * x)
    ctl.open_bracket("gnm face, memory only", False)
    try:
        for n in have:
            i = col.get(n)
            v = [(0.0, 0.0)] if i is None else [(f / fps, float(W[f][i])) for f in range(F)]
            keys = []
            for t, x in v:
                k = unreal.RichCurveKey(); k.set_editor_property("time", t); k.set_editor_property("value", x); k.set_editor_property("interp_mode", unreal.RichCurveInterpMode.RCIM_LINEAR); keys.append(k)
            if not ctl.set_curve_keys(unreal.AnimationCurveIdentifierExtensions.get_curve_identifier(anim.get_editor_property("skeleton"), n, FLT), keys, False): raise RuntimeError("set_curve_keys " + n)
            done += i is not None
    finally:
        ctl.close_bracket(False)
    unreal.log("[webxr_face] gnm curves in: %d of %d, frames %d" % (done, len(col), F))
    here = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), "Scripts", "webxr_export_facepose.py")
    sys.argv = [here, OUT, PATH, str(fps)]
    exec(compile(open(here, encoding="utf-8").read(), here, "exec"))
except Exception:
    unreal.log_error("[webxr_face] " + traceback.format_exc())

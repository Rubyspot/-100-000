"""ARKit-52 face shapes as MetaHuman raw controls (CTRL_expressions.*).

Hand-made from the control names' meaning, following the same idea as UE's
ARKit mapping pose asset. "L" on both sides means the character's own left.
"""

ARKIT_NAMES = [
    'eyeBlinkLeft', 'eyeLookDownLeft', 'eyeLookInLeft', 'eyeLookOutLeft', 'eyeLookUpLeft', 'eyeSquintLeft', 'eyeWideLeft',
    'eyeBlinkRight', 'eyeLookDownRight', 'eyeLookInRight', 'eyeLookOutRight', 'eyeLookUpRight', 'eyeSquintRight', 'eyeWideRight',
    'jawForward', 'jawLeft', 'jawRight', 'jawOpen', 'mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthLeft', 'mouthRight',
    'mouthSmileLeft', 'mouthSmileRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthDimpleLeft', 'mouthDimpleRight',
    'mouthStretchLeft', 'mouthStretchRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper',
    'mouthPressLeft', 'mouthPressRight', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
    'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'cheekPuff',
    'cheekSquintLeft', 'cheekSquintRight', 'noseSneerLeft', 'noseSneerRight', 'tongueOut',
]


def _lr(fmt, w=1.0):
    return {fmt.format('L'): w, fmt.format('R'): w}


def _q(stem, w=1.0):  # UL UR DL DR
    return {stem + s: w for s in ('UL', 'UR', 'DL', 'DR')}


ARKIT_TO_CTRL = {}
for side, S, inward, outward in (('Left', 'L', 'Right', 'Left'), ('Right', 'R', 'Left', 'Right')):
    ARKIT_TO_CTRL.update({
        'eyeBlink' + side: {'eyeBlink' + S: 1.0},
        'eyeLookDown' + side: {'eyeLookDown' + S: 1.0},
        'eyeLookIn' + side: {'eyeLook' + inward + S: 1.0},
        'eyeLookOut' + side: {'eyeLook' + outward + S: 1.0},
        'eyeLookUp' + side: {'eyeLookUp' + S: 1.0},
        'eyeSquint' + side: {'eyeSquintInner' + S: 1.0},
        'eyeWide' + side: {'eyeWiden' + S: 1.0},
        'mouthSmile' + side: {'mouthCornerPull' + S: 1.0},
        'mouthFrown' + side: {'mouthCornerDepress' + S: 1.0},
        'mouthDimple' + side: {'mouthDimple' + S: 1.0},
        'mouthStretch' + side: {'mouthStretch' + S: 1.0},
        'mouthPress' + side: {'mouthPressU' + S: 1.0, 'mouthPressD' + S: 1.0},
        'mouthLowerDown' + side: {'mouthLowerLipDepress' + S: 1.0},
        'mouthUpperUp' + side: {'mouthUpperLipRaise' + S: 1.0},
        'browDown' + side: {'browDown' + S: 1.0, 'browLateral' + S: 0.6},
        'browOuterUp' + side: {'browRaiseOuter' + S: 1.0},
        'cheekSquint' + side: {'eyeCheekRaise' + S: 1.0},
        'noseSneer' + side: {'noseWrinkle' + S: 1.0},
    })
ARKIT_TO_CTRL.update({
    'jawForward': {'jawFwd': 1.0},
    'jawLeft': {'jawLeft': 1.0},
    'jawRight': {'jawRight': 1.0},
    'jawOpen': {'jawOpen': 1.0},
    'mouthClose': _q('mouthLipsTogether'),
    'mouthFunnel': _q('mouthFunnel'),
    'mouthPucker': {**_q('mouthLipsPurse'), **_q('mouthLipsTowards', 0.6)},
    'mouthLeft': {'mouthLeft': 1.0},
    'mouthRight': {'mouthRight': 1.0},
    'mouthRollLower': _lr('mouthLowerLipRollIn{}'),
    'mouthRollUpper': _lr('mouthUpperLipRollIn{}'),
    'mouthShrugLower': {'jawChinRaiseDL': 1.0, 'jawChinRaiseDR': 1.0},
    'mouthShrugUpper': {'jawChinRaiseUL': 1.0, 'jawChinRaiseUR': 1.0},
    'browInnerUp': _lr('browRaiseIn{}'),
    'cheekPuff': _lr('mouthCheekBlow{}'),
    'tongueOut': {'tongueOut': 1.0, 'jawOpen': 0.0},
})

# ARKit's mouthClose is meant to be used together with jawOpen (lips meet while
# the jaw hangs open), so its delta is taken relative to an open jaw.
BASE_POSE = {'mouthClose': {'jawOpen': 1.0}}

assert set(ARKIT_TO_CTRL) == set(ARKIT_NAMES), set(ARKIT_NAMES) ^ set(ARKIT_TO_CTRL)

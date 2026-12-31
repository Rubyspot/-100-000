"""The face controls Jane's speech uses: knob -> MetaHuman face curves it moves together."""
LR=lambda *n:[x+s for x in n for s in'LR']
Q=lambda n:[n+s for s in('UL','UR','DL','DR')]
KNOBS={
 'jaw':['jawOpen'],'fwd':['jawFwd'],'jawL':['jawLeft'],'jawR':['jawRight'],'chin':['jawChinRaiseDL','jawChinRaiseDR','jawChinRaiseUL','jawChinRaiseUR'],
 'close':Q('mouthLipsTogether'),'funnel':Q('mouthFunnel'),'purse':Q('mouthLipsPurse'),'towards':Q('mouthLipsTowards'),'press':Q('mouthPress'),'tight':Q('mouthLipsTighten'),
 'pullL':['mouthCornerPullL'],'pullR':['mouthCornerPullR'],'sharp':LR('mouthSharpCornerPull'),'dimple':LR('mouthDimple'),'stretch':LR('mouthStretch'),'sad':LR('mouthCornerDepress'),
 'up':LR('mouthUpperLipRaise'),'down':LR('mouthLowerLipDepress'),'bite':LR('mouthLowerLipBite'),'rollD':LR('mouthLowerLipRollIn'),'rollU':LR('mouthUpperLipRollIn'),
 'tongueUp':['tongueUp'],'tipUp':['tongueTipUp'],'tongueOut':['tongueOut'],'tongueIn':['tongueIn'],
 'browInL':['browRaiseInL'],'browInR':['browRaiseInR'],'browOutL':['browRaiseOuterL'],'browOutR':['browRaiseOuterR'],'browDown':LR('browDown'),'browLat':LR('browLateral'),
 'blink':LR('eyeBlink'),'wide':LR('eyeWiden'),'squint':LR('eyeSquintInner'),'cheek':LR('eyeCheekRaise'),'lookD':LR('eyeLookDown'),'nose':LR('noseWrinkle'),'nasal':LR('noseNasolabialDeepen'),'mouthL':['mouthLeft'],'mouthR':['mouthRight'],
}
NAMES=list(KNOBS); MOUTH=NAMES[:26]+['nose','nasal','mouthL','mouthR','cheek']; EYES=['browInL','browInR','browOutL','browOutR','browDown','browLat','blink','wide','squint','cheek','lookD','nose']

import json,glob,sys
sys.path.insert(0,'sp'); from lines import L
MERGE={'ɔnðə':2,'hædtʊ':2,'fɚðə':2,'fɚðɪ':2,'fɚðɪ':2}
def words(d):
    """phoneme words: [phonemes, start, end, time of the stressed vowel]"""
    V='iɪeɛæɑɔoʊuʌəɚɜaɐᵻ'; W=[]; cur=[]
    for p,a,b in d['ph']+[[' ',d['dur'],d['dur']]]:
        if p==' ' or p in ',.!?…':
            if cur:
                s=''.join(x[0] for x in cur); k=next((i for i,x in enumerate(cur) if x[0]=='ˈ'),None); k=next((i for i,x in enumerate(cur) if x[0]=='ˌ'),0) if k is None else k
                v=next((x[1] for x in cur[k:] if x[0] in V),cur[0][1]); W.append([s,cur[0][1],cur[-1][2],v]); cur=[]
        else: cur.append((p,a,b))
    return W
def textwords(d):
    """start of every written word"""
    T=d['text'].split(); W=words(d); out=[]; 
    for w in W:
        if w[0].replace('ˈ','').replace('ˌ','')=='huː': continue   # Woo hoo
        n=MERGE.get(w[0].replace('ˈ','').replace('ˌ',''),1)
        for i in range(n): out.append(round(w[1]+(w[2]-w[1])*i/n,3))
    assert len(out)==len(T),(d['text'],len(out),len(T),[w[0] for w in W]); return out
if __name__=='__main__':
    for id,t,_ in L:
        d=json.load(open(f'sp/v/{id}.json')); textwords(d); print(id,'%.2f'%d['dur'],' '.join(f'{i}:{w[0]}@{w[3]:.2f}' for i,w in enumerate(words(d))))

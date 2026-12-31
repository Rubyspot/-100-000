import json,struct
b=open('site/house/assets/talk.bin','rb').read(); n=struct.unpack_from('<I',b)[0]; h=json.loads(b[4:4+n]); print(h['fps'],[(c['name'],c['n']) for c in h['clips']]); print(' '.join(h['bones']))
g=open('site/house/assets/jane_72.glb','rb').read(); n=struct.unpack_from('<I',g,12)[0]; j=json.loads(g[20:20+n]); print([(a['name'],len(a['channels']),j['accessors'][a['samplers'][0]['input']]['count']) for a in j['animations']])

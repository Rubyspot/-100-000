"""visit.py out.mp4 seconds_welcome seconds_after : films the real page, frame by frame, from arrival: guest's view left, close-up right"""
import sys,os,http.server,threading,functools,subprocess,tempfile,json,wave,numpy as np,shutil
out,sec1,sec2=sys.argv[1],float(sys.argv[2]),float(sys.argv[3]); D=tempfile.mkdtemp(prefix='visit_',dir='sp'); done=threading.Event(); info={}
pre='''<script>const say=t=>fetch('/__log',{method:'POST',body:String(t)}); addEventListener('unhandledrejection',e=>say('ERR '+(e.reason?.stack||e.reason))); addEventListener('error',e=>say('ERR '+e.message));
window.V={on:false,t:0,q:[],raf:[],id:1e9}; {const pn=performance.now.bind(performance),ra=requestAnimationFrame.bind(window),st=setTimeout.bind(window),ct=clearTimeout.bind(window); V.st=st;
performance.now=()=>V.on?V.t:pn(); window.requestAnimationFrame=f=>V.on?(V.raf.push(f),++V.id):ra(t=>{if(V.on)V.raf.push(f);else f(t)}); window.setTimeout=(f,ms=0,...a)=>{if(!V.on||ms<1)return st(f,ms,...a);V.q.push({at:V.t+ms,f:()=>f(...a),id:++V.id});return V.id}; window.clearTimeout=i=>{V.q=V.q.filter(x=>x.id!==i);ct(i)};
V.start=()=>{V.t=pn();V.on=true}; V.step=ms=>{V.t+=ms; for(const x of V.q.filter(x=>x.at<=V.t).sort((a,b)=>a.at-b.at)){V.q=V.q.filter(y=>y!==x);x.f()} const r=V.raf;V.raf=[];r.forEach(f=>f(V.t))}} </script>'''
drv='''const W=920,H=1080,W2=700; const until=async f=>{while(!f())await new Promise(r=>V.st(r,50))}; await until(()=>window.__debug&&window.__house&&__house.root&&__jane.letters);
await __jane.letters.ready; const D=__debug,S=D.state,A=sceneApi,T=A.THREE,J=__jane; await until(()=>S.running); await __house.ready; const cv=document.createElement('canvas');cv.width=W+W2;cv.height=H;const g=cv.getContext('2d'); const r=A.renderer; r.setPixelRatio(1); let n=0; const F=30;
const close=new T.PerspectiveCamera(15,W2/H,.05,100),wide=new T.PerspectiveCamera(66,W/H,.05,100),hp=new T.Vector3(),aim=new T.Vector3(),eye=new T.Vector3(); let head; __house.jane.root.traverse(o=>{if(o.isBone&&o.name==='head')head=o});
const shoot=async()=>{ A.camera.getWorldPosition(eye); head.getWorldPosition(hp);hp.y+=.075; if(!aim.x)aim.copy(hp); aim.lerp(hp,n<20?.25:.12); r.setSize(W,H,false); const root=J.root.position;
 wide.position.copy(eye); wide.lookAt(root.x*.75+eye.x*.25-.02,1.12,root.z*.75+eye.z*.25); wide.updateMatrixWorld(); r.render(A.scene,wide); g.drawImage(r.domElement,0,0,W,H); const m=J.letters.mesh.visible; J.letters.mesh.visible=false; const hid=[D.playBall,J.jetskiBtn].map(o=>[o,o.visible]); hid.forEach(([o])=>o.visible=false);
 close.position.copy(eye).lerp(aim,.42); close.lookAt(aim.x,aim.y-.05,aim.z); close.updateMatrixWorld(); r.render(A.scene,close); g.drawImage(r.domElement,W,0,W2,H); J.letters.mesh.visible=m; hid.forEach(([o,v])=>o.visible=v);
 const b=await new Promise(f=>cv.toBlob(f,'image/jpeg',.93)); await fetch('/f/'+String(n++).padStart(5,'0'),{method:'POST',body:b}); };
const marks=[]; let seen=J.st.history.length, ballAt=null, skiAt=null; const run=async s=>{for(let i=0;i<s*F;i++){V.step(1000/F); await new Promise(r=>V.st(r,0)); if(J.st.history.length!==seen){seen=J.st.history.length;marks.push([J.st.history.at(-1).slice(6),n/F])} if(D.playBall.visible&&ballAt===null){ballAt=n/F} if(J.jetskiBtn.visible&&skiAt===null)skiAt=n/F; for(const k of ['ball_l','ball_r']){const p=feet[k].getWorldPosition(new T.Vector3());(trace[k]??=[]).push([p.x,p.y,p.z])} if(!NOFILM)await shoot();else n++;}}; const NOFILM=NOF_,feet={},trace={}; __house.jane.root.traverse(o=>{if(o.isBone&&/^ball_[lr]$/.test(o.name))feet[o.name]=o}); //FEET

S.fixedT=undefined; V.start(); for(let i=0;i<4;i++)V.step(33); for(let i=0;i<900&&!S.arrived;i++){V.step(50); if(i%3===0)await new Promise(r=>V.st(r,0))}
await say('T '+S.arrived+' start '+S.start+' now '+V.t); await run(SEC1); if(SEC2){ const c=n/F; aim.x=0; dispatchEvent(new Event('scene:video-start')); for(let i=0;i<20;i++)V.step(33); D.playBall.visible=false; dispatchEvent(new Event('scene:video-end')); skiAt=null; await run(SEC2); await say('CUT '+c);} for(const k in trace){const p=trace[k],v=[];for(let i=1;i<p.length;i++)v.push([Math.hypot(p[i][0]-p[i-1][0],p[i][2]-p[i-1][2])*30,i/30,(p[i][1])]);const slow=v.filter(x=>x[0]>.12);const w=[];let last=-9;for(const x of slow){if(x[1]-last>.4)w.push([x[1].toFixed(1),0]);w.at(-1)[1]=Math.max(w.at(-1)[1],x[0]).toFixed(2);last=x[1]}await say('feet '+k+' heights '+Math.min(...p.map(x=>x[1])).toFixed(3)+' '+Math.max(...p.map(x=>x[1])).toFixed(3)+' moving at '+JSON.stringify(w)+' path '+[0,15,30,60,100,140,200,240,300,380,480].filter(i=>p[i]).map(i=>p[i][0].toFixed(2)+'/'+p[i][2].toFixed(2)).join(' '))} await say('MARKS '+JSON.stringify(marks)); await say('play button at '+ballAt+' jetski at '+skiAt);'''.replace('SEC1',str(sec1)).replace('SEC2',str(sec2)).replace('NOF_','true' if os.environ.get('NOFILM') else 'false')
class S(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.js':'text/javascript'}
    def log_message(s,*a): pass
    def do_GET(s):
        if s.path.startswith('/t.html'):
            t=open('site/index.html',encoding='utf-8').read().replace('<script type="importmap">',pre+'<script type="importmap">',1).replace('</body>',"<script type=module>try{"+drv+"}catch(e){await say('CRASH '+(e.stack||e))}say('DONE')</script></body>",1); b=t.encode(); s.send_response(200); s.send_header('Content-Type','text/html'); s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b)
        else: super().do_GET()
    def do_POST(s):
        b=s.rfile.read(int(s.headers['Content-Length'])); s.send_response(204); s.end_headers()
        if s.path.startswith('/f/'): open(f'{D}/{s.path[3:]}.jpg','wb').write(b); return
        b=b.decode()
        if b.startswith('MARKS '): info['m']=json.loads(b[6:])
        elif b=='DONE': done.set()
        print(b[:900],flush=True)
sv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(S,directory='site')); sv.handle_error=lambda *a:None; threading.Thread(target=sv.serve_forever,daemon=True).start()
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td:
    c=subprocess.Popen([r'C:\Program Files\Google\Chrome\Application\chrome.exe','--headless=new','--no-first-run','--mute-audio','--autoplay-policy=no-user-gesture-required','--user-data-dir='+td,'--window-size=1200,1100','--use-angle=d3d11',f'http://127.0.0.1:{sv.server_port}/t.html?autostart&fps=0'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    ok=done.wait(float(os.environ.get('WAIT',110))); c.terminate(); c.wait(10)
n=len(os.listdir(D)); fps=30; print('frames',n,ok); sys.path.insert(0,'sp'); from lines import L
au=np.zeros(int((n/fps+1)*24000)); ids={t:i for i,t,_ in L}
for text,a in info.get('m',[]):
    i=ids[text]; pre_=.9 if i=='a2' else .25; w=wave.open(f'sp/v/{i}.wav'); x=np.frombuffer(w.readframes(w.getnframes()),'<i2')/32767.; k=int((a+pre_)*24000); au[k:k+len(x)]+=x[:max(0,len(au)-k)]
with wave.open(D+'/a.wav','wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes((au*30000).astype('<i2').tobytes())
if len(os.listdir(D))>1: subprocess.run(['ffmpeg','-y','-v','error','-framerate',str(fps),'-i',D+'/%05d.jpg','-i',D+'/a.wav','-shortest','-c:v','libx264','-crf','24','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-movflags','+faststart',out],check=True); subprocess.run(['ffmpeg','-y','-v','error','-i',out,'-vf','fps=1,scale=520:-1,tile=6x6','-frames:v','1',out[:-4]+'.jpg'],check=True)
shutil.rmtree(D,ignore_errors=True)

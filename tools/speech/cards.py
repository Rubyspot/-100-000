import subprocess,http.server,threading,functools,tempfile,sys,json; sys.path.insert(0,'sp'); from lines import L
import re; done=threading.Event(); im=re.sub(r'\?v=\w+','',re.search(r'<script type="importmap">.*?</script>',open('site/index.html',encoding='utf-8').read(),re.S).group(0))
from words import textwords
D={i:textwords(json.load(open(f'sp/v/{i}.json'))) for i,_,_ in L}
pg=im+'''<script type=module>const {phrases}=await import('./jane/letters.js'); const f=await (await fetch('jane/letters.json')).json(); const g=c=>f.glyphs[c]||f.glyphs[{'’':"'"}[c]]; const m=s=>{let w=0;for(const c of s)w+=/\\s/.test(c)?f.space:(g(c)?.w||0)+.05;return w}; const L=LL,D=DD; let o='';for(const [i,t] of L){const p=phrases(t,m,14.8,D[i]);const at=p.map(x=>D[i][x.from]);o+=i+'  '+p.map((x,k)=>at[k].toFixed(1)+' '+x.join(' / ').replaceAll('\\u00a0','_')).join('   |   ')+'\\n'} await fetch('/r',{method:'POST',body:o})</script>'''.replace('LL',json.dumps(L)).replace('DD',json.dumps(D))
class S(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.js':'text/javascript'}
    def log_message(s,*a): pass
    def do_GET(s):
        if s.path=='/p.html': b=pg.encode(); s.send_response(200); s.send_header('Content-Type','text/html;charset=utf-8'); s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b)
        else: super().do_GET()
    def do_POST(s): print(s.rfile.read(int(s.headers['Content-Length'])).decode()); s.send_response(204); s.end_headers(); done.set()
sv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(S,directory='site')); threading.Thread(target=sv.serve_forever,daemon=True).start()
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td:
    c=subprocess.Popen([r'C:\Program Files\Google\Chrome\Application\chrome.exe','--headless=new','--user-data-dir='+td,f'http://127.0.0.1:{sv.server_port}/p.html'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); print(done.wait(25)); c.terminate(); c.wait(9)

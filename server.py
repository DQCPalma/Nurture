"""Francisco V2: private single-instance server, Python 3.11+, SQLite, no dependencies."""
import os, json, sqlite3, secrets, hashlib, hmac, time, re, threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import SimpleCookie
from urllib.parse import urlsplit
from datetime import datetime
ROOT=Path(__file__).parent
DB=Path(os.environ.get('FRANCISCO_DB',str(ROOT/'data'/'family.sqlite3')))
ORIGIN=os.environ.get('FRANCISCO_ORIGIN','http://localhost:8765').rstrip('/')
SECURE=ORIGIN.startswith('https://')
PRIVATE_SINGLE_FAMILY=os.environ.get('FRANCISCO_SINGLE_FAMILY','0')=='1'
TTL=30*86400
MAX=5*1024*1024
lock=threading.Lock(); limits={}
def conn():
    c=sqlite3.connect(DB,timeout=10); c.row_factory=sqlite3.Row; c.execute('PRAGMA foreign_keys=ON'); return c
def init():
    DB.parent.mkdir(parents=True,exist_ok=True); os.chmod(DB.parent,0o700)
    with conn() as c:
        c.executescript('''PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS families(id TEXT PRIMARY KEY, name TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 0, snapshot TEXT, updated INTEGER);
        CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,salt TEXT NOT NULL,password TEXT NOT NULL,family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,role TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS native_sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,session TEXT NOT NULL REFERENCES native_sessions(token) ON DELETE CASCADE,platform TEXT NOT NULL,push_token TEXT NOT NULL,UNIQUE(platform,push_token));
        CREATE TABLE IF NOT EXISTS push_queue(id TEXT PRIMARY KEY,device TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,rev INTEGER NOT NULL,created INTEGER NOT NULL,UNIQUE(device,rev));
        CREATE TABLE IF NOT EXISTS web_devices(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,session TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,endpoint TEXT UNIQUE NOT NULL,p256dh TEXT NOT NULL,auth TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS web_push_queue(id TEXT PRIMARY KEY,device TEXT NOT NULL REFERENCES web_devices(id) ON DELETE CASCADE,rev INTEGER NOT NULL,created INTEGER NOT NULL,UNIQUE(device,rev));
        CREATE TABLE IF NOT EXISTS invites(token TEXT PRIMARY KEY,family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
        ''')
    os.chmod(DB,0o600)
def token(): return secrets.token_urlsafe(32)
# Web Push (iPhone/Android home-screen web app). Keys are created by push_worker.py next to the DB, never in the repo.
VAPID=DB.parent/'webpush-vapid.json'
PUSH_HOSTS=('.push.apple.com','fcm.googleapis.com','.push.services.mozilla.com','.notify.windows.com')
def vapid_public():
    try: return json.loads(VAPID.read_text(encoding='utf-8'))['public']
    except (OSError,ValueError,KeyError): return ''
def push_endpoint_ok(ep):
    if not isinstance(ep,str) or len(ep)>1024: return False
    u=urlsplit(ep); h=(u.hostname or '').lower()
    return u.scheme=='https' and not u.username and not u.password and u.port in (None,443) and any(h==x.lstrip('.') or h.endswith(x) for x in PUSH_HOSTS)
def digest(s): return hashlib.sha256(s.encode()).hexdigest()
def password(p,s): return hashlib.pbkdf2_hmac('sha256',p.encode(),bytes.fromhex(s),600000).hex()
def now(): return int(time.time())
def uid(): return secrets.token_hex(16)
def clean(v,n=100): return isinstance(v,str) and 0<len(v.strip())<=n and len(v)<=n
def valid_id(v): return isinstance(v,str) and re.fullmatch(r'[A-Za-z0-9_-]{1,100}',v) is not None
def date(v):
    try: return isinstance(v,str) and len(v)<=35 and 'T' in v and bool(datetime.fromisoformat(v))
    except (ValueError,TypeError): return False
def number(v,lo,hi): return type(v) in (int,float) and lo<=v<=hi
def valid(s):
    if not isinstance(s,dict) or s.get('version')!=1: return False
    if not isinstance(s.get('babies'),list) or not 1<=len(s['babies'])<=100: return False
    ids=set()
    for b in s['babies']:
        if not isinstance(b,dict) or not valid_id(b.get('id')) or b['id'] in ids or not clean(b.get('name')) or not date(b.get('birth')) or not number(b.get('interval'),30,720): return False
        ids.add(b['id'])
    if s.get('active') not in ids or s.get('theme') not in ('light','dark','auto'): return False
    for k in ('entries','measures','appointments','observations'):
        a=s.get(k); seen=set()
        if not isinstance(a,list) or len(a)>30000: return False
        for x in a:
            if not isinstance(x,dict) or not valid_id(x.get('id')) or x['id'] in seen or x.get('baby') not in ids or not date(x.get('at')): return False
            seen.add(x['id'])
            if k=='entries' and (x.get('type') not in ('feed','diaper','sleep','health','memory','food') or (x['type']=='feed' and not number(x.get('ml'),0,10000)) or (x['type']=='sleep' and not number(x.get('minutes'),0,10080))): return False
    t=s.get('sleepTimers'); return isinstance(t,dict) and all(k in ids and date(v) for k,v in t.items())
class Error(Exception):
    def __init__(self,status,msg): self.status=status; self.msg=msg
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass # No sensitive paths, identifiers or request payloads in logs.
    def reply(self,status,data,cookie=None):
        raw=json.dumps(data,ensure_ascii=False,allow_nan=False).encode(); self.send_response(status); self.send_header('Content-Type','application/json; charset=utf-8'); self.send_header('Cache-Control','no-store'); self.send_header('X-Content-Type-Options','nosniff'); self.send_header('Referrer-Policy','no-referrer'); self.send_header('Content-Length',str(len(raw)))
        if cookie: self.send_header('Set-Cookie',cookie)
        self.end_headers(); self.wfile.write(raw)
    def cookie(self,t='',maxage=TTL): return f'fc_session={t}; HttpOnly; SameSite=Strict; Path=/; Max-Age={maxage}'+('; Secure' if SECURE else '')
    def native(self):
        return self.headers.get('X-Francisco-Native')=='1' and SECURE and not self.headers.get('Cookie') and not self.headers.get('Origin')
    def native_token(self):
        a=self.headers.get('Authorization',''); return a[7:] if a.startswith('Bearer ') and len(a)<=150 else ''
    def session(self,c):
        if self.native():
            return c.execute('SELECT u.* FROM users u JOIN native_sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?',(digest(self.native_token()),now())).fetchone()

        try: ck=SimpleCookie(self.headers.get('Cookie','')); t=ck['fc_session'].value
        except (KeyError,ValueError): return None
        return c.execute('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?',(digest(t),now())).fetchone()
    def new_session(self,c,user):
        t=token(); c.execute('DELETE FROM sessions WHERE expires<?',(now(),)); c.execute('INSERT INTO sessions VALUES(?,?,?)',(digest(t),user,now()+TTL)); return self.cookie(t)
    def body(self):
        if not self.native() and self.headers.get('Origin')!=ORIGIN: raise Error(403,'Origem não autorizada. Abre o endereço configurado.')
        if self.headers.get('Content-Type','').split(';')[0]!='application/json': raise Error(415,'Pedido inválido.')
        try: n=int(self.headers.get('Content-Length','0'))
        except ValueError: raise Error(400,'Pedido inválido.')
        if not 0<n<=MAX: raise Error(413,'Pedido demasiado grande.')
        try: d=json.loads(self.rfile.read(n),parse_constant=lambda x: (_ for _ in ()).throw(ValueError()))
        except (ValueError,UnicodeError): raise Error(400,'JSON inválido.')
        if not isinstance(d,dict): raise Error(400,'Pedido inválido.')
        return d
    def rate(self):
        k=self.client_address[0]; t=now()
        with lock:
            for key in list(limits):
                if limits[key][0]<t-900: del limits[key]
            start,n=limits.get(k,(t,0)); limits[k]=(start,n+1)
            if n>=30: raise Error(429,'Demasiadas tentativas. Tenta mais tarde.')
    def do_GET(self): self.run('GET')
    def do_POST(self): self.run('POST')
    def run(self,method):
        try:
            path=urlsplit(self.path).path
            if path=='/api/health' and method=='GET':
                with conn() as c: c.execute('SELECT 1 FROM families LIMIT 1').fetchone()
                self.reply(200,{'status':'ok','version':'4.3','privateMode':PRIVATE_SINGLE_FAMILY}); return
            if path.startswith('/api/'): self.api(method,path); return
            if method!='GET': raise Error(405,'Método inválido.')
            name={'/':'index.html','/index.html':'index.html','/cloud.js':'cloud.js','/intelligence.js':'intelligence.js','/v3.js':'v3.js','/extended.js':'extended.js','/knowledge.js':'knowledge.js','/reminders.js':'reminders.js','/v4.js':'v4.js','/native41.js':'native41.js','/vault42.js':'vault42.js','/v42.js':'v42.js','/merge.js':'merge.js','/sw.js':'sw.js','/manifest.webmanifest':'manifest.webmanifest','/icon-192.png':'icon-192.png','/icon-512.png':'icon-512.png','/docimport.js':'docimport.js','/version.js':'version.js','/updates.js':'updates.js','/onboarding.js':'onboarding.js','/webpush.js':'webpush.js','/report.js':'report.js','/vendor/jspdf/jspdf.umd.min.js':'vendor/jspdf/jspdf.umd.min.js','/vendor/fonts/inter-pdf.js':'vendor/fonts/inter-pdf.js','/store.js':'store.js','/vendor/pdf.min.js':'vendor/pdf.min.js','/vendor/pdf.worker.min.js':'vendor/pdf.worker.min.js','/vendor/mammoth.browser.min.js':'vendor/mammoth.browser.min.js','/vendor/tesseract/tesseract.min.js':'vendor/tesseract/tesseract.min.js','/vendor/tesseract/worker.min.js':'vendor/tesseract/worker.min.js','/vendor/tesseract/core/tesseract-core-lstm.wasm.js':'vendor/tesseract/core/tesseract-core-lstm.wasm.js','/vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js':'vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js','/vendor/tesseract/lang/por.traineddata':'vendor/tesseract/lang/por.traineddata'}.get(path)
            if not name: raise Error(404,'Página não encontrada.')
            mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json','.traineddata':'application/octet-stream'}[Path(name).suffix]; raw=(ROOT/'www'/name).read_bytes(); self.send_response(200); self.send_header('Content-Type',mime); self.send_header('Content-Length',str(len(raw))); self.send_header('Cache-Control','no-cache'); self.send_header('X-Content-Type-Options','nosniff'); self.send_header('X-Frame-Options','DENY'); self.send_header('Referrer-Policy','no-referrer'); self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://api.github.com; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
            if SECURE: self.send_header('Strict-Transport-Security','max-age=31536000')
            self.end_headers(); self.wfile.write(raw)
        except Error as e: self.reply(e.status,{'error':e.msg})
        except (BrokenPipeError,ConnectionResetError): pass
        except Exception as e: print('Erro interno:',type(e).__name__,flush=True); self.reply(500,{'error':'Erro interno. Os dados locais devem ser preservados.'})
    def api(self,m,p):
        d=self.body() if m=='POST' else {}; c=conn()
        try:
            if m=='POST': c.execute('BEGIN IMMEDIATE')
            u=self.session(c)
            if p in ('/api/register','/api/login') and m=='POST':
                self.rate(); e=d.get('email',''); pw=d.get('password',''); e=e.strip().lower() if isinstance(e,str) else ''
                if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',e) or len(e)>254 or not isinstance(pw,str) or not 12<=len(pw)<=256: raise Error(400,'Email válido e palavra-passe de 12 a 256 caracteres necessários.')
                if p.endswith('register'):
                    name=d.get('name'); invite=d.get('invite',''); familyname=d.get('family','Família')
                    if not clean(name) or not clean(familyname) or not isinstance(invite,str) or len(invite)>100: raise Error(400,'Verifica os campos.')
                    if c.execute('SELECT 1 FROM users WHERE email=?',(e,)).fetchone(): raise Error(409,'Não foi possível criar conta com este email.')
                    if invite:
                        i=c.execute('SELECT * FROM invites WHERE token=? AND expires>?',(digest(invite.strip()),now())).fetchone()
                        if not i: raise Error(400,'Convite inválido, utilizado ou expirado.')
                        f=i['family']; role='caregiver'; c.execute('DELETE FROM invites WHERE token=?',(i['token'],))
                    else:
                        if PRIVATE_SINGLE_FAMILY and c.execute('SELECT 1 FROM families LIMIT 1').fetchone(): raise Error(403,'Instalação privada: é necessário convite.')
                        f=uid(); role='owner'; c.execute('INSERT INTO families(id,name,updated) VALUES(?,?,?)',(f,familyname.strip(),now()))
                    user=uid(); salt=secrets.token_hex(16); c.execute('INSERT INTO users VALUES(?,?,?,?,?,?,?)',(user,e,name.strip(),salt,password(pw,salt),f,role))
                else:
                    a=c.execute('SELECT * FROM users WHERE email=?',(e,)).fetchone(); calculated=password(pw,a['salt'] if a else '00'*16)
                    if not a or not hmac.compare_digest(calculated,a['password']): raise Error(401,'Credenciais inválidas.')
                    user=a['id']
                if self.native():
                    t=token(); c.execute('DELETE FROM native_sessions WHERE expires<=?',(now(),)); c.execute('INSERT INTO native_sessions VALUES(?,?,?)',(digest(t),user,now()+TTL)); c.commit(); self.reply(200,{'ok':True,'token':t}); return
                cookie=self.new_session(c,user); c.commit(); self.reply(200,{'ok':True},cookie); return
            if not u: raise Error(401,'Sessão não iniciada ou expirada.')
            f=u['family']; family=c.execute('SELECT * FROM families WHERE id=?',(f,)).fetchone()
            if p=='/api/me' and m=='GET': self.reply(200,{'id':u['id'],'name':u['name'],'email':u['email'],'familyId':f,'familyName':family['name'],'role':u['role']}); return
            if p=='/api/sessions' and m=='GET':
                current=digest(self.native_token()) if self.native() else digest(SimpleCookie(self.headers.get('Cookie',''))['fc_session'].value)
                out=[]
                for kind,table in [('web','sessions'),('native','native_sessions')]:
                    for row in c.execute(f'SELECT token,expires FROM {table} WHERE user_id=? AND expires>?',(u['id'],now())):
                        out.append({'id':digest(row['token']),'kind':kind,'expires':row['expires'],'current':hmac.compare_digest(current,row['token'])})
                self.reply(200,{'sessions':out}); return
            if p=='/api/sessions/revoke' and m=='POST':
                table={'web':'sessions','native':'native_sessions'}.get(d.get('kind') if isinstance(d.get('kind'),str) else None)
                ident=d.get('id'); current=digest(self.native_token()) if self.native() else digest(SimpleCookie(self.headers.get('Cookie',''))['fc_session'].value)
                if not table or not isinstance(ident,str) or not re.fullmatch(r'[0-9a-f]{64}',ident): raise Error(400,'Sessão inválida.')
                match=next((x['token'] for x in c.execute(f'SELECT token FROM {table} WHERE user_id=?',(u['id'],)) if hmac.compare_digest(digest(x['token']),ident)),None)
                if not match: raise Error(404,'Sessão não encontrada.')
                if hmac.compare_digest(match,current): raise Error(400,'Usa Terminar sessão para a sessão atual.')
                c.execute(f'DELETE FROM {table} WHERE token=? AND user_id=?',(match,u['id'])); c.commit(); self.reply(200,{'ok':True}); return
            if p=='/api/state' and m=='GET': self.reply(200,{'rev':family['rev'],'state':json.loads(family['snapshot']) if family['snapshot'] else None,'updated':family['updated']}); return
            if p=='/api/webpush/key' and m=='GET':
                k=vapid_public()
                if not k: raise Error(404,'Notificações web ainda não configuradas no servidor.')
                self.reply(200,{'key':k}); return
            if p in ('/api/webpush/register','/api/webpush/remove') and m=='POST':
                if self.native(): raise Error(403,'Apenas na app web.')
                sess=digest(SimpleCookie(self.headers.get('Cookie',''))['fc_session'].value)
                if p.endswith('remove'):
                    c.execute('DELETE FROM web_devices WHERE session=?',(sess,)); c.commit(); self.reply(200,{'ok':True}); return
                ep=d.get('endpoint'); k=d.get('keys') if isinstance(d.get('keys'),dict) else {}
                if not push_endpoint_ok(ep) or not all(isinstance(k.get(x),str) and re.fullmatch(r'[A-Za-z0-9_\-=]{16,200}',k.get(x)) for x in ('p256dh','auth')): raise Error(400,'Subscrição inválida.')
                c.execute('DELETE FROM web_devices WHERE endpoint=? OR session=?',(ep,sess)); c.execute('INSERT INTO web_devices VALUES(?,?,?,?,?,?)',(uid(),u['id'],sess,ep,k['p256dh'],k['auth'])); c.commit(); self.reply(200,{'ok':True}); return
            if p=='/api/devices/register' and m=='POST':
                if not self.native(): raise Error(403,'Apenas sessão nativa.')
                platform=d.get('platform'); pt=d.get('token')
                if platform not in ('android','ios') or not isinstance(pt,str) or not re.fullmatch(r'[A-Za-z0-9_:\-.]{20,4096}',pt): raise Error(400,'Token inválido.')
                existing=c.execute('SELECT user_id FROM devices WHERE platform=? AND push_token=?',(platform,pt)).fetchone()
                if existing and existing['user_id']!=u['id']: raise Error(409,'Dispositivo já associado a outra conta. Retira-o primeiro.')
                c.execute('DELETE FROM devices WHERE platform=? AND push_token=?',(platform,pt)); c.execute('INSERT INTO devices VALUES(?,?,?,?,?)',(uid(),u['id'],digest(self.native_token()),platform,pt)); c.commit(); self.reply(200,{'ok':True}); return
            if p=='/api/devices/remove' and m=='POST':
                if not self.native(): raise Error(403,'Apenas sessão nativa.')
                c.execute('DELETE FROM devices WHERE session=?',(digest(self.native_token()),)); c.commit(); self.reply(200,{'ok':True}); return
            if p=='/api/sync' and m=='POST':
                if type(d.get('rev')) is not int or not valid(d.get('state')): raise Error(400,'Dados inválidos ou incompatíveis.')
                if d['rev']!=family['rev']: raise Error(409,'Há alterações mais recentes. Sincroniza novamente.')
                s=json.dumps(d['state'],ensure_ascii=False,allow_nan=False,separators=(',',':')); t=now(); r=family['rev']+1
                c.execute('UPDATE families SET rev=?,snapshot=?,updated=? WHERE id=?',(r,s,t,f))
                def feed_snapshot(st):
                    return sorted((x['id'],x['baby'],x['at'],x.get('ml')) for x in (st or {}).get('entries',[]) if x['type']=='feed')
                if feed_snapshot(json.loads(family['snapshot']) if family['snapshot'] else None)!=feed_snapshot(d['state']):
                    for dev in c.execute('SELECT d.id FROM devices d JOIN users u ON u.id=d.user_id JOIN native_sessions ns ON ns.token=d.session WHERE u.family=? AND u.id<>? AND ns.expires>?',(f,u['id'],t)).fetchall():
                        c.execute('DELETE FROM push_queue WHERE device=?',(dev['id'],)); c.execute('INSERT INTO push_queue VALUES(?,?,?,?)',(uid(),dev['id'],r,t))
                    for dev in c.execute('SELECT d.id FROM web_devices d JOIN users u ON u.id=d.user_id JOIN sessions s ON s.token=d.session WHERE u.family=? AND u.id<>? AND s.expires>?',(f,u['id'],t)).fetchall():
                        c.execute('DELETE FROM web_push_queue WHERE device=?',(dev['id'],)); c.execute('INSERT INTO web_push_queue VALUES(?,?,?,?)',(uid(),dev['id'],r,t))
                c.commit(); self.reply(200,{'rev':r,'updated':t}); return
            if p=='/api/members' and m=='GET': self.reply(200,{'members':[dict(x) for x in c.execute('SELECT id,name,role,email FROM users WHERE family=? ORDER BY role DESC,name',(f,))]}); return
            if p=='/api/logout' and m=='POST':
                if self.native():
                    c.execute('DELETE FROM native_sessions WHERE token=?',(digest(self.native_token()),)); c.commit(); self.reply(200,{'ok':True}); return
                ck=SimpleCookie(self.headers.get('Cookie','')); c.execute('DELETE FROM sessions WHERE token=?',(digest(ck['fc_session'].value),)); c.commit(); self.reply(200,{'ok':True},self.cookie('',0)); return
            if p in ('/api/invite','/api/revoke','/api/delete') and m=='POST':
                if u['role']!='owner': raise Error(403,'Apenas o administrador da família.')
                if p=='/api/invite':
                    t=token(); c.execute('DELETE FROM invites WHERE family=? OR expires<?',(f,now())); c.execute('INSERT INTO invites VALUES(?,?,?)',(digest(t),f,now()+86400)); c.commit(); self.reply(200,{'invite':t,'expires':now()+86400}); return
                if p=='/api/revoke':
                    c.execute("DELETE FROM users WHERE id=? AND family=? AND role='caregiver'",(d.get('id'),f)); c.commit(); self.reply(200,{'ok':True}); return
                if d.get('confirm')!='ELIMINAR': raise Error(400,'Confirmação necessária.')
                c.execute('DELETE FROM families WHERE id=?',(f,)); c.commit(); self.reply(200,{'ok':True},self.cookie('',0)); return
            raise Error(404,'Operação não encontrada.')
        finally: c.close()
if __name__=='__main__':
    host=os.environ.get('FRANCISCO_BIND','127.0.0.1');
    if host not in ('127.0.0.1','localhost'): raise SystemExit('Usa loopback e um proxy HTTPS privado.')
    init(); port=int(os.environ.get('PORT','8765')); print(f'Nurture V4.3.1 · {ORIGIN} · dados: {DB}',flush=True); ThreadingHTTPServer((host,port),Handler).serve_forever()

"""Private host launch and health diagnostics; no remote provisioning."""
import argparse, json, os, sys, urllib.request, urllib.error, ssl, subprocess
from pathlib import Path
from urllib.parse import urlsplit
ROOT=Path(__file__).resolve().parent

def origin(value):
    p=urlsplit(value)
    if p.scheme!='https' or not p.hostname or not p.hostname.endswith('.ts.net') or p.username or p.password or p.path not in ('','/') or p.query or p.fragment or p.port not in (None,443,8443,10000):
        raise argparse.ArgumentTypeError('Usa o URL HTTPS privado .ts.net indicado por Tailscale Serve.')
    return value.rstrip('/')

def check(url):
    def get(path):
        with urllib.request.urlopen(urllib.request.Request(url+path,headers={'Accept':'application/json'}),timeout=8,context=ssl.create_default_context()) as r:
            if r.geturl()!=url+path: raise ValueError('Redirecionamento inesperado')
            return json.load(r),dict(r.headers)
    health,headers=get('/api/health')
    assert health=={'status':'ok','version':'4.3','privateMode':True},'Servidor não é V4.3 em modo privado'
    manifest,_=get('/manifest.webmanifest');assert manifest['display']=='standalone'
    try: get('/api/state');raise ValueError('API aceitou pedido sem sessão')
    except urllib.error.HTTPError as e:
        if e.code!=401: raise
    return {'version':health['version'],'https':'certificado validado','api':'online','manifest':'ok','unauthenticated':'401'}

def main():
    p=argparse.ArgumentParser();sub=p.add_subparsers(dest='cmd',required=True)
    a=sub.add_parser('run');a.add_argument('--origin',required=True,type=origin);a.add_argument('--db',type=Path,required=True)
    b=sub.add_parser('check');b.add_argument('--origin',required=True,type=origin)
    c=p.parse_args()
    if c.cmd=='check':
        try: print(json.dumps(check(c.origin),ensure_ascii=False,indent=2))
        except Exception as e: print('Diagnóstico falhou:',str(e),file=sys.stderr);return 1
    else:
        db=c.db.expanduser().resolve();db.parent.mkdir(parents=True,exist_ok=True)
        env={**os.environ,'FRANCISCO_DB':str(db),'FRANCISCO_BIND':'127.0.0.1','PORT':'8765','FRANCISCO_ORIGIN':c.origin,'FRANCISCO_SINGLE_FAMILY':'1'}
        return subprocess.call([sys.executable,str(ROOT/'server.py')],cwd=ROOT,env=env)
    return 0
if __name__=='__main__': raise SystemExit(main())

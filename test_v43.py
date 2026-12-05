"""Synthetic two-caregiver HTTPS integration test. Local ephemeral TLS, not Tailscale."""
import tempfile, subprocess, sys, os, ssl, threading, json, urllib.request, urllib.error, http.cookiejar
from pathlib import Path
from http.server import ThreadingHTTPServer
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    t=Path(tmp);cert=t/'cert.pem';key=t/'key.pem'
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',str(key),'-out',str(cert)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    os.environ.update(FRANCISCO_DB=str(t/'db.sqlite3'),FRANCISCO_ORIGIN='https://localhost',FRANCISCO_SINGLE_FAMILY='1')
    import server
    server.init()
    def start(port=0):
        h=ThreadingHTTPServer(('127.0.0.1',port),server.Handler)
        context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);context.load_cert_chain(cert,key);h.socket=context.wrap_socket(h.socket,server_side=True)
        threading.Thread(target=h.serve_forever,daemon=True).start();return h
    h=start();port=h.server_port;base=f'https://localhost:{port}';server.ORIGIN=base
    def client():
        jar=http.cookiejar.CookieJar();return urllib.request.build_opener(urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=str(cert))),urllib.request.HTTPCookieProcessor(jar)),jar
    def req(c,p,data=None,status=200,origin=base):
        r=urllib.request.Request(base+p,data=None if data is None else json.dumps(data).encode(),headers={'Origin':origin,'Content-Type':'application/json'} if data is not None else {})
        try:
            with c.open(r,timeout=10) as f:actual=f.status;body=f.read();headers=f.headers
        except urllib.error.HTTPError as e:actual=e.code;body=e.read();headers=e.headers
        assert actual==status,(p,actual,status,body[:300]);return body,headers
    def api(c,p,data=None,status=200,origin=base):return json.loads(req(c,'/api/'+p,data,status,origin)[0])
    def reg(c,n,invite='',status=200):return api(c,'register',{'name':n,'email':n+'@example.test','password':'Strong-test-only-123','family':'Demo','invite':invite},status)
    a,aj=client();b,bj=client();c,cj=client()
    try:
        assert api(c,'health')=={'status':'ok','version':'4.3','privateMode':True};api(c,'state',status=401)
        assert json.loads(req(c,'/manifest.webmanifest')[0])['display']=='standalone'
        assert b"importScripts('./version.js')" in req(c,'/sw.js')[0] and b'NURTURE_VERSION' in req(c,'/version.js')[0]
        reg(a,'parent1');assert any(x.secure and x.has_nonstandard_attr('HttpOnly') for x in aj)
        reg(c,'outsider',status=403);inv=api(a,'invite',{})['invite'];reg(b,'parent2',inv);reg(c,'replay',inv,400)
        s={'version':1,'active':'demo','theme':'light','babies':[{'id':'demo','name':'Demo','birth':'2025-03-01T10:00','interval':180}],'entries':[],'measures':[],'appointments':[],'observations':[],'sleepTimers':{}}
        api(a,'sync',{'rev':0,'state':s});assert api(b,'state')['state']==s
        s['entries'].append({'id':'feed1','baby':'demo','at':'2025-03-05T10:00','type':'feed','ml':40});api(b,'sync',{'rev':1,'state':s});assert api(a,'state')['state']==s
        api(a,'sync',{'rev':1,'state':s},409);api(a,'sync',{'rev':2,'state':s},403,'https://wrong.example')
        h.shutdown();h.server_close();h=start(port);assert api(a,'state')['state']==s and api(b,'state')['rev']==2
        api(a,'revoke',{'id':api(b,'me')['id']});api(b,'state',status=401)
        print('PASS: HTTPS certificate verified by test client, secure cookies, PWA assets, private single-family invitation gate, two independent caregiver sessions, shared state, concurrent-write rejection, origin rejection, persistence after restart, revocation')
    finally:h.shutdown();h.server_close()

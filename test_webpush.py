"""Web Push (family notifications for the home-screen web app). Synthetic data only; no real push service is contacted."""
import os,sys,time,json,tempfile,subprocess,urllib.request,urllib.error,sqlite3,base64
from pathlib import Path
PORT=18767;BASE=f'http://127.0.0.1:{PORT}';ORIGIN='https://private.example.test';ROOT=Path(__file__).parent
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
 env={**os.environ,'PORT':str(PORT),'FRANCISCO_DB':d+'/test.sqlite3','FRANCISCO_ORIGIN':ORIGIN}; p=subprocess.Popen([sys.executable,str(ROOT/'server.py')],env=env,stdout=subprocess.DEVNULL)
 def req(path,data=None,token=None,cookie=None,status=200,native=True,want_cookie=False):
  h={'Content-Type':'application/json'}
  if native:h['X-Francisco-Native']='1'
  else:h['Origin']=ORIGIN
  if token:h['Authorization']='Bearer '+token
  if cookie:h['Cookie']='fc_session='+cookie
  r=urllib.request.Request(BASE+'/api/'+path,data=None if data is None else json.dumps(data).encode(),headers=h)
  try:
   with urllib.request.urlopen(r,timeout=5) as f:actual=f.status;body=json.load(f);setc=f.headers.get('Set-Cookie','')
  except urllib.error.HTTPError as e:actual=e.code;body=json.load(e);setc=''
  assert actual==status,(path,actual,body,status)
  return (body,setc.split('fc_session=')[1].split(';')[0]) if want_cookie else body
 try:
  for i in range(50):
   try:req('me',status=401);break
   except OSError:time.sleep(.1)
  a=req('register',{'name':'a','email':'a@example.test','password':'Strong-test-only-123','family':'Demo'})['token']
  inv=req('invite',{},a)['invite']
  _,b=req('register',{'name':'b','email':'b@example.test','password':'Strong-test-only-123','invite':inv},native=False,want_cookie=True)
  req('webpush/key',cookie=b,native=False,status=404)                      # not configured yet
  os.environ['FRANCISCO_DB']=env['FRANCISCO_DB'];os.environ['FRANCISCO_ORIGIN']=ORIGIN
  import push_worker
  keys=push_worker.vapid_keys();assert push_worker.vapid_keys()==keys        # created once, stable
  assert req('webpush/key',cookie=b,native=False)['key']==keys['public']
  # Valid browser-style subscription keys (synthetic)
  from cryptography.hazmat.primitives.asymmetric import ec
  from cryptography.hazmat.primitives import serialization
  ck=ec.generate_private_key(ec.SECP256R1())
  p256=base64.urlsafe_b64encode(ck.public_key().public_bytes(serialization.Encoding.X962,serialization.PublicFormat.UncompressedPoint)).rstrip(b'=').decode()
  auth=base64.urlsafe_b64encode(os.urandom(16)).rstrip(b'=').decode()
  good={'endpoint':'https://web.push.apple.com/QSyntheticTestToken_not_real','keys':{'p256dh':p256,'auth':auth}}
  for bad in ('http://web.push.apple.com/x','https://evil.test/x','https://web.push.apple.com.evil.test/x','https://user@web.push.apple.com/x'):
   req('webpush/register',{**good,'endpoint':bad},cookie=b,native=False,status=400)   # only known push services (no SSRF)
  req('webpush/register',{**good,'keys':{'p256dh':'x','auth':auth}},cookie=b,native=False,status=400)
  req('webpush/register',good,token=a,status=403)                         # native sessions use FCM, not web push
  req('webpush/register',good,cookie=b,native=False)
  req('webpush/register',good,cookie=b,native=False)                      # idempotent
  db=sqlite3.connect(env['FRANCISCO_DB']);assert db.execute('select count(*) from web_devices').fetchone()[0]==1
  s={'version':1,'active':'demo','theme':'light','babies':[{'id':'demo','name':'Demo','birth':'2025-03-01T10:00','interval':180}],'entries':[],'measures':[],'appointments':[],'observations':[],'sleepTimers':{}}
  req('sync',{'rev':0,'state':s},a)
  s['entries'].append({'id':'feed1','baby':'demo','at':'2025-03-05T10:00','type':'feed','ml':30});req('sync',{'rev':1,'state':s},a)
  assert db.execute('select count(*) from web_push_queue').fetchone()[0]==1
  # Real payload encryption (RFC 8291) with the HTTP call intercepted: nothing leaves the machine.
  import requests
  sent=[]
  class R:status_code=201;text='';headers={}
  def fake(url,data=None,headers=None,**k):sent.append((url,headers,data));return R()
  requests.post=fake
  assert push_worker.drain_web()==1
  url,h,body=sent[0];assert url==good['endpoint'] and h.get('Content-Encoding')=='aes128gcm' and h.get('Authorization','').startswith('vapid ') and b'feed' not in body and b'Demo' not in body
  assert db.execute('select count(*) from web_push_queue').fetchone()[0]==0
  # Expired subscription (410) is removed
  s['entries'][0]['ml']=40;req('sync',{'rev':2,'state':s},a)
  def gone(sub):raise push_worker.Gone()
  assert push_worker.drain_web(gone)==0 and db.execute('select count(*) from web_devices').fetchone()[0]==0
  # Logout removes the subscription with the session
  req('webpush/register',good,cookie=b,native=False);req('logout',{},cookie=b,native=False)
  assert db.execute('select count(*) from web_devices').fetchone()[0]==0
  # Author does not notify themselves; diaper-only changes do not notify
  _,b2=req('login',{'email':'b@example.test','password':'Strong-test-only-123'},native=False,want_cookie=True);req('webpush/register',good,cookie=b2,native=False)
  st=req('state',cookie=b2,native=False);s2=st['state'];s2['entries'].append({'id':'feed2','baby':'demo','at':'2025-03-05T13:00','type':'feed','ml':30});req('sync',{'rev':st['rev'],'state':s2},cookie=b2,native=False)
  assert db.execute('select count(*) from web_push_queue').fetchone()[0]==0
  s2['entries'].append({'id':'d1','baby':'demo','at':'2025-03-05T13:10','type':'diaper','pee':True});req('sync',{'rev':st['rev']+1,'state':s2},a)
  assert db.execute('select count(*) from web_push_queue').fetchone()[0]==0
  print('PASS: VAPID keys, key endpoint, subscription validation (no SSRF), web/native separation, queue on feed change, RFC8291 encryption without health data, 410 cleanup, logout cleanup, no self-notify')
 finally:p.terminate();p.wait(timeout=5)

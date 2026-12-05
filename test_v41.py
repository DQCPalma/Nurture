import os,sys,time,json,tempfile,subprocess,urllib.request,urllib.error,sqlite3
from pathlib import Path
PORT=18766;BASE=f'http://127.0.0.1:{PORT}';ORIGIN='https://private.example.test';ROOT=Path(__file__).parent
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
 env={**os.environ,'PORT':str(PORT),'FRANCISCO_DB':d+'/test.sqlite3','FRANCISCO_ORIGIN':ORIGIN}; p=subprocess.Popen([sys.executable,str(ROOT/'server.py')],env=env,stdout=subprocess.DEVNULL)
 def req(path,data=None,token=None,status=200,native=True,origin=None):
  h={'Content-Type':'application/json'}
  if native:h['X-Francisco-Native']='1'
  if token:h['Authorization']='Bearer '+token
  if origin:h['Origin']=origin
  r=urllib.request.Request(BASE+'/api/'+path,data=None if data is None else json.dumps(data).encode(),headers=h)
  try:
   with urllib.request.urlopen(r,timeout=5) as f:actual=f.status;body=json.load(f)
  except urllib.error.HTTPError as e:actual=e.code;body=json.load(e)
  assert actual==status,(path,actual,body,status);return body
 def reg(n,invite=''):return req('register',{'name':n,'email':n+'@example.test','password':'Strong-test-only-123','family':'Demo','invite':invite})['token']
 try:
  for i in range(50):
   try:req('me',status=401);break
   except OSError:time.sleep(.1)
  a=reg('a');b=reg('b',req('invite',{},a)['invite']);c=reg('c');req('me',token=a,native=False,status=401);req('sync',{},a,403,origin='https://evil.test')
  pt='test_fcm_token_not_real_123456'; req('devices/register',{'platform':'android','token':pt},b);req('devices/register',{'platform':'android','token':pt},c,409)
  s={'version':1,'active':'demo','theme':'light','babies':[{'id':'demo','name':'Demo','birth':'2025-03-01T10:00','interval':180}],'entries':[],'measures':[],'appointments':[],'observations':[],'sleepTimers':{}}
  req('sync',{'rev':0,'state':s},a);assert req('state',token=c)['state'] is None
  s['entries'].append({'id':'feed1','baby':'demo','at':'2025-03-05T10:00','type':'feed','ml':30});req('sync',{'rev':1,'state':s},a);assert req('state',token=b)['state']==s;req('sync',{'rev':1,'state':s},b,409)
  db=sqlite3.connect(env['FRANCISCO_DB']);assert db.execute('select count(*) from push_queue').fetchone()[0]==1
  os.environ['FRANCISCO_DB']=env['FRANCISCO_DB'];os.environ['FRANCISCO_ORIGIN']=ORIGIN
  import push_worker
  delivered=[];assert push_worker.drain(lambda platform,token:delivered.append((platform,token)))==1;assert delivered==[('android',pt)]
  req('sync',{'rev':2,'state':s},a);assert db.execute('select count(*) from push_queue').fetchone()[0]==0
  s['entries'][0]['ml']=35;req('sync',{'rev':3,'state':s},a);assert db.execute('select count(*) from push_queue').fetchone()[0]==1
  req('revoke',{'id':req('me',token=b)['id']},a);req('state',token=b,status=401);assert db.execute('select count(*) from push_queue').fetchone()[0]==0
  req('logout',{},a);req('me',token=a,status=401)
  print('PASS: native sessions, origin separation, family isolation, registration ownership, sync revisions, generic push queue, fake delivery, revocation and logout')
 finally:p.terminate();p.wait(timeout=5)

import os,sys,time,json,tempfile,subprocess,urllib.request,urllib.error,sqlite3,socket
from pathlib import Path
from restore42 import restore
ROOT=Path(__file__).parent
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 db=Path(d)/'data.sqlite3';env={**os.environ,'PORT':str(port),'FRANCISCO_DB':str(db),'FRANCISCO_ORIGIN':'https://private.example.test','FRANCISCO_BIND':'127.0.0.1'};p=subprocess.Popen([sys.executable,str(ROOT/'server.py')],env=env,stdout=subprocess.DEVNULL)
 def req(path,data=None,token=None,status=200):
  h={'Content-Type':'application/json','X-Francisco-Native':'1'}
  if token:h['Authorization']='Bearer '+token
  r=urllib.request.Request(f'http://127.0.0.1:{port}/api/'+path,data=None if data is None else json.dumps(data).encode(),headers=h)
  try:
   with urllib.request.urlopen(r,timeout=5) as f:actual=f.status;body=json.load(f)
  except urllib.error.HTTPError as e:actual=e.code;body=json.load(e)
  assert actual==status,(path,actual,body,status);return body
 def reg(n):return req('register',{'name':n,'email':n+'@example.test','password':'Strong-test-only-123','family':'Demo'})['token']
 try:
  for i in range(50):
   try:req('me',status=401);break
   except OSError:time.sleep(.1)
  a=reg('a');b=reg('b');a2=req('login',{'email':'a@example.test','password':'Strong-test-only-123'})['token'];other=req('sessions',token=b)['sessions'][0];sessions=req('sessions',token=a)['sessions'];assert len(sessions)==2;current=next(x for x in sessions if x['current']);old=next(x for x in sessions if not x['current']);assert len(old['id'])==64
  req('sessions/revoke',{'kind':other['kind'],'id':other['id']},a,404);req('sessions/revoke',{'kind':current['kind'],'id':current['id']},a,400);req('sessions/revoke',{'kind':old['kind'],'id':old['id']},a);req('me',token=a2,status=401);req('me',token=b);req('me',token=a)
  req('invite',{},a);req('devices/register',{'platform':'android','token':'test_fcm_token_not_real_123456'},a)
  snapshot=Path(d)/'backup.sqlite3';subprocess.run([sys.executable,str(ROOT/'backup.py'),str(snapshot)],env=env,check=True,stdout=subprocess.DEVNULL)
  recovered=Path(d)/'recovered.sqlite3';assert restore(snapshot,recovered)=={'families':2,'users':2}
  with sqlite3.connect(recovered) as c:
   for t in ('sessions','native_sessions','devices','push_queue','invites'):assert c.execute('SELECT count(*) FROM '+t).fetchone()[0]==0
  with sqlite3.connect(snapshot) as c:assert c.execute('SELECT count(*) FROM native_sessions').fetchone()[0]==2
  try:restore(snapshot,recovered);raise AssertionError('overwrote destination')
  except FileExistsError:pass
  corrupt=Path(d)/'bad';corrupt.write_bytes(b'bad data');invalid=Path(d)/'invalid.sqlite3'
  try:restore(corrupt,invalid);raise AssertionError('accepted invalid')
  except sqlite3.DatabaseError:pass
  assert not invalid.exists()
  print('PASS: session isolation/revocation, live SQLite backup, restore to new file, invalidated sessions/devices/invites, invalid source rejected, destination protected')
 finally:p.terminate();p.wait(timeout=5)

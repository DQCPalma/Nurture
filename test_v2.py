import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error, http.cookiejar
import sys as _s; _s.stdout.reconfigure(encoding='utf-8',errors='replace')
from pathlib import Path
ROOT=Path(__file__).parent
PORT=18765; BASE=f'http://localhost:{PORT}'
def client(): return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def req(c,p,data=None,expected=200,origin=BASE):
    r=urllib.request.Request(BASE+'/api/'+p,data=None if data is None else json.dumps(data).encode(),headers={'Origin':origin,'Content-Type':'application/json'} if data is not None else {})
    try:
        with c.open(r,timeout=8) as f: status=f.status; val=json.load(f)
    except urllib.error.HTTPError as e: status=e.code; val=json.load(e)
    assert status==expected,(p,status,val,expected); return val
def reg(c,n,invite=''):return req(c,'register',{'name':n,'email':n+'@example.test','password':'Strong-test-only-123','family':'Demo','invite':invite})
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
    env={**os.environ,'PYTHONUTF8':'1','PORT':str(PORT),'FRANCISCO_ORIGIN':BASE,'FRANCISCO_DB':d+'/test.sqlite3'}
    proc=subprocess.Popen([sys.executable,str(ROOT/'server.py')],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    try:
        for _ in range(50):
            try: req(client(),'me',expected=401); break
            except OSError: time.sleep(.1)
        else: raise RuntimeError('server did not start')
        a,b,c=client(),client(),client();reg(a,'parent1');reg(c,'outsider');req(client(),'state',expected=401)
        s={'version':1,'active':'demo','theme':'light','babies':[{'id':'demo','name':'Demo','birth':'2025-03-01T10:00','interval':180}],'entries':[],'measures':[],'appointments':[],'observations':[],'sleepTimers':{}}
        req(a,'sync',{'rev':0,'state':s});assert req(c,'state')['state'] is None
        inv=req(a,'invite',{})['invite'];reg(b,'parent2',inv);req(client(),'register',{'name':'Replay','email':'replay@example.test','password':'Strong-test-only-123','invite':inv},400)
        assert req(b,'state')['state']==s;req(b,'invite',{},403);req(b,'delete',{'confirm':'ELIMINAR'},403)
        s['entries'].append({'id':'test1','baby':'demo','at':'2025-03-02T10:00','type':'feed','ml':30});req(b,'sync',{'rev':1,'state':s});req(a,'sync',{'rev':1,'state':s},409);assert req(a,'state')['state']['entries'][0]['ml']==30
        req(a,'sync',{'rev':2,'state':s},403,origin='https://wrong.example');req(a,'sync',{'rev':2,'state':{'bad':1}},400)
        req(a,'revoke',{'id':req(b,'me')['id']});req(b,'state',expected=401);req(a,'logout',{});req(a,'state',expected=401)
        print('API: PASS — auth, isolation, invite single use, authorization, revision conflict, validation, origin, revocation, logout')
        if '--browser' in sys.argv:
            from playwright.sync_api import sync_playwright
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage']); a=browser.new_context(); b=browser.new_context();p=a.new_page();q=b.new_page();errors=[];p.on('pageerror',lambda e:errors.append(str(e)));q.on('pageerror',lambda e:errors.append(str(e)))
                for x in (p,q):x.goto(BASE);x.wait_for_function("typeof fcSync === 'function' && !!document.querySelector('#cloudStatus')")
                p.on('dialog',lambda dialog:dialog.accept());q.on('dialog',lambda dialog:dialog.accept())
                p.evaluate("go('family');fcConnectForm('create')");p.locator('[name=name]').fill('Demo Pai');p.locator('[name=email]').fill('ui1@example.test');p.locator('[name=password]').fill('Strong-test-only-123');p.locator('[name=family]').fill('Demo UI');p.locator('#modal form').evaluate("f=>f.requestSubmit()")
                p.wait_for_function("fc.meta?.rev===1 && fc.status==='online' && !fc.busy",timeout=15000);p.evaluate('fcInvite()');p.wait_for_function('!!fc.invite');invite=p.evaluate('fc.invite')
                q.evaluate("go('family');fcConnectForm('join')");q.locator('[name=name]').fill('Demo Mãe');q.locator('[name=email]').fill('ui2@example.test');q.locator('[name=password]').fill('Strong-test-only-123');q.locator('[name=invite]').fill(invite);q.locator('#modal form').evaluate("f=>f.requestSubmit()")
                q.wait_for_function("fc.meta?.rev===1 && fc.status==='online' && !fc.busy",timeout=15000)
                p.evaluate("state.entries.push({id:'demo1',baby:state.active,type:'feed',at:'2025-03-05T00:30',ml:30});save();fcSync()")
                p.wait_for_function('fc.meta.rev===2&&!fc.busy');q.evaluate('fcSync()');q.wait_for_function("state.entries.some(x=>x.id==='demo1') && !fc.busy")
                # offline edits on both devices, one different record each
                a.set_offline(True);b.set_offline(True)
                p.evaluate("state.entries.push({id:'demo2',baby:state.active,type:'feed',at:'2025-03-05T01:00',ml:35});save()")
                q.evaluate("state.entries.push({id:'demo3',baby:state.active,type:'feed',at:'2025-03-05T01:30',ml:40});save()")
                p.wait_for_timeout(1200);p.wait_for_function('fc.status===\'offline\'&&!fc.busy');q.wait_for_function('fc.status===\'offline\'&&!fc.busy');a.set_offline(False);p.evaluate('fcSync()');p.wait_for_function('fc.meta.rev===3&&!fc.busy');b.set_offline(False);q.evaluate('fcSync()');q.wait_for_function('fc.meta.rev===4&&!fc.busy');p.evaluate('fcSync()');p.wait_for_function('state.entries.length===3&&!fc.busy')
                # conflicting offline edits
                a.set_offline(True);b.set_offline(True);p.evaluate("state.entries.find(x=>x.id==='demo1').ml=31;save()");q.evaluate("state.entries.find(x=>x.id==='demo1').ml=32;save()");p.wait_for_timeout(1200);p.wait_for_function('!fc.busy');q.wait_for_function('!fc.busy');a.set_offline(False);p.evaluate('fcSync()');p.wait_for_function('fc.meta.rev===5&&!fc.busy');b.set_offline(False);q.evaluate('fcSync()');q.wait_for_function('fc.conflicts.length===1&&!fc.busy');q.evaluate("fcResolve('entries:demo1','local');fcApplyChoices()");q.wait_for_function('fc.meta.rev===6&&!fc.busy');p.evaluate('fcSync()');p.wait_for_function("state.entries.find(x=>x.id==='demo1').ml===32&&!fc.busy")
                p.reload();p.wait_for_function("state.entries.length===3&&fc.status==='online'&&!fc.busy");p.evaluate("go('family');fcMembers()")
                p.wait_for_function('fc.members.length===2');p.screenshot(path='/mnt/data/Francisco_V2_Family_Cloud.png',full_page=True);p.evaluate("go('dashboard')");p.screenshot(path='/mnt/data/Francisco_V2_Dashboard.png',full_page=True)
                assert not errors,errors;print('Chromium: PASS — UI create/join, real two-session sync, offline merge, conflict resolution, persistence on reload, no JS errors');browser.close()
    finally:
        proc.terminate();proc.wait(timeout=5); print(proc.stdout.read().decode('utf-8','replace')[:2000])

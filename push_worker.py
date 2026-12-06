"""Optional single worker. Run only on trusted server. No health data in provider payload.
Install requirements-push.txt and configure provider credentials; defaults to no delivery.
"""
import os,time
from contextlib import closing
from server import conn,init,now
TITLE='Nurture · família'; BODY='Há alterações no histórico partilhado. Abre a aplicação para atualizar.'
def send(platform,token):
    if platform=='android':
        import firebase_admin
        from firebase_admin import messaging
        if not firebase_admin._apps: firebase_admin.initialize_app()
        messaging.send(messaging.Message(token=token,notification=messaging.Notification(title=TITLE,body=BODY),android=messaging.AndroidConfig(priority='high',ttl=__import__('datetime').timedelta(minutes=10),collapse_key='family-update')))
    else:
        import jwt,httpx
        host='https://api.sandbox.push.apple.com' if os.environ.get('FC_APNS_SANDBOX')=='1' else 'https://api.push.apple.com'
        with open(os.environ['FC_APNS_KEY_FILE']) as f:key=f.read()
        auth=jwt.encode({'iss':os.environ['FC_APNS_TEAM'],'iat':now()},key,algorithm='ES256',headers={'kid':os.environ['FC_APNS_KEY_ID']})
        with httpx.Client(http2=True,timeout=10) as client:
            r=client.post(host+'/3/device/'+token,headers={'authorization':'bearer '+auth,'apns-topic':os.environ['FC_APNS_TOPIC'],'apns-push-type':'alert','apns-priority':'10','apns-expiration':str(now()+600),'apns-collapse-id':'family-update'},json={'aps':{'alert':{'title':TITLE,'body':BODY}}});r.raise_for_status()
def drain(deliver=send):
    # Single worker only. Recheck session and registration before dispatch. A delivery already in flight cannot be recalled.
    with closing(conn()) as c, c:
        c.execute('DELETE FROM push_queue WHERE created<?',(now()-600,));c.execute('DELETE FROM native_sessions WHERE expires<=?',(now(),))
        items=c.execute('SELECT q.id FROM push_queue q ORDER BY q.created LIMIT 50').fetchall()
    sent=0
    for item in items:
        with closing(conn()) as c, c:
            r=c.execute('SELECT q.id,d.platform,d.push_token FROM push_queue q JOIN devices d ON d.id=q.device JOIN native_sessions s ON s.token=d.session WHERE q.id=? AND s.expires>?',(item['id'],now())).fetchone()
        if not r:continue
        try:deliver(r['platform'],r['push_token'])
        except Exception as e:
            # Leave for next run, expires after ten minutes; never print token or response.
            print('Push delivery failed:',type(e).__name__,flush=True);continue
        with closing(conn()) as c, c:c.execute('DELETE FROM push_queue WHERE id=?',(r['id'],))
        sent+=1
    return sent
# ---- Web Push (iPhone/Android home-screen web app). VAPID keys live next to the DB, never in the repo.
def vapid_keys():
    import json,base64
    from server import VAPID
    if VAPID.exists(): return json.loads(VAPID.read_text(encoding='utf-8'))
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives import serialization
    k=ec.generate_private_key(ec.SECP256R1())
    pub=k.public_key().public_bytes(serialization.Encoding.X962,serialization.PublicFormat.UncompressedPoint)
    data={'public':base64.urlsafe_b64encode(pub).rstrip(b'=').decode(),'private_pem':k.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()).decode()}
    tmp=VAPID.with_suffix('.tmp');tmp.write_text(json.dumps(data),encoding='utf-8');os.replace(tmp,VAPID)
    try: os.chmod(VAPID,0o600)
    except OSError: pass
    return data
class Gone(Exception): pass
def send_web(sub):
    import json
    from pywebpush import webpush,WebPushException
    from py_vapid import Vapid
    keys=vapid_keys()
    try:
        webpush(subscription_info=sub,data=json.dumps({'title':TITLE,'body':BODY}),vapid_private_key=Vapid.from_pem(keys['private_pem'].encode()),
                vapid_claims={'sub':os.environ.get('FC_VAPID_SUB','mailto:noreply@dqcpalma.github.io')},ttl=600,headers={'Urgency':'high','Topic':'family-update'})
    except WebPushException as e:
        if e.response is not None and e.response.status_code in (404,410): raise Gone()
        raise
def drain_web(deliver=send_web):
    with closing(conn()) as c, c:
        c.execute('DELETE FROM web_push_queue WHERE created<?',(now()-600,))
        items=c.execute('SELECT id FROM web_push_queue ORDER BY created LIMIT 50').fetchall()
    sent=0
    for item in items:
        with closing(conn()) as c, c:
            r=c.execute('SELECT q.id,d.id dev,d.endpoint,d.p256dh,d.auth FROM web_push_queue q JOIN web_devices d ON d.id=q.device JOIN sessions s ON s.token=d.session WHERE q.id=? AND s.expires>?',(item['id'],now())).fetchone()
        if not r: continue
        try: deliver({'endpoint':r['endpoint'],'keys':{'p256dh':r['p256dh'],'auth':r['auth']}})
        except Gone:
            with closing(conn()) as c, c: c.execute('DELETE FROM web_devices WHERE id=?',(r['dev'],))
            continue
        except Exception as e:
            print('Web push delivery failed:',type(e).__name__,flush=True);continue
        with closing(conn()) as c, c: c.execute('DELETE FROM web_push_queue WHERE id=?',(r['id'],))
        sent+=1
    return sent
if __name__=='__main__':
    if os.environ.get('FC_ENABLE_PUSH')!='1':raise SystemExit('Push disabled. Configure provider credentials and FC_ENABLE_PUSH=1.')
    init(); vapid_keys()
    android=bool(os.environ.get('GOOGLE_APPLICATION_CREDENTIALS'))
    print('Nurture push worker: web push on; android',('on' if android else 'off (no credentials)'),flush=True)
    while True:
        if android: drain()
        drain_web(); time.sleep(10)

/* Nurture — notificações da família por Web Push (iPhone/Android na app web instalada no ecrã principal).
 * Só na app servida pelo servidor privado (não no Electron/Capacitor, que têm o seu próprio canal).
 * O aviso é genérico: nenhum dado do bebé passa pelo serviço de push (Apple/Google/Mozilla).
 */
(function(root){
'use strict';
if(root.FCTransport||typeof family!=='function')return;
const supported=()=>'serviceWorker' in navigator&&'PushManager' in root&&'Notification' in root;
const ios=/iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone=()=>root.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone===true;
let status='';
const b64=s=>{const p='='.repeat((4-s.length%4)%4),raw=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0))};
async function current(){if(!supported())return null;const r=await navigator.serviceWorker.getRegistration();return r?r.pushManager.getSubscription():null}
async function wpEnable(){
  try{
    if(!fc.meta)throw Error('Inicia sessão na família primeiro.');
    if(!supported())throw Error(ios&&!standalone()?'No iPhone: Partilhar → "Adicionar ao ecrã principal" e abre o Nurture a partir do ícone.':'Este navegador não suporta notificações push.');
    const perm=await Notification.requestPermission();if(perm!=='granted')throw Error('Permissão de notificações recusada. Ativa-a nas definições do telemóvel.');
    const {key}=await fcApi('webpush/key');const reg=await navigator.serviceWorker.ready;
    let sub=await reg.pushManager.getSubscription();
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64(key)});
    const j=sub.toJSON();await fcApi('webpush/register',{endpoint:j.endpoint,keys:{p256dh:j.keys.p256dh,auth:j.keys.auth}});
    try{localStorage.setItem('nurture.webpush','1')}catch(e){}
    status='Ativo neste dispositivo. Recebes um aviso quando outro cuidador regista uma toma.';
  }catch(e){status=e.message||'Não foi possível ativar.'}
  render();
}
async function wpDisable(){
  try{await fcApi('webpush/remove',{});const s=await current();if(s)await s.unsubscribe();try{localStorage.removeItem('nurture.webpush')}catch(e){}status='Notificações desativadas neste dispositivo.'}
  catch(e){status='Não foi possível confirmar no servidor: '+(e.message||e)}
  render();
}
const prev=family;
root.family=family=function(){
  const base=prev.apply(this,arguments);if(!fc.meta)return base;
  const hint=!supported()&&ios&&!standalone()?'<p class="note">No iPhone (iOS 16.4 ou mais recente) as notificações só funcionam com o Nurture no ecrã principal: no Safari, Partilhar → <b>Adicionar ao ecrã principal</b>, e abre-o a partir do ícone.</p>':'';
  return base+`<div style="margin-top:16px">${card('Notificações da família',`<p>${esc(status||(localStorage.getItem('nurture.webpush')?'Ativas neste dispositivo.':'Recebe um aviso quando outro cuidador regista uma toma.'))}</p>${hint}<div class="row" style="gap:10px;flex-wrap:wrap"><button class="btn primary" onclick="wpEnable()">Ativar neste dispositivo</button><button class="btn" onclick="wpDisable()">Desativar</button></div><p class="tiny muted">O aviso é genérico ("há registos novos") e não leva dados do bebé. Pode chegar com atraso ou não chegar (modo de concentração, bateria, rede). Mantém sempre um alarme independente.</p>`)}</div>`;
};
Object.assign(root,{wpEnable,wpDisable});
// Renova a subscrição em silêncio se já estava ativa (o navegador pode trocá-la).
if(fc.meta&&supported()&&Notification.permission==='granted'){try{if(localStorage.getItem('nurture.webpush'))setTimeout(()=>current().then(s=>{if(s){const j=s.toJSON();return fcApi('webpush/register',{endpoint:j.endpoint,keys:{p256dh:j.keys.p256dh,auth:j.keys.auth}})}}).catch(()=>{}),3000)}catch(e){}}
})(window);

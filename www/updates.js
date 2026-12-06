/* Nurture — atualizações dentro da app.
 * Windows (Electron): electron-updater descarrega o instalador da última Release do GitHub e reinicia.
 * Android (Capacitor): atualiza a parte web (OTA, @capgo/capacitor-updater) sem reinstalar; se a
 *   atualização exigir código nativo novo, oferece o APK (instala por cima, mantendo os dados).
 * Web/PWA: o site atualiza-se sozinho; aqui só recarrega.
 * Os dados do bebé não são tocados por nenhuma atualização. Fonte única: Releases de DQCPalma/Nurture.
 */
(function(root){
'use strict';
const REPO='DQCPalma/Nurture';
const cmp=(a,b)=>{const x=String(a).split('.').map(Number),y=String(b).split('.').map(Number);for(let i=0;i<3;i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)-(y[i]||0)}return 0};
// Marcador nas notas da Release: <!-- nurture-update {"minNative":"4.3.3","web":"nurture-web-4.3.3.zip","webSha256":"…"} -->
function meta(body){const m=/<!--\s*nurture-update\s*(\{[\s\S]*?\})\s*-->/.exec(body||'');try{return m?JSON.parse(m[1]):{}}catch(e){return {}}}
function pickLatest(releases){let best=null;for(const r of releases||[]){if(r.draft)continue;const v=(/^v(\d+\.\d+\.\d+)$/.exec(r.tag_name)||[])[1];if(!v)continue;if(!best||cmp(v,best.version)>0)best={version:v,meta:meta(r.body),assets:Object.fromEntries((r.assets||[]).map(a=>[a.name,a.browser_download_url])),url:r.html_url}}return best}
if(typeof module!=='undefined'&&module.exports){module.exports={cmp,meta,pickLatest};return}

const current=()=>root.NURTURE_VERSION||'0.0.0';
const platform=()=>root.NurtureUpdater?'windows':root.NurtureOTA?'android':'web';
let st={state:'idle',msg:''};
async function latest(){const r=await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=10`,{headers:{Accept:'application/vnd.github+json'},cache:'no-store'});if(!r.ok)throw Error('GitHub indisponível ('+r.status+')');return pickLatest(await r.json())}
function set(state,msg,extra={}){st={state,msg,...extra};const el=document.getElementById('updBox');if(el)el.innerHTML=box()}
async function checkUpdates(){
  set('busy','A procurar atualizações…');
  try{
    if(platform()==='windows'){const r=await root.NurtureUpdater.check();if(r.error)throw Error(r.error);return cmp(r.latest,r.current)>0?set('available',`Nova versão ${r.latest} disponível (tens ${r.current}).`,{version:r.latest}):set('ok',`Tens a versão mais recente (${r.current}).`)}
    const L=await latest();if(!L)return set('ok','Não há versões publicadas.');
    if(cmp(L.version,current())<=0)return set('ok',`Tens a versão mais recente (${current()}).`);
    if(platform()==='android'){const nat=(await root.NurtureOTA.info()).native||'0.0.0';const apk=Object.keys(L.assets).find(n=>/\.apk$/.test(n));
      if(L.meta.minNative&&cmp(nat,L.meta.minNative)<0)return set('apk',`A versão ${L.version} precisa de instalar a app novamente (instala por cima, os dados mantêm-se).`,{apk:apk&&L.assets[apk]});
      if(!L.meta.web||!L.assets[L.meta.web])return set('apk',`Versão ${L.version} disponível como APK.`,{apk:apk&&L.assets[apk]});
      return set('available',`Nova versão ${L.version} disponível (tens ${current()}).`,{L})}
    return set('web',`Há uma versão nova (${L.version}). Recarrega a página para a usar.`);
  }catch(e){set('error','Não foi possível verificar: '+(e.message||e))}
}
async function installUpdate(){
  try{
    if(platform()==='windows'){set('busy','A descarregar e instalar… a app vai reiniciar sozinha.');await root.NurtureUpdater.install();return}
    if(platform()==='android'){const L=st.L;set('busy',`A descarregar a versão ${L.version}… a app vai recarregar sozinha.`);await root.NurtureOTA.apply(L.assets[L.meta.web],L.version,L.meta.webSha256||'');return}
    location.reload();
  }catch(e){set('error','A atualização falhou e nada foi alterado: '+(e.message||e))}
}
const esc2=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function box(){
  const b=(t,a,cls='')=>`<button class="btn ${cls}" onclick="${a}">${t}</button>`;
  let act='';
  if(st.state==='available')act=b('Atualizar agora','installUpdate()','primary');
  else if(st.state==='apk'&&st.apk)act=`<a class="btn primary" href="${esc2(st.apk)}" target="_blank" rel="noopener">Descarregar APK</a>`;
  else if(st.state==='web')act=b('Recarregar','location.reload()','primary');
  else if(st.state!=='busy')act=b('Procurar atualizações','checkUpdates()');
  return `<p class="note">Versão instalada: <b>${esc2(platform()==='windows'&&st.cur||current())}</b> · ${({windows:'Windows',android:'Android',web:'Web'})[platform()]}. As atualizações não apagam os teus registos; ainda assim, faz um backup antes.</p>${st.msg?`<p class="tiny" style="margin:10px 0">${esc2(st.msg)}</p>`:''}<div class="row" style="gap:10px;flex-wrap:wrap">${act}</div>`;
}
if(root.NURTURE_STORE){Object.assign(root,{checkUpdates:()=>{},installUpdate:()=>{}});return} // versão da loja: atualiza pela Google Play
// Acrescenta o cartão "Atualizações" às Definições
if(typeof root.settings==='function'){const orig=root.settings;root.settings=function(){return orig.apply(this,arguments)+`<section class="card" style="margin-top:18px"><div class="cardhead"><h2>Atualizações</h2></div><div id="updBox">${box()}</div></section>`}}
Object.assign(root,{checkUpdates,installUpdate});
// Depois de uma atualização, confirma a versão nova ao utilizador
try{const k='nurture.lastVersion',prev=localStorage.getItem(k);if(prev&&prev!==current()&&typeof toast==='function')setTimeout(()=>toast('Nurture atualizado para a versão '+current()+'.'),1500);localStorage.setItem(k,current())}catch(e){}
// Verificação silenciosa ao abrir (máx. 1x/dia), só nas apps nativas
if(platform()!=='web'){try{const k='nurture.updcheck',last=+localStorage.getItem(k)||0;if(Date.now()-last>864e5){localStorage.setItem(k,String(Date.now()));setTimeout(()=>checkUpdates().then(()=>{if(['available','apk'].includes(st.state)&&typeof toast==='function')toast('Há uma atualização do Nurture. Abre Definições → Atualizações.')}),4000)}}catch(e){}}
})(typeof window!=='undefined'?window:globalThis);

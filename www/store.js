/* Nurture — modo "loja" (Google Play). Ativo só quando o build define window.NURTURE_STORE.
 * Versão pública só local: esconde a família/servidor privado, ferramentas de instalação privada e
 * atualizações por fora da loja; remove rótulos internos de versão. Não altera dados nem formatos.
 */
(function(root){
'use strict';
if(!root.NURTURE_STORE)return;
const HIDE=[/^Família & cloud/,/^Private Cloud/,/^Private Deployment/,/^Release Center/,/^Ligação nativa/,/^Family Push/,/^Sessão Windows protegida/,/^Instalação$/,/^Atualizações$/];
const RENAME={'Native Alert Center':'Lembretes no telemóvel','Backup Vault':'Cópias de segurança'};
const i=NAV.findIndex(n=>n[0]==='family');if(i>=0)NAV.splice(i,1);
function prune(){
  document.querySelectorAll('section.card .cardhead h2').forEach(h=>{const t=h.textContent.trim();if(HIDE.some(r=>r.test(t))){h.closest('section.card').remove();return}let c=t.replace(/\s·\s(V\d[\d.]*)$/,'');c=RENAME[c]||c;if(c!==t)h.textContent=c});
  document.querySelectorAll('h1').forEach(h=>{if(/^Baby Intelligence\s[\d.]+$/.test(h.textContent.trim()))h.textContent='Resumo e guia'});
  document.querySelectorAll('p.tiny').forEach(n=>{if(/A sincronização nativa requer/.test(n.textContent))n.textContent='Os lembretes são agendados neste telemóvel, sem alterar o plano clínico. O Android pode atrasá-los alguns minutos (poupança de bateria, modo silêncio, permissões) — mantém sempre um alarme independente.'});
  document.querySelectorAll('p.note').forEach(n=>{if(/quando ligas uma família/.test(n.textContent))n.textContent='Os dados são guardados apenas neste dispositivo e não são enviados para nenhum servidor. Não estão encriptados pela aplicação: qualquer pessoa com acesso ao telemóvel desbloqueado pode vê-los. Faz cópias de segurança frequentes.'});
  document.querySelectorAll('.privacy').forEach(p=>{p.innerHTML=p.innerHTML.replace(/V[\d.]+ · Native Suite \/ Baby Intelligence/,'Nurture '+(root.NURTURE_VERSION||''))});
}
const orig=root.render;root.render=function(){const r=orig.apply(this,arguments);try{prune()}catch(e){}return r};
if(typeof page!=='undefined'&&page==='family')go('dashboard');else render();
})(window);

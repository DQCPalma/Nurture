/* Nurture — boas-vindas na primeira utilização.
 * Só aparece numa instalação nova (perfil "Novo bebé" sem registos) e uma única vez.
 * Cria o perfil do bebé e mostra os limites da app (não é dispositivo médico).
 */
(function(root){
'use strict';
const KEY='nurture.onboarded';
function fresh(){try{if(localStorage.getItem(KEY))return false}catch(e){return false}
  return state.babies.length===1&&baby().name==='Novo bebé'&&!['entries','measures','appointments','observations'].some(k=>state[k].length)}
function done(){try{localStorage.setItem(KEY,String(Date.now()))}catch(e){}}
function show(){
  const now=localDT(new Date());
  modal('Bem-vindo ao Nurture','O diário do teu bebé: tomas, fraldas, sono, crescimento e consultas.',`<form onsubmit="finishOnboarding(event)">
  <p class="note">${root.NURTURE_STORE?'Os dados ficam guardados apenas neste dispositivo.':'Os dados ficam neste dispositivo e, se ligares a família, no teu servidor privado.'} Faz cópias de segurança em Definições.<br><br>
  O Nurture é um diário de registo e informação geral. <b>Não é um dispositivo médico</b>, não faz diagnósticos e não substitui o pediatra nem o plano da equipa de saúde. Em caso de urgência liga <b>112</b>; para aconselhamento, SNS 24: <b>808 24 24 24</b>.</p>
  <div class="formgrid" style="margin-top:14px">
    <div class="field"><label for="ob_name">Nome do bebé</label><input id="ob_name" name="name" required maxlength="100" autocomplete="off"></div>
    <div class="field"><label for="ob_birth">Data e hora de nascimento</label><input id="ob_birth" name="birth" type="datetime-local" required max="${now}"></div>
    <div class="field"><label for="ob_sex">Sexo</label><select id="ob_sex" name="sex"><option value="X">Prefiro não indicar</option><option value="F">Feminino</option><option value="M">Masculino</option></select></div>
    <div class="field"><label for="ob_feed">Alimentação</label><select id="ob_feed" name="feeding"><option value="breast">Amamentação</option><option value="formula">Fórmula</option><option value="mixed" selected>Mista</option></select></div>
  </div>
  <label style="display:flex;gap:10px;align-items:flex-start;margin:14px 0"><input type="checkbox" required style="width:18px;height:18px;margin-top:2px"><span>Compreendo que o Nurture não é um dispositivo médico e que devo manter um alarme independente para as tomas.</span></label>
  <div class="modalfooter"><button type="button" class="btn" onclick="skipOnboarding()">Mais tarde</button><button class="btn primary">Começar</button></div></form>`);
}
function finishOnboarding(ev){ev.preventDefault();const f=Object.fromEntries(new FormData(ev.target));
  if(!f.name.trim()||!f.birth||new Date(f.birth).getTime()>Date.now()){toast('Verifica o nome e a data de nascimento.');return}
  Object.assign(baby(),{name:f.name.trim(),birth:f.birth,sex:f.sex,feeding:f.feeding});done();save();closeModal();render();toast('Perfil criado. Bem-vindo!')}
function skipOnboarding(){done();closeModal()}
Object.assign(root,{finishOnboarding,skipOnboarding});
if(fresh())setTimeout(show,300);else done();
})(window);

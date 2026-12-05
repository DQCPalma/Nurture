/* Nurture — importação inteligente de documentos (local, determinística).
 * Lê PDF, DOCX, TXT/MD/CSV/HTML/RTF no próprio dispositivo (sem enviar nada para a internet
 * nem para IA externa), reconhece dados do bebé e propõe alterações para rever.
 * Regras de segurança: nunca altera o plano clínico (intervalo, notas clínicas) automaticamente;
 * não inventa valores de crescimento — só aceita números explicitamente escritos no documento,
 * dentro de limites plausíveis; valores que substituem dados existentes ficam desmarcados.
 */
(function(root){
'use strict';
const MONTHS={janeiro:1,fevereiro:2,'março':3,marco:3,abril:4,maio:5,junho:6,julho:7,agosto:8,setembro:9,outubro:10,novembro:11,dezembro:12,jan:1,fev:2,mar:3,abr:4,mai:5,jun:6,jul:7,ago:8,set:9,out:10,nov:11,dez:12};
const pad=n=>String(n).padStart(2,'0');
const DATE_RE=/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b|\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})\s+de\s+([a-zçã]+)\s+de\s+(\d{4})\b|\b(\d{1,2})\s+(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?(?:\s+(?:de\s+)?(\d{4}))?(?![a-z])/gi;
const TIME_RE=/\b([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)\b/;

function mkDate(y,m,d){y=+y;if(y<100)y+=2000;m=+m;d=+d;if(m<1||m>12||d<1||d>31)return null;const t=new Date(y,m-1,d);if(t.getMonth()!==m-1)return null;return `${y}-${pad(m)}-${pad(d)}`}
function datesIn(s,defYear){const out=[];DATE_RE.lastIndex=0;let m;while((m=DATE_RE.exec(s))){let d=null;if(m[1])d=mkDate(m[3],m[2],m[1]);else if(m[4])d=mkDate(m[4],m[5],m[6]);else if(m[7]&&MONTHS[m[8].toLowerCase()])d=mkDate(m[9],MONTHS[m[8].toLowerCase()],m[7]);else if(m[10]&&(m[12]||defYear))d=mkDate(m[12]||defYear,MONTHS[m[11].toLowerCase()],m[10]);if(d)out.push({date:d,index:m.index,end:m.index+m[0].length})}return out}
function timeAfter(s){const m=TIME_RE.exec(s);return m?`${pad(m[1])}:${m[2]}`:null}
const num=s=>Number(String(s).replace(/\s/g,'').replace(',','.'));
const norm=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();

/* Extrai factos de texto livre. Pura: testável em Node. */
function parseBabyText(text,opts={}){
  const now=opts.now||Date.now();
  const raw=String(text||'').replace(/\r/g,'').replace(/ /g,' ');
  const lines=raw.split('\n').map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean);
  const facts={profile:{},measures:[],appointments:[],clinical:[]};
  const all=lines.join('\n'),low=norm(all);

  // Nome
  const nm=all.match(/(?:[Nn]ome(?:\s+(?:do|da)\s+(?:bebé|bebe|criança|crianca|recém-nascid[oa]|recem-nascid[oa]|utente))?|[Rr]ecém-nascid[oa]|[Rr]ecem-nascid[oa])\s*[:\-–]\s*([A-ZÀ-Ý][A-Za-zÀ-ÿ'’\-]+(?:[ 	]+(?:de|da|do|dos|das|e|[A-ZÀ-Ý][A-Za-zÀ-ÿ'’\-]+)){0,6})/u);
  if(nm){let n=nm[1].replace(/\s+(de|da|do|dos|das|e)$/i,'').trim();if(n.length>=2&&n.length<=80)facts.profile.name=n}

  // Data/hora de nascimento
  for(const l of lines){const n=norm(l);if(/(data\s+d[eo]\s+nascimento|nascid[oa]\s+(em|a|no dia)|\bd\.?\s?n\.?\s*[:\-]|nascimento\s*[:\-])/.test(n)){const ds=datesIn(l);if(ds.length){const t=timeAfter(l.slice(ds[0].end))||null;facts.profile.birth=ds[0].date+'T'+(t||'00:00');facts.profile._birthTime=!!t;break}}}
  if(facts.profile.birth&&!facts.profile._birthTime){const hm=low.match(/hora\s+d[eo]\s+nascimento\s*[:\-]?\s*([01]?\d|2[0-3])\s*[:h]\s*([0-5]\d)/);if(hm){facts.profile.birth=facts.profile.birth.slice(0,10)+`T${pad(hm[1])}:${hm[2]}`;facts.profile._birthTime=true}}
  // Diário informal: "nasceu às 16h42" / "dia 1 de Dez 2026" em linhas vizinhas
  if(!facts.profile.birth){const yr=new Date(now).getFullYear();const i=lines.findIndex(l=>/\bnasce(u|u-se)?\b|\bnascimento\b/.test(norm(l)));if(i>=0){let d=null,t=null;for(const l of lines.slice(Math.max(0,i-1),i+3)){const ds=datesIn(l,yr);if(!d&&ds.length)d=ds[0].date;const tm=/\b([01]?\d|2[0-3])\s*[h:]\s*([0-5]\d)\b/.exec(l);if(!t&&tm&&/nasce|as\b|às/.test(norm(l)))t=pad(tm[1])+':'+tm[2]}if(d){facts.profile.birth=d+'T'+(t||'00:00');facts.profile._birthTime=!!t}}}
  if(facts.profile.birth&&new Date(facts.profile.birth).getTime()>now)delete facts.profile.birth;
  const informal=/\bnasce/.test(low);
  if(!facts.profile.name&&informal&&/^[A-ZÀ-Ý][a-zà-ÿ]+(?: [A-ZÀ-Ý][a-zà-ÿ]+){0,3}$/u.test(lines[0]||''))facts.profile.name=lines[0];
  let birthWeight=null;if(informal)for(const l of lines.slice(0,6)){const m=/^(\d)[.,](\d{3})\s*kg$|^(\d{4})\s*g$/i.exec(l.trim());if(m){const v=m[3]?+m[3]:+(m[1]+m[2]);if(v>=300&&v<=7000){birthWeight=v;break}}}

  // Sexo
  const sx=low.match(/\bsexo\s*[:\-]?\s*(masculino|feminino|m\b|f\b)/);if(sx)facts.profile.sex=sx[1][0]==='m'?'M':'F';

  // Idade gestacional
  const g1=low.match(/(?:idade\s+gestacional|\big\b|gestacao|semanas\s+de\s+gestacao)[^\d]{0,20}(\d{2})\s*(?:\+\s*(\d)|semanas?(?:\s*e\s*(\d)\s*dias?)?)/);
  const g2=low.match(/\b(\d{2})\s*\+\s*(\d)\s*(?:semanas|sem\b)/);
  const g=g1||g2;if(g){const w=+g[1],d=+(g[2]||g[3]||0);if(w>=22&&w<=44&&d<=6)facts.profile.gestation=`${w}+${d}`}

  // Alimentação
  if(/aleitamento materno exclusivo|amamentacao exclusiva|leite materno exclusivo/.test(low))facts.profile.feeding='breast';
  else{const breast=/aleitamento materno|amamenta|leite materno|\blm\b/.test(low),formula=/formula|leite adaptado|biberao|\blad?\b/.test(low);if(breast&&formula)facts.profile.feeding='mixed';else if(formula&&/alimentacao|aleitamento|leite/.test(low))facts.profile.feeding='formula'}

  // Medições (só valores escritos; limites plausíveis 0–6 anos)
  const birthDay=facts.profile.birth?facts.profile.birth.slice(0,10):(opts.birth||'').slice(0,10)||null;
  let ctxDate=null;
  const W=/(peso(?:\s+(?:ao\s+nascer|de\s+nascimento|actual|atual))?|\bpn\b)[^\d\n]{0,25}(\d{1,2}[.,]\d{1,3}|\d{3,5})\s*(kg|gr?|gramas)?\b/i;
  const L=/(comprimento|estatura|altura)(?:\s+ao\s+nascer)?[^\d\n]{0,25}(\d{2,3}(?:[.,]\d{1,2})?)\s*(cm)?/i;
  const H=/(per[ií]metro\s+cef[aá]lico|\bp\.?\s?c\.?(?=\s*[:\-\d]))(?:\s+ao\s+nascer)?[^\d\n]{0,25}(\d{2}(?:[.,]\d{1,2})?)\s*(cm)?/i;
  for(const l of lines){
    const ds=datesIn(l);if(ds.length)ctxDate=ds[0].date;
    const n=norm(l),atBirth=/ao nascer|nascimento|\bpn\b/.test(n);
    let w=l.match(W),len=l.match(L),hd=l.match(H);
    if(!w&&!len&&!hd)continue;
    let weight=null,length=null,head=null;
    if(w){let v=num(w[2]),u=(w[3]||'').toLowerCase();if(u==='kg'||(!u&&v<30))v=Math.round(v*1000);if(v>=300&&v<=30000)weight=v}
    if(len){const v=num(len[2]);if(v>=25&&v<=130)length=v}
    if(hd){const v=num(hd[2]);if(v>=20&&v<=60)head=v}
    if(weight==null&&length==null&&head==null)continue;
    const day=atBirth&&birthDay?birthDay:(ds.length?ds[0].date:ctxDate);
    if(!day)continue; // sem data explícita não se regista (não estimar)
    if(new Date(day+'T12:00').getTime()>now)continue;
    if(birthDay&&day<birthDay)continue;
    const at=(atBirth&&facts.profile.birth&&day===birthDay)?facts.profile.birth:day+'T12:00';
    const prev=facts.measures.find(m=>m.at.slice(0,10)===day);
    if(prev){prev.weight??=weight;prev.length??=length;prev.head??=head}else facts.measures.push({at,weight,length,head,source:l.slice(0,120)});
  }

  // Consultas, vacinas e rastreios com data
  for(const l of lines){const n=norm(l);let kind=/vacin/.test(n)?'Vacina':/rastreio|teste do pezinho|diagnostico precoce|otoemissoes|rastreio auditivo/.test(n)?'Rastreio':/consulta|revisao|pediatr|enfermagem|saude infantil/.test(n)?'Consulta':null;if(!kind)continue;const ds=datesIn(l);if(!ds.length)continue;if(/nascimento/.test(n)&&kind==='Consulta')continue;const t=timeAfter(l.slice(ds[0].end));let title=l.replace(DATE_RE,'').replace(TIME_RE,'').replace(/\s*[:\-–|]\s*$/,'').replace(/\s{2,}/g,' ').trim().slice(0,80)||kind;facts.appointments.push({at:ds[0].date+'T'+(t||'09:00'),kind,title,note:'Importado de documento'})}

  // Informação clínica: só mostrada, nunca aplicada
  for(const l of lines){const n=norm(l);if(/(de\s+\d\s*(em|\/)\s*\d\s*horas|cada\s+\d\s*h|intervalo|ml\s+por\s+(refeicao|toma)|alerg|medica[cç]|suplement|vitamina d|ferro\b)/.test(n))facts.clinical.push(l.slice(0,160))}
  if(birthWeight&&facts.profile.birth&&!facts.measures.some(m=>m.at.slice(0,10)===facts.profile.birth.slice(0,10)&&m.weight))facts.measures.unshift({at:facts.profile.birth,weight:birthWeight,length:null,head:null,source:'peso de nascimento'});
  facts.entries=parseDiary(lines,facts.profile.birth||opts.birth||'',now);facts.diaryAdjusted=!!facts.entries.adjusted;
  delete facts.profile._birthTime;
  return facts;
}

/* Diário de tomas: blocos que começam por uma hora ("22h15"), com "Bebeu N", "Coco - sim", "Xixi pouco"…
   O dia vem de cabeçalhos ("1 DEZ") e avança quando a hora recua mais de 6 h (passagem da meia-noite). */
function pooPee(n,kw){
  const re=new RegExp('\\b('+kw+')\\b','g');let m,res='unknown',color='';
  while((m=re.exec(n))){const before=n.slice(Math.max(0,m.index-25),m.index);let rest=n.slice(m.index+m[0].length);const cut=rest.search(/\b(coco|coc[oó]|xixi)\b| · /);const raw=cut>=0?rest.slice(0,cut):rest;const a=raw.replace(/^[\s\-–:,]+/,'').trim();
    let v;if(/duvida|talvez/.test(before))v='uncertain';else if(/^sim\b/.test(a))v='yes';else if(/^(nao|n)\b(?!\/)/.test(a)&&!/^n\/a/.test(a))v='no';else if(/^pouc/.test(a))v='little';else if(/^(n\/a|na)\b/.test(a)||(!a&&/^\s*[-–:]/.test(raw)))v='unknown';else v='yes';
    const c=/(amarel\w*|verde\w*|castanh\w*|pret\w*|escur\w*|mecónio|meconio)/.exec(a);if(c)color=c[1];
    if(res==='unknown'||v!=='unknown')res=v}
  return {v:res,color};
}
function parseDiary(lines,birth,now){
  const out=[];let year=birth?+birth.slice(0,4):new Date(now).getFullYear(),day=birth?birth.slice(0,10):null,last=null,cur=null,lastAt=null,adjusted=false;
  const next=d=>{const t=new Date(d+'T12:00');t.setDate(t.getDate()+1);return `${t.getFullYear()}-${pad(t.getMonth()+1)}-${pad(t.getDate())}`};
  const flush=()=>{if(!cur)return;const txt=cur.lines.join(' · '),n=norm(txt);cur.lines.length&&0;
    const b=/\bbeb\w*\s*(\d{1,3})(?:[.,]\d+)?\s*(?:ml)?\b/.exec(n);const ml=b?+b[1]:null;const poo=pooPee(n,'coco|coc[oó]'),pee=pooPee(n,'xixi');
    const t=new Date(cur.at).getTime();
    if((ml||poo.v!=='unknown'||pee.v!=='unknown')&&t<=now&&(!birth||t>=new Date(birth).getTime())&&(ml==null||ml<=400))
      out.push({type:ml?'feed':'diaper',at:cur.at,ml:ml||0,pee:pee.v,poo:poo.v,color:poo.color,note:txt.slice(0,160)});
    cur=null};
  for(const l of lines){
    const tm=/^([01]?\d|2[0-3])\s*[h:]\s*([0-5]\d)$/.exec(l.trim());
    if(tm){flush();if(!day)continue;const min=+tm[1]*60+ +tm[2];if(last!=null&&min<last-360)day=next(day);let at=`${day}T${pad(tm[1])}:${tm[2]}`;for(let k=0;k<2&&lastAt&&at<=lastAt;k++){day=next(day);at=`${day}T${pad(tm[1])}:${tm[2]}`;adjusted=true}last=min;lastAt=at;cur={at,lines:[]};continue}
    const ds=l.length<=28?datesIn(l,year):[];
    if(ds.length&&!/beb|coco|xixi/.test(norm(l))){flush();day=ds[0].date;year=+day.slice(0,4);last=null;continue}
    if(cur)cur.lines.push(l);
  }
  flush();out.adjusted=adjusted;return out;
}

/* Compara factos com o estado atual e produz propostas (marcadas = seguras). */
function buildProposals(facts,baby,measures,appointments,entries=[],hasRecords=true){
  const P=[],isNew=!baby||baby.name==='Novo bebé'||!hasRecords;
  const labels={name:'Nome',birth:'Nascimento',sex:'Sexo',gestation:'Idade gestacional',feeding:'Alimentação'};
  const show={sex:{M:'Masculino',F:'Feminino',X:'Não indicado'},feeding:{breast:'Amamentação',formula:'Fórmula',mixed:'Mista'}};
  const fmt=(k,v)=>show[k]?show[k][v]||v:k==='birth'?v.replace('T',' '):v;
  for(const k of Object.keys(labels)){const v=facts.profile[k];if(v==null)continue;const cur=baby?baby[k]:'';const empty=isNew||cur===''||cur==null||(k==='sex'&&cur==='X');if(cur===v)continue;P.push({kind:'profile',key:k,value:v,label:labels[k],text:fmt(k,v),was:empty?'':fmt(k,cur),checked:empty})}
  for(const m of facts.measures){const day=m.at.slice(0,10),ex=measures.find(x=>x.at.slice(0,10)===day);const same=ex&&['weight','length','head'].every(k=>m[k]==null||ex[k]===m[k]);if(same)continue;const conflict=ex&&['weight','length','head'].some(k=>m[k]!=null&&ex[k]!=null&&ex[k]!==m[k]);const parts=[m.weight!=null&&`${m.weight.toLocaleString('pt-PT')} g`,m.length!=null&&`${String(m.length).replace('.',',')} cm`,m.head!=null&&`PC ${String(m.head).replace('.',',')} cm`].filter(Boolean).join(' · ');P.push({kind:'measure',value:m,label:'Medição '+day.split('-').reverse().join('/'),text:parts,was:conflict?'já existe valor diferente neste dia':'',checked:!conflict})}
  for(const a of facts.appointments){if(appointments.some(x=>x.at.slice(0,10)===a.at.slice(0,10)&&norm(x.title||'')===norm(a.title)))continue;P.push({kind:'appointment',value:a,label:a.kind+' '+a.at.slice(0,10).split('-').reverse().join('/'),text:a.title,was:'',checked:true})}
  const byDay={};for(const e of facts.entries||[]){if(entries.some(x=>x.at===e.at&&x.type===e.type))continue;(byDay[e.at.slice(0,10)]??=[]).push(e)}
  const S={yes:1,little:1};
  for(const d of Object.keys(byDay).sort()){const L=byDay[d],f=L.filter(e=>e.type==='feed');P.push({kind:'entries',value:L,label:'Diário '+d.split('-').reverse().join('/'),text:`${f.length} tomas · ${f.reduce((s,e)=>s+e.ml,0)} ml · cocó ${L.filter(e=>S[e.poo]).length} · xixi ${L.filter(e=>S[e.pee]).length}`+(L.some(e=>e.pee==='uncertain'||e.poo==='uncertain')?' · com dúvidas':''),was:'',checked:true})}
  return P;
}

if(typeof module!=='undefined'&&module.exports){module.exports={parseBabyText,buildProposals,datesIn};return}

/* ---------- Browser ---------- */
const loaded={};
function loadScript(src){return loaded[src]||(loaded[src]=new Promise((ok,ko)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>ko(Error('Falha ao carregar '+src));document.head.appendChild(s)}))}

/* OCR local (tesseract.js 5.1.1 + português, em www/vendor/tesseract). Nada sai do dispositivo. */
async function ocr(images){
  await loadScript('vendor/tesseract/tesseract.min.js');
  const abs=p=>new URL(p,location.href).href;let total=images.length,done=0;
  const w=await root.Tesseract.createWorker('por',1,{workerPath:abs('vendor/tesseract/worker.min.js'),corePath:abs('vendor/tesseract/core'),langPath:abs('vendor/tesseract/lang'),gzip:false,workerBlobURL:false,cacheMethod:'none',logger:m=>{if(m.status==='recognizing text'&&typeof toast==='function')toast(`A ler texto (OCR) ${done+1}/${total}: ${Math.round(m.progress*100)}%`)}});
  let out='';try{for(const img of images){const r=await w.recognize(img);out+=r.data.text+'\n';done++}}finally{await w.terminate()}
  return out;
}
async function extractText(file){
  const name=file.name.toLowerCase(),ext=name.split('.').pop();
  if(file.size>25*1024*1024)throw Error('Ficheiro maior que 25 MB.');
  if(['txt','md','csv','tsv','json','xml'].includes(ext)||file.type.startsWith('text/'))return await file.text();
  if(ext==='html'||ext==='htm'){const d=new DOMParser().parseFromString(await file.text(),'text/html');d.querySelectorAll('br,p,div,tr,li,h1,h2,h3').forEach(e=>e.append('\n'));return d.body.textContent}
  if(ext==='rtf')return (await file.text()).replace(/\\par[d]?/g,'\n').replace(/\{\\[^{}]*\}|\\[a-z]+-?\d* ?|[{}]/g,'');
  if(ext==='pdf'){await loadScript('vendor/pdf.min.js');const lib=root.pdfjsLib;lib.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.js';const pdf=await lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;let out='';for(let i=1;i<=Math.min(pdf.numPages,60);i++){const c=await(await pdf.getPage(i)).getTextContent();let lastY=null;for(const it of c.items){const y=it.transform?Math.round(it.transform[5]):null;if(lastY!==null&&y!==lastY)out+='\n';else if(out&&!out.endsWith('\n'))out+=' ';out+=it.str;lastY=y}out+='\n'}if(out.replace(/\s/g,'').length>=20)return out;const pages=[];for(let i=1;i<=Math.min(pdf.numPages,10);i++){const pgx=await pdf.getPage(i),vp=pgx.getViewport({scale:2}),c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;await pgx.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;pages.push(c)}return await ocr(pages)}
  if(ext==='docx'){await loadScript('vendor/mammoth.browser.min.js');const r=await root.mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()});return r.value}
  if(['heic','heif'].includes(ext))throw Error('Fotos HEIC não são suportadas pelo navegador. Exporta como JPG.');if(['jpg','jpeg','png','webp','bmp','gif'].includes(ext)||file.type.startsWith('image/'))return await ocr([file]);
  if(ext==='doc'||ext==='odt'||ext==='pages')throw Error('Formato .'+ext+' não suportado. Guarda como .docx ou PDF.');
  throw Error('Formato não reconhecido: .'+ext);
}
let pending=null,undo=null;
async function importDocuments(files){
  files=[...(files||[])];if(!files.length)return;
  const box=document.getElementById('docFile');if(box)box.value='';
  // Um backup JSON válido do Nurture segue o fluxo de backup existente
  if(files.length===1&&/\.json$/i.test(files[0].name)){try{const s=JSON.parse(await files[0].text());if(typeof validState==='function'&&validState(s)){importBackup(files[0]);return}}catch(e){}}
  toast('A analisar '+files.length+' documento(s) neste dispositivo…');
  const facts={profile:{},measures:[],appointments:[],clinical:[],entries:[]},errors=[],read=[];
  const texts=[];for(const f of files){try{texts.push(await extractText(f));read.push(f.name)}catch(e){errors.push(f.name+': '+(e.message||'erro de leitura'))}}
  if(texts.length){const known=baby().name!=='Novo bebé'?baby().birth:'';Object.assign(facts,parseBabyText(texts.join(String.fromCharCode(10,10)),{birth:known}))}
  // Medições do mesmo dia vindas de vários documentos
  const byDay={};for(const m of facts.measures){const d=m.at.slice(0,10);if(byDay[d]){for(const k of ['weight','length','head'])byDay[d][k]??=m[k]}else byDay[d]={...m}}facts.measures=Object.values(byDay).sort((a,b)=>a.at<b.at?-1:1);
  const docName=facts.profile.name,cur=baby(),differentBaby=docName&&cur.name!=='Novo bebé'&&hasRecords()&&norm(cur.name)!==norm(docName)&&!norm(docName).startsWith(norm(cur.name))&&!norm(cur.name).startsWith(norm(docName));
  pending={facts,target:differentBaby?'new':'current'};
  renderReview(read,errors);
}
const hasRecords=()=>['entries','measures','appointments'].some(k=>state[k].some(x=>x.baby===state.active));
function proposalsFor(){const t=pending.target==='new'?null:baby();return buildProposals(pending.facts,t,t?state.measures.filter(m=>m.baby===state.active):[],t?state.appointments.filter(a=>a.baby===state.active):[],t?state.entries.filter(e=>e.baby===state.active):[],t?hasRecords():false)}
function renderReview(read,errors){
  const P=proposalsFor();pending.P=P;const f=pending.facts;
  const row=(p,i)=>`<label class="event" style="cursor:pointer;align-items:flex-start"><input type="checkbox" data-i="${i}" ${p.checked?'checked':''} style="margin-top:4px;width:18px;height:18px"><div class="info"><b>${esc(p.label)}: ${esc(p.text)}</b>${p.was?`<p>${p.checked?'Atual':'Substitui'}: ${esc(p.was)}</p>`:''}</div></label>`;
  const cur=baby();
  modal('Importar documentos','Analisado localmente neste dispositivo. Nada foi enviado para a internet.',`<div>
  ${read.length?`<p class="tiny muted">Lidos: ${read.map(esc).join(', ')}</p>`:''}
  ${errors.length?`<div class="alertstrip">${errors.map(esc).join('<br>')}</div>`:''}
  ${f.profile.name&&cur.name!=='Novo bebé'?`<div class="field"><label>Aplicar a</label><select id="docTarget" onchange="docTarget(this.value)"><option value="current" ${pending.target==='current'?'selected':''}>Perfil atual (${esc(cur.name)})</option><option value="new" ${pending.target==='new'?'selected':''}>Novo perfil (${esc(f.profile.name)})</option></select></div>`:''}
  ${P.length?`<p class="tiny muted" style="margin:10px 0">As alterações seguras já estão selecionadas. As que substituem dados existentes ficam por confirmar.</p>${P.map(row).join('')}`:'<p class="empty">Não foram encontrados dados novos do bebé nestes documentos.</p>'}
  ${f.diaryAdjusted?`<p class="tiny" style="margin:10px 0">Alguns cabeçalhos de dia não batiam com a sequência das horas; as datas foram deduzidas para que as tomas fiquem por ordem. Confirma no Histórico.</p>`:''}${f.clinical.length?`<div class="insight" style="margin-top:14px"><div><h3>Indicações clínicas encontradas (não aplicadas)</h3><p>${f.clinical.slice(0,6).map(esc).join('<br>')}</p><p class="tiny">O plano clínico nunca é alterado automaticamente. Confirma com a equipa de saúde e atualiza no perfil se for o caso.</p></div></div>`:''}
  <div class="modalfooter"><button type="button" class="btn" onclick="closeModal()">Cancelar</button>${P.length?`<button type="button" class="btn primary" onclick="applyDocImport()">Aplicar selecionadas</button>`:''}</div></div>`);
}
function docTarget(v){pending.target=v;renderReview([],[])}
function applyDocImport(){
  if(!pending)return;const sel=[...document.querySelectorAll('#modal input[type=checkbox][data-i]')].filter(c=>c.checked).map(c=>pending.P[+c.dataset.i]);
  if(!sel.length){toast('Nada selecionado.');return}
  undo=JSON.stringify(state);
  if(pending.target==='new'){const id=uid();state.babies.push({id,name:'Novo bebé',birth:localDT(new Date()),sex:'X',gestation:'',feeding:'mixed',milk:'',interval:180,limit:null,clinical:'',alarm:false,early:10});state.active=id}
  const b=baby();let n=0;
  for(const p of sel){
    if(p.kind==='profile'){if(p.key==='birth'&&new Date(p.value).getTime()>Date.now())continue;b[p.key]=p.value;n++}
    else if(p.kind==='measure'){const m=p.value;if(new Date(m.at)<new Date(b.birth.slice(0,10)))continue;const day=m.at.slice(0,10),ex=state.measures.find(x=>x.baby===b.id&&x.at.slice(0,10)===day);if(ex){for(const k of ['weight','length','head'])if(m[k]!=null)ex[k]=m[k];ex.note=(ex.note?ex.note+' · ':'')+'Atualizado de documento'}else state.measures.push({id:uid(),baby:b.id,at:m.at,weight:m.weight,length:m.length,head:m.head,note:'Importado de documento'});n++}
    else if(p.kind==='entries'){const method=b.feeding==='breast'?'expressed':'formula';for(const e of p.value){if(new Date(e.at)<new Date(b.birth))continue;if(state.entries.some(x=>x.baby===b.id&&x.at===e.at&&x.type===e.type))continue;state.entries.push({id:uid(),baby:b.id,type:e.type,at:e.at,...(e.type==='feed'?{method,ml:e.ml,minutes:0}:{}),pee:e.pee,poo:e.poo,color:e.color||'',consistency:'',note:e.note,source:'Importado de documento'});n++}}
    else if(p.kind==='appointment'){state.appointments.push({id:uid(),baby:b.id,...p.value});n++}
  }
  if(typeof validState==='function'&&!validState(state)){state=JSON.parse(undo);undo=null;toast('Os dados importados não passaram a validação. Nada foi alterado.');return}
  pending=null;save();render();
  modal('Importação concluída',`${n} alteração(ões) aplicada(s) ao perfil de ${esc(b.name)}.`,`<p class="note">Confirma os valores no Crescimento e no Calendário. Os documentos não foram guardados na aplicação.</p><div class="modalfooter"><button type="button" class="btn" onclick="undoDocImport()">Desfazer</button><button type="button" class="btn primary" onclick="closeModal()">OK</button></div>`);
}
function undoDocImport(){if(!undo)return;state=JSON.parse(undo);undo=null;save();closeModal();render();toast('Importação desfeita.')}
Object.assign(root,{importDocuments,applyDocImport,undoDocImport,docTarget,parseBabyText,buildProposals});
})(typeof window!=='undefined'?window:globalThis);

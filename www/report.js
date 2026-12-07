/* Nurture — Relatórios premium (PDF) e exportação CSV.
 * Tudo é calculado e desenhado no dispositivo (jsPDF + Inter, vetorial). Nada é enviado para fora.
 * Os valores vêm apenas dos registos dos cuidadores; percentis OMS só quando o perfil o permite (BCI31).
 * O plano clínico é transcrito tal como registado — nunca é alterado nem interpretado.
 */
(function(root){
'use strict';
// ---------- utilitários puros ----------
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const addDays=(s,n)=>{const d=new Date(s+'T12:00');d.setDate(d.getDate()+n);return ymd(d)};
const dayList=(from,to)=>{const out=[];for(let d=from;d<=to&&out.length<3700;d=addDays(d,1))out.push(d);return out};
const WD=['dom','seg','ter','qua','qui','sex','sáb'];const MO=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const fmtD=s=>{const [y,m,d]=s.slice(0,10).split('-');return `${d}/${m}/${y}`};
const fmtDShort=s=>{const [,m,d]=s.slice(0,10).split('-');return `${d}/${m}`};
const fmtDLong=s=>{const [y,m,d]=s.slice(0,10).split('-');return `${+d} ${MO[+m-1]} ${y}`};
const fmtT=s=>s.length>10?s.slice(11,16):'';
const wd=s=>WD[new Date(s.slice(0,10)+'T12:00').getDay()];
const num=(v,dec=0)=>Number.isFinite(v)?v.toLocaleString('pt-PT',{minimumFractionDigits:dec,maximumFractionDigits:dec}):'—';
const hm=min=>Number.isFinite(min)?`${Math.floor(min/60)}h${pad(Math.round(min%60))}`:'—';
const POS=v=>v==='yes'||v==='little';
const STATUS={yes:'Sim',no:'Não',unknown:'Não registado',little:'Pouco',uncertain:'Duvidoso'};
const METHOD={breast:'Amamentação',formula:'Fórmula',expressed:'Leite materno (biberão)'};
const TYPE={feed:'Alimentação',diaper:'Fralda',sleep:'Sono',health:'Saúde',food:'Alimentação complementar',memory:'Momento'};
const SEX={F:'Feminino',M:'Masculino',X:'Não indicado'};
const FEEDING={breast:'Amamentação',formula:'Fórmula',mixed:'Mista'};
function describe(e){
  if(e.type==='feed')return e.method==='breast'?'Amamentação'+(e.minutes?` · ${e.minutes} min`:''):`${e.ml||0} ml · ${e.method==='expressed'?'Leite materno':'Fórmula'}`;
  if(e.type==='diaper')return `Fralda · xixi ${(STATUS[e.pee]||'—').toLowerCase()} · cocó ${(STATUS[e.poo]||'—').toLowerCase()}`;
  if(e.type==='sleep')return `Sono · ${hm(e.minutes)}`;
  if(e.type==='health')return (e.title||'Saúde')+(e.temperature!=null?` · ${num(+e.temperature,1)} °C`:'');
  return e.title||TYPE[e.type]||'Registo';
}
function details(e){return [e.type==='feed'&&POS(e.pee)?'xixi':'',e.type==='feed'&&POS(e.poo)?'cocó':'',e.color,e.consistency,e.note].filter(Boolean).join(' · ')}

// ---------- dados do relatório ----------
function collect(st,id,from,to,now=new Date()){
  const b=st.babies.find(x=>x.id===id)||{};const inR=x=>{const d=(x.at||'').slice(0,10);return d>=from&&d<=to};
  const asc=(a,b)=>a.at<b.at?-1:a.at>b.at?1:0;
  const E=st.entries.filter(e=>e.baby===id&&inR(e)).sort(asc);
  const days=dayList(from,to).map(d=>{const e=E.filter(x=>x.at.slice(0,10)===d),f=e.filter(x=>x.type==='feed'),di=e.filter(x=>x.type==='feed'||x.type==='diaper'),bottle=f.filter(x=>x.method!=='breast');
    return {d,any:e.length>0,feeds:f.length,ml:bottle.reduce((s,x)=>s+(+x.ml||0),0),bottles:bottle.length,breast:f.length-bottle.length,breastMin:f.filter(x=>x.method==='breast').reduce((s,x)=>s+(+x.minutes||0),0),
      pee:di.filter(x=>POS(x.pee)).length,poo:di.filter(x=>POS(x.poo)).length,unknown:di.filter(x=>x.pee==='unknown'||x.poo==='unknown').length,sleepMin:e.filter(x=>x.type==='sleep').reduce((s,x)=>s+(+x.minutes||0),0),times:f.map(x=>x.at)}});
  const feeds=E.filter(e=>e.type==='feed');const gaps=[];
  for(let i=1;i<feeds.length;i++){const g=(Date.parse(feeds[i].at)-Date.parse(feeds[i-1].at))/60000;if(g>0&&g<=12*60)gaps.push(g)}
  const active=days.filter(x=>x.any),n=active.length||1,sum=k=>active.reduce((s,x)=>s+x[k],0);
  const mlDays=active.filter(x=>x.bottles>0);
  const M=st.measures.filter(m=>m.baby===id).sort(asc).map(m=>{const z={};for(const k of ['weight','length','head']){const v=+m[k];z[k]=root.BCI31&&Number.isFinite(v)&&v>0?root.BCI31.estimate(b,k,m.at,v):null}return {...m,z}});
  const W=M.filter(m=>Number.isFinite(+m.weight)&&+m.weight>0);let gain=null;
  if(W.length>=2){const a=W[W.length-2],c=W[W.length-1],dd=(Date.parse(c.at)-Date.parse(a.at))/864e5;if(dd>=1)gain={g:(c.weight-a.weight)/dd,from:a.at,to:c.at}}
  const nowS=ymd(now)+'T'+pad(now.getHours())+':'+pad(now.getMinutes());
  const A=st.appointments.filter(a=>a.baby===id).sort(asc);
  const birth=b.birth?Date.parse(b.birth):NaN;const ageDays=Number.isFinite(birth)?Math.max(0,Math.floor((now-birth)/864e5)):null;
  return {baby:b,from,to,days,entries:E,
    kpi:{daysWithData:active.length,daysTotal:days.length,feeds:feeds.length,feedsPerDay:active.length?sum('feeds')/n:null,mlPerDay:mlDays.length?mlDays.reduce((s,x)=>s+x.ml,0)/mlDays.length:null,
      mlPerFeed:mlDays.length?mlDays.reduce((s,x)=>s+x.ml,0)/Math.max(1,mlDays.reduce((s,x)=>s+x.bottles,0)):null,gapAvg:gaps.length?gaps.reduce((s,x)=>s+x,0)/gaps.length:null,gapMax:gaps.length?Math.max(...gaps):null,
      peePerDay:active.length?sum('pee')/n:null,pooPerDay:active.length?sum('poo')/n:null,sleepPerDay:active.length?sum('sleepMin')/n:null,breastPerDay:active.length?sum('breast')/n:null,unknown:sum('unknown')},
    measures:M,lastWeight:W[W.length-1]||null,gain,
    appointments:{period:A.filter(inR),upcoming:A.filter(a=>a.at>=nowS).slice(0,8)},
    health:E.filter(e=>e.type==='health'),observations:(st.observations||[]).filter(o=>o.baby===id&&inR(o)).sort(asc),
    ageDays,generated:now};
}

// ---------- CSV (Excel PT: ; · vírgula decimal · UTF-8 com BOM) ----------
function cell(v){if(typeof v==='number')return Number.isFinite(v)?String(Math.round(v*100)/100).replace('.',','):'';let s=v==null?'':String(v);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
const toCSV=rows=>'\ufeff'+rows.map(r=>r.map(cell).join(';')).join('\r\n')+'\r\n';
// BCI.cdf devolve percentagem (0–100), como no ecrã de crescimento da app.
const zLabel=z=>z?(z.p!=null?`P${num(z.p,z.p<3||z.p>97?1:0)} (z ${num(z.z,2)})`:`fora de ±3 z (z ${num(z.z,2)})`):'';
function csvSets(R){
  const name=R.baby.name||'';const ageAt=at=>R.baby.birth?Math.floor((Date.parse(at)-Date.parse(R.baby.birth))/864e5):'';
  return {
    registos:{label:'Registos detalhados',rows:[['Bebé','Data','Hora','Dia','Idade (dias)','Tipo','Descrição','Método','Quantidade (ml)','Duração (min)','Xixi','Cocó','Cor','Consistência','Temperatura (°C)','Nota','Origem'],
      ...R.entries.map(e=>[name,e.at.slice(0,10),fmtT(e.at),wd(e.at),ageAt(e.at),TYPE[e.type]||e.type,describe(e),e.type==='feed'?METHOD[e.method]||'':'',e.type==='feed'&&e.method!=='breast'?+e.ml||0:null,
        Number.isFinite(+e.minutes)&&e.minutes!==''&&e.minutes!=null?+e.minutes:null,e.pee?STATUS[e.pee]||e.pee:'',e.poo?STATUS[e.poo]||e.poo:'',e.color||'',e.consistency||'',e.temperature!=null&&e.temperature!==''?+e.temperature:null,e.note||'',e.source||'Manual'])]},
    diario:{label:'Resumo diário',rows:[['Bebé','Data','Dia','Tomas','Biberões','Leite (ml)','Média por biberão (ml)','Amamentações','Amamentação (min)','Xixi','Cocó','Sono (h)','Fraldas com estado não registado','Primeira toma','Última toma'],
      ...R.days.map(x=>[name,x.d,wd(x.d),x.feeds,x.bottles,x.ml,x.bottles?x.ml/x.bottles:null,x.breast,x.breastMin,x.pee,x.poo,x.sleepMin/60,x.unknown,x.times[0]?fmtT(x.times[0]):'',x.times.length?fmtT(x.times[x.times.length-1]):''])]},
    crescimento:{label:'Crescimento',rows:[['Bebé','Data','Idade (dias)','Peso (g)','Comprimento (cm)','Perímetro cefálico (cm)','Peso · percentil OMS','Comprimento · percentil OMS','PC · percentil OMS','Nota'],
      ...R.measures.map(m=>[name,m.at.slice(0,10),ageAt(m.at),m.weight!=null&&m.weight!==''?+m.weight:null,m.length!=null&&m.length!==''?+m.length:null,m.head!=null&&m.head!==''?+m.head:null,zLabel(m.z.weight),zLabel(m.z.length),zLabel(m.z.head),m.note||''])]},
    consultas:{label:'Consultas e vacinas',rows:[['Bebé','Data','Hora','Tipo','Título','Nota'],...R.appointments.period.concat(R.appointments.upcoming.filter(a=>!R.appointments.period.includes(a))).map(a=>[name,a.at.slice(0,10),fmtT(a.at),a.kind||a.type||'',a.title||'',a.note||''])]},
  };
}

// ---------- PDF ----------
const C={accent:[66,109,86],ink:[36,56,46],muted:[101,117,107],line:[225,230,221],soft:[230,239,228],hero:[220,233,219],heroInk:[41,73,55],bg:[244,245,239],surface:[255,254,250],warn:[154,84,45],warnbg:[248,238,224],white:[255,255,255],
  pee:[212,166,42],poo:[139,106,79],sleep:[91,124,153],milk:[66,109,86],milk2:[156,190,168]};
const PW=210,PH=297,MX=14,CW=PW-2*MX,TOP=16,BOTTOM=PH-18;
function niceMax(v){if(!(v>0))return 1;const p=Math.pow(10,Math.floor(Math.log10(v))),f=v/p;return (f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10)*p}
function buildPDF(R,opt={}){
  const {jsPDF}=root.jspdf;const doc=new jsPDF({unit:'mm',format:'a4',compress:true});
  const F=root.NURTURE_FONTS;const FONT=F?'Inter':'helvetica';
  if(F){doc.addFileToVFS('Inter-Regular.ttf',F.regular);doc.addFont('Inter-Regular.ttf','Inter','normal');doc.addFileToVFS('Inter-SemiBold.ttf',F.semibold);doc.addFont('Inter-SemiBold.ttf','Inter','semibold');doc.addFileToVFS('Inter-Bold.ttf',F.bold);doc.addFont('Inter-Bold.ttf','Inter','bold')}
  const font=(w='normal',size=9,col=C.ink)=>{doc.setFont(FONT,F?w:(w==='normal'?'normal':'bold'));doc.setFontSize(size);doc.setTextColor(...col)};
  const fill=c=>doc.setFillColor(...c),stroke=c=>doc.setDrawColor(...c);
  const box=(x,y,w,h,r,f,s)=>{if(f)fill(f);if(s){stroke(s);doc.setLineWidth(.25)}doc.roundedRect(x,y,w,h,r,r,f&&s?'FD':f?'F':'S')};
  const T=(s,x,y,o)=>doc.text(Array.isArray(s)?s:String(s),x,y,o);
  const b=R.baby,name=b.name||'Bebé';let y=TOP;
  doc.setProperties({title:`Nurture · Relatório de ${name}`,subject:'Relatório de acompanhamento',creator:'Nurture',author:'Nurture'});
  const smallHeader=()=>{fill(C.hero);doc.rect(0,0,PW,10,'F');font('bold',8.5,C.heroInk);T('nurture.',MX,6.6);font('normal',7.5,C.heroInk);T(`${name} · ${fmtDLong(R.from)} – ${fmtDLong(R.to)}`,PW-MX,6.6,{align:'right'})};
  const newPage=()=>{doc.addPage();smallHeader();y=TOP+2};
  const ensure=h=>{if(y+h>BOTTOM)newPage()};
  const section=(title,sub,follow=30)=>{ensure(18+follow);font('bold',13,C.ink);T(title,MX,y+5);if(sub){font('normal',8,C.muted);T(sub,MX,y+10)}stroke(C.accent);doc.setLineWidth(.6);doc.line(MX,y+(sub?12.5:7.5),MX+12,y+(sub?12.5:7.5));y+=sub?17:12};
  const logo=(x,y,s)=>{box(x,y,s,s,s*.28,C.accent);stroke(C.white);doc.setLineWidth(s*.055);const cx=x+s/2,cy=y+s/2+s*.03,r=s*.3;doc.circle(cx,cy,r,'S');fill(C.white);doc.circle(cx-r*.38,cy-r*.15,s*.035,'F');doc.circle(cx+r*.38,cy-r*.15,s*.035,'F');
    doc.lines([[r*.25,r*.3,r*.5,r*.3,r*.75,0]],cx-r*.375,cy+r*.28,[1,1],'S');doc.lines([[-r*.35,r*.3,-r*.1,r*.65,0,r*.6]],cx+r*.05,cy-r*1.05,[1,1],'S')};
  // ---- capa / cabeçalho ----
  box(MX-4,10,CW+8,44,6,C.hero);logo(MX+2,17,15);
  font('bold',22,C.ink);T('nurture',MX+21,27.5);const ww=doc.getTextWidth('nurture');font('bold',22,C.accent);T('.',MX+21+ww,27.5);
  font('semibold',10.5,C.heroInk);T('Relatório de acompanhamento',MX+21,33.5);
  font('normal',8,C.heroInk);T(`Período: ${fmtDLong(R.from)} – ${fmtDLong(R.to)} (${R.kpi.daysTotal} ${R.kpi.daysTotal===1?'dia':'dias'}, ${R.kpi.daysWithData} com registos)`,MX+2,46);
  T(`Gerado em ${fmtD(ymd(R.generated))} às ${pad(R.generated.getHours())}:${pad(R.generated.getMinutes())}`,PW-MX-2,46,{align:'right'});
  font('bold',16,C.ink);T(name,PW-MX-2,27.5,{align:'right'});font('normal',8.5,C.heroInk);
  const ageTxt=R.ageDays==null?'':R.ageDays<31?`${R.ageDays} ${R.ageDays===1?'dia':'dias'} de vida`:R.ageDays<730?`${Math.floor(R.ageDays/30.4375)} ${Math.floor(R.ageDays/30.4375)===1?'mês':'meses'} (${R.ageDays} dias)`:`${Math.floor(R.ageDays/365.25)} anos`;
  T(ageTxt,PW-MX-2,33.5,{align:'right'});y=60;
  // ---- perfil ----
  const prof=[['Nascimento',b.birth?`${fmtD(b.birth)}${fmtT(b.birth)?' · '+fmtT(b.birth):''}`:'—'],['Sexo',SEX[b.sex]||'—'],['Idade gestacional',b.gestation?b.gestation+' sem.':'—'],['Alimentação',FEEDING[b.feeding]||'—'],
    ['Intervalo entre tomas',b.interval?hm(+b.interval):'—'],['Último peso',R.lastWeight?`${num(+R.lastWeight.weight)} g · ${fmtD(R.lastWeight.at)}`:'—'],['Leite habitual',b.milk||'—'],['Limite indicado',b.limit?`${b.limit} ml`:'—']];
  box(MX,y,CW,28,4,C.surface,C.line);const cw=CW/4;
  prof.forEach(([k,v],i)=>{const cx=MX+5+(i%4)*cw,cy=y+8+Math.floor(i/4)*11;font('semibold',6.5,C.muted);T(k.toUpperCase(),cx,cy,{charSpace:.25});font('semibold',9,C.ink);T(doc.splitTextToSize(String(v),cw-7)[0],cx,cy+4.6)});
  y+=34;
  // ---- KPIs ----
  section('Resumo do período','Médias por dia com registos. Registos em falta não equivalem a zero.');
  const K=R.kpi;const tiles=[['Tomas por dia',num(K.feedsPerDay,1),`${K.feeds} tomas no período`],['Leite por dia',K.mlPerDay!=null?num(K.mlPerDay)+' ml':'—',K.mlPerFeed!=null?`≈ ${num(K.mlPerFeed)} ml por biberão`:'sem biberões registados'],
    ['Intervalo médio',hm(K.gapAvg),K.gapMax!=null?`maior intervalo ${hm(K.gapMax)}`:'—'],['Sono por dia',K.sleepPerDay!=null?hm(K.sleepPerDay):'—','sono registado'],
    ['Xixi por dia',num(K.peePerDay,1),'fraldas com xixi'],['Cocó por dia',num(K.pooPerDay,1),'fraldas com cocó'],['Amamentações/dia',num(K.breastPerDay,1),'registos de mama'],
    ['Peso',R.lastWeight?num(+R.lastWeight.weight)+' g':'—',R.gain?`${R.gain.g>=0?'+':''}${num(R.gain.g)} g/dia desde ${fmtDShort(R.gain.from)}`:'sem variação calculável']];
  const tw=(CW-9)/4,th=22;
  tiles.forEach(([l,v,s],i)=>{const x=MX+(i%4)*(tw+3),yy=y+Math.floor(i/4)*(th+3);box(x,yy,tw,th,3.5,i===0?C.accent:C.surface,i===0?null:C.line);const on=i===0;
    font('semibold',6.5,on?C.hero:C.muted);T(l.toUpperCase(),x+4,yy+6,{charSpace:.25});font('bold',15,on?C.white:C.ink);T(v,x+4,yy+14);font('normal',6.6,on?C.hero:C.muted);T(doc.splitTextToSize(s,tw-8)[0],x+4,yy+19)});
  y+=2*(th+3)+4;
  // ---- gráficos ----
  const chart=(title,legend,h,draw)=>{ensure(h+16);box(MX,y,CW,h+14,4,C.surface,C.line);font('semibold',9.5,C.ink);T(title,MX+5,y+7);
    let lx=PW-MX-5;for(const [lab,col] of legend.slice().reverse()){font('normal',7,C.muted);const w=doc.getTextWidth(lab);T(lab,lx-w,y+7);fill(col);doc.roundedRect(lx-w-4.2,y+4.6,2.8,2.8,.6,.6,'F');lx-=w+9}
    draw(MX+13,y+12,CW-22,h-6);y+=h+18};
  const axes=(x,y0,w,h,max,unit,labels)=>{font('normal',6.3,C.muted);for(let i=0;i<=4;i++){const yy=y0+h-h*i/4;stroke(C.line);doc.setLineWidth(.15);doc.line(x,yy,x+w,yy);T(num(max*i/4,max<10?1:0),x-2,yy+1,{align:'right'})}
    if(unit){T(unit,x-2,y0-2.5,{align:'right'})}const n=labels.length,step=Math.max(1,Math.ceil(n/16));labels.forEach((l,i)=>{if(i%step===0||i===n-1&&n<=16)T(l,x+(i+.5)*w/n,y0+h+4,{align:'center'})})};
  const first=R.days.findIndex(x=>x.any);const D0=first<0?R.days:R.days.slice(first);const D=D0.length>62?D0.slice(-62):D0;const L=D.map(x=>fmtDShort(x.d));
  if(D.some(x=>x.ml||x.feeds))chart('Alimentação por dia',[['Leite (ml)',C.milk],['Nº de tomas',C.warn]],52,(x,y0,w,h)=>{const max=niceMax(Math.max(...D.map(d=>d.ml))),maxN=Math.max(4,Math.ceil(Math.max(...D.map(d=>d.feeds))/4)*4);axes(x,y0,w,h,max,'ml',L);
    const bw=w/D.length;D.forEach((d,i)=>{if(!d.ml)return;const bh=h*d.ml/max;fill(C.milk);doc.roundedRect(x+i*bw+bw*.18,y0+h-bh,bw*.64,bh,Math.min(.9,bw*.2),Math.min(.9,bw*.2),'F')});
    stroke(C.warn);doc.setLineWidth(.5);let prev=null;D.forEach((d,i)=>{const px=x+(i+.5)*bw,py=y0+h-h*d.feeds/maxN;if(prev&&d.any)doc.line(prev[0],prev[1],px,py);if(d.any){fill(C.warn);doc.circle(px,py,.75,'F');prev=[px,py]}});
    font('normal',6.3,C.warn);for(let i=0;i<=4;i++)T(num(maxN*i/4,0),x+w+2,y0+h-h*i/4+1)});
  if(D.some(x=>x.pee||x.poo))chart('Fraldas por dia',[['Xixi',C.pee],['Cocó',C.poo]],44,(x,y0,w,h)=>{const max=Math.max(4,Math.ceil(Math.max(...D.map(d=>Math.max(d.pee,d.poo)))/4)*4);axes(x,y0,w,h,max,'',L);const bw=w/D.length;
    D.forEach((d,i)=>{[[d.pee,C.pee,0],[d.poo,C.poo,1]].forEach(([v,c,k])=>{if(!v)return;const bh=h*v/max;fill(c);doc.roundedRect(x+i*bw+bw*.14+k*bw*.37,y0+h-bh,bw*.33,bh,.5,.5,'F')})})});
  if(D.some(x=>x.sleepMin))chart('Sono registado por dia (horas)',[['Sono',C.sleep]],40,(x,y0,w,h)=>{const max=Math.max(4,Math.ceil(Math.max(...D.map(d=>d.sleepMin/60))/4)*4);axes(x,y0,w,h,max,'h',L);const bw=w/D.length;
    D.forEach((d,i)=>{if(!d.sleepMin)return;const bh=h*d.sleepMin/60/max;fill(C.sleep);doc.roundedRect(x+i*bw+bw*.18,y0+h-bh,bw*.64,bh,.7,.7,'F')})});
  // padrão 24 h
  const P=R.days.filter(d=>d.times.length).slice(-31);
  if(P.length){const rowH=Math.min(4.2,120/P.length),h=P.length*rowH+8;chart('Padrão das tomas ao longo do dia',[['Toma',C.accent]],h,(x,y0,w)=>{font('normal',6.3,C.muted);
    for(let hh=0;hh<=24;hh+=3){const px=x+w*hh/24;stroke(C.line);doc.setLineWidth(.15);doc.line(px,y0,px,y0+P.length*rowH);T(pad(hh%24)+'h',px,y0+P.length*rowH+4,{align:'center'})}
    P.forEach((d,i)=>{const yy=y0+i*rowH+rowH/2;font('normal',6,C.muted);T(fmtDShort(d.d),x-2,yy+1,{align:'right'});if(i%2===0){fill(C.bg);doc.rect(x,yy-rowH/2,w,rowH,'F')}
      d.times.forEach(t=>{const m=+t.slice(11,13)*60+ +t.slice(14,16);fill(C.accent);doc.circle(x+w*m/1440,yy,Math.min(1.1,rowH*.32),'F')})})})}
  // ---- crescimento ----
  if(R.measures.length&&opt.growth!==false){
    section('Crescimento','Medições registadas. Percentis OMS 2006 (aproximação local) apenas com sexo e idade gestacional de termo no perfil.',75);
    const W=R.measures.filter(m=>+m.weight>0);const eligible=root.BCI31&&root.BCI&&/^(3[789]|4[01])(?:\+[0-6])?$/.test(b.gestation||'')&&(b.sex==='F'||b.sex==='M');
    if(W.length){chart('Peso (kg)'+(eligible?' · curvas OMS z −2 a +2':''),eligible?[['Bebé',C.warn],['Mediana OMS',C.accent],['z ±1 / ±2',C.milk2]]:[['Bebé',C.warn]],58,(x,y0,w,h)=>{
      const ad=m=>(Date.parse(m.at)-Date.parse(b.birth))/864e5;const pts=W.map(m=>[ad(m),m.weight/1000]);const endD=Math.max(30,Math.ceil(Math.max(...pts.map(p=>p[0]))/14)*14+14);
      let curves=[];if(eligible){const s=root.BCI31.series(b.sex,'weight').filter(p=>p.d<=endD+31);curves=[-2,-1,0,1,2].map(z=>s.map(p=>[p.d,root.BCI.quantile(p.r,z)]))}
      const all=[...pts.map(p=>p[1]),...curves.flat().filter(p=>p[0]<=endD).map(p=>p[1])];const mn=Math.min(...all),mx=Math.max(...all),st=[.1,.2,.25,.5,1,2].find(v=>v*4>=(mx-mn)*1.15)||5;let lo=Math.max(0,Math.floor((mn-st*.3)/st)*st),hi=lo+4*st;if(hi<mx){hi=Math.ceil(mx/st)*st;lo=hi-4*st}
      const X=d=>x+w*Math.min(d,endD)/endD,Y=v=>y0+h-h*(v-lo)/(hi-lo);font('normal',6.3,C.muted);
      for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4;stroke(C.line);doc.setLineWidth(.15);doc.line(x,Y(v),x+w,Y(v));T(num(v,st<1?(st===.25?2:1):0),x-2,Y(v)+1,{align:'right'})}
      const stepD=endD<=120?14:endD<=400?30.4375:91.3;for(let d=0;d<=endD;d+=stepD)T(endD<=120?`${Math.round(d/7)} sem`:`${Math.round(d/30.4375)} m`,X(d),y0+h+4,{align:'center'});
      curves.forEach((c,i)=>{const pts2=c.filter(p=>p[0]<=endD);stroke(i===2?C.accent:C.milk2);doc.setLineWidth(i===2?.45:.3);for(let k=1;k<pts2.length;k++)doc.line(X(pts2[k-1][0]),Y(pts2[k-1][1]),X(pts2[k][0]),Y(pts2[k][1]))});
      stroke(C.warn);doc.setLineWidth(.6);for(let k=1;k<pts.length;k++)doc.line(X(pts[k-1][0]),Y(pts[k-1][1]),X(pts[k][0]),Y(pts[k][1]));pts.forEach(p=>{fill(C.white);stroke(C.warn);doc.setLineWidth(.5);doc.circle(X(p[0]),Y(p[1]),1,'FD')})})}
    table([{h:'Data',w:22},{h:'Idade',w:16},{h:'Peso',w:20,a:'right'},{h:'Percentil peso',w:28},{h:'Comprim.',w:18,a:'right'},{h:'Perím. cef.',w:18,a:'right'},{h:'Nota',w:CW-122}],
      R.measures.slice().reverse().map(m=>[fmtD(m.at),b.birth?`${Math.floor((Date.parse(m.at)-Date.parse(b.birth))/864e5)} d`:'—',m.weight?num(+m.weight)+' g':'—',zLabel(m.z.weight)||'—',m.length?num(+m.length,1)+' cm':'—',m.head?num(+m.head,1)+' cm':'—',m.note||'']));
  }
  // ---- resumo diário ----
  section('Resumo diário',`Dias com registos (${R.kpi.daysWithData} de ${R.kpi.daysTotal}). Dias sem registos são omitidos.`);
  table([{h:'Data',w:30},{h:'Tomas',w:14,a:'right'},{h:'Leite',w:18,a:'right'},{h:'Mama',w:13,a:'right'},{h:'Mama min',w:17,a:'right'},{h:'Xixi',w:12,a:'right'},{h:'Cocó',w:12,a:'right'},{h:'Sono',w:15,a:'right'},{h:'1.ª / última toma',w:27},{h:'Por registar',w:CW-158,a:'right'}],
    R.days.filter(x=>x.any).reverse().map(x=>[`${wd(x.d)} ${fmtD(x.d)}`,x.feeds,x.ml?num(x.ml)+' ml':'',x.breast||'',x.breastMin||'',x.pee,x.poo,x.sleepMin?hm(x.sleepMin):'',x.times.length?`${fmtT(x.times[0])} – ${fmtT(x.times[x.times.length-1])}`:'',x.unknown||'']));
  // ---- consultas, saúde, plano ----
  const AP=R.appointments.period.concat(R.appointments.upcoming.filter(a=>!R.appointments.period.includes(a)));
  if(AP.length){section('Consultas e vacinas','No período e próximas agendadas.');table([{h:'Data',w:24},{h:'Hora',w:14},{h:'Tipo',w:26},{h:'Título',w:58},{h:'Nota',w:CW-122}],AP.map(a=>[fmtD(a.at),fmtT(a.at),a.kind||a.type||'',a.title||'',a.note||'']))}
  if(R.health.length){section('Saúde','Temperaturas, sintomas e medicação registados pelos cuidadores.');table([{h:'Data',w:24},{h:'Hora',w:14},{h:'Registo',w:60},{h:'Temp.',w:16,a:'right'},{h:'Nota',w:CW-114}],R.health.slice().reverse().map(e=>[fmtD(e.at),fmtT(e.at),e.title||'Saúde',e.temperature!=null&&e.temperature!==''?num(+e.temperature,1)+' °C':'',e.note||'']))}
  if(b.clinical){section('Plano indicado pela equipa de saúde','Transcrito pelos cuidadores, sem alterações. Confirmar sempre com a equipa clínica.');font('normal',9,C.ink);const lines=doc.splitTextToSize(b.clinical,CW-12);
    let i=0;while(i<lines.length){ensure(14);const fit=Math.max(1,Math.min(lines.length-i,Math.floor((BOTTOM-y-8)/4.4)));box(MX,y,CW,fit*4.4+8,3.5,C.warnbg);fill(C.warn);doc.rect(MX,y+2,1.2,fit*4.4+4,'F');font('normal',9,C.ink);T(lines.slice(i,i+fit),MX+6,y+6.5,{lineHeightFactor:1.35});y+=fit*4.4+12;i+=fit}}
  if(R.observations.length){section('Observações','Notas livres registadas no período.');table([{h:'Data',w:30},{h:'Observação',w:CW-30}],R.observations.slice().reverse().map(o=>[`${fmtD(o.at)} ${fmtT(o.at)}`,o.note||'']))}
  // ---- histórico ----
  if(opt.history!==false&&R.entries.length){section('Histórico detalhado',`${R.entries.length} registos, do mais recente para o mais antigo.`);
    table([{h:'Data',w:24},{h:'Hora',w:13},{h:'Tipo',w:24},{h:'Registo',w:52},{h:'Detalhes',w:CW-113}],R.entries.slice().reverse().map(e=>[`${wd(e.at)} ${fmtDShort(e.at)}`,fmtT(e.at),TYPE[e.type]||e.type,describe(e),details(e)]),{small:true})}
  // ---- notas finais ----
  ensure(26);y+=2;box(MX,y,CW,20,3.5,C.soft);font('semibold',8,C.heroInk);T('Sobre este relatório',MX+5,y+6);font('normal',7.3,C.heroInk);
  T(doc.splitTextToSize('Dados registados pelos cuidadores na app Nurture. Não é um dispositivo médico, não faz diagnósticos e não substitui a avaliação do pediatra nem o plano da equipa de saúde. Médias calculadas sobre os dias com registos; registos em falta não equivalem a zero. Percentis OMS 2006 por interpolação aproximada (RCPCH growth-references).',CW-10),MX+5,y+10.5,{lineHeightFactor:1.3});
  // ---- rodapés ----
  const N=doc.getNumberOfPages();for(let p=1;p<=N;p++){doc.setPage(p);stroke(C.line);doc.setLineWidth(.2);doc.line(MX,PH-12,PW-MX,PH-12);font('normal',6.8,C.muted);
    T(`Nurture · ${name} · Não constitui diagnóstico`,MX,PH-7.5);T(`Página ${p} de ${N}`,PW-MX,PH-7.5,{align:'right'})}
  return doc;
  // tabela com quebra de página e cabeçalho repetido
  function table(cols,rows,o={}){const fs=o.small?7:7.8,lh=fs*.43,padY=1.6;const head=()=>{ensure(9);fill(C.soft);doc.roundedRect(MX,y,CW,7,1.5,1.5,'F');font('semibold',6.8,C.heroInk);let x=MX;cols.forEach(c=>{T(c.h.toUpperCase(),c.a==='right'?x+c.w-2.5:x+2.5,y+4.7,{align:c.a==='right'?'right':'left',charSpace:.15});x+=c.w});y+=7.5};
    if(!rows.length){font('normal',8,C.muted);ensure(8);T('Sem registos no período.',MX+2,y+4);y+=9;return}
    head();rows.forEach((r,ri)=>{font('normal',fs,C.ink);const cells=r.map((v,i)=>doc.splitTextToSize(String(v??''),cols[i].w-5));const n=Math.max(1,...cells.map(c=>c.length)),rh=n*lh+padY*2+1;
      if(y+rh>BOTTOM){newPage();head()}if(ri%2===1){fill(C.bg);doc.rect(MX,y,CW,rh,'F')}let x=MX;
      cells.forEach((c,i)=>{const col=cols[i];font(i===0?'semibold':'normal',fs,o.muteEmpty&&!r[1]&&!r[2]&&!r[3]&&!r[5]?C.muted:C.ink);T(c,col.a==='right'?x+col.w-2.5:x+2.5,y+padY+lh*.85+.4,{align:col.a==='right'?'right':'left',lineHeightFactor:1.25});x+=col.w});
      y+=rh;stroke(C.line);doc.setLineWidth(.12);doc.line(MX,y,MX+CW,y)});y+=5}
}

// ---------- gravação / partilha por plataforma ----------
const slug=s=>String(s||'bebe').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase()||'bebe';
async function b64(blob){const u=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s)}
async function saveFiles(files){ // files: [{name, blob, mime}]
  if(root.NurtureFiles){const items=await Promise.all(files.map(async f=>({name:f.name,data:new Uint8Array(await f.blob.arrayBuffer())})));return root.NurtureFiles.save(items)}
  if(root.NurtureShare){return root.NurtureShare.share(await Promise.all(files.map(async f=>({name:f.name,mime:f.mime,data:await b64(f.blob)}))))}
  const fl=files.map(f=>new File([f.blob],f.name,{type:f.mime}));
  if(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)&&navigator.canShare&&navigator.canShare({files:fl})){try{await navigator.share({files:fl,title:files[0].name});return {ok:true,shared:true}}catch(e){if(e.name==='AbortError')return {ok:false,cancelled:true}}}
  for(const f of files){const a=document.createElement('a');a.href=URL.createObjectURL(f.blob);a.download=f.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);await new Promise(r=>setTimeout(r,250))}
  return {ok:true}
}
function loadScript(src){return new Promise((res,rej)=>{if(document.querySelector(`script[data-lazy="${src}"]`))return res();const s=document.createElement('script');s.src=src;s.dataset.lazy=src;s.onload=res;s.onerror=()=>rej(Error('Não foi possível carregar '+src));document.head.appendChild(s)})}
async function libs(){if(!root.jspdf)await loadScript('vendor/jspdf/jspdf.umd.min.js');if(!root.NURTURE_FONTS)await loadScript('vendor/fonts/inter-pdf.js')}

// ---------- interface ----------
let ui={range:'30',from:'',to:'',history:true,growth:true};
function range(){const today=ymd(new Date());if(ui.range==='custom'&&ui.from&&ui.to)return ui.from<=ui.to?[ui.from,ui.to]:[ui.to,ui.from];
  if(ui.range==='all'){const ds=state.entries.filter(e=>e.baby===state.active).map(e=>e.at.slice(0,10)).concat(state.measures.filter(m=>m.baby===state.active).map(m=>m.at.slice(0,10))).sort();return [ds[0]||today,today]}
  return [addDays(today,-(+ui.range-1)),today]}
function current(){const [f,t]=range();return collect(state,state.active,f,t)}
function openReports(focus){
  const R=current(),e=root.esc||(s=>String(s));
  const chips=[['7','7 dias'],['14','14 dias'],['30','30 dias'],['90','3 meses'],['all','Tudo'],['custom','Personalizado']].map(([v,l])=>`<button type="button" class="btn ${ui.range===v?'primary':''}" onclick="rpRange('${v}')">${l}</button>`).join('');
  const K=R.kpi;
  modal('Relatórios e exportação',`${e(R.baby.name||'')} · ${fmtDLong(R.from)} – ${fmtDLong(R.to)}`,`
  <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px">${chips}</div>
  ${ui.range==='custom'?`<div class="formgrid" style="margin-bottom:12px"><div class="field"><label for="rp_from">De</label><input id="rp_from" type="date" value="${R.from}" onchange="rpDates()"></div><div class="field"><label for="rp_to">Até</label><input id="rp_to" type="date" value="${R.to}" onchange="rpDates()"></div></div>`:''}
  <div class="note" style="margin-bottom:14px">${K.daysWithData} de ${K.daysTotal} dias com registos · ${R.entries.length} registos · ${R.measures.length} medições · ${R.appointments.period.length} consultas no período</div>
  <section class="card" style="margin-bottom:14px;${focus==='pdf'?'outline:2px solid var(--accent)':''}"><div class="cardhead"><h2>Relatório PDF</h2></div>
    <p class="muted" style="margin:0 0 10px">Perfil, indicadores, gráficos de alimentação, fraldas e sono, padrão das tomas, crescimento com curvas OMS, consultas, plano clínico, observações e histórico.</p>
    <label style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" ${ui.history?'checked':''} onchange="rpOpt('history',this.checked)"> Incluir histórico detalhado</label>
    <label style="display:flex;gap:8px;align-items:center;margin:6px 0 12px"><input type="checkbox" ${ui.growth?'checked':''} onchange="rpOpt('growth',this.checked)"> Incluir crescimento</label>
    <button class="btn primary wide" id="rpPdf" onclick="rpPDF()">Gerar relatório PDF</button></section>
  <section class="card" style="${focus==='csv'?'outline:2px solid var(--accent)':''}"><div class="cardhead"><h2>Exportar CSV</h2></div>
    <p class="muted" style="margin:0 0 10px">Para Excel ou Numbers: colunas em português, separador “;”, vírgula decimal e acentos corretos.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap">${Object.entries(csvSets(R)).map(([k,v])=>`<button class="btn" onclick="rpCSV('${k}')">${v.label} <span class="muted">(${v.rows.length-1})</span></button>`).join('')}</div>
    <button class="btn primary wide" style="margin-top:10px" onclick="rpCSV('all')">Exportar todos os CSV</button></section>
  <p class="tiny muted" style="margin-top:12px">Gerado no dispositivo, sem internet. Contém dados de saúde do bebé: partilha apenas com quem confias.</p>`);
}
function rpRange(v){ui.range=v;if(v==='custom'){const [f,t]=range();ui.from=ui.from||f;ui.to=ui.to||t}openReports()}
function rpDates(){ui.from=document.getElementById('rp_from').value;ui.to=document.getElementById('rp_to').value;openReports()}
function rpOpt(k,v){ui[k]=v}
async function rpPDF(){const btn=document.getElementById('rpPdf');try{if(btn){btn.disabled=true;btn.textContent='A gerar…'}await libs();const R=current();const doc=buildPDF(R,{history:ui.history,growth:ui.growth});
  const name=`nurture-relatorio-${slug(R.baby.name)}-${R.from}_${R.to}.pdf`;const r=await saveFiles([{name,blob:doc.output('blob'),mime:'application/pdf'}]);
  if(r&&r.cancelled)toast('Relatório não guardado.');else{closeModal();toast(r&&r.path?'Relatório guardado: '+r.path:'Relatório PDF pronto.')}}
  catch(e){toast('Não foi possível gerar o PDF: '+(e.message||e))}finally{if(btn){btn.disabled=false;btn.textContent='Gerar relatório PDF'}}}
async function rpCSV(which){try{const R=current(),sets=csvSets(R),keys=which==='all'?Object.keys(sets):[which];
  const files=keys.map(k=>({name:`nurture-${k}-${slug(R.baby.name)}-${R.from}_${R.to}.csv`,blob:new Blob([toCSV(sets[k].rows)],{type:'text/csv;charset=utf-8'}),mime:'text/csv'}));
  const r=await saveFiles(files);if(r&&r.cancelled)toast('Exportação cancelada.');else toast(r&&r.path?'CSV guardado: '+r.path:keys.length>1?'CSV exportados.':'CSV exportado.')}catch(e){toast('Não foi possível exportar: '+(e.message||e))}}

const api={collect,csvSets,toCSV,cell,dayList,niceMax,describe,buildPDF,slug};
if(typeof module!=='undefined'&&module.exports){module.exports=api;return}
root.NurtureReport=api;
Object.assign(root,{openReports,rpRange,rpDates,rpOpt,rpPDF,rpCSV,printReport:()=>openReports('pdf'),exportCSV:()=>openReports('csv')});
})(typeof window!=='undefined'?window:globalThis);

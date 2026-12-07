// Relatórios PDF/CSV — dados 100% sintéticos.
const assert=require('assert'),fs=require('fs'),path=require('path'),vm=require('vm');
globalThis.window=globalThis;
require('./www/intelligence.js');require('./www/extended.js');
const R=require('./www/report.js');
const S={version:1,active:'b1',babies:[{id:'b1',name:'Bebé Teste',birth:'2026-11-01T08:00',sex:'F',gestation:'39+0',feeding:'mixed',interval:180,clinical:'Plano sintético: 60 ml de 3/3 h.'}],
  entries:[
    {id:'1',baby:'b1',at:'2026-11-10T01:00',type:'feed',method:'formula',ml:60,pee:'yes',poo:'no'},
    {id:'2',baby:'b1',at:'2026-11-10T04:00',type:'feed',method:'expressed',ml:80,pee:'yes',poo:'yes'},
    {id:'3',baby:'b1',at:'2026-11-10T07:30',type:'feed',method:'breast',minutes:15,pee:'unknown',poo:'unknown'},
    {id:'4',baby:'b1',at:'2026-11-10T09:00',type:'diaper',pee:'yes',poo:'little',note:'=HYPERLINK("x")'},
    {id:'5',baby:'b1',at:'2026-11-10T10:00',type:'sleep',minutes:90},
    {id:'6',baby:'b1',at:'2026-11-12T10:00',type:'feed',method:'formula',ml:100},
    {id:'7',baby:'b1',at:'2026-11-12T11:00',type:'health',title:'Febre',temperature:38.1,note:'sintético'},
    {id:'x',baby:'other',at:'2026-11-10T05:00',type:'feed',method:'formula',ml:999},
    {id:'y',baby:'b1',at:'2026-10-30T05:00',type:'feed',method:'formula',ml:999}],
  measures:[{id:'m1',baby:'b1',at:'2026-11-01T08:00',weight:3300,length:50},{id:'m2',baby:'b1',at:'2026-11-11T08:00',weight:3500}],
  appointments:[{id:'a1',baby:'b1',at:'2026-11-11T09:30',title:'Consulta',kind:'Consulta'},{id:'a2',baby:'b1',at:'2026-12-20T09:30',title:'Vacina'}],
  observations:[{id:'o1',baby:'b1',at:'2026-11-12T12:00',note:'Observação sintética'}],sleepTimers:{}};
const r=R.collect(S,'b1','2026-11-10','2026-11-12',new Date('2026-11-13T12:00'));
assert.equal(r.days.length,3);assert.equal(r.kpi.daysWithData,2);
assert.equal(r.entries.length,7,'only this baby and period');
const d10=r.days[0];assert.deepEqual([d10.feeds,d10.ml,d10.bottles,d10.breast,d10.breastMin,d10.pee,d10.poo,d10.sleepMin,d10.unknown],[3,140,2,1,15,3,2,90,1]);
assert.equal(r.kpi.feedsPerDay,2);assert.equal(r.kpi.mlPerDay,120);           // (140+100)/2 days with bottles
assert.equal(Math.round(r.kpi.gapAvg),195);                                     // 180 and 210 min; 12 h+ gap ignored
assert.equal(r.health.length,1);assert.equal(r.observations.length,1);assert.equal(r.appointments.period.length,1);assert.equal(r.appointments.upcoming.length,1);
assert.equal(Math.round(r.gain.g),20);                                          // 200 g / 10 days
assert.ok(r.measures[1].z.weight&&r.measures[1].z.weight.p>0&&r.measures[1].z.weight.p<100,'percentile in % from WHO tables');
// CSV
const sets=R.csvSets(r);const csv=R.toCSV(sets.registos.rows);
assert.ok(csv.startsWith('﻿"Bebé";"Data";"Hora"'));assert.ok(csv.includes('"\'=HYPERLINK(""x"")"'),'formula injection neutralised');
assert.ok(csv.includes(';38,1;'),'decimal comma, unquoted number');assert.equal(csv.split('\r\n').length,7+2);
assert.equal(sets.diario.rows.length,4);assert.equal(sets.crescimento.rows.length,3);assert.ok(/P\d/.test(sets.crescimento.rows[2][6]));
assert.equal(R.cell(-5),'-5','numbers are not escaped');assert.equal(R.cell('-5'),'"\'-5"','text starting with - is escaped');
assert.equal(R.slug('Bebé Teste/1'),'bebe-teste-1');
// PDF (jsPDF + Inter), sem rede
globalThis.jspdf=require('./www/vendor/jspdf/jspdf.umd.min.js');vm.runInThisContext(fs.readFileSync('./www/vendor/fonts/inter-pdf.js','utf8'));
const doc=R.buildPDF(r,{});const bytes=Buffer.from(doc.output('arraybuffer'));
assert.ok(bytes.slice(0,5).toString()==='%PDF-'&&bytes.length>20000);assert.ok(doc.getNumberOfPages()>=2);
const raw=bytes.toString('latin1');assert.ok(/FontName \/Inter/.test(raw)&&/FontFile2/.test(raw),'Inter embedded');
fs.mkdirSync(path.join(__dirname,'build'),{recursive:true});fs.writeFileSync(path.join(__dirname,'build','test-report.pdf'),bytes);
const empty=R.collect({...S,entries:[],measures:[],appointments:[],observations:[]},'b1','2026-11-10','2026-11-12');assert.ok(R.buildPDF(empty,{}).getNumberOfPages()>=1,'empty period still renders');
console.log('PASS: report data, KPIs, CSV (Excel PT, injection-safe), WHO percentiles, PDF with Inter ('+doc.getNumberOfPages()+' pages, '+(bytes.length/1024|0)+' KB)');

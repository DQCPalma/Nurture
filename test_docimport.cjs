// Synthetic tests for local document import parsing. No real data.
const assert=require('node:assert');const {parseBabyText,buildProposals}=require('./www/docimport.js');
const now=new Date('2026-12-05T12:00').getTime();
const doc=`Boletim de Saúde Infantil (EXEMPLO FICTÍCIO)
Nome do bebé: Tomás Exemplo Silva
Data de nascimento: 14/10/2026 às 08:35
Sexo: Masculino
Idade gestacional: 39 semanas e 2 dias
Peso ao nascer: 3,250 kg   Comprimento: 49,5 cm   Perímetro cefálico: 34 cm
Aleitamento materno e fórmula
Consulta de 2 semanas - 28/10/2026
Peso: 3600 g  Comprimento: 51 cm
Vacina Hepatite B 14/10/2026
Próxima consulta: 15/12/2026 10:30
Fórmula 90 ml de 3 em 3 horas
Peso: 99 kg em 01/11/2026`;
const f=parseBabyText(doc,{now});
assert.equal(f.profile.name,'Tomás Exemplo Silva');
assert.equal(f.profile.birth,'2026-10-14T08:35');
assert.equal(f.profile.sex,'M');
assert.equal(f.profile.gestation,'39+2');
assert.equal(f.profile.feeding,'mixed');
assert.deepEqual(f.measures.map(m=>[m.at,m.weight,m.length,m.head]),[['2026-10-14T08:35',3250,49.5,34],['2026-10-28T12:00',3600,51,null]]);
assert.ok(f.measures.every(m=>m.weight!==99000),'implausible weight rejected');
assert.deepEqual(f.appointments.map(a=>[a.kind,a.at]),[['Consulta','2026-10-28T09:00'],['Vacina','2026-10-14T09:00'],['Consulta','2026-12-15T10:30']]);
assert.ok(f.clinical.some(l=>/3 em 3 horas/.test(l)),'clinical plan reported only');
// Proposals: empty profile -> checked; conflicting existing values -> unchecked; plan never proposed
const baby={name:'Tomás',birth:'2026-10-14T00:00',sex:'X',gestation:'',feeding:'mixed',interval:180,clinical:''};
const P=buildProposals(f,baby,[{at:'2026-10-28T09:00',weight:3550}],[]);
assert.ok(P.find(p=>p.key==='sex').checked);
assert.ok(!P.find(p=>p.key==='name').checked,'overwriting existing name requires confirmation');
assert.ok(!P.find(p=>p.kind==='measure'&&p.label.includes('28/10')).checked,'conflicting measure unchecked');
assert.ok(!P.some(p=>['interval','clinical'].includes(p.key)));
// No date -> no measurement invented
assert.equal(parseBabyText('Peso: 4200 g',{now}).measures.length,0);
// Future birth rejected
assert.equal(parseBabyText('Data de nascimento: 01/01/2027',{now}).profile.birth,undefined);
console.log('PASS docimport: profile, measures, appointments, plausibility, no clinical auto-change');

// Informal feeding diary (synthetic, mirrors common parent notes)
{const now2=new Date('2026-12-05T12:00').getTime();
const diary=`Martim
3,100kg
nasceu às 10h20
dia 1 de Dez 2026
1 DEZ
20h15
Bebeu 20
Coco, duvida se fez xixi mas parece
23h30
Bebeu 25 mas dps bolsou
Xixi sim coco nao
2 DEZ
02h40
Bebeu 30
Coco - sim amarelo
Xixi - pouco
06h00
Bebeu 28
Coco - n/a
Xixi -
22h50
Bebeu 31
Fez coco, xixi pouco
01h10
Bebeu 33
Fez coco e xixi
04h00
Bebeu
Coco -
Xixi -`;
const d=parseBabyText(diary,{now:now2});
assert.equal(d.profile.name,'Martim');assert.equal(d.profile.birth,'2026-12-01T10:20');
assert.deepEqual(d.measures.map(m=>[m.at,m.weight]),[['2026-12-01T10:20',3100]]);
assert.deepEqual(d.entries.map(e=>[e.at,e.ml,e.poo,e.pee]),[
 ['2026-12-01T20:15',20,'yes','uncertain'],['2026-12-01T23:30',25,'no','yes'],
 ['2026-12-02T02:40',30,'yes','little'],['2026-12-02T06:00',28,'unknown','unknown'],
 ['2026-12-02T22:50',31,'yes','little'],['2026-12-03T01:10',33,'yes','yes']]);
assert.equal(d.entries[2].color,'amarelo');
const P2=buildProposals(d,{name:'Outro',birth:'2026-12-05T10:00',sex:'X',gestation:'',feeding:'mixed'},[],[],[],false);
assert.ok(P2.find(p=>p.key==='name').checked,'empty profile is treated as new');
assert.equal(P2.filter(p=>p.kind==='entries').length,3);
console.log('PASS docimport diary: informal birth/name/weight, day rollover, poo/pee phrases');}

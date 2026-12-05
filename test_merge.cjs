const assert=require('node:assert/strict');const {merge,eq,shared,clone}=require('./www/merge.js');
const base={version:1,active:'baby',theme:'light',babies:[{id:'baby',name:'Demo'}],entries:[{id:'a',ml:30},{id:'b',ml:40}],measures:[],appointments:[],observations:[],sleepTimers:{}};
let l=clone(base),r=clone(base);l.entries.push({id:'c',ml:35});r.entries.push({id:'d',ml:45});let m=merge(base,l,r);assert.equal(m.conflicts.length,0);assert.equal(m.state.entries.length,4);assert.deepEqual(m.state.entries.map(x=>x.id),['a','b','c','d']);
l=clone(base);r=clone(base);l.entries[0].ml=31;r.entries[0].ml=32;m=merge(base,l,r);assert.equal(m.conflicts.length,1);assert.equal(merge(base,l,r,{'entries:a':'local'}).state.entries[0].ml,31);assert.equal(merge(base,l,r,{'entries:a':'remote'}).state.entries[0].ml,32);
l=clone(base);r=clone(base);l.entries.shift();r.entries[1].ml=50;m=merge(base,l,r);assert.equal(m.conflicts.length,0);assert.deepEqual(m.state.entries,[{id:'b',ml:50}]);r.entries[0].ml=55;m=merge(base,l,r);assert.equal(m.conflicts.length,1);assert.equal(merge(base,l,r,{'entries:a':'local'}).state.entries.length,1);
l=clone(base);r=clone(base);l.theme='dark';r.entries[1].ml=50;m=merge(base,l,r);assert.equal(m.state.theme,'dark');assert.equal(m.state.entries[1].ml,50);assert(eq(shared(l),shared(base)));l.sleepTimers.baby='2026-12-05T00:00';m=merge(base,l,r);assert.equal(m.state.sleepTimers.baby,'2026-12-05T00:00');
console.log('Merge: PASS — concurrent inserts, concurrent edits, explicit conflict choice, deletion vs edit, independent theme, sleep timers');

// Joining with local records: union, baby matching, no duplicates, empty default profile dropped (synthetic)
{const {adopt,hasLocalData}=require('./www/merge.js');
const remote={version:1,active:'R',theme:'light',babies:[{id:'R',name:'Martim',birth:'2026-12-01T10:00'}],entries:[{id:'r1',baby:'R',type:'feed',at:'2026-12-02T01:00',ml:30}],measures:[],appointments:[],observations:[],sleepTimers:{}};
const local={version:1,active:'L',theme:'dark',babies:[{id:'L',name:'martim',birth:'2026-12-01T10:00'},{id:'E',name:'Novo bebé',birth:'2026-12-05T10:00'}],entries:[{id:'l1',baby:'L',type:'feed',at:'2026-12-02T01:00',ml:30},{id:'l2',baby:'L',type:'feed',at:'2026-12-02T04:00',ml:35}],measures:[],appointments:[],observations:[],sleepTimers:{}};
assert.ok(hasLocalData(local));assert.ok(!hasLocalData({babies:[{id:'x',name:'Novo bebé'}],entries:[],measures:[],appointments:[],observations:[]}));
const j=adopt(local,remote);
assert.deepEqual(j.state.babies.map(b=>b.id),['R'],'same baby matched by name, empty default dropped');
assert.deepEqual(j.state.entries.map(e=>[e.baby,e.at]),[['R','2026-12-02T01:00'],['R','2026-12-02T04:00']],'union without duplicate');
assert.equal(j.added,1);assert.equal(j.skipped,1);assert.equal(j.state.active,'R');assert.equal(j.state.theme,'dark');
// remote still default, local has the real profile -> remote profile gets local details
const r2={...remote,babies:[{id:'R',name:'Novo bebé',birth:'2026-12-01T09:00'}],entries:[]};const j2=adopt(local,r2);
assert.equal(j2.state.babies.length,1);assert.equal(j2.state.babies[0].name,'martim');assert.equal(j2.state.entries.length,2);
console.log('Merge adopt: PASS — join keeps local records, matches baby, skips duplicates');}

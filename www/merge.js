/* Three-way merge: records are independent; same-record competing changes require user choice. */
(function(root){
const keys=['babies','entries','measures','appointments','observations'];
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
function canon(x){if(x===undefined)return 'undefined';if(x===null||typeof x!=='object')return JSON.stringify(x);if(Array.isArray(x))return '['+x.map(canon).join(',')+']';return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}'}
const eq=(a,b)=>canon(a)===canon(b);
function merge(base,local,remote,choices={}){const result=clone(remote),conflicts=[];function pick(key,b,l,r){if(eq(l,r))return clone(l);if(eq(b,l))return clone(r);if(eq(b,r))return clone(l);if(choices[key]==='local')return clone(l);if(choices[key]==='remote')return clone(r);conflicts.push({key,local:clone(l),remote:clone(r)});return clone(r)}
for(const k of keys){let maps=[base,local,remote].map(s=>new Map((s[k]||[]).map(x=>[x.id,x])));result[k]=[];for(const id of new Set(maps.flatMap(m=>[...m.keys()]))){let v=pick(k+':'+id,...maps.map(m=>m.get(id)));if(v!==undefined)result[k].push(v)}result[k].sort((a,b)=>a.id.localeCompare(b.id))}
result.sleepTimers={};for(const id of new Set([base,local,remote].flatMap(s=>Object.keys(s.sleepTimers||{})))){let v=pick('sleepTimers:'+id,...[base,local,remote].map(s=>s.sleepTimers?.[id]));if(v!==undefined)result.sleepTimers[id]=v}
result.theme=local.theme;result.active=result.babies.some(b=>b.id===local.active)?local.active:result.babies[0]?.id;
return {state:result,conflicts};}
function shared(s){let r=clone(s);delete r.theme;delete r.active;for(const k of keys)r[k].sort((a,b)=>a.id.localeCompare(b.id));return r}
/* Joining a family from a device that already has records: union instead of replace.
   Local babies are matched to remote ones by name (or by birth day when one side is still the
   default "Novo bebé"); their records are re-pointed to the remote id. Records already present
   remotely (same baby, type/kind and time) are skipped. Empty default local profiles are dropped. */
const RECS=['entries','measures','appointments','observations'];
const nm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
function hasLocalData(s){return RECS.some(k=>(s[k]||[]).length)||(s.babies||[]).some(b=>nm(b.name)!=='novo bebe')}
function adopt(local,remote){
  const out=clone(remote),map={};let added=0,skipped=0,profiles=0;
  for(const b of local.babies||[]){
    const recs=RECS.some(k=>(local[k]||[]).some(x=>x.baby===b.id));
    if(!recs&&nm(b.name)==='novo bebe')continue;
    const day=String(b.birth||'').slice(0,10);
    const m=out.babies.find(r=>r.id===b.id)||out.babies.find(r=>nm(r.name)===nm(b.name)&&nm(b.name)!=='novo bebe')||out.babies.find(r=>(nm(r.name)==='novo bebe'||nm(b.name)==='novo bebe')&&String(r.birth||'').slice(0,10)===day);
    if(m){map[b.id]=m.id;if(nm(m.name)==='novo bebe'&&nm(b.name)!=='novo bebe'){Object.assign(m,clone(b),{id:m.id})}}
    else{out.babies.push(clone(b));map[b.id]=b.id;profiles++}
  }
  const sig=x=>[x.baby,x.type||x.kind||'',x.at].join('|');
  for(const k of RECS){out[k]=out[k]||[];const have=new Set(out[k].map(sig)),ids=new Set(out[k].map(x=>x.id));
    for(const x of local[k]||[]){if(!(x.baby in map))continue;const y=clone(x);y.baby=map[x.baby];if(ids.has(y.id)||have.has(sig(y))){skipped++;continue}out[k].push(y);have.add(sig(y));ids.add(y.id);added++}}
  out.theme=local.theme;out.active=map[local.active]||out.active;
  return {state:out,added,skipped,profiles};
}
const api={merge,eq,shared,clone,adopt,hasLocalData};if(typeof module!=='undefined')module.exports=api;else root.FCMerge=api;
})(typeof window==='undefined'?globalThis:window);

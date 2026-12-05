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
const api={merge,eq,shared,clone};if(typeof module!=='undefined')module.exports=api;else root.FCMerge=api;
})(typeof window==='undefined'?globalThis:window);

/* Calculate one-shot reminders from observed feeds and the configured plan. */
(function(root){
function plan(state,now=Date.now()){
 let jobs=[]; for(const b of state.babies||[]){if(!b.alarm||!Number.isFinite(b.interval)||b.interval<30||b.interval>720)continue;
 let last=(state.entries||[]).filter(e=>e.baby===b.id&&e.type==='feed'&&Date.parse(e.at)<=now).sort((a,c)=>Date.parse(c.at)-Date.parse(a.at))[0];if(!last)continue;
 let due=Date.parse(last.at)+b.interval*60000; if(due<=now)continue;
 let early=Number(b.early); if(early>0&&early<=60&&due-early*60000>now)jobs.push({key:b.id+':early',at:due-early*60000,kind:'early'});
 jobs.push({key:b.id+':due',at:due,kind:'due'});
 }return jobs.sort((a,b)=>a.at-b.at).slice(0,60);
}
root.Reminder4={plan};if(typeof module!=='undefined')module.exports=root.Reminder4;
})(typeof window!=='undefined'?window:globalThis);

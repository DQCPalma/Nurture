// Nurture public demo seed — 100% synthetic data. Never put real records here.
(function(){
  var KEY='francisco-care-v1';
  try{ if(localStorage.getItem(KEY)) return; }catch(e){ return; }
  function pad(n){return String(n).padStart(2,'0')}
  function ldt(d){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes())}
  var now=Date.now(), H=3600000, D=86400000, n=0;
  function id(p){return p+'_demo_'+(++n)}
  var baby='demo_baby';
  var birth=new Date(now-45*D); birth.setHours(9,0,0,0);
  var entries=[], measures=[], appts=[];
  for(var day=6; day>=0; day--){
    for(var h=0; h<24; h+=3){
      var t=new Date(now-day*D); t.setHours(h+1,(h*7)%60,0,0);
      if(+t>now) continue;
      var ml=90+((h+day*5)%4)*10;
      entries.push({id:id('e'),baby:baby,type:'feed',at:ldt(t),method:h%6?'formula':'expressed',ml:ml,pee:'yes',poo:h%9===0?'yes':'no',note:''});
      if(h%6===3) entries.push({id:id('e'),baby:baby,type:'sleep',at:ldt(new Date(+t+30*60000)),minutes:90+(h%4)*15,note:''});
    }
  }
  [[45,3400],[30,3900],[14,4500],[2,5000]].forEach(function(m){
    measures.push({id:id('m'),baby:baby,at:ldt(new Date(now-m[0]*D)),weight:m[1],note:'Valor fictício de demonstração'});
  });
  appts.push({id:id('a'),baby:baby,at:ldt(new Date(now+5*D)),title:'Consulta de rotina (exemplo)',note:'Evento fictício'});
  localStorage.setItem(KEY,JSON.stringify({version:1,active:baby,theme:'light',
    babies:[{id:baby,name:'Bebé Demo',birth:ldt(birth),sex:'X',gestation:'',feeding:'mixed',milk:'',interval:180,limit:null,clinical:'',alarm:false,early:10}],
    entries:entries,measures:measures,appointments:appts,observations:[],sleepTimers:{}}));
})();

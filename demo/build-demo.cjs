// Builds a static browser demo of Nurture with synthetic data into demo/dist.
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),out=path.join(__dirname,'dist');
fs.rmSync(out,{recursive:true,force:true});fs.cpSync(path.join(root,'www'),out,{recursive:true});
fs.copyFileSync(path.join(__dirname,'seed-demo.js'),path.join(out,'seed-demo.js'));
const p=path.join(out,'index.html');let h=fs.readFileSync(p,'utf8');
const banner='<div style="position:fixed;bottom:0;left:0;right:0;z-index:9999;background:#b4552d;color:#fff;font:600 12px/1.4 system-ui;text-align:center;padding:4px 8px">DEMO · dados 100% fictícios · não é um dispositivo médico · os dados ficam só neste navegador</div>';
h=h.replace('<script>','<script src="seed-demo.js"></script><script>').replace('</body>',banner+'</body>')
 .replace("navigator.serviceWorker?.register('./sw.js').catch(()=>{})","/* service worker disabled in demo */");
fs.writeFileSync(p,h);
// Demo uses its own storage key so it never mixes with the real app on the same site.
for(const f of fs.readdirSync(out).filter(f=>/\.(js|html)$/.test(f))){const fp=path.join(out,f);const t=fs.readFileSync(fp,'utf8');if(t.includes('francisco-care-v1'))fs.writeFileSync(fp,t.split('francisco-care-v1').join('nurture-demo-v1'))}
// Clean app (no demo data, service worker on) for installing on phones: /app/
const app=path.join(out,'app');fs.cpSync(path.join(root,'www'),app,{recursive:true});
fs.cpSync(path.join(__dirname,'privacy'),path.join(out,'privacy'),{recursive:true});
// V4.4 Foundation interactive demo (100% synthetic, no network): /v44/
const v44Out=path.join(out,'v44');
fs.mkdirSync(v44Out,{recursive:true});
fs.copyFileSync(path.join(__dirname,'v44-foundation.html'),path.join(v44Out,'index.html'));
fs.copyFileSync(path.join(root,'www','vault42.js'),path.join(v44Out,'vault42.js'));
fs.cpSync(path.join(root,'src','v44'),path.join(v44Out,'v44'),{recursive:true});
// V4.7 Universal React demo (also mirrored at /v46/ for link compatibility): /v47/
const v46Dist=path.join(root,'app-v45','dist');
if(fs.existsSync(v46Dist)){
  for(const sub of ['v46','v47']){
    const dest=path.join(out,sub);
    fs.cpSync(v46Dist,dest,{recursive:true});
    const vendorSrc=path.join(root,'www','vendor');
    if(fs.existsSync(vendorSrc)) fs.cpSync(vendorSrc,path.join(dest,'vendor'),{recursive:true});
  }
}
console.log('Demo built in demo/dist (+ /app + /v44'+(fs.existsSync(v46Dist)?' + /v46 + /v47':'')+')');

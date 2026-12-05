// Builds a static browser demo of Nurture with synthetic data into demo/dist.
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),out=path.join(__dirname,'dist');
fs.rmSync(out,{recursive:true,force:true});fs.cpSync(path.join(root,'www'),out,{recursive:true});
fs.copyFileSync(path.join(__dirname,'seed-demo.js'),path.join(out,'seed-demo.js'));
const p=path.join(out,'index.html');let h=fs.readFileSync(p,'utf8');
const banner='<div style="position:fixed;bottom:0;left:0;right:0;z-index:9999;background:#b4552d;color:#fff;font:600 12px/1.4 system-ui;text-align:center;padding:4px 8px">DEMO · dados 100% fictícios · não é um dispositivo médico · os dados ficam só neste navegador</div>';
h=h.replace('<script>','<script src="seed-demo.js"></script><script>').replace('</body>',banner+'</body>')
 .replace("navigator.serviceWorker?.register('./sw.js').catch(()=>{})","/* service worker disabled in demo */");
fs.writeFileSync(p,h);console.log('Demo built in demo/dist');

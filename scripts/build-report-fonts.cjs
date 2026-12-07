// Gera www/vendor/fonts/inter-pdf.js (fontes Inter em base64 para o jsPDF). Carregado por <script> para funcionar
// também em file:// (Electron), onde fetch() de ficheiros locais é bloqueado.
const fs=require('fs'),path=require('path');const dir=path.join(__dirname,'..','www','vendor','fonts');
const f={regular:'Inter_400Regular.ttf',semibold:'Inter_600SemiBold.ttf',bold:'Inter_700Bold.ttf'};
const out='/* Inter (SIL OFL 1.1, rsms/inter) — ver OFL.txt */\nwindow.NURTURE_FONTS='+JSON.stringify(Object.fromEntries(Object.entries(f).map(([k,v])=>[k,fs.readFileSync(path.join(dir,v)).toString('base64')])))+';\n';
fs.writeFileSync(path.join(dir,'inter-pdf.js'),out);for(const v of Object.values(f))fs.rmSync(path.join(dir,v));console.log('inter-pdf.js',(out.length/1024|0)+' KB');

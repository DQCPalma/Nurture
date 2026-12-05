/* Portable encrypted backups. No network, no stored password. */
(function(root){
const c=globalThis.crypto,enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true}),N=600000,MAX=20*1024*1024;
const aad=enc.encode('francisco-backup-v1|PBKDF2-SHA256|600000|AES-256-GCM');
function b64(a){let s='';for(let i=0;i<a.length;i+=32768)s+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(s)}
function un64(s){if(typeof s!=='string'||s.length>MAX*1.5)throw Error('Formato inválido');return Uint8Array.from(atob(s),x=>x.charCodeAt(0))}
async function key(p,s){if(!c?.subtle||typeof p!=='string'||p.length<12||p.length>256)throw Error('Necessária palavra-passe de 12–256 caracteres e contexto seguro.');const k=await c.subtle.importKey('raw',enc.encode(p),'PBKDF2',false,['deriveKey']);return c.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:s,iterations:N},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function seal(state,p){const data=enc.encode(JSON.stringify(state));if(data.length>MAX)throw Error('Backup demasiado grande');const salt=c.getRandomValues(new Uint8Array(16)),iv=c.getRandomValues(new Uint8Array(12));const payload=await c.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},await key(p,salt),data);return {format:'francisco-encrypted',version:1,kdf:'PBKDF2-SHA256',iterations:N,cipher:'AES-256-GCM',salt:b64(salt),iv:b64(iv),payload:b64(new Uint8Array(payload))}}
async function open(v,p){if(!v||v.format!=='francisco-encrypted'||v.version!==1||v.kdf!=='PBKDF2-SHA256'||v.iterations!==N||v.cipher!=='AES-256-GCM')throw Error('Backup incompatível');let salt=un64(v.salt),iv=un64(v.iv),data=un64(v.payload);if(salt.length!==16||iv.length!==12||data.length<16||data.length>MAX+16)throw Error('Formato inválido');const plain=await c.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad},await key(p,salt),data);return JSON.parse(dec.decode(plain))}
root.FCVault={seal,open,available:()=>!!c?.subtle};if(typeof module!=='undefined')module.exports=root.FCVault;
})(globalThis);

// Synthetic tests for update selection + version consistency.
const assert=require('node:assert'),fs=require('node:fs');const {cmp,meta,pickLatest}=require('./www/updates.js');
assert.ok(cmp('4.3.10','4.3.9')>0&&cmp('4.3.3','4.3.3')===0&&cmp('4.2.9','4.3.0')<0);
assert.deepEqual(meta('x <!-- nurture-update {"minNative":"4.3.3","web":"w.zip"} --> y'),{minNative:'4.3.3',web:'w.zip'});
assert.deepEqual(meta('sem marcador'),{});
const L=pickLatest([{tag_name:'v4.3.2',body:'',assets:[]},{tag_name:'v4.3.10',body:'',assets:[{name:'a.apk',browser_download_url:'https://github.com/DQCPalma/Nurture/releases/download/v4.3.10/a.apk'}]},{tag_name:'v9.9.9',draft:true},{tag_name:'v4.3.2-preview'}]);
assert.equal(L.version,'4.3.10');assert.ok(L.assets['a.apk']);
const v=/NURTURE_VERSION='([\d.]+)'/.exec(fs.readFileSync('www/version.js','utf8'))[1];
assert.equal(v,require('./native/windows/package.json').version);assert.equal(v,require('./native/mobile/package.json').version);
console.log('PASS updates: semver, release marker, latest selection, version consistency');

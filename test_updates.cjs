// Synthetic tests for update selection + version consistency.
const assert=require('node:assert'),fs=require('node:fs');const {cmp,meta,pickLatest}=require('./www/updates.js');
assert.ok(cmp('4.3.10','4.3.9')>0&&cmp('4.3.3','4.3.3')===0&&cmp('4.2.9','4.3.0')<0);
assert.deepEqual(meta('x <!-- nurture-update {"minNative":"4.3.3","web":"w.zip"} --> y'),{minNative:'4.3.3',web:'w.zip'});
assert.deepEqual(meta('sem marcador'),{});
const L=pickLatest([{tag_name:'v4.3.2',body:'',assets:[]},{tag_name:'v4.3.10',body:'',assets:[{name:'a.apk',browser_download_url:'https://github.com/DQCPalma/Nurture/releases/download/v4.3.10/a.apk'}]},{tag_name:'v9.9.9',draft:true},{tag_name:'v4.3.2-preview'},{tag_name:'v5.5.1-rc.1',body:'',assets:[]}]);
assert.equal(L.version,'4.3.10');assert.ok(L.assets['a.apk']);
// Legacy channel (www/version.js) stays on 4.3.x; unified channel (src/v44/version.js + native packages + manifest) stays synchronized.
const legacyV=/NURTURE_VERSION='([\d.]+)'/.exec(fs.readFileSync('www/version.js','utf8'))[1];
assert.match(legacyV,/^4\.3\.\d+$/);
const unifiedV=require('./src/v44/version.js').APP_VERSION;
assert.equal(unifiedV,require('./native/windows/package.json').version);
assert.equal(unifiedV,require('./native/mobile/package.json').version);
assert.equal(unifiedV,JSON.parse(fs.readFileSync('release-manifest.json','utf8')).version);
console.log('PASS updates: semver, release marker, latest selection, legacy/unified channel isolation');

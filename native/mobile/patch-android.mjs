import fs from 'node:fs';const p=new URL('./android/app/src/main/AndroidManifest.xml',import.meta.url);let s=fs.readFileSync(p,'utf8');for(const perm of ['android.permission.POST_NOTIFICATIONS',...(process.env.NURTURE_STORE?[]:['android.permission.SCHEDULE_EXACT_ALARM'])])if(!s.includes(perm))s=s.replace('</manifest>',`    <uses-permission android:name="${perm}" />\n</manifest>`);if(process.env.NURTURE_STORE){if(!s.includes('xmlns:tools'))s=s.replace('<manifest ','<manifest xmlns:tools="http://schemas.android.com/tools" ');if(!s.includes('SCHEDULE_EXACT_ALARM" tools:node'))s=s.replace('</manifest>',['SCHEDULE_EXACT_ALARM','USE_EXACT_ALARM'].map(x=>`    <uses-permission android:name="android.permission.${x}" tools:node="remove" />`).join(String.fromCharCode(10))+String.fromCharCode(10)+'</manifest>')}fs.writeFileSync(p,s);

// Keep Android version in sync with package.json (e.g. 4.3.2 -> 40302, 7.0.0-rc.1 -> 70000, 7.0.0-rc.2 -> 70001).
const pkg=JSON.parse(fs.readFileSync(new URL('./package.json',import.meta.url),'utf8'));
const [ma,mi,pa]=pkg.version.split('-')[0].split('.').map((n)=>parseInt(n,10));
const rcMatch=/-rc\.(\d+)$/.exec(pkg.version);
const rcOffset=rcMatch?Math.max(0,parseInt(rcMatch[1],10)-1):0;
const versionCode=ma*10000+mi*100+pa+rcOffset;
if(!Number.isInteger(versionCode)||versionCode<=40312)throw new Error(`Invalid Android versionCode ${versionCode} for ${pkg.version}`);
const g=new URL('./android/app/build.gradle',import.meta.url);let gs=fs.readFileSync(g,'utf8');
gs=gs.replace(/versionCode \d+/,`versionCode ${versionCode}`).replace(/versionName "[^"]*"/,`versionName "${pkg.version}"`);
if(!/debug\s*\{[\s\S]*?applicationIdSuffix\s+"\.rc"/.test(gs)){
  gs=gs.replace(/buildTypes\s*\{\s*\n\s*release\s*\{/,`buildTypes {\n        debug {\n            applicationIdSuffix ".rc"\n        }\n        release {`);
}
if(!gs.includes('processDebugGoogleServices')){
  gs=gs.replace(/apply plugin: 'com\.google\.gms\.google-services'/,`apply plugin: 'com.google.gms.google-services'\n        tasks.matching { it.name == 'processDebugGoogleServices' }.configureEach { enabled = false }`);
}
fs.writeFileSync(g,gs);

// Immersive full screen: hide status + navigation bars; swipe from the edge shows them temporarily.
const appId=JSON.parse(fs.readFileSync(new URL('./capacitor.config.json',import.meta.url),'utf8')).appId;
const act=new URL('./android/app/src/main/java/'+appId.split('.').join('/')+'/MainActivity.java',import.meta.url);
fs.writeFileSync(act,`package ${appId};

import android.os.Bundle;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        hideSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private void hideSystemBars() {
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        c.hide(WindowInsetsCompat.Type.systemBars());
    }
}
`);

// Release signing from a keystore kept OUTSIDE the repo (~/.nurture-signing/keystore.properties).
import os from 'node:os';import path from 'node:path';
const props=path.join(os.homedir(),'.nurture-signing','keystore.properties');
if(fs.existsSync(props)){let gs2=fs.readFileSync(g,'utf8');if(!gs2.includes('nurtureRelease')){gs2=gs2.replace(/android\s*\{/,`android {\n    signingConfigs {\n        nurtureRelease {\n            def p = new Properties(); file('${props.split(path.sep).join('/')}').withInputStream { p.load(it) }\n            storeFile file(p.storeFile); storePassword p.storePassword; keyAlias p.keyAlias; keyPassword p.keyPassword\n        }\n    }`).replace(/buildTypes\s*\{\s*release\s*\{/,m=>m+'\n            signingConfig signingConfigs.nurtureRelease');fs.writeFileSync(g,gs2)}}
await import('./icon-android.mjs');
// Family Push (app privada): google-services.json fica fora do repositório, junto à chave de assinatura.
if(!process.env.NURTURE_STORE){const gs=(await import('node:path')).join((await import('node:os')).homedir(),'.nurture-signing','google-services.json');const dst=new URL('./android/app/google-services.json',import.meta.url);if(fs.existsSync(gs)){fs.copyFileSync(gs,dst);console.log('Family Push: google-services.json aplicado')}else console.log('Family Push: sem google-services.json (push Android desligado)')}

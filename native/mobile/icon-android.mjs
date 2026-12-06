// Ícone adaptativo do Android (API 26+) gerado a partir do mesmo desenho do bebé usado na app (www/index.html).
// Vetorial: sem PNGs nem dependências. Chamado por patch-android.mjs depois de `cap add android`.
import fs from 'node:fs';
const res=new URL('./android/app/src/main/res/',import.meta.url);
const w=(rel,txt)=>{const u=new URL(rel,res);fs.mkdirSync(new URL('.',u),{recursive:true});fs.writeFileSync(u,txt)};
const stroke='android:strokeColor="#FFFFFF" android:strokeWidth="1.1" android:strokeLineCap="round" android:strokeLineJoin="round" android:fillColor="#00000000"';
w('drawable/nurture_icon_fg.xml',`<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
  <group android:translateX="18" android:translateY="18" android:scaleX="3" android:scaleY="3">
    <path ${stroke} android:pathData="M12,4a8,8 0 1,1 0,16a8,8 0 1,1 0,-16"/>
    <path ${stroke} android:pathData="M9,10h0.01M15,10h0.01M9,15q3,3 6,0M12,4q-3,3 0,4"/>
  </group>
</vector>
`);
w('values/nurture_icon.xml',`<?xml version="1.0" encoding="utf-8"?>
<resources><color name="nurture_icon_bg">#426D56</color></resources>
`);
const adaptive=`<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/nurture_icon_bg"/>
    <foreground android:drawable="@drawable/nurture_icon_fg"/>
    <monochrome android:drawable="@drawable/nurture_icon_fg"/>
</adaptive-icon>
`;
w('mipmap-anydpi-v26/ic_launcher.xml',adaptive);w('mipmap-anydpi-v26/ic_launcher_round.xml',adaptive);
console.log('Android icon: adaptive vector written');
// Ícone e cor por omissão das notificações Firebase (Family Push).
{const m=new URL('./android/app/src/main/AndroidManifest.xml',import.meta.url);let s=fs.readFileSync(m,'utf8');
 if(!s.includes('default_notification_icon'))s=s.replace('<application','<application').replace(/(<application[^>]*>)/,`$1
        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/nurture_icon_fg" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_color" android:resource="@color/nurture_icon_bg" />`);
 fs.writeFileSync(m,s)}

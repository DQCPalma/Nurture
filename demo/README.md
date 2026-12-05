# Nurture — demo e builds 4.3.1 (2026-12-05)

## Demo web (dados fictícios)
- `node demo/build-demo.cjs` gera `demo/dist/` a partir de `www/`, injeta `seed-demo.js` (bebé e registos 100% fictícios, só se o navegador ainda não tiver dados), uma faixa "DEMO" e desativa o service worker.
- Publicada como artifact privado no claude.ai. Limitação: exportar backup/descarregar ficheiros não funciona dentro do visualizador de artifacts; sem servidor, contas de família não funcionam.

## Windows (Electron)
- `cd native/windows && npm install && npm run build:win` → `dist/Nurture Setup 4.3.1.exe` (NSIS, x64).
- Não assinado: o Windows SmartScreen vai avisar. Gerado mas não instalado/testado fisicamente.

## Android (Capacitor 8)
- Requisitos instalados: Temurin JDK 21 (winget) e Android SDK command-line tools em `%LOCALAPPDATA%\Android\Sdk` (platform 36, build-tools 35/36).
- `cd native/mobile && npm install && npm run android:init`, depois em `android/`: `gradlew assembleDebug` (com `JAVA_HOME` e `ANDROID_HOME` definidos) → `app-debug.apk`.
- APK **debug**, assinado com chave de debug; não serve para a Play Store. Não testado em dispositivo físico; notificações/alarmes por validar.
- iOS exige Mac + Xcode: não gerado.

Os binários não são commitados (`releases/` está no .gitignore).

# Atualizações dentro da app e iOS

## Atualizações (desde a 4.3.3)
Definições → **Atualizações** → *Procurar atualizações* → *Atualizar agora*. As apps nativas também verificam sozinhas uma vez por dia.

| Plataforma | Como atualiza | Verificado (2026-12-05) |
|---|---|---|
| Windows | electron-updater descarrega `Nurture-Setup-X.exe` da última Release e reinstala em silêncio | 4.3.3 → 4.3.4 neste PC; os dados mantiveram-se |
| Android | Atualização da parte web sem reinstalar (`nurture-web-X.zip`, SHA-256 verificado, só de releases deste repositório). Se `min-native.txt` exigir código nativo novo, oferece o APK, que instala por cima | 4.3.3 → 4.3.4 no emulador Android 15; os dados mantiveram-se |
| Web | O site atualiza-se sozinho; o botão só recarrega | — |

Publicar uma versão: atualizar `www/version.js`, `native/windows/package.json` e `native/mobile/package.json`; alterar `native/mobile/min-native.txt` se mudou código Android ou plugins; fazer commit; `bash scripts/release.sh "notas"`.

O APK é assinado com uma chave guardada fora do repositório, em `%USERPROFILE%\.nurture-signing`. **Faz cópia dessa pasta**: sem ela, os APKs futuros não instalam por cima dos atuais. Quem tinha um APK de testes (4.3.1 ou 4.3.2) tem de desinstalar uma vez antes de instalar a 4.3.3 ou posterior (exporta um backup antes).

O instalador Windows não está assinado, por isso o SmartScreen avisa na primeira instalação. As atualizações seguintes não mostram esse aviso.

## iOS
- O projeto iOS (Capacitor) compila num Mac do GitHub Actions (workflow `ios.yml`, sem assinatura, para o simulador).
- Para instalar num iPhone real é preciso uma conta no **Apple Developer Program** (99 USD/ano) e distribuição via **TestFlight**. Ainda não foi feito.
- Alternativa imediata e gratuita: abrir https://dqcpalma.github.io/Nurture/ no Safari → Partilhar → *Adicionar ao ecrã principal*. Tem a mesma interface, incluindo a importação de documentos e o OCR, mas as notificações são limitadas e os dados ficam só nesse iPhone.

### App web no iPhone (já disponível)
https://dqcpalma.github.io/Nurture/app/ → Safari → Partilhar → *Adicionar ao ecrã principal*. É a app real, sem dados de demonstração e com armazenamento separado da demo (que usa a chave `nurture-demo-v1`). Atualiza-se sozinha a cada versão, porque a cache do service worker depende de `version.js`. Os dados ficam só nesse iPhone, por isso convém fazer backups.

### TestFlight (pronto, à espera da conta Apple)
O workflow `ios.yml` compila, assina e envia para o TestFlight quando existem estes secrets no repositório: `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID` e `ASC_KEY_P8` (conteúdo do ficheiro .p8). Sem eles, faz só a verificação de compilação. Passos que só o titular da conta pode fazer:
1. Inscrever-se no Apple Developer Program (99 USD/ano, verificação de identidade).
2. Em App Store Connect → Apps → **+**, criar a app com o bundle ID `pt.francisco.babycare` (o nome tem de ser único na App Store, por exemplo "Nurture Baby Care").
3. Em Users and Access → Integrations → App Store Connect API, criar uma chave com o papel *App Manager* e descarregar o .p8.
4. Em TestFlight → Internal Testing, adicionar a conta Apple de quem vai testar. Essa pessoa instala a app TestFlight e aceita o convite.

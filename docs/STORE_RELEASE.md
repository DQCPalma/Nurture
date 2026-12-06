# Publicar o Nurture na Google Play

Estado em 6/12/2026: a **edição da loja** compila e foi testada no emulador (Android 15).
**Ainda não foi submetida.** Para isso falta a conta de programador e os passos que só o titular pode fazer (abaixo).

## O que é a edição da loja
É uma build separada da app privada da família:

| | App privada (`pt.francisco.babycare`) | Edição da loja (`io.github.dqcpalma.nurture`) |
|---|---|---|
| Distribuição | APK nas Releases do GitHub | Google Play (AAB) |
| Família / servidor privado | Sim (Tailscale) | **Não** — dados só no dispositivo |
| Atualizações | Dentro da app (OTA / APK) | Pela Google Play |
| Push (Firebase) | Plugin incluído | Removido |
| Alarmes exatos | `SCHEDULE_EXACT_ALARM` | Removido. Os lembretes são inexatos, com `allowWhileIdle` |
| Telemetria | Nenhuma (capgo: `statsUrl:""`) | Nenhuma (plugin capgo removido) |

As duas usam o mesmo código web (`www/`). A flag `window.NURTURE_STORE` é injetada no build e ativa `www/store.js`, que:
- esconde a família, o servidor privado, as ferramentas de instalação e as atualizações;
- muda os títulos internos.

Os formatos de dados e de backup são os mesmos. Um backup JSON importa em qualquer das duas.

Permissões finais (verificadas com `aapt dump badging`): `INTERNET`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`.

## Construir
```bash
bash scripts/build-store-android.sh          # → releases/store-<versão>/
#   Nurture-store-<v>.aab        ← enviar para a Play Console
#   Nurture-store-<v>-test.apk   ← instalar direto para testar
#   SHA256SUMS.txt
```
- Usa a chave de assinatura em `%USERPROFILE%\.nurture-signing\`. Na Play ela passa a ser a **chave de carregamento** e a Google assina a app com a Play App Signing. Mantém a cópia de segurança da chave (ver `UPDATES_AND_IOS.md`).
- Para mudar o ID ou o nome: `STORE_APP_ID=… STORE_APP_NAME=… bash scripts/build-store-android.sh`. **O ID não pode mudar depois da primeira publicação.**
- `versionCode` = 40307 para 4.3.7. Vem de `native/mobile/package.json` e tem de subir a cada envio.

## Passos do titular (não automatizáveis)
1. **Conta Google Play Console** (pagamento único de 25 USD, verificação de identidade): https://play.google.com/console/signup
2. **Teste fechado obrigatório**: em contas pessoais criadas depois de novembro de 2023, a Google exige **12 testadores** inscritos durante **14 dias seguidos** antes de pedir o acesso à produção.
3. **Decidir o nome** (ver `store/listing-pt.md`). Já existe "Nurture - Baby Tracker".
4. **Revisão clínica independente** dos textos de saúde. Recomendado antes da produção (regra do projeto).

## Passo a passo na Play Console
1. **Criar app**: nome, idioma pt-PT, App, Gratuita.
2. **Conteúdo da app** (*Política → Conteúdo da app*):
   - **Política de privacidade:** `https://dqcpalma.github.io/Nurture/privacy/`
   - **Anúncios:** Não
   - **Acesso à app:** todas as funcionalidades sem restrições (sem login)
   - **Classificação de conteúdo:** questionário IARC, categoria "Referência, notícias ou educativa" ou "Utilitário". Sem violência, sem conteúdo gerado pelo utilizador partilhado, sem compras.
   - **Público-alvo:** 18+. A app é para pais e cuidadores, não para crianças.
   - **Segurança dos dados (Data safety):**
     - Recolhe dados? **Não**
     - Partilha dados? **Não**
     - Justificação: os dados ficam só no dispositivo e não há transmissão para fora.
     - Encriptação em trânsito: não aplicável. Pedido de eliminação: não aplicável, porque não há conta.
   - **Apps de saúde (Health apps declaration):** declarar as funcionalidades de registo do bebé e lembretes. Não é dispositivo médico, não há diagnóstico, não usa Health Connect.
   - **Apps governamentais / financeiras / notícias:** Não.
3. **Ficha da loja:** textos e imagens de `store/`.
4. **Testes → Teste fechado:** criar a faixa, carregar o `.aab`, adicionar a lista de e-mails dos 12+ testadores e partilhar o link de inscrição.
5. Ao fim de 14 dias: **Pedir acesso à produção**, responder ao questionário e promover a versão.

## Limitações conhecidas
- **Lembretes:** sem `SCHEDULE_EXACT_ALARM` (a Google só o aceita para apps de despertador/calendário), o Android pode atrasar os lembretes alguns minutos em poupança de energia. A app avisa e pede um alarme independente.
- **Ícone:** o ícone adaptativo vetorial aplica-se a Android 8+. Em Android 7 (API 24–25) mantém-se o ícone por omissão do Capacitor.
- **iOS / App Store:** não há (o titular não tem a conta Apple Developer). No iPhone usa-se a app web pelo Safari.
- **Sem sincronização entre telemóveis** na edição da loja. A família sincronizada continua na app privada.
- **Sem validação clínica formal.**

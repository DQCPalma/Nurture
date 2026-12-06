# Family Push — avisos entre cuidadores

Quando um cuidador regista ou altera uma **toma**, os outros recebem um aviso genérico:
"Nurture · família — Há alterações no histórico partilhado".
O aviso **não leva dados do bebé**: nem nome, nem quantidades, nem horas. Ao abrir, a app sincroniza com o servidor privado.

| Dispositivo | Canal | Requisitos |
|---|---|---|
| Android (app privada `pt.francisco.babycare`) | Firebase Cloud Messaging | APK ≥ 4.3.8 com `google-services.json`; Família → **Ativar notificações familiares** |
| iPhone (app web no ecrã principal) | Web Push (Apple) | iOS 16.4+, Nurture adicionado ao ecrã principal e aberto pelo ícone; Família → **Notificações da família → Ativar neste dispositivo** |
| Android/desktop no navegador | Web Push (Google/Mozilla/Microsoft) | Igual ao iPhone |
| Windows (app) | Sincronização em segundo plano | A app aberta ou minimizada na área de notificação sincroniza a cada minuto e mostra uma notificação do Windows quando chegam registos novos da família |

Não há notificação para o autor da alteração. Mudanças só de fraldas ou sono também não geram aviso, para evitar ruído.

## Arquitetura
- `server.py`:
  - ao sincronizar uma alteração de tomas, põe em fila um aviso para cada dispositivo dos **outros** membros com sessão válida;
  - fila nativa: tabelas `devices` e `push_queue`;
  - fila web: tabelas `web_devices` e `web_push_queue`. São novas e aditivas: para reverter, basta apagá-las.
- `push_worker.py` (tarefa agendada `NurturePushWorker`):
  - envia os avisos da fila;
  - os avisos expiram ao fim de 10 minutos;
  - subscrições web inválidas (404/410) são apagadas;
  - nunca regista tokens nem respostas.
- Endpoints web:
  - `GET /api/webpush/key`;
  - `POST /api/webpush/register` e `/remove`. Exigem sessão web, e o endereço aceite é só o de serviços push conhecidos (Apple, Google FCM, Mozilla, Microsoft), sem SSRF.
- `www/sw.js` mostra a notificação. `www/webpush.js` tem o cartão e a subscrição.

## Segredos (nunca no repositório)
| Ficheiro | Local | Função |
|---|---|---|
| `webpush-vapid.json` | `%LOCALAPPDATA%\FranciscoPrivate\` | Chave VAPID do servidor, criada pelo worker na 1.ª execução |
| `firebase-service-account.json` | `%LOCALAPPDATA%\FranciscoPrivate\` | Credencial de envio FCM (projeto Firebase `nurture-family-…`) |
| `google-services.json` | `%USERPROFILE%\.nurture-signing\` | Configuração Firebase incluída no APK pelo `patch-android.mjs` |
| `push-worker.cmd` / `push-worker.log` | `%LOCALAPPDATA%\FranciscoPrivate\` | Arranque e registo do worker |

Faz cópia destes ficheiros com a cópia da chave de assinatura. Se perderes a chave VAPID, os iPhones têm de voltar a ativar as notificações. Se perderes a credencial FCM, cria outra na consola Firebase.

## Sessões
- **Windows**: a sessão fica guardada, cifrada com o Windows DPAPI, para sobreviver a reinícios e atualizações. Em computadores partilhados, usa Família → "Não manter sessão".
- **Android**: o token de sessão fica no armazenamento privado da app (o mesmo dos registos). Termina sessão para o apagar.

## Limitações
- Push é um **convite para abrir a app**, não um alarme. Pode atrasar ou falhar (modo de concentração, poupança de bateria, sem rede, servidor desligado). **Mantém sempre um alarme independente.**
- O servidor e o worker correm no PC da família. Com o PC desligado, não há sincronização nem avisos.
- iPhone sem App Store: só Web Push na app web; a Apple não permite push no Safari sem a app no ecrã principal.
- Testado: entrega Web Push real a um Chrome de teste (serviço FCM da Google), cifra RFC 8291 sem dados de saúde (`test_webpush.py`), fila nativa com envio simulado (`test_v41.py`). A entrega FCM no Android e no iPhone físico só fica validada depois de ativada nos dispositivos.

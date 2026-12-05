# Francisco 4.0 — Native Suite (código para compilação, não binários)

## Windows (Electron)
- Windows 10/11 suportado pela versão Electron escolhida; instalar Node 22+ e npm. Em `native/windows`: `npm install`, `npm start` para testar; `npm run build:win` gera um instalador NSIS em `dist/` no ambiente de build apropriado. Rever dependências, lockfile, ícone, assinatura de código e política de distribuição antes de publicar. Não foram instaladas as dependências nem gerado/testado o binário nesta entrega.
- O executável local carrega apenas ficheiros empacotados. Context isolation, sandbox e nodeIntegration=false; preload expõe apenas três operações de notificações. A janela minimiza para a área de notificações ao fechar. A opção Sair termina o processo e os alertas. O processo não é um serviço do Windows e não acorda o PC; ao retomar, só mostra alertas até 10 min atrasados. Requer utilizador com sessão iniciada, notificações permitidas e validação do instalador/Start Menu. Não é um alarme clínico fiável.

## Android/iOS (Capacitor 8)
- Node 22+, Android Studio 2025.2.1 ou posterior e SDK/JDK compatíveis com Capacitor 8. Para iOS, Mac, Xcode compatível, equipa de assinatura Apple. Consultar requisitos atuais em https://capacitorjs.com/docs/v8/getting-started/environment-setup.
- Em `native/mobile`: `npm install`; `npm run android:init` (primeira geração de Android); `npm run android:open`. Para alterações: `npm run android:sync`. Gerar APK debug via Android Studio; depois AAB assinado para distribuição. No Mac: `npm run ios:init`, `npm run ios:open`, escolher equipa/certificados, testar dispositivo e usar TestFlight se apropriado. `npm run ios:sync` atualiza assets. Estes comandos e projetos gerados requerem validação com SDKs reais; nenhum APK/IPA foi compilado nesta sessão.
- Adapter usa plugin Local Notifications, agendamento de avisos futuros, cancelamento e substituição de avisos previamente agendados. Android inclui permissões de notificações e alarmes exatos; não garante entrega exata. iOS depende de autorização e Focus. Testar com ecrã bloqueado, app encerrada, Doze/Focus, alteração de hora, reinício e revogação de permissões. Os alertas são one-shot, não repetem automaticamente uma toma não registada.

## Fluxo de alertas (todos os modos)
1. Calendário: configura intervalo e pré-aviso segundo plano clínico, ativa alerta no perfil.
2. Native Alert Center: ativa notificações no dispositivo e realiza teste de 10 segundos. Só programa eventos futuros a partir da última toma observada. O cálculo ignora tomas futuras. Não usa valores de consumo previstos como prescrição.
3. Testa novo registo, edição, eliminação, mudança de perfil e desativação. Mantém alarme nativo independente para a alimentação indicada pela equipa clínica. Permissões, bateria e encerramento podem impedir avisos.

## Sincronização
Os wrappers Windows/mobile são locais nesta fase e NÃO partilham a sessão web/servidor. Usar versão web HTTPS privada para Family Cloud, como descrito em PRIVATE_DEPLOYMENT.md. Não manter dois históricos reais independentes esperando sincronização automática. Push remoto, autenticação nativa e armazenamento encriptado, migração de backup, revogação de dispositivos, notificações sincronizadas entre pais e publicação nas lojas continuam por desenvolver/validar. A V4 não foi publicada na internet. A instalação de dependências exige internet, e o repositório não contém dados pessoais.

## V4.1
See V41.md for the newly added native HTTPS transport and optional push configuration. Native builds not yet validated.

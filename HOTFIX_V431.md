# V4.3.1 — Correção de criação de família

- A pré-visualização HTML é local: não cria contas e não pede credenciais.
- No servidor, autorização explícita no formulário em vez de confirm() bloqueável.
- Erros inline, botão desativado enquanto o pedido decorre e diagnóstico antes do registo web.
- Se o registo foi efetuado mas falhou a ligação subsequente, usar Entrar com o mesmo email.
- Cache PWA renovada. A versão da API continua 4.3 (compatibilidade).

## Atualizar sem perder dados
1. Exportar backup antes de atualizar. Parar o servidor.
2. Substituir apenas www/cloud.js e www/sw.js na instalação existente (ou instalar num diretório novo preservando o caminho FRANCISCO_DB). Não apagar data/ nem o armazenamento do browser.
3. Reiniciar o servidor. Abrir o mesmo URL de antes e recarregar (Ctrl+F5); fechar/reabrir PWA se necessário.
4. Testar com dados fictícios. Para instalação nova local: executar Abrir_Francisco_V43_Windows.cmd e abrir http://localhost:8765. Python 3.11+ necessário.
5. Importar o backup local só após verificar o servidor e antes de criar a primeira família. Se conta já existe, entrar; não criar outra. O histórico do HTML e do localhost são armazenamentos separados.

A rede Tailscale, os dispositivos físicos e os alertas reais continuam por validar.

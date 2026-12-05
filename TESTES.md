# V2 — verificação

- API real HTTP/SQLite com base temporária: PASS (contas, sessões, isolamento, convite único, autorização, revisão concorrente, validação, origem, revogação, logout).
- Motor de fusão JavaScript: PASS (inserções independentes, conflitos, escolhas, eliminação concorrente, tema local, cronómetros).
- Histórico inicial V1: estrutura aceite pelo validador V2 (verificado localmente, sem envio).
- Chromium: render da página Família, criação de conta, tema escuro e mobile com armazenamento simulado: sem erros de JavaScript.
- Chromium HTTP localhost: BLOQUEADO por política do ambiente. Teste integrado navegador/API, persistência real do navegador, fluxo de convite no browser, instalação PWA e dispositivos físicos ainda não validados.
- Nenhuma infraestrutura remota foi configurada. Não existem alarmes nativos nem push em segundo plano.

## V3.1 + V4.0 — resultados
- `node test_v4.cjs`: PASS (6 séries estendidas; limites 0–60 meses, mudança de postura 24 meses, quantis, pesquisa por tema e horários de lembretes, exclusão de eventos futuros/atrasados).
- `node test_intelligence.cjs`, `node test_merge.cjs`, `python test_v2.py`: PASS (regressão cálculo neonatal, merge e API privada com base temporária).
- Chromium: PASS renderização desktop/mobile, tema, histórico privado 24 tomas/673 ml, seleção 0–5 anos, pesquisa biblioteca, calendário e gravação em armazenamento simulado. Navegação real bloqueada por política do ambiente; não é teste de persistência real ou de servidor integrado.
- Pendente: comparação independente de TODAS as linhas transcritas com dados oficiais, validação clínica, instalação PWA, build Electron/Capacitor, entrega real de alertas, instalação em dispositivos, sincronização nativa/online e revisão de segurança.

## V4.1 tests
See V41.md; test_v41.py passed with mock push provider.

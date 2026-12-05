# Francisco — Baby Care Intelligence V2.0 | Family Cloud
Nurture Light + Orbit Dark. Evolução da V1 sem incluir dados pessoais. Backend Python 3.11+ / SQLite, frontend PWA sem dependências de execução externas.

## Arranque local (Windows)
1. Extrair o ZIP. Instalar Python 3.11+ se necessário. Abrir `Abrir_Francisco_V2_Windows.cmd` ou executar `python server.py` na pasta do projeto.
2. Abrir **http://localhost:8765** (não usar 127.0.0.1 na barra de endereços; a origem configurada é localhost). Deixar a janela do servidor aberta. Se a porta estiver ocupada, configurar PORT e FRANCISCO_ORIGIN para a mesma porta.
3. Se usavas a V1, exportar o backup JSON mais recente da V1. Na V2, Definições → Importar backup, antes de criar a família. O backup inicial entregue na V1 também é compatível. Não carregar os dados num repositório, demonstração pública ou serviço não autorizado.
4. Família → Criar família → nome, email e palavra-passe (12+ caracteres). Confirmar o envio dos registos locais para a base de dados do servidor. Esperar pela sincronização concluída.
5. Família → Gerar convite de 24 horas. Num segundo perfil de navegador/incógnito, abrir o MESMO endereço e escolher Tenho convite. Criar uma conta independente. O convite é de utilização única. Testar com dados fictícios antes de importar dados reais.
6. Registar uma toma num dispositivo e verificar no outro. A aplicação consulta o servidor quando visível a cada 10 segundos; também permite sincronizar manualmente. Sem rede, guarda alterações localmente e tenta sincronizar após restabelecer a ligação. Alterações a diferentes IDs são fundidas; concorrência ao mesmo ID exige escolha. Seleção de perfil e tema são locais. Não abrir múltiplas janelas de edição no mesmo perfil de navegador.

## Acesso de Android/iOS e outros computadores
O arranque por defeito só aceita ligações loopback (não está na internet nem disponível no telefone). Para utilização remota, é necessário instalar esta versão num servidor privado persistente com HTTPS (por exemplo VM privada ou computador sempre ligado e reverse proxy HTTPS dentro de rede privada). Não abrir a porta 8765 para a internet. Configurar `FRANCISCO_ORIGIN=https://nome-do-servidor` e `FRANCISCO_BIND=127.0.0.1`, encaminhar HTTPS pelo reverse proxy para localhost:8765 e guardar `FRANCISCO_DB` num volume persistente de acesso restrito. O certificado deve ser confiável pelos dispositivos. Não executar múltiplas réplicas independentes: a base SQLite é de instância única. Configurar firewall, limites de pedidos, atualizações, disco encriptado, cópias encriptadas e monitorização. O cookie tem Secure quando a origem é HTTPS. A configuração de infraestrutura e auditoria de segurança não foram realizadas nesta entrega. A V2 não está publicada. Em HTTPS, PWA: Edge/Chrome → Instalar; Android Chrome → Instalar; iOS Safari → Partilhar → Adicionar ao ecrã principal. A instalação e cache offline nos sistemas físicos precisam de validação.

## Segurança e privacidade
Contas separadas, sessão HttpOnly/SameSite Strict, hash PBKDF2-SHA256 com salt, token de sessão/convite aleatório armazenado como hash, expiração, limitação de tentativas, verificação Origin, isolamento familiar, autorização de administrador e controlo de revisão. Dados clínicos não são enviados a serviços externos por defeito. A base SQLite e o localStorage não são encriptados pela aplicação; usar encriptação do dispositivo/volume. O administrador pode revogar cuidadores ou eliminar família; cópias previamente descarregadas/offline e backups não são apagados remotamente. Backups JSON contêm dados sensíveis. Ainda não há verificação de email, recuperação de palavra-passe, MFA, audit log detalhado, consentimento formal nem revisão RGPD/regulatória. Não utilizar como serviço comercial ou colocar dados reais num servidor público antes de revisão profissional. A autenticação local não é certificação de segurança.

## Backup e migração
Exportação JSON/CSV da app (backup JSON de todos os bebés da família visíveis ao cuidador). `python backup.py /caminho/novo.sqlite3` cria backup consistente de todo o servidor (inclui contas e dados sensíveis). Guardar encriptado; para restaurar, parar servidor, preservar uma cópia do estado atual, restaurar a base no caminho configurado e reiniciar; testar primeiro numa instância isolada. Importação/reset direto são bloqueados quando associado a uma família, para evitar apagar registos remotos. Logout remove a cópia local após confirmação; alterações pendentes devem ser exportadas/sincronizadas antes de sair. O servidor guarda snapshot com revisão, não histórico de cada versão; backups são essenciais. Limite de 5 MB por pedido e por desenho adequado a pequenas famílias; migrar para base relacional incremental para escala comercial.

## Alarmes
Mantém lembretes, calendário ICS e recálculo da próxima toma após sincronização. Alarmes em segundo plano, push e entrega com ecrã bloqueado NÃO estão implementados/garantidos. Usar alarme nativo independente para a alimentação indicada pelo profissional. Regras locais de orientação não substituem o pediatra; sem LLM nova nesta fase.

## Testes
`python test_v2.py` valida API em base temporária com dados fictícios. `node test_merge.cjs` testa fusão em separado. `python test_v2.py --browser` inclui testes Playwright opcionais (requer Playwright e Chromium; caminho Linux no script). Neste ambiente Chromium bloqueou a ligação localhost por política; o fluxo navegador-servidor, instalação PWA e dispositivos físicos ficam por validar. Não usar como único registo/alarme até completar testes em dispositivos reais.

# Atualização V3.1 + V4.0
Mantém o formato de backup version:1 e as funcionalidades V1–V3. `www/extended.js` acrescenta referências LMS mensais dos 3 aos 60 meses, além das semanais 0–13; a transição de comprimento para altura aos 24 meses usa os dois parâmetros publicados. Cálculo aproximado (mês médio, interpolação LMS; head S arredondado no CSV RCPCH); não é implementação clínica certificada da OMS. Sem extrapolação, sem curvas para prematuros. Referência em FONTES.md.

Knowledge Studio: pesquisa local por palavras-chave, orientações breves em português e ligação à fonte. Não é IA generativa, não diagnostica, não faz triagem. Não envia histórico clínico a LLM; a integração opcional de modelo externo ainda não foi ligada. Recomendações devem ser revistas por pediatria antes de lançamento comercial.

Native Suite: ver NATIVE_BUILD.md. Wrappers Electron/Capacitor, adaptador de notificações e configuração de build entregues como fonte, não instaladores compilados. Web/PWA continua funcional com servidor privado. Sem integração cloud nos wrappers nativos, sem publicação ou testes físicos. Mantém alarme independente.

## V4.1 update
Read V41.md first. It supersedes earlier statements that native apps are local-only.

## V4.2
Start with [V42.md](V42.md) and [TESTES_V42.md](TESTES_V42.md). Earlier release documents are retained for context.

## V4.3
Read [V43.md](V43.md) first for the private deployment pilot and [TESTES_V43.md](TESTES_V43.md) for what was actually tested. No external deployment or native installers delivered.

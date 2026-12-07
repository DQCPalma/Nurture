# Relatórios PDF e exportação CSV

Abre-se em **Definições → Exportar CSV** ou **Relatório**, ou em **Saúde → Gerar relatório**. Tudo é gerado no dispositivo, sem internet e sem IA.

## Relatório PDF (A4, vetorial)
1. **Capa:** nome, idade, período, data de geração.
2. **Perfil:** nascimento, sexo, idade gestacional, alimentação, intervalo, último peso, leite habitual, limite indicado.
3. **Resumo do período** (8 indicadores): tomas/dia, leite/dia, intervalo médio e máximo, sono/dia, xixi/dia, cocó/dia, amamentações/dia, peso com variação g/dia.
   - As médias contam só os dias com registos.
   - Intervalos acima de 12 h são ignorados.
4. **Gráficos:**
   - alimentação por dia (ml e número de tomas);
   - fraldas (xixi e cocó);
   - sono;
   - padrão das tomas ao longo das 24 h.
5. **Crescimento:** gráfico do peso com as curvas OMS 2006 (z −2…+2) e tabela com percentis. As curvas e os percentis só aparecem com sexo e idade gestacional de termo no perfil, e usam as mesmas tabelas e cálculos do ecrã Crescimento.
6. **Resumo diário**, **Consultas e vacinas**, **Saúde**.
7. **Plano indicado pela equipa de saúde**, transcrito tal como registado: nunca é alterado nem interpretado.
8. **Observações**, **Histórico detalhado** (opcional) e nota sobre os limites do relatório.

## CSV (Excel/Numbers em português)
Há quatro ficheiros: `registos`, `diario`, `crescimento` e `consultas`.
- Formato: separador `;`, vírgula decimal, UTF-8 com BOM, datas em ISO (AAAA-MM-DD).
- Os números vão sem aspas. Texto começado por `= + - @` é prefixado com `'`, para não ser executado como fórmula.

## Guardar / partilhar
| Plataforma | Comportamento |
|---|---|
| Windows | Janela "Guardar como" (Documentos). O PDF abre depois de guardado. Com "Todos os CSV", escolhe-se a pasta. |
| Android | Folha de partilha: Imprimir, Drive, e-mail, WhatsApp, etc. Precisa do APK ≥ 4.3.9. |
| iPhone / navegador | Folha de partilha do sistema quando disponível; senão, transferência. |

## Limitações
- É um resumo dos registos dos cuidadores, **não um documento clínico nem diagnóstico**. Registos em falta não equivalem a zero.
- Percentis OMS por interpolação aproximada (RCPCH growth-references), sem extrapolação.
- Os gráficos mostram no máximo 62 dias e o padrão 24 h no máximo 31 dias. As tabelas incluem todo o período.

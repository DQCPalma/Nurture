# Importar documentos (PDF, Word, texto)

Definições → Dados e segurança → **Importar documentos**. Aceita vários ficheiros de uma vez: `.pdf` (com texto ou digitalizado), imagens `.jpg/.png/.webp`, `.docx`, `.txt`, `.md`, `.csv`, `.html`, `.rtf`. Um backup `.json` válido do Nurture segue o fluxo de restauro já existente.

## Como funciona
1. **Extração local:** o PDF é lido com pdf.js 3.11.174 e o Word com mammoth 1.8.0, ambos guardados em `www/vendor` (licenças incluídas). Nada é enviado para a internet nem para IA externa.
2. **Reconhecimento determinístico** (`parseBabyText`): nome, data/hora de nascimento, sexo, idade gestacional, tipo de alimentação, medições (peso, comprimento, perímetro cefálico) com a respetiva data, consultas/vacinas/rastreios com data.
3. **Revisão** (`buildProposals`): as alterações seguras (campos vazios, medições novas, eventos novos) já vêm selecionadas. As que substituem dados existentes ficam por confirmar. Basta um clique para aplicar, com a opção **Desfazer**.
4. Se o nome no documento for diferente do perfil ativo, propõe criar um novo perfil.

## Salvaguardas
- O plano clínico (intervalo, notas clínicas) **nunca** é alterado: as indicações encontradas são apenas mostradas.
- Sem data explícita, a medição não é registada; não há estimativas.
- Limites plausíveis: peso 300–30 000 g, comprimento 25–130 cm, perímetro cefálico 20–60 cm. Rejeita datas futuras (nascimento e medições) e medições anteriores ao nascimento.
- O estado final é validado com `validState`; se falhar, nada é alterado.
- Os documentos não são guardados na aplicação.

## Limitações
- OCR: as fotografias (JPG/PNG/WebP) e os PDFs sem texto (até 10 páginas) são lidos com tesseract.js 5.1.1 e o modelo português `best_int`, guardados em `www/vendor/tesseract` (cerca de 9 MB, carregados só quando é preciso). A precisão depende da qualidade da foto; a caligrafia não é fiável. HEIC não é suportado.
- A política de segurança (CSP) do servidor passou a permitir `'wasm-unsafe-eval'` e `worker-src 'self'`, necessários ao OCR.
- `.doc`, `.odt` e `.pages`: guardar como `.docx` ou PDF.
- Reconhece sobretudo português; tabelas complexas em PDF podem perder a associação entre linhas.
- Testado com documentos sintéticos (`test_docimport.cjs` e um teste de ponta a ponta no Chrome), não com boletins reais.

## Diários de tomas (4.3.5)
Os diários escritos à mão no Word/Notas também são reconhecidos: um bloco por hora (`22h15`), `Bebeu 30`, `Coco - sim amarelo`, `Xixi pouco`, `dúvida se fez xixi` (registado como duvidoso), `n/a` ou vazio (não registado). O dia vem dos cabeçalhos (`1 DEZ`) e avança à meia-noite; se um cabeçalho contradizer a sequência das horas, as datas avançam e a revisão avisa disso. As tomas ficam como biberão: fórmula, ou leite materno se o perfil indicar amamentação. O texto original fica na nota de cada registo.

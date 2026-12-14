# Visualizador XML Fiscal

Aplicativo Windows para abrir arquivos `.xml` com dois cliques e alternar entre o **documento formatado** e o **XML puro**.

| Documento | Visualização formatada |
|---|---|
| NF-e (modelo 55) | DANFE (A4) |
| NFC-e (modelo 65) | DANFE NFC-e (cupom 80 mm, com QR Code) |
| CT-e (modelo 57) | DACTE (A4) |
| CT-e OS (modelo 67: transporte de pessoas, valores, excesso de bagagem) | DACTE OS (A4) |
| NFS-e de padrão nacional | DANFSe v2.0 (A4, leiaute da NT 008 SE/CGNFS-e v1.02, com QR Code da consulta pública e IBS/CBS) |
| NFS-e municipal no padrão ABRASF (1.0 e 2.0x: Ginfes, Betha, ISS.net…), inclusive arquivos de consulta com várias notas | Representação no estilo do DANFSe, uma folha por nota, com tarja CANCELADA/SUBSTITUÍDA quando o XML traz o cancelamento (não há DANFSe oficial nem chave de acesso; o app não valida pelo schema, que é de cada prefeitura) |
| MDF-e (modelo 58) | DAMDFE (A4, com QR Code, veículos, condutores e documentos por município de descarga) |
| Eventos (cancelamento, carta de correção, manifestação…) | Resumo do evento |
| Qualquer outro XML | Só a visualização XML |

### Reforma tributária (IBS / CBS / IS)

A NF-e que traz IBS/CBS/IS (grupos da NT 2025.002-RTC), ou que foi emitida a partir de 01/12/2026, abre no
**leiaute oficial do DANFE da reforma tributária (NT 2026.010 v1.10)**. As notas anteriores continuam no leiaute clássico.

- **Emitente:** código do regime tributário (CRT) e o campo "tipo de regime de apuração do IBS e da CBS", que fica em branco até
  uma NT definir a tag;
- **Totais:** quadros "Total dos produtos e total da nota", "Total do ICMS / IPI" e "Total do IBS / CBS / IS". O valor total da nota
  é o `vNFTot` quando informado. FCP, DIFAL, ICMS monofásico e IBS/CBS monofásicos só aparecem quando têm valor no XML;
- **Itens:** colunas "Bases de cálculo", "Alíquotas" e "Valor dos tributos" (ICMS, IBS UF, IBS município, CBS, IS e IPI), com
  NCM e cClassTrib abaixo da descrição. Com redução (`gRed`), imprime a alíquota efetiva. Na monofasia e no IS Ad Rem, a base é a
  quantidade e a alíquota é por unidade (sem "%");
- **Facultativos:** transporte e QR Code só aparecem quando o XML traz esses dados.
- na NFC-e, uma linha com os valores de IBS, CBS e IS.

A NT 2025.002-RTC (v1.53, seção 9) ainda não define o leiaute oficial do DANFE para esses tributos ("em estudo"). Por isso o quadro é informativo e não altera os quadros oficiais. Quando sair a versão com o leiaute, ele deve ser ajustado.

## Uso

- **Ctrl+E** alterna entre DANFE/DACTE e XML (ou clique nos botões no topo).
- Cada arquivo abre numa **aba**. Abrir outro XML pelo Explorer adiciona uma aba na janela já aberta.
- Arraste XMLs para a janela para abri-los.
- **Salvar PDF** (Ctrl+S) e **Imprimir** (Ctrl+P) saem sempre no formato do documento.
- Na visualização XML: nós recolhíveis (a assinatura digital já vem recolhida), *Expandir*, *Recolher* e *Original* (o texto como está no arquivo).
- **Salvar como…** (Ctrl+Shift+S) grava uma cópia do XML, sugerindo o mesmo nome e a mesma pasta.
- **Editar** abre o XML como texto. *Formatar* quebra em linhas e indenta, só para ler e editar; **Salvar** (Ctrl+S, durante a edição)
  grava por cima do arquivo, mantendo a codificação. Em NF-e/NFC-e/CT-e/eventos o XML é gravado **compacto**, sem espaços nem quebras
  de linha entre as tags, porque a SEFAZ rejeita esses caracteres (rejeição 588). Um arquivo que já esteja formatado é corrigido ao salvar. Alterar um XML assinado invalida a assinatura digital, e o app avisa antes de salvar.
  A aba mostra "•" enquanto houver alteração não salva, e o app pergunta antes de fechar.
- **Abrir pasta como lista** (menu ⋯, botão na tela inicial, Ctrl+Shift+O, ou arrastar uma pasta para a janela): todos os XMLs
  da pasta (e subpastas) numa tabela com tipo, série, número, emissão, emitente, destinatário, UF de destino, valor e situação.
  Busca (número, chave, CNPJ com ou sem pontuação, nomes, arquivo), filtros por tipo, situação e período, ordenação clicando no
  cabeçalho e o total das autorizadas no rodapé. Eventos da pasta são ligados às notas: com o cancelamento presente, a nota
  aparece como **Cancelada** (e sai do total); cartas de correção aparecem como "N CC-e". Duplo clique ou Enter abre o documento.
  **Excel** exporta a lista filtrada, na ordem da tela, para .xlsx (datas e valores como números, cabeçalho congelado e com filtro).
  Com NF-e/NFC-e na lista, a planilha ganha a aba **Itens**: uma linha por produto, com número, emissão, emitente,
  destinatário e situação da nota, código, descrição, NCM, CEST, CFOP, quantidade, valores, e ICMS/ST/FCP, IPI, PIS,
  COFINS, IBS/CBS/IS e tributos aproximados de cada item.
  **PDFs ▾ › Um PDF por documento** gera o DANFE/DACTE/resumo de evento de cada documento da lista filtrada numa pasta escolhida,
  com o mesmo nome do XML e as mesmas subpastas da origem (cerca de 8 por segundo). PDFs que já existem no destino são mantidos,
  então dá para cancelar e continuar depois. **Todos num PDF só** junta os documentos da lista filtrada (até 1.000), na ordem
  da tela, num único arquivo, cada um começando numa página nova e com a tarja CANCELADA nos cancelados. Pastas grandes: só os 100 primeiros XMLs são lidos ao abrir; **Carregar mais 100** e
  **Carregar todos** leem o resto. Com uma busca digitada, **Procurar "…" nos N não carregados** carrega só os XMLs que têm
  o texto (até 5.000). Os cancelamentos e cartas de correção da pasta inteira são procurados em segundo plano e já aparecem
  nas notas carregadas.
- **Arquivos .zip** (Abrir, arrastar para a janela ou pela linha de comando): os XMLs de dentro do .zip abrem como uma pasta,
  numa aba com o nome do .zip (com eventos ligados às notas, Excel, PDFs e comparação). Se o .zip tiver um XML só, ele abre
  direto. Só os `.xml` são extraídos, para `%TEMP%\VisualizadorXml-zip` (apagado depois de 3 dias), com limites contra .zip
  malicioso: nada é gravado fora dessa pasta, até 30 MB por XML e 2 GB no total. PDFs e Excel sugerem salvar na pasta do .zip.
- **Assinatura digital**: o selo mostra "✔ Assinatura OK", "✖ Alterado após assinar", "✖ Assinatura inválida" ou "Sem assinatura".
  Clicando, aparece quem assinou (razão social e CNPJ do certificado), a AC emissora, a validade do certificado (e se valia na
  data de emissão) e se o resumo bate com o `digVal` do protocolo da SEFAZ. A conferência usa o certificado do próprio XML; a cadeia
  ICP-Brasil e a situação da nota na SEFAZ não são consultadas. Durante a edição, *Formatar* não conta como alteração.
- **Eventos da nota**: ao abrir uma NF-e/NFC-e/CT-e/MDF-e/NFS-e, o app procura na mesma pasta os XMLs de evento com a mesma chave. Se houver
  cancelamento registrado, o selo mostra "✖ Cancelada" e o DANFE/DACTE ganha a tarja **CANCELADA** (que sai também no PDF e na
  impressão, inclusive nos PDFs em lote). No MDF-e, o encerramento aparece como "■ Encerrado"; na NFS-e, o cancelamento por substituição como "SUBSTITUÍDA". Cartas de correção aparecem num quadro acima do documento, com o texto de cada uma e qual
  está vigente (a última substitui as anteriores). O quadro só aparece na tela, e cada evento tem o botão *Abrir evento*.
- **Comparar dois XMLs**: com dois ou mais XMLs abertos, **Comparar…** abre uma aba com a comparação campo a campo
  (Campo | A | B). A tabela é agrupada por bloco (ide, emit, Item 1, total…) e mostra os campos diferentes, os que só
  existem em A e os que só existem em B. Os itens são alinhados pelo número (`nItem`) e a assinatura digital não entra.
  - Há busca por campo ou valor, a opção *Mostrar iguais*, ⇄ para trocar os lados e *Copiar* (a tabela cola no Excel).
  - Serve para qualquer XML, inclusive de tipos diferentes.
- **Validação pelo schema da SEFAZ**: ao abrir, o selo na barra mostra "✔ Schema OK" ou "✖ N erros no schema". Clicar no selo lista os
  erros em português (linha, caminho da tag, valor e o que é permitido); clicar num erro abre o editor com a tag selecionada.
  Durante a edição a validação refaz sozinha, e o **Salvar** não grava um XML inválido sem perguntar ("Salvar assim mesmo").
  Schemas embutidos (em `src/VisualizadorXml/schemas/`): NF-e/NFC-e 4.00 (PL_010i v1.02, com IBS/CBS/IS), CT-e/CT-e OS/CT-e Simplificado/GTV-e 4.00
  (NT 2026.004 RTC v1.01), eventos de cancelamento e CC-e da NF-e, o envelope dos eventos do CT-e e o MDF-e 3.00 (NT 2025.001 v1.05), com o modal
  (rodoviário, aéreo, aquaviário, ferroviário) e os eventos do MDF-e conferidos pelos schemas próprios,
  e a NFS-e de padrão nacional e seus eventos nas versões 1.00, 1.01 e 1.02 (cada XML pelo schema da sua `versao`). Para atualizar, troque os .xsd
  da pasta pelos do pacote novo do portal e gere outra versão. Pela linha de comando: `VisualizadorXml.exe --validar arquivo.xml`.
- **Copiar chave** copia a chave de acesso; **Ctrl+F** busca texto.
- Atalhos: Ctrl+O abrir, Ctrl+W fechar aba, Ctrl+Tab próxima aba.
- A janela não usa a barra de título do Windows: arraste pela área vazia ao lado das abas; duplo clique maximiza/restaura.
  *Tornar padrão* e a versão ficam no menu **⋯**.

Conversão em lote pela linha de comando:

```powershell
VisualizadorXml.exe --pdf "C:\saida\nota.pdf" "C:\entrada\nota.xml"
```

## Instalar na máquina de cada pessoa

1. Gere o pacote: `scripts\publicar.ps1` (cria `publicar\VisualizadorXml-<versão>.zip`).
2. Envie o .zip para a pessoa. Ela extrai e clica com o botão direito em `instalar.ps1` → **Executar com o PowerShell**.
   O app fica em `%LOCALAPPDATA%\Programs\VisualizadorXml`, ganha atalho no menu Iniciar e é registrado para `.xml`.
   Não precisa de administrador nem de .NET instalado.
3. No app, abra o menu **⋯** → **Tornar padrão** e escolha *Visualizador XML Fiscal* → **Sempre**.
   (O Windows não deixa nenhum programa se tornar padrão sozinho; a TI também pode aplicar isso por GPO.)

Para remover: `desinstalar.ps1`.

## Atualizar quem já tem instalado

1. Suba o número em `<Version>` no `src\VisualizadorXml\VisualizadorXml.csproj` e rode `scripts\publicar.ps1`.
   Ele gera `publicar\VisualizadorXml-<versão>.zip`.
2. Envie o .zip. A pessoa extrai e dá **dois cliques em `atualizar.cmd`**.
   O script fecha o app, troca os arquivos e abre de novo. Nada mais muda:
   o app continua padrão para `.xml`, e o tamanho da janela é mantido.
   Se o app não estiver instalado naquele computador, ele faz a instalação completa.
   Funciona também para quem tem a versão 1.1 (que era um `.exe` único).
3. A versão aparece na tela inicial do app (sem nenhum arquivo aberto) e no menu **⋯**.

### Atualização automática (Releases do GitHub)

Para publicar uma versão nova: suba o número em `VisualizadorXml.csproj` (`<Version>`), faça o commit e o
`git push`, e rode:

```powershell
scripts\publicar.ps1 -Release
```

- O script roda os testes, gera o pacote e cria no GitHub o Release `v<versão>` com o `.zip` e o `.zip.sha256`
  (precisa do `gh` logado na conta com acesso a `Acabaxi-Do-Alasca/consulta_xml`).
- Ao abrir, o app consulta em segundo plano o último Release desse repositório (endereço fixo no programa). Se for
  mais novo, aparece o aviso **"Nova versão … disponível"** com **Atualizar agora** / **Depois**.
- **Atualizar agora** baixa o `.zip`, confere o SHA-256 publicado junto, fecha o app, troca os arquivos e abre de novo
  com os mesmos XMLs. Se houver XML editado e não salvo, o app pergunta antes.
- Sem internet (ou com o GitHub bloqueado na rede), o app só não avisa; nada muda.
- Quem tem uma versão anterior à 1.3.1 precisa atualizar uma vez pelo `atualizar.cmd`. A partir daí, atualiza sozinho.
- O app sabe de onde se atualizar pelo `app\atualizacao.txt` (`github`). Sem esse arquivo (build de desenvolvimento,
  pacote da Microsoft Store) nada é verificado.

**Alternativa, pasta de rede:** `scripts\publicar.ps1 -PastaRede \\servidor\compartilhado\VisualizadorXml` grava a pasta
em `atualizacao.txt` e copia o pacote para lá; o app compara a versão de `<pasta>\app\VisualizadorXml.exe` com a sua.

O programa é publicado como pasta (`app\`, ~260 arquivos) e não como um `.exe` único: o `.exe` único
precisava se descompactar na primeira abertura depois de cada instalação/atualização, o que a deixava lenta.

Requisito: Microsoft Edge WebView2 Runtime (já vem no Windows 10/11 atualizado).

## Desenvolvimento

- .NET 10, WPF + WebView2. A interface fica em `src/VisualizadorXml/wwwroot` (HTML/CSS/JS), embutida no `.exe`.
  - `documentos.js`: identifica o tipo e monta DANFE / DANFE NFC-e / DACTE / DACTE OS / evento.
  - `xmlview.js`: árvore do XML.
  - `code128.js`: código de barras da chave de acesso.
  - `app.js`: abas, alternância, impressão/PDF.
  - `comparar.js`: aba de comparação de dois XMLs.
- Lado C#: lê o arquivo respeitando a codificação, gera o QR Code (NFC-e/CT-e), instância única, PDF e registro no Windows.
- Compilar: `dotnet build src\VisualizadorXml -c Release`
- Tabela de municípios do IBGE (para o DANFSe): `wwwroot\municipios.js`, gerada do Anexo A da NFS-e com `scripts\gerar-municipios.py`.
- Amostras fictícias para teste em `amostras\` (ambiente de homologação, sem valor fiscal).
- **Testes automatizados** (`tests\VisualizadorXml.Testes`, xUnit), todos sobre os XMLs de `amostras\`:

  ```powershell
  dotnet test tests\VisualizadorXml.Testes
  ```

  - Validação: cada exemplo só pode falhar por falta de assinatura, e erros de preenchimento (CFOP, cTribNac,
    tpRetISSQN, placa do MDF-e) são apontados no campo certo.
  - Aba Pasta: tipo, número, chave, situação e eventos de cada exemplo.
  - Eventos da nota: cancelamentos de NF-e e de NFS-e ligados à nota na mesma pasta.
  - Montagem (categoria `Render`): cada exemplo vira PDF pelo próprio app (`--pdf`). Erro de JavaScript no
    DANFE/DACTE/DAMDFE/DANFSe faz o app sair com código 5, e o teste também confere que o PDF tem 1 página.
    Leva cerca de 20 s. Para rodar só os rápidos: `dotnet test tests\VisualizadorXml.Testes --filter Categoria!=Render`.
  - Ao adicionar um exemplo em `amostras\`, inclua-o em `Amostras.Fiscais()`.
  - `scripts\publicar.ps1` roda os testes antes de gerar o pacote e não publica nada se algum falhar
    (`-SemTestes` pula essa etapa).
- Para abrir o DevTools no app: defina a variável de ambiente `VISUALIZADOR_DEVTOOLS=1`.

### Limitações conhecidas

- O DANFE longo continua nas páginas seguintes repetindo só o cabeçalho da tabela de itens, sem o quadro do emitente (o "FOLHA X/Y"
  sai no alto de cada página). Os dados adicionais ficam no pé da folha quando a nota cabe numa página; numa nota longa vêm logo
  depois do último item.
- O PDF da NFC-e sai em folha A4, com o cupom centralizado.
- NFS-e municipais fora do padrão ABRASF (como a NFS-e paulistana) abrem só como XML. O DACTE OS mostra o quadro
  específico só do modal rodoviário (fretamento). MDF-e de modal aéreo, aquaviário ou ferroviário
  mostra o DAMDFE sem o quadro específico do modal.

'use strict';
(() => {
  const ponte = window.chrome && window.chrome.webview;
  const $ = s => document.querySelector(s);
  const estado = { abas: [], ativa: null, seq: 0, exportando: false };

  const elAbas = $('#abas'), elConteudo = $('#conteudo'), elVazio = $('#vazio'), elFerr = $('#ferramentas');

  // ---------------- comunicação com o app (C#) ----------------
  function enviar(msg, objetos) {
    if (!ponte) return false;
    if (objetos) ponte.postMessageWithAdditionalObjects(msg, objetos);
    else ponte.postMessage(msg);
    return true;
  }

  if (ponte) ponte.addEventListener('message', ev => receber(ev.data));

  function receber(m) {
    switch (m.tipo) {
      case 'documento': abrirDocumento(m); break;
      case 'exportar': exportar(m.documento); break;
      case 'versao':
        $('#versao').textContent = `Versão ${m.texto}`;
        $('#menuVersao').textContent = `Visualizador XML Fiscal · versão ${m.texto}`;
        Novidades.aoAbrir(m.texto);
        break;
      case 'atualizacaoDisponivel': Atualizacao.disponivel(m); break;
      case 'atualizacaoProgresso': Atualizacao.progresso(m.pct); break;
      case 'atualizacaoErro': Atualizacao.erro(m.texto); break;
      case 'janela':
        estado.maximizada = m.maximizada;
        $('#btnMaximizar').innerHTML = m.maximizada ? '&#xE923;' : '&#xE922;';
        $('#btnMaximizar').title = m.maximizada ? 'Restaurar' : 'Maximizar';
        break;
      case 'foco':
        document.body.classList.toggle('inativa', !m.ativo);
        if (!m.ativo) fecharMenu();
        break;
      case 'validacao': {
        const aba = m.aba
          ? estado.abas.find(a => a.id === m.aba && a.pedidoValidacao === m.pedido)
          : estado.abas.find(a => a.caminho && m.caminho && a.caminho.toLowerCase() === m.caminho.toLowerCase());
        if (!aba) break;
        if (m.aba) { aba.validacao = m.resultado; aba.assinatura = m.assinatura; }   // do rascunho em edição
        else {
          aba.validacaoArquivo = m.resultado;            // do arquivo no disco
          aba.assinaturaArquivo = m.assinatura;
          if (!aba.editando) { aba.validacao = m.resultado; aba.assinatura = m.assinatura; }
        }
        if (aba === estado.ativa) renderSchema();
        break;
      }
      case 'schemaAoSalvar': {
        const aba = estado.abas.find(a => a.id === m.aba);
        if (!aba) break;
        const r = m.resultado;
        const n = r.erros.length;
        aviso(r.situacao === 'malformado'
                ? 'Não salvei: o XML está mal formado (veja o erro na lista).'
                : `Não salvei: o XML tem ${n} erro${n > 1 ? 's' : ''} no schema da SEFAZ e seria rejeitado.`, 'erro', [
          { rotulo: 'Salvar assim mesmo', acao: () => salvarXml(m.comoNovo, true) },
        ]);
        validarRascunho(aba, true);
        break;
      }
      case 'xmlSalvo': {
        const aba = estado.abas.find(a => a.id === m.aba);
        const nova = abrirDocumento({ ...m.documento, modo: 'xml' }, aba);
        aviso(`XML salvo: ${nova.nome}`, 'ok', [
          { rotulo: 'Mostrar na pasta', acao: () => enviar({ tipo: 'mostrarNaPasta', caminho: nova.caminho }) },
        ]);
        break;
      }
      case 'pastaInicio': abrirAbaPasta(m); break;
      case 'pastaTotal': {
        const aba = abaDaLeitura(m.id);
        if (aba) { aba.lista.total = m.total; aba.lista.desenhar(); }
        break;
      }
      case 'pastaEventosInicio': {
        const aba = abaDaLeitura(m.id);
        if (aba) { aba.lista.eventosExtras = { estado: 'procurando', arquivos: m.arquivos }; aba.lista.desenhar(); }
        break;
      }
      case 'pastaEventosLote': {
        const aba = abaDaLeitura(m.id);
        if (aba) ListaPasta.adicionarEventosExtras(aba, m.linhas);
        break;
      }
      case 'pastaEventosFim': {
        const aba = abaDaLeitura(m.id);
        if (aba) { Object.assign(aba.lista.eventosExtras, { estado: 'pronto', achados: m.eventos }); aba.lista.desenhar(); }
        break;
      }
      case 'pastaBuscaFim': {
        const aba = abaDaLeitura(m.id);
        if (!aba) break;
        aba.lista.buscando = null;
        if (!m.achados) aviso(`Nenhum dos XMLs não carregados tem “${m.texto}”.`);
        else aviso(`${m.achados.toLocaleString('pt-BR')} XML${m.achados === 1 ? '' : 's'} com “${m.texto}” ${m.achados === 1 ? 'foi carregado' : 'foram carregados'}`
          + (m.limitado ? ' (só os primeiros; refine a busca para ver o resto).' : '.'));
        aba.lista.desenhar();
        break;
      }
      case 'pastaLendo': {
        const aba = abaDaLeitura(m.id);
        if (aba) { Object.assign(aba.lista, { concluido: false, alvo: aba.lista.linhas.length + m.quantos }); aba.lista.desenhar(); }
        break;
      }
      case 'pastaLote': {
        const aba = abaDaLeitura(m.id);
        if (aba) ListaPasta.adicionar(aba, m.linhas);
        break;
      }
      case 'pastaFim': {
        const aba = abaDaLeitura(m.id);
        if (!aba) break;
        Object.assign(aba.lista, { concluido: true, ms: m.ms ?? null, restantes: m.restantes ?? 0 });
        aba.lista.desenhar();
        if (m.erro) aviso(m.erro, 'erro');
        break;
      }
      case 'eventosDaNota': {
        const aba = estado.abas.find(a => a.caminho && a.caminho.toLowerCase() === m.caminho.toLowerCase());
        if (!aba) break;
        aba.eventosNota = m.eventos;
        aplicarEventos(aba);
        if (aba === estado.ativa) renderSchema();
        break;
      }
      case 'loteInicio': Lote.inicio(m); break;
      case 'loteRender': Lote.montar(m.documento, m.marca); break;
      case 'loteProgresso': Lote.progresso(m); break;
      case 'loteFim': Lote.fim(m); break;
      case 'loteAcrescentar': Lote.acrescentar(m.documento, m.marca, m.primeiro); break;
      case 'loteAntesDeGravar': Lote.antesDeGravar(); break;
      case 'loteUnicoFim': Lote.fimUnico(m); break;
      case 'aviso': aviso(m.texto); break;
      case 'planilhaSalva':
        aviso(`Planilha salva: ${m.nome}` + (m.itens ? ` (com a aba Itens: ${m.itens.toLocaleString('pt-BR')} itens)` : ''), 'ok', [
          { rotulo: 'Abrir', acao: () => enviar({ tipo: 'abrirExterno', caminho: m.caminho }) },
          { rotulo: 'Mostrar na pasta', acao: () => enviar({ tipo: 'mostrarNaPasta', caminho: m.caminho }) },
        ]);
        break;
      case 'erro': fimImpressao(); aviso(m.texto, 'erro'); break;
      case 'pdfCancelado': fimImpressao(); break;
      case 'pdfSalvo':
        fimImpressao();
        aviso(`PDF salvo: ${m.nome}`, 'ok', [
          { rotulo: 'Abrir', acao: () => enviar({ tipo: 'abrirExterno', caminho: m.caminho }) },
          { rotulo: 'Mostrar na pasta', acao: () => enviar({ tipo: 'mostrarNaPasta', caminho: m.caminho }) },
        ]);
        break;
    }
  }

  // Para testar fora do app: Visualizador.abrirTexto('nota.xml', '<nfeProc ...>')
  window.Visualizador = { abrirTexto: (nome, texto, qr) => abrirDocumento({ nome, texto, qr, caminho: null }) };

  // ---------------- abas ----------------
  // abaAlvo: recarrega nessa aba (depois de salvar). Sem ela, reabrir um arquivo já aberto reaproveita a aba.
  function abrirDocumento(m, abaAlvo) {
    let aba = abaAlvo || (m.caminho ? estado.abas.find(a => a.caminho && a.caminho.toLowerCase() === m.caminho.toLowerCase()) : null);
    if (aba && !abaAlvo && alterada(aba) &&
        !confirm(`${aba.nome} foi editado e não salvo.\n\nRecarregar o arquivo e descartar a alteração?`)) {
      ativar(aba);
      return aba;
    }
    if (aba) descartarPaineis(aba);
    else { aba = { id: ++estado.seq }; estado.abas.push(aba); }

    const an = Documentos.analisar(m.texto);
    // Eventos achados na pasta continuam valendo ao recarregar o mesmo arquivo (ex.: depois de salvar).
    if (aba.caminho !== (m.caminho || null)) aba.eventosNota = null;
    Object.assign(aba, {
      nome: m.nome || 'documento.xml', caminho: m.caminho || null, texto: m.texto, qr: m.qr || null,
      analise: an, tipo: an.tipo, info: an.info, modo: m.modo || (an.tipo ? 'doc' : 'xml'), bruto: false,
      editando: false, rascunho: null, validacao: null, validacaoArquivo: null,
    });
    avisarAlteradas();
    ativar(aba);
    if (!estado.primeiroExibido) {
      estado.primeiroExibido = true;
      requestAnimationFrame(() => requestAnimationFrame(() => enviar({ tipo: 'log', texto: 'primeiro documento exibido' })));
    }
    return aba;
  }

  // ---------------- aba "Pasta" ----------------
  const abaDaLeitura = id => estado.abas.find(a => a.lista?.id === id);
  // Abas que não são um XML (lista de pasta, comparação): sem DANFE/XML, zoom, impressão nem edição.
  const especial = aba => !!(aba?.lista || aba?.comparacao);

  // Reabrir a mesma pasta reaproveita a aba.
  function abrirAbaPasta(m) {
    let aba = estado.abas.find(a => a.lista && a.lista.pasta.toLowerCase() === m.pasta.toLowerCase());
    if (aba) aba.painelLista?.remove();
    else { aba = { id: ++estado.seq }; estado.abas.push(aba); }
    Object.assign(aba, {
      nome: m.nome, caminho: null, texto: '', tipo: null, modo: 'lista', editando: false, rascunho: null,
      info: { sigla: 'Pasta' }, analise: {}, validacao: null, assinatura: null,
      lista: { id: m.id, pasta: m.pasta, nome: m.nome, subpastas: m.subpastas },
    });
    aba.painelLista = ListaPasta.criar(aba, {
      enviar,
      aviso,
      abrir: l => l && enviar({ tipo: 'abrirDaLista', caminho: l.arquivo }),
      recarregar: () => enviar({ tipo: 'abrirPasta', caminho: aba.lista.pasta, subpastas: aba.lista.subpastas }),
    });
    elConteudo.append(aba.painelLista);
    ativar(aba);
    aba.lista.desenhar();
  }

  function abrirPasta() {
    fecharMenu();
    if (!enviar({ tipo: 'abrirPasta' })) aviso('Disponível só no aplicativo.');
  }

  // ---------------- aba "Comparação" ----------------
  const comparaveis = excluir => estado.abas.filter(a => a !== excluir && !especial(a) && a.analise?.xml);

  function abrirComparacao(A, B) {
    const aba = { id: ++estado.seq };
    Object.assign(aba, {
      nome: `${A.nome} × ${B.nome}`, caminho: null, texto: '', tipo: null, modo: 'comparacao', editando: false, rascunho: null,
      info: { sigla: 'Comparar' }, analise: {}, validacao: null, assinatura: null, comparacao: { a: A, b: B },
    });
    aba.painelComparacao = Comparar.criar(A, B, { aviso });
    elConteudo.append(aba.painelComparacao);
    estado.abas.push(aba);
    ativar(aba);
  }

  const elComparar = $('#painelComparar');
  function abrirEscolhaComparar() {
    const A = estado.ativa;
    if (!A || especial(A)) return;
    if (A.analise?.erro || !A.analise?.xml) { aviso('Este XML tem erro de estrutura e não pode ser comparado.', 'erro'); return; }
    const outras = comparaveis(A);
    if (!outras.length) { aviso('Abra outro XML (em outra aba) para comparar com este.'); return; }
    if (outras.length === 1) { abrirComparacao(A, outras[0]); return; }
    elComparar.replaceChildren(
      Object.assign(document.createElement('div'), { className: 'cmp-escolha-tit', textContent: `Comparar ${A.nome} com:` }),
      ...outras.map(B => {
        const b = document.createElement('button');
        b.className = 'cmp-escolha';
        b.innerHTML = `<span class="selo ${B.tipo || 'xml'}">${Documentos.F.esc(B.info.sigla)}</span> ${Documentos.F.esc(B.nome)}`;
        b.title = B.caminho || B.nome;
        b.addEventListener('click', () => { elComparar.hidden = true; abrirComparacao(A, B); });
        return b;
      }));
    elComparar.hidden = false;
  }

  function descartarPaineis(aba) {
    aba.painelComparacao?.remove(); aba.painelComparacao = null;
    aba.painelLista?.remove(); aba.painelLista = null;
    aba.painelDoc?.remove(); aba.painelXml?.remove(); aba.painelEdicao?.remove();
    aba.painelDoc = aba.painelXml = aba.painelEdicao = null;
  }

  function fechar(aba) {
    const i = estado.abas.indexOf(aba);
    if (i < 0) return;
    if (alterada(aba) && !confirm(`${aba.nome} foi editado e não salvo.\n\nFechar e descartar a alteração?`)) return;
    if (aba.lista && !aba.lista.concluido) enviar({ tipo: 'cancelarPasta' });
    descartarPaineis(aba);
    estado.abas.splice(i, 1);
    if (estado.ativa === aba) estado.ativa = estado.abas[i] || estado.abas[i - 1] || null;
    avisarAlteradas();
    atualizar();
  }

  // ---------------- edição do XML ----------------
  // A SEFAZ rejeita XML com espaços, tabulações ou quebras de linha entre as tags (rejeição 588).
  // Por isso o "Formatar" serve só para ler/editar: ao salvar, o XML fiscal volta a ficar compacto.
  // Outros XMLs só são compactados se o arquivo original já era compacto.
  const compactarAoSalvar = aba => !!aba.tipo || !/>\s+</.test(aba.texto);

  // Remove o espaço entre uma tag e a próxima, sem mexer em comentários, CDATA nem no conteúdo dos campos.
  const compactarXml = t =>
    t.replace(/(<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>)|>\s+(?=<)/g, (m, protegido) => protegido ?? '>').trim();

  const textoParaSalvar = aba => (compactarAoSalvar(aba) ? compactarXml(aba.rascunho) : aba.rascunho);
  const textoBase = aba => (compactarAoSalvar(aba) ? compactarXml(aba.texto) : aba.texto);

  // Alterada = o que seria gravado difere do arquivo. Só formatar não conta como alteração.
  const alterada = aba => !!aba && aba.editando && aba.rascunho !== null && textoParaSalvar(aba) !== textoBase(aba);

  // Arquivo fiscal que já está com espaços entre as tags (ex.: salvo formatado por uma versão anterior):
  // salvar corrige, mesmo sem outra alteração.
  const precisaCompactar = aba => !!aba?.tipo && compactarXml(aba.texto) !== aba.texto.trim();
  const podeSalvar = aba => alterada(aba) || (!!aba?.editando && precisaCompactar(aba));

  let ultimasAlteradas = 0;
  function avisarAlteradas() {
    const n = estado.abas.filter(alterada).length;
    if (n !== ultimasAlteradas) { ultimasAlteradas = n; enviar({ tipo: 'alteradas', quantidade: n }); }
  }

  function marcarAlteracao(aba) {
    elAbas.querySelector(`[data-id="${aba.id}"]`)?.classList.toggle('alterada', alterada(aba));
    if (aba === estado.ativa) estadoBotoesEdicao(aba);
    avisarAlteradas();
  }

  function estadoBotoesEdicao(aba) {
    const mudou = alterada(aba);
    $('#btnSalvarXml').disabled = !podeSalvar(aba);
    $('#btnDescartar').textContent = mudou ? 'Descartar' : 'Parar de editar';
    $('#btnDescartar').title = mudou ? 'Descartar as alterações' : 'Voltar à visualização do XML';
  }

  function editar() {
    const aba = estado.ativa;
    if (!aba || especial(aba)) return;
    aba.modo = 'xml';
    aba.editando = true;
    if (aba.rascunho === null) aba.rascunho = aba.texto;
    atualizar();
    const t = aba.painelEdicao?.querySelector('textarea');
    if (t) { t.focus(); t.setSelectionRange(0, 0); t.scrollTop = 0; }
    if (precisaCompactar(aba)) {
      aviso('Este XML tem espaços ou quebras de linha entre as tags, que a SEFAZ rejeita. Clique em Salvar para corrigir.', 'erro');
    }
    validarRascunho(aba);
  }

  function sairDaEdicao() {
    const aba = estado.ativa;
    if (!aba || !aba.editando) return;
    if (alterada(aba) && !confirm('Descartar as alterações feitas neste XML?')) return;
    aba.editando = false;
    aba.rascunho = null;
    aba.painelEdicao?.remove();
    aba.painelEdicao = null;
    aba.validacao = aba.validacaoArquivo;
    aba.assinatura = aba.assinaturaArquivo;
    aba.pedidoValidacao = null;
    marcarAlteracao(aba);
    atualizar();
  }

  // ---------------- validação pelo schema da SEFAZ ----------------
  let seqValidacao = 0, esperaValidacao = 0;

  // Valida o texto que está no editor (as linhas dos erros batem com o que se vê).
  function validarRascunho(aba, abrirPainel = false) {
    if (!aba?.editando) return;
    const t = aba.painelEdicao?.querySelector('textarea');
    aba.pedidoValidacao = String(++seqValidacao);
    if (abrirPainel) estado.painelSchemaAberto = true;
    const texto = t ? t.value : aba.rascunho;
    const textoAssinatura = compactarAoSalvar(aba) ? compactarXml(texto) : texto;
    if (!enviar({ tipo: 'validar', aba: aba.id, pedido: aba.pedidoValidacao, texto, textoAssinatura })) return;
    if (aba === estado.ativa) renderSchema(true);
  }

  function validarDepois(aba) {
    clearTimeout(esperaValidacao);
    esperaValidacao = setTimeout(() => validarRascunho(aba), 700);
  }

  // ---------------- eventos da nota (achados na mesma pasta) ----------------
  const eventoRegistrado = ev => !ev.cStat || ['135', '136', '155'].includes(ev.cStat);
  function resumoEventos(aba) {
    const evs = (aba?.eventosNota || []).filter(eventoRegistrado);
    // No MDF-e, 110112 é o encerramento; na NFC-e, cancelamento por substituição.
    const mdfe = aba?.tipo === 'mdfe';
    // NFS-e nacional: 101101 = cancelamento; 105102 = cancelamento por substituição (marca "SUBSTITUÍDA", NT 008).
    const cancela = mdfe ? ['110111'] : aba?.tipo === 'nfse' ? ['101101', '105102'] : ['110111', '110112'];
    const cancelamento = evs.find(ev => cancela.includes(ev.tp)) || null;
    return {
      cancelamento,
      rotuloCancel: cancelamento?.tp === '105102' ? 'SUBSTITUÍDA' : mdfe ? 'CANCELADO' : 'CANCELADA',
      encerramento: mdfe ? evs.find(ev => ev.tp === '110112') || null : null,
      cces: evs.filter(ev => ev.tp === '110110').sort((a, b) => a.seq - b.seq),
      outros: evs.filter(ev => !cancela.includes(ev.tp) && ev.tp !== '110110' && !(mdfe && ev.tp === '110112')),
    };
  }

  // Tarja "CANCELADA" na folha (sai também na impressão/PDF) e quadro com os eventos acima dela (só na tela).
  function aplicarEventos(aba) {
    const p = aba.painelDoc;
    if (!p) return;
    // .marca-xml: tarja que o próprio XML justifica (NFS-e ABRASF com NfseCancelamento); fica.
    p.querySelectorAll('.faixa-eventos, .marca-cancelada:not(.marca-xml)').forEach(el => el.remove());
    const { cancelamento, rotuloCancel, encerramento, cces, outros } = resumoEventos(aba);
    if (!cancelamento && !encerramento && !cces.length && !outros.length) return;
    const e = Documentos.F.esc, F = Documentos.F;
    const folha = p.querySelector('.folha');
    if (cancelamento && folha) {
      const marca = document.createElement('div');
      marca.className = 'marca-dagua marca-cancelada';
      marca.textContent = rotuloCancel;
      folha.prepend(marca);
    }
    const sigla = aba.info?.sigla || 'Documento';
    const quadro = document.createElement('div');
    quadro.className = 'faixa-eventos';
    const botao = ev => `<button class="btn" data-arquivo="${e(ev.arquivo)}">Abrir evento</button>`;
    let html = '';
    if (cancelamento) {
      html += `<div class="ev-linha ev-cancelada"><div><b>${e(sigla)} ${rotuloCancel}</b> em ${e(F.dataHora(cancelamento.dh))}` +
        (cancelamento.protocolo ? ` · ${aba.tipo === 'nfse' ? 'nº DF-e' : 'protocolo'} ${e(cancelamento.protocolo)}` : '') +
        (cancelamento.texto ? `<div class="ev-texto">Justificativa: ${e(cancelamento.texto)}</div>` : '') + `</div>${botao(cancelamento)}</div>`;
    }
    if (encerramento && !cancelamento) {
      html += `<div class="ev-linha ev-encerrado"><div><b>MDF-e ENCERRADO</b> em ${e(F.dataHora(encerramento.dh))}` +
        (encerramento.protocolo ? ` · protocolo ${e(encerramento.protocolo)}` : '') + `</div>${botao(encerramento)}</div>`;
    }
    cces.forEach((ev, i) => {
      const ultima = i === cces.length - 1;
      html += `<div class="ev-linha ev-cce${ultima ? '' : ' substituida'}"><div><b>Carta de correção nº ${ev.seq}</b> em ${e(F.dataHora(ev.dh))}` +
        (ultima && cces.length > 1 ? ' <span class="ev-tag">vigente</span>' : '') +
        (!ultima ? ' <span class="ev-tag">substituída pela seguinte</span>' : '') +
        `<div class="ev-texto">${e(ev.texto || '')}</div></div>${botao(ev)}</div>`;
    });
    for (const ev of outros) {
      html += `<div class="ev-linha"><div><b>${e(ev.desc)}</b> em ${e(F.dataHora(ev.dh))}${ev.texto ? `<div class="ev-texto">${e(ev.texto)}</div>` : ''}</div>${botao(ev)}</div>`;
    }
    quadro.innerHTML = html + '<div class="ev-nota">Eventos encontrados na mesma pasta deste XML.' +
      (cces.length > 1 ? ' Cada carta de correção substitui a anterior: vale a última.' : '') + '</div>';
    quadro.addEventListener('click', ev => {
      const arq = ev.target.closest('button[data-arquivo]')?.dataset.arquivo;
      if (arq) enviar({ tipo: 'abrirDaLista', caminho: arq });
    });
    p.prepend(quadro);
  }

  function renderSeloEventos() {
    const b = $('#btnEventos'), aba = estado.ativa;
    const { cancelamento, rotuloCancel, encerramento, cces } = resumoEventos(aba);
    b.hidden = !cancelamento && !encerramento && !cces.length;
    if (b.hidden) return;
    b.className = 'selo-schema ' + (cancelamento ? 'erro' : encerramento ? 'neutro' : 'evento');
    b.textContent = cancelamento ? '✖ ' + rotuloCancel.charAt(0) + rotuloCancel.slice(1).toLowerCase() : encerramento ? '■ Encerrado' : `${cces.length} CC-e`;
    b.title = (cancelamento ? 'Há um evento de cancelamento deste documento na pasta.'
      : encerramento ? 'Há um evento de encerramento deste MDF-e na pasta.' : 'Há cartas de correção desta nota na pasta.') + ' Clique para ver.';
  }

  // Selo e cartão da assinatura digital.
  function renderAssinatura() {
    const aba = estado.ativa, b = $('#btnAssinatura'), painel = $('#painelAssinatura');
    const a = aba?.assinatura;
    if (!a) { b.hidden = true; painel.hidden = true; return; }
    const protocoloDiverge = a.situacao === 'valida' && a.confereProtocolo === false;
    const [texto, classe, titulo] = {
      valida: protocoloDiverge
        ? ['⚠ Assinatura ≠ protocolo', 'alerta', 'Assinado, mas não é o XML autorizado']
        : ['✔ Assinatura OK', 'ok', 'Assinatura digital válida'],
      alterada: ['✖ Alterado após assinar', 'erro', 'XML alterado depois de assinado'],
      invalida: ['✖ Assinatura inválida', 'erro', 'Assinatura inválida'],
      ausente: ['Sem assinatura', 'neutro', 'Sem assinatura digital'],
      ilegivel: ['⚠ Assinatura ilegível', 'alerta', 'Certificado ilegível'],
    }[a.situacao] || ['Assinatura', 'neutro', 'Assinatura'];
    b.hidden = false;
    b.className = `selo-schema ${classe === 'neutro' ? 'neutro sel-clicavel' : classe}`;
    b.textContent = texto;
    b.title = a.mensagem + ' Clique para ver os detalhes.';
    if (painel.hidden) return;

    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const c = a.certificado;
    const linhas = [];
    if (c) {
      linhas.push(['Assinado por', esc(c.titular)]);
      if (c.documento) linhas.push([c.documento.length > 14 ? 'CNPJ' : 'CPF', esc(c.documento)]);
      linhas.push(['Emitido por', esc(c.emissor)]);
      let validade = `${esc(c.validoDe)} a ${esc(c.validoAte)}`;
      if (c.validoNaEmissao === true) validade += ' <span class="bom">· válido na emissão</span>';
      else if (c.validoNaEmissao === false) validade += ' <span class="ruim">· fora da validade na emissão</span>';
      else if (c.vencidoHoje) validade += ' · vencido hoje';
      linhas.push(['Certificado', validade]);
    }
    // Só faz sentido com a assinatura válida: alterado, o resumo guardado "confere" mas o conteúdo não.
    if (a.situacao !== 'valida') { /* nada */ }
    else if (a.confereProtocolo === true) linhas.push(['Protocolo', '<span class="bom">o resumo confere com o autorizado pela SEFAZ</span>']);
    else if (a.confereProtocolo === false) linhas.push(['Protocolo', '<span class="ruim">o resumo não confere: este não é o XML autorizado</span>']);
    painel.innerHTML =
      `<h3 class="${classe === 'neutro' ? '' : classe}">${esc(titulo)}</h3><p>${esc(a.mensagem)}${aba.editando ? ' (texto em edição)' : ''}</p>` +
      (linhas.length ? `<dl>${linhas.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : '') +
      '<p class="nota">Conferida com o certificado que vem no próprio XML. A cadeia ICP-Brasil e a situação da nota na SEFAZ não são consultadas.</p>';
  }

  function renderSchema(validando = false) {
    renderAssinatura();
    renderSeloEventos();
    const aba = estado.ativa;
    const b = $('#btnSchema'), painel = $('#painelSchema');
    const v = aba?.validacao;
    if (!aba || (!v && !aba.tipo) || v?.situacao === 'semSchema' && !aba.tipo) {
      b.hidden = true; painel.hidden = true; return;
    }
    b.hidden = false;
    b.className = 'selo-schema';
    if (!v || validando) {
      b.textContent = 'Validando…'; b.classList.add('neutro'); b.title = 'Conferindo o XML com o schema da SEFAZ';
    } else if (v.situacao === 'valido') {
      b.textContent = '✔ Schema OK'; b.classList.add('ok'); b.title = `Confere com o schema oficial: ${v.descricao}`;
    } else if (v.situacao === 'semSchema') {
      b.textContent = 'Schema não conferido'; b.classList.add('neutro'); b.title = v.descricao;
    } else {
      const n = v.erros.length;
      b.textContent = v.situacao === 'malformado' ? '✖ XML mal formado' : `✖ ${n}${n >= 100 ? '+' : ''} erro${n > 1 ? 's' : ''} no schema`;
      b.classList.add('erro');
      b.title = `${v.descricao}. Clique para ver os erros.`;
    }
    const temErros = !!v && (v.situacao === 'invalido' || v.situacao === 'malformado');
    painel.hidden = !(temErros && estado.painelSchemaAberto);
    if (painel.hidden) return;
    $('#tituloSchema').textContent = v.situacao === 'malformado' ? 'XML mal formado' : `${v.erros.length} erro${v.erros.length > 1 ? 's' : ''} no schema da SEFAZ`;
    $('#descSchema').textContent = [v.situacao === 'malformado' ? '' : v.descricao, aba.editando ? 'texto em edição' : '']
      .filter(Boolean).join(' · ');
    $('#listaSchema').replaceChildren(...v.erros.map(e => {
      const li = document.createElement('li');
      const pos = document.createElement('span'); pos.className = 'pos'; pos.textContent = `linha ${e.linha}, col ${e.coluna}`;
      const msg = document.createElement('span'); msg.textContent = e.mensagem;
      const cam = document.createElement('span'); cam.className = 'cam'; cam.textContent = e.caminho;
      li.append(pos, msg, cam);
      li.addEventListener('click', () => irParaErro(e));
      return li;
    }));
  }

  // Abre o editor e seleciona a tag do erro.
  function irParaErro(e) {
    const aba = estado.ativa;
    if (!aba) return;
    if (!aba.editando || aba.modo !== 'xml') { estado.painelSchemaAberto = true; editar(); }
    const t = aba.painelEdicao?.querySelector('textarea');
    if (!t) return;
    const linhas = t.value.split('\n');
    let ini = 0;
    for (let i = 0; i < e.linha - 1 && i < linhas.length; i++) ini += linhas[i].length + 1;
    const linha = linhas[e.linha - 1] || '';
    let col = Math.max(0, e.coluna - 1);
    if (linha[col - 1] === '<') col--;                 // a posição aponta para o nome, depois do "<"
    let fim = linha.indexOf('>', col);
    // Tag com valor simples (<UF>XX</UF>): seleciona até o fechamento, para o valor aparecer junto.
    const nome = /^<([\w:.-]+)/.exec(linha.slice(col))?.[1];
    if (nome && fim >= 0 && linha[fim - 1] !== '/') {
      const fecha = linha.indexOf(`</${nome}>`, fim);
      if (fecha >= 0 && !linha.slice(fim + 1, fecha).includes('<')) fim = fecha + nome.length + 2;
    }
    t.focus();
    t.setSelectionRange(ini + col, ini + (fim >= 0 ? fim + 1 : linha.length));
    const estilo = getComputedStyle(t);
    const alturaLinha = parseFloat(estilo.lineHeight) || 20;
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${estilo.fontSize} ${estilo.fontFamily}`;
    const larguraChar = ctx.measureText('0').width || 7;
    t.scrollTop = Math.max(0, (e.linha - 1) * alturaLinha - t.clientHeight / 3);
    t.scrollLeft = Math.max(0, col * larguraChar - t.clientWidth / 3);
  }

  function formatar() {
    const aba = estado.ativa;
    if (!aba?.editando) return;
    try {
      const t = aba.painelEdicao.querySelector('textarea');
      const novo = formatarXml(t.value);
      if (novo === t.value) return;
      t.value = aba.rascunho = novo;
      marcarAlteracao(aba);
      validarRascunho(aba);
    } catch (err) {
      aviso(`Não deu para formatar: ${err.message}`, 'erro');
    }
  }

  function formatarXml(texto) {
    const doc = new DOMParser().parseFromString(texto, 'application/xml');
    const erro = doc.querySelector('parsererror');
    if (erro) throw new Error('o XML tem erro de sintaxe');
    const ser = new XMLSerializer();
    const escA = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const decl = (texto.match(/^﻿?\s*(<\?xml[^>]*\?>)/) || [])[1];
    const linhas = decl ? [decl] : [];
    const no = (n, ind) => {
      if (n.nodeType === 1) {
        const atributos = [...n.attributes].map(a => ` ${a.name}="${escA(a.value)}"`).join('');
        const filhos = [...n.childNodes].filter(c => !(c.nodeType === 3 && !c.nodeValue.trim()));
        if (!filhos.length) { linhas.push(`${ind}<${n.nodeName}${atributos}/>`); return; }
        if (filhos.every(c => c.nodeType === 3 || c.nodeType === 4)) {
          linhas.push(`${ind}<${n.nodeName}${atributos}>${filhos.map(c => ser.serializeToString(c)).join('')}</${n.nodeName}>`);
          return;
        }
        linhas.push(`${ind}<${n.nodeName}${atributos}>`);
        filhos.forEach(c => no(c, ind + '  '));
        linhas.push(`${ind}</${n.nodeName}>`);
      } else if (n.nodeType === 3) {
        linhas.push(ind + ser.serializeToString(document.createTextNode(n.nodeValue.trim())));
      } else {
        linhas.push(ind + ser.serializeToString(n));
      }
    };
    doc.childNodes.forEach(c => no(c, ''));
    return linhas.join('\r\n') + '\r\n';
  }

  // comoNovo: abre o "Salvar como" (com o mesmo nome e pasta sugeridos). Funciona também sem editar.
  // ignorarSchema: o usuário já viu os erros de schema e decidiu salvar assim mesmo.
  function salvarXml(comoNovo, ignorarSchema = false) {
    const aba = estado.ativa;
    if (!aba) return;
    const mudou = podeSalvar(aba);
    if (!comoNovo && !mudou) {
      if (aba.editando) aviso('Nenhuma alteração para salvar.');
      return;
    }
    // Sem edição, o "Salvar como" copia o arquivo original sem tocar em nenhum byte.
    const texto = mudou ? textoParaSalvar(aba) : null;
    if (alterada(aba) && /<(\w+:)?Signature[\s>]/.test(aba.texto) && !aba.avisouAssinatura) {
      if (!confirm('Este XML é assinado digitalmente. Qualquer alteração invalida a assinatura: ' +
                   'a SEFAZ e os sistemas que validam o arquivo vão recusá-lo.\n\nSalvar mesmo assim?')) return;
      aba.avisouAssinatura = true;
    }
    // O app confere sintaxe e schema antes de gravar e, se houver erro, pergunta (mensagem schemaAoSalvar).
    const msg = { tipo: 'salvarXml', aba: aba.id, caminho: aba.caminho, nome: aba.nome, texto, comoNovo: comoNovo || !aba.caminho, ignorarSchema };
    if (!enviar(msg)) baixarLocal(aba.nome, texto ?? aba.texto);
  }

  // Fora do app (teste no navegador): baixa o arquivo.
  function baixarLocal(nome, texto) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: 'application/xml' }));
    a.download = nome;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function ativar(aba) { estado.ativa = aba; atualizar(); }

  function proxima(passo) {
    if (estado.abas.length < 2) return;
    const i = estado.abas.indexOf(estado.ativa);
    ativar(estado.abas[(i + passo + estado.abas.length) % estado.abas.length]);
  }

  function renderAbas() {
    elAbas.replaceChildren(...estado.abas.map(aba => {
      const el = document.createElement('div');
      el.className = 'aba' + (aba === estado.ativa ? ' ativa' : '') + (alterada(aba) ? ' alterada' : '');
      el.dataset.id = aba.id;
      el.setAttribute('role', 'tab');
      el.title = aba.caminho || aba.nome;
      const selo = document.createElement('span');
      selo.className = 'selo ' + (aba.lista ? 'pasta' : aba.comparacao ? 'comparar' : aba.tipo === 'eventoNfse' ? 'evento' : aba.tipo || 'xml');
      selo.textContent = aba.info.sigla;
      const nome = document.createElement('span');
      nome.className = 'nome';
      nome.textContent = aba.nome;
      const x = document.createElement('button');
      x.className = 'fechar';
      x.title = 'Fechar (Ctrl+W)';
      x.textContent = '×';
      x.addEventListener('click', ev => { ev.stopPropagation(); fechar(aba); });
      el.append(selo, nome, x);
      el.addEventListener('mousedown', ev => { if (ev.button === 1) { ev.preventDefault(); fechar(aba); } });
      el.addEventListener('click', () => ativar(aba));
      return el;
    }));
    elAbas.querySelector('.ativa')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // ---------------- painéis ----------------
  function garantirPainel(aba, modo) {
    if (modo === 'doc') {
      if (!aba.painelDoc) {
        const p = document.createElement('div');
        p.className = 'painel painel-doc';
        try {
          p.innerHTML = Documentos.renderizar(aba.analise, aba.qr);
        } catch (err) {
          console.error(err);
          p.innerHTML = `<div class="xml-erro">Não foi possível montar o documento: ${Documentos.F.esc(err.message)}. Veja a aba XML.</div>`;
        }
        elConteudo.append(p);
        aba.painelDoc = p;
        aplicarEventos(aba);
      }
      return aba.painelDoc;
    }
    if (modo === 'edicao') {
      if (!aba.painelEdicao) {
        const p = document.createElement('div');
        p.className = 'painel painel-edicao';
        const nota = document.createElement('div');
        nota.className = 'edicao-aviso';
        nota.textContent = aba.tipo
          ? 'Editando o XML. “Formatar” é só para facilitar a leitura: ao salvar, o XML volta a ficar numa linha só, sem espaços entre as tags, como a SEFAZ exige. Alterar um XML assinado invalida a assinatura digital.'
          : 'Editando o XML. Alterar um XML assinado invalida a assinatura digital; use “Salvar como…” para manter o original.';
        const t = document.createElement('textarea');
        t.className = 'edicao-texto';
        t.spellcheck = false;
        t.wrap = 'off';
        t.value = aba.rascunho ?? aba.texto;
        t.addEventListener('input', () => { aba.rascunho = t.value; marcarAlteracao(aba); validarDepois(aba); });
        t.addEventListener('keydown', ev => {
          if (ev.key !== 'Tab' || ev.ctrlKey || ev.altKey || ev.metaKey) return;
          ev.preventDefault();
          document.execCommand('insertText', false, '\t'); // mantém o desfazer (Ctrl+Z)
        });
        p.append(nota, t);
        elConteudo.append(p);
        aba.painelEdicao = p;
      }
      return aba.painelEdicao;
    }
    if (!aba.painelXml) {
      const p = document.createElement('div');
      p.className = 'painel painel-xml';
      p.append(XmlView.criar(aba.texto, aba.analise.xml, aba.analise.erro));
      elConteudo.append(p);
      aba.painelXml = p;
    }
    return aba.painelXml;
  }

  function atualizar() {
    renderAbas();
    const aba = estado.ativa;
    elConteudo.querySelectorAll('.painel.visivel').forEach(p => p.classList.remove('visivel'));
    elVazio.hidden = !!aba;
    elFerr.hidden = !aba;

    renderSchema();
    if (!aba) {
      enviar({ tipo: 'titulo', texto: 'Visualizador XML Fiscal' });
      return;
    }
    document.body.classList.toggle('modo-lista', especial(aba));
    if (aba.comparacao) {
      elFerr.hidden = true;
      document.body.classList.remove('modo-xml');
      aba.painelComparacao.classList.add('visivel');
      enviar({ tipo: 'titulo', texto: `Comparação: ${aba.nome} — Visualizador XML Fiscal` });
      return;
    }
    if (aba.lista) {
      elFerr.hidden = true;
      document.body.classList.remove('modo-xml');
      aba.painelLista.classList.add('visivel');
      aba.lista.desenhar();
      enviar({ tipo: 'titulo', texto: `${aba.nome} (pasta) — Visualizador XML Fiscal` });
      return;
    }

    const editando = aba.modo === 'xml' && aba.editando;
    document.body.classList.toggle('modo-xml', aba.modo === 'xml');
    const painel = garantirPainel(aba, editando ? 'edicao' : aba.modo);
    painel.classList.add('visivel');
    aplicarZoom();
    if (aba.modo === 'xml' && !editando) XmlView.modoBruto(painel.firstElementChild, aba.bruto);

    $('#acoesEdicao').hidden = aba.modo !== 'xml';
    $('#btnEditar').hidden = editando;
    $('#btnFormatar').hidden = $('#btnDescartar').hidden = $('#btnSalvarXml').hidden = !editando;
    estadoBotoesEdicao(aba);

    const temDoc = !!aba.tipo;
    $('#btnModoDoc').textContent = aba.info.rotulo || 'Documento';
    $('#btnModoDoc').disabled = !temDoc;
    $('#btnModoDoc').title = temDoc ? '' : 'Este XML não é NF-e, NFC-e, CT-e, MDF-e, NFS-e nem evento';
    $('#btnModoDoc').classList.toggle('ativo', aba.modo === 'doc');
    $('#btnModoXml').classList.toggle('ativo', aba.modo === 'xml');
    $('#resumo').textContent = aba.info.resumo || '';
    $('#resumo').title = aba.info.resumo || '';
    $('#acoesXml').hidden = aba.modo !== 'xml' || editando || !!aba.analise.erro;
    $('#chkBruto').checked = aba.bruto;
    $('#btnCopiarChave').hidden = !aba.info.chave;
    $('#btnPdf').disabled = $('#btnImprimir').disabled = false;

    enviar({ tipo: 'titulo', texto: `${aba.nome} — Visualizador XML Fiscal` });
  }

  // ---------------- zoom ----------------
  // Documento: 'ajustar' (cabe na largura da janela, até 100%) ou um número fixo.
  // XML: número fixo. Fica guardado entre aberturas do app.
  const ZOOM_MIN = 0.5, ZOOM_MAX = 3;
  estado.zoom = (() => {
    try { return { doc: 'ajustar', xml: 1, ...JSON.parse(localStorage.getItem('zoom') || '{}') }; }
    catch { return { doc: 'ajustar', xml: 1 }; }
  })();
  estado.zoomEfetivo = 1;

  function ajustarFolha(painel, zoom) {
    const folha = painel.querySelector('.folha');
    if (!folha) return 1;
    folha.style.zoom = '';
    const caber = Math.min(1, (painel.clientWidth - 24) / folha.offsetWidth);
    const escala = zoom === 'ajustar' ? caber : zoom;
    if (escala !== 1) folha.style.zoom = escala.toFixed(3);
    return escala;
  }

  function aplicarZoom() {
    const aba = estado.ativa;
    if (!aba || especial(aba)) return;
    let efetivo;
    if (aba.modo === 'doc') {
      efetivo = aba.painelDoc ? ajustarFolha(aba.painelDoc, estado.zoom.doc) : 1;
    } else {
      efetivo = estado.zoom.xml;
      const conteudo = aba.editando ? aba.painelEdicao?.querySelector('textarea') : aba.painelXml?.firstElementChild;
      if (conteudo) conteudo.style.zoom = efetivo === 1 ? '' : String(efetivo);
    }
    estado.zoomEfetivo = efetivo;
    const valor = $('#btnZoomValor');
    valor.textContent = `${Math.round(efetivo * 100)}%`;
    const ajuste = aba.modo === 'doc' && estado.zoom.doc === 'ajustar';
    valor.classList.toggle('ajuste', ajuste);
    valor.title = ajuste
      ? 'Ajustado à janela. Use + e − para zoom fixo.'
      : (aba.modo === 'doc' ? 'Clique para ajustar à janela (Ctrl+0)' : 'Clique para voltar a 100% (Ctrl+0)');
  }

  // passo: +1 aumenta, -1 diminui, 0 volta ao padrão (ajustar no documento, 100% no XML)
  function mudarZoom(passo) {
    const aba = estado.ativa;
    if (!aba || especial(aba)) return;
    const modo = aba.modo;
    if (passo === 0) {
      estado.zoom[modo] = modo === 'doc' ? 'ajustar' : 1;
    } else {
      const atual = estado.zoomEfetivo;
      const base = passo > 0 ? Math.floor(atual * 10 + 1e-6) : Math.ceil(atual * 10 - 1e-6);
      const novo = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, (base + passo) / 10));
      estado.zoom[modo] = Math.round(novo * 100) / 100;
    }
    try { localStorage.setItem('zoom', JSON.stringify(estado.zoom)); } catch { /* sem armazenamento */ }
    aplicarZoom();
  }

  let quadroAjuste = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(quadroAjuste);
    quadroAjuste = requestAnimationFrame(aplicarZoom);
  });

  // Ctrl + roda do mouse
  document.addEventListener('wheel', ev => {
    if (!ev.ctrlKey || !estado.ativa) return;
    ev.preventDefault();
    mudarZoom(ev.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  function mudarModo(modo) {
    const aba = estado.ativa;
    if (!aba || especial(aba)) return;
    if (modo === 'doc' && !aba.tipo) { aviso('Este XML não é um documento fiscal reconhecido; só a visualização XML está disponível.'); return; }
    aba.modo = modo;
    atualizar();
  }

  const alternar = () => estado.ativa && mudarModo(estado.ativa.modo === 'doc' ? 'xml' : 'doc');

  // ---------------- impressão e PDF ----------------
  function prepararImpressao() {
    const aba = estado.ativa;
    if (!aba || especial(aba)) return null;
    // Imprime sempre o documento (DANFE/DACTE); se não houver, imprime o XML.
    const p = garantirPainel(aba, aba.tipo ? 'doc' : 'xml');
    document.body.classList.add('imprimindo');
    p.classList.add('alvo-impressao');
    return aba;
  }

  function fimImpressao() {
    document.body.classList.remove('imprimindo');
    document.querySelectorAll('.alvo-impressao').forEach(el => el.classList.remove('alvo-impressao'));
  }
  window.addEventListener('afterprint', fimImpressao);

  const doisQuadros = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  function imprimir() {
    if (!prepararImpressao()) return;
    window.print();
  }

  async function salvarPdf() {
    const aba = prepararImpressao();
    if (!aba) return;
    await doisQuadros();
    if (!enviar({ tipo: 'pdf', nome: aba.nome.replace(/\.xml$/i, '') + '.pdf', caminhoXml: aba.caminho })) {
      window.print(); // fora do app: usa a impressão do navegador
    }
  }

  async function exportar(doc) {
    estado.exportando = true;
    const aba = abrirDocumento(doc);
    await doisQuadros();
    // Conversão pela linha de comando (e testes): documento que não montou não vira PDF "com sucesso".
    const falha = aba.painelDoc?.querySelector('.xml-erro');
    if (aba.tipo && falha) { enviar({ tipo: 'exportarFalhou', texto: falha.textContent }); return; }
    await new Promise(r => setTimeout(r, 150)); // imagens (QR) carregarem
    salvarPdf();
  }

  // ---------------- PDFs em lote ----------------
  // O app manda um documento por vez; a página monta fora da tela (só aparece na impressão) e avisa quando está pronta.
  const Lote = (() => {
    let painel = null;
    const el = () => $('#lote');
    function limpar() {
      painel?.remove(); painel = null;
      document.body.classList.remove('imprimindo');
    }
    return {
      inicio(m) {
        el().hidden = false;
        $('#loteTitulo').textContent = `Gerando ${m.total} PDF${m.total > 1 ? 's' : ''}…`;
        $('#loteBarra').style.width = '0%';
        $('#loteAtual').textContent = '';
        $('#loteCancelar').disabled = false;
      },
      async montar(doc, textoMarca) {
        limpar();
        try {
          const an = Documentos.analisar(doc.texto);
          painel = document.createElement('div');
          painel.className = 'painel painel-doc alvo-impressao';
          painel.innerHTML = an.tipo ? Documentos.renderizar(an, doc.qr) : '';
          if (textoMarca) {
            const marca = document.createElement('div');
            marca.className = 'marca-dagua marca-cancelada';
            marca.textContent = textoMarca;
            painel.querySelector('.folha')?.prepend(marca);
          }
          if (!an.tipo) painel.append(XmlView.criar(doc.texto, an.xml, an.erro));
          elConteudo.append(painel);
          document.body.classList.add('imprimindo');
          await Promise.all([...painel.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
          await doisQuadros();
          enviar({ tipo: 'loteRenderizado', ok: true });
        } catch (err) {
          console.error(err);
          enviar({ tipo: 'loteRenderizado', ok: false });
        }
      },
      // PDF único: cada documento é acrescentado ao mesmo painel; o app imprime uma vez só no fim.
      async acrescentar(doc, textoMarca, primeiro) {
        if (primeiro) {
          limpar();
          painel = document.createElement('div');
          painel.className = 'painel painel-doc alvo-impressao lote-unico';
          elConteudo.append(painel);
          document.body.classList.add('imprimindo');
        }
        try {
          const an = Documentos.analisar(doc.texto);
          if (!an.tipo) throw new Error('não é documento fiscal');
          const bloco = document.createElement('div');
          bloco.className = 'doc-lote';
          bloco.innerHTML = Documentos.renderizar(an, doc.qr);
          if (textoMarca) {
            const marca = document.createElement('div');
            marca.className = 'marca-dagua marca-cancelada';
            marca.textContent = textoMarca;
            bloco.querySelector('.folha')?.prepend(marca);
          }
          painel.append(bloco);
          await Promise.all([...bloco.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
          enviar({ tipo: 'loteRenderizado', ok: true });
        } catch (err) {
          console.error(err);
          enviar({ tipo: 'loteRenderizado', ok: false });
        }
      },
      async antesDeGravar() {
        $('#loteTitulo').textContent = 'Gravando o PDF…';
        await doisQuadros();
        enviar({ tipo: 'loteRenderizado', ok: true });
      },
      progresso(m) {
        $('#loteBarra').style.width = `${Math.round(m.feitos * 100 / m.total)}%`;
        $('#loteAtual').textContent = `${m.feitos} de ${m.total} · ${m.atual}`;
      },
      fimUnico(m) {
        limpar();
        el().hidden = true;
        if (m.cancelado) { aviso('PDF cancelado.'); return; }
        if (!m.ok) { aviso(`Não foi possível gravar o PDF.${m.erros.length ? ' ' + m.erros.slice(0, 3).map(e => `${e.rel}: ${e.erro}`).join('; ') : ''}`, 'erro'); return; }
        const texto = `PDF salvo: ${m.nome} (${m.documentos} documento${m.documentos === 1 ? '' : 's'})`
          + (m.erros.length ? `. ${m.erros.length} ficaram de fora: ${m.erros.slice(0, 3).map(e => `${e.rel}: ${e.erro}`).join('; ')}${m.erros.length > 3 ? '…' : ''}` : '.');
        aviso(texto, m.erros.length ? 'erro' : 'ok', [
          { rotulo: 'Abrir', acao: () => enviar({ tipo: 'abrirExterno', caminho: m.caminho }) },
          { rotulo: 'Mostrar na pasta', acao: () => enviar({ tipo: 'mostrarNaPasta', caminho: m.caminho }) },
        ]);
      },
      fim(m) {
        limpar();
        el().hidden = true;
        const partes = [`${m.gerados} PDF${m.gerados === 1 ? '' : 's'} gerado${m.gerados === 1 ? '' : 's'}`];
        if (m.existentes) partes.push(`${m.existentes} já existia${m.existentes === 1 ? '' : 'm'} (mantido${m.existentes === 1 ? '' : 's'})`);
        if (m.erros.length) partes.push(`${m.erros.length} com erro`);
        if (m.cancelado) partes.push('cancelado');
        const texto = partes.join(', ') + '.' +
          (m.erros.length ? ` ${m.erros.slice(0, 3).map(e => `${e.rel}: ${e.erro}`).join('; ')}${m.erros.length > 3 ? '…' : ''}` : '');
        aviso(texto, m.erros.length ? 'erro' : 'ok', [
          { rotulo: 'Abrir pasta', acao: () => enviar({ tipo: 'abrirPastaExplorer', caminho: m.pasta }) },
        ]);
      },
    };
  })();
  $('#loteCancelar').addEventListener('click', () => {
    $('#loteCancelar').disabled = true;
    $('#loteTitulo').textContent = 'Cancelando…';
    enviar({ tipo: 'cancelarLote' });
  });

  // ---------------- cópia ----------------
  async function copiar(texto, rotulo) {
    try {
      await navigator.clipboard.writeText(texto);
      aviso(`${rotulo} copiad${rotulo.endsWith('a') ? 'a' : 'o'}.`, 'ok');
    } catch {
      aviso('Não foi possível copiar.', 'erro');
    }
  }

  // ---------------- atualização automática (pasta de rede) ----------------
  const Atualizacao = (() => {
    let el = null;
    function atualizar() {
      const alteradas = estado.abas.filter(alterada).length;
      if (alteradas && !confirm(alteradas === 1
        ? 'Há um XML editado e não salvo. Atualizar assim mesmo e descartar a alteração?'
        : `Há ${alteradas} XMLs editados e não salvos. Atualizar assim mesmo e descartar as alterações?`)) return false;
      const arquivos = estado.abas.map(a => a.caminho).filter(Boolean);
      el = aviso('Baixando a versão nova… 0%', 'info', [], { fixo: true });
      enviar({ tipo: 'atualizar', arquivos });
      return true;
    }
    return {
      disponivel(m) {
        aviso(`Nova versão ${m.versao} disponível (você está na ${m.atual}). O app fecha e abre de novo com os mesmos XMLs.`, 'info', [
          { rotulo: 'Atualizar agora', acao: atualizar },
          { rotulo: 'Depois', acao: () => {} },
        ], { fixo: true });
        $('#menuVersao').textContent += ` · versão ${m.versao} disponível`;
      },
      progresso(pct) {
        if (el) el.querySelector('span').textContent = pct >= 100 ? 'Instalando a versão nova…' : `Baixando a versão nova… ${pct}%`;
      },
      erro(texto) {
        el?.remove(); el = null;
        aviso(`Não foi possível atualizar: ${texto}`, 'erro');
      },
    };
  })();

  // ---------------- novidades da versão ----------------
  // A janela (#novidades no index.html) aparece uma vez na primeira abertura de cada versão "maior.menor"
  // que tenha novidades escritas (NOVIDADES_DE). Ao mudar o texto para uma versão nova, troque também esta constante.
  const Novidades = (() => {
    const NOVIDADES_DE = '1.3';
    const el = $('#novidades');
    const abrir = () => { el.hidden = false; $('#novOk').focus(); };
    const fechar = () => {
      el.hidden = true;
      try { localStorage.setItem('novidadesVistas', NOVIDADES_DE); } catch { }
    };
    $('#novOk').addEventListener('click', fechar);
    el.addEventListener('click', ev => { if (ev.target === el) fechar(); });
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !el.hidden) { ev.stopPropagation(); fechar(); } }, true);
    $('#mnNovidades').addEventListener('click', () => { fecharMenu(); abrir(); });
    return {
      aoAbrir(versao) {
        if (!versao.startsWith(NOVIDADES_DE + '.')) return;
        let vistas = null;
        try { vistas = localStorage.getItem('novidadesVistas'); } catch { }
        if (vistas === NOVIDADES_DE) return;
        // Espera o primeiro documento aparecer; na conversão pela linha de comando (--pdf) não mostra nada.
        setTimeout(() => { if (!estado.exportando) abrir(); }, 700);
      },
    };
  })();

  // ---------------- avisos ----------------
  // acao() que devolve false mantém o aviso aberto; fixo: não some sozinho.
  function aviso(texto, nivel = 'info', acoes = [], opcoes = {}) {
    const el = document.createElement('div');
    el.className = `aviso ${nivel}`;
    const t = document.createElement('span');
    t.textContent = texto;
    el.append(t);
    for (const a of acoes) {
      const b = document.createElement('button');
      b.textContent = a.rotulo;
      b.addEventListener('click', () => { if (a.acao() !== false) el.remove(); });
      el.append(b);
    }
    const x = document.createElement('button');
    x.className = 'x';
    x.textContent = '×';
    x.addEventListener('click', () => el.remove());
    el.append(x);
    $('#avisos').append(el);
    if (!opcoes.fixo) setTimeout(() => el.remove(), acoes.length ? 12000 : 5000);
    return el;
  }

  // ---------------- abrir arquivos ----------------
  function abrirDialogo() {
    if (enviar({ tipo: 'abrirDialogo' })) return;
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.xml'; inp.multiple = true;   // fora do app (navegador): só XML; .zip só no app
    inp.onchange = () => lerArquivosLocais(inp.files);
    inp.click();
  }

  function lerArquivosLocais(arquivos) {
    for (const f of arquivos) f.text().then(texto => abrirDocumento({ nome: f.name, texto, caminho: null }));
  }

  let profundidadeArraste = 0;
  document.addEventListener('dragenter', ev => {
    if (![...(ev.dataTransfer?.types || [])].includes('Files')) return;
    profundidadeArraste++;
    $('#soltar').hidden = false;
  });
  document.addEventListener('dragleave', () => {
    profundidadeArraste = Math.max(0, profundidadeArraste - 1);
    if (!profundidadeArraste) $('#soltar').hidden = true;
  });
  document.addEventListener('dragover', ev => ev.preventDefault());
  document.addEventListener('drop', ev => {
    ev.preventDefault();
    profundidadeArraste = 0;
    $('#soltar').hidden = true;
    const arquivos = ev.dataTransfer?.files;
    if (!arquivos || !arquivos.length) return;
    if (!enviar({ tipo: 'abrirArquivos' }, arquivos)) lerArquivosLocais(arquivos);
  });

  // ---------------- botões e atalhos ----------------
  $('#btnAbrir').addEventListener('click', abrirDialogo);
  $('#btnAbrirVazio').addEventListener('click', abrirDialogo);
  const definirPadrao = ev => {
    ev?.preventDefault();
    fecharMenu();
    if (!enviar({ tipo: 'definirPadrao' })) aviso('Disponível só no aplicativo instalado.');
  };

  // ---------------- barra de título (janela sem moldura) ----------------
  const elMenu = $('#menu');
  function fecharMenu() { elMenu.hidden = true; }
  $('#btnMenu').addEventListener('click', () => { elMenu.hidden = !elMenu.hidden; });
  $('#mnAbrir').addEventListener('click', () => { fecharMenu(); abrirDialogo(); });
  $('#mnAbrirPasta').addEventListener('click', abrirPasta);
  $('#btnAbrirPastaVazio').addEventListener('click', abrirPasta);
  document.addEventListener('mousedown', ev => { if (!ev.target.closest('.menu-caixa')) fecharMenu(); });
  window.addEventListener('blur', fecharMenu);

  if (!ponte) $('#controlesJanela').hidden = true; // no navegador a janela já tem barra própria
  $('#btnMinimizar').addEventListener('click', () => enviar({ tipo: 'minimizar' }));
  $('#btnMaximizar').addEventListener('click', () => enviar({ tipo: 'maximizar' }));
  $('#btnFecharJanela').addEventListener('click', () => enviar({ tipo: 'fechar' }));

  // Arrastar a janela pelas partes vazias da barra; duplo clique maximiza/restaura.
  // (O dblclick do navegador não chega: o Windows assume o mouse ao começar o arraste.)
  // Maximizada, o arraste só começa quando o mouse anda alguns pixels; senão o Windows "come" o segundo clique.
  let ultimoClique = { t: 0, x: 0, y: 0 }, arrastePendente = null;
  $('#barra').addEventListener('mousedown', ev => {
    if (ev.button !== 0) return;
    if (!ev.target.matches('#barra, .arrastar, .marca, #abas')) return;
    const agora = performance.now();
    const duplo = agora - ultimoClique.t < 450 && Math.abs(ev.screenX - ultimoClique.x) < 5 && Math.abs(ev.screenY - ultimoClique.y) < 5;
    ultimoClique = duplo ? { t: 0, x: 0, y: 0 } : { t: agora, x: ev.screenX, y: ev.screenY };
    ev.preventDefault();
    arrastePendente = null;
    if (duplo) enviar({ tipo: 'maximizar' });
    else if (estado.maximizada) arrastePendente = { x: ev.screenX, y: ev.screenY };
    else enviar({ tipo: 'arrastar' });
  });
  document.addEventListener('mousemove', ev => {
    if (!arrastePendente) return;
    if (!(ev.buttons & 1)) { arrastePendente = null; return; }
    if (Math.abs(ev.screenX - arrastePendente.x) + Math.abs(ev.screenY - arrastePendente.y) < 5) return;
    arrastePendente = null;
    enviar({ tipo: 'arrastar' });
  });
  document.addEventListener('mouseup', () => { arrastePendente = null; });
  $('#btnPadrao').addEventListener('click', definirPadrao);
  $('#lnkPadrao').addEventListener('click', definirPadrao);
  $('#btnModoDoc').addEventListener('click', () => mudarModo('doc'));
  $('#btnModoXml').addEventListener('click', () => mudarModo('xml'));
  $('#btnZoomMais').addEventListener('click', () => mudarZoom(1));
  $('#btnZoomMenos').addEventListener('click', () => mudarZoom(-1));
  $('#btnZoomValor').addEventListener('click', () => mudarZoom(0));
  $('#btnImprimir').addEventListener('click', imprimir);
  $('#btnComparar').addEventListener('click', ev => { ev.stopPropagation(); elComparar.hidden ? abrirEscolhaComparar() : (elComparar.hidden = true); });
  elComparar.addEventListener('click', ev => ev.stopPropagation());
  document.addEventListener('click', () => { elComparar.hidden = true; });
  $('#btnPdf').addEventListener('click', salvarPdf);
  $('#btnCopiar').addEventListener('click', () => estado.ativa && copiar(estado.ativa.texto, 'XML'));
  $('#btnCopiarChave').addEventListener('click', () => estado.ativa?.info.chave && copiar(estado.ativa.info.chave, 'Chave'));
  $('#btnExpandir').addEventListener('click', () => estado.ativa?.painelXml && XmlView.expandirTudo(estado.ativa.painelXml));
  $('#btnRecolher').addEventListener('click', () => estado.ativa?.painelXml && XmlView.recolherTudo(estado.ativa.painelXml));
  $('#btnEditar').addEventListener('click', editar);
  $('#btnSchema').addEventListener('click', () => {
    const v = estado.ativa?.validacao;
    if (!v || (v.situacao !== 'invalido' && v.situacao !== 'malformado')) return;
    estado.painelSchemaAberto = !estado.painelSchemaAberto || $('#painelSchema').hidden;
    renderSchema();
  });
  $('#btnEventos').addEventListener('click', () => {
    const aba = estado.ativa;
    if (!aba?.tipo) return;
    if (aba.modo !== 'doc') mudarModo('doc');
    aba.painelDoc?.scrollTo({ top: 0, behavior: 'smooth' });
  });
  $('#btnFecharSchema').addEventListener('click', () => { estado.painelSchemaAberto = false; renderSchema(); });
  $('#btnAssinatura').addEventListener('click', ev => {
    ev.stopPropagation();
    const p = $('#painelAssinatura');
    p.hidden = !p.hidden;
    renderAssinatura();
  });
  $('#painelAssinatura').addEventListener('click', ev => ev.stopPropagation());
  document.addEventListener('click', () => { $('#painelAssinatura').hidden = true; });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') $('#painelAssinatura').hidden = true; });
  $('#btnFormatar').addEventListener('click', formatar);
  $('#btnDescartar').addEventListener('click', sairDaEdicao);
  $('#btnSalvarXml').addEventListener('click', () => salvarXml(false));
  $('#btnSalvarComo').addEventListener('click', () => salvarXml(true));
  $('#chkBruto').addEventListener('change', ev => {
    if (!estado.ativa) return;
    estado.ativa.bruto = ev.target.checked;
    atualizar();
  });

  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && !elMenu.hidden) { fecharMenu(); return; }
    const ctrl = ev.ctrlKey || ev.metaKey;
    if (!ctrl) return;
    const k = ev.key.toLowerCase();
    let ok = true;
    if (k === 'e') alternar();
    else if (k === '1') mudarModo('doc');
    else if (k === '2') mudarModo('xml');
    else if (k === 'o' && ev.shiftKey) abrirPasta();
    else if (k === 'o') abrirDialogo();
    else if (k === 'f' && estado.ativa?.lista) estado.ativa.lista.focarBusca();
    else if (especial(estado.ativa) && ['e', '1', '2', 'p', 's', '+', '=', '-', '_', '0'].includes(k)) { /* não se aplica à pasta */ }
    else if (k === 'w') { if (estado.ativa) fechar(estado.ativa); }
    else if (k === '+' || k === '=') mudarZoom(1);
    else if (k === '-' || k === '_') mudarZoom(-1);
    else if (k === '0') mudarZoom(0);
    else if (k === 'p') imprimir();
    else if (k === 's' && ev.shiftKey) salvarXml(true);
    else if (k === 's') { if (estado.ativa?.editando && estado.ativa.modo === 'xml') salvarXml(false); else salvarPdf(); }
    else if (ev.key === 'Tab') proxima(ev.shiftKey ? -1 : 1);
    else ok = false;
    if (ok) ev.preventDefault();
  });

  atualizar();
  enviar({ tipo: 'pronto' });
})();

// Aba "Pasta": todos os XMLs de uma pasta numa tabela com busca, filtros, ordenação, totais e exportação para Excel.
// As linhas vêm do app (C#) em lotes; a lista é virtual (só as linhas visíveis existem no DOM).
window.ListaPasta = (() => {
  const F = Documentos.F;
  const ALTURA = 30;

  const COLUNAS = [
    { id: 'tipo', titulo: 'Tipo', largura: '92px' },
    { id: 'serie', titulo: 'Série', largura: '52px', num: true },
    { id: 'numero', titulo: 'Número', largura: '96px', num: true },
    { id: 'emissao', titulo: 'Emissão', largura: '128px' },
    { id: 'emitente', titulo: 'Emitente', largura: 'minmax(160px, 1.3fr)' },
    { id: 'destinatario', titulo: 'Destinatário / Evento', largura: 'minmax(160px, 1.3fr)' },
    { id: 'uf', titulo: 'UF', largura: '44px' },
    { id: 'valor', titulo: 'Valor (R$)', largura: '110px', num: true },
    { id: 'situacao', titulo: 'Situação', largura: '170px' },
    { id: 'arquivo', titulo: 'Arquivo', largura: 'minmax(120px, 0.8fr)' },
  ];
  const GRADE = COLUNAS.map(c => c.largura).join(' ');

  const TP_EVENTO = { '110111': 'Cancelamento', '110110': 'Carta de correção', '110112': 'Cancelamento por substituição', '101101': 'Cancelamento', '105102': 'Cancelamento por substituição' };
  const registrado = ev => !ev.cStat || ['135', '136', '155'].includes(ev.cStat);
  const digitos = s => String(s || '').replace(/\D/g, '');
  // Número e série da nota a partir da chave (posições fixas: série 23-25, número 26-34).
  // Chave de 44 (NF-e/CT-e/MDF-e) ou 50 dígitos (NFS-e: município 7 + amb. 1 + tipo 1 + inscrição 14 + número 13…).
  const daChave = ch => (ch && ch.length === 44 ? { serie: String(+ch.slice(22, 25)), numero: String(+ch.slice(25, 34)) }
    : ch && ch.length === 50 ? { numero: String(+ch.slice(23, 36)) } : {});

  function criar(aba, api) {
    const L = aba.lista;
    Object.assign(L, {
      linhas: [], porChave: new Map(), filtradas: [], sel: -1, lidos: 0, total: null, alvo: null, restantes: 0, concluido: false,
      // Eventos achados entre os XMLs ainda não carregados (ligados às notas, mas não aparecem como linhas).
      extras: new Map(), carregados: new Set(), eventosExtras: null,
      filtro: { texto: '', tipo: '', situacao: '', de: '', ate: '' }, ordem: { col: 'emissao', dir: 1 },
    });

    const p = document.createElement('div');
    p.className = 'painel painel-pasta';
    p.innerHTML = `
      <div class="pasta-barra">
        <input type="search" class="pasta-busca" placeholder="Buscar número, chave, CNPJ, nome…" title="Busca em número, chave, CNPJ/CPF, nomes, natureza e arquivo (Ctrl+F)">
        <select class="pasta-tipo" title="Tipo de documento">
          <option value="">Todos os tipos</option><option value="NF-e">NF-e</option><option value="NFC-e">NFC-e</option>
          <option value="CT-e">CT-e / CT-e OS</option><option value="MDF-e">MDF-e</option><option value="NFS-e">NFS-e</option><option value="Evento">Eventos</option><option value="Outro">Outros XMLs</option>
        </select>
        <select class="pasta-situacao" title="Situação">
          <option value="">Todas as situações</option><option>Autorizada</option><option>Cancelada</option><option>Encerrado</option><option>Substituída</option>
          <option value="Denegada">Denegada / rejeitada</option><option>Sem protocolo</option>
        </select>
        <label class="pasta-periodo" title="Período de emissão">De <input type="date" class="pasta-de"> até <input type="date" class="pasta-ate"></label>
        <label class="chk" title="Incluir os XMLs das subpastas"><input type="checkbox" class="pasta-sub"> Subpastas</label>
        <button class="btn pasta-recarregar" title="Ler a pasta de novo">↻</button>
        <span class="selo-caixa">
          <button class="btn pasta-pdfs" title="Gerar o PDF (DANFE/DACTE/DAMDFE/DANFSe) dos documentos da lista filtrada">PDFs ▾</button>
          <div class="pasta-menu-pdf" role="menu" hidden>
            <button role="menuitem" data-pdf="separados"><b>Um PDF por documento</b><span>Numa pasta, com o nome de cada XML</span></button>
            <button role="menuitem" data-pdf="unico"><b>Todos num PDF só</b><span>Um arquivo, cada documento começando numa página</span></button>
          </div>
        </span>
        <button class="btn primario pasta-excel" title="Exportar a lista filtrada para Excel (com uma aba Itens: os produtos de cada NF-e/NFC-e)">Excel</button>
      </div>
      <div class="pasta-cab" style="grid-template-columns:${GRADE}">
        ${COLUNAS.map(c => `<button data-col="${c.id}" class="${c.num ? 'num' : ''}">${c.titulo}<span class="seta"></span></button>`).join('')}
      </div>
      <div class="pasta-rolagem" tabindex="0"><div class="pasta-altura"><div class="pasta-linhas"></div></div>
        <div class="pasta-vazia" hidden></div></div>
      <div class="pasta-mais" hidden>
        <span class="pasta-mais-texto"></span>
        <button class="btn primario" data-buscar hidden></button>
        <button class="btn primario" data-mais="100">Carregar mais 100</button>
        <button class="btn" data-mais="todos">Carregar todos</button>
      </div>
      <div class="pasta-rodape"><span class="pasta-contagem"></span><span class="pasta-soma"></span><span class="pasta-progresso"></span></div>`;

    const q = s => p.querySelector(s);
    const rolagem = q('.pasta-rolagem'), altura = q('.pasta-altura'), corpo = q('.pasta-linhas');
    q('.pasta-sub').checked = L.subpastas;

    let espera = 0;
    const refiltrar = () => { clearTimeout(espera); espera = setTimeout(() => { filtrar(L); desenhar(); }, 120); };
    q('.pasta-busca').addEventListener('input', ev => { L.filtro.texto = ev.target.value; refiltrar(); });
    q('.pasta-tipo').addEventListener('change', ev => { L.filtro.tipo = ev.target.value; refiltrar(); });
    q('.pasta-situacao').addEventListener('change', ev => { L.filtro.situacao = ev.target.value; refiltrar(); });
    q('.pasta-de').addEventListener('change', ev => { L.filtro.de = ev.target.value; refiltrar(); });
    q('.pasta-ate').addEventListener('change', ev => { L.filtro.ate = ev.target.value; refiltrar(); });
    q('.pasta-sub').addEventListener('change', ev => { L.subpastas = ev.target.checked; api.recarregar(); });
    q('.pasta-recarregar').addEventListener('click', () => api.recarregar());
    q('.pasta-excel').addEventListener('click', () => exportar(L, api));
    const menuPdf = q('.pasta-menu-pdf');
    q('.pasta-pdfs').addEventListener('click', ev => { ev.stopPropagation(); menuPdf.hidden = !menuPdf.hidden; });
    document.addEventListener('click', ev => { if (!ev.target.closest('.pasta-menu-pdf')) menuPdf.hidden = true; });
    menuPdf.addEventListener('click', ev => {
      const b = ev.target.closest('[data-pdf]');
      if (!b) return;
      menuPdf.hidden = true;
      const docs = L.filtradas.filter(l => l.tipo !== 'Outro XML' && l.tipo !== 'Ilegível');
      if (!docs.length) { api.aviso('Nenhum documento fiscal na lista filtrada.'); return; }
      const arquivos = docs.map(l => ({ arquivo: l.arquivo, rel: l.rel, marca: marcaPdf(L, l) }));
      const msg = b.dataset.pdf === 'unico'
        ? { tipo: 'pdfUnico', pasta: L.pasta, nome: `${L.nome}.pdf`.replace(/[\\/:*?"<>|]/g, '_'), arquivos }
        : { tipo: 'pdfLote', pasta: L.pasta, arquivos };
      if (!api.enviar(msg)) api.aviso('Disponível só no aplicativo.');
    });
    q('.pasta-mais').addEventListener('click', ev => {
      if (ev.target.closest('[data-buscar]') && L.concluido && L.filtro.texto.trim()) {
        L.concluido = false;
        L.buscando = { texto: L.filtro.texto.trim(), arquivos: L.restantes };
        rodape();
        api.enviar({ tipo: 'pastaBuscar', id: L.id, texto: L.buscando.texto });
        return;
      }
      const b = ev.target.closest('[data-mais]');
      if (!b || !L.concluido) return;
      L.concluido = false; // trava os botões até o app responder
      rodape();
      api.enviar({ tipo: 'pastaMais', id: L.id, quantos: b.dataset.mais === 'todos' ? null : +b.dataset.mais });
    });
    q('.pasta-cab').addEventListener('click', ev => {
      const col = ev.target.closest('button')?.dataset.col;
      if (!col) return;
      L.ordem = L.ordem.col === col ? { col, dir: -L.ordem.dir } : { col, dir: 1 };
      filtrar(L); desenhar();
    });

    rolagem.addEventListener('scroll', () => desenharVisiveis());
    new ResizeObserver(() => desenharVisiveis()).observe(rolagem);
    // Seleção e abertura no mousedown (ev.detail = contagem de cliques do Windows), não em click/dblclick:
    // as linhas são redesenhadas enquanto os lotes chegam (eventos procurados em pastas grandes), e se a linha
    // é trocada entre apertar e soltar o botão o navegador não dispara click nem dblclick.
    corpo.addEventListener('mousedown', ev => {
      if (ev.button !== 0) return;
      const el = ev.target.closest('.pasta-linha');
      if (!el) return;
      const i = +el.dataset.i;
      if (ev.detail >= 2) { ev.preventDefault(); api.abrir(L.filtradas[i]); return; }
      L.sel = i; desenharVisiveis();
      setTimeout(() => rolagem.focus({ preventScroll: true }));
    });
    rolagem.addEventListener('keydown', ev => {
      const n = L.filtradas.length;
      if (!n) return;
      const pagina = Math.max(1, Math.floor(rolagem.clientHeight / ALTURA) - 1);
      const passos = { ArrowDown: 1, ArrowUp: -1, PageDown: pagina, PageUp: -pagina, Home: -n, End: n };
      if (ev.key === 'Enter' && L.sel >= 0) { api.abrir(L.filtradas[L.sel]); ev.preventDefault(); return; }
      if (!(ev.key in passos)) return;
      ev.preventDefault();
      L.sel = Math.min(n - 1, Math.max(0, (L.sel < 0 ? 0 : L.sel) + passos[ev.key]));
      const topo = L.sel * ALTURA;
      if (topo < rolagem.scrollTop) rolagem.scrollTop = topo;
      else if (topo + ALTURA > rolagem.scrollTop + rolagem.clientHeight) rolagem.scrollTop = topo + ALTURA - rolagem.clientHeight;
      desenharVisiveis();
    });

    function desenhar() {
      altura.style.height = `${L.filtradas.length * ALTURA}px`;
      p.querySelectorAll('.pasta-cab button').forEach(b => {
        b.querySelector('.seta').textContent = b.dataset.col === L.ordem.col ? (L.ordem.dir > 0 ? ' ▲' : ' ▼') : '';
      });
      const vazia = q('.pasta-vazia');
      vazia.hidden = L.filtradas.length > 0 || (!L.concluido && !L.linhas.length);
      vazia.textContent = !L.linhas.length ? 'Nenhum XML nesta pasta.'
        : L.restantes && L.filtro.texto.trim() ? 'Nenhum documento carregado com esses filtros. Use “Procurar” abaixo para buscar nos XMLs ainda não carregados.'
        : 'Nenhum documento com esses filtros.';
      desenharVisiveis();
      rodape();
    }

    let ultimoHtml = null;
    function desenharVisiveis() {
      const ini = Math.max(0, Math.floor(rolagem.scrollTop / ALTURA) - 5);
      const fim = Math.min(L.filtradas.length, Math.ceil((rolagem.scrollTop + rolagem.clientHeight) / ALTURA) + 5);
      corpo.style.transform = `translateY(${ini * ALTURA}px)`;
      let html = '';
      for (let i = ini; i < fim; i++) html += linhaHtml(L, L.filtradas[i], i);
      if (html !== ultimoHtml) { corpo.innerHTML = html; ultimoHtml = html; }   // não troca linhas iguais
    }

    function rodape() {
      const docs = L.filtradas.filter(l => !l.evento && l.tipo !== 'Outro XML' && l.tipo !== 'Ilegível');
      const somaveis = docs.filter(l => situacaoEfetiva(L, l) === 'Autorizada' && l.valor != null);
      const soma = somaveis.reduce((s, l) => s + l.valor, 0);
      q('.pasta-contagem').textContent = L.filtradas.length === L.linhas.length
        ? `${L.linhas.length.toLocaleString('pt-BR')} arquivo${L.linhas.length === 1 ? '' : 's'}`
        : `${L.filtradas.length.toLocaleString('pt-BR')} de ${L.linhas.length.toLocaleString('pt-BR')} arquivos`;
      q('.pasta-soma').textContent = somaveis.length
        ? `Total das ${somaveis.length.toLocaleString('pt-BR')} autorizadas: R$ ${F.moeda0(soma.toFixed(2))}`
        : '';
      q('.pasta-soma').title = 'Soma do valor das notas e conhecimentos autorizados (canceladas, sem protocolo e eventos não entram)';
      const n = v => v.toLocaleString('pt-BR');
      const alvo = L.alvo ?? L.total;
      q('.pasta-progresso').textContent = L.concluido
        ? (L.ms != null ? `lido em ${(L.ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s` : '')
        : L.buscando ? `Procurando “${L.buscando.texto}” em ${n(L.buscando.arquivos)} XMLs…`
        : `Lendo… ${n(L.lidos)}${alvo != null ? ` de ${n(alvo)}` : ''}`;

      // Pasta grande: só os primeiros XMLs foram lidos; o resto, se a pessoa quiser.
      const mais = q('.pasta-mais');
      mais.hidden = !L.restantes;
      if (L.restantes) {
        const ev = L.eventosExtras;
        const sobreEventos = ev?.estado === 'procurando' ? 'Procurando cancelamentos e cartas de correção nos outros XMLs… '
          : ev?.estado === 'pronto' ? 'Cancelamentos e cartas de correção da pasta inteira já aparecem nas notas. ' : '';
        q('.pasta-mais-texto').innerHTML = `Mostrando <b>${n(L.lidos)}</b> de <b>${n(L.lidos + L.restantes)}</b> XMLs desta pasta. `
          + `<span class="sutil">${sobreEventos}Busca, filtros, totais, Excel e PDFs valem só para os já carregados.</span>`;
        const b100 = mais.querySelector('[data-mais="100"]');
        b100.textContent = L.restantes > 100 ? 'Carregar mais 100' : `Carregar os ${n(L.restantes)} restantes`;
        b100.nextElementSibling.hidden = L.restantes <= 100;
        b100.nextElementSibling.textContent = `Carregar todos (${n(L.restantes)})`;
        // Com busca digitada: procurar nos não carregados em vez de carregar tudo.
        const termo = L.filtro.texto.trim();
        const bBuscar = mais.querySelector('[data-buscar]');
        bBuscar.hidden = !termo;
        bBuscar.textContent = `Procurar “${termo.length > 24 ? termo.slice(0, 24) + '…' : termo}” nos ${n(L.restantes)} não carregados`;
        b100.classList.toggle('primario', !termo);
        mais.querySelectorAll('button').forEach(b => { b.disabled = !L.concluido; });
      }
    }

    L.desenhar = desenhar;
    L.focarBusca = () => { q('.pasta-busca').focus(); q('.pasta-busca').select(); };
    return p;
  }

  // ---------------- dados ----------------
  function adicionar(aba, linhas) {
    const L = aba.lista;
    for (const l of linhas) {
      L.linhas.push(l);
      L.carregados.add(l.arquivo);
      // A mesma nota pode estar em mais de um arquivo (cópias): guarda todas.
      if (l.chave && !l.evento) { if (!L.porChave.has(l.chave)) L.porChave.set(l.chave, []); L.porChave.get(l.chave).push(l); }
    }
    religar(L);
    L.lidos = L.linhas.length;
    filtrar(L);
    L.desenhar();
  }

  function adicionarEventosExtras(aba, linhas) {
    const L = aba.lista;
    for (const l of linhas) if (!L.carregados.has(l.arquivo)) L.extras.set(l.arquivo, l);
    religar(L);
    filtrar(L);
    L.desenhar();
  }

  // Eventos ligados às notas da pasta (cancelamento, CC-e). Refeito a cada lote: o evento pode chegar antes da nota.
  // Conta os eventos carregados (linhas) e os achados entre os não carregados (extras), sem repetir o mesmo arquivo.
  function religar(L) {
    for (const l of L.linhas) if (l.eventos) l.eventos = null;
    const extras = [...L.extras.values()].filter(x => !L.carregados.has(x.arquivo));
    for (const l of [...L.linhas, ...extras]) {
      if (!l.evento?.chave) continue;
      const notas = L.porChave.get(l.evento.chave) || [];
      l.notaLigada = notas[0] || null;
      for (const nota of notas) { (nota.eventos ||= []).push(l.evento); nota._busca = nota._digitos = null; }
      l._busca = l._digitos = null;
    }
  }

  // No MDF-e, o evento 110112 é o encerramento (na NFC-e é cancelamento por substituição).
  const descEvento = l => l.tipo === 'Evento MDF-e' && l.evento.tp === '110112' ? 'Encerramento' : TP_EVENTO[l.evento.tp] || l.evento.desc;

  // Marca d'água dos PDFs em lote, pelos eventos achados na pasta (o XML da nota não diz que foi cancelada).
  function marcaPdf(L, l) {
    if (!l.eventos) return null;
    const s = situacaoEfetiva(L, l);
    return s === 'Cancelada' ? (l.tipo === 'MDF-e' ? 'CANCELADO' : 'CANCELADA') : s === 'Substituída' ? 'SUBSTITUÍDA' : null;
  }

  function situacaoEfetiva(L, l) {
    if (l.evento || !l.chave) return l.situacao || '';
    const reg = tp => l.eventos?.some(e => e.tp === tp && registrado(e));
    if (l.tipo === 'NFS-e') return reg('101101') ? 'Cancelada' : reg('105102') ? 'Substituída' : l.situacao || '';
    if (reg('110111')) return 'Cancelada';
    if (l.tipo === 'MDF-e') return reg('110112') && l.situacao === 'Autorizada' ? 'Encerrado' : l.situacao || '';
    if (reg('110112')) return 'Cancelada';
    return l.situacao || '';
  }

  const camposBusca = l => [l.tipo, l.serie, l.numero, l.chave, l.emitDoc, l.emitNome, l.destDoc, l.destNome, l.natOp,
    l.rel, l.protocolo, l.evento?.texto, l.evento?.chave, l.notaLigada?.emitNome, l.uf, l.ufDest].filter(Boolean);
  const textoBusca = l => camposBusca(l).join(' ').toLowerCase();
  // Só os dígitos de cada campo, separados, para "11.222.333" achar "11222333…" sem juntar campos diferentes.
  const digitosBusca = l => camposBusca(l).map(digitos).filter(Boolean).join('|');

  function filtrar(L) {
    const f = L.filtro;
    const termos = f.texto.toLowerCase().split(/\s+/).filter(Boolean);
    const lista = L.linhas.filter(l => {
      if (f.tipo) {
        if (f.tipo === 'Evento' ? !l.evento : f.tipo === 'Outro' ? !(l.tipo === 'Outro XML' || l.tipo === 'Ilegível')
            : f.tipo === 'CT-e' ? !l.tipo.startsWith('CT-e') : l.tipo !== f.tipo) return false;
      }
      if (f.situacao) {
        const s = situacaoEfetiva(L, l);
        if (f.situacao === 'Denegada' ? !(s === 'Denegada' || s === 'Rejeitada') : s !== f.situacao) return false;
      }
      const dia = (l.emissao || '').slice(0, 10);
      if (f.de && (!dia || dia < f.de)) return false;
      if (f.ate && (!dia || dia > f.ate)) return false;
      if (termos.length) {
        const t = (l._busca ||= textoBusca(l));
        const d = (l._digitos ||= digitosBusca(l));
        // Termo com pontuação de CNPJ/CPF/chave também casa só pelos dígitos ("11.222.333" acha "11222333...").
        if (!termos.every(termo => t.includes(termo) || (/[.\-/]/.test(termo) && digitos(termo).length >= 3 && d.includes(digitos(termo))))) return false;
      }
      return true;
    });
    const { col, dir } = L.ordem;
    const chave = l => {
      switch (col) {
        case 'valor': return l.valor ?? -Infinity;
        case 'numero': return Number(l.numero ?? daChave(l.evento?.chave).numero ?? -1);
        case 'serie': return Number(l.serie ?? daChave(l.evento?.chave).serie ?? -1);
        case 'emitente': return (l.emitNome || l.notaLigada?.emitNome || l.emitDoc || '').toLowerCase();
        case 'destinatario': return (l.destNome || l.evento?.desc || '').toLowerCase();
        case 'situacao': return situacaoEfetiva(L, l);
        case 'arquivo': return l.rel.toLowerCase();
        case 'tipo': return l.tipo;
        case 'uf': return l.ufDest || '';
        default: return l.emissao || '';
      }
    };
    const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    lista.sort((a, b) => dir * cmp(chave(a), chave(b)) || cmp(a.emissao || '', b.emissao || '') || cmp(a.rel, b.rel));
    L.filtradas = lista;
    if (L.sel >= lista.length) L.sel = lista.length - 1;
  }

  // ---------------- desenho ----------------
  const e = F.esc;
  function linhaHtml(L, l, i) {
    const sel = i === L.sel ? ' sel' : '';
    const sit = situacaoEfetiva(L, l);
    let tipo, serie = l.serie || '', numero = l.numero || '', emit, dest, valor = '', sitHtml;
    if (l.evento) {
      const ref = daChave(l.evento.chave);
      serie = ref.serie || ''; numero = ref.numero || '';
      tipo = `<span class="selo evento">Evento</span>`;
      emit = e(l.notaLigada?.emitNome || F.doc(l.emitDoc));
      const desc = descEvento(l);
      dest = `<b>${e(desc)}</b>${l.evento.texto ? ` · ${e(l.evento.texto)}` : ''}`;
      sitHtml = `<span class="sit ${sit === 'Registrado' ? 'ok' : sit === 'Rejeitado' ? 'ruim' : 'neutra'}">${e(sit)}</span>`;
    } else if (l.tipo === 'Outro XML' || l.tipo === 'Ilegível') {
      tipo = `<span class="selo xml">${l.tipo === 'Ilegível' ? 'Erro' : 'XML'}</span>`;
      emit = `<span class="sutil">${e(l.erro || 'Não é documento fiscal')}</span>`;
      dest = ''; sitHtml = '';
    } else {
      tipo = `<span class="selo ${l.tipo.startsWith('CT') ? 'cte' : l.tipo === 'MDF-e' ? 'mdfe' : l.tipo === 'NFS-e' ? 'nfse' : l.tipo === 'NFC-e' ? 'nfce' : 'nfe'}">${e(l.tipo)}</span>`;
      emit = e(l.emitNome || F.doc(l.emitDoc));
      dest = e(l.destNome || F.doc(l.destDoc));
      valor = l.valor != null ? F.moeda0(l.valor.toFixed(2)) : '';
      const classe = sit === 'Autorizada' ? 'ok' : sit === 'Cancelada' || sit === 'Substituída' || sit === 'Denegada' || sit === 'Rejeitada' ? 'ruim' : 'neutra';
      const cces = (l.eventos || []).filter(ev => ev.tp === '110110' && registrado(ev)).length;
      sitHtml = `<span class="sit ${classe}">${e(sit)}</span>` +
        (cces ? ` <span class="sit info" title="Cartas de correção nesta pasta">${cces} CC-e</span>` : '') +
        (l.homologacao ? ' <span class="sit neutra" title="Emitido em ambiente de homologação, sem valor fiscal">Homolog.</span>' : '');
    }
    const titulo = [l.chave && `Chave: ${F.chave(l.chave)}`, l.operacao, l.natOp && !l.evento && `Natureza: ${l.natOp}`,
      l.protocolo && `Protocolo: ${l.protocolo}`, l.rel, 'Clique duas vezes (ou Enter) para abrir'].filter(Boolean).join('\n');
    return `<div class="pasta-linha${sel}${sit === 'Cancelada' ? ' cancelada' : ''}" data-i="${i}" style="grid-template-columns:${GRADE}" title="${e(titulo)}">` +
      `<span>${tipo}</span><span class="num">${e(serie)}</span><span class="num">${e(numero)}</span>` +
      `<span>${e(F.data(l.emissao))} ${e((F.hora(l.emissao) || '').slice(0, 5))}</span>` +
      `<span>${emit}</span><span>${dest}</span><span title="UF do destinatário">${e(l.ufDest || '')}</span><span class="num">${valor}</span>` +
      `<span>${sitHtml}</span><span class="sutil">${e(l.rel)}</span></div>`;
  }

  // ---------------- Excel ----------------
  function exportar(L, api) {
    if (!L.filtradas.length) { api.aviso('Nada para exportar com esses filtros.'); return; }
    const colunas = [
      ['Tipo', 'texto', 10], ['Modelo', 'texto', 8], ['Série', 'numero', 7], ['Número', 'numero', 11], ['Emissão', 'data', 17],
      ['Operação', 'texto', 10], ['CNPJ/CPF emitente', 'texto', 20], ['Emitente', 'texto', 40], ['UF emitente', 'texto', 6],
      ['CNPJ/CPF destinatário', 'texto', 20], ['Destinatário', 'texto', 40], ['UF destinatário', 'texto', 6], ['Valor', 'moeda', 14], ['Situação', 'texto', 14],
      ['CC-e', 'numero', 6], ['Natureza / Evento', 'texto', 36], ['Chave de acesso', 'texto', 48], ['Protocolo', 'texto', 17],
      ['Ambiente', 'texto', 12], ['Arquivo', 'texto', 50],
    ].map(([titulo, tipo, largura]) => ({ titulo, tipo, largura }));
    const num = v => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
    const linhas = L.filtradas.map(l => {
      const ev = l.evento;
      const ref = ev ? daChave(ev.chave) : {};
      const cces = (l.eventos || []).filter(x => x.tp === '110110' && registrado(x)).length;
      return [
        ev ? 'Evento' : l.tipo, l.mod, num(l.serie ?? ref.serie), num(l.numero ?? ref.numero), l.emissao || null, l.operacao,
        F.doc(l.emitDoc) || null, l.emitNome || l.notaLigada?.emitNome || null, l.uf, F.doc(l.destDoc) || null, l.destNome, l.ufDest,
        l.valor, situacaoEfetiva(L, l) || null, cces || null,
        ev ? [descEvento(l), ev.texto].filter(Boolean).join(': ') : (l.natOp || l.erro || null),
        l.chave || ev?.chave || null, l.protocolo, l.tipo === 'Outro XML' || l.tipo === 'Ilegível' ? null : (l.homologacao ? 'Homologação' : 'Produção'),
        l.arquivo,
      ].map(v => (v === undefined || v === '' ? null : v));
    });
    const nome = `${L.nome}.xlsx`.replace(/[\\/:*?"<>|]/g, '_');
    // NF-e/NFC-e da lista filtrada: o app lê os itens de cada uma para a aba "Itens".
    const itens = L.filtradas.filter(l => !l.evento && (l.tipo === 'NF-e' || l.tipo === 'NFC-e'))
      .map(l => ({ arquivo: l.arquivo, situacao: situacaoEfetiva(L, l) || null }));
    if (!api.enviar({ tipo: 'exportarPlanilha', nome, pasta: L.pasta, colunas, linhas, itens })) api.aviso('Disponível só no aplicativo.');
  }

  return { criar, adicionar, adicionarEventosExtras };
})();

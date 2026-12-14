'use strict';
// Identifica o tipo de documento fiscal e monta DANFE (NF-e), DANFE NFC-e, DACTE (CT-e) e eventos.
window.Documentos = (() => {

  // ---------- leitura do XML (por nome local, ignorando namespace) ----------
  const X = {
    filhos: (el, nome) => el ? [...el.children].filter(c => c.localName === nome) : [],
    el(el, caminho) {
      if (!el) return null;
      for (const parte of caminho.split('/')) {
        el = [...el.children].find(c => c.localName === parte);
        if (!el) return null;
      }
      return el;
    },
    t(el, caminho) {
      const e = caminho ? X.el(el, caminho) : el;
      return e ? e.textContent.trim() : '';
    },
    todos(el, caminho) {
      const partes = caminho.split('/');
      const ultimo = partes.pop();
      const pai = partes.length ? X.el(el, partes.join('/')) : el;
      return X.filhos(pai, ultimo);
    },
    desc: (raiz, nome) => raiz ? raiz.getElementsByTagNameNS('*', nome)[0] || null : null,
    descTodos: (raiz, nome) => raiz ? [...raiz.getElementsByTagNameNS('*', nome)] : [],
    // infNFe/infCte "de verdade": o CT-e cita NF-e em infDoc/infNFe, que não pode ser confundido com uma nota.
    infNFe: xml => X.descTodos(xml, 'infNFe').find(n => n.parentElement?.localName === 'NFe') || null,
    infCte: xml => X.descTodos(xml, 'infCte').find(n => ['CTe', 'CTeOS', 'GTVe'].includes(n.parentElement?.localName)) || null,
    infMDFe: xml => X.descTodos(xml, 'infMDFe').find(n => n.parentElement?.localName === 'MDFe') || null,
    infNFSe: xml => X.descTodos(xml, 'infNFSe').find(n => n.parentElement?.localName === 'NFSe') || null,
    // NFS-e municipal no padrão ABRASF (1.0 e 2.0x, de Ginfes, Betha, ISS.net etc.): Nfse/InfNfse, uma ou várias por arquivo.
    infNfseAbrasf: xml => X.descTodos(xml, 'InfNfse').filter(n => n.parentElement?.localName === 'Nfse'),
  };

  // ---------- formatação ----------
  const F = {
    esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    doc(v) {
      v = String(v || '').replace(/\D/g, '');
      if (v.length === 14) return v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
      if (v.length === 11) return v.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
      return v;
    },
    cep(v) { v = String(v || '').replace(/\D/g, ''); return v.length === 8 ? `${v.slice(0, 5)}-${v.slice(5)}` : v; },
    fone(v) {
      v = String(v || '').replace(/\D/g, '');
      if (v.length === 10) return `(${v.slice(0, 2)}) ${v.slice(2, 6)}-${v.slice(6)}`;
      if (v.length === 11) return `(${v.slice(0, 2)}) ${v.slice(2, 7)}-${v.slice(7)}`;
      return v;
    },
    data(v) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; },
    hora(v) { const m = /T(\d{2}:\d{2}:\d{2})/.exec(v || ''); return m ? m[1] : ''; },
    dataHora(v) { const d = F.data(v), h = F.hora(v); return h ? `${d} ${h}` : d; },
    dec(v, min = 2, max = 2) {
      if (v === '' || v == null) return '';
      const n = Number(v);
      if (Number.isNaN(n)) return String(v);
      const casas = (String(v).split('.')[1] || '').length;
      const c = Math.min(Math.max(casas, min), max);
      return n.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
    },
    // como dec, mas tira zeros à direita até o mínimo: 3.4500000000 -> 3,45 ; 1.3250 -> 1,325
    enxuto(v, min = 2, max = 10) {
      if (v === '' || v == null) return '';
      const n = Number(v);
      if (Number.isNaN(n)) return String(v);
      const casas = (String(v).split('.')[1] || '').replace(/0+$/, '').length;
      const c = Math.min(Math.max(casas, min), max);
      return n.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
    },
    moeda: v => (v === '' || v == null) ? '' : F.dec(v, 2, 2),
    moeda0: v => F.dec(v === '' || v == null ? '0' : v, 2, 2),
    chave: v => String(v || '').replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 '),
    numero(v) {
      v = String(v || '').replace(/\D/g, '');
      return v ? v.padStart(9, '0').replace(/^(\d{3})(\d{3})(\d{3})$/, '$1.$2.$3') : '';
    },
    soma: (...v) => v.reduce((a, b) => a + (Number(b) || 0), 0),
  };
  const e = F.esc;

  // ---------- blocos de layout ----------
  function campo(rotulo, valor, o = {}) {
    const v = o.html ? valor : e(valor);
    const estilo = o.w ? `flex:0 0 ${o.w}%` : 'flex:1 1 0';
    return `<div class="campo ${o.cls || ''}" style="${estilo}">` +
      (rotulo ? `<div class="rot">${e(rotulo)}</div>` : '') +
      `<div class="val ${o.a || ''}">${v || '&nbsp;'}</div></div>`;
  }
  const linha = (...c) => `<div class="linha">${c.join('')}</div>`;
  const secao = t => `<div class="secao">${e(t)}</div>`;

  function marcas(tpAmb, prot, sigla) {
    let h = '';
    if (tpAmb === '2') h += '<div class="marca-dagua">SEM VALOR FISCAL</div>';
    const cStat = X.t(prot, 'cStat');
    if (!prot) {
      h += `<div class="alerta-doc">${e(sigla)}: este XML não traz o protocolo de autorização da SEFAZ (é só o arquivo assinado).</div>`;
    } else if (cStat && !['100', '150', '135', '136', '155'].includes(cStat)) {   // 135/136/155: evento registrado
      h += `<div class="alerta-doc">Situação na SEFAZ: ${e(cStat)} - ${e(X.t(prot, 'xMotivo'))}</div>`;
    }
    if (tpAmb === '2') h += '<div class="alerta-doc homolog">Emitido em ambiente de HOMOLOGAÇÃO, sem valor fiscal.</div>';
    return h;
  }

  function endereco(en) {
    const rua = [X.t(en, 'xLgr'), X.t(en, 'nro')].filter(Boolean).join(', ');
    return X.t(en, 'xCpl') ? `${rua} - ${X.t(en, 'xCpl')}` : rua;
  }

  const MOD_FRETE = {
    0: '0 - Por conta do Remetente', 1: '1 - Por conta do Destinatário', 2: '2 - Por conta de Terceiros',
    3: '3 - Próprio por conta do Rem.', 4: '4 - Próprio por conta do Dest.', 9: '9 - Sem frete',
  };
  const TP_PAG = {
    '01': 'Dinheiro', '02': 'Cheque', '03': 'Cartão de Crédito', '04': 'Cartão de Débito', '05': 'Crédito Loja',
    '10': 'Vale Alimentação', '11': 'Vale Refeição', '12': 'Vale Presente', '13': 'Vale Combustível',
    '15': 'Boleto Bancário', '16': 'Depósito Bancário', '17': 'PIX', '18': 'Transferência / Carteira Digital',
    '19': 'Programa de Fidelidade', '20': 'PIX Estático', '21': 'Crédito em Loja', '22': 'Pagamento Eletrônico não Informado',
    '90': 'Sem Pagamento', '99': 'Outros',
  };
  const MODAL = { '01': 'RODOVIÁRIO', '02': 'AÉREO', '03': 'AQUAVIÁRIO', '04': 'FERROVIÁRIO', '05': 'DUTOVIÁRIO', '06': 'MULTIMODAL' };
  const TP_CTE = { 0: 'NORMAL', 1: 'COMPLEMENTO DE VALORES', 2: 'ANULAÇÃO', 3: 'SUBSTITUTO' };
  const TP_SERV = { 0: 'NORMAL', 1: 'SUBCONTRATAÇÃO', 2: 'REDESPACHO', 3: 'REDESPACHO INTERMEDIÁRIO', 4: 'SERVIÇO VINCULADO A MULTIMODAL', 6: 'TRANSPORTE DE PESSOAS', 7: 'TRANSPORTE DE VALORES', 8: 'EXCESSO DE BAGAGEM' };
  const TOMA = { 0: 'REMETENTE', 1: 'EXPEDIDOR', 2: 'RECEBEDOR', 3: 'DESTINATÁRIO', 4: 'OUTROS' };
  const UNID = { '00': 'M3', '01': 'KG', '02': 'TON', '03': 'UNIDADE', '04': 'LITROS', '05': 'MMBTU' };
  const CST_ICMS_CTE = {
    '00': '00 - Tributação normal do ICMS', '20': '20 - Tributação com BC reduzida', '40': '40 - ICMS isenção',
    '41': '41 - ICMS não tributada', '51': '51 - ICMS diferido', '60': '60 - ICMS cobrado por substituição tributária',
    '90': '90 - ICMS outros',
  };

  // ---------- identificação ----------
  function analisar(texto) {
    const xml = new DOMParser().parseFromString(texto, 'application/xml');
    const erro = xml.getElementsByTagName('parsererror')[0];
    if (erro) {
      const msg = erro.textContent.replace(/\s+/g, ' ').trim();
      return { xml: null, erro: msg, tipo: null, info: { sigla: 'XML', rotulo: '', resumo: 'XML inválido' } };
    }

    const infNFSe = X.infNFSe(xml);
    if (infNFSe) {
      const dps = X.desc(infNFSe, 'infDPS');
      const tomador = X.t(dps, 'toma/xNome');
      return {
        xml, tipo: 'nfse',
        info: {
          sigla: 'NFS-e', rotulo: 'DANFSe',
          resumo: `NFS-e nº ${X.t(infNFSe, 'nNFSe')} · ${X.t(infNFSe, 'emit/xNome')}${tomador ? ` → ${tomador}` : ''} · R$ ${F.moeda0(X.t(dps, 'valores/vServPrest/vServ'))}`,
          chave: (infNFSe.getAttribute('Id') || '').replace(/\D/g, ''),
          tpAmb: X.t(dps, 'tpAmb'),
        },
      };
    }

    const infMDFe = X.infMDFe(xml);
    if (infMDFe) {
      const ide = X.el(infMDFe, 'ide'), tot = X.el(infMDFe, 'tot');
      return {
        xml, tipo: 'mdfe',
        info: {
          sigla: 'MDF-e', rotulo: 'DAMDFE',
          resumo: `MDF-e nº ${X.t(ide, 'nMDF')} · Série ${X.t(ide, 'serie')} · ${X.t(infMDFe, 'emit/xNome')} · ${X.t(ide, 'UFIni')} → ${X.t(ide, 'UFFim')} · R$ ${F.moeda0(X.t(tot, 'vCarga'))}`,
          chave: (infMDFe.getAttribute('Id') || '').replace(/\D/g, ''),
          tpAmb: X.t(ide, 'tpAmb'),
        },
      };
    }

    const infNFe = X.infNFe(xml);
    if (infNFe) {
      const ide = X.el(infNFe, 'ide');
      const nfce = X.t(ide, 'mod') === '65';
      const sigla = nfce ? 'NFC-e' : 'NF-e';
      return {
        xml, tipo: nfce ? 'nfce' : 'nfe',
        info: {
          sigla, rotulo: nfce ? 'DANFE NFC-e' : 'DANFE',
          resumo: `${sigla} nº ${X.t(ide, 'nNF')} · Série ${X.t(ide, 'serie')} · ${X.t(infNFe, 'emit/xNome')} · R$ ${F.moeda0(X.t(infNFe, 'total/ICMSTot/vNF'))}`,
          chave: (infNFe.getAttribute('Id') || '').replace(/\D/g, ''),
          tpAmb: X.t(ide, 'tpAmb'),
        },
      };
    }

    const infCte = X.infCte(xml);
    if (infCte) {
      const ide = X.el(infCte, 'ide');
      // CT-e OS (modelo 67): transporte de pessoas, valores e excesso de bagagem; tem o próprio DACTE OS.
      const os = infCte.parentElement?.localName === 'CTeOS' || X.t(ide, 'mod') === '67';
      return {
        xml, tipo: os ? 'cteos' : 'cte',
        info: {
          sigla: os ? 'CT-e OS' : 'CT-e', rotulo: os ? 'DACTE OS' : 'DACTE',
          resumo: `${os ? 'CT-e OS' : 'CT-e'} nº ${X.t(ide, 'nCT')} · Série ${X.t(ide, 'serie')} · ${X.t(infCte, 'emit/xNome')} · R$ ${F.moeda0(X.t(infCte, 'vPrest/vTPrest'))}`,
          chave: (infCte.getAttribute('Id') || '').replace(/\D/g, ''),
          tpAmb: X.t(ide, 'tpAmb'),
        },
      };
    }

    const abrasf = X.infNfseAbrasf(xml);
    if (abrasf.length) {
      const n = Abrasf.ler(abrasf[0]);
      return {
        xml, tipo: 'nfseAbrasf',
        info: {
          sigla: 'NFS-e', rotulo: 'NFS-e',
          resumo: (abrasf.length > 1 ? `${abrasf.length} NFS-e neste arquivo · 1ª: ` : '') +
            `NFS-e nº ${n.numero} · ${n.prestador.nome}${n.tomador.nome ? ` → ${n.tomador.nome}` : ''} · R$ ${F.moeda0(n.valores.servicos)}` +
            (n.situacao ? ` · ${n.situacao}` : ''),
        },
      };
    }

    // Evento da NFS-e nacional: evento/infEvento/pedRegEvento/infPedReg/e101101 (cancelamento), e105102 (substituição)…
    const infPedReg = X.desc(xml, 'infPedReg');
    if (infPedReg && X.t(infPedReg, 'chNFSe')) {
      const det = [...infPedReg.children].find(c => /^e\d{6}$/.test(c.localName));
      return {
        xml, tipo: 'eventoNfse',
        info: {
          sigla: 'Evento', rotulo: 'Evento',
          resumo: `${X.t(det, 'xDesc') || `Evento ${det?.localName.slice(1) || ''}`} · NFS-e ${X.t(infPedReg, 'chNFSe')}`,
          chave: X.t(infPedReg, 'chNFSe'),
          tpAmb: X.t(infPedReg, 'tpAmb'),
        },
      };
    }

    const infEvento = X.desc(xml, 'infEvento');
    if (infEvento) {
      // CT-e e MDF-e aninham os campos (detEvento/evCancCTe/descEvento); NF-e não.
      const desc = X.t(X.desc(X.el(infEvento, 'detEvento'), 'descEvento')) || `Evento ${X.t(infEvento, 'tpEvento')}`;
      return {
        xml, tipo: 'evento',
        info: {
          sigla: 'Evento', rotulo: 'Evento',
          resumo: `${desc} · ${F.chave(X.t(infEvento, 'chNFe') || X.t(infEvento, 'chCTe') || X.t(infEvento, 'chMDFe'))}`,
          chave: X.t(infEvento, 'chNFe') || X.t(infEvento, 'chCTe') || X.t(infEvento, 'chMDFe'),
          tpAmb: X.t(infEvento, 'tpAmb'),
        },
      };
    }

    return { xml, tipo: null, info: { sigla: 'XML', rotulo: '', resumo: xml.documentElement ? `<${xml.documentElement.nodeName}>` : '' } };
  }

  function renderizar(analise, qr) {
    switch (analise.tipo) {
      case 'nfe': return danfe(analise.xml, qr);
      case 'nfce': return danfeNfce(analise.xml, qr);
      case 'cte': return dacte(analise.xml);
      case 'cteos': return dacteOs(analise.xml, qr);
      case 'mdfe': return damdfe(analise.xml, qr);
      case 'nfse': return danfse(analise.xml, qr);
      case 'nfseAbrasf': return X.infNfseAbrasf(analise.xml).map(inf => nfseAbrasf(inf)).join('');
      case 'eventoNfse': return eventoNfse(analise.xml);
      case 'evento': return evento(analise.xml);
      default: return '';
    }
  }

  // ======================================================================
  // Reforma tributária: IBS, CBS e IS no DANFE (NT 2026.010 v1.10 - DANFE Reforma Tributária)
  // Leiaute de referência (retrato): CRT no quadro do emitente, quadros "Total dos produtos e total
  // da nota", "Total do ICMS/IPI" e "Total do IBS/CBS/IS", e itens com bases, alíquotas e valores
  // por tributo. Vale para notas com IBS/CBS/IS no XML e para as emitidas desde 01/12/2026.
  // Quadros e campos facultativos (item 4.6) só aparecem quando a informação existe no XML.
  // ======================================================================
  const INICIO_DANFE_RTC = '2026-12-01';
  const CRT = { 1: 'Simples Nacional', 2: 'Simples Nacional - excesso de sublimite', 3: 'Regime Normal', 4: 'Simples Nacional - MEI' };

  function usaDanfeRtc(inf, dhEmi) {
    const total = X.el(inf, 'total');
    if (X.el(total, 'IBSCBSTot') || X.el(total, 'ISTot') || X.t(total, 'vNFTot')) return true;
    if (X.todos(inf, 'det').some(d => X.el(d, 'imposto/IBSCBS') || X.el(d, 'imposto/IS'))) return true;
    return (dhEmi || '').slice(0, 10) >= INICIO_DANFE_RTC;
  }

  // Item 4.3: com o grupo gRed (redução de alíquota ou compra governamental) imprime a alíquota efetiva.
  const aliqRtc = (grupo, tag) => X.el(grupo, 'gRed') ? X.t(grupo, 'gRed/pAliqEfet') : X.t(grupo, tag);
  const pct = v => v ? `${F.enxuto(v, 2, 4)}%` : '';
  // Ad Rem (itens 4.4 e 4.5): alíquota em valor por unidade de medida, nunca com "%".
  const porUn = (v, un) => v ? `${F.enxuto(v, 2, 4)}/${un || 'un'}` : '';
  const qtdUn = (q, un) => q ? `${F.enxuto(q, 0, 4)} ${un || ''}`.trim() : '';
  const positivo = v => Number(v) > 0;

  // Ordem das colunas no modelo: ICMS | CBS, IBS UF | IPI, IBS Mun | IS (duas por linha).
  const ORDEM_TRIB = ['ICMS', 'CBS', 'IBS UF', 'IPI', 'IBS Mun', 'IS', 'IBS', 'IS esp.', 'IBS ret.', 'CBS ret.'];

  // Colunas "Bases de cálculo", "Alíquotas" e "Valor dos tributos" de um item.
  function tributosItem(imp, prod) {
    const icms = X.el(imp, 'ICMS')?.firstElementChild || null, ipi = X.el(imp, 'IPI/IPITrib');
    const ib = X.el(imp, 'IBSCBS'), g = X.el(ib, 'gIBSCBS'), mono = X.el(ib, 'gIBSCBSMono'), is = X.el(imp, 'IS');
    const bases = [], aliq = {}, vals = {};
    if (icms) {
      // ICMS monofásico (CST 02/15/53/61): base em quantidade e alíquota ad rem.
      const mono1 = ['', 'Reten', 'Ret'].find(s => X.t(icms, 'qBCMono' + s));
      if (X.t(icms, 'vBC') || mono1 === undefined) {
        bases.push(['ICMS', F.moeda(X.t(icms, 'vBC'))]);
        aliq.ICMS = pct(X.t(icms, 'pICMS'));
        vals.ICMS = F.moeda(X.t(icms, 'vICMS'));
      } else {
        bases.push(['ICMS', qtdUn(X.t(icms, 'qBCMono' + mono1), X.t(prod, 'uTrib'))]);
        aliq.ICMS = porUn(X.t(icms, 'adRemICMS' + mono1), X.t(prod, 'uTrib'));
        vals.ICMS = F.moeda(X.t(icms, 'vICMSMono' + mono1));
      }
    }
    if (g) {
      const uf = X.el(g, 'gIBSUF'), mun = X.el(g, 'gIBSMun'), cbs = X.el(g, 'gCBS');
      bases.push(['IBS / CBS', F.moeda(X.t(g, 'vBC'))]);
      aliq.CBS = pct(aliqRtc(cbs, 'pCBS'));
      aliq['IBS UF'] = pct(aliqRtc(uf, 'pIBSUF'));
      aliq['IBS Mun'] = pct(aliqRtc(mun, 'pIBSMun'));
      vals.CBS = F.moeda(X.t(cbs, 'vCBS'));
      vals['IBS UF'] = F.moeda(X.t(uf, 'vIBSUF'));
      vals['IBS Mun'] = F.moeda(X.t(mun, 'vIBSMun'));
    } else if (mono) {
      // Item 4.4: os campos do grupo monofásico substituem pIBSUF, pIBSMun e pCBS.
      const d = n => X.t(X.desc(mono, n));
      const un = X.t(prod, 'uTrib');
      const base = d('vBCMono') ? F.moeda(d('vBCMono')) : qtdUn(d('qBCMono'), un);
      if (base) bases.push(['IBS / CBS', base]);
      if (d('pAliqMonoUF') || d('pAliqMonoMun')) {
        aliq['IBS UF'] = pct(d('pAliqMonoUF'));
        aliq['IBS Mun'] = pct(d('pAliqMonoMun'));
        vals['IBS UF'] = F.moeda(d('vIBSMonoUF'));
        vals['IBS Mun'] = F.moeda(d('vIBSMonoMun'));
      } else if (d('adRemIBS')) {
        aliq.IBS = porUn(d('adRemIBS'), un);
        vals.IBS = F.moeda(d('vIBSMono'));
      }
      aliq.CBS = d('pAliqMonoCBS') ? pct(d('pAliqMonoCBS')) : porUn(d('adRemCBS'), un);
      vals.CBS = F.moeda(d('vCBSMono'));
      if (positivo(d('vIBSMonoReten'))) vals['IBS ret.'] = F.moeda(d('vIBSMonoReten'));
      if (positivo(d('vCBSMonoReten'))) vals['CBS ret.'] = F.moeda(d('vCBSMonoReten'));
    }
    if (is) {
      // Item 4.5: Ad Valorem (vBCIS + pIS) e Ad Rem (qTrib/uTrib + adRemIS) podem coexistir.
      if (X.t(is, 'vBCIS')) bases.push(['IS', F.moeda(X.t(is, 'vBCIS'))]);
      if (X.t(is, 'qTrib')) bases.push([X.t(is, 'vBCIS') ? 'IS qtd.' : 'IS', qtdUn(X.t(is, 'qTrib'), X.t(is, 'uTrib'))]);
      if (X.t(is, 'pIS')) aliq.IS = pct(X.t(is, 'pIS'));
      if (X.t(is, 'adRemIS')) aliq['IS esp.'] = porUn(X.t(is, 'adRemIS'), X.t(is, 'uTrib'));
      vals.IS = F.moeda(X.t(is, 'vIS'));
    }
    if (ipi) {
      bases.push(['IPI', X.t(ipi, 'vBC') ? F.moeda(X.t(ipi, 'vBC')) : qtdUn(X.t(ipi, 'qUnid'), '')]);
      aliq.IPI = X.t(ipi, 'pIPI') ? pct(X.t(ipi, 'pIPI')) : porUn(X.t(ipi, 'vUnid'), '');
      vals.IPI = F.moeda(X.t(ipi, 'vIPI'));
    }
    const ordenar = o => ORDEM_TRIB.filter(k => k in o).map(k => [k, o[k]]);
    return { bases, aliq: ordenar(aliq), vals: ordenar(vals) };
  }

  const gradeTrib = (lista, dupla) => lista.length
    ? `<div class="trib-grade${dupla ? ' dupla' : ''}">${lista.map(([r, v]) => `<div class="tp"><span class="tr-r">${e(r)}</span><span class="tr-v">${e(v)}</span></div>`).join('')}</div>`
    : '';

  // Quadros de totais do leiaute novo (itens 4.1 e 4.6).
  function totaisRtc(inf) {
    const total = X.el(inf, 'total'), tot = X.el(total, 'ICMSTot');
    const ib = X.el(total, 'IBSCBSTot'), mono = X.el(ib, 'gMono'), isTot = X.el(total, 'ISTot');
    const v = (el, c) => F.moeda0(X.t(el, c));
    // Campos condicionados: só entram quando existem (e não são zero) no XML.
    const condicionais = (el, lista) => lista.filter(([, c]) => positivo(X.t(el, c)))
      .map(([r, c, qtd]) => campo(r, qtd ? F.enxuto(X.t(el, c), 0, 4) : v(el, c), { a: 'd' }));
    const linhaSe = cs => cs.length ? linha(...cs) : '';

    // Item 4.11: com vNFTot informado, o valor total da nota é ele.
    const vNFTot = X.t(total, 'vNFTot');
    let h = secao('Total dos produtos e total da nota') +
      linha(
        campo('Valor total dos produtos', v(tot, 'vProd'), { a: 'd' }),
        campo('Valor do frete', v(tot, 'vFrete'), { a: 'd' }),
        campo('Valor do seguro', v(tot, 'vSeg'), { a: 'd' }),
        campo('Desconto', v(tot, 'vDesc'), { a: 'd' }),
        campo('Outras despesas', v(tot, 'vOutro'), { a: 'd' })) +
      linha(campo('Valor aproximado dos tributos', v(tot, 'vTotTrib'), { a: 'd' }),
        campo('Valor total da nota', F.moeda0(vNFTot || X.t(tot, 'vNF')), { a: 'd', cls: 'destaque' }));

    h += secao('Total do ICMS / IPI') +
      linha(
        campo('Base de cálculo do ICMS', v(tot, 'vBC'), { a: 'd' }),
        campo('Valor do ICMS', v(tot, 'vICMS'), { a: 'd' }),
        campo('Base de cálculo do ICMS ST', v(tot, 'vBCST'), { a: 'd' }),
        campo('Valor do ICMS ST', v(tot, 'vST'), { a: 'd' }),
        campo('Valor do IPI', v(tot, 'vIPI'), { a: 'd' })) +
      linhaSe(condicionais(tot, [
        ['Valor do FCP', 'vFCP'], ['Valor do FCP retido por ST', 'vFCPST'],
        ['Valor do DIFAL na UF de destino', 'vICMSUFDest'], ['Valor do FCP na UF de destino', 'vFCPUFDest'],
        ['Valor do imposto de importação', 'vII']])) +
      linhaSe(condicionais(tot, [
        ['BC do ICMS monofásico', 'qBCMono', true], ['Valor do ICMS monofásico', 'vICMSMono'],
        ['BC do ICMS monofásico por retenção', 'qBCMonoReten', true], ['Valor do ICMS monofásico por retenção', 'vICMSMonoReten']]));

    h += secao('Total do IBS / CBS / IS') +
      linha(
        campo('Valor da CBS', v(ib, 'gCBS/vCBS'), { a: 'd' }),
        campo('Valor do IBS UF', v(ib, 'gIBS/gIBSUF/vIBSUF'), { a: 'd' }),
        campo('Valor do IBS Município', v(ib, 'gIBS/gIBSMun/vIBSMun'), { a: 'd' }),
        campo('Valor do Imposto Seletivo', v(isTot, 'vIS'), { a: 'd' })) +
      (mono ? linhaSe(condicionais(mono, [
        ['Valor do IBS monofásico', 'vIBSMono'], ['Valor da CBS monofásica', 'vCBSMono'],
        ['Valor do IBS monofásico por retenção', 'vIBSMonoReten'], ['Valor da CBS monofásica por retenção', 'vCBSMonoReten']])) : '');
    return h;
  }

  // Tabela de itens do leiaute novo.
  function produtosRtc(inf) {
    const linhas = X.todos(inf, 'det').map(d => {
      const p = X.el(d, 'prod'), imp = X.el(d, 'imposto');
      const icms = X.el(imp, 'ICMS')?.firstElementChild || null;
      const cst = X.t(icms, 'orig') + (X.t(icms, 'CST') || X.t(icms, 'CSOSN'));
      const cClass = X.t(imp, 'IBSCBS/cClassTrib');
      const adic = X.t(d, 'infAdProd');
      const t = tributosItem(imp, p);
      const ids = [X.t(p, 'NCM') && `[NCM ${X.t(p, 'NCM')}]`, cClass && `[cClassTrib ${cClass}]`].filter(Boolean).join(' ');
      return `<tr>
        <td class="desc">${X.t(p, 'cProd') ? `<b>${e(X.t(p, 'cProd'))}:</b> ` : ''}${e(X.t(p, 'xProd'))}${adic ? `<div class="inf-ad">${e(adic)}</div>` : ''}<div class="ids-item">${e(ids)}</div></td>
        <td class="c">${cst ? `<div>CST ${e(cst)}</div>` : ''}<div>CFOP ${e(X.t(p, 'CFOP'))}</div></td>
        <td class="d">${e(F.enxuto(X.t(p, 'qCom'), 4, 4))}<div class="un">${e(X.t(p, 'uCom'))}</div></td>
        <td class="d">${e(F.enxuto(X.t(p, 'vUnCom'), 4, 10))}</td>
        <td class="d">${e(F.moeda(X.t(p, 'vProd')))}</td>
        <td>${gradeTrib(t.bases)}</td>
        <td>${gradeTrib(t.aliq, true)}</td>
        <td>${gradeTrib(t.vals, true)}</td>
      </tr>`;
    }).join('');
    return `
      ${secao('Dados dos produtos / serviços')}
      <table class="itens rtc">
        <colgroup>
          <col><col style="width:6%"><col style="width:7%"><col style="width:7.5%"><col style="width:8%">
          <col style="width:14%"><col style="width:17%"><col style="width:19%">
        </colgroup>
        <thead><tr>
          <th>Descrição do produto / serviço</th><th>CST / CFOP</th><th>Qtd / UN</th><th>Vlr unit</th><th>Vlr total</th>
          <th>Bases de cálculo</th><th>Alíquotas</th><th>Valor dos tributos</th>
        </tr></thead>
        <tbody>${linhas}</tbody>
      </table>`;
  }

  // Versão compacta para o cupom da NFC-e.
  function reformaCupom(total) {
    const ib = X.el(total, 'IBSCBSTot'), is = X.el(total, 'ISTot');
    if (!ib && !is) return '';
    const partes = [];
    if (ib) partes.push(`IBS R$ ${F.moeda0(X.t(ib, 'gIBS/vIBS'))}`, `CBS R$ ${F.moeda0(X.t(ib, 'gCBS/vCBS'))}`);
    if (is) partes.push(`IS R$ ${F.moeda0(X.t(is, 'vIS'))}`);
    return `<div class="c-centro pequeno">Reforma tributária: ${e(partes.join(' · '))}</div>`;
  }

  // Tabela de itens que ocupa o espaço livre da folha: com uma página só, os dados adicionais ficam no pé,
  // como no DANFE tradicional (o quadro dos itens continua vazio até lá).
  const areaItens = tabela => `<div class="area-itens">${tabela}<div class="itens-resto"></div></div>`;

  // ======================================================================
  // DANFE (NF-e modelo 55)
  // ======================================================================
  function danfe(xml, qr) {
    const inf = X.infNFe(xml);
    const ide = X.el(inf, 'ide'), emit = X.el(inf, 'emit'), dest = X.el(inf, 'dest');
    const ee = X.el(emit, 'enderEmit'), ed = X.el(dest, 'enderDest');
    const tot = X.el(inf, 'total/ICMSTot'), transp = X.el(inf, 'transp'), infAdic = X.el(inf, 'infAdic');
    const prot = X.desc(xml, 'infProt');
    const chave = (inf.getAttribute('Id') || '').replace(/\D/g, '') || X.t(prot, 'chNFe');
    const nNF = F.numero(X.t(ide, 'nNF')), serie = X.t(ide, 'serie').padStart(3, '0');
    const dhEmi = X.t(ide, 'dhEmi') || X.t(ide, 'dEmi');
    const dhSai = X.t(ide, 'dhSaiEnt') || X.t(ide, 'dSaiEnt');
    const hSai = X.t(ide, 'hSaiEnt') || F.hora(dhSai);
    const docDest = X.t(dest, 'CNPJ') || X.t(dest, 'CPF') || X.t(dest, 'idEstrangeiro');
    const rtc = usaDanfeRtc(inf, dhEmi);   // leiaute da NT 2026.010 (IBS/CBS/IS)
    const crt = X.t(emit, 'CRT');

    const canhoto = `
      <div class="canhoto">
        <div class="pilha" style="flex:1 1 0">
          ${linha(campo('', `RECEBEMOS DE ${X.t(emit, 'xNome')} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO. EMISSÃO: ${F.data(dhEmi)} - DESTINATÁRIO: ${X.t(dest, 'xNome')} - VALOR TOTAL: R$ ${F.moeda0(X.t(tot, 'vNF'))}`, { cls: 'texto-canhoto' }))}
          ${linha(campo('Data de recebimento', '', { w: 24 }), campo('Identificação e assinatura do recebedor', ''))}
        </div>
        <div class="campo canhoto-nf"><b>NF-e</b><div>Nº ${e(nNF)}</div><div>SÉRIE ${e(serie)}</div></div>
      </div>
      <div class="picote"></div>`;

    const cab = `
      <div class="linha cab">
        <div class="campo emitente" style="flex:0 0 37%">
          <div class="rot">Identificação do emitente</div>
          <div class="emit-nome">${e(X.t(emit, 'xNome'))}</div>
          <div class="emit-end">
            ${e(endereco(ee))}<br>
            ${e([X.t(ee, 'xBairro'), F.cep(X.t(ee, 'CEP'))].filter(Boolean).join(' - '))}<br>
            ${e([X.t(ee, 'xMun'), X.t(ee, 'UF')].filter(Boolean).join(' - '))}
            ${X.t(ee, 'fone') ? `<br>Fone: ${e(F.fone(X.t(ee, 'fone')))}` : ''}
          </div>
        </div>
        <div class="campo caixa-doc" style="flex:0 0 17%">
          <div class="caixa-tit">DANFE</div>
          <div class="caixa-sub">Documento Auxiliar da Nota Fiscal Eletrônica</div>
          <div class="caixa-tp"><div>0 - ENTRADA<br>1 - SAÍDA</div><div class="tp-box">${e(X.t(ide, 'tpNF'))}</div></div>
          <div class="caixa-num">Nº ${e(nNF)}<br>SÉRIE ${e(serie)}</div>
        </div>
        <div class="pilha" style="flex:1 1 0">
          <div class="campo barra">${Code128.svg(chave)}</div>
          ${campo('Chave de acesso', F.chave(chave), { a: 'c', cls: 'chave' })}
          <div class="campo consulta">Consulta de autenticidade no portal nacional da NF-e<br><b>www.nfe.fazenda.gov.br/portal</b> ou no site da Sefaz Autorizadora</div>
        </div>
      </div>
      ${linha(
        campo('Natureza da operação', X.t(ide, 'natOp'), { w: 55 }),
        campo('Protocolo de autorização de uso', prot ? `${X.t(prot, 'nProt')} - ${F.dataHora(X.t(prot, 'dhRecbto'))}` : '', { a: 'c', cls: 'destaque' }))}
      ${linha(
        campo('Inscrição estadual', X.t(emit, 'IE'), { w: 33.4 }),
        campo('Inscrição estadual do subst. trib.', X.t(emit, 'IEST'), { w: 33.3 }),
        campo('CNPJ / CPF', F.doc(X.t(emit, 'CNPJ') || X.t(emit, 'CPF'))))}
      ${rtc ? linha(
        campo('Código do regime tributário', crt ? `${crt} - ${(CRT[crt] || '').toUpperCase()}` : '', { w: 50 }),
        // NT 2026.010 4.2/4.6: campo reservado, sem conteúdo até a NT que definir a tag.
        campo('Tipo de regime de apuração do IBS e da CBS', '')) : ''}`;

    const destinatario = `
      ${secao('Destinatário / Remetente')}
      ${linha(
        campo('Nome / razão social', X.t(dest, 'xNome'), { w: 58 }),
        campo('CNPJ / CPF', F.doc(docDest), { w: 24, a: 'c' }),
        campo('Data da emissão', F.data(dhEmi), { a: 'c' }))}
      ${linha(
        campo('Endereço', endereco(ed), { w: 46 }),
        campo('Bairro / distrito', X.t(ed, 'xBairro'), { w: 22 }),
        campo('CEP', F.cep(X.t(ed, 'CEP')), { w: 14, a: 'c' }),
        campo('Data da saída/entrada', F.data(dhSai), { a: 'c' }))}
      ${linha(
        campo('Município', X.t(ed, 'xMun'), { w: 34 }),
        campo('Fone / fax', F.fone(X.t(ed, 'fone') || X.t(dest, 'fone')), { w: 18 }),
        campo('UF', X.t(ed, 'UF'), { w: 6, a: 'c' }),
        campo('Inscrição estadual', X.t(dest, 'IE'), { w: 24 }),
        campo('Hora da saída/entrada', hSai, { a: 'c' }))}`;

    // fatura / duplicatas
    const fat = X.el(inf, 'cobr/fat'), dups = X.todos(inf, 'cobr/dup');
    let fatura = '';
    if (fat || dups.length) {
      fatura = secao('Fatura / Duplicatas');
      if (fat) {
        fatura += linha(
          campo('Número', X.t(fat, 'nFat'), { w: 25 }),
          campo('Valor original', F.moeda(X.t(fat, 'vOrig')), { w: 25, a: 'd' }),
          campo('Valor do desconto', F.moeda(X.t(fat, 'vDesc')), { w: 25, a: 'd' }),
          campo('Valor líquido', F.moeda(X.t(fat, 'vLiq')), { a: 'd' }));
      }
      if (dups.length) {
        fatura += `<div class="dups">${dups.map(d => `
          <div class="dup">
            <div><span>Num.</span> ${e(X.t(d, 'nDup'))}</div>
            <div><span>Venc.</span> ${e(F.data(X.t(d, 'dVenc')))}</div>
            <div><span>Valor</span> R$ ${e(F.moeda(X.t(d, 'vDup')))}</div>
          </div>`).join('')}</div>`;
      }
    }

    const v = n => F.moeda0(X.t(tot, n));
    const imposto = `
      ${secao('Cálculo do imposto')}
      ${linha(
        campo('Base de cálc. do ICMS', v('vBC'), { a: 'd' }),
        campo('Valor do ICMS', v('vICMS'), { a: 'd' }),
        campo('Base de cálc. ICMS S.T.', v('vBCST'), { a: 'd' }),
        campo('Valor do ICMS subst.', v('vST'), { a: 'd' }),
        campo('V. imp. importação', v('vII'), { a: 'd' }),
        campo('V. ICMS UF remet.', v('vICMSUFRemet'), { a: 'd' }),
        campo('V. FCP UF dest.', F.moeda0(X.t(tot, 'vFCPUFDest') || X.t(tot, 'vFCP')), { a: 'd' }),
        campo('V. total produtos', v('vProd'), { a: 'd' }))}
      ${linha(
        campo('Valor do frete', v('vFrete'), { a: 'd' }),
        campo('Valor do seguro', v('vSeg'), { a: 'd' }),
        campo('Desconto', v('vDesc'), { a: 'd' }),
        campo('Outras despesas', v('vOutro'), { a: 'd' }),
        campo('Valor total IPI', v('vIPI'), { a: 'd' }),
        campo('V. ICMS UF dest.', v('vICMSUFDest'), { a: 'd' }),
        campo('V. tot. trib.', v('vTotTrib'), { a: 'd' }),
        campo('Valor total da nota', v('vNF'), { a: 'd', cls: 'destaque' }))}`;

    // transporte
    const tr = X.el(transp, 'transporta'), veic = X.el(transp, 'veicTransp'), vols = X.todos(transp, 'vol');
    const vol0 = vols[0];
    const somaVol = n => { const s = vols.map(x => X.t(x, n)).filter(Boolean); return s.length ? String(F.soma(...s)) : ''; };
    const modFrete = X.t(transp, 'modFrete');
    const transporte = `
      ${secao('Transportador / Volumes transportados')}
      ${linha(
        campo('Nome / razão social', X.t(tr, 'xNome'), { w: 30 }),
        campo('Frete por conta', MOD_FRETE[modFrete] || modFrete, { w: 19 }),
        campo('Código ANTT', X.t(veic, 'RNTC'), { w: 11 }),
        campo('Placa do veículo', X.t(veic, 'placa'), { w: 11 }),
        campo('UF', X.t(veic, 'UF'), { w: 5, a: 'c' }),
        campo('CNPJ / CPF', F.doc(X.t(tr, 'CNPJ') || X.t(tr, 'CPF'))))}
      ${linha(
        campo('Endereço', X.t(tr, 'xEnder'), { w: 43 }),
        campo('Município', X.t(tr, 'xMun'), { w: 28 }),
        campo('UF', X.t(tr, 'UF'), { w: 5, a: 'c' }),
        campo('Inscrição estadual', X.t(tr, 'IE')))}
      ${linha(
        campo('Quantidade', somaVol('qVol'), { w: 12, a: 'd' }),
        campo('Espécie', X.t(vol0, 'esp'), { w: 18 }),
        campo('Marca', X.t(vol0, 'marca'), { w: 18 }),
        campo('Numeração', X.t(vol0, 'nVol'), { w: 18 }),
        campo('Peso bruto', F.dec(somaVol('pesoB'), 3, 3), { w: 17, a: 'd' }),
        campo('Peso líquido', F.dec(somaVol('pesoL'), 3, 3), { a: 'd' }))}`;

    // produtos
    const linhas = X.todos(inf, 'det').map(d => {
      const p = X.el(d, 'prod'), imp = X.el(d, 'imposto');
      const icms = X.el(imp, 'ICMS')?.firstElementChild || null;
      const ipi = X.el(imp, 'IPI/IPITrib');
      const cst = X.t(icms, 'orig') + (X.t(icms, 'CST') || X.t(icms, 'CSOSN'));
      const adic = X.t(d, 'infAdProd');
      return `<tr>
        <td>${e(X.t(p, 'cProd'))}</td>
        <td class="desc">${e(X.t(p, 'xProd'))}${adic ? `<div class="inf-ad">${e(adic)}</div>` : ''}</td>
        <td class="c">${e(X.t(p, 'NCM'))}</td>
        <td class="c">${e(cst)}</td>
        <td class="c">${e(X.t(p, 'CFOP'))}</td>
        <td class="c">${e(X.t(p, 'uCom'))}</td>
        <td class="d">${e(F.enxuto(X.t(p, 'qCom'), 4, 4))}</td>
        <td class="d">${e(F.enxuto(X.t(p, 'vUnCom'), 4, 10))}</td>
        <td class="d">${e(F.moeda(X.t(p, 'vProd')))}</td>
        <td class="d">${e(F.moeda(X.t(p, 'vDesc')))}</td>
        <td class="d">${e(F.moeda(X.t(icms, 'vBC')))}</td>
        <td class="d">${e(F.moeda(X.t(icms, 'vICMS')))}</td>
        <td class="d">${e(F.moeda(X.t(ipi, 'vIPI')))}</td>
        <td class="d">${e(F.dec(X.t(icms, 'pICMS'), 2, 4))}</td>
        <td class="d">${e(F.dec(X.t(ipi, 'pIPI'), 2, 4))}</td>
      </tr>`;
    }).join('');
    const produtos = `
      ${secao('Dados dos produtos / serviços')}
      <table class="itens">
        <colgroup>
          <col style="width:8%"><col><col style="width:6%"><col style="width:4%"><col style="width:4.5%">
          <col style="width:3.5%"><col style="width:6.5%"><col style="width:7%"><col style="width:7.5%">
          <col style="width:5.5%"><col style="width:6.5%"><col style="width:5.5%"><col style="width:5%">
          <col style="width:4.5%"><col style="width:4.5%">
        </colgroup>
        <thead><tr>
          <th>Código produto</th><th>Descrição do produto / serviço</th><th>NCM/SH</th><th>O/CST</th><th>CFOP</th>
          <th>UN</th><th>Quant.</th><th>Valor unit.</th><th>Valor total</th><th>Valor desc.</th>
          <th>B. cálc. ICMS</th><th>Valor ICMS</th><th>Valor IPI</th><th>Alíq. ICMS</th><th>Alíq. IPI</th>
        </tr></thead>
        <tbody>${linhas}</tbody>
      </table>`;

    // ISSQN
    const iss = X.el(inf, 'total/ISSQNtot');
    const issqn = iss ? `
      ${secao('Cálculo do ISSQN')}
      ${linha(
        campo('Inscrição municipal', X.t(emit, 'IM'), { w: 25 }),
        campo('Valor total dos serviços', F.moeda0(X.t(iss, 'vServ')), { w: 25, a: 'd' }),
        campo('Base de cálculo do ISSQN', F.moeda0(X.t(iss, 'vBC')), { w: 25, a: 'd' }),
        campo('Valor do ISSQN', F.moeda0(X.t(iss, 'vISS')), { a: 'd' }))}` : '';

    // dados adicionais
    const obs = X.todos(infAdic, 'obsCont').map(o => `${o.getAttribute('xCampo')}: ${X.t(o, 'xTexto')}`);
    const fisco = X.t(infAdic, 'infAdFisco');
    const compl = [fisco && `Inf. fisco: ${fisco}`, X.t(infAdic, 'infCpl'), ...obs].filter(Boolean).join('\n');
    const adicionais = `
      ${secao('Dados adicionais')}
      ${linha(
        campo('Informações complementares', compl, { w: 68, cls: 'adic' }),
        campo('Reservado ao fisco', '', { cls: 'adic' }))}`;

    if (rtc) {
      // NT 2026.010: transporte e QR Code só quando há dados no XML (item 4.6).
      const temTransp = tr || veic || vols.length;
      const qrBox = qr ? `<div class="campo nfe-qr" style="flex:0 0 32mm"><div class="rot">QR Code</div><img src="${e(qr)}" alt="QR Code da NF-e"></div>` : '';
      const adicRtc = `
        ${secao('Dados adicionais')}
        <div class="linha fim-rtc">${campo('Informações complementares', compl, { w: qr ? 50 : 60, cls: 'adic' })}${campo('Reservado ao fisco', '', { cls: 'adic' })}${qrBox}</div>`;
      return `<div class="folha a4 danfe-nfe">${marcas(X.t(ide, 'tpAmb'), prot, 'NF-e')}${canhoto}${cab}${destinatario}${fatura}${totaisRtc(inf)}${issqn}${temTransp ? transporte : ''}${areaItens(produtosRtc(inf))}${adicRtc}</div>`;
    }
    return `<div class="folha a4 danfe-nfe">${marcas(X.t(ide, 'tpAmb'), prot, 'NF-e')}${canhoto}${cab}${destinatario}${fatura}${imposto}${transporte}${areaItens(produtos)}${issqn}${adicionais}</div>`;
  }

  // ======================================================================
  // DANFE NFC-e (modelo 65)
  // ======================================================================
  function danfeNfce(xml, qr) {
    const inf = X.infNFe(xml);
    const ide = X.el(inf, 'ide'), emit = X.el(inf, 'emit'), ee = X.el(emit, 'enderEmit');
    const dest = X.el(inf, 'dest'), tot = X.el(inf, 'total/ICMSTot');
    const supl = X.desc(xml, 'infNFeSupl'), prot = X.desc(xml, 'infProt');
    const chave = (inf.getAttribute('Id') || '').replace(/\D/g, '') || X.t(prot, 'chNFe');
    const dets = X.todos(inf, 'det');

    const itens = dets.map(d => {
      const p = X.el(d, 'prod');
      return `<tr>
        <td>${e(X.t(p, 'cProd'))}</td>
        <td>${e(X.t(p, 'xProd'))}</td>
        <td class="d">${e(F.enxuto(X.t(p, 'qCom'), 0, 4))}</td>
        <td>${e(X.t(p, 'uCom'))}</td>
        <td class="d">${e(F.enxuto(X.t(p, 'vUnCom'), 2, 4))}</td>
        <td class="d">${e(F.moeda(X.t(p, 'vProd')))}</td>
      </tr>`;
    }).join('');

    const pagEl = X.el(inf, 'pag');
    let detPag = X.todos(pagEl, 'detPag');
    if (!detPag.length) detPag = X.todos(inf, 'pag'); // leiaute 3.10
    const pagamentos = detPag.map(p => {
      const tp = X.t(p, 'tPag');
      return `<div class="c-l"><span>${e(TP_PAG[tp] || tp)}</span><span>${e(F.moeda(X.t(p, 'vPag')))}</span></div>`;
    }).join('');
    const troco = X.t(pagEl, 'vTroco');
    const desconto = Number(X.t(tot, 'vDesc')) || 0;
    const acresc = F.soma(X.t(tot, 'vFrete'), X.t(tot, 'vSeg'), X.t(tot, 'vOutro'));

    const ed = X.el(dest, 'enderDest');
    const docDest = X.t(dest, 'CNPJ') || X.t(dest, 'CPF') || X.t(dest, 'idEstrangeiro');
    const consumidor = dest
      ? `CONSUMIDOR - ${docDest ? `CPF/CNPJ: ${e(F.doc(docDest))}` : ''} ${e(X.t(dest, 'xNome'))}${ed ? `<br>${e(endereco(ed))} ${e(X.t(ed, 'xBairro'))} ${e(X.t(ed, 'xMun'))}` : ''}`
      : 'CONSUMIDOR NÃO IDENTIFICADO';

    const tpAmb = X.t(ide, 'tpAmb');
    const infCpl = X.t(inf, 'infAdic/infCpl');
    const vTotTrib = X.t(tot, 'vTotTrib');
    const urlChave = X.t(supl, 'urlChave');

    return `<div class="folha cupom">
      ${!prot ? '<div class="alerta-doc">XML sem protocolo de autorização.</div>' : ''}
      <div class="c-centro">
        <b>${e(X.t(emit, 'xNome'))}</b><br>
        CNPJ: ${e(F.doc(X.t(emit, 'CNPJ')))} &nbsp; IE: ${e(X.t(emit, 'IE'))}<br>
        ${e(endereco(ee))}, ${e(X.t(ee, 'xBairro'))}, ${e(X.t(ee, 'xMun'))} - ${e(X.t(ee, 'UF'))}
      </div>
      <div class="c-tit">Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica</div>
      ${tpAmb === '2' ? '<div class="c-alerta">EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL</div>' : ''}
      ${X.t(ide, 'tpEmis') && X.t(ide, 'tpEmis') !== '1' ? '<div class="c-alerta">EMITIDA EM CONTINGÊNCIA</div>' : ''}
      <table class="c-itens">
        <thead><tr><th>Código</th><th>Descrição</th><th class="d">Qtde</th><th>UN</th><th class="d">Vl unit.</th><th class="d">Vl total</th></tr></thead>
        <tbody>${itens}</tbody>
      </table>
      <div class="c-tot">
        <div class="c-l"><span>Qtde. total de itens</span><span>${dets.length}</span></div>
        <div class="c-l"><span>Valor total R$</span><span>${e(F.moeda0(X.t(tot, 'vProd')))}</span></div>
        ${desconto ? `<div class="c-l"><span>Desconto R$</span><span>${e(F.moeda0(desconto))}</span></div>` : ''}
        ${acresc ? `<div class="c-l"><span>Acréscimos R$</span><span>${e(F.moeda0(acresc))}</span></div>` : ''}
        <div class="c-l forte"><span>Valor a pagar R$</span><span>${e(F.moeda0(X.t(tot, 'vNF')))}</span></div>
        <div class="c-l cab-pag"><span>FORMA DE PAGAMENTO</span><span>VALOR PAGO R$</span></div>
        ${pagamentos}
        ${troco ? `<div class="c-l"><span>Troco R$</span><span>${e(F.moeda0(troco))}</span></div>` : ''}
      </div>
      <div class="c-centro c-bloco">
        <b>Consulte pela Chave de Acesso em</b><br>${e(urlChave)}<br>
        <span class="c-chave">${e(F.chave(chave))}</span>
      </div>
      <div class="c-centro c-bloco">${consumidor}</div>
      <div class="c-centro c-bloco">
        <b>NFC-e nº ${e(X.t(ide, 'nNF'))} &nbsp; Série ${e(X.t(ide, 'serie'))} &nbsp; ${e(F.dataHora(X.t(ide, 'dhEmi')))}</b><br>
        ${prot ? `Protocolo de autorização: ${e(X.t(prot, 'nProt'))}<br>Data de autorização: ${e(F.dataHora(X.t(prot, 'dhRecbto')))}` : 'Sem protocolo de autorização'}
      </div>
      <div class="c-qr">${qr ? `<img src="${e(qr)}" alt="QR Code da NFC-e">` : '<div class="sem-qr">QR Code indisponível</div>'}</div>
      ${vTotTrib ? `<div class="c-centro pequeno">Tributos totais incidentes (Lei Federal 12.741/2012): R$ ${e(F.moeda0(vTotTrib))}</div>` : ''}
      ${reformaCupom(X.el(inf, 'total'))}
      ${infCpl ? `<div class="c-obs">${e(infCpl)}</div>` : ''}
    </div>`;
  }

  // ======================================================================
  // DACTE (CT-e modelo 57)
  // ======================================================================
  function parte(titulo, p, tagEnder) {
    if (!p) return `<div class="campo parte" style="flex:1 1 0"><div class="rot">${e(titulo)}</div></div>`;
    const en = X.el(p, tagEnder);
    const l = (r, v) => `<div class="pt-l"><span>${e(r)}</span>${e(v)}</div>`;
    return `<div class="campo parte" style="flex:1 1 0">
      <div class="rot">${e(titulo)}</div>
      <div class="pt-nome">${e(X.t(p, 'xNome'))}</div>
      ${l('Endereço', [endereco(en), X.t(en, 'xBairro')].filter(Boolean).join(' - '))}
      <div class="pt-2">${l('Município', [X.t(en, 'xMun'), X.t(en, 'UF')].filter(Boolean).join(' - '))}${l('CEP', F.cep(X.t(en, 'CEP')))}</div>
      <div class="pt-2">${l('CNPJ/CPF', F.doc(X.t(p, 'CNPJ') || X.t(p, 'CPF')))}${l('IE', X.t(p, 'IE'))}</div>
      <div class="pt-2">${l('País', X.t(en, 'xPais') || 'BRASIL')}${l('Fone', F.fone(X.t(p, 'fone')))}</div>
    </div>`;
  }

  function dacte(xml) {
    const inf = X.infCte(xml);
    const ide = X.el(inf, 'ide'), emit = X.el(inf, 'emit'), ee = X.el(emit, 'enderEmit');
    const rem = X.el(inf, 'rem'), dest = X.el(inf, 'dest'), exped = X.el(inf, 'exped'), receb = X.el(inf, 'receb');
    const vPrest = X.el(inf, 'vPrest'), imp = X.el(inf, 'imp');
    const norm = X.el(inf, 'infCTeNorm'), carga = X.el(norm, 'infCarga'), docs = X.el(norm, 'infDoc');
    const prot = X.desc(xml, 'infProt');
    const chave = (inf.getAttribute('Id') || '').replace(/\D/g, '') || X.t(prot, 'chCTe');
    const nCT = F.numero(X.t(ide, 'nCT'));

    // tomador do serviço
    let tomaCod = X.t(ide, 'toma3/toma') || X.t(ide, 'toma03/toma');
    let tomador = null, tomaEnder = '';
    const toma4 = X.el(ide, 'toma4');
    if (!tomaCod && toma4) { tomaCod = '4'; tomador = toma4; tomaEnder = 'enderToma'; }
    else {
      const mapa = [[rem, 'enderReme'], [exped, 'enderExped'], [receb, 'enderReceb'], [dest, 'enderDest']][Number(tomaCod)];
      if (mapa) [tomador, tomaEnder] = mapa;
    }
    const tomEn = X.el(tomador, tomaEnder);

    const canhoto = `
      <div class="canhoto">
        <div class="pilha" style="flex:1 1 0">
          ${linha(campo('', 'DECLARO QUE RECEBI OS VOLUMES DESTE CONHECIMENTO EM PERFEITO ESTADO PELO QUE DOU POR CUMPRIDO O PRESENTE CONTRATO DE TRANSPORTE', { cls: 'texto-canhoto' }))}
          ${linha(campo('Nome', '', { w: 34 }), campo('RG', '', { w: 18 }), campo('Assinatura / carimbo', '', { w: 28 }), campo('Chegada data/hora', ''))}
        </div>
        <div class="campo canhoto-nf"><b>CT-e</b><div>Nº ${e(nCT)}</div><div>SÉRIE ${e(X.t(ide, 'serie'))}</div></div>
      </div>
      <div class="picote"></div>`;

    const cab = `
      <div class="linha cab">
        <div class="campo emitente" style="flex:0 0 37%">
          <div class="rot">Emitente</div>
          <div class="emit-nome">${e(X.t(emit, 'xNome'))}</div>
          <div class="emit-end">
            ${e(endereco(ee))}<br>
            ${e([X.t(ee, 'xBairro'), F.cep(X.t(ee, 'CEP'))].filter(Boolean).join(' - '))}<br>
            ${e([X.t(ee, 'xMun'), X.t(ee, 'UF')].filter(Boolean).join(' - '))}
            ${X.t(ee, 'fone') ? `<br>Fone: ${e(F.fone(X.t(ee, 'fone')))}` : ''}<br>
            CNPJ: ${e(F.doc(X.t(emit, 'CNPJ') || X.t(emit, 'CPF')))} &nbsp; IE: ${e(X.t(emit, 'IE'))}
          </div>
        </div>
        <div class="campo caixa-doc" style="flex:0 0 17%">
          <div class="caixa-tit">DACTE</div>
          <div class="caixa-sub">Documento Auxiliar do Conhecimento de Transporte Eletrônico</div>
          <div class="caixa-modal"><span>MODAL</span><b>${e(MODAL[X.t(ide, 'modal')] || X.t(ide, 'modal'))}</b></div>
        </div>
        <div class="pilha" style="flex:1 1 0">
          <div class="campo barra">${Code128.svg(chave)}</div>
          ${campo('Chave de acesso', F.chave(chave), { a: 'c', cls: 'chave' })}
          <div class="campo consulta">Consulta de autenticidade no portal nacional do CT-e<br><b>www.cte.fazenda.gov.br/portal</b> ou no site da Sefaz Autorizadora</div>
        </div>
      </div>
      ${linha(
        campo('Modelo', X.t(ide, 'mod'), { w: 8, a: 'c' }),
        campo('Série', X.t(ide, 'serie'), { w: 8, a: 'c' }),
        campo('Número', nCT, { w: 14, a: 'c' }),
        campo('Data e hora de emissão', F.dataHora(X.t(ide, 'dhEmi')), { w: 22, a: 'c' }),
        campo('Protocolo de autorização de uso', prot ? `${X.t(prot, 'nProt')} - ${F.dataHora(X.t(prot, 'dhRecbto'))}` : '', { a: 'c' }))}
      ${linha(
        campo('Tipo do CT-e', TP_CTE[X.t(ide, 'tpCTe')] || X.t(ide, 'tpCTe'), { w: 22 }),
        campo('Tipo do serviço', TP_SERV[X.t(ide, 'tpServ')] || X.t(ide, 'tpServ'), { w: 30 }),
        campo('Tomador do serviço', TOMA[tomaCod] || tomaCod, { w: 22 }),
        campo('Inscrição Suframa', X.t(dest, 'ISUF')))}
      ${linha(campo('CFOP - Natureza da operação', `${X.t(ide, 'CFOP')} - ${X.t(ide, 'natOp')}`))}
      ${linha(
        campo('Início da prestação', `${X.t(ide, 'xMunIni')} - ${X.t(ide, 'UFIni')}`, { w: 50 }),
        campo('Término da prestação', `${X.t(ide, 'xMunFim')} - ${X.t(ide, 'UFFim')}`))}`;

    const partes = `
      <div class="linha">${parte('Remetente', rem, 'enderReme')}${parte('Destinatário', dest, 'enderDest')}</div>
      <div class="linha">${parte('Expedidor', exped, 'enderExped')}${parte('Recebedor', receb, 'enderReceb')}</div>
      ${linha(
        campo('Tomador do serviço', X.t(tomador, 'xNome'), { w: 34 }),
        campo('Endereço', [endereco(tomEn), X.t(tomEn, 'xBairro')].filter(Boolean).join(' - '), { w: 32 }),
        campo('Município / UF', [X.t(tomEn, 'xMun'), X.t(tomEn, 'UF')].filter(Boolean).join(' - '), { w: 16 }),
        campo('CNPJ / CPF', F.doc(X.t(tomador, 'CNPJ') || X.t(tomador, 'CPF'))))}`;

    const qtds = X.todos(carga, 'infQ').map(q =>
      campo(X.t(q, 'tpMed') || 'Quantidade', `${F.enxuto(X.t(q, 'qCarga'), 0, 4)} ${UNID[X.t(q, 'cUnid')] || ''}`, { a: 'd' }));
    const cargaHtml = carga ? `
      ${linha(
        campo('Produto predominante', X.t(carga, 'proPred'), { w: 45 }),
        campo('Outras características da carga', X.t(carga, 'xOutCat'), { w: 30 }),
        campo('Valor total da carga', F.moeda0(X.t(carga, 'vCarga')), { a: 'd' }))}
      ${qtds.length ? `<div class="linha">${qtds.join('')}</div>` : ''}` : '';

    const componentes = componentesCte(vPrest);
    const imposto = impostoCte(imp);

    // documentos originários
    const docLinhas = [];
    for (const n of X.todos(docs, 'infNFe')) {
      const ch = X.t(n, 'chave');
      docLinhas.push(['NF-e', F.doc(ch.slice(6, 20)), F.chave(ch)]);
    }
    for (const n of X.todos(docs, 'infNF')) docLinhas.push([`NF ${X.t(n, 'mod')}`, F.doc(X.t(rem, 'CNPJ') || X.t(rem, 'CPF')), `${X.t(n, 'serie')} / ${X.t(n, 'nDoc')}`]);
    for (const n of X.todos(docs, 'infOutros')) docLinhas.push([X.t(n, 'descOutros') || `Outros (${X.t(n, 'tpDoc')})`, '', X.t(n, 'nDoc')]);
    const documentos = docs ? `
      ${secao('Documentos originários')}
      <table class="itens docs-orig">
        <colgroup><col style="width:14%"><col style="width:22%"><col></colgroup>
        <thead><tr><th>Tipo doc.</th><th>CNPJ/CPF emitente</th><th>Série / nº documento ou chave de acesso</th></tr></thead>
        <tbody>${docLinhas.map(d => `<tr><td>${e(d[0])}</td><td>${e(d[1])}</td><td>${e(d[2])}</td></tr>`).join('')}</tbody>
      </table>` : '';

    const obsCont = X.todos(X.el(inf, 'compl'), 'ObsCont').map(o => `${o.getAttribute('xCampo')}: ${X.t(o, 'xTexto')}`);
    const obsTxt = [X.t(inf, 'compl/xObs'), ...obsCont].filter(Boolean).join('\n');
    const obs = `${secao('Observações')}${linha(campo('', obsTxt, { cls: 'adic' }))}`;

    const rodo = X.el(inf, 'infCTeNorm/infModal/rodo');
    const modal = rodo ? `
      ${secao('Informações específicas do modal rodoviário')}
      ${linha(
        campo('RNTRC da empresa', X.t(rodo, 'RNTRC'), { w: 30 }),
        campo('Data prevista de entrega', F.data(X.t(rodo, 'dPrev'))),
        campo('Este conhecimento de transporte atende à legislação de transporte rodoviário em vigor', '', { w: 50 }))}` : '';

    return `<div class="folha a4">${marcas(X.t(ide, 'tpAmb'), prot, 'CT-e')}${canhoto}${cab}${partes}${cargaHtml}${componentes}${imposto}${documentos}${obs}${modal}</div>`;
  }

  // Quadros comuns ao DACTE e ao DACTE OS.
  function componentesCte(vPrest) {
    const comps = X.todos(vPrest, 'Comp');
    return `
      ${secao('Componentes do valor da prestação do serviço')}
      <div class="linha">
        <div class="campo" style="flex:1 1 0"><div class="comps">${comps.map(c =>
          `<div class="comp"><span>${e(X.t(c, 'xNome'))}</span><b>${e(F.moeda0(X.t(c, 'vComp')))}</b></div>`).join('') || '&nbsp;'}</div></div>
        <div class="pilha" style="flex:0 0 22%">
          ${campo('Valor total do serviço', F.moeda0(X.t(vPrest, 'vTPrest')), { a: 'd', cls: 'destaque' })}
          ${campo('Valor a receber', F.moeda0(X.t(vPrest, 'vRec')), { a: 'd', cls: 'destaque' })}
        </div>
      </div>`;
  }

  function impostoCte(imp) {
    const icmsEl = X.el(imp, 'ICMS')?.firstElementChild || null;
    let sit = '';
    if (icmsEl) {
      const cst = X.t(icmsEl, 'CST');
      if (icmsEl.localName === 'ICMSSN') sit = 'SIMPLES NACIONAL';
      else if (icmsEl.localName === 'ICMSOutraUF') sit = '90 - ICMS devido à UF de origem da prestação';
      else sit = CST_ICMS_CTE[cst] || cst;
    }
    return `
      ${secao('Informações relativas ao imposto')}
      ${linha(
        campo('Situação tributária', sit, { w: 34 }),
        campo('Base de cálculo', F.moeda0(X.t(icmsEl, 'vBC') || X.t(icmsEl, 'vBCOutraUF') || X.t(icmsEl, 'vBCSTRet')), { a: 'd' }),
        campo('Alíq. ICMS', F.dec(X.t(icmsEl, 'pICMS') || X.t(icmsEl, 'pICMSOutraUF') || X.t(icmsEl, 'pICMSSTRet'), 2, 4), { a: 'd' }),
        campo('Valor ICMS', F.moeda0(X.t(icmsEl, 'vICMS') || X.t(icmsEl, 'vICMSOutraUF') || X.t(icmsEl, 'vICMSSTRet')), { a: 'd' }),
        campo('% Red. BC', F.dec(X.t(icmsEl, 'pRedBC') || X.t(icmsEl, 'pRedBCOutraUF'), 2, 4), { a: 'd' }),
        campo('V. tot. trib.', F.moeda(X.t(imp, 'vTotTrib')), { a: 'd' }))}`;
  }

  // ======================================================================
  // DACTE OS (CT-e OS modelo 67): transporte de pessoas, de valores e excesso de bagagem.
  // Sem remetente/destinatário nem carga: tem tomador, descrição do serviço, documentos referenciados
  // e o modal rodoviário de fretamento (TAF ou nº do registro estadual, veículo, tipo de fretamento).
  // ======================================================================
  const TP_FRETAMENTO = { 1: 'EVENTUAL', 2: 'CONTÍNUO' };
  const RESP_SEG_OS = { 4: 'EMITENTE DO CT-E OS', 5: 'TOMADOR DO SERVIÇO' };

  function dacteOs(xml, qr) {
    const inf = X.infCte(xml);
    const ide = X.el(inf, 'ide'), emit = X.el(inf, 'emit'), ee = X.el(emit, 'enderEmit');
    const toma = X.el(inf, 'toma'), te = X.el(toma, 'enderToma');
    const vPrest = X.el(inf, 'vPrest'), imp = X.el(inf, 'imp');
    const norm = X.el(inf, 'infCTeNorm'), serv = X.el(norm, 'infServico');
    const prot = X.desc(xml, 'infProt');
    const chave = (inf.getAttribute('Id') || '').replace(/\D/g, '') || X.t(prot, 'chCTe');
    const nCT = F.numero(X.t(ide, 'nCT'));
    const lugar = (mun, uf) => [mun, uf].filter(Boolean).join(' - ');

    const cab = `
      <div class="linha cab">
        <div class="campo emitente" style="flex:0 0 37%">
          <div class="rot">Emitente</div>
          <div class="emit-nome">${e(X.t(emit, 'xNome'))}</div>
          <div class="emit-end">
            ${X.t(emit, 'xFant') ? `${e(X.t(emit, 'xFant'))}<br>` : ''}
            ${e(endereco(ee))}<br>
            ${e([X.t(ee, 'xBairro'), F.cep(X.t(ee, 'CEP'))].filter(Boolean).join(' - '))}<br>
            ${e(lugar(X.t(ee, 'xMun'), X.t(ee, 'UF')))}
            ${X.t(ee, 'fone') ? `<br>Fone: ${e(F.fone(X.t(ee, 'fone')))}` : ''}<br>
            CNPJ: ${e(F.doc(X.t(emit, 'CNPJ')))} &nbsp; IE: ${e(X.t(emit, 'IE'))}
          </div>
        </div>
        <div class="campo caixa-doc" style="flex:0 0 17%">
          <div class="caixa-tit">DACTE OS</div>
          <div class="caixa-sub">Documento Auxiliar do Conhecimento de Transporte Eletrônico para Outros Serviços</div>
          <div class="caixa-modal"><span>MODAL</span><b>${e(MODAL[X.t(ide, 'modal')] || X.t(ide, 'modal'))}</b></div>
        </div>
        <div class="pilha" style="flex:1 1 0">
          <div class="campo barra">${Code128.svg(chave)}</div>
          ${campo('Chave de acesso', F.chave(chave), { a: 'c', cls: 'chave' })}
          <div class="linha" style="flex:1 1 auto">
            <div class="campo consulta" style="flex:1 1 0">Consulta de autenticidade no portal nacional do CT-e<br><b>www.cte.fazenda.gov.br/portal</b> ou no site da Sefaz Autorizadora</div>
            <div class="campo nfe-qr" style="flex:0 0 25mm">${qr ? `<img src="${e(qr)}" alt="QR Code do CT-e OS">` : ''}</div>
          </div>
        </div>
      </div>
      ${linha(
        campo('Modelo', X.t(ide, 'mod'), { w: 8, a: 'c' }),
        campo('Série', X.t(ide, 'serie'), { w: 8, a: 'c' }),
        campo('Número', nCT, { w: 14, a: 'c' }),
        campo('Data e hora de emissão', F.dataHora(X.t(ide, 'dhEmi')), { w: 22, a: 'c' }),
        campo('Protocolo de autorização de uso', prot ? `${X.t(prot, 'nProt')} - ${F.dataHora(X.t(prot, 'dhRecbto'))}` : '', { a: 'c' }))}
      ${linha(
        campo('Tipo do CT-e', TP_CTE[X.t(ide, 'tpCTe')] || X.t(ide, 'tpCTe'), { w: 26 }),
        campo('Tipo do serviço', TP_SERV[X.t(ide, 'tpServ')] || X.t(ide, 'tpServ'), { w: 30 }),
        campo('CFOP - Natureza da operação', `${X.t(ide, 'CFOP')} - ${X.t(ide, 'natOp')}`))}
      ${linha(
        campo('Início da prestação', lugar(X.t(ide, 'xMunIni'), X.t(ide, 'UFIni')), { w: 34 }),
        campo('Término da prestação', lugar(X.t(ide, 'xMunFim'), X.t(ide, 'UFFim')), { w: 34 }),
        campo('Percurso do veículo', X.todos(ide, 'infPercurso').map(p => X.t(p, 'UFPer')).join(' › ')))}`;

    const tomador = `
      ${secao('Tomador do serviço')}
      ${linha(
        campo('Nome / razão social', X.t(toma, 'xNome'), { w: 46 }),
        campo('CNPJ / CPF', F.doc(X.t(toma, 'CNPJ') || X.t(toma, 'CPF')), { w: 22 }),
        campo('Inscrição estadual', X.t(toma, 'IE'), { w: 16 }),
        campo('Fone', F.fone(X.t(toma, 'fone'))))}
      ${linha(
        campo('Endereço', [endereco(te), X.t(te, 'xBairro')].filter(Boolean).join(' - '), { w: 46 }),
        campo('Município', lugar(X.t(te, 'xMun'), X.t(te, 'UF')), { w: 22 }),
        campo('CEP', F.cep(X.t(te, 'CEP')), { w: 16 }),
        campo('País', X.t(te, 'xPais') || 'BRASIL'))}`;

    const servico = `
      ${secao('Informações da prestação do serviço')}
      ${linha(
        campo('Quantidade', F.enxuto(X.t(serv, 'infQ/qCarga'), 0, 4), { w: 14, a: 'd' }),
        campo('Descrição do serviço prestado', X.t(serv, 'xDescServ')),
        campo('Características adicionais do serviço', X.t(inf, 'compl/xCaracSer') || X.t(inf, 'compl/xCaracAd'), { w: 30 }))}`;

    const fed = X.el(imp, 'infTribFed');
    const federais = fed ? linha(
      campo('PIS', F.moeda(X.t(fed, 'vPIS')), { a: 'd' }), campo('COFINS', F.moeda(X.t(fed, 'vCOFINS')), { a: 'd' }),
      campo('IR', F.moeda(X.t(fed, 'vIR')), { a: 'd' }), campo('INSS', F.moeda(X.t(fed, 'vINSS')), { a: 'd' }),
      campo('CSLL', F.moeda(X.t(fed, 'vCSLL')), { a: 'd' })) : '';

    const refs = X.todos(norm, 'infDocRef');
    const documentos = refs.length ? `
      ${secao('Documentos referenciados')}
      <table class="itens docs-orig">
        <colgroup><col style="width:18%"><col style="width:12%"><col style="width:16%"><col style="width:16%"><col></colgroup>
        <thead><tr><th>Número / chave do BP-e</th><th>Série</th><th>Emissão</th><th>Valor</th><th></th></tr></thead>
        <tbody>${refs.map(r => X.t(r, 'chBPe')
          ? `<tr><td colspan="5">BP-e ${e(F.chave(X.t(r, 'chBPe')))}</td></tr>`
          : `<tr><td>${e(X.t(r, 'nDoc'))}</td><td>${e([X.t(r, 'serie'), X.t(r, 'subserie')].filter(Boolean).join(' / '))}</td>` +
            `<td>${e(F.data(X.t(r, 'dEmi')))}</td><td class="d">${e(F.moeda(X.t(r, 'vDoc')))}</td><td></td></tr>`).join('')}</tbody>
      </table>` : '';

    const segs = X.todos(norm, 'seg');
    const seguro = segs.length ? `
      ${secao('Seguro')}
      ${segs.map(s => linha(
        campo('Responsável', RESP_SEG_OS[X.t(s, 'respSeg')] || X.t(s, 'respSeg'), { w: 30 }),
        campo('Seguradora', X.t(s, 'xSeg'), { w: 40 }),
        campo('Nº da apólice', X.t(s, 'nApol')))).join('')}` : '';

    const obsCont = X.todos(X.el(inf, 'compl'), 'ObsCont').map(o => `${o.getAttribute('xCampo')}: ${X.t(o, 'xTexto')}`);
    const obsTxt = [X.t(inf, 'compl/xObs'), ...obsCont, X.t(imp, 'infAdFisco')].filter(Boolean).join('\n');
    const obs = `${secao('Observações')}${linha(campo('', obsTxt, { cls: 'adic' }))}`;

    const rodo = X.el(norm, 'infModal/rodoOS');
    const veic = X.el(rodo, 'veic'), fret = X.el(rodo, 'infFretamento');
    const modal = rodo ? `
      ${secao('Informações específicas do modal rodoviário')}
      ${linha(
        campo(X.t(rodo, 'TAF') ? 'Termo de autorização de fretamento (TAF)' : 'Nº do registro estadual', X.t(rodo, 'TAF') || X.t(rodo, 'NroRegEstadual'), { w: 30 }),
        campo('Placa do veículo', X.t(veic, 'placa'), { w: 14, a: 'c' }),
        campo('UF', X.t(veic, 'UF'), { w: 6, a: 'c' }),
        campo('RENAVAM', X.t(veic, 'RENAVAM'), { w: 16 }),
        campo('Tipo de fretamento', TP_FRETAMENTO[X.t(fret, 'tpFretamento')] || X.t(fret, 'tpFretamento'), { w: 14 }),
        campo('Data e hora da viagem', F.dataHora(X.t(fret, 'dhViagem'))))}
      ${X.el(veic, 'prop') ? linha(
        campo('Proprietário do veículo', X.t(veic, 'prop/xNome'), { w: 46 }),
        campo('CNPJ / CPF', F.doc(X.t(veic, 'prop/CNPJ') || X.t(veic, 'prop/CPF')), { w: 22 }),
        campo('TAF / registro estadual', X.t(veic, 'prop/TAF') || X.t(veic, 'prop/NroRegEstadual'))) : ''}` : '';

    return `<div class="folha a4">${marcas(X.t(ide, 'tpAmb'), prot, 'CT-e OS')}${cab}${tomador}${servico}${componentesCte(vPrest)}${impostoCte(imp)}${federais}${documentos}${seguro}${obs}${modal}</div>`;
  }

  // ======================================================================
  // DAMDFE (MDF-e modelo 58), conforme o leiaute do Manual de Orientação do Contribuinte do MDF-e
  // ======================================================================
  const MODAL_MDFE = { 1: 'RODOVIÁRIO', 2: 'AÉREO', 3: 'AQUAVIÁRIO', 4: 'FERROVIÁRIO' };
  const TP_EMIT_MDFE = { 1: 'Prestador de serviço de transporte', 2: 'Transportador de carga própria', 3: 'Prestador de serviço (CT-e globalizado)' };
  const RESP_SEG = { 1: 'Emitente do MDF-e', 2: 'Contratante do serviço de transporte' };
  const TP_CARGA = {
    '01': 'Granel sólido', '02': 'Granel líquido', '03': 'Frigorificada', '04': 'Conteinerizada', '05': 'Carga geral',
    '06': 'Neogranel', '07': 'Perigosa (granel sólido)', '08': 'Perigosa (granel líquido)', '09': 'Perigosa (frigorificada)',
    '10': 'Perigosa (conteinerizada)', '11': 'Perigosa (carga geral)', '12': 'Granel pressurizada',
  };

  function damdfe(xml, qr) {
    const inf = X.infMDFe(xml);
    const ide = X.el(inf, 'ide'), emit = X.el(inf, 'emit'), ee = X.el(emit, 'enderEmit');
    const tot = X.el(inf, 'tot'), modal = X.el(inf, 'infModal');
    const rodo = X.el(modal, 'rodo'), antt = X.el(rodo, 'infANTT');
    const prot = X.desc(xml, 'infProt');
    const chave = (inf.getAttribute('Id') || '').replace(/\D/g, '') || X.t(prot, 'chMDFe');
    const descargas = X.todos(inf, 'infDoc/infMunDescarga');
    const unid = X.t(tot, 'cUnid') === '02' ? 'TON' : 'KG';

    const cab = `
      <div class="linha cab">
        <div class="campo emitente" style="flex:1 1 0">
          <div class="rot">Emitente</div>
          <div class="emit-nome">${e(X.t(emit, 'xNome'))}</div>
          <div class="emit-end">
            CNPJ/CPF: ${e(F.doc(X.t(emit, 'CNPJ') || X.t(emit, 'CPF')))} &nbsp; IE: ${e(X.t(emit, 'IE'))}
            ${X.t(antt, 'RNTRC') ? ` &nbsp; RNTRC: ${e(X.t(antt, 'RNTRC'))}` : ''}<br>
            ${e(endereco(ee))}${X.t(ee, 'xBairro') ? ` - ${e(X.t(ee, 'xBairro'))}` : ''}<br>
            ${e([X.t(ee, 'xMun'), X.t(ee, 'UF')].filter(Boolean).join(' - '))}${X.t(ee, 'CEP') ? ` - CEP ${e(F.cep(X.t(ee, 'CEP')))}` : ''}
            ${X.t(ee, 'fone') ? `<br>Fone: ${e(F.fone(X.t(ee, 'fone')))}` : ''}
          </div>
        </div>
        <div class="campo mdfe-qr" style="flex:0 0 36mm">
          ${qr ? `<img src="${e(qr)}" alt="QR Code do MDF-e">` : '<div class="sem-qr">QR Code indisponível</div>'}
        </div>
      </div>
      <div class="linha"><div class="campo mdfe-titulo" style="flex:1 1 0">
        <b>DAMDFE</b> - Documento Auxiliar de Manifesto Eletrônico de Documentos Fiscais
      </div></div>
      ${linha(
        campo('Modelo', X.t(ide, 'mod'), { w: 8, a: 'c' }),
        campo('Série', X.t(ide, 'serie'), { w: 8, a: 'c' }),
        campo('Número', F.numero(X.t(ide, 'nMDF')), { w: 14, a: 'c' }),
        campo('FL', '1/1', { w: 6, a: 'c' }),
        campo('Data e hora de emissão', F.dataHora(X.t(ide, 'dhEmi')), { w: 22, a: 'c' }),
        campo('UF carreg.', X.t(ide, 'UFIni'), { w: 10, a: 'c' }),
        campo('UF descarreg.', X.t(ide, 'UFFim'), { w: 12, a: 'c' }),
        campo('Modal', MODAL_MDFE[X.t(ide, 'modal')] || X.t(ide, 'modal'), { a: 'c' }))}
      <div class="linha">
        <div class="pilha" style="flex:1 1 0">
          <div class="campo barra">${Code128.svg(chave)}</div>
          ${campo('Chave de acesso', F.chave(chave), { a: 'c', cls: 'chave' })}
        </div>
        <div class="pilha" style="flex:0 0 40%">
          ${campo('Protocolo de autorização', prot ? `${X.t(prot, 'nProt')} - ${F.dataHora(X.t(prot, 'dhRecbto'))}` : '', { a: 'c', cls: 'destaque' })}
          <div class="campo consulta">Consulte em<br><b>dfe-portal.svrs.rs.gov.br/MDFE/Consulta</b></div>
        </div>
      </div>`;

    const munCarrega = X.todos(ide, 'infMunCarrega').map(m => X.t(m, 'xMunCarrega')).filter(Boolean);
    const percurso = [X.t(ide, 'UFIni'), ...X.todos(ide, 'infPercurso').map(p => X.t(p, 'UFPer')), X.t(ide, 'UFFim')].filter(Boolean);
    const viagem = `
      ${linha(
        campo('Tipo do emitente', TP_EMIT_MDFE[X.t(ide, 'tpEmit')] || X.t(ide, 'tpEmit'), { w: 34 }),
        campo('Município(s) de carregamento', munCarrega.join(', ')),
        campo('Percurso (UFs)', percurso.join(' → '), { w: 22 }),
        campo('Início da viagem', F.dataHora(X.t(ide, 'dhIniViagem')), { w: 16, a: 'c' }))}`;

    const totais = `
      ${secao(`Modal ${(MODAL_MDFE[X.t(ide, 'modal')] || '').toLowerCase()} de carga`)}
      ${linha(
        campo('Qtd. CT-e', X.t(tot, 'qCTe') || '0', { a: 'c', cls: 'destaque' }),
        campo('Qtd. NF-e', X.t(tot, 'qNFe') || '0', { a: 'c', cls: 'destaque' }),
        campo('Qtd. MDF-e', X.t(tot, 'qMDFe') || '0', { a: 'c', cls: 'destaque' }),
        campo(`Peso total (${unid})`, F.enxuto(X.t(tot, 'qCarga'), 0, 4), { a: 'c', cls: 'destaque' }),
        campo('Valor total da carga', F.moeda0(X.t(tot, 'vCarga')), { a: 'd', cls: 'destaque' }))}`;

    // Veículos (tração + reboques) e condutores, lado a lado, como no DAMDFE.
    const tracao = X.el(rodo, 'veicTracao');
    const veiculos = [tracao, ...X.todos(rodo, 'veicReboque')].filter(Boolean);
    const rntrcVeic = v => X.t(v, 'prop/RNTRC') || X.t(antt, 'RNTRC');
    const condutores = X.todos(tracao, 'condutor');
    const pedagios = X.todos(antt, 'valePed/disp');
    const rodoHtml = rodo ? `
      <div class="linha">
        <div class="campo" style="flex:1 1 0">
          <div class="rot">Veículo</div>
          <table class="mini"><thead><tr><th>Placa</th><th>RNTRC</th><th>UF</th><th>Tara (kg)</th></tr></thead><tbody>
            ${veiculos.map(v => `<tr><td><b>${e(X.t(v, 'placa'))}</b></td><td>${e(rntrcVeic(v))}</td><td>${e(X.t(v, 'UF'))}</td><td>${e(X.t(v, 'tara'))}</td></tr>`).join('')}
          </tbody></table>
        </div>
        <div class="campo" style="flex:1 1 0">
          <div class="rot">Condutor</div>
          <table class="mini"><thead><tr><th>CPF</th><th>Nome</th></tr></thead><tbody>
            ${condutores.map(c => `<tr><td>${e(F.doc(X.t(c, 'CPF')))}</td><td>${e(X.t(c, 'xNome'))}</td></tr>`).join('')}
          </tbody></table>
        </div>
      </div>
      ${pedagios.length ? `<div class="linha"><div class="campo" style="flex:1 1 0">
        <div class="rot">Vale-pedágio</div>
        <table class="mini"><thead><tr><th>Responsável CNPJ/CPF</th><th>Fornecedora CNPJ</th><th>Nº comprovante</th><th>Valor</th></tr></thead><tbody>
          ${pedagios.map(p => `<tr><td>${e(F.doc(X.t(p, 'CNPJPg') || X.t(p, 'CPFPg')))}</td><td>${e(F.doc(X.t(p, 'CNPJForn')))}</td><td>${e(X.t(p, 'nCompra'))}</td><td>${e(F.moeda(X.t(p, 'vValePed')))}</td></tr>`).join('')}
        </tbody></table></div></div>` : ''}
      ${X.todos(antt, 'infCIOT').length ? linha(campo('CIOT', X.todos(antt, 'infCIOT').map(c => `${X.t(c, 'CIOT')} (${F.doc(X.t(c, 'CNPJ') || X.t(c, 'CPF'))})`).join(' · '))) : ''}` : '';

    // Documentos por município de descarregamento.
    const docLinhas = [];
    for (const m of descargas) {
      const mun = X.t(m, 'xMunDescarga');
      for (const d of X.todos(m, 'infCTe')) docLinhas.push([mun, 'CT-e', X.t(d, 'chCTe')]);
      for (const d of X.todos(m, 'infNFe')) docLinhas.push([mun, 'NF-e', X.t(d, 'chNFe')]);
      for (const d of X.todos(m, 'infMDFeTransp')) docLinhas.push([mun, 'MDF-e', X.t(d, 'chMDFe')]);
    }
    const documentos = docLinhas.length ? `
      ${secao('Documentos vinculados (por município de descarregamento)')}
      <table class="itens docs-orig">
        <colgroup><col style="width:28%"><col style="width:10%"><col></colgroup>
        <thead><tr><th>Município de descarregamento</th><th>Tipo</th><th>Chave de acesso</th></tr></thead>
        <tbody>${docLinhas.map(d => `<tr><td>${e(d[0])}</td><td>${e(d[1])}</td><td>${e(F.chave(d[2]))}</td></tr>`).join('')}</tbody>
      </table>` : '';

    const prod = X.el(inf, 'prodPred');
    const seguros = X.todos(inf, 'seg');
    const lacres = [...X.todos(inf, 'lacres'), ...X.todos(rodo, 'lacRodo')].map(l => X.t(l, 'nLacre')).filter(Boolean);
    const outros = `
      ${prod ? linha(
        campo('Produto predominante', X.t(prod, 'xProd'), { w: 45 }),
        campo('Tipo de carga', TP_CARGA[X.t(prod, 'tpCarga')] || X.t(prod, 'tpCarga'), { w: 25 }),
        campo('NCM', X.t(prod, 'NCM'), { w: 12, a: 'c' }),
        campo('GTIN', X.t(prod, 'cEAN'), { a: 'c' })) : ''}
      ${seguros.length ? `${secao('Seguro da carga')}
        <table class="itens docs-orig"><thead><tr><th>Responsável</th><th>Seguradora</th><th>Apólice</th><th>Averbação</th></tr></thead><tbody>
        ${seguros.map(s => `<tr><td>${e(RESP_SEG[X.t(s, 'infResp/respSeg')] || '')} ${e(F.doc(X.t(s, 'infResp/CNPJ') || X.t(s, 'infResp/CPF')))}</td>` +
          `<td>${e(X.t(s, 'infSeg/xSeg'))} ${e(F.doc(X.t(s, 'infSeg/CNPJ')))}</td><td>${e(X.t(s, 'nApol'))}</td>` +
          `<td>${e(X.todos(s, 'nAver').map(a => X.t(a)).join(', '))}</td></tr>`).join('')}
        </tbody></table>` : ''}
      ${lacres.length ? linha(campo('Lacres', lacres.join(', '))) : ''}`;

    const obsTxt = [X.t(inf, 'infAdic/infCpl'), X.t(inf, 'infAdic/infAdFisco')].filter(Boolean).join('\n');
    const obs = `${secao('Observações')}${linha(campo('', obsTxt, { cls: 'adic' }))}`;

    return `<div class="folha a4 mdfe">${marcas(X.t(ide, 'tpAmb'), prot, 'MDF-e')}${cab}${viagem}${totais}${rodoHtml}${documentos}${outros}${obs}</div>`;
  }

  // ======================================================================
  // DANFSe (NFS-e de padrão nacional), conforme a NT 008 SE/CGNFS-e v1.02 (Anexo I)
  // ======================================================================
  const NFSE = {
    tpEmit: { 1: 'Prestador', 2: 'Tomador', 3: 'Intermediário' },
    cStat: { 100: 'NFS-e Gerada', 101: 'NFS-e de Substituição Gerada', 102: 'NFS-e de Decisão Judicial ou Administ...', 103: 'NFS-e Avulsa' },
    finNFSe: { 0: 'NFS-e regular' },
    ambGer: { 1: 'Prefeitura', 2: 'Sistema Nacional NFS-e' },
    tpAmb: { 1: 'Produção', 2: 'Homologação (produção restrita)' },
    opSimpNac: { 1: 'Não Optante', 2: 'Optante - MEI', 3: 'Optante - ME/EPP' },
    regApTribSN: {
      1: 'Regime de apuração dos tributos federais e municipal pelo Simples Nacional',
      2: 'Tributos federais pelo SN e ISSQN pela NFS-e conforme legislação municipal',
      3: 'Tributos federais e municipal pela NFS-e conforme legislações federal e municipal',
    },
    regEspTrib: { 0: 'Nenhum', 1: 'Ato Cooperado (Cooperativa)', 2: 'Estimativa', 3: 'Microempresa Municipal', 4: 'Notário ou Registrador', 5: 'Profissional Autônomo', 6: 'Sociedade de Profissionais', 9: 'Outros' },
    tribISSQN: { 1: 'Operação Tributável', 2: 'Imunidade', 3: 'Exportação de Serviço', 4: 'Não Incidência' },
    tpImunidade: {
      0: 'Imunidade (tipo não informado)', 1: 'Patrimônio, renda ou serviços, uns dos outros', 2: 'Templos de qualquer culto',
      3: 'Patrimônio, renda ou serviços dos partidos...', 4: 'Livros, jornais, periódicos e o papel...', 5: 'Fonogramas e videofonogramas musicais...',
    },
    tpSusp: { 1: 'Exigibilidade Suspensa por Decisão Judicial', 2: 'Exigibilidade Suspensa por Processo Administrativo' },
    tpBM: { 1: 'Isenção', 2: 'Redução da BC em percentual', 3: 'Redução da BC em valor', 4: 'Alíquota Diferenciada' },
    tpRetISSQN: { 1: 'Não Retido', 2: 'Retido pelo Tomador', 3: 'Retido pelo Intermediário' },
    tpRetPisCofins: { 1: 'PIS/COFINS Retido', 2: 'PIS/COFINS Não Retido' },
  };
  const UF_IBGE = {
    11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE',
    27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF',
  };

  // ======================================================================
  // NFS-e municipal no padrão ABRASF (1.0 e 2.0x). Não há DANFSe oficial nem chave de acesso: cada prefeitura
  // tem o próprio leiaute de impressão. Aqui sai uma representação com os mesmos quadros do DANFSe nacional.
  // As tags mudam entre versões (1.0: Servico/PrestadorServico/TomadorServico em InfNfse; 2.0x: dentro de
  // DeclaracaoPrestacaoServico/InfDeclaracaoPrestacaoServico, com Tomador ou TomadorServico), por isso a leitura
  // procura cada campo nos lugares possíveis.
  // ======================================================================
  const Abrasf = (() => {
    const pri = (...v) => v.find(x => x) || '';
    const docDe = el => pri(X.t(el, 'CpfCnpj/Cnpj'), X.t(el, 'CpfCnpj/Cpf'), X.t(el, 'Cnpj'), X.t(el, 'Cpf'));
    const endereco = en => en && {
      rua: [X.t(en, 'Endereco') || X.t(en, 'Logradouro'), X.t(en, 'Numero'), X.t(en, 'Complemento')].filter(Boolean).join(', '),
      bairro: X.t(en, 'Bairro'), cMun: X.t(en, 'CodigoMunicipio') || X.t(en, 'Cidade'), uf: X.t(en, 'Uf') || X.t(en, 'Estado'), cep: X.t(en, 'Cep'),
    };
    // Alíquota: o 1.0 grava fração (0.05 = 5%), o 2.0x grava percentual (5.00). O ISS vai de 2% a 5%.
    const aliquota = v => { const n = parseFloat(v); return isNaN(n) ? '' : String(n > 0 && n < 1 ? +(n * 100).toFixed(4) : n); };

    function ler(inf) {
      const comp = (() => { let p = inf; while (p && p.localName !== 'CompNfse') p = p.parentElement; return p; })();
      const decl = X.desc(inf, 'InfDeclaracaoPrestacaoServico') || inf;
      const serv = X.el(decl, 'Servico'), val = X.el(serv, 'Valores'), valNfse = X.el(inf, 'ValoresNfse');
      const v = nome => pri(X.t(valNfse, nome), X.t(val, nome));
      const ps = X.el(inf, 'PrestadorServico'), pDecl = X.el(decl, 'Prestador');
      const tm = X.el(decl, 'TomadorServico') || X.el(decl, 'Tomador') || X.el(inf, 'TomadorServico');
      const im = X.el(decl, 'Intermediario') || X.el(inf, 'IntermediarioServico');
      const rps = X.el(decl, 'Rps/IdentificacaoRps') || X.el(inf, 'IdentificacaoRps');
      const cancel = X.el(comp, 'NfseCancelamento');
      const subst = X.el(comp, 'NfseSubstituicao');
      const issRetido = X.t(serv, 'IssRetido') || X.t(val, 'IssRetido');
      return {
        numero: X.t(inf, 'Numero'), verificacao: X.t(inf, 'CodigoVerificacao'),
        emissao: X.t(inf, 'DataEmissao'), competencia: X.t(decl, 'Competencia') || X.t(inf, 'Competencia'),
        rps: rps && { numero: X.t(rps, 'Numero'), serie: X.t(rps, 'Serie'), emissao: X.t(decl, 'Rps/DataEmissao') || X.t(inf, 'DataEmissaoRps') },
        substituida: X.t(inf, 'NfseSubstituida'),
        municipioGerador: X.t(inf, 'OrgaoGerador/CodigoMunicipio'), ufGerador: X.t(inf, 'OrgaoGerador/Uf'),
        prestador: {
          doc: pri(docDe(X.el(pDecl, 'CpfCnpj') ? pDecl : null), docDe(X.el(ps, 'IdentificacaoPrestador'))),
          im: pri(X.t(pDecl, 'InscricaoMunicipal'), X.t(ps, 'IdentificacaoPrestador/InscricaoMunicipal')),
          nome: X.t(ps, 'RazaoSocial'), fantasia: X.t(ps, 'NomeFantasia'),
          end: endereco(X.el(ps, 'Endereco')), fone: X.t(ps, 'Contato/Telefone'), email: X.t(ps, 'Contato/Email'),
        },
        tomador: {
          doc: docDe(X.el(tm, 'IdentificacaoTomador')), im: X.t(tm, 'IdentificacaoTomador/InscricaoMunicipal'),
          nome: X.t(tm, 'RazaoSocial'), end: endereco(X.el(tm, 'Endereco')),
          fone: X.t(tm, 'Contato/Telefone'), email: X.t(tm, 'Contato/Email'),
        },
        intermediario: im && { doc: docDe(X.el(im, 'IdentificacaoIntermediario') || im), nome: X.t(im, 'RazaoSocial') },
        servico: {
          item: X.t(serv, 'ItemListaServico'), cnae: X.t(serv, 'CodigoCnae'), codMun: X.t(serv, 'CodigoTributacaoMunicipio'),
          discriminacao: X.t(serv, 'Discriminacao'), cMun: X.t(serv, 'CodigoMunicipio'), incidencia: X.t(serv, 'MunicipioIncidencia'),
          exigibilidade: X.t(serv, 'ExigibilidadeISS'), natureza: X.t(inf, 'NaturezaOperacao'),
        },
        simples: X.t(decl, 'OptanteSimplesNacional') || X.t(inf, 'OptanteSimplesNacional'),
        valores: {
          servicos: X.t(val, 'ValorServicos'), deducoes: X.t(val, 'ValorDeducoes'),
          descIncond: X.t(val, 'DescontoIncondicionado'), descCond: X.t(val, 'DescontoCondicionado'),
          base: v('BaseCalculo'), aliquota: aliquota(v('Aliquota')), iss: v('ValorIss'), issRetido: issRetido === '1',
          retidoInformado: !!issRetido, pis: X.t(val, 'ValorPis'), cofins: X.t(val, 'ValorCofins'), inss: X.t(val, 'ValorInss'),
          ir: X.t(val, 'ValorIr'), csll: X.t(val, 'ValorCsll'), outras: X.t(val, 'OutrasRetencoes'),
          tributos: X.t(val, 'ValTotTributos'), liquido: v('ValorLiquidoNfse'), credito: X.t(inf, 'ValorCredito'),
        },
        outras: X.t(inf, 'OutrasInformacoes'),
        situacao: cancel ? 'Cancelada' : subst ? 'Substituída' : '',
        cancelamento: cancel && { dh: X.t(X.desc(cancel, 'DataHora')), codigo: X.t(X.desc(cancel, 'CodigoCancelamento')) },
        substituidora: X.t(X.desc(subst, 'NfseSubstituidora')),
      };
    }
    return { ler };
  })();

  const EXIG_ISS = { 1: 'EXIGÍVEL', 2: 'NÃO INCIDÊNCIA', 3: 'ISENÇÃO', 4: 'EXPORTAÇÃO', 5: 'IMUNIDADE', 6: 'SUSPENSA POR DECISÃO JUDICIAL', 7: 'SUSPENSA POR PROCESSO ADMINISTRATIVO' };
  const NATUREZA_ABRASF = { 1: 'TRIBUTAÇÃO NO MUNICÍPIO', 2: 'TRIBUTAÇÃO FORA DO MUNICÍPIO', 3: 'ISENÇÃO', 4: 'IMUNE', 5: 'EXIGIBILIDADE SUSPENSA POR DECISÃO JUDICIAL', 6: 'EXIGIBILIDADE SUSPENSA POR PROCEDIMENTO ADMINISTRATIVO' };
  const CANCEL_ABRASF = { 1: 'Erro na emissão', 2: 'Serviço não prestado', 3: 'Erro de assinatura', 4: 'Duplicidade da nota', 5: 'Erro de processamento' };

  function nfseAbrasf(inf) {
    const n = Abrasf.ler(inf);
    const traco = v => (v === '' || v == null ? '-' : v);
    const rs = v => (v === '' || v == null ? '-' : `R$ ${F.moeda0(v)}`);
    const munUf = (c, uf) => c ? `${window.MUNICIPIOS_IBGE?.[c] || c} / ${uf || UF_IBGE[c.slice(0, 2)] || '-'}` : '';
    const cel = (rot, val, o = {}) => `<div class="nc${o.cls ? ' ' + o.cls : ''}" style="grid-column:span ${o.span || 1}">` +
      `<div class="nr">${e(rot)}</div><div class="nv">${e(traco(val))}</div></div>`;
    const tit = t => `<div class="nc nt">${e(t)}</div>`;
    const bloco = linhas => `<div class="nb">${linhas.join('')}</div>`;
    const pessoa = (titulo, p) => bloco([
      tit(titulo), cel('CNPJ / CPF', F.doc(p.doc)), cel('Inscrição municipal', p.im), cel('Telefone', F.fone(p.fone)),
      cel('Nome / razão social', [p.nome, p.fantasia].filter(Boolean).join(' - '), { span: 2 }),
      cel('Município / UF', munUf(p.end?.cMun, p.end?.uf)), cel('CEP', F.cep(p.end?.cep)),
      cel('Endereço', [p.end?.rua, p.end?.bairro].filter(Boolean).join(' - '), { span: 2 }), cel('E-mail', p.email, { span: 2 }),
    ]);
    const prefeitura = munUf(n.municipioGerador || n.prestador.end?.cMun, n.ufGerador);
    const val = n.valores;

    const cab = `
      <div class="nfse-cab abrasf-cab">
        <div class="nfse-mun"><b>${e(prefeitura ? `Prefeitura de ${prefeitura}` : 'Prefeitura municipal')}</b><small>Padrão ABRASF</small></div>
        <div class="nfse-tit"><b>NFS-e</b><b>Nota Fiscal de Serviços Eletrônica</b></div>
        <div class="nfse-mun abrasf-num"><span>Número</span><b>${e(n.numero)}</b></div>
      </div>
      <div class="nb">
        ${cel('Data e hora da emissão', F.dataHora(n.emissao), { cls: 'ni' })}
        ${cel('Competência', F.data(n.competencia), { cls: 'ni' })}
        ${cel('Código de verificação', n.verificacao, { cls: 'ni nforte' })}
        ${cel('RPS nº / série / emissão', n.rps ? [n.rps.numero, n.rps.serie, F.data(n.rps.emissao)].filter(Boolean).join(' / ') : '', { cls: 'ni' })}
        ${n.substituida ? cel('NFS-e substituída', n.substituida, { cls: 'ni', span: 2 }) : ''}
        ${n.situacao ? cel('Situação', n.situacao === 'Cancelada'
          ? `CANCELADA${n.cancelamento.dh ? ` em ${F.dataHora(n.cancelamento.dh)}` : ''}${CANCEL_ABRASF[n.cancelamento.codigo] ? ` - ${CANCEL_ABRASF[n.cancelamento.codigo]}` : ''}`
          : `SUBSTITUÍDA${n.substituidora ? ` pela NFS-e ${n.substituidora}` : ''}`, { cls: 'ni nforte', span: n.substituida ? 2 : 4 }) : ''}
      </div>`;

    const servico = bloco([
      tit('Serviço prestado'), cel('Item da lista de serviços (LC 116)', n.servico.item), cel('CNAE', n.servico.cnae),
      cel('Código de tributação municipal', n.servico.codMun),
      cel('Local da prestação', munUf(n.servico.cMun)),
      cel(n.servico.exigibilidade ? 'Exigibilidade do ISS' : 'Natureza da operação',
        n.servico.exigibilidade ? EXIG_ISS[n.servico.exigibilidade] || n.servico.exigibilidade : NATUREZA_ABRASF[n.servico.natureza] || n.servico.natureza),
      cel('Município de incidência', munUf(n.servico.incidencia)),
      cel('Optante pelo Simples Nacional', n.simples === '1' ? 'SIM' : n.simples === '2' ? 'NÃO' : ''),
      `<div class="nc ndesc" style="grid-column:span 4"><div class="nr">Discriminação dos serviços</div><div class="nv">${e(traco(n.servico.discriminacao))}</div></div>`,
    ]);

    const valores = bloco([
      tit('Valores e ISS'), cel('Valor dos serviços', rs(val.servicos), { cls: 'nforte' }), cel('Deduções', rs(val.deducoes)),
      cel('Desconto incondicionado', rs(val.descIncond)),
      cel('Base de cálculo', rs(val.base)), cel('Alíquota', val.aliquota ? `${F.enxuto(val.aliquota, 2, 4)}%` : ''),
      cel('Valor do ISS', rs(val.iss)), cel('ISS retido pelo tomador', val.retidoInformado ? (val.issRetido ? 'SIM' : 'NÃO') : ''),
      cel('PIS', rs(val.pis)), cel('COFINS', rs(val.cofins)), cel('INSS', rs(val.inss)), cel('IR', rs(val.ir)),
      cel('CSLL', rs(val.csll)), cel('Outras retenções', rs(val.outras)), cel('Desconto condicionado', rs(val.descCond)),
      cel('Valor líquido da NFS-e', rs(val.liquido), { cls: 'nforte' }),
    ]);

    const outras = [n.outras, val.tributos ? `Valor aproximado dos tributos: R$ ${F.moeda0(val.tributos)}` : '',
      val.credito && +val.credito ? `Valor do crédito: R$ ${F.moeda0(val.credito)}` : ''].filter(Boolean).join('\n');

    const marca = n.situacao ? `<div class="marca-dagua marca-cancelada marca-xml">${n.situacao === 'Cancelada' ? 'CANCELADA' : 'SUBSTITUÍDA'}</div>` : '';
    return `<div class="folha a4 danfse abrasf">${marca}
      <div class="alerta-doc homolog">NFS-e municipal (padrão ABRASF): representação gerada pelo visualizador. O documento oficial para impressão é o da prefeitura emissora.</div>
      <div class="nfse-pag">
        ${cab}
        ${pessoa('Prestador do serviço', n.prestador)}
        ${n.tomador.nome || n.tomador.doc ? pessoa('Tomador do serviço', n.tomador) : `<div class="nb"><div class="nc nt nt-unico" style="grid-column:span 4">TOMADOR DO SERVIÇO NÃO IDENTIFICADO</div></div>`}
        ${n.intermediario ? bloco([tit('Intermediário'), cel('CNPJ / CPF', F.doc(n.intermediario.doc)), cel('Nome / razão social', n.intermediario.nome, { span: 2 })]) : ''}
        ${servico}
        ${valores}
        ${bloco([tit('Outras informações'), `<div class="nc ncompl" style="grid-column:span 4">${e(outras)}</div>`])}
      </div>
    </div>`;
  }

  function danfse(xml, qr) {
    const inf = X.infNFSe(xml);
    const dps = X.desc(inf, 'infDPS');
    const dd = (el, nome) => X.t(X.desc(el, nome));   // busca em qualquer nível
    const traco = v => (v === '' || v == null ? '-' : v);
    const cod = (mapa, v) => (v === '' ? '' : mapa[v] || v);
    const rs = v => (v === '' || v == null ? '-' : `R$ ${F.moeda0(v)}`);
    const pct = v => (v === '' || v == null ? '-' : `${F.enxuto(v, 2, 4)}%`);
    const reticencias = (v, n) => (v && v.length > n ? v.slice(0, n - 3) + '...' : v);
    const chave = (inf.getAttribute('Id') || '').replace(/\D/g, '');
    const emit = X.el(inf, 'emit'), prest = X.el(dps, 'prest'), toma = X.el(dps, 'toma'), interm = X.el(dps, 'interm');
    const ibscbsDps = X.el(dps, 'IBSCBS'), ibscbs = X.el(inf, 'IBSCBS'), dest = X.el(ibscbsDps, 'dest');
    const valNfse = X.el(inf, 'valores'), valDps = X.el(dps, 'valores');
    const tribMun = X.el(valDps, 'trib/tribMun'), tribFed = X.el(valDps, 'trib/tribFed'), pisCofins = X.el(tribFed, 'piscofins');
    const homolog = X.t(dps, 'tpAmb') === '2';

    // O XML só traz nomes de município para alguns códigos (emissão, prestação, incidência); o resto aparece como "-".
    const nomesMun = {};
    [['cLocEmi', 'xLocEmi'], ['cLocPrestacao', 'xLocPrestacao'], ['cLocIncid', 'xLocIncid'], ['cLocalidadeIncid', 'xLocalidadeIncid']]
      .forEach(([c, n]) => { const k = dd(xml.documentElement, c), v = dd(xml.documentElement, n); if (k && v) nomesMun[k] = v; });
    // Demais códigos: tabela do IBGE (Anexo A da NFS-e), em municipios.js.
    const nomeMun = c => nomesMun[c] || window.MUNICIPIOS_IBGE?.[c] || '';
    const munUf = cMun => cMun ? `${nomeMun(cMun) || '-'} / ${UF_IBGE[cMun.slice(0, 2)] || '-'}` : '';

    // Bloco: título na 1ª coluna (fundo cinza) e até 3 campos; as linhas seguintes têm 4 colunas.
    const cel = (rot, val, o = {}) => `<div class="nc${o.cls ? ' ' + o.cls : ''}" style="grid-column:span ${o.span || 1}">` +
      (rot ? `<div class="nr">${e(rot)}</div>` : '') + `<div class="nv">${o.html ? val : e(traco(val))}</div></div>`;
    const tit = t => `<div class="nc nt">${e(t)}</div>`;
    const bloco = linhas => `<div class="nb">${linhas.join('')}</div>`;
    const vazio = t => `<div class="nb"><div class="nc nt nt-unico" style="grid-column:span 4">${e(t)}</div></div>`;
    const doc = p => X.t(p, 'CNPJ') ? F.doc(X.t(p, 'CNPJ')) : X.t(p, 'CPF') ? F.doc(X.t(p, 'CPF')) : X.t(p, 'NIF') || '';
    const enderecoP = p => {
      const en = X.el(p, 'end');
      return [X.t(en, 'xLgr'), X.t(en, 'nro'), X.t(en, 'xCpl'), X.t(en, 'xBairro')].filter(Boolean).join(', ');
    };
    const municipio = p => {
      const en = X.el(p, 'end');
      const ext = X.el(en, 'endExt');
      return ext ? X.t(ext, 'xCidade') : munUf(X.t(en, 'endNac/cMun'));
    };
    const ibgeCep = p => {
      const en = X.el(p, 'end'), ext = X.el(en, 'endExt');
      if (ext) return `${X.t(ext, 'cEndPost')} (ext)`;
      const c = X.t(en, 'endNac/cMun'), cep = X.t(en, 'endNac/CEP');
      return [c, cep ? F.cep(cep).replace(/^(\d{2})(\d{3})/, '$1.$2') : ''].filter(Boolean).join(' / ');
    };
    const pessoa = (titulo, p, comIM = true) => bloco([
      tit(titulo), cel('CNPJ / CPF / NIF', doc(p)), comIM ? cel('Indicador Municipal (Inscrição)', X.t(p, 'IM')) : cel('', '', { html: true }), cel('Telefone', F.fone(X.t(p, 'fone'))),
      cel('Nome / Nome Empresarial', reticencias(X.t(p, 'xNome'), 80), { span: 2 }), cel('Município / Sigla UF', municipio(p)), cel('Código IBGE / CEP', ibgeCep(p)),
      cel('Endereço', reticencias(enderecoP(p), 80), { span: 2 }), cel('E-mail', X.t(p, 'email'), { span: 2 }),
    ]);

    // ---- cabeçalho ----
    const ee = X.el(emit, 'enderNac');
    const munEmit = X.t(inf, 'xLocEmi') ? `${X.t(inf, 'xLocEmi')} / ${X.t(ee, 'UF') || UF_IBGE[X.t(dps, 'cLocEmi').slice(0, 2)] || ''}` : '-';
    const cabecalho = `
      <div class="nfse-cab">
        <div class="nfse-logo"><img src="logo-nfse.png" alt="NFS-e Nota Fiscal de Serviço eletrônica"></div>
        <div class="nfse-tit"><b>DANFSe v2.0</b><b>Documento Auxiliar da NFS-e</b>${homolog ? '<b class="nfse-sem">NFS-e SEM VALIDADE JURÍDICA</b>' : ''}</div>
        <div class="nfse-mun">${X.t(dps, 'serv/cServ/cTribNac').startsWith('99') ? '' : `<span>Município: ${e(munEmit)}</span>`}
          <small>Ambiente Gerador: ${e(cod(NFSE.ambGer, X.t(inf, 'ambGer')) || '-')}</small>
          <small>Tipo de Ambiente: ${e(cod(NFSE.tpAmb, X.t(dps, 'tpAmb')) || '-')}</small></div>
      </div>`;

    const ident = `
      <div class="nfse-ident">
        <div class="nfse-ident-campos">
          ${cel('Chave de Acesso da NFS-e', chave, { span: 3, cls: 'ni chave' })}
          ${cel('Número da NFS-e', X.t(inf, 'nNFSe'), { cls: 'ni' })}
          ${cel('Competência da NFS-e', F.data(X.t(dps, 'dCompet')), { cls: 'ni' })}
          ${cel('Data e Hora da Emissão da NFS-e', F.dataHora(X.t(inf, 'dhProc')), { cls: 'ni' })}
          ${cel('Número da DPS', X.t(dps, 'nDPS'), { cls: 'ni' })}
          ${cel('Série da DPS', X.t(dps, 'serie'), { cls: 'ni' })}
          ${cel('Data e Hora da Emissão da DPS', F.dataHora(X.t(dps, 'dhEmi')), { cls: 'ni' })}
          ${cel('Emitente da NFS-e', cod(NFSE.tpEmit, X.t(dps, 'tpEmit')), { cls: 'ni cinza' })}
          ${cel('Situação da NFS-e', reticencias(cod(NFSE.cStat, X.t(inf, 'cStat')), 40), { cls: 'ni' })}
          ${cel('Finalidade', cod(NFSE.finNFSe, X.t(ibscbsDps, 'finNFSe')), { cls: 'ni' })}
        </div>
        <div class="nfse-qr">
          ${qr ? `<img src="${e(qr)}" alt="QR Code da NFS-e">` : '<div class="sem-qr">QR Code indisponível</div>'}
          <small>A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e</small>
        </div>
      </div>`;

    // ---- prestador ----
    const regTrib = X.el(prest, 'regTrib');
    const prestBloco = bloco([
      tit('Prestador / Fornecedor'), cel('CNPJ / CPF / NIF', doc(emit) || doc(prest)), cel('Indicador Municipal (Inscrição)', X.t(emit, 'IM') || X.t(prest, 'IM')),
      cel('Telefone', F.fone(X.t(emit, 'fone') || X.t(prest, 'fone'))),
      cel('Nome / Nome Empresarial', reticencias(X.t(emit, 'xNome') || X.t(prest, 'xNome'), 80), { span: 2 }),
      cel('Município / Sigla UF', munUf(X.t(ee, 'cMun')) || municipio(prest)),
      cel('Código IBGE / CEP', ee ? [X.t(ee, 'cMun'), F.cep(X.t(ee, 'CEP')).replace(/^(\d{2})(\d{3})/, '$1.$2')].filter(Boolean).join(' / ') : ibgeCep(prest)),
      cel('Endereço', reticencias(ee ? [X.t(ee, 'xLgr'), X.t(ee, 'nro'), X.t(ee, 'xCpl'), X.t(ee, 'xBairro')].filter(Boolean).join(', ') : enderecoP(prest), 80), { span: 2 }),
      cel('E-mail', X.t(emit, 'email') || X.t(prest, 'email'), { span: 2 }),
      cel('Simples Nacional na Data de Competência', cod(NFSE.opSimpNac, X.t(regTrib, 'opSimpNac'))),
      cel('Regime de Apuração Tributária pelo SN', cod(NFSE.regApTribSN, X.t(regTrib, 'regApTribSN')), { span: 3 }),
    ]);

    const tomaBloco = toma ? pessoa('Tomador / Adquirente', toma) : vazio('TOMADOR/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
    const destBloco = dest ? pessoa('Destinatário da Operação', dest, false)
      : toma && (!ibscbsDps || X.t(ibscbsDps, 'indDest') === '0') ? vazio('O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO')
        : vazio('DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
    const intermBloco = interm ? pessoa('Intermediário da Operação', interm) : vazio('INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');

    // ---- serviço ----
    const cServ = X.el(dps, 'serv/cServ');
    const cTribNac = X.t(cServ, 'cTribNac').replace(/^(\d{2})(\d{2})(\d{2})$/, '$1.$2.$3');
    const cNBS = X.t(cServ, 'cNBS').replace(/^(\d)(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3.$4');
    const pais = X.t(dps, 'serv/locPrest/cPaisPrestacao') || 'BR';
    const locPrest = X.t(inf, 'xLocPrestacao')
      ? `${X.t(inf, 'xLocPrestacao')} / ${UF_IBGE[X.t(dps, 'serv/locPrest/cLocPrestacao').slice(0, 2)] || '-'} / ${pais}` : pais;
    const descCodigo = X.t(inf, 'xTribMun') || X.t(inf, 'xTribNac');
    const servico = bloco([
      tit('Serviço Prestado'), cel('Código de Tributação Nacional / Municipal', [cTribNac, X.t(cServ, 'cTribMun')].filter(Boolean).join(' / ')),
      cel('Código da NBS', cNBS), cel('Local da Prestação / Sigla UF / País', locPrest),
      `<div class="nc nd" style="grid-column:span 4">${e(reticencias(descCodigo, 170) || '-')}</div>`,
      cel('Descrição do Serviço', reticencias(X.t(cServ, 'xDescServ'), 1300), { span: 4, cls: 'ndesc' }),
    ]);

    // ---- tributação municipal ----
    let municipal;
    if (!tribMun) municipal = vazio('TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN');
    else {
      const susp = X.el(tribMun, 'exigSusp'), bm = X.el(tribMun, 'BM');
      const regEsp = X.t(regTrib, 'regEspTrib');
      const linhaReg = [regEsp && regEsp !== '0' ? cod(NFSE.regEspTrib, regEsp) : '', cod(NFSE.tpImunidade, X.t(tribMun, 'tpImunidade')),
        cod(NFSE.tpSusp, X.t(susp, 'tpSusp')), X.t(susp, 'nProcesso')];
      const deducoes = X.t(valDps, 'vDedRed/vDR') || X.t(valNfse, 'vCalcDR') || X.t(ibscbs, 'valores/vCalcReeRepRes');
      const linhaBM = [cod(NFSE.tpBM, X.t(valNfse, 'tpBM')), X.t(valNfse, 'vCalcBM') || X.t(bm, 'vRedBCBM'), deducoes, X.t(valDps, 'vDescCondIncond/vDescIncond')];
      municipal = bloco([
        tit('Tributação Municipal (ISSQN)'), cel('Tipo de Tributação do ISSQN', cod(NFSE.tribISSQN, X.t(tribMun, 'tribISSQN'))),
        cel('Município / Sigla UF / País da Incidência do ISSQN',
          X.t(inf, 'xLocIncid') ? `${X.t(inf, 'xLocIncid')} / ${UF_IBGE[X.t(inf, 'cLocIncid').slice(0, 2)] || '-'} / ${X.t(tribMun, 'cPaisResult') || 'BR'}` : '', { span: 2 }),
        ...(linhaReg.some(Boolean) ? [cel('Regime Especial de Tributação do ISSQN', linhaReg[0]), cel('Tipo de Imunidade do ISSQN', reticencias(linhaReg[1], 40)),
          cel('Suspensão da Exigibilidade do ISSQN', reticencias(linhaReg[2], 40)), cel('Número Processo Suspensão', linhaReg[3])] : []),
        ...(linhaBM.some(Boolean) ? [cel('Benefício Municipal', linhaBM[0]), cel('Cálculo do BM', linhaBM[1] ? rs(linhaBM[1]) : ''),
          cel('Total Deduções/Reduções', linhaBM[2] ? rs(linhaBM[2]) : ''), cel('Desconto Incondicionado', linhaBM[3] ? rs(linhaBM[3]) : '')] : []),
        cel('BC ISSQN', rs(X.t(valNfse, 'vBC'))), cel('Alíquota Aplicada', pct(X.t(valNfse, 'pAliqAplic'))),
        cel('Retenção do ISSQN', cod(NFSE.tpRetISSQN, X.t(tribMun, 'tpRetISSQN'))), cel('ISSQN Apurado', rs(X.t(valNfse, 'vISSQN'))),
      ]);
    }

    // ---- tributação federal (até a competência de 2026 traz PIS/COFINS de apuração própria) ----
    const retido = X.t(pisCofins, 'tpRetPisCofins') === '1';
    const somaRet = retido ? F.soma(X.t(tribFed, 'vRetCSLL'), X.t(pisCofins, 'vPis'), X.t(pisCofins, 'vCofins')).toFixed(2) : X.t(tribFed, 'vRetCSLL');
    const ate2026 = (X.t(dps, 'dCompet') || '9999').slice(0, 4) <= '2026';
    const federal = bloco([
      tit('Tributação Federal (Exceto CBS)'), cel('IRRF', rs(X.t(tribFed, 'vRetIRRF'))), cel('Contribuição Previdenciária - Retida', rs(X.t(tribFed, 'vRetCP'))),
      cel('Contribuições Sociais - Retidas', rs(somaRet)),
      ...(ate2026 ? [cel('PIS - Débito Apuração Própria', pisCofins ? rs(retido ? '0' : X.t(pisCofins, 'vPis')) : '-'),
        cel('COFINS - Débito Apuração Própria', pisCofins ? rs(retido ? '0' : X.t(pisCofins, 'vCofins')) : '-'),
        cel('Descrição Contrib. Sociais - Retidas', cod(NFSE.tpRetPisCofins, X.t(pisCofins, 'tpRetPisCofins')), { span: 2 })] : []),
    ]);

    // ---- IBS / CBS ----
    const v = X.el(ibscbs, 'valores'), tot = X.el(ibscbs, 'totCIBS');
    const gIBSCBS = X.el(ibscbsDps, 'valores/trib/gIBSCBS');
    const exclusoes = ibscbs ? F.soma(X.t(valDps, 'vDescCondIncond/vDescIncond'), X.t(v, 'vCalcReeRepRes'), X.t(valNfse, 'vISSQN'),
      X.t(pisCofins, 'vPis'), X.t(pisCofins, 'vCofins')).toFixed(2) : '';
    const indOp = ibscbs || ibscbsDps ? [X.t(ibscbsDps, 'cIndOp'), X.t(ibscbs, 'cLocalidadeIncid'),
      X.t(ibscbs, 'xLocalidadeIncid') ? `${X.t(ibscbs, 'xLocalidadeIncid')} / ${UF_IBGE[X.t(ibscbs, 'cLocalidadeIncid').slice(0, 2)] || '-'}` : ''].map(traco).join(' / ') : '';
    const ibsCbs = bloco([
      tit('Tributação IBS / CBS'), cel('CST / cClassTrib', [X.t(gIBSCBS, 'CST'), X.t(gIBSCBS, 'cClassTrib')].filter(Boolean).join(' / ')),
      cel('Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF', indOp, { span: 2 }),
      cel('Exclusões e Reduções da Base de Cálculo', ibscbs ? rs(exclusoes) : ''), cel('Base de Cálculo Após Exclusões e Reduções', rs(X.t(v, 'vBC'))),
      cel('Red. Alíquota IBS / Red. Alíquota CBS', ibscbs ? [X.t(v, 'uf/pRedAliqUF'), X.t(v, 'mun/pRedAliqMun'), X.t(v, 'fed/pRedAliqCBS')].map(pct).join(' / ') : ''),
      cel('Alíquota - IBS UF / IBS Mun', ibscbs ? [X.t(v, 'uf/pIBSUF'), X.t(v, 'mun/pIBSMun')].map(pct).join(' / ') : ''),
      cel('Alíq. Efetiva Municipal - IBS', pct(X.t(v, 'mun/pAliqEfetMun'))), cel('Valor Apurado Municipal - IBS', rs(X.t(tot, 'gIBS/gIBSMunTot/vIBSMun'))),
      cel('Alíq. Efetiva Estadual - IBS', pct(X.t(v, 'uf/pAliqEfetUF'))), cel('Valor Apurado Estadual - IBS', rs(X.t(tot, 'gIBS/gIBSUFTot/vIBSUF'))),
      cel('Valor Total Apurado - IBS', rs(X.t(tot, 'gIBS/vIBSTot'))), cel('Alíquota - CBS', pct(X.t(v, 'fed/pCBS'))),
      cel('Alíquota Efetiva - CBS', pct(X.t(v, 'fed/pAliqEfetCBS'))), cel('Valor Total Apurado - CBS', rs(X.t(tot, 'gCBS/vCBS'))),
    ]);

    // ---- totais ----
    const totIbsCbs = tot ? F.soma(X.t(tot, 'gIBS/vIBSTot'), X.t(tot, 'gCBS/vCBS')).toFixed(2) : '';
    const totais = bloco([
      tit('Valor Total da NFS-e'), cel('Valor da Operação / Serviço', rs(X.t(valDps, 'vServPrest/vServ')), { cls: 'nforte' }),
      cel('Desconto Incondicionado', rs(X.t(valDps, 'vDescCondIncond/vDescIncond'))), cel('Desconto Condicionado', rs(X.t(valDps, 'vDescCondIncond/vDescCond'))),
      cel('Total das Retenções (ISSQN / Federais)', rs(X.t(valNfse, 'vTotalRet'))), cel('Valor Líquido da NFS-e', rs(X.t(valNfse, 'vLiq')), { cls: 'nforte' }),
      cel('Total do IBS/CBS', tot ? rs(totIbsCbs) : ''), cel('Valor Líquido da NFS-e + IBS/CBS', rs(X.t(tot, 'vTotNF')), { cls: 'nforte cinza' }),
    ]);

    // ---- informações complementares (ordem e rótulos da NT) ----
    const partes = [];
    const add = (rot, val) => { if (val) partes.push(`${rot} ${val}`); };
    add('Inf. Cont.:', dd(dps, 'xInfComp'));
    add('NFS-e Subst.:', dd(dps, 'chSubstda'));
    add('Doc. Ref.:', dd(dps, 'docRef'));
    add('Cod. Obra:', dd(X.el(dps, 'serv/obra'), 'cObra'));
    add('Insc. Imob.:', dd(dps, 'inscImobFisc'));
    add('Cod. Evt.:', dd(dps, 'idAtvEvt'));
    add('Doc. Tec.:', dd(dps, 'idDocTec'));
    add('Núm. Ped.:', dd(dps, 'xPed'));
    add('Item Ped.:', X.descTodos(dps, 'xItemPed').map(i => X.t(i)).join(', '));
    add('Inf. A. T. Mun.:', X.t(inf, 'xOutInf'));
    const totTrib = X.el(valDps, 'trib/totTrib');
    const vT = X.el(totTrib, 'vTotTrib'), pT = X.el(totTrib, 'pTotTrib');
    const aprox = vT ? [rs(X.t(vT, 'vTotTribFed')), rs(X.t(vT, 'vTotTribEst')), rs(X.t(vT, 'vTotTribMun'))]
      : pT ? [pct(X.t(pT, 'pTotTribFed')), pct(X.t(pT, 'pTotTribEst')), pct(X.t(pT, 'pTotTribMun'))]
        : X.t(totTrib, 'pTotTribSN') ? [`${pct(X.t(totTrib, 'pTotTribSN'))} (Simples Nacional)`, '-', '-'] : ['-', '-', '-'];
    const infoTxt = reticencias(partes.join(' | '), 2000);
    const complementares = `
      <div class="nb nb-compl">
        <div class="nc nt" style="grid-column:span 4">Informações Complementares</div>
        <div class="nc ncompl" style="grid-column:span 4">${e(infoTxt)}${infoTxt ? '<br>' : ''}Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Federais: ${e(aprox[0])}; Estaduais: ${e(aprox[1])}; Municipais: ${e(aprox[2])}</div>
      </div>`;

    const canhoto = `
      <div class="nb nb-canhoto">
        ${cel('Data Cientificação:', '', { cls: 'nt-c', html: true })}${cel('Identificação e Assinatura', '', { html: true })}
        ${cel('Nº NFS-e / Chave NFS-e', `${X.t(inf, 'nNFSe')} / ${chave}`, { span: 2 })}
      </div>`;

    // Homologação: a NT 008 pede só a expressão no cabeçalho (sem marca d'água diagonal).
    const aviso = homolog ? '<div class="alerta-doc homolog">Emitida em ambiente de HOMOLOGAÇÃO (produção restrita), sem validade jurídica.</div>' : '';
    return `<div class="folha a4 danfse">${aviso}
      <div class="nfse-pag">${cabecalho}${ident}${prestBloco}${tomaBloco}${destBloco}${intermBloco}${servico}${municipal}${federal}${ibsCbs}${totais}${complementares}${canhoto}</div></div>`;
  }

  const MOTIVO_NFSE = { 1: 'Erro na emissão', 2: 'Serviço não prestado', 9: 'Outros' };
  function eventoNfse(xml) {
    const ped = X.desc(xml, 'infPedReg');
    const det = [...ped.children].find(c => /^e\d{6}$/.test(c.localName));
    const infEv = X.desc(xml, 'infEvento');
    const chave = X.t(ped, 'chNFSe');
    const tp = det?.localName.slice(1) || '';
    const registrado = X.t(infEv, 'dhProc') || X.t(infEv, 'nDFSe');
    return `<div class="folha a4 evento">
      ${X.t(ped, 'tpAmb') === '2' ? '<div class="marca-dagua">SEM VALOR FISCAL</div><div class="alerta-doc homolog">Emitido em ambiente de HOMOLOGAÇÃO, sem valor fiscal.</div>' : ''}
      ${registrado ? '' : '<div class="alerta-doc">Este XML é só o pedido de registro do evento: não traz o processamento pelo Sistema Nacional NFS-e.</div>'}
      <div class="ev-tit">${e(X.t(det, 'xDesc') || `Evento ${tp}`)}</div>
      ${linha(campo('Chave de acesso da NFS-e', chave, { a: 'c', cls: 'chave' }))}
      ${linha(
        campo('Tipo do evento', tp, { w: 18, a: 'c' }),
        campo('Data e hora do evento', F.dataHora(X.t(ped, 'dhEvento')), { w: 25, a: 'c' }),
        campo('Autor (CNPJ / CPF)', F.doc(X.t(ped, 'CNPJAutor') || X.t(ped, 'CPFAutor')), { a: 'c' }))}
      ${X.t(det, 'cMotivo') || X.t(det, 'xMotivo') ? `${secao('Motivo')}${linha(campo('', [MOTIVO_NFSE[X.t(det, 'cMotivo')], X.t(det, 'xMotivo')].filter(Boolean).join(' - '), { cls: 'adic' }))}` : ''}
      ${X.t(det, 'chSubstituta') ? linha(campo('NFS-e substituta', X.t(det, 'chSubstituta'), { cls: 'chave' })) : ''}
      ${registrado ? `${secao('Registro no Sistema Nacional NFS-e')}${linha(
        campo('Nº do documento (nDFSe)', X.t(infEv, 'nDFSe'), { w: 30, a: 'c' }),
        campo('Processado em', F.dataHora(X.t(infEv, 'dhProc')), { a: 'c' }))}` : ''}
    </div>`;
  }

  // ======================================================================
  // Eventos (cancelamento, carta de correção, manifestação...)
  // ======================================================================
  function evento(xml) {
    const infs = X.descTodos(xml, 'infEvento');
    const ev = infs[0], ret = infs[1] || null;
    const det = X.el(ev, 'detEvento');
    const d = nome => X.t(X.desc(det, nome));   // CT-e e MDF-e aninham os campos num grupo (evCancCTe, evEncMDFe…)
    const chave = X.t(ev, 'chNFe') || X.t(ev, 'chCTe') || X.t(ev, 'chMDFe');
    const descricao = d('descEvento') || X.t(ret, 'xEvento') || `Evento ${X.t(ev, 'tpEvento')}`;
    const texto = d('xCorrecao') || d('xJust');
    const condUso = d('xCondUso');
    // Demais dados do evento (ex.: encerramento do MDF-e, inclusão de condutor), campo a campo.
    const ROT = {
      dtEnc: 'Data do encerramento', cUF: 'UF (código IBGE)', cMun: 'Município (código IBGE)', xNome: 'Nome', CPF: 'CPF',
      cMunCarrega: 'Município de carregamento', xMunCarrega: 'Município de carregamento', cMunDescarga: 'Município de descarga',
      xMunDescarga: 'Município de descarga', chNFe: 'Chave da NF-e', nProtEvento: 'Protocolo', dhEntrega: 'Data da entrega',
      nDoc: 'Documento do recebedor', xOBS: 'Observação', indDoc: 'Tipo de documento',
    };
    const usados = new Set(['descEvento', 'xCorrecao', 'xJust', 'xCondUso', 'nProt', 'verEvento']);
    const extras = det ? [...det.getElementsByTagName('*')]
      .filter(el => !el.firstElementChild && !usados.has(el.localName) && el.textContent.trim())
      .map(el => {
        const v = el.textContent.trim();
        const fmt = /^\d{4}-\d{2}-\d{2}/.test(v) ? (v.length > 10 ? F.dataHora(v) : F.data(v))
          : el.localName === 'CPF' || el.localName === 'CNPJ' ? F.doc(v) : el.localName.startsWith('ch') ? F.chave(v) : v;
        return campo(ROT[el.localName] || el.localName, fmt, { w: 33 });
      }) : [];

    return `<div class="folha a4 evento">
      ${marcas(X.t(ev, 'tpAmb'), ret, 'Evento')}
      <div class="ev-tit">${e(descricao)}</div>
      <div class="campo barra" style="margin-bottom:2mm">${Code128.svg(chave)}</div>
      ${linha(campo('Chave de acesso do documento', F.chave(chave), { a: 'c', cls: 'chave' }))}
      ${linha(
        campo('Tipo do evento', X.t(ev, 'tpEvento'), { w: 18, a: 'c' }),
        campo('Sequência', X.t(ev, 'nSeqEvento'), { w: 12, a: 'c' }),
        campo('Data e hora do evento', F.dataHora(X.t(ev, 'dhEvento')), { w: 25, a: 'c' }),
        campo('Autor (CNPJ / CPF)', F.doc(X.t(ev, 'CNPJ') || X.t(ev, 'CPF')), { a: 'c' }))}
      ${d('nProt') ? linha(campo('Protocolo de autorização do documento', d('nProt'))) : ''}
      ${extras.length ? `${secao('Dados do evento')}<div class="linha" style="flex-wrap:wrap">${extras.join('')}</div>` : ''}
      ${texto ? `${secao(d('xCorrecao') ? 'Correção' : 'Justificativa')}${linha(campo('', texto, { cls: 'adic' }))}` : ''}
      ${condUso ? `${secao('Condições de uso')}${linha(campo('', condUso, { cls: 'adic pequeno' }))}` : ''}
      ${ret ? `
        ${secao('Retorno da SEFAZ')}
        ${linha(
          campo('Situação', `${X.t(ret, 'cStat')} - ${X.t(ret, 'xMotivo')}`, { w: 50 }),
          campo('Protocolo do evento', X.t(ret, 'nProt'), { w: 25, a: 'c' }),
          campo('Registrado em', F.dataHora(X.t(ret, 'dhRegEvento')), { a: 'c' }))}` : ''}
    </div>`;
  }

  return { analisar, renderizar, X, F };
})();

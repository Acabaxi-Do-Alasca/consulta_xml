'use strict';
// Visualização do XML puro: árvore com cores, nós recolhíveis, e opção de texto original.
window.XmlView = (() => {
  const mk = (tag, cls, texto) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (texto != null) el.textContent = texto;
    return el;
  };

  function abertura(el, vazio) {
    const f = document.createDocumentFragment();
    f.append(mk('span', 'x-p', '<'), mk('span', 'x-nome', el.nodeName));
    for (const a of el.attributes) {
      f.append(' ', mk('span', 'x-attr', a.name), mk('span', 'x-p', '="'), mk('span', 'x-val', a.value), mk('span', 'x-p', '"'));
    }
    f.append(mk('span', 'x-p', vazio ? '/>' : '>'));
    return f;
  }

  function fechamento(el) {
    const f = document.createDocumentFragment();
    f.append(mk('span', 'x-p', '</'), mk('span', 'x-nome', el.nodeName), mk('span', 'x-p', '>'));
    return f;
  }

  function no(n) {
    switch (n.nodeType) {
      case Node.ELEMENT_NODE: return elemento(n);
      case Node.TEXT_NODE: {
        const v = n.nodeValue.trim();
        return v ? linha(mk('span', 'x-txt', v)) : null;
      }
      case Node.CDATA_SECTION_NODE: return linha(mk('span', 'x-cdata', `<![CDATA[${n.nodeValue}]]>`));
      case Node.COMMENT_NODE: return linha(mk('span', 'x-com', `<!--${n.nodeValue}-->`));
      case Node.PROCESSING_INSTRUCTION_NODE: return linha(mk('span', 'x-pi', `<?${n.target} ${n.data}?>`));
      default: return null;
    }
  }

  function linha(...partes) {
    const l = mk('div', 'x-linha');
    l.append(...partes);
    return l;
  }

  function elemento(el) {
    const filhos = [...el.childNodes].filter(c => !(c.nodeType === Node.TEXT_NODE && !c.nodeValue.trim()));
    const div = mk('div', 'x-el');

    if (!filhos.length) {
      div.append(linha(abertura(el, true)));
      return div;
    }

    const unico = filhos.length === 1 ? filhos[0] : null;
    if (unico && (unico.nodeType === Node.TEXT_NODE || unico.nodeType === Node.CDATA_SECTION_NODE)) {
      const v = unico.nodeType === Node.TEXT_NODE ? unico.nodeValue.trim() : unico.nodeValue;
      if (v.length <= 400 && !v.includes('\n')) {
        const conteudo = unico.nodeType === Node.TEXT_NODE ? mk('span', 'x-txt', v) : mk('span', 'x-cdata', `<![CDATA[${v}]]>`);
        div.append(linha(abertura(el, false), conteudo, fechamento(el)));
        return div;
      }
    }

    div.classList.add('x-bloco');
    const cab = linha();
    const tog = mk('span', 'x-tog', '▾');
    tog.title = 'Recolher / expandir';
    const resumo = mk('span', 'x-resumo');
    resumo.append(mk('span', 'x-reticencias', '…'), fechamento(el));
    cab.append(tog, abertura(el, false), resumo);

    const corpo = mk('div', 'x-filhos');
    for (const c of filhos) {
      const r = no(c);
      if (r) corpo.append(r);
    }
    const pe = linha(fechamento(el));
    pe.classList.add('x-pe');
    div.append(cab, corpo, pe);

    if (el.localName === 'Signature') div.classList.add('fechado');
    return div;
  }

  function criar(texto, xml, erro) {
    const painel = mk('div', 'xml-wrap');

    if (erro || !xml) {
      const aviso = mk('div', 'xml-erro');
      aviso.textContent = `Não foi possível interpretar o XML: ${erro || 'conteúdo inválido'}. Abaixo está o texto original.`;
      painel.append(aviso);
      const pre = mk('pre', 'x-bruto', texto);
      painel.append(pre);
      painel.dataset.soBruto = '1';
      return painel;
    }

    const arvore = mk('div', 'xml-arvore');
    const decl = /^\s*(<\?xml[^?]*\?>)/.exec(texto);
    if (decl) arvore.append(linha(mk('span', 'x-pi', decl[1])));
    for (const n of xml.childNodes) {
      const r = no(n);
      if (r) arvore.append(r);
    }
    arvore.addEventListener('click', ev => {
      const alvo = ev.target.closest('.x-tog, .x-bloco > .x-linha:first-child .x-nome, .x-resumo');
      if (!alvo) return;
      const bloco = alvo.closest('.x-bloco');
      if (bloco) bloco.classList.toggle('fechado');
    });

    const bruto = mk('pre', 'x-bruto oculto', texto);
    painel.append(arvore, bruto);
    return painel;
  }

  function expandirTudo(painel) {
    painel.querySelectorAll('.x-bloco.fechado').forEach(b => b.classList.remove('fechado'));
  }

  function recolherTudo(painel) {
    // mantém a raiz e o primeiro nível abertos para dar uma visão geral
    painel.querySelectorAll('.x-bloco').forEach(b => {
      const nivel = b.parentElement?.closest('.x-bloco') ? (b.parentElement.closest('.x-bloco').parentElement?.closest('.x-bloco') ? 2 : 1) : 0;
      b.classList.toggle('fechado', nivel >= 2);
    });
  }

  function modoBruto(painel, ativo) {
    if (painel.dataset.soBruto) return;
    painel.querySelector('.xml-arvore').classList.toggle('oculto', ativo);
    painel.querySelector('.x-bruto').classList.toggle('oculto', !ativo);
  }

  return { criar, expandirTudo, recolherTudo, modoBruto };
})();

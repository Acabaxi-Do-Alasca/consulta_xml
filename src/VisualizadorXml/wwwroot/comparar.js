'use strict';
// Comparação campo a campo entre dois XMLs abertos (aba "Comparação").
// Cada XML vira uma lista "caminho -> valor" (folhas e atributos). Itens da nota (det) são alinhados
// pelo nItem; outros grupos repetidos, pela posição. A assinatura digital (Signature) é ignorada.
window.Comparar = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const LIMITE_LINHAS = 4000;

  // Grupos repetidos que têm um número próprio para alinhar (em vez da posição).
  const CHAVE_REPETIDO = { det: 'nItem', infUnidCarga: null };

  function achatar(doc) {
    const campos = new Map();
    const raiz = doc?.documentElement;
    if (!raiz) return campos;
    const visitar = (el, caminho) => {
      for (const at of el.attributes) {
        if (at.name === 'xmlns' || at.name.startsWith('xmlns:')) continue;
        campos.set(`${caminho}/@${at.name}`, at.value);
      }
      const filhos = [...el.children].filter(c => c.localName !== 'Signature');
      if (!filhos.length) {
        if (caminho) campos.set(caminho, el.textContent.trim());
        return;
      }
      const total = {}, visto = {};
      for (const f of filhos) total[f.localName] = (total[f.localName] || 0) + 1;
      for (const f of filhos) {
        const n = f.localName;
        visto[n] = (visto[n] || 0) + 1;
        let seg = n;
        const attr = CHAVE_REPETIDO[n];
        if (attr && f.getAttribute(attr)) seg = `${n}[${f.getAttribute(attr)}]`;
        else if (total[n] > 1) seg = `${n}[${visto[n]}]`;
        visitar(f, caminho ? `${caminho}/${seg}` : seg);
      }
    };
    visitar(raiz, '');
    return campos;
  }

  // Tira os invólucros (nfeProc/NFe/infNFe…) para o caminho começar no grupo que interessa.
  const INVOLUCROS = new Set(['NFe', 'CTe', 'CTeOS', 'GTVe', 'MDFe', 'NFSe', 'evento']);
  function encurtar(caminho) {
    const p = caminho.split('/');
    const inf = s => /^inf[A-Z]/.test(s || '') && !/Supl$/.test(s);   // infNFeSupl (QR Code) é um grupo, não o invólucro
    if (INVOLUCROS.has(p[0]) && inf(p[1])) return p.slice(2).join('/');            // NFe/infNFe/...
    if (INVOLUCROS.has(p[1]) && inf(p[2])) return p.slice(3).join('/');            // nfeProc/NFe/infNFe/...
    if (INVOLUCROS.has(p[1])) return p.slice(2).join('/');                          // nfeProc/NFe/infNFeSupl/...
    if (INVOLUCROS.has(p[0]) && p.length > 1) return p.slice(1).join('/');          // NFe/infNFeSupl/...
    return p.length > 1 && /Proc|^proc/.test(p[0]) ? p.slice(1).join('/') : caminho; // nfeProc/protNFe/... -> protNFe/...
  }

  function rotuloGrupo(seg) {
    const m = /^det\[(\d+)\]$/.exec(seg);
    if (m) return `Item ${m[1]}`;
    return seg;
  }

  function diferencas(docA, docB) {
    const a = achatar(docA), b = achatar(docB);
    // Mapeia os caminhos curtos; se dois documentos têm invólucros diferentes (com e sem protocolo), ainda alinham.
    const curtoA = new Map([...a].map(([k, v]) => [encurtar(k), v]));
    const curtoB = new Map([...b].map(([k, v]) => [encurtar(k), v]));
    // Ordem de A; cada campo que só existe em B entra logo depois do campo que o antecede em B.
    const depoisDe = new Map();   // âncora (campo de A, ou '' = início) -> campos só de B
    let ancora = '';
    for (const k of curtoB.keys()) {
      if (curtoA.has(k)) { ancora = k; continue; }
      if (!depoisDe.has(ancora)) depoisDe.set(ancora, []);
      depoisDe.get(ancora).push(k);
    }
    const ordem = [...(depoisDe.get('') || [])];
    for (const k of curtoA.keys()) ordem.push(k, ...(depoisDe.get(k) || []));
    return ordem.map(k => {
      const va = curtoA.get(k), vb = curtoB.get(k);
      const tipo = va === undefined ? 'soB' : vb === undefined ? 'soA' : va === vb ? 'igual' : 'dif';
      return { caminho: k, a: va, b: vb, tipo, grupo: rotuloGrupo(k.split('/')[0]) };
    });
  }

  function criar(abaA, abaB, ctx) {
    const painel = document.createElement('div');
    painel.className = 'painel painel-comparacao';
    let lados = [abaA, abaB];
    let mostrarIguais = false, mostrarDiferentes = true, filtro = '';

    function desenhar() {
      const [A, B] = lados;
      const linhas = diferencas(A.analise.xml, B.analise.xml);
      const n = { dif: 0, soA: 0, soB: 0, igual: 0 };
      for (const l of linhas) n[l.tipo]++;
      const f = filtro.toLowerCase();
      // "Diferentes" = valor diferente, só em A ou só em B.
      const visiveis = linhas.filter(l => (l.tipo === 'igual' ? mostrarIguais : mostrarDiferentes) &&
        (!f || l.caminho.toLowerCase().includes(f) || String(l.a ?? '').toLowerCase().includes(f) || String(l.b ?? '').toLowerCase().includes(f)));
      const mesma = A.info.chave && A.info.chave === B.info.chave;

      let corpo = '', grupoAtual = null;
      for (const l of visiveis.slice(0, LIMITE_LINHAS)) {
        if (l.grupo !== grupoAtual) {
          grupoAtual = l.grupo;
          corpo += `<tr class="cmp-grupo"><td colspan="3">${esc(grupoAtual)}</td></tr>`;
        }
        const partes = l.caminho.split('/');
        const folha = partes.pop();
        const meio = partes.slice(1).join(' › ');
        corpo += `<tr class="cmp-${l.tipo}">
          <td class="cmp-campo" title="${esc(l.caminho)}">${meio ? `<span class="cmp-meio">${esc(meio)} › </span>` : ''}<b>${esc(folha)}</b></td>
          <td class="cmp-v">${l.a === undefined ? '<i>não existe</i>' : esc(l.a)}</td>
          <td class="cmp-v">${l.b === undefined ? '<i>não existe</i>' : esc(l.b)}</td>
        </tr>`;
      }
      const cortado = visiveis.length > LIMITE_LINHAS
        ? `<tr><td colspan="3" class="cmp-corte">Mostrando ${LIMITE_LINHAS} de ${visiveis.length} linhas. Use a busca para achar um campo.</td></tr>` : '';
      const nada = !visiveis.length
        ? `<tr><td colspan="3" class="cmp-vazio">${
          !mostrarIguais && !mostrarDiferentes ? 'Marque “Mostrar diferentes” ou “Mostrar iguais” para ver os campos.'
          : mostrarDiferentes && n.dif + n.soA + n.soB === 0 && !filtro ? 'Os dois XMLs têm exatamente os mesmos campos e valores (a assinatura não é comparada).'
          : 'Nenhum campo com esse filtro.'}</td></tr>` : '';

      const cab = (aba, letra) => `<div class="cmp-doc"><span class="cmp-letra">${letra}</span><div><b>${esc(aba.nome)}</b><div class="cmp-res">${esc(aba.info.resumo || aba.info.sigla || '')}</div></div></div>`;
      painel.innerHTML = `
        <div class="cmp-topo">
          ${cab(A, 'A')}<button class="btn" data-acao="trocar" title="Trocar A e B">⇄</button>${cab(B, 'B')}
        </div>
        <div class="cmp-barra">
          <span class="cmp-cont dif">${n.dif} diferente${n.dif === 1 ? '' : 's'}</span>
          <span class="cmp-cont soA">${n.soA} só em A</span>
          <span class="cmp-cont soB">${n.soB} só em B</span>
          <span class="cmp-cont igual">${n.igual} iguais</span>
          ${mesma ? '<span class="cmp-mesma">Mesma chave de acesso</span>' : ''}
          <span class="cmp-espaco"></span>
          <input type="search" class="cmp-busca" placeholder="Buscar campo ou valor" value="${esc(filtro)}">
          <label class="chk" title="Campos com valor diferente e campos que só existem em A ou em B"><input type="checkbox" data-acao="diferentes" ${mostrarDiferentes ? 'checked' : ''}> Mostrar diferentes</label>
          <label class="chk"><input type="checkbox" data-acao="iguais" ${mostrarIguais ? 'checked' : ''}> Mostrar iguais</label>
          <button class="btn" data-acao="copiar" title="Copiar a tabela (cola no Excel)">Copiar</button>
        </div>
        <div class="cmp-rolagem">
          <table class="cmp-tabela">
            <colgroup><col style="width:34%"><col><col></colgroup>
            <thead><tr><th>Campo</th><th>A · ${esc(A.nome)}</th><th>B · ${esc(B.nome)}</th></tr></thead>
            <tbody>${corpo}${cortado}${nada}</tbody>
          </table>
        </div>`;

      painel.querySelector('[data-acao=trocar]').onclick = () => { lados = [lados[1], lados[0]]; desenhar(); };
      painel.querySelector('[data-acao=iguais]').onchange = ev => { mostrarIguais = ev.target.checked; desenhar(); };
      painel.querySelector('[data-acao=diferentes]').onchange = ev => { mostrarDiferentes = ev.target.checked; desenhar(); };
      const busca = painel.querySelector('.cmp-busca');
      let espera;
      busca.oninput = () => {
        clearTimeout(espera);
        espera = setTimeout(() => {
          filtro = busca.value; desenhar();
          const nova = painel.querySelector('.cmp-busca');
          nova.focus(); nova.setSelectionRange(nova.value.length, nova.value.length);
        }, 200);
      };
      painel.querySelector('[data-acao=copiar]').onclick = async () => {
        const situacao = { dif: 'Diferente', soA: 'Só em A', soB: 'Só em B', igual: 'Igual' };
        const tsv = [['Campo', 'Situação', `A (${A.nome})`, `B (${B.nome})`],
          ...visiveis.map(l => [l.caminho, situacao[l.tipo], l.a ?? '', l.b ?? ''])]
          .map(r => r.map(c => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\r\n');
        try { await navigator.clipboard.writeText(tsv); ctx.aviso(`${visiveis.length} linhas copiadas.`, 'ok'); }
        catch { ctx.aviso('Não foi possível copiar.', 'erro'); }
      };
    }

    desenhar();
    return painel;
  }

  return { criar, diferencas };
})();

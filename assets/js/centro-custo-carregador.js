/* ==========================================
   CENTRO DE CUSTO DO CARREGADOR (Financeiro → Configurações)
   ==========================================
   Venda do carregador veicular é outro produto: custos, margem e preço próprios por
   unidade, sem tocar nos kits. Mesma conta do kit (CentroCustoCalc), com "por módulo"
   valendo "por carregador". Grava por get/set_centro_custo_carregador; o banco calcula
   o preço em private.carregador_preco. Pela potência, usa as bases do inversor:
   kw_inversor = R$ por kW do carregador; faixa_kw_inversor = tabela pelo kW de cada
   carregador (× quantidade). Divide o #fin-cc com o CentroCustoTela pela
   chave "Kits solares | Carregador". */
(function () {
  'use strict';

  // inst: custos que saem do preço quando a venda é sem instalação
  const GRUPOS = [
    { titulo: 'Impostos e comissão', icone: 'percent', linhas: [['imposto', 'Imposto do CNPJ'], ['comissao', 'Comissão de venda'], ['deducoes', 'Deduções']] },
    { titulo: 'Custos da instalação', icone: 'hammer', inst: true, nota: 'Só entram quando a venda é com instalação', linhas: [
      ['instalacao', 'Mão de obra'], ['material', 'Material (cabo, disjuntor, DR)'], ['projeto', 'ART'], ['vistoria', 'Visita técnica']] },
    { titulo: 'Outros custos da venda', icone: 'receipt', inst: false, nota: 'Entram em toda venda de carregador', linhas: [['outros', 'Outros custos']] },
  ];
  const FORMAS = [['brl:v', 'R$ fixo por venda'], ['brl:modulo', 'R$ por carregador'], ['brl:kw_inversor', 'R$ por kW do carregador'], ['brl:faixa_kw_inversor', 'Tabela por kW do carregador'],['pct:v', '% da venda'], ['pct:vk', '% da venda − carregador'], ['pct:kit', '% do custo do carregador']];
  const DA_INSTALACAO = GRUPOS[1].linhas.map(([k]) => k);
  const MAX_EXTRAS = 15;
  const PELO_KW = ['kw_inversor', 'faixa_kw_inversor'];
  const kwTxt = (v) => num(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' kW';

  let aba = 'kit'; // kit | carregador
  let c = null;    // { fid, data, linhas, mmin, malvo, sujo, sim }
  const calc = () => window.CentroCustoCalc;
  const num = (v) => Number(v) || 0;
  const esc = (s) => escapeHTML(String(s ?? ''));
  const pct = (v) => num(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
  const host = () => document.getElementById('fin-cc');
  const pode = () => Boolean(state.isAdmin || state.canMob);
  const ativo = () => aba === 'carregador' && pode();
  const extras = (inst) => Object.keys(c.linhas).filter((k) => calc().ehExtra(k) && (inst === undefined || !!c.linhas[k].inst === inst));
  // linha() do cálculo só guarda os campos que conhece; o "inst" do custo criado vai junto aqui
  const linha = (t, v, b, l = {}) => { const n = calc().linha(t, v, b, l); if (l.inst) n.inst = true; return n; };

  // Chave no topo do centro de custo. Quem não tem a Mobilidade elétrica vê a tela de sempre.
  function abas() {
    if (!pode()) return '';
    const b = (id, icone, txt) => `<button type="button" class="${aba === id ? 'on' : ''}" aria-pressed="${aba === id}" onclick="CentroCustoCarregador.trocar('${id}')"><i data-lucide="${icone}"></i>${txt}</button>`;
    return `<div class="cc-abas" role="group" aria-label="Produto">${b('kit', 'sun', 'Kits solares')}${b('carregador', 'plug-zap', 'Carregador')}</div>`;
  }

  async function render(fid) {
    const el = host(); if (!el) return;
    if (c && c.sujo && String(c.fid) === String(fid)) { pintar(); return; } // volta sem perder o que foi digitado
    const { data, error } = await supabaseClient.rpc('get_centro_custo_carregador', { p_franquia_id: fid });
    if (!ativo() || !host()) return;
    if (error || !data) {
      console.error('[centro de custo] carregador', error);
      c = null;
      host().innerHTML = `${abas()}<p class="cc-hint">Não foi possível abrir o centro de custo do carregador. Tente de novo.</p>`;
      if (window.lucide) lucide.createIcons();
      return;
    }
    const linhas = {};
    Object.entries(data.linhas || {}).forEach(([k, l]) => { linhas[k] = linha(l.t, l.v, l.b, l); });
    const eq = data.equipamentos || [];
    const antes = c && c.sim;
    c = {
      fid, data, linhas, sujo: false,
      mmin: data.margem_min == null ? '' : num(data.margem_min),
      malvo: data.margem_alvo == null ? '' : num(data.margem_alvo),
      sim: { id: antes && eq.some((e) => e.id === antes.id) ? antes.id : (eq[0] ? eq[0].id : ''), qtd: (antes && antes.qtd) || 1, inst: antes ? antes.inst : true },
    };
    pintar();
  }

  function linhaHTML(k, rotulo) {
    const l = c.linhas[k]; if (!l) return '';
    const extra = calc().ehExtra(k);
    const nome = extra
      ? `<input class="cc-nome" type="text" maxlength="40" value="${esc(l.nome || '')}" placeholder="Nome do custo (ex.: Deslocamento)" aria-label="Nome do custo" oninput="CentroCustoCarregador.nome('${k}', this.value)"><button type="button" class="cc-x" title="Remover este custo" aria-label="Remover este custo" onclick="CentroCustoCarregador.remover('${k}')"><i data-lucide="trash-2"></i></button>`
      : `<span class="cc-rot">${esc(rotulo)}</span>`;
    const r = esc(extra ? (l.nome || 'custo personalizado') : rotulo);
    const tabela = calc().ehTabela(l);
    const faixas = tabela ? `<div class="cc-faixas">${(l.faixas && l.faixas.length ? l.faixas : [{ ate: '', valor: '' }]).map((f, i) => `
        <div class="cc-faixa"><span>até</span><input type="number" min="0" step="0.01" value="${f.ate}" aria-label="Até quantos kW" oninput="CentroCustoCarregador.faixa('${k}', ${i}, 'ate', this.value)"><span>kW →</span>
          <label class="cc-val"><span>R$</span><input type="number" min="0" step="0.01" value="${f.valor}" aria-label="Valor da faixa" oninput="CentroCustoCarregador.faixa('${k}', ${i}, 'valor', this.value)"></label>
          <button type="button" class="cc-x" aria-label="Remover faixa" onclick="CentroCustoCarregador.faixaRemover('${k}', ${i})"><i data-lucide="x"></i></button></div>`).join('')}
        <button type="button" class="cc-link" onclick="CentroCustoCarregador.faixaAdd('${k}')"><i data-lucide="plus"></i>Faixa</button>
        <p class="cc-hint">Vale o kW de cada carregador; com mais de um, soma os valores (2 de 7 kW = 2 × o valor de 7 kW). Acima da última faixa, vale a última.</p></div>`
      : l.t === 'brl' && l.b === 'kw_inversor' ? '<p class="cc-hint">Valor × kW do carregador × quantidade (1 de 7,4 kW a R$ 100/kW = R$ 740,00).</p>' : '';
    const valor = tabela ? '' : `<label class="cc-val"><span>${l.t === 'pct' ? '%' : 'R$'}</span><input type="number" min="0" step="0.01" value="${num(l.v) || ''}" placeholder="0" aria-label="Valor de ${r}" oninput="CentroCustoCarregador.valor('${k}', this.value)"></label>`;
    const limite = l.t === 'brl' && l.b === 'modulo' ? `<div class="cc-limite">até
        <input type="number" min="0" step="1" value="${num(l.ate) || ''}" placeholder="0" aria-label="Limite de ${r}" oninput="CentroCustoCarregador.limite('${k}', 'ate', this.value)">
        <span>carregadores cobra fixo</span>
        <label class="cc-val"><span>R$</span><input type="number" min="0" step="0.01" value="${num(l.ate_valor) || ''}" placeholder="0" aria-label="Valor fixo até o limite de ${r}" oninput="CentroCustoCarregador.limite('${k}', 'ate_valor', this.value)"></label>
        <p class="cc-hint">Acima disso, o valor × todos os carregadores. Limite 0 = sem valor fixo.</p></div>` : '';
    return `<div class="cc-linha${extra ? ' is-extra' : ''}" data-cc-k="${k}"><div class="cc-l1">${nome}</div>
      <div class="cc-l2">${valor}
        <select aria-label="Forma de cálculo de ${r}" onchange="CentroCustoCarregador.forma('${k}', this.value)">${FORMAS.map(([v, n]) => `<option value="${v}"${v === `${l.t}:${l.b}` ? ' selected' : ''}>${n}</option>`).join('')}</select></div>${limite}${faixas}</div>`;
  }

  function pintar() {
    const el = host(); if (!el || !c || !ativo()) return;
    const d = c.data;
    const unidades = (state.franquiasCatalog || []).filter((f) => f.ativo !== false);
    const seletor = state.isAdmin && unidades.length
      ? `<select class="cc-unidade" aria-label="Unidade" onchange="CentroCustoCarregador.unidade(this.value)">${unidades.map((f) => `<option value="${f.id}"${String(f.id) === String(c.fid) ? ' selected' : ''}>${esc(f.nome)}</option>`).join('')}</select>`
      : `<span class="cc-chip">${esc(d.franquia_nome || 'Sua unidade')}</span>`;
    const salvo = d.salvo && d.updated_at
      ? `Salvo em ${new Date(d.updated_at).toLocaleDateString('pt-BR')}${d.updated_by_nome ? ' por ' + esc(d.updated_by_nome) : ''} · não mexe no preço dos kits`
      : 'Ainda em branco nesta unidade · não mexe no preço dos kits';
    const grupo = (g) => `<section class="cc-card">
        <div class="cc-tt"><span><i data-lucide="${g.icone}"></i>${g.titulo}</span>${g.nota ? `<span class="cc-hint">${g.nota}</span>` : ''}</div>
        ${g.linhas.map(([k, r]) => linhaHTML(k, r)).join('')}
        ${g.inst === undefined ? '' : extras(g.inst).map((k) => linhaHTML(k)).join('')}
        ${g.inst !== undefined && extras().length < MAX_EXTRAS ? `<button type="button" class="cc-link" onclick="CentroCustoCarregador.adicionar(${g.inst})"><i data-lucide="plus"></i>Adicionar custo</button>` : ''}
      </section>`;
    const margem = (campo, rotulo, dica) => `<div class="cc-linha"><div class="cc-l1"><span class="cc-rot">${rotulo}</span></div><div class="cc-l2"><label class="cc-val"><span>%</span><input type="number" min="0" max="99" step="0.5" value="${c[campo]}" placeholder="0" aria-label="${rotulo}" oninput="CentroCustoCarregador.margem('${campo}', this.value)"></label><span class="cc-hint">${dica}</span></div></div>`;
    const eq = d.equipamentos || [];
    el.innerHTML = `${abas()}<div class="cc">
      <div class="cc-top"><div><h2>Centro de custo do carregador</h2><p class="cc-hint">${salvo}</p></div>${seletor}</div>
      <div class="cc-grid">
        <div>
          ${GRUPOS.map(grupo).join('')}
          <section class="cc-card"><div class="cc-tt"><span><i data-lucide="target"></i>Margem</span></div>
            ${margem('malvo', 'Margem alvo', 'da venda · define o preço do carregador')}${margem('mmin', 'Margem mínima', 'da venda · abaixo disso a proposta avisa')}
          </section>
        </div>
        <aside class="cc-card cc-sim">
          <div class="cc-tt"><span><i data-lucide="receipt"></i>Simulação</span></div>
          ${eq.length ? `<select class="cc-kitsel" aria-label="Carregador da simulação" onchange="CentroCustoCarregador.sim('id', this.value)">${eq.map((e) => `<option value="${esc(e.id)}"${e.id === c.sim.id ? ' selected' : ''}>${esc(e.nome)}${num(e.kw) > 0 && !/\bkW\b/i.test(e.nome || '') ? ' · ' + kwTxt(e.kw) : ''}${e.distribuidora ? ' · ' + esc(e.distribuidora) : ''}</option>`).join('')}</select>
          <div class="cc-dims">
            <label>Quantidade<input type="number" min="1" max="20" step="1" value="${c.sim.qtd}" oninput="CentroCustoCarregador.sim('qtd', this.value)"></label>
            <label class="cc-check"><input type="checkbox"${c.sim.inst ? ' checked' : ''} onchange="CentroCustoCarregador.sim('inst', this.checked)">Com instalação</label>
          </div>` : ''}
          <div id="cc-sim-out" aria-live="polite"></div>
        </aside>
      </div>
      <div class="cc-bar"><span id="cc-sujo" class="cc-hint"></span><button type="button" class="cc-btn" id="cc-salvar" onclick="CentroCustoCarregador.salvar()">Salvar centro de custo</button></div>
    </div>`;
    marcar(c.sujo);
    simular();
  }

  function simular() {
    const out = document.getElementById('cc-sim-out'); if (!out || !c) return;
    const eq = (c.data.equipamentos || []).find((e) => e.id === c.sim.id);
    if (!eq) { out.innerHTML = '<p class="cc-hint">Nenhum carregador ativo com oferta de distribuidora. Cadastre em Catálogo → Equipamentos.</p>'; return; }
    const qtd = Math.min(20, Math.max(1, Math.round(num(c.sim.qtd)) || 1));
    const daInst = (k) => DA_INSTALACAO.includes(k) || !!c.linhas[k].inst;
    const linhas = {};
    Object.keys(c.linhas).forEach((k) => { if (c.sim.inst || !daInst(k)) linhas[k] = c.linhas[k]; });
    const kw = num(eq.kw);
    const pedeKw = Object.values(linhas).some((l) => l.t === 'brl' && PELO_KW.includes(l.b) && (calc().ehTabela(l) || num(l.v) > 0));
    if (pedeKw && !(kw > 0)) { out.innerHTML = '<p class="cc-aviso">Este carregador está sem potência cadastrada. Preencha o kW dele em Catálogo → Equipamentos para cobrar por kW.</p>'; return; }
    const kit = Math.round(num(eq.custo) * qtd * 100) / 100;
    // kW: mesma conta das bases do inversor (quantidade = carregadores, kW total = kW × quantidade)
    const base = { linhas, kit, modulos: qtd, inversores: qtd, kwInversor: Math.round(kw * qtd * 1000) / 1000, margem: num(c.malvo) };
    const alvo = calc().calcular(base);
    if (alvo.erros.length) { out.innerHTML = `<p class="cc-aviso">${esc(alvo.erros.join(' ').replace(/kW do inversor/g, 'kW do carregador'))}</p>`; return; }
    const r = calc().calcular({ ...base, venda: alvo.vendaAlvo }), v = r.valores;
    const taxas = ['imposto', 'comissao', 'deducoes'];
    const soma = (f) => Object.entries(v).filter(([k]) => !taxas.includes(k) && f(k)).reduce((t, [, x]) => t + x, 0);
    const row = (a, b, cls = '') => `<div class="cc-res${cls}"><span>${a}</span><span>${b}</span></div>`;
    const semMargem = !(num(c.malvo) > 0);
    out.innerHTML = row(`${qtd > 1 ? qtd + ' carregadores' : 'Carregador'} c/ frete`, formatCurrency(kit))
      + (c.sim.inst ? row('Custos da instalação', formatCurrency(soma(daInst))) : '')
      + row('Outros custos', formatCurrency(soma((k) => !daInst(k))))
      + row('Imposto', formatCurrency(num(v.imposto)))
      + row('Comissão e deduções', formatCurrency(num(v.comissao) + num(v.deducoes)))
      + (semMargem ? row('Margem', '—') : row('Margem', `${formatCurrency(r.lucroLiq)} (${pct(r.margem)})`))
      + row('Preço de venda', semMargem ? '—' : formatCurrency(alvo.vendaAlvo), ' is-total')
      + (semMargem ? '<p class="cc-aviso"><i data-lucide="alert-triangle"></i>Preencha a margem alvo. Sem ela, o carregador fica sem preço e não dá para vender.</p>' : '');
    if (window.lucide) lucide.createIcons();
  }

  function marcar(sujo) {
    c.sujo = sujo;
    const s = document.getElementById('cc-sujo'), b = document.getElementById('cc-salvar');
    if (s) s.textContent = sujo ? 'Alterações não salvas' : c.data.salvo ? 'Tudo salvo' : 'Nada preenchido ainda';
    if (b) b.classList.toggle('is-on', !!sujo);
  }
  const rotuloDe = (k) => { for (const g of GRUPOS) { const a = g.linhas.find(([x]) => x === k); if (a) return a[1]; } return k; };
  const mudou = () => { marcar(true); simular(); };
  const positivo = (v) => Math.max(0, parseFloat(v) || 0);

  window.CentroCustoCarregador = {
    ativo, abas, render,
    trocar(id) {
      const fid = (aba === 'carregador' ? c && c.fid : window.CentroCustoTela.unidadeAtual()) || state.franquiaId;
      aba = id === 'carregador' ? 'carregador' : 'kit';
      if (aba === 'carregador') render(fid); else window.CentroCustoTela.voltar(fid);
    },
    unidade(fid) { if (!state.isAdmin) return; c = null; render(fid); },
    valor(k, v) { c.linhas[k].v = positivo(v); mudou(); },
    nome(k, v) { c.linhas[k].nome = String(v).slice(0, 40); marcar(true); },
    forma(k, valor) {
      const l = c.linhas[k], [t, b] = String(valor).split(':');
      c.linhas[k] = linha(t, t === l.t ? l.v : 0, b, { nome: l.nome, inst: l.inst, faixas: l.faixas || [] });
      marcar(true); pintar();
    },
    limite(k, campo, v) {
      const l = c.linhas[k], x = positivo(v);
      if (campo === 'ate' && !x) delete l.ate; else l[campo] = x;
      mudou();
    },
    adicionar(inst) {
      if (extras().length >= MAX_EXTRAS) return;
      const k = 'extra_' + Date.now().toString(36).slice(-8);
      c.linhas[k] = linha('brl', 0, 'v', { nome: '', inst });
      marcar(true); pintar();
      document.querySelector(`#fin-cc [data-cc-k="${k}"] .cc-nome`)?.focus();
    },
    faixa(k, i, campo, v) {
      const l = c.linhas[k]; if (!l) return;
      l.faixas = l.faixas && l.faixas.length ? l.faixas : [{ ate: '', valor: '' }];
      l.faixas[i] = { ...l.faixas[i], [campo]: v === '' ? '' : positivo(v) };
      mudou();
    },
    faixaAdd(k) { const l = c.linhas[k]; if (!l) return; l.faixas = [...(l.faixas || []), { ate: '', valor: '' }]; marcar(true); pintar(); },
    faixaRemover(k, i) { const l = c.linhas[k]; if (!l) return; l.faixas = (l.faixas || []).filter((_, j) => j !== i); marcar(true); pintar(); },
    remover(k) { if (calc().ehExtra(k)) { delete c.linhas[k]; marcar(true); pintar(); } },
    margem(campo, v) { c[campo] = v === '' ? '' : positivo(v); mudou(); },
    sim(campo, v) { c.sim[campo] = v; simular(); },
    async salvar() {
      if (!c) return;
      for (const [k, l] of Object.entries(c.linhas)) {
        if (calc().ehExtra(k) && !String(l.nome || '').trim()) { showToast('Dê um nome a cada custo personalizado.'); return; }
        if (l.t === 'pct' && l.v > 100) { showToast('Há um percentual acima de 100.'); return; }
        if (calc().ehTabela(l) && !(l.faixas || []).some((f) => num(f.ate) > 0)) { showToast(`Preencha a tabela por kW de "${l.nome || rotuloDe(k)}".`); return; }
      }
      // tabela: só as faixas preenchidas
      const linhasSalvar = {};
      Object.entries(c.linhas).forEach(([k, l]) => {
        linhasSalvar[k] = calc().ehTabela(l) ? { ...l, faixas: l.faixas.filter((f) => num(f.ate) > 0).map((f) => ({ ate: num(f.ate), valor: num(f.valor) })) } : l;
      });
      if (num(c.malvo) < num(c.mmin) || num(c.malvo) >= 100) { showToast('A margem alvo precisa ser maior ou igual à mínima e menor que 100%.'); return; }
      const btn = document.getElementById('cc-salvar'); if (btn) btn.disabled = true;
      const fid = c.fid;
      const { error } = await supabaseClient.rpc('set_centro_custo_carregador', {
        p_franquia_id: fid, p_linhas: linhasSalvar, p_margem_min: c.mmin === '' ? null : c.mmin, p_margem_alvo: c.malvo === '' ? null : c.malvo,
      });
      if (btn) btn.disabled = false;
      if (error) { console.error('[centro de custo] salvar carregador', error); showToast('Erro ao salvar: ' + (error.message || 'tente novamente')); return; }
      showToast('Centro de custo do carregador salvo');
      c.sujo = false;
      await render(fid);
    },
  };
})();

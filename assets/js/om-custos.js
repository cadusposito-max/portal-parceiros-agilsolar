// =======================================================================
// CUSTOS DO SERVIÇO DE O&M (11/12/2026) — mockup aprovado
// Dentro da proposta O&M: lista de custos (material, mão de obra, deslocamento,
// outro) + "Quanto sobra" (valor − custos = líquido). Antes de aprovar é
// simulação; aprovada, cada custo vira conta em Financeiro › A pagar › O&M.
// Banco: migration 20261211120000_om_proposta_custos (om_custos_listar/salvar).
// Sem a migration, ou para quem não pode ver (técnico), o card simplesmente não aparece.
// Grava sozinho (meio segundo depois de mexer), como rascunho de lista.
// =======================================================================
(function () {
  const TIPOS = {
    material: { t: 'Material', un: 'un' },
    mao: { t: 'Mão de obra', un: 'dia' },
    desl: { t: 'Deslocamento', un: 'km' },
    outro: { t: 'Outro', un: 'un' },
  };
  const ORDEM = ['material', 'mao', 'desl', 'outro'];
  // C = proposta aberta: itens (rascunho da tela), valor, status, situação da gravação
  let C = { id: null, p: null, itens: [], carregado: false, erro: null, oculto: false, gravando: false, pendente: false, salvoEm: null, falhou: false, venc: null, status: null };
  let timer = null;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const nf = (v, d) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  // "1.234,56" / "1,5" / "12" → número
  const num = (s) => {
    let t = String(s == null ? '' : s).trim().replace(/[R$\s]/g, '');
    if (!t) return 0;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(t);
    return isFinite(n) && n > 0 ? n : 0;
  };
  const qtdTxt = (v) => { const n = Number(v) || 0; return Number.isInteger(n) ? String(n) : nf(n, n * 100 % 1 ? 3 : 2).replace(/0+$/, '').replace(/,$/, ''); };
  const vuTxt = (v) => (Number(v) ? nf(v, 2) : '');
  const totalItem = (x) => Math.round(num(x.qtd) * num(x.vu) * 100) / 100;
  const total = () => C.itens.filter((x) => String(x.nome || '').trim()).reduce((s, x) => s + totalItem(x), 0);
  const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const dataBR = (iso) => { if (!iso) return ''; const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}`; };
  const icons = () => { if (typeof queueAppLucideCreateIcons === 'function') queueAppLucideCreateIcons(); };
  const toast = (m) => { if (typeof showToast === 'function') showToast(m); };
  const ic = (n) => `<i data-lucide="${n}"></i>`;

  function doServidor(rows) {
    return (Array.isArray(rows) ? rows : []).map((r) => ({
      id: r.id, tipo: TIPOS[r.tipo] ? r.tipo : 'outro', nome: r.nome || '', qtd: qtdTxt(r.qtd), un: r.un || '', vu: vuTxt(r.valor_unit),
      status: r.status || 'aberto', pago_em: r.pago_em || null,
    }));
  }

  // sugestão pelo tipo do serviço: só nomes e unidades (o valor é de cada unidade)
  function sugestao(tipoServico) {
    const t = String(tipoServico || '').toLowerCase();
    const desl = ['desl', 'Deslocamento (ida e volta)', 'km'];
    if (/limp/.test(t)) return [desl, ['mao', 'Técnico', 'dia'], ['mao', 'Ajudante', 'dia'], ['material', 'Produto de limpeza', 'kit']];
    if (/corret/.test(t)) return [desl, ['mao', 'Técnico', 'dia'], ['material', 'Material elétrico', 'un']];
    return [desl, ['mao', 'Técnico', 'dia']];
  }
  const nomeSug = (tipoServico) => { const t = String(tipoServico || '').toLowerCase(); return /limp/.test(t) ? 'Sugerir pela Limpeza' : /corret/.test(t) ? 'Sugerir pela Corretiva' : 'Sugerir itens'; };

  // ---------------------------------------------------------------- carregar
  async function carregar(p) {
    try {
      const { data, error } = await supabaseClient.rpc('om_custos_listar', { p_proposta: p.id });
      if (error) throw error;
      if (C.id !== p.id) return;
      C.itens = doServidor(data && data.itens);
      C.venc = data && data.vencimento; C.status = data && data.status;
      C.carregado = true; C.erro = null;
    } catch (e) {
      if (C.id !== p.id) return;
      const t = String((e && (e.code || '')) + ' ' + ((e && e.message) || ''));
      // sem a migration ou sem permissão (técnico): o card some, a proposta segue normal
      if (/PGRST202|42883|42501|om_custos_listar|Sem acesso/i.test(t)) { C.oculto = true; }
      else { C.erro = (e && e.message) || 'Não deu para carregar os custos.'; console.warn('[om-custos]', e); }
      C.carregado = true;
    }
    pintar();
  }

  function montar(p) {
    if (!p || !p.id) return;
    // só gestor (franqueado é gestor) e admin: vendedor e técnico não veem custos nem líquido
    if (typeof state !== 'undefined' && !(state.isAdmin || state.isGestor)) return;
    if (C.id !== p.id) {
      if (C.id && (C.pendente || timer)) salvarAgora(); // não perde o que foi digitado na outra
      C = { id: p.id, p, itens: [], carregado: false, erro: null, oculto: false, gravando: false, pendente: false, salvoEm: null, falhou: false, venc: null, status: p.status };
      carregar(p);
    } else {
      // proposta redesenhada (editou, aprovou…): status/valor novos; vencimento pode ter mudado
      const mudouStatus = C.p && C.p.status !== p.status;
      C.p = p;
      if (mudouStatus && C.carregado && !C.pendente && !C.gravando) { carregar(p); return; }
    }
    pintar();
  }

  // ---------------------------------------------------------------- desenho
  const slot = () => document.getElementById('om-custos-slot');
  const slotRes = () => document.getElementById('om-custos-res');
  function pintar() {
    const s = slot(), r = slotRes();
    if (!s || !C.p || s.dataset.prop !== C.id) return;
    if (C.oculto) { s.innerHTML = ''; if (r) r.innerHTML = ''; return; }
    s.innerHTML = cardHTML();
    pintarRes();
    icons();
  }
  function aprovada() { return (C.p && C.p.status) === 'aprovada'; }
  function statusGravacao() {
    if (C.gravando || C.pendente || timer) return `<span class="omcu-grav">${ic('loader-circle')}Salvando…</span>`;
    if (C.falhou) return `<button type="button" class="omcu-grav err" onclick="omCustos.salvarAgora()">${ic('triangle-alert')}Não salvou · tentar de novo</button>`;
    if (C.salvoEm) return `<span class="omcu-grav ok">${ic('check')}Salvo</span>`;
    return '';
  }
  function cardHTML() {
    const p = C.p;
    if (!C.carregado) return `<div class="omcu-card"><div class="omcu-h"><div><h3>Custos do serviço</h3><small>Carregando…</small></div></div></div>`;
    if (C.erro) return `<div class="omcu-card"><div class="omcu-h"><div><h3>Custos do serviço</h3><small>${esc(C.erro)}</small></div><button type="button" class="omcu-btn" onclick="omCustos.recarregar()">${ic('refresh-cw')}Tentar de novo</button></div></div>`;
    const apr = aprovada();
    const aviso = apr
      ? `<div class="omcu-aviso b">${ic('wallet')}<span>Proposta aprovada: os custos estão em <b>Financeiro › A pagar › O&amp;M</b>${C.venc ? `, com vencimento em <b>${dataBR(C.venc)}</b> (${p.os && p.os.id ? 'dia da OS' : 'dia da aprovação, até a OS ser agendada'})` : ''}. Mudou um valor aqui? O Financeiro acompanha enquanto não for pago.</span></div>`
      : `<div class="omcu-aviso">${ic('calculator')}<span>Por enquanto é simulação: serve para conferir o líquido antes de mandar o preço. Nada vai para o Financeiro até a proposta ser aprovada.</span></div>`;
    const sit = (x) => {
      if (!apr && x.status !== 'pago') return '<span class="omcu-chip g">Simulação</span>';
      if (x.status === 'pago') return `<span class="omcu-chip ok">Pago${x.pago_em ? ' ' + dataBR(x.pago_em) : ''}</span>`;
      return '<span class="omcu-chip o">A pagar</span>';
    };
    // situação no Financeiro (embaixo do total) só depois de aprovada: antes é tudo simulação, o aviso já diz
    const comSit = apr || C.itens.some((x) => x.status === 'pago');
    const linhas = C.itens.map((x, i) => {
      const pago = x.status === 'pago', dis = pago ? 'disabled' : '';
      return `<tr class="${pago ? 'pago' : ''}" data-i="${i}">
        <td class="c-tipo" data-l="Tipo"><select class="omcu-in omcu-tp t-${x.tipo}" aria-label="Tipo" ${dis} onchange="omCustos.set(${i},'tipo',this.value)">${ORDEM.map((k) => `<option value="${k}" ${k === x.tipo ? 'selected' : ''}>${TIPOS[k].t}</option>`).join('')}</select></td>
        <td class="c-nome" data-l="Item"><input class="omcu-in" aria-label="Item" maxlength="160" placeholder="Ex.: ${x.tipo === 'desl' ? 'Deslocamento (ida e volta)' : x.tipo === 'mao' ? 'Técnico' : x.tipo === 'material' ? 'Disjuntor bipolar 40 A' : 'Pedágio'}" value="${esc(x.nome)}" ${dis} oninput="omCustos.digita(${i},'nome',this.value)" onchange="omCustos.set(${i},'nome',this.value)"></td>
        <td class="c-q" data-l="Qtd"><input class="omcu-in nu" aria-label="Quantidade" inputmode="decimal" value="${esc(x.qtd)}" ${dis} oninput="omCustos.digita(${i},'qtd',this.value)" onchange="omCustos.set(${i},'qtd',this.value)"></td>
        <td class="c-u" data-l="Un."><input class="omcu-in" aria-label="Unidade" maxlength="12" value="${esc(x.un)}" ${dis} oninput="omCustos.digita(${i},'un',this.value)" onchange="omCustos.set(${i},'un',this.value)"></td>
        <td class="c-v" data-l="Valor un."><input class="omcu-in nu" aria-label="Valor unitário (R$)" inputmode="decimal" placeholder="R$" value="${esc(x.vu)}" ${dis} oninput="omCustos.digita(${i},'vu',this.value)" onchange="omCustos.set(${i},'vu',this.value)"></td>
        <td class="c-t" data-l="Total"><b id="omcu-t-${i}">${brl(totalItem(x))}</b>${comSit ? `<span class="omcu-sit">${sit(x)}</span>` : ''}</td>
        <td class="c-x">${pago ? `<span class="omcu-lock" title="Já pago no Financeiro: para mudar, desfaça o pagamento lá">${ic('lock')}</span>` : `<button type="button" class="omcu-x" title="Tirar item" aria-label="Tirar item" onclick="omCustos.tirar(${i})">${ic('trash-2')}</button>`}</td>
      </tr>`;
    }).join('');
    const vazio = !C.itens.length;
    return `<div class="omcu-card">
      <div class="omcu-h"><div><h3>${ic('receipt')}Custos do serviço</h3><small>O que sai do bolso para fazer este atendimento</small></div>
        <div class="omcu-h-r"><span id="omcu-grav">${statusGravacao()}</span><button type="button" class="omcu-btn" onclick="omCustos.sugerir()">${ic('sparkles')}${esc(nomeSug(p.tipo_servico))}</button></div></div>
      ${aviso}
      ${vazio ? `<div class="omcu-vazio">Nenhum custo ainda. Inclua abaixo ou use <b>Sugerir</b> para começar pelos itens de costume.</div>` : `<div class="omcu-scroll"><table class="omcu-tab">
        <thead><tr><th class="c-tipo">Tipo</th><th class="c-nome">Item</th><th class="c-q">Qtd</th><th class="c-u">Un.</th><th class="c-v">Valor un.</th><th class="c-t">Total</th><th class="c-x"><span class="omcu-sr">Tirar</span></th></tr></thead>
        <tbody>${linhas}</tbody>
        <tfoot><tr><td colspan="5">Total dos custos</td><td class="c-t" id="omcu-tot">${brl(total())}</td><td></td></tr></tfoot></table></div>`}
      <div class="omcu-add">${ORDEM.map((k) => `<button type="button" onclick="omCustos.incluir('${k}')">${ic('plus')}${TIPOS[k].t}</button>`).join('')}</div>
    </div>`;
  }
  function pintarRes() {
    const r = slotRes(); if (!r || C.oculto || !C.p || r.dataset.prop !== C.id) { if (r && C.oculto) r.innerHTML = ''; return; }
    if (!C.carregado || C.erro) { r.innerHTML = ''; return; }
    const valor = Number(C.p.valor_final) || 0, custo = total(), liq = valor - custo;
    const pct = valor > 0 ? (liq / valor) * 100 : 0;
    const barra = valor > 0 ? Math.max(0, Math.min(100, (custo / valor) * 100)) : (custo > 0 ? 100 : 0);
    const porTipo = ORDEM.map((k) => [k, C.itens.filter((x) => x.tipo === k && String(x.nome || '').trim()).reduce((s, x) => s + totalItem(x), 0)]).filter((g) => g[1] > 0);
    const pago = C.itens.filter((x) => x.status === 'pago').reduce((s, x) => s + totalItem(x), 0);
    r.innerHTML = `<div class="omcu-res">
      <h3>Quanto sobra</h3>
      <div class="l"><span>Valor da proposta</span><b>${brl(valor)}</b></div>
      <div class="l"><span>Custos</span><b class="neg">− ${brl(custo)}</b></div>
      <div class="sep"></div>
      <div class="liq"><span>Líquido que fica</span><b class="${liq < 0 ? 'neg' : 'pos'}">${brl(liq)}</b><small>${valor > 0 ? nf(pct, 1) + '% do valor da proposta' : 'Proposta sem valor'}</small></div>
      <div class="bar" title="Custos × líquido"><i style="width:${barra}%"></i></div>
      <div class="bl"><span>custos</span><span>líquido</span></div>
      ${porTipo.length ? `<div class="tipos">${porTipo.map(([k, v]) => `<div><span class="omcu-chip t-${k}">${TIPOS[k].t}</span><b>${brl(v)}</b></div>`).join('')}</div>` : ''}
      ${aprovada() && custo > 0 ? `<div class="pagos">${ic('wallet')}<span>${pago >= custo - 0.005 ? 'Todos os custos pagos' : pago > 0 ? `${brl(pago)} já pago · ${brl(custo - pago)} a pagar` : `${brl(custo)} a pagar no Financeiro`}</span></div>` : ''}
    </div>`;
    icons();
  }

  // ---------------------------------------------------------------- edição
  function agendar() {
    C.salvoEm = null; C.falhou = false;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; salvarAgora(); }, 600);
    const g = document.getElementById('omcu-grav'); if (g) { g.innerHTML = statusGravacao(); icons(); }
  }
  // digitando: atualiza total da linha e o quadro, sem redesenhar (o cursor fica onde está)
  function digita(i, campo, v) {
    const x = C.itens[i]; if (!x || x.status === 'pago') return;
    x[campo] = v;
    const t = document.getElementById('omcu-t-' + i); if (t) t.textContent = brl(totalItem(x));
    const tt = document.getElementById('omcu-tot'); if (tt) tt.textContent = brl(total());
    pintarRes();
    agendar();
  }
  function set(i, campo, v) {
    const x = C.itens[i]; if (!x || x.status === 'pago') return;
    if (campo === 'qtd') x.qtd = v === '' ? '' : qtdTxt(num(v));
    else if (campo === 'vu') x.vu = vuTxt(num(v));
    else if (campo === 'tipo') { const antes = x.tipo; x.tipo = TIPOS[v] ? v : 'outro'; if (!x.un || x.un === TIPOS[antes].un) x.un = TIPOS[x.tipo].un; }
    else x[campo] = String(v || '');
    agendar();
    if (campo === 'tipo' || campo === 'qtd' || campo === 'vu') pintarMantendoFoco();
  }
  function pintarMantendoFoco() {
    const a = document.activeElement, tr = a && a.closest && a.closest('.omcu-tab tr[data-i]');
    const pos = tr ? [tr.dataset.i, Array.from(tr.querySelectorAll('input,select')).indexOf(a)] : null;
    pintar();
    if (pos) { const el = document.querySelectorAll(`.omcu-tab tr[data-i="${pos[0]}"] input, .omcu-tab tr[data-i="${pos[0]}"] select`)[pos[1]]; if (el) el.focus(); }
  }
  function incluir(tipo) {
    C.itens.push({ id: uid(), tipo, nome: '', qtd: '1', un: TIPOS[tipo].un, vu: '', status: 'aberto', pago_em: null });
    pintar();
    const ins = document.querySelectorAll('.omcu-tab tbody tr:last-child .c-nome input'); if (ins[0]) ins[0].focus();
  }
  async function tirar(i) {
    const x = C.itens[i]; if (!x || x.status === 'pago') return;
    if ((x.nome || num(x.vu)) && aprovada() && !await Dialogo.confirmar(`Tirar "${x.nome || 'item'}"? Ele sai também do A pagar do Financeiro.`)) return;
    const pos = C.itens.indexOf(x); if (pos < 0 || x.status === 'pago') return; // pode ter mudado enquanto perguntava
    C.itens.splice(pos, 1);
    agendar(); pintar();
  }
  async function sugerir() {
    const abertos = C.itens.filter((x) => x.status !== 'pago' && (String(x.nome || '').trim() || num(x.vu)));
    if (abertos.length && !await Dialogo.confirmar('Trocar os itens que ainda não foram pagos pela sugestão? Os valores digitados neles serão apagados.')) return;
    const pagos = C.itens.filter((x) => x.status === 'pago');
    C.itens = pagos.concat(sugestao(C.p && C.p.tipo_servico).map(([tipo, nome, un]) => ({ id: uid(), tipo, nome, qtd: '1', un, vu: '', status: 'aberto', pago_em: null })));
    agendar(); pintar();
    toast('Itens sugeridos: preencha quantidade e valor');
  }

  // ---------------------------------------------------------------- gravar
  async function salvarAgora() {
    clearTimeout(timer); timer = null;
    if (!C.id || C.oculto || !C.carregado || C.erro) return;
    if (C.gravando) { C.pendente = true; return; }
    const id = C.id;
    const itens = C.itens.map((x) => ({ id: x.id, tipo: x.tipo, nome: String(x.nome || '').trim(), qtd: num(x.qtd), un: String(x.un || '').trim(), valor_unit: num(x.vu) }));
    C.gravando = true; C.pendente = false;
    try {
      const { data, error } = await supabaseClient.rpc('om_custos_salvar', { p_proposta: id, p_itens: itens });
      if (error) throw error;
      if (C.id !== id) return;
      // o que veio do banco só atualiza situação de pagamento (a tela continua com o que a pessoa digitou)
      const srv = {}; (data && data.itens || []).forEach((r) => { srv[r.id] = r; });
      C.itens.forEach((x) => { const r = srv[x.id]; if (r) { x.status = r.status; x.pago_em = r.pago_em; } });
      C.venc = data && data.vencimento;
      C.salvoEm = Date.now(); C.falhou = false;
    } catch (e) {
      console.warn('[om-custos] salvar', e);
      if (C.id === id) { C.falhou = true; toast('Os custos não foram salvos: ' + ((e && e.message) || 'erro')); }
    } finally {
      if (C.id === id) {
        C.gravando = false;
        if (C.pendente) { C.pendente = false; salvarAgora(); return; }
        const g = document.getElementById('omcu-grav'); if (g) { g.innerHTML = statusGravacao(); icons(); }
        // pagamento pode ter mudado do lado do Financeiro: chips e quadro
        pintarResELinhas();
      }
    }
  }
  function pintarResELinhas() {
    pintarRes();
    const mudou = Array.from(document.querySelectorAll('.omcu-tab tr[data-i]')).some((tr) => {
      const x = C.itens[Number(tr.dataset.i)];
      return x && (x.status === 'pago') !== tr.classList.contains('pago');
    });
    if (mudou) pintarMantendoFoco();
  }

  // HTML dos dois lugares da proposta: o card (coluna principal) e o quadro (coluna da direita)
  function slotHTML(id) { return `<div id="om-custos-slot" data-prop="${esc(id)}"></div>`; }
  function resHTML(id) { return `<div id="om-custos-res" data-prop="${esc(id)}"></div>`; }

  window.addEventListener('beforeunload', () => { if (timer || C.pendente) salvarAgora(); });

  window.omCustos = {
    montar, slotHTML, resHTML, digita, set, incluir, tirar, sugerir, salvarAgora,
    recarregar() { if (C.p) { C.carregado = false; C.erro = null; pintar(); carregar(C.p); } },
  };
})();

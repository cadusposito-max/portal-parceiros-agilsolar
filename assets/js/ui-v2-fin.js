// ==========================================
// VISUAL NOVO (v2) — FINANCEIRO NO PADRÃO DO COMERCIAL
// ------------------------------------------
// Mesmo esquema do ui-v2-om.js: a tela nova só assume quando o v2 está ativo;
// sem ele (ou numa aba ainda não refeita) o financeiro.js desenha a antiga.
// Os dados saem das mesmas RPCs (window.finRpc, com o guardado de 20s) e as
// ações abrem as mesmas janelas do financeiro.js (finTitBaixar, finTitReneg...).
// Carregado sob demanda junto com o financeiro.js (ver carregarFinanceiro).
//
// O Financeiro é organizado pelo caminho do dinheiro (aprovado em 05/11/2026):
//   Visão geral · Vendas (funil automático) · A receber · A pagar · Config
// Vendas: cada venda anda sozinha por 5 etapas (Aguardando pagamento → Recebendo
// → Comprar kit → Kit comprado → Finalizada), calculadas aqui a partir do que a
// RPC list_fin_vendas devolve (título, compra do kit e comissão). Ninguém arrasta.
// Config continua sendo a tela do financeiro.js.
// ==========================================

(function () {
  const v2on = () => !!(window.uiV2 && window.uiV2.isActive());
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, x = '') => `<i data-lucide="${n}" ${x}></i>`;
  // Financeiro nunca arredonda: todo valor aparece com os centavos
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const brlC = brl;
  const curto = brl;
  const icons = () => { if (window.lucide) window.lucide.createIcons(); };
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  function setPageMeta(key, title, sub) {
    window.uiV2PageMeta = { key, title, sub };
    if (window.uiV2Shell) window.uiV2Shell.refresh();
  }
  const box = () => document.getElementById('main-container');

  // datas: 'YYYY-MM-DD' → dias a partir de hoje
  const hoje = () => { const d = new Date(); d.setHours(12, 0, 0, 0); return d; };
  const diasAte = (iso) => (iso ? Math.round((new Date(iso + 'T12:00:00') - hoje()) / 86400000) : null);
  const dataBR = (iso) => (iso ? new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR') : 'Sem vencimento');
  const pareceEmpresa = (nome) => /\b(LTDA|ME|EIRELI|S\/?A|EPP|MEI)\b|POSTO|FAZENDA|MERCADO|PADARIA|CL[IÍ]NICA|IGREJA|CONDOM[IÍ]NIO|ASSOCIA|COOPERATIVA|IND[UÚ]STRIA|COM[EÉ]RCIO|HOTEL|ESCOLA/i.test(String(nome || ''));
  const avatar = (nome) => `<i class="v2-ini" title="${pareceEmpresa(nome) ? 'Empresa' : 'Pessoa física'}">${ic(pareceEmpresa(nome) ? 'building-2' : 'user')}</i>`;

  // ==================== A RECEBER (títulos) ====================
  const REC = { rows: [], carregando: false };
  const recEstado = () => (state.finRecV2 = state.finRecV2 || { f: 'todos', q: '', o: 'tudo' });
  // título de O&M (proposta de serviço aprovada) × venda
  const ehOM = (t) => !!(t && t.om);
  const chipOM = () => '<span class="vfin-om" title="Serviço de O&M">O&amp;M</span>';
  // venda do carregador veicular (carregador-venda.js): outro produto, com etiqueta própria
  const ehCar = (t) => !!(t && t.carregador);
  const chipCar = () => '<span class="vfin-om vfin-cv" title="Venda de carregador veicular">Carregador</span>';
  const chipDe = (t) => (ehOM(t) ? chipOM() : ehCar(t) ? chipCar() : '');

  // grupo do título → filtro (pills) e situação mostrada
  function grupo(t) {
    if (t.st === 'pago') return 'pago';
    const d = diasAte(t.venc_iso);
    if (d != null && d < 0) return 'vencido';
    if (d != null && d <= 7) return 'semana';
    return 'avencer';
  }
  const SIT = { pago: ['Recebido', 't-green'], vencido: ['Vencido', 't-red'], semana: ['Vence esta semana', 't-orange'], avencer: ['A vencer', 't-blue'] };
  function quando(t) {
    if (t.st === 'pago') return '';
    const d = diasAte(t.venc_iso);
    if (d == null) return '';
    if (d < 0) return `<small class="vfin-q r">há ${plural(-d, 'dia', 'dias')}</small>`;
    if (d === 0) return '<small class="vfin-q o">vence hoje</small>';
    if (d <= 7) return `<small class="vfin-q o">em ${plural(d, 'dia', 'dias')}</small>`;
    return `<small class="vfin-q">em ${d} dias</small>`;
  }
  // "há 171 dias" pro selo de vencido do cartão do celular
  const quandoTxt = (t) => { const d = diasAte(t.venc_iso); return d != null && d < 0 ? `há ${plural(-d, 'dia', 'dias')}` : ''; };
  // "Venda · KIT ..." → "KIT ..."; o documento só aparece se não for o mesmo texto
  // como o cliente pagou: um selinho por recebimento (+ desconto, se teve)
  function formasRec(t) {
    const bx = Array.isArray(t.baixas) ? t.baixas : [];
    const des = Number(t.desconto) || 0;
    if (!bx.length && !des) return '';
    const fmt = brl;
    const tit = (b) => `${b.meio || 'Sem forma'} · ${fmt(b.valor)}${b.data ? ' em ' + dataBR(b.data) : ''}`;
    // data curta na etiqueta (dd/mm; ano só quando não é o ano corrente)
    const anoAtual = String(new Date().getFullYear());
    const dtCurta = (d) => { const [a, m, dia] = String(d).split('-'); return dia && m ? `${dia}/${m}${a !== anoAtual ? '/' + a.slice(2) : ''}` : ''; };
    return `<span class="vfin-formas">${bx.map((b) => `<em title="${esc(tit(b))}">${esc(b.meio || 'Sem forma')} ${fmt(b.valor)}${b.data ? `<span class="dt">· ${dtCurta(b.data)}</span>` : ''}</em>`).join('')}${des ? `<em class="des" title="${esc('Desconto' + (t.desconto_motivo ? ': ' + t.desconto_motivo : ''))}">Desconto ${fmt(des)}</em>` : ''}</span>`;
  }
  function descricao(t) {
    const d = String(t.desc_raw || '').replace(/^(Venda|O&M|Carregador) · /, '').trim();
    const doc = String(t.doc_raw || '').trim();
    return [d || '—', doc && doc !== d ? doc : ''].filter(Boolean).join(' · ');
  }

  // ---- extrato do título (10/12/2026): valor, cada recebimento com o saldo que ficou, desconto e saldo final ----
  // o desconto abate fin_titulos.valor, então o valor original = valor + desconto
  const dataCurta = (iso) => { const [a, m, d] = String(iso || '').split('-'); return d && m ? `${d}/${m}/${a.slice(2)}` : '—'; };
  function extratoLinhas(t, limite) {
    const bx = Array.isArray(t.baixas) ? t.baixas : [];
    const des = Number(t.desconto) || 0;
    const original = r2((Number(t.valor) || 0) + des);
    let saldo = original;
    const itens = bx.map((b) => {
      saldo = r2(saldo - (Number(b.valor) || 0));
      const sub = `<small>saldo ${brl(Math.max(0, saldo))}</small>${b.por ? `<small>lançado por ${esc(b.por)}</small>` : ''}`;
      return `<div class="vfin-ex-l"><span class="d">${dataCurta(b.data)}</span><span class="o">${esc(b.meio || 'Sem forma')}${sub}</span><b class="g">− ${brl(b.valor)}</b></div>`;
    });
    if (des) {
      saldo = r2(saldo - des);
      itens.push(`<div class="vfin-ex-l des"><span class="d">—</span><span class="o">Desconto${t.desconto_motivo ? `<small>${esc(t.desconto_motivo)}</small>` : ''}<small>saldo ${brl(Math.max(0, saldo))}</small></span><b>− ${brl(des)}</b></div>`);
    }
    // com limite, mostra só os últimos e um botão pra ver o resto
    const escondidos = limite && itens.length > limite ? itens.length - limite : 0;
    const vis = escondidos ? itens.slice(-limite) : itens;
    const topo = `<div class="vfin-ex-l cab"><span class="d">${t.emi_iso ? dataCurta(t.emi_iso) : '—'}</span><span class="o">Valor do título</span><b>${brl(original)}</b></div>`;
    const mais = escondidos ? `<button class="vfin-ex-mais" onclick="uiV2Fin.rxExtratoTudo()">${ic('chevrons-up')}${escondidos === 1 ? 'Ver o recebimento anterior' : `Ver os ${escondidos} recebimentos anteriores`}</button>` : '';
    const vazio = itens.length ? '' : '<div class="vfin-ex-l vz">Nenhum recebimento ainda.</div>';
    const fim = `<div class="vfin-ex-l cab"><span class="d"></span><span class="o"><b>${t.st === 'pago' ? 'Quitado' : 'Saldo em aberto'}</b></span><b>${brl(Math.max(0, Number(t.saldo) || 0))}</b></div>`;
    return `<div class="vfin-ex">${topo}${mais}${vis.join('')}${vazio}${fim}</div>`;
  }
  const qtdRec = (t) => (Array.isArray(t.baixas) ? t.baixas.length : 0);
  // o que o botão Receber faz: título parcelado recebe a próxima parcela
  function acaoReceber(t) {
    const plano = t.st !== 'pago' ? planoDoTitulo(t.id, t.cli) : null;
    const prox = plano && plano.prox;
    return { prox, js: prox ? `uiV2Fin.parcReceber('${esc(prox.id)}')` : `finTitBaixar('${esc(t.id)}')` };
  }
  // janela só de leitura: o extrato inteiro + Receber (em aberto) ou Editar (quitado)
  function extratoTitulo(id) {
    const t = REC.rows.find((x) => x.id === id); if (!t) return;
    fecharMenu();
    const pago = Number(t.pago) || 0, aberto = Math.max(0, Number(t.saldo) || 0);
    const a = acaoReceber(t);
    const acts = t.st === 'pago'
      ? `<button class="v2-btn2" onclick="uiV2Fin.cardTitulo('${esc(t.id)}')">${ic('pencil')}Editar título</button>`
      : `<button class="v2-btnp vfin-receber" onclick="uiV2Fin.fecharDlg(); ${a.js}">${ic('check')}${a.prox ? `Receber a ${ordinal(a.prox.numero)} parcela` : `Receber ${brl(aberto)}`}</button>`;
    abrirDlg(`
      <header><div><small>Extrato</small><h3>${esc(t.cli)}</h3><span>${chipDe(t)}${esc(descricao(t))}</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      <div class="vfin-ex-nums"><div><span>Recebido</span><b class="g">${brl(pago)}</b></div><div><span>${t.st === 'pago' ? 'Situação' : 'Em aberto'}</span><b>${t.st === 'pago' ? 'Quitado' : brl(aberto)}</b></div></div>
      <div class="vfin-ex-rola">${extratoLinhas(t)}</div>
      <div class="vfin-dlg-acts">${acts}</div>`);
    const card = document.querySelector('#vfin-dlg .card'); if (card) card.classList.add('vfin-exw');
  }
  // linha da lista: abre o card do título (17/12/2026); Receber e Extrato seguem nos botões da linha
  function recLinha(id) {
    const t = REC.rows.find((x) => x.id === id); if (!t) return;
    cardTitulo(id);
  }

  async function renderReceber(container) {
    const st = recEstado();
    // chegou agora da aba Vendas: começa sem filtro/busca, senão o cliente pode sumir da lista
    if (state.finFoco && state.finFoco !== REC.focoVisto) { st.f = 'todos'; st.q = ''; }
    REC.focoVisto = state.finFoco;
    container.className = 'v2s';
    document.body.dataset.v2screen = 'fin-receber';
    setPageMeta('fin:recebiveis', 'A receber', REC.rows.length ? resumo(REC.rows) : 'Carregando…');
    container.innerHTML = `
      <div class="vfin-seg-box">${segReceber('titulos')}</div>
      ${faixaFoco()}
      <div class="v2-toolbar">
        <label class="v2-sbox">${ic('search')}<input id="vfin-rec-q" type="text" value="${esc(st.q)}" oninput="uiV2Fin.recSet('q', this.value)" placeholder="Buscar por cliente ou kit" autocomplete="off"></label>
        <span id="vfin-rec-origem"></span>
        <span id="vfin-rec-limpar"></span>
        <div class="v2-grow"></div>
        <button class="v2-btno" style="width:auto;height:44px" onclick="finLancamentoModal()">${ic('plus')}Lançar título</button>
      </div>
      <div class="vfin-rec-body">${REC.rows.length ? '' : '<div class="v2-card v2-empty">Carregando títulos…</div>'}</div>`;
    icons();
    if (REC.rows.length) pintarReceber();
    await recRecarregar();
  }
  function resumo(rows) {
    const ab = rows.filter((t) => t.st !== 'pago');
    return `${plural(ab.length, 'título em aberto', 'títulos em aberto')} · ${brl(ab.reduce((s, t) => s + (Number(t.saldo) || 0), 0))}`;
  }
  async function recRecarregar() {
    let rows = [];
    const [r] = await Promise.all([
      window.finRpc('list_fin_titulos', { p_filter: 'todos' }).catch(() => null),
      carregarParcelamentos(), carregarOmCustos(),
    ]);
    rows = r || REC.rows;
    REC.rows = rows;
    window.finUsarTitulos(rows); // as janelas de baixar/editar procuram o título nesta lista
    if (!recAberta()) return;
    setPageMeta('fin:recebiveis', 'A receber', resumo(rows));
    const sb = box().querySelector('.vfin-seg-box'); if (sb) sb.innerHTML = segReceber('titulos');
    pintarReceber();
  }
  function recAberta() {
    const b = box();
    return !!(b && b.querySelector('.vfin-rec-body') && state.environment === 'financeiro' && state.finActiveTab === 'recebiveis');
  }

  // vindo da aba Vendas (state.finFoco): só aquele cliente
  function faixaFoco() {
    const f = state.finFoco;
    if (!f || f.sub !== 'titulos') return '';
    return `<div class="v2-card vfin-foco">${ic('filter')}<span>Mostrando só <b>${esc(f.nome || 'o cliente')}</b>, vindo da aba Vendas</span>
      <div class="v2-grow"></div>
      <button class="v2-btn2" onclick="uiV2Fin.focoLimpar()">${ic('filter-x')}Ver todos</button>
      <button class="v2-btn2" onclick="finFocoVoltar()">${ic('arrow-left')}Voltar para Vendas</button></div>`;
  }
  function doFoco(rows) {
    const f = state.finFoco;
    if (!f || f.sub !== 'titulos') return rows;
    const nome = String(f.nome || '').trim().toLowerCase();
    return rows.filter((r) => (f.cliente_id && r.cliente_id ? r.cliente_id === f.cliente_id : String(r.cli || '').trim().toLowerCase() === nome));
  }

  function pintarReceber() {
    const b = box(); const body = b && b.querySelector('.vfin-rec-body'); if (!body) return;
    const st = recEstado();
    const q = String(st.q || '').trim().toLowerCase();
    const temOM = REC.rows.some(ehOM);
    const temCar = REC.rows.some(ehCar);
    if ((st.o === 'om' && !temOM) || (st.o === 'carregador' && !temCar) || (!temOM && !temCar)) st.o = 'tudo';
    const o = st.o || 'tudo';
    const orig = b.querySelector('#vfin-rec-origem');
    if (orig) {
      const bo = (val, lbl) => `<button class="${o === val ? 'on' : ''}" onclick="uiV2Fin.recSet('o','${val}')">${lbl}</button>`;
      orig.innerHTML = temOM || temCar ? `<div class="v2-seg flat vfin-origem" title="De onde vem o título">${bo('tudo', 'Tudo')}${bo('venda', 'Vendas')}${temOM ? bo('om', 'O&amp;M') : ''}${temCar ? bo('carregador', 'Carregador') : ''}</div>` : '';
    }
    const base = doFoco(REC.rows)
      .filter((t) => o === 'tudo' || (o === 'om' ? ehOM(t) : o === 'carregador' ? ehCar(t) : !ehOM(t) && !ehCar(t)))
      .filter((t) => !q || `${t.cli} ${t.desc_raw} ${t.doc_raw}`.toLowerCase().includes(q));
    const cnt = { todos: base.length };
    base.forEach((t) => { const g = grupo(t); cnt[g] = (cnt[g] || 0) + 1; });
    const lista = base.filter((t) => st.f === 'todos' || grupo(t) === st.f)
      .sort((a, b2) => (a.st === 'pago') - (b2.st === 'pago') || String(a.venc_iso || '9999').localeCompare(String(b2.venc_iso || '9999')));
    const lim = b.querySelector('#vfin-rec-limpar');
    if (lim) lim.innerHTML = q ? `<button class="v2-pill v2-fclear" onclick="uiV2Fin.recSet('q','')">${ic('filter-x')}Limpar · ${lista.length} de ${REC.rows.length}</button>` : '';
    const pill = (lbl, val) => `<button class="${st.f === val ? 'on' : ''}" onclick="uiV2Fin.recSet('f','${val}')">${lbl}<em>${cnt[val] || 0}</em></button>`;

    const linhas = lista.map((t) => {
      const g = grupo(t), s = SIT[g];
      const valor = Number(t.valor) || 0, pago = Number(t.pago) || 0;
      const pct = valor > 0 ? Math.min(100, Math.round((pago / valor) * 100)) : 0;
      const id = esc(t.id);
      // título parcelado: receber = receber a próxima parcela (a baixa no título sai junto)
      const plano = t.st !== 'pago' ? planoDoTitulo(t.id, t.cli) : null;
      const prox = plano && plano.prox;
      const receber = acaoReceber(t).js;
      const nRec = qtdRec(t) + (Number(t.desconto) ? 1 : 0);
      const btExt = `<button class="v2-btn2 vfin-mc-ext" onclick="event.stopPropagation(); uiV2Fin.extratoTitulo('${id}')">${ic('receipt')}Extrato${nRec ? `<em>${nRec}</em>` : ''}</button>`;
      // celular: cartão com o que já entrou, a situação e os botões embaixo (a coluna de ações some)
      const mAcoes = t.st === 'pago'
        ? `${btExt}<button class="v2-sq" title="Editar título" onclick="event.stopPropagation(); finTitEdit('${id}')">${ic('pencil')}</button><button class="v2-sq vfin-apagar" title="Apagar título (duplicado)" onclick="event.stopPropagation(); finTitExcluir('${id}')">${ic('trash-2')}</button>`
        : `<button class="v2-btnp vfin-receber vfin-mc-rec" onclick="event.stopPropagation(); ${receber}">${ic('check')}${prox ? `Receber ${ordinal(prox.numero)} parcela` : 'Receber'}</button>${btExt}<button class="v2-sq" title="Mais ações" onclick="event.stopPropagation(); uiV2Fin.menu(this, '${id}')">${ic('ellipsis')}</button>`;
      const mCard = `<div class="show-m vfin-mc">
          <div class="vfin-prog"><div class="t"><i style="width:${pct}%"></i></div></div>
          <div class="vfin-mc-rec-txt">${pago ? `<b>${brl(pago)}</b> de ${brl(valor)} recebido` : `Nada recebido de ${brl(valor)}`}</div>
          ${formasRec(t)}
          <div class="vfin-mc-st"><span class="v2-chip dot ${s[1]}">${g === 'vencido' ? `Vencido ${quandoTxt(t)}` : s[0]}</span><span class="v2-minfo" style="color:var(--v2-gray)">${ic('calendar')}${dataBR(t.venc_iso)}</span></div>
          <div class="vfin-mc-acts">${mAcoes}</div>
        </div>`;
      const acts = t.st === 'pago'
        ? `<button class="v2-sq" title="Editar título" onclick="event.stopPropagation(); finTitEdit('${id}')">${ic('pencil')}</button>
           <button class="v2-sq vfin-apagar" title="Apagar título (duplicado)" onclick="event.stopPropagation(); finTitExcluir('${id}')">${ic('trash-2')}</button>`
        : `<button class="v2-btnp vfin-receber" title="${prox ? `Receber a ${ordinal(prox.numero)} parcela` : 'Receber'}" onclick="event.stopPropagation(); ${receber}">${ic('check')}<span class="hide-m">Receber</span></button>
           <button class="v2-sq" title="Mais ações" onclick="event.stopPropagation(); uiV2Fin.menu(this, '${id}')">${ic('ellipsis')}</button>`;
      const parcChip = plano ? `<small class="vfin-parc-chip" title="Parcelado em ${plano.n}×">${ic('calendar-range')}Parcelado · ${plano.pagas} de ${plano.n} pagas${prox ? ` · próxima ${dataBR(prox.venc)}` : ''}</small>` : '';
      return `<tr onclick="uiV2Fin.recLinha('${id}')">
        <td><div class="v2-who">${avatar(t.cli)}<div style="min-width:0"><span class="v2-nmrow"><span class="v2-nm">${esc(t.cli)}</span><b class="v2-mval">${brl(t.st === 'pago' ? valor : t.saldo)}<small>${t.st === 'pago' ? 'recebido' : 'em aberto'}</small></b></span><small class="vfin-kit">${chipDe(t)}${esc(descricao(t))}${omLiqTxt(t)}</small>${parcChip}${mCard}</div></div></td>
        <td class="hide-m"><b class="vfin-d">${dataBR(t.venc_iso)}</b>${quando(t)}</td>
        <td class="hide-m" style="font-weight:800">${brl(valor)}</td>
        <td class="hide-m"><div class="vfin-prog"><div class="t"><i style="width:${pct}%"></i></div><small>${pago ? brl(pago) + ' recebido' : 'nada recebido'}</small>${formasRec(t)}</div></td>
        <td class="hide-m"><span class="v2-chip dot ${s[1]}">${s[0]}</span></td>
        <td><div class="v2-acts">${acts}</div></td></tr>`;
    }).join('');

    const vazio = REC.rows.length
      ? (o === 'om' && !q && st.f === 'todos' ? 'Nenhum serviço de O&M ainda.' : 'Nenhum título com esse filtro.')
      : 'Nenhum título ainda. Eles aparecem sozinhos quando uma venda é registrada.';
    body.innerHTML = `
      <div class="v2-pills">${pill('Todos', 'todos')}${pill('Vencidos', 'vencido')}${pill('Vencem esta semana', 'semana')}${pill('A vencer', 'avencer')}${pill('Recebidos', 'pago')}</div>
      ${lista.length ? `<div class="v2-card v2-lista" style="padding:14px 16px"><div class="v2-tscroll"><table class="v2-table vfin-rec-tab">
        <thead><tr><th>Cliente e kit</th><th class="hide-m">Vencimento</th><th class="hide-m">Valor</th><th class="hide-m">Recebido</th><th class="hide-m">Situação</th><th></th></tr></thead>
        <tbody>${linhas}</tbody></table></div></div>
        <div class="v2-fim"><div class="m"><span>${ic('circle-check')}Fim da lista · <b>${plural(lista.length, 'título', 'títulos')}</b> · ${brl(lista.reduce((s, t) => s + (t.st === 'pago' ? 0 : Number(t.saldo) || 0), 0))} em aberto</span></div></div>`
        : `<div class="v2-card v2-empty">${vazio}</div>`}`;
    icons();
  }

  // menu "⋯" da linha: mudar vencimento, editar, cancelar
  function fecharMenu() { const m = document.getElementById('vfin-menu'); if (m) m.remove(); }
  function menu(btn, id) {
    const aberto = document.getElementById('vfin-menu');
    if (aberto && aberto.dataset.id === id) { fecharMenu(); return; }
    fecharMenu();
    const r = btn.getBoundingClientRect();
    const m = document.createElement('div');
    m.id = 'vfin-menu'; m.dataset.id = id;
    const baixo = window.innerHeight - r.bottom > 260;
    m.style.top = (baixo ? r.bottom + 6 : r.top - 6 - 280) + 'px';
    m.style.left = Math.max(8, r.right - 220) + 'px';
    const op = (icone, txt, fn, cls = '') => `<button class="${cls}" onclick="uiV2Fin.fecharMenu(); ${fn}('${esc(id)}')">${ic(icone)}${txt}</button>`;
    const parcelado = !!planoDoTitulo(id);
    // parcelamento é amarrado à venda: título de O&M recebe direto (parcial/bipartido no Receber)
    const tt = REC.rows.find((t) => t.id === id), om = ehOM(tt) || ehCar(tt); // carregador: igual ao O&M, sem venda de kit por trás
    m.innerHTML = op('receipt', 'Ver extrato', 'uiV2Fin.extratoTitulo') + (parcelado ? op('calendar-range', 'Ver parcelas', 'uiV2Fin.parcVerDoTitulo') : om ? '' : op('calendar-range', 'Parcelar o saldo', 'uiV2Fin.parcNovoDoTitulo'))
      + op('calendar-clock', 'Mudar vencimento', 'finTitReneg') + op('pencil', 'Editar título', 'uiV2Fin.cardTitulo') + op('history', 'Histórico de alterações', 'uiV2Fin.tcHistorico') + op('x', 'Cancelar título', 'finTitCancelar', 'r') + op('trash-2', 'Apagar título', 'finTitExcluir', 'r');
    document.body.appendChild(m);
    icons();
  }
  // ==================== CARD DO TÍTULO (17/12/2026) ====================
  // Pedido do chefe: quase tudo editável, até recebimento e parcela já pagos, com uma
  // timeline do título mostrando cada alteração (de → para), quem fez e o motivo.
  // Abas: Dados · Recebimentos · Parcelas · Timeline. Com dinheiro já recebido, o
  // motivo é obrigatório. O histórico é gravado no banco por trigger (fin_titulo_historico),
  // então Receber, Mudar vencimento, parcela etc. também entram na timeline.
  const TC = { id: null, aba: 'dados', edit: null, hist: null, histErro: false, salvando: false };
  const MEIOS_TC = ['PIX', 'Transferência', 'Boleto', 'Cartão de crédito', 'Cartão de débito', 'Dinheiro', 'Financiamento', 'Cheque'];
  const tcTit = () => REC.rows.find((x) => x.id === TC.id) || null;
  // plano do título, inclusive o já quitado (planoDoTitulo só devolve o ativo)
  function tcPlano(t) {
    if (!t) return null;
    return PARC.rows.find((p) => p.fin_titulo_id === t.id) || planoDoTitulo(t.id, t.cli) || null;
  }
  // outros títulos do mesmo cliente (venda, O&M, carregador)
  function tcIrmaos(t) {
    return REC.rows.filter((x) => (t.cliente_id && x.cliente_id ? x.cliente_id === t.cliente_id : x.cli === t.cli));
  }
  const tcOrigem = (t) => (ehOM(t) ? 'O&M' : ehCar(t) ? 'Carregador' : 'Venda');
  const tcVal = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };

  function cardTitulo(id, aba) {
    const t = REC.rows.find((x) => x.id === id);
    if (!t) { if (window.finToast) finToast('Título não encontrado. Atualize a tela.', 'warn'); return; }
    fecharMenu();
    if (TC.id !== id) { TC.hist = null; TC.histErro = false; }
    TC.id = id; TC.aba = aba || 'dados'; TC.edit = null;
    pintarCard(true);
    tcCarregarHist();
  }
  async function tcCarregarHist() {
    const id = TC.id;
    try {
      const { data, error } = await supabaseClient.rpc('list_fin_titulo_historico', { p_id: id });
      if (error) throw error;
      if (TC.id !== id) return;
      TC.hist = data || []; TC.histErro = false;
    } catch (err) {
      console.warn('[fin] histórico do título', err);
      if (TC.id !== id) return;
      TC.hist = []; TC.histErro = true;
    }
    if (document.getElementById('vfin-dlg') && document.querySelector('#vfin-dlg .vfin-tc')) pintarCard(false);
  }

  function pintarCard(abrir) {
    const t = tcTit(); if (!t) { fecharDlg(); return; }
    const valor = Number(t.valor) || 0, pago = Number(t.pago) || 0, aberto = Math.max(0, Number(t.saldo) || 0);
    const g = grupo(t), s = SIT[g];
    const plano = tcPlano(t);
    const bx = Array.isArray(t.baixas) ? t.baixas : [];
    const irmaos = tcIrmaos(t);
    const tab = (id, lbl, icone, n) => `<button class="${TC.aba === id ? 'on' : ''}" onclick="uiV2Fin.tcAba('${id}')">${ic(icone)}${lbl}${n != null ? `<em>${n}</em>` : ''}</button>`;
    const troca = irmaos.length > 1 ? `<div class="vfin-tc-irm"><span>Títulos do cliente</span>${irmaos.map((x) => `<button class="${x.id === t.id ? 'on' : ''}" onclick="uiV2Fin.cardTitulo('${esc(x.id)}','${TC.aba}')">${esc(tcOrigem(x))} · ${brl(x.st === 'pago' ? x.valor : x.saldo)}${x.st === 'pago' ? ' <small>quitado</small>' : ''}</button>`).join('')}</div>` : '';
    let corpo = '';
    if (TC.aba === 'dados') corpo = tcDadosHtml(t, pago);
    else if (TC.aba === 'rec') corpo = tcRecHtml(t, bx, aberto);
    else if (TC.aba === 'parc') corpo = tcParcHtml(t, plano);
    else corpo = tcTimelineHtml();
    const html = `
      <header><div><small>Título · ${esc(tcOrigem(t))}${t.emi_iso ? ' de ' + dataBR(t.emi_iso) : ''}</small><h3>${esc(t.cli)}</h3><span>${chipDe(t)}${esc(descricao(t))}</span>
        <div class="vfin-tc-st"><span class="v2-chip dot ${s[1]}">${g === 'vencido' ? `Vencido ${quandoTxt(t)}` : s[0]}</span>${t.st !== 'pago' && t.venc_iso ? `<span class="vfin-tc-venc">${ic('calendar')}vence ${dataBR(t.venc_iso)}</span>` : ''}</div></div>
        <button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      ${troca}
      <div class="vfin-ex-nums vfin-tc-nums"><div><span>Valor do título</span><b>${brl(valor)}</b></div><div><span>Recebido</span><b class="g">${brl(pago)}</b></div><div><span>Em aberto</span><b>${brl(aberto)}</b></div></div>
      <div class="vfin-tc-tabs">${tab('dados', 'Dados', 'file-text', null)}${tab('rec', 'Recebimentos', 'receipt', bx.length || null)}${tab('parc', 'Parcelas', 'calendar-range', plano ? plano.n : null)}${tab('tl', 'Timeline', 'history', TC.hist ? TC.hist.length : null)}</div>
      <div class="vfin-tc-corpo">${corpo}</div>`;
    const card = document.querySelector('#vfin-dlg .card.vfin-tc');
    if (abrir || !card) {
      abrirDlg(html);
      const c = document.querySelector('#vfin-dlg .card'); if (c) c.classList.add('vfin-tc');
    } else {
      const rola = card.querySelector('.vfin-tc-corpo'); const y = rola ? rola.scrollTop : 0;
      card.innerHTML = html; icons();
      const r2b = card.querySelector('.vfin-tc-corpo'); if (r2b) r2b.scrollTop = y;
    }
    const f = document.querySelector('#vfin-dlg .vfin-tc-ed input, #vfin-dlg .vfin-tc-ed select'); if (f) f.focus();
  }
  const tcMotivo = (obrig, dica) => `<label class="vfin-campo vfin-tc-mot"><span>Motivo da alteração${obrig ? '' : ' <em>opcional</em>'}</span><input id="vfin-tc-mot" type="text" autocomplete="off" maxlength="300" placeholder="${esc(dica || 'Ex.: cliente pagou R$ 50,00 a mais no boleto')}"></label>`;
  const tcBotoes = (salvarJs, rotulo = 'Salvar', cls = 'v2-btnp') => `<div class="vfin-tc-btns"><button class="v2-btn2" onclick="uiV2Fin.tcCancelar()">Cancelar edição</button><button class="${cls}" id="vfin-tc-ok" onclick="${salvarJs}">${ic('check')}${rotulo}</button></div>`;

  // ---- aba Dados ----
  const TC_CAMPOS = [
    ['descricao', 'Descrição', (t) => t.desc_raw || '—'],
    ['documento', 'Documento', (t) => t.doc_raw || '—'],
    ['valor', 'Valor do título', (t) => brl(t.valor) + (Number(t.desconto) ? ` <small>(já com desconto de ${brl(t.desconto)})</small>` : '')],
    ['emissao', 'Emissão', (t) => (t.emi_iso ? dataBR(t.emi_iso) : '—')],
    ['vencimento', 'Vencimento', (t) => (t.venc_iso ? dataBR(t.venc_iso) : '—')],
  ];
  function tcDadosHtml(t, pago) {
    const e = TC.edit && TC.edit.t === 'd' ? TC.edit.k : null;
    const linhas = TC_CAMPOS.map(([k, lbl, ver]) => {
      if (k === e) {
        const v = k === 'descricao' ? t.desc_raw : k === 'documento' ? t.doc_raw : k === 'valor' ? fmt2(t.valor) : k === 'emissao' ? t.emi_iso : t.venc_iso;
        const tipo = k === 'emissao' || k === 'vencimento' ? 'date' : 'text';
        return `<div class="vfin-tc-ed"><label class="vfin-campo"><span>${lbl}</span><input id="vfin-tc-v" type="${tipo}" ${k === 'valor' ? 'inputmode="decimal"' : ''} value="${esc(v || '')}" autocomplete="off"></label>
          ${k === 'valor' && pago > 0 ? `<small class="vfin-dica">Já entrou ${brl(pago)}: o valor não pode ficar abaixo disso.</small>` : ''}
          ${pago > 0 ? tcMotivo(true) : ''}${tcBotoes(`uiV2Fin.tcSalvarDado('${k}')`)}</div>`;
      }
      return `<div class="vfin-tc-l"><span class="k">${lbl}</span><span class="v">${k === 'valor' ? ver(t) : esc(ver(t))}</span><button class="v2-sq" title="Editar ${lbl.toLowerCase()}" onclick="uiV2Fin.tcEditar({t:'d',k:'${k}'})">${ic('pencil')}</button></div>`;
    }).join('');
    const acoes = `<div class="vfin-tc-mais">
      ${t.st !== 'pago' ? `<button class="v2-btn2" onclick="uiV2Fin.fecharDlg(); finTitReneg('${esc(t.id)}')">${ic('calendar-clock')}Mudar vencimento</button>` : ''}
      <button class="v2-btn2 vfin-apagar" onclick="uiV2Fin.fecharDlg(); finTitCancelar('${esc(t.id)}')">${ic('x')}Cancelar título</button>
      <button class="v2-btn2 vfin-apagar" onclick="uiV2Fin.fecharDlg(); finTitExcluir('${esc(t.id)}')">${ic('trash-2')}Apagar título</button></div>`;
    return `<div class="vfin-tc-lista">${linhas}</div>${pago > 0 ? `<div class="vfin-nota">${ic('info')}Este título já tem dinheiro recebido: toda alteração pede o motivo e fica na Timeline.</div>` : ''}${acoes}`;
  }
  async function tcSalvarDado(k) {
    const t = tcTit(); if (!t) return;
    const pago = Number(t.pago) || 0;
    const campos = { descricao: t.desc_raw || '', documento: t.doc_raw || '', valor: Number(t.valor) || 0, emissao: t.emi_iso || null, vencimento: t.venc_iso || null };
    const v = tcVal('vfin-tc-v');
    if (k === 'valor') {
      const n = num2(v);
      if (!(n > 0)) { finToast('Informe um valor maior que zero', 'warn'); return; }
      if (n < pago - 0.009) { finToast(`O valor não pode ficar abaixo do já recebido (${brl(pago)})`, 'warn'); return; }
      campos.valor = r2(n);
    } else if (k === 'emissao' || k === 'vencimento') campos[k] = v || null;
    else campos[k] = v.trim();
    const mot = tcVal('vfin-tc-mot').trim();
    if (pago > 0 && !mot) { finToast('Diga o motivo da alteração', 'warn'); document.getElementById('vfin-tc-mot').focus(); return; }
    await tcGravar('editar_fin_titulo', { p_id: t.id, p_descricao: campos.descricao, p_documento: campos.documento, p_valor: campos.valor,
      p_emissao: campos.emissao, p_vencimento: campos.vencimento, p_motivo: mot || null }, 'Título atualizado');
  }

  // ---- aba Recebimentos ----
  function tcRecHtml(t, bx, aberto) {
    const e = TC.edit;
    const des = Number(t.desconto) || 0;
    const linhas = bx.map((b) => {
      const bid = esc(b.id || '');
      if (e && (e.t === 'r' || e.t === 'rx') && e.id === b.id) {
        if (e.t === 'rx') return `<div class="vfin-tc-ed apagar"><b>Apagar o recebimento de ${brl(b.valor)} (${esc(b.meio || 'Sem forma')} · ${dataBR(b.data)})?</b>
          <small class="vfin-dica">O valor volta para o saldo em aberto.${/^Parcela \d+\//.test(b.meio || '') ? ' A parcela que ele pagou volta a ficar em aberto.' : ''}</small>
          ${tcMotivo(true, 'Ex.: lançado em duplicidade')}${tcBotoes(`uiV2Fin.tcApagarRec('${bid}')`, 'Apagar recebimento', 'v2-btnp vfin-tc-perigo')}</div>`;
        const meios = MEIOS_TC.includes(b.meio) || !b.meio ? MEIOS_TC : [b.meio, ...MEIOS_TC];
        return `<div class="vfin-tc-ed"><div class="vfin-tc-g3">
            <label class="vfin-campo"><span>Data</span><input id="vfin-tc-rd" type="date" value="${esc(b.data || '')}" max="${hojeIso()}"></label>
            <label class="vfin-campo"><span>Forma</span><select id="vfin-tc-rm">${meios.map((m) => `<option ${m === b.meio ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
            <label class="vfin-campo"><span>Valor</span><input id="vfin-tc-rv" type="text" inputmode="decimal" value="${esc(fmt2(b.valor))}" autocomplete="off"></label></div>
          ${/^Parcela \d+\//.test(b.meio || '') ? `<small class="vfin-dica">Recebimento de parcela: a parcela acompanha o valor e a data.</small>` : ''}
          ${tcMotivo(true)}${tcBotoes(`uiV2Fin.tcSalvarRec('${bid}')`)}</div>`;
      }
      return `<div class="vfin-tc-l rec"><span class="k">${b.data ? dataCurta(b.data) : '—'}</span><span class="v">${esc(b.meio || 'Sem forma')}${b.por ? `<small>lançado por ${esc(b.por)}</small>` : ''}</span><b class="g">${brl(b.valor)}</b>
        ${b.id ? `<button class="v2-sq" title="Editar recebimento" onclick="uiV2Fin.tcEditar({t:'r',id:'${bid}'})">${ic('pencil')}</button><button class="v2-sq vfin-apagar" title="Apagar recebimento" onclick="uiV2Fin.tcEditar({t:'rx',id:'${bid}'})">${ic('trash-2')}</button>` : ''}</div>`;
    }).join('');
    const desc = des ? `<div class="vfin-tc-l rec"><span class="k">—</span><span class="v">Desconto${t.desconto_motivo ? `<small>${esc(t.desconto_motivo)}</small>` : ''}</span><b class="o">− ${brl(des)}</b></div>` : '';
    const a = acaoReceber(t);
    const receber = aberto > 0 ? `<button class="v2-btnp vfin-receber" onclick="uiV2Fin.fecharDlg(); ${a.js}">${ic('plus')}${a.prox ? `Receber a ${ordinal(a.prox.numero)} parcela` : 'Lançar recebimento'}</button>` : '';
    return `<div class="vfin-tc-lista">${linhas || '<div class="vfin-tc-vz">Nenhum recebimento ainda.</div>'}${desc}</div>${receber ? `<div class="vfin-tc-mais">${receber}</div>` : ''}`;
  }
  async function tcSalvarRec(id) {
    const data = tcVal('vfin-tc-rd'), meio = tcVal('vfin-tc-rm'), valor = num2(tcVal('vfin-tc-rv'));
    const mot = tcVal('vfin-tc-mot').trim();
    if (!data) { finToast('Informe a data do recebimento', 'warn'); return; }
    if (data > hojeIso()) { finToast('A data do recebimento não pode ser no futuro', 'warn'); return; }
    if (!(valor > 0)) { finToast('Informe um valor maior que zero', 'warn'); return; }
    if (!mot) { finToast('Diga o motivo da alteração', 'warn'); document.getElementById('vfin-tc-mot').focus(); return; }
    await tcGravar('editar_fin_baixa', { p_id: id, p_valor: r2(valor), p_data: data, p_meio: meio, p_motivo: mot }, 'Recebimento atualizado');
  }
  async function tcApagarRec(id) {
    const mot = tcVal('vfin-tc-mot').trim();
    if (!mot) { finToast('Diga o motivo', 'warn'); document.getElementById('vfin-tc-mot').focus(); return; }
    await tcGravar('excluir_fin_baixa', { p_id: id, p_motivo: mot }, 'Recebimento apagado');
  }

  // ---- aba Parcelas ----
  function tcParcHtml(t, plano) {
    if (!plano) {
      const om = ehOM(t) || ehCar(t);
      return `<div class="vfin-tc-vz">Este título não está parcelado.</div>${t.st !== 'pago' && !om ? `<div class="vfin-tc-mais"><button class="v2-btn2" onclick="uiV2Fin.fecharDlg(); uiV2Fin.parcNovoDoTitulo('${esc(t.id)}')">${ic('calendar-range')}Parcelar o saldo</button></div>` : ''}`;
    }
    const e = TC.edit && TC.edit.t === 'p' ? TC.edit.id : null;
    const linhas = plano.parcelas.map((x) => {
      const xid = esc(x.id);
      if (x.id === e) {
        return `<div class="vfin-tc-ed"><b>${ordinal(x.numero)} parcela</b><div class="vfin-tc-g3">
            <label class="vfin-campo"><span>Vencimento</span><input id="vfin-tc-pv" type="date" value="${esc(x.venc || '')}"></label>
            <label class="vfin-campo"><span>Valor</span><input id="vfin-tc-pval" type="text" inputmode="decimal" value="${esc(fmt2(x.valor))}" autocomplete="off"></label>
            <label class="vfin-campo"><span>Situação</span><select id="vfin-tc-ps" onchange="document.getElementById('vfin-tc-pe-box').hidden = this.value !== 'paga'"><option value="aberta" ${!x.paga ? 'selected' : ''}>Em aberto</option><option value="paga" ${x.paga ? 'selected' : ''}>Paga</option></select></label></div>
          <label class="vfin-campo" id="vfin-tc-pe-box" ${x.paga ? '' : 'hidden'}><span>Paga em</span><input id="vfin-tc-pe" type="date" value="${esc(x.pago_em || hojeIso())}" max="${hojeIso()}"></label>
          <small class="vfin-dica">${x.paga ? 'Já paga: o recebimento dela acompanha o valor e a data. Voltar para "Em aberto" tira o recebimento.' : 'Marcar como paga lança o recebimento no título.'}</small>
          ${tcMotivo(x.paga)}${tcBotoes(`uiV2Fin.tcSalvarParc('${xid}')`)}</div>`;
      }
      const atras = !x.paga && x.venc && diasAte(x.venc) < 0;
      const sit = x.paga ? `<span class="v2-chip t-green">Paga${x.pago_em ? ' ' + dataCurta(x.pago_em) : ''}</span>` : atras ? '<span class="v2-chip t-red">Atrasada</span>' : '<span class="v2-chip">Em aberto</span>';
      return `<div class="vfin-tc-l parc"><span class="k"><b>${ordinal(x.numero)}</b></span><span class="v">${x.venc ? dataBR(x.venc) : '—'}<small>${brl(x.valor)}</small></span>${sit}<button class="v2-sq" title="Editar parcela" onclick="uiV2Fin.tcEditar({t:'p',id:'${xid}'})">${ic('pencil')}</button></div>`;
    }).join('');
    return `<div class="vfin-tc-sub">${plano.n}× · ${plano.pagas} de ${plano.n} pagas · dá para editar até as já pagas</div><div class="vfin-tc-lista">${linhas}</div>`;
  }
  async function tcSalvarParc(id) {
    let x = null; for (const p of PARC.rows) { x = p.parcelas.find((y) => y.id === id); if (x) break; }
    if (!x) return;
    const venc = tcVal('vfin-tc-pv'), valor = num2(tcVal('vfin-tc-pval')), paga = tcVal('vfin-tc-ps') === 'paga', pe = tcVal('vfin-tc-pe');
    const mot = tcVal('vfin-tc-mot').trim();
    if (!venc) { finToast('Informe o vencimento', 'warn'); return; }
    if (!(valor > 0)) { finToast('Informe um valor maior que zero', 'warn'); return; }
    if (paga && (!pe || pe > hojeIso())) { finToast(pe ? 'A data do pagamento não pode ser no futuro' : 'Informe quando foi paga', 'warn'); return; }
    if (x.paga && !mot) { finToast('Diga o motivo da alteração', 'warn'); document.getElementById('vfin-tc-mot').focus(); return; }
    await tcGravar('editar_fin_parcela', { p_id: id, p_valor: r2(valor), p_vencimento: venc, p_paga: paga, p_pago_em: paga ? pe : null, p_motivo: mot || null }, 'Parcela atualizada');
  }

  // ---- aba Timeline ----
  function tcTimelineHtml() {
    if (!TC.hist) return '<div class="vfin-tc-vz">Carregando o histórico…</div>';
    if (TC.histErro) return '<div class="vfin-tc-vz">Não deu para carregar o histórico agora.</div>';
    if (!TC.hist.length) return '<div class="vfin-tc-vz">Nenhuma alteração registrada ainda.</div>';
    const quando = (s) => { const [d, h] = String(s || '').split('T'); return d ? `${dataBR(d)}${h ? ' às ' + h : ''}` : ''; };
    return `<div class="vfin-tc-tl">${TC.hist.map((h) => {
      const mud = (Array.isArray(h.mudancas) ? h.mudancas : []).map((m) => `<div class="m"><span>${esc(m.c)}:</span> ${m.de != null && m.de !== '' ? `<s>${esc(m.de)}</s> → ` : ''}${m.para != null && m.para !== '' ? `<b>${esc(m.para)}</b>` : '<i>apagado</i>'}</div>`).join('');
      return `<div class="i"><div class="q"><b>${esc(h.por || 'Sistema')}</b> · ${quando(h.quando)}</div><div class="a">${esc(h.acao)}</div>${mud}${h.motivo ? `<div class="mot">Motivo: ${esc(h.motivo)}</div>` : ''}</div>`;
    }).join('')}</div>`;
  }

  // grava, atualiza a lista e o card (sem fechar)
  async function tcGravar(rpc, args, msg) {
    if (TC.salvando) return;
    TC.salvando = true;
    const btn = document.getElementById('vfin-tc-ok'); if (btn) btn.disabled = true;
    try { await window.finRpc(rpc, args); } catch (_) { TC.salvando = false; if (btn) btn.disabled = false; return; }
    TC.salvando = false;
    TC.edit = null;
    finToast(msg, 'ok');
    await tcRecarregarDados();
    pintarCard(false);
    tcCarregarHist();
  }
  async function tcRecarregarDados() {
    if (recAberta()) { await recRecarregar(); return; }
    const [r] = await Promise.all([window.finRpc('list_fin_titulos', { p_filter: 'todos' }).catch(() => null), carregarParcelamentos().catch(() => null)]);
    if (r) { REC.rows = r; window.finUsarTitulos(r); }
    if (naTela('recebiveis', '.vfin-parc-body')) pintarParcelamentos();
    else atualizarTelaAberta();
  }

  document.addEventListener('click', (e) => { if (!e.target.closest('#vfin-menu')) fecharMenu(); });
  window.addEventListener('scroll', fecharMenu, true);
  window.addEventListener('resize', fecharMenu);

  // ==================== PARCELAMENTOS (sub-aba de A receber) ====================
  // Um plano parcela o saldo do título da venda. Receber uma parcela dá baixa no
  // título (pagar_fin_parcela) e o vencimento do título acompanha a próxima parcela.
  const PARC = { rows: [], ok: false };
  const parcEstado = () => (state.finParcV2 = state.finParcV2 || { f: 'todos', q: '', aberto: null });
  const ordinal = (n) => `${n}ª`;

  function prepPlano(p) {
    const parcelas = (p.parcelas || []).map((x) => ({ ...x, valor: Number(x.valor) || 0, paga: x.status === 'paga' }))
      .sort((a, b) => a.numero - b.numero);
    const abertas = parcelas.filter((x) => !x.paga);
    const prox = abertas[0] || null;
    const atrasadas = abertas.filter((x) => x.venc && diasAte(x.venc) < 0);
    const dProx = prox ? diasAte(prox.venc) : null;
    const situ = !abertas.length ? 'quitado' : atrasadas.length ? 'atrasado' : dProx != null && dProx <= 7 ? 'semana' : 'em_dia';
    return { ...p, total: Number(p.total) || 0, n: Number(p.n) || parcelas.length, parcelas, abertas, prox, atrasadas,
      pagas: parcelas.length - abertas.length, falta: abertas.reduce((s, x) => s + x.valor, 0), situ, dProx };
  }
  const PARC_SIT = { atrasado: ['Atrasado', 't-red'], semana: ['Vence esta semana', 't-orange'], em_dia: ['Em dia', 't-blue'], quitado: ['Quitado', 't-green'] };

  // Lê os planos com as parcelas. Sem a RPC nova (migration 20261105160000 ainda não
  // rodada), monta o mesmo formato com as duas RPCs antigas.
  async function carregarParcelamentos() {
    let rows = null;
    try {
      const { data, error } = await supabaseClient.rpc('list_fin_parcelamentos_det', window.finArgsEscopo ? window.finArgsEscopo('list_fin_parcelamentos_det') : {});
      if (!error) rows = data || [];
    } catch (_) { /* cai no caminho antigo */ }
    if (!rows) {
      const lista = (await window.finRpc('list_fin_parcelamentos').catch(() => null)) || [];
      const iso = (s) => { const m = String(s || '').match(/^(\d{2})\/(\d{2})\/(\d{2})$/); return m ? `20${m[3]}-${m[2]}-${m[1]}` : null; };
      rows = await Promise.all(lista.map(async (p) => {
        const d = await window.finRpc('get_fin_parcelamento', { p_id: p.id }).catch(() => null);
        return { id: p.id, cli: p.cli, total: p.total, n: p.n, status: p.status,
          parcelas: ((d && d.parcelas) || []).map((x) => ({ id: x.id, numero: x.numero, valor: x.valor, venc: iso(x.venc), status: x.status })) };
      }));
    }
    PARC.rows = rows.map(prepPlano);
    PARC.ok = true;
    return PARC.rows;
  }
  // plano ativo do título (só com a RPC nova, que traz fin_titulo_id)
  // com a RPC nova casa pelo id do título; no caminho antigo, pelo nome do cliente
  function planoDoTitulo(tituloId, cli) {
    if (cli == null) { const t = REC.rows.find((x) => x.id === tituloId); cli = t ? t.cli : null; }
    return PARC.rows.find((p) => p.situ !== 'quitado' && (p.fin_titulo_id ? p.fin_titulo_id === tituloId : !!cli && p.cli === cli)) || null;
  }
  function quandoParcela(x) {
    if (!x || x.paga || !x.venc) return '';
    const d = diasAte(x.venc);
    if (d < 0) return `<small class="vfin-q r">atrasada há ${plural(-d, 'dia', 'dias')}</small>`;
    if (d === 0) return '<small class="vfin-q o">vence hoje</small>';
    if (d <= 7) return `<small class="vfin-q o">em ${plural(d, 'dia', 'dias')}</small>`;
    return `<small class="vfin-q">em ${d} dias</small>`;
  }

  // Títulos | Parcelamentos no topo de A receber
  function segReceber(ativo) {
    const nParc = PARC.rows.filter((p) => p.situ !== 'quitado').length;
    const b = (id, lbl, icone, n) => `<button class="${ativo === id ? 'on' : ''}" onclick="uiV2Fin.recAba('${id}')">${ic(icone)}${lbl}${n != null ? `<em>${n}</em>` : ''}</button>`;
    return `<div class="v2-seg vfin-seg">${b('titulos', 'Títulos', 'receipt', null)}${b('parcelamentos', 'Parcelamentos', 'calendar-range', PARC.ok ? nParc : null)}</div>`;
  }

  async function renderParcelamentos(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'fin-parcelamentos';
    setPageMeta('fin:recebiveis', 'A receber', PARC.ok ? resumoParc() : 'Carregando…');
    const st = parcEstado();
    container.innerHTML = `
      <div class="vfin-seg-box">${segReceber('parcelamentos')}</div>
      <div class="v2-toolbar">
        <label class="v2-sbox">${ic('search')}<input id="vfin-parc-q" type="text" value="${esc(st.q)}" oninput="uiV2Fin.parcSet('q', this.value)" placeholder="Buscar por cliente" autocomplete="off"></label>
        <div class="v2-grow"></div>
        <button class="v2-btno" style="width:auto;height:44px" onclick="uiV2Fin.parcNovo()">${ic('plus')}Novo parcelamento</button>
      </div>
      <div class="vfin-parc-body">${PARC.ok ? '' : '<div class="v2-card v2-empty">Carregando parcelamentos…</div>'}</div>`;
    icons();
    if (PARC.ok) pintarParcelamentos();
    await carregarParcelamentos();
    if (!naTela('recebiveis', '.vfin-parc-body')) return;
    setPageMeta('fin:recebiveis', 'A receber', resumoParc());
    const sb = box().querySelector('.vfin-seg-box'); if (sb) sb.innerHTML = segReceber('parcelamentos');
    pintarParcelamentos();
  }
  function resumoParc() {
    const ativos = PARC.rows.filter((p) => p.situ !== 'quitado');
    return `${plural(ativos.length, 'parcelamento ativo', 'parcelamentos ativos')} · ${brl(ativos.reduce((s, p) => s + p.falta, 0))} a receber em parcelas`;
  }
  function pintarParcelamentos() {
    const b = box(); const host = b && b.querySelector('.vfin-parc-body'); if (!host) return;
    const st = parcEstado(), q = String(st.q || '').trim().toLowerCase();
    const base = PARC.rows.filter((p) => !q || `${p.cli} ${p.kit || ''}`.toLowerCase().includes(q));
    const cnt = { todos: base.length }; base.forEach((p) => { cnt[p.situ] = (cnt[p.situ] || 0) + 1; });
    const ordem = { atrasado: 0, semana: 1, em_dia: 2, quitado: 3 };
    const lista = base.filter((p) => st.f === 'todos' || p.situ === st.f)
      .sort((x, y) => ordem[x.situ] - ordem[y.situ] || String((x.prox || {}).venc || '9').localeCompare(String((y.prox || {}).venc || '9')));
    const pill = (lbl, val) => `<button class="${st.f === val ? 'on' : ''}" onclick="uiV2Fin.parcSet('f','${val}')">${lbl}<em>${cnt[val] || 0}</em></button>`;
    const linhas = lista.map((p) => {
      const s = PARC_SIT[p.situ], aberto = st.aberto === p.id, id = esc(p.id);
      const pctPago = p.n ? Math.round((p.pagas / p.n) * 100) : 0;
      const vp = p.parcelas.length ? p.parcelas[0].valor : p.total / (p.n || 1);
      const acao = p.prox ? `<button class="v2-btnp vfin-receber" onclick="event.stopPropagation(); uiV2Fin.parcReceber('${esc(p.prox.id)}')">${ic('check')}<span class="hide-m">Receber ${ordinal(p.prox.numero)}</span></button>` : '';
      const det = aberto ? `<tr class="vfin-parc-det"><td colspan="6"><div class="vfin-parcs">${p.parcelas.map((x) => {
        const atras = !x.paga && x.venc && diasAte(x.venc) < 0, ehProx = p.prox && p.prox.id === x.id;
        return `<div class="vfin-pc ${x.paga ? 'ok' : atras ? 'late' : ehProx ? 'prox' : ''}">
          <b>${ordinal(x.numero)} parcela</b><span>${x.venc ? dataBR(x.venc) : '—'} · ${brl(x.valor)}</span>
          <small>${x.paga ? `Paga${x.pago_em ? ' em ' + dataBR(x.pago_em) : ''}` : atras ? `Atrasada há ${plural(-diasAte(x.venc), 'dia', 'dias')}` : ehProx ? 'Próxima' : 'Em aberto'}</small>
          ${ehProx ? `<button class="v2-btn2" onclick="uiV2Fin.parcReceber('${esc(x.id)}')">${ic('check')}Receber</button>` : ''}
        </div>`;
      }).join('')}</div></td></tr>` : '';
      return `<tr class="${aberto ? 'vfin-aberto' : ''}" onclick="uiV2Fin.parcAbrir('${id}')">
        <td><div class="v2-who">${avatar(p.cli)}<div style="min-width:0"><span class="v2-nmrow"><span class="v2-nm">${esc(p.cli)}</span><b class="v2-mval">${curto(p.falta)}</b></span><small class="vfin-kit vfin-kit-curto">${p.n}× de ${brl(vp)}${p.kit ? ' · ' + esc(p.kit) : ''}</small>${p.atrasadas.length ? `<small class="vfin-aviso r">${ic('triangle-alert')}${plural(p.atrasadas.length, 'parcela atrasada', 'parcelas atrasadas')}</small>` : ''}<span class="show-m v2-mline"><span class="v2-chip dot ${s[1]}">${s[0]}</span><span class="v2-minfo" style="color:var(--v2-gray)">${p.pagas}/${p.n} pagas</span></span></div></div></td>
        <td class="hide-m"><div class="vfin-prog"><div class="t"><i style="width:${pctPago}%"></i></div><small>${p.pagas} de ${p.n} pagas</small></div></td>
        <td class="hide-m">${p.prox ? `<b class="vfin-d">${dataBR(p.prox.venc)}</b>${quandoParcela(p.prox)}` : '<span class="muted">—</span>'}</td>
        <td class="hide-m" style="font-weight:800">${brl(p.falta)}<small class="vfin-s">de ${brl(p.total)}</small></td>
        <td class="hide-m"><span class="v2-chip dot ${s[1]}">${s[0]}</span></td>
        <td><div class="v2-acts">${acao}<button class="v2-sq" title="${aberto ? 'Esconder' : 'Ver'} as parcelas" onclick="event.stopPropagation(); uiV2Fin.parcAbrir('${id}')">${ic(aberto ? 'chevron-up' : 'chevron-down')}</button></div></td></tr>${det}`;
    }).join('');
    host.innerHTML = `
      <div class="v2-pills">${pill('Todos', 'todos')}${pill('Atrasados', 'atrasado')}${pill('Vencem esta semana', 'semana')}${pill('Em dia', 'em_dia')}${pill('Quitados', 'quitado')}</div>
      ${lista.length ? `<div class="v2-card v2-lista" style="padding:14px 16px"><div class="v2-tscroll"><table class="v2-table">
        <thead><tr><th>Cliente e plano</th><th class="hide-m">Pagas</th><th class="hide-m">Próxima parcela</th><th class="hide-m">Falta receber</th><th class="hide-m">Situação</th><th></th></tr></thead>
        <tbody>${linhas}</tbody></table></div></div>`
        : `<div class="v2-card v2-empty">${PARC.rows.length ? 'Nenhum parcelamento com esse filtro.' : 'Nenhum parcelamento ainda. Use "Novo parcelamento" ou "Parcelar o saldo" no menu de um título.'}</div>`}`;
    icons();
  }

  // receber uma parcela (confirma antes)
  // hoje no fuso local (toISOString usaria UTC e viraria o dia à noite)
  function hojeIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function acharParcela(parcelaId) {
    for (const p of PARC.rows) { const x = p.parcelas.find((y) => y.id === parcelaId); if (x) return { p, x }; }
    return null;
  }
  function parcReceber(parcelaId) {
    const r = acharParcela(parcelaId); if (!r) return;
    const { p, x } = r;
    abrirDlg(`
      <header><div><small>Receber parcela</small><h3>${esc(p.cli)}</h3><span>${ordinal(x.numero)} de ${p.n} parcelas</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      <div class="vfin-res"><div><span>Valor da parcela</span><b>${brl(x.valor)}</b></div><div><span>Vencimento</span><b>${x.venc ? dataBR(x.venc) : '—'}</b></div><div><span>Depois desta, faltam</span><b>${plural(p.abertas.length - 1, 'parcela', 'parcelas')} · ${brl(p.falta - x.valor)}</b></div></div>
      <label class="vfin-campo"><span>Data do recebimento</span><input id="vfin-p-data" type="date" value="${hojeIso()}" max="${hojeIso()}"></label>
      <div class="vfin-nota" style="margin:0">${ic('info')}A baixa entra também no título da venda, e o vencimento dele passa para a próxima parcela.</div>
      <div class="vfin-dlg-acts"><button class="v2-btn2" onclick="uiV2Fin.fecharDlg()">Cancelar</button><button class="v2-btnp vfin-receber" id="vfin-p-ok" onclick="uiV2Fin.parcReceberOk('${esc(x.id)}')">${ic('check')}Confirmar recebimento</button></div>`);
  }
  async function parcReceberOk(parcelaId) {
    const data = (document.getElementById('vfin-p-data') || {}).value || '';
    if (!data) { if (window.finToast) finToast('Informe a data do recebimento', 'warn'); return; }
    if (data > hojeIso()) { if (window.finToast) finToast('A data do recebimento não pode ser no futuro', 'warn'); return; }
    const btn = document.getElementById('vfin-p-ok'); if (btn) btn.disabled = true;
    try { await window.finRpc('pagar_fin_parcela', { p_parcela_id: parcelaId, p_data: data }); } catch (_) { if (btn) btn.disabled = false; return; }
    fecharDlg();
    if (window.finToast) finToast('Parcela recebida', 'ok');
    await atualizarTelaAberta();
  }
  // ---- receber título: integral, bipartido, parcial ou com desconto (13/11/2026) ----
  // Tudo vai numa chamada só (receber_fin_titulo): várias baixas, desconto e novo
  // vencimento entram juntos ou nada entra.
  const MEIOS_REC = ['PIX', 'Transferência', 'Boleto', 'Cartão de crédito', 'Cartão de débito', 'Dinheiro', 'Financiamento', 'Cheque'];
  const MODOS_REC = {
    integral: ['circle-check', 'Integral', 'O cliente pagou o saldo todo de uma vez, numa forma só.'],
    bipartido: ['split', 'Bipartido', 'Pagou em mais de uma forma (ex.: parte PIX, parte cartão). A soma fecha o saldo.'],
    parcial: ['circle-dashed', 'Parcial', 'Entrou só uma parte. O resto continua em aberto, com o vencimento que você escolher.'],
    desconto: ['badge-percent', 'Com desconto', 'O cliente pagou menos e o título fecha mesmo assim. O desconto fica registrado e não conta como recebido.'],
  };
  const brl2 = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const fmt2 = (v) => r2(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // aceita "1.234,56", "1234,56" e "1234.56"
  const num2 = (s) => { s = String(s || '').replace(/[^\d,.-]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); return r2(parseFloat(s) || 0); };
  let RX = null;
  const parteNova = (meio, valor) => ({ meio, valor: fmt2(valor), data: hojeIso(), x: '1' });

  function receberTitulo(t) {
    if (!t) return;
    const s = r2(t.saldo);
    RX = { t, s, modo: 'integral', partes: [parteNova('PIX', s)],
      parc: { meio: 'PIX', valor: '', data: hojeIso(), venc: '' },
      desc: { meio: 'PIX', valor: fmt2(s), data: hojeIso(), motivo: '' } };
    abrirDlg('');
    const card = document.querySelector('#vfin-dlg .card'); if (card) card.classList.add('vfin-rx');
    pintarRx();
  }
  function rxModo(m) {
    if (!RX || !MODOS_REC[m]) return;
    RX.modo = m;
    if (m === 'bipartido' && RX.partes.length < 2) {
      const metade = r2(RX.s / 2);
      RX.partes = [parteNova(RX.partes[0].meio, metade), parteNova(RX.partes[0].meio === 'PIX' ? 'Cartão de crédito' : 'PIX', RX.s - metade)];
    }
    if (m === 'integral') RX.partes = [{ ...RX.partes[0], valor: fmt2(RX.s) }];
    pintarRx();
  }
  const rxSel = (v, on) => `<select onchange="${on}">${MEIOS_REC.map((m) => `<option ${m === v ? 'selected' : ''}>${m}</option>`).join('')}</select>`;
  const rxX = (p, i) => (p.meio === 'Cartão de crédito'
    ? `<div class="vfin-rx-x">${ic('credit-card')}em <select onchange="uiV2Fin.rxParte(${i},'x',this.value)">${Array.from({ length: 18 }, (_, k) => k + 1).map((n) => `<option value="${n}" ${String(n) === p.x ? 'selected' : ''}>${n === 1 ? 'à vista' : n + '×'}</option>`).join('')}</select><span>só pra registro</span></div>`
    : '');
  const rxData = (v, on) => `<input type="date" value="${esc(v)}" max="${hojeIso()}" onchange="${on}">`;

  function pintarRx() {
    const card = document.querySelector('#vfin-dlg .card'); if (!card || !RX) return;
    const { t, s } = RX, m = RX.modo;
    let corpo = '';
    if (m === 'integral') {
      const p = RX.partes[0];
      corpo = `<div class="vfin-grid2">
          <label class="vfin-campo"><span>Forma</span>${rxSel(p.meio, "uiV2Fin.rxParte(0,'meio',this.value,1)")}</label>
          <label class="vfin-campo"><span>Data do recebimento</span>${rxData(p.data, "uiV2Fin.rxParte(0,'data',this.value)")}</label>
        </div>${rxX(p, 0)}`;
    } else if (m === 'bipartido') {
      corpo = `<div class="vfin-rx-partes"><div class="vfin-rx-cab"><span>Forma</span><span>Valor</span><span>Data</span><span></span></div>${RX.partes.map((p, i) => `
        <div class="vfin-rx-pt"><div class="vfin-rx-lin">
          ${rxSel(p.meio, `uiV2Fin.rxParte(${i},'meio',this.value,1)`)}
          <input type="text" inputmode="decimal" class="vfin-rx-rs" value="${esc(p.valor)}" oninput="uiV2Fin.rxParte(${i},'valor',this.value)" onblur="this.value=uiV2Fin.rxFmt(this.value)">
          ${rxData(p.data, `uiV2Fin.rxParte(${i},'data',this.value)`)}
          ${RX.partes.length > 2 ? `<button class="vfin-rx-rm" title="Tirar esta forma" onclick="uiV2Fin.rxTirar(${i})">${ic('x')}</button>` : '<span></span>'}
        </div>${rxX(p, i)}</div>`).join('')}
        <button class="vfin-rx-add" onclick="uiV2Fin.rxAdd()">${ic('plus')}Mais uma forma</button></div>`;
    } else if (m === 'parcial') {
      const p = RX.parc;
      corpo = `<div class="vfin-grid2">
          <label class="vfin-campo"><span>Quanto entrou</span><input type="text" inputmode="decimal" class="vfin-rx-rs" placeholder="0,00" value="${esc(p.valor)}" oninput="uiV2Fin.rxCampo('parc','valor',this.value)" onblur="this.value=this.value?uiV2Fin.rxFmt(this.value):''"></label>
          <label class="vfin-campo"><span>Forma</span>${rxSel(p.meio, "uiV2Fin.rxCampo('parc','meio',this.value)")}</label>
          <label class="vfin-campo"><span>Data do recebimento</span>${rxData(p.data, "uiV2Fin.rxCampo('parc','data',this.value)")}</label>
          <label class="vfin-campo"><span>Vencimento do restante <em>opcional</em></span><input type="date" value="${esc(p.venc)}" min="${hojeIso()}" onchange="uiV2Fin.rxCampo('parc','venc',this.value)"></label>
        </div>`;
    } else {
      const p = RX.desc;
      corpo = `<div class="vfin-grid2">
          <label class="vfin-campo"><span>Quanto o cliente pagou</span><input type="text" inputmode="decimal" class="vfin-rx-rs" value="${esc(p.valor)}" oninput="uiV2Fin.rxCampo('desc','valor',this.value)" onblur="this.value=uiV2Fin.rxFmt(this.value)"></label>
          <label class="vfin-campo"><span>Forma</span>${rxSel(p.meio, "uiV2Fin.rxCampo('desc','meio',this.value)")}</label>
          <label class="vfin-campo"><span>Data do recebimento</span>${rxData(p.data, "uiV2Fin.rxCampo('desc','data',this.value)")}</label>
          <label class="vfin-campo"><span>Motivo do desconto</span><input type="text" maxlength="200" placeholder="Ex.: pagamento à vista" value="${esc(p.motivo)}" oninput="uiV2Fin.rxCampo('desc','motivo',this.value)"></label>
        </div>`;
    }
    card.innerHTML = `
      <header><div><small>Receber</small><h3>${esc(t.cli)}</h3><span>${esc(descricao(t))}</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      <div class="vfin-rx-saldo"><span>Saldo em aberto</span><b>${brl2(s)}</b></div>
      ${rxExtratoHtml()}
      <div class="vfin-rx-modos" role="tablist">${Object.entries(MODOS_REC).map(([k, [i, n]]) => `<button role="tab" aria-selected="${k === m}" class="${k === m ? 'on' : ''}" onclick="uiV2Fin.rxModo('${k}')">${ic(i)}${n}</button>`).join('')}</div>
      <div class="vfin-rx-corpo"><div class="vfin-rx-expl">${MODOS_REC[m][2]}</div>${corpo}<div id="vfin-rx-st"></div></div>
      <div class="vfin-dlg-acts"><button class="v2-btn2" onclick="uiV2Fin.fecharDlg()">Cancelar</button><button class="v2-btnp vfin-receber" id="vfin-rx-ok" onclick="uiV2Fin.rxOk()">${ic('check')}<span>Confirmar recebimento</span></button></div>`;
    icons();
    pintarRxSt();
  }
  // extrato no Receber: aberto quando o título já tem recebimento; mostra os 3 últimos
  function rxExtratoHtml() {
    const t = RX.t, n = qtdRec(t) + (Number(t.desconto) ? 1 : 0);
    if (!n) return '';
    if (RX.ext == null) RX.ext = true;
    return `<div class="vfin-rx-ext">
        <button class="vfin-ex-tg" onclick="uiV2Fin.rxExtrato()" aria-expanded="${RX.ext}">${ic('receipt')}<span>Extrato · ${plural(n, 'lançamento', 'lançamentos')}</span><em>${RX.ext ? 'esconder' : 'mostrar'}${ic(RX.ext ? 'chevron-up' : 'chevron-down')}</em></button>
        ${RX.ext ? extratoLinhas(t, RX.tudo ? 0 : 3) : ''}
      </div>`;
  }
  // faixa de situação + botão (sem redesenhar os campos, pra não perder o foco)
  function rxConta() {
    const { s } = RX, m = RX.modo;
    if (m === 'integral') return { ok: s > 0, cls: 'ok', ico: 'circle-check', txt: `Recebe ${brl2(s)} e o título fica quitado.` };
    if (m === 'bipartido') {
      const soma = r2(RX.partes.reduce((a, p) => a + num2(p.valor), 0)), dif = r2(s - soma);
      const zero = RX.partes.some((p) => !(num2(p.valor) > 0));
      if (Math.abs(dif) < 0.01 && !zero) return { ok: true, cls: 'ok', ico: 'circle-check', txt: `Soma ${brl2(soma)} · fecha o saldo certinho.`, btn: `Confirmar ${RX.partes.length} recebimentos` };
      if (zero) return { ok: false, cls: 'falta', ico: 'circle-alert', txt: 'Toda forma precisa de um valor. Tire a que sobrou.' };
      if (dif > 0) return { ok: false, cls: 'falta', ico: 'circle-alert', txt: `Soma ${brl2(soma)} · faltam <b>${brl2(dif)}</b>. Se entrou só isso, use <b>Parcial</b>.` };
      return { ok: false, cls: 'passa', ico: 'triangle-alert', txt: `Soma ${brl2(soma)} · passou ${brl2(-dif)} do saldo.` };
    }
    if (m === 'parcial') {
      const v = num2(RX.parc.valor), resta = r2(s - v);
      if (!(v > 0)) return { ok: false, cls: 'falta', ico: 'info', txt: 'Informe quanto entrou.' };
      if (resta <= 0) return { ok: false, cls: 'passa', ico: 'triangle-alert', txt: 'Esse valor já quita o título. Use <b>Integral</b>.' };
      return { ok: true, cls: 'falta', ico: 'clock', txt: `Entra ${brl2(v)} · continuam em aberto <b>${brl2(resta)}</b>${RX.parc.venc ? ', vencendo ' + dataBR(RX.parc.venc) : ' (vencimento atual)'}.`, btn: 'Confirmar recebimento parcial' };
    }
    const v = num2(RX.desc.valor), d = r2(s - v);
    if (!(v > 0)) return { ok: false, cls: 'falta', ico: 'info', txt: 'Informe quanto o cliente pagou.' };
    if (d <= 0) return { ok: false, cls: 'falta', ico: 'info', txt: `Coloque um valor menor que o saldo (${brl2(s)}).` };
    const pc = (d / s * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    // desconto grande costuma ser valor digitado errado: deixa passar, mas avisa
    if (d / s > 0.2) return { ok: true, cls: 'passa', ico: 'triangle-alert', txt: `Desconto alto: <b>${brl2(d)}</b> (${pc}%). Confira se o valor pago está certo.`, btn: 'Confirmar com desconto' };
    return { ok: true, cls: 'ok', ico: 'badge-percent', txt: `Recebe ${brl2(v)} · desconto de <b>${brl2(d)}</b> (${pc}%) · título quitado.`, btn: 'Confirmar com desconto' };
  }
  function pintarRxSt() {
    const el = document.getElementById('vfin-rx-st'); if (!el || !RX) return;
    const c = rxConta();
    el.innerHTML = `<div class="vfin-rx-st ${c.cls}">${ic(c.ico)}<span>${c.txt}</span></div>`;
    const b = document.getElementById('vfin-rx-ok');
    if (b) { b.disabled = !c.ok; const sp = b.querySelector('span'); if (sp) sp.textContent = c.btn || 'Confirmar recebimento'; }
    icons();
  }
  function rxParte(i, k, v, repintar) { if (!RX || !RX.partes[i]) return; RX.partes[i][k] = v; if (repintar) pintarRx(); else pintarRxSt(); }
  function rxCampo(o, k, v) { if (!RX || !RX[o]) return; RX[o][k] = v; pintarRxSt(); }
  function rxAdd() {
    if (!RX) return;
    const soma = RX.partes.reduce((a, p) => a + num2(p.valor), 0);
    RX.partes.push(parteNova('Dinheiro', Math.max(0, RX.s - soma)));
    pintarRx();
  }
  function rxTirar(i) { if (!RX || RX.partes.length <= 2) return; RX.partes.splice(i, 1); pintarRx(); }
  const rxMeio = (p) => (p.meio === 'Cartão de crédito' && Number(p.x) > 1 ? `Cartão de crédito ${p.x}×` : p.meio);
  async function rxOk() {
    if (!RX) return;
    const c = rxConta(); if (!c.ok) return;
    const m = RX.modo;
    let partes, desconto = 0, motivo = null, venc = null;
    if (m === 'integral') partes = [{ valor: RX.s, meio: rxMeio(RX.partes[0]), data: RX.partes[0].data }];
    else if (m === 'bipartido') partes = RX.partes.map((p) => ({ valor: num2(p.valor), meio: rxMeio(p), data: p.data }));
    else if (m === 'parcial') { partes = [{ valor: num2(RX.parc.valor), meio: RX.parc.meio, data: RX.parc.data }]; venc = RX.parc.venc || null; }
    else { const v = num2(RX.desc.valor); partes = [{ valor: v, meio: RX.desc.meio, data: RX.desc.data }]; desconto = r2(RX.s - v); motivo = RX.desc.motivo || null; }
    const fut = partes.find((p) => !p.data || p.data > hojeIso());
    if (fut) { if (window.finToast) finToast(fut.data ? 'A data do recebimento não pode ser no futuro' : 'Informe a data do recebimento', 'warn'); return; }
    const btn = document.getElementById('vfin-rx-ok'); if (btn) btn.disabled = true;
    try {
      await window.finRpc('receber_fin_titulo', { p_id: RX.t.id, p_partes: partes, p_desconto: desconto, p_motivo: motivo, p_novo_venc: venc });
    } catch (_) { if (btn) btn.disabled = false; return; }
    const msg = m === 'parcial' ? 'Recebimento parcial registrado'
      : m === 'bipartido' ? `${partes.length} recebimentos registrados · título quitado`
      : m === 'desconto' ? 'Recebido com desconto · título quitado' : 'Recebido · título quitado';
    RX = null;
    fecharDlg();
    if (window.finToast) finToast(msg, 'ok');
    await atualizarTelaAberta();
  }

  // relê e redesenha o que estiver aberto (A receber, Parcelamentos ou Visão geral)
  async function atualizarTelaAberta() {
    const t = state.finActiveTab;
    if (t === 'recebiveis' && naTela('recebiveis', '.vfin-parc-body')) { await carregarParcelamentos(); setPageMeta('fin:recebiveis', 'A receber', resumoParc()); const sb = box().querySelector('.vfin-seg-box'); if (sb) sb.innerHTML = segReceber('parcelamentos'); pintarParcelamentos(); }
    else if (t === 'recebiveis' && recAberta()) await recRecarregar();
    else if (t === 'visao' && naTela('visao', '.vfin-visao')) renderContent();
    else if (t === 'vendas' || t === 'apagar') await depoisDaAcao(null);
  }

  // novo parcelamento: escolhe a venda (saldo em aberto, sem plano ativo)
  async function parcNovo(vendaId) {
    await carregarVendas();
    const comPlano = new Set(PARC.rows.filter((p) => p.situ !== 'quitado').map((p) => p.fin_projeto_id).filter(Boolean));
    const opcoes = VEN.rows.filter((v) => v.saldo > 0.005 && !comPlano.has(v.id)).sort((a, b) => a.cli.localeCompare(b.cli));
    if (!opcoes.length) { if (window.finToast) finToast('Nenhuma venda com saldo em aberto para parcelar', 'warn'); return; }
    const sel = opcoes.find((v) => v.id === vendaId) || opcoes[0];
    const d1 = hoje(); d1.setDate(d1.getDate() + 30);
    abrirDlg(`
      <header><div><small>Novo parcelamento</small><h3>Parcelar o saldo de uma venda</h3><span>As parcelas dão baixa no título da venda</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      <label class="vfin-campo"><span>Venda</span><select id="vfin-n-venda" onchange="uiV2Fin.parcNovoVenda(this.value)">${opcoes.map((v) => `<option value="${esc(v.id)}" ${v.id === sel.id ? 'selected' : ''}>${esc(v.cli)} · falta ${brl(v.saldo)}</option>`).join('')}</select></label>
      <div class="vfin-grid2">
        <label class="vfin-campo"><span>Valor a parcelar (R$)</span><input id="vfin-n-total" type="number" step="0.01" min="0" inputmode="decimal" value="${Math.round(sel.saldo * 100) / 100}" oninput="uiV2Fin.parcPrevia()"></label>
        <label class="vfin-campo"><span>Nº de parcelas</span><input id="vfin-n-n" type="number" min="1" max="60" step="1" inputmode="numeric" value="6" oninput="uiV2Fin.parcPrevia()"></label>
      </div>
      <label class="vfin-campo"><span>1º vencimento</span><input id="vfin-n-venc" type="date" value="${d1.toISOString().slice(0, 10)}" oninput="uiV2Fin.parcPrevia()"></label>
      <div class="vfin-previa" id="vfin-n-previa"></div>
      <div class="vfin-dlg-acts"><button class="v2-btn2" onclick="uiV2Fin.fecharDlg()">Cancelar</button><button class="v2-btnp" id="vfin-n-ok" onclick="uiV2Fin.parcNovoOk()">${ic('check')}Criar parcelamento</button></div>`);
    parcPrevia();
  }
  function parcNovoVenda(id) {
    const v = VEN.rows.find((x) => x.id === id); const inp = document.getElementById('vfin-n-total');
    if (v && inp) inp.value = Math.round(v.saldo * 100) / 100;
    parcPrevia();
  }
  function parcPrevia() {
    const el = document.getElementById('vfin-n-previa'); if (!el) return;
    const total = parseFloat(String((document.getElementById('vfin-n-total') || {}).value || '').replace(',', '.')) || 0;
    const n = parseInt((document.getElementById('vfin-n-n') || {}).value, 10) || 0;
    const venc = (document.getElementById('vfin-n-venc') || {}).value;
    if (!(total > 0) || n < 1 || !venc) { el.innerHTML = ''; return; }
    const vp = Math.round((total / n) * 100) / 100, ult = Math.round((total - vp * (n - 1)) * 100) / 100;
    const fim = new Date(venc + 'T12:00:00'); fim.setMonth(fim.getMonth() + n - 1);
    el.innerHTML = `${ic('calendar-range')}<span><b>${n}× de ${brl(vp)}</b>${ult !== vp ? ` (a última de ${Number(ult).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})` : ''} · de ${dataBR(venc)} a ${fim.toLocaleDateString('pt-BR')}</span>`;
    icons();
  }
  async function parcNovoOk() {
    const projeto = (document.getElementById('vfin-n-venda') || {}).value;
    const total = parseFloat(String((document.getElementById('vfin-n-total') || {}).value || '').replace(',', '.'));
    const n = parseInt((document.getElementById('vfin-n-n') || {}).value, 10);
    const venc = (document.getElementById('vfin-n-venc') || {}).value || null;
    const v = VEN.rows.find((x) => x.id === projeto);
    if (!(total > 0)) { if (window.finToast) finToast('Informe o valor a parcelar', 'warn'); return; }
    if (v && total > v.saldo + 0.01) { if (window.finToast) finToast(`O valor passa do que falta receber (${brl(v.saldo)})`, 'warn'); return; }
    if (!(n >= 1 && n <= 60)) { if (window.finToast) finToast('Use de 1 a 60 parcelas', 'warn'); return; }
    const btn = document.getElementById('vfin-n-ok'); if (btn) btn.disabled = true;
    try { await window.finRpc('create_fin_parcelamento', { p_fin_projeto_id: projeto, p_total: total, p_n: n, p_primeira_venc: venc }); } catch (_) { if (btn) btn.disabled = false; return; }
    fecharDlg();
    if (window.finToast) finToast('Parcelamento criado', 'ok');
    state.finSub = state.finSub || {}; state.finSub.recebiveis = 'parcelamentos';
    if (state.finActiveTab === 'recebiveis') renderContent(); else setTab('recebiveis');
  }
  // atalhos do menu ⋯ de um título
  function vendaDoTitulo(tituloId) { return VEN.rows.find((v) => v.tit && v.tit.id === tituloId) || null; }
  async function parcNovoDoTitulo(tituloId) { await carregarVendas(); const v = vendaDoTitulo(tituloId); parcNovo(v ? v.id : null); }
  function parcVerDoTitulo(tituloId) {
    const p = planoDoTitulo(tituloId); if (!p) return;
    const st = parcEstado(); st.aberto = p.id; st.f = 'todos'; st.q = '';
    state.finSub = state.finSub || {}; state.finSub.recebiveis = 'parcelamentos'; renderContent();
  }

  // ==================== VENDAS (funil automático) ====================
  const ETAPAS = [
    { n: 'Aguardando pagamento', i: 'hourglass', d: 'Nada recebido ainda', tom: 't-gray' },
    { n: 'Recebendo', i: 'coins', d: 'Já entrou uma parte', tom: 't-blue' },
    { n: 'Comprar kit', i: 'shopping-cart', d: 'Cliente pagou, falta comprar', tom: 't-orange' },
    { n: 'Kit comprado', i: 'package-check', d: 'Falta pagar a comissão', tom: 't-blue' },
    { n: 'Finalizada', i: 'circle-check', d: 'Tudo certo', tom: 't-green' },
  ];
  const KIT_ST = { a_comprar: ['A comprar', 't-orange'], comprado: ['Comprado', 't-blue'], entregue: ['Entregue', 't-green'] };
  const COM_ST = { a_liberar: ['A liberar', 't-orange'], liberar: ['A liberar', 't-orange'], liberado: ['Liberada', 't-blue'], pago: ['Paga', 't-green'] };
  const FORMAS = { avista: 'À vista', cartao: 'Cartão de crédito', boleto: 'Boleto parcelado', financiamento: 'Financiamento', entrada_financiamento: 'Entrada + financiamento', outra: 'Outra forma' };
  const FONTE = { compra: 'valor da compra', lancado: 'lançado no Financeiro', catalogo: 'estimado pelo catálogo' };
  const VEN = { rows: [], ok: false, margemMin: 15 };
  const venEstado = () => (state.finVenV2 = state.finVenV2 || { f: null, q: '', vend: 'Todos', per: 'tudo' });
  const nomeVend = (s) => { s = String(s || '—'); return s.includes('@') ? s.split('@')[0] : s; };
  const pct = (v) => (v == null ? '—' : (Math.round(v * 10) / 10).toLocaleString('pt-BR') + '%');

  // completa cada venda com o que a tela precisa (etapa, situação, margem)
  function prepVenda(v) {
    const tit = v.tit || {}, oc = v.oc, com = v.com;
    const valor = Number(v.valor) || 0;
    const titValor = Number(tit.valor) || 0, pago = Number(tit.pago) || 0, saldo = Number(tit.saldo) || 0;
    const recebido = titValor > 0 && saldo <= 0.005;
    const kitSt = oc && oc.status === 'entregue' ? 'entregue' : oc && oc.status === 'comprado' ? 'comprado' : 'a_comprar';
    const comprado = kitSt !== 'a_comprar';
    const comPaga = !com || com.status === 'pago';
    const etapa = !recebido ? (pago > 0 ? 1 : 0) : !comprado ? 2 : !comPaga ? 3 : 4;
    const d = diasAte(tit.venc_iso);
    const lucro = v.lucro == null ? null : Number(v.lucro);
    return { ...v, valor, pago, saldo, titValor, recebido, kitSt, comprado, comPaga, etapa,
      vencido: !recebido && d != null && d < 0, diasVenc: d, lucro,
      margem: lucro != null && valor > 0 ? (lucro / valor) * 100 : null, vend: nomeVend(v.vendedor) };
  }
  // o que a venda está esperando (aviso na linha e no "Precisa de você")
  function avisoVenda(v) {
    if (v.vencido) return [`Título vencido há ${plural(-v.diasVenc, 'dia', 'dias')}`, 'r'];
    if (v.etapa === 2) return ['Cliente já pagou: comprar o kit', 'o'];
    if (v.etapa === 3 && v.com && v.com.status === 'liberado') return ['Comissão liberada: pagar', 'o'];
    if (v.margem != null && v.margem < VEN.margemMin) return [`Margem baixa (${pct(v.margem)})`, 'o'];
    return null;
  }
  function checks(v) {
    const c = (ok, icone, txt) => `<span class="vfin-ck ${ok ? 'ok' : ''}" title="${esc(txt)}">${ic(ok ? 'check' : icone)}</span>`;
    return `<span class="vfin-cks">${c(v.recebido, 'wallet', v.recebido ? 'Recebido' : 'Falta receber ' + brl(v.saldo))}${c(v.comprado, 'package', v.comprado ? 'Kit comprado' : 'Kit a comprar')}${c(v.comPaga, 'user', v.comPaga ? 'Comissão paga' : 'Comissão a pagar')}</span>`;
  }
  const tracos = (etapa) => `<span class="vfin-dots">${ETAPAS.map((_, j) => `<i class="${j <= etapa ? 'on' : ''}"></i>`).join('')}</span>`;
  function trilho(lista, ativo, clicar) {
    return `<div class="vfin-trilho">${ETAPAS.map((e, i) => {
      const vs = lista.filter((v) => v.etapa === i);
      const alerta = vs.filter((v) => avisoVenda(v)).length;
      return `<button class="vfin-et ${ativo === i ? 'on' : ''} ${i === 4 ? 'fim' : ''}" onclick="${clicar}(${i})">
        <span class="h"><i class="v2-ini">${ic(e.i)}</i><em>${vs.length}</em></span>
        <b>${e.n}</b><small>${vs.length ? curto(vs.reduce((s, v) => s + v.valor, 0)) : '—'}</small>
        ${alerta ? `<span class="vfin-al">${ic('triangle-alert')}${alerta} ${alerta === 1 ? 'pede' : 'pedem'} atenção</span>` : `<span class="vfin-al ok">${e.d}</span>`}
      </button>`;
    }).join(ic('chevron-right', 'class="vfin-seta"'))}</div>`;
  }
  async function carregarVendas() {
    const [rows, prec] = await Promise.all([
      window.finRpc('list_fin_vendas').catch(() => null),
      window.finRpc('get_fin_precificacao').catch(() => null),
    ]);
    if (prec && prec.margem_min != null) VEN.margemMin = Number(prec.margem_min) || 15;
    if (rows) { VEN.rows = rows.map(prepVenda); VEN.ok = true; }
    return VEN.rows;
  }
  const naTela = (tab, marca) => { const b = box(); return !!(b && b.querySelector(marca) && state.environment === 'financeiro' && state.finActiveTab === tab); };
  function porPeriodo(v, per) {
    if (per === 'tudo' || !v.data) return true;
    const d = new Date(v.data + 'T12:00:00'), h = hoje();
    if (per === 'mes') return d.getMonth() === h.getMonth() && d.getFullYear() === h.getFullYear();
    if (per === 'ano') return d.getFullYear() === h.getFullYear();
    if (per === '3m') { const x = new Date(h); x.setMonth(x.getMonth() - 3); return d >= x; }
    return true;
  }

  async function renderVendas(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'fin-vendas';
    if (carNaTela()) { container.innerHTML = '<div class="vfin-ven"></div>'; return renderCarVendas(); }
    setPageMeta('fin:vendas', 'Vendas', VEN.ok ? resumoVendas() : 'Carregando…');
    container.innerHTML = `<div class="vfin-ven"><div class="v2-card v2-empty">Carregando vendas…</div></div>`;
    if (VEN.ok) pintarVendas();
    await carregarVendas();
    if (!naTela('vendas', '.vfin-ven') || carNaTela()) return;
    setPageMeta('fin:vendas', 'Vendas', resumoVendas());
    pintarVendas();
  }
  function resumoVendas() {
    const vs = VEN.rows, fin = vs.filter((v) => v.etapa === 4).length;
    return `${plural(vs.length, 'venda', 'vendas')} · ${curto(vs.reduce((s, v) => s + v.valor, 0))} vendido · ${plural(fin, 'finalizada', 'finalizadas')}`;
  }
  function pintarVendas() {
    if (carNaTela()) { pintarCar(); return; }
    const b = box(); const wrap = b && b.querySelector('.vfin-ven'); if (!wrap) return;
    const st = venEstado();
    const vends = [...new Set(VEN.rows.map((v) => v.vend))].sort();
    const opt = (val, txt, cur) => `<option value="${esc(val)}" ${val === cur ? 'selected' : ''}>${esc(txt)}</option>`;
    wrap.innerHTML = `${vendasProduto()}
      <div class="v2-toolbar">
        <label class="v2-sbox">${ic('search')}<input id="vfin-ven-q" type="text" value="${esc(st.q)}" oninput="uiV2Fin.venSet('q', this.value)" placeholder="Buscar por cliente ou kit" autocomplete="off"></label>
        <select class="v2-select ${st.vend !== 'Todos' ? 'on' : ''}" onchange="uiV2Fin.venSet('vend', this.value)">${opt('Todos', 'Todos os vendedores', st.vend)}${vends.map((n) => opt(n, n, st.vend)).join('')}</select>
        <select class="v2-select ${st.per !== 'tudo' ? 'on' : ''}" onchange="uiV2Fin.venSet('per', this.value)">${opt('tudo', 'Todo o período', st.per)}${opt('mes', 'Este mês', st.per)}${opt('3m', 'Últimos 3 meses', st.per)}${opt('ano', 'Este ano', st.per)}</select>
        <div class="v2-grow"></div>
        <button class="v2-btn2" style="height:44px" onclick="uiV2Fin.venExportar()">${ic('download')}Exportar</button>
      </div>
      <div class="vfin-ven-trilho"></div>
      <div class="vfin-ven-lista"></div>`;
    pintarVendasCorpo();
  }
  function vendasFiltradas() {
    const st = venEstado(), q = String(st.q || '').trim().toLowerCase();
    return VEN.rows.filter((v) => (!q || `${v.cli} ${v.kit} ${v.vend}`.toLowerCase().includes(q)) && (st.vend === 'Todos' || v.vend === st.vend) && porPeriodo(v, st.per));
  }
  function pintarVendasCorpo() {
    const b = box(); if (!b) return;
    const st = venEstado();
    const base = vendasFiltradas();
    const tb = b.querySelector('.vfin-ven-trilho'); if (tb) tb.innerHTML = trilho(base, st.f, 'uiV2Fin.venEtapa');
    const host = b.querySelector('.vfin-ven-lista'); if (!host) return;
    const lista = base.filter((v) => st.f == null || v.etapa === st.f)
      .sort((x, y) => !!avisoVenda(y) - !!avisoVenda(x) || String(y.data || '').localeCompare(String(x.data || '')));
    const et = st.f == null ? null : ETAPAS[st.f];
    const linhas = lista.map((v) => {
      const e = ETAPAS[v.etapa], a = avisoVenda(v), id = esc(v.id);
      return `<tr onclick="uiV2Fin.ficha('${id}')">
        <td><div class="v2-who">${avatar(v.cli)}<div style="min-width:0"><span class="v2-nmrow"><span class="v2-nm">${esc(v.cli)}</span><b class="v2-mval">${curto(v.valor)}</b></span><small class="vfin-kit">${esc(v.kit)} · ${esc(v.vend)}</small>${a ? `<small class="vfin-aviso ${a[1]}">${ic('triangle-alert')}${esc(a[0])}</small>` : ''}<span class="show-m v2-mline"><span class="v2-chip dot ${e.tom}">${e.n}</span>${checks(v)}</span></div></div></td>
        <td class="hide-m"><span class="v2-chip dot ${e.tom}">${e.n}</span>${tracos(v.etapa)}</td>
        <td class="hide-m"><b class="vfin-v">${brl(v.valor)}</b><small class="vfin-s">${v.data ? 'vendido em ' + dataBR(v.data) : ''}</small></td>
        <td class="hide-m">${checks(v)}</td>
        <td class="hide-m">${v.margem == null ? '<span class="vfin-mg sem" title="Custo do kit ainda não lançado. Registre a compra em A pagar.">—</span>' : `<b class="vfin-mg ${v.margem < VEN.margemMin ? 'baixa' : ''}">${pct(v.margem)}</b>`}</td>
        <td><div class="v2-acts"><button class="v2-sq" title="Abrir a venda" onclick="event.stopPropagation(); uiV2Fin.ficha('${id}')">${ic('chevron-right')}</button></div></td></tr>`;
    }).join('');
    host.innerHTML = `<div class="v2-card v2-lista" style="padding:14px 16px">
      <div class="v2-ch" style="margin-bottom:6px"><div><h3>${et ? et.n : 'Todas as vendas'}</h3><small>${et ? et.d + ' · ' : ''}${plural(lista.length, 'venda', 'vendas')}</small></div>
        ${st.f != null ? `<button class="v2-btn2" onclick="uiV2Fin.venEtapa(null)">Ver todas${ic('arrow-right')}</button>` : ''}</div>
      ${lista.length ? `<div class="v2-tscroll"><table class="v2-table">
        <thead><tr><th>Cliente e kit</th><th class="hide-m">Etapa</th><th class="hide-m">Vendido</th><th class="hide-m">Andamento</th><th class="hide-m">Margem</th><th></th></tr></thead>
        <tbody>${linhas}</tbody></table></div>`
        : `<div class="v2-empty">${VEN.rows.length ? 'Nenhuma venda com esses filtros.' : 'Nenhuma venda ainda. Elas aparecem aqui quando o Comercial registra uma venda.'}</div>`}</div>`;
    icons();
  }
  async function venExportar() {
    if (typeof exportToXLSX !== 'function') return;
    const rows = vendasFiltradas();
    await exportToXLSX(rows, [
      { header: 'Cliente', value: (v) => v.cli }, { header: 'Kit', value: (v) => v.kit }, { header: 'Vendedor', value: (v) => v.vend },
      { header: 'Data da venda', value: (v) => (v.data ? dataBR(v.data) : '') }, { header: 'Etapa', value: (v) => ETAPAS[v.etapa].n },
      { header: 'Vendido (R$)', value: (v) => v.valor }, { header: 'Recebido (R$)', value: (v) => v.pago }, { header: 'Falta receber (R$)', value: (v) => v.saldo },
      { header: 'Kit', value: (v) => KIT_ST[v.kitSt][0] }, { header: 'Custo do kit (R$)', value: (v) => (v.custo_kit == null ? '' : Number(v.custo_kit)) },
      { header: 'Comissão (R$)', value: (v) => (v.com ? Number(v.com.valor) : '') }, { header: 'Comissão', value: (v) => (v.com ? (COM_ST[v.com.status] || [v.com.status])[0] : '') },
      { header: 'Margem (%)', value: (v) => (v.margem == null ? '' : Math.round(v.margem * 10) / 10) },
    ], 'financeiro-vendas');
  }

  // ==================== VENDAS DO CARREGADOR (produto à parte, 15/12/2026) ====================
  // Chave "Kits solares | Carregador" no alto de Vendas. Um não soma no outro: os dados vêm de
  // carregador_propostas (list_fin_carregador) e o resultado usa o centro de custo do carregador
  // guardado no dia em que a proposta foi gerada.
  const CAR = { rows: [], ok: false };
  const carPode = () => Boolean(state.isAdmin || state.canMob);
  const carNaTela = () => carPode() && venEstado().prod === 'carregador';
  function vendasProduto() {
    if (!carPode()) return '';
    const at = carNaTela() ? 'carregador' : 'kit';
    const bt = (id, icone, txt) => `<button class="${at === id ? 'on' : ''}" aria-pressed="${at === id}" onclick="uiV2Fin.venProduto('${id}')">${ic(icone)}${txt}</button>`;
    return `<div class="v2-seg flat vfin-prod" role="group" aria-label="Produto">${bt('kit', 'sun', 'Kits solares')}${bt('carregador', 'plug-zap', 'Carregador')}</div>`;
  }
  async function carregarCar() {
    const rows = await window.finRpc('list_fin_carregador').catch(() => null);
    if (rows) { CAR.rows = rows; CAR.ok = true; }
  }
  async function renderCarVendas() {
    const meta = () => setPageMeta('fin:vendas', 'Vendas', CAR.ok ? `Carregador · ${plural(CAR.rows.length, 'venda', 'vendas')} · ${brl(CAR.rows.reduce((s, v) => s + Number(v.valor), 0))} vendido` : 'Carregando…');
    const b = box(), wrap = b && b.querySelector('.vfin-ven'); if (!wrap) return;
    meta();
    if (CAR.ok) pintarCar(); else wrap.innerHTML = vendasProduto() + '<div class="v2-card v2-empty">Carregando vendas…</div>';
    icons();
    await carregarCar();
    if (!naTela('vendas', '.vfin-ven') || !carNaTela()) return;
    meta();
    if (CAR.ok) pintarCar(); else { wrap.innerHTML = vendasProduto() + '<div class="v2-card v2-empty">Não deu para carregar as vendas do carregador. Atualize a tela.</div>'; icons(); }
  }
  const carSit = (v) => {
    const t = v.tit;
    if (!t) return ['Sem título', 't-gray'];
    if (Number(t.saldo) <= 0) return ['Recebido', 't-green'];
    if (diasAte(t.venc_iso) < 0) return ['Vencido', 't-red'];
    return Number(t.pago) > 0 ? ['Recebido em parte', 't-orange'] : ['A receber', 't-blue'];
  };
  // linhas do resultado de uma venda ou da soma de várias
  function carResultado(vs) {
    const s = (f) => vs.reduce((t, v) => t + (Number(f(v)) || 0), 0), c = (k) => s((v) => (v.custos || {})[k]);
    const vendido = s((v) => v.valor), sobra = c('sobra');
    const l = [['Vendido', vendido], ['Carregador com frete', -c('carregador')], ['Custos da instalação', -c('instalacao')], ['Outros custos', -c('outros')],
      ['Imposto', -c('imposto')], ['Comissão', -c('comissao')], ['Deduções', -c('deducoes')]].filter((x, i) => i < 2 || x[1]);
    return { margem: vendido ? sobra / vendido * 100 : null, html: `<div class="vfin-res">${l.map((x) => `<div><span>${x[0]}</span><b>${x[1] < 0 ? '− ' : ''}${brl(Math.abs(x[1]))}</b></div>`).join('')}<div class="res"><span>Sobra</span><b>${brl(sobra)}</b></div></div>` };
  }
  function pintarCar() {
    const b = box(), wrap = b && b.querySelector('.vfin-ven'); if (!wrap) return;
    const st = venEstado();
    const vends = [...new Set(CAR.rows.map((v) => v.vendedor))].sort();
    const vendSel = vends.includes(st.vend) ? st.vend : 'Todos';
    const opt = (val, txt, cur) => `<option value="${esc(val)}" ${val === cur ? 'selected' : ''}>${esc(txt)}</option>`;
    const lista = CAR.rows.filter((v) => (vendSel === 'Todos' || v.vendedor === vendSel) && porPeriodo(v, st.per));
    const r = carResultado(lista);
    wrap.innerHTML = `${vendasProduto()}
      <div class="v2-toolbar">
        <select class="v2-select ${vendSel !== 'Todos' ? 'on' : ''}" onchange="uiV2Fin.venSet('vend', this.value)">${opt('Todos', 'Todos os vendedores', vendSel)}${vends.map((n) => opt(n, n, vendSel)).join('')}</select>
        <select class="v2-select ${st.per !== 'tudo' ? 'on' : ''}" onchange="uiV2Fin.venSet('per', this.value)">${opt('tudo', 'Todo o período', st.per)}${opt('mes', 'Este mês', st.per)}${opt('3m', 'Últimos 3 meses', st.per)}${opt('ano', 'Este ano', st.per)}</select>
      </div>
      <div class="vfin-car">
        <div class="v2-card v2-lista" style="padding:14px 16px"><div class="v2-ch" style="margin-bottom:6px"><div><h3>Vendas de carregador</h3><small>${plural(lista.length, 'venda', 'vendas')}</small></div></div>
          ${lista.length ? `<div class="v2-tscroll"><table class="v2-table"><thead><tr><th>Cliente</th><th class="hide-m">Recebimento</th><th class="hide-m">Vendido</th><th class="hide-m">Margem</th><th></th></tr></thead><tbody>${lista.map((v) => {
    const s = carSit(v), m = Number((v.custos || {}).margem), baixa = m < Number((v.custos || {}).margem_min);
    return `<tr onclick="uiV2Fin.carFicha('${esc(v.id)}')"><td><div class="v2-who">${avatar(v.cli)}<div style="min-width:0"><span class="v2-nmrow"><span class="v2-nm">${esc(v.cli)}</span><b class="v2-mval">${brl(v.valor)}</b></span><small class="vfin-kit">${esc(v.numero)} · ${esc(v.item)} · ${esc(nomeVend(v.vendedor))}</small><span class="show-m v2-mline"><span class="v2-chip dot ${s[1]}">${s[0]}</span></span></div></div></td>
            <td class="hide-m"><span class="v2-chip dot ${s[1]}">${s[0]}</span></td><td class="hide-m"><b class="vfin-v">${brl(v.valor)}</b><small class="vfin-s">${v.data ? 'vendido em ' + dataBR(v.data) : ''}</small></td>
            <td class="hide-m"><b class="vfin-mg ${baixa ? 'baixa' : ''}">${pct(m)}</b></td><td><div class="v2-acts"><button class="v2-sq" title="Abrir a venda" onclick="event.stopPropagation(); uiV2Fin.carFicha('${esc(v.id)}')">${ic('chevron-right')}</button></div></td></tr>`;
  }).join('')}</tbody></table></div>` : `<div class="v2-empty">${CAR.rows.length ? 'Nenhuma venda com esses filtros.' : 'Nenhuma venda de carregador ainda. Ela aparece aqui quando o cliente aprova a proposta ou o vendedor registra na ficha.'}</div>`}</div>
        ${lista.length ? `<div class="v2-card"><div class="v2-ch" style="margin-bottom:6px"><div><h3>Resultado do carregador</h3><small>Pelo centro de custo do carregador</small></div><span class="v2-chip ${r.margem < 0 ? 't-red' : 't-green'}">Margem ${pct(r.margem)}</span></div>${r.html}</div>` : ''}
      </div>`;
    icons();
  }
  function carFicha(id) {
    const v = CAR.rows.find((x) => x.id === id); if (!v) return;
    const s = carSit(v), r = carResultado([v]), t = v.tit, com = v.com, cs = com ? (COM_ST[com.status] || [com.status, 't-gray']) : null;
    const forma = (window.CarregadorVenda && CarregadorVenda.PAG[v.forma_pagamento]) || '';
    const passo = (ok, icone, tit, linha, acao) => `<div class="vfin-p ${ok ? 'ok' : ''}"><i class="b">${ic(ok ? 'check' : icone)}</i><div class="tx"><b>${tit}</b><small>${linha}</small>${acao || ''}</div></div>`;
    const pago = t && Number(t.saldo) <= 0;
    const d = document.createElement('div');
    d.id = 'vfin-ficha';
    d.innerHTML = `<div class="sc" onclick="uiV2Fin.fecharFicha()"></div><aside class="v2s" role="dialog" aria-label="Venda de ${esc(v.cli)}">
      <header><div><small>Carregador · ${esc(v.numero)}${v.data ? ' · ' + dataBR(v.data) : ''} · ${esc(nomeVend(v.vendedor))}</small><h3>${esc(v.cli)}</h3><span>${esc(v.item)}</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharFicha()">${ic('x')}</button></header>
      <div class="vfin-passos">
        ${passo(pago, 'wallet', 'Recebimento', t ? `${brl(t.pago)} de ${brl(t.valor)}${pago ? '' : ' · vence ' + dataBR(t.venc_iso)}${forma ? ' · ' + forma : ''} · <span class="v2-chip ${s[1]}">${s[0]}</span>` : 'O título desta venda foi cancelado ou apagado em A receber.',
    t && !pago ? `<button class="v2-btn2" onclick="uiV2Fin.carTitulo('${esc(v.id)}')">${ic('arrow-down-left')}Ver em A receber</button>` : '')}
        ${com ? passo(com.status === 'pago', 'user', 'Comissão', `${esc(nomeVend(v.vendedor))} · ${brl(com.valor)} · <span class="v2-chip ${cs[1]}">${cs[0]}</span>`,
    com.status === 'a_liberar' ? `<button class="v2-btn2" onclick="uiV2Fin.carCom('${esc(v.id)}','${esc(com.id)}','liberado')">${ic('unlock')}Liberar comissão</button>`
      : com.status === 'liberado' ? `<button class="v2-btn2" onclick="uiV2Fin.carCom('${esc(v.id)}','${esc(com.id)}','pago')">${ic('check')}Marcar como paga</button>` : '')
    : passo(true, 'user', 'Comissão', 'Esta venda não tem comissão')}
      </div>
      <div class="v2-card vfin-resv"><div class="v2-ch" style="margin-bottom:6px"><div><h3>Resultado da venda</h3><small>Previsto pelo centro de custo do carregador</small></div><span class="v2-chip ${Number(v.custos.margem) < Number(v.custos.margem_min) ? 't-red' : 't-green'}">Margem ${pct(Number(v.custos.margem))}</span></div>${r.html}</div>
      ${typeof openCrm360 === 'function' && v.cliente_id ? `<button class="v2-btn2" style="width:100%;justify-content:center;height:42px" onclick="uiV2Fin.fecharFicha(); openCrm360('${esc(v.cliente_id)}', 'vendas')">${ic('external-link')}Abrir a ficha do cliente</button>` : ''}
    </aside>`;
    fecharFicha();
    document.body.appendChild(d);
    requestAnimationFrame(() => d.classList.add('in'));
    icons();
  }
  function carTitulo(id) {
    const v = CAR.rows.find((x) => x.id === id); if (!v) return;
    fecharFicha();
    state.finRecV2 = { f: 'todos', q: '', o: 'carregador' };
    state.finFoco = { cliente_id: v.cliente_id, nome: v.cli, sub: 'titulos', grupo: 'recebiveis' };
    state.finSub = state.finSub || {}; state.finSub.recebiveis = 'titulos';
    setTab('recebiveis'); window.scrollTo(0, 0);
  }

  // ficha financeira da venda (painel lateral)
  function fecharFicha() { const d = document.getElementById('vfin-ficha'); if (d) d.remove(); }
  function ficha(id) {
    const v = VEN.rows.find((x) => x.id === id); if (!v) return;
    const e = ETAPAS[v.etapa], vid = esc(v.id);
    const passo = (ok, meio, icone, titulo, linha, acao) => `<div class="vfin-p ${ok ? 'ok' : meio ? 'meio' : ''}"><i class="b">${ic(ok ? 'check' : icone)}</i><div class="tx"><b>${titulo}</b><small>${linha}</small>${acao || ''}</div></div>`;
    const kit = KIT_ST[v.kitSt], com = v.com, comSt = com ? (COM_ST[com.status] || [com.status, 't-gray']) : null;
    const forma = FORMAS[v.forma_pagamento] || '';
    const linhaReceb = v.recebido ? `${brl(v.titValor)} recebido${forma ? ' · ' + forma : ''}`
      : `${brl(v.pago)} de ${brl(v.titValor)}${v.tit && v.tit.venc_iso ? ' · vence ' + dataBR(v.tit.venc_iso) : ''}${v.vencido ? ' (vencido)' : ''}${forma ? ' · ' + forma : ''}`;
    const linhaKit = v.oc
      ? `${esc(v.oc.fornecedor || 'Fornecedor não informado')} · ${v.oc.valor ? brl(v.oc.valor) : 'sem valor'} · <span class="v2-chip ${kit[1]}">${v.kitSt === 'a_comprar' ? 'Orçamento, ainda não comprado' : kit[0]}</span>`
      : `Ainda não registrada${v.custo_kit != null ? ' · custo estimado ' + brl(v.custo_kit) : ''}`;
    const res = [['Vendido', v.valor]];
    if (v.custo_kit != null) res.push([`Custo do kit <em>${FONTE[v.custo_fonte] || ''}</em>`, -Number(v.custo_kit)]);
    if (Number(v.outros) > 0) res.push(['Outros custos lançados', -Number(v.outros)]);
    // o imposto incide sobre (venda − kit): sem o custo do kit ele sairia errado, então fica de fora
    if (v.custo_kit != null) res.push(['Impostos', -Number(v.imposto || 0)]);
    res.push(['Comissão', -Number(com ? com.valor : 0)], ['Royalties e fundo', -Number(v.royalties || 0)]);
    if (Number(v.deducoes) > 0) res.push(['Deduções', -Number(v.deducoes)]);
    const d = document.createElement('div');
    d.id = 'vfin-ficha';
    d.innerHTML = `<div class="sc" onclick="uiV2Fin.fecharFicha()"></div><aside class="v2s" role="dialog" aria-label="Venda de ${esc(v.cli)}">
      <header><div><small>Venda${v.data ? ' · ' + dataBR(v.data) : ''} · ${esc(v.vend)}</small><h3>${esc(v.cli)}</h3><span>${esc(v.kit)}</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharFicha()">${ic('x')}</button></header>
      <div class="vfin-fe"><span class="v2-chip dot ${e.tom}">${e.n}</span>${tracos(v.etapa)}</div>
      <div class="vfin-passos">
        ${passo(v.recebido, v.pago > 0, 'wallet', 'Recebimento', linhaReceb,
          v.recebido ? '' : `<button class="v2-btn2" onclick="uiV2Fin.verTitulos('${vid}')">${ic('arrow-down-left')}Ver em A receber</button>`)}
        ${passo(v.comprado, !!v.oc, 'package', 'Compra do kit', linhaKit,
          (v.kitSt === 'a_comprar' ? `<button class="v2-btn2" onclick="uiV2Fin.compra('${vid}')">${ic('shopping-cart')}Registrar compra</button>`
            : v.kitSt === 'comprado' ? `<button class="v2-btn2" onclick="uiV2Fin.chegou('${vid}')">${ic('truck')}Kit chegou</button>`
            : v.kitSt === 'entregue' ? `<button class="v2-btn2" onclick="uiV2Fin.naoChegou('${vid}')">${ic('undo-2')}Desfazer entrega</button>` : '')
          + (v.comprado ? '<div class="vfin-pedidos"></div>' : ''))}
        ${com ? passo(v.comPaga, com.status === 'liberado', 'user', 'Comissão', `${esc(v.vend)} · ${pct(Number(com.pct))} · ${brl(com.valor)} · <span class="v2-chip ${comSt[1]}">${comSt[0]}</span>`,
          com.status === 'a_liberar' ? `<button class="v2-btn2" onclick="uiV2Fin.comAcao('${esc(com.id)}','liberado')">${ic('unlock')}Liberar comissão</button>`
            : com.status === 'liberado' ? `<button class="v2-btn2" onclick="uiV2Fin.comAcao('${esc(com.id)}','pago')">${ic('check')}Marcar como paga</button>` : '')
          : passo(true, false, 'user', 'Comissão', 'Esta venda não tem comissão', '')}
      </div>
      <div class="v2-card vfin-resv"><div class="v2-ch" style="margin-bottom:6px"><div><h3>Resultado da venda</h3><small>Quanto sobra depois de tudo pago</small></div>${v.margem == null ? '' : `<span class="v2-chip ${v.margem < VEN.margemMin ? 't-red' : 't-green'}">Margem ${pct(v.margem)}</span>`}</div>
        <div class="vfin-res">${res.map((l) => `<div><span>${l[0]}</span><b>${l[1] < 0 ? '− ' : ''}${brl(Math.abs(l[1]))}</b></div>`).join('')}
          ${v.lucro == null ? `<div class="res"><span>Sobrou</span><b class="sem">—</b></div>` : `<div class="res"><span>Sobrou</span><b>${brl(v.lucro)}</b></div>`}</div>
        ${v.custo_kit == null ? `<div class="vfin-nota">${ic('info')}Falta o custo do kit para calcular a margem. Ele entra quando a compra for registrada.</div>` : ''}
      </div>
      ${typeof openCrm360 === 'function' && v.cliente_id ? `<button class="v2-btn2" style="width:100%;justify-content:center;height:42px" onclick="uiV2Fin.fecharFicha(); openCrm360('${esc(v.cliente_id)}')">${ic('external-link')}Abrir a ficha do cliente</button>` : ''}
    </aside>`;
    fecharFicha();
    document.body.appendChild(d);
    requestAnimationFrame(() => d.classList.add('in'));
    icons();
    if (v.comprado) pedidosNaFicha(v);
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { fecharFicha(); fecharDlg(); } });
  function verTitulos(id) {
    const v = VEN.rows.find((x) => x.id === id); if (!v) return;
    fecharFicha();
    state.finFoco = { cliente_id: v.cliente_id, nome: v.cli, sub: 'titulos', grupo: 'recebiveis' };
    state.finSub = state.finSub || {}; state.finSub.recebiveis = 'titulos';
    setTab('recebiveis'); window.scrollTo(0, 0);
  }
  // depois de qualquer ação: relê e redesenha a tela aberta (e a ficha, se estava aberta)
  async function depoisDaAcao(fichaId) {
    await carregarVendas();
    const t = state.finActiveTab;
    if (t === 'vendas' && naTela('vendas', '.vfin-ven') && carNaTela()) { await carregarCar(); pintarCar(); }
    else if (t === 'vendas' && naTela('vendas', '.vfin-ven')) { setPageMeta('fin:vendas', 'Vendas', resumoVendas()); pintarVendas(); }
    else if (t === 'apagar' && naTela('apagar', '.vfin-pag')) await pintarAPagar();
    else if (t === 'visao' && naTela('visao', '.vfin-visao')) renderContent();
    if (fichaId && document.getElementById('vfin-ficha')) ficha(fichaId);
  }

  // ---- janela simples (registrar compra) ----
  function fecharDlg() { const d = document.getElementById('vfin-dlg'); if (d) d.remove(); }
  function abrirDlg(html) {
    fecharDlg();
    const d = document.createElement('div');
    d.id = 'vfin-dlg';
    d.innerHTML = `<div class="sc" onclick="uiV2Fin.fecharDlg()"></div><div class="card v2s" role="dialog">${html}</div>`;
    document.body.appendChild(d);
    requestAnimationFrame(() => d.classList.add('in'));
    icons();
    const f = d.querySelector('input, select'); if (f) f.focus();
  }
  function compra(id) {
    const v = VEN.rows.find((x) => x.id === id); if (!v) return;
    const forn = ['Helte', 'Belenus', 'AVT'];
    const ocForn = v.oc && v.oc.fornecedor;
    abrirDlg(`
      <header><div><small>Registrar compra do kit</small><h3>${esc(v.cli)}</h3><span>${esc(v.kit)}</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      ${v.oc ? `<div class="vfin-nota" style="margin:0">${ic('info')}Já existe um orçamento de compra (${esc(ocForn || 'sem fornecedor')}${v.oc.valor ? ', ' + brl(v.oc.valor) : ''}). Confirmar marca ele como comprado.</div>` : `
      <label class="vfin-campo"><span>Distribuidora</span><select id="vfin-c-forn" onchange="document.getElementById('vfin-c-outro').hidden = this.value !== 'Outra'">${forn.map((f) => `<option>${f}</option>`).join('')}<option>Outra</option></select></label>
      <label class="vfin-campo" id="vfin-c-outro" hidden><span>Nome da distribuidora</span><input id="vfin-c-outro-nome" type="text" autocomplete="off"></label>
      <label class="vfin-campo"><span>Valor pago pelo kit (R$)</span><input id="vfin-c-valor" type="number" step="0.01" min="0" inputmode="decimal" value="${v.custo_kit != null ? Math.round(Number(v.custo_kit) * 100) / 100 : ''}" placeholder="Ex.: 8500"></label>
      ${v.custo_kit != null && v.custo_fonte === 'catalogo' ? `<small class="vfin-dica">Preenchido com o custo do catálogo. Troque pelo valor real da nota.</small>` : ''}`}
      ${campoPedido('vfin-c-pedido')}
      <label class="vfin-check"><input id="vfin-c-chegou" type="checkbox"><span>O kit já chegou</span></label>
      <div class="vfin-dlg-acts"><button class="v2-btn2" onclick="uiV2Fin.fecharDlg()">Cancelar</button><button class="v2-btnp" id="vfin-c-ok" onclick="uiV2Fin.compraSalvar('${esc(v.id)}')">${ic('check')}Registrar compra</button></div>`);
  }
  async function compraSalvar(id) {
    const v = VEN.rows.find((x) => x.id === id); if (!v) return;
    const btn = document.getElementById('vfin-c-ok'); if (btn) btn.disabled = true;
    const chegou = !!(document.getElementById('vfin-c-chegou') || {}).checked;
    try {
      let ocId = v.oc && v.oc.id;
      if (!ocId) {
        const sel = (document.getElementById('vfin-c-forn') || {}).value || '';
        const forn = sel === 'Outra' ? String((document.getElementById('vfin-c-outro-nome') || {}).value || '').trim() : sel;
        const valor = parseFloat(String((document.getElementById('vfin-c-valor') || {}).value || '').replace(',', '.'));
        if (!(valor > 0)) { if (window.finToast) finToast('Informe o valor pago pelo kit', 'warn'); if (btn) btn.disabled = false; return; }
        const r = await window.finRpc('create_fin_oc', { p_fin_projeto_id: v.id, p_fornecedor: forn, p_valor: valor, p_modulos: '', p_inversor: '', p_potencia: '', p_validade: null });
        ocId = r && r.id;
      }
      await window.finRpc('set_fin_oc_status', { p_id: ocId, p_status: chegou ? 'entregue' : 'comprado' });
    } catch (_) { if (btn) btn.disabled = false; return; }
    const arq = ((document.getElementById('vfin-c-pedido') || {}).files || [])[0];
    const fornTxt = (v.oc && v.oc.fornecedor) || (document.getElementById('vfin-c-forn') || {}).value || '';
    fecharDlg();
    if (window.finToast) finToast(chegou ? 'Compra registrada: kit entregue' : 'Compra registrada', 'ok');
    if (arq) await anexarPedido(v, arq, fornTxt);
    await depoisDaAcao(document.getElementById('vfin-ficha') ? id : null);
  }
  // ---- pedido da distribuidora → aba Arquivos do cliente (pasta "Pedido de compra do kit") ----
  const ACEITA = typeof CRM_ARQ_ACCEPT !== 'undefined' ? CRM_ARQ_ACCEPT : 'application/pdf,image/jpeg,image/png,image/webp';
  function campoPedido(idInput) {
    return `<label class="vfin-campo"><span>Pedido da distribuidora <em>opcional</em></span>
      <span class="vfin-anexo"><input id="${idInput}" type="file" accept="${ACEITA}" onchange="uiV2Fin.anexoNome(this)">${ic('paperclip')}<span class="nm">Anexar PDF ou foto do pedido</span></span></label>
      <small class="vfin-dica">Fica salvo sozinho na aba Arquivos do cliente.</small>`;
  }
  function anexoNome(inp, padrao) {
    const nm = inp && inp.parentElement && inp.parentElement.querySelector('.nm');
    const f = inp && inp.files && inp.files[0];
    if (nm) nm.textContent = f ? f.name : (padrao || 'Anexar PDF ou foto do pedido');
    if (inp && inp.parentElement) inp.parentElement.classList.toggle('on', !!f);
  }
  async function anexarPedido(v, file, fornecedor) {
    if (typeof _crmArqUploadUm !== 'function') return false;
    try {
      const { data: cli, error } = await supabaseClient.from('clientes').select('id, franquia_id').eq('id', v.cliente_id).maybeSingle();
      if (error || !cli) throw error || new Error('Cliente não encontrado');
      const row = await _crmArqUploadUm(cli, file, 'pedido_compra', null);
      if (typeof _crmArqTimeline === 'function') {
        _crmArqTimeline(cli, `Pedido de compra do kit anexado pelo Financeiro${fornecedor ? ' (' + fornecedor + ')' : ''} · ${file.name || 'arquivo'}`,
          { acao: 'anexado', tipo: 'pedido_compra', arquivos: [row.id] });
      }
      if (typeof _crmArq !== 'undefined' && _crmArq.clienteId === cli.id) { _crmArq.rows.push(row); if (typeof crmArqRender === 'function') crmArqRender(); }
      if (window.finToast) finToast('Pedido salvo nos arquivos do cliente', 'ok');
      if (document.getElementById('vfin-ficha')) pedidosNaFicha(v);
      return true;
    } catch (e) {
      console.warn('[ui-v2-fin] pedido não anexado', e);
      const msg = e && e.message && e.message.startsWith('"') ? e.message : 'Compra registrada, mas o pedido não foi anexado. Tente pela ficha da venda.';
      if (window.finToast) finToast(msg, 'warn');
      return false;
    }
  }
  // links dos pedidos já anexados, dentro do passo "Compra do kit" da ficha
  async function pedidosNaFicha(v) {
    const host = document.querySelector('#vfin-ficha .vfin-pedidos'); if (!host || !v.cliente_id) return;
    const { data } = await supabaseClient.from('cliente_arquivos').select('id, storage_path, nome_original, created_at')
      .eq('cliente_id', v.cliente_id).eq('tipo', 'pedido_compra').order('created_at', { ascending: false });
    const rows = data || [];
    let urls = {};
    if (rows.length && typeof CRM_ARQ_BUCKET !== 'undefined') {
      const r = await supabaseClient.storage.from(CRM_ARQ_BUCKET).createSignedUrls(rows.map((x) => x.storage_path), 3600);
      (r.data || []).forEach((u, i) => { if (u && u.signedUrl) urls[rows[i].storage_path] = u.signedUrl; });
    }
    const alvo = document.querySelector('#vfin-ficha .vfin-pedidos'); if (!alvo) return;
    alvo.innerHTML = rows.map((x) => `<a class="vfin-pedido" href="${esc(urls[x.storage_path] || '#')}" target="_blank" rel="noopener">${ic('file-text')}<span>${esc(x.nome_original || 'Pedido')}</span></a>`).join('')
      + `<label class="vfin-pedido add"><input type="file" accept="${ACEITA}" onchange="uiV2Fin.anexarDaFicha('${esc(v.id)}', this)">${ic('paperclip')}<span>${rows.length ? 'Anexar outro pedido' : 'Anexar o pedido'}</span></label>`;
    icons();
  }
  async function anexarDaFicha(id, inp) {
    const v = VEN.rows.find((x) => x.id === id); const file = inp && inp.files && inp.files[0];
    if (!v || !file) return;
    const lbl = inp.parentElement; if (lbl) lbl.classList.add('enviando');
    await anexarPedido(v, file, v.oc && v.oc.fornecedor);
  }

  async function chegou(id) {
    const v = VEN.rows.find((x) => x.id === id); if (!v || !v.oc) return;
    if (!await Dialogo.confirmar(`Confirmar que o kit de ${v.cli} chegou?`)) return;
    try { await window.finRpc('set_fin_oc_status', { p_id: v.oc.id, p_status: 'entregue' }); } catch (_) { return; }
    if (window.finToast) finToast('Kit entregue', 'ok');
    await depoisDaAcao(document.getElementById('vfin-ficha') ? id : null);
  }
  // marcou "chegou" sem querer: volta para Comprado (a data de entrega é apagada)
  async function naoChegou(id) {
    const v = VEN.rows.find((x) => x.id === id); if (!v || !v.oc) return;
    if (!await Dialogo.confirmar(`Desfazer a entrega do kit de ${v.cli}? Ele volta para "Comprado".`)) return;
    try { await window.finRpc('set_fin_oc_status', { p_id: v.oc.id, p_status: 'comprado' }); } catch (_) { return; }
    if (window.finToast) finToast('Entrega desfeita: kit voltou para Comprado', 'ok');
    await depoisDaAcao(document.getElementById('vfin-ficha') ? id : null);
  }
  async function comAcao(comId, status) {
    try { await window.finRpc('set_fin_comissao_status', { p_id: comId, p_status: status }); } catch (_) { return; }
    if (window.finToast) finToast(status === 'pago' ? 'Comissão paga' : 'Comissão liberada', 'ok');
    const v = VEN.rows.find((x) => x.com && x.com.id === comId);
    await depoisDaAcao(v && document.getElementById('vfin-ficha') ? v.id : null);
  }

  // ==================== A PAGAR (compra dos kits + comissões) ====================
  // eq = contas das equipes de instalação (obra concluída → obra_pag_equipe); null = banco sem a migration
  // om = custos das propostas de O&M aprovadas (om_proposta_custos); null = banco sem a migration
  const PAG = { com: [], eq: null, om: null, pr: null }; // pr = prêmios do mês (null = banco sem a migration)
  const pagEstado = () => (state.finPagV2 = state.finPagV2 || { cmp: 'todos', com: 'todos', eq: 'aberto', om: 'aberto' });
  const pagSub = () => {
    const s = state.finSub && state.finSub.apagar;
    if (s === 'comissoes') return 'comissoes';
    if (s === 'equipes' && PAG.eq) return 'equipes';
    if (s === 'om' && PAG.om && PAG.om.length) return 'om';
    if (s === 'premios' && PAG.pr) return 'premios';
    return 'compras';
  };
  // custos do O&M: a lista não pode derrubar a tela (sem a função no banco, o segmento some)
  async function carregarOmCustos() {
    try {
      const { data, error } = await supabaseClient.rpc('list_fin_om_custos', window.finArgsEscopo ? window.finArgsEscopo('list_fin_om_custos') : {});
      if (error) throw error;
      PAG.om = Array.isArray(data) ? data : [];
    } catch (e) {
      if (!/list_fin_om_custos|PGRST202|42883/i.test(String((e && (e.message || e.code)) || ''))) console.warn('[ui-v2-fin] custos do O&M', e);
      PAG.om = null;
    }
    return PAG.om;
  }
  const omCusAbertos = () => (PAG.om || []).filter((c) => c.status !== 'pago');
  const omCusVal = (c) => Number(c.status === 'pago' ? c.pago_valor : c.total) || 0;
  // custo de cada proposta (pago conta pelo valor pago)
  const omCustoPorProposta = () => { const m = {}; (PAG.om || []).forEach((c) => { m[c.proposta_id] = (m[c.proposta_id] || 0) + omCusVal(c); }); return m; };
  // A receber: "líquido R$ …" embaixo do título de O&M que tem custos lançados
  const omLiqTxt = (t) => {
    if (!ehOM(t) || !t.om_proposta_id || !PAG.om) return '';
    const c = omCustoPorProposta()[t.om_proposta_id];
    return c ? ` · <span class="vfin-om-liqtx" title="Valor ${brl(t.valor)} − custos ${brl(c)}">líquido ${brl((Number(t.valor) || 0) - c)}</span>` : '';
  };
  // a lista das equipes não pode derrubar a tela: sem a função no banco, o segmento some
  async function carregarEquipesPag() {
    try {
      const { data, error } = await supabaseClient.rpc('list_obra_pag_equipe', window.finArgsEscopo ? window.finArgsEscopo('list_obra_pag_equipe') : {});
      if (error) throw error;
      PAG.eq = Array.isArray(data) ? data : [];
    } catch (e) {
      if (!/list_obra_pag_equipe|PGRST202|42883/i.test(String((e && (e.message || e.code)) || ''))) console.warn('[ui-v2-fin] equipes', e);
      PAG.eq = null;
    }
    return PAG.eq;
  }
  const eqAbertos = () => (PAG.eq || []).filter((p) => p.status !== 'pago');
  async function renderAPagar(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'fin-apagar';
    setPageMeta('fin:apagar', 'A pagar', 'Carregando…');
    container.innerHTML = `<div class="vfin-pag"><div class="v2-card v2-empty">Carregando…</div></div>`;
    await pintarAPagar(true);
  }
  async function pintarAPagar(buscar = true) {
    if (buscar) {
      const [, com] = await Promise.all([carregarVendas(), window.finRpc('list_fin_comissoes', { p_filter: 'todos' }).catch(() => null), carregarEquipesPag(), carregarOmCustos(), carregarPremios()]);
      if (com) { PAG.com = com; window.finUsarComissoes(com); }
    }
    if (!naTela('apagar', '.vfin-pag')) return;
    const b = box(), wrap = b.querySelector('.vfin-pag');
    const aComprar = VEN.rows.filter((v) => v.kitSt === 'a_comprar');
    const comAP = PAG.com.filter((x) => x.st !== 'pago');
    const eqAP = eqAbertos();
    const semCusto = aComprar.filter((v) => v.custo_kit == null).length;
    const omAP = omCusAbertos(), temOm = !!(PAG.om && PAG.om.length);
    setPageMeta('fin:apagar', 'A pagar', `${plural(aComprar.length, 'kit a comprar', 'kits a comprar')} · ${curto(comAP.reduce((s, x) => s + (Number(x.valor) || 0), 0))} em comissões${PAG.eq ? ` · ${curto(eqAP.reduce((s, p) => s + (Number(p.total) || 0), 0))} para equipes` : ''}${omAP.length ? ` · ${curto(omAP.reduce((s, c) => s + (Number(c.total) || 0), 0))} de O&amp;M` : ''}`);
    const sub = pagSub();
    const seg = (id, lbl, icone, n) => `<button class="${sub === id ? 'on' : ''}" onclick="uiV2Fin.pagSeg('${id}')">${ic(icone)}${lbl}<em>${n}</em></button>`;
    // O&M só aparece quando tem custo lançado (e sempre por último: não rouba lugar das vendas)
    wrap.innerHTML = `<div class="v2-seg vfin-seg">${seg('compras', 'Compra dos kits', 'package', aComprar.length)}${seg('comissoes', 'Comissões', 'hand-coins', comAP.length)}${PAG.eq ? seg('equipes', 'Equipes', 'hard-hat', eqAP.length) : ''}${PAG.pr ? seg('premios', 'Prêmios', 'trophy', PAG.pr.vendedores.filter((p) => prTemRegra(p) && !p.pago && (!PAG.pr.fechado || premioCalc(p.vendido, prFaixas(p), p.meta).tot > 0)).length) : ''}${temOm ? seg('om', 'O&amp;M', 'wrench', omAP.length) : ''}</div>
      <div class="vfin-pag-body"></div>`;
    // celular: a barra rola de lado; mostra a aba escolhida
    const sg = wrap.querySelector('.vfin-seg'), on = sg && sg.querySelector('button.on');
    if (on && sg.scrollWidth > sg.clientWidth) sg.scrollLeft = Math.max(0, on.offsetLeft - sg.offsetLeft - 8);
    pintarPagSub(sub, semCusto);
  }
  function pintarPagSub(sub, semCusto) {
    if (sub === 'compras') pintarCompras(semCusto); else if (sub === 'equipes') pintarEquipes(); else if (sub === 'om') pintarOmCustos(); else if (sub === 'premios') pintarPremios(); else pintarComissoes();
  }

  // ---- equipes de instalação: cada obra concluída de equipe que recebe por obra ----
  const ini2 = (nome) => esc(String(nome || '?').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase());
  function eqSituacao(p) {
    if (p.status === 'pago') return ['Pago ' + (p.pago_em ? dataBR(p.pago_em).slice(0, 5) : ''), 't-green'];
    const d = diasAte(p.vencimento);
    if (d == null) return ['A pagar', 't-blue'];
    if (d < 0) return [`Vencido há ${plural(-d, 'dia', 'dias')}`, 't-red'];
    if (d === 0) return ['Vence hoje', 't-orange'];
    if (d === 1) return ['Vence amanhã', 't-orange'];
    if (d <= 2) return [`Vence em ${d} dias`, 't-orange'];
    return ['Vence ' + dataBR(p.vencimento).slice(0, 5), 't-blue'];
  }
  const eqExtras = (p) => (Array.isArray(p.extras) ? p.extras : []);
  const eqExtraTotal = (p) => (Number(p.deslocamento) || 0) + eqExtras(p).reduce((s, x) => s + (Number(x.v) || 0), 0);
  const eqValor = (p) => Number(p.status === 'pago' ? p.pago_valor : p.total) || 0;
  function pintarEquipes() {
    const host = box().querySelector('.vfin-pag-body'); if (!host) return;
    const st = pagEstado(); st.eq = st.eq || 'aberto';
    const rows = PAG.eq || [];
    const venc = (p) => p.status !== 'pago' && diasAte(p.vencimento) != null && diasAte(p.vencimento) < 0;
    const mesAtual = hoje().toISOString().slice(0, 7);
    // um cartão por equipe com algo a pagar ou pago no mês
    const porEq = {};
    rows.forEach((p) => {
      const k = p.equipe_id || p.equipe_nome;
      const e = (porEq[k] = porEq[k] || { nome: p.equipe_nome, vm: p.equipe_valor_atual != null ? p.equipe_valor_atual : p.valor_modulo, aPagar: 0, venc: 0, pagoMes: 0, n: 0, ids: [] });
      if (p.status === 'pago') { if (String(p.pago_em || '').slice(0, 7) === mesAtual) e.pagoMes += Number(p.pago_valor) || 0; return; }
      e.aPagar += Number(p.total) || 0; e.n++; e.ids.push(p.id);
      if (venc(p)) e.venc += Number(p.total) || 0;
    });
    const cards = Object.entries(porEq).filter(([, e]) => e.n || e.pagoMes).sort((a, b) => b[1].aPagar - a[1].aPagar);
    const card = ([k, e]) => `<div class="v2-card vfin-vend">
        <div class="v2-who" style="margin-bottom:14px"><i class="v2-ini round">${ini2(e.nome)}</i><div><span class="v2-nm">${esc(e.nome)}</span><small>${brlC2(e.vm)}/módulo · ${plural(e.n, 'obra a pagar', 'obras a pagar')}</small></div></div>
        <div class="vfin-vt"><div><small>A pagar</small><b>${brl(e.aPagar)}</b></div><div><small>Vencido</small><b class="${e.venc ? 'r' : ''}">${brl(e.venc)}</b></div><div><small>Pago no mês</small><b class="g">${brl(e.pagoMes)}</b></div></div>
        <button class="v2-btn2" style="width:100%;justify-content:center;margin-top:14px" ${e.n ? '' : 'disabled'} onclick="uiV2Fin.eqPagar('${esc(e.ids.join(','))}')">${ic('check-check')}Pagar tudo de ${esc(e.nome)}</button>
      </div>`;
    const cnt = { aberto: rows.filter((p) => p.status !== 'pago').length, vencido: rows.filter(venc).length, pago: rows.filter((p) => p.status === 'pago').length, todos: rows.length };
    const lista = rows.filter((p) => st.eq === 'todos' || (st.eq === 'pago' ? p.status === 'pago' : st.eq === 'vencido' ? venc(p) : p.status !== 'pago'))
      .sort((a, b) => (a.status === 'pago') - (b.status === 'pago') || (a.status === 'pago' ? String(b.pago_em).localeCompare(String(a.pago_em)) : String(a.vencimento).localeCompare(String(b.vencimento))));
    const pill = (lbl, val) => `<button class="${st.eq === val ? 'on' : ''}" onclick="uiV2Fin.pagSet('eq','${val}')">${lbl}<em>${cnt[val] || 0}</em></button>`;
    const extrasTxt = (p) => [Number(p.deslocamento) ? 'deslocamento ' + brlC2(p.deslocamento) : '', ...eqExtras(p).map((x) => esc(x.d || 'Custo extra'))].filter(Boolean).join(' · ');
    host.innerHTML = `
      ${cards.length ? `<div class="vfin-vends">${cards.map(card).join('')}</div>` : ''}
      <div class="v2-pills">${pill('A pagar', 'aberto')}${pill('Vencidos', 'vencido')}${pill('Pagos', 'pago')}${pill('Todos', 'todos')}</div>
      ${lista.length ? `<div class="v2-card v2-lista" style="padding:14px 16px"><div class="v2-tscroll"><table class="v2-table">
        <thead><tr><th>Equipe e obra</th><th class="hide-m">Cálculo</th><th class="hide-m">Extras</th><th class="hide-m">Total</th><th class="hide-m">Situação</th><th></th></tr></thead>
        <tbody>${lista.map((p) => { const s = eqSituacao(p), id = esc(p.id), ext = eqExtraTotal(p); return `<tr>
          <td><div class="v2-who"><i class="v2-ini round">${ini2(p.equipe_nome)}</i><div style="min-width:0"><span class="v2-nmrow"><span class="v2-nm">${esc(p.equipe_nome)}</span><b class="v2-mval">${brlC2(eqValor(p))}</b></span><small>${esc(p.cliente_nome || '—')}${p.concluida_em ? ' · concluída ' + dataBR(p.concluida_em).slice(0, 5) : ''}</small>
            <span class="show-m v2-mline"><span class="v2-chip dot ${s[1]}">${esc(s[0])}</span><span class="v2-minfo" style="color:var(--v2-gray)">${p.modulos} × ${brlC2(p.valor_modulo)}${ext ? ' + ' + brlC2(ext) : ''}</span></span></div></div></td>
          <td class="hide-m vfin-nowrap">${p.modulos} × ${brlC2(p.valor_modulo)}<small class="vfin-s">${brlC2(p.modulos * p.valor_modulo)}</small></td>
          <td class="hide-m vfin-eq-ext">${ext ? brlC2(ext) : '<span class="muted">—</span>'}${ext ? `<small class="vfin-s">${extrasTxt(p)}</small>` : ''}</td>
          <td class="hide-m" style="font-weight:800">${brlC2(eqValor(p))}</td>
          <td class="hide-m"><span class="v2-chip dot ${s[1]}">${esc(s[0])}</span>${p.status === 'pago' && p.pago_forma ? `<small class="vfin-s">${esc(p.pago_forma)}</small>` : ''}</td>
          <td><div class="v2-acts">${p.comprovante_path ? `<button class="v2-sq" title="Ver comprovante" onclick="uiV2Fin.eqComprovante('${id}')">${ic('paperclip')}</button>` : ''}${p.status === 'pago'
            ? `<button class="v2-btn2" onclick="uiV2Fin.eqDesfazer('${id}')">${ic('undo-2')}<span class="hide-m">Desfazer</span></button>`
            : `<button class="v2-btnp vfin-acao" onclick="uiV2Fin.eqPagar('${id}')">${ic('check')}<span class="hide-m">Marcar pago</span></button>`}</div></td></tr>`; }).join('')}</tbody></table></div></div>`
        : `<div class="v2-card v2-empty">${rows.length ? 'Nada com esse filtro.' : 'Nenhuma conta de equipe ainda. Ela aparece aqui quando uma obra de equipe que recebe por obra é concluída (cadastro da equipe, na aba Obras).'}</div>`}`;
    icons();
  }
  // ==================== PRÊMIOS (17/12/2026) ====================
  // Prêmio progressivo dos vendedores CLT. Cada vendedor tem a sua regra (faixas
  // personalizadas, em R$ ou em % da meta do mês) que vale de um mês em diante.
  // Vendido = soma do valor do kit das vendas do mês (o mesmo número das Metas).
  // Mês em andamento = previsão; mês fechado = a pagar (grava a foto do cálculo).
  const PR_MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const prMesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
  const prMesNome = (iso, curto) => { const [a, m] = String(iso || '').split('-'); const n = PR_MESES[Number(m) - 1] || ''; return curto ? `${n.slice(0, 3)}/${a}` : `${n.charAt(0).toUpperCase() + n.slice(1)} de ${a}`; };
  const prMesSoma = (iso, n) => { const [a, m] = String(iso).split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
  const prPct = (v) => String(Math.round(Number(v) * 100) / 100).replace('.', ',');
  const PR_TIPOS = { exc: '% sobre o que passar', tot: '% sobre tudo', fixo: 'R$ fixo (bônus)' };
  const prEst = () => { const s = pagEstado(); s.prMes = s.prMes || prMesAtual(); return s; };
  async function carregarPremios() {
    const mes = prEst().prMes;
    try {
      const { data, error } = await supabaseClient.rpc('list_fin_premios', window.finArgsEscopo ? window.finArgsEscopo('list_fin_premios', { p_mes: mes }) : { p_mes: mes });
      if (error) throw error;
      PAG.pr = data && Array.isArray(data.vendedores) ? data : { mes, fechado: mes < prMesAtual(), vendedores: [] };
    } catch (e) {
      if (!/list_fin_premios|PGRST202|42883/i.test(String((e && (e.message || e.code)) || ''))) console.warn('[ui-v2-fin] prêmios', e);
      PAG.pr = null;
    }
    return PAG.pr;
  }
  // limite da faixa em R$ (faixa em % da meta sem meta no mês = não conta)
  const prLimRS = (x, meta) => (x.un === 'meta' ? (Number(meta) > 0 ? (Number(meta) * Number(x.lim)) / 100 : null) : Number(x.lim));
  const prRot = (x, meta) => (x.un === 'meta' ? `${prPct(x.lim)}% da meta${Number(meta) > 0 ? ` (${brl(prLimRS(x, meta))})` : ''}` : brl(x.lim));
  function premioCalc(vendido, faixas, meta) {
    vendido = Number(vendido) || 0;
    const fx = (Array.isArray(faixas) ? faixas : []).map((x) => ({ ...x, L: prLimRS(x, meta) })).filter((x) => x.L != null && Number.isFinite(x.L)).sort((a, b) => a.L - b.L);
    let tot = 0, melhorTot = null; const linhas = [];
    fx.forEach((x, k) => {
      if (vendido < x.L) return;
      const v = Number(x.v) || 0;
      if (x.tipo === 'fixo') { tot += v; linhas.push(`Bônus por bater ${prRot(x, meta)}: ${brl(v)}`); }
      else if (x.tipo === 'exc') {
        const prox = fx.slice(k + 1).find((y) => y.tipo === 'exc');
        const teto = prox ? Math.min(vendido, prox.L) : vendido;
        const base = Math.max(0, teto - x.L), p = r2((base * v) / 100);
        tot += p; linhas.push(`${prPct(v)}% sobre ${brl(base)} acima de ${prRot(x, meta)}: ${brl(p)}`);
      } else melhorTot = x;
    });
    if (melhorTot) { const p = r2((vendido * (Number(melhorTot.v) || 0)) / 100); tot += p; linhas.push(`${prPct(melhorTot.v)}% sobre tudo que vendeu (${brl(vendido)}): ${brl(p)}`); }
    return { tot: r2(tot), linhas, prox: fx.find((x) => vendido < x.L) || null, semMeta: !(Number(meta) > 0) && (faixas || []).some((x) => x.un === 'meta'), lims: fx.map((x) => x.L) };
  }
  const prFaixas = (p) => (p.regra && Array.isArray(p.regra.faixas) ? p.regra.faixas : []);
  const prTemRegra = (p) => prFaixas(p).length > 0;
  // pago: o cartão mostra a foto gravada no pagamento
  const prFoto = (p) => (p.pago ? { vendido: Number(p.pago.vendido) || 0, meta: p.pago.meta, faixas: p.pago.faixas || [] } : { vendido: Number(p.vendido) || 0, meta: p.meta, faixas: prFaixas(p) });
  const prAchar = (email) => ((PAG.pr && PAG.pr.vendedores) || []).find((p) => p.email === email);

  function pintarPremios() {
    const host = box().querySelector('.vfin-pag-body'); if (!host) return;
    const st = prEst(), pr = PAG.pr || { vendedores: [], fechado: false };
    const atual = prMesAtual();
    const opMes = []; for (let i = 0; i < 13; i++) { const m = prMesSoma(atual, -i); opMes.push(`<option value="${m}" ${m === st.prMes ? 'selected' : ''}>${prMesNome(m)}${i === 0 ? ' (atual)' : ''}</option>`); }
    // só quem foi colocado no prêmio; inativo some se não vendeu nem recebeu no mês
    const com = pr.vendedores.filter((p) => (prTemRegra(p) || p.pago) && (p.ativo || p.pago || Number(p.vendido) > 0));
    const sem = prDisponiveis();
    let total = 0, aPagar = 0;
    const cards = com.map((p) => {
      const f = prFoto(p), c = premioCalc(f.vendido, f.faixas, f.meta);
      const valor = p.pago ? Number(p.pago.valor) || 0 : c.tot;
      total += valor; if (pr.fechado && !p.pago) aPagar += c.tot;
      const meta = Number(f.meta) || 0, pct = meta > 0 ? Math.round((f.vendido / meta) * 100) : null;
      const max = Math.max(f.vendido, meta, ...c.lims, 1) * 1.12;
      const em = esc(p.email);
      const metaHtml = st.prMetaEd === p.email
        ? `<span>Meta de ${PR_MESES[Number(st.prMes.slice(5, 7)) - 1]}:</span><input id="vfin-pr-meta" type="text" inputmode="decimal" value="${meta ? esc(fmt2(meta)) : ''}" placeholder="Ex.: 60.000,00" autocomplete="off"><button class="v2-btnp" onclick="uiV2Fin.prMetaSalvar('${em}')">${ic('check')}Salvar meta</button><button class="v2-btn2" onclick="uiV2Fin.prMetaEd('')">Cancelar</button>`
        : meta ? `<span>Meta do mês: <b>${brl(meta)}</b></span><span class="v2-chip ${pct >= 100 ? 't-green' : 't-blue'}">${pct >= 100 ? 'Meta batida · ' : ''}${pct}% da meta</span>${p.pago ? '' : `<button class="v2-btn2 vfin-pr-mini" onclick="uiV2Fin.prMetaEd('${em}')">${ic('pencil')}Editar meta</button>`}`
          : `<span class="vfin-pr-aviso">${ic('triangle-alert')}Sem meta neste mês${c.semMeta ? ': as faixas em % da meta não contam' : ''}</span>${p.pago ? '' : `<button class="v2-btn2 vfin-pr-mini" onclick="uiV2Fin.prMetaEd('${em}')">${ic('target')}Definir meta</button>`}`;
      const dir = p.pago
        ? `<b class="g">${brl(p.pago.valor)}</b><small>pago em ${dataBR(p.pago.pago_em)}${p.pago.forma ? ' · ' + esc(p.pago.forma) : ''}</small>`
        : `<b class="${c.tot > 0 ? 'g' : ''}">${brl(c.tot)}</b><small>${pr.fechado ? (c.tot > 0 ? 'a pagar' : 'não atingiu nenhuma faixa') : c.prox ? `faltam ${brl(c.prox.L - f.vendido)} p/ próxima faixa` : c.lims.length ? 'faixa máxima' : ''}</small>`;
      const acoes = p.pago
        ? `<span class="v2-chip t-green">${ic('check')}Pago${p.pago.por ? ' por ' + esc(p.pago.por) : ''}</span>${Math.abs((Number(p.pago.valor) || 0) - (Number(p.pago.calculado) || 0)) > 0.009 ? `<small class="vfin-s">calculado ${brl(p.pago.calculado)}${p.pago.motivo ? ' · ' + esc(p.pago.motivo) : ''}</small>` : ''}<div class="v2-grow"></div><button class="v2-btn2" onclick="uiV2Fin.prDesfazer('${esc(p.pago.id)}')">${ic('undo-2')}Desfazer</button>`
        : `<button class="v2-btn2" onclick="uiV2Fin.prRegra('${em}')">${ic('sliders-horizontal')}Regra</button><div class="v2-grow"></div>${pr.fechado ? `<button class="v2-btnp vfin-acao" onclick="uiV2Fin.prPagar('${em}')">${ic('check')}Pagar ${brl(c.tot)}</button>` : '<small class="vfin-s">mês em andamento: paga depois que fechar</small>'}`;
      return `<div class="v2-card vfin-pr">
        <div class="vfin-pr-top"><i class="v2-ini round">${ini2(p.nome)}</i><div style="min-width:0"><span class="v2-nm">${esc(p.nome)}</span><small>Vendeu ${brl(f.vendido)}${p.pago ? '' : ` em ${plural(Number(p.vendas) || 0, 'venda', 'vendas')}`}${state.isAdmin && !finEscopoAtual() && p.unidade ? ' · ' + esc(p.unidade) : ''}${p.ativo ? '' : ' · inativo'}</small></div><div class="vfin-pr-val">${dir}</div></div>
        <div class="vfin-pr-meta">${metaHtml}</div>
        <div class="vfin-pr-trk"><i style="width:${Math.min(100, (f.vendido / max) * 100)}%"></i>${c.lims.map((L) => `<em style="left:${(L / max) * 100}%" title="Faixa: ${brl(L)}"></em>`).join('')}${meta ? `<u style="left:${(meta / max) * 100}%" title="Meta: ${brl(meta)}"></u>` : ''}</div>
        <div class="vfin-pr-det">${c.linhas.length ? c.linhas.map((l) => `<span>${l}</span>`).join('') : '<span>Ainda não chegou na primeira faixa.</span>'}</div>
        ${p.regra_futura && !p.pago ? `<small class="vfin-s">Regra nova a partir de ${prMesNome(p.regra_futura, true)}</small>` : ''}
        <div class="vfin-pr-acts">${acoes}</div></div>`;
    }).join('');
    host.innerHTML = `
      <div class="v2-toolbar vfin-pr-bar"><select class="vfin-pr-mes" onchange="uiV2Fin.prMes(this.value)">${opMes.join('')}</select>
        <span class="vfin-pr-st">${pr.fechado ? `${ic('lock')}Mês fechado: o prêmio de cada um fica a pagar` : `${ic('clock')}Mês em andamento: os valores são previsão até fechar`}</span>
        ${com.length ? '<span class="vfin-pr-leg"><i class="v"></i>vendido<i class="m"></i>meta<i class="f"></i>faixas do prêmio</span>' : ''}<div class="v2-grow"></div>
        ${sem.length ? `<button class="v2-btn2" onclick="uiV2Fin.prAdicionar()">${ic('user-plus')}Adicionar vendedor</button>` : ''}<span class="vfin-pr-tot">${pr.fechado ? `A pagar <b>${brl(aPagar)}</b> · total ` : 'Previsão '}<b>${brl(total)}</b></span></div>
      ${com.length ? `<div class="vfin-prs">${cards}</div>` : `<div class="v2-card v2-empty">Ninguém no prêmio ainda${sem.length ? '. Clique em "Adicionar vendedor" e monte a regra de quem recebe.' : '.'}</div>`}`;
    icons();
    const mi = document.getElementById('vfin-pr-meta'); if (mi) mi.focus();
  }
  // escopo do admin (Minha unidade / unidade escolhida); null = rede toda
  const finEscopoAtual = () => { const a = window.finArgsEscopo ? window.finArgsEscopo('list_fin_premios', {}) : {}; return a.p_franquia || null; };
  async function prRecarregar() { await carregarPremios(); if (naTela('apagar', '.vfin-pag')) pintarAPagar(false); }

  // quem pode entrar no prêmio: usuário ativo, ainda sem regra
  const prDisponiveis = () => ((PAG.pr && PAG.pr.vendedores) || []).filter((p) => p.ativo && !prTemRegra(p) && !p.pago);
  const PR_PAPEL = { vendedor: 'Vendedor', gestor: 'Gestor', admin: 'Admin', franqueado: 'Franqueado', parceiro: 'Parceiro' };
  function prAdicionar() {
    abrirDlg(`
      <header><div><small>Prêmio</small><h3>Adicionar vendedor</h3><span>Só usuários ativos. Escolha e monte a regra do prêmio dele.</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      <label class="vfin-campo"><span>Buscar</span><input id="vfin-pr-busca" type="text" autocomplete="off" placeholder="Nome ou e-mail" oninput="uiV2Fin.prAddBusca(this.value)"></label>
      <div class="vfin-pr-addl"></div>`);
    prAddLista('');
    const b = document.getElementById('vfin-pr-busca'); if (b && !ehCelularPr()) b.focus();
  }
  const ehCelularPr = () => window.matchMedia && window.matchMedia('(max-width: 760px)').matches;
  function prAddLista(q) {
    const host = document.querySelector('#vfin-dlg .vfin-pr-addl'); if (!host) return;
    const t = String(q || '').trim().toLowerCase();
    const ls = prDisponiveis().filter((p) => !t || String(p.nome).toLowerCase().includes(t) || String(p.email).includes(t));
    host.innerHTML = ls.length ? ls.map((p) => `<button class="vfin-pr-addi" onclick="uiV2Fin.prRegra('${esc(p.email)}')"><i class="v2-ini round">${ini2(p.nome)}</i><span><b>${esc(p.nome)}</b><small>${esc(PR_PAPEL[p.role] || p.role || '')}${state.isAdmin && !finEscopoAtual() && p.unidade ? ' · ' + esc(p.unidade) : ''}${Number(p.vendido) ? ' · vendeu ' + brl(p.vendido) + ' no mês' : ''}</small></span>${ic('chevron-right')}</button>`).join('')
      : '<div class="vfin-tc-vz">Ninguém com esse nome.</div>';
    icons();
  }

  // ---- editor da regra (janela) ----
  let PRE = null;
  function prRegra(email) {
    const p = prAchar(email); if (!p) return;
    const atual = prMesAtual(), st = prEst();
    PRE = { email, faixas: JSON.parse(JSON.stringify(prFaixas(p))), vig: st.prMes < atual ? atual : st.prMes, sim: null };
    if (!PRE.faixas.length) PRE.faixas.push({ un: Number(p.meta) > 0 ? 'meta' : 'rs', lim: Number(p.meta) > 0 ? 100 : 45000, tipo: 'exc', v: 2 });
    pintarRegra(true);
  }
  function pintarRegra(abrir) {
    const p = prAchar(PRE.email); if (!p) return;
    const atual = prMesAtual();
    const meses = []; for (let i = -1; i < 12; i++) { const m = prMesSoma(atual, i); meses.push(`<option value="${m}" ${m === PRE.vig ? 'selected' : ''}>${prMesNome(m)}</option>`); }
    const outros = ((PAG.pr && PAG.pr.vendedores) || []).filter((x) => x.email !== p.email && prTemRegra(x));
    const sim = PRE.sim != null ? PRE.sim : Number(p.vendido) || 0;
    const c = premioCalc(sim, PRE.faixas, p.meta);
    const maxSim = Math.max(150000, Math.ceil((Math.max(sim, ...PRE.faixas.map((x) => prLimRS(x, p.meta) || 0)) * 1.5) / 10000) * 10000);
    const linhas = PRE.faixas.map((x, k) => `<div class="vfin-pr-fx">
        <span class="t">${k + 1}ª faixa · ao bater</span>
        <input type="text" inputmode="decimal" value="${esc(x.un === 'meta' ? prPct(x.lim) : fmt2(x.lim))}" onchange="uiV2Fin.prFx(${k},'lim',this.value)" aria-label="Limite da faixa">
        <select onchange="uiV2Fin.prFx(${k},'un',this.value)" aria-label="Unidade do limite"><option value="rs" ${x.un === 'rs' ? 'selected' : ''}>R$ vendidos</option><option value="meta" ${x.un === 'meta' ? 'selected' : ''}>% da meta</option></select>
        <span class="t">ganha</span>
        <input type="text" inputmode="decimal" value="${esc(x.tipo === 'fixo' ? fmt2(x.v) : prPct(x.v))}" onchange="uiV2Fin.prFx(${k},'v',this.value)" aria-label="Valor da faixa">
        <select onchange="uiV2Fin.prFx(${k},'tipo',this.value)" aria-label="Tipo da faixa">${Object.entries(PR_TIPOS).map(([v, l]) => `<option value="${v}" ${x.tipo === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="v2-sq vfin-apagar" title="Tirar esta faixa" onclick="uiV2Fin.prFxTirar(${k})">${ic('trash-2')}</button></div>`).join('');
    const html = `
      <header><div><small>Regra do prêmio</small><h3>${esc(p.nome)}</h3><span>Base: valor das vendas registradas no mês${Number(p.meta) > 0 ? ` · meta de ${prMesNome(PAG.pr.mes, true)}: ${brl(p.meta)}` : ''}</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      <div class="vfin-rx-corpo">
        <label class="vfin-campo"><span>Vale a partir de</span><select id="vfin-pr-vig" onchange="uiV2Fin.prVig(this.value)">${meses.join('')}</select></label>
        ${p.regra ? `<small class="vfin-dica">Regra atual desde ${prMesNome(p.regra.vigencia, true)}${p.regra.por ? ', por ' + esc(p.regra.por) : ''}. Os meses antes de ${prMesNome(PRE.vig, true)} continuam com a regra antiga.</small>` : ''}
        <div class="vfin-pr-fxs">${linhas || '<div class="vfin-tc-vz">Sem faixas: este vendedor fica sem prêmio a partir desse mês.</div>'}</div>
        <div class="vfin-pr-fxacts"><button class="v2-btn2" onclick="uiV2Fin.prFxAdd()">${ic('plus')}Adicionar faixa</button>
          ${outros.length ? `<select onchange="uiV2Fin.prCopiar(this.value)"><option value="">Copiar regra de…</option>${outros.map((x) => `<option value="${esc(x.email)}">${esc(x.nome)}</option>`).join('')}</select>` : ''}</div>
        <div class="vfin-pr-sim"><div class="l"><span>Simular: se vender</span><input type="range" min="0" max="${maxSim}" step="500" value="${sim}" oninput="uiV2Fin.prSim(this.value)"><b>${brl(sim)}</b></div>
          <div>Prêmio: <b>${brl(c.tot)}</b>${c.semMeta ? ' · sem meta no mês, as faixas em % da meta não contam' : ''}</div>${c.linhas.length ? `<div class="d">${c.linhas.join('<br>')}</div>` : ''}</div>
      </div>
      <div class="vfin-dlg-acts"><button class="v2-btnp" id="vfin-pr-ok" onclick="uiV2Fin.prRegraSalvar()">${ic('check')}Salvar regra</button></div>`;
    const card = document.querySelector('#vfin-dlg .card.vfin-prw');
    if (abrir || !card) { abrirDlg(html); const cc = document.querySelector('#vfin-dlg .card'); if (cc) cc.classList.add('vfin-rx', 'vfin-prw'); }
    else { const corpo = card.querySelector('.vfin-rx-corpo'); const y = corpo ? corpo.scrollTop : 0; card.innerHTML = html; icons(); const c2 = card.querySelector('.vfin-rx-corpo'); if (c2) c2.scrollTop = y; }
  }
  function prSimAtualiza() {
    const p = prAchar(PRE.email); const card = document.querySelector('#vfin-dlg .vfin-pr-sim'); if (!p || !card) return;
    const c = premioCalc(PRE.sim, PRE.faixas, p.meta);
    card.querySelector('.l b').textContent = brl(PRE.sim);
    const resto = card.querySelectorAll(':scope > div');
    resto[1].innerHTML = `Prêmio: <b>${brl(c.tot)}</b>${c.semMeta ? ' · sem meta no mês, as faixas em % da meta não contam' : ''}`;
    let d = card.querySelector('.d'); if (!d) { d = document.createElement('div'); d.className = 'd'; card.appendChild(d); }
    d.innerHTML = c.linhas.join('<br>');
  }
  async function prRegraSalvar() {
    const p = prAchar(PRE.email); if (!p) return;
    const fx = PRE.faixas.map((x) => ({ un: x.un, lim: r2(x.lim), tipo: x.tipo, v: r2(x.v) }));
    if (fx.some((x) => !(x.lim >= 0) || !(x.v >= 0))) { finToast('Confira os números das faixas', 'warn'); return; }
    const btn = document.getElementById('vfin-pr-ok'); if (btn) btn.disabled = true;
    try { await window.finRpc('salvar_fin_premio_regra', { p_email: p.email, p_franquia: p.franquia_id, p_vigencia: PRE.vig, p_faixas: fx }); }
    catch (_) { if (btn) btn.disabled = false; return; }
    fecharDlg(); finToast(fx.length ? 'Regra do prêmio salva' : 'Prêmio desligado para este vendedor', 'ok');
    await prRecarregar();
  }

  // ---- pagar (mês fechado) ----
  function prPagar(email) {
    const p = prAchar(email); if (!p || !PAG.pr.fechado) return;
    const c = premioCalc(p.vendido, prFaixas(p), p.meta);
    const hj = hojeIso();
    abrirDlg(`
      <header><div><small>Pagar prêmio · ${esc(prMesNome(PAG.pr.mes))}</small><h3>${esc(p.nome)}</h3><span>Vendeu ${brl(p.vendido)}${Number(p.meta) ? ` · meta ${brl(p.meta)}` : ''}</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      <div class="vfin-res"><div><span>Calculado pela regra</span><b>${brl(c.tot)}</b></div></div>
      ${c.linhas.length ? `<div class="vfin-pr-det">${c.linhas.map((l) => `<span>${l}</span>`).join('')}</div>` : ''}
      <label class="vfin-campo"><span>Valor pago (R$)</span><input id="vfin-pr-valor" type="text" inputmode="decimal" value="${esc(fmt2(c.tot))}" autocomplete="off"></label>
      <label class="vfin-campo"><span>Motivo <em>só se o valor for diferente do calculado</em></span><input id="vfin-pr-motivo" type="text" maxlength="300" autocomplete="off" placeholder="Ex.: venda cancelada depois do fechamento"></label>
      <div class="vfin-grid2"><label class="vfin-campo"><span>Data do pagamento</span><input id="vfin-pr-data" type="date" value="${hj}" max="${hj}"></label>
        <label class="vfin-campo"><span>Forma</span><select id="vfin-pr-forma"><option>Folha de pagamento</option><option>Pix</option><option>Transferência</option><option>Dinheiro</option><option>Outra</option></select></label></div>
      <div class="vfin-dlg-acts"><button class="v2-btnp" id="vfin-pr-ok" onclick="uiV2Fin.prPagarOk('${esc(email)}')">${ic('check')}Confirmar pagamento</button></div>`);
  }
  async function prPagarOk(email) {
    const p = prAchar(email); if (!p) return;
    const fx = prFaixas(p), c = premioCalc(p.vendido, fx, p.meta);
    const valor = num2(tcVal('vfin-pr-valor')), motivo = tcVal('vfin-pr-motivo').trim(), data = tcVal('vfin-pr-data'), forma = tcVal('vfin-pr-forma');
    if (!(valor >= 0) || tcVal('vfin-pr-valor').trim() === '') { finToast('Informe o valor pago', 'warn'); return; }
    if (Math.abs(valor - c.tot) > 0.009 && !motivo) { finToast('O valor é diferente do calculado: diga o motivo', 'warn'); document.getElementById('vfin-pr-motivo').focus(); return; }
    if (!data || data > hojeIso()) { finToast(data ? 'A data do pagamento não pode ser no futuro' : 'Informe a data do pagamento', 'warn'); return; }
    const btn = document.getElementById('vfin-pr-ok'); if (btn) btn.disabled = true;
    try {
      await window.finRpc('pagar_fin_premio', { p_email: p.email, p_franquia: p.franquia_id, p_mes: PAG.pr.mes, p_vendido: Number(p.vendido) || 0,
        p_meta: Number(p.meta) > 0 ? Number(p.meta) : null, p_faixas: fx, p_calculado: c.tot, p_valor: valor, p_motivo: motivo || null, p_data: data, p_forma: forma });
    } catch (_) { if (btn) btn.disabled = false; return; }
    fecharDlg(); finToast('Prêmio pago', 'ok');
    await prRecarregar();
  }
  async function prDesfazer(id) {
    if (!await Dialogo.confirmar('Desfazer o pagamento deste prêmio? Ele volta a ficar a pagar.')) return;
    try { await window.finRpc('desfazer_fin_premio', { p_id: id }); } catch (_) { return; }
    finToast('Pagamento desfeito', 'ok');
    await prRecarregar();
  }
  async function prMetaSalvar(email) {
    const p = prAchar(email); if (!p) return;
    const v = num2(tcVal('vfin-pr-meta'));
    if (!p.franquia_id) { finToast('Vendedor sem unidade: defina a meta pelo Comercial', 'warn'); return; }
    try { await window.finRpc('salvar_fin_premio_meta', { p_email: p.email, p_franquia: p.franquia_id, p_mes: PAG.pr.mes, p_valor: v > 0 ? v : null }); } catch (_) { return; }
    prEst().prMetaEd = '';
    finToast(v > 0 ? 'Meta salva (vale também em Comercial › Metas)' : 'Meta tirada', 'ok');
    if (typeof window.fetchCrmMetas === 'function') window.fetchCrmMetas().catch(() => {});
    await prRecarregar();
  }

  // R$ com centavos (o valor da equipe é por módulo, centavo importa)
  const brlC2 = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  function eqPagar(idsTxt) {
    const ids = String(idsTxt || '').split(',').filter(Boolean);
    const ps = (PAG.eq || []).filter((p) => ids.includes(p.id) && p.status !== 'pago');
    if (!ps.length) return;
    const um = ps.length === 1 ? ps[0] : null;
    const total = ps.reduce((s, p) => s + (Number(p.total) || 0), 0);
    const hojeIso = hoje().toISOString().slice(0, 10);
    const det = um ? `${esc(um.cliente_nome || '')} · ${um.modulos} módulos × ${brlC2(um.valor_modulo)}${Number(um.deslocamento) ? ' + deslocamento ' + brlC2(um.deslocamento) : ''}${eqExtras(um).length ? ' + ' + eqExtras(um).map((x) => esc(x.d || 'extra') + ' ' + brlC2(x.v)).join(', ') : ''}`
      : `${plural(ps.length, 'obra', 'obras')}: ${ps.map((p) => esc(p.cliente_nome || '')).join(', ')}`;
    abrirDlg(`
      <header><div><small>Pagamento da equipe</small><h3>Pagar ${esc(ps[0].equipe_nome)}</h3><span>${det}</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      ${um ? `<label class="vfin-campo"><span>Valor pago (R$)</span><input id="vfin-eq-valor" type="number" step="0.01" min="0" inputmode="decimal" value="${Math.round(Number(um.total) * 100) / 100}"></label>`
        : `<div class="vfin-eq-soma"><span>Total</span><b>${brlC2(total)}</b></div>`}
      <label class="vfin-campo"><span>Data do pagamento</span><input id="vfin-eq-data" type="date" value="${hojeIso}" max="${hojeIso}"></label>
      <label class="vfin-campo"><span>Forma</span><select id="vfin-eq-forma"><option>Pix</option><option>Transferência</option><option>Dinheiro</option><option>Boleto</option><option>Outra</option></select></label>
      ${um ? `<label class="vfin-campo"><span>Comprovante <em>opcional</em></span>
        <span class="vfin-anexo"><input id="vfin-eq-comp" type="file" accept="${ACEITA}" onchange="uiV2Fin.anexoNome(this, 'Anexar comprovante')">${ic('paperclip')}<span class="nm">Anexar comprovante</span></span></label>
        <small class="vfin-dica">Fica salvo também na aba Arquivos do cliente.</small>` : ''}
      <div class="vfin-dlg-acts"><button class="v2-btnp" id="vfin-eq-ok" onclick="uiV2Fin.eqPagarOk('${esc(ps.map((p) => p.id).join(','))}')">${ic('check')}Confirmar pagamento</button></div>`);
  }
  async function eqPagarOk(idsTxt) {
    const ids = String(idsTxt || '').split(',').filter(Boolean);
    const btn = document.getElementById('vfin-eq-ok'); if (btn) btn.disabled = true;
    const data = (document.getElementById('vfin-eq-data') || {}).value || hoje().toISOString().slice(0, 10);
    const forma = (document.getElementById('vfin-eq-forma') || {}).value || '';
    const vEl = document.getElementById('vfin-eq-valor');
    const valor = vEl ? parseFloat(String(vEl.value || '').replace(',', '.')) : null;
    if (vEl && !(valor > 0)) { if (window.finToast) finToast('Informe o valor pago', 'warn'); if (btn) btn.disabled = false; return; }
    const arq = ((document.getElementById('vfin-eq-comp') || {}).files || [])[0];
    try { await window.finRpc('obra_pag_equipe_pagar', { p_ids: ids, p_data: data, p_forma: forma, p_valor: vEl ? valor : null, p_obs: null }); }
    catch (_) { if (btn) btn.disabled = false; return; }
    fecharDlg();
    if (window.finToast) finToast(ids.length > 1 ? `${ids.length} pagamentos registrados` : 'Pagamento registrado', 'ok');
    if (arq && ids.length === 1) await eqAnexar(ids[0], arq);
    await recarregarEquipes();
  }
  async function eqAnexar(id, file) {
    const p = (PAG.eq || []).find((x) => x.id === id);
    if (!p || !p.cliente_id || typeof _crmArqUploadUm !== 'function') return;
    try {
      const { data: cli, error } = await supabaseClient.from('clientes').select('id, franquia_id').eq('id', p.cliente_id).maybeSingle();
      if (error || !cli) throw error || new Error('Cliente não encontrado');
      const row = await _crmArqUploadUm(cli, file, 'comprovante_equipe', null);
      await window.finRpc('obra_pag_equipe_comprovante', { p_id: id, p_arquivo: row.id });
      if (typeof _crmArqTimeline === 'function') _crmArqTimeline(cli, `Comprovante do pagamento da equipe (${p.equipe_nome}) anexado pelo Financeiro · ${file.name || 'arquivo'}`, { acao: 'anexado', tipo: 'comprovante_equipe', arquivos: [row.id] });
    } catch (e) {
      console.warn('[ui-v2-fin] comprovante da equipe', e);
      if (window.finToast) finToast('Pagamento registrado, mas o comprovante não foi anexado.', 'warn');
    }
  }
  async function eqDesfazer(id) {
    const p = (PAG.eq || []).find((x) => x.id === id); if (!p) return;
    if (!await Dialogo.confirmar(`Desfazer o pagamento de ${p.equipe_nome} (${p.cliente_nome || ''})? A conta volta para A pagar.`)) return;
    try { await window.finRpc('obra_pag_equipe_desfazer', { p_id: id }); } catch (_) { return; }
    if (window.finToast) finToast('Pagamento desfeito', 'ok');
    await recarregarEquipes();
  }
  async function eqComprovante(id) {
    const p = (PAG.eq || []).find((x) => x.id === id); if (!p || !p.comprovante_path || typeof CRM_ARQ_BUCKET === 'undefined') return;
    const w = window.open('', '_blank');
    const { data } = await supabaseClient.storage.from(CRM_ARQ_BUCKET).createSignedUrl(p.comprovante_path, 3600);
    if (data && data.signedUrl) { if (w) w.location = data.signedUrl; else window.location.href = data.signedUrl; }
    else { if (w) w.close(); if (window.finToast) finToast('Não deu para abrir o comprovante', 'warn'); }
  }
  async function recarregarEquipes() {
    await carregarEquipesPag();
    if (naTela('apagar', '.vfin-pag')) await pintarAPagar(false);
    else if (naTela('visao', '.vfin-visao')) renderContent();
  }

  // ---- custos do O&M: cada custo da proposta aprovada (material, mão de obra, deslocamento, outro) ----
  const TIPO_OM = { material: ['Material', 't-blue'], mao: ['Mão de obra', 't-orange'], desl: ['Deslocamento', 't-green'], outro: ['Outro', 't-gray'] };
  const tipoOm = (c) => TIPO_OM[c.tipo] || TIPO_OM.outro;
  const qtdOm = (c) => { const q = Number(c.qtd) || 0; return q === 1 && !c.un ? '' : `${q.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${c.un || ''} × ${brlC2(c.valor_unit)}`; };
  function pintarOmCustos() {
    const host = box().querySelector('.vfin-pag-body'); if (!host) return;
    const st = pagEstado(); st.om = st.om || 'aberto';
    const rows = PAG.om || [];
    const venc = (c) => c.status !== 'pago' && diasAte(c.vencimento) != null && diasAte(c.vencimento) < 0;
    // um cartão por proposta com custo a pagar: quanto falta, custos e o líquido que sobra
    const porProp = {};
    rows.forEach((c) => {
      const e = (porProp[c.proposta_id] = porProp[c.proposta_id] || { num: c.numero, cli: c.cliente_nome, serv: c.tipo_servico, valor: Number(c.valor_proposta) || 0, custo: 0, aPagar: 0, n: 0, ids: [] });
      e.custo += omCusVal(c);
      if (c.status !== 'pago') { e.aPagar += Number(c.total) || 0; e.n++; e.ids.push(c.id); }
    });
    const cards = Object.values(porProp).filter((e) => e.n).sort((a, b2) => b2.aPagar - a.aPagar);
    const card = (e) => `<div class="v2-card vfin-vend">
        <div class="v2-who" style="margin-bottom:14px"><i class="v2-ini round vfin-g">${ini2(e.cli)}</i><div style="min-width:0"><span class="v2-nm">${esc(e.cli || '—')}</span><small>${esc(e.num || '')} · ${esc(e.serv || 'O&M')}</small></div></div>
        <div class="vfin-vt"><div><small>A pagar</small><b>${brlC2(e.aPagar)}</b></div><div><small>Custos</small><b>${brlC2(e.custo)}</b></div><div><small>Líquido</small><b class="${e.valor - e.custo < 0 ? 'r' : 'g'}">${brlC2(e.valor - e.custo)}</b></div></div>
        <button class="v2-btn2" style="width:100%;justify-content:center;margin-top:14px" onclick="uiV2Fin.omPagar('${esc(e.ids.join(','))}')">${ic('check-check')}Pagar ${e.n > 1 ? 'os ' + e.n + ' custos' : 'o custo'} de ${esc(e.num || '')}</button>
      </div>`;
    const cnt = { aberto: rows.filter((c) => c.status !== 'pago').length, vencido: rows.filter(venc).length, pago: rows.filter((c) => c.status === 'pago').length, todos: rows.length };
    const lista = rows.filter((c) => st.om === 'todos' || (st.om === 'pago' ? c.status === 'pago' : st.om === 'vencido' ? venc(c) : c.status !== 'pago'))
      .sort((a, b2) => (a.status === 'pago') - (b2.status === 'pago') || (a.status === 'pago' ? String(b2.pago_em).localeCompare(String(a.pago_em)) : String(a.vencimento).localeCompare(String(b2.vencimento))) || String(a.numero).localeCompare(String(b2.numero)));
    const pill = (lbl, val) => `<button class="${st.om === val ? 'on' : ''}" onclick="uiV2Fin.pagSet('om','${val}')">${lbl}<em>${cnt[val] || 0}</em></button>`;
    host.innerHTML = `
      ${cards.length ? `<div class="vfin-vends">${cards.map(card).join('')}</div>` : ''}
      <div class="v2-pills">${pill('A pagar', 'aberto')}${pill('Vencidos', 'vencido')}${pill('Pagos', 'pago')}${pill('Todos', 'todos')}</div>
      ${lista.length ? `<div class="v2-card v2-lista" style="padding:14px 16px"><div class="v2-tscroll"><table class="v2-table">
        <thead><tr><th>Custo e proposta</th><th class="hide-m">Tipo</th><th class="hide-m">Vence</th><th class="hide-m">Valor</th><th class="hide-m">Situação</th><th></th></tr></thead>
        <tbody>${lista.map((c) => { const s = eqSituacao(c), id = esc(c.id), tp = tipoOm(c), q = qtdOm(c); return `<tr>
          <td><div class="v2-who"><i class="v2-ini round vfin-g">${ic('wrench')}</i><div style="min-width:0"><span class="v2-nmrow"><span class="v2-nm">${esc(c.nome)}</span><b class="v2-mval">${brlC2(omCusVal(c))}</b></span><small>${chipOM()}${esc(c.numero || '')} · ${esc(c.cliente_nome || '—')}${q ? ' · ' + esc(q) : ''}</small>
            <span class="show-m v2-mline"><span class="v2-chip dot ${s[1]}">${esc(s[0])}</span><span class="v2-chip ${tp[1]}">${tp[0]}</span></span></div></div></td>
          <td class="hide-m"><span class="v2-chip ${tp[1]}">${tp[0]}</span></td>
          <td class="hide-m vfin-nowrap">${c.vencimento ? dataBR(c.vencimento) : '—'}</td>
          <td class="hide-m" style="font-weight:800">${brlC2(omCusVal(c))}</td>
          <td class="hide-m"><span class="v2-chip dot ${s[1]}">${esc(s[0])}</span>${c.status === 'pago' && c.pago_forma ? `<small class="vfin-s">${esc(c.pago_forma)}</small>` : ''}</td>
          <td><div class="v2-acts">${c.status === 'pago'
            ? `<button class="v2-btn2" onclick="uiV2Fin.omDesfazer('${id}')">${ic('undo-2')}<span class="hide-m">Desfazer</span></button>`
            : `<button class="v2-btnp vfin-acao" onclick="uiV2Fin.omPagar('${id}')">${ic('check')}<span class="hide-m">Marcar pago</span></button>`}</div></td></tr>`; }).join('')}</tbody></table></div></div>`
        : `<div class="v2-card v2-empty">${rows.length ? 'Nada com esse filtro.' : 'Nenhum custo de O&M ainda. Eles entram aqui quando a proposta de O&M com custos lançados é aprovada.'}</div>`}`;
    icons();
  }
  function omPagar(idsTxt) {
    const ids = String(idsTxt || '').split(',').filter(Boolean);
    const cs = (PAG.om || []).filter((c) => ids.includes(c.id) && c.status !== 'pago');
    if (!cs.length) return;
    const um = cs.length === 1 ? cs[0] : null;
    const total = cs.reduce((s, c) => s + (Number(c.total) || 0), 0);
    const hojeIso = hoje().toISOString().slice(0, 10);
    const det = um ? `${esc(um.numero || '')} · ${esc(um.cliente_nome || '')}${qtdOm(um) ? ' · ' + esc(qtdOm(um)) : ''}`
      : `${esc([...new Set(cs.map((c) => c.numero))].join(', '))} · ${cs.map((c) => esc(c.nome)).join(', ')}`;
    abrirDlg(`
      <header><div><small>Custo do O&amp;M</small><h3>${um ? 'Pagar ' + esc(um.nome) : 'Pagar ' + cs.length + ' custos'}</h3><span>${det}</span></div><button class="v2-sq" title="Fechar" onclick="uiV2Fin.fecharDlg()">${ic('x')}</button></header>
      ${um ? `<label class="vfin-campo"><span>Valor pago (R$)</span><input id="vfin-om-valor" type="number" step="0.01" min="0" inputmode="decimal" value="${Math.round(Number(um.total) * 100) / 100}"></label>`
        : `<div class="vfin-eq-soma"><span>Total</span><b>${brlC2(total)}</b></div>`}
      <label class="vfin-campo"><span>Data do pagamento</span><input id="vfin-om-data" type="date" value="${hojeIso}" max="${hojeIso}"></label>
      <label class="vfin-campo"><span>Forma</span><select id="vfin-om-forma"><option>Pix</option><option>Transferência</option><option>Dinheiro</option><option>Cartão</option><option>Boleto</option><option>Outra</option></select></label>
      <div class="vfin-dlg-acts"><button class="v2-btnp" id="vfin-om-ok" onclick="uiV2Fin.omPagarOk('${esc(cs.map((c) => c.id).join(','))}')">${ic('check')}Confirmar pagamento</button></div>`);
  }
  async function omPagarOk(idsTxt) {
    const ids = String(idsTxt || '').split(',').filter(Boolean);
    const btn = document.getElementById('vfin-om-ok'); if (btn) btn.disabled = true;
    const data = (document.getElementById('vfin-om-data') || {}).value || hoje().toISOString().slice(0, 10);
    const forma = (document.getElementById('vfin-om-forma') || {}).value || '';
    const vEl = document.getElementById('vfin-om-valor');
    const valor = vEl ? parseFloat(String(vEl.value || '').replace(',', '.')) : null;
    if (vEl && !(valor >= 0)) { if (window.finToast) finToast('Informe o valor pago', 'warn'); if (btn) btn.disabled = false; return; }
    try { await window.finRpc('fin_om_custo_pagar', { p_ids: ids, p_data: data, p_forma: forma, p_valor: vEl ? valor : null, p_obs: null }); }
    catch (_) { if (btn) btn.disabled = false; return; }
    fecharDlg();
    if (window.finToast) finToast(ids.length > 1 ? `${ids.length} custos pagos` : 'Custo pago', 'ok');
    await recarregarOm();
  }
  async function omDesfazer(id) {
    const c = (PAG.om || []).find((x) => x.id === id); if (!c) return;
    if (!await Dialogo.confirmar(`Desfazer o pagamento de "${c.nome}" (${c.numero})? O custo volta para A pagar.`)) return;
    try { await window.finRpc('fin_om_custo_desfazer', { p_id: id }); } catch (_) { return; }
    if (window.finToast) finToast('Pagamento desfeito', 'ok');
    await recarregarOm();
  }
  async function recarregarOm() {
    await carregarOmCustos();
    if (naTela('apagar', '.vfin-pag')) await pintarAPagar(false);
    else if (naTela('visao', '.vfin-visao')) renderContent();
  }
  function pintarCompras() {
    const host = box().querySelector('.vfin-pag-body'); if (!host) return;
    const st = pagEstado();
    let base = VEN.rows;
    const foco = state.finFoco && state.finFoco.sub === 'ordemcompra' ? state.finFoco : null;
    if (foco) base = base.filter((v) => (foco.cliente_id ? v.cliente_id === foco.cliente_id : v.cli.toLowerCase() === String(foco.nome || '').toLowerCase()));
    const cnt = { todos: base.length }; base.forEach((v) => { cnt[v.kitSt] = (cnt[v.kitSt] || 0) + 1; });
    const lista = base.filter((v) => st.cmp === 'todos' || v.kitSt === st.cmp)
      .sort((x, y) => (x.kitSt !== 'a_comprar') - (y.kitSt !== 'a_comprar') || y.recebido - x.recebido || y.pago - x.pago);
    const pill = (lbl, val) => `<button class="${st.cmp === val ? 'on' : ''}" onclick="uiV2Fin.pagSet('cmp','${val}')">${lbl}<em>${cnt[val] || 0}</em></button>`;
    const pagou = (v) => (v.recebido ? '<span class="v2-chip dot t-green">Sim</span>' : v.pago > 0 ? '<span class="v2-chip dot t-blue">Em parte</span>' : '<span class="v2-chip dot t-gray">Ainda não</span>');
    host.innerHTML = `
      ${foco ? `<div class="v2-card vfin-foco">${ic('filter')}<span>Mostrando só <b>${esc(foco.nome || 'o cliente')}</b>, vindo da aba Vendas</span><div class="v2-grow"></div>
        <button class="v2-btn2" onclick="uiV2Fin.focoLimpar()">${ic('filter-x')}Ver todos</button><button class="v2-btn2" onclick="finFocoVoltar()">${ic('arrow-left')}Voltar para Vendas</button></div>` : ''}
      <div class="v2-pills">${pill('Todas', 'todos')}${pill('A comprar', 'a_comprar')}${pill('Compradas', 'comprado')}${pill('Entregues', 'entregue')}</div>
      ${lista.length ? `<div class="v2-card v2-lista" style="padding:14px 16px"><div class="v2-tscroll"><table class="v2-table">
        <thead><tr><th>Cliente e kit</th><th class="hide-m">Distribuidora</th><th class="hide-m">Custo do kit</th><th class="hide-m">Cliente pagou?</th><th class="hide-m">Situação</th><th></th></tr></thead>
        <tbody>${lista.map((v) => {
          const s = KIT_ST[v.kitSt], prio = v.kitSt === 'a_comprar' && v.recebido, id = esc(v.id);
          const custo = v.comprado ? brl(v.custo_kit) : v.custo_kit != null ? `${brl(v.custo_kit)}<small class="vfin-s">estimado</small>` : '<span class="vfin-mg sem">—</span>';
          const forn = v.oc && v.oc.fornecedor ? esc(v.oc.fornecedor) : '<span class="muted">—</span>';
          const acao = v.kitSt === 'a_comprar' ? `<button class="v2-btnp vfin-acao" onclick="event.stopPropagation(); uiV2Fin.compra('${id}')">${ic('shopping-cart')}<span class="hide-m">Registrar compra</span></button>`
            : v.kitSt === 'comprado' ? `<button class="v2-btn2" onclick="event.stopPropagation(); uiV2Fin.chegou('${id}')">${ic('truck')}<span class="hide-m">Chegou</span></button>` : '';
          return `<tr onclick="uiV2Fin.ficha('${id}')">
            <td><div class="v2-who">${avatar(v.cli)}<div style="min-width:0"><span class="v2-nmrow"><span class="v2-nm">${esc(v.cli)}</span>${v.custo_kit != null ? `<b class="v2-mval">${curto(v.custo_kit)}</b>` : ''}</span><small class="vfin-kit">${esc(v.kit)}</small>${prio ? `<small class="vfin-aviso o">${ic('triangle-alert')}Cliente já pagou: comprar</small>` : ''}<span class="show-m v2-mline"><span class="v2-chip dot ${s[1]}">${s[0]}</span></span></div></div></td>
            <td class="hide-m">${forn}</td>
            <td class="hide-m" style="font-weight:800">${custo}</td>
            <td class="hide-m">${pagou(v)}</td>
            <td class="hide-m"><span class="v2-chip dot ${s[1]}">${v.kitSt === 'a_comprar' && v.oc ? 'Orçamento' : s[0]}</span></td>
            <td><div class="v2-acts">${acao}</div></td></tr>`;
        }).join('')}</tbody></table></div></div>`
        : `<div class="v2-card v2-empty">${VEN.rows.length ? 'Nenhuma compra com esse filtro.' : 'Nenhuma venda ainda.'}</div>`}`;
    icons();
  }
  function pintarComissoes() {
    const host = box().querySelector('.vfin-pag-body'); if (!host) return;
    const st = pagEstado(), rows = PAG.com.map((x) => ({ ...x, vend: nomeVend(x.vendedor) }));
    // cartões só de quem tem algo a receber (a liberar ou liberado), maior valor primeiro
    const porVend = {};
    rows.forEach((x) => { const p = (porVend[x.vend] = porVend[x.vend] || { n: 0, liberar: 0, liberado: 0, pago: 0, ids: [] }); p.n++; p[x.st] = (p[x.st] || 0) + (Number(x.valor) || 0); if (x.st === 'liberado') p.ids.push(x.id); });
    const cards = Object.entries(porVend).filter(([, p]) => p.liberar + p.liberado > 0).sort((a, b) => (b[1].liberar + b[1].liberado) - (a[1].liberar + a[1].liberado));
    const card = ([nome, p]) => `<div class="v2-card vfin-vend">
        <div class="v2-who" style="margin-bottom:14px"><i class="v2-ini round">${esc(nome.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</i><div><span class="v2-nm">${esc(nome)}</span><small>${plural(p.n, 'venda', 'vendas')}</small></div></div>
        <div class="vfin-vt"><div><small>A liberar</small><b>${brl(p.liberar)}</b></div><div><small>Liberada</small><b>${brl(p.liberado)}</b></div><div><small>Paga</small><b class="g">${brl(p.pago)}</b></div></div>
        <button class="v2-btn2" style="width:100%;justify-content:center;margin-top:14px" ${p.liberado ? '' : 'disabled'} onclick="uiV2Fin.pagarLiberadas('${esc(nome)}')">${ic('check-check')}Pagar o que está liberado</button>
      </div>`;
    const cnt = { todos: rows.length }; rows.forEach((x) => { cnt[x.st] = (cnt[x.st] || 0) + 1; });
    const lista = rows.filter((x) => st.com === 'todos' || x.st === st.com);
    const pill = (lbl, val) => `<button class="${st.com === val ? 'on' : ''}" onclick="uiV2Fin.pagSet('com','${val}')">${lbl}<em>${cnt[val] || 0}</em></button>`;
    const acts = (x) => x.st === 'pago' ? '' : `${x.st === 'liberar' ? `<button class="v2-btn2" onclick="event.stopPropagation(); finComLiberar('${esc(x.id)}')">${ic('unlock')}Liberar</button>` : `<button class="v2-btnp vfin-acao" onclick="event.stopPropagation(); finComPagar('${esc(x.id)}')">${ic('check')}<span class="hide-m">Marcar paga</span></button>`}<button class="v2-sq hide-m" title="Ajustar %" onclick="event.stopPropagation(); finComAjustar('${esc(x.id)}', ${Number(x.pct) || 0})">${ic('percent')}</button>`;
    host.innerHTML = `
      ${cards.length ? `<div class="vfin-vends">${cards.map(card).join('')}</div>` : ''}
      <div class="v2-pills">${pill('Todas', 'todos')}${pill('A liberar', 'liberar')}${pill('Liberadas', 'liberado')}${pill('Pagas', 'pago')}</div>
      ${lista.length ? `<div class="v2-card v2-lista" style="padding:14px 16px"><div class="v2-tscroll"><table class="v2-table">
        <thead><tr><th>Vendedor e cliente</th><th class="hide-m">Venda</th><th class="hide-m">%</th><th class="hide-m">Comissão</th><th class="hide-m">Situação</th><th></th></tr></thead>
        <tbody>${lista.map((x) => { const s = COM_ST[x.st] || [x.st, 't-gray']; return `<tr>
          <td><div class="v2-who"><i class="v2-ini round">${esc(x.vend.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</i><div style="min-width:0"><span class="v2-nmrow"><span class="v2-nm">${esc(x.vend)}</span><b class="v2-mval">${brl(x.valor)}</b></span><small>${x.carregador ? chipCar() : ''}${esc(x.cliente)}</small><span class="show-m v2-mline"><span class="v2-chip dot ${s[1]}">${s[0]}</span><span class="v2-minfo" style="color:var(--v2-gray)">${pct(Number(x.pct))} de ${curto(x.base)}</span></span></div></div></td>
          <td class="hide-m muted">${brl(x.base)}</td><td class="hide-m muted">${pct(Number(x.pct))}</td>
          <td class="hide-m" style="font-weight:800">${brl(x.valor)}</td>
          <td class="hide-m"><span class="v2-chip dot ${s[1]}">${s[0]}</span></td>
          <td><div class="v2-acts">${acts(x)}</div></td></tr>`; }).join('')}</tbody></table></div></div>`
        : `<div class="v2-card v2-empty">${rows.length ? 'Nenhuma comissão com esse filtro.' : 'Nenhuma comissão ainda.'}</div>`}`;
    icons();
  }
  async function pagarLiberadas(nome) {
    const ids = PAG.com.filter((x) => nomeVend(x.vendedor) === nome && x.st === 'liberado');
    if (!ids.length) return;
    const total = ids.reduce((s, x) => s + (Number(x.valor) || 0), 0);
    if (!await Dialogo.confirmar(`Marcar como pagas ${plural(ids.length, 'comissão', 'comissões')} de ${nome} (${brl(total)})?`)) return;
    try { for (const x of ids) await window.finRpc('set_fin_comissao_status', { p_id: x.id, p_status: 'pago' }); } catch (_) { /* o erro já apareceu */ }
    if (window.finToast) finToast('Comissões pagas', 'ok');
    await depoisDaAcao(null);
  }
  function pagAberta() { return naTela('apagar', '.vfin-pag'); }

  // ==================== VISÃO GERAL ====================
  const FAT_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  async function renderVisao(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'fin-visao';
    const mes = hoje().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    setPageMeta('fin:visao', 'Financeiro', `${mes.charAt(0).toUpperCase() + mes.slice(1)} · o que entra, o que falta receber e o que pagar`);
    container.innerHTML = `<div class="vfin-visao"><div class="v2-card v2-empty">Carregando o resumo…</div></div>`;
    const rpc = (n, a) => window.finRpc(n, a).catch(() => null);
    const [k, ag, serie, tits, com] = await Promise.all([
      rpc('get_fin_kpis_overview'), rpc('get_fin_aging'), rpc('get_fin_faturamento_series', { p_months: 24 }),
      rpc('list_fin_titulos', { p_filter: 'todos' }), rpc('list_fin_comissoes', { p_filter: 'todos' }), carregarVendas(), carregarParcelamentos(), carregarEquipesPag(), carregarOmCustos(),
    ]);
    if (tits) { REC.rows = tits; window.finUsarTitulos(tits); } // "Receber" do quadro abre a janela de baixa
    if (!naTela('visao', '.vfin-visao')) return;
    pintarVisao(container.querySelector('.vfin-visao'), { k: k || {}, ag: ag || {}, serie: serie || {}, tits: tits || [], com: com || [] });
  }
  function pintarVisao(wrap, { k, ag, serie, tits, com }) {
    const vs = VEN.rows;
    const soma = (a, f) => a.reduce((s, x) => s + (Number(f(x)) || 0), 0);
    // o que falta receber, título por título e parcela por parcela (título parcelado aparece pelas parcelas)
    const itens = [
      ...tits.filter((t) => t.st !== 'pago' && !planoDoTitulo(t.id, t.cli)).map((t) => ({ tipo: 'tit', id: t.id, cli: t.cli, desc: descricao(t), venc: t.venc_iso, valor: Number(t.saldo) || 0, om: ehOM(t), car: ehCar(t) })),
      ...PARC.rows.filter((p) => p.situ !== 'quitado').flatMap((p) => p.abertas.map((x) => ({ tipo: 'parc', id: x.id, cli: p.cli, desc: ordinal(x.numero) + ' de ' + p.n + ' parcelas', venc: x.venc, valor: x.valor }))),
    ].filter((i) => i.venc).sort((a, b2) => a.venc.localeCompare(b2.venc));
    // O&M fica fora das linhas das vendas: ganha uma linha só, sempre a última
    const vencidos = itens.filter((i) => !i.om && diasAte(i.venc) < 0);
    const semana = itens.filter((i) => !i.om && diasAte(i.venc) >= 0 && diasAte(i.venc) <= 7);
    const omAtras = itens.filter((i) => i.om && diasAte(i.venc) < 0);
    const omLogo = itens.filter((i) => i.om && diasAte(i.venc) >= 0 && diasAte(i.venc) <= 7);
    const omLinha = omAtras.length ? omAtras : omLogo;
    const comprar = vs.filter((v) => v.etapa === 2);
    const liberadas = com.filter((x) => x.st === 'liberado');
    const aLiberar = com.filter((x) => x.st === 'liberar');
    const nomes = (a, f) => { const n = [...new Set(a.map(f))]; return n.slice(0, 3).join(' · ') + (n.length > 3 ? ` e mais ${n.length - 3}` : ''); };
    // equipes de instalação: vencido (até pagar) e vencendo em até 2 dias
    const eqAb = eqAbertos();
    const eqVenc = eqAb.filter((p) => diasAte(p.vencimento) != null && diasAte(p.vencimento) < 0);
    const eqLogo = eqAb.filter((p) => { const d = diasAte(p.vencimento); return d != null && d >= 0 && d <= 2; });
    const eqTxt = (a) => a.map((p) => `${p.equipe_nome} (${p.cliente_nome || 'obra'})`);
    const need = [
      vencidos.length && { tom: 'r', icon: 'triangle-alert', t: vencidos.length + (vencidos.length === 1 ? ' recebimento atrasado' : ' recebimentos atrasados') + (vencidos.some((i) => i.tipo === 'parc') ? ' (títulos e parcelas)' : ''), s: nomes(vencidos, (x) => x.cli), v: soma(vencidos, (x) => x.valor), btn: 'Cobrar', run: vencidos.every((i) => i.tipo === 'parc') ? "uiV2Fin.irParc('atrasado')" : "uiV2Fin.irRec('vencido')" },
      eqVenc.length && { tom: 'r', icon: 'hard-hat', t: `${plural(eqVenc.length, 'pagamento de equipe vencido', 'pagamentos de equipe vencidos')}`, s: nomes(eqVenc, (p) => eqTxt([p])[0]), v: soma(eqVenc, (p) => p.total), btn: 'Pagar', run: "uiV2Fin.irPag('equipes','vencido')" },
      eqLogo.length && { tom: 'o', icon: 'hard-hat', t: `${plural(eqLogo.length, 'pagamento de equipe vence', 'pagamentos de equipe vencem')} ${eqLogo.every((p) => diasAte(p.vencimento) === 0) ? 'hoje' : 'nos próximos 2 dias'}`, s: nomes(eqLogo, (p) => eqTxt([p])[0]), v: soma(eqLogo, (p) => p.total), btn: 'Pagar', run: "uiV2Fin.irPag('equipes','aberto')" },
      comprar.length && { tom: 'o', icon: 'shopping-cart', t: `${plural(comprar.length, 'kit', 'kits')} para comprar (cliente já pagou)`, s: nomes(comprar, (x) => x.cli), v: soma(comprar, (x) => x.custo_kit), btn: 'Comprar', run: "uiV2Fin.irPag('compras')" },
      semana.length && { tom: 'o', icon: 'calendar-clock', t: `${semana.length} ${semana.length === 1 ? 'vence' : 'vencem'} nos próximos 7 dias`, s: nomes(semana, (x) => x.cli), v: soma(semana, (x) => x.valor), btn: 'Ver', run: "uiV2Fin.verProximos()" },
      liberadas.length && { tom: 'b', icon: 'hand-coins', t: `${plural(liberadas.length, 'comissão liberada', 'comissões liberadas')} para pagar`, s: nomes(liberadas, (x) => nomeVend(x.vendedor)), v: soma(liberadas, (x) => x.valor), btn: 'Pagar', run: "uiV2Fin.irPag('comissoes','liberado')" },
      aLiberar.length && { tom: 'b', icon: 'unlock', t: `${plural(aLiberar.length, 'comissão esperando', 'comissões esperando')} liberação`, s: nomes(aLiberar, (x) => nomeVend(x.vendedor)), v: soma(aLiberar, (x) => x.valor), btn: 'Liberar', run: "uiV2Fin.irPag('comissoes','liberar')" },
      omLinha.length && { tom: 'g', icon: 'wrench', t: `O&amp;M: ${omAtras.length ? plural(omAtras.length, 'serviço atrasado', 'serviços atrasados') + ' para receber' : plural(omLogo.length, 'serviço vence', 'serviços vencem') + ' nos próximos 7 dias'}`, s: nomes(omLinha, (x) => x.cli), v: soma(omLinha, (x) => x.valor), btn: omAtras.length ? 'Cobrar' : 'Ver', run: `uiV2Fin.irRec('${omAtras.length ? 'vencido' : 'semana'}','om')` },
    ].filter(Boolean);
    const needCard = `<div class="v2-card vfin-need">
      <div class="v2-ch"><div><h3>Precisa de você</h3><small>${need.length ? 'Em ordem de urgência' : 'Nada pendente'}</small></div></div>
      ${need.length ? need.map((n) => `<div class="v2-lst click" onclick="${n.run}"><i class="v2-ini vfin-${n.tom}">${ic(n.icon)}</i><div class="tx"><b>${n.t}</b><small>${esc(n.s)}</small></div>${n.v ? `<span class="val hide-m">${brl(n.v)}</span>` : ''}<button class="v2-btn2" onclick="event.stopPropagation(); ${n.run}">${n.btn}${ic('arrow-right')}</button></div>`).join('') : '<div class="v2-empty">Tudo em dia 🎉</div>'}
    </div>`;

    const kpi = (o) => `<div class="v2-card v2-kpi ${o.hero ? 'hero' : ''}" onclick="${o.run}"><div class="h"><span>${o.label}</span><div class="ic" style="background:${o.cor}1F;color:${o.cor}">${ic(o.icon)}</div></div><div class="v">${o.v}</div><div class="foot"><span>${o.sub}</span></div></div>`;
    const kitsAC = vs.filter((v) => v.kitSt === 'a_comprar');
    const kitsVal = soma(kitsAC, (v) => v.custo_kit), kitsSem = kitsAC.filter((v) => v.custo_kit == null).length;
    const eqVal = soma(eqAb, (p) => p.total);
    const omCusAb = omCusAbertos(), omCusVal0 = soma(omCusAb, (c) => c.total);
    const aPagar = kitsVal + (Number(k.comissoes_a_pagar) || 0) + eqVal + omCusVal0;
    const omAb = tits.filter((t) => ehOM(t) && t.st !== 'pago');
    const omAbVal = soma(omAb, (t) => t.saldo), omVencVal = soma(omAb.filter((t) => t.st === 'vencido'), (t) => t.saldo);
    const carAb = tits.filter((t) => ehCar(t) && t.st !== 'pago');
    const carAbVal = soma(carAb, (t) => t.saldo), carVencVal = soma(carAb.filter((t) => t.st === 'vencido'), (t) => t.saldo);
    const deOM = (v, c) => (v > 0 ? ` · ${brl(v)} é O&amp;M` : '') + (c > 0 ? ` · ${brl(c)} é carregador` : '');
    const kpis = `<div class="v2-kpis">
      ${kpi({ hero: 1, label: 'A receber', v: curto(k.saldo_a_receber), icon: 'arrow-down-left', cor: '#008FD4', sub: plural(Number(k.titulos_abertos) || 0, 'título em aberto', 'títulos em aberto') + deOM(omAbVal, carAbVal), run: "uiV2Fin.irRec('todos')" })}
      ${kpi({ label: 'Recebido no mês', v: curto(k.recebido_mes), icon: 'circle-check', cor: '#1FA971', sub: 'baixas registradas neste mês', run: "uiV2Fin.irRec('pago')" })}
      ${kpi({ label: 'Vencido', v: curto(k.vencido), icon: 'triangle-alert', cor: '#D14343', sub: (Number(k.vencido_count) ? plural(Number(k.vencido_count), 'título em atraso', 'títulos em atraso') : 'nada em atraso') + deOM(omVencVal, carVencVal), run: "uiV2Fin.irRec('vencido')" })}
      ${kpi({ label: 'A pagar', v: curto(aPagar), icon: 'arrow-up-right', cor: '#FAA519', sub: `${plural(kitsAC.length, 'kit a comprar', 'kits a comprar')}${kitsSem ? ` (${kitsSem} sem custo)` : ''} + comissões${eqAb.length ? ' + equipes' : ''}${omCusAb.length ? ' + O&amp;M' : ''}`, run: "uiV2Fin.irPag('compras')" })}
    </div>`;

    const andamento = `<div class="v2-card"><div class="v2-ch"><div><h3>Andamento das vendas</h3><small>Cada venda anda sozinha conforme recebe, compra o kit e paga a comissão</small></div><button class="v2-btn2" onclick="uiV2Fin.irVendas()">Ver vendas${ic('arrow-right')}</button></div>${trilho(vs, null, 'uiV2Fin.irVendas')}</div>`;

    // faturamento: últimos 12 meses da série (os 'proj' últimos são previsão)
    const todos = (serie.valores || []).map((x) => Number(x) || 0);
    const proj = Number(serie.proj) || 0;
    const vals = todos.slice(-12), off = todos.length - vals.length;
    const endY = Number(serie.end_y) || hoje().getFullYear(), endM = Number(serie.end_m) || 0;
    const rotulo = (i) => { const back = todos.length - 1 - (off + i); const d = new Date(endY, endM - back, 1); return FAT_MES[d.getMonth()]; };
    const mx = Math.max(1, ...vals);
    const atual = vals.length - 1 - proj;
    const fat = `<div class="v2-card"><div class="v2-ch"><div><h3>Faturamento</h3><small>Últimos 12 meses${proj ? ' · os últimos são previsão (títulos a vencer)' : ''}</small></div><span class="v2-chip t-gray">${curto(vals.slice(0, vals.length - proj).reduce((a, b2) => a + b2, 0))} no período</span></div>
      ${vals.length ? `<div class="v2-bars">${vals.map((v, i) => `<div class="v2-bar ${i === atual ? 'last' : ''} ${i > atual ? 'vfin-proj' : ''}"><div class="b" data-v="${brlC(v)}${i > atual ? ' previsto' : ''}" style="height:${Math.max(3, (v / mx) * 100)}%"></div><span>${rotulo(i)}</span></div>`).join('')}</div>
      <div class="vfin-leg"><span><i class="f"></i>Mês atual</span><span><i></i>Meses anteriores</span>${proj ? '<span><i class="p"></i>Previsto</span>' : ''}</div>` : '<div class="v2-empty">Sem faturamento registrado ainda.</div>'}</div>`;

    // resultado: só das vendas com custo do kit conhecido
    const comCusto = vs.filter((v) => v.lucro != null), sem = vs.length - comCusto.length;
    const r = { rec: soma(comCusto, (v) => v.valor), kit: soma(comCusto, (v) => v.custo_kit), out: soma(comCusto, (v) => v.outros), imp: soma(comCusto, (v) => v.imposto), com: soma(comCusto, (v) => (v.com ? v.com.valor : 0)), roy: soma(comCusto, (v) => Number(v.royalties) + Number(v.deducoes || 0)), luc: soma(comCusto, (v) => v.lucro) };
    const lin = [['Vendido', r.rec], ['Custo dos kits', -r.kit], ...(r.out ? [['Outros custos', -r.out]] : []), ['Impostos', -r.imp], ['Comissões', -r.com], ['Royalties e fundo', -r.roy]];
    const agL = [['Vence em mais de 7 dias', ag.a_vencer_7mais, 'var(--v2-blue)'], ['Vence nos próximos 7 dias', ag.vence_7d, '#FAA519'], ['Vencido até 30 dias', ag.vencido_30d, '#E0723A'], ['Mais de 30 dias (inadimplente)', ag.inadimplente, '#D14343']].map((a) => [a[0], Number(a[1]) || 0, a[2]]);
    const agMx = Math.max(1, ...agL.map((a) => a[1]));
    const prox = itens.filter((i) => diasAte(i.venc) <= 15).slice(0, 7);
    const quandoItem = (i) => {
      const d = diasAte(i.venc);
      if (d < 0) return '<span class="v2-chip dot t-red">há ' + plural(-d, 'dia', 'dias') + '</span>';
      if (d === 0) return '<span class="v2-chip dot t-orange">hoje</span>';
      if (d <= 7) return '<span class="v2-chip dot t-orange">em ' + plural(d, 'dia', 'dias') + '</span>';
      return '<span class="v2-chip dot t-blue">em ' + d + ' dias</span>';
    };
    const receberItem = (i) => (i.tipo === 'parc' ? "uiV2Fin.parcReceber('" + esc(i.id) + "')" : "finTitBaixar('" + esc(i.id) + "')");
    const proxCard = '<div class="v2-card vfin-prox"><div class="v2-ch"><div><h3>Próximos vencimentos</h3><small>Títulos e parcelas dos próximos 15 dias, atrasados primeiro</small></div>'
      + '<button class="v2-btn2" onclick="uiV2Fin.irRec(\'todos\')">A receber' + ic('arrow-right') + '</button></div>'
      + (prox.length ? prox.map((i) => '<div class="v2-lst">' + avatar(i.cli) + '<div class="tx"><b>' + esc(i.cli) + '</b><small>'
          + (i.tipo === 'parc' ? ic('calendar-range', 'class="vfin-mini"') : '') + (i.om ? chipOM() : i.car ? chipCar() : '') + esc(i.desc) + ' · ' + dataBR(i.venc) + '</small></div>'
          + '<div class="vfin-prox-v"><span class="val">' + brl(i.valor) + '</span>' + quandoItem(i) + '</div>'
          + '<button class="v2-btnp vfin-receber vfin-receber-sm" title="Receber" onclick="' + receberItem(i) + '">' + ic('check') + '<span class="hide-m">Receber</span></button></div>').join('')
        : '<div class="v2-empty">Nada vence nos próximos 15 dias.</div>')
      + '</div>';
    const agingCard = '<div class="v2-card"><div class="v2-ch"><div><h3>Vencimentos</h3><small>O que falta receber, por prazo</small></div></div><div class="vfin-aging">'
      + agL.map((a) => '<div><div class="l"><span>' + a[0] + '</span><b>' + brl(a[1]) + '</b></div><div class="t"><i style="width:' + (a[1] / agMx) * 100 + '%;background:' + a[2] + '"></i></div></div>').join('')
      + '</div></div>';
    const resultado = `<div class="v2-card"><div class="v2-ch"><div><h3>Resultado</h3><small>${comCusto.length ? `${plural(comCusto.length, 'venda', 'vendas')} com custo do kit conhecido` : 'Vendas com custo do kit conhecido'}</small></div>${comCusto.length && r.rec ? `<span class="v2-chip ${r.luc / r.rec * 100 < VEN.margemMin ? 't-red' : 't-green'}">Margem ${pct(r.luc / r.rec * 100)}</span>` : ''}</div>
      ${comCusto.length ? `<div class="vfin-res">${lin.map((l) => `<div><span>${l[0]}</span><b>${l[1] < 0 ? '− ' : ''}${brl(Math.abs(l[1]))}</b></div>`).join('')}<div class="res"><span>Sobrou</span><b>${brl(r.luc)}</b></div></div>` : '<div class="v2-empty" style="padding:14px 0">Ainda não dá pra calcular: nenhuma venda tem o custo do kit.</div>'}
      ${sem ? `<div class="vfin-nota">${ic('info')}${plural(sem, 'venda ainda sem', 'vendas ainda sem')} custo do kit: ${sem === 1 ? 'entra' : 'entram'} quando a compra for registrada em A pagar.</div>` : ''}
      </div>`;

    // serviços de O&M: cartão pequeno, sempre o último da tela (só aparece se a unidade tem O&M no financeiro)
    const omTits = tits.filter(ehOM);
    const mesIso = (() => { const d = hoje(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })();
    const omMes = omTits.filter((t) => String(t.emi_iso || '').slice(0, 7) === mesIso);
    const omRecMes = omTits.flatMap((t) => (Array.isArray(t.baixas) ? t.baixas : [])).filter((b2) => String(b2.data || '').slice(0, 7) === mesIso);
    const omAtrasT = omAb.filter((t) => t.st === 'vencido');
    const omNum = (lbl, v, sub, cls = '') => `<div class="vfin-om-n"><span>${lbl}</span><b class="${cls}">${brl(v)}</b><small>${sub}</small></div>`;
    const omCard = omTits.length ? `<div class="v2-card vfin-om-card"><div class="v2-ch"><div><h3>Serviços de O&amp;M</h3><small>Propostas de O&amp;M aprovadas viram título a receber</small></div><button class="v2-btn2" onclick="uiV2Fin.irRec('todos','om')">Ver no A receber${ic('arrow-right')}</button></div>
      <div class="vfin-om-grid">
        ${omNum('Aprovado no mês', soma(omMes, (t) => t.valor), plural(omMes.length, 'serviço', 'serviços'))}
        ${omNum('Recebido no mês', soma(omRecMes, (b2) => b2.valor), plural(omRecMes.length, 'recebimento', 'recebimentos'))}
        ${omNum('Em aberto', omAbVal, plural(omAb.length, 'serviço', 'serviços'))}
        ${omNum('Atrasado', omVencVal, omAtrasT.length ? plural(omAtrasT.length, 'serviço', 'serviços') : 'nada em atraso', omAtrasT.length ? 'r' : '')}
      </div>${omLiquidoHTML(omMes)}</div>` : '';

    wrap.innerHTML = `${needCard}${kpis}<div class="v2-row">${proxCard}${agingCard}</div>${andamento}<div class="v2-row">${fat}${resultado}</div>${omCard}`;
    icons();
  }

  // cartão de O&M: vendido no mês − custos lançados nas propostas = líquido, uma linha por serviço
  function omLiquidoHTML(omMes) {
    if (!PAG.om || !omMes.length) return '';
    const cus = omCustoPorProposta();
    const linhas = omMes.map((t) => ({ t, v: Number(t.valor) || 0, c: cus[t.om_proposta_id] || 0 })).sort((a, b2) => b2.v - a.v);
    const v = linhas.reduce((s, l) => s + l.v, 0), c = linhas.reduce((s, l) => s + l.c, 0), l = v - c;
    const semCusto = linhas.filter((x) => !x.c).length;
    const pctL = (x, y) => (y > 0 ? (x / y * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—');
    const mostra = linhas.slice(0, 8);
    return `<div class="vfin-om-liq">
      <div class="vfin-om-liq-h"><b>Líquido dos serviços aprovados no mês</b><span>${brl(v)} <em>−</em> ${brl(c)} custos <em>=</em> <strong class="${l < 0 ? 'r' : 'g'}">${brl(l)}</strong> <small>(${pctL(l, v)})</small></span></div>
      <div class="v2-tscroll"><table class="v2-table vfin-om-liq-t"><thead><tr><th>Serviço</th><th>Valor</th><th>Custos</th><th>Líquido</th></tr></thead><tbody>
        ${mostra.map((x) => `<tr><td><span class="v2-nm">${esc(x.t.cli)}</span><small class="vfin-s">${esc(x.t.doc_raw || x.t.documento || '')}</small></td><td class="vfin-nowrap">${brl(x.v)}</td><td class="vfin-nowrap">${x.c ? brl(x.c) : '<span class="muted">sem custos</span>'}</td><td class="vfin-nowrap" style="font-weight:800">${brl(x.v - x.c)}</td></tr>`).join('')}
      </tbody></table></div>
      ${linhas.length > mostra.length ? `<small class="vfin-s">e mais ${linhas.length - mostra.length}</small>` : ''}
      ${semCusto ? `<div class="vfin-nota">${ic('info')}${plural(semCusto, 'serviço sem', 'serviços sem')} custo lançado: abra a proposta no O&amp;M e preencha "Custos do serviço".</div>` : ''}
    </div>`;
  }

  // ==================== ligação com o financeiro.js ====================
  // Aba → tela nova. Recebíveis tem sub-abas: só Títulos é nova (Parcelamentos segue a antiga).
  const TELAS = { visao: renderVisao, vendas: renderVendas, apagar: renderAPagar, recebiveis: { titulos: renderReceber, parcelamentos: renderParcelamentos } };
  function telaDe(tab) {
    const t = TELAS[tab]; if (!t) return null;
    if (typeof t === 'function') return t;
    const sub = (state.finSub && state.finSub[tab]) || Object.keys(t)[0];
    return t[sub] || null;
  }

  window.uiV2Fin = {
    // chamado no começo do renderFinRoute: true = esta tela já foi desenhada aqui
    render(container, tab) {
      if (!v2on()) return false;
      const fn = telaDe(tab);
      if (!fn) return false;
      fecharMenu(); fecharFicha(); fecharDlg();
      try { fn(container); return true; } catch (err) { console.warn('[ui-v2-fin] tela nova falhou, usando a antiga', err); return false; }
    },
    // tela antiga vai desenhar: tira o .v2s e o título desta
    sair(container) {
      fecharMenu(); fecharFicha(); fecharDlg();
      if (container) container.classList.remove('v2s');
      if (window.uiV2PageMeta && String(window.uiV2PageMeta.key || '').startsWith('fin:') && !(state.finActiveTab === 'recebiveis')) {
        window.uiV2PageMeta = null;
        if (window.uiV2Shell) window.uiV2Shell.refresh();
      }
    },
    temTela(tab, sub) { const t = TELAS[tab]; return v2on() && !!t && typeof t !== 'function' && !!t[sub]; },
    recAberta,
    recRecarregar,
    // vendas
    venSet(k, v) {
      venEstado()[k] = v;
      if (k === 'q') pintarVendasCorpo(); else pintarVendas();
    },
    venEtapa(i) { const st = venEstado(); st.f = st.f === i ? null : i; pintarVendasCorpo(); },
    venExportar,
    venProduto(p) { const st = venEstado(); st.prod = p; st.vend = 'Todos'; fecharFicha(); renderVendas(box()); },
    carFicha, carTitulo,
    async carCom(id, comId, st) { await comAcao(comId, st); if (CAR.rows.some((v) => v.id === id)) carFicha(id); },
    ficha, fecharFicha, verTitulos, compra, compraSalvar, chegou, naoChegou, comAcao, fecharDlg, anexoNome, anexarDaFicha,
    // a pagar
    pagAberta,
    pagRecarregar: () => pintarAPagar(true),
    pagSeg(id) { state.finSub = state.finSub || {}; state.finSub.apagar = id; pintarAPagar(false); },
    pagSet(k, v) { pagEstado()[k] = v; pintarPagSub(pagSub()); },
    pagarLiberadas,
    eqPagar, eqPagarOk, eqDesfazer, eqComprovante,
    // prêmios (17/12/2026)
    async prMes(m) { const st = prEst(); st.prMes = m; st.prMetaEd = ''; await carregarPremios(); pintarAPagar(false); },
    prAdicionar() { prAdicionar(); },
    prAddBusca(q) { prAddLista(q); },
    prMetaEd(email) { prEst().prMetaEd = email; pintarPremios(); },
    prMetaSalvar, prRegra, prRegraSalvar, prPagar, prPagarOk, prDesfazer,
    prVig(v) { if (PRE) PRE.vig = v; },
    prFx(k, campo, val) {
      const x = PRE && PRE.faixas[k]; if (!x) return;
      if (campo === 'un' || campo === 'tipo') {
        if (campo === 'un' && x.un !== val) { const p = prAchar(PRE.email); x.lim = val === 'meta' ? 100 : (Number(p && p.meta) > 0 ? r2(p.meta) : 45000); }
        x[campo] = val;
      } else x[campo] = num2(val);
      pintarRegra(false);
    },
    prFxAdd() { const u = PRE.faixas[PRE.faixas.length - 1]; PRE.faixas.push(u ? { un: u.un, lim: u.un === 'meta' ? u.lim + 20 : u.lim + 20000, tipo: u.tipo, v: u.v } : { un: 'rs', lim: 45000, tipo: 'exc', v: 2 }); pintarRegra(false); },
    prFxTirar(k) { PRE.faixas.splice(k, 1); pintarRegra(false); },
    prCopiar(email) { const o = prAchar(email); if (!o) return; PRE.faixas = JSON.parse(JSON.stringify(prFaixas(o))); pintarRegra(false); },
    prSim(v) { PRE.sim = Number(v) || 0; prSimAtualiza(); },
    omPagar, omPagarOk, omDesfazer,
    // atalhos (Visão geral)
    irRec(f, o) { state.finRecV2 = { f: f || 'todos', q: '', o: o || 'tudo' }; state.finFoco = null; state.finSub = state.finSub || {}; state.finSub.recebiveis = 'titulos'; setTab('recebiveis'); window.scrollTo(0, 0); },
    irPag(sub, filtro) { fecharFicha(); state.finFoco = null; state.finSub = state.finSub || {}; state.finSub.apagar = sub; if (filtro && sub === 'comissoes') pagEstado().com = filtro; if (filtro && sub === 'equipes') pagEstado().eq = filtro; if (filtro && sub === 'om') pagEstado().om = filtro; setTab('apagar'); window.scrollTo(0, 0); },
    irVendas(i) { const st = venEstado(); st.prod = 'kit'; st.f = i == null ? null : i; setTab('vendas'); window.scrollTo(0, 0); },
    recSet(k, v) {
      recEstado()[k] = v;
      if (k === 'q') {
        pintarReceber();
        const inp = document.getElementById('vfin-rec-q');
        if (inp && inp.value !== v) inp.value = v;
      } else pintarReceber();
    },
    irParc(f) { const st = parcEstado(); st.f = f || 'todos'; st.q = ''; state.finSub = state.finSub || {}; state.finSub.recebiveis = 'parcelamentos'; setTab('recebiveis'); window.scrollTo(0, 0); },
    verProximos() { const c = document.querySelector('.vfin-prox'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); },
    // janela de título (financeiro.js) salvou: redesenha a tela nova que estiver aberta
    recDelegar() {
      if (!v2on()) return false;
      if (recAberta()) { recRecarregar(); return true; }
      if (naTela('visao', '.vfin-visao') || naTela('vendas', '.vfin-ven') || naTela('recebiveis', '.vfin-parc-body')) { atualizarTelaAberta(); return true; }
      return false;
    },
    recAba(id) { fecharMenu(); state.finSub = state.finSub || {}; state.finSub.recebiveis = id; renderContent(); },
    // parcelamentos
    parcSet(k, v) { parcEstado()[k] = v; pintarParcelamentos(); if (k === 'q') { const i = document.getElementById('vfin-parc-q'); if (i && i.value !== v) i.value = v; } },
    parcAbrir(id) { const st = parcEstado(); st.aberto = st.aberto === id ? null : id; pintarParcelamentos(); },
    parcReceber, parcReceberOk, parcNovo, parcNovoVenda, parcPrevia, parcNovoOk, parcNovoDoTitulo, parcVerDoTitulo,
    // receber título (integral, bipartido, parcial, com desconto)
    receberTitulo: (t) => (v2on() ? (receberTitulo(t), true) : false),
    rxModo, rxParte, rxCampo, rxAdd, rxTirar, rxOk, rxFmt: (s) => fmt2(num2(s)),
    extratoTitulo, recLinha,
    // card do título (17/12/2026)
    // sem o título na lista (tela que não carregou A receber), quem chamou usa a janela antiga
    cardTitulo: (id, aba) => (v2on() && REC.rows.some((x) => x.id === id) ? (cardTitulo(id, aba), true) : false),
    tcHistorico: (id) => cardTitulo(id, 'tl'),
    tcAba(a) { TC.aba = a; TC.edit = null; pintarCard(false); },
    tcEditar(e) { TC.edit = e; pintarCard(false); },
    tcCancelar() { TC.edit = null; pintarCard(false); },
    tcSalvarDado, tcSalvarRec, tcApagarRec, tcSalvarParc,
    rxExtrato() { if (!RX) return; RX.ext = !RX.ext; pintarRx(); },
    // "ver os anteriores": no Receber redesenha com tudo; na janela do extrato já está tudo
    rxExtratoTudo() { if (RX) { RX.tudo = true; pintarRx(); } },
    focoLimpar() { state.finFoco = null; renderContent(); },
    menu,
    fecharMenu,
  };
})();

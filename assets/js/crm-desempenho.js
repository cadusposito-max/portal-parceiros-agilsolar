// ==========================================
// COMERCIAL → ABA DESEMPENHO (só gestão: admin, gestor, franqueado)
// ------------------------------------------
// Mesmo molde do Desempenho do O&M (om-crm.js): período (só Personalizado) +
// vendedor no topo, números, tabela por vendedor (clique filtra) e cartões.
// Feita para o chefe avaliar a equipe: leads, propostas, clientes com proposta, vistas,
// vendas, valor, kWp, conversão, ticket, tempo até a 1ª proposta, ciclo de
// venda, perdas e motivo, meta do mês, carteira aberta, retornos e tarefas
// atrasadas, última atividade, origem dos leads.
// Banco: crm_desempenho(p_ini, p_fim, p_franquia) — uma leitura só.
// Admin: Minha unidade / unidade escolhida vão em p_franquia (igual Financeiro).
// ==========================================

(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n) => `<i data-lucide="${n}"></i>`;
  const icons = () => { if (window.lucide) window.lucide.createIcons(); };
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const num = (v, d = 0) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
  const dias = (v) => (v == null ? '—' : (Number(v) < 1 ? 'no mesmo dia' : num(v, Number(v) < 10 ? 1 : 0) + ' dias'));
  const diasCurto = (v) => (v == null ? '—' : (Number(v) < 1 ? '< 1 d' : num(v, Number(v) < 10 ? 1 : 0) + ' d'));
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const ini = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const primeiro = (n) => String(n || '').trim().split(/\s+/)[0] || '';
  const setMeta = (sub) => { window.uiV2PageMeta = { key: 'comercial:desempenho', title: 'Desempenho', sub }; if (window.uiV2Shell) window.uiV2Shell.refresh(); };
  const origemNome = (o) => (typeof clientOrigemLabel === 'function' ? clientOrigemLabel(o) : String(o || '').toUpperCase());
  const cap = (s) => { s = String(s || '').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
  // rótulo da origem igual ao de Clientes: 'Tráfego pago', 'Meta Ads', 'WhatsApp'
  const ORIGEM_NOME = { meta: 'Meta Ads', whatsapp: 'WhatsApp', om: 'O&M', veio_om: 'Veio do O&M' };
  const origemBonito = (o) => ORIGEM_NOME[String(o || '').toLowerCase()] || cap(origemNome(o));

  // ---------- período (só Personalizado; sem datas = desde o início) ----------
  const DIA = 864e5;
  const hoje0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const deYmd = (s) => { if (!s) return null; const [a, m, d] = String(s).slice(0, 10).split('-').map(Number); return a ? new Date(a, m - 1, d) : null; };
  const ddmm = (d) => (d ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '—');
  // data de banco (timestamp) → "05/12" (ou "05/12/25" se for de outro ano)
  const dataCurta = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return '—';
    return d.getFullYear() === new Date().getFullYear() ? ddmm(d) : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
  };
  const ultima = (d) => { if (!d) return 'nunca'; const n = Math.floor((hoje0() - new Date(new Date(d).setHours(0, 0, 0, 0))) / DIA); return n <= 0 ? 'hoje' : n === 1 ? 'ontem' : `há ${n} dias`; };
  let per = { k: 'tudo', de: '', ate: '' };
  try { const s = JSON.parse(localStorage.getItem('crm_desempenho_periodo') || 'null'); if (s && s.k === 'custom') per = Object.assign(per, s); } catch (_) {}
  const guardar = () => { try { localStorage.setItem('crm_desempenho_periodo', JSON.stringify(per)); } catch (_) {} };
  const filtrando = () => per.k === 'custom' && !!per.de && !!per.ate;
  const rotulo = () => (filtrando() ? `de ${ddmm(deYmd(per.de))} a ${ddmm(deYmd(per.ate))}` : 'desde o início');

  // ---------- escopo (admin) ----------
  function escopoFranquia() {
    if (!state.isAdmin) return null; // gestor/franqueado: o banco já trava na unidade
    if (!state.adminViewAll) return state.franquiaId || null;
    const s = String(state.adminScopeFranquiaId || 'all');
    return s === 'all' ? null : s;
  }
  const varias = () => state.isAdmin && !escopoFranquia();

  // ---------- dados ----------
  let dados = null; // { vendedores, funil, perdas, origens }
  let chaveDados = '';
  let buscando = null;
  const respAtual = () => state.crmDesResp || '';
  // tipo de cliente (17/12): cad = cadastrados na plataforma, lead = Meta Ads, om = veio do O&M; '' = todos
  const TIPOS = { cad: ['Cadastrados na plataforma', 'cadastrados pelos vendedores no período'], lead: ['Leads (Meta Ads)', 'leads do Meta Ads no período'], om: ['Clientes do O&M', 'vindos do O&M no período'] };
  let tipo = '';
  try { const t = localStorage.getItem('crm_desempenho_tipo') || ''; if (TIPOS[t]) tipo = t; } catch (_) {}
  const argsBase = () => ({ p_ini: filtrando() ? per.de : null, p_fim: filtrando() ? per.ate : null, p_franquia: escopoFranquia(), p_tipo: tipo || null });
  const naTela = () => state.environment === 'comercial' && state.activeTab === 'desempenho';

  // ---------- clientes do vendedor escolhido (17/12) ----------
  // crm_desempenho_clientes(p_email, p_ini, p_fim, p_franquia): cada cliente dele
  // com movimento no período (cadastro, proposta, venda ou perda).
  let cli = { chave: '', lista: null, erro: '', buscando: '' };
  let cliVelho = false; // a tela redesenhou (Atualizar, voltar à aba): busca de novo
  let cliFiltro = 'todos';
  let cliMostrar = 50;
  function buscarClientes(email) {
    const args = Object.assign({ p_email: email }, argsBase());
    const chave = JSON.stringify(args);
    if (cli.buscando === chave) return;
    if (cli.chave === chave && (cli.lista || cli.erro) && !cliVelho) return;
    cliVelho = false;
    // mesma chave: mostra a lista antiga enquanto atualiza
    cli = cli.chave === chave ? Object.assign(cli, { buscando: chave }) : { chave, lista: null, erro: '', buscando: chave };
    supabaseClient.rpc('crm_desempenho_clientes', args).then(({ data, error }) => {
      if (cli.chave !== chave) return;
      if (error) cli.erro = error.message || 'Não foi possível carregar os clientes.';
      else { cli.lista = Array.isArray(data) ? data : []; cli.erro = ''; }
    }).catch((e) => {
      if (cli.chave === chave) cli.erro = (e && e.message) || 'Não foi possível carregar os clientes.';
    }).finally(() => {
      if (cli.chave !== chave) return;
      cli.buscando = '';
      const box = document.getElementById('main-container');
      if (naTela() && respAtual() === email && box && dados) pintar(box);
    });
  }

  function buscar() {
    const args = argsBase();
    const chave = JSON.stringify(args);
    if (buscando && buscando.chave === chave) return buscando.p;
    const p = supabaseClient.rpc('crm_desempenho', args).then(({ data, error }) => {
      if (error) throw error;
      dados = data || { vendedores: [], funil: [], perdas: [], origens: [] };
      chaveDados = chave;
      return dados;
    }).finally(() => { if (buscando && buscando.p === p) buscando = null; });
    buscando = { chave, p };
    return p;
  }

  async function render(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'comercial-desempenho';
    if (!(state.isAdmin || state.isGestor)) {
      container.innerHTML = '<div class="v2-card v2-empty">Esta área é restrita à gestão.</div>';
      return;
    }
    setMeta('Carregando…');
    cliVelho = true;
    if (!dados) container.innerHTML = '<div class="v2-card v2-empty">Carregando os números da equipe…</div>';
    else pintar(container);
    try { await buscar(); } catch (e) {
      if (state.activeTab !== 'desempenho') return;
      setMeta('');
      container.innerHTML = `<div class="v2-card v2-empty">${esc((e && e.message) || 'Não foi possível carregar.')}<div style="margin-top:12px"><button class="v2-btn2" onclick="renderContent()">${ic('refresh-cw')}Tentar de novo</button></div></div>`;
      icons();
      return;
    }
    if (state.environment !== 'comercial' || state.activeTab !== 'desempenho' || !document.body.contains(container)) return;
    pintar(container);
  }

  function barraHTML(lista) {
    const cur = respAtual();
    const respSel = lista.length > 1 || cur
      ? `<select class="v2-select ${cur ? 'on' : ''}" onchange="crmDesempenho.resp(this.value)" data-titulo="Vendedor" aria-label="Vendedor">
          <option value="">Todos os vendedores</option>${lista.map((l) => `<option value="${esc(l.email)}" ${l.email === cur ? 'selected' : ''}>${esc(l.nome)}${varias() && l.unidade ? ' · ' + esc(String(l.unidade).replace(/^Ágil Solar\s*/i, '')) : ''}</option>`).join('')}</select>`
      : '';
    let unidadeSel = '';
    if (state.isAdmin && state.adminViewAll && Array.isArray(state.franquiasCatalog) && state.franquiasCatalog.length && typeof setAdminScopeFranquia === 'function') {
      const atual = String(state.adminScopeFranquiaId || 'all');
      const nomeF = (f) => (typeof getFranquiaNameById === 'function' ? getFranquiaNameById(f.id) : f.nome) || f.nome || '—';
      const fs = [...state.franquiasCatalog].sort((a, b) => String(nomeF(a)).localeCompare(String(nomeF(b)), 'pt-BR'));
      unidadeSel = `<select class="v2-select ${atual !== 'all' ? 'on' : ''}" onchange="crmDesempenho.unidade(this.value)" data-titulo="Unidade" aria-label="Unidade">
        <option value="all">Todas as unidades</option>${fs.map((f) => `<option value="${esc(f.id)}" ${String(f.id) === atual ? 'selected' : ''}>${esc(nomeF(f))}</option>`).join('')}</select>`;
    }
    return `<div class="omc-per">
      <div class="v2-seg omc-perseg" role="group" aria-label="Período"><button class="${per.k === 'custom' ? 'on' : ''}" onclick="crmDesempenho.periodo('${per.k === 'custom' ? 'tudo' : 'custom'}')" title="${per.k === 'custom' ? 'Tirar o filtro de datas' : 'Filtrar por datas'}">${ic('calendar-range')}<span>Personalizado</span></button></div>
      ${per.k === 'custom' ? `<div class="omc-datas"><input type="date" value="${esc(per.de)}" onchange="crmDesempenho.data('de', this.value)" aria-label="De"><span>até</span><input type="date" value="${esc(per.ate)}" onchange="crmDesempenho.data('ate', this.value)" aria-label="Até"><button class="omc-perlimpa" onclick="crmDesempenho.periodo('tudo')" title="Tirar o filtro de datas" aria-label="Tirar o filtro de datas">${ic('x')}</button></div>` : ''}
      ${unidadeSel}
      <select class="v2-select ${tipo ? 'on' : ''}" onchange="crmDesempenho.tipo(this.value)" data-titulo="Tipo de cliente" aria-label="Tipo de cliente">
        <option value="">Todos os clientes</option>${Object.entries(TIPOS).map(([k, [t]]) => `<option value="${k}" ${k === tipo ? 'selected' : ''}>${t}</option>`).join('')}</select>
      ${respSel}
    </div>`;
  }

  function pintar(container) {
    const V = (dados && dados.vendedores) || [];
    const r = respAtual();
    const sel = r ? V.find((l) => l.email === r) : null;
    if (r && !sel) state.crmDesResp = ''; // vendedor sumiu do recorte (trocou unidade)
    const foco = sel ? [sel] : V;
    const soma = (k) => foco.reduce((a, l) => a + (Number(l[k]) || 0), 0);
    const media = (k, peso) => { // média ponderada pelas vendas/leads de cada um
      let s = 0, n = 0;
      foco.forEach((l) => { if (l[k] != null && Number(l[peso]) > 0) { s += Number(l[k]) * Number(l[peso]); n += Number(l[peso]); } });
      return n ? s / n : null;
    };
    const T = {
      leads: soma('leads'), conv: soma('leads_convertidos'), propostas: soma('propostas'), cliProp: soma('clientes_proposta'), vistas: soma('vistas'),
      vendas: soma('vendas'), vAntes: soma('vendas_contato_antes'), valor: soma('valor'), kwp: soma('kwp'), perdidos: soma('perdidos'), abertos: soma('abertos'),
      ret: soma('retornos_atrasados'), semProx: soma('sem_proximo'), tarefas: soma('tarefas_atrasadas'),
      ciclo: media('ciclo_dias', 'vendas'), p1: media('primeira_prop_dias', 'leads'),
    };
    const rot = rotulo();
    const quem = sel ? primeiro(sel.nome) : 'a equipe';
    setMeta(`${sel ? esc(sel.nome) : plural(V.length, 'vendedor', 'vendedores')}${tipo ? ' · ' + TIPOS[tipo][0] : ''} · ${rot}`);

    const kpi = (l, v, i, cor, f) => `<div class="v2-card v2-kpi" style="cursor:default"><div class="h"><span>${l}</span><div class="ic" style="background:${cor}1F;color:${cor}">${ic(i)}</div></div><div class="v">${v}</div><div class="foot"><span>${f}</span></div></div>`;

    // ---------- meta do mês (17/12): geral = meta da unidade; vendedor = a meta dele ----------
    // Mês = o da data final do período (sem período, o mês atual); o vendido é do mês inteiro.
    const M = (dados && dados.meta) || {};
    const mesNome = M.mes ? deYmd(M.mes).toLocaleDateString('pt-BR', { month: 'long' }) : 'do mês';
    const metaU = Number(M.unidade) || 0;
    const vendU = Number(M.vendido) || 0;
    const ondeU = varias() ? 'todas as unidades' : 'unidade';
    const kpiMeta = (titulo, p, f) => `<div class="v2-card v2-kpi crd-kmeta" style="cursor:default"><div class="h"><span>${titulo}</span><div class="ic" style="background:#FAA5191F;color:#FAA519">${ic('target')}</div></div>
      <div class="v">${p == null ? '—' : p + '%'}</div>${p == null ? '' : `<div class="crd-kbar"><i class="${p >= 100 ? 'ok' : ''}" style="width:${Math.min(100, Math.max(0, p))}%"></i></div>`}<div class="foot"><span>${f}${tipo ? " · a meta conta todas as vendas" : ""}</span></div></div>`;
    let metaCard;
    if (sel && Number(sel.meta_mes) > 0) {
      metaCard = kpiMeta(`Meta de ${mesNome} · ${esc(primeiro(sel.nome))}`, Math.round((Number(sel.vendido_mes) / Number(sel.meta_mes)) * 100), `${brl(sel.vendido_mes)} de ${brl(sel.meta_mes)}`);
    } else if (sel) {
      const v = Number(sel.vendido_mes) || 0;
      metaCard = metaU && !varias()
        ? kpiMeta(`Meta de ${mesNome} · unidade`, Math.round((v / metaU) * 100), `${esc(primeiro(sel.nome))} sem meta própria · fez ${brl(v)} da meta de ${brl(metaU)} da unidade`)
        : kpiMeta(`Meta de ${mesNome}`, null, `${esc(primeiro(sel.nome))} sem meta própria · vendeu ${brl(v)} no mês`);
    } else {
      metaCard = metaU
        ? kpiMeta(`Meta de ${mesNome} · ${ondeU}`, Math.round((vendU / metaU) * 100), `${brl(vendU)} de ${brl(metaU)}`)
        : kpiMeta(`Meta de ${mesNome}`, null, `nenhuma meta definida para ${mesNome} · vendido ${brl(vendU)}`);
    }

    const p1txt = T.p1 == null ? '—' : (T.p1 < 1 ? 'no mesmo dia' : 'em ' + dias(T.p1));
    const kpis1 = `<div class="v2-kpis crd-kpis">
      ${metaCard}
      ${kpi('Valor vendido', brl(T.valor), 'wallet', '#FAA519', T.vendas ? `ticket médio ${brl(T.valor / T.vendas)} · ${num(T.kwp, 2)} kWp` : 'nenhuma venda')}
      ${kpi('Vendas', T.vendas, 'trophy', '#1FA971', T.vAntes ? `${T.vendas - T.vAntes} de clientes do período · ${T.vAntes} de clientes anteriores` : (T.vendas ? 'todas de clientes do período' : 'nenhuma venda no período'))}
      ${kpi('Clientes com proposta', T.cliProp, 'file-signature', '#008FD4', `${plural(T.propostas, 'proposta feita', 'propostas feitas')} · ${plural(T.vistas, 'vista', 'vistas')} pelo cliente`)}
    </div>`;
    const kpis2 = `<div class="v2-kpis crd-kpis">
      ${kpi('Novos clientes', T.leads, 'user-plus', '#008FD4', tipo ? TIPOS[tipo][1] : (T.leads ? `${soma('leads_cad')} cadastrados · ${plural(soma('leads_lead'), 'lead', 'leads')} · ${soma('leads_om')} do O&M` : 'nenhum cliente novo no período'))}
      ${kpi('Conversão em venda', pct(T.conv, T.leads), 'trending-up', '#808284', T.leads ? `${T.conv} dos ${T.leads} novos clientes viraram venda` : 'nenhum cliente novo no período')}
      ${kpi('Ciclo de venda', dias(T.ciclo), 'hourglass', '#808284', `do cadastro até a venda · 1ª proposta ${p1txt}`)}
      ${kpi('Perdidos', T.perdidos, 'archive-x', '#D14343', 'clientes marcados como perdidos')}
    </div>`;

    // ---------- resumo do vendedor escolhido (a lista com a equipe toda saiu em 17/12) ----------
    const mx = Math.max(1, ...V.map((l) => Number(l.valor) || 0));
    const metaCel = (l) => {
      if (!Number(l.meta_mes)) return '<span class="muted">—</span>';
      const p = Math.round((Number(l.vendido_mes) / Number(l.meta_mes)) * 100);
      return `<span title="${brl(l.vendido_mes)} de ${brl(l.meta_mes)}" class="${p >= 100 ? 'crd-ok' : ''}">${p}%</span>`;
    };
    const unid = (l) => {
      const p = [];
      if (varias() && l.unidade) p.push(esc(String(l.unidade).replace(/^Ágil Solar\s*/i, '')));
      if (l.ativo === false) p.push('inativo · carteira ainda com ele');
      return p.length ? `<small class="crd-un">${p.join(' · ')}</small>` : '';
    };
    // vendedor escolhido: só a linha dele (a equipe é grande)
    const linhas = (sel ? [sel] : V).map((l) => `<tr class="${r === l.email ? 'omc-sel' : ''}" onclick="crmDesempenho.resp('${r === l.email ? '' : esc(l.email)}')">
        <td><div class="v2-who"><i class="v2-ini round">${esc(ini(l.nome))}</i><div class="crd-nm">${esc(l.nome)}${unid(l)}</div></div></td>
        <td class="num">${l.leads}</td>
        <td class="num">${l.propostas}</td>
        <td class="num hide-m">${l.vistas}</td>
        <td class="num">${l.vendas}</td>
        <td class="num">${pct(l.leads_convertidos, l.leads)}</td>
        <td><div class="omc-barv"><div class="omc-bar"><i style="width:${((Number(l.valor) || 0) / mx) * 100}%"></i></div><b>${brl(l.valor)}</b></div></td>
        <td class="num hide-m">${l.vendas ? brl(l.valor / l.vendas) : '—'}</td>
        <td class="num hide-m">${num(l.kwp, 2)}</td>
        <td class="num hide-m">${diasCurto(l.primeira_prop_dias)}</td>
        <td class="num hide-m">${diasCurto(l.ciclo_dias)}</td>
        <td class="num hide-m">${metaCel(l)}</td>
        <td class="num hide-m ${l.perdidos ? 'omc-red' : ''}">${l.perdidos || '—'}</td>
        <td class="num hide-m">${l.abertos}</td>
        <td class="num hide-m ${l.retornos_atrasados ? 'omc-red' : ''}">${l.retornos_atrasados || '—'}</td>
        <td class="num hide-m">${l.sem_proximo || '—'}</td>
        <td class="num hide-m ${l.tarefas_atrasadas ? 'omc-red' : ''}">${l.tarefas_atrasadas || '—'}</td>
        <td class="hide-m crd-nowrap">${ultima(l.ultima_atividade)}</td>
      </tr>`).join('');
    // celular: um cartão por vendedor no lugar da tabela larga
    const est = (l, v, cls = '') => `<div class="crd-mst"><small>${l}</small><b class="${cls}">${v}</b></div>`;
    const cartoesM = `<div class="crd-mlist">${(sel ? [sel] : V).map((l) => {
      const pend = [];
      if (l.retornos_atrasados) pend.push(`<span class="omc-red">${plural(l.retornos_atrasados, 'retorno atrasado', 'retornos atrasados')}</span>`);
      if (l.tarefas_atrasadas) pend.push(`<span class="omc-red">${plural(l.tarefas_atrasadas, 'tarefa atrasada', 'tarefas atrasadas')}</span>`);
      if (l.sem_proximo) pend.push(`${l.sem_proximo} sem próximo passo`);
      return `<div class="crd-mcard ${r === l.email ? 'on' : ''}" onclick="crmDesempenho.resp('${r === l.email ? '' : esc(l.email)}')">
        <div class="crd-mtop"><i class="v2-ini round">${esc(ini(l.nome))}</i><div class="crd-nm"><b>${esc(l.nome)}</b>${unid(l)}</div><div class="crd-mval"><b>${brl(l.valor)}</b><small>${plural(Number(l.vendas) || 0, 'venda', 'vendas')}</small></div></div>
        <div class="crd-mgrid">
          ${est('Novos clientes', l.leads)}${est('Propostas', l.propostas)}${est('Conversão', pct(l.leads_convertidos, l.leads))}
          ${est('Ticket', l.vendas ? brl(l.valor / l.vendas) : '—')}${est('1ª proposta', diasCurto(l.primeira_prop_dias))}${est('Ciclo', diasCurto(l.ciclo_dias))}
          ${est('Meta do mês', metaCel(l))}${est('Carteira', l.abertos)}${est('Perdidos', l.perdidos || '—', l.perdidos ? 'omc-red' : '')}
        </div>
        <div class="crd-mfoot">${pend.length ? pend.join(' · ') + ' · ' : ''}última atividade ${ultima(l.ultima_atividade)}</div>
      </div>`;
    }).join('')}</div>`;
    const th = (t, title, cls = 'num') => `<th class="${cls}"${title ? ` title="${esc(title)}"` : ''}>${t}</th>`;
    const tabela = `<div class="v2-card">
      <div class="v2-ch"><div><h3>${sel ? esc(sel.nome) : 'Por vendedor'}</h3><small>${sel ? 'Resumo dele no período · "Ver todos" volta para a equipe' : '<span class="hide-m">Clique numa pessoa para ver só os números dela · passe o mouse no título da coluna para ver o que ela conta</span><span class="show-m">Toque numa pessoa para ver só os números dela</span>'}</small></div>${r ? `<button class="v2-btn2" onclick="crmDesempenho.resp('')">${ic('x')}Ver todos</button>` : ''}</div>
      ${V.length ? `${cartoesM}<div class="v2-tscroll crd-tabwrap"><table class="v2-table omc-tab crd-tab"><thead><tr>
        <th>Vendedor</th>
        ${th('Novos clientes', 'Clientes cadastrados na plataforma no período')}
        ${th('Propostas', 'Propostas feitas no período')}
        ${th('Vistas', 'Propostas do período que o cliente abriu', 'num hide-m')}
        ${th('Vendas', 'Vendas registradas no período, inclusive de clientes cadastrados antes dele')}
        ${th('Conversão', 'Dos novos clientes do período, quantos viraram venda até o fim dele')}
        <th>Valor vendido</th>
        ${th('Ticket', 'Valor vendido ÷ vendas', 'num hide-m')}
        ${th('kWp', 'Potência vendida', 'num hide-m')}
        ${th('1ª proposta', 'Tempo médio do cadastro do cliente até a 1ª proposta', 'num hide-m')}
        ${th('Ciclo', 'Tempo médio do cadastro do cliente até a venda', 'num hide-m')}
        ${th('Meta do mês', 'Vendido no mês ÷ meta própria do mês (— = sem meta própria)', 'num hide-m')}
        ${th('Perdidos', 'Clientes marcados como perdidos no período', 'num hide-m')}
        ${th('Carteira', 'Clientes em aberto agora (Novo, Proposta enviada, Em negociação)', 'num hide-m')}
        ${th('Retorno atrasado', 'Clientes em aberto com o próximo contato vencido', 'num hide-m')}
        ${th('Sem próximo passo', 'Clientes em aberto sem data de próximo contato', 'num hide-m')}
        ${th('Tarefas atrasadas', 'Tarefas para ele com prazo vencido', 'num hide-m')}
        <th class="hide-m" title="Último registro dele na timeline de qualquer cliente">Última atividade</th>
      </tr></thead><tbody>${linhas}</tbody></table></div>` : '<div class="v2-empty">Nenhum vendedor com movimento nesse período.</div>'}
      <p class="omc-pnota">Carteira, retornos, próximo passo, tarefas e meta são de agora; o resto segue o período (${esc(rot)}).</p>
    </div>`;

    // ---------- carteira agora ----------
    const ETQ = [['NOVO', 'Novo', '#808284'], ['PROPOSTA ENVIADA', 'Proposta enviada', '#008FD4'], ['EM NEGOCIAÇÃO', 'Em negociação', '#FAA519']];
    const fun = ((dados && dados.funil) || []).filter((f) => !r || f.email === r);
    const carteira = `<div class="v2-card"><div class="v2-ch"><div><h3>Carteira ${sel ? 'de ' + esc(primeiro(sel.nome)) : 'da equipe'}</h3><small>Clientes em aberto agora e o valor da última proposta de cada um</small></div></div>
      ${ETQ.map(([k, l, cor]) => { const n = fun.filter((f) => f.status === k).reduce((a, f) => a + (Number(f.n) || 0), 0); const v = fun.filter((f) => f.status === k).reduce((a, f) => a + (Number(f.valor) || 0), 0); return `<div class="v2-lst"><i class="v2-ini" style="background:${cor}22;color:${cor}">${ic('circle-dot')}</i><div class="tx"><b>${l}</b><small>${v ? brl(v) + ' em propostas' : 'sem proposta com valor'}</small></div><b class="omc-big">${n}</b></div>`; }).join('')}
      <div class="v2-lst"><i class="v2-ini">${ic('alarm-clock')}</i><div class="tx"><b>Retorno atrasado</b><small>próximo contato vencido</small></div><b class="omc-big ${T.ret ? 'omc-red' : ''}">${T.ret}</b></div>
      <div class="v2-lst"><i class="v2-ini">${ic('circle-help')}</i><div class="tx"><b>Sem próximo passo</b><small>em aberto sem data de contato</small></div><b class="omc-big">${T.semProx}</b></div>
    </div>`;

    // ---------- por que perdeu ----------
    const perdasM = new Map();
    ((dados && dados.perdas) || []).filter((p) => !r || p.email === r).forEach((p) => perdasM.set(p.motivo, (perdasM.get(p.motivo) || 0) + (Number(p.n) || 0)));
    const perdas = [...perdasM].sort((a, b) => b[1] - a[1]);
    const mxP = Math.max(1, ...perdas.map((p) => p[1]));
    const perdasCard = `<div class="v2-card"><div class="v2-ch"><div><h3>Por que ${sel ? esc(primeiro(sel.nome)) + ' perdeu' : 'perdemos'}</h3><small>Motivo marcado ao mover para Perdido · ${esc(rot)}</small></div><span class="v2-chip t-red">${T.perdidos}</span></div>
      ${perdas.length ? perdas.map(([m, n]) => `<div class="v2-fs"><div class="t"><span>${esc(cap(m))}</span><b>${n}</b></div><div class="v2-track"><div style="width:${(n / mxP) * 100}%;background:#D14343"></div></div></div>`).join('')
        : '<div class="v2-empty">Nenhum cliente perdido nesse período.</div>'}</div>`;

    // ---------- origem dos leads ----------
    const oriM = new Map();
    ((dados && dados.origens) || []).filter((o) => !r || o.email === r).forEach((o) => {
      const k = origemNome(o.origem);
      const a = oriM.get(k) || { leads: 0, conv: 0 };
      a.leads += Number(o.leads) || 0; a.conv += Number(o.convertidos) || 0;
      oriM.set(k, a);
    });
    const oris = [...oriM].sort((a, b) => b[1].conv - a[1].conv || b[1].leads - a[1].leads);
    const origensCard = `<div class="v2-card"><div class="v2-ch"><div><h3>De onde vêm os novos clientes</h3><small>Clientes cadastrados no período e quantos deles já viraram venda</small></div></div>
      ${oris.length ? `<div class="v2-tscroll"><table class="v2-table omc-tab"><thead><tr><th>Origem</th><th class="num">Novos clientes</th><th class="num">Viraram venda</th><th class="num">Conversão</th></tr></thead><tbody>
        ${oris.map(([k, o]) => `<tr style="cursor:default"><td>${esc(cap(k))}</td><td class="num">${o.leads}</td><td class="num">${o.conv}</td><td class="num">${pct(o.conv, o.leads)}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="v2-empty">Nenhum cliente novo nesse período.</div>'}</div>`;

    // ---------- precisa de atenção ----------
    const alertas = [];
    (sel ? [sel] : V).forEach((l) => {
      const n = primeiro(l.nome);
      if (l.retornos_atrasados) alertas.push([l.retornos_atrasados * 3, 'alarm-clock', `${n}: ${plural(l.retornos_atrasados, 'retorno atrasado', 'retornos atrasados')}`, 'clientes esperando contato', l.email]);
      if (l.tarefas_atrasadas) alertas.push([l.tarefas_atrasadas * 3, 'list-checks', `${n}: ${plural(l.tarefas_atrasadas, 'tarefa atrasada', 'tarefas atrasadas')}`, 'prazo vencido', l.email]);
      if (l.leads >= 3 && !l.propostas) alertas.push([l.leads * 2, 'file-x', `${n}: ${plural(l.leads, 'cliente novo', 'clientes novos')} e nenhuma proposta`, esc(rot), l.email]);
      if (l.propostas >= 5 && !l.vendas) alertas.push([l.propostas, 'trending-down', `${n}: ${l.propostas} propostas e nenhuma venda`, esc(rot), l.email]);
      if (l.abertos >= 5 && l.sem_proximo >= l.abertos / 2) alertas.push([l.sem_proximo, 'circle-help', `${n}: ${l.sem_proximo} de ${l.abertos} clientes sem próximo passo`, 'carteira sem data de contato', l.email]);
      const semAtiv = l.ultima_atividade ? Math.floor((Date.now() - new Date(l.ultima_atividade)) / DIA) : null;
      if (l.ativo !== false && (semAtiv == null || semAtiv >= 7)) alertas.push([semAtiv == null ? 50 : semAtiv, 'moon', `${n}: ${semAtiv == null ? 'nunca registrou nada' : 'sem registrar nada há ' + semAtiv + ' dias'}`, 'timeline dos clientes', l.email]);
    });
    alertas.sort((a, b) => b[0] - a[0]);
    const atencao = `<div class="v2-card"><div class="v2-ch"><div><h3>Precisa de atenção</h3><small>O que cada vendedor está deixando passar</small></div><span class="v2-chip t-orange">${alertas.length}</span></div>
      ${alertas.length ? alertas.slice(0, 10).map(([, i, t, s, em]) => `<div class="v2-lst click" onclick="crmDesempenho.resp('${esc(em)}')"><i class="v2-ini">${ic(i)}</i><div class="tx"><b>${esc(t)}</b><small>${s}</small></div>${ic('chevron-right')}</div>`).join('')
        + (alertas.length > 10 ? `<div class="omc-pnota">+ ${plural(alertas.length - 10, 'ponto', 'pontos')} · escolha o vendedor no filtro para ver tudo dele</div>` : '')
        : '<div class="v2-empty">Nada pendente. Equipe em dia.</div>'}</div>`;

    // sem vendedor escolhido a tela fica limpa (17/12, pedido do chefe): só os
    // números da equipe e os quadros; escolhendo um, entram o resumo e os clientes dele
    if (sel) buscarClientes(sel.email);
    const dica = V.length ? `<p class="omc-pnota crd-dica">${ic('user-search')}Escolha um vendedor no filtro "Todos os vendedores" para ver o resumo dele e cada cliente, com as propostas e as vendas.</p>` : '';
    container.innerHTML = `
      ${barraHTML(V)}
      ${kpis1}
      ${kpis2}
      ${sel ? tabela + clientesCard(sel, rot) : dica}
      <div class="v2-row">${carteira}${atencao}</div>
      <div class="v2-row">${perdasCard}${origensCard}</div>`;
    icons();
    if (window.uiV2Filtros) window.uiV2Filtros.aplicar(container);
  }

  // ---------- clientes do vendedor escolhido: cada proposta e venda (17/12) ----------
  const ETAPA = { 'NOVO': ['Novo', 't-gray'], 'PROPOSTA ENVIADA': ['Proposta enviada', 't-blue'], 'EM NEGOCIAÇÃO': ['Em negociação', 't-orange'], 'FECHADO': ['Fechado', 't-green'], 'PERDIDO': ['Perdido', 't-red'] };
  const ABERTO = new Set(['NOVO', 'PROPOSTA ENVIADA', 'EM NEGOCIAÇÃO']);
  const FILTROS = [
    ['todos', 'Todos', () => true],
    ['proposta', 'Com proposta', (c) => Number(c.propostas_total) > 0],
    ['venda', 'Venderam', (c) => !!c.venda],
    ['semprop', 'Sem proposta', (c) => !Number(c.propostas_total)],
    ['perdido', 'Perdidos', (c) => c.status === 'PERDIDO'],
  ];
  function clientesCard(sel, rot) {
    const nome = esc(primeiro(sel.nome));
    const topo = (n) => `<div class="v2-ch"><div><h3>Clientes de ${nome}</h3><small>Cadastrados, com proposta, com venda ou perdidos ${esc(rot)} · clique no cliente para abrir a ficha</small></div>${n != null ? `<span class="v2-chip t-blue">${n}</span>` : ''}</div>`;
    if (!cli.lista) {
      return `<div class="v2-card crd-cli">${topo(null)}<div class="v2-empty">${cli.erro ? esc(cli.erro) : 'Carregando os clientes…'}</div></div>`;
    }
    const L = cli.lista;
    const f = FILTROS.find((x) => x[0] === cliFiltro) || FILTROS[0];
    const lista = L.filter(f[2]);
    const pills = `<div class="v2-pills crd-clpills">${FILTROS.map(([k, t, fn]) => `<button type="button" class="${k === f[0] ? 'on' : ''}" onclick="crmDesempenho.cliFiltro('${k}')">${t}<em>${L.filter(fn).length}</em></button>`).join('')}</div>`;

    const etapa = (c) => { const e = ETAPA[c.status] || ['Sem etapa', 't-gray']; return `<span class="v2-chip ${e[1]}">${e[0]}</span>`; };
    const tipoChip = (c) => (c.tipo === 'lead' ? ' <span class="v2-chip t-blue crd-tipo">Lead Meta</span>' : c.tipo === 'om' ? ' <span class="v2-chip t-green crd-tipo">O&amp;M</span>' : '');
    const sobre = (c) => [c.cidade ? esc(c.cidade) : '', `cadastro ${dataCurta(c.created_at)}`, c.origem ? esc(origemBonito(c.origem)) : ''].filter(Boolean).join(' · ');
    const props = (c) => {
      const t = Number(c.propostas_total) || 0;
      if (!t) return { a: '<span class="crd-mut">nenhuma</span>', b: '' };
      const p = c.ultima_proposta || {};
      const noPer = Number(c.propostas_periodo) || 0;
      const qtd = `${plural(t, 'proposta', 'propostas')}${noPer && noPer < t ? ` (${noPer} no período)` : ''}`;
      const ult = [Number(p.valor) ? brl(p.valor) : '', Number(p.kwp) ? `${num(p.kwp, 2)} kWp` : ''].filter(Boolean).join(' · ');
      const vista = p.vista ? `<span class="crd-ok">vista${p.vista_em ? ' em ' + dataCurta(p.vista_em) : ''}</span>` : '<span class="crd-mut">não vista</span>';
      return { a: `${qtd}${ult ? ` · ${t > 1 ? 'última ' : ''}${ult}` : ''}`, b: `feita ${dataCurta(p.em)} · ${vista}` };
    };
    const venda = (c) => {
      if (c.venda) return { a: `<b>${brl(c.venda.valor)}</b>`, b: `${dataCurta(c.venda.em)}${Number(c.venda.kwp) ? ' · ' + num(c.venda.kwp, 2) + ' kWp' : ''}` };
      if (c.status === 'PERDIDO') return { a: '<span class="omc-red">perdido</span>', b: c.motivo_perda ? esc(cap(c.motivo_perda)) : '' };
      return { a: '<span class="crd-mut">—</span>', b: '' };
    };
    const prox = (c) => {
      if (!ABERTO.has(c.status)) return '<span class="crd-mut">—</span>';
      if (!c.proxima_acao_em) return '<span class="crd-mut">sem data</span>';
      return new Date(c.proxima_acao_em) < new Date() ? `<span class="omc-red">atrasado · ${dataCurta(c.proxima_acao_em)}</span>` : dataCurta(c.proxima_acao_em);
    };
    const vis = lista.slice(0, cliMostrar);
    const abrir = (c) => `onclick="openCrm360('${esc(c.id)}')"`;
    const linhas = vis.map((c) => {
      const p = props(c); const v = venda(c);
      return `<tr ${abrir(c)}>
        <td><div class="crd-nm"><b>${esc(c.nome || 'Sem nome')}${tipoChip(c)}</b><small class="crd-un">${sobre(c)}</small></div></td>
        <td>${etapa(c)}</td>
        <td><div class="crd-nm"><span>${p.a}</span>${p.b ? `<small class="crd-un">${p.b}</small>` : ''}</div></td>
        <td><div class="crd-nm"><span>${v.a}</span>${v.b ? `<small class="crd-un">${v.b}</small>` : ''}</div></td>
        <td class="crd-nowrap">${prox(c)}</td>
        <td class="crd-nowrap">${ultima(c.ultima_atividade)}</td>
      </tr>`;
    }).join('');
    const cartoes = vis.map((c) => {
      const p = props(c); const v = venda(c);
      return `<div class="crd-clc" ${abrir(c)}>
        <div class="crd-clc-top"><div class="crd-nm"><b>${esc(c.nome || 'Sem nome')}${tipoChip(c)}</b><small class="crd-un">${sobre(c)}</small></div>${etapa(c)}</div>
        <div class="crd-clc-l"><small>Propostas</small><span>${p.a}${p.b ? `<br><small class="crd-un">${p.b}</small>` : ''}</span></div>
        <div class="crd-clc-l"><small>Venda</small><span>${v.a}${v.b ? ` <small class="crd-un">${v.b}</small>` : ''}</span></div>
        <div class="crd-clc-l"><small>Próximo contato</small><span>${prox(c)} <small class="crd-un">· última atividade ${ultima(c.ultima_atividade)}</small></span></div>
      </div>`;
    }).join('');
    const resto = lista.length - vis.length;
    return `<div class="v2-card crd-cli">${topo(L.length)}${L.length ? pills : ''}
      ${lista.length ? `<div class="crd-cllist">${cartoes}</div>
      <div class="v2-tscroll crd-cltab"><table class="v2-table omc-tab"><thead><tr><th>Cliente</th><th>Etapa</th><th>Propostas</th><th>Venda</th><th>Próximo contato</th><th>Última atividade</th></tr></thead><tbody>${linhas}</tbody></table></div>
      ${resto > 0 ? `<div class="crd-mais"><button class="v2-btn2" onclick="crmDesempenho.mais()">Mostrar mais ${Math.min(50, resto)} de ${resto}</button></div>` : ''}`
        : `<div class="v2-empty">${L.length ? 'Nenhum cliente nesse filtro.' : `Nenhum cliente de ${nome} com movimento nesse período.`}</div>`}
    </div>`;
  }

  function redesenhar() { if (typeof renderContent === 'function') renderContent(); }
  function repintar() {
    const box = document.getElementById('main-container');
    if (box && dados && state.activeTab === 'desempenho') pintar(box); else redesenhar();
  }

  window.renderComercialDesempenho = render;
  window.crmDesempenho = {
    resp(v) { state.crmDesResp = v || ''; cliFiltro = 'todos'; cliMostrar = 50; repintar(); },
    cliFiltro(k) { cliFiltro = k; cliMostrar = 50; repintar(); },
    mais() { cliMostrar += 50; repintar(); },
    unidade(v) { state.crmDesResp = ''; setAdminScopeFranquia(v); },
    tipo(v) { tipo = TIPOS[v] ? v : ''; try { localStorage.setItem('crm_desempenho_tipo', tipo); } catch (_) {} cliFiltro = 'todos'; cliMostrar = 50; redesenhar(); },
    periodo(k) {
      per.k = k;
      if (k === 'custom' && (!per.de || !per.ate)) { const h = hoje0(); per.de = ymd(new Date(h.getFullYear(), h.getMonth(), 1)); per.ate = ymd(h); }
      guardar(); redesenhar();
    },
    data(campo, v) {
      per[campo] = v;
      if (per.de && per.ate && per.de > per.ate) { if (typeof showToast === 'function') showToast('A data inicial é depois da final.'); return; }
      guardar(); redesenhar();
    },
  };
})();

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

  // ---------- período (só Personalizado; sem datas = desde o início) ----------
  const DIA = 864e5;
  const hoje0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const deYmd = (s) => { if (!s) return null; const [a, m, d] = String(s).slice(0, 10).split('-').map(Number); return a ? new Date(a, m - 1, d) : null; };
  const ddmm = (d) => (d ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '—');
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

  function buscar() {
    const args = { p_ini: filtrando() ? per.de : null, p_fim: filtrando() ? per.ate : null, p_franquia: escopoFranquia() };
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
    setMeta(`${sel ? esc(sel.nome) : plural(V.length, 'vendedor', 'vendedores')} · ${rot}`);

    const kpi = (l, v, i, cor, f) => `<div class="v2-card v2-kpi" style="cursor:default"><div class="h"><span>${l}</span><div class="ic" style="background:${cor}1F;color:${cor}">${ic(i)}</div></div><div class="v">${v}</div><div class="foot"><span>${f}</span></div></div>`;
    const kpis1 = `<div class="v2-kpis crd-kpis">
      ${kpi('Valor vendido', brl(T.valor), 'wallet', '#FAA519', T.vendas ? `ticket médio ${brl(T.valor / T.vendas)}` : 'nenhuma venda')}
      ${kpi('Vendas', T.vendas, 'trophy', '#1FA971', T.vAntes ? `${T.vendas - T.vAntes} de contatos do período · ${T.vAntes} de contatos anteriores` : `${num(T.kwp, 2)} kWp vendidos`)}
      ${kpi('Propostas feitas', T.propostas, 'file-signature', '#008FD4', `${T.vistas} vistas pelo cliente (${pct(T.vistas, T.propostas)})`)}
      ${kpi('Conversão em venda', pct(T.conv, T.leads), 'trending-up', '#808284', T.leads ? `${T.conv} dos ${T.leads} contatos do período viraram venda` : 'nenhum contato registrado no período')}
    </div>`;
    const kpis2 = `<div class="v2-kpis crd-kpis">
      ${kpi('Contatos registrados na plataforma', T.leads, 'user-plus', '#008FD4', 'clientes cadastrados no período')}
      ${kpi('Até a 1ª proposta', dias(T.p1), 'timer', '#808284', 'do cadastro do contato à 1ª proposta')}
      ${kpi('Ciclo de venda', dias(T.ciclo), 'hourglass', '#808284', 'do cadastro do contato até a venda')}
      ${kpi('Perdidos', T.perdidos, 'archive-x', '#D14343', 'clientes marcados como perdidos')}
    </div>`;

    // ---------- tabela por vendedor ----------
    const mx = Math.max(1, ...V.map((l) => Number(l.valor) || 0));
    const ultima = (d) => { if (!d) return 'nunca'; const n = Math.floor((hoje0() - new Date(new Date(d).setHours(0, 0, 0, 0))) / DIA); return n <= 0 ? 'hoje' : n === 1 ? 'ontem' : `há ${n} dias`; };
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
          ${est('Contatos', l.leads)}${est('Propostas', l.propostas)}${est('Conversão', pct(l.leads_convertidos, l.leads))}
          ${est('Ticket', l.vendas ? brl(l.valor / l.vendas) : '—')}${est('1ª proposta', diasCurto(l.primeira_prop_dias))}${est('Ciclo', diasCurto(l.ciclo_dias))}
          ${est('Meta do mês', metaCel(l))}${est('Carteira', l.abertos)}${est('Perdidos', l.perdidos || '—', l.perdidos ? 'omc-red' : '')}
        </div>
        <div class="crd-mfoot">${pend.length ? pend.join(' · ') + ' · ' : ''}última atividade ${ultima(l.ultima_atividade)}</div>
      </div>`;
    }).join('')}</div>`;
    const th = (t, title, cls = 'num') => `<th class="${cls}"${title ? ` title="${esc(title)}"` : ''}>${t}</th>`;
    const tabela = `<div class="v2-card">
      <div class="v2-ch"><div><h3>${sel ? esc(sel.nome) : 'Por vendedor'}</h3><small>${sel ? 'Só os números dele · "Ver todos" volta para a equipe' : '<span class="hide-m">Clique numa pessoa para ver só os números dela · passe o mouse no título da coluna para ver o que ela conta</span><span class="show-m">Toque numa pessoa para ver só os números dela</span>'}</small></div>${r ? `<button class="v2-btn2" onclick="crmDesempenho.resp('')">${ic('x')}Ver todos</button>` : ''}</div>
      ${V.length ? `${cartoesM}<div class="v2-tscroll crd-tabwrap"><table class="v2-table omc-tab crd-tab"><thead><tr>
        <th>Vendedor</th>
        ${th('Contatos', 'Contatos registrados: clientes cadastrados no período')}
        ${th('Propostas', 'Propostas feitas no período')}
        ${th('Vistas', 'Propostas do período que o cliente abriu', 'num hide-m')}
        ${th('Vendas', 'Vendas registradas no período, inclusive de contatos cadastrados antes dele')}
        ${th('Conversão', 'Dos contatos cadastrados no período, quantos viraram venda até o fim dele')}
        <th>Valor vendido</th>
        ${th('Ticket', 'Valor vendido ÷ vendas', 'num hide-m')}
        ${th('kWp', 'Potência vendida', 'num hide-m')}
        ${th('1ª proposta', 'Tempo médio do cadastro do contato até a 1ª proposta', 'num hide-m')}
        ${th('Ciclo', 'Tempo médio do cadastro do contato até a venda', 'num hide-m')}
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
    const origensCard = `<div class="v2-card"><div class="v2-ch"><div><h3>De onde vêm os contatos</h3><small>Contatos cadastrados no período e quantos deles já viraram venda</small></div></div>
      ${oris.length ? `<div class="v2-tscroll"><table class="v2-table omc-tab"><thead><tr><th>Origem</th><th class="num">Contatos</th><th class="num">Viraram venda</th><th class="num">Conversão</th></tr></thead><tbody>
        ${oris.map(([k, o]) => `<tr style="cursor:default"><td>${esc(cap(k))}</td><td class="num">${o.leads}</td><td class="num">${o.conv}</td><td class="num">${pct(o.conv, o.leads)}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="v2-empty">Nenhum contato registrado nesse período.</div>'}</div>`;

    // ---------- precisa de atenção ----------
    const alertas = [];
    (sel ? [sel] : V).forEach((l) => {
      const n = primeiro(l.nome);
      if (l.retornos_atrasados) alertas.push([l.retornos_atrasados * 3, 'alarm-clock', `${n}: ${plural(l.retornos_atrasados, 'retorno atrasado', 'retornos atrasados')}`, 'clientes esperando contato', l.email]);
      if (l.tarefas_atrasadas) alertas.push([l.tarefas_atrasadas * 3, 'list-checks', `${n}: ${plural(l.tarefas_atrasadas, 'tarefa atrasada', 'tarefas atrasadas')}`, 'prazo vencido', l.email]);
      if (l.leads >= 3 && !l.propostas) alertas.push([l.leads * 2, 'file-x', `${n}: ${plural(l.leads, 'contato registrado', 'contatos registrados')} e nenhuma proposta`, esc(rot), l.email]);
      if (l.propostas >= 5 && !l.vendas) alertas.push([l.propostas, 'trending-down', `${n}: ${l.propostas} propostas e nenhuma venda`, esc(rot), l.email]);
      if (l.abertos >= 5 && l.sem_proximo >= l.abertos / 2) alertas.push([l.sem_proximo, 'circle-help', `${n}: ${l.sem_proximo} de ${l.abertos} clientes sem próximo passo`, 'carteira sem data de contato', l.email]);
      const semAtiv = l.ultima_atividade ? Math.floor((Date.now() - new Date(l.ultima_atividade)) / DIA) : null;
      if (l.ativo !== false && (semAtiv == null || semAtiv >= 7)) alertas.push([semAtiv == null ? 50 : semAtiv, 'moon', `${n}: ${semAtiv == null ? 'nunca registrou nada' : 'sem registrar nada há ' + semAtiv + ' dias'}`, 'timeline dos clientes', l.email]);
    });
    alertas.sort((a, b) => b[0] - a[0]);
    const atencao = `<div class="v2-card"><div class="v2-ch"><div><h3>Precisa de atenção</h3><small>O que cada vendedor está deixando passar</small></div><span class="v2-chip t-orange">${alertas.length}</span></div>
      ${alertas.length ? alertas.slice(0, 10).map(([, i, t, s, em]) => `<div class="v2-lst click" onclick="crmDesempenho.resp('${esc(em)}')"><i class="v2-ini">${ic(i)}</i><div class="tx"><b>${esc(t)}</b><small>${s}</small></div>${ic('chevron-right')}</div>`).join('')
        + (alertas.length > 10 ? `<div class="omc-pnota">+ ${plural(alertas.length - 10, 'ponto', 'pontos')} na tabela acima</div>` : '')
        : '<div class="v2-empty">Nada pendente. Equipe em dia.</div>'}</div>`;

    container.innerHTML = `
      ${barraHTML(V)}
      ${kpis1}
      ${kpis2}
      ${tabela}
      <div class="v2-row">${carteira}${atencao}</div>
      <div class="v2-row">${perdasCard}${origensCard}</div>`;
    icons();
    if (window.uiV2Filtros) window.uiV2Filtros.aplicar(container);
  }

  function redesenhar() { if (typeof renderContent === 'function') renderContent(); }
  function repintar() {
    const box = document.getElementById('main-container');
    if (box && dados && state.activeTab === 'desempenho') pintar(box); else redesenhar();
  }

  window.renderComercialDesempenho = render;
  window.crmDesempenho = {
    resp(v) { state.crmDesResp = v || ''; repintar(); },
    unidade(v) { state.crmDesResp = ''; setAdminScopeFranquia(v); },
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

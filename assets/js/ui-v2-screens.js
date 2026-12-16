// ==========================================
// VISUAL NOVO (v2) — TELAS RECONSTRUÍDAS
// ------------------------------------------
// Cada tela nova substitui o render antigo SÓ quando o v2 está ativo:
// a função original é guardada e chamada normalmente no visual de sempre.
// Os números saem dos mesmos cálculos/filtros do portal (dashboard.js etc.);
// aqui muda só a apresentação.
// ==========================================

(function () {
  if (!window.uiV2) return;

  const has = (fn) => typeof window[fn] === 'function';
  const esc = (s) => (has('escapeHTML') ? escapeHTML(String(s ?? '')) : String(s ?? ''));
  const ic = (name, extra = '') => `<i data-lucide="${name}" ${extra}></i>`;
  const money = (v) => (has('formatCurrency') ? formatCurrency(Number(v) || 0) : 'R$ ' + (Number(v) || 0).toFixed(2));
  const moneyC = (v) => (has('formatCurrencyCompact') ? formatCurrencyCompact(Number(v) || 0) : money(v));

  // Rodapé das listas: "Carregar mais · X de Y" enquanto falta; no fim, uma linha
  // com o total, pra quem rolou até o fim não ter que voltar ao topo pra saber quantos são.
  // nome = 'cliente|clientes'. "Voltar ao topo" só em lista comprida.
  function fimListaHtml(total, nome) {
    const [um, varios] = String(nome).split('|');
    const n = Number(total) || 0;
    const topo = n > 8 ? `<button type="button" onclick="window.scrollTo({ top: 0, behavior: 'smooth' })">${ic('arrow-up')}Voltar ao topo</button>` : '';
    return `<div class="v2-fim"><div class="m"><span>${ic('circle-check')}Fim da lista · <b>${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}</b></span>${topo}</div></div>`;
  }
  function rodapeLista(mostrando, total, onclick, nome) {
    if (total > mostrando) return `<div class="v2-more"><button class="v2-btn2" onclick="${onclick}">${ic('chevrons-down')}Carregar mais · ${mostrando} de ${total}</button></div>`;
    return total ? fimListaHtml(total, nome) : '';
  }
  const cap = (s) => { const t = String(s || '').toLocaleLowerCase('pt-BR'); return t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1); };

  // ---- ícone no lugar das iniciais: pessoa física x empresa ----
  // Mesma regra de documentos.js (tipo salvo no contrato; senão CPF/CNPJ pelos
  // dígitos); sem documento, nomes típicos de empresa também contam como PJ.
  const PJ_NOME = /\b(LTDA|EIRELI|S\/?A|EPP|MEI|ME|CONDOM[IÍ]NIO|IGREJA|ASSOCIA[CÇ][AÃ]O|COOPERATIVA|EMPRESA|COM[EÉ]RCIO|IND[UÚ]STRIA|FAZENDA|AGROPECU[AÁ]RIA|SUPERMERCADO|MERCADO|POSTO|HOTEL|POUSADA|CL[IÍ]NICA|HOSPITAL|FARM[AÁ]CIA|PREFEITURA|ESCOLA|COL[EÉ]GIO|INSTITUTO|FUNDA[CÇ][AÃ]O|SINDICATO|CONSTRUTORA|TRANSPORTADORA|LOJA|RESTAURANTE|PANIFICADORA|PADARIA)\b/i;
  let cliMap = null, cliSrc = null;
  function tipoCliente(cliente, nome) {
    let c = cliente;
    if (c && typeof c !== 'object') {
      if (cliSrc !== state.clientes) { cliSrc = state.clientes; cliMap = new Map((state.clientes || []).map((x) => [String(x.id), x])); }
      c = cliMap.get(String(c));
    }
    const salvo = c && c.documentos_dados && c.documentos_dados.tipo_pessoa;
    if (salvo === 'PJ' || salvo === 'PF') return salvo;
    const dig = String((c && c.documento) || '').replace(/\D/g, '').length;
    if (dig === 14) return 'PJ';
    if (dig === 11) return 'PF';
    return PJ_NOME.test(String((c && c.nome) || nome || '')) ? 'PJ' : 'PF';
  }
  // No celular a pessoa física aparece com as iniciais numa bolinha colorida
  // (data-ini + --avc, ver mobile.css); empresa continua com o prédio.
  const AV_CORES = ['#008FD4', '#FAA519', '#1FA971', '#8E7CF0', '#E0729B', '#808284'];
  const AV_PULA = new Set(['DA', 'DE', 'DO', 'DAS', 'DOS', 'E', 'EM']);
  function iniciais(nome) {
    const p = String(nome || '').toUpperCase().split(/\s+/).map((w) => w.replace(/[^A-ZÀ-Ý]/g, '')).filter((w) => w && !AV_PULA.has(w));
    return p.length ? p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '') : '';
  }
  function corAvatar(nome) {
    let h = 0;
    for (const ch of String(nome || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return AV_CORES[h % AV_CORES.length];
  }
  const avCliente = (cliente, nome, extra = '') => {
    const pj = tipoCliente(cliente, nome) === 'PJ';
    const n = nome || (cliente && typeof cliente === 'object' ? cliente.nome : '');
    const ini = pj ? '' : iniciais(n);
    return `<i class="v2-ini ${pj ? 'pj' : 'pf'} ${extra}" title="${pj ? 'Empresa' : 'Pessoa física'}"${ini ? ` data-ini="${esc(ini)}" style="--avc:${corAvatar(n)}"` : ''}>${ic(pj ? 'building-2' : 'user')}</i>`;
  };
  const celular = () => window.matchMedia('(max-width: 760px)').matches;
  const avPessoa = (cls = '', style = '') => `<i class="v2-ini ${cls}" ${style ? `style="${style}"` : ''}>${ic('user')}</i>`;
  const avFranquia = () => `<i class="v2-ini">${ic('store')}</i>`;
  window.uiV2TipoCliente = tipoCliente;

  // ---- vistoria (controle mínimo na ficha; clientes.vistoria_*) ----
  // [rótulo na ficha, ícone, cor da etiqueta]
  const VIS_ST = {
    a_agendar: ['A agendar', 'calendar-clock', 't-gray'],
    agendada: ['Agendada', 'calendar-check', 't-blue'],
    realizada: ['Realizada', 'clipboard-check', 't-green'],
    pendencia: ['Com pendência', 'triangle-alert', 't-orange'],
  };
  const dm = (d) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  function vistoriaInfo(c) {
    const st = c && VIS_ST[c.vistoria_status] ? c.vistoria_status : '';
    if (!st) return null;
    const data = c.vistoria_data ? new Date(c.vistoria_data) : null;
    const valida = data && !Number.isNaN(data.getTime());
    const atrasada = st === 'agendada' && valida && data < new Date();
    const [label, icon, cls] = VIS_ST[st];
    const curto = st === 'agendada' ? (valida ? `${atrasada ? 'Vistoria atrasada · ' : 'Vistoria '}${dm(data)}` : 'Vistoria agendada')
      : st === 'a_agendar' ? 'Vistoria a agendar' : st === 'realizada' ? 'Vistoria feita' : 'Vistoria c/ pendência';
    return { st, label, icon, cls: atrasada ? 't-red' : cls, curto, data: valida ? data : null, atrasada };
  }
  const vistoriaChip = (c) => {
    const v = vistoriaInfo(c);
    if (!v) return '';
    const dica = [v.label, c.vistoria_responsavel, c.vistoria_obs].filter(Boolean).join(' · ');
    return `<span class="v2-chip v2-vischip ${v.cls}" title="${esc(dica)}">${ic(v.icon)}${esc(v.curto)}</span>`;
  };
  window.uiV2VistoriaInfo = { info: vistoriaInfo, chip: vistoriaChip, ST: VIS_ST };
  // etapa do projeto na engenharia (eng-v2.js)
  const engChip = (c) => (typeof window.engSeloCard === 'function' ? window.engSeloCard(c) : '');

  // ---- lead dos formulários de anúncio do Meta (origem 'meta', clientes.lead_meta) ----
  // "Sem contato" = ainda em NOVO, sem follow-up e sem atividade depois da que o
  // sistema registra na chegada do lead (essa nasce junto com o cliente).
  const LEAD_META_FOLGA_MS = 60 * 1000;
  function leadMetaInfo(c) {
    if (!c || c.origem !== 'meta') return null;
    const chegou = new Date((c.lead_meta && c.lead_meta.recebido_em) || c.created_at);
    const ultima = state.crmLastAtividade && state.crmLastAtividade[c.id] ? new Date(state.crmLastAtividade[c.id].last_at) : null;
    const contatado = normalizeClientStatus(c.status) !== 'NOVO' || !!c.proxima_acao_em
      || (ultima && ultima - new Date(c.created_at) > LEAD_META_FOLGA_MS);
    return { chegou: Number.isNaN(chegou.getTime()) ? null : chegou, semContato: !contatado };
  }
  function leadMetaHa(d) {
    const min = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
    if (min < 60) return `há ${min || 1} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `há ${h} h`;
    const dias = Math.floor(h / 24);
    return `há ${dias} dia${dias > 1 ? 's' : ''}`;
  }
  // comData: na coluna "Cadastro" da lista o selo ocupa o lugar da data
  const leadMetaChip = (c, comData) => {
    const m = leadMetaInfo(c);
    if (!m) return '';
    const quando = m.chegou ? (m.semContato ? ` · ${leadMetaHa(m.chegou)}` : comData ? ` · ${dm(m.chegou)}` : '') : '';
    const dica = m.semContato ? 'Lead do anúncio do Meta, ainda sem contato registrado' : 'Lead do anúncio do Meta';
    return `<span class="v2-chip v2-vischip v2-leadmeta ${m.semContato ? 't-orange' : 't-blue'}" title="${dica}">${ic('megaphone')}Meta${quando}</span>`;
  };
  window.uiV2LeadMeta = { info: leadMetaInfo, chip: leadMetaChip, ha: leadMetaHa };
  // cliente que nasceu no O&M (clientes.veio_do_om, gravado por create_om_cliente).
  // 'data': "O&M · 12/11" (lista); 'longo': "Veio do O&M" (kanban)
  const veioOmChip = (c, modo) => {
    if (!c || !c.veio_do_om) return '';
    const d = c.created_at ? new Date(c.created_at) : null;
    const ok = d && !Number.isNaN(d.getTime());
    const tx = modo === 'longo' ? 'Veio do O&amp;M' : `O&amp;M${modo === 'data' && ok ? ' · ' + dm(d) : ''}`;
    return `<span class="v2-chip v2-vischip v2-leadmeta v2-veioom t-green" title="Cliente cadastrado pelo O&amp;M${ok ? ' em ' + dm(d) : ''}">${ic('wrench')}${tx}</span>`;
  };

  // Título/subtítulo da barra de cima (lido pelo ui-v2-shell.js)
  function setPageMeta(key, title, sub) {
    window.uiV2PageMeta = { key, title, sub };
    if (window.uiV2Shell) window.uiV2Shell.refresh();
  }

  function delta(current, previous, periodo) {
    if (periodo.geral || !previous) return '';
    const d = ((current - previous) / previous) * 100;
    const up = d >= 0.5, down = d <= -0.5;
    const cls = up ? 'up' : down ? 'down' : 'flat';
    return `<span class="v2-delta ${cls}">${ic(up ? 'trending-up' : down ? 'trending-down' : 'minus')}${d >= 0 ? '+' : ''}${d.toFixed(0)}% ${esc(periodo.deltaLabel)}</span>`;
  }

  const PROP_ST = { GERADA: ['Gerada', 't-gray'], ENVIADA: ['Enviada', 't-blue'], VISTA: ['Vista', 't-orange'], ACEITA: ['Aceita', 't-green'] };

  // ==================== PARA HOJE (fila do crm-fila.js, sem fetch novo) ====================
  const FILA_V2 = {
    followup_vencido: ['alarm-clock', 't-red', 'Atrasado'],
    followup_hoje: ['alarm-clock', 't-orange', 'Hoje'],
    proposta_vista: ['flame', 't-orange', 'Abriu a proposta'],
    proposta_sem_resposta: ['send', 't-blue', 'Sem resposta'],
    novo_sem_contato: ['user-plus', 't-green', 'Lead novo'],
    parado: ['snowflake', 't-gray', 'Parado'],
  };
  const HOJE_PREVIA = 5;
  const hoje = { modo: 'todos', tudo: false };
  function paraHojeHTML() {
    let itens = has('buildFilaDoDia') ? buildFilaDoDia() : [];
    const vendSel = String(state.dashVendedor || 'all').toLowerCase();
    if (vendSel !== 'all' && has('canUseDashVendedorFilter') && canUseDashVendedorFilter()) itens = itens.filter((i) => String(i.client.vendedor_email || '').toLowerCase() === vendSel);
    const quentes = itens.filter((i) => i.tipo === 'proposta_vista');
    const lista = hoje.modo === 'quentes' ? quentes : itens;
    const vis = hoje.tudo ? lista : lista.slice(0, HOJE_PREVIA);
    const resto = lista.length - vis.length;
    const mostraVend = state.isAdmin || (state.isGestor && state.gestorViewAll);
    const linha = (i) => {
      const c = i.client;
      const t = FILA_V2[i.tipo] || FILA_V2.parado;
      const wa = has('buildClientWhatsappLink') ? buildClientWhatsappLink(c) : '';
      const vend = mostraVend && c.vendedor_email ? ' · ' + esc(vendNome(c.vendedor_email).split(' ')[0]) : '';
      return `<div class="v2-hj" role="button" tabindex="0" onclick="openCrm360('${esc(c.id)}')">
        <i class="v2-hjic ${t[1]}">${ic(t[0])}</i>
        <div class="tx"><b><span>${esc(c.nome || 'Cliente')}</span>${i.valor > 0 ? `<em>${moneyC(i.valor)}</em>` : ''}</b>
          <small><span class="v2-chip ${t[1]}">${t[2]}</span>${esc(i.detalhe)}${vend}</small></div>
        <div class="ac" onclick="event.stopPropagation()">
          ${wa ? `<a href="${esc(wa)}" target="_blank" rel="noopener noreferrer" title="Abrir WhatsApp">${ic('message-circle')}</a>` : ''}
          <button type="button" title="Registrar contato" onclick="filaConcluir('${esc(c.id)}')">${ic('check')}</button>
        </div></div>`;
    };
    const vazio = hoje.modo === 'quentes'
      ? 'Ninguém abriu proposta nos últimos 7 dias.'
      : 'Nenhum cliente pedindo atenção agora. Bom momento para prospectar.';
    return `
      <div class="v2-card v2-hoje" id="v2-hoje">
        <div class="v2-ch"><div><h3>Para hoje</h3><small>${itens.length ? `${itens.length} cliente${itens.length > 1 ? 's' : ''} esperando você` : 'Tudo em dia'}</small></div>
          <button class="v2-hjnova" onclick="openNovaPropostaPicker()">${ic('file-plus-2')}Nova proposta</button></div>
        ${itens.length ? `<div class="v2-seg flat v2-hjseg"><button class="${hoje.modo === 'todos' ? 'on' : ''}" onclick="uiV2Screens.setHoje('todos')">Todos · ${itens.length}</button><button class="${hoje.modo === 'quentes' ? 'on' : ''}" onclick="uiV2Screens.setHoje('quentes')">${ic('flame')}Abriram a proposta · ${quentes.length}</button></div>` : ''}
        ${vis.length ? vis.map(linha).join('') : `<div class="v2-hjvazio">${ic(hoje.modo === 'quentes' ? 'flame' : 'check-check')}<span>${vazio}</span></div>`}
        ${resto > 0 ? `<button class="v2-hjmais" onclick="uiV2Screens.hojeTudo(true)">Ver os outros ${resto}${ic('chevron-down')}</button>`
          : (hoje.tudo && lista.length > HOJE_PREVIA ? `<button class="v2-hjmais" onclick="uiV2Screens.hojeTudo(false)">Mostrar menos${ic('chevron-up')}</button>` : '')}
      </div>`;
  }
  function repintarHoje() {
    const el = document.getElementById('v2-hoje');
    if (!el) return;
    el.outerHTML = paraHojeHTML();
    if (window.lucide) window.lucide.createIcons();
  }

  // ==================== VISÃO GERAL (Comercial) ====================
  function renderDashboardV2(container) {
    container.className = 'v2s v2-dash';

    // --- mesmos filtros do dashboard.js: escopo → franquia → vendedor → período
    const clientesScope = getDashboardScopedRows(state.clientes || []);
    const propostasScope = getDashboardScopedRows(state.propostas || []);
    const vendasScope = getDashboardScopedRows(state.vendas || []);
    const vendedorOptions = getDashboardVendedorOptions([clientesScope, propostasScope, vendasScope]);
    if (String(state.dashVendedor || 'all').toLowerCase() !== 'all' && !vendedorOptions.includes(String(state.dashVendedor).toLowerCase())) state.dashVendedor = 'all';
    const clientesDash = applyDashboardVendedorFilter(clientesScope);
    const propostasDash = applyDashboardVendedorFilter(propostasScope);
    const vendasDash = applyDashboardVendedorFilter(vendasScope);

    const now = new Date();
    const currMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (!state.dashPeriod) state.dashPeriod = currMonth;
    const months = [...new Set([...clientesDash, ...propostasDash, ...vendasDash].map((r) => toMonthKey(r.created_at)).filter(Boolean))].sort().reverse();
    if (!months.includes(currMonth)) months.unshift(currMonth);
    const raw = String(state.dashPeriod);
    const valido = raw === 'all' || raw === 'last3' || (DASH_MONTH_KEY_RE.test(raw) && months.includes(raw)) || resolveDashPeriod(raw).kind === 'custom';
    if (!valido) state.dashPeriod = currMonth;
    const periodo = resolveDashPeriod(state.dashPeriod);
    const geral = periodo.geral;
    const inRange = (rows, a, b) => rows.filter((r) => isDateWithinDashboardRange(r.created_at, a, b));
    const clientesPer = geral ? clientesDash : inRange(clientesDash, periodo.start, periodo.end);
    const propostasPer = geral ? propostasDash : inRange(propostasDash, periodo.start, periodo.end);
    const vendasPer = geral ? vendasDash : inRange(vendasDash, periodo.start, periodo.end);
    const clientesPrev = geral ? [] : inRange(clientesDash, periodo.prevStart, periodo.prevEnd);
    const propostasPrev = geral ? [] : inRange(propostasDash, periodo.prevStart, periodo.prevEnd);
    const vendasPrev = geral ? [] : inRange(vendasDash, periodo.prevStart, periodo.prevEnd);

    const total = vendasPer.reduce((s, v) => s + (Number(v.kit_price) || 0), 0);
    const totalPrev = vendasPrev.reduce((s, v) => s + (Number(v.kit_price) || 0), 0);
    const qtd = vendasPer.length;
    const ticket = qtd ? total / qtd : 0;
    const convPV = propostasPer.length ? Math.round((qtd / propostasPer.length) * 100) : null;

    const funil = { NOVO: 0, 'PROPOSTA ENVIADA': 0, 'EM NEGOCIAÇÃO': 0, FECHADO: 0 };
    clientesPer.forEach((c) => { const s = c.status || 'NOVO'; if (funil[s] !== undefined) funil[s]++; else funil.NOVO++; });
    const etapas = ['NOVO', 'PROPOSTA ENVIADA', 'EM NEGOCIAÇÃO', 'FECHADO'];
    const chegou = (k) => etapas.slice(etapas.indexOf(k)).reduce((s, e) => s + (funil[e] || 0), 0);
    const passou = (a, b) => (chegou(a) > 0 ? Math.round((chegou(b) / chegou(a)) * 100) : null);
    const maxF = clientesPer.length || 1;

    // --- contexto
    const ctxFranquia = state.isAdmin
      ? (!state.adminViewAll ? (state.franquiaNome || 'Minha unidade') : (String(state.adminScopeFranquiaId || 'all') === 'all' ? 'Todas as franquias' : getFranquiaNameById(state.adminScopeFranquiaId)))
      : (state.franquiaNome || '');
    const vendSel = String(state.dashVendedor || 'all').toLowerCase();
    const vendFiltrado = vendSel !== 'all' && canUseDashVendedorFilter();
    const ctxVendedor = canUseDashVendedorFilter() ? (vendSel === 'all' ? 'Todos os vendedores' : dashVendedorNome(vendSel)) : 'Minha carteira';

    // --- barra de cima
    const firstName = has('getFirstName') ? getFirstName() : '';
    const greeting = has('getGreeting') ? getGreeting() : 'Olá';
    const hoje = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    // no celular só a data: a unidade já aparece na linha "Exibindo …" logo abaixo
    const celular = window.matchMedia && window.matchMedia('(max-width: 760px)').matches;
    setPageMeta('comercial:dashboard', `${greeting}${firstName ? ', ' + firstName : ''}`, celular ? cap(hoje) : `${cap(hoje)} · ${ctxFranquia || 'Comercial'}`);

    // --- filtros
    const mesAtivo = periodo.kind === 'month' ? periodo.monthKey : '';
    const outroMes = mesAtivo && mesAtivo !== currMonth;
    const customAtivo = periodo.kind === 'custom';
    const pFrom = customAtivo ? periodo.from : `${currMonth}-01`;
    const pTo = customAtivo ? periodo.to : toDashISODate(now);
    const seg = (p, label, on) => `<button class="${on ? 'on' : ''}" onclick="setDashPeriod('${p}')">${label}</button>`;
    const scopeIds = state.isAdmin && state.adminViewAll
      ? [...new Set([...clientesScope, ...propostasScope, ...vendasScope].map((i) => String(i?.franquia_id || '').trim()).filter(Boolean)
          .concat((state.franquiasCatalog || []).map((i) => String(i?.id || '').trim()).filter(Boolean)))].sort((a, b) => getFranquiaNameById(a).localeCompare(getFranquiaNameById(b)))
      : null;
    const filtros = `
      <div class="v2-filters">
        <div class="v2-seg v2-fx" data-titulo="Período">${seg(currMonth, 'Este mês', mesAtivo === currMonth)}${seg('last3', 'Últimos 3 meses', periodo.kind === 'last3')}${seg('all', 'Geral', geral)}</div>
        <select class="v2-select ${outroMes ? 'on' : ''}" onchange="if (this.value) setDashPeriod(this.value)" title="Escolher mês" data-titulo="Outro mês">
          <option value="" ${outroMes ? '' : 'selected'}>Outro mês</option>
          ${months.map((m) => `<option value="${m}" ${outroMes && mesAtivo === m ? 'selected' : ''}>${cap(formatMonthLabel(m))}</option>`).join('')}
        </select>
        <div style="position:relative" id="dash-period-picker-wrap" class="v2-fx" data-titulo="Período personalizado">
          <button type="button" class="v2-pill ${customAtivo ? 'on' : ''}" onclick="toggleDashPeriodPicker(event)">${ic('calendar-range')}${customAtivo ? esc(periodo.label) : 'Período'}</button>
          <div id="dash-period-picker" class="v2-picker hidden">
            <label>De<input id="dash-period-from" type="date" value="${pFrom}"></label>
            <label>Até<input id="dash-period-to" type="date" value="${pTo}"></label>
            <button type="button" class="v2-btnp" onclick="applyDashCustomPeriod()">Aplicar</button>
          </div>
        </div>
        <div class="v2-grow"></div>
        ${scopeIds ? `<select class="v2-select ${String(state.adminScopeFranquiaId || 'all') !== 'all' ? 'on' : ''}" onchange="setAdminScopeFranquia(this.value)"><option value="all">Todas as franquias</option>${scopeIds.map((id) => `<option value="${esc(id)}" ${String(state.adminScopeFranquiaId || 'all') === String(id) ? 'selected' : ''}>${esc(getFranquiaNameById(id))}</option>`).join('')}</select>` : ''}
        ${canUseDashVendedorFilter() ? `<select class="v2-select ${vendFiltrado ? 'on' : ''}" onchange="setDashVendedor(this.value)"><option value="all">Todos os vendedores</option>${vendedorOptions.map((e) => `<option value="${esc(e)}" ${vendSel === e ? 'selected' : ''}>${esc(dashVendedorNome(e))}</option>`).join('')}</select>` : ''}
        <button class="v2-pill" onclick="refreshData()" title="Atualizar dados">${ic('refresh-cw', 'id="refresh-data-icon"')}</button>
      </div>
      <div class="v2-ctx">${ic('eye', 'style="width:14px;height:14px"')}Exibindo <b>${esc(cap(periodo.label))}</b>${ctxFranquia ? ` · <b>${esc(ctxFranquia)}</b>` : ''} · <b>${esc(ctxVendedor)}</b>${vendFiltrado ? `<button class="x" onclick="setDashVendedor('all')">limpar vendedor</button>` : ''}</div>`;

    // --- KPIs
    const kpi = (opts) => `
      <div class="v2-card v2-kpi ${opts.hero ? 'hero' : ''}" onclick="${opts.go}">
        <div class="h"><span>${opts.label}</span><div class="ic" style="background:${opts.color}1F;color:${opts.color}">${ic(opts.icon)}</div></div>
        <div class="v">${opts.value}</div>
        <div class="foot">${opts.delta || ''}<span>${opts.sub}</span></div>
      </div>`;
    const kpis = `<div class="v2-kpis">
      ${kpi({ hero: 1, label: geral ? 'Vendido (toda a base)' : 'Vendido no período', value: moneyC(total), icon: 'badge-dollar-sign', color: '#008FD4', delta: delta(total, totalPrev, periodo), sub: qtd ? `${qtd} venda${qtd > 1 ? 's' : ''} · ticket ${moneyC(ticket)}` : 'nenhuma venda', go: "setTab('vendas')" })}
      ${kpi({ label: 'Propostas', value: propostasPer.length, icon: 'send', color: '#FAA519', delta: delta(propostasPer.length, propostasPrev.length, periodo), sub: geral ? 'orçamentos gerados' : 'criadas no período', go: "setTab('propostas')" })}
      ${kpi({ label: 'Proposta → venda', value: convPV === null ? 'n/d' : convPV + '%', icon: 'target', color: '#1FA971', sub: `${qtd} de ${propostasPer.length} proposta${propostasPer.length === 1 ? '' : 's'}`, go: "setTab('vendas')" })}
      ${kpi({ label: geral ? 'Clientes na carteira' : 'Clientes novos', value: clientesPer.length, icon: 'users', color: '#808284', delta: delta(clientesPer.length, clientesPrev.length, periodo), sub: geral ? 'toda a base' : `carteira total ${clientesDash.length}`, go: "setTab('clientes')" })}
    </div>`;

    // --- vendas por mês (gráfico)
    const S = renderDashboardV2;
    S.meses = S.meses || 6;
    const serie = [];
    for (let i = S.meses - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const v = vendasDash.filter((x) => toMonthKey(x.created_at) === key).reduce((s, x) => s + (Number(x.kit_price) || 0), 0);
      serie.push([d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''), v]);
    }
    const mx = Math.max(...serie.map((x) => x[1]), 1);
    const grafico = `
      <div class="v2-card">
        <div class="v2-ch"><div><h3>Vendas por mês</h3><small>Valor fechado nos últimos meses</small></div>
          <div class="v2-seg flat">${[3, 6, 12].map((n) => `<button class="${S.meses === n ? 'on' : ''}" onclick="uiV2Screens.setMeses(${n})">${n}M</button>`).join('')}</div></div>
        <div class="v2-bars">${serie.map((x, i) => `<div class="v2-bar ${i === serie.length - 1 ? 'last' : ''}"><div class="b" data-v="${moneyC(x[1])}" style="height:0" data-h="${Math.max((x[1] / mx) * 100, x[1] ? 3 : 0)}"></div><span>${esc(x[0])}</span></div>`).join('')}</div>
      </div>`;

    // --- funil
    const fs = (k, label, cls, conv) => `
      <div class="v2-fs"><div class="t"><span>${label}${conv !== null && conv !== undefined ? `<em>${conv}% passaram</em>` : ''}</span><b>${funil[k]}</b></div>
        <div class="v2-track ${cls}"><div style="width:0" data-w="${Math.max(Math.round((funil[k] / maxF) * 100), funil[k] ? 3 : 0)}"></div></div></div>`;
    const funilCard = `
      <div class="v2-card">
        <div class="v2-ch"><div><h3>Funil do período</h3><small>Clientes que entraram, pelo status atual</small></div><button class="v2-ghost" onclick="setTab('clientes')" title="Abrir clientes">${ic('arrow-up-right')}</button></div>
        <div class="v2-funnel">
          ${fs('NOVO', 'Novos', '', passou('NOVO', 'PROPOSTA ENVIADA'))}
          ${fs('PROPOSTA ENVIADA', 'Enviada', '', passou('PROPOSTA ENVIADA', 'EM NEGOCIAÇÃO'))}
          ${fs('EM NEGOCIAÇÃO', 'Em negociação', '', passou('EM NEGOCIAÇÃO', 'FECHADO'))}
          ${fs('FECHADO', 'Fechado', 'o')}
        </div>
        <div class="v2-note">${ic('zap')}<span>Proposta → venda no período: <b>${convPV === null ? 'n/d' : convPV + '%'}</b>${qtd ? ` · ticket médio <b>${moneyC(ticket)}</b>` : ''}</span></div>
      </div>`;

    // --- últimas propostas
    const ultimas = [...propostasDash].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)).slice(0, 6);
    const propostasCard = `
      <div class="v2-card">
        <div class="v2-ch"><div><h3>Últimas propostas</h3><small>As mais recentes do seu recorte</small></div><button class="v2-btn2" onclick="setTab('propostas')">Ver todas${ic('arrow-right')}</button></div>
        ${ultimas.length ? `<div class="v2-tscroll"><table class="v2-table"><thead><tr><th>Cliente</th><th class="hide-m">Kit</th><th>Valor</th><th class="hide-m">Status</th></tr></thead><tbody>
          ${ultimas.map((p) => {
            const st = PROP_ST[String(p.status || 'GERADA').toUpperCase()] || PROP_ST.GERADA;
            const valor = has('propostaPreco') ? propostaPreco(p) : p.kit_price;
            const vistas = Number(p.vista_count) || 0;
            const open = p.cliente_id ? `openCrm360('${esc(p.cliente_id)}','propostas')` : "setTab('propostas')";
            return `<tr onclick="${open}"><td><div class="v2-who">${avCliente(p.cliente_id, p.cliente_nome)}<div>${esc(p.cliente_nome || 'Cliente')}<small>${p.numero ? '#' + esc(p.numero) + ' · ' : ''}${esc(formatDate(p.created_at))}${vistas ? ` · aberta ${vistas}×` : ''}</small></div></div></td>
              <td class="hide-m muted" style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${esc(p.kit_nome || '—')}</td>
              <td style="font-weight:800">${valor ? money(valor) : '—'}</td>
              <td class="hide-m"><span class="v2-chip dot ${st[1]}">${st[0]}</span></td></tr>`;
          }).join('')}
        </tbody></table></div>` : `<div class="v2-empty">Nenhuma proposta ainda.</div>`}
      </div>`;

    // --- ação rápida + comunicados
    const svc = window.comunicadosService;
    const comunicados = svc && typeof svc.listPublished === 'function' ? svc.listPublished() : [];
    const comunicadosCard = `
      <div class="v2-card">
        <div class="v2-ch"><div><h3>Comunicados</h3><small>${comunicados.length ? comunicados.length + ' publicado' + (comunicados.length > 1 ? 's' : '') : 'Nada publicado ainda'}</small></div></div>
        ${comunicados.slice(0, 3).map((c) => {
          const novo = typeof svc.foiLido === 'function' && svc.temRecursosNovos && svc.temRecursosNovos() && !svc.foiLido(c.id);
          return `<div class="v2-com" role="button" tabindex="0" data-com-id="${esc(String(c.id || ''))}" onclick="openDashComunicadoModalById('${encodeURIComponent(String(c.id || ''))}')">
            <img src="${esc(has('safeImageUrl') ? safeImageUrl(c.coverImageUrl, 'assets/img/logo-light.png') : '')}" alt="" loading="lazy" onerror="this.src='assets/img/logo-light.png';this.onerror=null;">
            <div class="tx"><b>${novo ? '<span class="v2-chip t-orange cmv-novo">Novo</span> ' : ''}${esc(c.title || 'Comunicado')}</b><small>${esc(cap(c.type || 'comunicado'))} · ${esc(formatDate(c.publishedAt || c.createdAt))}</small></div></div>`;
        }).join('') || '<div class="v2-empty">Sem comunicados por enquanto.</div>'}
      </div>`;
    const quickCard = paraHojeHTML();

    // --- análise do recorte (admin / gestor com a unidade)
    const mostraAnalise = state.isAdmin || (state.isGestor && state.gestorViewAll);
    let analise = '';
    if (mostraAnalise) {
      const m = buildDashboardAdminMetrics(state.dashPeriod, clientesDash, propostasDash, vendasDash, vendasScope);
      const topFr = state.isAdmin && state.adminViewAll && String(state.adminScopeFranquiaId || 'all') === 'all';
      const vendedores = m.topSellers.length ? m.topSellers.map((s, i) => {
        const sel = vendSel === s.email;
        return `<div class="v2-lst click ${sel ? 'sel' : ''}" onclick="setDashVendedor(decodeURIComponent('${sel ? 'all' : encodeURIComponent(s.email)}'))"><span class="pos">${i + 1}</span>${avPessoa('round ' + (i === 0 ? 'o' : 'g'))}<div class="tx"><b>${esc(s.nome)}</b><small>${s.qtd} venda${s.qtd > 1 ? 's' : ''} · ticket ${moneyC(s.ticket)}${sel ? ' · filtrando' : ''}</small></div><div class="val">${moneyC(s.total)}</div></div>`;
      }).join('') : '<div class="v2-empty">Sem vendas no recorte.</div>';
      const franquias = m.topFranchises.length ? m.topFranchises.map((f, i) => `<div class="v2-lst"><span class="pos">${i + 1}</span>${avFranquia()}<div class="tx"><b>${esc(f.nome)}</b><small>${f.qtd} venda${f.qtd > 1 ? 's' : ''}</small></div><div class="val">${moneyC(f.total)}</div></div>`).join('') : '<div class="v2-empty">Sem vendas no recorte.</div>';
      const parados = m.aging.map((a) => `<div class="v2-lst"><i class="v2-ini ${a.qty ? 'o' : 'g'}">${ic(a.qty ? 'alarm-clock' : 'check', 'style="width:16px;height:16px"')}</i><div class="tx"><b>${esc(cap(a.status))}</b><small>parados há mais de ${a.limit} dias</small></div><span class="v2-chip ${a.qty ? 't-red' : 't-green'}">${a.qty}</span></div>`).join('');
      analise = `<div class="v2-row ${topFr ? 'r3' : 'r2'}">
        <div class="v2-card"><div class="v2-ch"><div><h3>Vendedores no recorte</h3><small>Clique para filtrar o painel</small></div></div>${vendedores}</div>
        ${topFr ? `<div class="v2-card"><div class="v2-ch"><div><h3>Franquias</h3><small>Valor fechado no recorte</small></div></div>${franquias}</div>` : ''}
        <div class="v2-card"><div class="v2-ch"><div><h3>Clientes parados</h3><small>${vendFiltrado ? 'de ' + esc(dashVendedorNome(vendSel)) : 'todo o recorte'}</small></div></div>${parados}</div>
      </div>`;
    }

    const meta = has('renderMetaBlock') ? renderMetaBlock() : '';
    const metasEquipe = has('renderMetasEquipeBlock') ? renderMetasEquipeBlock() : '';

    container.innerHTML = `
      ${filtros}
      ${kpis}
      ${meta ? `<div class="v2-legacy">${meta}</div>` : ''}
      <div class="v2-row">${grafico}${funilCard}</div>
      <div class="v2-row v2-row-hoje">${propostasCard}<div class="v2-col-hoje" style="display:flex;flex-direction:column;gap:16px;min-width:0">${quickCard}${comunicadosCard}</div></div>
      ${analise}
      ${metasEquipe ? `<div class="v2-legacy">${metasEquipe}</div>` : ''}
    `;
    if (has('ensureDashComunicadoModal')) ensureDashComunicadoModal();
    if (window.lucide) window.lucide.createIcons();
    requestAnimationFrame(() => {
      container.querySelectorAll('.v2-bar .b[data-h]').forEach((b) => { b.style.height = b.dataset.h + '%'; });
      container.querySelectorAll('.v2-track div[data-w]').forEach((d) => { d.style.width = d.dataset.w + '%'; });
    });
  }

  // ==================== modo de visualização (kanban / cards / lista) ====================
  // Cada tela lembra o último modo usado neste navegador (localStorage, por tela).
  const VIEW_OPTS = { kanban: ['square-kanban', 'Kanban'], cards: ['layout-grid', 'Cards'], lista: ['list', 'Lista'] };
  function modo(tela, padrao, validos) {
    let v = null;
    try { v = localStorage.getItem('ui_v2_view_' + tela); } catch (_) {}
    return validos.includes(v) ? v : padrao;
  }
  function viewSeg(tela, atual, opcoes) {
    return `<div class="v2-seg v2-viewseg" role="group" aria-label="Visualização">${opcoes.map((o) => `<button class="${o === atual ? 'on' : ''}" onclick="uiV2Screens.setModo('${tela}','${o}')" title="Ver em ${VIEW_OPTS[o][1].toLowerCase()}">${ic(VIEW_OPTS[o][0])}<span>${VIEW_OPTS[o][1]}</span></button>`).join('')}</div>`;
  }

  // ==================== CLIENTES e FUNIL (Comercial) ====================
  const ST_CLI = { NOVO: ['Novo', 't-gray', '#808284'], 'PROPOSTA ENVIADA': ['Enviada', 't-blue', '#008FD4'], 'EM NEGOCIAÇÃO': ['Em negociação', 't-orange', '#FAA519'], FECHADO: ['Fechado', 't-green', '#1FA971'], PERDIDO: ['Perdido', 't-red', '#D14343'] };
  const stCli = (s) => ST_CLI[normalizeClientStatus(s)] || ST_CLI.NOVO;
  const vendNome = (email) => (has('dashVendedorNome') ? dashVendedorNome(email) : String(email || '').split('@')[0]);
  // "Carlos Eduardo da Silva" → "Carlos Silva" (vendedor na linha do cliente, no celular)
  const nomeCurto = (nome) => { const p = String(nome || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1]}` : p[0] || ''; };

  // mesma fonte e mesmos filtros de clientes.js (admin x regular)
  function clientesRows() {
    if (has('buildCrmAggregates')) buildCrmAggregates();
    if (has('clientesMigrarFiltrosAntigos')) clientesMigrarFiltrosAntigos();
    const source =state.isAdmin ? applyAdminGlobalScope(state.clientes || []) : (Array.isArray(state.clientes) ? state.clientes : []);
    const base = state.isAdmin ? applyAdminClientesFilters(source) : applyRegularClientesFilters(source);
    const filtered = has('etqAplicarFiltro') ? etqAplicarFiltro(base) : base;
    state.lastFilteredClientes = filtered;
    return { source, base, filtered, fc: clientesFacetas(source), showSeller: (state.isAdmin && state.adminViewAll) || (state.isGestor && state.gestorViewAll), showFranquia: state.isAdmin && state.adminViewAll };
  }
  // Números ao lado de cada opção dos filtros (etapa, Meta/O&M, origem,
  // vendedor, cidade, franquia, etiqueta). Cada seção conta os clientes com
  // TODOS os outros filtros ligados (busca inclusa), menos o dela mesma: desmarcar
  // Meta muda os números das etapas; marcar "Fechado" não zera "Perdido".
  // Roda a mesma filtragem da lista trocando só aquela parte do filtro.
  function clientesFacetas(source) {
    const rodar = (troca) => {
      const f = state.adminClientesFilters;
      state.adminClientesFilters = { ...f, ...troca };
      try {
        const b = state.isAdmin ? applyAdminClientesFilters(source) : applyRegularClientesFilters(source);
        return { base: b, lista: has('etqAplicarFiltro') ? etqAplicarFiltro(b) : b };
      } finally { state.adminClientesFilters = f; }
    };
    const conta = (lista, chave) => {
      const m = {};
      lista.forEach((c) => { const k = chave(c); if (k) m[k] = (m[k] || 0) + 1; });
      return m;
    };
    const semInclui = rodar({ sem_meta: false, sem_om: false }).lista;
    const semOrigem = rodar({ origem: 'all' }).lista;
    const origem = conta(semOrigem, (c) => clienteOrigemChave(c));
    origem[CLIENTE_FILTRO_VEIO_OM] = semOrigem.filter((c) => c.veio_do_om).length;
    return {
      etapa: conta(rodar({ etapas: [] }).lista, (c) => normalizeClientStatus(c.status)),
      meta: semInclui.filter((c) => c.origem === 'meta').length,
      om: semInclui.filter((c) => c.veio_do_om).length,
      origem,
      vendedor: conta(rodar({ vendedor_email: 'all' }).lista, (c) => String(c.vendedor_email || '').trim().toLowerCase()),
      cidade: conta(rodar({ cidade: 'all' }).lista, (c) => String(c.cidade || '').trim()),
      franquia: conta(rodar({ franquia_id: 'all' }).lista, (c) => String(c.franquia_id || '')),
      // etiqueta: tudo filtrado, menos a própria etiqueta
      etiqueta: rodar({}).base,
    };
  }
  const nOpt = (n) => ` (${Number(n || 0).toLocaleString('pt-BR')})`;
  const searchValue = () => (state.isAdmin ? (state.adminClientesFilters?.search || '') : (state.searchTerm || ''));
  // 10/12: as pílulas Todos/Novo/…/Leads Meta/Vindos do O&M viraram uma lista
  // só, com várias escolhas (clientes.js: etapas, sem_meta, sem_om).
  // Nenhuma etapa marcada = todas; Meta e O&M entram marcados (desmarcar esconde).
  function etapasSelect(source, fc) {
    const f = state.adminClientesFilters;
    const sel = clientesEtapasSel();
    const counts = fc.etapa;
    // a opção aparece se existe na carteira; o número segue os outros filtros
    const temMeta = source.some((c) => c.origem === 'meta');
    const temOm = source.some((c) => c.veio_do_om);
    const nMeta = fc.meta;
    const nOm = fc.om;
    let label = 'Todas as etapas';
    if (sel.length === 1) label = ST_CLI[sel[0]][0];
    else if (sel.length === 2) label = `${ST_CLI[sel[0]][0]} + ${ST_CLI[sel[1]][0]}`;
    else if (sel.length > 2) label = `${sel.length} etapas`;
    if (f.sem_meta && f.sem_om) label += ' · sem Meta e O&M';
    else if (f.sem_meta) label += ' · sem Meta';
    else if (f.sem_om) label += ' · sem O&M';
    const ativo = sel.length || f.sem_meta || f.sem_om;
    const aberto = window.uiV2Screens.etapasAberto;
    const opt = (on, js, lead, txt, n) => `<button type="button" class="o ${on ? 'on' : ''}" role="menuitemcheckbox" aria-checked="${on ? 'true' : 'false'}" onclick="${js}"><i class="bx">${ic('check')}</i>${lead}<span>${txt}</span><em>${n}</em></button>`;
    const extras = [
      (temMeta || f.sem_meta) ? opt(!f.sem_meta, "toggleClientesIncluir('meta')", `<i class="lic meta">${ic('megaphone')}</i>`, 'Leads Meta', nMeta) : '',
      (temOm || f.sem_om) ? opt(!f.sem_om, "toggleClientesIncluir('om')", `<i class="lic om">${ic('wrench')}</i>`, 'Vindos do O&amp;M', nOm) : '',
    ].join('');
    return `<div class="v2-msel v2-fx ${aberto ? 'open' : ''}" data-titulo="Etapa" ${ativo ? `data-chip="${esc(label)}"` : ''}>
      <button type="button" class="v2-dd ${ativo ? 'on' : ''} ${aberto ? 'open' : ''}" aria-haspopup="true" aria-expanded="${aberto ? 'true' : 'false'}" onclick="uiV2Screens.toggleEtapas()"><span>${esc(label)}</span>${ic('chevron-down')}</button>
      <div class="pop" role="menu" aria-label="Etapas">
        <div class="g">Etapa · marque uma ou mais</div>
        ${CLIENT_STATUS_ALL.map((s) => opt(sel.includes(s), `toggleClientesEtapa('${s}')`, `<i class="dot" style="background:${ST_CLI[s][2]}"></i>`, ST_CLI[s][0], counts[s] || 0)).join('')}
        ${extras ? `<div class="sep"></div><div class="g">Incluir na lista · desmarque pra esconder</div>${extras}` : ''}
        <div class="ft"><button type="button" data-tirar onclick="limparClientesEtapas()">Limpar</button><button type="button" class="ok" onclick="uiV2Screens.toggleEtapas(false)">Pronto</button></div>
      </div>
    </div>`;
  }
  // Só o Personalizado (De/Até), como no O&M. O mesmo campo serve Clientes
  // (data de cadastro) e Propostas (data em que foi criada).
  // o = { titulo, on, de, ate, faixa, dica, fnLiga, fnData }
  function periodoCampo(o) {
    const { titulo, on, faixa } = o;
    const dm = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '…');
    const chip = faixa ? `${titulo}: ${dm(faixa.de)} a ${dm(faixa.ate)}` : '';
    return `<div class="v2-cliper v2-fx" data-titulo="${titulo}" ${chip ? `data-chip="${esc(chip)}"` : ''}>
      <div class="v2-seg"><button type="button" class="${on ? 'on' : ''}" onclick="${o.fnLiga}(${on ? 'false' : 'true'})" title="${on ? 'Tirar o filtro de datas' : o.dica}">${ic('calendar-range')}Personalizado</button></div>
      ${on ? `<div class="v2-clidatas"><input type="date" value="${esc(o.de || '')}" onchange="${o.fnData}('de', this.value)" aria-label="${titulo} de"><span>até</span><input type="date" value="${esc(o.ate || '')}" onchange="${o.fnData}('ate', this.value)" aria-label="${titulo} até"><button type="button" class="x" data-tirar onclick="${o.fnLiga}(false)" title="Tirar o filtro de datas" aria-label="Tirar o filtro de datas">${ic('x')}</button></div>` : ''}
    </div>`;
  }
  function periodoClientes() {
    const f = state.adminClientesFilters;
    return periodoCampo({ titulo: 'Cadastro', on: !!f.per_on, de: f.per_de, ate: f.per_ate, faixa: clientesPeriodoFaixa(), dica: 'Filtrar pela data de cadastro', fnLiga: 'setClientesPeriodo', fnData: 'setClientesPeriodoData' });
  }
  function periodoPropostas() {
    const f = state.propostasPeriodo || {};
    return periodoCampo({ titulo: 'Criada', on: !!f.on, de: f.de, ate: f.ate, faixa: propostasPeriodoFaixa(), dica: 'Filtrar pela data em que a proposta foi criada', fnLiga: 'setPropostasPeriodo', fnData: 'setPropostasPeriodoData' });
  }
  function searchBox(placeholder) {
    return `<label class="v2-sbox">${ic('search')}<input id="v2-cli-search" type="text" value="${esc(searchValue())}" oninput="handleFunilSearchInput(this.value)" placeholder="${placeholder}" autocomplete="off"></label>`;
  }
  // "TRÁFEGO PAGO" → "Tráfego pago" (o rótulo do cadastro vem em caixa alta)
  const ORIGEM_NOME = { whatsapp: 'WhatsApp', om: 'O&M', meta: 'Meta Ads', veio_om: 'Veio do O&M' };
  const origemNome = (v, l) => ORIGEM_NOME[v] || cap(String(l || '').toLowerCase());
  // Linha de filtros da aba Clientes. Todo perfil tem mês, cidade, origem e
  // cadastro; vendedor só para quem enxerga a unidade (admin, gestor/franqueado
  // em "Minha unidade"); franquia só para o admin na visão geral.
  function adminFiltersRow(source, fc) {
    ensureAdminClientesFiltersState();
    const f = state.adminClientesFilters;
    const o = getAdminClienteFilterOptions(source);
    o.origens.forEach((x) => { x.n = fc.origem[x.v] || 0; });
    const podeVend = state.isAdmin || canUseDashVendedorFilter();
    if (podeVend && f.vendedor_email && f.vendedor_email !== 'all' && !o.vendedores.some((v) => v.email === f.vendedor_email)) o.vendedores.unshift({ email: f.vendedor_email, nome: vendNome(f.vendedor_email) });
    if (f.origem && f.origem !== 'all' && !o.origens.some((x) => x.v === f.origem)) o.origens.unshift({ v: f.origem, l: clientOrigemLabel(f.origem), n: 0 });
    const sel = (key, allLabel, opts, cur) => `<select class="v2-select ${cur && cur !== 'all' ? 'on' : ''}" onchange="setAdminClientesFilter('${key}', this.value)"><option value="all">${allLabel}</option>${opts}</select>`;
    const ativos = [podeVend ? f.vendedor_email : 'all', state.isAdmin && state.adminViewAll ? f.franquia_id : 'all', f.cidade, f.origem].filter((v) => v && v !== 'all').length + funilFiltrosNovosCount(f);
    return `<button class="v2-pill v2-filtbtn ${ativos ? 'on' : ''}" onclick="uiV2Screens.toggleFiltros()">${ic('sliders-horizontal')}Filtros${ativos ? ' · ' + ativos : ''}</button>
    <div class="v2-filters v2-admfilters ${uiV2Screens.filtrosAbertos ? 'open' : ''}">
      ${etapasSelect(source, fc)}
      ${podeVend ? sel('vendedor_email', 'Todos os vendedores', o.vendedores.map((v) => `<option value="${esc(v.email)}" ${f.vendedor_email === v.email ? 'selected' : ''}>${esc(v.nome)}${nOpt(fc.vendedor[String(v.email).toLowerCase()])}</option>`).join(''), f.vendedor_email) : ''}
      ${sel('origem', 'Todas as origens', o.origens.map((x) => `<option value="${esc(x.v)}" ${f.origem === x.v ? 'selected' : ''}>${esc(origemNome(x.v, x.l))}${nOpt(x.n)}</option>`).join(''), f.origem)}
      ${state.isAdmin && state.adminViewAll ? sel('franquia_id', 'Todas as franquias', o.franquias.map((x) => `<option value="${esc(x.id)}" ${String(f.franquia_id) === String(x.id) ? 'selected' : ''}>${esc(x.nome)}${nOpt(fc.franquia[String(x.id)])}</option>`).join(''), f.franquia_id) : ''}
      ${sel('cidade', 'Todas as cidades', o.cidades.map((c) => `<option value="${esc(c)}" ${f.cidade === c ? 'selected' : ''}>${esc(c)}${nOpt(fc.cidade[c])}</option>`).join(''), f.cidade)}
      ${periodoClientes()}
      <button class="v2-pill v2-fclear" onclick="resetAdminClientesFilters()">${ic('filter-x')}Limpar</button>
    </div>`;
  }
  function scopeLabel(source) {
    if (!state.isAdmin) return state.franquiaNome || 'Minha carteira';
    if (!state.adminViewAll) return state.franquiaNome || 'Minha unidade';
    return String(state.adminScopeFranquiaId || 'all') === 'all' ? 'Todas as franquias' : getFranquiaNameById(state.adminScopeFranquiaId);
  }
  const waLink = (c) => (has('buildClientWhatsappLink') ? buildClientWhatsappLink(c) : '');
  const etqLinha = (id, max) => (has('etqLinhaHTML') ? etqLinhaHTML(id, max) : '');
  const etqFiltro = (source, fc) => (has('etqFiltroSelectHTML') ? etqFiltroSelectHTML(source, fc && fc.etiqueta) : '');
  const followLate = (c) => c && c.proxima_acao_em && new Date(c.proxima_acao_em) < new Date();
  // selo "Nº contato" (crm-contatos.js): só nas etapas em aberto
  const contatoSelo = (c) => (window.crmContatos ? window.crmContatos.seloHTML(c) : '');

  function renderClientesListV2(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'clientes';
    const rows = clientesRows();
    const { source, showSeller, fc } = rows;
    const filtered = rows.filtered;
    const etapas = clientesEtapasSel();
    // no celular é sempre lista (o quadro fica no Funil)
    const vista = celular() ? 'lista' : modo('clientes', 'lista', ['lista', 'kanban']);
    // Kanban: perdidos saem do quadro; só aparecem com "Perdido" marcado na lista de etapas
    const kanbanSemPerdidos = vista === 'kanban' && !etapas.includes('PERDIDO');
    // colunas do Kanban: as etapas marcadas; nenhuma marcada = as 4 em aberto/fechado
    const colunasKanban = etapas.length ? etapas : CLIENT_STATUS_ALL.filter((s) => s !== 'PERDIDO');
    const ehPerdido = (c) => normalizeClientStatus(c.status) === 'PERDIDO';
    const naTela = kanbanSemPerdidos ? filtered.filter((c) => !ehPerdido(c)) : filtered;
    const totalBase = kanbanSemPerdidos ? source.filter((c) => !ehPerdido(c)).length : source.length;
    setPageMeta('comercial:clientes', 'Clientes', `${naTela.length} de ${totalBase} · ${scopeLabel(source)}`);

    const adminBtns = state.isAdmin ? `
      <button class="v2-btn2 hide-m" onclick="openCrmDuplicatas()" title="Revisar cadastros com o mesmo telefone">${ic('merge')}Duplicatas</button>
      <button class="v2-btn2 hide-m" onclick="adminEnriquecerCidades()" title="Preenche coordenadas e HSP dos clientes antigos">${ic('sun')}HSP</button>` : '';
    const sortSeg = !state.isAdmin ? `<div class="v2-seg flat v2-fx" data-titulo="Ordenar por">${CLIENT_SORT_OPTIONS.map((o) => `<button class="${state.clienteSort === o.v ? 'on' : ''}" onclick="setClienteSort('${o.v}')">${o.v === 'alpha' ? 'A–Z' : 'Mais recentes'}</button>`).join('')}</div>` : '';

    const vazio = `<div class="v2-card v2-empty">${source.length ? 'Nenhum cliente com esses filtros.' : 'Nenhum cliente na carteira ainda.'}<div style="margin-top:12px"><button class="v2-btnp" onclick="openClientModal()">${ic('user-plus')}Cadastrar cliente</button></div></div>`;
    // buscou alguém e o resultado tem perdido escondido: avisa com atalho pro filtro
    const perdidosOcultos = kanbanSemPerdidos && String(searchValue()).trim() ? filtered.filter(ehPerdido).length : 0;
    const avisoPerdidos = perdidosOcultos ? `<div class="v2-pills"><button class="warn" onclick="soEtapaClientes('PERDIDO')">${ic('eye')}${perdidosOcultos} perdido${perdidosOcultos > 1 ? 's' : ''} nessa busca · ver</button></div>` : '';

    container.dataset.v2total = String(naTela.length); container.dataset.v2nome = 'cliente|clientes';
    container.innerHTML = `
      <div class="v2-toolbar">
        ${searchBox(state.isAdmin ? 'Nome, telefone, cidade ou vendedor' : 'Buscar por nome, telefone ou cidade')}
        ${sortSeg}
        ${etqFiltro(source, fc)}
        <div class="v2-grow"></div>
        ${viewSeg('clientes', vista, ['lista', 'kanban'])}
        ${adminBtns}
        <button class="v2-btn2 hide-m" data-fsheet="Baixar Excel" onclick="exportClientesXLSX()">${ic('download')}XLSX</button>
        <button class="v2-btnp v2-novocli" onclick="openClientModal()" title="Novo cliente">${ic('user-plus')}<span>Novo cliente</span></button>
      </div>
      ${adminFiltersRow(source, fc)}
      ${avisoPerdidos}
      ${!naTela.length ? vazio : vista === 'kanban' ? clientesKanbanHTML(naTela, showSeller, false, { colunas: colunasKanban }) : clientesTabelaHTML(filtered, showSeller)}`;
    if (window.lucide) window.lucide.createIcons();
  }

  // Lista de clientes (aba Clientes, e Funil no modo lista)
  function clientesTabelaHTML(filtered, showSeller) {
    const visiveis = filtered.slice(0, _clientesRenderLimit);
    const rows = visiveis.map((c) => {
      const st = stCli(c.status);
      const nProp = (_crmAgg.propostasByCliente || {})[c.id] || 0;
      const nVend = (_crmAgg.vendasByCliente || {})[c.id] || 0;
      const valor = has('getClienteValorEstimado') ? getClienteValorEstimado(c.id) : 0;
      const wa = waLink(c);
      const meta = leadMetaChip(c, true) || veioOmChip(c, 'data');
      return `<tr onclick="openCrm360('${esc(c.id)}')">
        <td><div class="v2-who">${avCliente(c)}<div><span class="v2-nm">${esc(c.nome || 'Cliente')} ${followLate(c) ? `<span class="v2-alarm" title="Follow-up atrasado: ${esc(c.proxima_acao_nota || 'agendado')}">${ic('alarm-clock')}</span>` : ''}</span><small>${esc(c.telefone || '—')}${showSeller ? `<span class="v2-mvend"> · ${ic('user-round')}${esc(nomeCurto(vendNome(c.vendedor_email)))}</span>` : ''}</small>${vistoriaChip(c) || engChip(c) ? `<span class="v2-visline">${vistoriaChip(c)}${engChip(c)}</span>` : ''}${etqLinha(c.id, 3)}<span class="show-m v2-mstline"><span class="v2-chip dot ${st[1]}">${st[0]}</span>${contatoSelo(c)}${meta}</span></div></div></td>
        <td class="hide-m">${esc(c.cidade || '—')}${Number(c.hsp) > 0 ? `<small class="muted" style="display:block;font-size:12px">HSP ${esc(String(c.hsp).replace('.', ','))}</small>` : ''}</td>
        <td class="hide-m"><button class="v2-chip dot ${st[1]} v2-stbtn" onclick="openClientStatusMenu(event, '${esc(c.id)}')" title="Alterar status">${st[0]}</button>${contatoSelo(c) ? `<div class="v2-kcont-l">${contatoSelo(c)}</div>` : ''}</td>
        <td class="hide-m">${nProp ? `${nProp} proposta${nProp > 1 ? 's' : ''}` : '<span class="muted">—</span>'}${nVend ? `<small style="display:block;font-size:12px;color:#1FA971;font-weight:700">${nVend} venda${nVend > 1 ? 's' : ''}</small>` : ''}</td>
        <td class="hide-m" style="font-weight:800">${valor ? moneyC(valor) : '<span class="muted" style="font-weight:500">—</span>'}</td>
        ${showSeller ? `<td class="hide-m"><span class="v2-who" style="font-weight:600;font-size:13px">${avPessoa('round o sm')}${esc(vendNome(c.vendedor_email))}</span></td>` : ''}
        <td class="hide-m muted">${meta || esc(formatDate(c.created_at))}</td>
        <td><div class="v2-acts">
          ${wa ? `<a class="v2-sq wa" href="${esc(wa)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" title="WhatsApp">${ic('message-circle')}</a>` : ''}
          <button class="v2-sq hide-m" onclick="event.stopPropagation(); openProposalBuilder('${esc(c.id)}')" title="Nova proposta">${ic('file-plus-2')}</button>
          <button class="v2-sq hide-m" onclick="event.stopPropagation(); openCrm360('${esc(c.id)}')" title="Abrir ficha">${ic('chevron-right')}</button>
        </div></td></tr>`;
    }).join('');
    return `<div class="v2-card v2-lista" style="padding:14px 16px"><div class="v2-tscroll"><table class="v2-table">
        <thead><tr><th>Cliente</th><th class="hide-m">Cidade</th><th class="hide-m">Status</th><th class="hide-m">Propostas</th><th class="hide-m">Em aberto</th>${showSeller ? '<th class="hide-m">Vendedor</th>' : ''}<th class="hide-m">Cadastro</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div></div>
      ${rodapeLista(visiveis.length, filtered.length, 'clientesMostrarMais()', 'cliente|clientes')}`;
  }

  // Kanban por etapa. editavel=true no Funil (arrasta e muda etapa);
  // na aba Clientes é só visualização.
  // opts.colunas: quais etapas desenhar (padrão: todas). Na aba Clientes o
  // Perdido só entra quando o filtro "Perdido" está ligado.
  function clientesKanbanHTML(filtered, showSeller, editavel, opts = {}) {
    const vendaPorCliente = has('vendasMaisRecentesPorCliente') ? vendasMaisRecentesPorCliente() : {};
    // Cliente com venda: kit vendido em destaque no card (o mais recente).
    const kitVendido = (c) => {
      const v = vendaPorCliente[c.id];
      if (!v || !has('vendaKitResumo')) return '';
      const k = vendaKitResumo(v);
      const sub = [k.kwpTexto, k.marca].filter(Boolean).join(' · ');
      const eq = (k.equipamentos || []).map((e) => `<li title="${esc(e.titulo)}"><em>${e.qtd}×</em>${e.tipo === 'modulo' ? 'Módulo' : 'Inversor'} ${esc(e.label)}</li>`).join('');
      return `<div class="v2-kkit" title="Kit vendido: ${esc(k.nome)}">${ic('solar-panel')}<div><b>${esc(k.nome)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}${eq ? `<ul>${eq}</ul>` : ''}</div></div>`;
    };
    const card = (c) => {
      const nProp = (_crmAgg.propostasByCliente || {})[c.id] || 0;
      const nVend = (_crmAgg.vendasByCliente || {})[c.id] || 0;
      const valor = has('getClienteValorEstimado') ? getClienteValorEstimado(c.id) : 0;
      const st = stCli(c.status);
      const wa = waLink(c);
      const meta = [];
      meta.push(`<span>${ic('file-text')}${nProp} proposta${nProp === 1 ? '' : 's'}</span>`);
      if (nVend) meta.push(`<span style="color:#1FA971">${ic('trophy')}${nVend}</span>`);
      if (showSeller && c.vendedor_email) meta.push(`<span>${ic('user')}${esc(vendNome(c.vendedor_email).split(' ')[0])}</span>`);
      const selo = contatoSelo(c);
      if (selo) meta.push(selo);
      const leadMeta = leadMetaChip(c, false) || veioOmChip(c, 'longo');
      return `<article class="v2-kcard ${editavel ? '' : 'ro'}" ${editavel ? `draggable="true" ondragstart="crmDragStart(event, '${esc(c.id)}')"` : ''} onclick="openCrm360('${esc(c.id)}')">
        ${leadMeta ? `<div class="v2-kmeta">${leadMeta}</div>` : ''}
        <div class="t"><div><b>${esc(c.nome || 'Cliente')}${followLate(c) ? `<span class="v2-alarm" title="Follow-up atrasado">${ic('alarm-clock')}</span>` : ''}</b><small>${esc([c.cidade, c.telefone].filter(Boolean).join(' · ') || '—')}</small></div>
          ${wa ? `<a class="v2-sq wa" href="${esc(wa)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" title="WhatsApp">${ic('message-circle')}</a>` : ''}</div>
        <div class="meta">${meta.join('')}</div>
        ${nVend ? kitVendido(c) : ''}
        ${vistoriaChip(c) || engChip(c) ? `<div class="v2-visline">${vistoriaChip(c)}${engChip(c)}</div>` : ''}
        ${etqLinha(c.id, 3)}
        <div class="f">${valor ? `<b title="${money(valor)}">${moneyC(valor)}</b>` : '<span class="none">Sem proposta</span>'}
          ${editavel ? `<button class="v2-chip dot ${st[1]} v2-stbtn" onclick="openClientStatusMenu(event, '${esc(c.id)}')" title="Mudar etapa">${st[0]}</button>` : `<span class="v2-chip dot ${st[1]}">${st[0]}</span>`}</div>
      </article>`;
    };
    const etapas = Array.isArray(opts.colunas) && opts.colunas.length ? opts.colunas : CLIENT_STATUS_ALL;
    const cols = etapas.map((s) => {
      const items = filtered.filter((c) => normalizeClientStatus(c.status) === s);
      const limite = _funilColLimit[s] || CLIENTES_RENDER_LOTE;
      const vis = items.slice(0, limite);
      const soma = items.reduce((acc, c) => acc + (has('getClienteValorEstimado') ? getClienteValorEstimado(c.id) : 0), 0);
      const drop = editavel ? `ondragover="crmDragOver(event)" ondragleave="crmDragLeave(event)" ondrop="crmDropStatus(event, '${s}')"` : '';
      return `<div class="v2-col" ${drop}>
        <div class="v2-colh"><i class="dot" style="background:${ST_CLI[s][2]}"></i><b>${ST_CLI[s][0]}</b><em>${items.length}</em><small title="${soma ? money(soma) : ''}">${soma ? moneyC(soma) : ''}</small></div>
        ${vis.length ? vis.map(card).join('') : `<div class="v2-drop">${editavel ? 'Arraste um cliente para cá' : 'Nenhum cliente'}</div>`}
        ${items.length > vis.length ? `<button class="v2-colmore" onclick="funilMostrarMaisColuna('${s}')">${ic('chevrons-down')}Ver mais ${items.length - vis.length}</button>` : ''}
      </div>`;
    }).join('');
    return `<div class="v2-kanban ${etapas.length === 1 ? 'v2-kanban-solo' : ''}">${cols}</div>`;
  }

  function renderFunilV2(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'funil';
    const { source, filtered, showSeller, fc } = clientesRows();
    const vista = modo('funil', 'kanban', ['kanban', 'lista']);
    setPageMeta('comercial:funil', 'Funil', `${filtered.length} clientes · ${vista === 'kanban' ? 'arraste os cards entre as etapas' : 'toque na etapa para mudar'}`);
    const filtrosAtivos = has('funilActiveFilterCount') ? funilActiveFilterCount() : 0;

    let vendSelect = '';
    if (state.isAdmin || canUseDashVendedorFilter()) {
      const vendSel = String(state.adminClientesFilters?.vendedor_email || 'all');
      const opts = getAdminClienteFilterOptions(source).vendedores;
      if (vendSel !== 'all' && !opts.some((v) => v.email === vendSel)) opts.unshift({ email: vendSel, nome: vendNome(vendSel) });
      vendSelect = `<select class="v2-select ${vendSel !== 'all' ? 'on' : ''}" onchange="setAdminClientesFilter('vendedor_email', this.value)"><option value="all">Todos os vendedores</option>${opts.map((v) => `<option value="${esc(v.email)}" ${vendSel === v.email ? 'selected' : ''}>${esc(v.nome)}${nOpt(fc.vendedor[String(v.email).toLowerCase()])}</option>`).join('')}</select>`;
    }

    const higiene = has('renderHigieneBanner') ? renderHigieneBanner() : '';
    const corpo = vista === 'kanban'
      ? clientesKanbanHTML(filtered, showSeller, true)
      : (filtered.length ? clientesTabelaHTML(filtered, showSeller) : `<div class="v2-card v2-empty">${source.length ? 'Nenhum cliente com esses filtros.' : 'Nenhum lead no funil ainda.'}</div>`);
    container.dataset.v2total = String(filtered.length); container.dataset.v2nome = 'cliente|clientes';
    container.innerHTML = `
      <div class="v2-toolbar">
        ${searchBox('Buscar no funil por nome, telefone ou cidade')}
        ${vendSelect}
        ${etqFiltro(source, fc)}
        ${filtrosAtivos ? `<div class="v2-pills"><button class="warn" onclick="funilLimparFiltros()">${ic('filter-x')}${filtrosAtivos} filtro${filtrosAtivos > 1 ? 's' : ''} da aba Clientes · limpar</button></div>` : ''}
        <div class="v2-grow"></div>
        ${viewSeg('funil', vista, ['kanban', 'lista'])}
        <button class="v2-btn2 hide-m" data-fsheet="Baixar Excel" onclick="exportClientesXLSX()">${ic('download')}XLSX</button>
        <button class="v2-btnp" onclick="openClientModal()">${ic('user-plus')}Novo lead</button>
      </div>
      ${higiene ? `<div class="v2-legacy">${higiene}</div>` : ''}
      ${corpo}`;
    if (window.lucide) window.lucide.createIcons();
  }

  // ==================== PROPOSTAS (Comercial) ====================
  const PROP_INFO = {
    GERADA: ['file-clock', 'Gerada, ainda não enviada ao cliente', 'g'],
    ENVIADA: ['send', 'Enviada, aguardando o cliente abrir', 'b'],
    VISTA: ['eye', '', 'o'],
    ACEITA: ['badge-check', 'Aceita, venda vinculada', 'gr'],
  };
  const timeAgo = (d) => (has('crmTimeAgo') ? crmTimeAgo(d) : formatDate(d));
  const PROP_COR = { GERADA: '#808284', ENVIADA: '#008FD4', VISTA: '#FAA519', ACEITA: '#1FA971' };

  function renderPropostasListV2(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'propostas';
    if (typeof _propostasObserver !== 'undefined' && _propostasObserver) { _propostasObserver.disconnect(); _propostasObserver = null; }
    propostasMigrarMesAntigo();
    const { escopo, rows, filtered, term, vendedor, status, periodo } = getPropostasFiltradas();

    // mesmos números do topo de app.js (escopo + vendedor + período)
    const now = new Date();
    const soma = rows.reduce((a, p) => a + propostaPreco(p), 0);
    const ticket = rows.length ? soma / rows.length : 0;
    const fechadoIds = new Set(getDashboardScopedRows(state.clientes || []).filter((c) => String(c.status || '').toUpperCase() === 'FECHADO').map((c) => c.id));
    const maior = new Map();
    rows.forEach((p) => { if (!fechadoIds.has(p.cliente_id)) return; const v = propostaPreco(p); if (v > (maior.get(p.cliente_id) || 0)) maior.set(p.cliente_id, v); });
    const valorFechado = [...maior.values()].reduce((a, b) => a + b, 0);
    const noMes = rows.filter((p) => { const d = new Date(p.created_at); return !Number.isNaN(d.getTime()) && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth(); }).length;
    const count = { ALL: rows.length };
    rows.forEach((p) => { const s = propostaStatus(p); count[s] = (count[s] || 0) + 1; });

    setPageMeta('comercial:propostas', 'Propostas', `${rows.length} proposta${rows.length === 1 ? '' : 's'} · ${noMes} no mês`);

    const vendOpts = canUseDashVendedorFilter()
      ? getDashboardVendedorOptions([escopo]).map((e) => ({ v: e, l: dashVendedorNome(e) })).sort((a, b) => a.l.localeCompare(b.l, 'pt-BR'))
      : [];
    if (vendedor !== 'all' && !vendOpts.some((o) => o.v === vendedor)) vendOpts.unshift({ v: vendedor, l: dashVendedorNome(vendedor) });
    const filtrosAtivos = [vendedor !== 'all', Boolean(periodo), status !== 'ALL', Boolean(term)].filter(Boolean).length;
    const showSeller = canUseDashVendedorFilter();

    const kpi = (label, value, icon, color, sub, hero) => `<div class="v2-card v2-kpi ${hero ? 'hero' : ''}" style="cursor:default"><div class="h"><span>${label}</span><div class="ic" style="background:${color}1F;color:${color}">${ic(icon)}</div></div><div class="v">${value}</div><div class="foot"><span>${sub}</span></div></div>`;
    // No celular o modo é guardado à parte (padrão: lista). Lá o kanban não tem
    // colunas: um cartão por proposta com a etapa dentro, e a fileira de etapas
    // de cima faz o papel das colunas.
    const cel = celular();
    const telaModo = cel ? 'propostas_m' : 'propostas';
    const vista = cel ? modo(telaModo, 'lista', ['lista', 'kanban']) : modo(telaModo, 'kanban', ['kanban', 'lista']);
    const kanbanCol = vista === 'kanban' && !cel;
    // Lista: lote único sobre o filtro. Kanban: o lote vale POR COLUNA — antes era um
    // lote só (as mais recentes de todas as etapas) repartido nas colunas, e as etapas
    // pequenas (Enviadas, Vistas, Aceitas) perdiam as propostas mais antigas e a soma.
    const porEtapa = {};
    filtered.forEach((p) => { const st = propostaStatus(p); (porEtapa[st] = porEtapa[st] || []).push(p); });
    const limiteCol = _propostasRenderLimit; // 10 por coluna; "Carregar mais" soma 10 em cada
    const visible = kanbanCol
      ? Object.keys(PROP_ST).flatMap((st) => (porEtapa[st] || []).slice(0, limiteCol))
      : filtered.slice(0, _propostasRenderLimit);
    const pill = (v, label) => `<button class="${status === v ? 'on' : ''}" onclick="setPropostasFiltro('status','${v}')">${PROP_COR[v] ? `<i class="v2-pdot" style="background:${PROP_COR[v]}"></i>` : ''}${label}<em>${count[v] || 0}</em></button>`;
    const acoes = (p) => `<div class="v2-acts">
            <button class="v2-sq" title="Copiar link da proposta" onclick="event.stopPropagation(); uiV2Screens.copiarLink('${esc(p.id)}')">${ic('link')}</button>
            <a class="v2-sq" title="Baixar PDF" href="proposta-pdf.html?id=${encodeURIComponent(p.id)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${ic('file-down')}</a>
            <a class="v2-sq hide-m" title="Abrir a proposta como o cliente vê" href="proposta.html?id=${encodeURIComponent(p.id)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${ic('external-link')}</a>
          </div>`;
    const abrir = (p) => (p.cliente_id ? `onclick="openCrm360('${esc(p.cliente_id)}','propostas')"` : '');
    const kwpTx = (p) => { const k = propostaPotencia(p); return k ? esc(String(k).replace('.', ',')) + ' kWp' : '—'; };
    const infoTx = (p) => { const st = propostaStatus(p); const v = Number(p.vista_count) || 0; return st === 'VISTA' ? `Aberta ${v > 1 ? v + '× · última ' : ''}${esc(timeAgo(p.vista_em || p.created_at))}` : (PROP_INFO[st] || PROP_INFO.GERADA)[1]; };
    const kcard = (p) => `<article class="v2-kcard" ${abrir(p)}>
        <div class="t"><div><b>${esc(p.cliente_nome || 'Sem cliente')}</b><small>${p.numero ? '#' + esc(p.numero) + ' · ' : ''}${esc(p.kit_nome || 'Proposta personalizada')}</small></div></div>
        <div class="meta"><span>${ic('zap')}${kwpTx(p)}</span><span>${ic('clock')}${esc(timeAgo(p.created_at))}</span>${showSeller ? `<span>${ic('user')}${esc(vendNome(p.vendedor_email).split(' ')[0] || '—')}</span>` : ''}</div>
        ${propostaStatus(p) === 'VISTA' ? `<div class="v2-kinfo">${ic('eye')}${infoTx(p)}</div>` : ''}
        <div class="f"><b title="${money(propostaPreco(p))}">${moneyC(propostaPreco(p))}</b>${acoes(p)}</div>
      </article>`;
    const kanban = () => `<div class="v2-kanban v2-kanban4">${Object.keys(PROP_ST).map((s) => {
      const todos = porEtapa[s] || [];
      const items = todos.slice(0, limiteCol);
      const soma = todos.reduce((a, p) => a + propostaPreco(p), 0);
      return `<div class="v2-col"><div class="v2-colh"><i class="dot" style="background:${PROP_COR[s]}"></i><b>${PROP_ST[s][0]}s</b><em>${count[s] || 0}</em><small title="${soma ? money(soma) : ''}">${soma ? moneyC(soma) : ''}</small></div>
        ${items.length ? items.map(kcard).join('') : '<div class="v2-drop">Nenhuma proposta</div>'}</div>`;
    }).join('')}</div>`;
    // kanban do celular: mesmo cartão de Vendas (.v2-vm), barra de 4 passos e a
    // faixa da etapa embaixo, com copiar link e PDF
    const pmInfo = (p, st) => {
      if (st === 'VISTA') { const v = Number(p.vista_count) || 0; const q = timeAgo(p.vista_em || p.created_at); return v > 1 ? `abriu ${v}× · 1ª vez ${q}` : `abriu ${q}`; }
      if (st === 'ENVIADA') return p.enviada_em ? `ainda não abriu · ${timeAgo(p.enviada_em)}` : 'aguardando o cliente abrir';
      if (st === 'ACEITA') return 'venda vinculada';
      return 'ainda não enviada';
    };
    const pmcard = (p) => {
      const st = PROP_ST[propostaStatus(p)] ? propostaStatus(p) : 'GERADA';
      const passo = Object.keys(PROP_ST).indexOf(st) + 1;
      const info = PROP_INFO[st];
      return `<article class="v2-vm v2-pm" style="--pc:${PROP_COR[st]}" ${abrir(p)}>
        <div class="v2-vm-in">
          <div class="v2-vm-top"><b class="v2-vm-nm">${esc(p.cliente_nome || 'Sem cliente')}</b><div class="v2-vm-val"><b title="${money(propostaPreco(p))}">${moneyC(propostaPreco(p))}</b><small>${esc(timeAgo(p.created_at))}</small></div></div>
          ${showSeller ? `<div class="v2-vm-vend">${ic('user')}${esc(vendNome(p.vendedor_email) || '—')}</div>` : ''}
          <div class="v2-vm-kit"><span class="v2-vm-kwp">${ic('zap')}${kwpTx(p)}</span><span class="tx">${p.numero ? '#' + esc(p.numero) + ' · ' : ''}${esc(p.kit_nome ? (has('crmPropostaTitulo') ? crmPropostaTitulo(p.kit_nome) : p.kit_nome) : 'Proposta personalizada')}</span></div>
          <div class="v2-vm-bar">${[1, 2, 3, 4].map((i) => `<i class="${i < passo ? 'ok' : i === passo ? 'cur' : ''}"></i>`).join('')}<em>${passo} de 4</em></div>
        </div>
        <div class="v2-vm-ft v2-pm-ft s-${info[2]}">${ic(info[0])}<b>${PROP_ST[st][0]}</b><span>${esc(pmInfo(p, st))}</span>
          <div class="v2-pm-acts"><button title="Copiar link da proposta" onclick="event.stopPropagation(); uiV2Screens.copiarLink('${esc(p.id)}')">${ic('link')}</button><a title="Baixar PDF" href="proposta-pdf.html?id=${encodeURIComponent(p.id)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${ic('file-down')}</a></div></div>
      </article>`;
    };
    const kanbanCel = () => {
      const soma = filtered.reduce((a, p) => a + propostaPreco(p), 0);
      const rot = PROP_ST[status] ? `<i style="background:${PROP_COR[status]}"></i><b>${PROP_ST[status][0]}s</b>` : '<b>Todas as etapas</b>';
      return `<div class="v2-vmlista v2-pmlista"><div class="v2-pmres">${rot}<span>· ${filtered.length} proposta${filtered.length === 1 ? '' : 's'}</span><strong title="${money(soma)}">${moneyC(soma)}</strong></div>${visible.map(pmcard).join('')}</div>`;
    };
    const lista = () => `<div class="v2-card v2-lista" style="padding:14px 16px"><div class="v2-tscroll"><table class="v2-table">
        <thead><tr><th>Cliente e kit</th><th class="hide-m">Potência</th><th class="hide-m">Status</th>${showSeller ? '<th class="hide-m">Vendedor</th>' : ''}<th class="hide-m">Criada</th><th class="hide-m">Valor</th><th></th></tr></thead>
        <tbody>${visible.map((p) => { const [stl, stc] = PROP_ST[propostaStatus(p)] || PROP_ST.GERADA; return `<tr ${abrir(p)}>
          <td><div class="v2-who">${avCliente(p.cliente_id, p.cliente_nome)}<div><span class="v2-nmrow"><span class="v2-nm">${esc(p.cliente_nome || 'Sem cliente')}</span><b class="v2-mval">${moneyC(propostaPreco(p))}</b></span><small style="max-width:300px;overflow:hidden;text-overflow:ellipsis">${p.numero ? '#' + esc(p.numero) + ' · ' : ''}${esc(p.kit_nome || 'Proposta personalizada')}</small><span class="show-m v2-mline"><span class="v2-chip dot ${stc}">${stl}</span>${propostaStatus(p) === 'VISTA' ? `<span class="v2-minfo">${ic('flame')}${infoTx(p)}</span>` : ''}</span></div></div></td>
          <td class="hide-m">${kwpTx(p)}</td>
          <td class="hide-m"><span class="v2-chip dot ${stc}" title="${esc(infoTx(p))}">${stl}</span></td>
          ${showSeller ? `<td class="hide-m">${esc(vendNome(p.vendedor_email))}</td>` : ''}
          <td class="hide-m muted">${esc(formatDate(p.created_at))}</td>
          <td class="hide-m" style="font-weight:800">${money(propostaPreco(p))}</td>
          <td>${acoes(p)}</td></tr>`; }).join('')}</tbody></table></div></div>`;

    container.dataset.v2total = String(filtered.length); container.dataset.v2nome = 'proposta|propostas';
    container.innerHTML = `
      <div class="v2-kpis">
        ${kpi('Valor fechado', moneyC(valorFechado), 'badge-dollar-sign', '#008FD4', 'maior proposta de cada cliente fechado', true)}
        ${kpi('Vistas pelo cliente', count.VISTA || 0, 'eye', '#FAA519', 'abriram o link da proposta')}
        ${kpi('Aceitas', count.ACEITA || 0, 'badge-check', '#1FA971', 'com venda vinculada')}
        ${kpi('Ticket médio', moneyC(ticket), 'receipt', '#808284', `sobre ${rows.length} proposta${rows.length === 1 ? '' : 's'}`)}
      </div>
      <div class="v2-toolbar">
        <label class="v2-sbox">${ic('search')}<input id="v2-prop-search" type="text" value="${esc(state.propostasSearch || '')}" oninput="handlePropostasSearchInput(this.value)" placeholder="Buscar por cliente ou kit" autocomplete="off"></label>
        ${vendOpts.length ? `<select class="v2-select ${vendedor !== 'all' ? 'on' : ''}" onchange="setPropostasFiltro('vendedor', this.value)"><option value="all">Todos os vendedores</option>${vendOpts.map((o) => `<option value="${esc(o.v)}" ${o.v === vendedor ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>` : ''}
        ${periodoPropostas()}
        ${filtrosAtivos ? `<button class="v2-pill v2-fclear" onclick="limparPropostasFiltros()">${ic('filter-x')}Limpar · ${filtered.length} de ${escopo.length}</button>` : ''}
        <div class="v2-grow"></div>
        ${viewSeg(telaModo, vista, cel ? ['lista', 'kanban'] : ['kanban', 'lista'])}
        <button class="v2-btno hide-m" style="width:auto;height:44px" onclick="openNovaPropostaPicker()">${ic('plus')}Nova proposta</button>
      </div>
      <div class="v2-pills">${pill('ALL', 'Todas')}${pill('GERADA', 'Geradas')}${pill('ENVIADA', 'Enviadas')}${pill('VISTA', 'Vistas')}${pill('ACEITA', 'Aceitas')}</div>
      ${visible.length ? (kanbanCol ? kanban() : vista === 'kanban' ? kanbanCel() : lista()) : `<div class="v2-card v2-empty">${filtrosAtivos ? 'Nenhuma proposta com esses filtros.' : 'Nenhuma proposta gerada ainda.'}<div style="margin-top:12px"><button class="v2-btnp" onclick="openNovaPropostaPicker()">${ic('plus')}Nova proposta</button></div></div>`}
      ${visible.length ? rodapeLista(visible.length, filtered.length, 'uiV2Screens.maisPropostas()', 'proposta|propostas') : ''}`;
    if (window.lucide) window.lucide.createIcons();
  }

  // ==================== VENDAS (Comercial) ====================
  function podium(list) {
    if (!list.length) return '<div class="v2-empty">Sem vendas no recorte.</div>';
    const ord = [1, 0, 2].filter((i) => list[i]);
    const H = [118, 88, 66], COL = ['#FAA519', '#008FD4', '#9FA2A5'];
    return `<div class="v2-podium">${ord.map((i) => { const s = list[i]; return `<div class="pod">${avPessoa('round ' + (i === 0 ? 'o' : i === 1 ? '' : 'g'))}<b>${esc(String(s.nome).split(' ')[0])}</b><small>${moneyC(s.total)}</small><div class="step" style="height:${H[i]}px;background:${COL[i]}">${i + 1}º</div></div>`; }).join('')}</div>`
      + list.slice(3).map((s, k) => `<div class="v2-lst"><span class="pos">${k + 4}</span>${avPessoa('round g')}<div class="tx"><b>${esc(s.nome)}</b><small>${s.qtd} venda${s.qtd > 1 ? 's' : ''} · ticket ${moneyC(s.ticket)}</small></div><div class="val">${moneyC(s.total)}</div></div>`).join('');
  }

  function renderVendasV2(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'vendas';
    const source = state.isAdmin ? applyAdminGlobalScope(state.vendas || []) : (Array.isArray(state.vendas) ? state.vendas : []);
    const vendas = state.isAdmin ? applyAdminVendasFilters(source) : applyRegularVendasFilters(source);
    state.lastFilteredVendas = vendas;
    const sum = computeSalesSummary(vendas);
    const showSeller = (state.isAdmin && state.adminViewAll) || (state.isGestor && state.gestorViewAll);
    // andamento depois do fechamento (pagamento → monitoramento); a lista
    // pode ser filtrada por etapa, os números de cima continuam do recorte todo
    const VA = window.vendasAndamento || null;
    if (VA) VA.garantir();
    const faseSel = VA ? (window.uiV2Screens.vendasFase || 'todas') : 'todas';
    const lista = VA ? VA.filtrarLista(vendas, faseSel) : vendas;
    const now = new Date();
    const currMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    let periodoLbl = '';
    let filtros = '';
    if (state.isAdmin) {
      ensureAdminVendasFiltersState();
      const f = state.adminVendasFilters;
      const o = getAdminSalesFilterOptions(source);
      periodoLbl = { all: 'Geral', today: 'Hoje', month: 'Mês atual', '30d': 'Últimos 30 dias' }[f.period] || cap(formatMonthLabel(f.period));
      const ativos = [f.vendedor_email, state.adminViewAll ? f.franquia_id : 'all'].filter((v) => v && v !== 'all').length + (f.min_price ? 1 : 0) + (f.max_price ? 1 : 0) + (f.preset && f.preset !== 'all' ? 1 : 0);
      filtros = `
        <div class="v2-toolbar">
          <label class="v2-sbox">${ic('search')}<input id="v2-vend-search" type="text" value="${esc(f.search || '')}" oninput="handleAdminVendasSearchInput(this.value)" placeholder="Cliente, kit ou vendedor" autocomplete="off"></label>
          <select class="v2-select ${f.period !== 'all' ? 'on' : ''}" onchange="setAdminVendasFilter('period', this.value)">
            ${[['all', 'Geral'], ['today', 'Hoje'], ['month', 'Mês atual'], ['30d', 'Últimos 30 dias']].map(([v, l]) => `<option value="${v}" ${f.period === v ? 'selected' : ''}>${l}</option>`).join('')}
            ${o.months.map((m) => `<option value="${m}" ${f.period === m ? 'selected' : ''}>${cap(formatMonthLabel(m))}</option>`).join('')}
          </select>
          <select class="v2-select" onchange="setAdminVendasFilter('sort', this.value)">${SALES_SORT_OPTIONS.map((x) => `<option value="${x.v}" ${f.sort === x.v ? 'selected' : ''}>${x.l}</option>`).join('')}</select>
          <div class="v2-grow"></div>
          <button class="v2-btn2 hide-m" onclick="exportVendasXLSX()">${ic('download')}XLSX</button>
        </div>
        <button class="v2-pill v2-filtbtn ${ativos ? 'on' : ''}" onclick="uiV2Screens.toggleFiltros()">${ic('sliders-horizontal')}Filtros${ativos ? ' · ' + ativos : ''}</button>
        <div class="v2-filters v2-admfilters ${uiV2Screens.filtrosAbertos ? 'open' : ''}">
          <select class="v2-select ${f.vendedor_email !== 'all' ? 'on' : ''}" onchange="setAdminVendasFilter('vendedor_email', this.value)"><option value="all">Todos os vendedores</option>${o.vendedores.map((v) => `<option value="${esc(v.email)}" ${f.vendedor_email === v.email ? 'selected' : ''}>${esc(vendNome(v.email))}</option>`).join('')}</select>
          ${state.adminViewAll ? `<select class="v2-select ${f.franquia_id !== 'all' ? 'on' : ''}" onchange="setAdminVendasFilter('franquia_id', this.value)"><option value="all">Todas as franquias</option>${o.franquias.map((x) => `<option value="${esc(x.id)}" ${String(f.franquia_id) === String(x.id) ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select>` : ''}
          <label class="v2-pill v2-fx" data-titulo="Valor mínimo" style="cursor:text">R$ mín.<input class="v2-money" type="number" min="0" step="100" value="${esc(String(f.min_price || ''))}" onchange="setAdminVendasFilter('min_price', this.value)"></label>
          <label class="v2-pill v2-fx" data-titulo="Valor máximo" style="cursor:text">R$ máx.<input class="v2-money" type="number" min="0" step="100" value="${esc(String(f.max_price || ''))}" onchange="setAdminVendasFilter('max_price', this.value)"></label>
          <div class="v2-seg v2-fx" data-titulo="Período rápido">${ADMIN_SALES_PRESETS.map((p) => `<button class="${String(f.preset || 'all') === p.v ? 'on' : ''}" onclick="setAdminVendasPreset('${p.v}')">${esc(p.l)}</button>`).join('')}</div>
          <button class="v2-pill v2-fclear" onclick="resetAdminVendasFilters()">${ic('filter-x')}Limpar</button>
        </div>`;
    } else {
      const meses = [...new Set(source.map((v) => toMonthKey(v.created_at)).filter(Boolean))].sort().reverse();
      if (!meses.includes(currMonth)) meses.unshift(currMonth);
      periodoLbl = state.vendasPeriod === 'all' ? 'Geral' : cap(formatMonthLabel(state.vendasPeriod));
      // gestor/franqueado vendo a unidade: escolhe o vendedor
      let vendSel = '';
      if (canUseDashVendedorFilter()) {
        ensureAdminVendasFiltersState();
        const cur = String(state.adminVendasFilters.vendedor_email || 'all');
        const emails = getDashboardVendedorOptions([source]);
        if (cur !== 'all' && !emails.includes(cur)) emails.unshift(cur);
        const opts = emails.map((e) => ({ e, n: vendNome(e) })).sort((a, b) => a.n.localeCompare(b.n, 'pt-BR'));
        vendSel = `<select class="v2-select ${cur !== 'all' ? 'on' : ''}" onchange="setAdminVendasFilter('vendedor_email', this.value)"><option value="all">Todos os vendedores</option>${opts.map((o) => `<option value="${esc(o.e)}" ${cur === o.e ? 'selected' : ''}>${esc(o.n)}</option>`).join('')}</select>`;
      }
      filtros = `<div class="v2-toolbar">${vendSel}<div class="v2-pills">
          <button class="${state.vendasPeriod === 'all' ? 'on' : ''}" onclick="setVendasPeriod('all')">Geral</button>
          ${meses.map((m) => `<button class="${state.vendasPeriod === m ? 'on' : ''}" onclick="setVendasPeriod('${m}')">${cap(formatMonthLabel(m))}${m === currMonth ? ' ·' : ''}</button>`).join('')}
        </div><div class="v2-grow"></div><button class="v2-btn2 hide-m" onclick="exportVendasXLSX()">${ic('download')}XLSX</button></div>`;
    }
    setPageMeta('comercial:vendas', state.isAdmin || canUseDashVendedorFilter() ? 'Vendas' : 'Minhas vendas', `${sum.qtd} venda${sum.qtd === 1 ? '' : 's'} · ${periodoLbl}`);

    const kpi = (label, value, icon, color, sub, hero) => `<div class="v2-card v2-kpi ${hero ? 'hero' : ''}" style="cursor:default"><div class="h"><span>${label}</span><div class="ic" style="background:${color}1F;color:${color}">${ic(icon)}</div></div><div class="v">${value}</div><div class="foot"><span>${sub}</span></div></div>`;
    const kwpTotal = vendas.reduce((a, v) => a + (Number(v.kit_power) || 0), 0);
    const kpis = `<div class="v2-kpis">
      ${kpi('Total vendido', moneyC(sum.totalVendido), 'badge-dollar-sign', '#008FD4', periodoLbl, true)}
      ${kpi('Negócios fechados', sum.qtd, 'handshake', '#FAA519', sum.ultima ? 'última em ' + formatDate(sum.ultima.created_at) : 'nenhuma ainda')}
      ${kpi('Ticket médio', moneyC(sum.ticketMedio), 'receipt', '#1FA971', `sobre ${sum.qtd} venda${sum.qtd === 1 ? '' : 's'}`)}
      ${kpi('Potência vendida', kwpTotal ? kwpTotal.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' kWp' : '—', 'sun', '#808284', 'soma dos kits')}
    </div>`;

    let ranking = '';
    if (state.isAdmin || (state.isGestor && state.gestorViewAll)) {
      const sellers = buildSalesRanking(vendas).map((s) => ({ ...s, nome: vendNome(s.email) }));
      const fr = state.isAdmin && state.adminViewAll ? buildFranquiaRanking(vendas) : [];
      ranking = `<div class="v2-row ${fr.length ? 'r2' : ''}" ${fr.length ? '' : 'style="grid-template-columns:1fr"'}>
        <div class="v2-card"><div class="v2-ch"><div><h3>Ranking da equipe</h3><small>Valor fechado no recorte</small></div></div>${podium(sellers)}</div>
        ${fr.length ? `<div class="v2-card"><div class="v2-ch"><div><h3>Franquias</h3><small>Valor fechado no recorte</small></div></div>${fr.map((x, i) => `<div class="v2-lst"><span class="pos">${i + 1}</span>${avFranquia()}<div class="tx"><b>${esc(x.nome)}</b><small>${x.qtd} venda${x.qtd > 1 ? 's' : ''}</small></div><div class="val">${moneyC(x.total)}</div></div>`).join('')}</div>` : ''}
      </div>`;
    }

    const limite = window.uiV2Screens.vendasLimite || 40;
    const vista = modo('vendas', 'lista', ['lista', 'cards']);
    // sem atalho de WhatsApp aqui: o balão confundia com o chat interno da plataforma
    const acoesVenda = (v) => `<div class="v2-acts">
          ${(state.isAdmin || state.isGestor) ? `<button class="v2-sq hide-m" onclick="event.stopPropagation(); enviarVendaGroner('${esc(v.id)}', this)" title="Enviar para a Groner">${ic('send')}</button>` : ''}
          ${(state.isAdmin || state.isGestor) ? `<button class="v2-sq hide-m" onclick="event.stopPropagation(); deleteVenda('${esc(v.id)}')" title="Excluir venda" style="color:#D14343">${ic('trash-2')}</button>` : ''}
          ${VA ? `<button class="v2-sq hide-m" onclick="event.stopPropagation(); openVendaClienteFicha('${esc(v.id)}', 'vendas')" title="Abrir ficha do cliente">${ic('user-round')}</button>` : ''}
        </div>`;
    const kwpVenda = (v) => (v.kit_power ? esc(String(v.kit_power).replace('.', ',')) + ' kWp' : '—');
    const kitVenda = (v) => (has('vendaKitResumo') ? vendaKitResumo(v) : { nome: v.kit_nome || '—', marca: v.kit_brand || '' });
    // com o andamento, clicar na venda abre o panorama dela e clicar de novo abre a ficha; sem ele, a ficha direto
    const clique = (v) => (VA ? `vendasAndamento.abrir('${esc(v.id)}')` : `openVendaClienteFicha('${esc(v.id)}')`);
    const aberta = VA ? VA.aberta : null;
    const nCols = 5 + (showSeller ? 1 : 0) + (VA ? 1 : 0);
    const visiveis = lista.slice(0, limite);
    const rows = visiveis.map((v) => { const k = kitVenda(v); const inf = VA ? VA.info(v) : null; const sel = VA && aberta === v.id; return `<tr class="${sel ? 'pv-sel' : ''}" onclick="${clique(v)}">
        <td><div class="v2-who"><i class="v2-ini" style="background:rgba(31,169,113,.14);color:#1FA971">${ic('trophy', 'style="width:16px;height:16px"')}</i><div>${esc(v.cliente_nome || '—')}<span class="v2-vkit" title="${esc(k.equipTitulo || [k.nome, k.marca].filter(Boolean).join(' · '))}">${ic('solar-panel')}<span>${k.equipTexto ? esc(k.equipTexto) : `${esc(k.nome)}${k.marca ? `<em>${esc(k.marca)}</em>` : ''}`}</span></span><span class="show-m v2-mline">${kwpVenda(v)}</span>${inf ? `<div class="pv-m">${VA.trilho(v, inf)}${VA.agora(v, inf)}</div>` : ''}</div></div></td>
        <td class="hide-m">${kwpVenda(v)}</td>
        <td class="hide-m muted">${esc(formatDate(v.created_at))}</td>
        ${showSeller ? `<td class="hide-m">${esc(vendNome(v.vendedor_email))}${state.isAdmin && state.adminViewAll && v.franquia_id ? `<small class="muted" style="display:block;font-size:12px">${esc(getFranquiaNameById(v.franquia_id))}</small>` : ''}</td>` : ''}
        <td style="font-weight:800">${money(getSaleValue(v))}</td>
        ${inf ? `<td class="pv-col">${VA.trilho(v, inf)}${VA.agora(v, inf)}</td>` : ''}
        <td>${acoesVenda(v)}</td></tr>${sel ? `<tr class="pv-panrow"><td colspan="${nCols}">${VA.painel(v, inf)}</td></tr>` : ''}`; }).join('');
    const cards = visiveis.map((v) => { const k = kitVenda(v); const inf = VA ? VA.info(v) : null; const sel = VA && aberta === v.id; return `<div class="v2-card v2-pcard ${sel ? 'pv-cardon' : ''}" onclick="${clique(v)}">
        <div class="hd"><i class="v2-ini gr">${ic('trophy', 'style="width:16px;height:16px"')}</i><div class="tx"><b>${esc(v.cliente_nome || '—')}</b><small>${esc(formatDate(v.created_at))}</small></div></div>
        <div class="kit kit-vendido" title="Kit vendido">${ic('solar-panel')}<span>${esc(k.nome)}${k.marca ? `<small>${esc(k.marca)}</small>` : ''}${k.equipTexto ? `<small class="eq" title="${esc(k.equipTitulo)}">${esc(k.equipTexto)}</small>` : ''}</span></div>
        <div class="specs"><div><small>Potência</small><b>${kwpVenda(v)}</b></div><div><small>${showSeller ? 'Vendedor' : 'Venda'}</small><b>${showSeller ? esc(vendNome(v.vendedor_email).split(' ')[0] || '—') : esc(timeAgo(v.created_at))}</b></div><div><small>${state.isAdmin && state.adminViewAll ? 'Franquia' : 'Data'}</small><b>${state.isAdmin && state.adminViewAll && v.franquia_id ? esc(getFranquiaNameById(v.franquia_id)) : esc(formatDate(v.created_at))}</b></div></div>
        ${inf ? (sel ? VA.painelCard(v, inf) : `<div class="pv-cardtrk">${VA.trilho(v, inf)}${VA.agora(v, inf)}</div>`) : ''}
        <div class="ft"><div class="price">${money(getSaleValue(v))}<small>valor da venda</small></div>${acoesVenda(v)}</div>
      </div>`; }).join('');
    // Celular: um cartão por venda — nome e valor em cima, kit, barra das 5 etapas
    // e uma faixa colorida embaixo com a etapa atual (vermelha se precisa de atenção).
    // Tocar abre a lista curta das etapas no próprio cartão (painelCard); tocar de novo abre a ficha.
    const valorM = (v) => `<small>R$</small>${esc(money(getSaleValue(v)).replace(/^R\$\s*/, '').replace(/,00$/, ''))}`;
    const faixaM = (inf) => {
      if (inf.fase === 5) return `<div class="v2-vm-ft ok">${ic('circle-check')}<b>Tudo pronto</b><span>monitorando</span>${ic('chevron-down')}</div>`;
      const f = VA.FASES[inf.fase];
      const late = inf.s[inf.fase] === 'late';
      return `<div class="v2-vm-ft ${late ? 'late' : ''}">${ic(late ? 'triangle-alert' : f.i)}<b>${esc(f.n)}</b><span>${esc(inf.t[f.id][0])}</span>${ic('chevron-down')}</div>`;
    };
    const vmCard = (v) => {
      const k = kitVenda(v); const inf = VA ? VA.info(v) : null; const sel = VA && aberta === v.id;
      const kit = [k.nome, k.marca].filter(Boolean).join(' · ');
      return `<article class="v2-vm ${sel ? 'on' : ''} ${inf && inf.atencao ? 'late' : ''}" onclick="${clique(v)}">
        <div class="v2-vm-in">
          <div class="v2-vm-top"><b class="v2-vm-nm">${esc(v.cliente_nome || '—')}</b><div class="v2-vm-val"><b>${valorM(v)}</b><small>${esc(formatDate(v.created_at))}</small></div></div>
          ${showSeller ? `<div class="v2-vm-vend">${ic('user-round')}${esc(vendNome(v.vendedor_email))}${state.isAdmin && state.adminViewAll && v.franquia_id ? ' · ' + esc(getFranquiaNameById(v.franquia_id)) : ''}</div>` : ''}
          <div class="v2-vm-kit">${v.kit_power ? `<span class="v2-vm-kwp">${ic('sun')}${kwpVenda(v)}</span>` : ''}<span class="tx" title="${esc(k.equipTitulo || kit)}">${esc(kit || '—')}</span></div>
          ${inf ? `<div class="v2-vm-bar jr">${inf.s.map((x, i) => `<i class="${x === 'ok' || x === 'late' ? x : i === inf.fase ? 'cur' : x === 'at' ? 'at' : ''}"></i>`).join('')}<em>${Math.min(inf.fase + 1, 5)}/5</em></div>` : ''}
        </div>
        ${inf ? (sel ? VA.painelCard(v, inf) : faixaM(inf)) : ''}
      </article>`;
    };
    const mais = rodapeLista(Math.min(limite, lista.length), lista.length, 'uiV2Screens.maisVendas()', 'venda|vendas');
    const filtrando = VA && String(faseSel) !== 'todas';
    const cab = `<div class="v2-ch" style="margin:4px 4px 8px"><div><h3>Vendas${filtrando ? ` · ${lista.length} nesta etapa` : ''}</h3><small>${VA ? 'Clique numa venda para ver o andamento; clique de novo para abrir a ficha' : 'Clique para abrir a ficha do cliente'}</small></div>${viewSeg('vendas', vista, ['lista', 'cards'])}</div>`;

    container.dataset.v2total = String(lista.length); container.dataset.v2nome = 'venda|vendas';
    container.innerHTML = `
      ${kpis}
      ${filtros}
      ${VA && vendas.length ? VA.fasesHTML(vendas, faseSel) : ''}
      ${ranking}
      ${!lista.length ? `<div class="v2-card" style="padding:14px 16px">${cab}<div class="v2-empty">${filtrando ? 'Nenhuma venda nesta etapa.' : 'Nenhuma venda com os filtros atuais.'}</div></div>`
        : celular() ? `<div class="v2-vmlista">${cab}${visiveis.map(vmCard).join('')}${mais}</div>`
        : vista === 'cards' ? `<div>${cab}<div class="v2-pgrid ${aberta && visiveis.some((v) => v.id === aberta) ? 'pv-aberto' : ''}">${cards}</div>${mais}</div>`
        : `<div class="v2-card" style="padding:14px 16px">${cab}<div class="v2-tscroll"><table class="v2-table"><thead><tr><th>Cliente e kit</th><th class="hide-m">Potência</th><th class="hide-m">Data</th>${showSeller ? '<th class="hide-m">Vendedor</th>' : ''}<th>Valor</th>${VA ? '<th class="pv-col">Andamento</th>' : ''}<th></th></tr></thead><tbody>${rows}</tbody></table></div>${mais}</div>`}`;
    if (window.lucide) window.lucide.createIcons();
  }

  // ==================== ANÁLISE (Comercial) ====================
  // Os cálculos são os de analise.js. Durante o desenho, os blocos visuais dele
  // (_anCard, _anPainel, _anBarra, _anVazio e o gráfico) são trocados pela
  // versão nova e restaurados logo depois.
  const COR_TXT = (cls) => /green/.test(cls) ? '#1FA971' : /red/.test(cls) ? '#D14343' : /orange|yellow|amber/.test(cls) ? 'var(--v2-orange-text)' : /blue|sky|cyan/.test(cls) ? 'var(--v2-blue-text)' : 'var(--v2-ink)';
  const COR_BG = (cls) => /green/.test(cls) ? '#1FA971' : /red/.test(cls) ? '#D14343' : /orange|yellow|amber/.test(cls) ? '#FAA519' : '#008FD4';
  const SERIE_COR = { '#a3a3a3': '#008FD4', '#f97316': '#FAA519', '#22c55e': '#1FA971' };
  function renderAnaliseV2(container, original) {
    const g = window;
    const saved = { _anCard: g._anCard, _anPainel: g._anPainel, _anBarra: g._anBarra, _anVazio: g._anVazio, _analiseGraficoLinhas: g._analiseGraficoLinhas };
    g._anCard = (titulo, valor, sub, cor = '') => `<article class="v2-card v2-mini"><span>${esc(titulo)}</span><b style="color:${COR_TXT(cor)}">${valor}</b><small>${sub}</small></article>`;
    g._anPainel = (titulo, corpo, extra = '') => `<section class="v2-card"><div class="v2-ch"><div><h3>${esc(titulo)}</h3></div>${extra}</div>${corpo}</section>`;
    g._anBarra = (label, valor, max, cor, sufixo = '') => {
      const pct = max > 0 ? Math.round((valor / max) * 100) : 0;
      return `<div class="v2-fs"><div class="t"><span>${esc(cap(label))}</span><b>${valor}${sufixo}</b></div><div class="v2-track"><div style="width:${Math.max(pct, valor > 0 ? 3 : 0)}%;background:${COR_BG(cor)}"></div></div></div>`;
    };
    g._anVazio = (msg) => `<div class="v2-empty">${esc(msg)}</div>`;
    if (saved._analiseGraficoLinhas) g._analiseGraficoLinhas = (labels, series) => saved._analiseGraficoLinhas(labels, series.map((s) => ({ ...s, cor: SERIE_COR[s.cor] || s.cor })));
    try { original(container); } finally { Object.assign(g, saved); }

    container.className = 'v2s v2-analise';
    document.body.dataset.v2screen = 'analise';
    const nClientes = getDashboardScopedRows(state.clientes || []).length;
    setPageMeta('comercial:analise', 'Análise', `${nClientes} clientes no recorte atual`);
    // cabeçalho antigo → só o seletor de escopo; sub-abas → pílulas
    const head = container.firstElementChild;
    const subs = head && head.nextElementSibling;
    if (head) {
      const sel = head.querySelector('select');
      head.outerHTML = `<div class="v2-toolbar"><div class="v2-seg">${ANALISE_SUBS.map((s) => `<button class="${s.id === _analiseSub ? 'on' : ''}" onclick="setAnaliseSub('${s.id}')">${ic(s.icon)}${esc(s.label.replace('&', 'e'))}</button>`).join('')}</div><div class="v2-grow"></div>${sel ? `<select class="v2-select" onchange="setAdminScopeFranquia(this.value)">${sel.innerHTML}</select>` : ''}</div>`;
    }
    if (subs) subs.remove();
    if (window.lucide) window.lucide.createIcons();
  }

  // ==================== PRODUTOS (Comercial) ====================
  // Mesmos filtros/estado de produtos.js (_catalogo*, _equip*); as ações
  // (editar, ativar, excluir, importar, exportar) são as funções de lá.
  const KIT_FAIXAS = [['all', 'Todos'], ['a', 'Até 5 kWp'], ['b', '5 a 10 kWp'], ['c', '10 a 20 kWp'], ['d', 'Acima de 20']];
  const kitFaixa = (kwp) => { const v = Number(kwp) || 0; return v <= 5 ? 'a' : v <= 10 ? 'b' : v <= 20 ? 'c' : 'd'; };
  const kwpTxt = (v) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });

  // Catálogo grande (300+ kits): desenhar tudo de uma vez travava a tela
  // (cada card tem ~6 ícones). Mostra em lotes e o resto entra ao rolar.
  // Com os mesmos filtros, um redesenho (editar, tirar de linha) mantém o
  // que já estava aberto, para a página não pular de volta ao topo.
  const LOTE_PROD = 48;
  const lotesProd = { chave: '', n: LOTE_PROD, obs: null };
  function loteInicial(chave) {
    if (lotesProd.chave !== chave) { lotesProd.chave = chave; lotesProd.n = LOTE_PROD; }
    return lotesProd.n;
  }
  const maisProdHtml = (mostrados, total, nome) => (total > mostrados
    ? `<div class="v2-more" id="v2-prod-more"><button class="v2-btn2" type="button">${ic('chevrons-down')}Carregar mais · ${mostrados} de ${total}</button></div>`
    : (total ? fimListaHtml(total, nome) : ''));
  function ligarLotes(container, alvoSel, lista, render) {
    if (lotesProd.obs) { lotesProd.obs.disconnect(); lotesProd.obs = null; }
    const alvo = container.querySelector(alvoSel);
    const mais = container.querySelector('#v2-prod-more');
    if (!alvo || !mais) return;
    const carregar = () => {
      const de = alvo.children.length;
      if (de >= lista.length) return;
      const ate = Math.min(de + LOTE_PROD, lista.length);
      // ícones montados fora da página: o createIcons não varre o resto da tela
      const tmp = document.createElement(alvo.tagName);
      tmp.innerHTML = lista.slice(de, ate).map(render).join('');
      if (window.lucide) window.lucide.createIcons({ root: tmp });
      alvo.append(...tmp.children);
      lotesProd.n = ate;
      if (ate >= lista.length) {
        if (lotesProd.obs) lotesProd.obs.disconnect();
        lotesProd.obs = null;
        mais.outerHTML = fimListaHtml(lista.length, container.dataset.v2nome || 'item|itens');
        if (window.lucide) window.lucide.createIcons({ root: container.querySelector('.v2-fim')?.parentElement || container });
        return;
      }
      mais.innerHTML = `<button class="v2-btn2" type="button">${ic('chevrons-down')}Carregar mais · ${ate} de ${lista.length}</button>`;
      if (window.lucide) window.lucide.createIcons({ root: mais });
      // observar de novo: se o fim da lista ainda estiver à vista, puxa outro lote
      if (lotesProd.obs) { lotesProd.obs.unobserve(mais); lotesProd.obs.observe(mais); }
    };
    mais.addEventListener('click', carregar);
    if ('IntersectionObserver' in window) {
      lotesProd.obs = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) carregar(); }, { rootMargin: '600px 0px' });
      lotesProd.obs.observe(mais);
    }
  }

  function renderProductsListV2(container, original) {
    if (!canManageProductCatalog()) { window.uiV2PageMeta = null; return original(container); }
    const emptyState = document.getElementById('empty-state');
    if (emptyState) emptyState.classList.add('hidden');
    container.className = 'v2s';
    document.body.dataset.v2screen = 'produtos';
    const kits = Array.isArray(state.data) ? state.data : [];
    const equips = Array.isArray(state.equipamentos) ? state.equipamentos : [];
    const secao = _produtosSecao === 'equipamentos' ? 'equipamentos' : 'kits';
    const seg = `<div class="v2-seg">
      <button class="${secao === 'kits' ? 'on' : ''}" onclick="setProdutosSecao('kits')">${ic('package')}Kits</button>
      <button class="${secao === 'equipamentos' ? 'on' : ''}" onclick="setProdutosSecao('equipamentos')">${ic('boxes')}Equipamentos</button></div>`;
    if (secao === 'equipamentos') return produtosEquipV2(container, seg, equips);
    return produtosKitsV2(container, seg, kits);
  }

  // Custo do kit (produtos_custo, só admin): diz se o kit entra no preço por custos.
  let custosKits = null, custosKitsCarregando = false;
  function carregarCustosKits() {
    if (!state.isAdmin || custosKits || custosKitsCarregando) return;
    custosKitsCarregando = true;
    supabaseClient.from('produtos_custo').select('produto_id').then(({ data, error }) => {
      custosKitsCarregando = false;
      if (error) return;
      custosKits = new Set((data || []).map((c) => String(c.produto_id)));
      if (document.body.dataset.v2screen === 'produtos' && has('renderContent')) renderContent();
    });
  }
  window.uiV2InvalidarCustosKits = () => { custosKits = null; };
  // kit de campanha (Configurações › Campanhas): etiqueta com a cor dela
  const campRot = (k) => (window.Campanhas ? Campanhas.rotuloLinha(k.linha) : '');
  const campChip = (k) => {
    const r = campRot(k);
    if (!r) return '';
    const c = (Campanhas.ativa && Campanhas.ativa.linha === k.linha && Campanhas.ativa) || Campanhas.lista.find((x) => x.linha === k.linha);
    return c ? Campanhas.tagHTML(c) : `<span class="v2-chip t-gray">${esc(r)}</span>`;
  };
  const seloPreco = (k) => {
    if (k.preco_por === 'custos') return '<span class="v2-chip t-green" title="Preço calculado pelo centro de custo da unidade">Preço por custos</span>';
    if (!state.isAdmin || !custosKits || (k.linha || 'catalogo') !== 'catalogo') return '';
    return custosKits.has(String(k.id)) ? '' : '<span class="v2-chip t-gray" title="Sem custo cadastrado: no modo custos, este kit continua no markup">Sem custo</span>';
  };

  function produtosKitsV2(container, seg, todos) {
    if (state.isGestor && !state.isAdmin && state.franquiaId) state.adminKitsFranquia = state.franquiaId;
    carregarCustosKits();
    const faixa = window.uiV2Screens.kitFaixa || 'all';
    let base = [...todos];
    if (_catalogoCategoria !== 'all') base = base.filter((k) => k.categoria === _catalogoCategoria);
    if (_catalogoStatus === 'ativos') base = base.filter((k) => k.ativo !== false);
    if (_catalogoStatus === 'inativos') base = base.filter((k) => k.ativo === false);
    if (_catalogoBusca) base = base.filter((k) => `${k.name || ''} ${k.brand || ''}`.toLowerCase().includes(_catalogoBusca));
    const linhaF = window.uiV2Screens.kitLinha || 'all';
    if (linhaF !== 'all') base = base.filter((k) => (k.linha || 'catalogo') === linhaF);
    const count = { all: base.length };
    base.forEach((k) => { const f = kitFaixa(k.power); count[f] = (count[f] || 0) + 1; });
    const lista = faixa === 'all' ? base : base.filter((k) => kitFaixa(k.power) === faixa);
    const nInativos = todos.filter((k) => k.ativo === false).length;

    const franquias = (state.franquiasCatalog || []).filter((f) => f.ativo !== false);
    const franqAtual = state.adminKitsFranquia || state.franquiaId || '';
    const franqNome = (franquias.find((f) => String(f.id) === String(franqAtual)) || {}).nome || '';
    setPageMeta('comercial:produtos', 'Produtos', `${todos.length} kit${todos.length === 1 ? '' : 's'}${nInativos ? ` · ${nInativos} fora de linha` : ''}${franqNome ? ` · preços de ${cap(franqNome)}` : ''}`);

    // engenharia: kit sem módulo/inversor ligados não tem dimensionamento automático
    const seloVinculo = (k) => (state.isAdmin && 'modulo_id' in k && !(k.modulo_id && k.inversor_id)
      ? '<span class="v2-chip t-red" title="Sem módulo e inversor ligados no catálogo técnico: a engenharia não consegue dimensionar sozinha">Sem vínculo técnico</span>' : '');
    const card = (k) => {
      const inativo = k.ativo === false;
      const desconto = Number(k.list_price) > Number(k.price);
      const micro = k.categoria === 'kitsMicro';
      const ger = Number(k._estGeneration) || calcularGeracaoEstimada(Number(k.power) || 0, k.categoria);
      const id = esc(k.id);
      return `<div class="v2-card v2-pcard v2-kit ${inativo ? 'off' : ''}" onclick="openModalById('${id}')">
        <div class="tags">${k.linha === 'promocional' ? `<span class="v2-chip t-green">${ic('tag')}Promocional</span>` : ''}${campChip(k)}${k.brand ? `<span class="v2-chip t-blue">${esc(k.brand)}</span>` : ''}<span class="v2-chip t-gray">${micro ? 'Microinversor' : 'Inversor'}</span>${k.tag ? `<span class="v2-chip t-orange">${ic('flame')}${esc(cap(k.tag))}</span>` : ''}${inativo ? '<span class="v2-chip t-gray">Fora de linha</span>' : ''}${seloVinculo(k)}${seloPreco(k)}</div>
        <div><small class="muted" style="font-size:12px;font-weight:700">Kit fotovoltaico</small><div class="kp">${kwpTxt(k.power)} <small>kWp</small></div></div>
        <div class="kit">${ic('solar-panel')}<span title="${esc(k.name)}">${esc(k.name || 'Sem nome')}</span></div>
        <ul><li>${ic('cpu')}Categoria<b>${micro ? 'Microinversor' : 'Inversor string'}</b></li>${k.type ? `<li>${ic('home')}Tipo<b>${esc(cap(k.type))}</b></li>` : ''}<li>${ic('sun')}Geração média<b>${Math.round(ger).toLocaleString('pt-BR')} kWh/mês</b></li></ul>
        <div class="ft"><div class="price">${desconto ? `<s>${money(k.list_price)}</s>` : ''}${money(k.price)}<small>Preço do kit${franqNome ? ' · ' + esc(cap(franqNome)) : ''}</small></div>
          ${kitAcoes(k)}</div>
      </div>`;
    };
    const kitAcoes = (k) => {
      const inativo = k.ativo === false;
      const id = esc(k.id);
      return `<div class="v2-acts">
            <button class="v2-sq" title="${state.isAdmin ? 'Editar' : 'Editar preço da unidade'}" onclick="event.stopPropagation(); openModalById('${id}')">${ic('pencil')}</button>
            ${state.isAdmin ? `<button class="v2-sq" title="${inativo ? 'Reativar (volta ao criador de propostas)' : 'Tirar de linha (sai do criador de propostas)'}" onclick="event.stopPropagation(); toggleProdutoAtivo('${id}')">${ic(inativo ? 'eye' : 'eye-off')}</button>` : ''}
            <button class="v2-sq del" title="${state.isAdmin && !state.adminKitsFranquia ? 'Excluir do catálogo' : 'Remover/ocultar'}" onclick="event.stopPropagation(); deleteItem('${id}')">${ic('trash-2')}</button>
          </div>`;
    };
    const vista = celular() ? 'cards' : modo('produtos_kits', 'cards', ['cards', 'lista']);
    const kitRow = (k) => {
      const inativo = k.ativo === false;
      const micro = k.categoria === 'kitsMicro';
      const ger = Number(k._estGeneration) || calcularGeracaoEstimada(Number(k.power) || 0, k.categoria);
      const desconto = Number(k.list_price) > Number(k.price);
      return `<tr class="${inativo ? 'off' : ''}" onclick="openModalById('${esc(k.id)}')">
        <td><div class="v2-eqn"><span class="v2-eqic">${ic('solar-panel')}</span><div><b>${esc(k.name || 'Sem nome')}</b><small>${k.linha === 'promocional' ? 'Promocional · ' : campRot(k) ? esc(campRot(k)) + ' · ' : ''}${esc(k.brand || '')}${k.tag ? ' · ' + esc(cap(k.tag)) : ''}${inativo ? ' · fora de linha' : ''}</small>${seloVinculo(k)}</div></div></td>
        <td style="font-weight:800">${kwpTxt(k.power)} kWp</td>
        <td class="hide-sm">${micro ? 'Microinversor' : 'Inversor'}${k.type ? `<small class="muted" style="display:block;font-size:12px">${esc(cap(k.type))}</small>` : ''}</td>
        <td class="hide-sm">${Math.round(ger).toLocaleString('pt-BR')} kWh/mês</td>
        <td><b>${money(k.price)}</b>${desconto ? `<small class="muted" style="display:block;font-size:12px;text-decoration:line-through">${money(k.list_price)}</small>` : ''}</td>
        <td>${kitAcoes(k)}</td></tr>`;
    };

    const filtros = [_catalogoCategoria !== 'all', _catalogoStatus !== 'all', Boolean(_catalogoBusca), faixa !== 'all', linhaF !== 'all'].filter(Boolean).length;
    const vazio = todos.length === 0
      ? `<div class="v2-card v2-empty">${ic('package-open', 'style="width:36px;height:36px;margin:0 auto 10px;display:block;opacity:.5"')}<b style="display:block;color:var(--v2-ink);font-size:15px">Nenhum kit cadastrado ainda</b>Cadastre um por um ou importe a planilha modelo.${state.isAdmin ? `<div class="v2-btnrow"><button class="v2-btnp" onclick="openModal()">${ic('package-plus')}Cadastrar o primeiro kit</button><button class="v2-btn2" onclick="triggerKitsImportPicker()">${ic('upload')}Importar planilha</button><button class="v2-btn2" onclick="downloadKitsImportTemplateXLSX()">${ic('file-down')}Baixar modelo</button></div>` : '<div style="margin-top:8px">Peça ao administrador para cadastrar os kits.</div>'}</div>`
      : `<div class="v2-card v2-empty">Nenhum kit com esses filtros.<div style="margin-top:12px"><button class="v2-btn2" onclick="uiV2Screens.limparKits()">${ic('filter-x')}Limpar filtros</button></div></div>`;

    const nKits = loteInicial(['kits', _catalogoCategoria, _catalogoStatus, _catalogoBusca, faixa, linhaF, vista, franqAtual].join('|'));
    const visiveis = lista.slice(0, nKits);
    const maisKits = maisProdHtml(visiveis.length, lista.length, 'kit|kits');

    container.dataset.v2total = String(lista.length); container.dataset.v2nome = 'kit|kits';
    container.innerHTML = `
      <div class="v2-toolbar">
        ${seg}
        <div class="v2-grow"></div>
        ${state.isAdmin ? `<button class="v2-sq" style="width:42px;height:42px;background:var(--v2-card);box-shadow:var(--v2-shadow)" title="Baixar planilha modelo" onclick="downloadKitsImportTemplateXLSX()">${ic('file-down')}</button>
        <button class="v2-btn2" style="height:42px" onclick="triggerKitsImportPicker()">${ic('upload')}Importar</button>` : ''}
        <button class="v2-btn2" style="height:42px" onclick="exportCurrentKitsXLSX()">${ic('download')}Exportar</button>
        ${state.isAdmin ? `<button class="v2-btno" style="width:auto;height:42px" onclick="openModal()">${ic('package-plus')}Novo kit</button>` : ''}
      </div>
      <div class="v2-toolbar">
        <label class="v2-sbox">${ic('search')}<input id="v2-kit-search" type="text" value="${esc(_catalogoBusca)}" oninput="handleCatalogoBuscaInput(this.value)" placeholder="Buscar kit por nome ou marca" autocomplete="off"></label>
        <select class="v2-select ${_catalogoCategoria !== 'all' ? 'on' : ''}" onchange="setCatalogoCategoria(this.value)"><option value="all">Todas as categorias</option><option value="kitsInversor" ${_catalogoCategoria === 'kitsInversor' ? 'selected' : ''}>Inversores</option><option value="kitsMicro" ${_catalogoCategoria === 'kitsMicro' ? 'selected' : ''}>Microinversores</option></select>
        <select class="v2-select ${linhaF !== 'all' ? 'on' : ''}" title="Kits promocionais ou do catálogo completo" onchange="uiV2Screens.setKitLinha(this.value)"><option value="all">Promocionais e catálogo</option><option value="promocional" ${linhaF === 'promocional' ? 'selected' : ''}>Só promocionais</option><option value="catalogo" ${linhaF === 'catalogo' ? 'selected' : ''}>Só catálogo</option>${[...new Set(todos.map((k) => k.linha).filter((l) => window.Campanhas && Campanhas.ehLinhaDeCampanha(l)))].map((l) => `<option value="${esc(l)}" ${linhaF === l ? 'selected' : ''}>Só ${esc(Campanhas.rotuloLinha(l))}</option>`).join('')}</select>
        <select class="v2-select ${_catalogoStatus !== 'all' ? 'on' : ''}" onchange="setCatalogoStatus(this.value)"><option value="all">Ativos e inativos</option><option value="ativos" ${_catalogoStatus === 'ativos' ? 'selected' : ''}>Só ativos</option><option value="inativos" ${_catalogoStatus === 'inativos' ? 'selected' : ''}>Fora de linha</option></select>
        ${state.isAdmin && franquias.length ? `<select class="v2-select" title="De qual unidade são os preços exibidos" onchange="setCatalogoFranquia(this.value)">${franquias.map((f) => `<option value="${esc(f.id)}" ${String(franqAtual) === String(f.id) ? 'selected' : ''}>Preços: ${esc(cap(f.nome || ''))}</option>`).join('')}</select>` : ''}
        ${filtros ? `<button class="v2-pill v2-fclear" onclick="uiV2Screens.limparKits()">${ic('filter-x')}Limpar · ${lista.length} de ${todos.length}</button>` : ''}
        <div class="v2-grow"></div>
        ${viewSeg('produtos_kits', vista, ['cards', 'lista'])}
      </div>
      ${todos.length ? `<div class="v2-pills">${KIT_FAIXAS.map(([v, l]) => `<button class="${faixa === v ? 'on' : ''}" onclick="uiV2Screens.setKitFaixa('${v}')">${l}<em>${count[v] || 0}</em></button>`).join('')}</div>` : ''}
      ${!lista.length ? vazio : vista === 'lista'
        ? `<div class="v2-card" style="padding:12px 14px"><div style="overflow-x:auto"><table class="v2-table v2-eqtable"><thead><tr><th>Kit</th><th>Potência</th><th class="hide-sm">Categoria</th><th class="hide-sm">Geração</th><th>Preço</th><th></th></tr></thead><tbody>${visiveis.map(kitRow).join('')}</tbody></table></div>${maisKits}</div>`
        : `<div class="v2-pgrid">${visiveis.map(card).join('')}</div>${maisKits}`}`;
    if (window.lucide) window.lucide.createIcons();
    if (lista.length) ligarLotes(container, vista === 'lista' ? '.v2-eqtable tbody' : '.v2-pgrid', lista, vista === 'lista' ? kitRow : card);
  }

  function produtosEquipV2(container, seg, todos) {
    if (!state.isAdmin) {
      setPageMeta('comercial:produtos', 'Produtos', 'Equipamentos avulsos');
      container.innerHTML = `<div class="v2-toolbar">${seg}</div><div class="v2-card v2-empty">${ic('lock', 'style="width:32px;height:32px;margin:0 auto 10px;display:block;opacity:.5"')}<b style="display:block;color:var(--v2-ink);font-size:15px">Gestão de equipamentos é do administrador</b>Os kits (na outra aba) você já gerencia; o catálogo de itens avulsos é mantido pelo administrador.</div>`;
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    // custo do carregador/veículo vem da oferta da distribuidora
    if (!_catalogoDistrib.carregado && !_catalogoDistrib.erro) {
      carregarCatalogoDistribuidoras().then((d) => { if (d.carregado && _produtosSecao === 'equipamentos' && document.body.dataset.v2screen === 'produtos') renderContent(); });
    }
    let base = [...todos];
    if (_equipStatus === 'ativos') base = base.filter((e) => e.ativo !== false);
    if (_equipStatus === 'inativos') base = base.filter((e) => e.ativo === false);
    if (_equipBusca) base = base.filter((e) => `${e.nome || ''} ${e.marca || ''}`.toLowerCase().includes(_equipBusca));
    const count = { all: base.length };
    base.forEach((e) => { const t = e.tipo || 'outro'; count[t] = (count[t] || 0) + 1; });
    const lista = _equipCategoria === 'all' ? base : base.filter((e) => (e.tipo || 'outro') === _equipCategoria);
    const nInativos = todos.filter((e) => e.ativo === false).length;
    setPageMeta('comercial:produtos', 'Produtos', `${todos.length} equipamento${todos.length === 1 ? '' : 's'} avulso${todos.length === 1 ? '' : 's'}${nInativos ? ` · ${nInativos} inativo${nInativos === 1 ? '' : 's'}` : ''}`);
    const EQ_IC = { modulo: 'grid-3x3', inversor: 'cpu', estrutura: 'home', cabo: 'cable', servico: 'wrench', bateria: 'battery', carregador: 'plug-zap', veiculo: 'bike', outro: 'box' };
    // carregador e veículo: custo da oferta da distribuidora; o preço sai da conta da unidade
    const potEq = (e) => (e.tipo === 'carregador' ? (Number(e.ficha?.potencia_kw) > 0 ? `${Number(e.ficha.potencia_kw).toLocaleString('pt-BR')} kW` : '') : Number(e.potencia_wp) > 0 ? `${e.potencia_wp} Wp` : '');
    const precoEq = { carregador: 'pelo DRE do carregador', veiculo: 'pelo preço da unidade' };

    const row = (e) => {
      const inativo = e.ativo === false;
      const id = esc(e.id);
      const temCusto = e.custo !== null && e.custo !== undefined && e.custo !== '';
      const oferta = equipOfertaMobilidade(e);
      return `<tr class="${inativo ? 'off' : ''}" onclick="openEquipModalById('${id}')">
        <td><div class="v2-eqn"><span class="v2-eqic">${ic(EQ_IC[e.tipo] || 'box')}</span><div><b>${esc(e.nome || 'Sem nome')}</b><small>${esc(equipCategoriaLabel(e.tipo))}${e.marca ? ' · ' + esc(e.marca) : ''}${inativo ? ' · inativo' : ''}</small></div></div></td>
        <td class="hide-sm">${esc(potEq(e)) || '<span class="muted">—</span>'}</td>
        <td class="hide-sm">${oferta ? `${money(oferta.preco_unitario)} <small class="muted">${esc(oferta.nome)}</small>` : temCusto ? money(e.custo) : '<span class="muted">—</span>'}</td>
        <td>${precoEq[e.tipo] ? `<small class="muted">${precoEq[e.tipo]}</small>` : `<b>${money(e.preco_unitario)}</b> <small class="muted">/ ${esc(e.unidade || 'un')}</small>`}</td>
        <td>${eqAcoes(e)}</td></tr>`;
    };
    const eqAcoes = (e) => {
      const inativo = e.ativo === false;
      const id = esc(e.id);
      return `<div class="v2-acts">
          <button class="v2-sq" title="Editar" onclick="event.stopPropagation(); openEquipModalById('${id}')">${ic('pencil')}</button>
          <button class="v2-sq" title="${inativo ? 'Reativar' : 'Desativar'}" onclick="event.stopPropagation(); toggleEquipamentoAtivo('${id}')">${ic(inativo ? 'eye' : 'eye-off')}</button>
          <button class="v2-sq del" title="Excluir" onclick="event.stopPropagation(); deleteEquipamento('${id}')">${ic('trash-2')}</button>
        </div>`;
    };
    const vista = celular() ? 'cards' : modo('produtos_equip', 'lista', ['lista', 'cards']);
    const eqCard = (e) => {
      const inativo = e.ativo === false;
      const temCusto = e.custo !== null && e.custo !== undefined && e.custo !== '';
      const oferta = equipOfertaMobilidade(e);
      return `<div class="v2-card v2-pcard v2-kit ${inativo ? 'off' : ''}" onclick="openEquipModalById('${esc(e.id)}')">
        <div class="hd"><span class="v2-eqic" style="background:var(--v2-blue-50)">${ic(EQ_IC[e.tipo] || 'box')}</span><div class="tx"><b title="${esc(e.nome)}">${esc(e.nome || 'Sem nome')}</b><small>${esc(equipCategoriaLabel(e.tipo))}${e.marca ? ' · ' + esc(e.marca) : ''}</small></div>${inativo ? '<span class="v2-chip t-gray">Inativo</span>' : ''}</div>
        <div class="specs"><div><small>Potência</small><b>${esc(potEq(e)) || '—'}</b></div><div><small>Custo</small><b>${oferta ? money(oferta.preco_unitario) : temCusto ? money(e.custo) : '—'}</b></div><div><small>Unidade</small><b>${esc(e.unidade || 'un')}</b></div></div>
        <div class="ft"><div class="price">${precoEq[e.tipo] ? `<small>preço ${precoEq[e.tipo]}</small>` : `${money(e.preco_unitario)}<small>preço por ${esc(e.unidade || 'un')}</small>`}</div>${eqAcoes(e)}</div>
      </div>`;
    };
    const filtros = [_equipCategoria !== 'all', _equipStatus !== 'all', Boolean(_equipBusca)].filter(Boolean).length;
    const vazio = todos.length === 0
      ? `<div class="v2-card v2-empty">${ic('package-open', 'style="width:36px;height:36px;margin:0 auto 10px;display:block;opacity:.5"')}<b style="display:block;color:var(--v2-ink);font-size:15px">Nenhum equipamento cadastrado</b>Módulo, inversor, estrutura, cabos, serviço e outros, cada um com seu valor.<div class="v2-btnrow"><button class="v2-btnp" onclick="openEquipModal()">${ic('plus')}Cadastrar o primeiro</button><button class="v2-btn2" onclick="triggerEquipImportPicker()">${ic('upload')}Importar planilha</button><button class="v2-btn2" onclick="downloadEquipamentosTemplateXLSX()">${ic('file-down')}Baixar modelo</button></div></div>`
      : `<div class="v2-card v2-empty">Nenhum item com esses filtros.<div style="margin-top:12px"><button class="v2-btn2" onclick="uiV2Screens.limparEquip()">${ic('filter-x')}Limpar filtros</button></div></div>`;

    const nEq = loteInicial(['equip', _equipCategoria, _equipStatus, _equipBusca, vista].join('|'));
    const visiveis = lista.slice(0, nEq);
    const maisEq = maisProdHtml(visiveis.length, lista.length, 'item|itens');

    container.dataset.v2total = String(lista.length); container.dataset.v2nome = 'item|itens';
    container.innerHTML = `
      <div class="v2-toolbar">
        ${seg}
        <div class="v2-grow"></div>
        <button class="v2-sq" style="width:42px;height:42px;background:var(--v2-card);box-shadow:var(--v2-shadow)" title="Baixar planilha modelo" onclick="downloadEquipamentosTemplateXLSX()">${ic('file-down')}</button>
        <button class="v2-btn2" style="height:42px" onclick="triggerEquipImportPicker()">${ic('upload')}Importar</button>
        <button class="v2-btn2" style="height:42px" onclick="exportEquipamentosXLSX()">${ic('download')}Exportar</button>
        <button class="v2-btno" style="width:auto;height:42px" onclick="openEquipModal()">${ic('plus')}Novo equipamento</button>
      </div>
      <div class="v2-toolbar">
        <label class="v2-sbox">${ic('search')}<input id="v2-equip-search" type="text" value="${esc(_equipBusca)}" oninput="handleEquipBuscaInput(this.value)" placeholder="Buscar por nome ou marca" autocomplete="off"></label>
        <select class="v2-select ${_equipStatus !== 'all' ? 'on' : ''}" onchange="setEquipStatus(this.value)"><option value="all">Ativos e inativos</option><option value="ativos" ${_equipStatus === 'ativos' ? 'selected' : ''}>Só ativos</option><option value="inativos" ${_equipStatus === 'inativos' ? 'selected' : ''}>Inativos</option></select>
        ${filtros ? `<button class="v2-pill v2-fclear" onclick="uiV2Screens.limparEquip()">${ic('filter-x')}Limpar · ${lista.length} de ${todos.length}</button>` : ''}
        <div class="v2-grow"></div>
        ${viewSeg('produtos_equip', vista, ['lista', 'cards'])}
      </div>
      ${todos.length ? `<div class="v2-pills"><button class="${_equipCategoria === 'all' ? 'on' : ''}" onclick="setEquipCategoria('all')">Todos<em>${count.all}</em></button>${EQUIP_CATEGORIAS.map((c) => `<button class="${_equipCategoria === c.v ? 'on' : ''}" onclick="setEquipCategoria('${c.v}')">${c.label}<em>${count[c.v] || 0}</em></button>`).join('')}</div>` : ''}
      ${lista.length && vista === 'cards' ? `<div class="v2-pgrid">${visiveis.map(eqCard).join('')}</div>${maisEq}` : lista.length ? `<div class="v2-card" style="padding:12px 14px"><div style="overflow-x:auto"><table class="v2-table v2-eqtable"><thead><tr><th>Item</th><th class="hide-sm">Potência</th><th class="hide-sm">Custo</th><th>Preço</th><th></th></tr></thead><tbody>${visiveis.map(row).join('')}</tbody></table></div>${maisEq}</div>` : vazio}`;
    if (window.lucide) window.lucide.createIcons();
    if (lista.length) ligarLotes(container, vista === 'lista' ? '.v2-eqtable tbody' : '.v2-pgrid', lista, vista === 'lista' ? row : eqCard);
  }

  // ==================== troca de render ====================
  const V2_SCREENS = { renderDashboard: renderDashboardV2, renderClientesList: renderClientesListV2, renderFunil: renderFunilV2, renderPropostasList: renderPropostasListV2, renderVendas: renderVendasV2, renderAnalise: renderAnaliseV2, renderProductsList: renderProductsListV2 };
  let lastScreen = '';
  let animarProximo = false; // troca de modo (kanban/lista) também anima
  Object.entries(V2_SCREENS).forEach(([name, v2]) => {
    if (!has(name)) return;
    const original = window[name];
    window[name] = function (container) {
      if (window.uiV2.isActive()) {
        // entrar numa tela recomeça as listas do 1º lote
        if (name !== lastScreen) {
          lastScreen = name; window.uiV2Screens.vendasLimite = 40;
          lotesProd.chave = ''; if (lotesProd.obs) { lotesProd.obs.disconnect(); lotesProd.obs = null; }
        }
        try {
          if (container) { delete container.dataset.v2total; delete container.dataset.v2nome; }
          const r = v2(container, original);
          // celular: filtros vão para a gaveta de baixo (ui-v2-filtros.js)
          if (window.uiV2Filtros) window.uiV2Filtros.aplicar(container);
          return r;
        } catch (err) { console.warn('[ui-v2] ' + name + ' falhou, usando o antigo', err); }
      }
      window.uiV2PageMeta = null;
      return original.apply(this, arguments);
    };
  });

  // Telas não reconstruídas não têm título próprio: limpa o do anterior.
  if (has('renderContent')) {
    const _renderContent = renderContent;
    // Entrada suave do conteúdo, só quando muda a tela (ou o modo de visualização);
    // filtros e busca redesenham sem animar.
    let lastKey = '';
    renderContent = function () {
      window.uiV2PageMeta = null;
      delete document.body.dataset.v2screen;
      const out = _renderContent.apply(this, arguments);
      if (window.uiV2Filtros) window.uiV2Filtros.sync();
      const key =`${state.environment}:${has('getActiveTabId') ? getActiveTabId() : state.activeTab}`;
      const box = document.getElementById('main-container');
      if (window.uiV2.isActive() && box && (key !== lastKey || animarProximo)) {
        box.classList.remove('v2-enter'); void box.offsetWidth; box.classList.add('v2-enter');
        clearTimeout(box._v2EnterT); box._v2EnterT = setTimeout(() => box.classList.remove('v2-enter'), 700);
      }
      lastKey = key; animarProximo = false;
      return out;
    };
  }

  // lista de etapas: clique fora ou Esc fecha (o clique numa opção redesenha a
  // tela, por isso o caminho do evento é lido do composedPath)
  document.addEventListener('click', (e) => {
    const U = window.uiV2Screens;
    if (!U || !U.etapasAberto) return;
    const path = e.composedPath ? e.composedPath() : [];
    if (path.some((n) => n && n.classList && n.classList.contains('v2-msel'))) return;
    U.toggleEtapas(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && window.uiV2Screens && window.uiV2Screens.etapasAberto) window.uiV2Screens.toggleEtapas(false); });

  window.uiV2Screens = {
    filtrosAbertos: false,
    // lista de etapas da aba Clientes (aberta/fechada sobrevive ao redesenho de cada clique)
    etapasAberto: false,
    toggleEtapas(v) {
      this.etapasAberto = typeof v === 'boolean' ? v : !this.etapasAberto;
      document.querySelectorAll('.v2-msel').forEach((el) => {
        el.classList.toggle('open', this.etapasAberto);
        const b = el.querySelector(':scope > .v2-dd');
        if (b) { b.classList.toggle('open', this.etapasAberto); b.setAttribute('aria-expanded', this.etapasAberto ? 'true' : 'false'); }
      });
    },
    toggleFiltros() { this.filtrosAbertos = !this.filtrosAbertos; document.querySelectorAll('.v2-admfilters').forEach((el) => el.classList.toggle('open', this.filtrosAbertos)); },
    maisPropostas() { _propostasRenderLimit += 10; if (has('renderContent')) renderContent(); },
    vendasLimite: 40,
    vendasFase: 'todas', // filtro dos cartões "Andamento das vendas" (vendas-andamento.js)
    maisVendas() { this.vendasLimite += 40; if (has('renderContent')) renderContent(); },
    copiarLink(id) {
      const url = linkProposta(id);
      const ok = () => has('showToast') && showToast('LINK DA PROPOSTA COPIADO');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, () => window.prompt('Copie o link:', url));
      else window.prompt('Copie o link:', url);
    },
    setHoje(m) { hoje.modo = m; hoje.tudo = false; repintarHoje(); },
    hojeTudo(v) { hoje.tudo = !!v; repintarHoje(); },
    setMeses(n) { renderDashboardV2.meses = n; if (has('renderContent')) renderContent(); },
    setModo(tela, m) {
      try { localStorage.setItem('ui_v2_view_' + tela, m); } catch (_) {}
      animarProximo = true;
      if (has('renderContent')) renderContent();
    },
    kitFaixa: 'all',
    setKitFaixa(v) { this.kitFaixa = v || 'all'; if (has('renderContent')) renderContent(); },
    kitLinha: 'all',
    setKitLinha(v) { this.kitLinha = v && v !== 'all' ? String(v) : 'all'; if (has('renderContent')) renderContent(); },
    limparKits() { _catalogoBusca = ''; _catalogoCategoria = 'all'; _catalogoStatus = 'all'; this.kitFaixa = 'all'; this.kitLinha = 'all'; if (has('renderContent')) renderContent(); },
    limparEquip() { _equipBusca = ''; _equipCategoria = 'all'; _equipStatus = 'all'; if (has('renderContent')) renderContent(); },
  };
})();

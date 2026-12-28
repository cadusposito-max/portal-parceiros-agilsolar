// ==========================================
// CRM: painel 360° do cliente, timeline, status e kanban
// ==========================================
// Depende de: clientes.js (CLIENT_STATUS_SEQUENCE, normalizeClientStatus,
// digitsOnly, CLIENT_STATUS_STYLE), cidades.js (autocomplete + HSP),
// utils.js (escapeHTML, formatDate, formatCurrency, showToast, debounce).

const CRM_STATUS_ALL = [...CLIENT_STATUS_SEQUENCE, 'PERDIDO'];
const CRM_MOTIVOS_PERDA = ['PREÇO', 'FECHOU COM CONCORRENTE', 'SEM RETORNO', 'DESISTIU DO PROJETO', 'CRÉDITO NEGADO', 'OUTRO'];

const CRM_ATIVIDADE_META = {
  nota:         { icon: 'sticky-note',    label: 'Nota',          color: 'text-neutral-300' },
  ligacao:      { icon: 'phone',          label: 'Ligação',       color: 'text-blue-400' },
  whatsapp:     { icon: 'message-circle', label: 'WhatsApp',      color: 'text-green-400' },
  email:        { icon: 'mail',           label: 'E-mail',        color: 'text-cyan-400' },
  visita:       { icon: 'map-pin',        label: 'Visita',        color: 'text-purple-400' },
  status:       { icon: 'git-commit-horizontal', label: 'Status', color: 'text-orange-400' },
  proposta:     { icon: 'file-text',      label: 'Proposta',      color: 'text-yellow-400' },
  venda:        { icon: 'trophy',         label: 'Venda',         color: 'text-green-400' },
  proxima_acao: { icon: 'alarm-clock',    label: 'Próxima ação',  color: 'text-yellow-300' },
  merge:        { icon: 'merge',          label: 'Mesclagem',     color: 'text-purple-400' },
  documento:    { icon: 'file-signature', label: 'Documento',     color: 'text-orange-300' },
  cadastro:     { icon: 'user-pen',       label: 'Cadastro',      color: 'text-neutral-400' },
  cadastro_criado: { icon: 'user-plus',   label: 'Cliente cadastrado', color: 'text-green-400' },
  tarefa:       { icon: 'list-checks',    label: 'Tarefa',        color: 'text-orange-300' },
  proposta_enviada: { icon: 'send',       label: 'Proposta enviada', color: 'text-yellow-400' },
  proposta_vista:   { icon: 'eye',        label: 'Proposta vista',   color: 'text-green-400' },
};

// Agregados calculados a cada render da lista (propostas/vendas por cliente)
let _crmAgg = { propostasByCliente: {}, vendasByCliente: {} };

function buildCrmAggregates() {
  const propostasByCliente = {};
  const vendasByCliente = {};

  // Fallback para o legado sem cliente_id: casa por telefone normalizado
  const phoneToClienteId = {};
  (state.clientes || []).forEach((c) => {
    const d = digitsOnly(c.telefone);
    if (d && !phoneToClienteId[d]) phoneToClienteId[d] = c.id;
  });

  const bump = (map, row) => {
    let cid = row.cliente_id;
    if (!cid) {
      const d = digitsOnly(row.cliente_telefone);
      cid = d ? phoneToClienteId[d] : null;
    }
    if (cid) map[cid] = (map[cid] || 0) + 1;
  };

  (state.propostas || []).forEach((r) => bump(propostasByCliente, r));
  (state.vendas || []).forEach((r) => bump(vendasByCliente, r));

  _crmAgg = { propostasByCliente, vendasByCliente };
  return _crmAgg;
}

// Valor do negócio em aberto: derivado da proposta mais recente do cliente
// (state.propostas já vem em ordem desc). Sem coluna nova — é o número que o
// vendedor precisa ver para priorizar quem atender primeiro.
function getClienteValorEstimado(clientId) {
  const prop = (state.propostas || []).find((p) => String(p.cliente_id) === String(clientId));
  return prop ? (Number(propostaPreco(prop)) || 0) : 0;
}

function crmTimeAgo(dateValue) {
  const date = new Date(dateValue);
  if (isNaN(date)) return '';
  const diffMs = Date.now() - date.getTime();
  const dias = Math.floor(diffMs / 86400000);
  if (dias <= 0) return 'hoje';
  if (dias === 1) return 'ontem';
  if (dias < 30) return `há ${dias}d`;
  const meses = Math.floor(dias / 30);
  return meses < 12 ? `há ${meses}m` : `há ${Math.floor(meses / 12)}a`;
}

// ==========================================
// MENU DE STATUS (popover — substitui o clique-que-cicla)
// ==========================================
function _crmCloseStatusMenu() {
  const el = document.getElementById('crm-status-menu');
  if (el) el.remove();
  document.removeEventListener('click', _crmCloseStatusMenu);
}

function openClientStatusMenu(event, clientId) {
  event.stopPropagation();
  event.preventDefault();
  _crmCloseStatusMenu();

  const client = (state.clientes || []).find((c) => c.id === clientId);
  if (!client) return;
  const current = normalizeClientStatus(client.status);

  const rect = event.currentTarget.getBoundingClientRect();
  const menu = document.createElement('div');
  menu.id = 'crm-status-menu';
  menu.className = 'fixed z-[95] bg-black border border-neutral-700 shadow-[0_10px_40px_rgba(0,0,0,0.9)] min-w-[190px]';

  menu.innerHTML = CRM_STATUS_ALL.map((status) => {
    const style = CLIENT_STATUS_STYLE[status] || CLIENT_STATUS_STYLE.NOVO;
    const active = status === current;
    return `
      <button type="button" data-status="${status}"
        class="w-full text-left px-4 py-2.5 text-[10px] font-black uppercase tracking-widest border-b border-neutral-900 last:border-b-0 flex items-center justify-between gap-3 transition-colors ${active ? `${style.bg} ${style.text}` : 'text-neutral-400 hover:bg-neutral-900 hover:text-white'}">
        <span>${escapeHTML(status)}</span>
        ${active ? '<i data-lucide="check" class="w-3.5 h-3.5"></i>' : ''}
      </button>`;
  }).join('');

  document.body.appendChild(menu);

  // Posiciona abaixo do badge, sem sair da tela
  const menuRect = menu.getBoundingClientRect();
  let top = rect.bottom + 4;
  let left = rect.left;
  if (top + menuRect.height > window.innerHeight - 8) top = rect.top - menuRect.height - 4;
  if (left + menuRect.width > window.innerWidth - 8) left = window.innerWidth - menuRect.width - 8;
  menu.style.top = `${Math.max(8, top)}px`;
  menu.style.left = `${Math.max(8, left)}px`;

  menu.querySelectorAll('button[data-status]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      _crmCloseStatusMenu();
      crmSetClientStatus(clientId, btn.dataset.status);
    });
  });

  setTimeout(() => document.addEventListener('click', _crmCloseStatusMenu), 0);
  lucide.createIcons();
}

// Existe venda registrada para este cliente? (mesmo casamento do buildCrmAggregates:
// cliente_id, com fallback por telefone para o legado sem vínculo)
function crmClienteTemVenda(clientId) {
  const client = (state.clientes || []).find((c) => c.id === clientId);
  const fone = client ? digitsOnly(client.telefone) : '';
  return (state.vendas || []).some((v) => (
    v.cliente_id === clientId || (!v.cliente_id && fone && digitsOnly(v.cliente_telefone) === fone)
  ));
}

// opts.skipVenda pula o interceptor de FECHADO (escape "fechar sem registrar venda").
async function crmSetClientStatus(clientId, newStatus, motivo = null, opts = {}) {
  const client = (state.clientes || []).find((c) => c.id === clientId);
  if (!client) return;

  const status = String(newStatus || '').toUpperCase();
  if (!CRM_STATUS_ALL.includes(status)) return;
  if (normalizeClientStatus(client.status) === status) return;

  if (status === 'PERDIDO' && !motivo) {
    openMotivoPerdaModal(clientId);
    return;
  }

  // Simétrico ao PERDIDO: marcar FECHADO sem venda registrada abre o fecha-venda
  // (que já pré-seleciona a última proposta). É o que faltava para a venda existir
  // na plataforma — o status sozinho não vira faturamento nem comissão.
  if (status === 'FECHADO' && !opts.skipVenda && !crmClienteTemVenda(clientId)) {
    openFechaVenda(clientId);
    return;
  }

  // Update otimista + persistência (o trigger do banco loga na timeline)
  const statusAnterior = client.status;
  const motivoAnterior = client.perdido_motivo;
  const proximaEmAnterior = client.proxima_acao_em;
  const proximaNotaAnterior = client.proxima_acao_nota;
  client.status = status;
  if (status === 'PERDIDO') client.perdido_motivo = motivo;
  renderContent();
  if (_crm360ClientId === clientId) renderCrm360();

  const payload = { status };
  if (status === 'PERDIDO') payload.perdido_motivo = motivo;
  // Status terminal encerra o ciclo: a fila do dia não pode cobrar follow-up de
  // cliente ganho ou perdido.
  if (status === 'FECHADO' || status === 'PERDIDO') {
    payload.proxima_acao_em = null;
    payload.proxima_acao_nota = null;
    client.proxima_acao_em = null;
    client.proxima_acao_nota = null;
  }

  const { error } = await supabaseClient.from('clientes').update(payload).eq('id', clientId);
  if (error) {
    console.error('[crm] Falha ao atualizar status.', error);
    // Reverte o otimista: a UI não pode ficar mostrando um status que não persistiu.
    client.status = statusAnterior;
    client.perdido_motivo = motivoAnterior;
    client.proxima_acao_em = proximaEmAnterior;
    client.proxima_acao_nota = proximaNotaAnterior;
    renderContent();
    if (_crm360ClientId === clientId) renderCrm360();
    showToast('Erro ao atualizar o status. Tente novamente.');
    return;
  }
  showToast(`STATUS: ${status}`);
}

// --- Mini-modal de motivo da perda -----------------------------------
function openMotivoPerdaModal(clientId) {
  const existing = document.getElementById('crm-motivo-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'crm-motivo-overlay';
  overlay.className = 'fixed inset-0 z-[96] flex items-center justify-center bg-black/90 backdrop-blur-md p-4';
  overlay.innerHTML = `
    <div class="bg-neutral-900 border-2 border-red-600/50 w-full max-w-sm shadow-[0_0_50px_rgba(220,38,38,0.2)] animate-fade-in-up">
      <div class="flex justify-between items-center p-5 border-b border-neutral-800 bg-black/50">
        <h2 class="text-lg font-black text-red-400 uppercase tracking-tighter">Marcar como perdido</h2>
        <button type="button" onclick="document.getElementById('crm-motivo-overlay').remove()" class="text-neutral-500 hover:text-red-500 transition-colors"><i data-lucide="x" class="w-6 h-6"></i></button>
      </div>
      <div class="p-5 space-y-4">
        <div class="space-y-1">
          <label class="text-[10px] text-red-400/80 font-black uppercase tracking-widest">Motivo da perda</label>
          <select id="crm-motivo-select" class="w-full bg-black border border-neutral-700 focus:border-red-500 px-4 py-3 text-white font-bold uppercase text-xs">
            ${CRM_MOTIVOS_PERDA.map((m) => `<option value="${m}">${m}</option>`).join('')}
          </select>
        </div>
        <div class="space-y-1">
          <label class="text-[10px] text-neutral-500 font-black uppercase tracking-widest">Detalhes (opcional)</label>
          <textarea id="crm-motivo-detalhe" rows="2" class="w-full bg-black border border-neutral-700 focus:border-red-500 px-4 py-3 text-white text-xs" placeholder="Ex.: fechou com concorrente por R$ 2 mil a menos"></textarea>
        </div>
        <button type="button" id="crm-motivo-confirm" class="w-full py-3.5 bg-red-600 hover:bg-red-500 text-white font-black uppercase tracking-widest text-xs transition-colors">Confirmar perda</button>
      </div>
    </div>`;

  document.body.appendChild(overlay);
  lucide.createIcons();

  document.getElementById('crm-motivo-confirm').addEventListener('click', () => {
    const motivoBase = document.getElementById('crm-motivo-select').value;
    const detalhe = document.getElementById('crm-motivo-detalhe').value.trim();
    const motivo = detalhe ? `${motivoBase} — ${detalhe}` : motivoBase;
    overlay.remove();
    crmSetClientStatus(clientId, 'PERDIDO', motivo);
  });
}

// ==========================================
// KANBAN: drag-and-drop (HTML5)
// ==========================================
let _crmDraggingId = null;

function crmDragStart(event, clientId) {
  _crmDraggingId = clientId;
  event.dataTransfer.effectAllowed = 'move';
  try { event.dataTransfer.setData('text/plain', clientId); } catch (_) { /* IE/Edge legado */ }
}

function crmDragOver(event) {
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const col = event.currentTarget;
  col.classList.add('ring-1', 'ring-orange-500/60');
}

function crmDragLeave(event) {
  event.currentTarget.classList.remove('ring-1', 'ring-orange-500/60');
}

function crmDropStatus(event, status) {
  event.preventDefault();
  event.currentTarget.classList.remove('ring-1', 'ring-orange-500/60');
  const clientId = _crmDraggingId || event.dataTransfer.getData('text/plain');
  _crmDraggingId = null;
  if (clientId) crmSetClientStatus(clientId, status);
}

// ==========================================
// PAINEL 360° DO CLIENTE
// ==========================================
let _crm360ClientId = null;
let _crm360Tab = 'timeline';
let _crm360Atividades = [];
let _crm360EngTL = null;         // eventos da engenharia na timeline (timeline-unificada.js)
let _crm360OmDetalhe = null;
let _crm360Cidade = null;        // município re-escolhido na edição
let _crm360ComposerTipo = 'nota';

function _crm360Client() {
  return (state.clientes || []).find((c) => c.id === _crm360ClientId) || null;
}

function ensureCrm360Container() {
  let overlay = document.getElementById('crm360-overlay');
  if (overlay) return overlay;
  overlay = document.createElement('div');
  overlay.id = 'crm360-overlay';
  // Aba full-page (Fase E). Estilos/animação em main.css (.crm360-aba).
  // Fechado = sem .is-open (não usamos mais .hidden).
  overlay.className = 'crm360-aba';
  document.body.appendChild(overlay);
  return overlay;
}

// ESC fecha a aba do CRM 360 (ligado só enquanto a aba está aberta).
// Overlays acima da ficha (fechar venda / compartilhar proposta) têm
// prioridade: ESC fecha ELES, não a ficha por baixo.
function _crm360OnKeydown(event) {
  if (event.key !== 'Escape') return;
  const fv = document.getElementById('fecha-venda-modal');
  if (fv && !fv.classList.contains('hidden')) {
    if (typeof closeFechaVenda === 'function') closeFechaVenda();
    return;
  }
  if (document.getElementById('doc-overlay')) {
    if (typeof fecharDocumentosVenda === 'function') fecharDocumentosVenda();
    return;
  }
  if (document.getElementById('pb-share-overlay')) {
    if (typeof closeProposalSharePanel === 'function') closeProposalSharePanel();
    return;
  }
  closeCrm360();
}

// Devolve o painel do construtor de proposta ao estacionamento (#pb-parking)
// ANTES de qualquer overlay.innerHTML — senão o innerHTML destruiria o painel
// e os listeners dele (busca, form personalizada).
function pbParkEmbeddedPanel() {
  const panel = document.getElementById('pb-embedded-panel');
  const parking = document.getElementById('pb-parking');
  // A tela de orçamento cuida do seu estacionamento. Re-renderizações da
  // ficha (timeline, arquivos, O&M) não devem retirar o painel de lá.
  if (panel && panel.closest('#orcamento-builder-slot')
      && typeof orcamentoAberto === 'function' && orcamentoAberto()) return;
  if (panel && parking && panel.parentElement !== parking) parking.appendChild(panel);
}

// Ficha sempre fresca: a lista da plataforma é carregada no login, então o que
// outro usuário fez depois (proposta nova, venda, mudança de status) não estaria
// no cache. Ao abrir a ficha, busca SÓ aquele cliente + propostas/vendas dele
// (3 consultas pequenas, em paralelo), troca no cache e redesenha a ficha só se
// algo mudou. Falha silenciosa: sem rede, a ficha segue com o que já tinha.
async function crmAtualizarClienteFresco(clientId) {
  if (!clientId || !state.currentUser) return;
  try {
    const qProp = supabaseClient.from('propostas').select('*').eq('cliente_id', clientId);
    const qVend = supabaseClient.from('vendas').select('*').eq('cliente_id', clientId);
    applyOperationalScopeToQuery(qProp);
    applyOperationalScopeToQuery(qVend);
    const [cli, prop, vend, carreg] = await Promise.all([
      supabaseClient.from('clientes').select('*').eq('id', clientId).maybeSingle(),
      qProp,
      qVend,
      window.CarregadorVenda ? CarregadorVenda.buscar(clientId).catch(() => null) : null, // carregador-venda.js
    ]);

    const antes = JSON.stringify(_crm360Snapshot(clientId));
    const porData = (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''));

    if (!cli.error && cli.data) {
      const lista = Array.isArray(state.clientes) ? state.clientes : (state.clientes = []);
      const i = lista.findIndex((c) => c.id === clientId);
      if (i >= 0) lista[i] = { ...lista[i], ...cli.data };
      else lista.unshift(cli.data);
    }
    if (!prop.error) {
      state.propostas = (state.propostas || []).filter((p) => p.cliente_id !== clientId)
        .concat(prop.data || []).sort(porData);
    }
    if (!vend.error) {
      state.vendas = (state.vendas || []).filter((v) => v.cliente_id !== clientId)
        .concat(vend.data || []).sort(porData);
    }

    if (carreg) (state.carregadorVendas = state.carregadorVendas || {})[clientId] = carreg;

    if (_crm360ClientId !== clientId) return;
    if (JSON.stringify(_crm360Snapshot(clientId)) === antes) return;
    // redesenha sem perder a anotação que está sendo escrita
    const ids = ['crm360-composer-text', 'tf-cx-tit', 'tf-cx-det'];
    const v = ids.map((id) => (document.getElementById(id) || {}).value || '');
    renderCrm360();
    ids.forEach((id, k) => { const n = document.getElementById(id); if (n && v[k]) n.value = v[k]; });
  } catch (err) {
    console.warn('[crm360] atualização fresca do cliente falhou (segue com o cache).', err);
  }
}

function _crm360Snapshot(clientId) {
  return {
    c: (state.clientes || []).find((c) => c.id === clientId) || null,
    p: (state.propostas || []).filter((p) => p.cliente_id === clientId),
    v: (state.vendas || []).filter((x) => x.cliente_id === clientId),
    cv: (state.carregadorVendas || {})[clientId] || [],
  };
}

async function openCrm360(clientId, initialTab) {
  let client = (state.clientes || []).find((c) => c.id === clientId);
  if (!client && clientId && state.currentUser) {
    // cliente criado por outra pessoa depois do login: busca antes de desistir
    try {
      const { data } = await supabaseClient.from('clientes').select('*').eq('id', clientId).maybeSingle();
      if (data) {
        if (!Array.isArray(state.clientes)) state.clientes = [];
        state.clientes.unshift(data);
        client = data;
      }
    } catch (_) { /* segue o fluxo antigo */ }
  }
  if (!client) return;

  // Compatibilidade com atalhos antigos: orçamento agora tem tela própria.
  // O wrapper mantém a mesma validação de acesso do construtor.
  if (initialTab === 'nova') {
    openProposalBuilder(clientId);
    return;
  }
  if (typeof orcamentoAberto === 'function' && orcamentoAberto()
      && typeof closeOrcamento === 'function') closeOrcamento();

  _crm360ClientId = clientId;
  _crm360Tab = typeof initialTab === 'string' && initialTab ? initialTab : 'timeline';
  if (state.isParceiro && !FICHA_TABS_PARCEIRO.includes(_crm360Tab)) _crm360Tab = 'timeline';
  _crm360Atividades = [];
  _crm360EngTL = null;
  _crm360OmDetalhe = null;
  _crm360Cidade = null;
  _crm360ComposerTipo = 'nota';

  ensureCrm360Container().classList.add('is-open');
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', _crm360OnKeydown);
  // Arquivos: sempre recarrega ao abrir (URLs assinadas valem 1 h). Marca
  // "carregando" de forma síncrona, antes do primeiro render.
  if (typeof crmArquivosCarregar === 'function') crmArquivosCarregar(clientId);
  renderCrm360();

  // Carregamentos async (dados frescos + timeline + O&M) — re-renderizam ao chegar
  crmAtualizarClienteFresco(clientId);
  crmFetchAtividades(clientId);
  if (state.omFlags && state.omFlags[clientId]) {
    supabaseClient.rpc('get_cliente_om_detalhe', { p_cliente_id: clientId })
      .then(({ data, error }) => {
        if (!error && _crm360ClientId === clientId) {
          _crm360OmDetalhe = data;
          renderCrm360();
        }
      });
  }
}

function closeCrm360() {
  _crm360ClientId = null;
  pbParkEmbeddedPanel();
  const overlay = document.getElementById('crm360-overlay');
  if (overlay) {
    overlay.classList.remove('is-open');
    overlay.dataset.clientId = ''; // reabrir começa do topo
  }
  document.body.style.overflow = '';
  document.removeEventListener('keydown', _crm360OnKeydown);
}

// A timeline da ficha também traz a engenharia (mesma história do card do projeto)
async function crmFetchAtividades(clientId) {
  const [{ data, error }, eng] = await Promise.all([
    supabaseClient
      .from('crm_atividades')
      .select('*')
      .eq('cliente_id', clientId)
      .order('created_at', { ascending: false })
      .limit(120),
    window.TLU ? TLU.engDoCliente(clientId).catch(() => null) : Promise.resolve(null),
  ]);

  if (_crm360ClientId !== clientId) return;
  if (!error) _crm360Atividades = data || [];
  _crm360EngTL = eng;
  if (!error || eng) renderCrm360();
}
// filtro da timeline: redesenha sem perder a anotação que está sendo escrita
if (window.TLU) {
  TLU.aoMudar('ficha', () => {
    const ids = ['crm360-composer-text', 'tf-cx-tit', 'tf-cx-det'];
    const v = ids.map((id) => (document.getElementById(id) || {}).value || '');
    renderCrm360();
    ids.forEach((id, i) => { const n = document.getElementById(id); if (n && v[i]) n.value = v[i]; });
  });
}

function _crm360ClientRows() {
  const client = _crm360Client();
  if (!client) return { propostas: [], vendas: [] };
  const phone = digitsOnly(client.telefone);
  const match = (row) => {
    if (row.cliente_id) return row.cliente_id === client.id;
    const d = digitsOnly(row.cliente_telefone);
    return phone && d && phone === d;
  };
  return {
    propostas: (state.propostas || []).filter(match),
    vendas: (state.vendas || []).filter(match),
  };
}

function renderCrm360() {
  const overlay = ensureCrm360Container();
  // O innerHTML abaixo destruiria o painel embutido do construtor — estaciona antes.
  pbParkEmbeddedPanel();
  const client = _crm360Client();
  if (!client) { closeCrm360(); return; }

  const status = normalizeClientStatus(client.status);
  const statusStyle = CLIENT_STATUS_STYLE[status] || CLIENT_STATUS_STYLE.NOVO;
  const waLink = buildClientWhatsappLink(client);
  const telDigits = digitsOnly(client.telefone);
  const { propostas, vendas } = _crm360ClientRows();
  const omFlag = state.omFlags ? state.omFlags[client.id] : null;
  const initial = String(client.nome || '?').charAt(0).toUpperCase();
  const avatarColor = CLIENT_AVATAR_COLORS[(String(client.nome || 'A').charCodeAt(0) || 0) % CLIENT_AVATAR_COLORS.length];

  const podeProposta = typeof canOperateClientProposalFlow !== 'function' || canOperateClientProposalFlow(client);
  const tabs = [
    { id: 'timeline', label: `TIMELINE`, icon: 'history' },
    { id: 'propostas', label: `PROPOSTAS (${propostas.length})`, icon: 'file-text' },
  ];
  tabs.push({ id: 'vendas', label: `VENDAS (${vendas.length})`, icon: 'trophy' });
  tabs.push({ id: 'financiamento', label: 'FINANC.', icon: 'landmark' });
  // Documentos para a engenharia (crm-arquivos.js). Contador atualizado em crmArqRender.
  if (typeof renderCrmArquivosTab === 'function') {
    tabs.push({ id: 'arquivos', label: `ARQUIVOS <span id="crm360-arq-count">${crmArquivosTabContador(client.id)}</span>`, icon: 'paperclip' });
  }
  if (omFlag) tabs.push({ id: 'om', label: 'O&M', icon: 'wrench' });
  // parceiro: só as abas dele
  if (state.isParceiro) {
    for (let i = tabs.length - 1; i >= 0; i--) if (!FICHA_TABS_PARCEIRO.includes(tabs[i].id)) tabs.splice(i, 1);
  }

  // O innerHTML recria o container rolável: sem isto, cada re-render (timeline
  // e O&M chegam async) jogava a ficha de volta pro topo. Só mantém a rolagem
  // se for o mesmo cliente (closeCrm360 limpa o data-client-id).
  const prevScroll = document.getElementById('crm360-scroll');
  const keepY = prevScroll && overlay.dataset.clientId === String(client.id) ? prevScroll.scrollTop : 0;

  overlay.innerHTML = `
    <!-- Barra Voltar (ocupa o lugar da topbar) -->
    <div class="shrink-0 bg-black/95 backdrop-blur-xl border-b border-neutral-800/60">
      <div class="max-w-[2560px] mx-auto px-4 2xl:px-10 h-16 flex items-center justify-between gap-3">
        <button onclick="closeCrm360()" class="btn btn-ghost"><i data-lucide="arrow-left"></i>Voltar</button>
        <div class="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-neutral-600"><i data-lucide="users" class="w-3.5 h-3.5"></i>Comercial <span class="text-neutral-700">/</span> <span class="text-neutral-400">Cliente</span></div>
        <button onclick="closeCrm360()" title="Fechar" class="p-2.5 border border-neutral-800 bg-black text-neutral-500 hover:text-white hover:border-neutral-600 transition-all"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
    </div>
    <!-- Conteúdo rolável -->
    <div id="crm360-scroll" class="flex-1 overflow-y-auto">
      <div class="max-w-[2560px] mx-auto px-4 2xl:px-10 py-6">

        <!-- HEADER do cliente -->
        <div class="flex flex-wrap items-center gap-4 pb-5 md:pb-6 border-b border-neutral-800">
          <div class="shrink-0 w-14 h-14 rounded-full bg-gradient-to-br ${avatarColor} flex items-center justify-center text-black font-black text-xl ring-2 ring-black select-none">
            ${escapeHTML(initial)}
          </div>
          <div class="flex-1 min-w-[200px]">
            <div class="flex items-center gap-2 flex-wrap">
              <h2 class="text-xl md:text-2xl font-black text-white uppercase tracking-tighter">${escapeHTML(client.nome || 'CLIENTE')}</h2>
              <button onclick="openClientStatusMenu(event, '${client.id}')"
                class="text-[9px] px-2.5 py-1 uppercase font-black tracking-widest border transition-all ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border} hover:brightness-125"
                title="Alterar status">${escapeHTML(status)} ▾</button>
              ${omFlag ? '<span class="text-[8px] px-2 py-0.5 uppercase font-black tracking-widest border bg-blue-500/10 text-blue-400 border-blue-500/30">O&M</span>' : ''}
            </div>
            <p class="text-neutral-500 text-[10px] font-mono lg:font-sans lg:font-semibold lg:text-neutral-400 mt-1">
              ${escapeHTML(client.telefone || '-')} · ${escapeHTML(client.cidade || 'sem cidade')}
              ${Number(client.hsp) > 0 ? ` · ☀ ${client.hsp} HSP` : ''}
              · cadastrado ${formatDate(client.created_at)}
            </p>
            ${status === 'PERDIDO' && client.perdido_motivo ? `<p class="text-red-400/80 text-[10px] font-bold uppercase mt-1">Motivo: ${escapeHTML(client.perdido_motivo)}</p>` : ''}
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            ${waLink ? `<a href="${waLink}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm"><i data-lucide="message-circle"></i> WhatsApp</a>` : ''}
            ${telDigits ? `<a href="tel:+55${telDigits}" class="btn btn-secondary btn-sm"><i data-lucide="phone"></i> Ligar</a>` : ''}
            ${podeProposta ? `<button onclick="openProposalBuilder('${client.id}')" class="btn btn-secondary btn-sm"><i data-lucide="file-plus-2"></i> Nova proposta</button>` : ''}
            ${_crm360DocsAtivo() ? `<button onclick="abrirDocumentosCliente('${client.id}')" title="Gerar contrato e procuração" class="btn btn-secondary btn-sm"><i data-lucide="file-signature"></i> Documentos</button>` : ''}
            <button onclick="openFechaVenda('${client.id}')" class="btn btn-success btn-sm"><i data-lucide="trophy"></i> ${state.isParceiro ? 'Cliente fechou' : 'Venda'}</button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-5">
          <!-- COLUNA ESQUERDA: DADOS EDITÁVEIS (oculta na aba FINANC.,
               cuja vitrine precisa da largura toda) -->
          <div class="${_crm360AbaLarga() ? 'hidden' : ''} lg:col-span-2 p-5 md:p-6 border-b lg:border-b-0 lg:border-r border-neutral-800 space-y-4">
            <p class="text-orange-500 text-[10px] font-black uppercase tracking-[0.3em] flex items-center gap-2"><i data-lucide="user-cog" class="w-3.5 h-3.5"></i> Dados do cliente</p>

            <div id="crm360-dados-card" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              ${crm360Field('Nome', `<input id="crm360-nome" value="${escapeHTML(client.nome || '')}" class="crm360-input uppercase">`, 'sm:col-span-2')}
              ${crm360Field('Telefone', `<input id="crm360-telefone" value="${escapeHTML(client.telefone || '')}" class="crm360-input font-mono">`)}
              ${crm360Field('E-mail', `<input id="crm360-email" type="email" value="${escapeHTML(client.email || '')}" class="crm360-input">`)}
              ${crm360Field('Cidade/UF', `<div class="relative"><input id="crm360-cidade" value="${escapeHTML(client.cidade || '')}" class="crm360-input uppercase" autocomplete="off"></div>`)}
              ${crm360Field('CPF/CNPJ', `<input id="crm360-documento" value="${escapeHTML(client.documento || '')}" class="crm360-input font-mono">`)}
              ${crm360Field('CEP', `<input id="crm360-cep" value="${escapeHTML(client.cep || '')}" class="crm360-input font-mono">`)}
              ${crm360Field('Origem', `<select id="crm360-origem" class="crm360-input uppercase">
                ${clientOrigemOptionsHTML(client.origem)}
              </select>`)}
              ${crm360Field('Endereço', `<input id="crm360-endereco" value="${escapeHTML(client.endereco || '')}" class="crm360-input">`, 'sm:col-span-2')}
              ${crm360Field('Número', `<input id="crm360-numero" value="${escapeHTML(client.numero || '')}" class="crm360-input">`)}
              ${crm360Field('Bairro', `<input id="crm360-bairro" value="${escapeHTML(client.bairro || '')}" class="crm360-input">`)}
              ${crm360Field('Nome da mãe', `<input id="crm360-nome-mae" value="${escapeHTML(client.nome_mae || '')}" class="crm360-input uppercase">`, 'sm:col-span-2')}
              ${crm360Field('Data de nascimento', `<input id="crm360-nascimento" type="date" value="${escapeHTML(client.data_nascimento || '')}" class="crm360-input">`)}
              ${crm360CamposDocumentosHTML(client)}
              ${crm360Field('Observações', `<textarea id="crm360-observacoes" rows="2" class="crm360-input">${escapeHTML(client.observacoes || '')}</textarea>`, 'sm:col-span-2')}
            </div>
            ${crm360RepresentanteHTML(client, false)}
            ${crm360TitularUCHTML(client, false)}

            <div class="pt-3 border-t border-neutral-800/60 space-y-3">
              <p class="text-yellow-500 text-[10px] font-black uppercase tracking-[0.3em] flex items-center gap-2"><i data-lucide="alarm-clock" class="w-3.5 h-3.5"></i> Próxima ação (follow-up)</p>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                ${crm360Field('Quando', `<input id="crm360-proxima-em" type="datetime-local" value="${toLocalDatetimeInputValue(client.proxima_acao_em)}" class="crm360-input font-mono">`)}
                ${crm360Field('O que fazer', `<input id="crm360-proxima-nota" value="${escapeHTML(client.proxima_acao_nota || '')}" class="crm360-input" placeholder="Ex.: ligar para follow-up">`)}
              </div>
            </div>

            <button onclick="crmSaveClient360()" id="crm360-save-btn" class="btn btn-primary btn-lg w-full">
              <i data-lucide="save"></i> Salvar alterações
            </button>
          </div>

          <!-- COLUNA DIREITA: TIMELINE / ABAS -->
          <div class="${_crm360AbaLarga() ? 'lg:col-span-5' : 'lg:col-span-3'} p-5 md:p-6 lg:flex lg:flex-col">
            <div class="flex gap-1 mb-4 flex-wrap">
              ${tabs.map((tab) => `
                <button onclick="crmSet360Tab('${tab.id}')" class="px-3 py-2 text-[9px] font-black uppercase tracking-widest border transition-all flex items-center gap-1.5 ${_crm360Tab === tab.id ? 'bg-orange-600 text-black border-orange-500' : (tab.accent ? 'bg-black text-orange-400 border-orange-500/40 hover:brightness-125' : 'bg-black text-neutral-500 border-neutral-800 hover:text-white')}">
                  <i data-lucide="${tab.icon}" class="w-3 h-3"></i> ${tab.label}
                </button>`).join('')}
            </div>
            <!-- Timeline no desktop: ocupa a coluna até o fim da caixa (altura dada
                 pela coluna de dados ao lado) e só rola por dentro a partir daí. -->
            <div id="crm360-tab-content" class="${_crm360Tab === 'timeline' ? 'lg:flex-1 lg:flex lg:flex-col lg:min-h-0' : ''}">${renderCrm360TabContent(client, propostas, vendas)}</div>
          </div>
        </div>
      </div>
    </div>`;

  // Autocomplete na cidade editável
  if (typeof attachCidadeAutocomplete === 'function') {
    attachCidadeAutocomplete(document.getElementById('crm360-cidade'), (mun) => { _crm360Cidade = mun; });
  }
  const telInput = document.getElementById('crm360-telefone');
  if (telInput) telInput.addEventListener('input', formatarTelefone);
  ligarMascara(document.getElementById('crm360-documento'), 'auto');
  ligarMascara(document.getElementById('crm360-cep'), 'cep');
  crm360LigarReceita();
  crm360LigarCep();
  crm360LigarTitularUC();

  if (_crm360Tab === 'financiamento' && typeof renderFinanciamento === 'function') renderFinanciamento();
  // Selo de margem da precificação interna (só admin; preenchido async).
  if (_crm360Tab === 'propostas' && state.isAdmin && typeof preencherSelosPrecificacao === 'function') preencherSelosPrecificacao();

  lucide.createIcons();
  overlay.dataset.clientId = String(client.id);
  const newScroll = document.getElementById('crm360-scroll');
  if (newScroll && keepY) newScroll.scrollTop = keepY;
}

// Gerar contrato/procuração: só gestor/admin (botão "Documentos").
function _crm360DocsAtivo() {
  return typeof canGerarDocumentos === 'function' && canGerarDocumentos();
}

// Dados pessoais do cliente (RG, estado civil, representante…): qualquer um que
// abre a ficha preenche — o vendedor cadastra, o gestor só gera o contrato.
function crm360CamposDocumentosHTML(client) {
  const opt = (valor, lista) => lista.map(([v, l]) => `<option value="${v}" ${String(valor || '') === v ? 'selected' : ''}>${l}</option>`).join('');
  return `
    ${crm360Field('Complemento', `<input id="crm360-complemento" value="${escapeHTML(client.complemento || '')}" class="crm360-input">`)}
    ${crm360Field('RG', `<input id="crm360-rg" value="${escapeHTML(client.rg || '')}" class="crm360-input font-mono">`, 'crm360-so-pf')}
    ${crm360Field('Órgão emissor', `<input id="crm360-rg-orgao" value="${escapeHTML(client.rg_orgao || '')}" placeholder="SP/SSP" class="crm360-input uppercase">`, 'crm360-so-pf')}
    ${crm360Field('Gênero', `<select id="crm360-genero" class="crm360-input">${opt(client.genero, CRM360_GENEROS)}</select>`, 'crm360-so-pf')}
    ${crm360Field('Estado civil', `<select id="crm360-estado-civil" class="crm360-input">${opt(client.estado_civil, CRM360_ESTADOS_CIVIS)}</select>`, 'crm360-so-pf')}
    ${crm360Field('Nacionalidade', `<input id="crm360-nacionalidade" value="${escapeHTML(client.nacionalidade || '')}" placeholder="BRASILEIRO(A)" class="crm360-input uppercase">`, 'crm360-so-pf')}
    ${crm360Field('Profissão', `<input id="crm360-profissao" value="${escapeHTML(client.profissao || '')}" class="crm360-input uppercase">`, 'crm360-so-pf')}`;
}

const CRM360_GENEROS = [['', '—'], ['M', 'Masculino'], ['F', 'Feminino']];
const CRM360_ESTADOS_CIVIS = [['', '—'], ['solteiro', 'Solteiro(a)'], ['casado', 'Casado(a)'], ['divorciado', 'Divorciado(a)'], ['separado', 'Separado(a) judicialmente'], ['viuvo', 'Viúvo(a)'], ['uniao_estavel', 'União estável']];
// Campos do representante na ficha → chaves de documentos_dados.cliente.representante
// (o terceiro item diz se o valor vai em caixa alta)
const CRM360_REP_CAMPOS = [
  ['nome', 'crm360-rep-nome', true], ['profissao', 'crm360-rep-profissao', true], ['cpf', 'crm360-rep-cpf'],
  ['rg', 'crm360-rep-rg'], ['rg_orgao', 'crm360-rep-rg-orgao', true], ['genero', 'crm360-rep-genero'],
  ['estado_civil', 'crm360-rep-estado-civil'], ['nacionalidade', 'crm360-rep-nacionalidade', true],
];

function _crm360EhCnpj(valor) {
  return digitsOnly(valor).length === 14;
}

// Cliente PJ: quem assina pela empresa. Grava em documentos_dados.cliente.representante,
// o mesmo lugar que o modal de contrato/procuração lê (não precisa digitar de novo lá).
// Só aparece com CNPJ no documento (crm360AjustarTipoPessoa troca na hora).
function crm360RepresentanteHTML(client, v2) {
  const rep = client.documentos_dados?.cliente?.representante || {};
  const opt = (valor, lista) => lista.map(([v, l]) => `<option value="${v}" ${String(valor || '') === v ? 'selected' : ''}>${l}</option>`).join('');
  const txt = (id, k, cls = '', ph = '') => `<input id="${id}" value="${escapeHTML(rep[k] || '')}" ${ph ? `placeholder="${ph}"` : ''} class="crm360-input ${cls}">`;
  const campos = `
    ${crm360Field('Nome completo', txt('crm360-rep-nome', 'nome', 'uppercase'), v2 ? 'span2' : 'sm:col-span-2')}
    ${crm360Field('Cargo / profissão', txt('crm360-rep-profissao', 'profissao', 'uppercase', 'SÓCIO-ADMINISTRADOR'))}
    ${crm360Field('CPF', txt('crm360-rep-cpf', 'cpf', 'font-mono', '000.000.000-00'))}
    ${crm360Field('RG', txt('crm360-rep-rg', 'rg', 'font-mono'))}
    ${crm360Field('Órgão emissor', txt('crm360-rep-rg-orgao', 'rg_orgao', 'uppercase', 'SP/SSP'))}
    ${crm360Field('Gênero', `<select id="crm360-rep-genero" class="crm360-input">${opt(rep.genero, CRM360_GENEROS)}</select>`)}
    ${crm360Field('Estado civil', `<select id="crm360-rep-estado-civil" class="crm360-input">${opt(rep.estado_civil, CRM360_ESTADOS_CIVIS)}</select>`)}
    ${crm360Field('Nacionalidade', txt('crm360-rep-nacionalidade', 'nacionalidade', 'uppercase', 'BRASILEIRO(A)'))}`;
  const pj = _crm360EhCnpj(client.documento);
  return v2
    ? `<div class="v2f-card" id="crm360-rep-card" style="${pj ? '' : 'display:none'}"><h3><i data-lucide="id-card"></i>Representante legal<span class="v2f-h3sub">quem assina pela empresa no contrato</span></h3><div class="v2f-fields v2f-fields4">${campos}</div></div>`
    : `<div id="crm360-rep-card" class="pt-3 border-t border-neutral-800/60 space-y-3" style="${pj ? '' : 'display:none'}">
        <p class="text-orange-500 text-[10px] font-black uppercase tracking-[0.3em] flex items-center gap-2"><i data-lucide="id-card" class="w-3.5 h-3.5"></i> Representante legal (assina pela empresa)</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${campos}</div>
      </div>`;
}

// Titular da conta de luz (UC) quando não é o cliente. Aparece pra todos que editam a ficha
// (franqueado que não abre a tela de contrato/procuração também preenche).
// Grava em documentos_dados.titular — o mesmo lugar que a procuração (documentos.js)
// e a engenharia (eng-v2.js titularUC) leem.
// [chave, id, caixa alta, rótulo na timeline]
const CRM360_TUC_CAMPOS = [
  ['nome', 'crm360-tuc-nome', true, 'titular da UC'], ['cpf', 'crm360-tuc-cpf', false, 'CPF/CNPJ do titular da UC'],
  ['rg', 'crm360-tuc-rg', false, 'RG do titular da UC'], ['rg_orgao', 'crm360-tuc-rg-orgao', true, 'órgão emissor do titular da UC'],
  ['genero', 'crm360-tuc-genero', false, 'gênero do titular da UC'],
];
const CRM360_TUC_REP = [
  ['nome', 'crm360-tuc-rep-nome', true, 'responsável pela empresa titular'], ['cpf', 'crm360-tuc-rep-cpf', false, 'CPF do responsável pela empresa titular'],
  ['profissao', 'crm360-tuc-rep-profissao', true, 'cargo do responsável pela empresa titular'],
];
const CRM360_TUC_END = [
  ['cep', 'crm360-tuc-end-cep'], ['logradouro', 'crm360-tuc-end-logradouro'], ['numero', 'crm360-tuc-end-numero'],
  ['bairro', 'crm360-tuc-end-bairro'], ['complemento', 'crm360-tuc-end-complemento'], ['cidade', 'crm360-tuc-end-cidade', true], ['uf', 'crm360-tuc-end-uf', true],
];

// Endereço do cliente no formato do contrato/procuração (a partir dos dados da ficha)
function _crm360EnderecoCliente(c) {
  const [cidade, ufCidade] = String(c.cidade || '').split('/');
  const o = {
    logradouro: c.endereco, numero: c.numero, complemento: c.complemento, bairro: c.bairro,
    cidade: (cidade || '').trim(), uf: (c.uf || ufCidade || '').trim(), cep: c.cep,
  };
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '').map(([k, v]) => [k, String(v).trim()]));
}

// Titular salvo mora no mesmo endereço do cliente? (sem endereço salvo = sim)
function _crm360TucMesmoEndereco(client, tit) {
  if (tit.endereco_mesmo_cliente != null) return tit.endereco_mesmo_cliente !== false;
  const te = tit.endereco && typeof tit.endereco === 'object' ? tit.endereco : {};
  if (!te.logradouro && !te.cep) return true;
  const n = (v) => String(v || '').trim().toUpperCase();
  const ce = _crm360EnderecoCliente(client);
  return n(te.logradouro) === n(ce.logradouro) && n(te.numero) === n(ce.numero);
}

function crm360TitularUCHTML(client, v2) {
  const tit = client.documentos_dados?.titular || {};
  const on = Boolean(tit.outro_titular);
  const te = tit.endereco && typeof tit.endereco === 'object' ? tit.endereco : {};
  const tr = tit.representante || {};
  const pj = _crm360EhCnpj(tit.cpf);
  const mesmo = _crm360TucMesmoEndereco(client, tit);
  const opt = (valor, lista) => lista.map(([v, l]) => `<option value="${v}" ${String(valor || '') === v ? 'selected' : ''}>${l}</option>`).join('');
  const txt = (id, valor, cls = '', ph = '') => `<input id="${id}" value="${escapeHTML(valor || '')}" ${ph ? `placeholder="${ph}"` : ''} class="crm360-input ${cls}">`;
  const s2 = v2 ? 'span2' : 'sm:col-span-2';
  const grade = v2 ? 'v2f-fields v2f-fields4' : 'grid grid-cols-1 sm:grid-cols-2 gap-3';
  const campos = `
    <div class="${grade}">
      ${crm360Field('Nome do titular', txt('crm360-tuc-nome', tit.nome, 'uppercase'), s2)}
      ${crm360Field('CPF/CNPJ', txt('crm360-tuc-cpf', tit.cpf, 'font-mono'))}
      ${crm360Field('Gênero', `<select id="crm360-tuc-genero" class="crm360-input">${opt(tit.genero, CRM360_GENEROS)}</select>`, 'crm360-tuc-pf')}
      ${crm360Field('RG', txt('crm360-tuc-rg', tit.rg, 'font-mono'), 'crm360-tuc-pf')}
      ${crm360Field('Órgão emissor', txt('crm360-tuc-rg-orgao', tit.rg_orgao, 'uppercase', 'SP/SSP'), 'crm360-tuc-pf')}
      ${crm360Field('Responsável (assina pela empresa)', txt('crm360-tuc-rep-nome', tr.nome, 'uppercase'), `${s2} crm360-tuc-pj`)}
      ${crm360Field('CPF do responsável', txt('crm360-tuc-rep-cpf', tr.cpf, 'font-mono', '000.000.000-00'), 'crm360-tuc-pj')}
      ${crm360Field('Cargo', txt('crm360-tuc-rep-profissao', tr.profissao, 'uppercase', 'SÓCIO(A)'), 'crm360-tuc-pj')}
    </div>
    <label class="crm360-tuc-mesmo"><input id="crm360-tuc-mesmo" type="checkbox" ${mesmo ? 'checked' : ''} onchange="crm360TucAjustar()"> Mesmo endereço do cliente</label>
    <div id="crm360-tuc-end" class="${grade}" style="${mesmo ? 'display:none' : ''}">
      ${crm360Field('CEP', txt('crm360-tuc-end-cep', te.cep, 'font-mono'))}
      ${crm360Field('Endereço', txt('crm360-tuc-end-logradouro', te.logradouro), s2)}
      ${crm360Field('Número', txt('crm360-tuc-end-numero', te.numero))}
      ${crm360Field('Bairro', txt('crm360-tuc-end-bairro', te.bairro))}
      ${crm360Field('Complemento', txt('crm360-tuc-end-complemento', te.complemento))}
      ${crm360Field('Cidade', txt('crm360-tuc-end-cidade', te.cidade, 'uppercase'))}
      ${crm360Field('UF', txt('crm360-tuc-end-uf', te.uf, 'uppercase', 'SP'))}
    </div>
    <p class="crm360-tuc-aviso"><i data-lucide="alert-triangle"></i><span id="crm360-tuc-aviso">${escapeHTML(_crm360TucAvisoTexto(tit.nome))}</span></p>`;
  const chave = `<label class="crm360-tuc-sw" title="Conta de luz em nome de outra pessoa">
      <span id="crm360-tuc-lbl">${on ? 'Outra pessoa' : 'É o próprio cliente'}</span>
      <input id="crm360-tuc-on" type="checkbox" ${on ? 'checked' : ''} onchange="crm360TucAjustar()"><i></i>
    </label>`;
  return v2
    ? `<div class="v2f-card crm360-tuc ${on ? 'on' : ''}" id="crm360-tuc-card">
        <h3><i data-lucide="zap"></i>Titular da conta de luz (UC)<span class="v2f-h3sub">vai na procuração e na engenharia</span>${chave}</h3>
        <div id="crm360-tuc-campos" style="${on ? '' : 'display:none'}">${campos}</div>
      </div>`
    : `<div id="crm360-tuc-card" class="crm360-tuc pt-3 border-t border-neutral-800/60 space-y-3 ${on ? 'on' : ''}">
        <div class="flex items-center justify-between gap-3">
          <p class="text-orange-500 text-[10px] font-black uppercase tracking-[0.3em] flex items-center gap-2"><i data-lucide="zap" class="w-3.5 h-3.5"></i> Titular da conta de luz (UC)</p>
          ${chave}
        </div>
        <div id="crm360-tuc-campos" class="space-y-3" style="${on ? '' : 'display:none'}">${campos}</div>
      </div>`;
}

function _crm360TucAvisoTexto(nome) {
  const n = String(nome || '').trim().toUpperCase();
  return `Procuração sai em nome de ${n || '(preencha o nome do titular)'}. O contrato continua com o cliente.`;
}

// Chave ligada/desligada, CPF ↔ CNPJ do titular e "mesmo endereço" (pós-render e a cada mudança)
function crm360TucAjustar() {
  const el = (id) => document.getElementById(id);
  const chk = el('crm360-tuc-on');
  if (!chk) return;
  const on = chk.checked;
  el('crm360-tuc-card')?.classList.toggle('on', on);
  if (el('crm360-tuc-lbl')) el('crm360-tuc-lbl').textContent = on ? 'Outra pessoa' : 'É o próprio cliente';
  if (el('crm360-tuc-campos')) el('crm360-tuc-campos').style.display = on ? '' : 'none';
  const pj = _crm360EhCnpj(el('crm360-tuc-cpf')?.value);
  document.querySelectorAll('.crm360-tuc-pf').forEach((e) => { e.style.display = pj ? 'none' : ''; });
  document.querySelectorAll('.crm360-tuc-pj').forEach((e) => { e.style.display = pj ? '' : 'none'; });
  if (el('crm360-tuc-end')) el('crm360-tuc-end').style.display = el('crm360-tuc-mesmo')?.checked ? 'none' : '';
  if (el('crm360-tuc-aviso')) el('crm360-tuc-aviso').textContent = _crm360TucAvisoTexto(el('crm360-tuc-nome')?.value);
}

function crm360LigarTitularUC() {
  const el = (id) => document.getElementById(id);
  if (!el('crm360-tuc-on')) return;
  if (typeof ligarMascara === 'function') {
    ligarMascara(el('crm360-tuc-cpf'), 'auto');
    ligarMascara(el('crm360-tuc-rep-cpf'), 'cpf');
    ligarMascara(el('crm360-tuc-end-cep'), 'cep');
  }
  el('crm360-tuc-cpf').addEventListener('input', crm360TucAjustar);
  el('crm360-tuc-nome').addEventListener('input', crm360TucAjustar);
  if (typeof ligarBuscaCep === 'function') {
    ligarBuscaCep(el('crm360-tuc-end-cep'), (r) => {
      const por = (id, v) => { const e = el(id); if (e && v) { e.value = v; e.classList.remove('cnpj-rf-flash'); void e.offsetWidth; e.classList.add('cnpj-rf-flash'); } };
      por('crm360-tuc-end-logradouro', r.rua);
      por('crm360-tuc-end-bairro', r.bairro);
      por('crm360-tuc-end-cidade', String(r.cidade || '').toUpperCase());
      por('crm360-tuc-end-uf', String(r.uf || '').toUpperCase());
      if (r.rua) el('crm360-tuc-end-numero')?.focus();
    });
  }
  crm360TucAjustar();
}

// Lê o cartão do titular para salvar. Devolve { titular, mudancas } ou { erro }.
// `null` quando não há nada a gravar (chave desligada e nunca foi ligada).
function _crm360TucLer(client, payload) {
  const el = (id) => document.getElementById(id);
  if (!el('crm360-tuc-on')) return null;
  const antes = client.documentos_dados?.titular || null;
  const on = el('crm360-tuc-on').checked;
  if (!on && !antes) return null;
  const t0 = antes || {};
  const tit = { tipo_pessoa: 'PF', rg_orgao: 'SP/SSP', ...t0, outro_titular: on };
  const mudancas = [];
  if (Boolean(t0.outro_titular) !== on) mudancas.push({ campo: 'conta de luz em nome de outra pessoa', de: t0.outro_titular ? 'sim' : 'não', para: on ? 'sim' : 'não' });
  if (!on) return { titular: tit, mudancas };

  const rotulo = Object.fromEntries(CRM360_GENEROS.filter(([v]) => v));
  const ler = (lista, alvo, base) => lista.forEach(([k, id, caixaAlta, nome]) => {
    const v = (el(id)?.value || '').trim();
    alvo[k] = caixaAlta ? v.toUpperCase() : v;
    const de = String(base[k] ?? '').trim(), para = alvo[k];
    if (nome && de !== para) mudancas.push({ campo: nome, de: rotulo[de] || de, para: rotulo[para] || para });
  });
  ler(CRM360_TUC_CAMPOS, tit, t0);
  if (!tit.rg_orgao) tit.rg_orgao = t0.rg_orgao || 'SP/SSP'; // mesmo padrão da procuração
  const pj = _crm360EhCnpj(tit.cpf);
  tit.tipo_pessoa = pj ? 'PJ' : 'PF';
  if (tit.cpf && (![11, 14].includes(digitsOnly(tit.cpf).length) || !documentoValido(tit.cpf))) return { erro: 'CPF/CNPJ do titular da UC inválido — confira os números.' };
  if (pj) {
    const tr0 = t0.representante || {};
    tit.representante = { rg_orgao: 'SP/SSP', mesmo_endereco: true, ...tr0 };
    ler(CRM360_TUC_REP, tit.representante, tr0);
    if (tit.representante.cpf && (digitsOnly(tit.representante.cpf).length !== 11 || !documentoValido(tit.representante.cpf))) return { erro: 'CPF do responsável pela empresa titular inválido.' };
  }

  const mesmo = Boolean(el('crm360-tuc-mesmo')?.checked);
  const te0 = t0.endereco && typeof t0.endereco === 'object' ? t0.endereco : {};
  let end;
  if (mesmo) {
    end = _crm360EnderecoCliente({ ...client, ...payload });
  } else {
    end = {};
    CRM360_TUC_END.forEach(([k, id, caixaAlta]) => { const v = (el(id)?.value || '').trim(); end[k] = caixaAlta ? v.toUpperCase() : v; });
  }
  tit.endereco = end;
  tit.endereco_mesmo_cliente = mesmo;
  const fmt = (e) => (typeof docFormatEndereco === 'function' ? docFormatEndereco(e) : [e.logradouro, e.numero, e.bairro, e.cidade].filter(Boolean).join(', '));
  if (Boolean(t0.endereco_mesmo_cliente) !== mesmo && t0.endereco_mesmo_cliente != null) {
    mudancas.push({ campo: 'endereço do titular da UC', de: t0.endereco_mesmo_cliente ? 'mesmo do cliente' : fmt(te0), para: mesmo ? 'mesmo do cliente' : fmt(end) });
  } else if (!mesmo && fmt(te0) !== fmt(end)) {
    mudancas.push({ campo: 'endereço do titular da UC', de: fmt(te0), para: fmt(end) });
  }
  return { titular: tit, mudancas };
}

// CPF ↔ CNPJ: dados pessoais do cliente só valem para PF; na PJ entra o representante.
function crm360AjustarTipoPessoa() {
  const doc = document.getElementById('crm360-documento');
  if (!doc) return;
  const pj = _crm360EhCnpj(doc.value);
  document.querySelectorAll('.crm360-so-pf').forEach((el) => { el.style.display = pj ? 'none' : ''; });
  const rep = document.getElementById('crm360-rep-card');
  if (rep) rep.style.display = pj ? '' : 'none';
}

// Pós-render da aba Dados (ficha antiga e nova): CEP digitado preenche endereço, bairro e cidade.
// CEP novo = endereço novo, então troca o que estiver lá; só não apaga a rua quando o CEP é da cidade toda.
function crm360LigarCep() {
  const el = (id) => document.getElementById(id);
  if (typeof ligarBuscaCep !== 'function') return;
  ligarBuscaCep(el('crm360-cep'), async (r) => {
    const piscar = (e) => { e.classList.remove('cnpj-rf-flash'); void e.offsetWidth; e.classList.add('cnpj-rf-flash'); };
    const por = (id, v) => { const e = el(id); if (e && v) { e.value = v; piscar(e); } };
    por('crm360-endereco', r.rua);
    por('crm360-bairro', r.bairro);
    if (r.cidade && el('crm360-cidade')) {
      if (typeof loadMunicipios === 'function') await loadMunicipios();
      const mun = typeof parseCidadeLivre === 'function' ? parseCidadeLivre(`${r.cidade}/${r.uf}`) : null;
      el('crm360-cidade').value = mun ? `${mun.nome.toUpperCase()}/${mun.uf}` : `${r.cidade}/${r.uf}`.toUpperCase();
      _crm360Cidade = mun;
      cidadeMarcarErro(el('crm360-cidade'), mun ? '' : CIDADE_MSG_LISTA);
      piscar(el('crm360-cidade'));
    }
    if (r.rua && el('crm360-numero')) el('crm360-numero').focus();
    showToast(r.rua ? 'Endereço preenchido pelo CEP. Coloque o número e salve.' : 'CEP da cidade toda: cidade preenchida, rua e bairro à mão.');
  });
}

// Pós-render da aba Dados (ficha antiga e nova): troca PF/PJ e consulta o CNPJ na Receita.
function crm360LigarReceita() {
  const doc = document.getElementById('crm360-documento');
  if (!doc) return;
  doc.addEventListener('input', crm360AjustarTipoPessoa);
  crm360AjustarTipoPessoa();
  if (typeof ligarMascara === 'function') ligarMascara(document.getElementById('crm360-rep-cpf'), 'cpf');
  if (typeof cnpjReceitaLigar !== 'function') return;
  const el = (id) => document.getElementById(id);
  const campo = (rotulo, id, valor, extra = {}) => {
    const input = el(id);
    if (!input || !valor) return null;
    return {
      rotulo, valor, el: input, atual: input.value,
      aplicar: (v) => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); },
      ...extra,
    };
  };
  cnpjReceitaLigar(doc, {
    ancora: () => el('crm360-dados-card'),
    montar: async (r) => {
      // cidade pelo código IBGE (a Receita manda o nome sem acento)
      let mun = null;
      if (r.ibge && typeof loadMunicipios === 'function') {
        const lista = await loadMunicipios();
        mun = lista.find((m) => String(m.ibge) === String(r.ibge)) || null;
      }
      const cidade = mun ? `${mun.nome}/${mun.uf}` : (r.municipio ? `${r.municipio}/${r.uf}` : '');
      const vazio = (id) => !String(el(id)?.value || '').trim();
      return {
        campos: [
          campo('Nome', 'crm360-nome', r.razao_social),
          campo('Endereço', 'crm360-endereco', r.logradouro),
          campo('Número', 'crm360-numero', r.numero),
          campo('Complemento', 'crm360-complemento', r.complemento),
          campo('Bairro', 'crm360-bairro', r.bairro),
          campo('CEP', 'crm360-cep', r.cep),
          campo('Cidade/UF', 'crm360-cidade', cidade, {
            igual: (atual) => Boolean(mun) && typeof normalizeCityText === 'function' && normalizeCityText(String(atual).split('/')[0]) === normalizeCityText(mun.nome),
            aplicar: () => {
              el('crm360-cidade').value = mun ? `${mun.nome.toUpperCase()}/${mun.uf}` : cidade.toUpperCase();
              _crm360Cidade = mun;
              cidadeMarcarErro(el('crm360-cidade'), mun ? '' : CIDADE_MSG_LISTA);
            },
          }),
          // telefone/e-mail da ficha costumam ser os do contato: só vêm marcados se estiverem vazios
          campo('Telefone', 'crm360-telefone', r.telefone, { padrao: vazio('crm360-telefone') }),
          campo('E-mail', 'crm360-email', r.email, { padrao: vazio('crm360-email') }),
        ],
        socios: Boolean(el('crm360-rep-nome')),
        onSocio: (s) => {
          el('crm360-rep-nome').value = s.nome;
          el('crm360-rep-profissao').value = s.cargo_contrato;
          crm360AjustarTipoPessoa();
          ['crm360-rep-nome', 'crm360-rep-profissao'].forEach((id) => {
            const e = el(id);
            e.classList.remove('cnpj-rf-flash'); void e.offsetWidth; e.classList.add('cnpj-rf-flash');
          });
        },
      };
    },
  });
}

function crm360Field(label, inputHTML, extraCls = '') {
  return `
    <div class="space-y-1 ${extraCls}">
      <label class="text-[9px] text-neutral-500 font-black uppercase tracking-widest">${label}</label>
      ${inputHTML}
    </div>`;
}

function crmSet360Tab(tab) {
  if (tab === 'nova') {
    if (_crm360ClientId) openProposalBuilder(_crm360ClientId);
    return;
  }
  if (state.isParceiro && !FICHA_TABS_PARCEIRO.includes(tab)) return;
  _crm360Tab = tab;
  renderCrm360();
}

// Abas que ocupam a largura toda da ficha (a coluna "Dados do cliente" some):
// a vitrine de financiamento precisa de espaço.
function _crm360AbaLarga() {
  return _crm360Tab === 'financiamento';
}

// "· ~520 kWh/mês" da linha da proposta; ajustada aparece marcada, com a calculada no title.
function crmGeracaoTexto(p) {
  const ajustada = Number(p.geracao_ajustada) || 0;
  const calculada = Number(p.geracao_estimada) || 0;
  if (ajustada) {
    const dica = `Ajustada${p.geracao_ajustada_por ? ' por ' + p.geracao_ajustada_por : ''}${calculada ? ` · calculada: ${Math.round(calculada)} kWh/mês` : ''}`;
    return `· <span class="text-orange-400" title="${escapeHTML(dica)}">~${Math.round(ajustada)} kWh/mês (ajustada)</span>`;
  }
  return calculada ? `· ~${Math.round(calculada)} kWh/mês` : '';
}

// "KIT 13 MOD. 620W + INV. HYXIPOWER 6KW" → "13 módulos 620 W + inversor Hyxipower 6 kW".
// Só mexe em nome todo em maiúsculo (o que o orçamento grava); o resto fica como veio.
function crmPropostaTitulo(nome) {
  const s = String(nome || '').trim();
  if (!s) return 'Proposta';
  if (/[a-zà-ú]/.test(s)) return s;
  return s
    .replace(/^KIT\s+/, '')
    .replace(/(\d+)\s*(?:MOD\.?|PN)(?=\s)/g, '$1 módulos')
    .replace(/\bINV\.?\s*H[IÍ]B\.?/g, 'inversor híbrido')
    .replace(/\bINV\.?(?=\s)/g, 'inversor')
    .replace(/\bMICROINVERSOR\b/g, 'microinversor')
    .replace(/\bBATERIAS?\b/g, (b) => b.toLowerCase())
    .replace(/(\d[\d,.]*)\s*KWP\b/g, '$1 kWp')
    .replace(/(\d[\d,.]*)\s*KWH\b/g, '$1 kWh')
    .replace(/(\d[\d,.]*)\s*KW\b/g, '$1 kW')
    .replace(/(\d+)\s*W\b/g, '$1 W')
    .replace(/\b([A-ZÀ-Ú])([A-ZÀ-Ú]+)\b/g, (_, a, b) => a + b.toLowerCase())
    .replace(/\s{2,}/g, ' ');
}

function crmPropostaTipo(p) {
  if (p.custom_config?.tipo === 'produto') return 'Produto';
  if (/H[IÍ]B|BATERIA/i.test(p.kit_nome || '')) return 'Híbrido';
  if (p.proposal_mode === 'PERSONALIZADA' || p.proposal_mode === 'EQUIPAMENTOS') return 'Personalizada';
  return 'Kit promocional';
}

// Copiar link / WhatsApp: os dois marcam a proposta como enviada e redesenham a trilha.
async function crmPropostaEnviar(id, via) {
  const link = linkProposta(id);
  if (via === 'whatsapp') {
    const client = _crm360Client();
    const fone = digitsOnly(client?.telefone || '');
    if (fone.length < 10) { showToast('CLIENTE SEM WHATSAPP CADASTRADO'); return; }
    const nome = String(client?.nome || 'cliente').trim().split(' ')[0];
    const nomeBonito = nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase();
    const produto = (state.propostas || []).find((p) => String(p.id) === String(id))?.custom_config?.tipo === 'produto';
    const msg = encodeURIComponent(`Olá, ${nomeBonito}! Segue a sua proposta ${produto ? '' : 'de energia solar '}da Ágil Solar: ${link}\nQualquer dúvida, é só me chamar por aqui.`);
    window.open(`https://wa.me/55${fone}?text=${msg}`, '_blank', 'noopener');
  } else {
    copiarTextoBlindado(link);
    showToast('LINK DA PROPOSTA COPIADO!');
  }
  await marcarPropostaEnviada(id);
  if (_crm360ClientId && _crm360Tab === 'propostas') renderCrm360();
}

// Gerada → Enviada → Vista → Aceita, com o que aconteceu por último ao lado.
function crmPropostaTrilha(p, st) {
  const passos = [['GERADA', 'Gerada'], ['ENVIADA', 'Enviada'], ['VISTA', 'Vista'], ['ACEITA', 'Aceita']];
  const at = passos.findIndex(([k]) => k === st);
  // vista_em é a PRIMEIRA abertura (registrar_proposta_view não sobrescreve)
  const vezes = Number(p.vista_count) || 1;
  const [ico, info] = st === 'ACEITA' ? ['check', 'Cliente aceitou']
    : st === 'VISTA' ? ['eye', `Cliente abriu ${vezes} ${vezes > 1 ? 'vezes' : 'vez'}${p.vista_em ? ` · 1ª ${crmTimeAgo(p.vista_em)}` : ''}`]
      : st === 'ENVIADA' ? ['send', `Enviada${p.enviada_em ? ' ' + formatDate(p.enviada_em) : ''} · ainda não abriu`]
        : ['clock', 'Ainda não enviada'];
  return `<div class="crm-pa-trilha"><span class="crm-pa-passos">${passos.map(([k, rot], i) =>
    `${i ? `<em class="${i <= at ? 'ok' : ''}"></em>` : ''}<i class="${i <= at ? 'ok ' + k.toLowerCase() : ''}">${rot}</i>`).join('')}</span>
    <span class="crm-pa-info ${st.toLowerCase()}"><i data-lucide="${ico}"></i>${escapeHTML(info)}</span></div>`;
}

// ---------- aparência da campanha (Configurações › Campanhas) ----------
// A proposta é "da campanha" quando tem campanha_id: o banco põe sozinho se saiu de
// um kit da campanha; o admin pode pôr/tirar aqui (o gatilho só deixa o admin mexer).
// Com campanha, o link mostra faixa, contagem, fita, tema e a validade da campanha.
function crmPropostaCampanhaDe(p) {
  if (!p || !p.campanha_id || !window.Campanhas) return null;
  if (Campanhas.ativa && Campanhas.ativa.id === p.campanha_id) return Campanhas.ativa;
  return (Campanhas.lista || []).find((c) => c.id === p.campanha_id) || null;
}

function crmPropostaCampanhaBtn(p) {
  if (!state.isAdmin || !window.Campanhas) return '';
  const tem = crmPropostaCampanhaDe(p);
  const noAr = Campanhas.noAr();
  if (tem) {
    const dica = `Proposta da ${tem.nome} · ${Campanhas.validadeTexto(tem)} Clique para tirar.`;
    return `<button type="button" class="btn btn-secondary btn-sm crm-pa-camp-btn on" title="${escapeHTML(dica)}" aria-pressed="true" onclick="crmPropostaCampanha('${p.id}')">${Campanhas.tagHTML(tem)}<i data-lucide="check"></i></button>`;
  }
  if (p.campanha_id || !noAr) return ''; // campanha que não está na lista ou nenhuma no ar: nada a fazer
  const nome = noAr.etiqueta.charAt(0) + noAr.etiqueta.slice(1).toLowerCase();
  return `<button type="button" class="btn btn-secondary btn-sm crm-pa-camp-btn" title="${escapeHTML(`Pôr a aparência da ${noAr.nome} nesta proposta`)}" aria-pressed="false" onclick="crmPropostaCampanha('${p.id}')"><i data-lucide="sparkles"></i><span class="crm-pa-txt">${escapeHTML(nome)}</span></button>`;
}

function crmPropostaCampanha(propostaId) {
  if (!state.isAdmin || !window.Campanhas) return;
  const p = (state.propostas || []).find((x) => x.id === propostaId);
  if (!p) return;
  const atual = crmPropostaCampanhaDe(p);
  const nova = atual ? null : Campanhas.noAr();
  if (!atual && !nova) { showToast('Nenhuma campanha no ar agora.'); return; }
  const c = atual || nova;
  const fim = new Date(c.fim);
  const fimTxt = `${fim.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${String(fim.getHours()).padStart(2, '0')}h${String(fim.getMinutes()).padStart(2, '0')}`;
  const linhas = atual
    ? [`Tirar a aparência da ${c.nome} desta proposta?`, '',
      '• O cliente volta a ver a proposta normal, sem contagem nem fita.',
      '• A validade volta a ser de 72 h a partir da criação.',
      '• Ela sai da contagem de propostas e vendas da campanha.', '',
      'Vale na hora, inclusive no link que o cliente já tem.']
    : [`Pôr a aparência da ${c.nome} nesta proposta?`, '',
      `• O cliente vê ${((v) => (v.length > 1 ? `${v.slice(0, -1).join(', ')} e ${v[v.length - 1]}` : v[0]))([
        c.contagem !== false ? 'a faixa com a contagem' : 'a faixa da campanha',
        ...(c.fita !== false ? [`a fita "Preço ${c.etiqueta}"`] : []),
        ...((c.cor === 'preto' || c.cor === 'feirao') && c.tema_proposta ? ['a proposta inteira no tema'] : []),
      ])}.`,
      c.validade_fim !== false ? `• A proposta passa a valer até ${fimTxt} (no lugar das 72 h).` : '• A validade continua de 72 h.',
      '• Ela entra na contagem de propostas e vendas da campanha.', '',
      'Vale na hora, inclusive no link que o cliente já tem.'];
  showConfirmModal(linhas.join('\n'), async () => {
    const { error } = await supabaseClient.from('propostas').update({ campanha_id: nova ? nova.id : null }).eq('id', propostaId);
    if (error) { showToast('Não foi possível mudar: ' + error.message); return; }
    p.campanha_id = nova ? nova.id : null;
    // timeline: de → para
    const client = _crm360Client();
    if (client) {
      supabaseClient.from('crm_atividades').insert([{
        cliente_id: client.id, franquia_id: client.franquia_id, autor_email: state.currentUser?.email || 'sistema', tipo: 'proposta',
        descricao: `Aparência da ${c.nome} na proposta ${p.numero || ''}: ${atual ? 'ligada → desligada' : 'desligada → ligada'}`.replace(/\s+:/, ':'),
        meta: { proposta_id: p.id, evento: 'campanha', campanha_id: c.id, de: atual ? c.id : null, para: nova ? nova.id : null },
      }]).then(({ error: e }) => {
        if (e) console.warn('[crm] timeline da campanha', e);
        else if (typeof crmFetchAtividades === 'function') crmFetchAtividades(client.id);
      });
    }
    showToast(atual ? `Aparência da ${c.etiqueta} retirada.` : `Aparência da ${c.etiqueta} ligada.`);
    if (_crm360ClientId && _crm360Tab === 'propostas') renderCrm360();
  }, atual ? 'TIRAR' : 'PÔR APARÊNCIA', false);
}

function crmPropostaCartaoHTML(p, client) {
  const isPersonalizada = p.proposal_mode === 'PERSONALIZADA' || p.proposal_mode === 'EQUIPAMENTOS';
  const preco = (Number(isPersonalizada ? (p.custom_total_price || p.kit_price) : p.kit_price) || 0) + (Number(p.adicionais_total) || 0);
  // Ciclo de vida (GERADA→ENVIADA→VISTA→ACEITA) — helpers do app.js.
  const st = (typeof propostaStatus === 'function') ? propostaStatus(p) : 'GERADA';
  const tipo = crmPropostaTipo(p);
  const kwp = Number(p.kit_power || p.custom_system_power_kwp) || 0;
  const ajustada = Number(p.geracao_ajustada) || 0;
  const geracao = ajustada || Number(p.geracao_estimada) || 0;
  const dicaGer = ajustada
    ? `Ajustada${p.geracao_ajustada_por ? ' por ' + p.geracao_ajustada_por : ''}${p.geracao_estimada ? ` · calculada: ${Math.round(p.geracao_estimada)} kWh/mês` : ''}`
    : '';
  const autor = p.vendedor_email ? crmNomeAutor(p.vendedor_email).split(' ')[0] : '';
  const chip = {
    GERADA: ['file', 'Gerada'], ENVIADA: ['send', 'Enviada'], VISTA: ['eye', 'Cliente abriu'], ACEITA: ['check', 'Aceita'],
  }[st];
  // Enviar ao cliente saiu da tela (poluía o cartão): copiar link / WhatsApp ficam no ⋯ e seguem marcando como enviada
  const interno = [
    ['copy', 'Copiar link', `crmPropostaEnviar('${p.id}', 'link')`],
    ['message-circle', 'Mandar no WhatsApp', `crmPropostaEnviar('${p.id}', 'whatsapp')`],
  ];
  if (state.isAdmin || state.isGestor) interno.push(['calculator', 'Precificação', `openOrcamentoDre('${p.id}')`]);
  if (tipo !== 'Produto' && podeAjustarGeracao() && window.uiV2Geracao) interno.push(['sun', 'Ajustar geração', `uiV2Geracao.abrir('${p.id}')`]);
  if (st === 'ACEITA' && crmPodeGerirVenda(p)) interno.push(['undo-2', 'Desfazer aceite', `crmDesfazerAceite('${p.id}')`, true]);
  // parceiro: avisa a unidade que o cliente fechou esta proposta (parceiro.js)
  if (state.isParceiro && st !== 'ACEITA' && client) interno.push(['trophy', 'Cliente fechou esta', `parceiroAvisarFechamento('${client.id}', '${p.id}')`]);

  const vezes = Number(p.vista_count) || 1;
  const chipCurto = st === 'VISTA' ? `Abriu ${vezes}x` : chip[1];
  const aberta = _crmPaAbertas.has(String(p.id));

  // Recolhido (padrão): nome + potência/valor + status + Abrir. A setinha mostra números, trilha, PDF e ⋯.
  return `
    <div class="crm-pa ${st.toLowerCase()} ${aberta ? 'aberta' : ''}" data-pa="${p.id}">
      <div class="crm-pa-top" onclick="if (!event.target.closest('a, button')) crmPropostaExpandir('${p.id}')">
        <div class="crm-pa-ico ${tipo === 'Híbrido' ? 'hib' : ''}"><i data-lucide="${tipo === 'Híbrido' ? 'battery-charging' : tipo === 'Produto' ? 'package' : 'sun'}"></i></div>
        <div class="crm-pa-tit">
          <b>${(() => { const cp = crmPropostaCampanhaDe(p); return cp ? Campanhas.tagHTML(cp, 'crm-pa-camp-tag') : ''; })()}${escapeHTML(crmPropostaTitulo(p.kit_nome))}</b>
          <small>${tipo} · criada em ${formatDate(p.created_at)}${autor ? ` por ${escapeHTML(autor)}` : ''}</small>
        </div>
        <div class="crm-pa-lado">
          <span class="crm-pa-resumo">${kwp ? kwp.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kWp · ' : ''}<b>${formatCurrency(preco || 0)}</b></span>
          <span class="crm-pa-chip ${st.toLowerCase()}"><i data-lucide="${chip[0]}"></i><span class="crm-pa-chip-full">${chip[1]}</span><span class="crm-pa-chip-curto">${chipCurto}</span></span>
        </div>
        <a href="proposta.html?id=${p.id}" target="_blank" rel="noopener" title="Ver como o cliente vê" class="btn btn-secondary btn-sm crm-pa-abrir"><i data-lucide="external-link"></i><span class="crm-pa-txt">Abrir</span></a>
        <button type="button" class="btn btn-secondary btn-icon crm-pa-seta" title="Ver detalhes" aria-expanded="${aberta}" onclick="crmPropostaExpandir('${p.id}')"><i data-lucide="chevron-down"></i></button>
      </div>
      <div class="crm-pa-corpo">
      <div class="crm-pa-num">
        <div><span>Potência</span><strong>${kwp ? kwp.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kWp' : '—'}</strong></div>
        <div><span>Geração ${ajustada ? `<em title="${escapeHTML(dicaGer)}">ajustada</em>` : ''}</span><strong>${geracao ? `~${Math.round(geracao).toLocaleString('pt-BR')} kWh/mês` : '—'}</strong></div>
        <div class="val"><span>Valor ${state.isAdmin ? `<span data-prec-selo="${p.id}"></span>` : ''}</span><strong>${formatCurrency(preco || 0)}</strong></div>
      </div>
      <div class="crm-pa-pe">
        ${crmPropostaTrilha(p, st)}
        <div class="crm-pa-acoes">
          ${crmPropostaCampanhaBtn(p)}
          <!-- proposta-pdf.html só lê (não registra visualização/VISTA como proposta.html) -->
          <a href="proposta-pdf.html?id=${p.id}" target="_blank" rel="noopener" title="Baixar PDF" class="btn btn-secondary btn-sm"><i data-lucide="file-down"></i><span class="crm-pa-txt">PDF</span></a>
          ${crmMenuHTML(interno)}
        </div>
      </div>
      </div>
    </div>`;
}

// Quais cartões estão abertos: sobrevive ao redesenho da ficha (ex.: depois de ajustar geração)
const _crmPaAbertas = new Set();
function crmPropostaExpandir(id) {
  const k = String(id);
  const aberta = !_crmPaAbertas.has(k);
  if (aberta) _crmPaAbertas.add(k); else _crmPaAbertas.delete(k);
  const el = document.querySelector(`.crm-pa[data-pa="${CSS.escape(k)}"]`);
  if (!el) return;
  el.classList.toggle('aberta', aberta);
  el.querySelector('.crm-pa-seta')?.setAttribute('aria-expanded', String(aberta));
}

function renderCrm360TabContent(client, propostas, vendas) {
  // Projetos na engenharia + envio (eng-v2.js).
  if (_crm360Tab === 'engenharia' && typeof renderEngFichaTab === 'function') {
    return renderEngFichaTab(client);
  }

  // Vitrine de bancos/financiadoras (renderFinanciamento preenche no pós-render).
  if (_crm360Tab === 'financiamento') {
    return '<div id="pb-section-financiamento"></div>';
  }

  if (_crm360Tab === 'propostas') {
    const podeProposta = typeof canOperateClientProposalFlow !== 'function' || canOperateClientProposalFlow(client);
    const novaBtn = podeProposta
      ? `<button onclick="openProposalBuilder('${client.id}')" class="btn btn-primary btn-sm"><i data-lucide="file-plus-2"></i> Nova proposta</button>`
      : '';

    // venda do carregador: produto à parte, com proposta própria (carregador-venda.js)
    const CV = window.CarregadorVenda || null;
    const carBtn = CV ? CV.botao(client) : '';
    const carHTML = CV ? CV.propostasHTML(client.id) : '';

    if (propostas.length === 0 && carHTML) {
      return `<div class="crm-pa-cab"><div><h3>Propostas do cliente</h3></div><div class="cvd-cab">${carBtn}${novaBtn}</div></div>${carHTML}`;
    }
    if (propostas.length === 0) {
      return `
        <div class="py-14 text-center border border-dashed border-neutral-800/60 bg-neutral-950/40">
          <i data-lucide="file-clock" class="w-10 h-10 mx-auto mb-3 opacity-30"></i>
          <p class="text-neutral-600 font-bold uppercase tracking-widest text-xs ${novaBtn ? 'mb-4' : ''}">Nenhuma proposta para este cliente</p>
          <div class="cvd-vazio">${novaBtn}${carBtn}</div>
        </div>`;
    }

    const n = propostas.length;
    return `
      <div class="crm-pa-cab">
        <div><h3>Propostas do cliente</h3><small>${n} proposta${n > 1 ? 's' : ''}${n > 1 ? ' · a mais nova fica em cima' : ''}</small></div>
        ${carBtn ? `<div class="cvd-cab">${carBtn}${novaBtn}</div>` : novaBtn}
      </div>
      ${propostas.map((p) => crmPropostaCartaoHTML(p, client)).join('')}${carHTML}`;
  }

  // Pós-venda (vendas-andamento.js): pagamento → monitoramento de cada venda
  if (_crm360Tab === 'posvenda') {
    if (vendas.length === 0 || !window.vendasAndamento) return crm360Empty('route', 'O pós-venda aparece depois que a venda é registrada');
    return window.vendasAndamento.abaHTML(vendas);
  }

  // Registrar venda direto na aba, como o "Nova proposta" na aba Propostas
  // (abre o mesmo modal do troféu do topo da ficha).
  if (_crm360Tab === 'vendas') {
    const podeVenda = typeof canOperateClientProposalFlow !== 'function' || canOperateClientProposalFlow(client);
    const novaBtn = podeVenda
      ? `<button onclick="openFechaVenda('${client.id}')" class="btn btn-primary btn-sm"><i data-lucide="trophy"></i> Registrar venda</button>`
      : '';

    const carHTML = window.CarregadorVenda ? CarregadorVenda.vendasHTML(client.id) : '';
    if (vendas.length === 0 && carHTML) {
      return `${novaBtn ? `<div class="flex justify-end mb-2">${novaBtn}</div>` : ''}${carHTML}`;
    }
    if (vendas.length === 0) {
      return `
        <div class="py-14 text-center border border-dashed border-neutral-800/60 bg-neutral-950/40">
          <i data-lucide="trophy" class="w-10 h-10 mx-auto mb-3 opacity-30"></i>
          <p class="text-neutral-600 font-bold uppercase tracking-widest text-xs ${novaBtn ? 'mb-4' : ''}">Nenhuma venda fechada ainda</p>
          ${novaBtn}
        </div>`;
    }
    return `
      ${novaBtn ? `<div class="flex justify-end mb-2">${novaBtn}</div>` : ''}
      <div class="space-y-2">${vendas.map(crmVendaCardHTML).join('')}</div>${carHTML}`;
  }

  if (_crm360Tab === 'arquivos' && typeof renderCrmArquivosTab === 'function') {
    return renderCrmArquivosTab(client);
  }

  if (_crm360Tab === 'om') {
    const om = _crm360OmDetalhe;
    if (!om) return crm360Empty('loader-2', 'Carregando dados de O&M...');
    const sistemas = Array.isArray(om.sistemas) ? om.sistemas : [];
    const propostasOm = Array.isArray(om.propostas_om) ? om.propostas_om : [];
    return `
      <div class="space-y-4">
        <div class="grid grid-cols-3 gap-2">
          <div class="border border-neutral-800 bg-black/40 p-3 text-center"><p class="text-2xl font-black text-blue-400">${sistemas.length}</p><p class="text-[8px] text-neutral-500 font-black uppercase tracking-widest">Sistemas</p></div>
          <div class="border border-neutral-800 bg-black/40 p-3 text-center"><p class="text-2xl font-black text-orange-400">${Number(om.ordens) || 0}</p><p class="text-[8px] text-neutral-500 font-black uppercase tracking-widest">Ordens</p></div>
          <div class="border border-neutral-800 bg-black/40 p-3 text-center"><p class="text-2xl font-black text-yellow-400">${propostasOm.length}</p><p class="text-[8px] text-neutral-500 font-black uppercase tracking-widest">Propostas O&M</p></div>
        </div>
        ${sistemas.length > 0 ? `<div class="space-y-2">${sistemas.map((s) => `
          <div class="border border-neutral-800 bg-black/40 p-3.5">
            <p class="text-white font-black text-xs uppercase">${escapeHTML(s.apelido || 'Sistema')} ${s.potencia_kwp ? `· ${s.potencia_kwp} kWp` : ''}</p>
            <p class="text-neutral-600 text-[10px] font-mono lg:font-sans lg:font-semibold lg:text-neutral-400 mt-0.5">${escapeHTML([s.marca_modulos, s.marca_inversor, s.tipo_telhado].filter(Boolean).join(' · ') || '-')}</p>
          </div>`).join('')}</div>` : ''}
        ${propostasOm.length > 0 ? `<div class="space-y-2">${propostasOm.map((p) => `
          <div class="border border-neutral-800 bg-black/40 p-3 flex items-center gap-3">
            <div class="flex-1"><p class="text-white font-bold text-[11px] uppercase">${escapeHTML(p.tipo_servico || '-')} ${p.numero ? `· ${escapeHTML(p.numero)}` : ''}</p>
            <p class="text-neutral-600 text-[9px] font-mono lg:font-sans lg:font-semibold lg:text-neutral-400">${formatDate(p.created_at)} · ${escapeHTML(p.status || '')}</p></div>
            <span class="text-green-400 font-black text-xs">${formatCurrency(Number(p.valor_final) || 0)}</span>
          </div>`).join('')}</div>` : ''}
      </div>`;
  }

  // TIMELINE (padrão): atividades + propostas + vendas + engenharia mescladas
  // (timeline-unificada.js: a mesma história que o card do projeto mostra)
  const eng = _crm360EngTL;
  const atividades = eng && window.TLU ? TLU.semEspelho(_crm360Atividades, eng.projetos.map((p) => p.id)) : _crm360Atividades;
  const eventos = [];
  // tarefas (tarefas.js): os passos de cada uma viram um cartão só
  const tfTl = window.tarefasTimeline ? tarefasTimeline.agrupar(atividades, client.id) : null;
  if (tfTl) eventos.push(...tfTl.cartoes);
  (tfTl ? tfTl.resto : atividades).forEach((a) => eventos.push({ id: a.id, tipo: a.tipo, data: a.created_at, autor: a.autor_email, descricao: a.descricao, meta: a.meta, origem: window.TLU ? TLU.origemCrm(a) : 'com' }));
  propostas.forEach((p) => {
    const kit = p.kit_nome || 'personalizada';
    eventos.push({ tipo: 'proposta', data: p.created_at, autor: p.vendedor_email, descricao: `Proposta gerada: ${kit}`, origem: 'com' });
    if (p.enviada_em) eventos.push({ tipo: 'proposta_enviada', data: p.enviada_em, autor: p.vendedor_email, descricao: `Proposta enviada ao cliente: ${kit}`, origem: 'com' });
    // vista_em = primeira abertura do link pelo cliente
    if (p.vista_em) eventos.push({ tipo: 'proposta_vista', data: p.vista_em, descricao: `Cliente abriu a proposta: ${kit}${Number(p.vista_count) > 1 ? ` (${p.vista_count} visualizações)` : ''}`, origem: 'com' });
  });
  vendas.forEach((v) => eventos.push({ tipo: 'venda', data: v.created_at, autor: v.vendedor_email, descricao: `Venda fechada: ${v.kit_nome || ''} (${formatCurrency(v.kit_price || 0)})`, origem: 'com' }));
  if (eng && window.EV && EV.textoEvento) {
    const varios = eng.projetos.length > 1;
    const num = Object.fromEntries(eng.projetos.map((p) => [p.id, 'P-' + String(p.numero || 0).padStart(4, '0')]));
    eng.eventos.forEach((e) => eventos.push({
      id: 'eng-' + e.id, eng: e, data: e.created_at, autorNome: e.autor_nome, meta: e.meta, interno: e.interno,
      descricao: (varios ? num[e.projeto_id] + ' · ' : '') + EV.textoEvento(e),
      origem: TLU.origemEng(e), tecnico: TLU.tecnicoEng(e),
    }));
  }
  eventos.sort((a, b) => new Date(b.data) - new Date(a.data));
  const filtro = window.TLU ? TLU.filtrar('ficha', client.id, eventos) : { lista: eventos, barra: '' };

  // "Tarefa" na caixa só com a tabela de tarefas no ar (tarefas.js)
  const comTarefa = Boolean(window.tarefasTimeline && tarefasTimeline.pronta());
  if (_crm360ComposerTipo === 'tarefa' && !comTarefa) _crm360ComposerTipo = 'nota';
  // "Visita técnica" = a vistoria do cartão em Dados (ui-v2-ficha.js), mesma gravação
  const comVistoria = Boolean(window.uiV2Vistoria && uiV2Vistoria.caixaHTML && CRM_ATIVIDADE_META.vistoria);
  if (_crm360ComposerTipo === 'vistoria' && !comVistoria) _crm360ComposerTipo = 'nota';
  const ehTarefa = _crm360ComposerTipo === 'tarefa';
  const ehVistoria = _crm360ComposerTipo === 'vistoria';
  const composer = `
    <div class="border border-neutral-800 bg-black/40 p-3.5 mb-4">
      <div class="flex gap-1 mb-2 flex-wrap">
        ${['nota', 'ligacao', 'whatsapp', 'visita', ...(comVistoria ? ['vistoria'] : []), ...(comTarefa ? ['tarefa'] : [])].map((tipo) => {
          const meta = CRM_ATIVIDADE_META[tipo];
          const active = _crm360ComposerTipo === tipo;
          const label = tipo === 'vistoria' ? 'Visita técnica' : meta.label;
          return `<button onclick="crmSetComposerTipo('${tipo}')" class="px-2.5 py-1.5 text-[8px] font-black uppercase tracking-widest border flex items-center gap-1 transition-all ${active ? 'bg-orange-600 text-black border-orange-500' : 'bg-black text-neutral-500 border-neutral-800 hover:text-white'}"><i data-lucide="${meta.icon}" class="w-3 h-3"></i> ${label}</button>`;
        }).join('')}
      </div>
      ${ehTarefa ? tarefasTimeline.caixaHTML(client) : ehVistoria ? uiV2Vistoria.caixaHTML(client) : `
      ${window.crmContatos ? crmContatos.composerHTML(_crm360ComposerTipo) : ''}
      <div class="flex gap-2">
        <input id="crm360-composer-text" placeholder="${window.crmContatos && crmContatos.ehContato(_crm360ComposerTipo) ? 'Como foi? (opcional)' : `Registrar ${CRM_ATIVIDADE_META[_crm360ComposerTipo].label.toLowerCase()}...`}" class="crm360-input flex-1" onkeydown="if(event.key==='Enter'){event.preventDefault();crmSubmitAtividade();}">
        <button onclick="crmSubmitAtividade()" class="px-4 bg-orange-600 hover:bg-orange-500 text-black font-black uppercase tracking-widest text-[10px] transition-colors">OK</button>
      </div>
      ${typeof crmMencaoDicaHTML === 'function' ? crmMencaoDicaHTML() : ''}`}
    </div>`;

  if (eventos.length === 0) return composer + crm360Empty('history', 'Sem atividades ainda — registre a primeira acima');

  // Celular: lista com altura fixa (420px). Desktop: a lista preenche o espaço
  // que sobra na coluna (absolute dentro do flex-1, pra não esticar a caixa).
  return composer + filtro.barra + `
    <div class="crm360-tl-wrap relative lg:flex-1 lg:min-h-[420px]">
    <div class="crm360-tl-lista space-y-0 max-h-[420px] overflow-y-auto pr-1 lg:max-h-none lg:absolute lg:inset-0 custom-scrollbar">
      ${filtro.lista.map((ev) => {
        if (ev.tarefaCard) return tarefasTimeline.cartaoHTML(ev);
        const { icon, color, texto } = ev.eng ? crmEventoEngTL(ev) : crmAtividadeTL(ev);
        const autor = ev.eng ? ev.autorNome : (ev.autor ? crmNomeAutor(ev.autor) : '');
        return `
          <div class="flex gap-3 py-2.5 border-b border-neutral-900 last:border-b-0 ${ev.interno ? 'tlu-int' : ''}"${ev.id ? ` id="crm-ev-${escapeHTML(String(ev.id))}"` : ''}>
            <div class="shrink-0 w-7 h-7 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center ${color}">
              <i data-lucide="${icon}" class="w-3.5 h-3.5"></i>
            </div>
            <div class="flex-1 min-w-0">
              <p class="text-neutral-300 text-[11px] leading-snug">${typeof crmMencaoTextoHTML === 'function' ? crmMencaoTextoHTML(texto, ev.meta) : escapeHTML(texto)}</p>
              <p class="text-neutral-600 text-[9px] font-mono lg:font-sans lg:font-semibold lg:text-neutral-400 mt-0.5">${window.TLU ? TLU.tagHTML(ev.origem, ev.interno) : ''}${formatDate(ev.data)} · ${crmTimeAgo(ev.data)}${autor ? ` · ${escapeHTML(autor)}` : ''}${typeof crmMencaoAvisouHTML === 'function' ? crmMencaoAvisouHTML(ev.meta) : ''}</p>
            </div>
          </div>`;
      }).join('') || '<p class="tlu-vazio">Nada aqui com esse filtro.</p>'}
    </div>
    </div>`;
}

// Ícone e texto de uma atividade do comercial (ficha e card da engenharia)
function crmAtividadeTL(ev) {
  const criado = ev.tipo === 'cadastro' && ev.meta?.evento === 'criado';
  const meta = criado ? CRM_ATIVIDADE_META.cadastro_criado : (CRM_ATIVIDADE_META[ev.tipo] || CRM_ATIVIDADE_META.nota);
  let texto = ev.descricao || '';
  if (ev.tipo === 'status' && ev.meta) {
    texto = `Status: ${ev.meta.de || '—'} → ${ev.meta.para || '—'}${ev.meta.motivo ? ` (${ev.meta.motivo})` : ''}`;
  }
  // Nascimento do card (gravado pelo trigger trg_clientes_log_criado)
  if (criado) {
    const origem = typeof clientOrigemLabel === 'function' ? clientOrigemLabel(ev.meta.origem) : '';
    texto = `Cliente cadastrado${origem && origem !== 'NÃO INFORMADO' ? ` · origem ${origem}` : ''}`;
  }
  // contato (ligação/WhatsApp/visita): "3º contato · Ligação · Não atendeu — obs" (crm-contatos.js)
  const textoContato = window.crmContatos ? crmContatos.textoTimeline(ev) : null;
  if (textoContato) texto = textoContato;
  if (!texto) texto = meta.label;
  return { icon: meta.icon, color: meta.color, texto: crmTrocaEmailPorNome(texto) };
}

// Evento da engenharia na ficha (ícone e cor como no card do projeto)
function crmEventoEngTL(ev) {
  const tom = window.EV && EV.tomEvento ? EV.tomEvento(ev.eng) : { t: 'info', i: 'hard-hat' };
  const cor = { ok: 'text-green-400', bad: 'text-red-400', at: 'text-orange-400', os: 'text-purple-400', gray: 'text-neutral-400' }[tom.t] || 'text-blue-400';
  return { icon: tom.i, color: cor, texto: ev.descricao };
}

// ==========================================
// CARD DA VENDA (ficha) — pagamento, observações, excluir; desfazer aceite
// Excluir e desfazer rodam em RPC (venda_excluir / proposta_desfazer_aceite),
// que acertam proposta, cliente e timeline de uma vez. Vendedor só edita as
// observações das próprias vendas (garantido também por trigger no banco).
// ==========================================
const VENDA_FORMAS_PAGAMENTO = [
  ['avista', 'À vista (PIX / transferência)'],
  ['cartao', 'Cartão de crédito'],
  ['boleto', 'Boleto parcelado'],
  ['financiamento', 'Financiamento'],
  ['entrada_financiamento', 'Entrada + financiamento'],
  ['outra', 'Outra'],
];
let _crmVendaEditando = null;

function crmPodeGerirVenda(row) {
  if (state.isAdmin) return true;
  return Boolean(state.isGestor && row && (!row.franquia_id || row.franquia_id === state.franquiaId));
}
function crmPodeEditarObsVenda(v) {
  if (crmPodeGerirVenda(v)) return true;
  const email = String(state.currentUser?.email || '').toLowerCase();
  return Boolean(email && String(v.vendedor_email || '').toLowerCase() === email);
}

// Menu de "três pontinhos": itens = [[ícone, rótulo, onclick, perigo?]]
function crmMenuHTML(itens) {
  return `<div class="crm-menu">
    <button type="button" class="btn btn-secondary btn-icon" title="Mais ações" onclick="crmMenuToggle(event, this)"><i data-lucide="more-vertical"></i></button>
    <div class="crm-menu-pop">${itens.map(([ic, label, fn, perigo]) => `<button type="button" class="${perigo ? 'perigo' : ''}" onclick="crmMenuFechar(); ${fn}">${ic ? `<i data-lucide="${ic}"></i>` : ''}${label}</button>`).join('')}</div>
  </div>`;
}
function crmMenuToggle(ev, btn) {
  ev.stopPropagation();
  const pop = btn.nextElementSibling;
  const aberto = pop.classList.contains('on');
  crmMenuFechar();
  if (!aberto) {
    pop.classList.add('on');
    setTimeout(() => document.addEventListener('click', crmMenuFechar, { once: true }), 0);
  }
}
function crmMenuFechar() {
  document.querySelectorAll('.crm-menu-pop.on').forEach((m) => m.classList.remove('on'));
}

function crmVendaCardHTML(v) {
  const podeObs = crmPodeEditarObsVenda(v);
  const podeGerir = crmPodeGerirVenda(v);
  const forma = (VENDA_FORMAS_PAGAMENTO.find(([k]) => k === v.forma_pagamento) || [])[1] || '';
  const temInfo = Boolean(forma || v.pagamento_detalhes || v.observacoes);
  const vendedor = String(v.vendedor_nome || '').split(' ')[0];
  const resumo = typeof vendaKitResumo === 'function' ? vendaKitResumo(v) : null;
  const equip = resumo ? resumo.equipamentos : [];
  const itens = [];
  if (state.podeEditarKitVenda) itens.push(['package', 'Editar kit', `crmVendaKitEditar('${v.id}')`]);
  if (podeObs) itens.push(['pencil', 'Editar pagamento e observações', `crmVendaEditar('${v.id}')`]);
  if (podeGerir) itens.push(['trash-2', 'Excluir venda', `crmVendaExcluir('${v.id}')`, true]);
  const seloKit = resumo && resumo.kitEditado
    ? `<span class="crm-kit-selo" title="${escapeHTML(`Kit editado${v.kit_editado_por ? ' por ' + crmNomeAutor(v.kit_editado_por) : ''}${v.kit_editado_em ? ' em ' + formatDate(v.kit_editado_em) : ''}`)}"><i data-lucide="pencil"></i>kit editado</span>`
    : '';

  let det = '';
  if (_crmVendaKitEditando === v.id && state.podeEditarKitVenda) {
    det = crmVendaKitFormHTML(v);
  } else if (_crmVendaEditando === v.id) {
    det = `<div class="crm-venda-form">
        <div class="space-y-1"><label>Forma de pagamento</label>
          <select id="crmv-forma" class="crm360-input"><option value="">—</option>${VENDA_FORMAS_PAGAMENTO.map(([k, l]) => `<option value="${k}" ${v.forma_pagamento === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="space-y-1"><label>Detalhes do pagamento</label>
          <input id="crmv-detalhes" class="crm360-input" maxlength="300" value="${escapeHTML(v.pagamento_detalhes || '')}" placeholder="Banco, parcelas, entrada, vencimento..."></div>
        <div class="space-y-1 full"><label>Observações</label>
          <textarea id="crmv-obs" class="crm360-input" rows="4" maxlength="4000" placeholder="Qualquer informação importante sobre esta venda">${escapeHTML(v.observacoes || '')}</textarea></div>
      </div>
      <div class="crm-venda-acts">
        <button type="button" class="btn btn-secondary btn-sm" onclick="crmVendaCancelar()">Cancelar</button>
        <button type="button" id="crmv-salvar" class="btn btn-primary btn-sm" onclick="crmVendaSalvar('${v.id}')"><i data-lucide="check"></i> Salvar</button>
      </div>`;
  } else if (temInfo) {
    const quando = v.obs_atualizado_em ? (typeof crmTimeAgo === 'function' ? crmTimeAgo(v.obs_atualizado_em) : formatDate(v.obs_atualizado_em)) : '';
    det = `${forma || v.pagamento_detalhes ? `<div class="crm-venda-pay">
          ${forma ? `<span class="chip"><i data-lucide="landmark"></i>${escapeHTML(forma)}</span>` : ''}
          ${v.pagamento_detalhes ? `<span class="chip o">${escapeHTML(v.pagamento_detalhes)}</span>` : ''}
        </div>` : ''}
      ${v.observacoes ? `<div class="crm-venda-obs">${escapeHTML(v.observacoes)}</div>` : ''}
      <div class="crm-venda-rodape">
        ${v.obs_atualizado_por ? `<span>Editado por ${escapeHTML(crmNomeAutor(v.obs_atualizado_por))}${quando ? ' · ' + escapeHTML(quando) : ''}</span>` : '<span></span>'}
        ${podeObs ? `<button type="button" class="btn btn-secondary btn-sm" onclick="crmVendaEditar('${v.id}')"><i data-lucide="pencil"></i> Editar</button>` : ''}
      </div>`;
  } else if (podeObs) {
    det = `<button type="button" class="crm-venda-add" onclick="crmVendaEditar('${v.id}')"><i data-lucide="plus"></i> Adicionar forma de pagamento e observações</button>`;
  }

  return `
    <div class="crm-venda">
      <div class="crm-venda-h">
        <div class="t">
          <p class="text-white font-black text-xs uppercase">${escapeHTML(v.kit_nome || 'Venda')}${seloKit}</p>
          <p class="text-neutral-600 text-[10px] font-mono lg:font-sans lg:font-semibold lg:text-neutral-400 mt-0.5">${formatDate(v.created_at)}${Number(v.kit_power) > 0 ? ` · ${escapeHTML(String(v.kit_power))} kWp` : ''}${vendedor ? ' · vendedor ' + escapeHTML(vendedor) : ''}</p>
          ${equip.length ? `<div class="crm-venda-pay crm-venda-equip">${equip.map((e) => `<span class="chip" title="${escapeHTML(e.titulo)}"><i data-lucide="${e.tipo === 'modulo' ? 'solar-panel' : 'cpu'}"></i>${e.qtd}× ${e.tipo === 'modulo' ? 'Módulo' : 'Inversor'} ${escapeHTML(e.label)}</span>`).join('')}</div>` : ''}
        </div>
        <div class="crm-venda-acoes">
        <span class="text-green-400 font-black text-sm">${formatCurrency(v.kit_price || 0)}</span>
        ${typeof canGerarDocumentos === 'function' && canGerarDocumentos()
          ? `<button onclick="abrirDocumentosVenda('${v.id}')" title="Gerar contrato e procuração" class="btn btn-secondary btn-sm"><i data-lucide="file-signature"></i> Documentos</button>`
          : ''}
        ${itens.length ? crmMenuHTML(itens) : ''}
        </div>
      </div>
      ${det ? `<div class="crm-venda-det">${det}</div>` : ''}
    </div>`;
}

function crmNomeAutor(email) {
  const e = String(email || '').toLowerCase();
  if (e && e === String(state.currentUser?.email || '').toLowerCase()) return 'você';
  if (typeof dashVendedorNome === 'function') { const n = dashVendedorNome(email); if (n) return n; }
  return email;
}

// ---- Editar kit da venda (só quem tem pode_editar_kit_venda) ----
// Rascunho: { nome, kwp, modulos:[{qtd,marca,modelo,potencia_wp}], inversores:[{qtd,marca,modelo,potencia_kw}] }
let _crmVendaKitEditando = null;
let _crmKitRasc = null;

function _crmKitNum(s) {
  const n = Number(String(s ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}
function _crmKitKwpAuto(modulos) {
  const t = (modulos || []).reduce((s, m) => s + (_crmKitNum(m.qtd) || 0) * (_crmKitNum(m.potencia_wp) || 0), 0) / 1000;
  return t ? Math.round(t * 100) / 100 : null;
}
function _crmKitTexto(lista, potKey, un) {
  return (lista || []).filter((x) => _crmKitNum(x.qtd) && (x.marca || x.modelo))
    .map((x) => `${_crmKitNum(x.qtd)}× ${[x.marca, x.modelo].filter(Boolean).join(' ')}${_crmKitNum(x[potKey]) ? ' ' + String(_crmKitNum(x[potKey])).replace('.', ',') + un : ''}`)
    .join(' + ');
}

function crmVendaKitEditar(id) {
  const v = (state.vendas || []).find((x) => x.id === id);
  if (!v || !state.podeEditarKitVenda) return;
  const k = typeof vendaKitParaEditar === 'function' ? vendaKitParaEditar(v) : { modulos: [], inversores: [] };
  if (!k.modulos.length) k.modulos.push({ qtd: '', marca: '', modelo: '', potencia_wp: '' });
  if (!k.inversores.length) k.inversores.push({ qtd: '', marca: '', modelo: '', potencia_kw: '' });
  _crmKitRasc = { nome: v.kit_nome || '', kwp: v.kit_power != null ? String(v.kit_power).replace('.', ',') : '', ...k };
  _crmVendaEditando = null;
  _crmVendaKitEditando = id;
  renderCrm360();
  document.getElementById('crmk-nome')?.focus();
}
function crmVendaKitCancelar() {
  _crmVendaKitEditando = null;
  _crmKitRasc = null;
  renderCrm360();
}
function crmKitCampo(grupo, i, campo, valor) {
  if (!_crmKitRasc) return;
  if (grupo) { if (_crmKitRasc[grupo]?.[i]) _crmKitRasc[grupo][i][campo] = valor; }
  else _crmKitRasc[campo] = valor;
  if (grupo === 'modulos') {
    const d = document.getElementById('crmk-kwp-dica');
    const a = _crmKitKwpAuto(_crmKitRasc.modulos);
    if (d) d.textContent = a ? `pelos módulos: ${String(a).replace('.', ',')} kWp` : '';
  }
}
function crmKitMais(grupo) {
  if (!_crmKitRasc) return;
  _crmKitRasc[grupo].push(grupo === 'modulos' ? { qtd: '', marca: '', modelo: '', potencia_wp: '' } : { qtd: '', marca: '', modelo: '', potencia_kw: '' });
  renderCrm360();
}
function crmKitTirar(grupo, i) {
  if (!_crmKitRasc || _crmKitRasc[grupo].length < 2) return;
  _crmKitRasc[grupo].splice(i, 1);
  renderCrm360();
}

function crmVendaKitFormHTML(v) {
  const k = _crmKitRasc || { nome: '', kwp: '', modulos: [], inversores: [] };
  const val = (x) => escapeHTML(x == null ? '' : String(x));
  const linha = (grupo, x, i, n) => {
    const mod = grupo === 'modulos';
    const pk = mod ? 'potencia_wp' : 'potencia_kw';
    return `<div class="crm-kit-linha">
        <div><label>Qtd</label><input type="number" min="1" step="1" inputmode="numeric" class="crm360-input" value="${val(x.qtd)}" oninput="crmKitCampo('${grupo}',${i},'qtd',this.value)"></div>
        <div><label>Marca</label><input class="crm360-input" maxlength="60" value="${val(x.marca)}" oninput="crmKitCampo('${grupo}',${i},'marca',this.value)"></div>
        <div class="f-modelo"><label>Modelo</label><input class="crm360-input" maxlength="120" value="${val(x.modelo)}" oninput="crmKitCampo('${grupo}',${i},'modelo',this.value)"></div>
        <div class="f-pot"><label>${mod ? 'Potência (W)' : 'Potência (kW)'}</label><input class="crm360-input" inputmode="decimal" maxlength="10" value="${val(x[pk])}" oninput="crmKitCampo('${grupo}',${i},'${pk}',this.value)"></div>
        <button type="button" class="crm-kit-x" title="Tirar" ${n < 2 ? 'disabled' : ''} onclick="crmKitTirar('${grupo}',${i})"><i data-lucide="x"></i></button>
      </div>`;
  };
  const auto = _crmKitKwpAuto(k.modulos);
  return `<div class="crm-kit-form">
      <div class="crm-kit-cab"><h4>Kit da venda</h4><span class="so-admin"><i data-lucide="shield"></i>só você</span></div>
      <div class="crm-kit-topo">
        <div><label>Nome do kit</label><input id="crmk-nome" class="crm360-input" maxlength="200" value="${val(k.nome)}" oninput="crmKitCampo(null,0,'nome',this.value)"></div>
        <div><label>Potência (kWp)</label><input id="crmk-kwp" class="crm360-input" inputmode="decimal" maxlength="10" value="${val(k.kwp)}" oninput="crmKitCampo(null,0,'kwp',this.value)">
          <div class="dica" id="crmk-kwp-dica">${auto ? `pelos módulos: ${String(auto).replace('.', ',')} kWp` : ''}</div></div>
      </div>
      <div class="crm-kit-grupo"><div class="gt"><i data-lucide="solar-panel"></i>Módulos</div>
        ${k.modulos.map((m, i) => linha('modulos', m, i, k.modulos.length)).join('')}
        <button type="button" class="crm-kit-mais" onclick="crmKitMais('modulos')"><i data-lucide="plus"></i>Outro módulo</button>
      </div>
      <div class="crm-kit-grupo"><div class="gt"><i data-lucide="cpu"></i>Inversores</div>
        ${k.inversores.map((x, i) => linha('inversores', x, i, k.inversores.length)).join('')}
        <button type="button" class="crm-kit-mais" onclick="crmKitMais('inversores')"><i data-lucide="plus"></i>Outro inversor</button>
      </div>
      <div class="crm-kit-aviso"><i data-lucide="info"></i><div>O <b>valor da venda (${formatCurrency(v.kit_price || 0)}) não muda</b>. A proposta e o PDF ficam como foram enviados. O card da venda, a aba Vendas e a Jornada passam a mostrar este kit. Fica na timeline o que era e o que ficou.</div></div>
    </div>
    <div class="crm-venda-acts">
      ${v.kit_equipamentos ? `<button type="button" class="crm-kit-voltar" onclick="crmVendaKitVoltar('${v.id}')">Voltar ao kit da proposta</button>` : ''}
      <button type="button" class="btn btn-secondary btn-sm" onclick="crmVendaKitCancelar()">Cancelar</button>
      <button type="button" id="crmk-salvar" class="btn btn-primary btn-sm" onclick="crmVendaKitSalvar('${v.id}')"><i data-lucide="check"></i> Salvar kit</button>
    </div>`;
}

// Grava e registra na timeline (de → para). voltar = tira o kit editado (volta a valer o da proposta).
async function _crmVendaKitGravar(v, payload, depois) {
  const antes = typeof vendaKitParaEditar === 'function' ? vendaKitParaEditar(v) : { modulos: [], inversores: [] };
  const btn = document.getElementById('crmk-salvar');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i data-lucide="loader-2" class="animate-spin"></i> Salvando...'; lucide.createIcons(); }
  const { data, error } = await supabaseClient.from('vendas').update(payload).eq('id', v.id)
    .select('kit_nome, kit_power, kit_equipamentos, kit_editado_por, kit_editado_em').single();
  if (error) {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="check"></i> Salvar kit'; lucide.createIcons(); }
    showToast('Não foi possível salvar o kit: ' + error.message);
    return;
  }
  const kwpTxt = (n) => (n != null && n !== '' ? String(n).replace('.', ',') + ' kWp' : '');
  const antesV = { ...v };
  Object.assign(v, data);
  const depoisK = typeof vendaKitParaEditar === 'function' ? vendaKitParaEditar(v) : { modulos: [], inversores: [] };
  const mudancas = [
    ['nome do kit', antesV.kit_nome, v.kit_nome],
    ['potência', kwpTxt(antesV.kit_power), kwpTxt(v.kit_power)],
    ['módulos', _crmKitTexto(antes.modulos, 'potencia_wp', 'W'), _crmKitTexto(depoisK.modulos, 'potencia_wp', 'W')],
    ['inversores', _crmKitTexto(antes.inversores, 'potencia_kw', ' kW'), _crmKitTexto(depoisK.inversores, 'potencia_kw', ' kW')],
  ].filter(([, de, para]) => String(de || '').trim() !== String(para || '').trim())
    .map(([campo, de, para]) => ({ campo, de: de || '', para: para || '' }));
  _crmVendaKitEditando = null;
  _crmKitRasc = null;
  if (v.cliente_id && mudancas.length) {
    const { error: errTl } = await supabaseClient.from('crm_atividades').insert([{
      cliente_id: v.cliente_id,
      franquia_id: v.franquia_id || state.franquiaId,
      autor_email: state.currentUser?.email || 'sistema',
      tipo: 'venda',
      descricao: `${depois} · ${crmDeParaTexto(mudancas)}`,
      meta: { acao: 'venda_kit', venda_id: v.id, mudancas },
    }]);
    if (errTl) console.warn('[crmVendaKit] Salvo, mas falhou ao registrar na timeline.', errTl);
    if (_crm360ClientId === v.cliente_id) crmFetchAtividades(v.cliente_id);
  }
  showToast(mudancas.length ? 'Kit da venda atualizado.' : 'Nada mudou no kit.');
  if (typeof renderContent === 'function') renderContent();
  renderCrm360();
}

async function crmVendaKitSalvar(id) {
  const v = (state.vendas || []).find((x) => x.id === id);
  const k = _crmKitRasc;
  if (!v || !k) return;
  const limpa = (lista, pk) => lista
    .map((x) => ({ qtd: Math.round(_crmKitNum(x.qtd) || 0), marca: String(x.marca || '').trim(), modelo: String(x.modelo || '').trim(), [pk]: _crmKitNum(x[pk]) }))
    .filter((x) => x.qtd > 0 && (x.marca || x.modelo));
  const modulos = limpa(k.modulos, 'potencia_wp');
  const inversores = limpa(k.inversores, 'potencia_kw');
  if (!modulos.length && !inversores.length) { showToast('Informe pelo menos um módulo ou inversor, com quantidade.'); return; }
  const kwp = _crmKitNum(k.kwp) ?? _crmKitKwpAuto(modulos) ?? v.kit_power ?? null;
  await _crmVendaKitGravar(v, {
    kit_nome: String(k.nome || '').trim() || v.kit_nome || null,
    kit_power: kwp,
    kit_equipamentos: { modulos, inversores },
  }, 'Kit da venda alterado');
}

function crmVendaKitVoltar(id) {
  const v = (state.vendas || []).find((x) => x.id === id);
  if (!v) return;
  const prop = v.proposta_id ? (state.propostas || []).find((p) => p.id === v.proposta_id) : null;
  showConfirmModal('Voltar ao kit da proposta?\n\nO card da venda volta a mostrar os equipamentos da proposta' + (prop ? ', com o nome e a potência dela' : '') + '. Fica registrado na timeline.', async () => {
    const payload = { kit_equipamentos: null };
    if (prop) {
      if (prop.kit_nome) payload.kit_nome = prop.kit_nome;
      const kwp = Number(prop.kit_power || prop.custom_system_power_kwp) || null;
      if (kwp) payload.kit_power = kwp;
    }
    await _crmVendaKitGravar(v, payload, 'Kit da venda voltou ao da proposta');
  }, 'VOLTAR AO KIT DA PROPOSTA');
}

function crmVendaEditar(id) {
  _crmVendaKitEditando = null;
  _crmVendaEditando = id;
  renderCrm360();
  const el = document.getElementById('crmv-forma');
  if (el) el.focus();
}
function crmVendaCancelar() {
  _crmVendaEditando = null;
  renderCrm360();
}

async function crmVendaSalvar(id) {
  const v = (state.vendas || []).find((x) => x.id === id);
  if (!v) return;
  const payload = {
    forma_pagamento: document.getElementById('crmv-forma')?.value || null,
    pagamento_detalhes: (document.getElementById('crmv-detalhes')?.value || '').trim() || null,
    observacoes: (document.getElementById('crmv-obs')?.value || '').trim() || null,
  };
  const btn = document.getElementById('crmv-salvar');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i data-lucide="loader-2" class="animate-spin"></i> Salvando...'; lucide.createIcons(); }
  const { data, error } = await supabaseClient.from('vendas').update(payload).eq('id', id)
    .select('forma_pagamento, pagamento_detalhes, observacoes, obs_atualizado_por, obs_atualizado_em').single();
  if (error) {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="check"></i> Salvar'; lucide.createIcons(); }
    showToast('Não foi possível salvar: ' + error.message);
    return;
  }
  // antes x depois, para a timeline mostrar o que mudou de fato
  const formaNome = (k) => (VENDA_FORMAS_PAGAMENTO.find(([x]) => x === k) || [])[1] || k || '';
  const mudancas = [
    ['forma de pagamento', formaNome(v.forma_pagamento), formaNome(payload.forma_pagamento)],
    ['detalhes do pagamento', v.pagamento_detalhes, payload.pagamento_detalhes],
    ['observações', v.observacoes, payload.observacoes],
  ].filter(([, de, para]) => String(de || '').trim() !== String(para || '').trim())
    .map(([campo, de, para]) => ({ campo, de: de || '', para: para || '' }));
  Object.assign(v, data);
  _crmVendaEditando = null;
  if (v.cliente_id && mudancas.length) {
    const { error: errTl } = await supabaseClient.from('crm_atividades').insert([{
      cliente_id: v.cliente_id,
      franquia_id: v.franquia_id || state.franquiaId,
      autor_email: state.currentUser?.email || 'sistema',
      tipo: 'venda',
      descricao: `Venda alterada · ${crmDeParaTexto(mudancas)}`,
      meta: { acao: 'venda_obs', venda_id: v.id, mudancas },
    }]);
    if (errTl) console.warn('[crmVendaSalvar] Salvo, mas falhou ao registrar na timeline.', errTl);
    if (_crm360ClientId === v.cliente_id) crmFetchAtividades(v.cliente_id);
  }
  showToast('Venda atualizada.');
  renderCrm360();
}

// Aplica no estado local o que a RPC mudou (venda sumiu, proposta/cliente voltaram de etapa).
function _crmAplicarReversao(r, vendaIds) {
  if (vendaIds && vendaIds.length) state.vendas = (state.vendas || []).filter((x) => !vendaIds.includes(x.id));
  if (r?.proposta_id && r.proposta_status) {
    const prop = (state.propostas || []).find((x) => x.id === r.proposta_id);
    if (prop) prop.status = r.proposta_status;
  }
  if (r?.cliente_id && r.cliente_status) {
    const cli = (state.clientes || []).find((x) => x.id === r.cliente_id);
    if (cli) cli.status = r.cliente_status;
  }
  if (r?.cliente_id && _crm360ClientId === r.cliente_id) crmFetchAtividades(r.cliente_id);
  if (typeof renderContent === 'function') renderContent();
  if (_crm360ClientId) renderCrm360();
}

const _crmEtapaNome = { VISTA: 'Vista', ENVIADA: 'Enviada', GERADA: 'Gerada' };
function _crmEtapaSemAceite(p) { return p?.vista_em ? 'VISTA' : p?.enviada_em ? 'ENVIADA' : 'GERADA'; }

function crmVendaExcluir(id) {
  const v = (state.vendas || []).find((x) => x.id === id);
  if (!v) return;
  const outrasDoCliente = (state.vendas || []).some((x) => x.id !== id && x.cliente_id && x.cliente_id === v.cliente_id);
  const prop = v.proposta_id ? (state.propostas || []).find((x) => x.id === v.proposta_id) : null;
  const linhas = [
    `Excluir a venda ${v.kit_nome || ''} · ${formatCurrency(v.kit_price || 0)}? Não dá pra desfazer.`,
    '',
    '• a venda sai do total do mês, do ranking e da Rede',
    outrasDoCliente ? '• o cliente continua Fechado (tem outra venda)' : '• o cliente volta para Proposta enviada',
    prop && propostaStatus(prop) === 'ACEITA' ? `• a proposta volta de Aceita para ${_crmEtapaNome[_crmEtapaSemAceite(prop)]}` : null,
    '• o Financeiro dela sai junto (título, o que foi recebido e a comissão); comissão já paga fica',
    '• fica registrado na timeline quem excluiu',
  ].filter((l) => l !== null);
  showConfirmModal(linhas.join('\n'), async () => {
    const { data, error } = await supabaseClient.rpc('venda_excluir', { p_venda_id: id });
    if (error) { showToast('Não foi possível excluir: ' + error.message); return; }
    _crmVendaEditando = null;
    _crmAplicarReversao(data, [id]);
    showToast('Venda excluída.');
  }, 'EXCLUIR VENDA');
}

function crmDesfazerAceite(propostaId) {
  const p = (state.propostas || []).find((x) => x.id === propostaId);
  if (!p) return;
  const vendasLigadas = (state.vendas || []).filter((x) => x.proposta_id === propostaId);
  const etapa = _crmEtapaNome[_crmEtapaSemAceite(p)];
  const linhas = [
    `Desfazer o aceite da proposta ${p.numero ? p.numero + ' · ' : ''}${formatCurrency(propostaPreco(p))}?`,
    '',
    `• ela volta para ${etapa}`,
    vendasLigadas.length
      ? `• a venda ligada a ela (${vendasLigadas.map((x) => formatCurrency(x.kit_price || 0)).join(', ')}) será EXCLUÍDA`
      : '• não tem venda ligada a ela, então nada mais muda',
    vendasLigadas.length ? '• o Financeiro dela sai junto (título, o que foi recebido e a comissão); comissão já paga fica' : null,
    '• fica registrado na timeline',
  ].filter((l) => l !== null);
  showConfirmModal(linhas.join('\n'), async () => {
    const { data, error } = await supabaseClient.rpc('proposta_desfazer_aceite', { p_proposta_id: propostaId });
    if (error) { showToast('Não foi possível desfazer: ' + error.message); return; }
    _crmAplicarReversao(data, vendasLigadas.map((x) => x.id));
    showToast(`Aceite desfeito. Proposta voltou para ${_crmEtapaNome[data?.proposta_status] || etapa}.`);
  }, 'DESFAZER ACEITE', !!vendasLigadas.length);
}

function crm360Empty(icon, message) {
  return `
    <div class="py-14 text-center border border-dashed border-neutral-800/60 bg-neutral-950/40">
      <i data-lucide="${icon}" class="w-10 h-10 mx-auto mb-3 text-neutral-700"></i>
      <p class="text-neutral-600 font-bold uppercase tracking-widest text-[10px]">${message}</p>
    </div>`;
}

function crmSetComposerTipo(tipo) {
  _crm360ComposerTipo = tipo;
  if (window.crmContatos) crmContatos.resetComposer();
  renderCrm360();
  if (tipo === 'vistoria') return; // a caixa abre nos botões de situação
  const input = document.getElementById(tipo === 'tarefa' ? 'tf-cx-tit' : 'crm360-composer-text');
  if (input) input.focus();
}

async function crmSubmitAtividade() {
  const client = _crm360Client();
  // tarefa: quem grava é o tarefa_salvar (tarefas.js), que já leva para a timeline
  if (client && _crm360ComposerTipo === 'tarefa' && window.tarefasTimeline) return tarefasTimeline.enviar(client);
  if (client && _crm360ComposerTipo === 'vistoria' && window.uiV2Vistoria) return uiV2Vistoria.salvar(client.id, 'v2t');
  const input = document.getElementById('crm360-composer-text');
  if (!client || !input) return;

  // ligação/WhatsApp/visita contam como contato: pedem o resultado, texto é opcional
  if (window.crmContatos && crmContatos.ehContato(_crm360ComposerTipo)) {
    return crmContatos.submitComposer(client, input, _crm360ComposerTipo);
  }

  const texto = input.value.trim();
  if (!texto) { showToast('Escreva algo para registrar.'); return; }

  // @menções (crm-mencao.js): o banco avisa quem foi marcado
  const mencao = typeof crmMencaoColher === 'function' ? crmMencaoColher(client.id, texto) : null;
  const { error } = await supabaseClient.from('crm_atividades').insert([{
    cliente_id: client.id,
    franquia_id: client.franquia_id,
    autor_email: state.currentUser?.email || 'sistema',
    tipo: _crm360ComposerTipo,
    descricao: texto,
    ...(mencao ? { meta: mencao } : {}),
  }]);

  if (error) {
    console.error('[crm] Falha ao registrar atividade.', error);
    showToast('Erro ao registrar a atividade.');
    return;
  }

  input.value = '';
  if (typeof crmMencaoLimpar === 'function') crmMencaoLimpar(client.id);
  const avisados = mencao ? mencao.mencionados_nomes.map((n) => n.split(' ')[0]).join(', ') : '';
  showToast(avisados ? `Atividade registrada · ${avisados} vai receber o aviso` : 'Atividade registrada!');
  crmFetchAtividades(client.id);
  if (state.crmLastAtividade) state.crmLastAtividade[client.id] = { last_at: new Date().toISOString(), last_tipo: _crm360ComposerTipo };
}

// Campos do cadastro que entram no registro da timeline (rótulo legível)
const CRM_CAMPOS_CADASTRO = {
  nome: 'nome', nome_mae: 'nome da mãe', data_nascimento: 'data de nascimento', telefone: 'telefone', email: 'e-mail', cidade: 'cidade', documento: 'CPF/CNPJ',
  cep: 'CEP', endereco: 'endereço', numero: 'número', complemento: 'complemento', bairro: 'bairro',
  origem: 'origem', observacoes: 'observações', rg: 'RG', rg_orgao: 'órgão emissor', genero: 'gênero',
  estado_civil: 'estado civil', nacionalidade: 'nacionalidade', profissao: 'profissão',
};

// O que mudou no cadastro, com o valor de antes e o de agora
// ([{ campo, de, para }]); vai para a timeline para dar para ver o que era.
function crmMudancasCadastro(antes, depois) {
  // origem vazia é salva como CLIENT_ORIGEM_VAZIA — não conta como alteração
  const vazia = typeof CLIENT_ORIGEM_VAZIA !== 'undefined' ? CLIENT_ORIGEM_VAZIA : null;
  const norm = (v) => { const s = String(v ?? '').trim(); return s === vazia ? '' : s; };
  const legivel = (k, v) => {
    const s = norm(v);
    if (k === 'data_nascimento' && /^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split('-').reverse().join('/');
    if (k === 'origem' && s) {
      const o = typeof CLIENT_ORIGENS !== 'undefined' ? CLIENT_ORIGENS.find((x) => x.v === s) : null;
      const t = (o ? o.l : s).toLocaleLowerCase('pt-BR');
      return t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1);
    }
    return s;
  };
  return Object.keys(CRM_CAMPOS_CADASTRO)
    .filter((k) => k in depois && norm(antes[k]) !== norm(depois[k]))
    .map((k) => ({ campo: CRM_CAMPOS_CADASTRO[k], de: legivel(k, antes[k]), para: legivel(k, depois[k]) }));
}

// Timeline: quem fez aparece pelo nome (não "cadusposito"), e e-mails da equipe
// no texto ("distribuído para fulano@gmail.com") viram o nome cadastrado.
// E-mail de cliente não está em state.vendedorNomes, então continua igual.
function crmNomeAutor(email) {
  const e = String(email || '').trim();
  if (!e.includes('@')) return e;
  return typeof dashVendedorNome === 'function' ? dashVendedorNome(e) : e.split('@')[0];
}
function crmTrocaEmailPorNome(texto) {
  const nomes = state.vendedorNomes || {};
  return String(texto || '').replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (e) => {
    const n = nomes[e.toLowerCase()];
    return n && String(n).trim() ? String(n).trim() : e;
  });
}

// "10/10 14:30"
function crmDataHora(iso) {
  return iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '';
}

// "nome: JOSE → JOSÉ DA SILVA · telefone: vazio → (16) 99999-0000"
function crmDeParaTexto(mudancas) {
  const curto = (s) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return !t ? 'vazio' : t.length > 80 ? `${t.slice(0, 77)}...` : t; };
  return mudancas.map((m) => `${m.campo}: ${curto(m.de)} → ${curto(m.para)}`).join(' · ');
}

async function crmSaveClient360() {
  const client = _crm360Client();
  if (!client) return;

  const btn = document.getElementById('crm360-save-btn');
  if (btn) btn.innerText = 'SALVANDO...';

  const cidadeTexto = document.getElementById('crm360-cidade').value.trim();
  // Cidade alterada só entra se for da lista. Quem não mexeu nela salva o resto
  // normalmente, mesmo com cidade antiga fora do padrão (ex.: lead do Meta).
  let mun = _crm360Cidade || (typeof parseCidadeLivre === 'function' ? parseCidadeLivre(cidadeTexto) : null);
  if (!mun && cidadeTexto && cidadeTexto.toUpperCase() !== String(client.cidade || '').trim().toUpperCase()) {
    mun = await cidadeExigirDaLista(document.getElementById('crm360-cidade'), null);
    if (!mun) { if (btn) btn.innerText = 'SALVAR ALTERAÇÕES'; return; }
  }
  const cidadeMudou = mun && mun.ibge !== client.cidade_ibge;

  const proximaEmRaw = document.getElementById('crm360-proxima-em').value;
  const proximaEm = proximaEmRaw ? new Date(proximaEmRaw).toISOString() : null;
  const proximaNota = document.getElementById('crm360-proxima-nota').value.trim() || null;
  // Compara no mesmo formato do input (hora local, precisão de minuto) —
  // senão todo salvamento "muda" o follow-up e re-loga na timeline.
  const proximaMudou = proximaEmRaw !== toLocalDatetimeInputValue(client.proxima_acao_em);

  const payload = {
    nome: document.getElementById('crm360-nome').value.toUpperCase().trim(),
    nome_mae: document.getElementById('crm360-nome-mae')?.value.toUpperCase().trim() || null,
    data_nascimento: document.getElementById('crm360-nascimento')?.value || null,
    telefone: document.getElementById('crm360-telefone').value.trim(),
    email: document.getElementById('crm360-email').value.trim() || null,
    documento: document.getElementById('crm360-documento').value.trim() || null,
    cep: document.getElementById('crm360-cep').value.trim() || null,
    endereco: document.getElementById('crm360-endereco').value.trim() || null,
    numero: document.getElementById('crm360-numero').value.trim() || null,
    bairro: document.getElementById('crm360-bairro').value.trim() || null,
    origem: document.getElementById('crm360-origem').value || CLIENT_ORIGEM_VAZIA,
    observacoes: document.getElementById('crm360-observacoes').value.trim() || null,
    proxima_acao_em: proximaEm,
    proxima_acao_nota: proximaNota,
  };
  if (document.getElementById('crm360-rg')) {
    const v = (id) => document.getElementById(id).value.trim() || null;
    Object.assign(payload, {
      complemento: v('crm360-complemento'),
      rg: v('crm360-rg'),
      rg_orgao: v('crm360-rg-orgao')?.toUpperCase() || null,
      genero: v('crm360-genero'),
      estado_civil: v('crm360-estado-civil'),
      nacionalidade: v('crm360-nacionalidade')?.toUpperCase() || null,
      profissao: v('crm360-profissao')?.toUpperCase() || null,
    });
  }

  if (!payload.nome) { showToast('Nome é obrigatório.'); if (btn) btn.innerText = 'SALVAR ALTERAÇÕES'; return; }
  if (digitsOnly(payload.telefone).length < 10) { showToast('Telefone com DDD é obrigatório.'); if (btn) btn.innerText = 'SALVAR ALTERAÇÕES'; return; }
  if (!documentoValido(payload.documento)) { showToast('CPF/CNPJ inválido — confira os números.'); if (btn) btn.innerText = 'SALVAR ALTERAÇÕES'; return; }
  if (!cidadeTexto) { showToast('Cidade é obrigatória.'); if (btn) btn.innerText = 'SALVAR ALTERAÇÕES'; return; }

  // Representante do cliente PJ → rascunho do contrato (documentos_dados.cliente.representante)
  const ddAntes = client.documentos_dados || null;
  const tipoDoc = { 11: 'PF', 14: 'PJ' }[digitsOnly(payload.documento).length];
  const repMudancas = [];
  let dd = null;
  if (tipoDoc === 'PJ' && document.getElementById('crm360-rep-nome')) {
    const repAntes = ddAntes?.cliente?.representante || {};
    const rep = { ...repAntes };
    CRM360_REP_CAMPOS.forEach(([k, id, caixaAlta]) => {
      const v = document.getElementById(id).value.trim();
      if (v || repAntes[k] != null) rep[k] = caixaAlta ? v.toUpperCase() : v;
    });
    if (rep.cpf && (digitsOnly(rep.cpf).length !== 11 || !documentoValido(rep.cpf))) {
      showToast('CPF do representante inválido — confira os números.'); if (btn) btn.innerText = 'SALVAR ALTERAÇÕES'; return;
    }
    const rotulo = Object.fromEntries([...CRM360_GENEROS, ...CRM360_ESTADOS_CIVIS].filter(([v]) => v));
    const nomes = { nome: 'representante', profissao: 'cargo do representante', cpf: 'CPF do representante', rg: 'RG do representante', rg_orgao: 'órgão emissor do representante', genero: 'gênero do representante', estado_civil: 'estado civil do representante', nacionalidade: 'nacionalidade do representante' };
    CRM360_REP_CAMPOS.forEach(([k]) => {
      const de = String(repAntes[k] ?? '').trim(), para = String(rep[k] ?? '').trim();
      if (de !== para) repMudancas.push({ campo: nomes[k], de: rotulo[de] || de, para: rotulo[para] || para });
    });
    if (repMudancas.length) {
      dd = JSON.parse(JSON.stringify(ddAntes || {}));
      dd.cliente = { ...(dd.cliente || {}), representante: rep };
    }
  }
  // Titular da conta de luz (UC) → documentos_dados.titular (procuração e engenharia leem daí)
  const tuc = _crm360TucLer(client, payload);
  if (tuc && tuc.erro) { showToast(tuc.erro); if (btn) btn.innerText = 'SALVAR ALTERAÇÕES'; return; }
  if (tuc && JSON.stringify(tuc.titular) !== JSON.stringify(ddAntes?.titular || null)) {
    dd = dd || JSON.parse(JSON.stringify(ddAntes || {}));
    dd.titular = tuc.titular;
  }
  if (tuc) repMudancas.push(...tuc.mudancas);
  // CPF ↔ CNPJ trocado: o rascunho do contrato acompanha (senão abre PF/PJ errado)
  if (tipoDoc && (dd || (ddAntes && ddAntes.tipo_pessoa && ddAntes.tipo_pessoa !== tipoDoc))) {
    dd = dd || JSON.parse(JSON.stringify(ddAntes));
    dd.tipo_pessoa = tipoDoc;
  }
  if (dd) payload.documentos_dados = dd;

  if (mun) {
    payload.cidade = `${mun.nome.toUpperCase()}/${mun.uf}`;
    payload.cidade_ibge = mun.ibge;
    payload.uf = mun.uf;
    payload.latitude = mun.lat;
    payload.longitude = mun.lon;
    if (cidadeMudou) payload.hsp = null; // re-resolvido abaixo
  } else {
    payload.cidade = cidadeTexto.toUpperCase();
  }

  const mudancas = crmMudancasCadastro(client, payload).concat(repMudancas);
  const proximaAntes = client.proxima_acao_em;

  const { error } = await supabaseClient.from('clientes').update(payload).eq('id', client.id);
  if (error) {
    console.error('[crm] Falha ao salvar cliente.', error);
    showToast(`Erro ao salvar: ${error.message}`);
    if (btn) btn.innerText = 'SALVAR ALTERAÇÕES';
    return;
  }

  Object.assign(client, payload);

  // Edição do cadastro vira atividade na timeline (o que era → o que ficou)
  if (mudancas.length) {
    supabaseClient.from('crm_atividades').insert([{
      cliente_id: client.id,
      franquia_id: client.franquia_id,
      autor_email: state.currentUser?.email || 'sistema',
      tipo: 'cadastro',
      descricao: `Cadastro alterado · ${crmDeParaTexto(mudancas)}`,
      meta: { campos: mudancas.map((m) => m.campo), mudancas },
    }]).then(() => crmFetchAtividades(client.id));
  }

  // Cidade nova → re-resolve HSP async
  if (cidadeMudou && typeof enrichClienteHsp === 'function') {
    enrichClienteHsp(client.id, mun).then(() => { if (_crm360ClientId === client.id) renderCrm360(); });
  }

  // Follow-up novo/remarcado/removido vira atividade na timeline (com a data de antes)
  if (proximaMudou && (proximaEm || proximaAntes)) {
    const descricao = !proximaEm
      ? `Follow-up removido (estava para ${crmDataHora(proximaAntes)})`
      : proximaAntes
        ? `Follow-up remarcado de ${crmDataHora(proximaAntes)} para ${crmDataHora(proximaEm)}${proximaNota ? `: ${proximaNota}` : ''}`
        : `Follow-up agendado para ${crmDataHora(proximaEm)}${proximaNota ? `: ${proximaNota}` : ''}`;
    supabaseClient.from('crm_atividades').insert([{
      cliente_id: client.id,
      franquia_id: client.franquia_id,
      autor_email: state.currentUser?.email || 'sistema',
      tipo: 'proxima_acao',
      descricao,
      meta: { de: proximaAntes || null, para: proximaEm },
    }]).then(() => crmFetchAtividades(client.id));
  }

  showToast('CLIENTE ATUALIZADO!');
  renderCrm360();
  renderContent();
}

// ==========================================
// FERRAMENTA DE MESCLAGEM DE DUPLICATAS (só admin)
// ==========================================
// =======================================================================
// HIGIENE DO FUNIL — tirar do caminho o que não é mais negócio
// =======================================================================
// Motivação: 72% da base estava parada em "PROPOSTA ENVIADA", muita coisa de
// meses atrás. Funil que nunca é limpo vira paisagem: o vendedor para de olhar
// porque não confia mais no que está lá.
//
// Duas saídas, nunca uma terceira: PERDIDO (com motivo, entra no relatório de
// perdas) ou ARQUIVAR (some da lista, dado preservado). NÃO existe "fechar em
// massa" — venda gera título no Financeiro (trg_fin_gerar_da_venda), então
// fechar aos montes lançaria faturamento falso.
const CRM_HIGIENE_DIAS = 60;
let _crmHigieneSel = new Set();

// Clientes em aberto sem nenhum sinal de vida há CRM_HIGIENE_DIAS.
function crmHigieneCandidatos() {
  const limite = Date.now() - CRM_HIGIENE_DIAS * 86400000;
  const rows = state.isAdmin ? applyAdminGlobalScope(state.clientes || []) : (state.clientes || []);

  return rows.filter((c) => {
    const status = normalizeClientStatus(c.status);
    if (status === 'FECHADO' || status === 'PERDIDO') return false;
    // Follow-up marcado = alguém está cuidando; fora da higiene.
    if (c.proxima_acao_em) return false;

    const ultima = state.crmLastAtividade?.[c.id]?.last_at || c.created_at;
    const quando = new Date(ultima || 0).getTime();
    return Number.isFinite(quando) && quando < limite;
  }).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}

function renderHigieneBanner() {
  if (!(state.isAdmin || state.isGestor)) return '';
  const n = crmHigieneCandidatos().length;
  if (n === 0) return '';

  return `
    <div class="border border-neutral-800 bg-neutral-900/40 px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
      <div class="flex items-center gap-2.5">
        <i data-lucide="snowflake" class="w-4 h-4 text-neutral-500 shrink-0"></i>
        <p class="text-[11px] font-bold text-neutral-400">
          <span class="text-white font-black">${n}</span> cliente${n > 1 ? 's' : ''} sem atividade há mais de ${CRM_HIGIENE_DIAS} dias entulhando o funil.
        </p>
      </div>
      <button onclick="openHigieneModal()" class="btn btn-secondary btn-sm shrink-0"><i data-lucide="archive-restore"></i> Limpar funil</button>
    </div>`;
}

function openHigieneModal() {
  if (!(state.isAdmin || state.isGestor)) { showToast('Acesso restrito.'); return; }

  const candidatos = crmHigieneCandidatos();
  if (candidatos.length === 0) { showToast('Nada a limpar por aqui.'); return; }

  // Começa com tudo selecionado: o gestor desmarca as exceções, que é o caminho
  // curto quando a intenção é limpar mesmo.
  _crmHigieneSel = new Set(candidatos.map((c) => c.id));

  const existing = document.getElementById('crm-higiene-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'crm-higiene-overlay';
  overlay.className = 'fixed inset-0 z-[96] flex items-center justify-center bg-black/90 backdrop-blur-md p-4';
  overlay.innerHTML = `
    <div class="bg-neutral-900 border-2 border-neutral-700 w-full max-w-2xl max-h-[85vh] flex flex-col shadow-[0_0_50px_rgba(0,0,0,0.6)] animate-fade-in-up">
      <div class="flex justify-between items-center p-5 border-b border-neutral-800 bg-black/50 shrink-0">
        <div>
          <p class="text-[9px] text-neutral-500 font-black uppercase tracking-widest">Sem atividade há ${CRM_HIGIENE_DIAS}+ dias</p>
          <h2 class="text-sm font-black text-white uppercase tracking-tighter">Limpar funil</h2>
        </div>
        <button type="button" onclick="closeHigieneModal()" class="text-neutral-500 hover:text-red-500 transition-colors"><i data-lucide="x" class="w-6 h-6"></i></button>
      </div>
      <div class="px-5 py-3 border-b border-neutral-800 flex items-center justify-between gap-2 shrink-0">
        <span id="higiene-contador" class="text-[10px] font-black uppercase tracking-widest text-orange-400">${candidatos.length} selecionados</span>
        <div class="flex gap-1.5">
          <button onclick="higieneSelecionarTodos(true)" class="btn btn-ghost btn-sm">Todos</button>
          <button onclick="higieneSelecionarTodos(false)" class="btn btn-ghost btn-sm">Nenhum</button>
        </div>
      </div>
      <div class="p-3 overflow-y-auto flex-1 flex flex-col gap-1.5" id="higiene-lista">
        ${candidatos.map((c) => {
          const ultima = state.crmLastAtividade?.[c.id]?.last_at || c.created_at;
          const valor = getClienteValorEstimado(c.id);
          return `
            <label class="flex items-center gap-3 bg-[#0d0d0f] border border-neutral-800 p-2.5 cursor-pointer hover:border-neutral-700 transition-colors">
              <input type="checkbox" checked data-higiene-id="${c.id}" onchange="higieneToggle('${c.id}', this.checked)" class="w-4 h-4 accent-orange-500 shrink-0">
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="text-white font-black text-[11px] uppercase truncate">${escapeHTML(c.nome || 'CLIENTE')}</span>
                  ${valor > 0 ? `<span class="shrink-0 text-[10px] font-black text-green-400/80 num">${formatCurrency(valor)}</span>` : ''}
                </div>
                <div class="flex flex-wrap items-center gap-x-2 text-[9px] font-bold text-neutral-500 mt-0.5">
                  <span>${escapeHTML(normalizeClientStatus(c.status))}</span>
                  <span class="text-neutral-700">·</span>
                  <span>última atividade ${crmTimeAgo(ultima)}</span>
                  ${c.vendedor_email ? `<span class="text-purple-400/70">${escapeHTML(String(c.vendedor_email).split('@')[0])}</span>` : ''}
                </div>
              </div>
              <button type="button" onclick="event.preventDefault(); closeHigieneModal(); openCrm360('${c.id}')" title="Abrir ficha" class="btn btn-ghost btn-icon shrink-0"><i data-lucide="maximize-2"></i></button>
            </label>`;
        }).join('')}
      </div>
      <div class="p-4 border-t border-neutral-800 bg-black/50 shrink-0 space-y-2">
        <p id="higiene-erro" class="hidden text-red-500 text-xs font-bold bg-red-500/10 border border-red-500/20 p-2.5"></p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button onclick="higieneAplicar('perdido')" class="btn btn-danger btn-block"><i data-lucide="thumbs-down"></i> Marcar como perdido</button>
          <button onclick="higieneAplicar('arquivar')" class="btn btn-secondary btn-block"><i data-lucide="archive"></i> Arquivar</button>
        </div>
        <p class="text-[9px] text-neutral-600 font-medium text-center">
          Perdido entra no relatório de perdas com o motivo "SEM RETORNO". Arquivar só tira da lista — o cadastro continua no banco.
        </p>
      </div>
    </div>`;

  document.body.appendChild(overlay);
  lucide.createIcons();
}

function closeHigieneModal() {
  document.getElementById('crm-higiene-overlay')?.remove();
}

function higieneToggle(id, marcado) {
  if (marcado) _crmHigieneSel.add(id);
  else _crmHigieneSel.delete(id);
  _higieneAtualizaContador();
}

function higieneSelecionarTodos(marcar) {
  const overlay = document.getElementById('crm-higiene-overlay');
  if (!overlay) return;
  overlay.querySelectorAll('[data-higiene-id]').forEach((input) => {
    input.checked = marcar;
    if (marcar) _crmHigieneSel.add(input.dataset.higieneId);
    else _crmHigieneSel.delete(input.dataset.higieneId);
  });
  _higieneAtualizaContador();
}

function _higieneAtualizaContador() {
  const el = document.getElementById('higiene-contador');
  if (el) el.innerText = `${_crmHigieneSel.size} selecionados`;
}

async function higieneAplicar(acao) {
  const ids = [..._crmHigieneSel];
  const errEl = document.getElementById('higiene-erro');
  if (ids.length === 0) {
    errEl.innerText = 'Selecione ao menos um cliente.';
    errEl.classList.remove('hidden');
    return;
  }

  const ehPerdido = acao === 'perdido';
  const msg = ehPerdido
    ? `Marcar ${ids.length} cliente${ids.length > 1 ? 's' : ''} como PERDIDO (motivo: sem retorno)?`
    : `Arquivar ${ids.length} cliente${ids.length > 1 ? 's' : ''}? Eles somem das listas, mas o cadastro fica guardado.`;

  showConfirmModal(msg, async () => {
    const payload = ehPerdido
      ? { status: 'PERDIDO', perdido_motivo: 'SEM RETORNO', proxima_acao_em: null, proxima_acao_nota: null }
      : { arquivado_em: new Date().toISOString() };

    const { error } = await supabaseClient.from('clientes').update(payload).in('id', ids);
    if (error) {
      console.error('[higiene] Falha ao aplicar.', error);
      errEl.innerText = error.message || 'Erro ao aplicar. Tente novamente.';
      errEl.classList.remove('hidden');
      return;
    }

    if (ehPerdido) {
      if (typeof etqAplicarEmMassa === 'function') await etqAplicarEmMassa(ids, 'Sem retorno');
      // O trigger do banco loga a mudança de status na timeline de cada um.
      state.clientes.forEach((c) => {
        if (!ids.includes(c.id)) return;
        c.status = 'PERDIDO';
        c.perdido_motivo = 'SEM RETORNO';
        c.proxima_acao_em = null;
        c.proxima_acao_nota = null;
      });
    } else {
      state.clientes = state.clientes.filter((c) => !ids.includes(c.id));
    }

    closeHigieneModal();
    showToast(ehPerdido ? `${ids.length} MARCADOS COMO PERDIDO` : `${ids.length} ARQUIVADOS`);
    renderContent();
  }, ehPerdido ? 'MARCAR PERDIDO' : 'ARQUIVAR', ehPerdido);
}

// Fluxo: lista grupos por telefone → escolhe o cadastro primário → (grupos de 2)
// escolhe campo a campo o valor final → confirma → rpc merge_clientes.
// Nada roda automático e o registro perdedor fica arquivado (reversível).
let _crmDupGrupos = [];
let _crmDupAberto = null;      // índice do grupo expandido
let _crmDupPrimario = null;    // id escolhido como primário
let _crmDupOverrides = {};     // campo -> valor escolhido do perdedor

const CRM_DUP_CAMPOS = [
  ['nome', 'Nome'], ['cidade', 'Cidade'], ['email', 'E-mail'],
  ['documento', 'CPF/CNPJ'], ['endereco', 'Endereço'], ['observacoes', 'Observações'],
];

function ensureCrmDupContainer() {
  let overlay = document.getElementById('crm-dup-overlay');
  if (overlay) return overlay;
  overlay = document.createElement('div');
  overlay.id = 'crm-dup-overlay';
  overlay.className = 'fixed inset-0 z-[91] hidden bg-black/95 backdrop-blur-md overflow-y-auto';
  document.body.appendChild(overlay);
  return overlay;
}

async function openCrmDuplicatas() {
  if (!state.isAdmin) { showToast('Apenas administradores.'); return; }

  ensureCrmDupContainer().classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  _crmDupGrupos = [];
  _crmDupAberto = null;
  renderCrmDuplicatas(true);

  const { data, error } = await supabaseClient.rpc('find_clientes_duplicados');
  if (error) {
    console.error('[crm] find_clientes_duplicados falhou.', error);
    showToast('Erro ao buscar duplicatas.');
    closeCrmDuplicatas();
    return;
  }

  _crmDupGrupos = Array.isArray(data) ? data : [];
  renderCrmDuplicatas(false);
}

function closeCrmDuplicatas() {
  const overlay = document.getElementById('crm-dup-overlay');
  if (overlay) overlay.classList.add('hidden');
  document.body.style.overflow = '';
}

function crmDupToggleGrupo(idx) {
  if (_crmDupAberto === idx) {
    _crmDupAberto = null;
  } else {
    _crmDupAberto = idx;
    const grupo = _crmDupGrupos[idx];
    const clientes = (grupo && grupo.clientes) || [];
    // Default de primário: mais vínculos (propostas+vendas+O&M), depois o mais antigo
    const score = (c) => (c.n_propostas || 0) + (c.n_vendas || 0) * 2 + (c.tem_om ? 3 : 0);
    const sorted = [...clientes].sort((a, b) => score(b) - score(a) || new Date(a.created_at) - new Date(b.created_at));
    _crmDupPrimario = sorted[0] ? sorted[0].id : null;
    _crmDupOverrides = {};
  }
  renderCrmDuplicatas(false);
}

function crmDupSetPrimario(id) {
  _crmDupPrimario = id;
  _crmDupOverrides = {};
  renderCrmDuplicatas(false);
}

function crmDupSetOverride(campo, valor, usar) {
  if (usar) _crmDupOverrides[campo] = valor;
  else delete _crmDupOverrides[campo];
  // sem re-render: o radio já reflete o estado
}

function renderCrmDuplicatas(loading) {
  const overlay = ensureCrmDupContainer();

  const corpo = loading
    ? `<div class="py-20 text-center"><i data-lucide="loader-2" class="w-10 h-10 mx-auto mb-3 text-orange-500 animate-spin"></i><p class="text-neutral-500 font-bold uppercase tracking-widest text-xs">Procurando duplicatas...</p></div>`
    : (_crmDupGrupos.length === 0
      ? `<div class="py-20 text-center border border-dashed border-neutral-800/60"><i data-lucide="check-circle-2" class="w-10 h-10 mx-auto mb-3 text-green-500"></i><p class="text-neutral-400 font-bold uppercase tracking-widest text-xs">Nenhuma duplicata pendente!</p></div>`
      : _crmDupGrupos.map((grupo, idx) => renderCrmDupGrupo(grupo, idx)).join(''));

  overlay.innerHTML = `
    <div class="min-h-full flex items-start justify-center p-3 md:p-6">
      <div class="bg-[#0a0a0a] border-2 border-purple-600/40 w-full max-w-4xl shadow-[0_0_60px_rgba(147,51,234,0.15)] animate-fade-in-up mb-10">
        <div class="flex justify-between items-center p-5 md:p-6 border-b border-neutral-800 bg-black/60">
          <div>
            <p class="text-purple-400 text-[10px] font-black uppercase tracking-[0.3em] mb-1 flex items-center gap-2"><i data-lucide="merge" class="w-3.5 h-3.5"></i> LIMPEZA DE DUPLICATAS</p>
            <h2 class="text-xl md:text-2xl font-black text-white uppercase tracking-tighter">${loading ? '...' : _crmDupGrupos.length} grupo${_crmDupGrupos.length === 1 ? '' : 's'} com mesmo telefone</h2>
            <p class="text-neutral-600 text-[10px] font-bold uppercase tracking-widest mt-1">A mesclagem re-aponta propostas, vendas e O&M — o cadastro perdedor fica arquivado (nada é apagado)</p>
          </div>
          <button onclick="closeCrmDuplicatas()" class="text-neutral-500 hover:text-red-500 transition-colors"><i data-lucide="x" class="w-7 h-7"></i></button>
        </div>
        <div class="p-4 md:p-6 space-y-3">${corpo}</div>
      </div>
    </div>`;

  lucide.createIcons();
}

function renderCrmDupGrupo(grupo, idx) {
  const clientes = grupo.clientes || [];
  const aberto = _crmDupAberto === idx;

  const resumo = `
    <button onclick="crmDupToggleGrupo(${idx})" class="w-full flex items-center gap-3 p-4 text-left hover:bg-neutral-900/50 transition-colors">
      <i data-lucide="${aberto ? 'chevron-down' : 'chevron-right'}" class="w-4 h-4 text-neutral-600 shrink-0"></i>
      <span class="font-mono text-orange-400 font-black text-sm shrink-0">${escapeHTML(grupo.tel || '')}</span>
      <span class="flex-1 text-neutral-400 text-[11px] font-bold uppercase truncate">${clientes.map((c) => escapeHTML(c.nome || '?')).join(' · ')}</span>
      <span class="text-[9px] font-black text-purple-400 shrink-0">${grupo.qtd} CADASTROS</span>
    </button>`;

  if (!aberto) {
    return `<div class="border border-neutral-800 bg-black/40">${resumo}</div>`;
  }

  const perdedores = clientes.filter((c) => c.id !== _crmDupPrimario);
  const primario = clientes.find((c) => c.id === _crmDupPrimario) || clientes[0];
  const doisClientes = clientes.length === 2;
  const perdedor = doisClientes ? perdedores[0] : null;

  // Comparação campo a campo (só para grupos de 2, quando os valores divergem)
  let comparacao = '';
  if (doisClientes && perdedor) {
    const linhas = CRM_DUP_CAMPOS
      .filter(([campo]) => {
        const a = String(primario[campo] || '').trim();
        const b = String(perdedor[campo] || '').trim();
        return a && b && a.toUpperCase() !== b.toUpperCase();
      })
      .map(([campo, label]) => `
        <div class="grid grid-cols-[90px_1fr_1fr] gap-2 items-center text-[10px] border-b border-neutral-900 py-2">
          <span class="text-neutral-500 font-black uppercase tracking-widest text-[8px]">${label}</span>
          <label class="flex items-center gap-1.5 cursor-pointer text-neutral-300">
            <input type="radio" name="dup-campo-${campo}" checked onchange="crmDupSetOverride('${campo}', null, false)" class="accent-orange-500">
            <span class="truncate">${escapeHTML(String(primario[campo]))}</span>
          </label>
          <label class="flex items-center gap-1.5 cursor-pointer text-neutral-300">
            <input type="radio" name="dup-campo-${campo}" onchange="crmDupSetOverride('${campo}', this.dataset.valor, true)" data-valor="${escapeHTML(String(perdedor[campo]))}" class="accent-purple-500">
            <span class="truncate">${escapeHTML(String(perdedor[campo]))}</span>
          </label>
        </div>`).join('');

    if (linhas) {
      comparacao = `
        <div class="mt-3 border border-neutral-800 bg-black/60 p-3">
          <p class="text-[8px] text-neutral-500 font-black uppercase tracking-widest mb-1">Campos divergentes — escolha o valor que fica</p>
          <div class="grid grid-cols-[90px_1fr_1fr] gap-2 text-[8px] text-neutral-600 font-black uppercase tracking-widest border-b border-neutral-800 pb-1">
            <span></span><span>← Primário</span><span>Duplicado →</span>
          </div>
          ${linhas}
        </div>`;
    }
  }

  return `
    <div class="border border-purple-800/40 bg-black/40">
      ${resumo}
      <div class="px-4 pb-4 space-y-3">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
          ${clientes.map((c) => {
            const isPrim = c.id === _crmDupPrimario;
            return `
              <label class="border ${isPrim ? 'border-purple-500 bg-purple-500/5' : 'border-neutral-800 bg-black/40'} p-3.5 cursor-pointer transition-all block">
                <div class="flex items-center gap-2 mb-1.5">
                  <input type="radio" name="dup-primario-${idx}" ${isPrim ? 'checked' : ''} onchange="crmDupSetPrimario('${c.id}')" class="accent-purple-500">
                  <span class="text-white font-black text-xs uppercase truncate flex-1">${escapeHTML(c.nome || '?')}</span>
                  ${isPrim ? '<span class="text-[8px] px-1.5 py-0.5 font-black uppercase tracking-widest bg-purple-600 text-white shrink-0">PRIMÁRIO</span>' : ''}
                </div>
                <p class="text-neutral-500 text-[10px] font-mono">${escapeHTML(c.cidade || 'sem cidade')} · ${escapeHTML(String(c.status || '-'))}</p>
                <p class="text-neutral-600 text-[9px] font-mono mt-0.5">${escapeHTML(String(c.vendedor_email || '').split('@')[0])} · cadastrado ${formatDate(c.created_at)}</p>
                <p class="text-[9px] font-mono mt-1">
                  <span class="${c.n_propostas > 0 ? 'text-yellow-500' : 'text-neutral-700'}">${c.n_propostas || 0} propostas</span> ·
                  <span class="${c.n_vendas > 0 ? 'text-green-500' : 'text-neutral-700'}">${c.n_vendas || 0} vendas</span>
                  ${c.tem_om ? ' · <span class="text-blue-400">O&M</span>' : ''}
                </p>
              </label>`;
          }).join('')}
        </div>

        ${comparacao}
        ${!doisClientes ? '<p class="text-[9px] text-neutral-500 font-bold uppercase tracking-widest">Grupo com 3+ cadastros: os dados faltantes do primário são completados automaticamente com os dos duplicados.</p>' : ''}

        <div class="flex gap-2 flex-wrap pt-1">
          <button onclick="crmExecutarMerge(${idx})" class="flex items-center gap-2 bg-purple-600 hover:bg-purple-500 text-white px-4 py-2.5 font-black uppercase tracking-wider text-[10px] transition-all">
            <i data-lucide="merge" class="w-3.5 h-3.5"></i> Mesclar ${perdedores.length > 1 ? `${perdedores.length} duplicados` : 'duplicado'} no primário
          </button>
          <button onclick="crmMarcarNaoDuplicata('${escapeHTML(grupo.tel || '')}')" class="flex items-center gap-2 bg-neutral-900 border border-neutral-700 hover:border-green-500 hover:text-green-400 text-neutral-400 px-4 py-2.5 font-black uppercase tracking-wider text-[10px] transition-all">
            <i data-lucide="user-check" class="w-3.5 h-3.5"></i> Não é duplicata
          </button>
        </div>
      </div>
    </div>`;
}

async function crmExecutarMerge(idx) {
  const grupo = _crmDupGrupos[idx];
  if (!grupo || !_crmDupPrimario) return;

  const clientes = grupo.clientes || [];
  const primario = clientes.find((c) => c.id === _crmDupPrimario);
  const perdedores = clientes.filter((c) => c.id !== _crmDupPrimario);
  if (!primario || perdedores.length === 0) return;

  const overrides = { ..._crmDupOverrides };

  showConfirmModal(
    `Mesclar ${perdedores.length} cadastro(s) em "${primario.nome}"? Todas as propostas, vendas e dados de O&M passam para o cadastro primário. Os duplicados ficam arquivados.`,
    async () => {
      let ok = 0;
      for (const perdedor of perdedores) {
        const { error } = await supabaseClient.rpc('merge_clientes', {
          p_primario: _crmDupPrimario,
          p_perdedor: perdedor.id,
          p_overrides: overrides,
        });
        if (error) {
          console.error('[crm] merge_clientes falhou.', error);
          showToast(`Erro ao mesclar ${perdedor.nome}: ${error.message}`);
          break;
        }
        ok++;
      }

      if (ok > 0) {
        showToast(`${ok} cadastro(s) mesclado(s)!`);
        _crmDupGrupos.splice(idx, 1);
        _crmDupAberto = null;
        renderCrmDuplicatas(false);
        await fetchClientes();
        await fetchPropostas();
        await fetchVendas();
        renderContent();
      }
    },
    'MESCLAR',
    false
  );
}

async function crmMarcarNaoDuplicata(tel) {
  const digits = String(tel || '').replace(/\D/g, '');
  if (!digits) return;

  const { error } = await supabaseClient.from('clientes_nao_duplicados').insert([{
    tel_digits: digits,
    dismissed_por: (state.currentUser && state.currentUser.email) || 'admin',
  }]);

  if (error && error.code !== '23505') {
    console.error('[crm] Falha ao marcar não-duplicata.', error);
    showToast('Erro ao salvar.');
    return;
  }

  _crmDupGrupos = _crmDupGrupos.filter((g) => String(g.tel || '').replace(/\D/g, '') !== digits);
  _crmDupAberto = null;
  showToast('Grupo marcado como "não é duplicata".');
  renderCrmDuplicatas(false);
}

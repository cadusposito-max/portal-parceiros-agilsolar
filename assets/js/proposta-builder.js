// ==========================================
// POPUP: CONSTRUTOR DE PROPOSTAS
// ==========================================

// Bancos de financiamento solar
const BANCOS_FINANCIAMENTO = [
  { nome: 'Solfacil',  url: 'https://app.solfacil.com.br',                                cor: 'from-orange-600 to-orange-500',  taxa: 'A partir de 0,79% a.m.', prazo: 'Ate 84 meses', icon: 'SF' },
  { nome: 'BV',        url: 'https://www.bv.com.br/para-voce/credito/financiamento-solar', cor: 'from-blue-700 to-blue-600',    taxa: 'A partir de 0,89% a.m.', prazo: 'Ate 60 meses', icon: 'BV' },
  { nome: 'Santander', url: 'https://www.santander.com.br/negocios/credito-garantido',      cor: 'from-red-700 to-red-600',      taxa: 'Consulte condicoes',      prazo: 'Ate 60 meses', icon: 'SA' },
  { nome: 'Sicoob',    url: 'https://www.sicoob.com.br/simuladores',                         cor: 'from-green-700 to-green-600',  taxa: 'Taxas cooperadas',        prazo: 'Ate 84 meses', icon: 'SC' },
  { nome: 'Sicredi',   url: 'https://www.sicredi.com.br/site/para-voce/credito/',            cor: 'from-emerald-700 to-emerald-600', taxa: 'Taxas cooperadas',      prazo: 'Ate 84 meses', icon: 'SI' },
  { nome: 'Losango',   url: 'https://www.losango.com.br',                                     cor: 'from-purple-700 to-purple-600', taxa: 'Consulte condicoes',     prazo: 'Ate 72 meses', icon: 'LO' }
];

// O modo EQUIPAMENTOS foi desativado (o banco recusa criar); as propostas
// antigas desse modo continuam abrindo como personalizada.
const PB_PROPOSAL_MODES = {
  PROMOCIONAL:  'PROMOCIONAL',
  PERSONALIZADA: 'PERSONALIZADA'
};
function canUsePersonalizada() {
  return Boolean(state.isAdmin || state.isFranqueado);
}

function updatePBPersonalizadaRoleBadge() {
  const label = document.getElementById('pb-personalizada-role-badge-label');
  if (label) label.textContent = 'Admin e franqueado';
}
const _pbSellerNameCache = new Map();
const _pbSellerPhoneCache = new Map();
const _pbSellerNamePending = new Map();
const _pbSellerPhonePending = new Map();

function _pbNormalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function _pbEmailPrefix(email) {
  const normalized = _pbNormalizeEmail(email);
  if (!normalized) return 'Consultor';
  const prefix = normalized.split('@')[0] || '';
  return prefix || 'Consultor';
}

function _pbCurrentUserName() {
  const meta = state.currentUser?.user_metadata || {};
  const profileName = String(state.profile?.nome || '').trim();
  const metaName = String(meta.full_name || meta.name || '').trim();
  return profileName || metaName || _pbEmailPrefix(state.currentUser?.email);
}

function _pbCurrentUserPhone() {
  const meta = state.currentUser?.user_metadata || {};
  return String(state.profile?.telefone || meta.phone || state.currentUser?.phone || '').trim();
}

async function _pbResolveSellerNameByEmail(email) {
  const normalizedEmail = _pbNormalizeEmail(email);
  if (!normalizedEmail) return 'Consultor';

  if (_pbSellerNameCache.has(normalizedEmail)) {
    return _pbSellerNameCache.get(normalizedEmail) || _pbEmailPrefix(normalizedEmail);
  }
  if (_pbSellerNamePending.has(normalizedEmail)) {
    return _pbSellerNamePending.get(normalizedEmail);
  }

  const pending = (async () => {
    const currentEmail = _pbNormalizeEmail(state.currentUser?.email);
    if (normalizedEmail === currentEmail) {
      const currentName = _pbCurrentUserName();
      _pbSellerNameCache.set(normalizedEmail, currentName);
      return currentName;
    }

    let resolvedName = '';
    try {
      const { data, error } = await supabaseClient.rpc('chat_list_directory', {
        p_search: normalizedEmail,
        p_limit: 80,
      });
      if (error) throw error;

      const rows = Array.isArray(data) ? data : [];
      const match = rows.find((row) => _pbNormalizeEmail(row?.email) === normalizedEmail);
      resolvedName = String(match?.nome || '').trim();
    } catch (err) {
      console.warn('[proposta-builder] Falha ao buscar nome do vendedor via chat_list_directory:', normalizedEmail, err);
    }

    if (!resolvedName) {
      resolvedName = _pbEmailPrefix(normalizedEmail);
      console.warn('[proposta-builder] Fallback de nome para vendedor:', normalizedEmail);
    }

    _pbSellerNameCache.set(normalizedEmail, resolvedName);
    return resolvedName;
  })().finally(() => {
    _pbSellerNamePending.delete(normalizedEmail);
  });

  _pbSellerNamePending.set(normalizedEmail, pending);
  return pending;
}

async function _pbResolveSellerPhoneByEmail(email) {
  const normalizedEmail = _pbNormalizeEmail(email);
  if (!normalizedEmail) return '';

  if (_pbSellerPhoneCache.has(normalizedEmail)) {
    return _pbSellerPhoneCache.get(normalizedEmail) || '';
  }
  if (_pbSellerPhonePending.has(normalizedEmail)) {
    return _pbSellerPhonePending.get(normalizedEmail);
  }

  const pending = (async () => {
    const currentEmail = _pbNormalizeEmail(state.currentUser?.email);
    if (normalizedEmail === currentEmail) {
      const currentPhone = _pbCurrentUserPhone();
      _pbSellerPhoneCache.set(normalizedEmail, currentPhone);
      return currentPhone;
    }

    let resolvedPhone = '';
    try {
      const { data, error } = await supabaseClient
        .from('propostas')
        .select('vendedor_telefone')
        .eq('vendedor_email', normalizedEmail)
        .not('vendedor_telefone', 'is', null)
        .neq('vendedor_telefone', '')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      resolvedPhone = String(data?.vendedor_telefone || '').trim();
    } catch (err) {
      console.warn('[proposta-builder] Falha ao buscar telefone do vendedor em propostas:', normalizedEmail, err);
    }

    _pbSellerPhoneCache.set(normalizedEmail, resolvedPhone);
    return resolvedPhone;
  })().finally(() => {
    _pbSellerPhonePending.delete(normalizedEmail);
  });

  _pbSellerPhonePending.set(normalizedEmail, pending);
  return pending;
}

// Unidade onde a proposta/venda fica gravada: a do cliente.
// Admin atende cliente de qualquer unidade; os demais só gravam na própria (RLS).
function _pbFranquiaDoCliente(client) {
  if (state.isAdmin && client && client.franquia_id) return client.franquia_id;
  return state.franquiaId;
}

function canOperateClientProposalFlow(client) {
  if (!client || !state.currentUser) return false;
  if (state.isAdmin || state.isGestor) return true;

  const currentEmail = _pbNormalizeEmail(state.currentUser.email);
  const ownerEmail = _pbNormalizeEmail(client.vendedor_email);

  if (!currentEmail) return false;
  if (!ownerEmail) return true;
  return ownerEmail === currentEmail;
}

async function resolveEffectiveSellerForClient(client) {
  const currentEmail = _pbNormalizeEmail(state.currentUser?.email);
  const ownerEmail = _pbNormalizeEmail(client?.vendedor_email);
  const canManageOthers = Boolean(state.isAdmin || state.isGestor);

  const sellerEmail = canManageOthers
    ? (ownerEmail || currentEmail)
    : currentEmail;

  if (!sellerEmail) {
    throw new Error('Nao foi possivel identificar o vendedor responsavel pelo cliente.');
  }
  if (!canManageOthers && ownerEmail && ownerEmail !== currentEmail) {
    throw new Error('Nao autorizado para operar cliente de outro vendedor.');
  }

  const [sellerName, sellerPhone] = await Promise.all([
    _pbResolveSellerNameByEmail(sellerEmail),
    _pbResolveSellerPhoneByEmail(sellerEmail),
  ]);

  return {
    vendedor_email: sellerEmail,
    vendedor_nome: sellerName || _pbEmailPrefix(sellerEmail),
    vendedor_telefone: sellerPhone || '',
  };
}

function getPBDefaultEquipDraft() {
  return {
    descricao:      '',
    potencia:       '',
    potenciaManual: false,   // true quando o usuário digitou a potência (não recalcula)
    potenciaEditando: false, // campo de potência aberto (botão "Editar")
    itens:          [],      // [{ uid, origem, ref_id, tipo, descricao, qtd, preco, potencia_kwp_un }]
    descontoTipo:   'value', // 'value' (R$) | 'percent'
    descontoValor:  '',
    frete:          '',
    paymentNote:    '',
    commercialNote: '',
    sistema:        'ongrid', // 'ongrid' | 'hibrido' (abre sempre em On-grid)
    nomeEditando:   false,    // admin (teste): campo do nome aberto pelo "Editar"
    hibCargas:      null,     // aparelhos do backup (híbrido); null = lista padrão
  };
}

function resetPBEquipDraft() {
  state.pbEquipDraft = getPBDefaultEquipDraft();
  if (typeof _pbHibEditando !== 'undefined') _pbHibEditando = false;
}
// O construtor vive na tela própria de orçamento (orcamento-tela.js): este
// wrapper só valida e abre a tela. Todos os call sites (card do cliente,
// popup "Nova proposta", ficha, dashboard) passam por aqui.
function openProposalBuilder(clientId, pickerTab = null) {
  const client = state.clientes.find(c => c.id === clientId);

  if (!client) {
    showToast('Cliente nao encontrado.');
    return;
  }
  if (!canOperateClientProposalFlow(client)) {
    showToast('Acesso restrito ao cliente selecionado.');
    return;
  }

  openOrcamento(clientId, pickerTab);
}

// Prepara o painel embutido (#pb-embedded-panel) para o cliente do orçamento.
// Chamado pelo renderOrcamento depois de mover o painel para o slot da tela.
// Quando é o MESMO cliente, não reseta nada: o painel foi movido (não
// recriado), então busca, modo e lista renderizada continuam de pé.
function pbEmbedSetup(client) {
  if (!client) return;
  const mesmoCliente = state.pbActiveClient && state.pbActiveClient.id === client.id;
  state.pbActiveClient = client;
  if (typeof mobClienteSetup === 'function') mobClienteSetup(client); // adicionais de mobilidade zeram por cliente
  if (mesmoCliente) return;

  state.pbCategory     = 'kitsInversor';
  // campanha no ar: o orçamento abre nela
  const campanha       = window.Campanhas ? Campanhas.noAr() : null;
  state.pbLinha        = campanha ? campanha.linha : 'promocional';
  state.pbSearch       = '';
  state.pbProposalMode = PB_PROPOSAL_MODES.PROMOCIONAL;
  _pbListaTodos        = false;
  if (typeof _km !== 'undefined') _km.ativo = false; // cliente novo começa fora do Montar kit
  resetPBEquipDraft();
  if (typeof pbFornecimentoReset === 'function') pbFornecimentoReset();
  if (typeof pbEstruturaReset === 'function') pbEstruturaReset();

  const searchEl = document.getElementById('pb-search');
  if (searchEl) searchEl.value = '';
  syncEquipInputsFromState();
  updatePBTabsUI();
  updatePBPersonalizadaRoleBadge();
  if (typeof pbDimSetup === 'function') pbDimSetup(client); // porta Dimensionar × Escolher kit
  setPBProposalMode(PB_PROPOSAL_MODES.PROMOCIONAL); // atualiza modo + renderiza kits
}

// ==========================================
// SECAO: FINANCIAMENTO
// ==========================================
function renderFinanciamento() {
  const container = document.getElementById('pb-section-financiamento');
  if (!container) return;

  const cardsHTML = BANCOS_FINANCIAMENTO.map((b) => `
    <a href="${b.url}" target="_blank" rel="noopener noreferrer"
      class="metric-card shine-effect group block border border-neutral-800 hover:border-orange-500/30 p-5 transition-all duration-300 cursor-pointer">
      <div class="flex items-center gap-4 mb-4">
        <div class="w-12 h-12 rounded-full bg-gradient-to-br ${b.cor} flex items-center justify-center text-base font-black shadow-[0_0_12px_rgba(249,115,22,0.2)] shrink-0">
          ${escapeHTML(b.icon)}
        </div>
        <div class="min-w-0">
          <h3 class="text-white font-black text-base uppercase group-hover:text-orange-400 transition-colors leading-tight">${escapeHTML(b.nome)}</h3>
          <p class="text-[9px] text-neutral-500 font-bold uppercase tracking-widest mt-0.5">Financiamento Solar</p>
        </div>
        <i data-lucide="external-link" class="w-4 h-4 text-neutral-600 group-hover:text-orange-400 transition-colors ml-auto shrink-0"></i>
      </div>
      <div class="grid grid-cols-2 gap-2 border-t border-neutral-800 pt-3">
        <div>
          <p class="text-[9px] text-neutral-600 font-bold uppercase tracking-widest">Taxa</p>
          <p class="text-orange-400 font-black text-xs mt-0.5">${escapeHTML(b.taxa)}</p>
        </div>
        <div>
          <p class="text-[9px] text-neutral-600 font-bold uppercase tracking-widest">Prazo max.</p>
          <p class="text-yellow-400 font-black text-xs mt-0.5">${escapeHTML(b.prazo)}</p>
        </div>
      </div>
    </a>
  `).join('');

  container.innerHTML = `
    <div class="mb-6">
      <p class="text-orange-500 text-[10px] font-black uppercase tracking-[0.3em] flex items-center gap-2 mb-1">
        <i data-lucide="landmark" class="w-3.5 h-3.5"></i> BANCOS &amp; FINANCIADORAS
      </p>
      <h3 class="text-xl font-black text-white uppercase tracking-tighter">Opcoes de Financiamento Solar</h3>
      <p class="text-neutral-500 text-xs mt-1">Clique em qualquer banco para abrir o simulador direto no site. Taxas sujeitas a alteracao.</p>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      ${cardsHTML}
    </div>
    <div class="mt-6 p-4 bg-yellow-950/20 border border-yellow-900/30 flex items-start gap-3">
      <i data-lucide="info" class="w-4 h-4 text-yellow-500 shrink-0 mt-0.5"></i>
      <p class="text-yellow-500/80 text-xs leading-relaxed font-medium">
        <strong class="text-yellow-400 font-black">Dica:</strong> Solicite ao cliente a fatura de energia antes de simular - a maioria das financiadoras usa o valor da conta como base para aprovacao de credito.
      </p>
    </div>
  `;
  lucide.createIcons();
}

function setPBTab(category) {
  if (state.pbCategory === category) return;
  if (typeof _orcamentoGerando !== 'undefined' && _orcamentoGerando) return;
  state.pbCategory = category;
  _pbListaTodos = false;
  updatePBTabsUI();
  // O kit escolhido era do outro tipo: volta a valer o recomendado (ou nenhum).
  if (typeof _orcamentoKitId !== 'undefined' && _orcamentoKitId && !String(_orcamentoKitId).startsWith('cot:')) _orcamentoKitId = null;
  if (typeof pbFornecimentoRender === 'function') pbFornecimentoRender(); // opções do filtro dependem do tipo
  renderModalProducts();
}

function updatePBTabsUI() {
  [['pb-tab-inversor', 'kitsInversor'], ['pb-tab-micro', 'kitsMicro']].forEach(([id, cat]) => {
    const b = document.getElementById(id);
    if (!b) return;
    b.classList.toggle('is-on', state.pbCategory === cat);
    b.setAttribute('aria-pressed', String(state.pbCategory === cat));
  });
}

function setPBProposalMode(mode) {
  const wantsPersonalizada = mode === PB_PROPOSAL_MODES.PERSONALIZADA;

  if (wantsPersonalizada && !canUsePersonalizada()) return;

  state.pbProposalMode = wantsPersonalizada
    ? PB_PROPOSAL_MODES.PERSONALIZADA
    : PB_PROPOSAL_MODES.PROMOCIONAL;

  if (state.pbProposalMode === PB_PROPOSAL_MODES.PERSONALIZADA) {
    syncEquipInputsFromState();
    updateEquipamentosPreview();
  }

  updatePBModeUI();

  if (state.pbProposalMode === PB_PROPOSAL_MODES.PROMOCIONAL) {
    renderModalProducts();
  }
}

function updatePBModeUI() {
  const mode            = state.pbProposalMode;
  const isPersonalizada = mode === PB_PROPOSAL_MODES.PERSONALIZADA;

  // (a escolha de modo mora no topo da tela de orçamento: orcamento-tela.js)
  const promoToolbar      = document.getElementById('pb-promocional-toolbar');
  const equipPanel        = document.getElementById('pb-equip-panel');
  const persHead          = document.getElementById('pb-pers-head');
  const productsContainer = document.getElementById('pb-products-container');
  const emptyEl           = document.getElementById('pb-empty');

  const hidePromo = isPersonalizada;
  if (promoToolbar)      promoToolbar.classList.toggle('hidden', hidePromo);
  if (equipPanel)        equipPanel.classList.toggle('hidden', !isPersonalizada);
  if (persHead)          persHead.classList.toggle('hidden', !isPersonalizada);
  if (productsContainer) productsContainer.classList.toggle('hidden', hidePromo);
  if (emptyEl && hidePromo) emptyEl.classList.add('hidden');

  updatePBPersonalizadaRoleBadge();
  if (typeof pbDimSync === 'function') pbDimSync();
  if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
  lucide.createIcons();
}

function bindPBSearchInputEvent() {
  const debouncedPBSearchRender = debounce((rawValue) => {
    state.pbSearch = String(rawValue || '').trim().toLowerCase();
    renderModalProducts();
  }, 170);

  const pbSearchInput = document.getElementById('pb-search');
  if (pbSearchInput && !pbSearchInput.dataset.bound) {
    pbSearchInput.addEventListener('input', (e) => {
      debouncedPBSearchRender(e.target.value);
    });
    pbSearchInput.dataset.bound = '1';
  }
}

bindPBSearchInputEvent();
// ==========================================
// MODO: PERSONALIZADA (Admin/Franqueado only)
// ==========================================

// Tipos de item (mesmas categorias do cadastro de Equipamentos) + kit pronto.
const PB_ITEM_TIPOS = [
  { v: 'kit',       label: 'Kit',       icon: 'package' },
  { v: 'modulo',    label: 'Módulo',    icon: 'solar-panel' },
  { v: 'inversor',  label: 'Inversor',  icon: 'zap' },
  { v: 'bateria',   label: 'Bateria',   icon: 'battery' },
  { v: 'estrutura', label: 'Estrutura', icon: 'house' },
  { v: 'cabo',      label: 'Cabos',     icon: 'cable' },
  { v: 'servico',   label: 'Serviço',   icon: 'wrench' },
  { v: 'outro',     label: 'Outros',    icon: 'box' },
];
const _pbTipo = (t) => PB_ITEM_TIPOS.find((x) => x.v === t) || { v: t, label: t || 'Outros', icon: 'box' };
const _pbIcone = (t) => `<span class="pbp-ic${t === 'servico' || t === 'bateria' ? ' is-servico' : ''}"><i data-lucide="${_pbTipo(t).icon}"></i></span>`;
const _pbKwp = (v) => (Math.round((Number(v) || 0) * 100) / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 });

const _pbNum = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const _pbR2  = (v) => Math.round((Number(v) || 0) * 100) / 100;
let _pbItemSeq = 0;
const _pbNovoUid = () => 'it' + Date.now().toString(36) + (++_pbItemSeq);

function _pbDraft() {
  if (!state.pbEquipDraft || !Array.isArray(state.pbEquipDraft.itens)) {
    state.pbEquipDraft = Object.assign(getPBDefaultEquipDraft(), state.pbEquipDraft || {}, {
      itens: (state.pbEquipDraft && Array.isArray(state.pbEquipDraft.itens)) ? state.pbEquipDraft.itens : [],
    });
  }
  return state.pbEquipDraft;
}

// Totais da proposta personalizada. Total = itens − desconto + frete.
function calcularTotaisPersonalizada(draft) {
  const itens = (draft.itens || []).filter((i) => _pbNum(i.qtd) > 0);
  const subtotal = _pbR2(itens.reduce((s, i) => s + _pbNum(i.qtd) * _pbNum(i.preco), 0));
  const servicos = _pbR2(itens.filter((i) => i.tipo === 'servico').reduce((s, i) => s + _pbNum(i.qtd) * _pbNum(i.preco), 0));
  const equipamentos = _pbR2(subtotal - servicos);
  const dv = Math.max(0, _pbNum(draft.descontoValor));
  const descontoBruto = draft.descontoTipo === 'percent' ? subtotal * Math.min(dv, 100) / 100 : dv;
  const desconto = _pbR2(Math.min(descontoBruto, subtotal));
  const frete = _pbR2(Math.max(0, _pbNum(draft.frete)));
  const total = _pbR2(subtotal - desconto + frete);
  const potenciaAuto = Math.round(itens.reduce((s, i) => s + _pbNum(i.qtd) * _pbNum(i.potencia_kwp_un), 0) * 1000) / 1000;
  return { itens, subtotal, servicos, equipamentos, desconto, frete, total, potenciaAuto };
}

// Tipo do sistema pra conta da geração: micro só quando toda a potência vem de kits com
// microinversor (o catálogo de equipamentos não tem micro avulso). Senão, inversor.
function _pbCategoriaPersonalizada(itens) {
  const comPotencia = (itens || []).filter((i) => _pbNum(i.qtd) > 0 && _pbNum(i.potencia_kwp_un) > 0);
  if (!comPotencia.length) return undefined;
  const micro = comPotencia.every((i) => i.origem === 'kit'
    && (state.data || []).some((k) => String(k.id) === String(i.ref_id) && k.categoria === 'kitsMicro'));
  return micro ? 'kitsMicro' : undefined;
}

function _pbPotenciaEfetiva(draft, tot) {
  if (draft.potenciaManual) return _pbNum(draft.potencia);
  return tot.potenciaAuto;
}

// Nome usado quando o campo "Nome na proposta" fica em branco.
function _pbNomeSugerido(potencia) {
  return potencia > 0 ? `Proposta personalizada ${_pbKwp(potencia)} kWp` : 'Proposta personalizada';
}

// ---- Em teste (só admin): nome automático + preço sugerido por equipamento ----
// Preço sugerido = menor custo ativo entre as distribuidoras × a margem dos kits
// (1,7717; micro 1,7498). Só módulo e inversor; o resto segue digitado.
const PB_TESTE_MARGEM = { padrao: 1.7717, micro: 1.7498 };
const _pbTeste = () => Boolean(state.isAdmin);
const _pbTitulo = (s) => String(s || '').trim().toLowerCase().replace(/(^|[\s\-/])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

// Nome curto do equipamento pro nome da proposta ("Hanersun 620 W", "Sofar 5 kW").
function _pbNomeCurtoComponente(e) {
  if (!e || !e.marca) return '';
  const w = _pbNum(e.potencia_wp);
  if (e.tipo === 'modulo' && w > 0) return `${_pbTitulo(e.marca)} ${Math.round(w)} W`;
  if (e.tipo === 'inversor' && w > 0) return `${/micro/i.test(e.nome || '') ? 'Micro ' : ''}${_pbTitulo(e.marca)} ${_pbKwp(w / 1000)} kW`;
  return '';
}

// Nome montado pelos itens: "6,2 kWp · 10× Hanersun 620 W + Sofar 5 kW".
function _pbNomeAuto(itens, potencia) {
  const ativos = (itens || []).filter((i) => _pbNum(i.qtd) > 0 && String(i.descricao || '').trim());
  const partes = [];
  const curto = (i) => i.nome_curto || String(i.descricao || '').split(' · ')[0].trim();
  const qtd = (i) => Math.round(_pbNum(i.qtd));
  ativos.filter((i) => i.tipo === 'kit').forEach((i) => partes.push((qtd(i) > 1 ? `${qtd(i)}× ` : '') + curto(i)));
  ativos.filter((i) => i.tipo === 'modulo').forEach((i) => partes.push(`${qtd(i)}× ${curto(i)}`));
  ativos.filter((i) => i.tipo === 'inversor').forEach((i) => partes.push((qtd(i) > 1 ? `${qtd(i)}× ` : '') + curto(i)));
  const bat = _pbBateria(ativos);
  if (bat.qtd) partes.push(`${bat.qtd > 1 ? `${bat.qtd}× ` : ''}bateria${bat.nominal > 0 ? ` ${_pbKwh(bat.nominal / bat.qtd)} kWh` : ''}`);
  if (!partes.length) return _pbNomeSugerido(potencia);
  const lista = partes.length > 4 ? `${partes.slice(0, 4).join(' + ')} + outros` : partes.join(' + ');
  return (potencia > 0 ? `${_pbKwp(potencia)} kWp · ` : '') + lista;
}

// Nome que vai pra proposta quando o campo fica em branco.
function _pbNomeProposta(draft, tot) {
  const digitado = String(draft.descricao || '').trim();
  if (digitado) return digitado;
  const potencia = _pbPotenciaEfetiva(draft, tot);
  return _pbTeste() ? _pbNomeAuto(tot.itens, potencia) : _pbNomeSugerido(potencia);
}

// Caixa do nome (admin): mostra o automático com "Editar"; editando, volta o campo.
function _pbSyncNome(draft, tot) {
  const input = document.getElementById('pb-equip-descricao');
  const box = document.getElementById('pb-equip-nome-auto');
  const hint = document.getElementById('pb-equip-nome-hint');
  if (!input) return;
  const auto = _pbNomeProposta(Object.assign({}, draft, { descricao: '' }), tot);
  input.placeholder = auto;
  if (!_pbTeste()) {
    box?.classList.add('hidden');
    input.classList.remove('hidden');
    if (hint && hint.dataset.modo !== 'padrao') { hint.dataset.modo = 'padrao'; hint.textContent = 'Em branco, usa o nome sugerido.'; }
    return;
  }
  const manual = Boolean(String(draft.descricao || '').trim()) || Boolean(draft.nomeEditando);
  box?.classList.toggle('hidden', manual);
  input.classList.toggle('hidden', !manual);
  const txt = document.getElementById('pb-equip-nome-auto-txt');
  if (txt) { txt.textContent = auto; txt.title = auto; }
  const modo = manual ? 'manual' : 'auto';
  if (hint && hint.dataset.modo !== modo) {
    hint.dataset.modo = modo;
    hint.innerHTML = manual
      ? 'Nome digitado. <button type="button" class="pbp-link" data-pb-nome="auto">Voltar ao automático</button>'
      : 'Muda sozinho conforme os itens.';
  }
}

// Custos das distribuidoras → preço sugerido em cada módulo/inversor do catálogo.
async function _pbAnexarPrecoSugerido(lista) {
  const { data, error } = await supabaseClient
    .from('distribuidora_componentes')
    .select('componente_id, preco_unitario, distribuidoras(nome, ativo)')
    .eq('ativo', true)
    .gt('preco_unitario', 0);
  if (error) { console.warn('[proposta-builder] custos das distribuidoras (preço sugerido)', error); return; }
  const menor = new Map();
  (data || []).forEach((r) => {
    if (r.distribuidoras && r.distribuidoras.ativo === false) return;
    const custo = _pbNum(r.preco_unitario);
    const atual = menor.get(r.componente_id);
    if (custo > 0 && (!atual || custo < atual.custo)) menor.set(r.componente_id, { custo, fonte: r.distribuidoras?.nome || 'distribuidora' });
  });
  lista.forEach((e) => {
    const m = menor.get(e.id);
    if (!m || (e.tipo !== 'modulo' && e.tipo !== 'inversor')) return;
    const micro = e.tipo === 'inversor' && /micro/i.test(e.nome || '');
    const margem = micro ? PB_TESTE_MARGEM.micro : PB_TESTE_MARGEM.padrao;
    e.sugestao = {
      preco: _pbR2(m.custo * margem),
      info: `Custo ${m.fonte} ${formatCurrency(m.custo)} × ${String(margem).replace('.', ',')}`,
    };
  });
}

// O que falta para gerar (texto do rodapé); '' quando está tudo certo.
function pbPersonalizadaPendencia(draft, tot) {
  if (!tot.itens.length) return 'Adicione os itens da proposta';
  if (tot.itens.some((i) => !String(i.descricao || '').trim())) return 'Dê um nome a cada item';
  if (tot.total <= 0) return 'Informe os preços dos itens';
  if (_pbPotenciaEfetiva(draft, tot) <= 0) return 'Informe a potência do sistema';
  if (_pbHibrido(draft) && tot.itens.some((i) => i.tipo === 'bateria' && _pbNum(i.kwh_un) <= 0)) return 'Informe os kWh de cada bateria';
  return '';
}

// ---- Híbrido (Itens livres) --------------------------------------------
// Chave On-grid / Híbrido no topo do painel. No híbrido entra a bateria (item com
// kWh de cada uma) e os aparelhos do backup; a proposta grava isso em
// propostas.hibrido e o PDF sai no modelo do híbrido.
const PB_HB_DESCARGA = 0.9, PB_HB_EFICIENCIA = 0.95;
// Mesma lista de aparelhos do híbrido do Catálogo completo (hibrido.js carrega depois deste arquivo).
const _PB_HB_APARELHOS_BASE = {
  geladeira: ['Geladeira', 150, 10, 5, 'refrigerator'], led: ['Lâmpadas LED', 10, 6, 1, 'lightbulb'],
  tv: ['TV', 100, 5, 1, 'tv'], net: ['Internet / roteador', 15, 24, 1, 'wifi'], vent: ['Ventilador', 70, 8, 2, 'fan'],
};
const _pbHbAparelhos = () => (typeof HB_APARELHOS !== 'undefined' ? HB_APARELHOS : _PB_HB_APARELHOS_BASE);
const _pbHbSugeridos = () => (typeof HB_SUGERIDOS !== 'undefined' ? HB_SUGERIDOS : [['geladeira', 1], ['led', 8], ['tv', 1], ['net', 1], ['vent', 2]]);

const _pbHibrido = (d = _pbDraft()) => d.sistema === 'hibrido';
const _pbKwh = (v, d = 2) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: d });

function _pbHibCargas(d = _pbDraft()) {
  if (!Array.isArray(d.hibCargas)) {
    d.hibCargas = _pbHbSugeridos().filter(([k]) => _pbHbAparelhos()[k]).map(([k, q]) => {
      const a = _pbHbAparelhos()[k];
      return { k, nome: a[0], q, w: a[1], h: a[2], icone: a[4] };
    });
  }
  return d.hibCargas;
}

// Bateria somada dos itens: qtd total, kWh nominal e útil.
function _pbBateria(itens) {
  const bats = (itens || []).filter((i) => i.tipo === 'bateria' && _pbNum(i.qtd) > 0);
  const qtd = bats.reduce((s, i) => s + Math.round(_pbNum(i.qtd)), 0);
  const nominal = bats.reduce((s, i) => s + Math.round(_pbNum(i.qtd)) * _pbNum(i.kwh_un), 0);
  return { bats, qtd, nominal, util: nominal * PB_HB_DESCARGA * PB_HB_EFICIENCIA };
}

function _pbHibLigadoW(d = _pbDraft()) {
  return _pbHibCargas(d).reduce((s, a) => s + _pbNum(a.q) * _pbNum(a.w), 0);
}

// Marca da bateria pro PDF: a do catálogo ou o nome digitado sem a palavra "bateria".
function _pbBateriaMarca(i) {
  if (i.marca) return String(i.marca).trim();
  const nome = String(i.descricao || '').split(' · ')[0].replace(/\bbateria(s)?\b/ig, '').replace(/\s{2,}/g, ' ').trim();
  return nome || 'Lítio';
}

// O que vai pra propostas.hibrido. "kit.bateria" faz o papel do detalhe da cotação.
function _pbHibridoProposta(draft, tot) {
  const b = _pbBateria(tot.itens);
  const com = b.qtd > 0 && b.nominal > 0;
  return {
    origem: 'itens_livres',
    bateria: com ? 'com' : 'sem',
    horas: null,
    cargas: com ? _pbHibCargas(draft)
      .filter((a) => _pbNum(a.q) > 0 && _pbNum(a.w) > 0 && String(a.nome || '').trim())
      .map((a) => ({ nome: String(a.nome).trim(), q: _pbNum(a.q), w: _pbNum(a.w), h: _pbNum(a.h), icone: a.icone || 'plug' })) : [],
    kit: { bateria: com ? { marca: _pbBateriaMarca(b.bats[0]), kwh: Math.round(b.nominal / b.qtd * 100) / 100, qtd: b.qtd } : null },
  };
}

function pbEquipSistema(modo) {
  const d = _pbDraft();
  const novo = modo === 'hibrido' ? 'hibrido' : 'ongrid';
  if (d.sistema === novo) return;
  d.sistema = novo;
  renderPBItens();
  updateEquipamentosPreview();
}

function _pbSyncSistema() {
  const d = _pbDraft();
  const hib = _pbHibrido(d);
  document.querySelectorAll('#pb-equip-sistema [data-sis]').forEach((b) => {
    const on = (b.dataset.sis === 'hibrido') === hib;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const temBat = (d.itens || []).some((i) => i.tipo === 'bateria');
  const hint = document.getElementById('pb-equip-sistema-hint');
  if (hint) {
    hint.textContent = hib ? 'Inversor híbrido, com ou sem bateria. A proposta sai no modelo do híbrido.'
      : temBat ? 'Tem bateria na lista: ligue o Híbrido pra proposta sair como híbrida.' : 'Sistema ligado na rede, sem bateria.';
    hint.classList.toggle('is-aviso', !hib && temBat);
  }
  document.getElementById('pb-itens-add-bateria')?.classList.toggle('hidden', !hib);
}

// Aparelhos do backup (só no híbrido com bateria). Redesenha só quando muda a lista.
let _pbHibEditando = false;
function renderPBBackup() {
  const box = document.getElementById('pb-equip-backup');
  if (!box) return;
  const d = _pbDraft();
  const b = _pbBateria(d.itens);
  if (!_pbHibrido(d)) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  box.classList.remove('hidden');
  if (!b.qtd) {
    box.innerHTML = `<p class="pbp-bk-t"><i data-lucide="battery-warning"></i> Sem bateria agora</p>
      <p class="pbp-hint">A proposta sai como sistema híbrido pronto pra receber bateria depois. Pra ter backup, adicione a bateria.</p>`;
    if (window.lucide) lucide.createIcons();
    return;
  }
  const cargas = _pbHibCargas(d);
  const ligado = _pbHibLigadoW(d);
  const horas = ligado > 0 ? b.util / (ligado / 1000) : 0;
  const resumo = `Tudo ligado junto: ${Math.round(ligado).toLocaleString('pt-BR')} W${horas > 0 ? ` · a bateria segura ≈ ${_pbKwh(horas, 1)} h` : ''}`;
  const chips = cargas.length
    ? `<div class="pbp-bk-chips">${cargas.map((a) => `<span class="pbp-bk-chip">${escapeHTML(String(_pbNum(a.q)))} ${escapeHTML(a.nome || 'Aparelho')} · ${escapeHTML(String(_pbNum(a.w)))} W</span>`).join('')}</div>`
    : '<p class="pbp-hint">Nenhum aparelho na lista.</p>';
  const linhas = cargas.map((a, i) => `<div class="pbp-bk-row" data-pb-bk="${i}">
      <input type="text" data-pb-bk-f="nome" value="${escapeHTML(a.nome || '')}" placeholder="Nome do aparelho" class="pbp-input" aria-label="Nome do aparelho">
      <input type="number" data-pb-bk-f="q" min="0" step="1" value="${escapeHTML(String(a.q ?? ''))}" class="pbp-input" aria-label="Quantidade">
      <span class="pbp-bk-w"><input type="number" data-pb-bk-f="w" min="0" step="10" value="${escapeHTML(String(a.w ?? ''))}" class="pbp-input" aria-label="Watts"><span>W</span></span>
      <button type="button" data-pb-bk-acao="remover" class="pbp-icon-btn is-danger" title="Remover aparelho" aria-label="Remover aparelho"><i data-lucide="x"></i></button>
    </div>`).join('');
  box.innerHTML = `<div class="pbp-bk-top">
      <p class="pbp-bk-t"><i data-lucide="plug-zap"></i> Aparelhos no backup <span>vão pra página “Seu backup” do PDF</span></p>
      <button type="button" class="pbp-btn pbp-btn-xs" data-pb-bk-acao="editar">${_pbHibEditando ? '<i data-lucide="check"></i> Pronto' : '<i data-lucide="pencil"></i> Editar aparelhos'}</button>
    </div>
    ${_pbHibEditando ? `<div class="pbp-bk-lista">
        <div class="pbp-bk-row pbp-bk-hd" aria-hidden="true"><span>Aparelho</span><span>Qtd</span><span>Watts</span><span></span></div>
        ${linhas || '<p class="pbp-hint">Nenhum aparelho na lista.</p>'}
        <div class="pbp-bk-add">
          <select class="pbp-input" data-pb-bk-add aria-label="Adicionar aparelho"><option value="">Adicionar aparelho da lista…</option>${Object.entries(_pbHbAparelhos()).map(([k, a]) => `<option value="${k}">${escapeHTML(a[0])} (≈ ${a[1].toLocaleString('pt-BR')} W)</option>`).join('')}</select>
          <button type="button" class="pbp-btn" data-pb-bk-acao="outro"><i data-lucide="plus"></i> Outro aparelho</button>
        </div>
      </div>` : chips}
    <p class="pbp-hint" data-pb-bk-resumo>${resumo}</p>`;
  if (window.lucide) lucide.createIcons();
}

function _pbBindBackup() {
  const box = document.getElementById('pb-equip-backup');
  if (!box || box.dataset.bound) return;
  box.dataset.bound = '1';
  box.addEventListener('change', (e) => {
    const d = _pbDraft();
    const add = e.target.closest('[data-pb-bk-add]');
    if (add) {
      const a = _pbHbAparelhos()[add.value];
      if (a) _pbHibCargas(d).push({ k: add.value, nome: a[0], q: 1, w: a[1], h: a[2], icone: a[4] });
      renderPBBackup();
      updateEquipamentosPreview();
      return;
    }
    const campo = e.target.getAttribute('data-pb-bk-f');
    const row = e.target.closest('[data-pb-bk]');
    if (!campo || !row) return;
    const a = _pbHibCargas(d)[Number(row.getAttribute('data-pb-bk'))];
    if (!a) return;
    if (campo === 'nome') a.nome = e.target.value.trim();
    else a[campo] = Math.max(0, Math.min(campo === 'q' ? 999 : 50000, _pbNum(String(e.target.value).replace(',', '.'))));
    renderPBBackup();
    updateEquipamentosPreview();
  });
  box.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pb-bk-acao]');
    if (!btn) return;
    const acao = btn.getAttribute('data-pb-bk-acao');
    const d = _pbDraft();
    if (acao === 'editar') _pbHibEditando = !_pbHibEditando;
    if (acao === 'remover') _pbHibCargas(d).splice(Number(btn.closest('[data-pb-bk]')?.getAttribute('data-pb-bk')), 1);
    if (acao === 'outro') _pbHibCargas(d).push({ k: '', nome: '', q: 1, w: 100, h: 1, icone: 'plug' });
    renderPBBackup();
    updateEquipamentosPreview();
    if (acao === 'outro') {
      const ins = box.querySelectorAll('[data-pb-bk-f="nome"]');
      ins[ins.length - 1]?.focus();
    }
  });
}

function syncEquipInputsFromState() {
  const d = _pbDraft();
  const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  setVal('pb-equip-descricao',       d.descricao      || '');
  setVal('pb-equip-potencia',        d.potencia       || '');
  setVal('pb-equip-desconto',        d.descontoValor  || '');
  setVal('pb-equip-frete',           d.frete          || '');
  setVal('pb-equip-payment-note',    d.paymentNote    || '');
  setVal('pb-equip-commercial-note', d.commercialNote || '');
  _pbSyncDescontoTipo();
  _pbToggleObs(Boolean(d.paymentNote || d.commercialNote));
  renderPBItens();
  updateEquipamentosPreview();
}

function _pbSyncDescontoTipo() {
  const tipo = _pbDraft().descontoTipo === 'percent' ? 'percent' : 'value';
  document.querySelectorAll('[data-pb-desc-tipo]').forEach((b) => {
    const on = b.getAttribute('data-pb-desc-tipo') === tipo;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function _pbToggleObs(abrir) {
  const box = document.getElementById('pb-equip-obs');
  const btn = document.getElementById('pb-equip-obs-toggle');
  if (!box || !btn) return;
  const on = typeof abrir === 'boolean' ? abrir : box.classList.contains('hidden');
  box.classList.toggle('hidden', !on);
  btn.setAttribute('aria-expanded', String(on));
}

// ---- Lista de itens ---------------------------------------------------
// Etiqueta do preço sugerido (teste, só admin): "sugerido" ou "à mão ↺" (volta ao sugerido).
function _pbTagSugerido(it) {
  if (!_pbTeste() || !(_pbNum(it.preco_sug) > 0)) return '';
  const info = escapeHTML(it.preco_sug_info || '');
  return _pbR2(it.preco) === _pbR2(it.preco_sug)
    ? `<span class="pbp-tag is-sug" data-pb-sug title="Preço sugerido · ${info}">sugerido</span>`
    : `<button type="button" class="pbp-tag is-mao" data-pb-sug data-pb-acao="sugerido" title="Voltar ao preço sugerido (${escapeHTML(formatCurrency(it.preco_sug))}) · ${info}">à mão ↺</button>`;
}

function renderPBItens() {
  const host = document.getElementById('pb-itens-lista');
  if (!host) return;
  const d = _pbDraft();
  const hib = _pbHibrido(d);
  _pbSyncSistema();
  renderPBBackup();
  if (!d.itens.length) {
    host.innerHTML = `
      <div class="pbp-vazio">
        <i data-lucide="list-plus"></i>
        <p class="pbp-vazio-t">Comece pelos itens</p>
        <p class="pbp-vazio-s">Busque um kit ou equipamento acima, ou crie um item avulso.</p>
        <button type="button" class="pbp-btn" data-pb-acao="catalogo"><i data-lucide="book-open"></i> Abrir catálogo</button>
      </div>`;
    if (window.lucide) lucide.createIcons();
    return;
  }
  // Bateria só aparece como tipo no híbrido (ou se o item já é bateria).
  const opts = (sel) => PB_ITEM_TIPOS.filter((t) => t.v !== 'bateria' || hib || sel === 'bateria')
    .map((t) => `<option value="${t.v}"${t.v === sel ? ' selected' : ''}>${t.label}</option>`).join('');
  host.innerHTML = d.itens.map((it) => {
    const sub = _pbNum(it.qtd) * _pbNum(it.preco);
    const doCatalogo = it.origem !== 'manual';
    const desc = escapeHTML(it.descricao || '');
    return `
      <div class="pbp-it${it.tipo === 'bateria' || (hib && it.tipo === 'inversor') ? ' is-largo' : ''}" data-pb-item="${escapeHTML(it.uid)}">
        ${_pbIcone(it.tipo)}
        <div class="pbp-it-nome">
          ${doCatalogo ? '' : `<select data-pb-f="tipo" class="pbp-input" aria-label="Tipo do item">${opts(it.tipo)}</select>`}
          <input type="text" data-pb-f="descricao" value="${desc}" title="${desc}" placeholder="Descrição do item" aria-label="Descrição do item"
            class="pbp-input pbp-it-desc${doCatalogo ? ' is-cat' : ''}">
          ${doCatalogo ? `<span class="pbp-tag${it.tipo === 'bateria' ? ' is-hib' : ''}">${escapeHTML(_pbTipo(it.tipo).label)}</span>` : ''}
          ${hib && it.tipo === 'inversor' ? '<span class="pbp-tag is-hib">híbrido · aceita bateria</span>' : ''}
          ${_pbTagSugerido(it)}
        </div>
        <button type="button" data-pb-acao="remover" class="pbp-icon-btn is-danger" title="Remover item" aria-label="Remover item"><i data-lucide="trash-2"></i></button>
        <div class="pbp-it-val">
          ${it.tipo === 'bateria' ? `<span class="pbp-kwh"><input type="number" data-pb-f="kwh_un" min="0" step="0.01" value="${escapeHTML(String(it.kwh_un ?? ''))}" placeholder="5,12" class="pbp-input${_pbNum(it.kwh_un) > 0 ? '' : ' is-falta'}" aria-label="kWh de cada bateria"><span>kWh cada</span></span>` : ''}
          <span class="pbp-step">
            <button type="button" data-pb-acao="menos" aria-label="Diminuir quantidade">−</button>
            <input type="number" data-pb-f="qtd" min="0" step="1" value="${escapeHTML(String(it.qtd ?? ''))}" class="pbp-input" aria-label="Quantidade">
            <button type="button" data-pb-acao="mais" aria-label="Aumentar quantidade">+</button>
          </span>
          <span class="pbp-x">×</span>
          <span class="pbp-preco"><span>R$</span><input type="number" data-pb-f="preco" min="0" step="0.01" value="${escapeHTML(String(it.preco ?? ''))}" placeholder="0,00" class="pbp-input" aria-label="Preço unitário"></span>
          <b class="pbp-it-sub" data-pb-sub>${formatCurrency(sub)}</b>
        </div>
      </div>`;
  }).join('');
  if (window.lucide) lucide.createIcons();
}

function _pbAtualizarSubtotalLinha(uid) {
  const d = _pbDraft();
  const it = d.itens.find((x) => x.uid === uid);
  const row = document.querySelector(`[data-pb-item="${CSS.escape(uid)}"] [data-pb-sub]`);
  if (it && row) row.textContent = formatCurrency(_pbNum(it.qtd) * _pbNum(it.preco));
}

function addPBItem(item) {
  const d = _pbDraft();
  d.itens.push(Object.assign({ uid: _pbNovoUid(), origem: 'manual', ref_id: null, tipo: 'outro', descricao: '', qtd: 1, preco: '', potencia_kwp_un: 0 }, item));
  renderPBItens();
  updateEquipamentosPreview();
}

// ---- Catálogo (kits da franquia + equipamentos avulsos) -----------------
let _pbCatFonte = 'kits';
let _pbCatEquip = null;      // cache dos componentes ativos (com preço)
let _pbCatEquipErro = false;

async function _pbCarregarEquipamentos() {
  if (_pbCatEquip) return _pbCatEquip;
  const { data, error } = await supabaseClient
    .from('componentes')
    .select('id, tipo, nome, marca, unidade, potencia_wp, preco_unitario')
    .eq('ativo', true)
    .in('tipo', ['modulo', 'inversor', 'bateria']) // carregador/veículo entram como adicionais (mobilidade.js)
    .order('tipo').order('nome');
  if (error) { _pbCatEquipErro = true; console.error('[proposta-builder] catálogo de equipamentos', error); return []; }
  _pbCatEquipErro = false;
  const lista = data || [];
  if (_pbTeste()) await _pbAnexarPrecoSugerido(lista);
  _pbCatEquip = lista;
  return _pbCatEquip;
}

function abrirPBCatalogo() {
  const box = document.getElementById('pb-catalogo');
  if (!box) return;
  const jaAberto = !box.classList.contains('hidden');
  box.classList.remove('hidden');
  if (!jaAberto) renderPBCatalogo();
  const busca = document.getElementById('pb-catalogo-busca');
  if (busca && document.activeElement !== busca) busca.focus();
}

function fecharPBCatalogo() {
  const box = document.getElementById('pb-catalogo');
  if (box) box.classList.add('hidden');
}

async function renderPBCatalogo() {
  const lista = document.getElementById('pb-catalogo-lista');
  if (!lista) return;
  document.querySelectorAll('[data-pb-cat-fonte]').forEach((b) => {
    const ativo = b.getAttribute('data-pb-cat-fonte') === _pbCatFonte;
    b.classList.toggle('is-on', ativo);
    b.setAttribute('aria-pressed', String(ativo));
  });
  const kits = _pbCatFonte === 'kits';
  const buscaEl = document.getElementById('pb-catalogo-busca');
  if (buscaEl) buscaEl.placeholder = kits ? 'Buscar kit por nome, marca ou potência' : 'Buscar equipamento por nome, marca ou tipo';
  const titulo = document.getElementById('pb-catalogo-titulo');
  const setTitulo = (n) => {
    if (titulo) titulo.textContent = (kits ? 'Kits' : 'Equipamentos') + (n == null ? '' : ` · ${n} ${n === 1 ? 'encontrado' : 'encontrados'}`);
  };
  setTitulo(null);
  const termo = String((document.getElementById('pb-catalogo-busca') || {}).value || '').trim().toLowerCase();
  const casa = (txt) => !termo || String(txt || '').toLowerCase().includes(termo);

  let linhas = [];
  if (_pbCatFonte === 'kits') {
    linhas = (state.data || [])
      .filter((k) => k.ativo !== false && casa(`${k.name} ${k.brand} ${k.power}`))
      .slice(0, 40)
      .map((k) => ({
        chave: 'kit:' + k.id,
        tipo: 'kit',
        titulo: k.name,
        sub: [k.linha === 'promocional' ? 'Promocional' : (window.Campanhas ? Campanhas.rotuloLinha(k.linha) : ''), k.brand, `${_pbKwp(k.power)} kWp`].filter(Boolean).join(' · '),
        preco: _pbNum(k.price),
      }));
  } else {
    lista.innerHTML = `<p class="pbp-cat-msg">Carregando…</p>`;
    const equip = await _pbCarregarEquipamentos();
    if (_pbCatFonte !== 'equipamentos') return; // trocou de aba enquanto carregava
    if (_pbCatEquipErro) {
      lista.innerHTML = `<p class="pbp-cat-msg is-erro">Não foi possível carregar os equipamentos.</p>`;
      return;
    }
    if (!equip.length) {
      lista.innerHTML = `<p class="pbp-cat-msg">Nenhum equipamento cadastrado ainda. Cadastre em Produtos → Equipamentos (com preço) ou use "Item avulso".</p>`;
      return;
    }
    linhas = equip
      .filter((e) => casa(`${e.nome} ${e.marca} ${e.tipo} ${e.potencia_wp}`))
      .slice(0, 60)
      .map((e) => ({
        chave: 'eq:' + e.id,
        tipo: e.tipo,
        titulo: e.nome,
        sub: [_pbTipo(e.tipo).label, e.marca,
          e.potencia_wp ? (e.tipo === 'bateria' ? `${_pbKwh(e.potencia_wp / 1000)} kWh` : `${e.potencia_wp} Wp`) : '',
          e.unidade ? `/${e.unidade}` : ''].filter(Boolean).join(' · '),
        preco: _pbNum(e.preco_unitario) || (e.sugestao ? e.sugestao.preco : 0),
        sugestao: !_pbNum(e.preco_unitario) && e.sugestao ? e.sugestao : null,
      }));
  }

  setTitulo(linhas.length);
  lista.innerHTML = linhas.length
    ? linhas.map((l) => `
        <button type="button" data-pb-cat-add="${escapeHTML(l.chave)}" class="pbp-res">
          ${_pbIcone(l.tipo)}
          <span class="pbp-res-txt">
            <span class="pbp-res-t block">${escapeHTML(l.titulo || '')}</span>
            <span class="pbp-res-s block">${escapeHTML(l.sub)}</span>
          </span>
          <span class="pbp-res-p${l.preco > 0 ? '' : ' is-vazio'}${l.sugestao ? ' is-sug' : ''}"${l.sugestao ? ` title="Preço sugerido · ${escapeHTML(l.sugestao.info)}"` : ''}>${l.preco > 0 ? formatCurrency(l.preco) : 'sem preço'}</span>
          <i data-lucide="circle-plus"></i>
        </button>`).join('')
    : `<p class="pbp-cat-msg">Nada encontrado. Use "Item avulso" para criar um item.</p>`;
  if (window.lucide) lucide.createIcons();
}

function adicionarDoCatalogo(chave) {
  const [fonte, id] = String(chave).split(':');
  if (fonte === 'kit') {
    const k = (state.data || []).find((x) => String(x.id) === id);
    if (!k) return;
    addPBItem({
      origem: 'kit', ref_id: k.id, tipo: 'kit',
      descricao: [k.name, k.brand].filter(Boolean).join(' · '),
      qtd: 1, preco: _pbNum(k.price) || '', potencia_kwp_un: _pbNum(k.power),
    });
  } else if (fonte === 'eq') {
    const e = (_pbCatEquip || []).find((x) => String(x.id) === id);
    if (!e) return;
    const sug = !_pbNum(e.preco_unitario) && e.sugestao ? e.sugestao : null;
    addPBItem({
      origem: 'componente', ref_id: e.id, tipo: e.tipo || 'outro',
      descricao: [e.nome, e.marca].filter(Boolean).join(' · '),
      qtd: 1, preco: _pbNum(e.preco_unitario) || (sug ? sug.preco : ''),
      nome_curto: _pbNomeCurtoComponente(e),
      ...(sug ? { preco_sug: sug.preco, preco_sug_info: sug.info } : {}),
      potencia_kwp_un: e.tipo === 'modulo' ? _pbNum(e.potencia_wp) / 1000 : 0,
      // bateria: no catálogo a capacidade fica em Wh (potencia_wp)
      ...(e.tipo === 'bateria' ? { kwh_un: _pbNum(e.potencia_wp) > 0 ? _pbNum(e.potencia_wp) / 1000 : '', marca: e.marca || '' } : {}),
    });
    if (e.tipo === 'bateria' && !_pbHibrido()) pbEquipSistema('hibrido');
  }
  showToast('Item adicionado');
}

// ---- Resumo / validação -------------------------------------------------
function updateEquipamentosPreview() {
  const draft = _pbDraft();
  const tot = calcularTotaisPersonalizada(draft);

  // Potência: acompanha os módulos/kits enquanto o usuário não digitar outra.
  const potInput = document.getElementById('pb-equip-potencia');
  if (!draft.potenciaManual && potInput && document.activeElement !== potInput) {
    potInput.value = tot.potenciaAuto > 0 ? String(tot.potenciaAuto) : '';
    draft.potencia = potInput.value;
  }
  const potencia = _pbPotenciaEfetiva(draft, tot);
  const editando = Boolean(draft.potenciaManual || draft.potenciaEditando);
  if (potInput) potInput.classList.toggle('hidden', !editando);
  const potBtn = document.getElementById('pb-equip-potencia-editar');
  if (potBtn) {
    const novoModo = editando ? 'auto' : 'editar';
    if (potBtn.dataset.modo !== novoModo) {
      potBtn.dataset.modo = novoModo;
      potBtn.innerHTML = editando ? '<i data-lucide="rotate-ccw"></i> <span>Automática</span>' : '<i data-lucide="pencil"></i> <span>Editar</span>';
      potBtn.title = editando ? 'Voltar a calcular pelos módulos e kits' : 'Digitar a potência à mão';
      if (window.lucide) lucide.createIcons();
    }
  }
  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setTxt('pb-equip-potencia-valor', potencia > 0 ? `${_pbKwp(potencia)} kWp` : '—');
  const hint = document.getElementById('pb-equip-potencia-hint');
  if (hint) {
    const geracao = potencia > 0 ? calcularGeracaoEstimada(potencia, _pbCategoriaPersonalizada(tot.itens), state.pbActiveClient?.hsp) : 0;
    const gerTxt = geracao > 0 ? ` · ≈ ${Math.round(geracao).toLocaleString('pt-BR')} kWh/mês` : '';
    hint.textContent = draft.potenciaManual
      ? `Digitada à mão${tot.potenciaAuto > 0 ? ` (pelos itens: ${_pbKwp(tot.potenciaAuto)} kWp)` : ''}${gerTxt}`
      : (potencia > 0 ? `Pelos módulos e kits${gerTxt}` : 'Some um kit ou módulo, ou clique em Editar');
  }

  setTxt('pb-equip-preview-qtd', tot.itens.length ? `(${tot.itens.length})` : '');
  setTxt('pb-equip-preview-equip', tot.subtotal > 0 ? formatCurrency(tot.subtotal) : '—');
  setTxt('pb-equip-preview-desconto', '− ' + formatCurrency(tot.desconto));
  setTxt('pb-equip-preview-frete', formatCurrency(tot.frete));
  setTxt('pb-equip-preview-total', tot.total > 0 ? formatCurrency(tot.total) : '—');
  document.getElementById('pb-equip-linha-desconto')?.classList.toggle('hidden', !(tot.desconto > 0));
  document.getElementById('pb-equip-linha-frete')?.classList.toggle('hidden', !(tot.frete > 0));
  _pbSyncNome(draft, tot);

  // Híbrido: bateria e backup no resumo; a caixa de aparelhos troca quando entra/sai bateria.
  const hib = _pbHibrido(draft);
  const bat = _pbBateria(tot.itens);
  const ligadoW = hib && bat.qtd ? _pbHibLigadoW(draft) : 0;
  const horas = ligadoW > 0 ? bat.util / (ligadoW / 1000) : 0;
  setTxt('pb-equip-preview-bateria', !bat.qtd ? 'sem bateria agora' : bat.nominal > 0 ? `${_pbKwh(bat.nominal)} kWh` : 'informe os kWh');
  setTxt('pb-equip-preview-backup', horas > 0 ? `≈ ${_pbKwh(horas, 1)} h` : '—');
  document.getElementById('pb-equip-linha-bateria')?.classList.toggle('hidden', !hib);
  document.getElementById('pb-equip-linha-backup')?.classList.toggle('hidden', !(hib && bat.qtd));
  const bkBox = document.getElementById('pb-equip-backup');
  const bkChave = hib ? (bat.qtd ? 'com' : 'sem') : '';
  if (bkBox && bkBox.dataset.estado !== bkChave) { bkBox.dataset.estado = bkChave; renderPBBackup(); }
  const bkResumo = document.querySelector('#pb-equip-backup [data-pb-bk-resumo]');
  if (bkResumo) bkResumo.textContent = `Tudo ligado junto: ${Math.round(ligadoW).toLocaleString('pt-BR')} W${horas > 0 ? ` · a bateria segura ≈ ${_pbKwh(horas, 1)} h` : ''}`;
  document.querySelectorAll('#pb-itens-lista [data-pb-f="kwh_un"]').forEach((el) => el.classList.toggle('is-falta', !(_pbNum(el.value) > 0)));

  const canSubmit = !pbPersonalizadaPendencia(draft, tot);
  const submitBtn = document.getElementById('pb-equip-submit');
  if (submitBtn) {
    submitBtn.disabled = !canSubmit;
    submitBtn.classList.toggle('opacity-50', !canSubmit);
    submitBtn.classList.toggle('cursor-not-allowed', !canSubmit);
  }
  if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
}

function bindEquipUIEvents() {
  const bindings = [
    ['pb-equip-descricao',       'input',  v => { _pbDraft().descricao = v; if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo(); }],
    ['pb-equip-potencia',        'input',  v => { const d = _pbDraft(); d.potencia = v; d.potenciaManual = v !== ''; d.potenciaEditando = true; updateEquipamentosPreview(); }],
    ['pb-equip-desconto',        'input',  v => { _pbDraft().descontoValor = v; updateEquipamentosPreview(); }],
    ['pb-equip-frete',           'input',  v => { _pbDraft().frete = v; updateEquipamentosPreview(); }],
    ['pb-equip-payment-note',    'input',  v => { _pbDraft().paymentNote = v; }],
    ['pb-equip-commercial-note', 'input',  v => { _pbDraft().commercialNote = v; }],
    ['pb-catalogo-busca',        'input',  () => { abrirPBCatalogo(); renderPBCatalogo(); }],
  ];
  bindings.forEach(([id, evt, handler]) => {
    const el = document.getElementById(id);
    if (el && !el.dataset.bound) { el.addEventListener(evt, e => handler(e.target.value)); el.dataset.bound = '1'; }
  });

  const onClick = (id, fn) => {
    const el = document.getElementById(id);
    if (el && !el.dataset.boundClick) { el.addEventListener('click', fn); el.dataset.boundClick = '1'; }
  };
  onClick('pb-itens-add-manual', () => addPBItem({}));
  onClick('pb-itens-add-bateria', () => {
    addPBItem({ tipo: 'bateria', descricao: 'Bateria', kwh_un: '' });
    const ins = document.querySelectorAll('#pb-itens-lista [data-pb-f="descricao"]');
    const ult = ins[ins.length - 1];
    if (ult) { ult.focus(); ult.select(); }
  });
  onClick('pb-equip-sistema', (e) => {
    const b = e.target.closest('[data-sis]');
    if (b) pbEquipSistema(b.dataset.sis);
  });
  _pbBindBackup();
  onClick('pb-catalogo-fechar', fecharPBCatalogo);
  // Nome automático (teste, só admin): Editar abre o campo já com o nome; "Voltar ao automático" limpa.
  onClick('pb-equip-nome-editar', () => {
    const d = _pbDraft();
    const input = document.getElementById('pb-equip-descricao');
    d.nomeEditando = true;
    d.descricao = _pbNomeProposta(Object.assign({}, d, { descricao: '' }), calcularTotaisPersonalizada(d));
    if (input) input.value = d.descricao;
    updateEquipamentosPreview();
    if (input) { input.focus(); input.select(); }
  });
  onClick('pb-equip-nome-hint', (e) => {
    if (!e.target.closest('[data-pb-nome="auto"]')) return;
    const d = _pbDraft();
    d.descricao = '';
    d.nomeEditando = false;
    const input = document.getElementById('pb-equip-descricao');
    if (input) input.value = '';
    updateEquipamentosPreview();
  });
  const nomeInput = document.getElementById('pb-equip-descricao');
  if (nomeInput && !nomeInput.dataset.boundBlur) {
    nomeInput.addEventListener('blur', () => {
      const d = _pbDraft();
      if (d.nomeEditando && !String(d.descricao || '').trim()) { d.nomeEditando = false; updateEquipamentosPreview(); }
    });
    nomeInput.dataset.boundBlur = '1';
  }
  onClick('pb-equip-obs-toggle', () => _pbToggleObs());
  onClick('pb-equip-potencia-editar', () => {
    const d = _pbDraft();
    if (d.potenciaManual || d.potenciaEditando) {
      d.potenciaManual = false;
      d.potenciaEditando = false;
      updateEquipamentosPreview();
      return;
    }
    d.potenciaEditando = true;
    updateEquipamentosPreview();
    const input = document.getElementById('pb-equip-potencia');
    if (input) { input.focus(); input.select(); }
  });

  const descTipo = document.getElementById('pb-equip-desconto-tipo');
  if (descTipo && !descTipo.dataset.bound) {
    descTipo.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pb-desc-tipo]');
      if (!b) return;
      _pbDraft().descontoTipo = b.getAttribute('data-pb-desc-tipo') === 'percent' ? 'percent' : 'value';
      _pbSyncDescontoTipo();
      updateEquipamentosPreview();
    });
    descTipo.dataset.bound = '1';
  }

  // Catálogo: abre ao focar a busca; fecha no X, no Esc ou clicando fora.
  const busca = document.getElementById('pb-catalogo-busca');
  if (busca && !busca.dataset.boundFoco) {
    busca.addEventListener('focus', abrirPBCatalogo);
    busca.addEventListener('keydown', (e) => { if (e.key === 'Escape') { fecharPBCatalogo(); busca.blur(); } });
    busca.dataset.boundFoco = '1';
  }
  if (!document.body.dataset.pbCatFora) {
    document.addEventListener('click', (e) => {
      const box = document.getElementById('pb-catalogo');
      if (!box || box.classList.contains('hidden')) return;
      if (e.target.closest('#pb-catalogo, #pb-catalogo-busca, #pb-catalogo-fonte, [data-pb-acao="catalogo"]')) return;
      fecharPBCatalogo();
    });
    document.body.dataset.pbCatFora = '1';
  }

  // Kits × Equipamentos fica ao lado da busca: troca a fonte e já mostra a lista.
  const fonteBox = document.getElementById('pb-catalogo-fonte');
  if (fonteBox && !fonteBox.dataset.bound) {
    fonteBox.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pb-cat-fonte]');
      if (!b) return;
      _pbCatFonte = b.getAttribute('data-pb-cat-fonte');
      abrirPBCatalogo();
      renderPBCatalogo();
    });
    fonteBox.dataset.bound = '1';
  }

  const catBox = document.getElementById('pb-catalogo');
  if (catBox && !catBox.dataset.bound) {
    catBox.addEventListener('click', (e) => {
      const add = e.target.closest('[data-pb-cat-add]');
      if (add) adicionarDoCatalogo(add.getAttribute('data-pb-cat-add'));
    });
    catBox.dataset.bound = '1';
  }

  const itensHost = document.getElementById('pb-itens-lista');
  if (itensHost && !itensHost.dataset.bound) {
    const editar = (e) => {
      const campo = e.target.getAttribute('data-pb-f');
      const row = e.target.closest('[data-pb-item]');
      if (!campo || !row) return;
      const uid = row.getAttribute('data-pb-item');
      const it = _pbDraft().itens.find((x) => x.uid === uid);
      if (!it) return;
      it[campo] = e.target.value;
      if (campo === 'descricao') e.target.title = e.target.value;
      if (campo === 'qtd' || campo === 'preco') _pbAtualizarSubtotalLinha(uid);
      if (campo === 'preco') {
        const tag = row.querySelector('[data-pb-sug]');
        const nova = _pbTagSugerido(it);
        if (tag && nova && tag.outerHTML !== nova) tag.outerHTML = nova;
      }
      if (campo === 'tipo' && e.type === 'change') { renderPBItens(); }
      updateEquipamentosPreview();
    };
    itensHost.addEventListener('input', editar);
    itensHost.addEventListener('change', editar);
    itensHost.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pb-acao]');
      if (!btn) return;
      const acao = btn.getAttribute('data-pb-acao');
      if (acao === 'catalogo') { abrirPBCatalogo(); return; }
      const row = btn.closest('[data-pb-item]');
      if (!row) return;
      const uid = row.getAttribute('data-pb-item');
      const d = _pbDraft();
      if (acao === 'remover') {
        d.itens = d.itens.filter((x) => x.uid !== uid);
        renderPBItens();
      } else if (acao === 'sugerido') {
        const it = d.itens.find((x) => x.uid === uid);
        if (!it) return;
        it.preco = it.preco_sug;
        renderPBItens();
      } else if (acao === 'mais' || acao === 'menos') {
        const it = d.itens.find((x) => x.uid === uid);
        if (!it) return;
        it.qtd = Math.max(1, Math.round(_pbNum(it.qtd)) + (acao === 'mais' ? 1 : -1));
        const input = row.querySelector('[data-pb-f="qtd"]');
        if (input) input.value = String(it.qtd);
        _pbAtualizarSubtotalLinha(uid);
      }
      updateEquipamentosPreview();
    });
    itensHost.dataset.bound = '1';
  }

  const form = document.getElementById('pb-equip-form');
  if (form && !form.dataset.bound) {
    form.addEventListener('submit', (event) => {
      if (typeof orcamentoAberto === 'function' && orcamentoAberto()) {
        event.preventDefault();
        const btn = document.getElementById('orcamento-gerar');
        if (btn) orcamentoGerar({ currentTarget: btn });
        return;
      }
      handleEquipamentosProposalSubmit(event);
    });
    form.dataset.bound = '1';
  }
}

async function handleEquipamentosProposalSubmit(event) {
  event.preventDefault();
  const draft = _pbDraft();
  const tot = calcularTotaisPersonalizada(draft);
  const potencia = _pbPotenciaEfetiva(draft, tot);

  if (!tot.itens.length) {
    showToast('Adicione pelo menos um item com quantidade.');
    return;
  }
  const semDescricao = tot.itens.find((i) => !String(i.descricao || '').trim());
  if (semDescricao) {
    showToast('Todos os itens precisam de descrição.');
    return;
  }
  if (tot.total <= 0) {
    showToast('O total da proposta precisa ser maior que zero.');
    return;
  }
  if (potencia <= 0) {
    showToast('Informe a potencia do sistema (kWp) para gerar a proposta personalizada.');
    return;
  }
  const hib = _pbHibrido(draft) ? _pbHibridoProposta(draft, tot) : null;
  if (hib && tot.itens.some((i) => i.tipo === 'bateria' && _pbNum(i.kwh_un) <= 0)) {
    showToast('Informe os kWh de cada bateria.');
    return;
  }

  const client = state.pbActiveClient;
  if (!client) return showToast('Nenhum cliente em atendimento!');

  if (!canUsePersonalizada()) {
    console.warn('[proposta-builder] Tentativa bloqueada de gerar proposta personalizada sem permissao (admin/franqueado).');
    showToast('Apenas administrador ou franqueado pode gerar proposta personalizada.');
    return;
  }

  const submitBtn    = document.getElementById('pb-equip-submit');
  const originalText = submitBtn ? submitBtn.innerHTML : '';
  if (submitBtn) {
    submitBtn.disabled  = true;
    submitBtn.innerHTML = '<i data-lucide="loader-2" class="w-4 h-4 animate-spin inline mr-1"></i> GERANDO...';
    lucide.createIcons();
  }

  // Itens gravados na proposta (sem custo: a proposta é visível ao vendedor dono).
  const itensSalvos = tot.itens.map((i) => ({
    origem:  i.origem === 'kit' || i.origem === 'componente' ? i.origem : 'manual',
    ref_id:  i.ref_id || null,
    tipo:    i.tipo || 'outro',
    descricao: String(i.descricao || '').trim(),
    qtd:     _pbNum(i.qtd),
    preco:   _pbR2(i.preco),
    subtotal: _pbR2(_pbNum(i.qtd) * _pbNum(i.preco)),
    potencia_kwp_un: _pbNum(i.potencia_kwp_un),
    ...(i.tipo === 'bateria' ? { kwh_un: _pbNum(i.kwh_un), marca: _pbBateriaMarca(i) } : {}),
  }));
  // Bateria: a capacidade entra no nome (contrato e procuração listam os itens pelo nome).
  itensSalvos.forEach((i) => {
    if (i.tipo === 'bateria' && i.kwh_un > 0 && !/kwh/i.test(i.descricao)) i.descricao = `${i.descricao} · ${_pbKwh(i.kwh_un)} kWh`;
  });
  // No híbrido o PDF mostra placa e inversor mesmo quando são itens avulsos.
  const primeiro = (tipo) => itensSalvos.find((i) => i.tipo === tipo && i.origem === 'componente')
    || (hib ? itensSalvos.find((i) => i.tipo === tipo) : null);
  const modulo = primeiro('modulo');
  const inversor = primeiro('inversor');

  try {
    const seller    = await resolveEffectiveSellerForClient(client);
    const descricao = _pbNomeProposta(draft, tot);
    const descontoValor = _pbR2(Math.max(0, _pbNum(draft.descontoValor)));

    const { data, error } = await supabaseClient.from('propostas').insert([{
      proposal_mode:           'PERSONALIZADA',
      vendedor_email:          seller.vendedor_email,
      vendedor_nome:           seller.vendedor_nome,
      vendedor_telefone:       seller.vendedor_telefone,
      cliente_id:              client.id,
      cliente_nome:            client.nome,
      cliente_telefone:        client.telefone,
      cliente_cidade:          client.cidade,
      kit_nome:                descricao,
      kit_brand:               '',
      kit_power:               potencia,
      kit_price:               tot.total,
      kit_list_price:          tot.total,
      geracao_estimada:        calcularGeracaoEstimada(potencia, _pbCategoriaPersonalizada(tot.itens), client.hsp),
      consumo_medio:           typeof pbConsumoMedioProposta === 'function' ? pbConsumoMedioProposta() : null,
      custom_system_power_kwp: potencia,
      custom_equipment_price:  tot.equipamentos,
      custom_service_price:    tot.servicos,
      custom_subtotal_price:   tot.subtotal,
      custom_frete:            tot.frete,
      custom_price_before_discount: _pbR2(tot.subtotal + tot.frete),
      custom_discount_type:    descontoValor > 0 ? draft.descontoTipo : null,
      custom_discount_value:   descontoValor > 0 ? descontoValor : null,
      custom_total_price:      tot.total,
      custom_totals:           { subtotal: tot.subtotal, equipamentos: tot.equipamentos, servicos: tot.servicos, desconto: tot.desconto, frete: tot.frete, total: tot.total },
      custom_config:           { versao: 2, itens: itensSalvos },
      custom_modulo_id:        modulo ? modulo.ref_id : null,
      custom_modulo_nome:      modulo ? modulo.descricao : null,
      custom_modulo_qty:       modulo ? Math.round(modulo.qtd) : null,
      custom_inversor_id:      inversor ? inversor.ref_id : null,
      custom_inversor_nome:    inversor ? inversor.descricao : null,
      custom_inversor_qty:     inversor ? Math.round(inversor.qtd) : null,
      custom_payment_note:     draft.paymentNote    || null,
      custom_commercial_note:  draft.commercialNote || null,
      franquia_id:             _pbFranquiaDoCliente(client),
      ...(hib ? { hibrido: hib } : {}),
    }]).select();

    if (error) throw error;

    const linkFinal = linkProposta(data[0]);
    handleProposalLinkOpen(linkFinal);

    if (!client.status || client.status === 'NOVO') await cycleClientStatus(client.id, 'NOVO');
    await fetchPropostas();
    if (typeof captureEvent === 'function') {
      captureEvent('proposal_created', { source: 'portal', mode: 'personalizada', itens: itensSalvos.length, hibrido: Boolean(hib) });
    }

    if (submitBtn) {
      submitBtn.innerHTML = '<i data-lucide="check" class="w-4 h-4 inline mr-1"></i> GERADO E COPIADO!';
      submitBtn.classList.remove('btn-primary');
      submitBtn.classList.add('btn-success');
      lucide.createIcons();
      setTimeout(() => {
        submitBtn.innerHTML = originalText;
        submitBtn.classList.remove('btn-success');
        submitBtn.classList.add('btn-primary');
        updateEquipamentosPreview();
        lucide.createIcons();
      }, 3000);
    }
    showToast('PROPOSTA PERSONALIZADA GERADA E LINK COPIADO!');
    showProposalSharePanel(data[0].id, linkFinal);
  } catch (err) {
    console.error('Erro ao gerar proposta personalizada:', err);
    showToast('Erro ao gerar a proposta personalizada. Tente novamente.');
    if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = originalText; lucide.createIcons(); }
  }
}

bindEquipUIEvents();

// Lista de kits do orçamento: uma linha por kit; clicar escolhe e o Gerar fica
// na coluna da direita. Com consumo informado, mostra primeiro os kits perto
// dele (95% a 130% da média) e o resto fica atrás de "Mostrar os outros".
let _pbListaTodos = false;
// Desenhar os ~1000 kits de uma vez travava a tela: vai de 30 em 30 ("Mostrar mais").
// O limite volta pra 30 quando muda o filtro, a busca ou o tipo (a chave muda).
const PB_LISTA_PASSO = 30;
let _pbListaLimite = PB_LISTA_PASSO;
let _pbListaChave = '';

function pbListaMostrarTodos(todos) {
  _pbListaTodos = Boolean(todos);
  renderModalProducts();
}

function pbListaMostrarMais() {
  _pbListaLimite += PB_LISTA_PASSO;
  renderModalProducts();
}

function _pbKitLinhaHTML(item, geracao, r) {
  const id = escapeHTML(String(item.id));
  const pct = r && r.media > 0 ? Math.round(geracao / r.media * 100) : null;
  const rec = Boolean(r?.recomendado && String(r.recomendado.id) === String(item.id));
  const dist = typeof pbKitDistribuidoraNome === 'function' ? pbKitDistribuidoraNome(item) : '';
  const est = item._estrutura_id && typeof pbEstruturaNome === 'function' ? pbEstruturaNome(item._estrutura_id) : '';
  const qtd = Number(item.modulo_qtd) > 0
    ? `<b>${Number(item.modulo_qtd)}</b><small>mód.</small>`
    : `<b>${_pbKwp(item.power)}</b><small>kWp</small>`;
  const temDe = Number(item.list_price) > Number(item.price);
  const faixa = pct == null ? '' : pct < 95 ? ' is-baixo' : pct <= 130 ? ' is-ok' : ' is-sobra';
  const camp = window.Campanhas ? Campanhas.daLinha(item.linha) : null;
  return `
    <div data-orcamento-kit="${id}" class="pbl-row" role="button" tabindex="0" aria-pressed="false" aria-label="Escolher ${escapeHTML(item.name)}">
      <span class="pbl-qn">${qtd}</span>
      <span class="pbl-tx">
        <b>${_pbKwp(item.power)} kWp${camp ? Campanhas.tagHTML(camp) : ''}${rec ? '<i class="pbl-rec">Recomendado</i>' : ''}</b>
        <small><span class="pbl-nm">${escapeHTML(item.name)}</span><span class="pbl-mt">${dist ? escapeHTML(dist) + ' · ' : ''}${est ? escapeHTML(est) + ' · ' : ''}~${Math.round(geracao).toLocaleString('pt-BR')} kWh/mês</span></small>
      </span>
      ${pct != null ? `<span class="pbl-pc${faixa}" title="Gera ${pct}% da média de consumo">${pct}%<small>do consumo</small></span>` : ''}
      <span class="pbl-pv">${temDe ? `<s>${formatCurrency(item.list_price)}</s>` : ''}<b>${formatCurrency(item.price)}</b></span>
    </div>`;
}

// Padrão: menor preço (pedido do comercial, 25/11).
const PB_ORDENS = { preco: 'Menor preço', preco_desc: 'Maior preço', potencia: 'Menor potência', potencia_desc: 'Maior potência' };
const PB_ORDEM_PADRAO = 'preco';
function pbOrdemCardHTML() {
  const ordem = PB_ORDENS[state.pbOrdem] ? state.pbOrdem : PB_ORDEM_PADRAO;
  return `<label class="pbd-forn-campo pbl-ordem"><i data-lucide="arrow-down-up" class="pbd-forn-ic"></i><span class="pbd-forn-cap">Ordenar os kits por</span><select class="v2-select" data-titulo="Ordenar os kits por" aria-label="Ordenar os kits" onchange="pbOrdenar(this.value)">${Object.entries(PB_ORDENS)
    .map(([v, t]) => `<option value="${v}"${v === ordem ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
}
// Sem lista na tela (buscando os kits, filtro sem resultado): o cartão fica na grade dos filtros mesmo assim.
function pbOrdemSoNaGrade() {
  const slot = document.getElementById('pb-forn-ordem');
  if (!slot) return;
  slot.innerHTML = pbOrdemCardHTML();
  if (typeof pbOrdemPosicionar === 'function') pbOrdemPosicionar();
  if (window.uiV2Select) window.uiV2Select.scan(slot);
  if (window.lucide) lucide.createIcons();
}
function pbOrdenar(v) {
  state.pbOrdem = PB_ORDENS[v] ? v : PB_ORDEM_PADRAO;
  renderModalProducts();
}

function renderModalProducts() {
  const container = document.getElementById('pb-products-container');
  const emptyEl   = document.getElementById('pb-empty');

  if (!container || !emptyEl) return;
  // "Ordenar por" antigo (pode estar na grade de filtros): sai; o novo é desenhado no cabeçalho abaixo.
  const ordemSlot = document.getElementById('pb-forn-ordem');
  if (ordemSlot) { ordemSlot.innerHTML = ''; if (typeof pbOrdemPosicionar === 'function') pbOrdemPosicionar(); }

  // Personalizada: a lista de kits fica escondida.
  if (state.pbProposalMode !== PB_PROPOSAL_MODES.PROMOCIONAL) {
    container.classList.add('hidden');
    emptyEl.classList.add('hidden');
    return;
  }

  // Kit híbrido (hibrido.js): bateria, cargas e autonomia no lugar da lista de kits.
  if (typeof hibridoAtivo === 'function' && hibridoAtivo()) {
    emptyEl.classList.add('hidden');
    container.classList.remove('hidden');
    container.className = 'pbl';
    hibridoRenderCorpo(container);
    if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
    return;
  }

  // Modo avançado (kit-montado.js): o vendedor monta o kit; no lugar da lista entram os inversores.
  if (typeof kitMontadoAtivo === 'function' && kitMontadoAtivo()) {
    emptyEl.classList.add('hidden');
    container.classList.remove('hidden');
    container.className = 'pbl';
    kitMontadoRenderLista(container);
    if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
    return;
  }

  // Distribuidora com integração (Admin → Distribuidoras): cota no servidor em vez da tabela.
  if (typeof pbIntegracaoAtual === 'function' && pbIntegracaoAtual()) {
    emptyEl.classList.add('hidden');
    container.classList.remove('hidden');
    container.className = 'pbl';
    const rInt = typeof pbDimResumo === 'function' ? pbDimResumo() : null;
    container.innerHTML = pbIntegracaoPainelHTML(rInt?.placas || null);
    if (window.uiV2Select) window.uiV2Select.scan(container);
    if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
    lucide.createIcons();
    return;
  }

  // Enquanto a aba busca todos os kits, só o aviso (nada de lista pela metade).
  if (typeof pbBuscandoKits === 'function' && pbBuscandoKits()) {
    container.classList.add('hidden');
    emptyEl.classList.add('is-buscando');
    emptyEl.innerHTML = '<i data-lucide="loader-circle"></i><p>Buscando os kits…</p><small>A lista aparece completa em instantes.</small>';
    emptyEl.classList.remove('hidden');
    lucide.createIcons();
    pbOrdemSoNaGrade();
    return;
  }
  if (typeof pbSemPromocionais === 'function' && pbSemPromocionais()) {
    container.classList.add('hidden');
    emptyEl.classList.remove('is-buscando');
    emptyEl.classList.add('is-preparando');
    emptyEl.innerHTML = `<i data-lucide="sparkles"></i><p>${escapeHTML(PB_AVISO_PROMOCIONAIS)}</p>${state.isParceiro ? '' : '<small>Enquanto isso, use o Catálogo completo.</small>'}`;
    emptyEl.classList.remove('hidden');
    lucide.createIcons();
    return;
  }
  if (emptyEl.classList.contains('is-buscando') || emptyEl.classList.contains('is-preparando')) {
    emptyEl.classList.remove('is-buscando', 'is-preparando');
    emptyEl.innerHTML = '<i data-lucide="search-x"></i><p>Nenhum kit atende a este filtro</p>';
    lucide.createIcons();
  }

  // Kits fora de linha (ativo=false) não aparecem para o vendedor.
  let list = (typeof pbKitsOrcamento === 'function' ? pbKitsOrcamento() : (state.data || [])).filter(k => k.categoria === state.pbCategory && k.ativo !== false
    && (typeof pbKitCompativel !== 'function' || pbKitCompativel(k)));

  // HSP da cidade do cliente em atendimento: quando existe, a geração exibida
  // e usada na busca é recalculada com ele (senão vale o _estGeneration da franquia).
  const clienteHsp = Number(state.pbActiveClient?.hsp) > 0 ? Number(state.pbActiveClient.hsp) : null;
  const geracaoDe = (item) => clienteHsp
    ? (calcularGeracaoEstimada(item.power, item.categoria, clienteHsp) || 0)
    : (Number(item._estGeneration ?? calcularGeracaoEstimada(item.power, item.categoria)) || 0);

  if (state.pbSearch) {
    const searchNum = parseInt(state.pbSearch, 10);
    list = list.filter(item => {
      const searchBlob = item._searchBlob || `${item.name || ''} ${item.brand || ''} ${item.power || ''}`.toLowerCase();
      const textMatch = searchBlob.includes(state.pbSearch);
      const generationMatch = !isNaN(searchNum) && Math.abs(geracaoDe(item) - searchNum) <= 50;
      return textMatch || generationMatch;
    });
  }

  // Ordenar por (cabeçalho da lista). Padrão: menor preço (PB_ORDEM_PADRAO).
  const ordem = PB_ORDENS[state.pbOrdem] ? state.pbOrdem : PB_ORDEM_PADRAO;
  if (ordem !== 'potencia') {
    const pot = (k) => Number(k.power) || 0;
    const preco = (k) => Number(k.price) || 0;
    const cmp = {
      potencia_desc: (a, b) => pot(b) - pot(a) || preco(a) - preco(b),
      preco: (a, b) => preco(a) - preco(b) || pot(a) - pot(b),
      preco_desc: (a, b) => preco(b) - preco(a) || pot(a) - pot(b),
    }[ordem];
    list = [...list].sort(cmp);
  }

  if (list.length === 0) {
    container.classList.add('hidden');
    const motivo = !state.pbSearch && typeof pbMotivoSemKit === 'function' ? pbMotivoSemKit(state.pbCategory) : '';
    const txt = emptyEl.querySelector('p');
    if (txt) txt.textContent = motivo || 'Nenhum kit atende a este filtro';
    emptyEl.classList.remove('hidden');
    pbOrdemSoNaGrade();
    return;
  }

  emptyEl.classList.add('hidden');
  container.classList.remove('hidden');
  container.className = 'pbl';

  // Com consumo: só os kits perto dele (+ recomendado e o escolhido); o resto fica no botão.
  const r = typeof pbDimResumo === 'function' ? pbDimResumo() : null;
  const temConsumo = Boolean(r && r.media > 0);
  let visiveis = list;
  let rodape = '';
  if (temConsumo && !state.pbSearch) {
    const escolhido = typeof _orcamentoKitId !== 'undefined' ? _orcamentoKitId : null;
    // "Perto do consumo" respeita a ligação (inversor trifásico só pra ligação trifásica), como o recomendado.
    const serve = (k) => typeof _pbdServeLigacao !== 'function' || _pbdServeLigacao(k);
    const perto = list.filter((k) => (pbDimNaFaixa(k, r) && serve(k))
      || (r.recomendado && String(r.recomendado.id) === String(k.id)) || String(k.id) === String(escolhido));
    const resto = list.length - perto.length;
    if (perto.length && resto > 0) {
      if (_pbListaTodos) {
        rodape = `<button type="button" class="pbl-mais" onclick="pbListaMostrarTodos(false)"><i data-lucide="chevron-up"></i> Mostrar só os kits perto do consumo</button>`;
      } else {
        visiveis = perto;
        rodape = `<button type="button" class="pbl-mais" onclick="pbListaMostrarTodos(true)"><i data-lucide="chevron-down"></i> Mostrar os outros ${resto} ${resto === 1 ? 'kit' : 'kits'}</button>`;
      }
    }
  }
  const chave = `${state.pbCategory}|${state.pbSearch || ''}|${ordem}|${_pbListaTodos}|${visiveis.length}|${visiveis[0]?.id ?? ''}|${visiveis[visiveis.length - 1]?.id ?? ''}`;
  if (chave !== _pbListaChave) { _pbListaChave = chave; _pbListaLimite = PB_LISTA_PASSO; }
  // O kit escolhido nunca some: se estiver mais pra baixo, a lista vai até ele.
  const escolhidoId = typeof _orcamentoKitId !== 'undefined' && _orcamentoKitId != null ? String(_orcamentoKitId) : '';
  const posEscolhido = escolhidoId ? visiveis.findIndex((k) => String(k.id) === escolhidoId) : -1;
  const limite = Math.max(_pbListaLimite, posEscolhido + 1);
  const faltam = visiveis.length - limite;
  if (faltam > 0) {
    visiveis = visiveis.slice(0, limite);
    rodape = `<button type="button" class="pbl-mais" onclick="pbListaMostrarMais()"><i data-lucide="chevron-down"></i> Mostrar mais ${Math.min(PB_LISTA_PASSO, faltam)} ${faltam === 1 ? 'kit' : 'kits'} · faltam ${faltam}</button>` + rodape;
  }

  const tipoNome = state.pbCategory === 'kitsMicro' ? 'com microinversor' : 'com inversor';
  // Na grade dos filtros o cartão fica sempre (senão abre um buraco); no cabeçalho, só com 2+ kits.
  const naGrade = (() => {
    const p = document.getElementById('pb-fornecimento-panel');
    const s = document.getElementById('pb-forn-simples');
    return Boolean(p && s && !p.classList.contains('hidden') && !s.classList.contains('hidden'));
  })();
  const ordenar = list.length > 1 || naGrade ? pbOrdemCardHTML() : '';
  const cabecalho = `<div class="pbl-topo"><p class="pbl-info">${list.length} ${list.length === 1 ? 'kit' : 'kits'} ${tipoNome}${temConsumo ? ` · % = quanto cada um cobre da média de ${Math.round(r.media).toLocaleString('pt-BR')} kWh` : ''}</p>${ordenar}</div>`;

  container.innerHTML = cabecalho
    + `<div class="pbl-lista">${visiveis.map((item) => _pbKitLinhaHTML(item, geracaoDe(item), r)).join('')}</div>`
    + rodape;
  if (typeof pbOrdemPosicionar === 'function') pbOrdemPosicionar();

  if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
  lucide.createIcons();
}

// --- Lookup por ID para evitar JSON em onclick ---
function copyProposalLinkById(kitId, event) {
  if (typeof orcamentoAberto === 'function' && orcamentoAberto()) {
    orcamentoSelecionarKit(kitId);
    return;
  }
  const kit = typeof pbAcharKit === 'function' ? pbAcharKit(kitId) : state.data.find(k => String(k.id) === String(kitId));
  if (!kit) return;
  copyProposalLink(kit, event);
}

// --- Gerar e copiar link ---
function copiarLinkExistente(id, btnElement) {
  const originalHTML = btnElement.innerHTML;
  btnElement.innerHTML = '<i class="w-3 h-3 inline" data-lucide="check"></i> Copiado!';
  lucide.createIcons();

  const linkFinal = linkProposta(id);
  copiarTextoBlindado(linkFinal);
  showToast('LINK DA PROPOSTA COPIADO!');

  setTimeout(() => {
    btnElement.innerHTML = originalHTML;
    lucide.createIcons();
  }, 3000);
}

async function copyProposalLink(kit, event) {
  if (!kit._cotacaoId && !kit._montado && typeof pbKitCompativel === 'function' && !pbKitCompativel(kit)) return showToast('Este kit não está disponível na seleção atual. Escolha outro kit.');
  const client = state.pbActiveClient;
  if (!client) return showToast('Nenhum cliente em atendimento!');
  // Admin com preços de outra unidade na tela: o banco gravaria esse preço na unidade do admin.
  if (state.isAdmin && !kit._cotacaoId && !kit._montado && state.franquiaId && state.adminKitsFranquia
    && state.adminKitsFranquia !== state.franquiaId) {
    return showToast('Os preços na tela são de outra unidade. Feche e abra o orçamento de novo.');
  }

  const btnCopiar   = event.currentTarget;
  const originalText= btnCopiar.innerHTML;
  btnCopiar.innerHTML = '<i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i> GERANDO...';
  lucide.createIcons();

  try {
    // Kit montado no modo avançado: grava a cotação dele antes (o banco trava preço e custo).
    if (kit._montado) {
      kit = await kitMontadoPrepararProposta(kit);
      if (!kit) {
        btnCopiar.innerHTML = originalText;
        lucide.createIcons();
        return;
      }
    }
    const seller = await resolveEffectiveSellerForClient(client);
    // Adicionais de mobilidade elétrica: o banco recalcula o preço (tg_propostas_adicionais).
    const adicionais = typeof mobPayloadProposta === 'function' ? mobPayloadProposta() : null;

    const { data, error } = await supabaseClient.from('propostas').insert([{
      vendedor_email:    seller.vendedor_email,
      vendedor_nome:     seller.vendedor_nome,
      vendedor_telefone: seller.vendedor_telefone,
      cliente_id:        client.id,
      cliente_nome:      client.nome,
      cliente_telefone:  client.telefone,
      cliente_cidade:    client.cidade,
      kit_nome:          kit.name,
      kit_brand:         kit.brand,
      kit_power:         kit.power,
      kit_price:         kit.price,
      kit_list_price:    kit.list_price,
      geracao_estimada:  calcularGeracaoEstimada(kit.power, kit.categoria, client.hsp),
      consumo_medio:     typeof pbConsumoMedioProposta === 'function' ? pbConsumoMedioProposta() : null,
      // kit cotado na distribuidora: o banco copia nome/preço da cotação (cotacao_id)
      source_product_id: kit._cotacaoId ? null : (kit.id || null), // a engenharia acha os equipamentos do kit por aqui
      distribuidora_id: kit._cotacaoId ? null : (kit.distribuidora_id || null),
      ...(kit._cotacaoId ? { cotacao_id: kit._cotacaoId, proposal_mode: 'PROMOCIONAL' } : {}),
      // campanha por desconto (kit do catálogo ou cotação ao vivo): o banco confere e põe o desconto
      ...(kit._campanhaId ? { campanha_id: kit._campanhaId } : {}),
      // kit híbrido: aparelhos e horas de backup pro PDF (hibrido.js)
      ...(kit._hibridoDados ? { hibrido: kit._hibridoDados } : {}),
      // telhado escolhido no catálogo completo: o banco recalcula o preço com essa estrutura
      ...(kit._estrutura_id && !kit._cotacaoId ? { estrutura_id: kit._estrutura_id } : {}),
      ...(adicionais ? { adicionais } : {}),
      franquia_id:       _pbFranquiaDoCliente(client)
    }]).select();

    if (error) throw error;

    const linkFinal = linkProposta(data[0]);

    handleProposalLinkOpen(linkFinal);

    if (!client.status || client.status === 'NOVO') {
      await cycleClientStatus(client.id, 'NOVO');
    }

    await fetchPropostas();
    if (typeof captureEvent === 'function') {
      captureEvent('proposal_created', { source: 'portal', mode: 'promocional' });
    }

    btnCopiar.innerHTML = '<i data-lucide="check" class="w-4 h-4"></i> GERADO E COPIADO!';
    btnCopiar.classList.remove('btn-primary');
    btnCopiar.classList.add('btn-success');
    lucide.createIcons();
    showToast('LINK DA PROPOSTA COPIADO!');
    showProposalSharePanel(data[0].id, linkFinal);

    setTimeout(() => {
      btnCopiar.innerHTML = originalText;
      btnCopiar.classList.remove('btn-success');
      btnCopiar.classList.add('btn-primary');
      lucide.createIcons();
    }, 3000);

  } catch (err) {
    console.error('Erro na geração da proposta personalizada:', err);
    // recusa dos adicionais (sem a chave, item que saiu do catálogo): mostra o motivo do banco
    showToast(err && /adicional|mobilidade/i.test(err.message || '') ? err.message : 'Erro ao gerar a proposta. Tente novamente.');
    btnCopiar.innerHTML = originalText;
    lucide.createIcons();
  }
}

// Gerou a proposta: só copia o link, sem abrir aba nova. A mensagem
// "Proposta pronta!" (showProposalSharePanel) traz WhatsApp, copiar, abrir e PDF.
function handleProposalLinkOpen(link) {
  copiarTextoBlindado(link);
}

// Marca a proposta como ENVIADA no 1º envio (ciclo GERADA→ENVIADA→VISTA→ACEITA).
// Falha silenciosa de propósito: não pode travar o envio do link.
async function marcarPropostaEnviada(propostaId) {
  if (!propostaId) return;
  try {
    const enviadaEm = new Date().toISOString();
    const { error } = await supabaseClient
      .from('propostas')
      .update({ status: 'ENVIADA', enviada_em: enviadaEm })
      .eq('id', propostaId)
      .eq('status', 'GERADA');
    if (error) { console.warn('[propostas] Falha ao marcar ENVIADA.', error); return; }
    const row = (state.propostas || []).find((p) => p.id === propostaId);
    if (row && (!row.status || row.status === 'GERADA')) {
      row.status = 'ENVIADA';
      row.enviada_em = enviadaEm;
    }
    await agendarFollowUpDaProposta(row || (state.propostas || []).find((p) => p.id === propostaId));
  } catch (err) {
    console.warn('[propostas] Falha ao marcar ENVIADA.', err);
  }
}

// Automação: proposta enviada agenda o próprio follow-up (+48h). O follow-up
// esquecido é a causa nº1 de negócio parado — e ninguém agenda na mão (a base
// tinha 681 propostas e ZERO follow-ups). Só age se o cliente não tem um passo
// futuro marcado: nunca sobrescreve decisão de vendedor. Falha silenciosa.
async function agendarFollowUpDaProposta(proposta) {
  try {
    if (!proposta || !proposta.cliente_id) return;
    const client = (state.clientes || []).find((c) => c.id === proposta.cliente_id);
    if (!client) return;

    const jaTemFuturo = client.proxima_acao_em && new Date(client.proxima_acao_em) > new Date();
    if (jaTemFuturo) return;

    const quandoIso = typeof filaDataEm === 'function'
      ? filaDataEm(2)
      : new Date(Date.now() + 48 * 3600000).toISOString();
    const nota = 'Follow-up da proposta enviada';

    const { error } = await supabaseClient.from('clientes')
      .update({ proxima_acao_em: quandoIso, proxima_acao_nota: nota })
      .eq('id', client.id);
    if (error) { console.warn('[propostas] Falha ao agendar follow-up.', error); return; }

    client.proxima_acao_em = quandoIso;
    client.proxima_acao_nota = nota;

    await supabaseClient.from('crm_atividades').insert([{
      cliente_id: client.id,
      franquia_id: client.franquia_id || state.franquiaId,
      autor_email: state.currentUser?.email || 'sistema',
      tipo: 'proxima_acao',
      descricao: `${nota} — ${new Date(quandoIso).toLocaleDateString('pt-BR')}`,
      meta: { origem: 'auto_proposta_enviada', proposta_id: proposta.id },
    }]);
  } catch (err) {
    console.warn('[propostas] Falha ao agendar follow-up.', err);
  }
}

// Painel pós-geração: o passo seguinte óbvio para o vendedor — mandar o link
// direto no WhatsApp DO CLIENTE, sem trocar de app e colar na mão.
function showProposalSharePanel(propostaId, link) {
  const client = state.pbActiveClient;
  const digits = digitsOnly(client?.telefone || '');
  const primeiroNome = String(client?.nome || 'cliente').trim().split(' ')[0];
  const nomeBonito = primeiroNome.charAt(0).toUpperCase() + primeiroNome.slice(1).toLowerCase();
  const waMsg = encodeURIComponent(`Olá, ${nomeBonito}! Segue a sua proposta de energia solar da Ágil Solar: ${link}\nQualquer dúvida, é só me chamar por aqui.`);
  const waLink = digits.length >= 10 ? `https://wa.me/55${digits}?text=${waMsg}` : null;

  closeProposalSharePanel();

  const overlay = document.createElement('div');
  overlay.id = 'pb-share-overlay';
  overlay.className = 'fixed inset-0 z-[97] flex items-center justify-center bg-black/90 backdrop-blur-md p-4';
  overlay.innerHTML = `
    <div class="pbs-card bg-neutral-900 border-2 border-green-600/40 w-full max-w-sm animate-fade-in-up">
      <div class="pbs-hd flex justify-between items-center p-5 border-b border-neutral-800">
        <span class="pbs-ic"><i data-lucide="check"></i></span>
        <p class="pbs-tit text-green-500 text-xs font-black uppercase tracking-[0.2em]">Proposta pronta!</p>
        <button onclick="closeProposalSharePanel()" class="pbs-x text-neutral-500 hover:text-white" aria-label="Fechar"><i data-lucide="x" class="w-5 h-5"></i></button>
        <p class="pbs-sub text-neutral-400 text-xs">O link já foi copiado. Agora é só mandar para <b>${escapeHTML(nomeBonito)}</b>.</p>
      </div>
      <div class="pbs-body p-5 space-y-3">
        ${waLink
          ? `<a href="${waLink}" target="_blank" rel="noopener noreferrer" onclick="marcarPropostaEnviada('${propostaId}')" class="pbs-wa btn btn-success btn-lg btn-block"><i data-lucide="message-circle"></i> Enviar no WhatsApp</a>`
          : '<p class="pbs-aviso text-yellow-500/90 text-[10px] font-bold uppercase tracking-widest">Cliente sem WhatsApp cadastrado. Envie o link copiado por outro canal.</p>'}
        <div class="pbs-tiles space-y-3">
          <button onclick="copiarTextoBlindado('${link}'); marcarPropostaEnviada('${propostaId}'); showToast('LINK COPIADO!'); _pbShareCopiado(this)" class="pbs-tile btn btn-secondary btn-block"><i data-lucide="copy"></i> <span>Copiar link</span></button>
          <a href="${link}" target="_blank" rel="noopener noreferrer" class="pbs-tile btn btn-secondary btn-block"><i data-lucide="external-link"></i> <span>Abrir</span></a>
          <a href="proposta-pdf.html?id=${encodeURIComponent(propostaId)}" target="_blank" rel="noopener noreferrer" class="pbs-tile btn btn-secondary btn-block"><i data-lucide="file-down"></i> <span>Baixar PDF</span></a>
        </div>
        ${typeof orcamentoAberto === 'function' && orcamentoAberto() ? `
        <div class="pb-share-next flex flex-wrap justify-center gap-x-5 gap-y-2 pt-2">
          <button onclick="closeProposalSharePanel()" class="btn btn-ghost btn-sm"><i data-lucide="plus"></i> <span>Outro orçamento</span></button>
          <button onclick="closeProposalSharePanel(); orcamentoVerFicha()" class="btn btn-ghost btn-sm"><i data-lucide="id-card"></i> <span>Ir para a ficha</span></button>
        </div>` : ''}
      </div>
    </div>`;
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeProposalSharePanel(); });
  document.body.appendChild(overlay);
  document.addEventListener('keydown', _pbShareOnKeydown);
  lucide.createIcons();
}

// "Copiar link" fica verde por um instante, pra confirmar o clique ali mesmo.
function _pbShareCopiado(btn) {
  btn.classList.add('ok');
  btn.innerHTML = '<i data-lucide="check"></i> <span>Copiado</span>';
  lucide.createIcons();
  setTimeout(() => {
    if (!btn.isConnected) return;
    btn.classList.remove('ok');
    btn.innerHTML = '<i data-lucide="copy"></i> <span>Copiar link</span>';
    lucide.createIcons();
  }, 1600);
}

function _pbShareOnKeydown(event) {
  if (event.key === 'Escape' && document.getElementById('pb-share-overlay')) closeProposalSharePanel();
}

function closeProposalSharePanel() {
  const el = document.getElementById('pb-share-overlay');
  if (el) el.remove();
  document.removeEventListener('keydown', _pbShareOnKeydown);
}

// ==========================================
// FECHAR VENDA
// ==========================================
let _fechaVendaClientId = null;
// Escolha do kit no modal: aba (propostas | catalogo), filtro do catálogo,
// listas montadas na abertura e o item marcado ({ nome, preco, power, brand, proposta_id }).
const _fv = { aba: 'propostas', filtro: 'todos', propostas: [], catalogo: [], sel: null };

// "KIT 5 MOD. 620W + INV. GOODWE 3KW" → "5 × 620W · Inv. Goodwe 3kW".
// Nome fora desse padrão fica como veio.
function _fvNomeCurto(nome) {
  const s = String(nome || '').trim();
  const m = s.match(/^KIT\s+(\d+)\s*MOD\.?\s*(\d+)\s*W\s*\+\s*(.+)$/i);
  if (!m) return s;
  const resto = m[3].toLowerCase()
    .replace(/(^|[\s(])([a-zà-ú])/g, (_, a, b) => a + b.toUpperCase())
    .replace(/(\d)\s*kw\b/gi, '$1kW');
  return `${m[1]} × ${m[2]}W · ${resto}`;
}
const _fvKwp = (k) => (Number(k) ? `${String(Math.round(Number(k) * 100) / 100).replace('.', ',')} kWp` : '—');
// texto em que a busca procura: nome original, nome curto, kWp e linha
const _fvNorm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/,/g, '.');

function openFechaVenda(clientId) {
  // Pode ser chamado dos cards (clientId presente) ou do botão dentro do modal de proposta
  const client = clientId
    ? state.clientes.find(c => String(c.id) === String(clientId))
    : state.pbActiveClient;

  if (!client) {
    showToast('Cliente não encontrado. Atualize a página.');
    return;
  }

  // Parceiro não registra venda: avisa a unidade e o gestor registra (parceiro.js).
  if (state.isParceiro) {
    if (typeof parceiroAvisarFechamento === 'function') parceiroAvisarFechamento(client.id);
    return;
  }

  _fechaVendaClientId = client.id;
  document.getElementById('fv-client-name').innerText = [client.nome, client.cidade].filter(Boolean).join(' · ');
  document.getElementById('fv-error').classList.add('hidden');

  // Propostas do cliente: match por cliente_id (confiável); fallback por nome
  // só para o legado sem vínculo. Match por nome puro misturava homônimos.
  // state.propostas já vem em ordem desc: a 1ª é a mais recente.
  _fv.propostas = (state.propostas || []).filter((p) => {
    if (p.cliente_id) return String(p.cliente_id) === String(client.id);
    return p.cliente_nome && p.cliente_nome.toUpperCase() === client.nome.toUpperCase();
  }).map((p) => {
    const personalizada = p.proposal_mode === 'PERSONALIZADA' || p.proposal_mode === 'EQUIPAMENTOS';
    const nome = typeof vendaKitResumo === 'function' ? vendaKitResumo({ kit_nome: p.kit_nome, proposta_id: p.id }).nome : (p.kit_nome || 'Proposta');
    const st = typeof propostaStatus === 'function' ? propostaStatus(p) : '';
    return {
      id: 'p:' + p.id, curto: _fvNomeCurto(nome),
      // valor da venda = proposta inteira (kit + adicionais de mobilidade elétrica)
      kit: { nome: p.kit_nome, preco: (Number(personalizada ? (p.custom_total_price || p.kit_price) : p.kit_price) || 0) + (Number(p.adicionais_total) || 0), power: p.kit_power || p.custom_system_power_kwp, brand: p.kit_brand, proposta_id: p.id },
      data: p.created_at, st, vistas: Number(p.vista_count) || 0,
    };
  });

  // Catálogo: kits ativos, do menor para o maior
  _fv.catalogo = (state.data || []).filter((k) => k.ativo !== false)
    .map((k, i) => {
      const curto = _fvNomeCurto(k.name);
      return {
        // micro pela categoria do kit (antes era pelo nome, que nem sempre diz "micro")
        id: 'c:' + (k.id || i), curto, promo: (k.linha || 'catalogo') !== 'catalogo', micro: k.categoria === 'kitsMicro',
        kit: { nome: k.name, preco: k.price, power: k.power, brand: k.brand },
        busca: _fvNorm(`${k.name} ${curto} ${k.brand || ''} ${k.power || ''} kwp ${k.linha === 'promocional' ? 'promocional' : ''}`),
      };
    })
    .sort((a, b) => (Number(a.kit.power) || 0) - (Number(b.kit.power) || 0) || (Number(a.kit.preco) || 0) - (Number(b.kit.preco) || 0));

  // Pré-seleciona a proposta mais recente: na maioria dos casos o kit vendido é o da última proposta.
  _fv.filtro = 'todos';
  _fv.sel = _fv.propostas[0] || null;
  document.getElementById('fv-busca').value = '';
  document.getElementById('fv-n-prop').textContent = String(_fv.propostas.length);
  fvAba(_fv.propostas.length ? 'propostas' : 'catalogo', true);

  // vendedor que vai na venda (mesma regra de resolveEffectiveSellerForClient)
  const vendEl = document.getElementById('fv-vendedor');
  const email = (state.isAdmin || state.isGestor) ? (client.vendedor_email || state.currentUser?.email) : state.currentUser?.email;
  vendEl.textContent = email ? _pbEmailPrefix(email) : '—';
  if (email) _pbResolveSellerNameByEmail(email).then((nome) => { if (nome && _fechaVendaClientId === client.id) vendEl.textContent = nome; }).catch(() => {});

  document.getElementById('fecha-venda-modal').classList.remove('hidden');
  lucide.createIcons();
}

function fvAba(aba, manterSel) {
  _fv.aba = aba;
  document.querySelectorAll('#fv-seg [data-fv-aba]').forEach((b) => b.classList.toggle('on', b.dataset.fvAba === aba));
  document.getElementById('fv-busca-box').classList.toggle('hidden', aba !== 'catalogo');
  // trocar de aba volta para o padrão dela: a proposta mais recente, ou nada no catálogo
  if (!manterSel) _fv.sel = aba === 'propostas' ? (_fv.propostas[0] || null) : null;
  fvPintar();
  if (aba === 'catalogo' && !manterSel && window.matchMedia('(min-width: 601px)').matches) document.getElementById('fv-busca').focus();
}

function fvFiltro(f) {
  _fv.filtro = f;
  fvPintar();
}

function fvSel(id) {
  _fv.sel = [..._fv.propostas, ..._fv.catalogo].find((x) => x.id === id) || null;
  document.getElementById('fv-error').classList.add('hidden');
  fvPintar();
}

function fvPintar() {
  document.querySelectorAll('#fv-chips [data-fv-f]').forEach((b) => b.classList.toggle('on', b.dataset.fvF === _fv.filtro));
  const esc = escapeHTML;
  let lista;
  if (_fv.aba === 'propostas') {
    lista = _fv.propostas;
  } else {
    const termos = _fvNorm(document.getElementById('fv-busca').value).split(/\s+/).filter(Boolean);
    lista = _fv.catalogo.filter((k) => (_fv.filtro === 'todos' || (_fv.filtro === 'promo' ? k.promo : _fv.filtro === 'micro' ? k.micro : !k.micro))
      && termos.every((t) => k.busca.includes(t)));
  }
  const tagSt = { VISTA: 'lar', ACEITA: 'verde' };
  const html = lista.map((x) => {
    const on = _fv.sel && _fv.sel.id === x.id;
    const linha2 = _fv.aba === 'propostas'
      ? `Proposta de ${esc(formatDate(x.data))}${x.st ? `<span class="fv-tag ${tagSt[x.st] || ''}">${esc(x.st.charAt(0) + x.st.slice(1).toLowerCase())}${x.st === 'VISTA' && x.vistas > 1 ? ` ${x.vistas}×` : ''}</span>` : ''}`
      : `${esc(_fvKwp(x.kit.power))}${x.promo ? '<span class="fv-tag lar">Promocional</span>' : ''}`;
    return `<button type="button" role="radio" aria-checked="${on}" class="fv-it ${on ? 'on' : ''}" onclick="fvSel('${esc(x.id)}')" title="${esc(x.kit.nome || '')}">
      <span class="fv-rd"></span><span class="fv-tx"><b>${esc(x.curto || x.kit.nome || 'Kit')}</b><small>${linha2}</small></span>
      <span class="fv-pr"><b>${esc(formatCurrency(Number(x.kit.preco) || 0))}</b>${_fv.aba === 'propostas' ? `<small>${esc(_fvKwp(x.kit.power))}</small>` : ''}</span></button>`;
  }).join('');
  const vazio = _fv.aba === 'propostas'
    ? `<div class="fv-nada">Este cliente ainda não tem proposta.<button type="button" onclick="fvAba('catalogo')">Escolher no catálogo</button></div>`
    : '<div class="fv-nada">Nenhum kit com essa busca</div>';
  document.getElementById('fv-lista').innerHTML = html || vazio;

  const s = _fv.sel;
  document.getElementById('fv-kit-price').textContent = s ? formatCurrency(Number(s.kit.preco) || 0) : '—';
  document.getElementById('fv-kit-power').textContent = s ? _fvKwp(s.kit.power) : '—';
}

function closeFechaVenda() {
  document.getElementById('fecha-venda-modal').classList.add('hidden');
  _fechaVendaClientId = null;
  _fv.sel = null;
}

// Escape do interceptor: marca FECHADO sem criar venda. Existe para o caso
// legado (venda registrada fora da plataforma) — por isso pede confirmação e
// avisa o custo: sem venda não há faturamento, comissão nem ranking.
function fecharSemRegistrarVenda() {
  const clientId = _fechaVendaClientId;
  const client = state.clientes.find((c) => c.id === clientId);
  if (!client) return;

  if (normalizeClientStatus(client.status) === 'FECHADO') {
    closeFechaVenda();
    return;
  }

  showConfirmModal(
    `Marcar ${client.nome} como FECHADO sem registrar a venda? A venda não vai aparecer no seu total do mês, no ranking nem no financeiro.`,
    async () => {
      closeFechaVenda();
      await crmSetClientStatus(clientId, 'FECHADO', null, { skipVenda: true });
    },
    'FECHAR SEM VENDA'
  );
}

async function confirmarFechaVenda() {
  const errEl  = document.getElementById('fv-error');
  const btn    = document.getElementById('btn-confirmar-venda');

  errEl.classList.add('hidden');

  if (btn.disabled) return;
  if (!_fv.sel) {
    errEl.innerText = _fv.aba === 'catalogo' ? 'Escolha na lista o kit que foi vendido.' : 'Escolha a proposta que foi vendida.';
    errEl.classList.remove('hidden');
    return;
  }
  const kit = _fv.sel.kit;

  const client = state.clientes.find(c => c.id === _fechaVendaClientId);
  if (!client || !state.currentUser) {
    errEl.innerText = 'Sessão expirada. Recarregue a página.';
    errEl.classList.remove('hidden');
    return;
  }
  if (!canOperateClientProposalFlow(client)) {
    errEl.innerText = 'Acesso restrito ao cliente selecionado.';
    errEl.classList.remove('hidden');
    return;
  }

  const originalHTML = btn.innerHTML;
  btn.innerHTML = '<i data-lucide="loader-2" class="animate-spin"></i>Registrando...';
  btn.disabled  = true;
  lucide.createIcons();

  try {
    const seller = await resolveEffectiveSellerForClient(client);

    const { data: novaVenda, error: insertError } = await supabaseClient.from('vendas').insert([{
      vendedor_email:    seller.vendedor_email,
      vendedor_nome:     seller.vendedor_nome,
      cliente_id:        client.id,
      cliente_nome:      client.nome,
      cliente_telefone:  client.telefone || '',
      kit_nome:          kit.nome  || '',
      kit_brand:         kit.brand || '',
      kit_power:         Number(kit.power) || 0,
      kit_price:         Number(kit.preco) || 0,
      proposta_id:       kit.proposta_id || null,
      franquia_id:       _pbFranquiaDoCliente(client)
    }]).select('id');

    if (insertError) {
      // Erro mais legível para tabela não existente
      const msg = insertError.code === '42P01'
        ? 'Tabela "vendas" não encontrada no Supabase. Execute o SQL de criação.'
        : (insertError.message || 'Erro ao inserir venda.');
      throw new Error(msg);
    }

    // Atualiza status do cliente para FECHADO localmente + remotamente.
    // Update direto de propósito: não passa por crmSetClientStatus para não
    // reentrar no interceptor que abriu este modal. Follow-up é encerrado junto —
    // cliente ganho não pode continuar na fila do dia.
    const idx = state.clientes.findIndex(c => c.id === client.id);
    if (idx > -1) {
      state.clientes[idx].status = 'FECHADO';
      state.clientes[idx].proxima_acao_em = null;
      state.clientes[idx].proxima_acao_nota = null;
    }
    await supabaseClient.from('clientes')
      .update({ status: 'FECHADO', proxima_acao_em: null, proxima_acao_nota: null })
      .eq('id', client.id);

    // Venda veio de uma proposta? Fecha o ciclo dela: ACEITA.
    if (kit.proposta_id) {
      const { error: aceitaError } = await supabaseClient
        .from('propostas')
        .update({ status: 'ACEITA' })
        .eq('id', kit.proposta_id);
      if (aceitaError) {
        console.warn('[confirmarFechaVenda] Venda registrada, mas falhou ao marcar proposta ACEITA.', aceitaError);
      } else {
        const prop = (state.propostas || []).find((p) => p.id === kit.proposta_id);
        if (prop) prop.status = 'ACEITA';
      }
    }

    // Atualiza lista de vendas (silencioso se der erro)
    await fetchVendas();
    if (typeof captureEvent === 'function') {
      captureEvent('sale_closed', { source: 'portal' });
    }

    closeFechaVenda();
    showSalesCelebration({
      valor:         kit.preco,
      potencia:      kit.power,
      kitNome:       kit.nome,
      cliente:       client.nome,
      vendedorEmail: seller.vendedor_email,
      vendedorNome:  seller.vendedor_nome,
    });
    renderContent();
    // Ficha aberta por baixo? Reflete FECHADO + contador de vendas na hora.
    const fichaAberta = document.getElementById('crm360-overlay')?.classList.contains('is-open');
    if (fichaAberta && typeof renderCrm360 === 'function') renderCrm360();

    // Matriz: oferece gerar contrato/procuração na sequência — só se ainda não
    // foram feitos antes da venda (o comum é fazer antes, pela ficha do cliente).
    // `origem` só existe depois que o modal salvou; a ficha grava só o representante.
    const novaVendaId = novaVenda && novaVenda[0] && novaVenda[0].id;
    if (novaVendaId && !client.documentos_dados?.origem && typeof canGerarDocumentos === 'function' && canGerarDocumentos()) {
      setTimeout(() => showConfirmModal('Venda registrada! Gerar contrato e procuração agora?', () => abrirDocumentosVenda(novaVendaId), 'GERAR AGORA', false), 900);
    }

  } catch (err) {
    console.error('[confirmarFechaVenda]', err);
    errEl.innerText = err.message || 'Erro ao registrar. Tente novamente.';
    errEl.classList.remove('hidden');
  } finally {
    // Garante que o botão SEMPRE volta ao estado original
    btn.innerHTML = originalHTML;
    btn.disabled  = false;
    lucide.createIcons();
  }
}



















// ==========================================
// MOBILIDADE ELÉTRICA · adicionais da proposta solar (10/12/2026)
// ==========================================
// Carregador veicular e scooter/bicicleta elétrica entram como ADICIONAIS do
// orçamento solar: mesmo orçamento, link, PDF e venda. Só quem tem a chave
// "Mobilidade elétrica" no cadastro (state.canMob) vê; admin sempre.
//
// O preço de cada adicional vem do banco (mobilidade_catalogo / mobilidade_cotar):
// custo da distribuidora + frete, no MESMO markup do kit; a instalação do
// carregador é o valor fixo da unidade (Precificação). O navegador manda só
// id, quantidade e "com instalação"; o banco recalcula ao gravar a proposta.
//
// "Tem ou vai ter veículo elétrico?" no consumo soma os kWh da recarga à média
// (pb-dimensionar.js chama mobVeiculosKwh).

const MOB_VEIC_TIPOS = [
  { v: 'carro', label: 'Carro elétrico', kwh: 200 },
  { v: 'moto',  label: 'Scooter / moto elétrica', kwh: 20 },
  { v: 'bike',  label: 'Bicicleta elétrica', kwh: 8 },
];

const _mob = {
  clienteId: null,
  aberto: false,           // cartão aberto sem nada escolhido
  sel: {},                 // componente_id → { qtd, instalacao }
  cat: null,               // { franquia, itens, instalacao } | null
  catCarregando: null,
  catErro: false,
  cot: null,               // { chave, total, itens }
  cotSeq: 0,
  cotTimer: null,
  veic: { clienteId: null, on: false, itens: [] },
};

function mobPode() {
  return Boolean(state.currentUser && (state.isAdmin || state.canMob));
}

function _mobFranquia() {
  const c = state.pbActiveClient;
  if (c && typeof _pbFranquiaDoCliente === 'function') return _pbFranquiaDoCliente(c);
  return state.franquiaId || null;
}

// Adicionais valem nos orçamentos de kit (promocional, campanha, catálogo, cotação
// e kit montado). Itens livres e híbrido têm tela própria: ficam de fora por enquanto.
function mobAtivoNoOrcamento() {
  if (!mobPode() || typeof orcamentoAberto !== 'function' || !orcamentoAberto()) return false;
  if (state.pbProposalMode === PB_PROPOSAL_MODES.PERSONALIZADA) return false;
  if (typeof hibridoAtivo === 'function' && hibridoAtivo()) return false;
  return true;
}

// Cliente novo no orçamento: começa sem adicionais.
function mobClienteSetup(client) {
  const id = client ? client.id : null;
  if (_mob.clienteId === id) return;
  _mob.clienteId = id;
  _mob.sel = {};
  _mob.aberto = false;
  _mob.cot = null;
  if (_mob.veic.clienteId !== id) _mob.veic = { clienteId: id, on: false, itens: [] };
}

async function _mobCarregarCatalogo() {
  const franquia = _mobFranquia();
  if (!mobPode() || !franquia) return null;
  if (_mob.cat && _mob.cat.franquia === franquia) return _mob.cat;
  if (_mob.catCarregando) return _mob.catCarregando;
  _mob.catCarregando = (async () => {
    try {
      const { data, error } = await supabaseClient.rpc('mobilidade_catalogo', { p_franquia: franquia });
      if (error) throw error;
      _mob.cat = { franquia, itens: (data && data.itens) || [], instalacao: Number(data && data.instalacao_carregador) || 0 };
      _mob.catErro = false;
    } catch (err) {
      console.warn('[mobilidade] catálogo', err);
      _mob.catErro = true;
      _mob.cat = null;
    } finally {
      _mob.catCarregando = null;
    }
    if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
    return _mob.cat;
  })();
  return _mob.catCarregando;
}

function _mobItemCat(id) {
  return ((_mob.cat && _mob.cat.itens) || []).find((i) => String(i.componente_id) === String(id)) || null;
}

// Pedido que vai pro banco: [{ componente_id, qtd, instalacao }].
function _mobPedido() {
  return Object.entries(_mob.sel)
    .filter(([id, s]) => s && s.qtd > 0 && _mobItemCat(id))
    .map(([id, s]) => ({ componente_id: id, qtd: s.qtd, instalacao: _mobItemCat(id).tipo === 'carregador' ? s.instalacao !== false : false }));
}
const _mobChave = (p) => JSON.stringify(p);

// Gravado na proposta (proposta-builder.js): null quando não há adicional.
function mobPayloadProposta() {
  if (!mobAtivoNoOrcamento()) return null;
  const pedido = _mobPedido();
  return pedido.length ? { itens: pedido } : null;
}

// Total dos adicionais na tela: o da cotação do banco quando bate com a seleção;
// enquanto ela não volta, a soma do catálogo (preço de 1 unidade).
function mobTotalOrcamento() {
  if (!mobAtivoNoOrcamento()) return 0;
  const pedido = _mobPedido();
  if (!pedido.length) return 0;
  if (_mob.cot && _mob.cot.chave === _mobChave(pedido)) return Number(_mob.cot.total) || 0;
  return pedido.reduce((s, p) => {
    const c = _mobItemCat(p.componente_id);
    return s + (Number(c.preco_unit) || 0) * p.qtd + (p.instalacao ? (_mob.cat.instalacao || 0) * p.qtd : 0);
  }, 0);
}

function _mobCotar() {
  clearTimeout(_mob.cotTimer);
  const pedido = _mobPedido();
  if (!pedido.length) { _mob.cot = null; return; }
  const chave = _mobChave(pedido);
  if (_mob.cot && _mob.cot.chave === chave) return;
  _mob.cotTimer = setTimeout(async () => {
    const seq = ++_mob.cotSeq;
    try {
      const { data, error } = await supabaseClient.rpc('mobilidade_cotar', { p_franquia: _mobFranquia(), p_itens: pedido });
      if (error) throw error;
      if (seq !== _mob.cotSeq) return;
      _mob.cot = { chave, total: Number(data && data.total) || 0, itens: (data && data.itens) || [] };
    } catch (err) {
      console.warn('[mobilidade] cotação', err);
      return;
    }
    if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
  }, 250);
}

function mobQtd(id, delta) {
  const s = _mob.sel[id] || { qtd: 0, instalacao: true };
  s.qtd = Math.max(0, Math.min(20, (s.qtd || 0) + delta));
  _mob.sel[id] = s;
  _mobCotar();
  if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
}

function mobInstalacao(id, on) {
  const s = _mob.sel[id] || { qtd: 0, instalacao: true };
  s.instalacao = Boolean(on);
  _mob.sel[id] = s;
  _mobCotar();
  if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
}

function mobAbrir(on = true) {
  _mob.aberto = Boolean(on);
  if (!on) { _mob.sel = {}; _mob.cot = null; }
  if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
}

function _mobIcone(item) {
  return item.tipo === 'carregador' ? 'plug-zap' : 'bike';
}

// Cartão "Adicionais" na coluna da direita do orçamento (orcamento-tela.js).
function mobLadoHTML() {
  if (!mobAtivoNoOrcamento()) return '';
  const franquia = _mobFranquia();
  if (!_mob.cat || _mob.cat.franquia !== franquia) _mobCarregarCatalogo();
  const pedido = _mobPedido();
  const cab = `<div class="orc-sec"><i data-lucide="plug-zap"></i> Adicionais <span class="mob-sub">mobilidade elétrica</span>${pedido.length || _mob.aberto
    ? '<button type="button" class="orc-link" onclick="mobAbrir(false)">tirar</button>' : ''}</div>`;
  if (!pedido.length && !_mob.aberto) {
    return `${cab}<button type="button" class="mob-abrir" onclick="mobAbrir(true)"><i data-lucide="plus"></i>Carregador veicular ou scooter/bike</button>`;
  }
  let corpo;
  if (_mob.catErro) corpo = '<div class="orc-vazio">Não foi possível carregar os adicionais. Tente de novo.</div>';
  else if (!_mob.cat) corpo = '<div class="orc-vazio"><i data-lucide="loader-2" class="animate-spin"></i> Carregando…</div>';
  else if (!_mob.cat.itens.length) corpo = '<div class="orc-vazio">Nenhum adicional com preço no momento.</div>';
  else {
    corpo = _mob.cat.itens.map((it) => {
      const id = String(it.componente_id);
      const s = _mob.sel[id] || { qtd: 0, instalacao: true };
      const inst = it.tipo === 'carregador' && s.qtd > 0
        ? `<label class="mob-inst"><input type="checkbox" ${s.instalacao !== false ? 'checked' : ''} onchange="mobInstalacao('${escapeHTML(id)}', this.checked)">
            <span>Com instalação${_mob.cat.instalacao > 0 ? ` · ${formatCurrency(_mob.cat.instalacao)}` : ' <small>(valor não definido na Precificação)</small>'}</span></label>` : '';
      return `<div class="mob-it${s.qtd > 0 ? ' is-on' : ''}">
        <span class="mob-ic"><i data-lucide="${_mobIcone(it)}"></i></span>
        <span class="mob-tx"><b>${escapeHTML(it.nome || '')}</b><small>${formatCurrency(Number(it.preco_unit) || 0)}${it.tipo === 'veiculo' ? ' · frete incluso' : ''}</small></span>
        <span class="mob-qtd"><button type="button" aria-label="Menos" onclick="mobQtd('${escapeHTML(id)}', -1)">−</button><b>${s.qtd || 0}</b><button type="button" aria-label="Mais" onclick="mobQtd('${escapeHTML(id)}', 1)">+</button></span>
        ${inst}
      </div>`;
    }).join('');
  }
  const total = mobTotalOrcamento();
  const rod = total > 0 ? `<div class="mob-total"><span>Adicionais</span><b>${formatCurrency(total)}</b></div>
    <p class="mob-nota">O preço do kit não muda. Na proposta do cliente aparece só o total, com os adicionais marcados "Incluso".</p>` : '';
  return `${cab}<div class="mob-card">${corpo}${rod}</div>`;
}

// ---------- consumo do veículo (Dimensionar) ----------

function mobVeiculosKwh() {
  if (!mobPode() || !_mob.veic.on || _mob.veic.clienteId !== (state.pbActiveClient && state.pbActiveClient.id)) return 0;
  return _mob.veic.itens.reduce((s, v) => s + Math.max(0, Number(v.qtd) || 0) * Math.max(0, Number(v.kwh) || 0), 0);
}

function _mobVeicMudou() {
  if (typeof _pbdConsumoMudou === 'function') _pbdConsumoMudou();
  if (typeof pbDimRender === 'function') pbDimRender();
  if (typeof _pbdRenderResultado === 'function') _pbdRenderResultado();
}

function mobVeicLigar(on) {
  const c = state.pbActiveClient;
  if (!c) return;
  if (_mob.veic.clienteId !== c.id) _mob.veic = { clienteId: c.id, on: false, itens: [] };
  _mob.veic.on = Boolean(on);
  if (_mob.veic.on && !_mob.veic.itens.length) _mob.veic.itens.push({ tipo: 'carro', qtd: 1, kwh: 200 });
  _mobVeicMudou();
}

function mobVeicCampo(i, campo, valor) {
  const v = _mob.veic.itens[i];
  if (!v) return;
  if (campo === 'tipo') {
    v.tipo = valor;
    v.kwh = (MOB_VEIC_TIPOS.find((t) => t.v === valor) || MOB_VEIC_TIPOS[0]).kwh;
  } else {
    v[campo] = Math.max(0, Number(String(valor).replace(',', '.')) || 0);
  }
  _mobVeicMudou();
}

function mobVeicAdd() {
  _mob.veic.itens.push({ tipo: 'moto', qtd: 1, kwh: 20 });
  _mobVeicMudou();
}

function mobVeicTirar(i) {
  _mob.veic.itens.splice(i, 1);
  if (!_mob.veic.itens.length) _mob.veic.on = false;
  _mobVeicMudou();
}

// Bloco embaixo do consumo (pb-dimensionar.js → pbDimRender). Só quem tem a chave.
function mobVeicRender() {
  const box = document.getElementById('pbd-veic');
  if (!box) return;
  const c = state.pbActiveClient;
  if (!mobPode() || !c) { box.innerHTML = ''; return; }
  const on = _mob.veic.on && _mob.veic.clienteId === c.id;
  const foco = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.mobF : null;
  const linhas = on ? _mob.veic.itens.map((v, i) => `<div class="mob-veic">
      <select class="pbd-input" data-mob-f="t${i}" onchange="mobVeicCampo(${i}, 'tipo', this.value)" aria-label="Veículo">${MOB_VEIC_TIPOS.map((t) => `<option value="${t.v}" ${t.v === v.tipo ? 'selected' : ''}>${t.label}</option>`).join('')}</select>
      <span class="pbd-cons-un"><input class="pbd-input" type="number" min="1" step="1" inputmode="numeric" data-mob-f="q${i}" value="${v.qtd}" onchange="mobVeicCampo(${i}, 'qtd', this.value)" aria-label="Quantidade"><small>un.</small></span>
      <span class="pbd-cons-un"><input class="pbd-input" type="number" min="0" step="1" inputmode="numeric" data-mob-f="k${i}" value="${v.kwh}" onchange="mobVeicCampo(${i}, 'kwh', this.value)" aria-label="kWh por mês de cada"><small>kWh/mês</small></span>
      <button type="button" class="orc-link" onclick="mobVeicTirar(${i})" aria-label="Tirar veículo">tirar</button>
    </div>`).join('') : '';
  const soma = mobVeiculosKwh();
  box.innerHTML = `<label class="mob-veic-sw"><input type="checkbox" ${on ? 'checked' : ''} onchange="mobVeicLigar(this.checked)">
      <span><b>Tem ou vai ter veículo elétrico?</b><small>Soma o consumo da recarga, pra o sistema já gerar a energia do veículo.</small></span></label>
    ${on ? `${linhas}<button type="button" class="orc-link" onclick="mobVeicAdd()">+ outro veículo</button>
      ${soma > 0 ? `<p class="mob-veic-soma"><i data-lucide="plus-circle"></i>+${Math.round(soma).toLocaleString('pt-BR')} kWh/mês de recarga somados à média</p>` : ''}
      <p class="pbd-hint">Referência (dá pra mudar): carro 150 a 250 kWh/mês, scooter 15 a 30, bicicleta 5 a 10.</p>` : ''}`;
  if (foco) box.querySelector(`[data-mob-f="${foco}"]`)?.focus();
  if (window.lucide) lucide.createIcons();
}

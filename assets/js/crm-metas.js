// ==========================================
// CRM: METAS MENSAIS E COMISSÃO ESTIMADA
// ==========================================
// Por que existe: a plataforma sabia o percentual de comissão de cada vendedor
// (vendedores_stats.comissao_pct) e nunca mostrava. Sem meta e sem ganho à vista,
// registrar a venda no sistema era trabalho sem retorno — e ninguém registrava.
//
// IMPORTANTE: a comissão aqui é ESTIMATIVA comercial (comissao_pct × vendas do
// mês). O valor oficial é apurado no Financeiro (fin_comissoes), que tem regras
// de dedução que este módulo não conhece. A UI diz isso em voz alta.
//
// Depende de: api.js (fetchCrmMetas → state.crmMetas), dashboard.js
// (getDashboardScopedRows), utils.js (formatCurrency, showToast, escapeHTML).

function metaMesAtualKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

// Meta do vendedor no mês; sem meta pessoal, cai na meta da franquia (a linha
// com vendedor_email null).
function getMetaVendedor(email, mesKey = metaMesAtualKey()) {
  const metas = state.crmMetas || [];
  const alvo = String(email || '').trim().toLowerCase();
  const pessoal = metas.find((m) => (
    String(m.mes).slice(0, 10) === mesKey
    && String(m.vendedor_email || '').trim().toLowerCase() === alvo
  ));
  return pessoal ? Number(pessoal.meta_valor) || 0 : 0;
}

function getMetaFranquia(franquiaId, mesKey = metaMesAtualKey()) {
  const meta = (state.crmMetas || []).find((m) => (
    String(m.mes).slice(0, 10) === mesKey
    && !m.vendedor_email
    && String(m.franquia_id) === String(franquiaId)
  ));
  return meta ? Number(meta.meta_valor) || 0 : 0;
}

// Vendas do mês corrente já no escopo de quem está olhando.
function getVendasDoMes(mesKey = metaMesAtualKey()) {
  const alvoMes = mesKey.slice(0, 7);
  return getDashboardScopedRows(state.vendas || [])
    .filter((v) => String(toMonthKey(v.created_at) || '') === alvoMes);
}

// =======================================================================
// RITMO E PREVISÃO (09/12/2026)
// =======================================================================
// Dias úteis = segunda a sexta (feriado não entra). O dia de hoje conta como
// "passado" (já dá pra vender hoje) e também como "restante" no "por dia útil".
// Previsão = vendido ÷ dias úteis passados × dias úteis do mês; fica escondida
// nos 2 primeiros dias úteis, quando uma venda só distorce tudo.
const META_RITMO_MIN_DIAS = 3;

function metaDiasUteis(hoje = new Date()) {
  const ano = hoje.getFullYear();
  const mes = hoje.getMonth();
  const ultimo = new Date(ano, mes + 1, 0).getDate();
  let total = 0;
  let passados = 0;
  for (let d = 1; d <= ultimo; d++) {
    const dow = new Date(ano, mes, d).getDay();
    if (dow === 0 || dow === 6) continue;
    total += 1;
    if (d <= hoje.getDate()) passados += 1;
  }
  const hojeUtil = hoje.getDay() !== 0 && hoje.getDay() !== 6;
  const restantes = total - passados + (hojeUtil ? 1 : 0);
  return { total, passados, restantes };
}

// Tudo que a tela precisa pra mostrar o ritmo de uma meta. Só vale para o mês
// corrente (é o único que a tela mostra).
function metaRitmo(realizado, meta, hoje = new Date()) {
  const { total, passados, restantes } = metaDiasUteis(hoje);
  const r = Number(realizado) || 0;
  const m = Number(meta) || 0;
  const out = {
    total, passados, restantes,
    fracMes: total > 0 ? passados / total : 0,
    esperadoHoje: total > 0 ? m * (passados / total) : 0,
    falta: Math.max(m - r, 0),
    porDia: null,
    previsao: null,
    previsaoPct: null,
    status: null, // 'batida' | 'frente' | 'ritmo' | 'abaixo' | 'sem-venda' | null
  };
  if (m <= 0) return out;
  if (out.falta > 0 && restantes > 0) out.porDia = out.falta / restantes;
  if (r >= m) { out.status = 'batida'; }
  if (passados >= META_RITMO_MIN_DIAS && total > 0) {
    out.previsao = (r / passados) * total;
    out.previsaoPct = Math.round((out.previsao / m) * 100);
    if (!out.status) {
      if (r <= 0) out.status = 'sem-venda';
      else if (out.previsao > m) out.status = 'frente';
      else if (out.previsao >= m * 0.9) out.status = 'ritmo';
      else out.status = 'abaixo';
    }
  }
  return out;
}

const META_STATUS_LABEL = {
  batida: 'Meta batida',
  frente: 'À frente',
  ritmo: 'No ritmo',
  abaixo: 'Abaixo do ritmo',
  'sem-venda': 'Sem venda',
};

function metaUiV2() {
  return document.documentElement.getAttribute('data-ui') === 'v2';
}

function metaPillHTML(status) {
  if (!status) return '';
  return `<span class="mv-pill mv-${status}">${META_STATUS_LABEL[status]}</span>`;
}

// Barra com o tracinho de "onde deveria estar hoje".
// semRitmo: só a barra (sem tracinho), verde se bateu e laranja se não.
function metaTrackHTML(realizado, meta, rit, { grossa = false, semRitmo = false } = {}) {
  const pct = meta > 0 ? Math.min((realizado / meta) * 100, 100) : 0;
  const cor = semRitmo
    ? (meta > 0 && realizado >= meta ? 'ok' : 'warn')
    : (['batida', 'frente', 'ritmo'].includes(rit.status) ? 'ok' : 'warn');
  const marca = !semRitmo && meta > 0 && rit.status !== 'batida'
    ? `<span class="mv-mark" style="left:${(rit.fracMes * 100).toFixed(2)}%"></span>` : '';
  return `
    <div class="mv-track${grossa ? ' big' : ''}">
      <div class="mv-fill ${cor}" style="width:${pct.toFixed(2)}%"></div>
      ${marca}
    </div>`;
}

// =======================================================================
// BLOCO DO VENDEDOR — meta do mês + vendas do mês (comissão oculta, ver abaixo)
// =======================================================================
function renderMetaBlock() {
  // Admin/gestor têm a visão de time na seção admin; aqui é a régua pessoal.
  if (state.isAdmin || state.isGestor) return '';
  if (metaUiV2()) return renderMetaBlockV2();

  const email = state.currentUser?.email || '';
  const mesKey = metaMesAtualKey();
  const vendas = getVendasDoMes(mesKey);
  const realizado = vendas.reduce((s, v) => s + (Number(v.kit_price) || 0), 0);

  const metaPessoal = getMetaVendedor(email, mesKey);
  const metaFranquia = getMetaFranquia(state.franquiaId, mesKey);
  const meta = metaPessoal || metaFranquia;
  const ehMetaDaUnidade = !metaPessoal && metaFranquia > 0;

  const pct = meta > 0 ? Math.min(Math.round((realizado / meta) * 100), 100) : 0;
  const pctReal = meta > 0 ? Math.round((realizado / meta) * 100) : 0;
  const falta = Math.max(meta - realizado, 0);
  const bateu = meta > 0 && realizado >= meta;

  // Comissão estimada REMOVIDA temporariamente (28/09/2026): o cálculo estava
  // errado e o vendedor não deve ver valor de comissão até ser corrigido.
  // No lugar, o card mostra quantidade de vendas e ticket médio do mês.
  const ticketMedio = vendas.length > 0 ? realizado / vendas.length : 0;

  // Sem meta cadastrada não inventamos número.
  const barra = meta > 0
    ? `
      <div class="mt-3">
        <div class="flex items-center justify-between text-[9px] font-black uppercase tracking-widest mb-1.5">
          <span class="text-neutral-500">${formatCurrency(realizado)} de ${formatCurrency(meta)}${ehMetaDaUnidade ? ' <span class="text-neutral-700">(meta da unidade)</span>' : ''}</span>
          <span class="${bateu ? 'text-green-400' : 'text-orange-400'} num">${pctReal}%</span>
        </div>
        <div class="h-2 bg-neutral-900 border border-neutral-800 overflow-hidden">
          <div class="h-full ${bateu ? 'bg-gradient-to-r from-green-600 to-emerald-400' : 'bg-gradient-to-r from-orange-600 to-yellow-500'} transition-all duration-700" style="width: ${Math.max(pct, 1)}%"></div>
        </div>
        <p class="text-[10px] font-bold mt-1.5 ${bateu ? 'text-green-400' : 'text-neutral-500'}">
          ${bateu ? '\u{1F3AF} Meta batida. Daqui pra frente é bônus.' : `Faltam ${formatCurrency(falta)} para bater a meta do mês.`}
        </p>
      </div>`
    : `<p class="text-[10px] font-bold text-neutral-600 mt-2">Nenhuma meta definida para este mês.</p>`;

  return `
    <div class="stagger-2 grid grid-cols-1 md:grid-cols-3 gap-3">
      <div class="md:col-span-2 border border-neutral-800/60 bg-[#080808] p-4">
        <div class="flex items-center gap-2.5">
          <div class="bg-orange-500/10 border border-orange-500/30 p-1.5"><i data-lucide="target" class="w-3.5 h-3.5 text-orange-400"></i></div>
          <span class="text-white font-black text-[11px] uppercase tracking-widest">Meta do mês</span>
        </div>
        ${barra}
      </div>
      <div class="border border-neutral-800/60 bg-[#080808] p-4 flex flex-col justify-between">
        <div class="flex items-center gap-2.5">
          <div class="bg-green-500/10 border border-green-500/30 p-1.5"><i data-lucide="trending-up" class="w-3.5 h-3.5 text-green-400"></i></div>
          <span class="text-white font-black text-[11px] uppercase tracking-widest">Vendas do mês</span>
        </div>
        <div class="mt-3">
          <p class="text-2xl font-black text-green-400 num leading-none">${vendas.length} venda${vendas.length === 1 ? '' : 's'}</p>
          <p class="text-[9px] font-bold text-neutral-600 mt-1.5 uppercase tracking-widest">Ticket médio ${formatCurrency(ticketMedio)}</p>
        </div>
      </div>
    </div>`;
}

// Cartão do vendedor no visual novo: meta + ritmo + previsão + vendas do mês.
function renderMetaBlockV2() {
  const email = state.currentUser?.email || '';
  const mesKey = metaMesAtualKey();
  const vendas = getVendasDoMes(mesKey);
  const realizado = vendas.reduce((s, v) => s + (Number(v.kit_price) || 0), 0);
  const ticketMedio = vendas.length > 0 ? realizado / vendas.length : 0;

  const metaPessoal = getMetaVendedor(email, mesKey);
  const metaFranquia = getMetaFranquia(state.franquiaId, mesKey);
  const meta = metaPessoal || metaFranquia;
  const ehMetaDaUnidade = !metaPessoal && metaFranquia > 0;

  // Meta da unidade comparada com as vendas de UMA pessoa sempre dá "abaixo";
  // nesse caso o ritmo não aparece, só a barra (como era antes).
  const rit = metaRitmo(realizado, metaPessoal);
  const pctReal = meta > 0 ? Math.round((realizado / meta) * 100) : 0;
  const mesLabel = formatMonthLabel(mesKey.slice(0, 7));

  const miniVendas = `
    <div class="mv-mini">
      <span>Vendas do mês</span>
      <b>${vendas.length} venda${vendas.length === 1 ? '' : 's'}</b>
      <small>ticket médio ${formatCurrency(ticketMedio)}</small>
    </div>`;

  if (meta <= 0) {
    return `
      <div class="mv-card">
        <div class="mv-head">
          <div class="mv-title"><i data-lucide="target"></i><span>Meta · ${escapeHTML(mesLabel)}</span></div>
        </div>
        <p class="mv-note">Nenhuma meta definida para este mês.</p>
        <div class="mv-minis">${miniVendas}</div>
      </div>`;
  }

  const comRitmo = !ehMetaDaUnidade;
  const minis = [];
  if (comRitmo && rit.status === 'batida') {
    minis.push(`<div class="mv-mini"><span>Acima da meta</span><b>${formatCurrency(realizado - meta)}</b><small>daqui pra frente é bônus</small></div>`);
  } else if (comRitmo) {
    minis.push(rit.previsao !== null
      ? `<div class="mv-mini"><span>No ritmo atual você fecha em</span><b>${formatCurrency(rit.previsao)}</b><small>${rit.previsaoPct}% da meta</small></div>`
      : `<div class="mv-mini"><span>Previsão do mês</span><b>—</b><small>aparece a partir do ${META_RITMO_MIN_DIAS}º dia útil</small></div>`);
    if (rit.porDia !== null) {
      minis.push(`<div class="mv-mini"><span>Precisa vender por dia útil</span><b>${formatCurrency(rit.porDia)}</b><small>faltam ${formatCurrency(rit.falta)}</small></div>`);
    }
    minis.push(`<div class="mv-mini"><span>Dias úteis</span><b>${rit.restantes} restante${rit.restantes === 1 ? '' : 's'}</b><small>de ${rit.total} no mês</small></div>`);
  }
  minis.push(miniVendas);

  const linhaHoje = comRitmo && rit.status !== 'batida'
    ? `<p class="mv-hoje"><span class="mv-mark-leg"></span>Hoje deveria estar em ${formatCurrency(rit.esperadoHoje)}</p>`
    : '';
  const notaUnidade = ehMetaDaUnidade
    ? `<p class="mv-note">Essa é a meta da unidade inteira. O ritmo aparece quando o gestor definir a sua meta individual.</p>`
    : '';

  return `
    <div class="mv-card">
      <div class="mv-head">
        <div class="mv-title"><i data-lucide="target"></i><span>Meta · ${escapeHTML(mesLabel)}${ehMetaDaUnidade ? ' (da unidade)' : ''}</span></div>
        ${comRitmo ? metaPillHTML(rit.status) : ''}
      </div>
      <div class="mv-big">
        <b>${formatCurrency(realizado)}</b>
        <span>de ${formatCurrency(meta)} · ${pctReal}%</span>
      </div>
      ${metaTrackHTML(realizado, meta, rit, { grossa: true, semRitmo: !comRitmo })}
      ${linhaHoje}
      ${notaUnidade}
      <div class="mv-minis">${minis.join('')}</div>
    </div>`;
}

// =======================================================================
// EDITOR DE METAS (admin/gestor)
// =======================================================================
function canManageMetas() {
  return Boolean(state.isAdmin || state.isGestor);
}

// Vendedores da franquia com atividade recente (propostas/vendas/clientes).
// Não existe lista de "vendedores da unidade" no state; derivamos dos dados.
function _metasVendedoresDaFranquia(franquiaId) {
  const emails = new Set();
  const coleta = (rows) => (rows || []).forEach((r) => {
    if (!r?.vendedor_email) return;
    if (franquiaId && String(r.franquia_id) !== String(franquiaId)) return;
    emails.add(String(r.vendedor_email).trim().toLowerCase());
  });
  coleta(state.clientes);
  coleta(state.propostas);
  coleta(state.vendas);
  return [...emails].sort();
}

function openMetasEditor() {
  if (!canManageMetas()) { showToast('Acesso restrito.'); return; }

  const existing = document.getElementById('metas-overlay');
  if (existing) existing.remove();

  // Admin consolidado não tem uma franquia única para editar: usa o recorte ativo.
  const franquiaId = (state.isAdmin && state.adminViewAll && state.adminScopeFranquiaId && state.adminScopeFranquiaId !== 'all')
    ? state.adminScopeFranquiaId
    : state.franquiaId;

  if (!franquiaId) {
    showToast('Escolha uma franquia no seletor antes de definir metas.');
    return;
  }

  const mesKey = metaMesAtualKey();
  const vendedores = _metasVendedoresDaFranquia(franquiaId);
  const metaUnidade = getMetaFranquia(franquiaId, mesKey);
  const nomeFranquia = typeof getFranquiaNameById === 'function' ? getFranquiaNameById(franquiaId) : '';

  const overlay = document.createElement('div');
  overlay.id = 'metas-overlay';
  overlay.className = 'fixed inset-0 z-[96] flex items-center justify-center bg-black/90 backdrop-blur-md p-4';
  overlay.dataset.franquia = franquiaId;
  overlay.innerHTML = `
    <div class="bg-neutral-900 border-2 border-orange-600/50 w-full max-w-lg max-h-[85vh] flex flex-col shadow-[0_0_50px_rgba(234,88,12,0.2)] animate-fade-in-up">
      <div class="flex justify-between items-center p-5 border-b border-neutral-800 bg-black/50 shrink-0">
        <div>
          <p class="text-[9px] text-orange-500 font-black uppercase tracking-widest">${escapeHTML(nomeFranquia)} · ${formatMonthLabel(mesKey.slice(0, 7))}</p>
          <h2 class="text-sm font-black text-white uppercase tracking-tighter">Metas do mês</h2>
        </div>
        <button type="button" onclick="document.getElementById('metas-overlay').remove()" class="text-neutral-500 hover:text-red-500 transition-colors"><i data-lucide="x" class="w-6 h-6"></i></button>
      </div>
      <div class="p-5 space-y-4 overflow-y-auto flex-1">
        <div>
          <p class="text-[10px] text-orange-500/80 font-black uppercase tracking-widest mb-1.5">Meta da unidade (R$)</p>
          <input id="meta-unidade" type="number" min="0" step="1000" value="${metaUnidade || ''}" placeholder="0"
            class="w-full bg-black border border-neutral-700 focus:border-orange-500 px-3 py-2.5 text-white font-bold text-sm num transition-all">
          <p class="text-[9px] text-neutral-600 font-medium mt-1">Vale para quem não tem meta individual.</p>
        </div>
        <div class="border-t border-neutral-800 pt-4">
          <p class="text-[10px] text-orange-500/80 font-black uppercase tracking-widest mb-2">Metas individuais (R$)</p>
          ${vendedores.length === 0
            ? '<p class="text-[11px] text-neutral-600 font-medium">Nenhum vendedor com movimento nesta unidade ainda.</p>'
            : `<div class="space-y-2">${vendedores.map((email) => `
                <div class="flex items-center gap-2">
                  <span class="flex-1 min-w-0 text-[11px] font-bold text-neutral-300 truncate" title="${escapeHTML(email)}">${escapeHTML(email.split('@')[0])}</span>
                  <input data-vendedor="${escapeHTML(email)}" type="number" min="0" step="1000" value="${getMetaVendedor(email, mesKey) || ''}" placeholder="—"
                    class="meta-vendedor-input w-32 bg-black border border-neutral-700 focus:border-orange-500 px-2.5 py-1.5 text-white font-bold text-xs num transition-all">
                </div>`).join('')}</div>`}
        </div>
        <p id="metas-erro" class="hidden text-red-500 text-xs font-bold bg-red-500/10 border border-red-500/20 p-2.5"></p>
      </div>
      <div class="p-5 border-t border-neutral-800 bg-black/50 shrink-0">
        <button type="button" id="metas-salvar" onclick="salvarMetas()" class="btn btn-primary btn-lg btn-block">
          <i data-lucide="save"></i> Salvar metas
        </button>
      </div>
    </div>`;

  document.body.appendChild(overlay);
  lucide.createIcons();
}

async function salvarMetas() {
  const overlay = document.getElementById('metas-overlay');
  if (!overlay || !canManageMetas()) return;

  const btn = document.getElementById('metas-salvar');
  const errEl = document.getElementById('metas-erro');
  const franquiaId = overlay.dataset.franquia;
  const mesKey = metaMesAtualKey();

  errEl.classList.add('hidden');
  btn.disabled = true;
  const originalHTML = btn.innerHTML;
  btn.innerHTML = '<i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i> SALVANDO...';
  lucide.createIcons();

  try {
    const linhas = [];
    const unidadeVal = Number(document.getElementById('meta-unidade').value) || 0;
    if (unidadeVal > 0) {
      linhas.push({ franquia_id: franquiaId, vendedor_email: null, mes: mesKey, meta_valor: unidadeVal });
    }
    overlay.querySelectorAll('.meta-vendedor-input').forEach((input) => {
      const valor = Number(input.value) || 0;
      if (valor > 0) {
        linhas.push({ franquia_id: franquiaId, vendedor_email: input.dataset.vendedor, mes: mesKey, meta_valor: valor });
      }
    });

    if (linhas.length === 0) {
      throw new Error('Defina ao menos uma meta.');
    }

    // O índice único é (franquia_id, mes, coalesce(vendedor_email,'')) — uma
    // expressão, que o onConflict do PostgREST não aceita por nome de coluna.
    // Por isso: apaga as linhas do mês e regrava (o volume é de uma unidade).
    const { error: delError } = await supabaseClient.from('crm_metas')
      .delete().eq('franquia_id', franquiaId).eq('mes', mesKey);
    if (delError) throw new Error(delError.message || 'Falha ao limpar as metas anteriores.');

    const { error: insError } = await supabaseClient.from('crm_metas').insert(linhas);
    if (insError) throw new Error(insError.message || 'Falha ao gravar as metas.');

    await fetchCrmMetas();
    overlay.remove();
    showToast('METAS ATUALIZADAS');
    renderContent();
  } catch (err) {
    console.error('[metas] Falha ao salvar.', err);
    errEl.innerText = err.message || 'Erro ao salvar. Tente novamente.';
    errEl.classList.remove('hidden');
    btn.disabled = false;
    btn.innerHTML = originalHTML;
    lucide.createIcons();
  }
}

// =======================================================================
// VISÃO DE TIME (admin/gestor) — metas vs realizado
// =======================================================================
function renderMetasEquipeBlock() {
  if (!canManageMetas()) return '';

  const mesKey = metaMesAtualKey();
  const vendas = getVendasDoMes(mesKey);

  const porVendedor = {};
  vendas.forEach((v) => {
    const email = String(v.vendedor_email || '').trim().toLowerCase();
    if (!email) return;
    porVendedor[email] = (porVendedor[email] || 0) + (Number(v.kit_price) || 0);
  });

  // Todo mundo com meta no mês entra, mesmo sem ter vendido nada (é justamente
  // quem o gestor precisa ver).
  (state.crmMetas || [])
    .filter((m) => String(m.mes).slice(0, 10) === mesKey && m.vendedor_email)
    .forEach((m) => {
      const email = String(m.vendedor_email).trim().toLowerCase();
      if (porVendedor[email] === undefined) porVendedor[email] = 0;
    });

  const linhas = Object.entries(porVendedor)
    .map(([email, realizado]) => ({ email, realizado, meta: getMetaVendedor(email, mesKey) }))
    .sort((a, b) => b.realizado - a.realizado);

  const btnEditar = `<button onclick="openMetasEditor()" class="btn btn-secondary btn-sm"><i data-lucide="target"></i> Definir metas</button>`;

  if (metaUiV2()) return renderMetasEquipeV2(linhas, mesKey, btnEditar);

  if (linhas.length === 0) {
    return `
      <div class="border border-neutral-800/60 bg-[#080808] p-4 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <p class="text-white font-black text-[11px] uppercase tracking-widest">Metas do time</p>
          <p class="text-[10px] font-bold text-neutral-600 mt-0.5">Nenhuma meta definida e nenhuma venda no mês.</p>
        </div>
        ${btnEditar}
      </div>`;
  }

  return `
    <div class="border border-neutral-800/60 bg-[#080808]">
      <div class="px-4 py-3 border-b border-neutral-800/60 flex items-center justify-between gap-3 flex-wrap">
        <div class="flex items-center gap-2.5">
          <div class="bg-orange-500/10 border border-orange-500/30 p-1.5"><i data-lucide="target" class="w-3.5 h-3.5 text-orange-400"></i></div>
          <span class="text-white font-black text-[11px] uppercase tracking-widest">Metas do time · ${formatMonthLabel(mesKey.slice(0, 7))}</span>
        </div>
        ${btnEditar}
      </div>
      <div class="p-3 space-y-2.5">
        ${linhas.map((l) => {
          const pct = l.meta > 0 ? Math.round((l.realizado / l.meta) * 100) : 0;
          const bateu = l.meta > 0 && l.realizado >= l.meta;
          return `
            <div>
              <div class="flex items-center justify-between gap-2 text-[10px] font-bold mb-1">
                <span class="text-neutral-300 truncate">${escapeHTML(l.email.split('@')[0])}</span>
                <span class="shrink-0 num ${bateu ? 'text-green-400' : 'text-neutral-400'}">
                  ${formatCurrency(l.realizado)}${l.meta > 0 ? ` <span class="text-neutral-700">/ ${formatCurrency(l.meta)}</span>` : ' <span class="text-neutral-700">(sem meta)</span>'}
                </span>
              </div>
              <div class="h-1.5 bg-neutral-900 border border-neutral-800/60 overflow-hidden">
                <div class="h-full ${bateu ? 'bg-green-500' : 'bg-orange-500'} transition-all duration-700" style="width: ${Math.min(Math.max(pct, l.meta > 0 ? 1 : 0), 100)}%"></div>
              </div>
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

// Visão de time no visual novo: cada vendedor com o tracinho de "hoje",
// a previsão do mês e a etiqueta de ritmo. Ordem: quem precisa de atenção
// primeiro (sem venda / abaixo do ritmo), depois o resto pelo vendido.
function renderMetasEquipeV2(linhas, mesKey, btnEditar) {
  const mesLabel = formatMonthLabel(mesKey.slice(0, 7));
  const { total, passados } = metaDiasUteis();
  const nome = (email) => (typeof dashVendedorNome === 'function' ? dashVendedorNome(email) : email.split('@')[0]);

  if (linhas.length === 0) {
    return `
      <div class="mv-card">
        <div class="mv-head">
          <div><div class="mv-title"><i data-lucide="target"></i><span>Metas do time · ${escapeHTML(mesLabel)}</span></div>
          <p class="mv-note">Nenhuma meta definida e nenhuma venda no mês.</p></div>
          ${btnEditar}
        </div>
      </div>`;
  }

  const peso = { 'sem-venda': 0, abaixo: 1, ritmo: 2, frente: 3, batida: 4 };
  const comRitmo = linhas.map((l) => ({ ...l, rit: metaRitmo(l.realizado, l.meta) }))
    .sort((a, b) => {
      const pa = a.rit.status ? peso[a.rit.status] : 5;
      const pb = b.rit.status ? peso[b.rit.status] : 5;
      return pa - pb || b.realizado - a.realizado;
    });

  const linhasHTML = comRitmo.map((l) => {
    const r = l.rit;
    let info = '';
    if (l.meta <= 0) info = 'Sem meta definida';
    else if (r.status === 'batida') info = `Bateu a meta · ${formatCurrency(l.realizado - l.meta)} acima`;
    else if (r.status === 'sem-venda') info = `Nenhuma venda no mês${r.porDia !== null ? ` · precisa ${formatCurrency(r.porDia)}/dia útil` : ''}`;
    else if (r.previsao !== null) {
      info = `Previsão ${formatCurrency(r.previsao)} (${r.previsaoPct}%)`;
      if (r.status === 'abaixo' && r.porDia !== null) info += ` · precisa ${formatCurrency(r.porDia)}/dia útil`;
    } else info = `Faltam ${formatCurrency(r.falta)}`;
    return `
      <div class="mv-row">
        <div class="mv-row-top">
          <b title="${escapeHTML(l.email)}">${escapeHTML(nome(l.email))}</b>
          <span>${formatCurrency(l.realizado)}${l.meta > 0 ? ` / ${formatCurrency(l.meta)}` : ''}</span>
        </div>
        ${l.meta > 0 ? metaTrackHTML(l.realizado, l.meta, r) : ''}
        <div class="mv-row-foot">
          <small>${info}</small>
          ${metaPillHTML(r.status)}
        </div>
      </div>`;
  }).join('');

  return `
    <div class="mv-card">
      <div class="mv-head">
        <div>
          <div class="mv-title"><i data-lucide="target"></i><span>Metas do time · ${escapeHTML(mesLabel)}</span></div>
          <p class="mv-sub">Dia útil ${passados} de ${total} · <span class="mv-mark-leg"></span>onde deveria estar hoje</p>
        </div>
        ${btnEditar}
      </div>
      <div class="mv-rows">${linhasHTML}</div>
    </div>`;
}

// ==========================================
// APP: ORQUESTRADOR PRINCIPAL
// ==========================================

// --- Relógio ao vivo (Dashboard) ---
let _clockInterval = null;

function startDashboardClock() {
  // Evita acumular múltiplos intervals quando o dashboard é re-renderizado.
  if (_clockInterval) clearInterval(_clockInterval);

  const tick = () => {
    const el = document.getElementById('dashboard-clock');
    if (!el) return;
    el.textContent = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
  };
  tick();
  _clockInterval = setInterval(tick, 1000);
}

function stopDashboardClock() {
  if (_clockInterval) { clearInterval(_clockInterval); _clockInterval = null; }
}

let _appLucideCreateIconsRaf = null;

function queueAppLucideCreateIcons() {
  if (!window.lucide || typeof window.lucide.createIcons !== 'function') return;
  if (_appLucideCreateIconsRaf) return;

  _appLucideCreateIconsRaf = window.requestAnimationFrame(() => {
    _appLucideCreateIconsRaf = null;
    window.lucide.createIcons();
  });
}

const ADMIN_PREFS_KEY = 'admin_qol_prefs_v1';

function userCanAccessAdminPanel() {
  return Boolean(state.isAdmin || state.isGestor);
}

function _buildAdminPrefsSnapshot() {
  return {
    adminViewAll: Boolean(state.adminViewAll),
    adminScopeFranquiaId: state.adminScopeFranquiaId || 'all',
    adminClientesViewMode: state.adminClientesViewMode || 'list',
    adminClientesFilters: { ...(state.adminClientesFilters || {}) },
    adminVendasFilters: { ...(state.adminVendasFilters || {}) },
  };
}

function persistAdminPreferences() {
  if (!state.isAdmin) return;
  try {
    localStorage.setItem(ADMIN_PREFS_KEY, JSON.stringify(_buildAdminPrefsSnapshot()));
  } catch (error) {
    console.warn('[persistAdminPreferences] Falha ao salvar preferencias.', error);
  }
}

function hydrateAdminPreferences() {
  if (!state.isAdmin || state.adminPrefsLoaded) return;

  try {
    const raw = localStorage.getItem(ADMIN_PREFS_KEY);
    if (!raw) {
      state.adminPrefsLoaded = true;
      return;
    }

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      state.adminPrefsLoaded = true;
      return;
    }

    if (typeof parsed.adminViewAll === 'boolean') {
      state.adminViewAll = parsed.adminViewAll;
    }

    state.adminScopeFranquiaId = String(parsed.adminScopeFranquiaId || 'all');

    const viewMode = String(parsed.adminClientesViewMode || 'list');
    state.adminClientesViewMode = viewMode === 'kanban' ? 'kanban' : 'list';

    const persistedClientFilters = parsed.adminClientesFilters;
    if (persistedClientFilters && typeof persistedClientFilters === 'object') {
      state.adminClientesFilters = {
        ...state.adminClientesFilters,
        ...persistedClientFilters,
      };
    }

    const persistedSalesFilters = parsed.adminVendasFilters;
    if (persistedSalesFilters && typeof persistedSalesFilters === 'object') {
      state.adminVendasFilters = {
        ...state.adminVendasFilters,
        ...persistedSalesFilters,
      };
    }
  } catch (error) {
    console.warn('[hydrateAdminPreferences] Falha ao carregar preferencias.', error);
  } finally {
    state.adminPrefsLoaded = true;
  }
}

function toggleMobileMenu() {
  const menu = document.getElementById('mobile-menu');
  const btn  = document.getElementById('hamburger-btn');
  const icon = document.getElementById('hamburger-icon');
  const isOpen = !menu.classList.contains('hidden');
  menu.classList.toggle('hidden', isOpen);
  if (btn) btn.setAttribute('aria-expanded', String(!isOpen));
  if (icon) {
    icon.setAttribute('data-lucide', isOpen ? 'menu' : 'x');
    queueAppLucideCreateIcons();
  }
}

function closeMobileMenu() {
  const menu = document.getElementById('mobile-menu');
  const btn  = document.getElementById('hamburger-btn');
  const icon = document.getElementById('hamburger-icon');
  if (menu) menu.classList.add('hidden');
  if (btn)  btn.setAttribute('aria-expanded', 'false');
  if (icon) { icon.setAttribute('data-lucide', 'menu'); queueAppLucideCreateIcons(); }
}

// --- Header User Pill ---
function renderHeaderUser() {
  const profileNome = state.profile?.nome || '';
  const email       = state.currentUser ? state.currentUser.email : '';
  const displayName = profileNome || getFirstName();
  const initial     = displayName ? displayName.charAt(0).toUpperCase() : email.charAt(0).toUpperCase();
  const rawAvatarUrl = state.profile?.avatar_url || '';
  const avatarUrl    = rawAvatarUrl ? safeImageUrl(rawAvatarUrl, 'assets/img/logo-light.png') : '';

  const avatarEl = document.getElementById('header-user-avatar');
  const nameEl   = document.getElementById('header-user-name');
  const roleEl   = document.getElementById('header-user-role');
  const wrapEl   = document.getElementById('header-user');

  if (avatarEl) {
    if (avatarUrl) {
      avatarEl.innerHTML = `<img src="${avatarUrl}" alt="avatar" class="w-full h-full object-cover rounded-full" onerror="this.src='assets/img/logo-light.png';this.onerror=null;">`;
    } else {
      avatarEl.textContent = initial;
    }
    avatarEl.title   = 'Meu Perfil';
    avatarEl.style.cursor = 'pointer';
    avatarEl.onclick = openProfileModal;
  }
  if (nameEl)   nameEl.textContent = displayName;
  if (roleEl)   roleEl.textContent = papelUsuarioLabel();
  if (wrapEl)   wrapEl.classList.replace('hidden', 'flex');

  if (state.isAdmin) hydrateAdminPreferences();

  // Botão de alternância de visão (somente admin)
  const existingToggle = document.getElementById('admin-view-toggle-btn');
  if (existingToggle) existingToggle.remove();
  const existingGestorToggle = document.getElementById('gestor-view-toggle-btn');
  if (existingGestorToggle) existingGestorToggle.remove();

  let shouldRefreshHeaderIcons = false;

  if (state.isAdmin) {
    const adminBtn = document.getElementById('admin-toggle-btn');
    const btn = document.createElement('button');
    btn.id = 'admin-view-toggle-btn';
    btn.onclick = toggleAdminViewMode;
    btn.title = state.adminViewAll
      ? 'Clique para ver apenas a sua unidade (franquia)'
      : 'Clique para voltar para a visão consolidada de franquias';
    btn.className = state.adminViewAll
      ? 'view-scope-toggle is-consolidated p-3 border transition-all duration-300 bg-purple-600 border-purple-500 text-white hover:bg-purple-700 hover:border-purple-400 flex items-center gap-2 text-[9px] font-black uppercase tracking-widest'
      : 'view-scope-toggle is-unit p-3 border transition-all duration-300 bg-blue-600 border-blue-500 text-white hover:bg-blue-700 hover:border-blue-400 flex items-center gap-2 text-[9px] font-black uppercase tracking-widest';
    btn.innerHTML = state.adminViewAll
      ? '<i data-lucide="layers" class="w-4 h-4"></i><span class="hidden lg:inline">CONSOLIDADO</span>'
      : '<i data-lucide="building-2" class="w-4 h-4"></i><span class="hidden lg:inline">MINHA UNIDADE</span>';
    if (adminBtn && adminBtn.parentNode) {
      adminBtn.parentNode.insertBefore(btn, adminBtn);
    }
    shouldRefreshHeaderIcons = true;
  }

  if (state.isGestor) {
    const adminBtn = document.getElementById('admin-toggle-btn');
    const btn = document.createElement('button');
    btn.id = 'gestor-view-toggle-btn';
    btn.onclick = toggleGestorViewMode;
    btn.title = state.gestorViewAll ? 'Clique para ver só os seus clientes' : 'Clique para ver toda a unidade';
    btn.className = state.gestorViewAll
      ? 'view-scope-toggle is-gestor-all p-3 border transition-all duration-300 bg-blue-600 border-blue-500 text-white hover:bg-blue-700 hover:border-blue-400 flex items-center gap-2 text-[9px] font-black uppercase tracking-widest'
      : 'view-scope-toggle is-gestor-own p-3 border transition-all duration-300 bg-blue-600 border-blue-500 text-white hover:bg-blue-700 hover:border-blue-400 flex items-center gap-2 text-[9px] font-black uppercase tracking-widest';
    btn.innerHTML = state.gestorViewAll
      ? '<i data-lucide="users" class="w-4 h-4"></i><span class="hidden lg:inline">MINHA UNIDADE</span>'
      : '<i data-lucide="user" class="w-4 h-4"></i><span class="hidden lg:inline">APENAS MEUS</span>';
    if (adminBtn && adminBtn.parentNode) {
      adminBtn.parentNode.insertBefore(btn, adminBtn);
    }
    shouldRefreshHeaderIcons = true;
  }

  if (shouldRefreshHeaderIcons) queueAppLucideCreateIcons();
}

async function toggleAdminViewMode() {
  state.adminViewAll = !state.adminViewAll;
  if (!state.adminViewAll) {
    state.adminScopeFranquiaId = 'all';
  }
  state.dashVendedor = 'all'; // vendedor selecionado pode não existir no novo escopo
  persistAdminPreferences();
  showToast(state.adminViewAll ? 'VISÃO: TODAS AS FRANQUIAS' : 'VISÃO: MINHA UNIDADE');
  await Promise.all([fetchClientes(), fetchPropostas(), fetchVendas()]);
  renderHeaderUser();
  renderContent();
}

function setAdminScopeFranquia(scopeId) {
  state.adminScopeFranquiaId = String(scopeId || 'all');
  state.dashVendedor = 'all'; // trocar franquia reseta o filtro de vendedor
  persistAdminPreferences();
  renderContent();
}

async function toggleGestorViewMode() {
  state.gestorViewAll = !state.gestorViewAll;
  state.dashVendedor = 'all'; // "apenas meus" não tem filtro de vendedor
  showToast(state.gestorViewAll ? 'VISÃO: MINHA UNIDADE' : 'VISÃO: APENAS MEUS CLIENTES');
  await Promise.all([fetchClientes(), fetchPropostas(), fetchVendas()]);
  renderHeaderUser();
  renderContent();
}

function initSplash() {
  return new Promise(resolve => {
    const MESSAGES = [
      'Sincronizando Banco de Dados...',
      'Carregando Catálogo de Kits...',
      'Validando Credenciais...',
      'Preparando Dashboard...',
    ];
    let progress = 0;
    let msgIdx   = 0;
    const percentageEl = document.getElementById('loading-percentage');
    const barEl        = document.getElementById('loading-bar');
    const msgEl        = document.querySelector('#splash-screen .animate-pulse');

    const interval = setInterval(() => {
      progress += Math.floor(Math.random() * 12) + 4;
      if (progress > 100) progress = 100;
      percentageEl.innerText = `${progress}%`;
      barEl.style.width      = `${progress}%`;

      if (progress > 25 && msgIdx === 0) { msgIdx = 1; if (msgEl) msgEl.textContent = MESSAGES[1]; }
      if (progress > 55 && msgIdx === 1) { msgIdx = 2; if (msgEl) msgEl.textContent = MESSAGES[2]; }
      if (progress > 80 && msgIdx === 2) { msgIdx = 3; if (msgEl) msgEl.textContent = MESSAGES[3]; }

      if (progress === 100) {
        clearInterval(interval);
        setTimeout(() => {
          document.getElementById('splash-screen').classList.add('opacity-0', 'pointer-events-none');
          document.getElementById('splash-content').classList.add('scale-110');
          document.getElementById('app-content').classList.remove('opacity-0', 'scale-95', 'hidden');
          document.getElementById('app-content').classList.add('opacity-100', 'scale-100');
          resolve(); // dados já estarão prontos quando isso for chamado
        }, 500);
        setTimeout(() => document.getElementById('splash-screen').classList.add('hidden'), 2000);
      }
    }, 95);
  });
}

// F5 com sessão já salva: sem tela de carregamento — só a barra fina do topo
// (#boot-bar), que anda enquanto os dados carregam de verdade. A plataforma
// aparece (já na aba restaurada) assim que concluir() é chamado — com fade
// curto. A tela cheia com logo (initSplash) fica só para o login.
function startSplashRapido() {
  const bootBar = document.getElementById('boot-bar');
  const barEl   = document.getElementById('boot-bar-fill');
  const setProgress = (p) => {
    if (barEl) barEl.style.width = `${p}%`;
  };
  let progress = 0;
  setProgress(0);
  if (bootBar) bootBar.classList.remove('hidden', 'opacity-0');
  const interval = setInterval(() => {
    // Aproxima de 90% cada vez mais devagar; os 100% ficam para quando terminar.
    progress = Math.min(90, progress + Math.max(1, Math.round((90 - progress) / 6)));
    setProgress(progress);
  }, 80);

  let concluido = false;
  return {
    concluir() {
      if (concluido) return;
      concluido = true;
      clearInterval(interval);
      setProgress(100);
      const app = document.getElementById('app-content');
      app.style.transitionDuration = '200ms';
      app.classList.remove('opacity-0', 'scale-95', 'hidden');
      app.classList.add('opacity-100', 'scale-100');
      if (bootBar) bootBar.classList.add('opacity-0');
      setTimeout(() => {
        if (bootBar) bootBar.classList.add('hidden');
        setProgress(0);
        // Devolve a transição original para o próximo login/logout.
        app.style.transitionDuration = '';
      }, 250);
    },
  };
}

// F5 volta na mesma altura da página. Guarda a rolagem por rota ao sair e, no
// boot, espera o conteúdo crescer o bastante antes de rolar (abas que carregam
// dados depois do render). O navegador não tenta restaurar sozinho — ele rolaria
// antes do conteúdo existir e pararia no topo.
const APP_SCROLL_KEY = 'app_scroll_v1';
try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (_) {}

window.addEventListener('pagehide', () => {
  if (!state.currentUser) return;
  try {
    sessionStorage.setItem(APP_SCROLL_KEY, JSON.stringify({ hash: window.location.hash, y: Math.round(window.scrollY) }));
    sessionStorage.setItem(APP_UI_KEY, JSON.stringify(appUiSnapshot()));
  } catch (_) { /* sem storage: só não restaura a rolagem */ }
});

function appRestoreScroll() {
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(APP_SCROLL_KEY) || 'null');
    sessionStorage.removeItem(APP_SCROLL_KEY);
  } catch (_) { return; }
  if (!saved || saved.hash !== window.location.hash || !(saved.y > 0)) return;

  const inicio = Date.now();
  const tentar = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    if (max >= saved.y || Date.now() - inicio > 2500) {
      window.scrollTo(0, Math.min(saved.y, Math.max(0, max)));
      return;
    }
    setTimeout(tentar, 100);
  };
  tentar();
}

// F5 volta EXATAMENTE onde estava: além da rota (hash) e da rolagem acima,
// guarda os filtros/escolhas de cada tela e o que estiver aberto por cima
// (ficha do cliente com a sub-aba, painel admin), com a rolagem de cada um.
// sessionStorage: sobrevive ao F5, é por aba do navegador, some ao fechá-la
// e não viaja nas requisições (cookie viajaria). Modais de formulário não
// entram — reabrir um formulário pela metade confunde mais do que ajuda.
const APP_UI_KEY = 'app_ui_v1';
const APP_UI_STATE_KEYS = [
  // Comercial
  'dashPeriod', 'dashVendedor', 'dashComunicadosPage', 'gestorViewAll',
  'searchTerm', 'clienteFilter', 'viewMode', 'vendasPeriod', 'vendasPeriodo',
  'propostasSearch', 'propostasVendedor', 'propostasMes', 'propostasPeriodo', 'propostasStatus',
  // Financeiro
  'finSub', 'finPagSub',
  // O&M
  'omPropFilters', 'omClientesFilters', 'omOsFilters', 'omPendFilters', 'omRelFilters',
  // Painel admin
  'adminSection', 'adminUsersSearch', 'adminUsersStatus', 'adminComunicadosSearch', 'adminComunicadosStatus',
];
let _appUiPendente = null;

function appUiSnapshot() {
  const keys = {};
  APP_UI_STATE_KEYS.forEach((k) => { if (state[k] !== undefined) keys[k] = state[k]; });
  const snap = { user: state.currentUser ? state.currentUser.id : null, keys };
  if (typeof _crm360ClientId !== 'undefined' && _crm360ClientId) {
    const sc = document.getElementById('crm360-scroll');
    snap.crm360 = { id: _crm360ClientId, tab: _crm360Tab, y: sc ? Math.round(sc.scrollTop) : 0 };
  }
  if (typeof orcamentoAberto === 'function' && orcamentoAberto()) snap.orcamento = orcamentoSnapshot();
  if (state.adminOpen) {
    const ov = document.getElementById('admin-overlay');
    snap.admin = { y: ov ? Math.round(ov.scrollTop) : 0 };
  }
  return snap;
}

// Boot do F5, com os dados já carregados e ANTES de renderizar a rota:
// devolve os filtros ao state. Só vale para o mesmo usuário.
function appUiRestoreState() {
  _appUiPendente = null;
  let snap = null;
  try {
    snap = JSON.parse(sessionStorage.getItem(APP_UI_KEY) || 'null');
    sessionStorage.removeItem(APP_UI_KEY);
  } catch (_) { return; }
  if (!snap || !snap.user || !state.currentUser || snap.user !== state.currentUser.id) return;
  Object.entries(snap.keys || {}).forEach(([k, v]) => {
    if (APP_UI_STATE_KEYS.includes(k)) state[k] = v;
  });
  _appUiPendente = snap;
}

// Depois da rota renderizada: reabre ficha do cliente / painel admin e
// devolve a rolagem de dentro deles.
function appUiRestoreOverlays() {
  const snap = _appUiPendente;
  _appUiPendente = null;
  if (!snap) return;
  if (snap.orcamento && typeof orcamentoRestaurar === 'function') orcamentoRestaurar(snap.orcamento);
  if (snap.admin && typeof userCanAccessAdminPanel === 'function' && userCanAccessAdminPanel()) {
    openAdmin();
    appRestoreElScroll(() => document.getElementById('admin-overlay'), snap.admin.y);
  }
  const ficha = snap.crm360;
  if (ficha && ficha.id && typeof openCrm360 === 'function'
      && (state.clientes || []).some((c) => c.id === ficha.id)) {
    openCrm360(ficha.id, ficha.tab);
    // A timeline chega async e re-renderiza a ficha (que preserva a rolagem):
    // espera ela crescer antes de rolar.
    appRestoreElScroll(() => document.getElementById('crm360-scroll'), ficha.y);
  }
}

function appRestoreElScroll(getEl, y) {
  if (!(y > 0)) return;
  const inicio = Date.now();
  const tentar = () => {
    const el = getEl();
    const max = el ? el.scrollHeight - el.clientHeight : 0;
    if (el && (max >= y || Date.now() - inicio > 4000)) {
      el.scrollTop = Math.min(y, Math.max(0, max));
      return;
    }
    if (Date.now() - inicio > 4000) return;
    setTimeout(tentar, 100);
  };
  tentar();
}

async function refreshData() {
  const icon = document.getElementById('refresh-data-icon');
  if (icon) icon.classList.add('animate-spin');
  await Promise.all([
    fetchFranquiasCatalog(),
    fetchClientes(),
    fetchPropostas(),
    fetchVendas(),
    fetchProducts(),
    fetchComponentes(),
    fetchComunicados(),
    fetchCrmMetas(),
    updateVendedorStats(state.currentUser?.email),
  ]);
  if (icon) icon.classList.remove('animate-spin');
  renderContent();
  showToast('Dados atualizados.');
}

// Botão Atualizar do topo (computador): busca de novo só os dados da tela
// (cards, listas, contadores) e redesenha, sem recarregar a página — filtros,
// busca, rolagem e o que estiver aberto continuam onde estavam. Não conta
// como login (o refreshData acima chama updateVendedorStats, que conta).
// Cada ambiente guarda os dados de um jeito, então cada um tem o seu passo
// (ATUALIZAR_TELA). Nunca apaga o que a pessoa está preenchendo: com campo
// digitado e não salvo, ou editor aberto, avisa e não mexe.
const ATUALIZAR_TELA = {
  async comercial() {
    const tab = state.activeTab;
    const tarefas = [fetchClientes(), fetchPropostas(), fetchVendas(), fetchCrmMetas()];
    if (tab === 'dashboard') tarefas.push(fetchComunicados());
    if (tab === 'obras' && window.obras && typeof window.obras.carregar === 'function') tarefas.push(window.obras.carregar(true));
    const r = await Promise.allSettled(tarefas);
    if (state.environment === 'comercial') renderContent();
    const erros = r.filter((x) => x.status === 'rejected');
    if (erros.length) { console.warn('[atualizarTela]', erros.map((x) => x.reason)); throw erros[0].reason; }
  },
  // O&M: as telas buscam no banco ao desenhar; só esquece o que estava guardado
  async om() {
    if (typeof omOsEsquecer === 'function' && !omOsEsquecer()) return 'ocupado';
    if (typeof omPropDetailCache !== 'undefined') omPropDetailCache = { id: null, data: null };
    if (typeof omPendListCache !== 'undefined') omPendListCache = null;
    await _redesenharEsperando();
  },
  // Financeiro: leituras ficam guardadas 20 s; limpa, redesenha e espera as novas
  async financeiro() {
    if (typeof finCacheLimpar !== 'function' || typeof finAguardarLeituras !== 'function') return _redesenharEsperando();
    const y = window.scrollY;
    finCacheLimpar();
    renderContent();
    await finAguardarLeituras();
    _voltarRolagem(y);
  },
  // Vistoria ainda roda com dados de exemplo (locais): só redesenha
  async vistoria() { renderContent(); },
  async engenharia() {
    if (window.EV && typeof EV.atualizar === 'function') await EV.atualizar();
    else await _redesenharEsperando();
  },
  async rede() {
    if (typeof redeAtualizar === 'function') await redeAtualizar();
    else await _redesenharEsperando();
  },
  async marketing() {
    if (!(window.MKT && typeof MKT.atualizar === 'function')) return _redesenharEsperando();
    if ((await MKT.atualizar()) === false) return 'ocupado';
  },
  async arquivos() {
    if (!(window.DOCS && typeof DOCS.atualizar === 'function')) return _redesenharEsperando();
    if ((await DOCS.atualizar()) === false) return 'ocupado';
  },
};
let _atualizandoTela = null;
function podeAtualizarTela() {
  return !!ATUALIZAR_TELA[state.environment || 'comercial'];
}

// Campo da tela digitado e ainda não salvo (busca e filtros não contam).
function _telaComEdicaoPendente() {
  const box = document.getElementById('main-container');
  if (!box) return false;
  return [...box.querySelectorAll('textarea, input')].some((el) => {
    if (el.disabled || el.readOnly || /^(hidden|checkbox|radio|file|button|submit|range|color)$/i.test(el.type)) return false;
    const dica = [el.type, el.id, el.name, el.placeholder, el.getAttribute('oninput'), el.getAttribute('onkeyup')].join(' ').toLowerCase();
    if (/search|busca|buscar|pesquis|filtr/.test(dica)) return false;
    return el.value !== el.defaultValue;
  });
}

// Telas que buscam ao desenhar (O&M, Financeiro): redesenha e espera os dados
// entrarem, depois devolve a rolagem, que o "Carregando" do meio pode ter
// levado para o topo. "Entrou" = a tela mudou DEPOIS do redesenho imediato
// (que ainda usa o que já tinha) e ficou parada 0,4 s sem "Carregando". Se
// nada muda em 3 s (dados iguais), termina; no máximo 10 s.
function _voltarRolagem(y) {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  if (y > 0 && Math.abs(window.scrollY - y) > 2) window.scrollTo(0, Math.min(y, Math.max(0, max)));
}
// troca de <i data-lucide> por <svg> (ícones desenhados depois) não é dado novo
const _soIcone = (r) => r.type === 'childList'
  && [...r.addedNodes].every((n) => n.nodeName.toLowerCase() === 'svg')
  && [...r.removedNodes].every((n) => n.nodeName === 'I');
function _redesenharEsperando() {
  const box = document.getElementById('main-container');
  const y = window.scrollY;
  return new Promise((resolve) => {
    let quieto = null, obs = null, semMudanca = null;
    const fim = () => {
      if (obs) obs.disconnect();
      clearTimeout(quieto); clearTimeout(teto); clearTimeout(semMudanca);
      _voltarRolagem(y);
      resolve();
    };
    const talvezFim = () => {
      clearTimeout(quieto);
      quieto = setTimeout(() => {
        if (box && /Carregando/i.test(box.textContent.slice(0, 3000))) return talvezFim();
        fim();
      }, 400);
    };
    const teto = setTimeout(fim, 10000);
    if (box && window.MutationObserver) {
      obs = new MutationObserver((recs) => { if (recs.every(_soIcone)) return; clearTimeout(semMudanca); talvezFim(); });
      obs.observe(box, { childList: true, subtree: true, characterData: true });
    }
    renderContent();
    if (obs) { obs.takeRecords(); semMudanca = setTimeout(fim, 3000); } // o redesenho imediato não conta
    else talvezFim();
  });
}

// opts.silencioso: chamada automática (auto-atualizar.js) — não mostra aviso.
function atualizarTela(opts) {
  const silencioso = !!(opts && opts.silencioso);
  const avisar = (msg) => { if (!silencioso) showToast(msg); };
  if (_atualizandoTela) return _atualizandoTela;
  const passo = ATUALIZAR_TELA[state.environment || 'comercial'];
  if (!passo) return Promise.resolve();
  if (_telaComEdicaoPendente()) {
    avisar('Salve ou desfaça o que está preenchendo antes de atualizar.');
    return Promise.resolve();
  }
  _atualizandoTela = (async () => {
    try {
      const r = await passo();
      avisar(r === 'ocupado' ? 'Feche o que está editando antes de atualizar.' : 'Dados atualizados.');
    } catch (err) {
      console.warn('[atualizarTela]', err);
      avisar('Parte dos dados não atualizou. Tente de novo.');
    }
  })();
  return _atualizandoTela.finally(() => { _atualizandoTela = null; });
}

// Abas do O&M visíveis para um vendedor com acesso (sem OS/Pendências/Relatórios/Técnicos).
const OM_TABS_VENDEDOR = ['propostas', 'funil', 'central', 'clientes', 'desempenho'];
// Funil de prospecção e Desempenho são do comercial do O&M: técnico não vê.
const OM_TABS_SO_COMERCIAL = ['funil', 'desempenho'];

function getActiveTabsForEnvironment() {
  // Técnico: vive no O&M e enxerga todas as abas (os dados são escopados a ele no backend).
  if (state.isTecnico) return OM_TABS.filter((t) => !OM_TABS_SO_COMERCIAL.includes(t.id));
  // Marketing (artes): abas conforme a chave do login; as de gestão só pro admin.
  if (state.environment === 'marketing' && podeConteudo('marketing')) return mktAbasVisiveis();
  // Arquivos (documentações e treinamentos): "Quem já leu" só pro admin.
  if (state.environment === 'arquivos' && podeDocs()) return arqAbasVisiveis();
  // Parceiro: só o Comercial, e só Clientes e Propostas.
  if (state.isParceiro) return TABS.filter((t) => TABS_PARCEIRO.includes(t.id));
  if (state.environment === 'rede' && state.isAdmin) return REDE_TABS;
  if (state.environment === 'rede' && state.isFranqueado) return REDE_TABS_FRANQUEADO;
  if (state.environment === 'engenharia' && state.canEng) return ENG_TABS;
  if (state.environment === 'vistoria' && state.canVis) return VISTORIA_TABS;
  if (state.environment === 'financeiro' && state.canFin) return FIN_TABS;
  if (state.environment === 'om' && state.canOM) {
    // Admin/Gestor/Coordenador veem o O&M completo; vendedor O&M só Propostas, Central e Clientes.
    if (state.isAdmin || state.isGestor || state.isCoordenador) return OM_TABS;
    return OM_TABS.filter(t => OM_TABS_VENDEDOR.includes(t.id));
  }
  // O Admin não é mais uma aba do Comercial — virou destino global (overlay),
  // acessível pela engrenagem em qualquer vertente. Ver openAdmin().
  // Produtos (kits/preços) é gestão de catálogo e Análise é leitura do time
  // inteiro — só admin/gestor; para o vendedor a aba só mostraria "acesso
  // bloqueado", então nem aparece.
  if (state.isAdmin || state.isGestor) return TABS;
  return TABS.filter((t) => !TABS_GESTAO.includes(t.id));
}

// Nome do perfil do usuário logado (cabeçalho, launcher e menu do visual novo).
function papelUsuarioLabel() {
  if (state.isAdmin) return 'Administrador';
  if (state.isFranqueado) return 'Franqueado';
  if (state.isGestor) return 'Gestor';
  if (state.isTecnico) return 'Técnico';
  if (state.isParceiro) return 'Parceiro';
  if (state.isCoordenador) return 'Coordenador técnico';
  if (state.role === 'engenheiro') return 'Engenheiro';
  return 'Vendedor';
}

function getActiveTabId() {
  if (state.environment === 'om') return state.omActiveTab;
  if (state.environment === 'financeiro') return state.finActiveTab;
  if (state.environment === 'vistoria') return state.vistoriaActiveTab;
  if (state.environment === 'engenharia') return state.engActiveTab;
  if (state.environment === 'rede') return state.redeActiveTab;
  if (state.environment === 'marketing') return state.mktActiveTab;
  if (state.environment === 'arquivos') return state.arqActiveTab;
  return state.activeTab;
}

// Lê no backend se o usuário corrente pode ver o ambiente O&M.
// Admin sempre pode; técnico vive no O&M (aba OS); demais dependem de om_enabled.
async function omRefreshAccess() {
  if (state.isAdmin || state.isTecnico) { state.canOM = true; return; }
  try {
    const { data, error } = await supabaseClient.rpc('om_can_use_current_user');
    state.canOM = !error && data === true;
  } catch (_) {
    state.canOM = false;
  }
}

// Lê no backend se o usuário corrente pode ver o ambiente Financeiro.
// Admin sempre pode; demais dependem da flag fin_enabled. (Espelha omRefreshAccess.)
async function finRefreshAccess() {
  if (state.isAdmin) { state.canFin = true; }
  else {
    try {
      const { data, error } = await supabaseClient.rpc('fin_can_use_current_user');
      state.canFin = !error && data === true;
    } catch (_) {
      state.canFin = false;
    }
  }
  // quem tem acesso já baixa o módulo em segundo plano (abrir fica instantâneo)
  if (state.canFin) {
    const cedo = () => carregarFinanceiro().catch(() => {});
    if ('requestIdleCallback' in window) requestIdleCallback(cedo, { timeout: 4000 }); else setTimeout(cedo, 1500);
  }
}

// O módulo Financeiro (financeiro.js + ui-v2-fin.js, ~230 KB) não vem no
// carregamento da página: só quem tem acesso baixa. Os endereços (com ?v=)
// ficam no index.html, em window.__scriptsSobDemanda.financeiro.
let _finCarregando = null;
function carregarFinanceiro() {
  if (typeof renderFinRoute === 'function') return Promise.resolve();
  if (_finCarregando) return _finCarregando;
  const srcs = (window.__scriptsSobDemanda && window.__scriptsSobDemanda.financeiro) || [];
  const um = (src) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = false; // na ordem: ui-v2-fin.js usa o que o financeiro.js expõe
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error('Falha ao carregar ' + src)); };
    document.head.appendChild(s);
  });
  _finCarregando = Promise.all(srcs.map(um))
    .then(() => { if (typeof renderFinRoute !== 'function') throw new Error('Módulo Financeiro não inicializou'); })
    .catch((err) => { _finCarregando = null; throw err; });
  return _finCarregando;
}

// Lê se o usuário corrente pode ver o ambiente Vistoria.
// Fase atual (sem Supabase): admin sempre pode; demais ficam sem acesso até a
// flag por perfil (vis_enabled) ser criada na fase de banco. (Espelha finRefreshAccess.)
// 29/09/2026: ambiente fora do ar para todos (inclusive admin) — o controle mínimo
// de vistoria passou para a ficha do cliente no Comercial. Para religar: true.
const VISTORIA_AMBIENTE_NO_AR = false;
async function visRefreshAccess() {
  if (!VISTORIA_AMBIENTE_NO_AR) { state.canVis = false; return; }
  if (state.isAdmin) { state.canVis = true; return; }
  try {
    const { data, error } = await supabaseClient.rpc('vis_can_use_current_user');
    state.canVis = !error && data === true;
  } catch (_) {
    state.canVis = false;
  }
}

// Lê no backend se o usuário corrente é da engenharia central (admin, ou
// engenheiro/coordenador técnico da Matriz — is_eng_central). Só ela vê o
// ambiente Engenharia; as franquias acompanham pela aba Engenharia da ficha.
async function engRefreshAccess() {
  if (state.isAdmin) {
    state.canEng = true;
    state.isEngCentral = true;
  } else {
    try {
      const { data, error } = await supabaseClient.rpc('is_eng_central');
      state.isEngCentral = !error && data === true;
    } catch (_) {
      state.isEngCentral = false;
    }
    state.canEng = state.isEngCentral;
  }
  // selos de status na ficha do cliente (em segundo plano)
  if (typeof engCarregarProjetos === 'function') {
    engCarregarProjetos(true)
      .then((ps) => {
        const naTela = state.environment === 'comercial' && ['funil', 'clientes'].includes(state.activeTab);
        if (ps && ps.length && naTela && typeof renderContent === 'function') renderContent();
      })
      .catch((e) => console.warn('[eng] projetos', e));
  }
}

// Franqueado = gestor com acesso extra na própria unidade (DRE, aplicar preço).
// A marca vive em user_accounts.franqueado; o banco confere em is_franqueado().
async function franqRefreshAccess() {
  state.isFranqueado = false;
  if (!state.isGestor) return;
  try {
    const { data, error } = await supabaseClient.rpc('is_franqueado');
    state.isFranqueado = !error && data === true;
  } catch (_) {
    state.isFranqueado = false;
  }
}

// Editar o kit da venda: só quem está em venda_kit_editores (lista mantida pelo
// SQL Editor). O banco confere de novo no trigger da venda.
async function kitVendaRefreshAccess() {
  state.podeEditarKitVenda = false;
  if (!state.isAdmin) return;
  try {
    const { data, error } = await supabaseClient.rpc('pode_editar_kit_venda');
    state.podeEditarKitVenda = !error && data === true;
  } catch (_) {
    state.podeEditarKitVenda = false;
  }
}

// Ambiente Rede: admin vê a rede inteira; franqueado vê só a unidade dele.
function podeRede() {
  return Boolean(state.isAdmin || state.isFranqueado);
}

// Marketing (artes) e Arquivos (documentações e treinamentos): liberados por login
// (user_accounts.mkt_enabled abre o Marketing, docs_enabled os Arquivos). Admin sempre; técnico fica no O&M.
const ENVS_CONTEUDO = ['marketing', 'arquivos'];
function podeConteudo(env) {
  if (env === 'arquivos') return podeDocs();
  if (!state.currentUser || state.isTecnico) return false;
  if (state.isAdmin) return true;
  return !!state.canMkt;
}
function arqAbasVisiveis() {
  return ARQ_TABS.filter((t) => !t.admin || state.isAdmin);
}
function mktAbasVisiveis() {
  const tem = (t) => state.isAdmin || (t.chave === 'docs' ? state.canDocs : state.canMkt);
  return MKT_TABS.filter((t) => (!t.admin || state.isAdmin) && tem(t));
}
// Aba que abre ao entrar no Marketing: artes, ou documentação pra quem só tem essa chave.
function mktAbaInicial() {
  const l = mktAbasVisiveis();
  return l.length ? l[0].id : 'biblioteca';
}
async function conteudoRefreshAccess() {
  if (state.isAdmin) { state.canMkt = true; state.canDocs = true; return; }
  try {
    const { data, error } = await supabaseClient.rpc('conteudo_meu_acesso');
    state.canMkt = !error && !!(data && data.mkt);
    state.canDocs = !error && !!(data && data.docs);
  } catch (_) {
    state.canMkt = false;
    state.canDocs = false;
  }
  docsRefreshPendentes();
}

// Mobilidade elétrica (venda separada do carregador veicular; scooter/bike como adicional da proposta solar):
// chave user_accounts.mob_enabled no cadastro (Admin → editar usuário). Admin sempre.
async function mobRefreshAccess() {
  if (state.isAdmin) { state.canMob = true; return; }
  try {
    const { data, error } = await supabaseClient.rpc('mobilidade_pode');
    state.canMob = !error && data === true;
  } catch (_) {
    state.canMob = false;
  }
}

// Documentação (docs.js): mora no ambiente Arquivos desde 13/11 (antes era o ícone de livro no topo).
// Vê quem tem docs_enabled no cadastro; admin sempre; técnico não.
function podeDocs() {
  return !!state.currentUser && !state.isTecnico && !!(state.isAdmin || state.canDocs);
}
// Número laranja no ambiente Arquivos = leituras obrigatórias pendentes (admin não tem).
// Consulta leve no login; o docs.js atualiza quando a pessoa confirma uma leitura.
async function docsRefreshPendentes() {
  const antes = state.docsPend || 0;
  state.docsPend = 0;
  if (podeDocs() && !state.isAdmin) {
    try {
      const uid = state.currentUser.id;
      const [{ data: obr }, { data: lid }] = await Promise.all([
        supabaseClient.from('doc_documentos').select('id, versao').eq('obrigatorio', true).eq('publicado', true),
        supabaseClient.from('doc_leituras').select('doc_id, versao').eq('user_id', uid),
      ]);
      const lidos = new Map((lid || []).map((x) => [x.doc_id, x.versao]));
      state.docsPend = (obr || []).filter((d) => (lidos.get(d.id) || 0) < d.versao).length;
    } catch (_) { state.docsPend = 0; }
  }
  if (state.docsPend !== antes && window.uiV2Shell) window.uiV2Shell.refresh();
}
// Vai pro ambiente Arquivos; com id (sininho), abre direto o documento.
async function abrirDocumentacao(id) {
  if (!podeDocs()) return;
  if (state.environment !== 'arquivos') {
    state.arqActiveTab = 'inicio';
    setEnvironment('arquivos');
  } else if (!id && state.arqActiveTab !== 'inicio') {
    setTab('inicio');
  }
  if (!id) return;
  try {
    await carregarConteudo();
  } catch (_) {
    if (typeof showToast === 'function') showToast('Não deu pra abrir os Arquivos. Verifique a internet.');
    return;
  }
  if (window.DOCS) window.DOCS.abrir(id);
}

// mkt.js, docs.js e conteudo.js só são baixados quando o ambiente é aberto.
let _conteudoCarregando = null;
function carregarConteudo() {
  if (typeof renderMktRoute === 'function' && typeof renderDocsRoute === 'function') return Promise.resolve();
  if (_conteudoCarregando) return _conteudoCarregando;
  const srcs = (window.__scriptsSobDemanda && window.__scriptsSobDemanda.conteudo) || [];
  const um = (src) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = false; // conteudo.js primeiro
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error('Falha ao carregar ' + src)); };
    document.head.appendChild(s);
  });
  _conteudoCarregando = Promise.all(srcs.map(um))
    .then(() => { if (typeof renderMktRoute !== 'function') throw new Error('Módulo Marketing não inicializou'); })
    .catch((err) => { _conteudoCarregando = null; throw err; });
  return _conteudoCarregando;
}

// Ajustar a geração da proposta: admin ou franqueado (o banco confere em ajustar_geracao_proposta).
function podeAjustarGeracao() {
  return Boolean(state.isAdmin || state.isFranqueado);
}

function renderEnvSwitcher() {
  const desktop = document.getElementById('env-switcher');
  const section = document.getElementById('menu-section');

  // Técnico e parceiro não trocam de ambiente — esconde o seletor por completo.
  if (state.isTecnico || state.isParceiro) {
    if (desktop) desktop.style.display = 'none';
    if (section) section.style.display = 'none';
    return;
  }
  // Sem acesso a NENHUM ambiente extra: esconde o seletor e mantém só o Comercial.
  if (!state.canOM && !state.canFin && !state.canVis && !state.canEng) {
    if (state.environment !== 'comercial' && !ENVS_CONTEUDO.includes(state.environment)) state.environment = 'comercial';
    if (desktop) desktop.style.display = 'none';
    if (section) section.style.display = 'none';
    return;
  }
  // Não-técnico com acesso: a visibilidade fica por conta das classes responsivas.
  if (desktop) desktop.style.display = '';
  if (section) section.style.display = '';

  const setDisplay = (id, visible) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !visible);
  };
  setDisplay('env-btn-om', Boolean(state.canOM));
  setDisplay('env-btn-om-mobile', Boolean(state.canOM));
  setDisplay('env-btn-financeiro', Boolean(state.canFin));
  setDisplay('env-btn-financeiro-mobile', Boolean(state.canFin));
  setDisplay('env-btn-vistoria', Boolean(state.canVis));
  setDisplay('env-btn-vistoria-mobile', Boolean(state.canVis));
  setDisplay('env-btn-engenharia', Boolean(state.canEng));
  setDisplay('env-btn-engenharia-mobile', Boolean(state.canEng));

  const activate = (idSuffix, isOn, env) => {
    const btn = document.getElementById(idSuffix);
    if (!btn) return;
    // setDisplay() já decidiu a visibilidade (acesso) acima; preservar esse estado
    // ao reescrever o className, senão o botão volta a aparecer mesmo sem acesso.
    const wasHidden = btn.classList.contains('hidden');
    const base = 'env-btn flex items-center gap-1.5 px-3 py-2 text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap';
    const baseMobile = 'env-btn-mobile flex items-center justify-center gap-1.5 px-3 py-2.5 text-[10px] font-black uppercase tracking-wider transition-all';
    const root = idSuffix.endsWith('-mobile') ? baseMobile : base;
    if (isOn) {
      const tone = env === 'om'
        ? 'om-nav-grad om-nav-shadow'
        : env === 'financeiro'
          ? 'fin-nav-grad fin-nav-shadow'
          : env === 'vistoria'
            ? 'vis-nav-grad vis-nav-shadow'
            : env === 'engenharia'
              ? 'text-black bg-gradient-to-r from-sky-600 to-indigo-500 shadow-[0_0_12px_rgba(2,132,199,0.3)]'
              : 'bg-gradient-to-r from-orange-600 to-yellow-500 text-black shadow-[0_0_12px_rgba(234,88,12,0.3)]';
      btn.className = `${root} ${tone}`;
    } else {
      btn.className = `${root} text-neutral-500 hover:text-neutral-200 bg-transparent`;
    }
    if (wasHidden) btn.classList.add('hidden');
  };

  const env = state.environment;
  activate('env-btn-comercial',          env === 'comercial',  'comercial');
  activate('env-btn-om',                  env === 'om',         'om');
  activate('env-btn-financeiro',          env === 'financeiro', 'financeiro');
  activate('env-btn-vistoria',            env === 'vistoria',   'vistoria');
  activate('env-btn-engenharia',          env === 'engenharia', 'engenharia');
  activate('env-btn-comercial-mobile',    env === 'comercial',  'comercial');
  activate('env-btn-om-mobile',           env === 'om',         'om');
  activate('env-btn-financeiro-mobile',   env === 'financeiro', 'financeiro');
  activate('env-btn-vistoria-mobile',     env === 'vistoria',   'vistoria');
  activate('env-btn-engenharia-mobile',   env === 'engenharia', 'engenharia');
}

function renderTabs() {
  const container = document.getElementById('tab-container');
  const mobileNav = document.getElementById('mobile-menu-tabs');

  renderEnvSwitcher();

  const tabs = getActiveTabsForEnvironment();
  const activeId = getActiveTabId();
  const isOm  = state.environment === 'om';
  const isFin = state.environment === 'financeiro';
  const isVis = state.environment === 'vistoria';
  const isEng = state.environment === 'engenharia';
  const isComercial = state.environment === 'comercial';
  // Ambientes com sub-nav (segunda linha de abas no desktop): Comercial, O&M, Financeiro, Vistoria e Engenharia.
  const isSubnavEnv = isOm || isFin || isVis || isEng || isComercial;

  // Engenharia usa gradiente azul/índigo inline (sem classe CSS dedicada, p/ não tocar main.css).
  const ENG_NAV_GRAD = 'text-black bg-gradient-to-r from-sky-600 to-indigo-500';
  // Comercial usa o gradiente laranja/amarelo inline (mesmo tom do switcher de ambiente).
  const COM_NAV_GRAD = 'text-black bg-gradient-to-r from-orange-600 to-yellow-500';
  const navGrad = isFin ? 'fin-nav-grad fin-nav-shadow'
    : isVis ? 'vis-nav-grad vis-nav-shadow'
    : isEng ? ENG_NAV_GRAD
    : isComercial ? COM_NAV_GRAD
    : 'om-nav-grad om-nav-shadow';
  const activeBg = isSubnavEnv
    ? navGrad
    : 'text-black bg-gradient-to-r from-orange-600 to-yellow-500 shadow-[0_0_12px_rgba(234,88,12,0.3)]';
  const activeBgMobile = isSubnavEnv
    ? `${isFin ? 'fin-nav-grad' : isVis ? 'vis-nav-grad' : isEng ? ENG_NAV_GRAD : isComercial ? COM_NAV_GRAD : 'om-nav-grad'} shadow-[inset_0_0_20px_rgba(0,0,0,0.15)]`
    : 'bg-gradient-to-r from-orange-600 to-yellow-500 text-black shadow-[inset_0_0_20px_rgba(0,0,0,0.15)]';
  const hoverBorder = isFin ? 'fin-hover-border' : isVis ? 'vis-hover-border' : isEng ? 'hover:border-sky-500/40' : isOm ? 'om-hover-border' : 'hover:border-orange-500/40';

  const primaryTabs   = tabs.filter(t => !t.secondary);
  const secondaryTabs = tabs.filter(t =>  t.secondary);
  const hasSecondaryActive = secondaryTabs.some(t => t.id === activeId);

  // Badge da fila do dia na aba VISÃO GERAL: OCULTO junto com o bloco "PARA HOJE"
  // (removido do dashboard em 20/07/2026 a pedido do usuário — ver dashboard.js).
  // A fila continua viva em crm-fila.js; para reativar o badge, restaurar:
  //   const filaCount = (isComercial && typeof buildFilaDoDia === 'function' && state.clientes?.length)
  //     ? buildFilaDoDia().length : 0;
  const filaCount = 0;
  const tabBadge = (tab) => (
    (isComercial && tab.id === 'dashboard' && filaCount > 0)
      ? `<span class="ml-1 px-1.5 py-0.5 bg-orange-500 text-black text-[8px] font-black leading-none num">${filaCount}</span>`
      : ''
  );

  const buildBtn = (tab) => {
    const isActive = activeId === tab.id;
    return `
      <button onclick="setTab('${tab.id}')"
        class="app-tab-btn ${isActive ? 'is-active' : ''} relative flex items-center gap-2 px-5 py-2.5 text-[10px] font-black uppercase tracking-wider transition-all duration-200 whitespace-nowrap
          ${isActive ? activeBg : 'text-neutral-500 hover:text-neutral-300 bg-transparent'}">
        <i data-lucide="${tab.icon}" class="w-3.5 h-3.5 ${isActive ? 'stroke-[3px]' : ''}"></i>
        ${tab.label}${tabBadge(tab)}
      </button>
    `;
  };

  const subnav = document.getElementById('om-subnav');

  if (isSubnavEnv) {
    // O&M e Financeiro: as rotas viram uma SEGUNDA LINHA (sub-nav) no desktop; o
    // topo fica só com o switcher de ambiente. Sem dropdown "MAIS".
    container.innerHTML = '';
    const moreMenu = document.getElementById('om-more-menu');
    if (moreMenu) moreMenu.remove();
    if (subnav) {
      subnav.className = 'border-t border-neutral-800/60 bg-black/95 hidden lg:block';
      subnav.innerHTML = `
        <div class="max-w-[2560px] mx-auto px-4 2xl:px-10">
          <nav class="flex items-center gap-1 overflow-x-auto no-scrollbar">
            ${tabs.map(tab => {
              const isActive = activeId === tab.id;
              return `
                <button onclick="setTab('${tab.id}')"
                  class="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all
                    ${isActive ? activeBg : 'text-neutral-400 hover:text-white hover:bg-neutral-900/70'}">
                  <i data-lucide="${tab.icon}" class="w-3.5 h-3.5 ${isActive ? 'stroke-[3px]' : ''}"></i>${tab.label}${tabBadge(tab)}
                </button>`;
            }).join('')}
          </nav>
        </div>`;
    }
  } else {
    // Comercial: abas no topo (com "MAIS" para secundárias, se houver).
    let desktopHTML = primaryTabs.map(buildBtn).join('');
    if (secondaryTabs.length) {
      const moreActiveCls = hasSecondaryActive ? activeBg : 'text-neutral-500 hover:text-neutral-300 bg-transparent';
      desktopHTML += `
        <button id="om-more-btn" onclick="toggleOmMoreMenu(event)"
          class="app-tab-btn ${hasSecondaryActive ? 'is-active' : ''} relative flex items-center gap-2 px-5 py-2.5 text-[10px] font-black uppercase tracking-wider transition-all duration-200 whitespace-nowrap ${moreActiveCls}">
          <i data-lucide="more-horizontal" class="w-3.5 h-3.5 ${hasSecondaryActive ? 'stroke-[3px]' : ''}"></i>
          MAIS
          <i data-lucide="chevron-down" class="w-3 h-3 -ml-0.5"></i>
        </button>
      `;
    }
    container.innerHTML = desktopHTML;
    renderOmMoreMenu(secondaryTabs, activeId, isOm);
    if (subnav) { subnav.className = 'hidden'; subnav.innerHTML = ''; }
  }

  if (mobileNav) {
    mobileNav.innerHTML = tabs.map(tab => {
      const isActive = activeId === tab.id;
      return `
        <button onclick="setTab('${tab.id}')"
          class="app-tab-mobile-btn ${isActive ? 'is-active' : ''} flex items-center gap-3 w-full px-4 py-4 text-sm font-black uppercase tracking-widest transition-all duration-200
            ${isActive ? activeBgMobile : `text-neutral-400 hover:text-white hover:bg-neutral-900/80 border-l-2 border-transparent ${hoverBorder}`}">
          <i data-lucide="${tab.icon}" class="w-5 h-5 ${isActive ? 'stroke-[3px]' : ''}"></i>
          <span class="flex-1 text-left">${tab.label}</span>
          ${tabBadge(tab)}
          ${isActive ? '<i data-lucide="chevron-right" class="w-4 h-4"></i>' : ''}
        </button>
      `;
    }).join('');
  }

  queueAppLucideCreateIcons();
}

function renderOmMoreMenu(secondaryTabs, activeId, isOm) {
  let menu = document.getElementById('om-more-menu');
  if (!secondaryTabs.length) {
    if (menu) menu.remove();
    return;
  }
  if (!menu) {
    menu = document.createElement('div');
    menu.id = 'om-more-menu';
    menu.className = 'hidden fixed z-[60] min-w-[200px] bg-black/98 backdrop-blur-xl border border-neutral-800/80 shadow-[0_8px_32px_rgba(0,0,0,0.6)] p-1';
    document.body.appendChild(menu);
  }
  const activeBg = isOm
    ? 'text-black bg-gradient-to-r from-blue-600 to-blue-400'
    : 'text-black bg-gradient-to-r from-orange-600 to-yellow-500';
  menu.innerHTML = secondaryTabs.map(tab => {
    const isActive = activeId === tab.id;
    return `
      <button onclick="setTab('${tab.id}'); closeOmMoreMenu();"
        class="flex items-center gap-2.5 w-full px-3 py-2.5 text-[10px] font-black uppercase tracking-wider transition-all
          ${isActive ? activeBg : 'text-neutral-400 hover:text-white hover:bg-neutral-900/80'}">
        <i data-lucide="${tab.icon}" class="w-3.5 h-3.5 ${isActive ? 'stroke-[3px]' : ''}"></i>
        <span class="flex-1 text-left">${tab.label}</span>
      </button>
    `;
  }).join('');
}

function toggleOmMoreMenu(ev) {
  if (ev) ev.stopPropagation();
  const menu = document.getElementById('om-more-menu');
  const btn  = document.getElementById('om-more-btn');
  if (!menu || !btn) return;
  if (menu.classList.contains('hidden')) {
    const rect = btn.getBoundingClientRect();
    menu.style.top  = (rect.bottom + 6) + 'px';
    menu.style.left = Math.max(8, rect.right - 200) + 'px';
    menu.classList.remove('hidden');
    queueAppLucideCreateIcons();
    setTimeout(() => {
      document.addEventListener('click', closeOmMoreMenuOnOutside, { once: true });
    }, 0);
  } else {
    closeOmMoreMenu();
  }
}

function closeOmMoreMenu() {
  const menu = document.getElementById('om-more-menu');
  if (menu) menu.classList.add('hidden');
}

function closeOmMoreMenuOnOutside(ev) {
  const menu = document.getElementById('om-more-menu');
  const btn  = document.getElementById('om-more-btn');
  if (!menu) return;
  if (menu.contains(ev.target) || (btn && btn.contains(ev.target))) {
    document.addEventListener('click', closeOmMoreMenuOnOutside, { once: true });
    return;
  }
  closeOmMoreMenu();
}

// Documento sendo escrito nos Arquivos: true = segurou e está perguntando; se a
// pessoa confirmar a saída, "continuar" roda. Quem troca de ambiente e ainda faz
// algo depois usa sairDoDocumento(fn), senão o resto rodaria antes da resposta.
function seguraDocumento(continuar) {
  return state.environment === 'arquivos' && !!(window.DOCS && window.DOCS.podeSair) && !window.DOCS.podeSair(continuar);
}
function sairDoDocumento(fn) {
  if (!seguraDocumento(fn)) fn();
}

function setEnvironment(env) {
  if (state.isTecnico) return; // técnico não troca de ambiente
  if (state.isParceiro && env !== 'comercial' && !ENVS_CONTEUDO.includes(env)) return; // parceiro: Comercial, Marketing e Documentação
  if (env !== 'comercial' && env !== 'om' && env !== 'financeiro' && env !== 'vistoria' && env !== 'engenharia' && env !== 'rede' && !ENVS_CONTEUDO.includes(env)) return;
  if (ENVS_CONTEUDO.includes(env) && !podeConteudo(env)) return;
  if (env === 'rede' && !podeRede()) return; // Rede: admin ou franqueado
  if (env === 'om' && !state.canOM) return; // sem acesso ao O&M
  if (env === 'financeiro' && !state.canFin) return; // sem acesso ao Financeiro
  if (env === 'vistoria' && !state.canVis) return; // sem acesso à Vistoria
  if (env === 'engenharia' && !state.canEng) return; // sem acesso à Engenharia
  if (state.environment === env) return;
  // saindo dos Arquivos com um documento sendo escrito: pergunta antes
  if (seguraDocumento(() => setEnvironment(env))) return;

  // Não fecha o menu: ao trocar de seção, o usuário vê as abas da nova seção.
  if (typeof chatHandleAppTabChange === 'function') chatHandleAppTabChange();
  stopDashboardClock();

  state.environment = env;
  launcherGuardarUltimoEnv(env);
  if (env === 'marketing' && !mktAbasVisiveis().some((t) => t.id === state.mktActiveTab)) state.mktActiveTab = mktAbaInicial();
  if (env === 'arquivos') {
    if (!arqAbasVisiveis().some((t) => t.id === state.arqActiveTab)) state.arqActiveTab = 'inicio';
    if (window.DOCS && window.DOCS.inicioDaAba) window.DOCS.inicioDaAba();
  }
  renderTabs();
  renderContent();
  appRouteSync(true);
}

// ==========================================
// LAUNCHER — tela inicial de escolha de ambiente
// ==========================================

// O launcher só aparece quando há escolha real (2+ ambientes). Hoje isso equivale
function launcherShouldShow() {
  if (state.isTecnico || state.isParceiro) return false;
  return !!state.canOM || !!state.canFin || !!state.canVis || !!state.canEng;
}

function showLauncher() {
  const screen = document.getElementById('launcher-screen');
  if (!screen) return;

  const displayName = (state.profile?.nome) || (typeof getFirstName === 'function' ? getFirstName() : '') || '';
  const email       = state.currentUser ? state.currentUser.email : '';
  const initial     = (displayName || email).charAt(0).toUpperCase();
  const roleLabel   = papelUsuarioLabel();

  const nameEl = document.getElementById('launcher-user-name');
  const roleEl = document.getElementById('launcher-user-role');
  if (nameEl) nameEl.textContent = displayName;
  if (roleEl) roleEl.textContent = roleLabel;

  // Saudação: "Boa tarde, Cadu" (só o primeiro nome).
  const saudEl = document.getElementById('launcher-saudacao');
  if (saudEl) {
    const greet = typeof getGreeting === 'function' ? getGreeting() : 'Olá';
    const first = typeof getFirstName === 'function' ? getFirstName() : displayName.split(' ')[0];
    saudEl.textContent = first ? `${greet}, ${first}` : greet;
  }

  // Avatar: foto se houver, senão a inicial — mesma lógica de renderHeaderUser().
  const rawAvatarUrl = state.profile?.avatar_url || '';
  const avatarUrl    = rawAvatarUrl && typeof safeImageUrl === 'function'
    ? safeImageUrl(rawAvatarUrl, 'assets/img/logo-light.png') : '';
  const avatarEl = document.getElementById('launcher-user-avatar');
  if (avatarEl) {
    if (avatarUrl) {
      avatarEl.innerHTML = `<img src="${avatarUrl}" alt="avatar" class="w-full h-full object-cover rounded-full" onerror="this.src='assets/img/logo-light.png';this.onerror=null;">`;
    } else {
      avatarEl.textContent = initial;
    }
  }

  // O&M só é oferecido a quem tem acesso (robustez p/ futuro).
  const omCard = document.getElementById('launcher-card-om');
  if (omCard) omCard.classList.toggle('hidden', !state.canOM);

  // Financeiro idem — só aparece pra quem tem acesso (admin/flag).
  const finCard = document.getElementById('launcher-card-financeiro');
  if (finCard) finCard.classList.toggle('hidden', !state.canFin);

  // Vistoria idem — só aparece pra quem tem acesso (admin/flag).
  const visCard = document.getElementById('launcher-card-vistoria');
  if (visCard) visCard.classList.toggle('hidden', !state.canVis);

  // Engenharia idem — só aparece pra quem tem acesso (admin; flag/role vêm na fase Supabase).
  const engCard = document.getElementById('launcher-card-engenharia');
  if (engCard) engCard.classList.toggle('hidden', !state.canEng);

  // Selo "Último acesso" no ambiente que a pessoa abriu por último (neste aparelho).
  const ultimo = launcherUltimoEnv();
  screen.querySelectorAll('.lch-card[data-env]').forEach(card => {
    card.classList.toggle('is-ultimo', card.dataset.env === ultimo);
  });

  screen.classList.remove('hidden');
  // força reflow antes de animar a opacidade
  void screen.offsetWidth;
  screen.classList.remove('opacity-0');
  if (typeof queueAppLucideCreateIcons === 'function') queueAppLucideCreateIcons();
  else if (window.lucide) lucide.createIcons();
}

// Último ambiente aberto, guardado por usuário no localStorage (só conveniência visual:
// se o navegador bloquear o storage, o selo simplesmente não aparece).
function _launcherUltimoKey() {
  const uid = state.currentUser?.id;
  return uid ? `launcher_ultimo_env:${uid}` : null;
}
function launcherUltimoEnv() {
  const key = _launcherUltimoKey();
  if (!key) return null;
  try { return localStorage.getItem(key); } catch (_) { return null; }
}
function launcherGuardarUltimoEnv(env) {
  const key = _launcherUltimoKey();
  if (!key) return;
  try { localStorage.setItem(key, env); } catch (_) {}
}

// Disparado pelo clique nos cards. NÃO usa setEnvironment (que aborta quando o
// ambiente já é o atual — caso do Comercial, que é o default).
function enterEnvironment(env) {
  if (env !== 'comercial' && env !== 'om' && env !== 'financeiro' && env !== 'vistoria' && env !== 'engenharia' && env !== 'rede' && !ENVS_CONTEUDO.includes(env)) return;
  if (state.isParceiro && env !== 'comercial' && !ENVS_CONTEUDO.includes(env)) return;
  if (ENVS_CONTEUDO.includes(env) && !podeConteudo(env)) return;
  if (env === 'rede' && !podeRede()) return;
  if (env === 'om' && !state.canOM) return;
  if (env === 'financeiro' && !state.canFin) return;
  if (env === 'vistoria' && !state.canVis) return;
  if (env === 'engenharia' && !state.canEng) return;

  const screen = document.getElementById('launcher-screen');
  if (screen) {
    screen.classList.add('opacity-0', 'pointer-events-none');
    setTimeout(() => screen.classList.add('hidden'), 500);
  }

  state.environment = env;
  launcherGuardarUltimoEnv(env);
  if (env === 'om') state.omActiveTab = 'central';
  if (env === 'arquivos') state.arqActiveTab = 'inicio';
  if (env === 'financeiro') state.finActiveTab = 'visao';
  if (env === 'vistoria') state.vistoriaActiveTab = 'visao';
  if (env === 'engenharia') state.engActiveTab = 'visao';
  if (env === 'rede') state.redeActiveTab = state.isAdmin ? 'visao' : 'unidades';
  if (env === 'marketing') state.mktActiveTab = mktAbaInicial();
  renderTabs();
  renderContent();
  appRouteSync(false);
}

function setTab(tabId) {
  if (state.isTecnico && tabId !== 'os') return; // técnico só acessa a aba OS
  if (state.isParceiro && !ENVS_CONTEUDO.includes(state.environment) && !TABS_PARCEIRO.includes(tabId)) return; // parceiro: só Clientes e Propostas

  // Admin é destino global (overlay), não uma aba de ambiente. Qualquer chamada
  // remanescente a setTab('admin') é redirecionada para o overlay.
  if (tabId === 'admin') { closeMobileMenu(); openAdmin(); return; }

  if (state.environment === 'om') {
    closeMobileMenu();
    if (typeof chatHandleAppTabChange === 'function') chatHandleAppTabChange();
    stopDashboardClock();
    state.omActiveTab = tabId;
    renderTabs();
    renderContent();
    appRouteSync(true);
    return;
  }

  if (state.environment === 'financeiro') {
    closeMobileMenu();
    if (typeof chatHandleAppTabChange === 'function') chatHandleAppTabChange();
    stopDashboardClock();
    // Abas reagrupadas: um id de subárea (ex.: 'dre','orcamentos') é resolvido
    // para a aba-pai (ex.: 'margem','compras') e a sub-aba certa fica memorizada.
    state.finActiveTab = (typeof finResolveTab === 'function') ? finResolveTab(tabId) : tabId;
    renderTabs();
    renderContent();
    appRouteSync(true);
    return;
  }

  if (state.environment === 'vistoria') {
    closeMobileMenu();
    if (typeof chatHandleAppTabChange === 'function') chatHandleAppTabChange();
    stopDashboardClock();
    state.vistoriaActiveTab = tabId;
    renderTabs();
    renderContent();
    appRouteSync(true);
    return;
  }

  if (state.environment === 'engenharia') {
    closeMobileMenu();
    if (typeof chatHandleAppTabChange === 'function') chatHandleAppTabChange();
    stopDashboardClock();
    state.engActiveTab = tabId;
    renderTabs();
    renderContent();
    appRouteSync(true);
    return;
  }

  if (state.environment === 'rede') {
    closeMobileMenu();
    if (typeof chatHandleAppTabChange === 'function') chatHandleAppTabChange();
    stopDashboardClock();
    state.redeActiveTab = tabId;
    renderTabs();
    renderContent();
    appRouteSync(true);
    return;
  }

  if (ENVS_CONTEUDO.includes(state.environment)) {
    const lista = getActiveTabsForEnvironment();
    if (!lista.some((t) => t.id === tabId)) return;
    closeMobileMenu();
    if (typeof chatHandleAppTabChange === 'function') chatHandleAppTabChange();
    stopDashboardClock();
    const arq = state.environment === 'arquivos';
    // documento sendo escrito: pergunta antes de sair dele
    if (arq && seguraDocumento(() => setTab(tabId))) return;
    if (arq) state.arqActiveTab = tabId; else state.mktActiveTab = tabId;
    // clicar numa aba volta pro começo dela (fecha documento/editor aberto)
    const mod = arq ? window.DOCS : window.MKT;
    if (mod && mod.inicioDaAba) mod.inicioDaAba();
    renderTabs();
    renderContent();
    appRouteSync(true);
    return;
  }

  closeMobileMenu();
  if (typeof chatHandleAppTabChange === 'function') chatHandleAppTabChange();
  stopDashboardClock();
  state.activeTab = tabId;
  // Entrar em Clientes/Funil recomeça do 1º lote (renderização em lotes).
  if ((tabId === 'clientes' || tabId === 'funil') && typeof resetClientesRenderLimit === 'function') {
    resetClientesRenderLimit();
  }
  // Propostas idem — e o observer do scroll infinito morre ao sair da aba.
  resetPropostasRenderLimit();
  if (tabId !== 'propostas' && _propostasObserver) {
    _propostasObserver.disconnect();
    _propostasObserver = null;
  }
  renderTabs();
  renderContent();
  appRouteSync(true);
}

// =======================================================================
// ROTEAMENTO POR HASH (mínimo) — auditoria Comercial 07/2026.
// Antes, F5 sempre voltava para Comercial›Visão Geral e o "voltar" do
// navegador saía do app. Agora cada troca de aba grava "#app/<env>/<tab>",
// o boot (auth.js) restaura a rota se for válida e popstate atende o botão
// voltar. Nunca toca no hash do fluxo de recuperação de senha do Supabase
// (type=recovery) — prefixo próprio e guarda por _isPasswordRecovery.
// =======================================================================
const APP_ROUTE_PREFIX = '#app/';
let _appRouteApplying = false;

function appRouteCurrentHash() {
  const tabByEnv = {
    comercial: state.activeTab,
    om: state.omActiveTab,
    financeiro: state.finActiveTab,
    vistoria: state.vistoriaActiveTab,
    engenharia: state.engActiveTab,
    rede: state.redeActiveTab,
    marketing: state.mktActiveTab,
    arquivos: state.arqActiveTab,
  };
  return `${APP_ROUTE_PREFIX}${state.environment}/${tabByEnv[state.environment] || ''}`;
}

function appRouteSync(push) {
  if (_appRouteApplying) return;
  if (typeof _isPasswordRecovery !== 'undefined' && _isPasswordRecovery) return;
  if (!state.currentUser) return;
  const hash = appRouteCurrentHash();
  if (window.location.hash === hash) return;
  try {
    if (push) history.pushState(null, '', hash);
    else history.replaceState(null, '', hash);
  } catch (_) { /* sem history API: segue funcionando, só sem rota */ }
}

// Valida um hash de rota. Devolve {env, tab} ou null (aí vale o boot padrão).
function appRouteParse(rawHash) {
  const raw = String(rawHash || '');
  if (!raw.startsWith(APP_ROUTE_PREFIX)) return null;
  if (state.isTecnico) return null; // técnico tem ambiente/aba fixos

  let [env, tab] = raw.slice(APP_ROUTE_PREFIX.length).split('/');
  // links antigos da Documentação (ambiente próprio / aba do Marketing): hoje é o ambiente Arquivos
  if (env === 'docs') env = 'arquivos';
  if (env === 'marketing' && MKT_TABS_DOCS.includes(tab)) { env = 'arquivos'; if (tab === 'docs') tab = 'inicio'; }

  const tabsByEnv = {
    comercial: (typeof TABS !== 'undefined' ? TABS : []).map((t) => t.id),
    om: (typeof OM_TABS !== 'undefined' ? OM_TABS : []).map((t) => t.id),
    financeiro: (typeof FIN_TABS !== 'undefined' ? FIN_TABS : []).map((t) => t.id),
    vistoria: (typeof VISTORIA_TABS !== 'undefined' ? VISTORIA_TABS : []).map((t) => t.id),
    engenharia: (typeof ENG_TABS !== 'undefined' ? ENG_TABS : []).map((t) => t.id),
    rede: (typeof REDE_TABS !== 'undefined' ? REDE_TABS : []).map((t) => t.id),
    marketing: (typeof MKT_TABS !== 'undefined' ? mktAbasVisiveis() : []).map((t) => t.id),
    arquivos: (typeof ARQ_TABS !== 'undefined' ? arqAbasVisiveis() : []).map((t) => t.id),
  };

  if (!Object.prototype.hasOwnProperty.call(tabsByEnv, env)) return null;
  if (env === 'om' && !state.canOM) return null;
  if (env === 'financeiro' && !state.canFin) return null;
  if (env === 'vistoria' && !state.canVis) return null;
  if (env === 'engenharia' && !state.canEng) return null;
  if (env === 'rede' && !podeRede()) return null;
  if (ENVS_CONTEUDO.includes(env) && !podeConteudo(env)) return null;
  if (env === 'rede' && !state.isAdmin && !REDE_TABS_FRANQUEADO.some((t) => t.id === tab)) return null;
  if (!tabsByEnv[env].includes(tab)) return null;
  if (env === 'comercial' && TABS_GESTAO.includes(tab) && !(state.isAdmin || state.isGestor)) return null;
  if (state.isParceiro && !ENVS_CONTEUDO.includes(env) && (env !== 'comercial' || !TABS_PARCEIRO.includes(tab))) return null;

  return { env, tab };
}

// Aplica uma rota já validada sem regravar o hash (boot e popstate).
function appRouteApply(route) {
  if (!route) return false;
  _appRouteApplying = true;
  try {
    state.environment = route.env;
    setTab(route.tab);
    return true;
  } finally {
    _appRouteApplying = false;
  }
}

window.addEventListener('popstate', () => {
  if (!state.currentUser) return;
  const route = appRouteParse(window.location.hash);
  if (route) appRouteApply(route);
});

// =======================================================================
// ADMIN GLOBAL (overlay transversal) — Etapa 1: fluxo de estado.
// O painel admin deixa de ser filho do Comercial e passa a ser um destino
// acessível pela engrenagem de qualquer vertente. Aqui só preparamos o
// estado abrir/fechar guardando a origem; o overlay/render vem na Etapa 2.
// (Ainda não ligado à engrenagem — funções dormentes, sem efeito visual.)
// =======================================================================
function openAdmin() {
  if (!userCanAccessAdminPanel()) { showToast('Acesso restrito.'); return; }
  if (state.adminOpen) return;
  // Overlay transversal: NÃO mexemos na vertente de baixo. Guardamos a origem
  // apenas para referência/estado visual; "voltar de onde veio" é automático,
  // porque o conteúdo da vertente permanece intacto atrás do overlay.
  state.returnEnvironment = state.environment;
  state.returnTab = state.environment === 'om' ? state.omActiveTab : state.activeTab;
  state.adminOpen = true;
  renderAdminOverlay();
}

function closeAdmin() {
  if (!state.adminOpen) return;
  state.adminOpen = false;
  state.returnEnvironment = null;
  state.returnTab = null;
  renderAdminOverlay();
}

// Classes da engrenagem (#admin-toggle-btn): aparência padrão x ativa (overlay aberto).
const ADMIN_GEAR_CLS_DEFAULT = 'p-2.5 border transition-all duration-300 bg-black border-neutral-800 text-neutral-500 hover:text-white hover:border-neutral-600 shrink-0';
const ADMIN_GEAR_CLS_ACTIVE  = 'p-2.5 border transition-all duration-300 bg-red-600 border-red-500 text-white shrink-0';

// Fecha o overlay com a tecla ESC.
function _adminEscHandler(ev) {
  if (ev.key === 'Escape' && state.adminOpen) closeAdmin();
}

// Mostra/esconde o overlay admin e renderiza o painel no container próprio.
// Não toca no #main-container — a vertente de baixo fica preservada.
function renderAdminOverlay() {
  const overlay = document.getElementById('admin-overlay');
  if (!overlay) return;
  const gear = document.getElementById('admin-toggle-btn');
  if (state.adminOpen) {
    overlay.classList.remove('hidden');
    document.body.style.overflow = 'hidden'; // trava scroll do fundo
    if (gear) gear.className = ADMIN_GEAR_CLS_ACTIVE; // engrenagem em destaque
    // Label do botão de fechar indica para onde volta.
    const lbl = document.getElementById('admin-close-label');
    if (lbl) lbl.textContent = state.returnEnvironment === 'om'
      ? 'Voltar ao O&M'
      : 'Voltar ao Comercial';
    document.addEventListener('keydown', _adminEscHandler);
    const content = document.getElementById('admin-overlay-content');
    if (content && typeof renderAdminPanel === 'function') renderAdminPanel(content);
  } else {
    overlay.classList.add('hidden');
    overlay.scrollTop = 0;
    document.body.style.overflow = '';
    if (gear) gear.className = ADMIN_GEAR_CLS_DEFAULT; // restaura aparência
    document.removeEventListener('keydown', _adminEscHandler);
  }
  queueAppLucideCreateIcons();
}

function setViewMode(mode) {
  state.viewMode = mode;
  document.getElementById('btn-grid').className = mode === 'grid'
    ? 'p-3 transition-all bg-gradient-to-r from-orange-600 to-yellow-500 text-black'
    : 'p-3 transition-all text-neutral-600 hover:text-white';
  document.getElementById('btn-list').className = mode === 'list'
    ? 'p-3 transition-all bg-gradient-to-r from-orange-600 to-yellow-500 text-black'
    : 'p-3 transition-all text-neutral-600 hover:text-white';
  renderContent();
}

function syncSearchToolbarForActiveTab() {
  const searchInput = document.getElementById('search-input');
  if (!searchInput) return;

  const isAdminClientes = state.activeTab === 'clientes' && state.isAdmin;
  searchInput.placeholder = isAdminClientes
    ? 'BUSCAR CLIENTE, CIDADE, TELEFONE OU VENDEDOR...'
    : 'BUSCAR CLIENTE...';

  // Não sobrescreve o texto enquanto a pessoa está digitando no campo.
  if (document.activeElement === searchInput) return;
  searchInput.value = isAdminClientes
    ? String(state.adminClientesFilters?.search || '')
    : String(state.searchTerm || '');
}

// =======================================================================
// ABA PROPOSTAS — Repaginação Comercial (Fase D + ciclo de vida 13/07/2026)
// Lista sobre state.propostas (já carregado e escopado por fetchPropostas).
// Ciclo real desde 13/07/2026: GERADA → ENVIADA (vendedor envia/copia o link)
// → VISTA (cliente abre o proposta.html; RPC registrar_proposta_view grava
// vista_em/vista_count) → ACEITA (venda fechada vinculada por proposta_id).
// Linhas antigas seguem GERADA — compatível.
// =======================================================================
// Renderização em lotes (27/07/2026): a lista desenhava até 300 cards de uma
// vez e travava a aba. Agora entram 10 por vez e o próximo lote é anexado
// sozinho conforme o usuário rola (sentinela + IntersectionObserver).
// Só a RENDERIZAÇÃO é limitada — os 5 KPIs, o contador do título e a busca
// continuam operando sobre a base completa (state.propostas).
const PROPOSTAS_RENDER_LOTE = 10;
let _propostasRenderLimit = PROPOSTAS_RENDER_LOTE;
let _propostasObserver = null;
let _propostasCarregando = false;

function resetPropostasRenderLimit() {
  _propostasRenderLimit = PROPOSTAS_RENDER_LOTE;
}

const PROPOSTA_STATUS_STYLE = {
  GERADA:  { cls: 'bg-neutral-800/60 text-neutral-400 border-neutral-700' },
  ENVIADA: { cls: 'bg-blue-500/10 text-blue-400 border-blue-500/30' },
  VISTA:   { cls: 'bg-orange-500/10 text-orange-400 border-orange-500/30' },
  ACEITA:  { cls: 'bg-green-500/10 text-green-400 border-green-500/30' },
};

function propostaStatus(p) {
  const s = String(p?.status || 'GERADA').toUpperCase();
  return PROPOSTA_STATUS_STYLE[s] ? s : 'GERADA';
}

function propostaPreco(p) {
  const isPersonalizada = p.proposal_mode === 'PERSONALIZADA' || p.proposal_mode === 'EQUIPAMENTOS';
  const valor = isPersonalizada ? (p.custom_total_price || p.kit_price) : p.kit_price;
  // + adicionais de mobilidade elétrica (carregador, scooter): o valor é o da proposta inteira
  return Number(valor || 0) + (Number(p.adicionais_total) || 0);
}

function propostaPotencia(p) {
  return p.kit_power || p.custom_system_power_kwp || 0;
}

const _propostasSearchDebounced = debounce((value) => {
  state.propostasSearch = String(value || '');
  resetPropostasRenderLimit(); // busca nova recomeça do 1º lote
  renderContent();
}, 180);

function handlePropostasSearchInput(value) {
  _propostasSearchDebounced(value);
}

// Filtros da aba Propostas. Vendedor e período (data em que a proposta foi
// criada, De/Até igual ao Cadastro de Clientes) mudam também os números do topo
// (ver os resultados de um vendedor/período); status e busca só filtram a lista —
// senão "Vistas"/"Aceitas" zerariam ao filtrar por outro status.
function setPropostasFiltro(chave, valor) {
  const v = String(valor || 'all');
  if (chave === 'vendedor') state.propostasVendedor = v.toLowerCase();
  else if (chave === 'mes') state.propostasMes = v;
  else if (chave === 'status') state.propostasStatus = v.toUpperCase();
  else return;
  resetPropostasRenderLimit();
  renderContent();
}

// ---------- Personalizado (De/Até), usado em Propostas e Vendas ----------
// Guardado como { on, de, ate }, com dias 'AAAA-MM-DD'.
function periodoFaixa(f) {
  if (!f || !f.on) return null;
  const de = String(f.de || ''), ate = String(f.ate || '');
  return de || ate ? { de, ate } : null;
}
// ligar abre De/Até do dia 1º do mês até hoje
function periodoInicial(on) {
  if (!on) return { on: false, de: '', ate: '' };
  const hoje = new Date();
  return { on: true, de: _cliYmd(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), ate: _cliYmd(hoje) };
}
function periodoDoMes(chaveMes) {
  const [a, m] = String(chaveMes || '').split('-').map(Number);
  return a && m ? { on: true, de: _cliYmd(new Date(a, m - 1, 1)), ate: _cliYmd(new Date(a, m, 0)) } : null;
}
function periodoComData(f, k, v) {
  const data = /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
  return { ...(f || {}), on: true, [k === 'ate' ? 'ate' : 'de']: data };
}
function dataNaFaixa(dataHora, faixa) {
  if (!faixa) return true;
  const d = new Date(dataHora);
  if (Number.isNaN(d.getTime())) return false;
  const dia = _cliYmd(d); // dia no horário local, como em Clientes
  return (!faixa.de || dia >= faixa.de) && (!faixa.ate || dia <= faixa.ate);
}

function propostasPeriodoFaixa() {
  return periodoFaixa(state.propostasPeriodo);
}

function setPropostasPeriodo(on) {
  state.propostasPeriodo = periodoInicial(on);
  resetPropostasRenderLimit();
  renderContent();
}

function setPropostasPeriodoData(k, v) {
  state.propostasPeriodo = periodoComData(state.propostasPeriodo, k, v);
  resetPropostasRenderLimit();
  renderContent();
}

// Mês escolhido no seletor antigo (guardado na aba do navegador) vira De/Até.
function propostasMigrarMesAntigo() {
  const doMes = periodoDoMes(state.propostasMes);
  if (doMes && !state.propostasPeriodo?.on) state.propostasPeriodo = doMes;
  state.propostasMes = 'all';
}

function limparPropostasFiltros() {
  state.propostasVendedor = 'all';
  state.propostasMes = 'all';
  state.propostasPeriodo = { on: false, de: '', ate: '' };
  state.propostasStatus = 'ALL';
  state.propostasSearch = '';
  resetPropostasRenderLimit();
  renderContent();
}

function propostasFiltroSelectHTML(chave, valorAtual, opcoes, rotuloTodos, icone) {
  const ativo = valorAtual !== 'all' && valorAtual !== 'ALL';
  return `
    <div class="relative">
      <i data-lucide="${icone}" class="w-3.5 h-3.5 ${ativo ? 'text-orange-400' : 'text-neutral-600'} absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
      <select onchange="setPropostasFiltro('${chave}', this.value)" aria-label="${escapeHTML(rotuloTodos)}" class="bg-black border ${ativo ? 'border-orange-500/60 text-orange-400' : 'border-neutral-800 text-neutral-300'} pl-9 pr-3 py-2.5 text-[10px] font-black uppercase tracking-widest">
        <option value="${chave === 'status' ? 'ALL' : 'all'}">${escapeHTML(rotuloTodos)}</option>
        ${opcoes.map((o) => `<option value="${escapeHTML(o.v)}" ${o.v === valorAtual ? 'selected' : ''}>${escapeHTML(o.l)}</option>`).join('')}
      </select>
    </div>`;
}

// O mesmo cadastro de clientes é o primeiro passo de "Nova proposta".
// Os campos e eventos continuam no formulário original; a busca fica na outra aba.
function openNovaPropostaPicker(initialTab = 'novo') {
  openClientModal({ forProposal: true, onSaved: (client) => openProposalBuilder(client.id, 'novo') });
  const overlay = document.getElementById('client-modal-overlay');
  const form = document.getElementById('client-form');
  const heading = overlay.querySelector('h2');
  if (heading) {
    heading.dataset.npOriginalTitle = heading.textContent;
    heading.textContent = 'Nova proposta';
  }
  overlay.style.zIndex = '95';

  const tabs = document.createElement('div');
  tabs.className = 'np-picker-deco np-picker-tabs flex gap-2 mx-6 mt-3 p-1 bg-neutral-800';
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Cliente da proposta');
  tabs.innerHTML = `
    <button type="button" id="np-tab-novo" role="tab" aria-selected="true" aria-controls="client-form" onclick="setNovaPropostaPickerTab('novo')" class="flex-1 py-2 px-3 text-xs font-bold text-white bg-neutral-700 on">Cliente novo</button>
    <button type="button" id="np-tab-existente" role="tab" aria-selected="false" aria-controls="np-picker-existing" onclick="setNovaPropostaPickerTab('existente')" class="flex-1 py-2 px-3 text-xs font-bold text-neutral-400">Já é cliente</button>`;
  form.insertAdjacentElement('beforebegin', tabs);

  const searchPane = document.createElement('div');
  searchPane.id = 'np-picker-existing';
  searchPane.className = 'np-picker-deco hidden';
  searchPane.setAttribute('role', 'tabpanel');
  searchPane.setAttribute('aria-labelledby', 'np-tab-existente');
  searchPane.innerHTML = `
      <div class="p-4">
        <div class="relative">
          <i data-lucide="search" class="w-3.5 h-3.5 text-neutral-600 absolute left-3 top-1/2 -translate-y-1/2"></i>
          <input id="np-picker-search" type="text" placeholder="Buscar cliente por nome, telefone ou cidade" class="w-full bg-black border border-neutral-800 text-white pl-9 pr-3 py-2.5 text-[11px] font-bold tracking-wide" autocomplete="off">
        </div>
      </div>
      <div id="np-picker-list" class="overflow-y-auto custom-scrollbar" style="max-height:50vh"></div>
      <div class="p-4 border-t border-neutral-800 bg-black/40">
        <button type="button" onclick="setNovaPropostaPickerTab('novo')" class="btn btn-ghost btn-sm btn-block"><i data-lucide="user-plus"></i> Não achou? Cadastrar cliente novo</button>
      </div>`;
  form.insertAdjacentElement('afterend', searchPane);
  const save = document.getElementById('btn-save-client');
  if (save) save.innerHTML = 'Salvar e fazer orçamento <i data-lucide="arrow-right" class="w-4 h-4"></i>';
  const input = document.getElementById('np-picker-search');
  if (input) input.addEventListener('input', () => renderNovaPropostaPickerList(input.value));
  renderNovaPropostaPickerList('');
  setNovaPropostaPickerTab(initialTab);
  lucide.createIcons();
}

function resetNovaPropostaPicker() {
  const overlay = document.getElementById('client-modal-overlay');
  if (!overlay) return;
  overlay.querySelectorAll('.np-picker-deco').forEach((el) => el.remove());
  overlay.style.zIndex = '';
  const form = document.getElementById('client-form');
  if (form) form.classList.remove('hidden');
  const heading = overlay.querySelector('h2');
  if (heading && heading.dataset.npOriginalTitle) {
    heading.textContent = heading.dataset.npOriginalTitle;
    delete heading.dataset.npOriginalTitle;
  }
}

function setNovaPropostaPickerTab(tab) {
  const novo = tab !== 'existente';
  document.getElementById('client-form')?.classList.toggle('hidden', !novo);
  document.getElementById('np-picker-existing')?.classList.toggle('hidden', novo);
  ['novo', 'existente'].forEach((key) => {
    const button = document.getElementById(`np-tab-${key}`);
    const selected = (key === 'novo') === novo;
    if (!button) return;
    button.classList.toggle('on', selected);
    button.classList.toggle('bg-neutral-700', selected);
    button.classList.toggle('text-white', selected);
    button.classList.toggle('text-neutral-400', !selected);
    button.setAttribute('aria-selected', String(selected));
  });
  const input = document.getElementById(novo ? 'client-nome' : 'np-picker-search');
  if (input) input.focus();
}

function getNovaPropostaClientes() {
  // Mesmo recorte da aba Clientes (admin respeita o escopo global ativo).
  return state.isAdmin && typeof applyAdminGlobalScope === 'function'
    ? applyAdminGlobalScope(state.clientes || [])
    : (Array.isArray(state.clientes) ? state.clientes : []);
}

function findNovaPropostaClienteTelefone(telefone) {
  const digits = digitsOnly(telefone);
  return digits.length >= 10
    ? getNovaPropostaClientes().find((client) => digitsOnly(client?.telefone) === digits)
    : null;
}

function selectNovaPropostaCliente(clientId) {
  if (!getNovaPropostaClientes().some((client) => String(client.id) === String(clientId))) return;
  const pickerTab = document.getElementById('np-tab-existente')?.getAttribute('aria-selected') === 'true' ? 'existente' : 'novo';
  closeClientModal();
  openProposalBuilder(clientId, pickerTab);
}

function renderNovaPropostaDuplicateWarning(dup, warnEl, btnSave) {
  const overlay = document.getElementById('client-modal-overlay');
  if (overlay?.dataset.proposalFlow !== 'true') return false;
  const client = findNovaPropostaClienteTelefone(document.getElementById('client-telefone')?.value);
  if (!client) {
    if (!dup?.existe) return false;
    // Não oferece um cadastro fora do escopo de clientes que o usuário pode usar.
    warnEl.className = 'text-[10px] font-bold p-2.5 border mt-1 bg-blue-500/10 border-blue-500/30 text-blue-300';
    warnEl.innerHTML = 'Já existe um cadastro com este telefone. Busque na aba <strong>Já é cliente</strong> ou confirme com seu gestor.';
    btnSave.disabled = true;
    return true;
  }
  warnEl.className = 'text-[10px] font-bold p-2.5 border mt-1 bg-blue-500/10 border-blue-500/30 text-blue-300 np-duplicate';
  warnEl.innerHTML = `<span>Esse número já é do <strong>${escapeHTML(client.nome || 'cliente')}</strong>${client.cidade ? ` (${escapeHTML(client.cidade)})` : ''}.</span><button type="button" class="btn btn-secondary btn-sm">Usar esse cliente</button>`;
  warnEl.querySelector('button').onclick = () => selectNovaPropostaCliente(client.id);
  btnSave.disabled = true;
  return true;
}

function renderNovaPropostaPickerList(term) {
  const listEl = document.getElementById('np-picker-list');
  if (!listEl) return;

  const source = getNovaPropostaClientes();
  const t = normalizeFilterText(String(term || '').trim());
  const phoneTerm = digitsOnly(term);
  const rows = (t
    ? source.filter((c) => normalizeFilterText(`${c?.nome || ''} ${c?.telefone || ''} ${c?.cidade || ''}`).includes(t)
      || (phoneTerm.length >= 3 && digitsOnly(c?.telefone).includes(phoneTerm)))
    : source).slice(0, 30);

  if (rows.length === 0) {
    listEl.innerHTML = '<div class="py-10 text-center text-neutral-600 text-[10px] font-black uppercase tracking-widest">Nenhum cliente encontrado</div>';
    return;
  }

  listEl.innerHTML = rows.map((c) => `
    <button type="button" data-client-id="${escapeHTML(c.id)}"
      class="w-full text-left px-5 py-3 border-b border-neutral-800/60 hover:bg-neutral-800/50 transition-colors flex items-center justify-between gap-3">
      <span class="min-w-0">
        <span class="block text-white text-xs font-black uppercase truncate">${escapeHTML(c?.nome || 'CLIENTE')}</span>
        <span class="block text-[9px] text-neutral-500 font-bold truncate">${escapeHTML(c?.cidade || '')}${c?.telefone ? ` · ${escapeHTML(c.telefone)}` : ''}</span>
      </span>
      <i data-lucide="chevron-right" class="w-4 h-4 text-neutral-600 shrink-0"></i>
    </button>`).join('');
  listEl.querySelectorAll('button[data-client-id]').forEach((button) => {
    button.onclick = () => selectNovaPropostaCliente(button.dataset.clientId);
  });
  lucide.createIcons();
}

// Fonte única da lista: o render e o carregador de lote leem daqui, para o
// append nunca trabalhar sobre um array congelado (proposta salva no meio).
function getPropostasFiltradas() {
  // Mesmo escopo de permissão que o Dashboard usa para propostas.
  const escopo = getDashboardScopedRows(state.propostas || []);
  const vendedor = canUseDashVendedorFilter() ? String(state.propostasVendedor || 'all') : 'all';
  const mes = String(state.propostasMes || 'all');
  const status = String(state.propostasStatus || 'ALL');
  const periodo = propostasPeriodoFaixa();

  // rows = base dos números do topo (escopo + vendedor + mês/período)
  const rows = escopo.filter((p) =>
    (vendedor === 'all' || String(p.vendedor_email || '').trim().toLowerCase() === vendedor)
    && (mes === 'all' || toMonthKey(p.created_at) === mes)
    && dataNaFaixa(p.created_at, periodo));

  const term = String(state.propostasSearch || '').trim().toLowerCase();
  const filtered = rows.filter((p) =>
    (status === 'ALL' || propostaStatus(p) === status)
    && (!term || `${p.cliente_nome || ''} ${p.kit_nome || ''}`.toLowerCase().includes(term)));

  return { escopo, rows, filtered, term, vendedor, mes, status, periodo };
}

function propostaCardHTML(p) {
  const kwp = propostaPotencia(p);
  const st = propostaStatus(p);
  const stStyle = PROPOSTA_STATUS_STYLE[st];
  // "Cliente VIU a proposta" é o gatilho de venda — merece destaque na linha.
  const vistaInfo = st === 'VISTA' && p.vista_em
    ? `<span class="text-[9px] text-orange-400/80 font-bold">vista ${typeof crmTimeAgo === 'function' ? crmTimeAgo(p.vista_em) : formatDate(p.vista_em)}${Number(p.vista_count) > 1 ? ` · ${p.vista_count}x` : ''}</span>`
    : '';
  return `
      <div class="border ${st === 'VISTA' ? 'border-orange-500/30' : 'border-neutral-800'} bg-[#0f0f10] p-4 flex items-center gap-4 flex-wrap hover:border-neutral-700 transition-colors">
        <div class="flex-1 min-w-[160px]">
          <div class="flex items-center gap-2 min-w-0">
            <span class="text-white text-sm font-black uppercase truncate">${escapeHTML(p.cliente_nome || 'Sem cliente')}</span>
            <span class="text-[8px] px-1.5 py-0.5 uppercase font-black tracking-widest border shrink-0 ${stStyle.cls}">${st}</span>
            ${vistaInfo}
          </div>
          <div class="text-[10px] text-neutral-500 font-bold truncate">${escapeHTML(p.kit_nome || 'Proposta')}${p.numero ? ` · Nº ${escapeHTML(String(p.numero))}` : ''}</div>
        </div>
        <div class="hidden sm:block text-center"><div class="text-white text-sm font-black stat-num">${escapeHTML(String(kwp || '-'))}</div><div class="text-[8px] text-neutral-600 font-bold uppercase tracking-widest">kWp</div></div>
        <div class="text-right"><div class="text-green-400 text-sm font-black stat-num">${formatCurrency(propostaPreco(p))}</div><div class="text-[8px] text-neutral-600 font-bold uppercase tracking-widest">${formatDate(p.created_at)}</div></div>
        <a href="proposta-pdf.html?id=${p.id}" target="_blank" rel="noopener" title="Baixar PDF" class="btn btn-secondary btn-sm btn-icon"><i data-lucide="file-down"></i></a>
        <a href="proposta.html?id=${p.id}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm"><i data-lucide="external-link"></i>Abrir</a>
      </div>`;
}

function propostasSentinelHTML(mostrando, total) {
  return `
    <div id="propostas-sentinel" class="text-center text-[10px] text-neutral-600 font-bold uppercase tracking-widest py-4">
      Carregando mais… <span id="propostas-progress">${mostrando} de ${total}</span>
    </div>`;
}

// O <main> não tem overflow próprio: o scroll é o da janela, então o
// IntersectionObserver com root padrão (viewport) serve.
function setupPropostasInfiniteScroll() {
  if (_propostasObserver) { _propostasObserver.disconnect(); _propostasObserver = null; }
  _propostasCarregando = false;
  const sentinel = document.getElementById('propostas-sentinel');
  if (!sentinel || typeof IntersectionObserver !== 'function') return;
  _propostasObserver = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) propostasCarregarMaisLote();
  }, { rootMargin: '300px' }); // dispara um pouco antes de chegar no fim
  _propostasObserver.observe(sentinel);
}

// Append incremental — não passa por renderContent(), para não piscar a tela
// nem perder a posição do scroll.
function propostasCarregarMaisLote() {
  if (_propostasCarregando) return;
  const listEl = document.getElementById('propostas-list');
  const sentinel = document.getElementById('propostas-sentinel');
  if (!listEl || !sentinel) return;

  _propostasCarregando = true;
  try {
    const { filtered } = getPropostasFiltradas();
    const lote = filtered.slice(_propostasRenderLimit, _propostasRenderLimit + PROPOSTAS_RENDER_LOTE);
    if (lote.length > 0) {
      listEl.insertAdjacentHTML('beforeend', lote.map(propostaCardHTML).join(''));
      _propostasRenderLimit += lote.length;
      lucide.createIcons();
    }

    if (_propostasRenderLimit >= filtered.length) {
      if (_propostasObserver) { _propostasObserver.disconnect(); _propostasObserver = null; }
      sentinel.remove();
      return;
    }

    const progress = document.getElementById('propostas-progress');
    if (progress) progress.textContent = `${_propostasRenderLimit} de ${filtered.length}`;
    // Re-observa: em tela alta o sentinela continua visível depois do append e
    // o observer não dispararia de novo sozinho — a lista empacaria em 10.
    if (_propostasObserver) {
      _propostasObserver.unobserve(sentinel);
      _propostasObserver.observe(sentinel);
    }
  } finally {
    _propostasCarregando = false;
  }
}

function renderPropostasList(container) {
  container.className = 'flex flex-col gap-4';

  const emptyState = document.getElementById('empty-state');
  if (emptyState) emptyState.classList.add('hidden');

  const { escopo, rows, filtered, term, vendedor, mes, status, periodo } = getPropostasFiltradas();

  // Opções dos filtros saem do escopo inteiro (não do recorte), para dar para
  // trocar de vendedor/mês sem voltar antes para "todos".
  const vendOpts = canUseDashVendedorFilter()
    ? getDashboardVendedorOptions([escopo])
        .map((email) => ({ v: email, l: dashVendedorNome(email) }))
        .sort((a, b) => a.l.localeCompare(b.l, 'pt-BR'))
    : [];
  if (vendedor !== 'all' && !vendOpts.some((o) => o.v === vendedor)) vendOpts.unshift({ v: vendedor, l: dashVendedorNome(vendedor) });
  const mesOpts = [...new Set(escopo.map((p) => toMonthKey(p.created_at)).filter(Boolean))]
    .sort().reverse()
    .map((m) => ({ v: m, l: formatMonthLabel(m) }));
  const statusOpts = Object.keys(PROPOSTA_STATUS_STYLE).map((s) => ({ v: s, l: s }));
  const filtrosAtivos = [vendedor !== 'all', mes !== 'all', Boolean(periodo), status !== 'ALL', Boolean(term)].filter(Boolean).length;

  // Resumo agregado (sobre o escopo completo, não afetado pela busca).
  const now = new Date();
  const somaTodas = rows.reduce((acc, p) => acc + propostaPreco(p), 0);
  const ticket = rows.length ? somaTodas / rows.length : 0;

  // Valor fechado: dinheiro que virou negócio. Conta 1 valor por cliente com
  // status FECHADO no funil (a proposta de MAIOR valor dele) — somar todas as
  // propostas do cliente contaria rascunhos/revisões da mesma venda. Cresce
  // conforme a equipe marca clientes como FECHADO.
  const clientesScopeProp = getDashboardScopedRows(state.clientes || []);
  const fechadoIds = new Set(
    clientesScopeProp
      .filter((c) => String(c.status || '').toUpperCase() === 'FECHADO')
      .map((c) => c.id)
  );
  const maiorFechadoPorCliente = new Map();
  rows.forEach((p) => {
    if (!fechadoIds.has(p.cliente_id)) return;
    const v = propostaPreco(p);
    if (v > (maiorFechadoPorCliente.get(p.cliente_id) || 0)) maiorFechadoPorCliente.set(p.cliente_id, v);
  });
  const valorFechado = [...maiorFechadoPorCliente.values()].reduce((a, b) => a + b, 0);
  const noMes = rows.filter((p) => {
    const d = new Date(p.created_at);
    return !Number.isNaN(d.getTime()) && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }).length;
  const nVistas = rows.filter((p) => propostaStatus(p) === 'VISTA').length;
  const nAceitas = rows.filter((p) => propostaStatus(p) === 'ACEITA').length;

  const visible = filtered.slice(0, _propostasRenderLimit);

  let html = `
    <section class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl md:text-3xl font-black text-white uppercase tracking-tighter leading-none">Propostas <span class="text-transparent bg-clip-text bg-gradient-to-r from-orange-500 to-yellow-400">${rows.length}</span></h1>
        <p class="text-neutral-600 text-[10px] font-bold uppercase tracking-widest mt-1">Histórico de propostas geradas</p>
      </div>
      <div class="flex items-center gap-2">
        <button class="btn btn-primary" onclick="openNovaPropostaPicker()"><i data-lucide="plus"></i>Nova Proposta</button>
      </div>
    </section>

    <section class="grid grid-cols-2 lg:grid-cols-5 gap-3">
      <div class="p-4 border border-neutral-800 bg-[#0f0f10]"><div class="text-[9px] font-black uppercase tracking-widest text-neutral-500 mb-2">Total geradas</div><div class="text-2xl font-black text-white stat-num">${rows.length}</div></div>
      <div class="p-4 border border-neutral-800 bg-[#0f0f10]"><div class="text-[9px] font-black uppercase tracking-widest text-orange-400/80 mb-2">Vistas pelo cliente</div><div class="text-2xl font-black text-orange-400 stat-num">${nVistas}</div></div>
      <div class="p-4 border border-neutral-800 bg-[#0f0f10]"><div class="text-[9px] font-black uppercase tracking-widest text-green-500/80 mb-2">Aceitas</div><div class="text-2xl font-black text-green-400 stat-num">${nAceitas}</div></div>
      <div class="p-4 border border-neutral-800 bg-[#0f0f10]"><div class="text-[9px] font-black uppercase tracking-widest text-green-500/80 mb-2">Valor fechado</div><div class="text-2xl font-black text-green-400 stat-num">${formatCurrencyCompact(valorFechado)}</div></div>
      <div class="p-4 border border-neutral-800 bg-[#0f0f10]"><div class="text-[9px] font-black uppercase tracking-widest text-neutral-500 mb-2">Ticket médio</div><div class="text-2xl font-black text-white stat-num">${formatCurrencyCompact(ticket)}</div></div>
    </section>

    <section class="flex flex-wrap items-center gap-2 border border-neutral-800 bg-[#0f0f10] p-3">
      <div class="flex items-center gap-2 flex-1 min-w-[200px] bg-black border border-neutral-800 px-3">
        <i data-lucide="search" class="w-3.5 h-3.5 text-neutral-600"></i>
        <input type="text" value="${escapeHTML(state.propostasSearch || '')}" oninput="handlePropostasSearchInput(this.value)" placeholder="Buscar por cliente ou kit..." class="bg-transparent text-xs text-white py-2.5 outline-none flex-1 placeholder:text-neutral-600">
      </div>
      ${vendOpts.length ? propostasFiltroSelectHTML('vendedor', vendedor, vendOpts, 'Todos os vendedores', 'user') : ''}
      ${propostasFiltroSelectHTML('mes', mes, mesOpts, 'Todos os meses', 'calendar')}
      ${propostasFiltroSelectHTML('status', status, statusOpts, 'Todos os status', 'list-filter')}
      ${filtrosAtivos
        ? `<button onclick="limparPropostasFiltros()" class="btn btn-ghost btn-sm"><i data-lucide="filter-x"></i>Limpar</button>
           <span class="text-[9px] font-black uppercase tracking-widest text-neutral-600">${filtered.length} de ${escopo.length}</span>`
        : `<span class="text-[9px] font-black uppercase tracking-widest text-neutral-600">${noMes} no mês</span>`}
    </section>
  `;

  if (visible.length === 0) {
    html += `
      <div class="py-16 text-center text-neutral-600 font-bold uppercase tracking-widest text-xs border border-dashed border-neutral-800/60 bg-neutral-950/40">
        <i data-lucide="file-clock" class="w-10 h-10 mx-auto mb-3 opacity-30"></i>
        ${filtrosAtivos ? 'Nenhuma proposta com esses filtros' : 'Nenhuma proposta gerada ainda'}
      </div>`;
    container.innerHTML = html;
    lucide.createIcons();
    if (_propostasObserver) { _propostasObserver.disconnect(); _propostasObserver = null; }
    return;
  }

  html += `<section id="propostas-list" class="flex flex-col gap-2">${visible.map(propostaCardHTML).join('')}</section>`;

  if (filtered.length > visible.length) {
    html += propostasSentinelHTML(visible.length, filtered.length);
  }

  container.innerHTML = html;
  lucide.createIcons();
  setupPropostasInfiniteScroll();
}

function renderContent() {
  const restoreFocus = captureTextInputFocus();
  _renderContentImpl();
  restoreFocus();
}

function _renderContentImpl() {
  const container       = document.getElementById('main-container');
  const toggleContainer = document.getElementById('view-toggle-container');
  const adminBar        = document.getElementById('admin-bar');
  const mainToolbar     = document.getElementById('main-toolbar');
  const emptyState      = document.getElementById('empty-state');

  emptyState.classList.add('hidden');

  // Ambiente O&M: delega para o módulo om.js
  if (state.environment === 'om') {
    stopDashboardClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    if (typeof renderOMRoute === 'function') {
      renderOMRoute(container, state.omActiveTab);
    } else {
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Módulo O&M não carregado.</div>';
    }
    queueAppLucideCreateIcons();
    return;
  }

  // Ambiente Financeiro: delega para o módulo financeiro.js
  if (state.environment === 'financeiro') {
    stopDashboardClock();
    if (typeof stopOmClock === 'function') stopOmClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    if (typeof renderFinRoute === 'function') {
      renderFinRoute(container, state.finActiveTab);
    } else {
      // primeiro acesso antes do download em segundo plano terminar
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Carregando o Financeiro…</div>';
      carregarFinanceiro()
        .then(() => { if (state.environment === 'financeiro') renderContent(); })
        .catch(() => {
          if (state.environment !== 'financeiro') return;
          container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Não foi possível carregar o Financeiro. Verifique a internet e tente de novo.</div>';
        });
    }
    queueAppLucideCreateIcons();
    return;
  }

  // Ambiente Vistoria: delega para o módulo vistoria.js
  if (state.environment === 'vistoria') {
    stopDashboardClock();
    if (typeof stopOmClock === 'function') stopOmClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    if (typeof renderVistoriaRoute === 'function') {
      renderVistoriaRoute(container, state.vistoriaActiveTab);
    } else {
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Módulo Vistoria não carregado.</div>';
    }
    queueAppLucideCreateIcons();
    return;
  }

  // Ambiente Rede (só admin): delega para o módulo rede.js
  if (state.environment === 'rede') {
    stopDashboardClock();
    if (typeof stopOmClock === 'function') stopOmClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    if (typeof renderRedeRoute === 'function') {
      renderRedeRoute(container, state.redeActiveTab);
    } else {
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Módulo Rede não carregado.</div>';
    }
    queueAppLucideCreateIcons();
    return;
  }

  // Ambientes Marketing (mkt.js) e Arquivos (docs.js), baixados na primeira vez
  if (ENVS_CONTEUDO.includes(state.environment)) {
    stopDashboardClock();
    if (typeof stopOmClock === 'function') stopOmClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    const env = state.environment, ehDoc = env === 'arquivos';
    if (ehDoc) {
      if (!arqAbasVisiveis().some((t) => t.id === state.arqActiveTab)) state.arqActiveTab = 'inicio';
    } else if (!mktAbasVisiveis().some((t) => t.id === state.mktActiveTab)) state.mktActiveTab = mktAbaInicial();
    const fn = ehDoc ? 'renderDocsRoute' : 'renderMktRoute';
    if (typeof window[fn] === 'function') {
      window[fn](container, ehDoc ? state.arqActiveTab : state.mktActiveTab);
    } else {
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Carregando…</div>';
      carregarConteudo()
        .then(() => { if (state.environment === env) renderContent(); })
        .catch(() => {
          if (state.environment !== env) return;
          container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Não foi possível carregar. Verifique a internet e tente de novo.</div>';
        });
    }
    queueAppLucideCreateIcons();
    return;
  }

  // Ambiente Engenharia: delega para o módulo engenharia.js
  if (state.environment === 'engenharia') {
    stopDashboardClock();
    if (typeof stopOmClock === 'function') stopOmClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    if (typeof renderEngRoute === 'function') {
      renderEngRoute(container, state.engActiveTab);
    } else {
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Módulo Engenharia não carregado.</div>';
    }
    queueAppLucideCreateIcons();
    return;
  }

  // Saindo do O&M: para clock interno do módulo
  if (typeof stopOmClock === 'function') stopOmClock();

  // Parceiro: qualquer aba fora das dele (estado velho, atalho) cai em Clientes.
  if (state.isParceiro && !TABS_PARCEIRO.includes(state.activeTab)) state.activeTab = TABS_PARCEIRO[0];

  if (state.activeTab === 'dashboard') {
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    renderDashboard(container);
  } else if (state.activeTab === 'funil') {
    stopDashboardClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    renderFunil(container);
  } else if (state.activeTab === 'clientes') {
    stopDashboardClock();
    if (state.isAdmin) {
      mainToolbar.classList.add('hidden');
    } else {
      mainToolbar.classList.remove('hidden');
    }
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    renderClientesList(container);
  } else if (state.activeTab === 'propostas') {
    stopDashboardClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    renderPropostasList(container);
  } else if (state.activeTab === 'vendas') {
    stopDashboardClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    renderVendas(container);
  } else if (state.activeTab === 'obras') {
    stopDashboardClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    // Guard de rota: a aba só aparece para admin/gestor/franqueado; o hash não pode furar.
    if (!(state.isAdmin || state.isGestor)) {
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8 text-sm">Esta área é restrita a gestores.</div>';
    } else if (typeof renderObras === 'function') {
      renderObras(container);
    } else {
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Módulo Obras não carregado.</div>';
    }
  } else if (state.activeTab === 'desempenho') {
    stopDashboardClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    // a própria tela e o banco (crm_desempenho) barram quem não é gestão
    if (typeof window.renderComercialDesempenho === 'function') {
      window.renderComercialDesempenho(container);
    } else {
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Módulo Desempenho não carregado.</div>';
    }
  } else if (state.activeTab === 'analise') {
    stopDashboardClock();
    mainToolbar.classList.add('hidden');
    toggleContainer.classList.add('hidden');
    if (adminBar) adminBar.classList.add('hidden');
    // Guard de rota: espelha getActiveTabsForEnvironment (a aba nem aparece p/
    // vendedor, mas o hash #app/comercial/analise não pode furar).
    if (!(state.isAdmin || state.isGestor)) {
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8 text-sm">Esta área é restrita a gestores.</div>';
    } else if (typeof renderAnalise === 'function') {
      renderAnalise(container);
    } else {
      container.innerHTML = '<div class="text-neutral-500 font-bold p-8">Módulo Análise não carregado.</div>';
    }
  } else {
    // produtos (rota explícita no TABS) e qualquer id não mapeado caem aqui.
    stopDashboardClock();
    if (!state.isEditMode) {
      mainToolbar.classList.add('hidden');
    } else {
      mainToolbar.classList.remove('hidden');
      toggleContainer.classList.remove('hidden');
      if (adminBar) adminBar.classList.remove('hidden');
    }
    renderProductsList(container);
  }
  syncSearchToolbarForActiveTab();
  queueAppLucideCreateIcons();
}

// --- Event Listeners Globais ---
const _onSearchInput = debounce((value) => {
  if (state.isAdmin && state.activeTab === 'clientes') {
    state.adminClientesFilters.search = String(value || '');
    persistAdminPreferences();
    renderContent();
    return;
  }

  state.searchTerm = String(value || '');
  renderContent();
}, 180);

document.getElementById('search-input').addEventListener('input', (e) => {
  _onSearchInput(e.target.value);
});

document.getElementById('client-telefone').addEventListener('input', formatarTelefone);

// --- Inicialização ---
queueAppLucideCreateIcons();
if (typeof initAnalytics === 'function') {
  initAnalytics({ mode: 'internal' });
}
checkAuth();




// ==========================================
// AUTENTICAÇÃO
// ==========================================

// --- Proteção contra brute-force (persiste no sessionStorage para resistir a F5) ---
const _BF_KEY_ATTEMPTS = 'bf_attempts';
const _BF_KEY_UNTIL    = 'bf_until';
const _RECOVERY_KEY_UNTIL = 'recovery_until';
const RECOVERY_COOLDOWN_SECONDS = 60; // o Supabase só aceita 1 código por e-mail a cada 60 s

function _bfGetAttempts() { return parseInt(sessionStorage.getItem(_BF_KEY_ATTEMPTS) || '0', 10); }
function _bfSetAttempts(n) { sessionStorage.setItem(_BF_KEY_ATTEMPTS, String(n)); }
function _bfGetUntil()    { return parseInt(sessionStorage.getItem(_BF_KEY_UNTIL) || '0', 10); }
function _bfSetUntil(ts)  { sessionStorage.setItem(_BF_KEY_UNTIL, String(ts)); }
function _bfClear()       { sessionStorage.removeItem(_BF_KEY_ATTEMPTS); sessionStorage.removeItem(_BF_KEY_UNTIL); }
function _recoveryGetUntil() { return parseInt(sessionStorage.getItem(_RECOVERY_KEY_UNTIL) || '0', 10); }
function _recoverySetUntil(ts) { sessionStorage.setItem(_RECOVERY_KEY_UNTIL, String(ts)); }

let _loginLockout = false;

// --- Flag para fluxo de recuperação de senha ---
let _isPasswordRecovery = false;

// --- Cloudflare Turnstile: token capturado pelo widget, validado pelo Supabase no backend ---
let _captchaToken = null;

function onTurnstileSuccess(token) {
  _captchaToken = token;
}

function onTurnstileExpiry() {
  _captchaToken = null;
}

function onTurnstileError() {
  _captchaToken = null;
  const errorEl  = document.getElementById('login-error');
  const btnSubmit = document.getElementById('btn-submit-login');
  if (errorEl) {
    errorEl.innerText = 'Falha na verificação de segurança. Recarregue a página e tente novamente.';
    errorEl.classList.remove('hidden');
  }
  // Desabilita o botão até o usuário recarregar — impede envio sem captchaToken
  if (btnSubmit) btnSubmit.disabled = true;
}

// Guard pra não disparar logout automático em loop
let _sessionLossHandled = false;

// Pedido de conexão de IA guardado pela tela /oauth/consent (vale 15 min, só nesta aba).
async function _iaConsentVolta() {
  let pedido = null;
  try { pedido = JSON.parse(sessionStorage.getItem('ia_consent_volta') || 'null'); } catch (_) { pedido = null; }
  if (!pedido || !pedido.em || Date.now() - pedido.em > 15 * 60 * 1000) {
    if (pedido) { try { sessionStorage.removeItem('ia_consent_volta'); } catch (_) {} }
    return;
  }
  if (_isPasswordRecovery) return;
  try {
    const { data: aal } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') return; // 2FA ainda pendente
  } catch (_) { return; }
  try { sessionStorage.removeItem('ia_consent_volta'); } catch (_) {}
  if (pedido.conexoes) { window.location.replace('/ia'); return; }
  if (typeof pedido.id !== 'string' || !/^[A-Za-z0-9_-]{8,200}$/.test(pedido.id)) return;
  window.location.replace('/oauth/consent?authorization_id=' + encodeURIComponent(pedido.id));
}

// Detecta evento PASSWORD_RECOVERY (fluxo PKCE / magic-link do Supabase)
// e perda de sessão pós-login (refresh_token expirou/revogado)
supabaseClient.auth.onAuthStateChange((event, session) => {
  // Conectar IA (oauth-consent.js): quem veio da tela "Permitir" sem estar logado
  // volta pra ela depois do login — só com o 2FA concluído, se a conta tiver.
  if (session && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'MFA_CHALLENGE_VERIFIED')) {
    setTimeout(_iaConsentVolta, 0);
  }
  if (event === 'PASSWORD_RECOVERY') {
    _isPasswordRecovery = true;
    showPasswordResetForm();
    return;
  }

  // Detecção de sessão perdida: só age se o usuário ESTAVA logado (state.currentUser set).
  // Cobre:
  //  - SIGNED_OUT disparado pelo Supabase quando refresh falha
  //  - TOKEN_REFRESHED vindo com session=null (refresh quebrou)
  // Não atua durante o boot/login (state.currentUser ainda é null) nem em recovery.
  const lostSession =
    (event === 'SIGNED_OUT') ||
    (event === 'TOKEN_REFRESHED' && !session);

  if (lostSession && state.currentUser && !_isPasswordRecovery && !_sessionLossHandled) {
    _sessionLossHandled = true;
    try { showToast('Sessão expirada. Faça login novamente.'); } catch (_) {}
    // Reload leva pra tela de login (mesmo fluxo do handleLogout, sem chamar signOut duas vezes)
    setTimeout(() => window.location.reload(), 800);
  }
});

// --- Timeout de inatividade ---
let _inactivityTimer = null;

let _authLucideCreateIconsRaf = null;

function queueAuthLucideCreateIcons() {
  if (!window.lucide || typeof window.lucide.createIcons !== 'function') return;
  if (_authLucideCreateIconsRaf) return;

  _authLucideCreateIconsRaf = window.requestAnimationFrame(() => {
    _authLucideCreateIconsRaf = null;
    window.lucide.createIcons();
  });
}

function _authSetButtonWithIcon(btn, iconName, label, iconClass = 'w-5 h-5 stroke-[3px]') {
  if (!btn) return;
  btn.innerHTML = `<i data-lucide="${iconName}" class="${iconClass}"></i> <span data-auth-btn-label>${label}</span>`;
  queueAuthLucideCreateIcons();
}

function _authUpdateButtonLabel(btn, label) {
  if (!btn) return false;
  const labelEl = btn.querySelector('[data-auth-btn-label]');
  if (!labelEl) return false;
  labelEl.textContent = label;
  return true;
}


let _activeCheckFailureReason = null;

function _isLegacyMissingActiveCheckRpcError(error) {
  const code = String(error?.code || '');
  if (code === 'PGRST202' || code === '42883') return true;

  const detail = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`.toLowerCase();
  if (!detail.includes('is_current_user_active')) return false;

  return detail.includes('not found')
    || detail.includes('does not exist')
    || detail.includes('could not find')
    || detail.includes('schema cache')
    || detail.includes('no function matches');
}

function _isCurrentSessionBanned() {
  const bannedUntilRaw = state.currentUser?.banned_until;
  if (!bannedUntilRaw) return false;

  const bannedUntilTs = Date.parse(bannedUntilRaw);
  if (!Number.isFinite(bannedUntilTs)) return false;

  return bannedUntilTs > Date.now();
}

async function ensureUserIsActive() {
  _activeCheckFailureReason = null;

  try {
    const { data, error } = await supabaseClient.rpc('is_current_user_active');

    if (error) {
      if (_isLegacyMissingActiveCheckRpcError(error)) {
        const isInactiveLegacy = _isCurrentSessionBanned();
        if (isInactiveLegacy) {
          _activeCheckFailureReason = 'inactive';
          return false;
        }
        return true; // compatibilidade com base legada sem migration completa
      }

      _activeCheckFailureReason = 'rpc_error';
      return false;
    }

    const isActive = data !== false;
    if (!isActive) _activeCheckFailureReason = 'inactive';
    return isActive;
  } catch (_) {
    _activeCheckFailureReason = 'rpc_error';
    return false;
  }
}

function _getInactiveSessionMessage(reason) {
  if (reason === 'rpc_error') {
    return 'Nao foi possivel validar o status da conta. Tente novamente.';
  }
  return 'Usuario desativado. Contate o administrador.';
}

// O <head> do index.html já pinta o "carregando" quando há sessão salva (classe
// boot-resume no <html>). Toda saída do boot tira a classe para as telas voltarem
// a obedecer só às classes hidden de sempre.
function endBootResume() {
  document.documentElement.classList.remove('boot-resume');
}

async function blockInactiveSession(reason = _activeCheckFailureReason || 'inactive') {
  _sessionLossHandled = true; // suprime listener (fluxo dedicado de conta inativa)
  endBootResume();
  await supabaseClient.auth.signOut();
  if (typeof resetUser === 'function') resetUser();
  state.currentUser = null;
  document.getElementById('splash-screen').classList.add('hidden');
  document.getElementById('app-content').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
  const errorEl = document.getElementById('login-error');
  errorEl.innerText = _getInactiveSessionMessage(reason);
  errorEl.classList.remove('hidden');
  if (typeof chatTeardown === 'function') chatTeardown(true);
}
function startInactivityWatcher() {
  const MS = SESSION_TIMEOUT_HOURS * 60 * 60 * 1000;
  const reset = () => {
    clearTimeout(_inactivityTimer);
    _inactivityTimer = setTimeout(async () => {
      showToast('Sessão encerrada por inatividade.');
      await handleLogout();
    }, MS);
  };
  ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'].forEach(ev => {
    document.addEventListener(ev, reset, { passive: true });
  });
  reset();
}

async function checkAuth() {
  let splashRapido = null;
  try {
    // Detecta link de recuperação de senha (fluxo implícito via hash da URL)
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    if (hashParams.get('type') === 'recovery') {
      await supabaseClient.auth.getSession(); // troca o token de recuperação
      _isPasswordRecovery = true;
      showPasswordResetForm();
      return;
    }

    const { data: { session } } = await supabaseClient.auth.getSession();

    // Guard: onAuthStateChange pode ter detectado PASSWORD_RECOVERY (PKCE)
    if (_isPasswordRecovery) return;

    if (session && session.user) {
      state.currentUser = session.user;
      const isActive = await ensureUserIsActive();
      if (!isActive) {
        await blockInactiveSession();
        return;
      }
      // Lê role e franquia_id do app_metadata (JWT)
      const appMeta     = session.user.app_metadata || {};
      state.isAdmin     = appMeta.role === 'admin';
      state.isGestor    = appMeta.role === 'gestor';
      state.isTecnico   = appMeta.role === 'tecnico';
      state.isCoordenador = appMeta.role === 'coordenador_tecnico';
      state.isParceiro  = appMeta.role === 'parceiro';
      state.role        = appMeta.role || 'vendedor';
      state.franquiaId  = appMeta.franquia_id || null;
      // Técnico fica preso ao ambiente O&M, aba OS.
      if (state.isTecnico) { state.environment = 'om'; state.omActiveTab = 'os'; }
      // Parceiro fica preso ao Comercial, nas abas dele.
      if (state.isParceiro) { state.environment = 'comercial'; if (!TABS_PARCEIRO.includes(state.activeTab)) state.activeTab = TABS_PARCEIRO[0]; }
      state.adminPrefsLoaded = false;
      // Visão salva (Consolidado / Minha unidade) precisa estar no state ANTES
      // dos fetches: eles filtram por ela. Antes só era lida no renderHeaderUser,
      // depois dos dados — o botão mostrava "Minha unidade" com dados do consolidado.
      if (state.isAdmin && typeof hydrateAdminPreferences === 'function') hydrateAdminPreferences();
      if (state.isAdmin && state.franquiaId && !state.adminKitsFranquia) {
        state.adminKitsFranquia = state.franquiaId;
      }
      if (state.isAdmin || state.isGestor) {
        const adminBtn = document.getElementById('admin-toggle-btn');
        if (adminBtn) adminBtn.classList.remove('hidden');
      }
      document.getElementById('login-screen').classList.add('hidden');
      // Sessão já existia (F5/reabrir): sem tela de carregamento, só a barra
      // fina do topo enquanto os dados chegam. A tela com logo (initSplash)
      // fica para o login. startSplashRapido antes do endBootResume: a barra
      // já está visível pelo CSS do boot e não pisca na troca.
      splashRapido = startSplashRapido();
      endBootResume();

      startInactivityWatcher();
      await Promise.all([
        fetchFranquia(),
        fetchFranquiasCatalog(),
        fetchProfile(),
        fetchProducts(),
        window.Campanhas ? Campanhas.carregar() : null,
        fetchClientes(),
        fetchPropostas(),
        fetchVendas(),
        fetchComponentes(),
        fetchComunicados(),
        fetchCrmMetas(),
        updateVendedorStats(session.user.email),
      ]);
      if (typeof omRefreshAccess === 'function') await omRefreshAccess();
      if (typeof finRefreshAccess === 'function') await finRefreshAccess();
      if (typeof conteudoRefreshAccess === 'function') await conteudoRefreshAccess();
      if (typeof mobRefreshAccess === 'function') await mobRefreshAccess();
      if (typeof visRefreshAccess === 'function') await visRefreshAccess();
      if (typeof engRefreshAccess === 'function') await engRefreshAccess();
      if (typeof franqRefreshAccess === 'function') await franqRefreshAccess();
      if (typeof kitVendaRefreshAccess === 'function') await kitVendaRefreshAccess();
      renderHeaderUser();
      renderTabs();                 // prepara o header atrás do overlay
      // F5 mantém onde o usuário estava: se o hash tem uma rota válida
      // (#app/<env>/<tab>), restaura direto e pula o launcher.
      const savedRoute = (typeof appRouteParse === 'function') ? appRouteParse(window.location.hash) : null;
      // Filtros/escolhas de cada tela voltam ao state antes do render da rota.
      if (typeof appUiRestoreState === 'function') appUiRestoreState();
      if (savedRoute && typeof appRouteApply === 'function') {
        appRouteApply(savedRoute);
        // Ficha do cliente / painel admin que estavam abertos.
        if (typeof appUiRestoreOverlays === 'function') appUiRestoreOverlays();
      } else if (typeof launcherShouldShow === 'function' && launcherShouldShow()) {
        showLauncher();             // espera a escolha; renderContent() roda no enterEnvironment()
      } else {
        renderContent();            // caminho atual: 1 ambiente / técnico
        if (typeof appUiRestoreOverlays === 'function') appUiRestoreOverlays();
      }
      // Só revela depois de a aba certa estar renderizada (não pisca a aba padrão).
      splashRapido.concluir();
      if (savedRoute && typeof appRestoreScroll === 'function') appRestoreScroll();
      if (typeof chatBoot === 'function') await chatBoot();
      if (typeof identifyUser === 'function') identifyUser(session.user);
      if (typeof filaAvisoPosLogin === 'function') filaAvisoPosLogin();
      if (typeof tourOrcamentoPosLogin === 'function') tourOrcamentoPosLogin();
    } else {
      document.getElementById('login-screen').classList.remove('hidden');
      document.getElementById('splash-screen').classList.add('hidden');
      document.getElementById('app-content').classList.add('hidden');
      endBootResume();
      if (typeof chatTeardown === 'function') chatTeardown(true);
      if (typeof resetUser === 'function') resetUser();
    }
  } catch (error) {
    console.error('Erro auth:', error);
    endBootResume();
    // Falhou no meio do carregamento com sessão: não deixa o "carregando" preso
    // (mesmo comportamento de antes, quando a animação revelava o app de qualquer jeito).
    if (splashRapido) splashRapido.concluir();
    const errorEl = document.getElementById('login-error');
    errorEl.innerText = 'Não foi possível conectar ao servidor. Tente novamente.';
    errorEl.classList.remove('hidden');
  }
}

// Ao carregar a página, verifica se ainda há lockout ativo
(function _bfCheckOnLoad() {
  const until = _bfGetUntil();
  if (until && Date.now() < until) {
    _loginLockout = true;
    const btnSubmit = document.getElementById('btn-submit-login');
    const errorEl   = document.getElementById('login-error');
    let segundos = Math.ceil((until - Date.now()) / 1000);
    if (errorEl) { errorEl.innerText = `Muitas tentativas. Aguarde ${segundos}s.`; errorEl.classList.remove('hidden'); }
    if (btnSubmit) {
      btnSubmit.disabled = true;
      _authSetButtonWithIcon(btnSubmit, 'lock', `BLOQUEADO (${segundos}s)`);
    }
    const iv = setInterval(() => {
      segundos--;
      if (errorEl) errorEl.innerText = `Muitas tentativas. Aguarde ${segundos}s.`;
      if (btnSubmit && !_authUpdateButtonLabel(btnSubmit, `BLOQUEADO (${segundos}s)`)) {
        _authSetButtonWithIcon(btnSubmit, 'lock', `BLOQUEADO (${segundos}s)`);
      }
      if (segundos <= 0) {
        clearInterval(iv);
        _loginLockout = false;
        _bfClear();
        if (btnSubmit) {
          btnSubmit.disabled = false;
          _authSetButtonWithIcon(btnSubmit, 'log-in', 'ENTRAR NO SISTEMA');
        }
        if (errorEl) errorEl.classList.add('hidden');
      }
    }, 1000);
  }
})();

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();

  if (_loginLockout) return;

  const email     = document.getElementById('login-email').value.trim();
  const password  = document.getElementById('login-password').value;
  const errorEl   = document.getElementById('login-error');
  const btnSubmit = document.getElementById('btn-submit-login');

  // Limpa estilos inline que possam ter sido definidos pelo fluxo de reset de senha
  errorEl.style.color       = '';
  errorEl.style.borderColor = '';
  errorEl.style.background  = '';

  // Bloqueia envio sem token Turnstile — o Supabase valida no backend
  if (!_captchaToken) {
    errorEl.innerText = 'Por favor, conclua a verificação de segurança antes de entrar.';
    errorEl.classList.remove('hidden');
    return;
  }

  errorEl.classList.add('hidden');
  btnSubmit.innerHTML = `<i data-lucide="loader-2" class="w-5 h-5 animate-spin"></i> AUTENTICANDO...`;
  btnSubmit.disabled  = true;
  queueAuthLucideCreateIcons();

  // Consume o token imediatamente — é single-use; Turnstile gerará novo após reset
  const captchaToken = _captchaToken;
  _captchaToken = null;

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password,
    options: { captchaToken },
  });

  if (error) {
    if (typeof captureEvent === 'function') {
      captureEvent('login_failed', { source: 'portal' });
    }

    // Token consumido — força novo desafio Turnstile antes da próxima tentativa
    if (typeof window.turnstile !== 'undefined') window.turnstile.reset();

    const attempts = _bfGetAttempts() + 1;
    _bfSetAttempts(attempts);
    const restantes = MAX_LOGIN_ATTEMPTS - attempts;

    if (attempts >= MAX_LOGIN_ATTEMPTS) {
      _loginLockout = true;
      const until = Date.now() + LOGIN_LOCKOUT_SECONDS * 1000;
      _bfSetUntil(until);
      let segundos = LOGIN_LOCKOUT_SECONDS;
      errorEl.innerText = `Muitas tentativas. Aguarde ${segundos}s para tentar novamente.`;
      errorEl.classList.remove('hidden');

      _authSetButtonWithIcon(btnSubmit, 'lock', `BLOQUEADO (${segundos}s)`);

      const lockInterval = setInterval(() => {
        segundos--;
        errorEl.innerText = `Muitas tentativas. Aguarde ${segundos}s para tentar novamente.`;
        if (!_authUpdateButtonLabel(btnSubmit, `BLOQUEADO (${segundos}s)`)) {
          _authSetButtonWithIcon(btnSubmit, 'lock', `BLOQUEADO (${segundos}s)`);
        }
        if (segundos <= 0) {
          clearInterval(lockInterval);
          _loginLockout = false;
          _bfClear();
          btnSubmit.disabled = false;
          _authSetButtonWithIcon(btnSubmit, 'log-in', 'ENTRAR NO SISTEMA');
          errorEl.classList.add('hidden');
        }
      }, 1000);
    } else {
      const aviso = restantes > 0
        ? ` (${restantes} tentativa${restantes > 1 ? 's' : ''} restante${restantes > 1 ? 's' : ''})`
        : '';
      errorEl.innerText = `E-mail ou senha incorretos.${aviso}`;
      errorEl.classList.remove('hidden');
      btnSubmit.disabled = false;
      btnSubmit.innerHTML = `<i data-lucide="log-in" class="w-5 h-5 stroke-[3px]"></i> ENTRAR NO SISTEMA`;
      queueAuthLucideCreateIcons();
    }
  } else {
    _bfClear();
    errorEl.classList.add('hidden');
    state.currentUser = data.user;

    // Verifica se o usuário tem 2FA ativo e sessão ainda em aal1
    const { data: mfaData } = await supabaseClient.auth.mfa.listFactors();
    const hasVerifiedTotp = mfaData?.totp?.some(f => f.status === 'verified');
    const { data: aalData } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
    const needsMfa = hasVerifiedTotp && aalData?.currentLevel === 'aal1' && aalData?.nextLevel === 'aal2';

    if (needsMfa) {
      // Inicia desafio 2FA e mostra tela de código
      const { data: challengeData, error: chErr } = await supabaseClient.auth.mfa.challenge({
        factorId: mfaData.totp.find(f => f.status === 'verified').id
      });
      if (chErr) {
        errorEl.innerText = 'Erro ao iniciar 2FA: ' + chErr.message;
        errorEl.classList.remove('hidden');
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = `<i data-lucide="log-in" class="w-5 h-5 stroke-[3px]"></i> ENTRAR NO SISTEMA`;
        queueAuthLucideCreateIcons();
        return;
      }
      _mfaFactorId    = mfaData.totp.find(f => f.status === 'verified').id;
      _mfaChallengeId = challengeData.id;
      _pendingUser    = data.user;
      document.getElementById('login-form').classList.add('hidden');
      document.getElementById('mfa-step').classList.remove('hidden');
      document.getElementById('mfa-login-code').focus();
      btnSubmit.disabled = false;
      btnSubmit.innerHTML = `<i data-lucide="log-in" class="w-5 h-5 stroke-[3px]"></i> ENTRAR NO SISTEMA`;
      queueAuthLucideCreateIcons();
      return;
    }

    await _finishLogin(data.user, email);
  }
});

// Login por passkey (Face ID / biometria / chave de seguranca). ADITIVO: nao
// substitui o login por senha. Funciona no dominio de producao (RP ID); no de
// teste a origem nao bate e falha de forma graciosa -> usuario segue com senha.
let _passkeyInFlight = false;

// Detecta cancelamento do usuario (nao e falha de verdade): o WebAuthn rejeita
// com NotAllowedError tanto em cancelamento quanto em timeout.
function _isPasskeyCancel(err) {
  if (!err) return false;
  const name = String(err.name || err.code || '').toLowerCase();
  const msg  = String(err.message || '').toLowerCase();
  return name.includes('notallowed') || name.includes('abort') ||
         msg.includes('cancel') || msg.includes('not allowed') ||
         msg.includes('abort') || msg.includes('timed out') || msg.includes('timeout');
}

async function loginWithPasskey() {
  const errorEl = document.getElementById('login-error');
  const btn     = document.getElementById('btn-login-passkey');

  // Evita duas cerimonias WebAuthn ao mesmo tempo (causa "request already pending"
  // que faz a 2a tentativa falhar sem abrir o Face ID).
  if (_passkeyInFlight) return;

  if (!supabaseClient.auth || typeof supabaseClient.auth.signInWithPasskey !== 'function') {
    if (errorEl) { errorEl.innerText = 'Login por passkey indisponível neste navegador/versão.'; errorEl.classList.remove('hidden'); }
    return;
  }

  // O projeto exige CAPTCHA (Turnstile) nas chamadas de Auth. O widget resolve
  // sozinho ao abrir a tela; reaproveitamos esse token (single-use) tambem no passkey.
  if (!_captchaToken) {
    if (errorEl) { errorEl.innerText = 'Aguarde a verificação de segurança concluir e toque novamente.'; errorEl.classList.remove('hidden'); }
    return;
  }
  const captchaToken = _captchaToken;
  _captchaToken = null;

  _passkeyInFlight = true;
  if (errorEl) errorEl.classList.add('hidden');
  const originalHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i data-lucide="loader-2" class="w-5 h-5 animate-spin"></i> <span>VERIFICANDO...</span>`;
    queueAuthLucideCreateIcons();
  }

  try {
    const { data, error } = await supabaseClient.auth.signInWithPasskey({ options: { captchaToken } });
    if (error) {
      console.error('[passkey login] erro:', error.code || error.name, error.message, error);
      if (errorEl) {
        if (_isPasskeyCancel(error)) {
          errorEl.innerText = 'Login por Face ID cancelado. Toque no botão para tentar de novo.';
        } else {
          // Mostra o detalhe para diagnostico (ex.: webauthn_credential_not_found = passkey de outro dominio).
          const det = error.code || error.name || error.message || 'desconhecido';
          errorEl.innerText = 'Falha no passkey (' + det + '). Use e-mail e senha.';
        }
        errorEl.classList.remove('hidden');
      }
      return;
    }
    if (!data || !data.user) {
      if (errorEl) { errorEl.innerText = 'Não foi possível entrar com passkey. Use e-mail e senha.'; errorEl.classList.remove('hidden'); }
      return;
    }
    _bfClear();
    // Espelha o fluxo de senha: fetchProfile()/etc. dependem de state.currentUser.
    state.currentUser = data.user;
    await _finishLogin(data.user, data.user.email || '');
  } catch (e) {
    if (errorEl) {
      errorEl.innerText = _isPasskeyCancel(e)
        ? 'Login por Face ID cancelado. Toque no botão para tentar de novo.'
        : 'Não foi possível entrar com passkey. Use e-mail e senha.';
      errorEl.classList.remove('hidden');
    }
  } finally {
    // Libera sempre, mesmo em erro/cancelamento, para a proxima tentativa ser limpa.
    _passkeyInFlight = false;
    // Token Turnstile e single-use: reseta para gerar um novo para a proxima tentativa.
    if (typeof window.turnstile !== 'undefined') { try { window.turnstile.reset(); } catch (_) {} }
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
      queueAuthLucideCreateIcons();
    }
  }
}

let _mfaFactorId    = null;
let _mfaChallengeId = null;
let _pendingUser    = null;

async function submitMfaCode() {
  const code    = (document.getElementById('mfa-login-code')?.value || '').trim();
  const errEl   = document.getElementById('mfa-login-error');
  const btn     = document.getElementById('btn-mfa-submit');
  errEl.classList.add('hidden');
  if (code.length !== 6) { errEl.innerText = 'Insira o código de 6 dígitos.'; errEl.classList.remove('hidden'); return; }

  btn.disabled  = true;
  btn.innerHTML = `<i data-lucide="loader-2" class="w-5 h-5 animate-spin"></i> VERIFICANDO...`;
  queueAuthLucideCreateIcons();

  const { error } = await supabaseClient.auth.mfa.verify({
    factorId:    _mfaFactorId,
    challengeId: _mfaChallengeId,
    code,
  });

  if (error) {
    errEl.innerText = 'Código inválido. Tente novamente.';
    errEl.classList.remove('hidden');
    btn.disabled  = false;
    btn.innerHTML = `<i data-lucide="check" class="w-5 h-5 stroke-[3px]"></i> CONFIRMAR`;
    queueAuthLucideCreateIcons();
    return;
  }

  await _finishLogin(_pendingUser, _pendingUser.email);
}

function cancelMfaStep() {
  document.getElementById('mfa-step').classList.add('hidden');
  document.getElementById('login-form').classList.remove('hidden');
  document.getElementById('mfa-login-code').value = '';
  document.getElementById('mfa-login-error').classList.add('hidden');
  _mfaFactorId = null; _mfaChallengeId = null; _pendingUser = null;
  supabaseClient.auth.signOut();
  if (typeof resetUser === 'function') resetUser();
}

async function _finishLogin(user, email) {
  const isActive = await ensureUserIsActive();
  if (!isActive) {
    await blockInactiveSession();
    return;
  }

  const appMeta     = user.app_metadata || {};
  state.isAdmin     = appMeta.role === 'admin';
  state.isGestor    = appMeta.role === 'gestor';
  state.isTecnico   = appMeta.role === 'tecnico';
  state.isCoordenador = appMeta.role === 'coordenador_tecnico';
  state.isParceiro  = appMeta.role === 'parceiro';
  state.role        = appMeta.role || 'vendedor';
  state.franquiaId  = appMeta.franquia_id || null;
  // Técnico fica preso ao ambiente O&M, aba OS.
  if (state.isTecnico) { state.environment = 'om'; state.omActiveTab = 'os'; }
  // Parceiro fica preso ao Comercial, nas abas dele.
  if (state.isParceiro) { state.environment = 'comercial'; if (!TABS_PARCEIRO.includes(state.activeTab)) state.activeTab = TABS_PARCEIRO[0]; }
  state.adminPrefsLoaded = false;
  // Visão salva precisa estar no state antes dos fetches (ver o boot acima).
  if (state.isAdmin && typeof hydrateAdminPreferences === 'function') hydrateAdminPreferences();
  if (state.isAdmin && state.franquiaId && !state.adminKitsFranquia) {
    state.adminKitsFranquia = state.franquiaId;
  }
  if (state.isAdmin || state.isGestor) {
    const adminBtn = document.getElementById('admin-toggle-btn');
    if (adminBtn) adminBtn.classList.remove('hidden');
  }

  await updateVendedorStats(email);
  startInactivityWatcher();

  document.getElementById('login-screen').classList.add('opacity-0');
  await new Promise(r => setTimeout(r, 500));
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('splash-screen').classList.remove('hidden');
  await Promise.all([
    initSplash(),
    fetchFranquia(),
    fetchFranquiasCatalog(),
    fetchProfile(),
    fetchProducts(),
    window.Campanhas ? Campanhas.carregar() : null,
    fetchClientes(),
    fetchPropostas(),
    fetchVendas(),
    fetchComponentes(),
    fetchComunicados(),
    fetchCrmMetas(),
  ]);
  if (typeof omRefreshAccess === 'function') await omRefreshAccess();
  // Espelha o caminho de boot/restore: resolve tambem o acesso ao Financeiro
  // (state.canFin via fin_can_use_current_user). Sem isto, o ambiente/funil
  // Financeiro so aparecia apos um refresh.
  if (typeof finRefreshAccess === 'function') await finRefreshAccess();
  if (typeof conteudoRefreshAccess === 'function') await conteudoRefreshAccess();
  if (typeof mobRefreshAccess === 'function') await mobRefreshAccess();
  if (typeof visRefreshAccess === 'function') await visRefreshAccess();
  if (typeof engRefreshAccess === 'function') await engRefreshAccess();
  if (typeof franqRefreshAccess === 'function') await franqRefreshAccess();
  if (typeof kitVendaRefreshAccess === 'function') await kitVendaRefreshAccess();
  renderHeaderUser();
  renderTabs();                 // prepara o header atrás do overlay
  // Sessão expirou no meio do trabalho? Se o hash guarda uma rota válida,
  // volta direto para onde o usuário estava (mesma lógica do boot).
  const savedRoute = (typeof appRouteParse === 'function') ? appRouteParse(window.location.hash) : null;
  if (savedRoute && typeof appRouteApply === 'function') {
    appRouteApply(savedRoute);
  } else if (typeof launcherShouldShow === 'function' && launcherShouldShow()) {
    showLauncher();             // espera a escolha; renderContent() roda no enterEnvironment()
  } else {
    renderContent();            // caminho atual: 1 ambiente / técnico
  }
  if (typeof chatBoot === 'function') await chatBoot();
  if (typeof identifyUser === 'function') identifyUser(user);
  if (typeof filaAvisoPosLogin === 'function') filaAvisoPosLogin();
  if (typeof tourOrcamentoPosLogin === 'function') tourOrcamentoPosLogin();
  if (typeof captureEvent === 'function') captureEvent('login_success', { source: 'portal' });
}

// --- Esqueci a senha: e-mail → código de 8 números → senha nova ---
// Tudo dentro do cartão do login (#fp-step). O Supabase exige o Turnstile no
// pedido do código (/recover), então cada etapa que envia e-mail tem o próprio
// widget (render explícito, token separado do login). O código chega pelo
// modelo "Reset password" do Supabase ({{ .Token }}) e é conferido com
// verifyOtp(type 'recovery'), que abre uma sessão de recuperação. O link antigo
// do e-mail (#type=recovery / PASSWORD_RECOVERY) cai direto na etapa 3.
const FP_OTP_LEN = 8; // igual ao "Email OTP Length" do Supabase (Auth → Email)
const _FP_KEY_EMAIL = 'recovery_email';
const _fp = { email: '', widgets: {}, tokens: {}, timer: null, mfaFactorId: null, ocupado: false };

function _fpEl(id) { return document.getElementById(id); }

function _fpErro(n, msg, ok) {
  const el = _fpEl('fp-err-' + n);
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('fp-info', !!ok);
  el.classList.toggle('hidden', !msg);
}

function _fpBotao(id, ocupado, texto) {
  const btn = _fpEl(id);
  if (!btn) return;
  if (!btn.dataset.txt) btn.dataset.txt = btn.textContent;
  btn.disabled = ocupado;
  btn.textContent = ocupado ? texto : btn.dataset.txt;
}

// Turnstile da etapa n (1 = pedir código, 2 = reenviar). Renderiza uma vez só;
// se o script da Cloudflare ainda não carregou, tenta de novo em seguida.
function _fpCaptcha(n, tentativa = 0) {
  const box = _fpEl('fp-captcha-' + n);
  if (!box || _fp.widgets[n] !== undefined) return;
  if (typeof window.turnstile === 'undefined' || typeof window.turnstile.render !== 'function') {
    if (tentativa < 40) setTimeout(() => _fpCaptcha(n, tentativa + 1), 250);
    return;
  }
  const escuro = document.documentElement.getAttribute('data-theme') === 'dark';
  try {
    _fp.widgets[n] = window.turnstile.render(box, {
      sitekey: TURNSTILE_SITE_KEY,
      theme: escuro ? 'dark' : 'light',
      language: 'pt-br',
      callback: (t) => { _fp.tokens[n] = t; },
      'expired-callback': () => { _fp.tokens[n] = null; },
      'error-callback': () => {
        _fp.tokens[n] = null;
        _fpErro(n, 'A verificação de segurança falhou. Recarregue a página e tente de novo.');
      },
    });
  } catch (_) { /* widget já existe nesse lugar */ }
}

function _fpCaptchaReset(n) {
  _fp.tokens[n] = null;
  try { if (_fp.widgets[n] !== undefined) window.turnstile.reset(_fp.widgets[n]); } catch (_) {}
}

function _fpIr(n) {
  [1, 2, 3, 4].forEach(i => { const p = _fpEl('fp-p' + i); if (p) p.classList.toggle('hidden', i !== n); });
  document.querySelectorAll('#fp-step .fp-barra i').forEach((b, i) => b.classList.toggle('on', i < Math.min(n, 3)));
  if (n === 1) { _fpCaptcha(1); setTimeout(() => _fpEl('fp-email')?.focus(), 60); }
  if (n === 2) setTimeout(() => _fpOtpInputs()[0]?.focus(), 60);
  if (n === 3) setTimeout(() => _fpEl('fp-senha')?.focus(), 60);
  queueAuthLucideCreateIcons();
}

function _fpAbrir(n) {
  endBootResume();
  ['splash-screen', 'app-content', 'login-form', 'mfa-step', 'login-error'].forEach(id => _fpEl(id)?.classList.add('hidden'));
  const scr = _fpEl('login-screen');
  if (scr) scr.classList.remove('hidden', 'opacity-0');
  _fpEl('fp-step')?.classList.remove('hidden');
  _fpOtpMontar();
  _fpIr(n);
}

// Botão "Esqueci a senha" do login
function handleForgotPassword() {
  const doLogin = (_fpEl('login-email')?.value || '').trim();
  const emailBox = _fpEl('fp-email');
  if (emailBox) emailBox.value = doLogin || _fp.email || '';
  [1, 2, 3].forEach(i => _fpErro(i, ''));
  _fpAbrir(1);
}

// Link de recuperação (e-mail antigo) ou PASSWORD_RECOVERY do verifyOtp.
// Pode rodar dentro do onAuthStateChange: chamada de Auth fica pra depois
// (aguardar o supabase-js dentro do próprio callback dele trava).
function showPasswordResetForm() {
  _fpAbrir(3);
  setTimeout(() => { _fpPrepararSenha(); }, 0);
}

function fpFechar() {
  clearInterval(_fp.timer);
  _fpEl('fp-step')?.classList.add('hidden');
  _fpEl('login-form')?.classList.remove('hidden');
  const email = (_fpEl('fp-email')?.value || '').trim();
  if (email && _fpEl('login-email')) _fpEl('login-email').value = email;
}

function fpTrocarEmail() {
  clearInterval(_fp.timer);
  _fpErro(1, '');
  _fpIr(1);
}

function _fpMascara(email) {
  const [u, d] = String(email).split('@');
  if (!d) return email;
  return (u.length > 3 ? u.slice(0, 3) : u.slice(0, 1)) + '•••••@' + d;
}

function _fpMsgEnvio(error) {
  const c = String(error?.code || '');
  if (c === 'over_email_send_rate_limit' || error?.status === 429) return 'Muitos pedidos seguidos. Espere um minuto e tente de novo.';
  if (c === 'captcha_failed') return 'A verificação de segurança venceu. Confirme de novo e toque em enviar.';
  return 'Não deu pra enviar o código agora. Tente de novo em instantes.';
}

async function fpEnviarCodigo(reenvio = false) {
  if (_fp.ocupado) return;
  const n = reenvio ? 2 : 1;
  const email = reenvio ? _fp.email : (_fpEl('fp-email')?.value || '').trim().toLowerCase();
  _fpErro(n, '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { _fpErro(1, 'Digite um e-mail válido.'); return; }

  // Mesmo e-mail dentro do minuto de espera: o código anterior ainda vale.
  const espera = _recoveryGetUntil() - Date.now();
  if (!reenvio && espera > 0 && sessionStorage.getItem(_FP_KEY_EMAIL) === email) {
    _fp.email = email;
    _fpEl('fp-email-mask').textContent = _fpMascara(email);
    _fpIr(2);
    _fpContagem();
    _fpErro(2, 'O código já foi enviado. Confira o e-mail.', true);
    return;
  }

  const captchaToken = _fp.tokens[n];
  if (!captchaToken) { _fpCaptcha(n); _fpErro(n, 'Espere a verificação de segurança concluir e toque de novo.'); return; }
  _fp.tokens[n] = null; // token é de uso único

  _fp.ocupado = true;
  _fpBotao(reenvio ? 'fp-btn-reenviar' : 'fp-btn-1', true, 'Enviando…');
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
    captchaToken,
    redirectTo: window.location.origin + window.location.pathname,
  });
  _fp.ocupado = false;
  _fpBotao(reenvio ? 'fp-btn-reenviar' : 'fp-btn-1', false);
  _fpCaptchaReset(n);

  if (error) { _fpErro(n, _fpMsgEnvio(error)); return; }

  _fp.email = email;
  sessionStorage.setItem(_FP_KEY_EMAIL, email);
  _recoverySetUntil(Date.now() + RECOVERY_COOLDOWN_SECONDS * 1000);
  _fpEl('fp-email-mask').textContent = _fpMascara(email);
  _fpOtpLimpar();
  _fpIr(2);
  _fpContagem();
  if (reenvio) _fpErro(2, 'Código novo enviado. Use o do e-mail mais recente.', true);
}

// "Reenviar em 0:58" → depois do minuto, aparece a verificação + botão.
function _fpContagem() {
  clearInterval(_fp.timer);
  const alvo = _fpEl('fp-reenviar');
  const cap = _fpEl('fp-captcha-2');
  if (!alvo) return;
  cap?.classList.add('hidden');
  const pinta = () => {
    const s = Math.ceil((_recoveryGetUntil() - Date.now()) / 1000);
    if (s > 0) { alvo.textContent = 'Reenviar em 0:' + String(s).padStart(2, '0'); return; }
    clearInterval(_fp.timer);
    alvo.innerHTML = '<button type="button" id="fp-btn-reenviar" class="fp-lk" onclick="fpEnviarCodigo(true)">Reenviar código</button>';
    cap?.classList.remove('hidden');
    _fpCaptcha(2);
  };
  pinta();
  _fp.timer = setInterval(pinta, 1000);
}

function _fpOtpInputs() { return Array.from(document.querySelectorAll('#fp-otp input')); }
function _fpOtpLimpar() { _fpOtpInputs().forEach(i => { i.value = ''; }); }

function _fpOtpPreencher(digitos, de = 0) {
  const ins = _fpOtpInputs();
  String(digitos).replace(/\D/g, '').slice(0, FP_OTP_LEN - de).split('').forEach((d, k) => { ins[de + k].value = d; });
  const prox = ins.find(i => !i.value);
  (prox || ins[ins.length - 1]).focus();
  if (!prox) fpConfirmarCodigo();
}

function _fpOtpMontar() {
  const box = _fpEl('fp-otp');
  if (!box || box.childElementCount) return;
  for (let i = 0; i < FP_OTP_LEN; i++) {
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.inputMode = 'numeric';
    inp.autocomplete = i === 0 ? 'one-time-code' : 'off';
    inp.setAttribute('aria-label', `Número ${i + 1} do código`);
    inp.addEventListener('input', () => {
      _fpErro(2, '');
      const v = inp.value.replace(/\D/g, '');
      if (v.length > 1) { inp.value = ''; _fpOtpPreencher(v, i); return; } // autopreencher do celular
      inp.value = v;
      if (v) _fpOtpPreencher('', Math.min(i + 1, FP_OTP_LEN - 1));
    });
    inp.addEventListener('keydown', (ev) => {
      const ins = _fpOtpInputs();
      if (ev.key === 'Backspace' && !inp.value && ins[i - 1]) { ins[i - 1].value = ''; ins[i - 1].focus(); ev.preventDefault(); }
      if (ev.key === 'ArrowLeft' && ins[i - 1]) ins[i - 1].focus();
      if (ev.key === 'ArrowRight' && ins[i + 1]) ins[i + 1].focus();
    });
    inp.addEventListener('paste', (ev) => {
      const t = (ev.clipboardData || window.clipboardData)?.getData('text') || '';
      if (!/\d/.test(t)) return;
      ev.preventDefault();
      _fpOtpPreencher(t, 0);
    });
    inp.addEventListener('focus', () => inp.select());
    box.appendChild(inp);
  }
}

async function fpConfirmarCodigo() {
  if (_fp.ocupado) return;
  const code = _fpOtpInputs().map(i => i.value).join('');
  if (code.length < FP_OTP_LEN) { _fpErro(2, `Digite os ${FP_OTP_LEN} números do e-mail.`); return; }
  if (!_fp.email) { _fpErro(2, 'Digite o e-mail de novo e peça um código.'); return; }

  _fp.ocupado = true;
  _fpBotao('fp-btn-2', true, 'Conferindo…');
  _isPasswordRecovery = true; // a sessão que abre agora é de recuperação, não login comum
  const { data, error } = await supabaseClient.auth.verifyOtp({ email: _fp.email, token: code, type: 'recovery' });
  _fp.ocupado = false;
  _fpBotao('fp-btn-2', false);

  if (error || !data?.session) {
    _isPasswordRecovery = false;
    _fpOtpLimpar();
    _fpOtpInputs()[0]?.focus();
    _fpErro(2, 'Código errado ou vencido. Confira o e-mail mais recente.');
    return;
  }
  clearInterval(_fp.timer);
  sessionStorage.removeItem(_FP_KEY_EMAIL);
  _fpIr(3);
  await _fpPrepararSenha();
}

// Conta com 2FA: a sessão de recuperação nasce em aal1 e o Supabase pede aal2
// pra trocar a senha — o código do app entra junto, na mesma etapa.
async function _fpPrepararSenha() {
  _fp.mfaFactorId = null;
  try {
    const { data: aal } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === 'aal1' && aal?.nextLevel === 'aal2') {
      const { data: f } = await supabaseClient.auth.mfa.listFactors();
      const totp = f?.totp?.find(x => x.status === 'verified');
      if (totp) _fp.mfaFactorId = totp.id;
    }
  } catch (_) { /* sem 2FA */ }
  _fpEl('fp-mfa-box')?.classList.toggle('hidden', !_fp.mfaFactorId);
}

function _fpSenhaRegras(s) { return { tam: s.length >= 8, mix: /[a-zA-ZÀ-ÿ]/.test(s) && /\d/.test(s) }; }

function fpChecarSenha() {
  const r = _fpSenhaRegras(_fpEl('fp-senha')?.value || '');
  _fpEl('fp-req-tam')?.classList.toggle('ok', r.tam);
  _fpEl('fp-req-mix')?.classList.toggle('ok', r.mix);
  _fpErro(3, '');
}

function _fpMsgSenha(error) {
  const c = String(error?.code || '');
  if (c === 'same_password') return 'A senha nova tem que ser diferente da antiga.';
  if (c === 'weak_password') return 'Essa senha é fraca demais. Use mais caracteres, misturando letras e números.';
  if (c === 'insufficient_aal') return 'Sua conta tem verificação em 2 etapas: digite o código do app autenticador.';
  if (c === 'session_not_found' || c === 'session_expired' || error?.status === 401) return 'O código venceu. Volte pro login e peça um novo.';
  return 'Não deu pra salvar a senha. Tente de novo.';
}

async function fpSalvarSenha() {
  if (_fp.ocupado) return;
  const s1 = _fpEl('fp-senha')?.value || '';
  const s2 = _fpEl('fp-senha2')?.value || '';
  const r = _fpSenhaRegras(s1);
  if (!r.tam || !r.mix) { _fpErro(3, 'A senha precisa de 8 caracteres, com letras e números.'); return; }
  if (s1 !== s2) { _fpErro(3, 'As duas senhas não estão iguais.'); return; }
  const mfaCode = (_fpEl('fp-mfa')?.value || '').replace(/\D/g, '');
  if (_fp.mfaFactorId && mfaCode.length !== 6) { _fpErro(3, 'Digite os 6 números do app autenticador.'); return; }

  _fp.ocupado = true;
  _fpBotao('fp-btn-3', true, 'Salvando…');
  try {
    if (_fp.mfaFactorId) {
      const { error: me } = await supabaseClient.auth.mfa.challengeAndVerify({ factorId: _fp.mfaFactorId, code: mfaCode });
      if (me) { _fpErro(3, 'Código do app autenticador errado. Confira e tente de novo.'); return; }
    }
    const { error } = await supabaseClient.auth.updateUser({ password: s1 });
    if (error) { _fpErro(3, _fpMsgSenha(error)); return; }

    // Quem tinha a senha antiga perde o acesso nos outros aparelhos.
    try { await supabaseClient.auth.signOut({ scope: 'others' }); } catch (_) {}
    if (/type=recovery|access_token=/.test(window.location.hash) || /[?&]code=/.test(window.location.search)) {
      history.replaceState(null, '', window.location.pathname);
    }
    ['fp-senha', 'fp-senha2', 'fp-mfa'].forEach(id => { const el = _fpEl(id); if (el) el.value = ''; });
    fpChecarSenha();
    _fpIr(4);
  } finally {
    _fp.ocupado = false;
    _fpBotao('fp-btn-3', false);
  }
}

async function fpEntrar() {
  if (_fp.ocupado) return;
  _fp.ocupado = true;
  _fpBotao('fp-btn-4', true, 'Entrando…');
  try {
    const { data } = await supabaseClient.auth.getUser();
    const user = data?.user;
    if (!user) { fpFechar(); return; }
    _isPasswordRecovery = false;
    _bfClear();
    state.currentUser = user;
    await _finishLogin(user, user.email || '');
    // Atrás da tela da plataforma: deixa o login pronto pra um próximo uso.
    _fpEl('fp-step')?.classList.add('hidden');
    _fpEl('login-form')?.classList.remove('hidden');
    _fpIr(1);
  } finally {
    _fp.ocupado = false;
    _fpBotao('fp-btn-4', false);
  }
}

(function _fpLigar() {
  const on = (id, fn) => { const f = _fpEl(id); if (f) f.addEventListener('submit', (e) => { e.preventDefault(); fn(); }); };
  on('fp-p1', () => fpEnviarCodigo(false));
  on('fp-p2', fpConfirmarCodigo);
  on('fp-p3', fpSalvarSenha);
  _fpEl('fp-senha')?.addEventListener('input', fpChecarSenha);
  _fpEl('fp-senha2')?.addEventListener('input', () => _fpErro(3, ''));
  _fpEl('fp-mfa')?.addEventListener('input', () => _fpErro(3, ''));
})();

async function fetchProfile() {
  const uid = state.currentUser?.id;
  if (!uid) return;
  const { data } = await supabaseClient
    .from('profiles')
    .select('nome, telefone, avatar_url')
    .eq('id', uid)
    .single();
  if (data) {
    state.profile.nome       = data.nome       || '';
    state.profile.telefone   = data.telefone   || '';
    state.profile.avatar_url = data.avatar_url || '';
  }
}

async function updateVendedorStats(email) {
  let { data: stats } = await supabaseClient
    .from('vendedores_stats')
    .select('*')
    .eq('email', email)
    .single();

  if (stats) {
    state.comissaoPct = stats.comissao_pct ?? 5;
    await supabaseClient.from('vendedores_stats').update({
      total_logins:  stats.total_logins + 1,
      ultimo_acesso: new Date().toISOString(),
      franquia_id:   state.franquiaId || null,
    }).eq('email', email);
  } else {
    state.comissaoPct = 5;
    await supabaseClient.from('vendedores_stats').insert([{
      email:       email,
      total_logins: 1,
      franquia_id: state.franquiaId || null,
    }]);
  }
}

async function handleLogout() {
  _sessionLossHandled = true; // suprime listener de "sessão expirada" (saída intencional)
  clearTimeout(_inactivityTimer);
  if (typeof chatTeardown === 'function') chatTeardown(true);
  try {
    await supabaseClient.auth.signOut();
  } finally {
    if (typeof resetUser === 'function') resetUser();
  }
  // Depois de sair, o F5 não "volta onde estava" (app.js: APP_UI_KEY/APP_SCROLL_KEY).
  // Sem usuário, o pagehide do reload abaixo também não regrava.
  try {
    sessionStorage.removeItem('app_ui_v1');
    sessionStorage.removeItem('app_scroll_v1');
  } catch (_) { /* sem storage: nada salvo */ }
  state.currentUser = null;
  window.location.reload();
}




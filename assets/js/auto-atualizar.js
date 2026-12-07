// =======================================================================
// ATUALIZAÇÃO AUTOMÁTICA — a plataforma não fica "velha" na tela
// Quem deixa a aba aberta por horas via dados antigos (lead que já estava no
// banco e não aparecia na lista). Sem depender de a pessoa clicar em nada:
//   1. Voltou pra plataforma depois de 2+ min fora (outra aba, outra janela,
//      celular bloqueado): busca os dados da tela de novo — o mesmo ↻ do
//      topo (atualizarTela, em app.js), sem aviso.
//   2. Aberta e parada: a cada 10 min faz o mesmo.
//   3. Página carregada há 8+ h (noite, fim de semana): recarrega inteira na
//      volta ou quando ficar 2 min sem mexer (dados, versão e login novos).
//   4. Versão nova publicada (assets/build.json): recarrega na volta ou
//      quando ficar 2 min sem mexer. O aviso "Nova versão" continua lá.
// Regra de tudo: com campo digitado e não salvo, janela/ficha/gaveta aberta
// ou cursor num campo, nada acontece — tenta de novo no próximo ciclo.
// =======================================================================
(function () {
  'use strict';

  var MIN = 60 * 1000;
  var FORA_MIN      = 2 * MIN;       // tempo fora que conta como "voltou"
  var PERIODO       = 10 * MIN;      // atualização dos dados com a aba aberta
  var PARADO_DADOS  = 30 * 1000;     // sem mexer há isso → pode redesenhar
  var PARADO_RECARGA = 2 * MIN;      // sem mexer há isso → pode recarregar
  var VELHA         = 8 * 60 * MIN;  // página aberta há isso → recarrega
  var VERSAO_CADA   = 3 * MIN;       // consulta do build.json
  var TICK          = 30 * 1000;
  var TRAVA_RECARGA = 10 * MIN;      // no máximo 1 recarga automática nesse tempo

  var carregadaEm = Date.now();
  var ultimaAtiv = Date.now();
  var ultimaAtual = Date.now();
  var foraDesde = null;
  var versaoCarregada = '';
  var versaoNova = '';
  var checandoVersao = null;
  var ultimaChecagem = 0;
  var rodando = false;

  function logado() {
    try { return !!(state && state.currentUser); } catch (_) { return false; }
  }

  // ---------- "está ocupado?" ----------
  function visivel(el) {
    if (!el || (el.classList && el.classList.contains('hidden'))) return false;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    // fora da tela (gaveta recolhida para o lado) não conta
    return r.right > 0 && r.bottom > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
  }

  // Avisos e enfeites que ficam por cima mas não são "janela aberta"
  var IGNORAR = /^(version-update-notice|update-notice-banner|confetti-canvas|toast|chat-bubble)/;

  // Janela, ficha, gaveta, menu ou editor aberto por cima da tela.
  function janelaAberta() {
    var sel = '[id*="overlay"], [id*="modal"], [id*="drawer"], [role="dialog"], dialog[open], .v2-sheet, .v2-pop, #v2-scrim';
    var els = document.querySelectorAll(sel);
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (IGNORAR.test(el.id || '')) continue;
      if (el.closest && el.closest('#main-container')) continue; // peças da tela, não janelas
      if (visivel(el)) return true;
    }
    // genérico: qualquer camada fixa, clicável, cobrindo a maior parte da tela
    var vw = window.innerWidth, vh = window.innerHeight;
    var filhos = document.body ? document.body.children : [];
    for (var j = 0; j < filhos.length; j++) {
      var f = filhos[j];
      if (IGNORAR.test(f.id || '') || /^(SCRIPT|STYLE|LINK)$/.test(f.tagName)) continue;
      var cs = getComputedStyle(f);
      if (cs.position !== 'fixed' || cs.pointerEvents === 'none') continue;
      if (!visivel(f)) continue;
      var r = f.getBoundingClientRect();
      if (r.width >= vw * 0.6 && r.height >= vh * 0.6) return true;
    }
    return false;
  }

  var TIPOS_SEM_VALOR = /^(hidden|checkbox|radio|file|button|submit|reset|range|color|image)$/i;
  function ehBusca(el) {
    var dica = [el.type, el.id, el.name, el.placeholder, el.getAttribute('oninput'), el.getAttribute('onkeyup')].join(' ').toLowerCase();
    return /search|busca|buscar|pesquis|filtr/.test(dica);
  }

  // estrito = vai recarregar a página inteira: olha a página toda (chat,
  // janelas), não só a tela do meio.
  function editando(estrito) {
    try { if (state && state.isEditMode) return true; } catch (_) { /* sem state */ }
    if (typeof _telaComEdicaoPendente === 'function' && _telaComEdicaoPendente()) return true;
    var a = document.activeElement;
    if (a && a !== document.body && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return true;
    if (!estrito) return false;
    var campos = document.querySelectorAll('input, textarea');
    for (var i = 0; i < campos.length; i++) {
      var el = campos[i];
      if (el.disabled || el.readOnly || TIPOS_SEM_VALOR.test(el.type)) continue;
      if (!el.getClientRects().length) continue; // escondido (janela fechada)
      if (ehBusca(el)) continue;
      if (el.value !== el.defaultValue) return true;
    }
    return false;
  }

  // ---------- ações ----------
  function recarregar() {
    try {
      var ult = Number(sessionStorage.getItem('auto:recarga')) || 0;
      if (Date.now() - ult < TRAVA_RECARGA) return false; // nunca entra em laço
      sessionStorage.setItem('auto:recarga', String(Date.now()));
    } catch (_) { /* sessionStorage bloqueado: segue */ }
    // o aviso "Nova versão" (update-notice.js) não volta depois da recarga
    try { if (versaoNova) localStorage.setItem('app:update_seen_version', versaoNova); } catch (_) {}
    var url = new URL(window.location.href);
    url.searchParams.set('app_v', versaoNova || String(Date.now()));
    window.location.replace(url.toString());
    return true;
  }

  function atualizarDados() {
    if (rodando || typeof atualizarTela !== 'function') return;
    if (typeof podeAtualizarTela === 'function' && !podeAtualizarTela()) return;
    rodando = true;
    ultimaAtual = Date.now();
    Promise.resolve(atualizarTela({ silencioso: true }))
      .catch(function () {})
      .then(function () { rodando = false; });
  }

  function checarVersao() {
    if (checandoVersao) return checandoVersao;
    ultimaChecagem = Date.now();
    checandoVersao = fetch('assets/build.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        var v = b && b.version;
        if (!v || v === 'local') return; // em desenvolvimento nunca recarrega
        if (!versaoCarregada) versaoCarregada = v;
        else if (v !== versaoCarregada) versaoNova = v;
      })
      .catch(function () {})
      .then(function () { checandoVersao = null; });
    return checandoVersao;
  }

  // voltou = acabou de voltar pra plataforma depois de 2+ min fora
  function tentar(voltou) {
    if (document.visibilityState === 'hidden' || !logado()) return;
    var agora = Date.now();
    var parado = agora - ultimaAtiv;
    var ocupado = janelaAberta() || editando(false);

    // 3 e 4: recarregar a página inteira
    var querRecarga = versaoNova || (agora - carregadaEm >= VELHA);
    if (querRecarga && (voltou || parado >= PARADO_RECARGA) && !ocupado && !editando(true)) {
      if (recarregar()) return;
    }

    // 1 e 2: só os dados da tela
    if (ocupado) {
      if (voltou) ultimaAtual = 0; // atualiza assim que fechar o que está aberto
      return;
    }
    if (voltou || (agora - ultimaAtual >= PERIODO && parado >= PARADO_DADOS)) atualizarDados();
  }

  // ---------- eventos ----------
  function mexeu() { ultimaAtiv = Date.now(); }
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll', 'mousemove'].forEach(function (ev) {
    window.addEventListener(ev, mexeu, { passive: true, capture: true });
  });

  function saiu() { if (foraDesde == null) foraDesde = Date.now(); }
  function voltou() {
    if (foraDesde == null) return;
    var fora = Date.now() - foraDesde;
    foraDesde = null;
    if (fora < FORA_MIN) return;
    checarVersao().then(function () { tentar(true); });
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') saiu(); else voltou();
  });
  // janela sem foco conta como "fora" (dois monitores: a aba segue visível)
  window.addEventListener('blur', saiu);
  window.addEventListener('focus', voltou);

  function iniciar() {
    checarVersao();
    setInterval(function () {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - ultimaChecagem >= VERSAO_CADA) checarVersao();
      tentar(false);
    }, TICK);
  }

  // para teste no console: window.__autoAtualizar
  window.__autoAtualizar = {
    estado: function () {
      return { carregadaEm: carregadaEm, ultimaAtiv: ultimaAtiv, ultimaAtual: ultimaAtual, foraDesde: foraDesde,
        versaoCarregada: versaoCarregada, versaoNova: versaoNova, janelaAberta: janelaAberta(),
        editando: editando(false), editandoEstrito: editando(true) };
    },
    _simular: function (o) {
      o = o || {};
      if (o.carregadaEm != null) carregadaEm = o.carregadaEm;
      if (o.ultimaAtiv != null) ultimaAtiv = o.ultimaAtiv;
      if (o.ultimaAtual != null) ultimaAtual = o.ultimaAtual;
      if (o.foraDesde != null) foraDesde = o.foraDesde;
      if (o.versaoNova != null) versaoNova = o.versaoNova;
    },
    tentar: tentar,
    voltou: voltou,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar, { once: true });
  else iniciar();
})();

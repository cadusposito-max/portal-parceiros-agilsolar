// ==========================================
// DIÁLOGOS INTERNOS — no lugar de confirm(), prompt() e alert() do navegador
// ------------------------------------------
// O diálogo nativo foge do visual e é invisível para quem opera a plataforma
// por automação (fica travado esperando um OK). Aqui tudo é HTML comum.
//
//   if (!(await Dialogo.confirmar('Apagar a regra?'))) return;
//   await Dialogo.confirmar('Excluir a venda?', { ok: 'Excluir', perigo: true })  // rótulo e botão vermelho
//   const v = await Dialogo.perguntar('Nova data:', '2026-12-22');  // null = cancelou
//   await Dialogo.copiar('Copie o link:', url);                     // true = copiou
//
// O texto é o mesmo que ia no confirm(): o que vem depois da linha em branco
// (ou da primeira pergunta) vira o texto de apoio, menor.
// Cancela no botão, no Esc e no clique fora. Enter confirma.
// ATENÇÃO: diferente do nativo, NÃO trava o resto do código — precisa de await.
//
// Não depende de nenhum outro arquivo (também roda em os-equipe.html e
// oauth-consent.html). Estilo em assets/css/dialogo.css.
// ==========================================

(function () {
  'use strict';

  let aberto = null;            // { el, card, campo, fim, foco, desde, dentro }
  let vez = Promise.resolve();  // um diálogo por vez: o segundo espera o primeiro

  function separar(texto) {
    const t = String(texto == null ? '' : texto).trim();
    const p = t.indexOf('\n\n');
    if (p > 0) return [t.slice(0, p).trim(), t.slice(p).trim()];
    const m = t.match(/^([^?\n]{1,160}\?)\s+([\s\S]+)$/);
    return m ? [m[1], m[2]] : [t, ''];
  }

  function no(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto != null) e.textContent = texto;
    return e;
  }

  function montar(o) {
    const [titulo, apoio] = separar(o.texto);
    const el = no('div', 'dlg-scrim');
    el.id = 'dlg-scrim';
    const card = no('div', 'dlg-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'dlg-titulo');
    const corpo = no('div', 'dlg-corpo');
    const h = no('h3', 'dlg-titulo', titulo);
    h.id = 'dlg-titulo';
    corpo.appendChild(h);
    if (apoio) {
      const p = no('p', 'dlg-apoio', apoio);
      p.id = 'dlg-apoio';
      card.setAttribute('aria-describedby', 'dlg-apoio');
      corpo.appendChild(p);
    }
    let campo = null;
    if (o.campo) {
      campo = no('input', 'dlg-campo');
      campo.id = 'dlg-campo';
      campo.type = 'text';
      campo.value = o.valor == null ? '' : String(o.valor);
      campo.readOnly = !!o.soLeitura;
      campo.setAttribute('aria-labelledby', 'dlg-titulo');
      corpo.appendChild(campo);
    }
    const pe = no('div', 'dlg-pe');
    const nao = no('button', 'dlg-bt', 'Cancelar');
    const sim = no('button', `dlg-bt pri${o.perigo ? ' perigo' : ''}`, o.ok || 'Confirmar');
    nao.type = sim.type = 'button';
    nao.id = 'dlg-cancelar';
    sim.id = 'dlg-confirmar';
    pe.append(nao, sim);
    card.append(corpo, pe);
    el.appendChild(card);
    return { el, card, campo, nao, sim };
  }

  // o: { texto, ok, perigo, campo, valor, soLeitura, aoConfirmar }
  function abrir(o) {
    const mostrar = () => new Promise((resolve) => {
      const d = montar(o);
      const foco = document.activeElement;
      const fim = (confirmou) => {
        if (aberto !== d) return;
        aberto = null;
        d.el.remove();
        if (foco && foco !== document.body && foco.isConnected && foco.focus) {
          try { foco.focus({ preventScroll: true }); } catch (_) { /* segue sem foco */ }
        }
        resolve({ ok: confirmou, valor: d.campo ? d.campo.value : null });
      };
      d.cancelar = () => fim(false);
      d.confirmar = () => {
        if (!o.aoConfirmar) { fim(true); return; }
        Promise.resolve(o.aoConfirmar(d)).then((pode) => { if (pode) fim(true); });
      };
      d.desde = Date.now();
      d.dentro = false;
      aberto = d;
      document.body.appendChild(d.el);
      if (d.campo) { d.campo.focus({ preventScroll: true }); d.campo.select(); } else d.sim.focus({ preventScroll: true });
    });
    const r = vez.then(mostrar);
    vez = r.catch(() => {});
    return r;
  }

  // ---------- teclado e clique ----------
  // Na captura da janela: com o diálogo aberto, os atalhos e o "clicou fora,
  // fecha" das telas de baixo não podem reagir (com o nativo também não reagiam).
  window.addEventListener('keydown', (e) => {
    const d = aberto;
    if (!d) return;
    e.stopImmediatePropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); d.cancelar(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.repeat) return; // Enter segurado no botão que abriu não confirma sozinho
      if (document.activeElement === d.nao) d.cancelar(); else d.confirmar();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const l = [d.campo, d.nao, d.sim].filter(Boolean);
      const i = l.indexOf(document.activeElement);
      l[(i + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus();
      return;
    }
    // tecla solta indo para um campo da tela de baixo
    if (!d.card.contains(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d/.test(e.key)) e.preventDefault();
  }, true);
  window.addEventListener('keyup', (e) => { if (aberto) e.stopImmediatePropagation(); }, true);

  ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach((ev) => {
    window.addEventListener(ev, (e) => {
      if (!aberto || !aberto.el.contains(e.target)) return;
      if (ev === 'pointerdown' || ev === 'mousedown') aberto.dentro = e.target !== aberto.el;
      e.stopImmediatePropagation();
    }, { capture: true, passive: true });
  });
  window.addEventListener('click', (e) => {
    const d = aberto;
    if (!d || !d.el.contains(e.target)) return;
    e.stopImmediatePropagation();
    if (e.detail > 1 && Date.now() - d.desde < 500) return; // 2º clique do duplo clique que abriu
    if (d.sim.contains(e.target)) d.confirmar();
    else if (d.nao.contains(e.target)) d.cancelar();
    else if (e.target === d.el && !d.dentro) d.cancelar(); // selecionar texto e soltar fora não fecha
  }, true);
  window.addEventListener('popstate', () => { if (aberto) aberto.cancelar(); }); // voltar do celular

  // ---------- copiar ----------
  async function copiarCampo(d) {
    let ok = false;
    try { await navigator.clipboard.writeText(d.campo.value); ok = true; } catch (_) {
      d.campo.focus(); d.campo.select();
      try { ok = document.execCommand('copy'); } catch (__) { ok = false; }
    }
    if (!ok && !d.card.querySelector('.dlg-dica')) {
      d.campo.after(no('p', 'dlg-dica', 'O navegador não deixou copiar sozinho: copie o texto selecionado acima.'));
    }
    return ok;
  }

  window.Dialogo = {
    confirmar: (texto, { ok, perigo } = {}) => abrir({ texto, ok, perigo }).then((r) => r.ok),
    perguntar: (texto, valor) => abrir({ texto, campo: true, valor }).then((r) => (r.ok ? r.valor : null)),
    copiar: (texto, valor) => abrir({ texto, campo: true, valor, soLeitura: true, ok: 'Copiar', aoConfirmar: copiarCampo }).then((r) => r.ok),
    aberto: () => !!aberto,
  };
})();

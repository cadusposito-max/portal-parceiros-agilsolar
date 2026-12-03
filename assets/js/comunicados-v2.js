// ==========================================
// COMUNICADOS — visual novo (Admin + leitura + aviso ao abrir)
// ------------------------------------------
// Admin › Comunicados: escrever, escolher para quem (unidades e/ou perfis),
//   imagem, "Avisar no celular" (push) e "Abrir na tela até marcar Li";
//   na lista, "Lido por X de Y" e quem ainda não leu.
// Quem recebe: sininho + push (banco: notif_trg_comunicado). Abrir o
//   comunicado conta como lido; o obrigatório só conta no botão "Li" e abre
//   sozinho quando a pessoa entra na plataforma (fechar no X adia até a
//   próxima entrada).
// Persistência em comunicados.js (window.comunicadosService). Sem a migration
// 20261203120000_comunicados_destino_leitura o Admin avisa e tudo segue como
// antes (vai para todos, só sininho).
// No visual antigo continuam as telas de admin.js / dashboard.js.
// ==========================================

(function () {
  const svc = window.comunicadosService;
  if (!svc) return;

  const v2 = () => !!(window.uiV2 && typeof window.uiV2.isActive === 'function' && window.uiV2.isActive());
  const has = (fn) => typeof window[fn] === 'function';
  const ic = (n) => `<i data-lucide="${n}"></i>`;
  const esc = (s) => (has('escapeHTML') ? escapeHTML(String(s ?? '')) : String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const toast = (m) => { if (has('showToast')) showToast(m); };
  const icones = () => { if (window.lucide) window.lucide.createIcons(); };
  const sb = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : null);
  const meuId = () => (state.currentUser && state.currentUser.id) || null;
  const dataBR = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');

  const BUCKET = 'comunicados';
  const SEM_IMAGEM = /assets\/img\/logo(-light)?\.png$/;
  const imagemReal = (url) => (url && !SEM_IMAGEM.test(String(url)) ? url : '');
  // Capa nunca corta: a moldura segue o formato da imagem até CAPA_MIN (mais alta
  // que isso, a arte fica inteira no meio com ela mesma desfocada nas laterais).
  // CAPA_W × CAPA_H = tamanho que ocupa a largura toda (é o indicado no editor).
  const CAPA_W = 1200, CAPA_H = 600, CAPA_MIN = 1.5;
  function ajustarCapa(img) {
    const box = img && img.closest('.cmv-capa');
    if (!box || !img.naturalWidth) return;
    box.style.aspectRatio = String(Math.max(img.naturalWidth / img.naturalHeight, CAPA_MIN));
  }

  const PERFIS = [['vendedor', 'Vendedores'], ['gestor', 'Gestores'], ['tecnico', 'Técnicos'], ['engenharia', 'Engenharia'], ['parceiro', 'Parceiros']];
  // mesmo mapa do banco (public.comunicado_perfil)
  const perfilDe = (role) => ({ gestor: 'gestor', tecnico: 'tecnico', engenheiro: 'engenharia', coordenador_tecnico: 'engenharia', parceiro: 'parceiro', admin: 'admin' }[String(role || '').toLowerCase()] || 'vendedor');

  const resumoDoTexto = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 170);

  // =====================================================================
  // ADMIN
  // =====================================================================
  const A = { el: null, resumo: {}, franquias: null, pessoas: null, busca: '' };

  async function carregarApoio() {
    if (A.franquias && A.pessoas) return;
    const c = sb(); if (!c) return;
    const [fr, us] = await Promise.all([
      c.from('franquias').select('id, nome, ativo').order('nome'),
      c.from('user_accounts').select('user_id, role, franquia_id, ativo').eq('ativo', true),
    ]);
    A.franquias = (fr.data || []).filter((f) => f.ativo !== false);
    A.pessoas = us.data || [];
  }

  const nomeUnidade = (id) => {
    const f = (A.franquias || []).find((x) => String(x.id) === String(id));
    return f ? String(f.nome).replace(/^Ágil Solar\s+/i, '') : 'Unidade';
  };

  function paraQuemTexto(c) {
    const u = c.destUnidades || [], p = c.destPerfis || [];
    if (!u.length && !p.length) return 'Todos';
    const partes = [];
    if (u.length) partes.push(u.length > 3 ? `${u.length} unidades` : u.map(nomeUnidade).join(', '));
    if (p.length) partes.push(p.map((k) => (PERFIS.find((x) => x[0] === k) || [k, k])[1]).join(', '));
    return partes.join(' · ');
  }

  function contarDestino(unidades, perfis) {
    if (!A.pessoas) return null;
    const eu = meuId();
    return A.pessoas.filter((u) => u.user_id !== eu
      && (!unidades.length || unidades.includes(String(u.franquia_id)))
      && (!perfis.length || perfis.includes(perfilDe(u.role)))).length;
  }

  function linhaHTML(c) {
    const pub = c.status === 'published';
    const img = imagemReal(c.coverImageUrl);
    const r = A.resumo[c.id];
    const lidos = pub && r ? `<button type="button" class="cmv-lidos" data-cm="lidos" data-id="${esc(c.id)}" title="Ver quem já leu e quem falta">${ic('check-check')}Lido por ${r.lidos} de ${r.total}</button>` : '';
    const selos = [
      `<span class="v2-chip ${pub ? 't-green' : 't-gray'}">${pub ? 'Publicado' : 'Rascunho'}</span>`,
      svc.temRecursosNovos() && c.push ? `<span class="cmv-mini" title="Avisa no celular">${ic('smartphone')}</span>` : '',
      svc.temRecursosNovos() && c.obrigatorio ? `<span class="cmv-mini" title="Abre na tela até marcar Li">${ic('square-check')}</span>` : '',
    ].join('');
    return `
      <div class="alm-row cmv-row">
        <span class="cmv-thumb">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ic('megaphone')}</span>
        <div class="alm-grow">
          <b>${esc(c.title || 'Sem título')}</b>
          <small>${selos} ${pub ? esc(dataBR(c.publishedAt)) : 'Não publicado'} · Para: ${esc(paraQuemTexto(c))}</small>
        </div>
        <div class="cmv-acts">
          ${lidos}
          <button type="button" class="alm-btn" data-cm="ver" data-id="${esc(c.id)}" title="Como a equipe vê">${ic('eye')}Prévia</button>
          <button type="button" class="alm-btn" data-cm="editar" data-id="${esc(c.id)}">${ic('pencil')}Editar</button>
          <button type="button" class="alm-btn" data-cm="${pub ? 'despublicar' : 'publicar'}" data-id="${esc(c.id)}">${ic(pub ? 'undo-2' : 'send')}${pub ? 'Voltar a rascunho' : 'Publicar'}</button>
          <button type="button" class="alm-btn cmv-ic" data-cm="apagar" data-id="${esc(c.id)}" title="Apagar" aria-label="Apagar">${ic('trash-2')}</button>
        </div>
      </div>`;
  }

  // ---------------------------------------------------------------- quem leu
  const PERFIL_NOME = { vendedor: 'Vendedor', gestor: 'Gestor', tecnico: 'Técnico', engenharia: 'Engenharia', parceiro: 'Parceiro', admin: 'Admin' };
  const Q = { c: null, linhas: null, erro: '', aba: 'sim', busca: '' };
  const quandoLeu = (iso) => {
    const d = new Date(iso);
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const ontem = new Date(hoje); ontem.setDate(ontem.getDate() - 1);
    const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    if (d >= hoje) return `hoje às ${hora}`;
    if (d >= ontem) return `ontem às ${hora}`;
    return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${hora}`;
  };
  const iniciais = (s) => String(s || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';

  function pessoaHTML(p) {
    const nome = p.nome || p.email || 'Sem nome';
    const sub = [Q.aba === 'sim' ? p.unidade : '', PERFIL_NOME[p.perfil] || '', p.nome ? '' : 'cadastro sem nome'].filter(Boolean).join(' · ');
    const lado = p.lido_em
      ? `<span class="cmq-quando"><b>${ic('check')}${esc(quandoLeu(p.lido_em))}</b>${Q.c && Q.c.obrigatorio ? 'confirmou "Li"' : 'abriu'}</span>`
      : '<span class="cmq-quando falta">ainda não leu</span>';
    return `<div class="cmq-ln"><span class="cmq-av">${esc(iniciais(nome))}</span><span class="cmq-nm"><b>${esc(nome)}</b><small>${esc(sub)}</small></span>${lado}</div>`;
  }

  function quemLeuCorpo() {
    if (Q.erro) return `<div class="alm-aviso">${esc(Q.erro)}</div>`;
    if (!Q.linhas) return '<div class="alm-vazio">Carregando…</div>';
    const q = Q.busca.trim().toLowerCase();
    const filtra = (l) => !q || `${l.nome || ''} ${l.email || ''} ${l.unidade || ''}`.toLowerCase().includes(q);
    const lista = Q.linhas.filter((l) => (Q.aba === 'sim' ? !!l.lido_em : !l.lido_em) && filtra(l));
    if (!lista.length) {
      if (q) return '<div class="alm-vazio">Ninguém com esse nome nesta aba.</div>';
      return `<div class="alm-vazio">${Q.aba === 'sim' ? 'Ninguém confirmou ainda.' : 'Todo mundo já leu.'}</div>`;
    }
    if (Q.aba === 'sim') return lista.map(pessoaHTML).join('');
    // faltam: por unidade, a maior primeiro
    const grupos = {};
    lista.forEach((l) => { (grupos[l.unidade] = grupos[l.unidade] || []).push(l); });
    return Object.entries(grupos).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .map(([un, ps]) => `<div class="cmq-un">${esc(un)} · ${ps.length}</div>${ps.map(pessoaHTML).join('')}`).join('');
  }

  function pintarQuemLeu(soLista) {
    const ov = document.getElementById('cmv-quem');
    if (!ov) return;
    if (soLista) { ov.querySelector('.cmq-lista').innerHTML = quemLeuCorpo(); icones(); return; }
    const L = Q.linhas || [];
    const sim = L.filter((l) => l.lido_em).length, tot = L.length;
    const pct = tot ? Math.round((sim / tot) * 100) : 0;
    const verbo = Q.c.obrigatorio ? 'confirmaram' : 'abriram';
    ov.innerHTML = `
      <div class="cmv-dlg cmq" role="dialog" aria-modal="true" aria-labelledby="cmq-t">
        <header class="cmv-hd"><div><h3 id="cmq-t">Quem leu</h3><small class="cmq-sub">${esc(Q.c.title)}</small></div>
          <button type="button" class="cmv-x" data-q="fechar" aria-label="Fechar">${ic('x')}</button></header>
        <div class="cmq-topo">
          <div class="cmq-barra"><span class="cmq-trilho"><i style="width:${pct}%"></i></span><span><b>${sim} de ${tot}</b> ${verbo} · ${pct}%</span></div>
          <div class="cmq-abas">
            <button type="button" class="${Q.aba === 'sim' ? 'on' : ''}" data-q="aba" data-aba="sim">${Q.c.obrigatorio ? 'Confirmaram' : 'Abriram'} (${sim})</button>
            <button type="button" class="${Q.aba === 'nao' ? 'on' : ''}" data-q="aba" data-aba="nao">Faltam (${tot - sim})</button>
            <label class="cmq-busca">${ic('search')}<input type="search" placeholder="Buscar pessoa" value="${esc(Q.busca)}" data-q-busca></label>
          </div>
        </div>
        <div class="cmv-bd cmq-lista">${quemLeuCorpo()}</div>
      </div>`;
    icones();
  }

  async function abrirQuemLeu(id) {
    const c = svc.getById(id);
    if (!c) return;
    document.getElementById('cmv-quem')?.remove();
    Object.assign(Q, { c, linhas: null, erro: '', aba: 'sim', busca: '' });
    const ov = document.createElement('div');
    ov.id = 'cmv-quem';
    ov.className = 'cmv-ov';
    document.body.appendChild(ov);
    ov.addEventListener('click', (e) => {
      if (e.target === ov) { ov.remove(); return; }
      const b = e.target.closest('[data-q]');
      if (!b) return;
      if (b.dataset.q === 'fechar') ov.remove();
      else if (b.dataset.q === 'aba') { Q.aba = b.dataset.aba; pintarQuemLeu(); }
    });
    ov.addEventListener('input', (e) => { if (e.target.matches('[data-q-busca]')) { Q.busca = e.target.value; pintarQuemLeu(true); } });
    pintarQuemLeu();
    requestAnimationFrame(() => ov.classList.add('on'));
    try {
      Q.linhas = await svc.leiturasDetalhe(id);
      // ninguém confirmou ainda: abre direto em "Faltam"
      if (!Q.linhas.some((l) => l.lido_em)) Q.aba = 'nao';
    } catch (err) {
      const semFuncao = /comunicado_leituras_detalhe|PGRST202|does not exist|schema cache/i.test(`${err && err.code} ${err && err.message}`);
      Q.erro = semFuncao ? 'Falta rodar a migration 20261203180000_comunicado_leituras_detalhe no Supabase.' : `Não deu para carregar: ${err.message || err}`;
    }
    if (Q.c === c) pintarQuemLeu();
  }

  function pintarAdmin() {
    if (!A.el || !document.body.contains(A.el)) return;
    const todos = svc.listAll();
    const q = A.busca.trim().toLowerCase();
    const lista = q ? todos.filter((c) => `${c.title} ${c.content}`.toLowerCase().includes(q)) : todos;
    const avisos = [];
    if (svc.isFallbackData()) avisos.push('Os comunicados não estão vindo do banco agora (modo local). Atualize a página e tente de novo.');
    else if (!svc.temRecursosNovos()) avisos.push('Falta rodar a migration 20261203120000_comunicados_destino_leitura no Supabase. Até lá o comunicado vai para todos, só no sininho (sem celular, sem "Lido por").');
    const pub = todos.filter((c) => c.status === 'published').length;
    A.el.innerHTML = `
      <div class="alm cmv">
        ${avisos.map((a) => `<div class="alm-aviso">${esc(a)}</div>`).join('')}
        <div class="cmv-top">
          <label class="cmv-busca">${ic('search')}<input type="search" placeholder="Buscar comunicado" value="${esc(A.busca)}" data-cm-busca></label>
          <button type="button" class="alm-btn pri" data-cm="novo">${ic('plus')}Novo comunicado</button>
        </div>
        <div class="alm-card">
          <h3>${ic('megaphone')}Comunicados<span class="cmv-conta">${todos.length} no total · ${pub} publicado${pub === 1 ? '' : 's'}</span></h3>
          <p class="alm-sub">Ao publicar, chega no sininho de quem você escolher. Com "Avisar no celular", toca no celular também.</p>
          ${lista.length ? lista.map(linhaHTML).join('') : `<div class="alm-vazio">${q ? 'Nada encontrado.' : 'Nenhum comunicado ainda. Comece pelo botão Novo comunicado.'}</div>`}
        </div>
      </div>`;
    icones();
  }

  async function recarregarAdmin(refresh) {
    if (refresh) { try { await svc.refresh({ allowFallback: true }); } catch (e) { console.warn('[comunicados]', e); } }
    A.resumo = await svc.resumoLeituras();
    pintarAdmin();
  }

  const _renderAdminOld = window.renderAdminComunicados;
  async function renderAdminComunicadosV2(container, options = {}) {
    if (!v2() || !state.isAdmin) return _renderAdminOld && _renderAdminOld.apply(this, arguments);
    A.el = container;
    container.innerHTML = '<div class="alm cmv"><div class="alm-vazio">Carregando comunicados…</div></div>';
    if (!container.dataset.cmLigado) {
      container.dataset.cmLigado = '1';
      container.addEventListener('click', onClickAdmin);
      container.addEventListener('input', (e) => {
        if (!e.target.matches('[data-cm-busca]')) return;
        A.busca = e.target.value;
        const pos = e.target.selectionStart;
        pintarAdmin();
        const inp = container.querySelector('[data-cm-busca]');
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) { /* segue */ } }
      });
    }
    await Promise.all([options.skipRefresh ? null : svc.refresh({ allowFallback: true }).catch(() => null), carregarApoio().catch(() => null)]);
    await recarregarAdmin(false);
  }
  window.renderAdminComunicados = renderAdminComunicadosV2;

  function onClickAdmin(e) {
    const b = e.target.closest('[data-cm]');
    if (!b || !A.el.contains(b)) return;
    const id = b.dataset.id;
    const acao = b.dataset.cm;
    if (acao === 'novo') abrirEditor(null);
    else if (acao === 'ver') { const c = svc.getById(id); if (c) mostrarJanela(c, { previa: true }); }
    else if (acao === 'editar') abrirEditor(id);
    else if (acao === 'lidos') abrirQuemLeu(id);
    else if (acao === 'publicar') confirmarPublicar(svc.getById(id));
    else if (acao === 'despublicar') {
      showConfirmModal('Voltar este comunicado para rascunho? Some do início de todo mundo e o aviso que ainda não foi aberto sai do sininho.', async () => {
        try { await svc.setPublished(id, false); toast('Voltou para rascunho'); await recarregarAdmin(false); } catch (err) { toast('Não deu: ' + (err.message || err)); }
      }, 'Voltar a rascunho', false);
    } else if (acao === 'apagar') {
      showConfirmModal('Apagar este comunicado? Não dá para desfazer.', async () => {
        try { await svc.remove(id); toast('Comunicado apagado'); await recarregarAdmin(false); } catch (err) { toast('Não deu: ' + (err.message || err)); }
      }, 'Apagar', true);
    }
  }

  function confirmarPublicar(c, depois) {
    if (!c) return;
    const n = contarDestino(c.destUnidades || [], c.destPerfis || []);
    const quem = n == null ? 'as pessoas escolhidas' : `${n} ${n === 1 ? 'pessoa' : 'pessoas'}`;
    const cel = svc.temRecursosNovos() && c.push ? ' Chega no sininho e no celular.' : ' Chega no sininho.';
    showConfirmModal(`Publicar "${c.title}" para ${quem}?${cel}`, async () => {
      try {
        await svc.setPublished(c.id, true);
        toast('Comunicado publicado');
        if (depois) depois();
        await recarregarAdmin(false);
      } catch (err) { toast('Não publicou: ' + (err.message || err)); }
    }, 'Publicar', false);
  }

  // ---------------------------------------------------------------- editor
  let E = null;

  function editorHTML() {
    const pub = E.status === 'published';
    const novos = svc.temRecursosNovos();
    const chipsU = [`<button type="button" class="cmv-chip ${E.unidades.size ? '' : 'on'}" data-ed="u-todas">Todas</button>`]
      .concat((A.franquias || []).map((f) => `<button type="button" class="cmv-chip ${E.unidades.has(String(f.id)) ? 'on' : ''}" data-ed="u" data-v="${esc(f.id)}">${esc(nomeUnidade(f.id))}</button>`)).join('');
    const chipsP = [`<button type="button" class="cmv-chip ${E.perfis.size ? '' : 'on'}" data-ed="p-todos">Todos</button>`]
      .concat(PERFIS.map(([k, l]) => `<button type="button" class="cmv-chip ${E.perfis.has(k) ? 'on' : ''}" data-ed="p" data-v="${k}">${l}</button>`)).join('');
    const img = imagemReal(E.cover);
    return `
      <div class="cmv-dlg" role="dialog" aria-modal="true" aria-labelledby="cmv-ed-t">
        <header class="cmv-hd"><h3 id="cmv-ed-t">${E.id ? 'Editar comunicado' : 'Novo comunicado'}</h3>
          <button type="button" class="cmv-x" data-ed="fechar" aria-label="Fechar">${ic('x')}</button></header>
        <div class="cmv-bd">
          <label class="cmv-lb" for="cmv-t">Título</label>
          <input id="cmv-t" class="cmv-inp" maxlength="120" value="${esc(E.title)}" placeholder="Mega Feirão começa segunda-feira">
          <label class="cmv-lb" for="cmv-c">Texto</label>
          <textarea id="cmv-c" class="cmv-inp" rows="6" placeholder="Condições especiais de 08 a 20/12. As artes já estão no Marketing.">${esc(E.content)}</textarea>
          <span class="cmv-lb">Imagem (opcional)</span>
          ${img
            ? `<div class="cmv-img"><img src="${esc(img)}" alt=""><div class="cmv-img-lado"><div>${E.subindo ? '' : `<button type="button" class="alm-btn" data-ed="img">${ic('image')}Trocar</button><button type="button" class="alm-btn" data-ed="img-tirar">${ic('x')}Tirar</button>`}</div><small class="cmv-dims" data-ed-dims>${dimsHTML()}</small></div></div>`
            : `<button type="button" class="cmv-up" data-ed="img">${ic('upload')}<span>${E.subindo ? 'Enviando…' : 'Enviar imagem'}</span><small>Ideal: <b>${CAPA_W} × ${CAPA_H} px</b> (deitada) · arte quadrada também aparece inteira · JPG, PNG ou WebP</small></button>`}
          <input type="file" accept="image/jpeg,image/png,image/webp" hidden data-ed-arq>
          ${novos ? `
          <span class="cmv-lb">Para quem</span>
          <div class="cmv-grp"><small>Unidades</small><div class="cmv-chips">${chipsU}</div></div>
          <div class="cmv-grp"><small>Perfis</small><div class="cmv-chips">${chipsP}</div></div>
          <div class="cmv-conta-dest" data-ed-conta></div>
          <div class="cmv-sw"><span>${ic('smartphone')}<span><b>Avisar no celular</b><small>Toca no celular de quem ativou os avisos</small></span></span>
            <button type="button" class="alm-tg ${E.push ? 'on' : ''}" data-ed="push" aria-pressed="${E.push}" aria-label="Avisar no celular"></button></div>
          <div class="cmv-sw"><span>${ic('square-check')}<span><b>Abrir na tela até a pessoa marcar "Li"</b><small>Para os importantes: aparece ao entrar na plataforma</small></span></span>
            <button type="button" class="alm-tg ${E.obrigatorio ? 'on' : ''}" data-ed="obrig" aria-pressed="${E.obrigatorio}" aria-label="Exigir leitura"></button></div>`
          : '<div class="alm-aviso">Para escolher para quem, avisar no celular e pedir "Li", falta rodar a migration no Supabase. Por enquanto vai para todos.</div>'}
          ${pub ? '<p class="cmv-nota">Já publicado: salvar muda o texto para todos, mas não manda o aviso de novo.</p>' : ''}
        </div>
        <footer class="cmv-ft">
          <button type="button" class="cmv-link cmv-previa" data-ed="previa">${ic('eye')}Ver prévia</button>
          ${pub
            ? `<button type="button" class="alm-btn pri" data-ed="salvar">${ic('check')}Salvar alterações</button>`
            : `<button type="button" class="cmv-link" data-ed="rascunho">Salvar rascunho</button>
               <button type="button" class="alm-btn pri" data-ed="publicar">${ic('send')}Publicar</button>`}
        </footer>
      </div>`;
  }

  // tamanho da imagem enviada × moldura 2:1
  function dimsHTML() {
    if (!E || !E.dims) return '';
    const [w, h] = E.dims;
    const r = w / h;
    const tam = `${w} × ${h} px`;
    if (w < 800) return `${ic('triangle-alert')}<span>${tam}: imagem pequena, pode ficar borrada. Ideal <b>${CAPA_W} × ${CAPA_H} px</b>.</span>`;
    if (r >= CAPA_MIN) return `<span class="ok">${ic('check')}${tam}: aparece inteira, ocupando a largura toda.</span>`;
    return `${ic('info')}<span>${tam}: aparece inteira, com a arte desfocada nas laterais. Para ocupar a largura toda, use <b>${CAPA_W} × ${CAPA_H} px</b> (deitada).</span>`;
  }

  function medirCapa() {
    const url = E && E.cover;
    if (!url || E.dims) return;
    const i = new Image();
    i.onload = () => {
      if (!E || E.cover !== url) return;
      E.dims = [i.naturalWidth, i.naturalHeight];
      const el = document.querySelector('#cmv-ed [data-ed-dims]');
      if (el) { el.innerHTML = dimsHTML(); icones(); }
    };
    i.src = url;
  }

  function pintarConta() {
    const el = document.querySelector('#cmv-ed [data-ed-conta]');
    if (!el) return;
    const n = contarDestino([...E.unidades], [...E.perfis]);
    el.innerHTML = n == null ? '' : n ? `${ic('users')}Vai para <b>${n} ${n === 1 ? 'pessoa' : 'pessoas'}</b>` : `${ic('triangle-alert')}<b>Ninguém</b> nessa combinação de unidade e perfil`;
    el.classList.toggle('zero', n === 0);
    icones();
  }

  function pintarEditor() {
    const ov = document.getElementById('cmv-ed');
    if (!ov || !E) return;
    const t = ov.querySelector('#cmv-t'), c = ov.querySelector('#cmv-c');
    if (t) E.title = t.value;
    if (c) E.content = c.value;
    const y = (ov.querySelector('.cmv-bd') || {}).scrollTop || 0;
    ov.innerHTML = editorHTML();
    const bd = ov.querySelector('.cmv-bd'); if (bd) bd.scrollTop = y;
    icones();
    pintarConta();
    medirCapa();
  }

  async function abrirEditor(id) {
    const c = id ? svc.getById(id) : svc.createDraft();
    if (!c) { toast('Comunicado não encontrado'); return; }
    await carregarApoio().catch(() => null);
    E = {
      id: c.id || '', title: c.title || '', content: c.content || '', cover: imagemReal(c.coverImageUrl),
      unidades: new Set((c.destUnidades || []).map(String)), perfis: new Set(c.destPerfis || []),
      push: id ? c.push !== false : true, obrigatorio: !!c.obrigatorio,
      status: c.status, publishedAt: c.publishedAt, type: c.type, slug: c.slug, authorName: c.authorName, subindo: false,
    };
    fecharEditor();
    const ov = document.createElement('div');
    ov.id = 'cmv-ed';
    ov.className = 'cmv-ov';
    document.body.appendChild(ov);
    ov.addEventListener('click', onClickEditor);
    ov.addEventListener('change', onArquivo);
    pintarEditor();
    requestAnimationFrame(() => { ov.classList.add('on'); const t = ov.querySelector('#cmv-t'); if (t && !E.id) t.focus(); });
  }

  function fecharEditor() {
    const ov = document.getElementById('cmv-ed');
    if (ov) ov.remove();
  }

  function lerCampos() {
    const ov = document.getElementById('cmv-ed');
    if (!ov) return;
    E.title = ov.querySelector('#cmv-t').value.trim();
    E.content = ov.querySelector('#cmv-c').value.trim();
  }

  async function onClickEditor(e) {
    const ov = document.getElementById('cmv-ed');
    if (e.target === ov) return; // fora da janela: não fecha (perderia o texto)
    const b = e.target.closest('[data-ed]');
    if (!b) return;
    const a = b.dataset.ed;
    if (a === 'fechar') { fecharEditor(); return; }
    if (a === 'img') { if (!E.subindo) ov.querySelector('[data-ed-arq]').click(); return; }
    if (a === 'img-tirar') { E.cover = ''; E.dims = null; pintarEditor(); return; }
    if (a === 'u-todas') E.unidades.clear();
    else if (a === 'u') { const v = b.dataset.v; if (E.unidades.has(v)) E.unidades.delete(v); else E.unidades.add(v); }
    else if (a === 'p-todos') E.perfis.clear();
    else if (a === 'p') { const v = b.dataset.v; if (E.perfis.has(v)) E.perfis.delete(v); else E.perfis.add(v); }
    else if (a === 'push') E.push = !E.push;
    else if (a === 'obrig') E.obrigatorio = !E.obrigatorio;
    else if (a === 'previa') {
      lerCampos();
      mostrarJanela({
        id: E.id, title: E.title || 'Sem título', content: E.content, coverImageUrl: E.cover,
        authorName: E.authorName || (state.profile && state.profile.nome) || '', obrigatorio: E.obrigatorio,
        publishedAt: E.publishedAt || new Date().toISOString(), status: 'published',
      }, { previa: true });
      return;
    }
    else if (a === 'rascunho' || a === 'publicar' || a === 'salvar') { await salvarEditor(a); return; }
    pintarEditor();
  }

  async function paraWebp(file, max = 1600, q = 0.85) {
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type || '')) return file;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, 'image/webp', q));
      if (!blob || blob.type !== 'image/webp' || (blob.size >= file.size && k === 1)) return file;
      return new File([blob], 'imagem.webp', { type: 'image/webp' });
    } catch (_) { return file; } finally { URL.revokeObjectURL(url); }
  }

  async function onArquivo(e) {
    if (!e.target.matches('[data-ed-arq]')) return;
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file || !E) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) { toast('Use uma imagem JPG, PNG ou WebP'); return; }
    E.subindo = true; pintarEditor();
    try {
      const leve = await paraWebp(file);
      if (leve.size > 5 * 1024 * 1024) throw new Error('Imagem maior que 5 MB');
      const id = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
      const ext = leve.type === 'image/webp' ? 'webp' : leve.type === 'image/png' ? 'png' : 'jpg';
      const caminho = `${new Date().toISOString().slice(0, 7)}/${id}.${ext}`;
      const { error } = await sb().storage.from(BUCKET).upload(caminho, leve, { contentType: leve.type, upsert: false, cacheControl: '31536000' });
      if (error) throw error;
      E.cover = sb().storage.from(BUCKET).getPublicUrl(caminho).data.publicUrl;
      E.dims = null;
    } catch (err) {
      const semBucket = /bucket|not found/i.test(String(err && err.message));
      toast(semBucket ? 'O espaço das imagens ainda não foi criado (migration pendente)' : 'Não enviou a imagem: ' + (err.message || err));
    } finally {
      if (E) { E.subindo = false; pintarEditor(); }
    }
  }

  async function salvarEditor(modo) {
    lerCampos();
    if (!E.title) { toast('Escreva um título'); document.querySelector('#cmv-ed #cmv-t')?.focus(); return; }
    if (!E.content) { toast('Escreva o texto do comunicado'); document.querySelector('#cmv-ed #cmv-c')?.focus(); return; }
    if (svc.temRecursosNovos() && contarDestino([...E.unidades], [...E.perfis]) === 0) { toast('Ninguém recebe nessa combinação de unidade e perfil'); return; }
    const publicado = E.status === 'published';
    const payload = {
      id: E.id || undefined,
      title: E.title,
      slug: E.slug || svc.slugify(E.title),
      summary: resumoDoTexto(E.content),
      content: E.content,
      coverImageUrl: E.cover || '',
      type: E.type || 'comunicado',
      authorName: E.authorName || (state.profile && state.profile.nome) || '',
      destUnidades: [...E.unidades],
      destPerfis: [...E.perfis],
      push: E.push,
      obrigatorio: E.obrigatorio,
      // publicar é um passo à parte (confirmação com quantas pessoas recebem)
      status: publicado ? 'published' : 'draft',
      isPublished: publicado,
      publishedAt: publicado ? E.publishedAt : null,
    };
    const botoes = document.querySelectorAll('#cmv-ed .cmv-ft button');
    botoes.forEach((b) => { b.disabled = true; });
    try {
      const salvo = await svc.save(payload);
      if (modo === 'publicar') {
        E.id = salvo.id;
        botoes.forEach((b) => { b.disabled = false; });
        confirmarPublicar(salvo, fecharEditor);
        return;
      }
      fecharEditor();
      toast(publicado ? 'Alterações salvas' : 'Rascunho salvo');
      await recarregarAdmin(false);
    } catch (err) {
      botoes.forEach((b) => { b.disabled = false; });
      toast('Não salvou: ' + (err.message || err));
    }
  }

  // =====================================================================
  // LEITURA (todo mundo)
  // =====================================================================
  const pulados = new Set(); // obrigatórios fechados no X nesta entrada

  function fecharLeitura() {
    const ov = document.getElementById('cmv-ler');
    if (!ov) return;
    ov.remove();
    document.body.classList.remove('overflow-hidden');
    if (typeof state !== 'undefined') { state.dashComunicadoModalOpen = false; state.dashComunicadoModalId = null; }
  }

  function marcarNoInicio(id) {
    document.querySelectorAll(`[data-com-id="${CSS.escape(String(id))}"] .cmv-novo`).forEach((x) => x.remove());
  }

  async function abrirLeitura(id, origem) {
    let c = svc.getById(id);
    if (!c) { await svc.refresh({ allowFallback: true }).catch(() => null); c = svc.getById(id); }
    if (!c) { toast('Esse comunicado não está mais disponível.'); return; }
    mostrarJanela(c, { origem });
  }

  // previa: o admin vê exatamente a janela da equipe (com o "Li" do obrigatório),
  // sem gravar leitura. Quem publica não recebe o próprio aviso no sininho.
  function mostrarJanela(c, { origem, previa } = {}) {
    fecharLeitura();
    document.getElementById('nt-destaque')?.classList.remove('on'); // o aviso flutuante do sininho já cumpriu o papel
    const pedeLi = previa
      ? !!c.obrigatorio && svc.temRecursosNovos()
      : c.obrigatorio && svc.temRecursosNovos() && !svc.foiLido(c.id) && c.status === 'published';
    const img = imagemReal(c.coverImageUrl);
    const ov = document.createElement('div');
    ov.id = 'cmv-ler';
    ov.className = 'cmv-ov' + (previa ? ' previa' : '');
    ov.innerHTML = `
      ${previa ? `<div class="cmv-aviso-previa">${ic('eye')}Prévia: é assim que a equipe vê${c.obrigatorio ? ' (abre sozinho ao entrar, até marcar "Li")' : ''}. Nada é gravado.</div>` : ''}
      <div class="cmv-dlg cmv-leitura" role="dialog" aria-modal="true" aria-labelledby="cmv-ler-t">
        ${img ? `<div class="cmv-capa"><img class="fundo" src="${esc(img)}" alt="" aria-hidden="true"><img class="frente" src="${esc(img)}" alt=""></div>` : ''}
        <button type="button" class="cmv-x ${img ? 'sobre' : ''}" data-ler="fechar" aria-label="Fechar">${ic('x')}</button>
        <div class="cmv-bd">
          <span class="cmv-tag">${origem === 'entrada' || previa ? 'Novo comunicado' : 'Comunicado'} · ${esc(dataBR(c.publishedAt || c.createdAt))}</span>
          <h2 id="cmv-ler-t">${esc(c.title)}</h2>
          <div class="cmv-texto">${esc(c.content || c.summary || '')}</div>
        </div>
        <footer class="cmv-ft">
          <small>${c.authorName ? 'Por ' + esc(c.authorName) : ''}</small>
          ${pedeLi ? `<button type="button" class="alm-btn pri" data-ler="li">${ic('check')}Li</button>` : ''}
        </footer>
      </div>`;
    document.body.appendChild(ov);
    const capa = ov.querySelector('.cmv-capa .frente');
    if (capa) { if (capa.complete) ajustarCapa(capa); else capa.addEventListener('load', () => ajustarCapa(capa), { once: true }); }
    document.body.classList.add('overflow-hidden');
    if (typeof state !== 'undefined') { state.dashComunicadoModalOpen = true; state.dashComunicadoModalId = c.id; }
    ov.addEventListener('click', async (e) => {
      if (e.target === ov && (!pedeLi || previa)) { fecharLeitura(); return; }
      const b = e.target.closest('[data-ler]');
      if (!b) return;
      if (previa) { fecharLeitura(); return; }
      if (b.dataset.ler === 'li') {
        await svc.marcarLido(c.id);
        marcarNoInicio(c.id);
        fecharLeitura();
        toast('Leitura confirmada');
        setTimeout(checarPendentes, 400);
      } else {
        if (pedeLi) pulados.add(c.id);
        fecharLeitura();
      }
    });
    icones();
    requestAnimationFrame(() => { ov.classList.add('on'); ov.querySelector('.cmv-x')?.focus(); });
    // comunicado comum: abrir já conta como lido
    if (!previa && !pedeLi && c.status === 'published') { svc.marcarLido(c.id); marcarNoInicio(c.id); }
  }

  const _abrirOld = window.openDashComunicadoModalById;
  window.openDashComunicadoModalById = function (encodedId) {
    if (!v2()) return _abrirOld && _abrirOld.apply(this, arguments);
    return abrirLeitura(decodeURIComponent(String(encodedId || '')));
  };

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const quem = document.getElementById('cmv-quem');
    if (quem) { quem.remove(); return; }
    const ler = document.getElementById('cmv-ler');
    if (ler) { if (ler.classList.contains('previa') || !ler.querySelector('[data-ler="li"]')) fecharLeitura(); return; }
    if (document.getElementById('cmv-ed') && !document.querySelector('#confirm-modal-overlay:not(.hidden)')) fecharEditor();
  });

  // ---------------------------------------------------------------- obrigatório ao entrar
  function checarPendentes() {
    if (!v2() || !state.currentUser || state.isAdmin || !svc.temRecursosNovos() || svc.isFallbackData()) return;
    if (document.getElementById('cmv-ler') || document.getElementById('cmv-ed')) return;
    const login = document.getElementById('login-screen');
    if (login && !login.classList.contains('hidden') && login.offsetParent !== null) return;
    const p = svc.listPublished().filter((c) => c.obrigatorio && !svc.foiLido(c.id) && !pulados.has(c.id));
    if (p.length) abrirLeitura(p[p.length - 1].id, 'entrada'); // o mais antigo primeiro
  }

  if (has('fetchComunicados')) {
    const _fetch = window.fetchComunicados;
    window.fetchComunicados = async function () {
      const r = await _fetch.apply(this, arguments);
      setTimeout(checarPendentes, 900);
      return r;
    };
  }

  // chegou comunicado com a plataforma aberta (notificacoes.js avisa)
  document.addEventListener('notif:nova', (e) => {
    const n = e.detail || {};
    if (n.tipo !== 'comunicado' || !has('fetchComunicados')) return;
    window.fetchComunicados();
  });

  window.comunicadosV2 = { abrir: abrirLeitura, checarPendentes };
})();

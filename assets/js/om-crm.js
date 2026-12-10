// ==========================================
// O&M — PERÍODO, FUNIL DE PROSPECÇÃO (CRM) E DESEMPENHO
// ------------------------------------------
// • window.omPeriodo: barra de período única do O&M (Central, Propostas, OS,
//   Relatórios, Funil e Desempenho). Fica guardada neste navegador.
// • Aba Funil: Contato → Em negociação → Fechado (Perdido no filtro). A ficha
//   registra o contato (WhatsApp, ligação, visita, e-mail) e o próximo retorno,
//   que o banco transforma em tarefa (ícone de tarefas do topo).
// • Aba Desempenho: números por responsável no período.
// Banco: om_crm_funil, om_crm_historico, om_crm_registrar, om_crm_mover,
// om_crm_novo, om_crm_responsaveis, om_crm_contagem, list_om_propostas.
// A proposta criada/aprovada move o cliente sozinha (trigger no banco).
// ==========================================

(function () {
  const has = (fn) => typeof window[fn] === 'function';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, x = '') => `<i data-lucide="${n}" ${x}></i>`;
  const icons = () => { if (window.lucide) window.lucide.createIcons(); };
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const toast = (m) => { if (has('showToast')) showToast(m); };
  const erroTx = (e) => (has('omFriendlyErr') ? omFriendlyErr(e) : ((e && e.message) || 'Não foi possível concluir.'));
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const ini = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const primeiro = (n) => String(n || '').trim().split(/\s+/)[0] || '';
  const setMeta = (key, title, sub) => { window.uiV2PageMeta = { key, title, sub }; if (window.uiV2Shell) window.uiV2Shell.refresh(); };

  // ---------- datas (sempre no fuso do aparelho) ----------
  const hoje0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const DIA = 864e5;
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const deYmd = (s) => { if (!s) return null; const [a, m, d] = String(s).slice(0, 10).split('-').map(Number); return a ? new Date(a, m - 1, d) : null; };
  const ddmm = (d) => (d ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '—');
  const diasAte = (d) => (d ? Math.round((d - hoje0()) / DIA) : null);

  // ==================== PERÍODO ====================
  // 10/12: só o Personalizado (os atalhos Hoje/7 dias/… saíram). Sem datas = sem filtro.
  let per = { k: 'tudo', de: '', ate: '' };
  try { const s = JSON.parse(localStorage.getItem('om_periodo') || 'null'); if (s && s.k === 'custom') per = Object.assign(per, s); } catch (_) {}
  const guardar = () => { try { localStorage.setItem('om_periodo', JSON.stringify(per)); } catch (_) {} };

  // [início, fim exclusivo, rótulo]; null = sem limite
  function faixa() {
    if (per.k !== 'custom') return [null, null, 'desde o início'];
    const a = deYmd(per.de), b = deYmd(per.ate);
    if (!a || !b) return [null, null, 'desde o início'];
    return [a, new Date(+b + DIA), `de ${ddmm(a)} a ${ddmm(b)}`];
  }
  function noPer(v) {
    const [a, b] = faixa();
    if (!a) return true;
    if (!v) return false;
    const d = v instanceof Date ? v : new Date(v);
    return !isNaN(d) && d >= a && d < b;
  }
  function barraHTML(nota, extra) {
    return `<div class="omc-per">
      <div class="v2-seg omc-perseg" role="group" aria-label="Período"><button class="${per.k === 'custom' ? 'on' : ''}" onclick="omPeriodo.set('${per.k === 'custom' ? 'tudo' : 'custom'}')" title="${per.k === 'custom' ? 'Tirar o filtro de datas' : 'Filtrar por datas'}">${ic('calendar-range')}<span>Personalizado</span></button></div>
      ${per.k === 'custom' ? `<div class="omc-datas"><input type="date" value="${esc(per.de)}" onchange="omPeriodo.data('de', this.value)" aria-label="De"><span>até</span><input type="date" value="${esc(per.ate)}" onchange="omPeriodo.data('ate', this.value)" aria-label="Até"><button class="omc-perlimpa" onclick="omPeriodo.set('tudo')" title="Tirar o filtro de datas" aria-label="Tirar o filtro de datas">${ic('x')}</button></div>` : ''}
      ${extra || ''}
      ${nota ? `<span class="omc-pernota">${nota}</span>` : ''}
    </div>`;
  }
  function redesenhar() { if (has('renderContent')) renderContent(); }
  window.omPeriodo = {
    faixa, noPer, barraHTML,
    rotulo: () => faixa()[2],
    filtrando: () => !!faixa()[0],
    set(k) {
      per.k = k;
      if (k === 'custom' && (!per.de || !per.ate)) {
        const h = hoje0();
        per.de = ymd(new Date(h.getFullYear(), h.getMonth(), 1)); per.ate = ymd(h);
      }
      guardar(); redesenhar();
    },
    data(campo, v) { per[campo] = v; if (per.de && per.ate && per.de > per.ate) return toast('A data inicial é depois da final.'); guardar(); redesenhar(); },
  };

  // ==================== RESPONSÁVEL (filtro comum do Funil, Central e Desempenho) ====================
  const respAtual = () => state.omResp || '';
  // vendedor escolhido vale para Central, Propostas, Funil e Desempenho (fica até trocar)
  window.omRespSet = (v) => {
    state.omResp = v || '';
    const box = document.getElementById('main-container');
    // repinta com o que já tem na tela, sem buscar de novo
    if (box && state.omActiveTab === 'desempenho' && desProps && box.querySelector('.omc-desemp')) return pintarDesempenho(box, desCont);
    if (box && state.omActiveTab === 'propostas' && window.uiV2Om && window.uiV2Om.propRepintar && window.uiV2Om.propRepintar()) return;
    redesenhar();
  };
  function respSelectHTML(lista) {
    const cur = respAtual();
    if (lista.length < 2 && !cur) return ''; // vendedor só vê o dele: filtro não serve
    return `<select class="v2-select ${cur ? 'on' : ''}" onchange="omRespSet(this.value)" data-titulo="Responsável" aria-label="Responsável">
      <option value="">Todos os responsáveis</option>${lista.map((r) => `<option value="${esc(r.id)}" ${r.id === cur ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select>`;
  }

  // ==================== DADOS ====================
  const ETAPAS = {
    contato: ['Contato', '#808284', 't-gray'],
    negociacao: ['Em negociação', '#FAA519', 't-orange'],
    fechado: ['Fechado', '#1FA971', 't-green'],
    perdido: ['Perdido', '#D14343', 't-red'],
  };
  const PST = { rascunho: ['Rascunho', 't-gray'], enviada: ['Enviada', 't-blue'], visualizada: ['Visualizada', 't-orange'], aprovada: ['Aprovada', 't-green'], recusada: ['Recusada', 't-red'], vencida: ['Vencida', 't-red'], cancelada: ['Cancelada', 't-gray'] };
  const TIPOS = [['whatsapp', 'WhatsApp', 'message-circle'], ['ligacao', 'Ligação', 'phone'], ['visita', 'Visita', 'map-pin'], ['email', 'E-mail', 'mail']];
  const TIPO_NOME = { whatsapp: 'WhatsApp', ligacao: 'Ligação', visita: 'Visita', email: 'E-mail', cadastro: 'Cadastro', proposta: 'Proposta', aceite: 'Aprovada', recusa: 'Recusada', etapa: 'Etapa', perdido: 'Perdido' };
  const TIPO_IC = { whatsapp: 'message-circle', ligacao: 'phone', visita: 'map-pin', email: 'mail', cadastro: 'user-plus', proposta: 'file-signature', aceite: 'trophy', recusa: 'x-circle', etapa: 'arrow-right-left', perdido: 'archive-x' };
  const ORIGENS = ['Cliente Ágil (já tem sistema)', 'Indicação', 'Instagram', 'Facebook', 'WhatsApp', 'Porta a porta', 'Google', 'Outro'];
  const ORIGEM_NOME = { manual: '', crm: 'Comercial', proposta: 'Proposta', antigo: 'Base antiga', whatsapp: 'WhatsApp', indicacao: 'Indicação', om: 'O&M' };

  let funil = null;        // linhas de om_crm_funil
  let funilBuscando = null;
  let resps = null;        // [{id, nome}]
  function buscarFunil(forcar) {
    if (funil && !forcar) return Promise.resolve(funil);
    if (funilBuscando) return funilBuscando;
    funilBuscando = supabaseClient.rpc('om_crm_funil').then(({ data, error }) => {
      if (error) throw error;
      funil = (data || []).map((c) => Object.assign(c, { _ret: deYmd(c.retorno), _em: c.etapa_em ? new Date(c.etapa_em) : null }));
      return funil;
    }).finally(() => { funilBuscando = null; });
    return funilBuscando;
  }
  function buscarResps() {
    if (resps) return Promise.resolve(resps);
    return supabaseClient.rpc('om_crm_responsaveis').then(({ data }) => (resps = data || []), () => (resps = []));
  }
  // lista do filtro: quem é responsável por algum cliente + quem a gestão pode escolher
  // extra: [{id, nome}] de quem aparece na tela (ex.: responsáveis das propostas)
  function respsDoFunil(extra) {
    const m = new Map();
    (resps || []).forEach((r) => m.set(r.id, r.nome));
    (funil || []).forEach((c) => { if (c.responsavel_id && !m.has(c.responsavel_id)) m.set(c.responsavel_id, c.responsavel || '—'); });
    (extra || []).forEach((r) => { if (r && r.id && !m.has(r.id)) m.set(r.id, r.nome || '—'); });
    return [...m].map(([id, nome]) => ({ id, nome })).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  }
  const aberto = (c) => c.etapa === 'contato' || c.etapa === 'negociacao';
  // retornos para a Central e o contador: atrasados + hoje, só de quem está em aberto
  function retornosHoje() {
    return (funil || []).filter((c) => aberto(c) && c._ret && diasAte(c._ret) <= 0 && (!respAtual() || c.responsavel_id === respAtual()))
      .sort((a, b) => a._ret - b._ret);
  }

  function retHTML(c) {
    if (!aberto(c)) return '';
    if (!c._ret) return `<div class="omc-ret none">${ic('alarm-clock-off')}Sem retorno marcado</div>`;
    const n = diasAte(c._ret);
    if (n < 0) return `<div class="omc-ret late">${ic('alarm-clock')}Retorno atrasado ${plural(-n, 'dia', 'dias')}</div>`;
    if (n === 0) return `<div class="omc-ret today">${ic('alarm-clock')}Retornar hoje</div>`;
    return `<div class="omc-ret fut">${ic('calendar')}Retornar ${n === 1 ? 'amanhã' : 'em ' + ddmm(c._ret)}</div>`;
  }
  const waLink = (tel) => { const d = String(tel || '').replace(/\D/g, ''); return d.length >= 10 ? `https://wa.me/${d.length <= 11 ? '55' + d : d}` : ''; };

  // ==================== ABA FUNIL ====================
  const F = { busca: '', perdidos: false };
  async function renderFunil(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'om-funil';
    setMeta('om:funil', 'Funil', funil ? '' : 'Carregando…');
    if (!funil) container.innerHTML = `<div class="v2-card v2-empty">Carregando o funil…</div>`;
    else pintarFunil(container);
    try { await Promise.all([buscarFunil(true), buscarResps()]); } catch (e) {
      if (state.omActiveTab !== 'funil') return;
      container.innerHTML = `<div class="v2-card v2-empty">${esc(erroTx(e))}<div style="margin-top:12px"><button class="v2-btn2" onclick="renderContent()">${ic('refresh-cw')}Tentar de novo</button></div></div>`;
      icons(); return;
    }
    if (state.environment !== 'om' || state.omActiveTab !== 'funil' || !document.body.contains(container)) return;
    pintarFunil(container);
  }

  function funilFiltrado() {
    const q = F.busca.trim().toLowerCase();
    const r = respAtual();
    return (funil || []).filter((c) => (!r || c.responsavel_id === r)
      && (!q || [c.nome, c.cidade, c.telefone].join(' ').toLowerCase().includes(q)));
  }
  function pintarFunil(container) {
    const base = funilFiltrado();
    // período vale para todas as colunas: data em que o cliente entrou na etapa atual
    // (Contato = cadastro, Em negociação = proposta, Fechado/Perdido = quando fechou/perdeu)
    const vis = base.filter((c) => c.etapa !== 'perdido' && noPer(c._em || c.criado_em));
    const perd = base.filter((c) => c.etapa === 'perdido' && noPer(c._em || c.criado_em));
    const abertos = vis.filter(aberto);
    const atras = abertos.filter((c) => c._ret && diasAte(c._ret) < 0).length;
    const hj = abertos.filter((c) => c._ret && diasAte(c._ret) === 0).length;
    setMeta('om:funil', 'Funil', `${plural(abertos.length, 'cliente em aberto', 'clientes em aberto')} · ${plural(hj, 'retorno hoje', 'retornos hoje')}${atras ? ` · ${plural(atras, 'atrasado', 'atrasados')}` : ''}`);

    const col = (k, lista, nota) => {
      const soma = lista.reduce((a, c) => a + Number((c.proposta || {}).valor || 0), 0);
      return `<div class="v2-col"><div class="v2-colh"><i class="dot" style="background:${ETAPAS[k][1]}"></i><b>${ETAPAS[k][0]}</b><em>${lista.length}</em><small>${soma ? brl(soma) : ''}</small></div>
        ${nota ? `<div class="omc-colnota">${nota}</div>` : ''}
        ${lista.length ? lista.map(cartao).join('') : `<div class="v2-drop">Nenhum cliente</div>`}</div>`;
    };
    // em aberto: retorno mais urgente primeiro, sem retorno por último
    const ordem = (a, b) => (a._ret ? +a._ret : 9e15) - (b._ret ? +b._ret : 9e15) || String(a.nome).localeCompare(String(b.nome), 'pt-BR');
    const quadro = F.perdidos
      ? `<div class="v2-kanban v2-kanban-solo">${col('perdido', perd.sort((a, b) => (b._em || 0) - (a._em || 0)), 'Perdidos ' + esc(window.omPeriodo.rotulo()))}</div>`
      : `<div class="v2-kanban">${col('contato', vis.filter((c) => c.etapa === 'contato').sort(ordem))}${col('negociacao', vis.filter((c) => c.etapa === 'negociacao').sort(ordem))}${col('fechado', vis.filter((c) => c.etapa === 'fechado').sort((a, b) => (b._em || 0) - (a._em || 0)), 'Fechados ' + esc(window.omPeriodo.rotulo()))}</div>`;

    container.innerHTML = `
      ${barraHTML('Cada coluna mostra quem entrou nela no período: Contato pelo cadastro, Em negociação pela proposta, Fechado e Perdido pelo dia em que fechou')}
      <div class="v2-toolbar">
        <label class="v2-sbox">${ic('search')}<input id="omc-busca" type="text" value="${esc(F.busca)}" oninput="omCrm.busca(this.value)" placeholder="Buscar por nome, cidade ou telefone" autocomplete="off"></label>
        ${respSelectHTML(respsDoFunil())}
        <button class="v2-btn2 ${F.perdidos ? 'omc-on' : ''}" onclick="omCrm.perdidos()">${ic(F.perdidos ? 'arrow-left' : 'archive-x')}${F.perdidos ? 'Voltar ao funil' : 'Perdidos · ' + perd.length}</button>
        <div class="v2-grow"></div>
        <button class="v2-btno" style="width:auto;height:44px" onclick="omCrm.novo()">${ic('user-plus')}Novo contato</button>
      </div>
      <div class="omc-quadro">${quadro}</div>`;
    icons();
  }
  function cartao(c) {
    const u = c.ultimo;
    const p = c.proposta;
    const wa = waLink(c.telefone);
    const ori = c.origem && (ORIGEM_NOME[c.origem] !== undefined ? ORIGEM_NOME[c.origem] : c.origem);
    return `<article class="v2-kcard omc-card" onclick="omCrm.abrir('${esc(c.id)}')">
      <div class="t"><div><b>${esc(c.nome)}</b><small>${esc([c.cidade, c.telefone].filter(Boolean).join(' · ') || '—')}</small></div>
        ${wa ? `<a class="v2-sq wa" href="${esc(wa)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" title="WhatsApp">${ic('message-circle')}</a>` : ''}</div>
      <div class="meta">${c.responsavel ? `<span>${ic('user')}${esc(primeiro(c.responsavel))}</span>` : ''}<span>${ic('message-square-text')}${plural(c.contatos || 0, 'contato', 'contatos')}</span>${ori ? `<span>${ic('tag')}${esc(ori)}</span>` : ''}</div>
      ${u ? `<div class="omc-last"><b>${ddmm(new Date(u.em))} · ${esc(TIPO_NOME[u.tipo] || u.tipo)}:</b> ${esc(u.texto || '')}</div>` : ''}
      ${retHTML(c)}
      <div class="f">${p ? `<b>${brl(p.valor)}</b><span class="v2-chip dot ${(PST[p.status] || PST.rascunho)[1]}">${esc(p.numero || '')} · ${(PST[p.status] || [p.status])[0]}</span>`
        : `<span class="none">Sem proposta</span>`}</div>
    </article>`;
  }

  // ==================== FICHA DO CLIENTE (gaveta) ====================
  const G = { id: null, hist: null, tipo: 'whatsapp', ret: '', perder: false, salvando: false };
  function garantirGaveta() {
    if (document.getElementById('omc-gaveta')) return;
    document.body.insertAdjacentHTML('beforeend', `<div class="omc-scrim" id="omc-scrim" onclick="omCrm.fechar()"></div>
      <aside class="v2s omc-gaveta" id="omc-gaveta" role="dialog" aria-label="Ficha do cliente O&M"></aside>
      <div class="v2s omc-modal" id="omc-modal" role="dialog" aria-label="Novo contato"></div>`);
  }
  async function abrir(id) {
    garantirGaveta();
    const c = (funil || []).find((x) => x.id === id);
    if (!c) { await buscarFunil(true).catch(() => null); }
    const cc = (funil || []).find((x) => x.id === id);
    if (!cc) return toast('Cliente não encontrado no funil.');
    // retorno sugerido: o que já está marcado, se ainda não passou; senão daqui a 2 dias
    const retOk = cc.retorno && String(cc.retorno).slice(0, 10) >= ymd(hoje0());
    Object.assign(G, { id, hist: null, tipo: 'whatsapp', ret: retOk ? String(cc.retorno).slice(0, 10) : ymd(new Date(+hoje0() + 2 * DIA)), perder: false, salvando: false });
    pintarGaveta();
    document.getElementById('omc-modal').classList.remove('on');
    document.getElementById('omc-gaveta').classList.add('on');
    document.getElementById('omc-scrim').classList.add('on');
    carregarHist();
  }
  async function carregarHist() {
    const id = G.id;
    const { data, error } = await supabaseClient.rpc('om_crm_historico', { p_cliente: id });
    if (G.id !== id) return;
    G.hist = error ? [] : (data || []);
    if (error) toast(erroTx(error));
    pintarGaveta();
  }
  function fechar() {
    ['omc-gaveta', 'omc-modal', 'omc-scrim'].forEach((i) => { const el = document.getElementById(i); if (el) el.classList.remove('on'); });
    G.id = null;
  }
  function pintarGaveta() {
    const el = document.getElementById('omc-gaveta');
    const c = (funil || []).find((x) => x.id === G.id);
    if (!el || !c) return;
    const fim = !aberto(c);
    const wa = waLink(c.telefone);
    const h0 = hoje0();
    const quick = [['Amanhã', 1], ['Em 3 dias', 3], ['1 semana', 7], ['15 dias', 15]];
    const ori = c.origem && (ORIGEM_NOME[c.origem] !== undefined ? ORIGEM_NOME[c.origem] : c.origem);
    const p = c.proposta;
    const caixa = fim
      ? `<div class="omc-box omc-fim ${c.etapa}">${ic(c.etapa === 'fechado' ? 'trophy' : 'archive-x')}<div><b>${c.etapa === 'fechado' ? 'Fechado' : 'Perdido'}${c._em ? ' em ' + ddmm(c._em) : ''}</b>${c.motivo ? `<small>${esc(c.motivo)}</small>` : ''}</div>
          <button class="v2-btn2" onclick="omCrm.mover('contato')">${ic('rotate-ccw')}Reabrir</button></div>`
      : G.perder
        ? `<div class="omc-box"><h4>${ic('archive-x')}Por que perdeu?</h4>
            <div class="omc-quick">${['Fechou com concorrente', 'Achou caro', 'Não respondeu mais', 'Não quer agora', 'Vendeu o imóvel'].map((m) => `<button onclick="omCrm.perdeu(${esc(JSON.stringify(m))})">${esc(m)}</button>`).join('')}</div>
            <div class="omc-fld" style="margin-top:10px"><input id="omc-motivo" type="text" placeholder="Outro motivo" maxlength="200"></div>
            <div class="omc-acts"><button class="v2-btn2" onclick="omCrm.perderCancelar()">Voltar</button><button class="omc-btnr" onclick="omCrm.perdeu()">${ic('archive-x')}Marcar como perdido</button></div></div>`
        : `<div class="omc-box"><h4>${ic('message-square-plus')}Registrar contato</h4>
            <div class="omc-tipos">${TIPOS.map(([k, l, i]) => `<button class="${G.tipo === k ? 'on' : ''}" onclick="omCrm.tipo('${k}')">${ic(i)}${l}</button>`).join('')}</div>
            <div class="omc-fld"><label for="omc-obs">O que foi conversado</label><textarea id="omc-obs" rows="3" placeholder="Ex.: vai falar com o sócio e me retorna na sexta" oninput="omCrm.limparErro()"></textarea><div class="omc-err" id="omc-err"></div></div>
            <div class="omc-fld"><label for="omc-ret">Próximo retorno (vira tarefa)</label>
              <div class="omc-quick">${quick.map(([l, n]) => { const v = ymd(new Date(+h0 + n * DIA)); return `<button class="${G.ret === v ? 'on' : ''}" onclick="omCrm.ret('${v}')">${l}</button>`; }).join('')}
                <input type="date" id="omc-ret" value="${esc(G.ret)}" onchange="omCrm.ret(this.value)"></div>
              <button class="omc-link" onclick="omCrm.ret('')">${G.ret ? 'Não marcar retorno' : 'Sem retorno marcado'}</button></div>
            <div class="omc-acts">
              <button class="v2-btnp" onclick="omCrm.salvar()" ${G.salvando ? 'disabled' : ''}>${ic('check')}${G.salvando ? 'Salvando…' : 'Salvar contato'}</button>
              ${c.etapa === 'contato' ? `<button class="v2-btn2" onclick="omCrm.proposta()">${ic('file-plus-2')}Criar proposta O&amp;M</button>` : ''}
              <span class="v2-grow"></span>
              <button class="omc-btnr" onclick="omCrm.perder()">${ic('archive-x')}Perdido</button></div></div>
          <div class="omc-box omc-retbox">${retHTML(c)}<small>${c._ret ? 'Está no ícone de tarefas do topo e em "Retornos de hoje" na Central.' : 'Marque um retorno para não esquecer este cliente.'}</small></div>`;

    el.innerHTML = `
      <div class="omc-gh">
        <i class="v2-ini omc-gini">${esc(ini(c.nome))}</i>
        <div class="omc-gtx"><h2>${esc(c.nome)}</h2><small>${esc([c.cidade, c.telefone, ori].filter(Boolean).join(' · '))}</small>
          <div class="omc-grow">
            <select class="v2-select" onchange="omCrm.mover(this.value)" aria-label="Etapa" data-titulo="Etapa">${Object.keys(ETAPAS).map((k) => `<option value="${k}" ${k === c.etapa ? 'selected' : ''}>${ETAPAS[k][0]}</option>`).join('')}</select>
            ${c.responsavel ? `<span class="v2-chip t-gray">${ic('user')}${esc(c.responsavel)}</span>` : ''}</div></div>
        ${wa ? `<a class="v2-sq wa" href="${esc(wa)}" target="_blank" rel="noopener noreferrer" title="WhatsApp">${ic('message-circle')}</a>` : ''}
        <button class="v2-sq" onclick="omCrm.fechar()" title="Fechar" aria-label="Fechar">${ic('x')}</button>
      </div>
      <div class="omc-gb">
        ${caixa}
        ${p ? `<div class="omc-box"><h4>${ic('file-signature')}Proposta</h4>
          <div class="v2-lst click" onclick="omCrm.verProposta('${esc(p.id)}')"><div class="tx"><b>${esc(p.numero || 'Proposta')} · ${brl(p.valor)}</b><small>Proposta criada move o cliente para Em negociação; aprovada, para Fechado</small></div><span class="v2-chip dot ${(PST[p.status] || PST.rascunho)[1]}">${(PST[p.status] || [p.status])[0]}</span></div></div>` : ''}
        <div><h4 class="omc-h4">O que foi feito</h4>
          ${G.hist == null ? '<div class="v2-empty">Carregando…</div>' : G.hist.length ? `<div class="omc-tl">${G.hist.map((h) => `<div class="omc-tli"><i>${ic(TIPO_IC[h.tipo] || 'dot')}</i><div><small>${new Date(h.em).toLocaleDateString('pt-BR')} · ${esc(TIPO_NOME[h.tipo] || h.tipo)}${h.quem ? ' · ' + esc(h.quem) : ''}</small><p>${esc(h.texto || '')}</p></div></div>`).join('')}</div>` : '<div class="v2-empty">Nada registrado ainda.</div>'}
        </div>
      </div>`;
    icons();
  }
  async function depoisDeMudar(msg) {
    try { await buscarFunil(true); } catch (_) {}
    if (G.id) { pintarGaveta(); carregarHist(); }
    const box = document.getElementById('main-container');
    if (box && state.environment === 'om' && state.omActiveTab === 'funil') pintarFunil(box);
    if (msg) toast(msg);
  }
  async function salvar() {
    const c = (funil || []).find((x) => x.id === G.id);
    const obs = document.getElementById('omc-obs');
    const txt = obs ? obs.value.trim() : '';
    if (!txt) { const e = document.getElementById('omc-err'); if (e) e.textContent = 'Escreva o que foi conversado'; if (obs) obs.focus(); return; }
    if (G.salvando) return;
    G.salvando = true; pintarGavetaMantendo(txt);
    const { error } = await supabaseClient.rpc('om_crm_registrar', { p_cliente: G.id, p_tipo: G.tipo, p_texto: txt, p_retorno: G.ret || null });
    G.salvando = false;
    if (error) { pintarGavetaMantendo(txt); return toast(erroTx(error)); }
    await depoisDeMudar(G.ret ? `Contato salvo · tarefa "Retornar para ${c ? c.nome : 'cliente'}" em ${ddmm(deYmd(G.ret))}` : 'Contato salvo');
  }
  // redesenha a gaveta sem perder o texto digitado
  function pintarGavetaMantendo(txt) {
    pintarGaveta();
    const o = document.getElementById('omc-obs'); if (o && txt != null) o.value = txt;
  }
  async function mover(etapa) {
    const c = (funil || []).find((x) => x.id === G.id);
    if (!c || etapa === c.etapa) return;
    if (etapa === 'perdido') { G.perder = true; return pintarGaveta(); }
    const { error } = await supabaseClient.rpc('om_crm_mover', { p_cliente: G.id, p_etapa: etapa, p_motivo: null });
    if (error) { pintarGaveta(); return toast(erroTx(error)); }
    await depoisDeMudar(`${c.nome}: ${ETAPAS[c.etapa][0]} → ${ETAPAS[etapa][0]}`);
  }
  async function perdeu(motivo) {
    const c = (funil || []).find((x) => x.id === G.id);
    const m = (motivo || (document.getElementById('omc-motivo') || {}).value || '').trim();
    if (!m) return toast('Escolha ou escreva o motivo.');
    const { error } = await supabaseClient.rpc('om_crm_mover', { p_cliente: G.id, p_etapa: 'perdido', p_motivo: m });
    if (error) return toast(erroTx(error));
    G.perder = false;
    await depoisDeMudar(`${c ? c.nome : 'Cliente'} foi para Perdidos`);
  }

  // ==================== NOVO CONTATO ====================
  const N = { dup: null, salvando: false };
  async function novo() {
    garantirGaveta();
    fechar();
    N.dup = null; N.salvando = false;
    await buscarResps();
    const gestao = state.isAdmin || state.isGestor || state.isCoordenador;
    const meu = state.currentUser && state.currentUser.id;
    const lista = gestao ? resps : (resps || []).filter((r) => r.id === meu);
    const el = document.getElementById('omc-modal');
    el.innerHTML = `
      <div class="v2-ch omc-mh"><div><h3>Novo contato</h3><small>Entra no funil em "Contato"</small></div><button class="v2-sq" onclick="omCrm.fechar()" aria-label="Fechar">${ic('x')}</button></div>
      <div class="omc-fld"><label for="omc-n-nome">Nome do cliente ou empresa</label><input id="omc-n-nome" type="text" maxlength="120" placeholder="Condomínio Morada do Sol" oninput="omCrm.limparErro('n')"></div>
      <div class="omc-g2">
        <div class="omc-fld"><label for="omc-n-tel">WhatsApp</label><input id="omc-n-tel" type="tel" inputmode="tel" placeholder="(12) 99999-0000" oninput="omCrm.limparErro('n')"></div>
        <div class="omc-fld"><label for="omc-n-cid">Cidade</label><input id="omc-n-cid" type="text" maxlength="80" placeholder="Caraguatatuba" oninput="omCrm.limparErro('n')"></div>
      </div>
      <div class="omc-g2">
        <div class="omc-fld"><label for="omc-n-ori">Como chegou</label><select id="omc-n-ori">${ORIGENS.map((o) => `<option>${esc(o)}</option>`).join('')}</select></div>
        <div class="omc-fld"><label for="omc-n-resp">Responsável</label><select id="omc-n-resp" ${gestao ? '' : 'disabled'}>${(lista && lista.length ? lista : [{ id: meu || '', nome: 'Eu' }]).map((r) => `<option value="${esc(r.id)}" ${r.id === (respAtual() || meu) ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select></div>
      </div>
      <div class="omc-fld"><label for="omc-n-obs">Primeira anotação</label><textarea id="omc-n-obs" rows="3" placeholder="Ex.: viu nosso post, quer limpeza antes do verão"></textarea></div>
      <div class="omc-fld"><label for="omc-n-ret">Primeiro retorno (vira tarefa)</label><input id="omc-n-ret" type="date" value="${ymd(new Date(+hoje0() + DIA))}"></div>
      <div class="omc-err" id="omc-n-err"></div>
      <div class="omc-acts" style="justify-content:flex-end"><button class="v2-btno" style="width:auto;height:44px" id="omc-n-ok" onclick="omCrm.criar()">${ic('user-plus')}Criar contato</button></div>`;
    el.classList.add('on');
    document.getElementById('omc-scrim').classList.add('on');
    icons();
    setTimeout(() => { const i = document.getElementById('omc-n-nome'); if (i) i.focus(); }, 60);
  }
  const val = (id) => ((document.getElementById(id) || {}).value || '').trim();
  async function criar(existente) {
    const err = (m) => { const e = document.getElementById('omc-n-err'); if (e) e.innerHTML = m; };
    const nome = val('omc-n-nome'), tel = val('omc-n-tel'), cid = val('omc-n-cid');
    if (!existente) {
      if (!nome) return err('Escreva o nome do cliente.');
      if (tel.replace(/\D/g, '').length < 10) return err('WhatsApp com DDD, ex.: (12) 99999-0000.');
      if (!cid) return err('Escreva a cidade.');
    }
    if (N.salvando) return;
    N.salvando = true;
    const btn = document.getElementById('omc-n-ok'); if (btn) btn.disabled = true;
    try {
      if (!existente) {
        // mesmo WhatsApp já cadastrado? (mesma checagem do cadastro de cliente)
        const { data: dup } = await supabaseClient.rpc('check_cliente_telefone', { p_telefone: tel });
        if (dup && dup.existe) {
          const noFunil = dup.cliente_id && (funil || []).find((c) => c.id === dup.cliente_id);
          if (noFunil) return err(`Esse WhatsApp já está no funil: <b>${esc(noFunil.nome)}</b>. <button class="omc-link" onclick="omCrm.abrir('${esc(noFunil.id)}')">Abrir</button>`);
          if (dup.cliente_id) return err(`Esse WhatsApp já é do cliente <b>${esc(dup.nome || '')}</b>. <button class="omc-link" onclick="omCrm.criar('${esc(dup.cliente_id)}')">Colocar ele no funil</button>`);
          return err('Esse WhatsApp já é de um cliente de outro vendedor.');
        }
      }
      const { data: id, error } = await supabaseClient.rpc('om_crm_novo', {
        p_nome: nome || null, p_telefone: tel || null, p_cidade: cid || null, p_origem: val('omc-n-ori') || null,
        p_responsavel: val('omc-n-resp') || null, p_texto: val('omc-n-obs') || null, p_retorno: val('omc-n-ret') || null,
        p_cliente_existente: existente || null,
      });
      if (error) return err(esc(erroTx(error)));
      fechar();
      if (state.omActiveTab !== 'funil' && has('setTab')) setTab('funil');
      await depoisDeMudar('Contato criado no funil');
      if (id) abrir(id);
    } finally {
      N.salvando = false;
      const b = document.getElementById('omc-n-ok'); if (b) b.disabled = false;
    }
  }

  // ==================== ABA DESEMPENHO ====================
  let desProps = null;
  let desCont = [];
  async function renderDesempenho(container) {
    container.className = 'v2s';
    document.body.dataset.v2screen = 'om-desempenho';
    setMeta('om:desempenho', 'Desempenho', 'Carregando…');
    container.innerHTML = `<div class="v2-card v2-empty">Carregando os números…</div>`;
    const [a, b] = faixa();
    const ini0 = a ? ymd(a) : '2000-01-01', fim0 = b ? ymd(new Date(+b - DIA)) : '2100-01-01';
    let cont = [];
    try {
      const [p, k] = await Promise.all([
        supabaseClient.rpc('list_om_propostas'),
        supabaseClient.rpc('om_crm_contagem', { p_ini: ini0, p_fim: fim0 }),
        buscarFunil(true), buscarResps(),
      ]);
      if (p.error) throw p.error;
      desProps = p.data || [];
      cont = (k && k.data) || [];
    } catch (e) {
      if (state.omActiveTab !== 'desempenho') return;
      setMeta('om:desempenho', 'Desempenho', '');
      container.innerHTML = `<div class="v2-card v2-empty">${esc(erroTx(e))}</div>`;
      return;
    }
    if (state.environment !== 'om' || state.omActiveTab !== 'desempenho' || !document.body.contains(container)) return;
    desCont = cont;
    pintarDesempenho(container, cont);
  }
  function pintarDesempenho(container, cont) {
    const h0 = hoje0();
    const props = (desProps || []).filter((p) => noPer(p.created_at));
    const pessoas = new Map();
    const pessoa = (id, nome) => { const k = id || 'sem'; if (!pessoas.has(k)) pessoas.set(k, { id: k, nome: nome || 'Sem responsável', ct: 0, n: 0, ap: 0, v: 0, parada: 0, atras: 0 }); const o = pessoas.get(k); if (nome && o.nome === 'Sem responsável') o.nome = nome; return o; };
    cont.forEach((c) => { pessoa(c.usuario_id, c.nome).ct += Number(c.contatos) || 0; });
    const parada = (p) => p.status === 'visualizada' && p.visualizada_em && (h0 - new Date(p.visualizada_em)) / DIA > 7;
    props.forEach((p) => {
      const o = pessoa(p.responsavel_id, p.responsavel);
      o.n++;
      if (p.status === 'aprovada') { o.ap++; o.v += Number(p.valor_final) || 0; }
      if (parada(p)) o.parada++;
    });
    (funil || []).forEach((c) => { if (aberto(c) && c._ret && diasAte(c._ret) < 0 && c.responsavel_id) { const o = pessoas.get(c.responsavel_id); if (o) o.atras++; } });
    const linhas = [...pessoas.values()].filter((l) => l.n || l.ct).sort((a, b) => b.v - a.v || b.n - a.n);
    const sel = respAtual() && linhas.find((l) => l.id === respAtual());
    const foco = sel || linhas.reduce((t, l) => ({ ct: t.ct + l.ct, n: t.n + l.n, ap: t.ap + l.ap, v: t.v + l.v }), { ct: 0, n: 0, ap: 0, v: 0 });
    const mx = Math.max(1, ...linhas.map((l) => l.v));
    const rot = faixa()[2];
    setMeta('om:desempenho', 'Desempenho', `Quem faz o quê no O&M · ${rot}`);

    const kpi = (l, v, i, cor, f) => `<div class="v2-card v2-kpi" style="cursor:default"><div class="h"><span>${l}</span><div class="ic" style="background:${cor}1F;color:${cor}">${ic(i)}</div></div><div class="v">${v}</div><div class="foot"><span>${f}</span></div></div>`;
    const cob = (desProps || []).filter((p) => parada(p) && (!respAtual() || p.responsavel_id === respAtual()))
      .sort((a, b) => new Date(a.visualizada_em) - new Date(b.visualizada_em));
    const fun = (k) => (funil || []).filter((c) => c.etapa === k && (!respAtual() || c.responsavel_id === respAtual())).length;

    const respSel = respSelectHTML(respsDoFunil([
      ...(desProps || []).map((p) => ({ id: p.responsavel_id, nome: p.responsavel })),
      ...(cont || []).map((c) => ({ id: c.usuario_id, nome: c.nome })),
    ]));
    container.innerHTML = `
      ${barraHTML('', respSel)}
      <i class="omc-desemp" hidden></i>
      <div class="v2-kpis crd-kpis">
        ${kpi(sel ? 'Contatos de ' + esc(primeiro(sel.nome)) : 'Contatos registrados', foco.ct, 'message-square-text', '#008FD4', 'WhatsApp, ligação, visita e e-mail')}
        ${kpi('Propostas feitas', foco.n, 'file-signature', '#808284', esc(rot))}
        ${kpi('Aprovadas', foco.ap, 'circle-check', '#1FA971', foco.n ? Math.round((foco.ap / foco.n) * 100) + '% das feitas no período' : '—')}
        ${kpi('Valor fechado', brl(foco.v), 'wallet', '#FAA519', foco.ap ? 'ticket médio ' + brl(foco.v / foco.ap) : '—')}
      </div>
      <div class="v2-card">
        <div class="v2-ch"><div><h3>Por responsável</h3><small><span class="hide-m">Clique numa pessoa para ver só os números dela</span><span class="show-m">Toque numa pessoa para ver só os números dela</span></small></div>${respAtual() ? `<button class="v2-btn2" onclick="omRespSet('')">${ic('x')}Ver todos</button>` : ''}</div>
        ${linhas.length ? `<div class="crd-mlist">${linhas.map((l) => `<div class="crd-mcard ${respAtual() === l.id ? 'on' : ''}" onclick="omRespSet('${respAtual() === l.id ? '' : esc(l.id)}')">
            <div class="crd-mtop"><i class="v2-ini round">${esc(ini(l.nome))}</i><div class="crd-nm"><b>${esc(l.nome)}</b></div><div class="crd-mval"><b>${brl(l.v)}</b><small>${plural(l.ap, 'aprovada', 'aprovadas')}</small></div></div>
            <div class="crd-mgrid">
              <div class="crd-mst"><small>Contatos</small><b>${l.ct}</b></div><div class="crd-mst"><small>Propostas</small><b>${l.n}</b></div><div class="crd-mst"><small>Conversão</small><b>${l.n ? Math.round((l.ap / l.n) * 100) + '%' : '—'}</b></div>
            </div>
            ${l.parada || l.atras ? `<div class="crd-mfoot">${[l.parada ? plural(l.parada, 'proposta sem resposta', 'propostas sem resposta') : '', l.atras ? `<span class="omc-red">${plural(l.atras, 'retorno atrasado', 'retornos atrasados')}</span>` : ''].filter(Boolean).join(' · ')}</div>` : ''}
          </div>`).join('')}</div><div class="v2-tscroll crd-tabwrap"><table class="v2-table omc-tab"><thead><tr><th>Responsável</th><th class="num">Contatos</th><th class="num">Propostas</th><th class="num">Aprovadas</th><th class="num">Conversão</th><th>Valor fechado</th><th class="num hide-m" title="Cliente abriu a proposta há mais de 7 dias e não respondeu">Sem resposta</th><th class="num hide-m" title="Retornos do funil vencidos">Atrasados</th></tr></thead><tbody>
          ${linhas.map((l) => `<tr class="${respAtual() === l.id ? 'omc-sel' : ''}" onclick="omRespSet('${respAtual() === l.id ? '' : esc(l.id)}')">
            <td><div class="v2-who"><i class="v2-ini round">${esc(ini(l.nome))}</i>${esc(l.nome)}</div></td>
            <td class="num">${l.ct}</td><td class="num">${l.n}</td><td class="num">${l.ap}</td><td class="num">${l.n ? Math.round((l.ap / l.n) * 100) + '%' : '—'}</td>
            <td><div class="omc-barv"><div class="omc-bar"><i style="width:${(l.v / mx) * 100}%"></i></div><b>${brl(l.v)}</b></div></td>
            <td class="num hide-m">${l.parada || '—'}</td><td class="num hide-m ${l.atras ? 'omc-red' : ''}">${l.atras || '—'}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="v2-empty">Ninguém registrou contato nem fez proposta nesse período.</div>'}
        <p class="omc-pnota">Contatos contam a partir de 08/12/2026, quando o funil entrou no ar.</p>
      </div>
      <div class="v2-row">
        <div class="v2-card"><div class="v2-ch"><div><h3>Funil ${sel ? 'de ' + esc(primeiro(sel.nome)) : 'da equipe'}</h3><small>Clientes em cada etapa agora</small></div><button class="v2-btn2" onclick="setTab('funil')">Abrir funil${ic('arrow-right')}</button></div>
          ${Object.keys(ETAPAS).map((k) => `<div class="v2-lst"><i class="v2-ini" style="background:${ETAPAS[k][1]}22;color:${ETAPAS[k][1]}">${ic('circle-dot')}</i><div class="tx"><b>${ETAPAS[k][0]}</b></div><b class="omc-big">${fun(k)}</b></div>`).join('')}</div>
        <div class="v2-card"><div class="v2-ch"><div><h3>Cobrar retorno</h3><small>Cliente abriu a proposta há mais de 7 dias e não respondeu</small></div><span class="v2-chip t-orange">${cob.length}</span></div>
          ${cob.length ? cob.slice(0, 8).map((p) => `<div class="v2-lst click" onclick="omCrm.verProposta('${esc(p.id)}')"><i class="v2-ini">${ic('eye')}</i><div class="tx"><b>${esc(p.cliente || '—')}</b><small>${esc(p.numero || '')} · ${brl(p.valor_final)} · aberta há ${Math.round((h0 - new Date(p.visualizada_em)) / DIA)} dias${respAtual() ? '' : ' · ' + esc(primeiro(p.responsavel))}</small></div>${ic('chevron-right')}</div>`).join('')
            + (cob.length > 8 ? `<div class="omc-pnota">+ ${plural(cob.length - 8, 'proposta', 'propostas')} na aba Propostas (filtro Visualizadas)</div>` : '')
            : '<div class="v2-empty">Nenhuma proposta parada. Tudo respondido.</div>'}</div>
      </div>`;
    icons();
  }

  // ==================== CENTRAL: retornos de hoje ====================
  function retornosCardHTML() {
    const t = retornosHoje();
    return `<div class="v2-card"><div class="v2-ch"><div><h3>Retornos de hoje</h3><small>${t.length ? 'Atrasados primeiro · vêm do funil' : 'Do funil de prospecção'}</small></div><button class="v2-btn2" onclick="setTab('funil')">Funil${ic('arrow-right')}</button></div>
      ${t.length ? t.slice(0, 6).map((c) => `<div class="v2-lst click" onclick="omCrm.abrir('${esc(c.id)}')"><i class="v2-ini">${esc(ini(c.nome))}</i><div class="tx"><b>${esc(c.nome)}</b><small>${esc((c.ultimo && c.ultimo.texto) || c.cidade || '')}</small></div><span class="v2-chip dot ${diasAte(c._ret) < 0 ? 't-red' : 't-orange'}">${diasAte(c._ret) < 0 ? 'Atrasado' : 'Hoje'}</span></div>`).join('')
        + (t.length > 6 ? `<div class="omc-pnota">+ ${plural(t.length - 6, 'retorno', 'retornos')} no funil</div>` : '')
        : '<div class="v2-empty">Nenhum retorno para hoje.</div>'}</div>`;
  }

  window.renderOMFunil = renderFunil;
  window.renderOMDesempenho = renderDesempenho;
  window.omCrm = {
    abrir, fechar, novo, criar, salvar, mover, perdeu,
    busca(v) { F.busca = v; clearTimeout(this._t); this._t = setTimeout(() => { const box = document.getElementById('main-container'); if (!box || state.omActiveTab !== 'funil') return; const pos = (document.getElementById('omc-busca') || {}).selectionStart; pintarFunil(box); const i = document.getElementById('omc-busca'); if (i) { i.focus(); if (pos != null) i.setSelectionRange(pos, pos); } }, 200); },
    perdidos() { F.perdidos = !F.perdidos; const box = document.getElementById('main-container'); if (box) pintarFunil(box); },
    tipo(k) { G.tipo = k; const t = (document.getElementById('omc-obs') || {}).value; pintarGavetaMantendo(t); },
    ret(v) { G.ret = v || ''; const t = (document.getElementById('omc-obs') || {}).value; pintarGavetaMantendo(t); },
    perder() { G.perder = true; pintarGaveta(); },
    perderCancelar() { G.perder = false; pintarGaveta(); },
    limparErro(q) { const e = document.getElementById(q === 'n' ? 'omc-n-err' : 'omc-err'); if (e) e.textContent = ''; },
    proposta() {
      const c = (funil || []).find((x) => x.id === G.id); if (!c) return;
      fechar();
      if (has('omOpenCreateProposta')) omOpenCreateProposta({ clienteId: c.id, clienteNome: c.nome, clienteCidade: c.cidade });
    },
    verProposta(id) { fechar(); if (has('omOpenPropostaDetail')) omOpenPropostaDetail(id); },
    // Central (ui-v2-om.js)
    retornosCardHTML, retornosHoje,
    buscarFunil: () => Promise.all([buscarFunil(true), buscarResps()]).then(() => funil, () => funil || []),
    respSelectHTML: (extra) => respSelectHTML(respsDoFunil(extra)),
    temFunil: () => !!funil,
    invalidar() { funil = null; },
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.querySelector('#omc-gaveta.on, #omc-modal.on')) fechar(); });
})();

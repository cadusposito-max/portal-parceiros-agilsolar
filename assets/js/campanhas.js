// ==========================================
// CAMPANHAS — promoção com data para acabar
// ------------------------------------------
// Tabela public.campanhas (migration 20261110150000_campanhas). Cada campanha
// tem kits próprios (produtos.linha = campanhas.linha, preço pela importação
// de sempre), um selo na proposta online e validade até o fim.
//
//  • Campanhas.ativa     → a campanha no ar para o usuário (RPC campanha_ativa).
//    O orçamento mostra o botão dela no seletor e abre nela; quando acaba,
//    some sozinha (o banco também recusa proposta fora do prazo).
//  • renderAdminCampanhas → Configurações › Campanhas (só admin): lista,
//    editor e prévia ao vivo. Nada vai ao ar sem o admin publicar.
//
// Sem a migration (tabela inexistente) tudo fica desligado e a tela avisa.
// ==========================================

(function () {
  const esc = (s) => (typeof escapeHTML === 'function' ? escapeHTML(String(s ?? '')) : String(s ?? ''));
  const toast = (m) => { if (typeof showToast === 'function') showToast(m); };
  const dois = (n) => String(n).padStart(2, '0');

  // fundo, fundo 2, texto, destaque, texto no destaque, quadradinho, quadradinho (cartão branco), borda, partícula
  const CORES = {
    preto:   { nome: 'Preto',     c: '#141210', c2: '#1D1A16', ink: '#fff',    ac: '#FAA519', acink: '#2A1A00', tile: 'rgba(255,255,255,.08)', tileb: '#FFF3DC', brd: '#FAA519', part: '#FAA519' },
    feirao:  { nome: 'Feirão',    c: '#1A0D07', c2: '#3B1C0B', ink: '#fff',    ac: '#FF9A12', acink: '#2A1000', tile: 'rgba(255,255,255,.08)', tileb: '#FFF0DC', brd: '#FF8A0F', part: '#FF8A0F' },
    azul:    { nome: 'Azul Ágil', c: '#0072AA', c2: '#008FD4', ink: '#fff',    ac: '#FAA519', acink: '#2A1A00', tile: 'rgba(255,255,255,.14)', tileb: '#E5F3FB', brd: '#008FD4', part: '#FFD58A' },
    laranja: { nome: 'Laranja',   c: '#F59B0B', c2: '#FAA519', ink: '#2A1A00', ac: '#2A1A00', acink: '#FAA519', tile: 'rgba(0,0,0,.09)',       tileb: '#FFF3DC', brd: '#FAA519', part: '#FFFFFF' },
    verde:   { nome: 'Verde',     c: '#127A51', c2: '#1FA971', ink: '#fff',    ac: '#FFE08A', acink: '#0B3D28', tile: 'rgba(255,255,255,.14)', tileb: '#E3F6EE', brd: '#1FA971', part: '#FFE08A' },
  };
  // cores que têm a proposta inteira no tema (proposta.html · cp-tema; Feirão = Black com toque de feirão)
  const COM_TEMA = ['preto', 'feirao'];
  const temTema = (cor) => COM_TEMA.includes(cor);
  const PERFIS = [['matriz', 'Matriz'], ['franqueado', 'Franqueados'], ['parceiro', 'Parceiros']];

  function vars(cor) {
    const c = CORES[cor] || CORES.preto;
    return `--cp-c:${c.c};--cp-c2:${c.c2};--cp-ink:${c.ink};--cp-ac:${c.ac};--cp-acink:${c.acink};--cp-tile:${c.tile};--cp-tileb:${c.tileb};--cp-brd:${c.brd};--cp-part:${c.part}`;
  }
  const ms = (iso) => new Date(iso).getTime();
  function dataCurta(iso) { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); }
  function dataHora(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${dataCurta(iso)} às ${dois(d.getHours())}h${dois(d.getMinutes())}`;
  }
  function restam(fimIso) {
    const s = Math.max(0, Math.floor((ms(fimIso) - Date.now()) / 1000));
    return { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60, total: s };
  }

  // ---------- campanha no ar ----------
  const Campanhas = {
    ativa: null,
    lista: [],          // todas (só admin carrega): rótulo dos kits e importação
    semTabela: false,

    async carregarAtiva() {
      if (typeof supabaseClient === 'undefined' || !state.currentUser) return null;
      try {
        const { data, error } = await supabaseClient.rpc('campanha_ativa');
        if (error) throw error;
        this.ativa = (Array.isArray(data) ? data[0] : data) || null;
      } catch (err) {
        // sem a migration: tudo desligado, em silêncio
        this.ativa = null;
        if (!/campanha_ativa|does not exist|schema cache/i.test(String(err?.message || ''))) console.warn('[campanhas] Falha ao ler a campanha no ar.', err);
      }
      return this.ativa;
    },

    async carregarLista() {
      if (typeof supabaseClient === 'undefined' || !state.isAdmin) return [];
      try {
        const { data, error } = await supabaseClient.from('campanhas').select('*').order('inicio', { ascending: false });
        if (error) throw error;
        this.lista = data || [];
        this.semTabela = false;
      } catch (err) {
        this.lista = [];
        this.semTabela = /campanhas|does not exist|schema cache/i.test(String(err?.message || ''));
        if (!this.semTabela) console.warn('[campanhas] Falha ao ler as campanhas.', err);
      }
      return this.lista;
    },

    // carrega as duas (a lista só para admin)
    carregar() { return Promise.all([this.carregarAtiva(), this.carregarLista()]); },

    // no ar AGORA (confere o relógio: a campanha pode ter acabado com a tela aberta)
    noAr() {
      const c = this.ativa;
      if (!c || !c.publicada) return null;
      const t = Date.now();
      return t >= ms(c.inicio) && t <= ms(c.fim) ? c : null;
    },
    daLinha(linha) { const c = this.noAr(); return c && linha && c.linha === linha ? c : null; },

    // ---------- campanha por DESCONTO (09/12) ----------
    // Em vez de cópias dos kits, a campanha é uma regra sobre o catálogo: o preço
    // normal da unidade com o desconto geral (ou a exceção do kit). A cotação ao
    // vivo (Belenus) entra com o desconto geral. O banco confere tudo de novo
    // (tg_propostas_conferir_insert · private.campanha_preco): a conta aqui é a mesma.
    ehDesconto(c) { return Boolean(c && c.modo === 'desconto'); },
    descontoNoAr() { const c = this.noAr(); return this.ehDesconto(c) ? c : null; },
    // distribuidoras = null → todas
    distOk(c, distId) {
      if (!this.ehDesconto(c)) return false;
      return !Array.isArray(c.distribuidoras) || c.distribuidoras.some((d) => String(d) === String(distId || ''));
    },
    kitOk(c, k) {
      if (!this.ehDesconto(c) || !k || (k.linha || 'catalogo') !== 'catalogo' || !this.distOk(c, k.distribuidora_id)) return false;
      if (c.kits_escopo !== 'escolhidos') return true;
      if (!c._ids || c._idsDe !== c.kits_ids) { c._ids = new Set((c.kits_ids || []).map(String)); c._idsDe = c.kits_ids; }
      return c._ids.has(String(k.id));
    },
    excecao(c, produtoId) {
      if (!produtoId || !Array.isArray(c?.excecoes)) return null;
      return c.excecoes.find((e) => String(e.produto_id) === String(produtoId)) || null;
    },
    // preço da campanha a partir do preço normal (centavos inteiros: bate com o round do banco)
    preco(c, normal, produtoId = null) {
      const cents = Math.round(Number(normal || 0) * 100);
      const e = this.excecao(c, produtoId);
      if (e && Number(e.preco) > 0) return Math.round(Number(e.preco) * 100) / 100;
      const pct = e && e.pct != null && Number.isFinite(Number(e.pct)) ? Math.min(Math.max(Number(e.pct), 0), 99.99) : Number(c?.desconto_pct || 0);
      const fator = 10000 - Math.round(pct * 100);
      return Math.floor((cents * fator + 5000) / 10000) / 100;
    },
    ehLinhaDeCampanha(linha) { return Boolean(linha) && linha !== 'catalogo' && linha !== 'promocional'; },
    // rótulo de um kit de campanha (na lista de produtos e no registrar venda)
    rotuloLinha(linha) {
      if (!this.ehLinhaDeCampanha(linha)) return '';
      const c = (this.ativa && this.ativa.linha === linha && this.ativa) || this.lista.find((x) => x.linha === linha);
      return c ? c.etiqueta : String(linha).toUpperCase();
    },

    vars,
    tagHTML(c, cls = '') {
      return `<span class="camp-tag ${cls}" style="${vars(c.cor)}">${esc(c.etiqueta)}</span>`;
    },
    validadeTexto(c) {
      return c.validade_fim ? `A proposta vale até ${dataHora(c.fim)}, o fim da campanha, no lugar das 72 h.` : 'A proposta vale 72 h, como sempre.';
    },
    // faixa no topo do construtor (orçamento)
    faixaHTML(c) {
      const r = restam(c.fim);
      const cd = c.contagem
        ? `<div class="camp-cd" data-camp-fim="${esc(c.fim)}">${(r.d > 0 ? [['d', r.d, 'dias']] : []).concat([['h', r.h, 'horas'], ['m', r.m, 'min'], ['s', r.s, 'seg']])
          .map(([k, v, l]) => `<span class="u"><b data-u="${k}">${dois(v)}</b><small>${l}</small></span>`).join('')}</div>` : '';
      return `<div class="camp-faixa${c.visual === 'b' ? ' is-b' : ''}" style="${vars(c.cor)}">
        <div class="camp-faixa-tx"><div class="camp-mc"><b>${esc(c.etiqueta)}</b><span>${esc(c.subtitulo || '')}</span></div>
        <p>Preço especial até <b>${esc(dataHora(c.fim))}</b>. A proposta sai com o selo da campanha${c.contagem ? ' e a contagem' : ''}.</p></div>${cd}</div>`;
    },
  };
  window.Campanhas = Campanhas;
  Campanhas.CORES = CORES;

  // Relógio único: atualiza as contagens e, quando a campanha acaba com o
  // orçamento aberto, volta para os Promocionais.
  let _estavaNoAr = false;
  setInterval(() => {
    document.querySelectorAll('[data-camp-fim]').forEach((el) => {
      const r = restam(el.dataset.campFim);
      const set = (k, v) => { const b = el.querySelector(`[data-u="${k}"]`); if (b && b.textContent !== dois(v)) b.textContent = dois(v); };
      set('d', r.d); set('h', r.h); set('m', r.m); set('s', r.s);
    });
    const noAr = Boolean(Campanhas.noAr());
    if (_estavaNoAr && !noAr && Campanhas.ativa && state.pbLinha === Campanhas.ativa.linha) {
      state.pbLinha = 'promocional';
      if (typeof orcamentoLimparKit === 'function') orcamentoLimparKit();
      if (typeof orcamentoAberto === 'function' && orcamentoAberto()) {
        if (typeof renderContent === 'function') renderContent();          // seletor do topo
        if (typeof pbFornecimentoSync === 'function') pbFornecimentoSync(); // lista de kits e faixa
      }
      toast(`A campanha ${Campanhas.ativa.nome} terminou.`);
    }
    _estavaNoAr = noAr;
  }, 1000);

  // ==========================================
  // CONFIGURAÇÕES › CAMPANHAS (admin)
  // ==========================================
  let cont = null;     // container da seção
  let tela = 'lista';  // lista | editar
  let ed = null;       // rascunho do editor
  let resumo = {};     // campanha_id → { kits, propostas, vendas }
  let prevAba = 'proposta';
  let salvando = false;

  const statusDe = (c) => {
    if (!c.publicada) return ['ra', 'Rascunho'];
    const t = Date.now();
    if (t < ms(c.inicio)) return ['ag', 'Agendada'];
    if (t > ms(c.fim)) return ['fim', 'Encerrada'];
    return ['ar', 'No ar'];
  };
  const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  // datetime-local <-> ISO no fuso do navegador
  const paraInput = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}`; };
  const deInput = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };

  async function carregarResumo() {
    try {
      const { data, error } = await supabaseClient.rpc('campanhas_resumo');
      if (error) throw error;
      resumo = Object.fromEntries((data || []).map((r) => [r.campanha_id, r]));
    } catch (_) { resumo = {}; }
  }

  function novaCampanha() {
    const ini = new Date(); ini.setDate(ini.getDate() + 1); ini.setHours(0, 0, 0, 0);
    const fim = new Date(ini); fim.setDate(fim.getDate() + 14); fim.setHours(23, 59, 0, 0);
    return { id: null, nome: '', etiqueta: '', subtitulo: 'Ágil Solar', cor: 'preto', visual: 'a',
      inicio: ini.toISOString(), fim: fim.toISOString(), linha: '', contagem: true, efeito: true, fita: true,
      validade_fim: true, tema_proposta: false, perfis: ['matriz', 'franqueado', 'parceiro'], publicada: false, _linhaManual: false,
      modo: 'desconto', desconto_pct: null, kits_escopo: 'todos', kits_ids: [], distribuidoras: null, excecoes: [] };
  }

  function htmlLista() {
    if (Campanhas.semTabela) {
      return `<div class="camp-aviso"><i data-lucide="database"></i><span>As campanhas ainda não estão no banco. Rode a migration <b>20261110150000_campanhas.sql</b> no SQL Editor do Supabase e abra esta aba de novo.</span></div>`;
    }
    const linhas = Campanhas.lista.map((c) => {
      const [st, stNome] = statusDe(c);
      const n = resumo[c.id] || {};
      const quando = st === 'ar' ? `Até ${dataHora(c.fim)}` : st === 'ag' ? `Começa ${dataHora(c.inicio)}` : st === 'fim' ? `Terminou ${dataCurta(c.fim)}` : `${dataCurta(c.inicio)} a ${dataCurta(c.fim)}`;
      return `<div class="camp-item" role="button" tabindex="0" data-camp-id="${esc(c.id)}">
        <span class="camp-mini${c.visual === 'b' ? ' is-b' : ''}" style="${vars(c.cor)}">${esc(c.etiqueta)}</span>
        <span class="camp-item-nm"><b>${esc(c.nome)}</b><small>${quando} · ${n.kits ? `${n.kits} kits` : 'sem kits ainda'}</small></span>
        <span class="camp-item-n"><span><small>Propostas</small><b>${n.propostas || 0}</b></span><span><small>Vendas</small><b>${n.vendas || 0}</b></span></span>
        <span class="camp-st ${st}">${stNome}</span></div>`;
    }).join('');
    return `<div class="camp-topo"><p>Promoções com data para acabar: selo na proposta, kits próprios e contagem.</p>
        <button type="button" class="btn btn-primary" data-camp-acao="nova"><i data-lucide="plus"></i>Nova campanha</button></div>
      ${linhas ? `<div class="camp-lista">${linhas}</div>` : `<div class="camp-vazio"><i data-lucide="badge-percent"></i><b>Nenhuma campanha ainda</b><span>Crie a primeira: ela fica como rascunho até você publicar.</span></div>`}
      <div class="camp-dica"><i data-lucide="info"></i><span>Só uma campanha fica no ar por vez. Quando a data de fim passa, os kits dela saem do orçamento e as propostas mostram "condição encerrada", sem precisar desligar nada.</span></div>`;
  }

  // ---------- seção 4 no modo desconto ----------
  // distribuidoras ativas (+ quais cotam ao vivo): carregadas quando o editor abre
  let dists = null;
  let distsCarregando = false;
  async function carregarDists() {
    if (dists || distsCarregando) return;
    distsCarregando = true;
    try {
      const [{ data, error }, integ] = await Promise.all([
        supabaseClient.from('distribuidoras').select('id, nome, ativo').order('nome'),
        typeof carregarIntegracoesAtivas === 'function' ? carregarIntegracoesAtivas().catch(() => null) : null,
      ]);
      if (error) throw error;
      dists = (data || []).filter((d) => d.ativo !== false).map((d) => ({ id: String(d.id), nome: d.nome, vivo: Boolean(integ && integ.get(String(d.id))) }));
    } catch (err) {
      console.warn('[campanhas] Falha ao ler as distribuidoras.', err);
      dists = [];
    } finally { distsCarregando = false; }
    if (tela === 'editar' && ed && Campanhas.ehDesconto(ed)) desenhar();
  }
  const distMarcada = (c, id) => !Array.isArray(c.distribuidoras) || c.distribuidoras.some((d) => String(d) === String(id));
  const EXEMPLO_PRECO = 14276.85;
  function exemploTexto(c) {
    const p = Number(c.desconto_pct);
    return p > 0 ? `Ex.: kit de R$ ${brl(EXEMPLO_PRECO)} sai por R$ ${brl(Campanhas.preco({ ...c, excecoes: [] }, EXEMPLO_PRECO))}` : 'Sem desconto geral: só as exceções mudam de preço.';
  }

  function htmlDesconto(c, n) {
    const pct = c.desconto_pct == null || c.desconto_pct === '' ? '' : pctTxt(c.desconto_pct);
    const todos = c.kits_escopo !== 'escolhidos';
    const nIds = (c.kits_ids || []).length;
    const exc = Array.isArray(c.excecoes) ? c.excecoes : [];
    const ck = '<i data-lucide="check"></i>';
    const lista = dists || [];
    const vivo = lista.filter((d) => d.vivo && distMarcada(c, d.id));
    const valorExc = (e) => (Number(e.preco) > 0 ? `R$ ${brl(e.preco)}` : `${pctTxt(e.pct)}%`);
    return `<section class="camp-bloco"><div class="t"><span class="n">4</span>Desconto e kits da campanha</div><p class="s">O preço normal de cada unidade, com o desconto aplicado na hora. Nenhum kit é copiado.</p>
      <div class="camp-desc"><span class="rot">Desconto geral</span>
        <div class="camp-desc-in"><input data-campo-pct inputmode="decimal" value="${esc(pct)}" placeholder="0" aria-label="Desconto geral em %"><em>%</em></div>
        <small data-desc-ex>${esc(exemploTexto(c))}</small></div>
      <div class="camp-campo"><span>Quais kits entram</span><div class="camp-pills">
        <button type="button" class="${todos ? 'on' : ''}" data-escopo="todos">${todos ? ck : ''}Todos do catálogo</button>
        <button type="button" class="${todos ? '' : 'on'}" data-escopo="escolhidos">${todos ? '' : ck}Só os que eu escolher</button></div></div>
      ${todos ? '' : `<div class="camp-kits${nIds ? ' is-ok' : ''}"><i data-lucide="${nIds ? 'check' : 'list-checks'}"></i><div><b>${nIds ? `${nIds} kit${nIds > 1 ? 's' : ''} escolhido${nIds > 1 ? 's' : ''}` : 'Nenhum kit escolhido'}</b><span>Só esses entram na campanha.</span></div>
          <button type="button" class="btn btn-${nIds ? 'secondary' : 'primary'}" data-camp-acao="kits"><i data-lucide="${nIds ? 'pencil' : 'list-checks'}"></i>${nIds ? 'Editar kits' : 'Escolher kits'}</button></div>`}
      <div class="camp-campo"><span>Distribuidoras</span>
        ${dists ? `<div class="camp-pills">${lista.map((d) => { const on = distMarcada(c, d.id); return `<button type="button" class="${on ? 'on' : ''}" data-dist="${esc(d.id)}">${on ? ck : ''}${esc(d.nome)}${d.vivo ? '<small class="camp-vivo">· ao vivo</small>' : ''}</button>`; }).join('')}</div>`
          : '<p class="camp-nota">Carregando as distribuidoras…</p>'}
        ${vivo.length ? `<p class="camp-nota">Na ${esc(vivo.map((d) => d.nome).join(' e na '))}, o vendedor cota normalmente e o desconto geral entra em cima do valor cotado.</p>` : ''}</div>
      <div class="camp-campo"><span>Exceções (opcional)</span>
        ${exc.length ? `<div class="camp-exc">${exc.map((e, i) => `<div class="camp-exc-l"><span class="nm" title="${esc(e.nome || '')}">${esc(e.nome || 'Kit')}</span><b>${valorExc(e)}</b><button type="button" class="camp-exc-x" data-exc-del="${i}" aria-label="Tirar a exceção de ${esc(e.nome || 'kit')}"><i data-lucide="x"></i></button></div>`).join('')}</div>`
          : '<p class="camp-nota">Nenhuma. Serve para dar um % diferente ou um preço exato a um kit.</p>'}
        <div><button type="button" class="btn btn-secondary btn-sm" data-camp-acao="kits"><i data-lucide="plus"></i>Adicionar exceção</button></div></div>
      ${c.id && n.kits != null ? `<p class="camp-nota camp-conta"><i data-lucide="package-check"></i>${Number(n.kits).toLocaleString('pt-BR')} kits do catálogo entram hoje (conta salva; muda ao salvar).</p>` : ''}
    </section>`;
  }

  function htmlEditor() {
    const c = ed;
    const nova = !c.id;
    const [st, stNome] = nova ? ['ra', 'Rascunho'] : statusDe(c);
    const n = (c.id && resumo[c.id]) || {};
    const chk = [
      ['contagem', 'Contagem regressiva', 'Dias, horas, minutos e segundos até o fim'],
      ['efeito', 'Efeito no selo', 'Partícula na borda no tema escuro, brilho passando no tema claro'],
      ['fita', 'Fita no preço', `"Preço ${esc(c.etiqueta || 'da campanha')}" no canto do valor`],
      ['validade_fim', 'Proposta vale até o fim da campanha', 'No lugar das 72 h de sempre'],
      // tema só no Preto e no Feirão: nas outras cores a chave fica travada
      ['tema_proposta', 'Proposta inteira no tema', c.cor === 'feirao' ? 'Página toda escura, laranja em fogo, faíscas subindo e a etiqueta grande na capa' : c.cor === 'preto' ? 'Página toda preta, com laranja nos detalhes e a etiqueta grande na capa' : 'Só nas cores Preto e Feirão', !temTema(c.cor)],
    ];
    const cor = CORES[c.cor] || CORES.preto;
    return `<button type="button" class="camp-voltar" data-camp-acao="lista"><i data-lucide="arrow-left"></i>Campanhas</button>
      <div class="camp-ed-h"><h3>${nova ? 'Nova campanha' : esc(c.nome)}</h3><span class="camp-st ${st}">${stNome}</span></div>
      <div class="camp-ed">
        <div class="camp-form">
          <section class="camp-bloco"><div class="t"><span class="n">1</span>Nome e selo</div><p class="s">O que o cliente lê no selo da proposta.</p>
            <label class="camp-campo"><span>Nome da campanha</span><input data-campo="nome" maxlength="60" value="${esc(c.nome)}" placeholder="Ex.: Black Ágil Solar"></label>
            <div class="camp-g2">
              <label class="camp-campo"><span>Etiqueta do selo</span><div class="camp-cnt"><input data-campo="etiqueta" maxlength="14" value="${esc(c.etiqueta)}" placeholder="BLACK"><em data-cnt>${c.etiqueta.length}/14</em></div></label>
              <label class="camp-campo"><span>Texto ao lado</span><input data-campo="subtitulo" maxlength="30" value="${esc(c.subtitulo)}"></label>
            </div>
          </section>
          <section class="camp-bloco"><div class="t"><span class="n">2</span>Visual</div><p class="s">A cor vale para o selo, a etiqueta dos kits e o botão no orçamento.</p>
            <div class="camp-opc">${[['a', 'Faixa', 'Cor cheia, chama mais atenção'], ['b', 'Na identidade', 'Cartão branco com borda']].map(([v, t, s]) => {
              const am = v === 'a' ? `background:linear-gradient(120deg,${cor.c2},${cor.c} 60%)` : `background:#fff;box-shadow:inset 0 0 0 2px ${cor.brd}`;
              return `<button type="button" class="${c.visual === v ? 'on' : ''}" data-visual="${v}"><span class="am" style="${am}"></span><span><b>${t}</b><small>${s}</small></span></button>`;
            }).join('')}</div>
            <div class="camp-campo"><span>Cor</span><div class="camp-cores">${Object.entries(CORES).map(([k, x]) =>
              `<button type="button" class="camp-cor${c.cor === k ? ' on' : ''}" data-cor="${k}" title="${x.nome}" aria-label="${x.nome}" style="background:linear-gradient(135deg,${x.c2},${x.c})"><i style="background:${x.ac}"></i></button>`).join('')}</div></div>
          </section>
          <section class="camp-bloco"><div class="t"><span class="n">3</span>Período</div><p class="s">Entra e sai sozinha nessas datas (depois de publicada).</p>
            <div class="camp-g2">
              <label class="camp-campo"><span>Começa em</span><input type="datetime-local" data-campo="inicio" value="${paraInput(c.inicio)}"></label>
              <label class="camp-campo"><span>Termina em</span><input type="datetime-local" data-campo="fim" value="${paraInput(c.fim)}"></label>
            </div>
          </section>
          ${Campanhas.ehDesconto(c) ? htmlDesconto(c, n) : `<section class="camp-bloco"><div class="t"><span class="n">4</span>Kits da campanha</div><p class="s">Escolha os kits que já estão na plataforma e dê o preço da campanha. Os kits de hoje não mudam: a campanha ganha uma cópia de cada um, que vale até o fim dela.</p>
            ${!nova ? `<div class="camp-migra"><i data-lucide="sparkles"></i><div><b>Novo: desconto sobre o catálogo</b><span>Sem cópias de kit: o preço normal de cada unidade com o desconto, e a Belenus entra cotando. Ao salvar, ${n.kits ? `as ${n.kits} cópias de hoje saem de linha` : 'as cópias saem de linha'}; as propostas já feitas não mudam.</span></div>
              <button type="button" class="btn btn-secondary" data-camp-acao="para-desconto">Usar desconto</button></div>` : ''}
            ${n.kits
              ? `<div class="camp-kits is-ok"><i data-lucide="check"></i><div><b>${n.kits} kits na campanha</b><span>Cópias com o preço da campanha, valem até ${esc(dataHora(c.fim))}</span></div>
                  <button type="button" class="btn btn-secondary" data-camp-acao="kits"><i data-lucide="pencil"></i>Editar kits</button></div>
                 <div class="camp-kits-mini" id="camp-kits-mini"></div>`
              : `<div class="camp-kits"><i data-lucide="package-plus"></i><div><b>Nenhum kit ainda</b><span>${nova ? 'Salve o rascunho e escolha os kits da plataforma.' : 'Escolha da plataforma, sem planilha.'}</span></div>
                  <button type="button" class="btn btn-primary" data-camp-acao="kits"${nova ? ' disabled' : ''}><i data-lucide="list-checks"></i>Escolher kits</button></div>`}
            <label class="camp-campo camp-cod"><span>Código dos kits (coluna linha, se preferir importar planilha em Comercial › Produtos)</span><input data-campo="linha" maxlength="30" value="${esc(c.linha)}" placeholder="black"></label>
          </section>`}
          <section class="camp-bloco"><div class="t"><span class="n">5</span>Na proposta</div><p class="s">Liga e desliga cada detalhe.</p>
            <div class="camp-chk">${chk.map(([k, t, s, trava]) => {
              const on = !trava && !!c[k];
              return `<div class="camp-chk-l${trava ? ' is-off' : ''}" data-toggle="${k}" role="switch" tabindex="${trava ? '-1' : '0'}" aria-checked="${on ? 'true' : 'false'}"${trava ? ' aria-disabled="true"' : ''}><span class="tx"><b>${t}</b><small>${s}</small></span><input type="checkbox" data-bool="${k}" tabindex="-1" aria-hidden="true" ${on ? 'checked' : ''}${trava ? ' disabled' : ''}><span class="sw"></span></div>`;
            }).join('')}</div>
          </section>
          <section class="camp-bloco"><div class="t"><span class="n">6</span>Quem pode usar</div><p class="s">Quem vê a campanha no orçamento. O admin vê sempre.</p>
            <div class="camp-pills">${PERFIS.map(([k, t]) => `<button type="button" class="${c.perfis.includes(k) ? 'on' : ''}" data-perfil="${k}">${c.perfis.includes(k) ? '<i data-lucide="check"></i>' : ''}${t}</button>`).join('')}</div>
          </section>
          <div class="camp-rodape">
            ${!nova && !(n.propostas > 0) ? '<button type="button" class="btn btn-ghost camp-perigo" data-camp-acao="excluir"><i data-lucide="trash-2"></i>Excluir</button>' : ''}
            <span class="esp"></span>
            ${c.publicada
              ? `<button type="button" class="btn btn-secondary" data-camp-acao="despublicar">Tirar do ar</button><button type="button" class="btn btn-primary" data-camp-acao="salvar"><i data-lucide="check"></i>Salvar</button>`
              : `<button type="button" class="btn btn-secondary" data-camp-acao="salvar">Salvar rascunho</button><button type="button" class="btn btn-primary camp-publicar" data-camp-acao="publicar"><i data-lucide="rocket"></i>Publicar</button>`}
          </div>
        </div>
        <aside class="camp-prev" id="camp-prev"></aside>
      </div>`;
  }

  // prévia ao vivo (o mesmo desenho do selo da proposta, em miniatura)
  function pintarPrevia() {
    const el = cont && cont.querySelector('#camp-prev');
    if (!el || !ed) return;
    const c = ed;
    const temaPreto = temTema(c.cor) && !!c.tema_proposta; // proposta inteira escura (proposta.html · cp-tema)
    const escuro = temaPreto || document.documentElement.getAttribute('data-theme') === 'dark';
    const r = restam(c.fim);
    const tag = esc(c.etiqueta || 'ETIQUETA');
    const cd = c.contagem ? `<div class="cd" data-camp-fim="${esc(c.fim)}">${[['d', r.d, 'dias'], ['h', r.h, 'h'], ['m', r.m, 'min'], ['s', r.s, 'seg']].map(([k, v, l]) => `<span><b data-u="${k}">${dois(v)}</b><small>${l}</small></span>`).join('')}</div>` : '';
    const txt = `${c.validade_fim ? 'Válida até ' : 'Até '}${esc(dataHora(c.fim))}`;
    const selo = c.visual === 'a'
      ? `<div class="pv-selo a"><div><div class="mc"><span class="tg">${tag}</span><span class="sb">${esc(c.subtitulo)}</span></div><p>${txt}</p></div>${cd}</div>`
      : `<div class="pv-selo b"><div><div class="mc"><span class="tg">${tag}</span><span class="nm">${esc(c.nome || 'Nome da campanha')}</span></div><p>${txt}</p></div>${cd}</div>`;
    const corpo = prevAba === 'proposta'
      ? `<div class="pv-fake"><i></i><i></i><i style="width:70%"></i></div><div class="pv-orb${c.efeito ? '' : ' sem'}"><div>${selo}</div></div><div class="pv-fake"><i></i><i></i><i style="width:55%"></i></div>`
      : `<div class="pv-seletor"><span class="on"><em>${tag}</em><small>até ${esc(dataCurta(c.fim))}</small></span><span>Promocionais</span><span>Catálogo</span></div>
         <div class="pv-kits">${[['Kit 7 · SOFAR', 'R$ 13.990', 'R$ 10.990'], ['Kit 9 · SOFAR', 'R$ 16.186', 'R$ 12.990']].map((k) =>
           `<div class="pv-kit"><span class="tg2">${tag}</span><b>${k[0]}</b><s>De ${k[1]}</s><strong>${k[2]}</strong></div>`).join('')}</div>`;
    el.setAttribute('style', vars(c.cor));
    el.innerHTML = `<div class="pv-t"><b>Prévia</b><div class="pv-seg"><button type="button" class="${prevAba === 'proposta' ? 'on' : ''}" data-prev="proposta">Proposta</button><button type="button" class="${prevAba === 'orcamento' ? 'on' : ''}" data-prev="orcamento">Orçamento</button></div></div>
      <div class="pv-tela${escuro ? ' esc' : ''}${temaPreto && c.cor === 'feirao' ? ' fei' : ''}">${corpo}</div>
      <p class="pv-nota">${prevAba === 'proposta' ? (temaPreto ? `É assim que o cliente vê o topo da proposta: ${c.cor === 'feirao' ? 'ela fica inteira escura, laranja em fogo, faíscas subindo' : 'ela fica inteira preta'}${c.efeito ? ', com a partícula' : ''}.` : `É assim que o cliente vê o topo da proposta${c.efeito ? (escuro ? ' (no tema escuro, com a partícula)' : ' (no tema claro, com o brilho passando)') : ''}.`) : 'Botão no seletor do orçamento e etiqueta nos kits da campanha.'}</p>`;
  }

  function desenhar() {
    if (!cont) return;
    cont.innerHTML = `<div class="camp-adm">${tela === 'lista' ? htmlLista() : htmlEditor()}</div>`;
    if (tela !== 'lista') { pintarPrevia(); pintarKitsMini(); if (ed && Campanhas.ehDesconto(ed) && !dists) carregarDists(); }
    if (window.lucide) lucide.createIcons();
  }

  // amostra dos kits da campanha na seção 4 (os 4 primeiros + quantos faltam)
  async function pintarKitsMini() {
    const box = cont && cont.querySelector('#camp-kits-mini');
    const c = ed && ed.id && Campanhas.lista.find((x) => x.id === ed.id);
    if (!box || !c) return;
    try {
      const { data, error } = await supabaseClient.from('produtos').select('name, power, categoria, modulo_qtd, price')
        .eq('linha', c.linha).eq('ativo', true).order('power', { ascending: true });
      if (error || !document.body.contains(box)) return;
      const lista = data || [];
      box.innerHTML = lista.slice(0, 4).map((k) => `<span>${esc(kitCurto(k))} · <b>R$ ${brl(k.price)}</b></span>`).join('')
        + (lista.length > 4 ? `<span>+${lista.length - 4}</span>` : '');
    } catch (_) { /* a amostra é só enfeite */ }
  }

  // ==========================================
  // SELETOR DE KITS DA CAMPANHA
  // Escolhe kits que já existem (promocionais ou catálogo, preço da Matriz)
  // e grava CÓPIAS com produtos.linha = código da campanha. Os kits de hoje
  // não mudam. Cada cópia ganha o mesmo preço em todas as unidades ativas
  // (precos_franquia). Desmarcar tira a cópia de linha (ativo = false), sem
  // apagar: proposta antiga continua apontando para ela.
  // ==========================================
  const DESCONTO_PADRAO = 8;
  const LIMITE_LISTA = 200;
  const nrm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const chaveKit = (k) => `${nrm(k.name)}|${nrm(k.brand)}|${Number(k.power || 0).toFixed(2)}`;
  const r2 = (v) => Math.round(Number(v) * 100) / 100;
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pctTxt = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  // "12.990,00", "12990.5", "12.990", "8,5" → número
  function lerNum(s) {
    let t = String(s ?? '').trim().replace(/[^\d,.-]/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = Number(t);
    return t && Number.isFinite(n) ? n : NaN;
  }
  const tipoKit = (k) => (/micro/i.test(String(k.categoria || '')) ? 'micro' : 'inv');
  function kitCurto(k) {
    const n = Number(k.modulo_qtd) || (String(k.name).match(/(\d+)\s*MOD/i) || [])[1] || '';
    return `Kit ${n} ${tipoKit(k) === 'micro' ? 'micro' : 'inv.'}`.replace(/\s+/g, ' ');
  }

  let kp = null; // estado do seletor aberto

  async function kpAbrir() {
    // Desconto: o seletor só escolhe os kits e as exceções do rascunho (ed); grava no "Salvar" da campanha.
    const desc = Boolean(ed && Campanhas.ehDesconto(ed));
    const camp = desc ? ed : ed && ed.id && Campanhas.lista.find((x) => x.id === ed.id);
    if (!camp) { toast('Salve o rascunho da campanha antes de escolher os kits.'); return; }
    if (!desc && ed.linha !== camp.linha) { toast('O código dos kits mudou: salve a campanha antes de escolher os kits.'); return; }
    kp = { camp, desc, fonte: desc ? 'catalogo' : 'promocional', tipo: '', busca: '', dist: '', modulo: '', inversor: '', deModo: 'hoje',
      pct: desc ? Number(ed.desconto_pct || 0) : DESCONTO_PADRAO,
      fontes: [], copias: new Map(), sel: new Map(), carregando: true, salvando: false, progresso: 0 };
    kpMontar();
    try {
      await kpCarregar();
    } catch (err) {
      console.warn('[campanhas] Falha ao carregar os kits.', err);
      toast('Não foi possível carregar os kits. Tente de novo.');
      kpFechar();
      return;
    }
    if (!kp) return;
    kp.carregando = false;
    kpPintar();
  }

  async function kpCarregar() {
    const fid = typeof FRANQUIA_MATRIZ_ID !== 'undefined' ? FRANQUIA_MATRIZ_ID : state.franquiaId;
    // equipamentos e distribuidoras: os mesmos filtros do Catálogo completo do orçamento
    const temCatalogo = typeof carregarCatalogoDistribuidoras === 'function';
    const [{ data, error }] = await Promise.all([
      selectProdutosDaUnidade(fid, { todas: true }),
      temCatalogo ? carregarCatalogoDistribuidoras().catch(() => null) : null,
    ]);
    if (error) throw error;
    if (!kp) return; // fechou enquanto carregava
    const cd = temCatalogo && typeof _catalogoDistrib !== 'undefined' ? _catalogoDistrib : { equipamentos: [], distribuidoras: [] };
    const equip = new Map((cd.equipamentos || []).map((e) => [String(e.id), e]));
    const marca = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
    const descModulo = (e) => {
      if (!e || !marca(e.marca)) return '';
      const w = Number(e.potencia_wp);
      return w > 0 ? `${marca(e.marca)} · ${w.toLocaleString('pt-BR', { maximumFractionDigits: 20 })} W` : marca(e.marca);
    };
    kp.distNomes = new Map((cd.distribuidoras || []).map((d) => [String(d.id), d.nome]));
    if (kp.desc) { kpCarregarDesconto(data || [], equip, descModulo, marca); return; }
    const linha = kp.camp.linha;
    const promo = new Map();
    const cat = new Map();
    (data || []).forEach((p) => {
      const pr = typeof resolveProductPrices === 'function' ? resolveProductPrices(p) : p;
      const k = { ...p, hoje: Number(pr.price) || 0, de: Number(pr.list_price) || 0, chave: chaveKit(p), tipo: tipoKit(p),
        fDist: p.distribuidora_id ? String(p.distribuidora_id) : '', fModulo: descModulo(equip.get(String(p.modulo_id))),
        fInversor: marca(equip.get(String(p.inversor_id))?.marca) };
      const l = p.linha || 'catalogo';
      // cópias inativas também entram: marcar de novo reativa em vez de duplicar
      if (l === linha) { kp.copias.set(k.chave, k); return; }
      if (p.ativo === false || !(k.hoje > 0)) return;
      const m = l === 'promocional' ? promo : l === 'catalogo' ? cat : null;
      if (m && !m.has(k.chave)) m.set(k.chave, k);
    });
    // cópia ativa sem kit de origem (origem saiu de linha): aparece na aba Promocionais para dar para desmarcar
    const orfas = [];
    kp.copias.forEach((c, chave) => {
      if (c.ativo === false || promo.has(chave) || cat.has(chave)) return;
      orfas.push({ ...c, linha: 'promocional', hoje: c.de || c.hoje, de: c.de || c.hoje, orfa: true });
    });
    const ord = (a, b) => Number(a.power) - Number(b.power) || (a.tipo === b.tipo ? 0 : a.tipo === 'inv' ? -1 : 1) || String(a.name).localeCompare(String(b.name));
    kp.fontes = [...promo.values(), ...orfas, ...cat.values()].sort(ord);

    // o que já está na campanha
    const descontos = [];
    let pelaHoje = 0;
    let pelaDe = 0;
    kp.copias.forEach((c, chave) => {
      if (c.ativo === false) return;
      const src = promo.get(chave) || cat.get(chave) || orfas.find((o) => o.chave === chave);
      if (!src) return;
      kp.sel.set(chave, { src, preco: r2(c.hoje), proprio: false });
      if (src.hoje > 0) descontos.push((1 - c.hoje / src.hoje) * 100);
      if (Math.abs(c.de - src.hoje) < 0.01) pelaHoje++; else pelaDe++;
    });
    if (descontos.length) {
      // desconto geral = o mais comum (empate: o menor); o resto vira "preço próprio"
      const freq = new Map();
      descontos.forEach((d) => { const v = Math.round(d * 10) / 10; freq.set(v, (freq.get(v) || 0) + 1); });
      kp.pct = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
      kp.deModo = pelaDe > pelaHoje ? 'de' : 'hoje';
      kp.sel.forEach((s) => { s.proprio = Math.abs(s.preco - r2(s.src.hoje * (1 - kp.pct / 100))) > 0.009; });
      // se tem kit marcado só no catálogo, abre nele
      if ([...kp.sel.values()].every((s) => s.src.linha === 'catalogo')) kp.fonte = 'catalogo';
    }
  }

  // Modo desconto: só o catálogo (das distribuidoras da campanha), preço da Matriz como referência.
  // Marcado = o kit entra; preço próprio = exceção (% ou R$ exato, do jeito que foi digitado).
  function kpCarregarDesconto(data, equip, descModulo, marca) {
    const c = kp.camp;
    const vistos = new Set();
    kp.fontes = [];
    data.forEach((p) => {
      if ((p.linha || 'catalogo') !== 'catalogo' || p.ativo === false || vistos.has(String(p.id))) return;
      if (!distMarcada(c, p.distribuidora_id)) return;
      const pr = typeof resolveProductPrices === 'function' ? resolveProductPrices(p) : p;
      const hoje = Number(pr.price) || 0;
      if (!(hoje > 0)) return;
      vistos.add(String(p.id));
      kp.fontes.push({ ...p, linha: 'catalogo', hoje, de: hoje, chave: String(p.id), tipo: tipoKit(p),
        fDist: p.distribuidora_id ? String(p.distribuidora_id) : '', fModulo: descModulo(equip.get(String(p.modulo_id))),
        fInversor: marca(equip.get(String(p.inversor_id))?.marca) });
    });
    kp.fontes.sort((a, b) => Number(a.power) - Number(b.power) || (a.tipo === b.tipo ? 0 : a.tipo === 'inv' ? -1 : 1) || String(a.name).localeCompare(String(b.name)));
    const ids = c.kits_escopo === 'escolhidos' ? new Set((c.kits_ids || []).map(String)) : null;
    kp.fontes.forEach((k) => {
      if (ids && !ids.has(k.chave)) return;
      const e = Campanhas.excecao(c, k.id);
      if (e && Number(e.preco) > 0) kp.sel.set(k.chave, { src: k, preco: r2(e.preco), proprio: true, tipo: 'rs' });
      else if (e && e.pct != null) kp.sel.set(k.chave, { src: k, preco: r2(k.hoje * (1 - Number(e.pct) / 100)), proprio: true, tipo: 'pct', pctV: Number(e.pct) });
      else kp.sel.set(k.chave, { src: k, preco: precoGeral(k), proprio: false });
    });
  }

  function kpSalvarDesconto() {
    const marcados = [...kp.sel.values()];
    const tudo = marcados.length === kp.fontes.length;
    ed.kits_escopo = tudo ? 'todos' : 'escolhidos';
    ed.kits_ids = tudo ? [] : marcados.map((s) => String(s.src.id));
    ed.excecoes = marcados.filter((s) => s.proprio).map((s) => (s.tipo === 'pct' && Number.isFinite(s.pctV)
      ? { produto_id: String(s.src.id), nome: s.src.name, pct: r2(s.pctV) }
      : { produto_id: String(s.src.id), nome: s.src.name, preco: r2(s.preco) }));
    const nExc = ed.excecoes.length;
    kpFechar();
    desenhar();
    toast(`${tudo ? 'Todos os kits do catálogo entram' : `${marcados.length} kit${marcados.length === 1 ? '' : 's'} na campanha`}${nExc ? ` · ${nExc} exceç${nExc === 1 ? 'ão' : 'ões'}` : ''}. Salve a campanha para valer.`);
  }

  const precoGeral = (k) => r2(k.hoje * (1 - kp.pct / 100));

  // filtros: aba (promocionais/catálogo), Inversor/Micro, distribuidora, módulo, marca do inversor e busca.
  // `sem` deixa um filtro de fora (para montar as opções daquele campo sem ele mesmo).
  function kpFiltrar(sem = '') {
    const q = nrm(kp.busca).replace(/mod\./g, 'mod').split(' ').filter(Boolean);
    return kp.fontes.filter((k) => (k.linha === kp.fonte) && (!kp.tipo || k.tipo === kp.tipo)
      && (sem === 'dist' || !kp.dist || k.fDist === kp.dist)
      && (sem === 'modulo' || !kp.modulo || k.fModulo === kp.modulo)
      && (sem === 'inversor' || !kp.inversor || k.fInversor === kp.inversor)
      && q.every((w) => `${nrm(k.name).replace(/mod\./g, 'mod')} ${nrm(k.brand)} ${k.modulo_qtd || ''} mod`.includes(w)));
  }
  const kpVisiveis = () => kpFiltrar();

  // só oferece opção que tem kit com os outros filtros (escolher nunca esvazia a lista à toa)
  function kpOpcoes(campo) {
    const prop = { dist: 'fDist', modulo: 'fModulo', inversor: 'fInversor' }[campo];
    const vals = [...new Set(kpFiltrar(campo).map((k) => k[prop]).filter(Boolean))];
    if (kp[campo] && !vals.includes(kp[campo])) vals.push(kp[campo]);
    const nome = (v) => (campo === 'dist' ? kp.distNomes.get(v) || 'Distribuidora' : v);
    return vals.map((v) => [v, nome(v)]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR', { numeric: true }));
  }

  function kpPintarFiltros() {
    const el = document.getElementById('ckp');
    if (!el || !kp) return;
    [['dist', 'Todas as distribuidoras'], ['modulo', 'Todos os módulos'], ['inversor', 'Todas as marcas']].forEach(([campo, todos]) => {
      const s = el.querySelector(`[data-kp-filtro="${campo}"]`);
      if (!s) return;
      s.innerHTML = `<option value="">${todos}</option>` + kpOpcoes(campo).map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
      s.value = kp[campo];
      s.disabled = kp.carregando;
      s.closest('.ckp-filtro').classList.toggle('on', Boolean(kp[campo]));
    });
    const limpar = el.querySelector('[data-kp="limpar"]');
    if (limpar) limpar.hidden = !(kp.dist || kp.modulo || kp.inversor || kp.tipo || kp.busca);
  }

  function kpRowHTML(k) {
    const s = kp.sel.get(k.chave);
    const on = Boolean(s && s.src === k);
    const outra = Boolean(s && s.src !== k); // mesmo kit marcado na outra aba
    const preco = on ? s.preco : precoGeral(k);
    const pct = k.hoje > 0 ? r2((1 - preco / k.hoje) * 100) : 0;
    const riscado = kp.deModo === 'hoje' ? k.hoje : Math.max(k.de, preco);
    const kwp = Number(k.power || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    return `<div class="ckp-row${on ? '' : ' off'}" data-ch="${esc(k.chave)}">
      <button type="button" class="ckp-ck${on ? ' on' : ''}" data-kp="ck" aria-pressed="${on}" aria-label="${on ? 'Desmarcar' : 'Marcar'} ${esc(k.name)}">${on ? '<i data-lucide="check"></i>' : ''}</button>
      <div class="ckp-nm"><b title="${esc(k.name)}">${esc(k.name)}</b><small><span class="ckp-tp">${k.tipo === 'micro' ? 'Micro' : 'Inversor'}</span>${kwp} kWp${on && s.proprio ? '<span class="ckp-aj">preço próprio</span>' : ''}${outra ? '<span class="ckp-aj">marcado na outra aba</span>' : ''}${k.orfa ? '<span class="ckp-aj">kit de origem saiu de linha</span>' : ''}</small></div>
      <div class="ckp-hoje"><span class="ckp-lm">Hoje </span>R$ ${brl(k.hoje)}</div>
      <div class="ckp-pct"><input data-kp-in="pct" inputmode="decimal" value="${pctTxt(pct)}" aria-label="Desconto em %"${on ? '' : ' tabindex="-1"'}><span>%</span></div>
      <div class="ckp-rs"><span>R$</span><input data-kp-in="rs" inputmode="decimal" value="${brl(preco)}" aria-label="Preço da campanha"${on ? '' : ' tabindex="-1"'}></div>
      <div class="ckp-de">R$ ${brl(riscado)}</div>
    </div>`;
  }

  function kpMontar() {
    kpFecharDom();
    const c = kp.camp;
    const el = document.createElement('div');
    el.className = 'ckp-scrim';
    el.id = 'ckp';
    el.innerHTML = `<div class="ckp-modal" role="dialog" aria-modal="true" aria-label="Kits da campanha">
      <div class="ckp-h">${Campanhas.tagHTML(c, 'ckp-tag')}<div><h4>Kits da campanha</h4><p>${kp.desc
        ? 'Marcado = o kit entra. Mude o % ou o R$ de um kit para criar uma exceção. Os preços aqui são os da Matriz, só de referência: cada unidade usa o próprio preço.'
        : `Marque os kits e dê o preço: desconto geral, desconto por kit ou o valor exato. Valem até <b>${esc(dataHora(c.fim))}</b>.`}</p></div>
        <button type="button" class="ckp-x" data-kp="fechar" aria-label="Fechar"><i data-lucide="x"></i></button></div>
      <div class="ckp-ctl">
        <div class="ckp-seg" data-kp-grupo="fonte"></div>
        <label class="ckp-busca"><i data-lucide="search"></i><input data-kp-busca placeholder="Buscar: 10 mod, hoymiles, 7,3kw…" aria-label="Buscar kit"></label>
        <button type="button" class="ckp-chip" data-kp-tipo="inv">Inversor</button>
        <button type="button" class="ckp-chip" data-kp-tipo="micro">Micro</button>
        <button type="button" class="btn btn-secondary ckp-sm" data-kp="todos">Marcar todos</button>
      </div>
      <div class="ckp-filtros">
        <label class="ckp-filtro"><i data-lucide="warehouse"></i><span>Distribuidora</span><select data-kp-filtro="dist" aria-label="Distribuidora"></select></label>
        <label class="ckp-filtro"><i data-lucide="solar-panel"></i><span>Módulo / painel</span><select data-kp-filtro="modulo" aria-label="Módulo / painel"></select></label>
        <label class="ckp-filtro"><i data-lucide="zap"></i><span>Inversor / micro</span><select data-kp-filtro="inversor" aria-label="Marca do inversor / microinversor"></select></label>
        <button type="button" class="ckp-link" data-kp="limpar" hidden>Limpar filtros</button>
      </div>
      <div class="ckp-geral">
        <b><i data-lucide="badge-percent"></i>Desconto geral</b>
        ${kp.desc ? `<span class="ckp-geral-v">${pctTxt(kp.pct)}%</span><small>Muda na seção 4 da campanha. Kit com preço próprio é exceção. <button type="button" class="ckp-link" data-kp="zerar">Desfazer exceções</button></small>`
          : `<div class="ckp-pct"><input data-kp-geral inputmode="decimal" aria-label="Desconto geral em %"><span>%</span></div>
        <button type="button" class="btn btn-primary ckp-sm" data-kp="aplicar">Aplicar aos marcados</button>
        <small>Kit com preço próprio fica como está. <button type="button" class="ckp-link" data-kp="zerar">Desfazer ajustes</button></small>`}
      </div>
      <div class="ckp-lst" id="ckp-lst"><p class="ckp-vazio">Carregando os kits…</p></div>
      <div class="ckp-f">
        <div class="ckp-res" id="ckp-res"></div>
        ${kp.desc ? '<div class="ckp-dech"><span>Riscado na proposta (“De”): o preço normal da unidade</span></div>'
          : '<div class="ckp-dech"><span>Riscado na proposta (“De”)</span><span class="ckp-seg" data-kp-grupo="de"></span></div>'}
        <span class="ckp-esp"></span>
        <div class="ckp-btns"><button type="button" class="btn btn-secondary" data-kp="fechar">Cancelar</button><button type="button" class="btn btn-primary" data-kp="salvar" id="ckp-salvar" disabled><i data-lucide="check"></i>Salvar</button></div>
      </div>
    </div>`;
    document.body.appendChild(el);
    document.body.classList.add('ckp-aberto');
    el.addEventListener('click', kpClique);
    el.addEventListener('change', kpMudou);
    el.addEventListener('input', (e) => {
      if (e.target.matches('[data-kp-busca]')) { kp.busca = e.target.value; kpPintarLista(); }
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('[data-kp-geral]')) { e.preventDefault(); kpAplicarGeral(); }
      else if (e.key === 'Enter' && e.target.matches('[data-kp-in]')) { e.preventDefault(); e.target.blur(); }
    });
    if (window.lucide) lucide.createIcons();
    requestAnimationFrame(() => el.classList.add('on'));
  }

  function kpPintar() {
    const el = document.getElementById('ckp');
    if (!el || !kp) return;
    const nPromo = kp.fontes.filter((k) => k.linha === 'promocional').length;
    el.querySelector('[data-kp-grupo="fonte"]').innerHTML = (kp.desc ? [['catalogo', 'Catálogo completo', kp.fontes.length]] : [['promocional', 'Promocionais', nPromo], ['catalogo', 'Catálogo completo', 0]])
      .map(([v, t, n]) => `<button type="button" class="${kp.fonte === v ? 'on' : ''}" data-kp-fonte="${v}">${t}${n ? ` <em>${Number(n).toLocaleString('pt-BR')}</em>` : ''}</button>`).join('');
    const deSeg = el.querySelector('[data-kp-grupo="de"]');
    if (deSeg) deSeg.innerHTML = [['hoje', 'Preço de hoje'], ['de', '“De” de hoje']]
      .map(([v, t]) => `<button type="button" class="${kp.deModo === v ? 'on' : ''}" data-kp-de="${v}">${t}</button>`).join('');
    el.querySelectorAll('[data-kp-tipo]').forEach((b) => b.classList.toggle('on', b.dataset.kpTipo === kp.tipo));
    const g = el.querySelector('[data-kp-geral]');
    if (g && document.activeElement !== g) g.value = pctTxt(kp.pct);
    kpPintarLista();
  }

  function kpPintarLista() {
    const lst = document.getElementById('ckp-lst');
    if (!lst || !kp) return;
    if (kp.carregando) return;
    const v = kpVisiveis();
    const mostra = v.slice(0, LIMITE_LISTA);
    const top = lst.scrollTop;
    lst.innerHTML = `<div class="ckp-row ckp-cab"><span></span><span>Kit</span><span>Hoje</span><span>Desconto</span><span>Preço ${esc(kp.camp.etiqueta)}</span><span>Riscado</span></div>`
      + (mostra.length ? mostra.map(kpRowHTML).join('') : `<p class="ckp-vazio">${kp.fontes.length ? 'Nenhum kit com esse filtro.' : 'Nenhum kit com preço na Matriz.'}</p>`)
      + (v.length > mostra.length ? `<p class="ckp-vazio">Mostrando ${mostra.length} de ${v.length}. Busque para achar os outros.</p>` : '');
    lst.scrollTop = top;
    const todos = document.querySelector('#ckp [data-kp="todos"]');
    if (todos) {
      const tudo = v.length && v.every((k) => kp.sel.get(k.chave)?.src === k);
      todos.textContent = `${tudo ? 'Desmarcar' : 'Marcar'} todos (${v.length.toLocaleString('pt-BR')})`;
      todos.disabled = !v.length;
    }
    kpPintarFiltros();
    kpPintarRodape();
    if (window.lucide) lucide.createIcons();
  }

  function kpPintarRodape() {
    const res = document.getElementById('ckp-res');
    const btn = document.getElementById('ckp-salvar');
    if (!res || !btn || !kp) return;
    const arr = [...kp.sel.values()];
    const media = arr.length ? arr.reduce((s, x) => s + (x.src.hoje > 0 ? 1 - x.preco / x.src.hoje : 0), 0) / arr.length * 100 : 0;
    const proprios = arr.filter((x) => x.proprio).length;
    const ativas = [...kp.copias.values()].filter((c) => c.ativo !== false).length;
    const saem = [...kp.copias.entries()].filter(([ch, c]) => c.ativo !== false && !kp.sel.has(ch)).length;
    res.innerHTML = arr.length
      ? `<b>${arr.length} kit${arr.length > 1 ? 's' : ''} marcado${arr.length > 1 ? 's' : ''}</b><small>Desconto médio ${pctTxt(Math.round(media * 10) / 10)}%${proprios ? ` · ${proprios} com preço próprio` : ''}${saem ? ` · ${saem} sai${saem > 1 ? 'em' : ''} da campanha` : ''}</small>`
      : `<b>Nenhum kit marcado</b><small>${ativas ? `Os ${ativas} kits saem da campanha ao salvar` : 'Marque na lista ou use “Marcar todos”'}</small>`;
    btn.disabled = kp.salvando || kp.carregando || (!arr.length && !ativas);
    btn.innerHTML = kp.salvando ? `Salvando… ${kp.progresso || 0}%` : `<i data-lucide="check"></i>${ativas ? 'Salvar alterações' : `Salvar ${arr.length || ''} kit${arr.length === 1 ? '' : 's'}`.replace(/\s+/g, ' ')}`;
    if (window.lucide) lucide.createIcons();
  }

  function kpMarcar(k, marcar) {
    if (marcar) kp.sel.set(k.chave, { src: k, preco: precoGeral(k), proprio: false });
    else kp.sel.delete(k.chave);
  }

  function kpAplicarGeral() {
    const inp = document.querySelector('#ckp [data-kp-geral]');
    const v = lerNum(inp && inp.value);
    if (!Number.isFinite(v) || v < 0 || v >= 100) { toast('Desconto geral entre 0 e 99%.'); return; }
    kp.pct = v;
    let n = 0;
    kp.sel.forEach((s) => { if (!s.proprio) { s.preco = r2(s.src.hoje * (1 - v / 100)); n++; } });
    kpPintar();
    toast(n ? `${pctTxt(v)}% aplicado em ${n} kit${n === 1 ? '' : 's'}.` : `Desconto geral: ${pctTxt(v)}%. Marque os kits na lista.`);
  }

  function kpClique(e) {
    if (!kp) return;
    if (e.target.id === 'ckp') { kpFechar(); return; }
    const acao = e.target.closest('[data-kp]')?.dataset.kp;
    if (acao === 'fechar') { kpFechar(); return; }
    if (acao === 'salvar') { kpSalvar(); return; }
    if (kp.carregando || kp.salvando) return;
    if (acao === 'ck') {
      const ch = e.target.closest('[data-ch]').dataset.ch;
      const k = kpVisiveis().find((x) => x.chave === ch);
      if (!k) return;
      const s = kp.sel.get(ch);
      kpMarcar(k, !(s && s.src === k));
      kpPintarLista();
      return;
    }
    if (acao === 'todos') {
      const v = kpVisiveis();
      const tudo = v.length && v.every((k) => kp.sel.get(k.chave)?.src === k);
      v.forEach((k) => { if (tudo) kp.sel.delete(k.chave); else if (kp.sel.get(k.chave)?.src !== k) kpMarcar(k, true); });
      kpPintarLista();
      return;
    }
    if (acao === 'aplicar') { kpAplicarGeral(); return; }
    if (acao === 'limpar') {
      kp.dist = ''; kp.modulo = ''; kp.inversor = ''; kp.tipo = ''; kp.busca = '';
      const b = document.querySelector('#ckp [data-kp-busca]'); if (b) b.value = '';
      kpPintar();
      return;
    }
    if (acao === 'zerar') {
      kp.sel.forEach((s) => { s.proprio = false; s.preco = precoGeral(s.src); });
      kpPintarLista();
      return;
    }
    const f = e.target.closest('[data-kp-fonte]');
    if (f) { kp.fonte = f.dataset.kpFonte; kp.dist = ''; kp.modulo = ''; kp.inversor = ''; kpPintar(); document.getElementById('ckp-lst').scrollTop = 0; return; }
    const t = e.target.closest('[data-kp-tipo]');
    if (t) { kp.tipo = kp.tipo === t.dataset.kpTipo ? '' : t.dataset.kpTipo; kpPintar(); return; }
    const d = e.target.closest('[data-kp-de]');
    if (d) { kp.deModo = d.dataset.kpDe; kpPintar(); }
  }

  // % recalcula o R$ e o R$ recalcula o % (ao sair do campo). Mexer num kit desmarcado já marca.
  function kpMudou(e) {
    const filtro = e.target.closest('[data-kp-filtro]');
    if (filtro && kp) {
      kp[filtro.dataset.kpFiltro] = filtro.value;
      kpPintarLista();
      const lst = document.getElementById('ckp-lst'); if (lst) lst.scrollTop = 0;
      return;
    }
    const inp = e.target.closest('[data-kp-in]');
    if (!inp || !kp) return;
    const ch = inp.closest('[data-ch]').dataset.ch;
    const k = kpVisiveis().find((x) => x.chave === ch);
    if (!k) return;
    const v = lerNum(inp.value);
    const preco = inp.dataset.kpIn === 'pct' ? r2(k.hoje * (1 - v / 100)) : r2(v);
    if (!Number.isFinite(v) || !(preco > 0)) { toast('Valor inválido.'); kpPintarLista(); return; }
    // tipo: a exceção do modo desconto guarda do jeito que foi digitado (% vale por unidade; R$ é exato)
    kp.sel.set(ch, { src: k, preco, proprio: Math.abs(preco - precoGeral(k)) > 0.009, tipo: inp.dataset.kpIn === 'pct' ? 'pct' : 'rs', pctV: inp.dataset.kpIn === 'pct' ? v : NaN });
    kpPintarLista();
  }

  async function kpSalvar() {
    if (!kp || kp.salvando || kp.carregando) return;
    if (kp.desc) { kpSalvarDesconto(); return; }
    const linha = kp.camp.linha;
    kp.salvando = true;
    kpPintarRodape();
    try {
      const { data: fr, error: ef } = await supabaseClient.from('franquias').select('id').eq('ativo', true);
      if (ef) throw ef;
      const unidades = (fr || []).map((f) => f.id);
      if (!unidades.length) throw new Error('nenhuma unidade ativa');

      const novos = [];
      const velhos = [];
      kp.sel.forEach((s, chave) => {
        const k = s.src;
        const preco = r2(s.preco);
        const de = r2(Math.max(kp.deModo === 'hoje' ? k.hoje : (k.de || k.hoje), preco));
        const row = {
          categoria: k.categoria, name: k.name, brand: k.brand, power: k.power, type: k.type ?? null, description: k.description ?? null, tag: k.tag ?? null,
          franquia_id: k.franquia_id ?? null, modulo_id: k.modulo_id ?? null, modulo_qtd: k.modulo_qtd ?? null, inversor_id: k.inversor_id ?? null,
          inversor_qtd: k.inversor_qtd ?? null, distribuidora_id: k.distribuidora_id ?? null, linha, ativo: true, price: preco, list_price: de,
        };
        const c = kp.copias.get(chave);
        if (c) velhos.push({ id: c.id, ...row }); else novos.push(row);
      });

      // Em lotes: a plataforma inteira passa de 4 mil kits × 8 unidades, e cada
      // pedido ao banco tem 8 s. O botão mostra o andamento.
      const sair = [...kp.copias.entries()].filter(([ch, c]) => c.ativo !== false && !kp.sel.has(ch)).map(([, c]) => c.id);
      const lotes = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
      const L_PROD = 300;
      const L_PRECO = 1000;
      const L_IDS = 150; // o filtro de ids vai na URL
      const total = Math.ceil(novos.length / L_PROD) + Math.ceil(velhos.length / L_PROD)
        + Math.ceil((novos.length + velhos.length) * unidades.length / L_PRECO) + Math.ceil(sair.length / L_IDS);
      let feitos = 0;
      const passo = () => { feitos++; kp.progresso = total ? Math.min(99, Math.round(feitos / total * 100)) : 0; kpPintarRodape(); };

      const gravados = [];
      for (const lote of lotes(novos, L_PROD)) {
        const { data, error } = await supabaseClient.from('produtos').insert(lote).select('id, price, list_price');
        if (error) throw error;
        gravados.push(...(data || []));
        passo();
      }
      for (const lote of lotes(velhos, L_PROD)) {
        const { error } = await supabaseClient.from('produtos').upsert(lote, { onConflict: 'id' });
        if (error) throw error;
        gravados.push(...lote.map((x) => ({ id: x.id, price: x.price, list_price: x.list_price })));
        passo();
      }
      // mesmo preço em todas as unidades ativas (é o que o orçamento e o banco usam)
      const precos = [];
      gravados.forEach((p) => unidades.forEach((f) => precos.push({ produto_id: p.id, franquia_id: f, price: p.price, list_price: p.list_price })));
      for (const lote of lotes(precos, L_PRECO)) {
        const { error } = await supabaseClient.from('precos_franquia').upsert(lote, { onConflict: 'produto_id,franquia_id' });
        if (error) throw error;
        passo();
      }
      for (const lote of lotes(sair, L_IDS)) {
        const { error } = await supabaseClient.from('produtos').update({ ativo: false }).in('id', lote);
        if (error) throw error;
        passo();
      }

      const primeira = ![...kp.copias.values()].some((c) => c.ativo !== false);
      const n = kp.sel.size;
      kp.salvando = false;
      kpFechar();
      toast(primeira ? `${n} kit${n === 1 ? '' : 's'} na campanha ${ed?.nome || ''}. Os kits de hoje não mudaram.`.replace(/\s+\./, '.')
        : `Kits da campanha atualizados${sair.length ? ` (${sair.length} saíram)` : ''}.`);
      await carregarResumo();
      desenhar();
      if (typeof fetchProducts === 'function') fetchProducts().catch(() => {});
    } catch (err) {
      console.warn('[campanhas] Falha ao salvar os kits.', err);
      const parte = kp && kp.progresso > 0;
      if (kp) { kp.salvando = false; kp.progresso = 0; kpPintarRodape(); }
      toast(parte
        ? `O salvamento parou no meio (${String(err?.message || err)}). Feche, abra "Editar kits" de novo e salve para completar.`
        : `Não foi possível salvar os kits: ${String(err?.message || err)}`);
    }
  }

  function kpFecharDom() {
    const el = document.getElementById('ckp');
    if (el) el.remove();
    document.body.classList.remove('ckp-aberto');
  }
  function kpFechar() {
    if (kp && kp.salvando) return;
    kp = null;
    kpFecharDom();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && kp) kpFechar(); });

  function validar(c, publicar) {
    if (String(c.nome).trim().length < 2) return 'Dê um nome para a campanha.';
    if (String(c.etiqueta).trim().length < 2) return 'Escreva a etiqueta do selo (2 a 14 letras).';
    if (!/^[a-z0-9][a-z0-9-]{1,29}$/.test(c.linha) || ['catalogo', 'promocional'].includes(c.linha)) return 'O código na planilha precisa ter de 2 a 30 letras minúsculas, números ou hífen (e não pode ser catalogo nem promocional).';
    if (!c.inicio || !c.fim) return 'Preencha o começo e o fim.';
    if (ms(c.fim) <= ms(c.inicio)) return 'O fim precisa ser depois do começo.';
    if (!c.perfis.length) return 'Escolha pelo menos um grupo em "Quem pode usar".';
    if (Campanhas.ehDesconto(c)) {
      const p = c.desconto_pct == null ? 0 : Number(c.desconto_pct);
      if (!Number.isFinite(p) || p < 0 || p >= 100) return 'O desconto geral precisa ficar entre 0 e 99%.';
      if (Array.isArray(c.distribuidoras) && !c.distribuidoras.length) return 'Deixe pelo menos uma distribuidora na campanha.';
      if (publicar) {
        if (ms(c.fim) <= Date.now()) return 'O fim já passou: ajuste o período antes de publicar.';
        if (!(p > 0) && !(c.excecoes || []).length) return 'Dê o desconto geral (seção 4) antes de publicar.';
        if (c.kits_escopo === 'escolhidos' && !(c.kits_ids || []).length) return 'Escolha os kits da campanha (seção 4) ou marque "Todos do catálogo".';
      }
      return '';
    }
    if (publicar) {
      if (ms(c.fim) <= Date.now()) return 'O fim já passou: ajuste o período antes de publicar.';
      if (!(c.id && resumo[c.id] && resumo[c.id].kits > 0)) return 'Escolha os kits da campanha antes de publicar (seção 4, Kits da campanha).';
    }
    return '';
  }

  async function salvar(publicada) {
    if (salvando) return;
    const c = ed;
    c.nome = String(c.nome).trim(); c.etiqueta = String(c.etiqueta).trim().toUpperCase(); c.subtitulo = String(c.subtitulo || '').trim();
    const erro = validar(c, publicada);
    if (erro) { toast(erro); return; }
    // copias → desconto: as cópias saem de linha no banco (gatilho). Confirma uma vez.
    const salva = c.id && Campanhas.lista.find((x) => x.id === c.id);
    if (salva && !Campanhas.ehDesconto(salva) && Campanhas.ehDesconto(c) && !c._confirmouDesconto) {
      const nK = (resumo[c.id] || {}).kits || 0;
      const msg = `Passar ${c.nome} para desconto sobre o catálogo? ${nK ? `As ${nK} cópias de kit saem de linha (não são apagadas). ` : ''}As propostas já feitas continuam como estão.`;
      const run = () => { c._confirmouDesconto = true; salvar(publicada); };
      if (typeof showConfirmModal === 'function') showConfirmModal(msg, run, 'Passar para desconto');
      else Dialogo.confirmar(msg).then((ok) => { if (ok) run(); });
      return;
    }
    salvando = true;
    const payload = { nome: c.nome, etiqueta: c.etiqueta, subtitulo: c.subtitulo, cor: c.cor, visual: c.visual, inicio: c.inicio, fim: c.fim,
      linha: c.linha, contagem: c.contagem, efeito: c.efeito, fita: c.fita, validade_fim: c.validade_fim,
      tema_proposta: temTema(c.cor) && !!c.tema_proposta, perfis: c.perfis, publicada };
    if (Campanhas.ehDesconto(c)) {
      Object.assign(payload, {
        modo: 'desconto',
        desconto_pct: c.desconto_pct == null || c.desconto_pct === '' ? null : r2(c.desconto_pct),
        kits_escopo: c.kits_escopo === 'escolhidos' ? 'escolhidos' : 'todos',
        kits_ids: c.kits_escopo === 'escolhidos' ? (c.kits_ids || []) : [],
        distribuidoras: Array.isArray(c.distribuidoras) ? c.distribuidoras : null,
        excecoes: Array.isArray(c.excecoes) ? c.excecoes : [],
      });
    }
    try {
      const q = c.id
        ? supabaseClient.from('campanhas').update(payload).eq('id', c.id).select().single()
        : supabaseClient.from('campanhas').insert([payload]).select().single();
      const { data, error } = await q;
      if (error) throw error;
      ed = { ...data, _linhaManual: true };
      toast(publicada && !c.publicada ? 'Campanha publicada.' : !publicada && c.publicada ? 'Campanha fora do ar.' : 'Campanha salva.');
      await Promise.all([Campanhas.carregar(), carregarResumo()]);
      if (typeof orcamentoAberto === 'function' && orcamentoAberto() && typeof renderContent === 'function') renderContent();
      desenhar();
    } catch (err) {
      const m = String(err?.message || '');
      toast(/uma_por_vez|conflicting key|exclusion/i.test(m) ? 'Já tem outra campanha publicada nesse período. Só uma fica no ar por vez.'
        : /campanhas_linha_key|duplicate key/i.test(m) ? 'Esse código na planilha já é de outra campanha.'
        : /tema_proposta/i.test(m) ? 'Falta rodar a migration 20261111150000_campanhas_tema_proposta.sql no SQL Editor.'
        : /desconto_pct|kits_escopo|excecoes|campanhas_modo/i.test(m) ? 'Falta rodar a migration 20261209200000_campanhas_desconto.sql no SQL Editor.'
        : `Não foi possível salvar: ${m}`);
    } finally { salvando = false; }
  }

  function excluir() {
    const c = ed;
    if (!c?.id) return;
    const n = resumo[c.id] || {};
    const msg = `Excluir a campanha ${c.nome}? ${n.kits ? `Os ${n.kits} kits dela saem de linha (não são apagados). ` : ''}Isso não pode ser desfeito.`;
    const run = async () => {
      const { error } = await supabaseClient.from('campanhas').delete().eq('id', c.id);
      if (error) { toast(/foreign key|violates/i.test(error.message) ? 'Essa campanha já tem propostas: tire do ar em vez de excluir.' : `Não foi possível excluir: ${error.message}`); return; }
      toast('Campanha excluída.');
      ed = null; tela = 'lista';
      await Promise.all([Campanhas.carregar(), carregarResumo()]);
      desenhar();
    };
    if (typeof showConfirmModal === 'function') showConfirmModal(msg, run, 'Excluir');
    else Dialogo.confirmar(msg).then((ok) => { if (ok) run(); });
  }

  // chave liga/desliga (div em vez de label: o painel do admin reescreve texto de label)
  function alternar(row) {
    const k = row.dataset.toggle;
    const inp = row.querySelector('input');
    if (!ed || !k || !inp || inp.disabled) return;
    inp.checked = !inp.checked;
    row.setAttribute('aria-checked', String(inp.checked));
    ed[k] = inp.checked;
    pintarPrevia();
  }

  function ligar() {
    if (!cont || cont.dataset.campBound) return;
    cont.dataset.campBound = '1';
    cont.addEventListener('click', (e) => {
      const item = e.target.closest('[data-camp-id]');
      if (item) {
        const c = Campanhas.lista.find((x) => x.id === item.dataset.campId);
        if (c) { ed = { ...c, perfis: [...(c.perfis || [])], _linhaManual: true }; tela = 'editar'; desenhar(); window.scrollTo({ top: 0 }); }
        return;
      }
      const acao = e.target.closest('[data-camp-acao]')?.dataset.campAcao;
      if (acao === 'nova') { ed = novaCampanha(); tela = 'editar'; desenhar(); window.scrollTo({ top: 0 }); return; }
      if (acao === 'lista') { tela = 'lista'; ed = null; desenhar(); return; }
      if (acao === 'salvar') { salvar(Boolean(ed.publicada)); return; }
      if (acao === 'publicar') { salvar(true); return; }
      if (acao === 'despublicar') {
        const run = () => salvar(false);
        if (typeof showConfirmModal === 'function') showConfirmModal(`Tirar a campanha ${ed.nome} do ar? Os kits dela saem do orçamento na hora.`, run, 'Tirar do ar');
        else run();
        return;
      }
      if (acao === 'excluir') { excluir(); return; }
      if (acao === 'produtos') { if (typeof adminIrParaAbaProdutos === 'function') adminIrParaAbaProdutos(); return; }
      if (acao === 'kits') { kpAbrir(); return; }
      if (acao === 'para-desconto' && ed) {
        ed.modo = 'desconto';
        if (!Array.isArray(ed.excecoes)) ed.excecoes = [];
        desenhar();
        toast('Dê o desconto geral e salve. As cópias de kit saem de linha ao salvar; as propostas já feitas não mudam.');
        return;
      }
      if (!ed) return;
      const escopo = e.target.closest('[data-escopo]');
      if (escopo) {
        ed.kits_escopo = escopo.dataset.escopo === 'escolhidos' ? 'escolhidos' : 'todos';
        desenhar();
        if (ed.kits_escopo === 'escolhidos' && !(ed.kits_ids || []).length) kpAbrir();
        return;
      }
      const dd = e.target.closest('[data-dist]');
      if (dd && dists) {
        const id = dd.dataset.dist;
        const atuais = dists.filter((d) => distMarcada(ed, d.id)).map((d) => d.id);
        const novas = atuais.includes(id) ? atuais.filter((x) => x !== id) : [...atuais, id];
        if (!novas.length) { toast('Deixe pelo menos uma distribuidora na campanha.'); return; }
        // todas marcadas = null (vale também pra distribuidora nova que entrar depois)
        ed.distribuidoras = novas.length === dists.length ? null : novas;
        desenhar();
        return;
      }
      const exDel = e.target.closest('[data-exc-del]');
      if (exDel) {
        const i = Number(exDel.dataset.excDel);
        ed.excecoes = (ed.excecoes || []).filter((_, j) => j !== i);
        desenhar();
        return;
      }
      const vis = e.target.closest('[data-visual]');
      if (vis) { ed.visual = vis.dataset.visual; desenhar(); return; }
      const cor = e.target.closest('[data-cor]');
      if (cor) { ed.cor = cor.dataset.cor; desenhar(); return; }
      const perf = e.target.closest('[data-perfil]');
      if (perf) {
        const k = perf.dataset.perfil;
        ed.perfis = ed.perfis.includes(k) ? ed.perfis.filter((x) => x !== k) : [...ed.perfis, k];
        desenhar(); return;
      }
      const pv = e.target.closest('[data-prev]');
      if (pv) { prevAba = pv.dataset.prev; pintarPrevia(); return; }
      const tg = e.target.closest('[data-toggle]');
      if (tg) alternar(tg);
    });
    // chaves e itens da lista também pelo teclado
    cont.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const alvo = e.target.closest('[data-toggle], [data-camp-id]');
      if (!alvo || alvo !== e.target) return;
      e.preventDefault();
      alvo.click();
    });
    cont.addEventListener('input', (e) => {
      if (!ed) return;
      if (e.target.matches('[data-campo-pct]')) {
        const t = String(e.target.value || '').trim();
        const v = lerNum(t);
        ed.desconto_pct = !t ? null : Number.isFinite(v) ? v : ed.desconto_pct;
        const ex = cont.querySelector('[data-desc-ex]');
        if (ex) ex.textContent = exemploTexto(ed);
        return;
      }
      const campo = e.target.dataset.campo;
      if (!campo || e.target.type === 'datetime-local') return;
      let v = e.target.value;
      if (campo === 'etiqueta') {
        v = v.toUpperCase(); e.target.value = v;
        const cnt = e.target.parentNode.querySelector('[data-cnt]'); if (cnt) cnt.textContent = `${v.length}/14`;
        // código da planilha acompanha a etiqueta até alguém mexer nele
        if (!ed.id && !ed._linhaManual) {
          ed.linha = slug(v);
          const li = cont.querySelector('[data-campo="linha"]'); if (li) li.value = ed.linha;
        }
      }
      if (campo === 'linha') {
        // enquanto digita deixa o hífen do fim ("black-"); o acabamento é no change
        v = String(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+/, '').slice(0, 30);
        e.target.value = v;
        ed._linhaManual = true;
      }
      ed[campo] = v;
      pintarPrevia();
    });
    cont.addEventListener('change', (e) => {
      if (!ed) return;
      if (e.target.type === 'datetime-local') { const iso = deInput(e.target.value); if (iso) ed[e.target.dataset.campo] = iso; pintarPrevia(); return; }
      if (e.target.dataset.campo === 'linha') { ed.linha = slug(ed.linha); e.target.value = ed.linha; }
      const b = e.target.dataset.bool;
      if (b) { ed[b] = e.target.checked; if (b === 'fita') desenhar(); else pintarPrevia(); }
    });
  }

  async function renderAdminCampanhas(container) {
    cont = container;
    tela = 'lista'; ed = null;
    container.innerHTML = '<p class="camp-carregando">Carregando campanhas…</p>';
    ligar();
    await Promise.all([Campanhas.carregarLista(), carregarResumo()]);
    if (cont !== container) return;
    desenhar();
  }
  window.renderAdminCampanhas = renderAdminCampanhas;

  // tema claro/escuro trocado com o editor aberto: refaz a prévia
  new MutationObserver(() => { if (cont && document.body.contains(cont) && tela === 'editar') pintarPrevia(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
})();

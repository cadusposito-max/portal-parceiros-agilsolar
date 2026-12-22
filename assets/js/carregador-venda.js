// =======================================================================
// VENDA DO CARREGADOR VEICULAR (15/12/2026) — produto separado dos kits solares
// Orçamento próprio, proposta própria (/v/<código>) e venda própria.
// Banco: carregador_propostas (só por função). O preço é sempre recalculado no
// banco pelo centro de custo do carregador da unidade; o vendedor vê só o total.
// Ficha do cliente: crm.js e ui-v2-ficha.js chamam window.CarregadorVenda.
// =======================================================================
(function () {
  const PAG = {
    avista: 'À vista no Pix', cartao: 'Cartão de crédito', entrada_financiamento: 'Entrada + parcelas',
    boleto: 'Boleto', financiamento: 'Financiamento', outra: 'Outra forma',
  };
  const ST = {
    GERADA: ['file', 'Gerada', 'Gerada'], ENVIADA: ['send', 'Enviada', 'Enviada'],
    VISTA: ['eye', 'Cliente abriu', 'Abriu'], ACEITA: ['check', 'Vendida', 'Vendida'],
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const pct = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
  const ic = (n) => `<i data-lucide="${n}"></i>`;
  const dBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
  const toast = (m) => { if (typeof showToast === 'function') showToast(m); };
  const icones = () => { if (typeof queueAppLucideCreateIcons === 'function') queueAppLucideCreateIcons(); };
  const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const emDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoLocal(d); };
  // "7.274,32" / "7274,32" / "7274.32" → número (0 = vazio ou inválido)
  const num = (s) => {
    let t = String(s == null ? '' : s).replace(/[R$\s ]/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = Number(t);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  };
  const msgErro = (e) => (e && e.message) || 'Não deu certo. Tente de novo.';

  const lista = (clienteId) => ((state.carregadorVendas || {})[clienteId] || []);
  const acha = (id) => Object.values(state.carregadorVendas || {}).flat().find((p) => p.id === id) || null;
  const titulo = (p) => `${p.qtd}× ${(p.equipamento && p.equipamento.nome) || 'Carregador veicular'}`;
  const link = (p) => linkPublico('v/' + encodeURIComponent(p.codigo));

  function pode(client) {
    return Boolean(client && (state.isAdmin || state.canMob)
      && (typeof canOperateClientProposalFlow !== 'function' || canOperateClientProposalFlow(client)));
  }

  // Propostas do cliente (quem guarda em state.carregadorVendas é crmAtualizarClienteFresco,
  // para a ficha notar a mudança e redesenhar). Sem a chave, nem pergunta ao banco.
  async function buscar(clienteId) {
    if (!clienteId || !(state.isAdmin || state.canMob)) return null;
    const { data, error } = await supabaseClient.rpc('carregador_propostas_cliente', { p_cliente: clienteId });
    if (error) { console.warn('[carregador]', error.message); return null; }
    return Array.isArray(data) ? data : [];
  }
  const recarregarFicha = (clienteId) => crmAtualizarClienteFresco(clienteId);

  // ---------------------------------------------------------------- orçamento
  let O = null; // orçamento aberto
  let seq = 0, timer = null;

  // Janela, a partir da ficha do cliente. (No orçamento o carregador entra pela aba Avulso.)
  async function abrir(clienteId) {
    const client = (state.clientes || []).find((c) => String(c.id) === String(clienteId));
    if (!pode(client)) { toast('SEM PERMISSÃO PARA ESTE CLIENTE'); return; }
    O = { host: null, client, itens: null, comp: null, qtd: 1, inst: true, forma: 'avista', det: '', obs: '', val: emDias(7), valor: 0, cot: null, erro: '', calculando: false, gerando: false };
    const meu = O;
    janela('cvd-orc', corpo()); pintar();
    try {
      const { data, error } = await supabaseClient.rpc('carregador_catalogo', { p_franquia: client.franquia_id });
      if (error) throw error;
      if (O !== meu) return;
      O.itens = data || [];
      O.comp = O.itens[0] ? O.itens[0].id : null;
      if (!O.comp) O.erro = 'Nenhum carregador disponível. Confira em Configurações › Equipamentos.';
    } catch (e) { if (O !== meu) return; O.itens = []; O.erro = msgErro(e); }
    redesenhar();
    if (O.comp) cotar();
  }

  // Dentro da lista da aba Avulso (orcamento-avulso.js): linha compacta, o Gerar é o da aba.
  function avulsoAbrir(client, host, comp, itens, mudou) {
    if (!pode(client)) return;
    O = { host, av: mudou, client, itens, comp, qtd: 1, inst: true, forma: 'avista', det: '', obs: '', val: emDias(7), valor: 0, cot: null, erro: '', calculando: true, gerando: false };
    redesenhar();
    cotar();
  }
  function avulsoEstado() {
    if (!O || !O.av) return null;
    const item = O.itens.find((x) => x.id === O.comp);
    return { comp: O.comp, nome: item ? item.nome : 'Carregador', qtd: O.qtd, inst: O.inst, total: total(), calculando: O.calculando, pronto: prontoParaGerar(), erro: O.calculando ? '' : O.erro || (O.val ? '' : 'Informe a validade da proposta do carregador.') };
  }
  async function catalogo(franquia) {
    const { data, error } = await supabaseClient.rpc('carregador_catalogo', { p_franquia: franquia });
    if (error) { console.warn('[carregador]', error.message); return []; }
    return data || [];
  }

  async function cotar() {
    const meu = O, s = ++seq;
    if (!meu || !meu.comp) return;
    meu.calculando = true; meu.erro = ''; pintar();
    const { data, error } = await supabaseClient.rpc('carregador_orcamento', {
      p_franquia: meu.client.franquia_id, p_componente: meu.comp, p_qtd: meu.qtd, p_instalacao: meu.inst, p_valor: meu.valor || null,
    });
    if (O !== meu || s !== seq) return; // resposta velha
    meu.calculando = false;
    if (error) { meu.cot = null; meu.erro = msgErro(error); } else { meu.cot = data; meu.erro = data && data.pronto ? '' : (data && data.motivo) || ''; }
    pintar();
  }

  const total = () => (O && O.cot && O.cot.pronto ? (O.cot.gestao && O.valor ? O.valor : Number(O.cot.venda)) : 0);
  const prontoParaGerar = () => Boolean(O && O.comp && total() && !O.calculando && !O.gerando && O.val);

  const condicoes = () => `<div class="cvd-2"><label class="cvd-f">Pagamento<select onchange="CarregadorVenda.set('forma', this.value)">${['avista', 'cartao', 'entrada_financiamento'].map((k) => `<option value="${k}" ${k === O.forma ? 'selected' : ''}>${PAG[k]}</option>`).join('')}</select></label>
            <label class="cvd-f">Validade<input type="date" value="${O.val}" min="${emDias(0)}" max="${emDias(60)}" onchange="CarregadorVenda.set('val', this.value)"></label></div>
            <label class="cvd-f" id="cvd-det" ${O.forma === 'avista' ? 'hidden' : ''}>Combinado do pagamento (opcional)<input type="text" maxlength="200" placeholder="Ex.: entrada de R$ 2.000,00 + 5 parcelas" value="${esc(O.det)}" oninput="CarregadorVenda.set('det', this.value)"></label>
            <label class="cvd-f">Observação para o cliente (opcional)<textarea rows="2" maxlength="500" oninput="CarregadorVenda.set('obs', this.value)">${esc(O.obs)}</textarea></label>`;
  // Linha do carregador na lista da aba Avulso.
  function corpoAvulso(item) {
    return `<div class="av-car">
        <div class="av-car-l"><span class="pbp-ic">${ic('plug-zap')}</span>
          <div class="av-car-n"><b>${esc(item ? item.nome : 'Carregador')}</b><small>${esc((item && (item.resumo || item.marca)) || '')}</small></div>
          <span class="pbp-step"><button type="button" aria-label="Menos um" onclick="CarregadorVenda.qtd(-1)">−</button><span id="cvd-q" class="av-car-q">${O.qtd}</span><button type="button" aria-label="Mais um" onclick="CarregadorVenda.qtd(1)">+</button></span>
          <b id="cvd-total" class="av-car-t"></b>
          <button type="button" class="pbp-icon-btn is-danger" data-av-acao="tirar-carregador" title="Tirar o carregador" aria-label="Tirar o carregador">${ic('trash-2')}</button></div>
        <label class="av-chk"><input type="checkbox" ${O.inst ? 'checked' : ''} onchange="CarregadorVenda.set('inst', this.checked)"><span><b>Com instalação</b><small>Desmarque se o cliente tem eletricista próprio: os custos da instalação saem do preço.</small></span></label>
        <div id="cvd-res"></div>
        <details class="av-det"><summary>Pagamento, validade e observação do carregador</summary><div>${condicoes()}</div></details>
      </div>`;
  }

  function corpo() {
    const c = O.client;
    const item = (O.itens || []).find((x) => x.id === O.comp);
    if (O.av) return corpoAvulso(item);
    const cidade = [c.cidade, c.uf].filter(Boolean).join('/');
    const itens = O.itens || [];
    return `<header class="cvd-h"><div><h3>Proposta do carregador</h3><small>${esc(c.nome)}${cidade ? ' · ' + esc(cidade) : ''}</small></div>
        <button type="button" class="v2-sq" onclick="CarregadorVenda.fechar()" aria-label="Fechar">${ic('x')}</button></header>
      <div class="cvd-g">
        <div class="cvd-col">
          <section class="cvd-card"><h4>${ic('plug-zap')}Carregador</h4>
            ${itens.length > 1 ? `<label class="cvd-f">Modelo<select onchange="CarregadorVenda.set('comp', this.value)">${itens.map((x) => `<option value="${esc(x.id)}" ${x.id === O.comp ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label>` : ''}
            ${item ? `<div class="cvd-prod"><span class="cvd-ico">${ic('plug-zap')}</span><div><b>${esc(item.nome)}</b><small>${esc(item.resumo || item.marca || '')}</small></div>
              <div class="cvd-qtd"><button type="button" aria-label="Menos um" onclick="CarregadorVenda.qtd(-1)">−</button><span id="cvd-q">${O.qtd}</span><button type="button" aria-label="Mais um" onclick="CarregadorVenda.qtd(1)">+</button></div></div>`
        : `<p class="cvd-mut">${O.itens ? 'Nenhum carregador disponível.' : 'Carregando…'}</p>`}
            <label class="cvd-sw"><input type="checkbox" ${O.inst ? 'checked' : ''} onchange="CarregadorVenda.set('inst', this.checked)"><span><b>Com instalação</b><small>Desmarque se o cliente tem eletricista próprio: os custos da instalação saem do preço.</small></span></label>
          </section>
          <section class="cvd-card"><h4>${ic('calendar-check')}Condições</h4>
            ${condicoes()}
          </section>
        </div>
        <aside class="cvd-card cvd-res"><h4>${ic('receipt')}Resumo</h4><div id="cvd-res"></div>
          <button type="button" id="cvd-ok" class="btn btn-primary" onclick="CarregadorVenda.gerar()">${ic('send')}<span>Gerar proposta</span></button></aside>
      </div>`;
  }

  // Só o lado do resumo muda a cada conta (não tira o foco dos campos).
  function pintar() {
    const el = document.getElementById('cvd-res');
    if (!el || !O) return;
    const r = O.cot, ok = total() > 0, res = r && r.resultado;
    const item = (O.itens || []).find((x) => x.id === O.comp);
    const abaixo = res && Number(res.margem) < Number(res.margem_min);
    const campo = document.activeElement && document.activeElement.id === 'cvd-valor';
    const q = document.getElementById('cvd-q'); if (q) q.textContent = O.qtd;
    const linhas = `<div class="cvd-l"><span>${O.qtd}× ${esc(item ? item.nome : 'Carregador')}</span><em>Incluso</em></div>${O.inst ? '<div class="cvd-l"><span>Instalação completa</span><em>Incluso</em></div>' : ''}
      <div class="cvd-tot"><span>Total</span><b id="cvd-total">${O.calculando ? 'Calculando…' : ok ? brl(total()) : '—'}</b></div>`;
    const custo = res ? `<div class="cvd-int"><small class="cvd-int-t">${ic('lock')}Só a gestão vê</small>
        <label class="cvd-f">Mudar o preço (opcional)<input id="cvd-valor" type="text" inputmode="decimal" placeholder="${brl(r.venda)}" value="${O.valor ? O.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''}" oninput="CarregadorVenda.valor(this.value)"></label>
        <div id="cvd-int-n">${internoHTML(res)}</div></div>` : '';
    const aviso = O.erro && !O.calculando ? `<div class="cvd-av">${ic('alert-triangle')}<span>${esc(O.erro)}${r && !r.pronto && (state.isAdmin || state.isGestor) ? ' Preencha em Financeiro › Configurações › Carregador.' : ''}</span></div>` : '';
    if (campo && res) { // digitando o preço: troca só os números
      document.getElementById('cvd-total').textContent = O.calculando ? 'Calculando…' : brl(total());
      document.getElementById('cvd-int-n').innerHTML = internoHTML(res);
    } else if (!campo || !O.calculando) {
      el.innerHTML = (O.av ? '' : linhas) + aviso + custo;
    }
    if (O.av) {
      document.getElementById('cvd-total').textContent = O.calculando ? 'Calculando…' : ok ? brl(total()) : '—';
      O.av();
    }
    el.classList.toggle('abaixo', Boolean(abaixo));
    const b = document.getElementById('cvd-ok');
    if (b) { b.disabled = !prontoParaGerar(); b.querySelector('span').textContent = O.gerando ? 'Gerando…' : 'Gerar proposta'; }
    icones();
  }
  function internoHTML(res) {
    const l = (t, v) => `<div><span>${t}</span><span>${v}</span></div>`;
    const custos = Number(res.instalacao) + Number(res.outros);
    return `<div class="cvd-n">${l('Carregador com frete', brl(res.carregador))}${custos ? l('Instalação e outros custos', brl(custos)) : ''}${Number(res.imposto) ? l('Imposto', brl(res.imposto)) : ''}${Number(res.comissao) ? l('Comissão', brl(res.comissao)) : ''}${Number(res.deducoes) ? l('Deduções', brl(res.deducoes)) : ''}
      ${l(`<b>Sobra · ${pct(res.margem)}</b>`, `<b>${brl(res.sobra)}</b>`)}</div>
      ${Number(res.margem) < Number(res.margem_min) ? `<div class="cvd-av">${ic('alert-triangle')}<span>Abaixo da margem mínima da unidade (${pct(res.margem_min)}).</span></div>` : ''}`;
  }

  function set(campo, v) {
    if (!O) return;
    O[campo] = v;
    if (campo === 'comp' || campo === 'inst') { O.valor = 0; if (campo === 'comp') redesenhar(); cotar(); return; }
    if (campo === 'forma') { const d = document.getElementById('cvd-det'); if (d) d.hidden = v === 'avista'; }
    if (campo === 'val') pintar();
  }
  function qtd(d) {
    if (!O) return;
    const n = Math.min(20, Math.max(1, O.qtd + d));
    if (n === O.qtd) return;
    O.qtd = n; O.valor = 0;
    cotar();
  }
  function valor(txt) {
    if (!O) return;
    O.valor = num(txt);
    clearTimeout(timer);
    O.calculando = true; seq++; // o número da tela já não vale
    const b = document.getElementById('cvd-ok'); if (b) b.disabled = true;
    timer = setTimeout(cotar, 350);
  }

  // opts.silencioso: a aba Avulso gera duas propostas e mostra as duas juntas; devolve { id, link } ou dá erro.
  async function gerar(opts) {
    const calado = Boolean(opts && opts.silencioso);
    if (!prontoParaGerar()) { if (calado) throw new Error(O && O.erro || 'O preço do carregador ainda não saiu.'); return; }
    const meu = O;
    meu.gerando = true; pintar();
    try {
      const { data, error } = await supabaseClient.rpc('carregador_proposta_criar', { p: {
        cliente_id: meu.client.id, componente_id: meu.comp, qtd: meu.qtd, instalacao: meu.inst,
        ...(meu.cot.gestao && meu.valor ? { valor: meu.valor } : {}),
        forma_pagamento: meu.forma, pagamento_detalhes: meu.forma === 'avista' ? '' : meu.det, observacao: meu.obs, validade: meu.val,
      } });
      if (error) throw error;
      if (calado) {
        if (O === meu) fechar();
        recarregarFicha(meu.client.id).catch((e) => console.warn('[carregador]', e));
        return { id: data.id, link: link(data) };
      }
      const naTela = O === meu && meu.host;
      if (O === meu) fechar();
      if (naTela) await openCrm360(meu.client.id, 'propostas'); // sai do orçamento e mostra a ficha
      await recarregarFicha(meu.client.id);
      if (_crm360ClientId === meu.client.id) crmSet360Tab('propostas');
      pronta(acha(data.id) || { ...data, qtd: meu.qtd, cliente: meu.client.id }, meu.client);
    } catch (e) {
      meu.gerando = false;
      if (O === meu) { meu.erro = msgErro(e); pintar(); } else if (!calado) toast(msgErro(e));
      if (calado) throw e;
    }
  }

  function pronta(p, client) {
    janela('cvd-pronta', `<header class="cvd-h"><div><h3>Proposta gerada</h3><small>${esc(p.numero)} · ${brl(p.valor)}</small></div>
        <button type="button" class="v2-sq" onclick="CarregadorVenda.fechar()" aria-label="Fechar">${ic('x')}</button></header>
      <p class="cvd-mut">Envie o link para ${esc(client.nome)}. Quando o cliente abrir ou aprovar, você recebe um aviso.</p>
      <div class="cvd-link">${esc(link(p))}</div>
      <div class="cvd-acts"><a class="btn btn-secondary" href="${esc(link(p))}" target="_blank" rel="noopener">${ic('external-link')}Abrir</a>
        <button type="button" class="btn btn-secondary" onclick="CarregadorVenda.enviar('${p.id}', 'link')">${ic('copy')}Copiar link</button>
        <button type="button" class="btn btn-primary" onclick="CarregadorVenda.enviar('${p.id}', 'whatsapp')">${ic('message-circle')}WhatsApp</button></div>`, 'peq');
  }

  // ---------------------------------------------------------------- ações do cartão
  async function acao(id, nome, dados) {
    const p = acha(id);
    const { error } = await supabaseClient.rpc('carregador_acao', { p_id: id, p_acao: nome, p_dados: dados || {} });
    if (error) throw error;
    const cid = Object.keys(state.carregadorVendas || {}).find((k) => lista(k).includes(p));
    if (cid) await recarregarFicha(cid);
  }
  async function enviar(id, via) {
    const p = acha(id);
    if (!p) return;
    if (via === 'whatsapp') {
      const cid = Object.keys(state.carregadorVendas).find((k) => lista(k).includes(p));
      const client = (state.clientes || []).find((c) => String(c.id) === String(cid));
      const fone = digitsOnly(client && client.telefone || '');
      if (fone.length < 10) { toast('CLIENTE SEM WHATSAPP CADASTRADO'); return; }
      const nome = String(client.nome || 'cliente').trim().split(' ')[0];
      const msg = `Olá, ${nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase()}! Segue a sua proposta do carregador para carro elétrico da Ágil Solar: ${link(p)}\nQualquer dúvida, é só me chamar por aqui.`;
      window.open(`https://wa.me/55${fone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
    } else {
      copiarTextoBlindado(link(p));
      toast('LINK DA PROPOSTA COPIADO!');
    }
    try { await acao(id, 'enviada'); } catch (e) { console.warn('[carregador]', e); }
  }

  const marcarEnviada = (id) => acao(id, 'enviada').catch((e) => console.warn('[carregador]', e));

  function vender(id) {
    const p = acha(id);
    if (!p) return;
    janela('cvd-vender', `<header class="cvd-h"><div><h3>Registrar venda do carregador</h3><small>${esc(p.numero)} · ${esc(titulo(p))}</small></div>
        <button type="button" class="v2-sq" onclick="CarregadorVenda.fechar()" aria-label="Fechar">${ic('x')}</button></header>
      <div class="cvd-tot"><span>Valor da venda</span><b>${brl(p.valor)}</b></div>
      <div class="cvd-2"><label class="cvd-f">Forma de pagamento<select id="cvd-v-f">${Object.keys(PAG).map((k) => `<option value="${k}" ${k === p.forma_pagamento ? 'selected' : ''}>${PAG[k]}</option>`).join('')}</select></label>
      <label class="cvd-f">Data da venda<input id="cvd-v-d" type="date" value="${emDias(0)}" min="${isoLocal(new Date(p.created_at))}" max="${emDias(0)}"></label></div>
      <label class="cvd-f">Combinado do pagamento (opcional)<input id="cvd-v-o" type="text" maxlength="200" value="${esc(p.pagamento_detalhes || '')}"></label>
      <p class="cvd-mut">Entra em Financeiro › A receber com a etiqueta Carregador. Não conta como venda de kit solar.</p>
      <div class="cvd-av" id="cvd-v-e" hidden></div>
      <div class="cvd-acts"><button type="button" class="btn btn-primary" id="cvd-v-ok" onclick="CarregadorVenda.confirmarVenda('${p.id}')">${ic('trophy')}Registrar venda</button></div>`, 'peq');
  }
  async function confirmarVenda(id) {
    const b = document.getElementById('cvd-v-ok'), e = document.getElementById('cvd-v-e');
    if (!b || b.disabled) return;
    b.disabled = true; e.hidden = true;
    try {
      await acao(id, 'vender', {
        forma_pagamento: document.getElementById('cvd-v-f').value,
        pagamento_detalhes: document.getElementById('cvd-v-o').value,
        data: document.getElementById('cvd-v-d').value,
      });
      fechar();
      crmSet360Tab('vendas');
      toast('VENDA DO CARREGADOR REGISTRADA!');
    } catch (err) { b.disabled = false; e.hidden = false; e.textContent = msgErro(err); }
  }
  const comConfirmacao = (id, nome, msg, rot, ok) => showConfirmModal(msg, async () => {
    try { await acao(id, nome); toast(ok); } catch (e) { toast(msgErro(e)); }
  }, rot);
  function desfazer(id) {
    comConfirmacao(id, 'desfazer', 'Desfazer a venda deste carregador? O título sai de A receber e a comissão é apagada. A proposta continua na ficha.', 'DESFAZER VENDA', 'VENDA DESFEITA');
  }
  function excluir(id) {
    comConfirmacao(id, 'excluir', 'Excluir esta proposta do carregador? O link do cliente para de funcionar.', 'EXCLUIR', 'PROPOSTA EXCLUÍDA');
  }

  // ---------------------------------------------------------------- cartões na ficha
  const abertas = new Set();
  function expandir(id) {
    const on = !abertas.has(id);
    if (on) abertas.add(id); else abertas.delete(id);
    const el = document.querySelector(`.crm-pa[data-cv="${CSS.escape(id)}"]`);
    if (!el) return;
    el.classList.toggle('aberta', on);
    el.querySelector('.crm-pa-seta').setAttribute('aria-expanded', String(on));
  }
  function cartao(p) {
    const [ico, rot, curto] = ST[p.status] || ST.GERADA;
    const vendida = p.status === 'ACEITA';
    const on = abertas.has(p.id);
    const cls = p.status.toLowerCase();
    const menu = [['copy', 'Copiar link', `CarregadorVenda.enviar('${p.id}', 'link')`], ['message-circle', 'Mandar no WhatsApp', `CarregadorVenda.enviar('${p.id}', 'whatsapp')`]];
    if (vendida && p.gestao) menu.push(['undo-2', 'Desfazer venda', `CarregadorVenda.desfazer('${p.id}')`, true]);
    if (!vendida) menu.push(['trash-2', 'Excluir proposta', `CarregadorVenda.excluir('${p.id}')`, true]);
    const vezes = Number(p.vista_count) || 0;
    const info = vendida ? ['check', p.aceite_via === 'cliente' ? `${p.aceite_nome} aprovou em ${dBR(p.venda_em)}` : `Venda registrada em ${dBR(p.venda_em)}`]
      : p.vencida ? ['calendar-x', `Venceu em ${dBR(p.validade)}`]
        : vezes ? ['eye', `Cliente abriu ${vezes} ${vezes > 1 ? 'vezes' : 'vez'}`]
          : ['clock', `Válida até ${dBR(p.validade)}`];
    return `<div class="crm-pa ${cls} ${on ? 'aberta' : ''}" data-cv="${p.id}">
      <div class="crm-pa-top" onclick="if (!event.target.closest('a, button')) CarregadorVenda.expandir('${p.id}')">
        <div class="crm-pa-ico cvd-pa-ico">${ic('plug-zap')}</div>
        <div class="crm-pa-tit"><b><span class="cvd-tag">Carregador</span>${esc(titulo(p))}</b>
          <small>${esc(p.numero)} · ${p.instalacao ? 'com instalação' : 'sem instalação'} · ${dBR(p.created_at)} por ${esc(String(p.vendedor || '').split(' ')[0])}</small></div>
        <div class="crm-pa-lado"><span class="crm-pa-resumo"><b>${brl(p.valor)}</b></span>
          <span class="crm-pa-chip ${cls}">${ic(ico)}<span class="crm-pa-chip-full">${rot}</span><span class="crm-pa-chip-curto">${curto}</span></span></div>
        <a href="${esc(link(p))}" target="_blank" rel="noopener" title="Ver como o cliente vê" class="btn btn-secondary btn-sm crm-pa-abrir">${ic('external-link')}<span class="crm-pa-txt">Abrir</span></a>
        <button type="button" class="btn btn-secondary btn-icon crm-pa-seta" title="Ver detalhes" aria-expanded="${on}" onclick="CarregadorVenda.expandir('${p.id}')">${ic('chevron-down')}</button>
      </div>
      <div class="crm-pa-corpo">
        <div class="crm-pa-num"><div><span>Pagamento</span><strong title="${esc(p.pagamento_detalhes || '')}">${PAG[p.forma_pagamento] || '—'}</strong></div>
          <div><span>${p.margem == null ? 'Instalação' : 'Margem prevista'}</span><strong>${p.margem == null ? (p.instalacao ? 'Inclusa' : 'Por conta do cliente') : pct(p.margem)}</strong></div>
          <div class="val"><span>Valor</span><strong>${brl(p.valor)}</strong></div></div>
        ${p.pagamento_detalhes ? `<p class="cvd-comb">${ic('wallet')}${esc(p.pagamento_detalhes)}</p>` : ''}
        <div class="crm-pa-pe"><span class="crm-pa-info ${cls}" style="margin-left:0">${ic(info[0])}${esc(info[1])}</span>
          <div class="crm-pa-acoes">${!vendida && !state.isParceiro ? `<button type="button" class="btn btn-secondary btn-sm" onclick="CarregadorVenda.vender('${p.id}')">${ic('trophy')}Vendeu</button>` : ''}
            <a href="${esc(link(p))}?pdf=1" target="_blank" rel="noopener" title="Baixar PDF" class="btn btn-secondary btn-sm">${ic('file-down')}<span class="crm-pa-txt">PDF</span></a>
            ${crmMenuHTML(menu)}</div></div>
      </div></div>`;
  }
  const bloco = (tit, ps) => (ps.length ? `<div class="cvd-sep">${ic('plug-zap')}${tit}</div>${ps.map(cartao).join('')}` : '');
  const propostasHTML = (cid) => bloco('Carregador veicular', lista(cid));
  const vendidos = (cid) => lista(cid).filter((p) => p.status === 'ACEITA');
  const vendasHTML = (cid) => bloco('Vendas de carregador', vendidos(cid));
  const botao = (client, cls) => (pode(client) ? `<button type="button" onclick="CarregadorVenda.abrir('${client.id}')" class="btn btn-secondary btn-sm ${cls || ''}">${ic('plug-zap')} Proposta do carregador</button>` : '');

  // ---------------------------------------------------------------- janela
  function janela(id, html, tam) {
    let s = document.getElementById('cvd-scrim');
    if (!s) {
      s = document.createElement('div'); s.id = 'cvd-scrim';
      s.addEventListener('mousedown', (e) => { if (e.target === s && s.dataset.jan !== 'cvd-orc') fechar(); });
      document.body.appendChild(s);
    }
    if (id !== 'cvd-orc') O = null;
    s.dataset.jan = id;
    s.innerHTML = `<div class="cvd-jan ${tam || ''}" role="dialog" aria-modal="true">${html}</div>`;
    document.addEventListener('keydown', tecla);
    icones();
  }
  function redesenhar() { const j = O && (O.host || document.querySelector('#cvd-scrim .cvd-jan')); if (j) { j.innerHTML = corpo(); pintar(); } }
  function tecla(e) { if (e.key === 'Escape') fechar(); }
  function fechar() {
    O = null; seq++; clearTimeout(timer);
    document.removeEventListener('keydown', tecla);
    const s = document.getElementById('cvd-scrim'); if (s) s.remove();
  }

  window.CarregadorVenda = {
    PAG, pode, lista, vendidos, buscar, abrir, fechar, set, qtd, valor, gerar, enviar, vender, confirmarVenda, desfazer, excluir, expandir,
    propostasHTML, vendasHTML, botao, avulsoAbrir, avulsoEstado, catalogo, marcarEnviada,
  };
})();

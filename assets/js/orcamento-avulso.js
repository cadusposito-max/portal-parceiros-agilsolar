// ==========================================
// ORÇAMENTO · ABA AVULSO (22/12/2026)
// ==========================================
// Uma lista só: o vendedor põe o que o cliente vai levar e o tipo da proposta sai do
// que está nela. Usa o rascunho da personalizada (proposta-builder.js), as contas do kit
// montado (kit-montado.js) e a venda do carregador (carregador-venda.js).
//  - módulo + inversor do catálogo: preço do kit calculado no banco (kit_montado_cotar);
//    admin e franqueado podem digitar outro valor;
//  - produto solto (módulo, bateria, inversor, serviço): "proposta de produto", sem kWp,
//    economia nem retorno (custom_config.tipo = 'produto');
//  - carregador: proposta e venda próprias. Kit + carregador = duas propostas.
// Estado da tela: _pbDraft().av (zera com o rascunho, a cada cliente).

const _avPrecos = new Map();   // chave da montagem -> { carregando } | resposta do banco
let _avTimer = null;
let _avCarregando = false, _avCarregou = false, _avVez = 0;
let _avCarros = { cliente: null, itens: [] };
let _avSig = '';

const _av = (d = _pbDraft()) => (d.av || (d.av = {}));
const _avBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const _avPl = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function _avPodeCarro() { return typeof _orcamentoPodeCarregador === 'function' && _orcamentoPodeCarregador(); }
function _avPodeKit() { return !state.isParceiro && typeof kitMontadoPermitido === 'function' && kitMontadoPermitido(); }
function _avPodeDigitar() { return !state.isParceiro && canUsePersonalizada(); }
function avulsoPode() { return _avPodeDigitar() || _avPodeKit() || _avPodeCarro(); }
function avulsoAtivo() {
  return state.pbProposalMode === PB_PROPOSAL_MODES.PERSONALIZADA && typeof orcamentoAberto === 'function' && orcamentoAberto();
}
const _avCarro = () => (window.CarregadorVenda && avulsoAtivo() ? CarregadorVenda.avulsoEstado() : null);

// ---------- o que tem na lista ----------
function _avAnalise(d = _pbDraft()) {
  const itens = (d.itens || []).filter((i) => _pbNum(i.qtd) > 0);
  const de = (t) => itens.filter((i) => i.tipo === t);
  const mods = de('modulo'), invs = de('inversor'), kits = de('kit'), bats = de('bateria');
  const av = _av(d);
  const modelos = new Set(mods.map((i) => String(i.ref_id)));
  const placas = mods.reduce((s, i) => s + Math.round(_pbNum(i.qtd)), 0);
  // "Conjunto": só módulo (um modelo) e inversor do catálogo, sem híbrido. É o que o banco calcula.
  const soCatalogo = itens.every((i) => i.origem === 'componente' && (i.tipo === 'modulo' || i.tipo === 'inversor'));
  const conjunto = _avPodeKit() && mods.length > 0 && invs.length > 0 && soCatalogo && modelos.size === 1 && d.sistema !== 'hibrido';
  const potManual = Boolean(d.potenciaManual) && _pbNum(d.potencia) > 0;
  const sistema = kits.length > 0 || (mods.length > 0 && (invs.length > 0 || Boolean(av.ampliacao))) || potManual || Boolean(d.potenciaEditando);
  return { itens, mods, invs, kits, bats, placas, conjunto, tipo: !itens.length ? '' : sistema ? 'sistema' : 'produto' };
}

function avulsoTipo(d = _pbDraft()) { return _avAnalise(d).tipo; }

// ---------- kit calculado ----------
const _avDists = () => (typeof kitMontadoDistribuidoras === 'function' ? kitMontadoDistribuidoras().filter((d) => d.provedor === 'calculo') : []);
const _avTelChave = (t) => t.telhado + (t.linha === 'flex' ? '|flex' : '');

// Distribuidoras que têm TODAS as peças da lista, com o telhado escolhido e a conferência das placas.
function _avMontagem(a, d = _pbDraft()) {
  const av = _av(d);
  const modId = String(a.mods[0].ref_id);
  const linhas = [];
  a.invs.forEach((i) => {
    const id = String(i.ref_id), ja = linhas.find((l) => l.id === id), q = Math.round(_pbNum(i.qtd));
    if (ja) ja.qtd += q; else linhas.push({ id, qtd: q });
  });
  const cands = _avDists().map((dist) => {
    const o = _km.opcoes[dist.id];
    const mod = o?.modulos?.find((m) => m.id === modId);
    if (!mod || !linhas.every((l) => o.inversores.some((i) => i.id === l.id))) return null;
    return { dist, o, mod, tels: _kmTelhados(o, mod, dist.id) };
  }).filter(Boolean);
  const telhados = [];
  cands.forEach((c) => c.tels.forEach((t) => { if (!telhados.some((x) => x.chave === _avTelChave(t))) telhados.push({ chave: _avTelChave(t), nome: t.nome }); }));
  telhados.sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'));
  const inicial = typeof _pbEstrutura !== 'undefined' ? _pbEstrutura.telhado : 'ceramico';
  const tel = [av.tel, inicial, 'ceramico', telhados[0]?.chave].find((k) => k && telhados.some((t) => t.chave === k)) || '';
  cands.forEach((c) => {
    c.tel = c.tels.find((t) => _avTelChave(t) === tel) || null;
    c.conf = c.tel ? _kmAnalisar(c.o, c.mod, { n: a.placas, linhas, tel: c.tel }) : { linhas: [], erros: ['sem esse telhado'], avisos: [], resumo: '' };
    c.chave = c.tel ? JSON.stringify([c.dist.id, modId, a.placas, c.tel.id, linhas.map((l) => [l.id, l.qtd])]) : '';
    c.preco = c.conf.erros.length ? null : _avPrecos.get(c.chave) || null;
  });
  const validas = cands.filter((c) => c.tel && !c.conf.erros.length);
  const comPreco = validas.filter((c) => c.preco?.ok).sort((x, y) => Number(x.preco.preco) - Number(y.preco.preco));
  const escolhida = comPreco.find((c) => c.dist.id === av.dist) || comPreco[0] || null;
  const carregando = _avCarregando || !_avCarregou || validas.some((c) => !c.preco || c.preco.carregando);
  let erro = '';
  if (_avCarregou && cands.length && !comPreco.length && !carregando) {
    erro = cands.find((c) => c.tel && c.conf.erros.length)?.conf.erros[0] || validas.find((c) => c.preco?.erros?.length)?.preco.erros[0] || 'Não foi possível calcular o preço deste kit.';
  }
  return { modId, linhas, cands, validas, comPreco, telhados, tel, escolhida, carregando, erro, semDist: _avCarregou && !_avCarregando && !cands.length };
}

function _avArgs(c, m, a, salvar) {
  const args = { p_distribuidora_id: c.dist.id, p_modulo_id: m.modId, p_placas: a.placas, p_inversores: m.linhas, p_estrutura_id: c.tel.id, p_salvar: salvar };
  if (state.isAdmin && (state.adminKitsFranquia || state.franquiaId)) args.p_franquia_id = state.adminKitsFranquia || state.franquiaId;
  return args;
}

function _avCalcular(m, a) {
  const faltam = m.validas.filter((c) => !_avPrecos.has(c.chave));
  clearTimeout(_avTimer);
  if (!faltam.length) return;
  _avTimer = setTimeout(async () => {
    faltam.forEach((c) => _avPrecos.set(c.chave, { carregando: true }));
    await Promise.all(faltam.map(async (c) => {
      let r;
      try {
        const { data, error } = await supabaseClient.rpc('kit_montado_cotar', _avArgs(c, m, a, false));
        r = error ? { ok: false, erros: [error.message || 'Não foi possível calcular o preço.'], falhou: true } : (data || { ok: false, erros: ['Sem resposta do cálculo.'], falhou: true });
      } catch (e) { r = { ok: false, erros: ['Sem conexão para calcular o preço.'], falhou: true }; }
      _avPrecos.set(c.chave, r);
    }));
    avulsoAtualizar();
  }, 300);
}

// Falha de rede não fica guardada: a próxima mudança (ou o botão) calcula de novo.
function avulsoRecalcular() {
  [..._avPrecos.entries()].forEach(([k, v]) => { if (v.falhou) _avPrecos.delete(k); });
  _avDists().forEach((d) => { if (_km.opcoes[d.id]?.erro) delete _km.opcoes[d.id]; });
  _avCarregou = false;
  _avCarregar();
  avulsoAtualizar();
}

// Peças das distribuidoras, telhados e carregadores. Uma vez por abertura do orçamento.
async function _avCarregar() {
  if (_avCarregando || _avCarregou) return;
  _avCarregando = true;
  const vez = _avVez;
  try {
    if (typeof carregarCatalogoDistribuidoras === 'function') await carregarCatalogoDistribuidoras();
    await Promise.all([
      _pbCarregarEquipamentos(),
      _avTelhados(),
      ...(_avPodeKit() ? _avDists().map((d) => _kmCarregar(d)) : []),
      _avCarregarCarros(),
    ]);
  } catch (e) { console.warn('[avulso] catálogo', e); }
  if (vez !== _avVez) return; // o orçamento foi reaberto no meio: vale o carregamento novo
  _avCarregando = false; _avCarregou = true;
  avulsoAtualizar();
  if (!document.getElementById('pb-catalogo')?.classList.contains('hidden')) renderPBCatalogo();
}
// A lista de telhados pode já estar sendo buscada pelo catálogo: espera ela chegar.
async function _avTelhados() {
  if (!_avPodeKit() || typeof pbEstruturaCarregarOpcoes !== 'function') return;
  for (let n = 0; n < 50 && !_pbEstrutura.opcoes; n++) {
    await pbEstruturaCarregarOpcoes();
    if (!_pbEstrutura.opcoes) await new Promise((r) => setTimeout(r, 200));
  }
}
async function _avCarregarCarros() {
  const c = state.pbActiveClient;
  if (!c || !_avPodeCarro() || _avCarros.cliente === c.id) return;
  const itens = await CarregadorVenda.catalogo(c.franquia_id);
  if (state.pbActiveClient?.id === c.id) _avCarros = { cliente: c.id, itens };
}

// Preços e listas novos a cada orçamento aberto (o admin pode ter mudado custo ou catálogo).
function avulsoReset() {
  clearTimeout(_avTimer);
  _avPrecos.clear();
  _avVez++;
  _avCarregando = false; _avCarregou = false; _avSig = '';
  _avCarros = { cliente: null, itens: [] };
  if (typeof _km !== 'undefined') _km.opcoes = {};
  if (typeof pbCatEquipLimpar === 'function') pbCatEquipLimpar();
  _avSemCarro();
}
function _avSemCarro() {
  if (window.CarregadorVenda && CarregadorVenda.avulsoEstado()) CarregadorVenda.fechar();
  const host = document.getElementById('av-carregador');
  if (host) host.innerHTML = '';
}

// ---------- preço digitado do kit inteiro ----------
function _avDigitado(a, m, d = _pbDraft()) {
  return a.conjunto && _avPodeDigitar() && (Boolean(_av(d).digitado) || Boolean(m?.semDist));
}
// Itens que valem na conta: kit com valor único grava as peças sem preço e o valor na linha da instalação.
function avulsoItensDaConta(d) {
  const itens = d.itens || [];
  if (!avulsoAtivo()) return itens;
  const a = _avAnalise(d);
  if (!a.conjunto) return itens;
  const m = _avMontagem(a, d);
  if (!_avDigitado(a, m, d)) return itens;
  return itens.map((i) => ({ ...i, preco: 0 })).concat([{
    uid: 'av-kit', origem: 'manual', ref_id: null, tipo: 'estrutura', descricao: 'Estrutura, cabos, proteções e instalação',
    qtd: 1, preco: _pbNum(_av(d).valorKit), potencia_kwp_un: 0,
  }]);
}

// "12× Hanersun 620 W + mão de obra": nome da proposta de produto.
// Nome de um item como o cliente lê: "Módulo Ronma 620 W".
function avulsoNomeItem(i) {
  const curto = i.nome_curto || String(i.descricao || '').split(' · ')[0].trim();
  return i.tipo === 'modulo' && !/m[oó]dulo|placa/i.test(curto) ? `Módulo ${curto}`
    : i.tipo === 'inversor' && !/invers|micro/i.test(curto) ? `Inversor ${curto}`
      : i.tipo === 'bateria' && !/bateria/i.test(curto) ? `Bateria ${curto}` : curto;
}

function avulsoNomeProduto(itens) {
  const partes = (itens || []).filter((i) => _pbNum(i.qtd) > 0 && String(i.descricao || '').trim()).map((i) => {
    const q = Math.round(_pbNum(i.qtd));
    return (q > 1 ? `${q}× ` : '') + avulsoNomeItem(i);
  });
  if (!partes.length) return 'Proposta de produto';
  const nome = partes.length > 4 ? `${partes.slice(0, 4).join(' + ')} + outros` : partes.join(' + ');
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

// ---------- o que falta para gerar ----------
function _avSituacao() {
  const d = _pbDraft(), a = _avAnalise(d);
  const m = a.conjunto ? _avMontagem(a, d) : null;
  const digitado = a.conjunto ? _avDigitado(a, m, d) : false;
  const calc = a.conjunto && !digitado;
  const tot = calcularTotaisPersonalizada(d);
  const carro = _avCarro();
  let falta = '';
  if (a.itens.length || (d.itens || []).length) {
    if (calc) {
      if (m.semDist) falta = 'Nenhuma distribuidora tem esse módulo e esse inversor juntos. Troque um dos dois.';
      else if (m.erro) falta = m.erro;
      else if (!m.escolhida) falta = 'Calculando o preço…';
    } else if (!_avPodeDigitar()) {
      falta = a.mods.length && !a.invs.length ? 'Escolha o inversor para fechar o kit.'
        : a.invs.length && !a.mods.length ? 'Escolha o módulo para fechar o kit.'
          : 'Preço digitado fica com admin e franqueado. Você vende kit com o preço calculado: um modelo de módulo e o inversor.';
    } else if (digitado && !(_pbNum(_av(d).valorKit) > 0)) falta = 'Informe o valor do kit';
    else falta = pbPersonalizadaPendencia(d, tot);
  }
  if (!falta && carro && !carro.pronto) falta = carro.erro || 'Calculando o preço do carregador…';
  const solar = (d.itens || []).length > 0;
  return { d, a, m, calc, digitado, tot, carro, solar, falta: !solar && !carro ? 'Monte a lista para continuar' : falta, qtd: (solar ? 1 : 0) + (carro ? 1 : 0) };
}

// Rodapé (celular) e botão da coluna.
function avulsoResumo() {
  const s = _avSituacao();
  let total = 0;
  if (s.solar) total += s.calc ? Number(s.m.escolhida?.preco.preco) || 0 : s.tot.total;
  if (s.carro) total += s.carro.total;
  const rotulo = s.qtd === 2 ? '2 propostas' : s.carro && !s.solar ? 'Proposta do carregador' : s.a.tipo === 'produto' ? 'Proposta de produto' : s.solar ? 'Proposta de sistema solar' : 'Avulso';
  return { valido: s.qtd > 0 && !s.falta, texto: s.falta || _avBRL(total), rotulo, botao: s.qtd === 2 ? 'Gerar 2 propostas' : 'Gerar proposta' };
}

// ---------- tela ----------
// A busca só oferece o que o perfil pode vender.
function _avTextosBusca() {
  const tudo = _avPodeDigitar(), kit = _avPodeKit(), carro = _avPodeCarro();
  const busca = document.getElementById('pb-catalogo-busca'), sub = document.querySelector('#pb-equip-panel .av-sub');
  if (busca) {
    busca.placeholder = tudo ? `Buscar módulo, inversor, bateria${carro ? ', carregador' : ''} ou serviço`
      : kit ? (carro ? 'Buscar módulo, inversor ou carregador' : 'Buscar módulo ou inversor') : 'Buscar carregador';
  }
  if (sub) {
    sub.textContent = tudo ? 'Um item só ou o sistema inteiro. Busque no catálogo ou escreva algo que não está nele.'
      : kit ? 'Escolha o módulo e o inversor: a plataforma calcula o preço do kit.' : 'Escolha o carregador no catálogo.';
  }
}

function avulsoAtualizar() {
  _avTextosBusca();
  if (!avulsoAtivo() || !document.getElementById('av-resumo')) return;
  if (!_avCarregou && !_avCarregando) _avCarregar();
  const d = _pbDraft();
  // híbrido sozinho: sistema com bateria, ou inversor/kit híbrido. Quem marcar à mão manda.
  let a = _avAnalise(d);
  if (_av(d).hibManual == null) {
    const temHib = [...a.invs, ...a.kits].some((i) => i.hibrido || /h[ií]brid/i.test(i.descricao || ''));
    const novo = (a.invs.length || a.kits.length) && (temHib || (a.bats.length && a.tipo === 'sistema')) ? 'hibrido' : 'ongrid';
    if (d.sistema !== novo) { d.sistema = novo; a = _avAnalise(d); }
  }
  const s = _avSituacao();
  if (s.calc && _avCarregou) _avCalcular(s.m, s.a);
  // a linha do item muda de cara quando o preço passa a ser do conjunto (e vice-versa)
  const sig = [s.a.conjunto, d.sistema, _avPodeDigitar(), d.itens.length ? 1 : s.carro ? 2 : 0].join('|');
  if (sig !== _avSig) { _avSig = sig; renderPBItens(); }
  _avNotas(s);
  _avCaixas(s);
  _avLado(s);
  if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
}

// Lista vazia: três atalhos que já abrem a busca certa.
function avulsoVazioHTML() {
  if (_avCarro()) return '';
  const kit = _avPodeDigitar() || _avPodeKit();
  const b = (busca, ic, t) => `<button type="button" class="pbp-btn" data-av-busca="${busca}"><i data-lucide="${ic}"></i> ${t}</button>`;
  return `<div class="pbp-vazio"><p class="pbp-vazio-t">Nada na lista ainda</p><p class="pbp-vazio-s">Comece pela busca${kit || _avPodeCarro() ? ' ou por um destes' : ''}:</p>
    <div class="av-ini">${kit ? b('módulo', 'solar-panel', 'Kit do meu jeito') : ''}${_avPodeCarro() ? b('carregador', 'plug-zap', 'Só um carregador') : ''}${_avPodeDigitar() ? b('módulo', 'package', 'Só módulos') : ''}</div></div>`;
}

// Linha do item sem preço próprio (o valor é do conjunto) ou de quem não digita preço.
function avulsoSemPreco() {
  if (!avulsoAtivo()) return '';
  return _avAnalise().conjunto ? 'no preço do kit' : _avPodeDigitar() ? '' : 'preço ao fechar o kit';
}

// "Aguenta de 5 a 14 placas" embaixo de cada inversor.
function _avNotas(s) {
  const c = s.m && (s.m.escolhida || s.m.cands.find((x) => x.tel));
  document.querySelectorAll('#pb-itens-lista [data-av-nota]').forEach((el) => {
    const it = s.d.itens.find((x) => x.uid === el.getAttribute('data-av-nota'));
    let txt = '', ruim = false;
    if (it && c && it.tipo === 'inversor') {
      const l = c.conf.linhas[s.m.linhas.findIndex((x) => x.id === String(it.ref_id))];
      if (l) { txt = l.txt; ruim = l.cls === 'km-off'; }
    }
    el.textContent = txt;
    el.classList.toggle('is-ruim', ruim);
    el.hidden = !txt;
  });
}

function _avTrocaHTML(el, html) {
  if (!el || el.dataset.html === html) return false;
  el.dataset.html = html;
  el.innerHTML = html;
  el.hidden = !html;
  if (window.lucide) lucide.createIcons();
  return true;
}

function _avCheck(id, on, titulo, ajuda) {
  return `<label class="av-chk"><input type="checkbox" data-av="${id}" ${on ? 'checked' : ''}><span><b>${titulo}</b>${ajuda ? `<small>${ajuda}</small>` : ''}</span></label>`;
}

function _avCaixas(s) {
  const { d, a, m } = s;
  // 1. preço do kit
  let html = '';
  if (a.conjunto) {
    const opt = (v, t, on) => `<option value="${escapeHTML(v)}"${on ? ' selected' : ''}>${escapeHTML(t)}</option>`;
    const troca = !_avPodeDigitar() || m.semDist ? '' : `<button type="button" class="av-link" data-av-acao="digitar">${s.digitado ? 'Voltar ao preço calculado' : 'Digitar outro preço'}</button>`;
    if (s.digitado) {
      html = `<p class="av-t">Preço do kit</p><p class="pbp-hint">${m.semDist ? 'Nenhuma distribuidora tem esse conjunto completo, então o valor é digitado.' : 'Digitado por você, para o conjunto todo.'}</p>
        <div class="av-campos"><label>Valor do kit<span class="pbp-preco av-valor"><span>R$</span><input type="number" min="0" step="0.01" inputmode="decimal" class="pbp-input" data-av="valorKit" placeholder="0,00"></span></label></div>${troca}`;
    } else if (!m.semDist) {
      const semCalc = !m.cands.length;
      const op = m.comPreco.map((c, n) => opt(c.dist.id, `${c.dist.nome} · ${_avBRL(c.preco.preco)}${!n && m.comPreco.length > 1 && !m.carregando ? ' (menor preço)' : ''}`, c === m.escolhida)).join('');
      html = `<p class="av-t">Preço do kit</p><p class="pbp-hint">Módulo e inversor juntos: a plataforma calcula com a estrutura, o frete e a margem da unidade.</p>
        ${semCalc ? '<p class="pbp-hint">Buscando os equipamentos das distribuidoras…</p>' : `<div class="av-campos">
          <label>Telhado<select class="pbp-input v2-select" data-av="tel" data-titulo="Telhado do cliente">${m.telhados.map((t) => opt(t.chave, t.nome, t.chave === m.tel)).join('')}</select></label>
          <label>Distribuidora<select class="pbp-input v2-select" data-av="dist" data-titulo="Distribuidora" ${op ? '' : 'disabled'}>${op || opt('', m.erro ? 'Sem preço' : 'Calculando…', true)}</select></label></div>`}
        ${m.erro ? `<p class="av-erro">${escapeHTML(m.erro)}</p>${m.validas.some((c) => c.preco?.falhou) ? '<button type="button" class="av-link" data-av-acao="recalcular">Tentar de novo</button>' : ''}` : ''}
        ${m.escolhida ? [...m.escolhida.conf.avisos].map((x) => `<p class="av-aviso">${escapeHTML(x)}</p>`).join('') : ''}${troca}`;
    } else html = `<p class="av-t">Preço do kit</p><p class="av-erro">${escapeHTML(s.falta)}</p>`;
  }
  const box = document.getElementById('av-kit');
  if (_avTrocaHTML(box, html)) {
    const valor = box.querySelector('[data-av="valorKit"]'); // fora do HTML comparado: digitar não redesenha a caixa
    if (valor) valor.value = _av(d).valorKit ?? '';
    if (window.uiV2Select) window.uiV2Select.scan(box);
  }

  // 2. só módulo: sugestão de inversor + ampliação; sistema com preço digitado: híbrido
  let op2 = '';
  if (a.mods.length && !a.invs.length && !a.kits.length) {
    const sug = _avSugestoes(a);
    if (sug.length) op2 += `<p class="av-t">Falta o inversor?</p><div class="av-sug">${sug.map((x) => `<button type="button" class="pbp-btn" data-av-sug="${escapeHTML(x.id + ':' + x.qtd)}"><i data-lucide="plus"></i> ${escapeHTML(x.nome)}</button>`).join('')}</div>`;
    if (_avPodeDigitar()) op2 += _avCheck('ampliacao', _av(d).ampliacao, 'É ampliação de um sistema que o cliente já tem', 'Marcado, a proposta mostra geração e economia, e a venda segue para a engenharia.');
  }
  if (_avPodeDigitar() && (a.invs.length || a.kits.length) && a.tipo === 'sistema') {
    op2 += _avCheck('hibrido', d.sistema === 'hibrido', 'Sistema híbrido', 'Com bateria ou pronto para receber. A proposta sai no modelo do híbrido.');
  }
  if (_avPodeDigitar() && a.tipo === 'produto' && !a.mods.length) op2 += '<button type="button" class="av-link" data-av-acao="potencia">É um sistema solar? Informe a potência</button>';
  _avTrocaHTML(document.getElementById('av-opcoes'), op2);

  // 3. campos que só valem com preço digitado
  const digitavel = s.solar && !s.calc && _avPodeDigitar();
  const mostra = (id, on) => document.getElementById(id)?.classList.toggle('hidden', !on);
  mostra('av-ajustes', digitavel);
  mostra('av-potencia', digitavel && a.tipo === 'sistema');
  mostra('av-consumo', s.solar && a.tipo === 'sistema');
  mostra('av-detalhes', digitavel || (s.solar && a.tipo === 'sistema'));
}

function _avSugestoes(a) {
  if (!_avPodeKit() || !_avCarregou || new Set(a.mods.map((i) => String(i.ref_id))).size !== 1 || a.mods.some((i) => i.origem !== 'componente')) return [];
  for (const dist of _avDists()) {
    const o = _km.opcoes[dist.id];
    const mod = o?.modulos?.find((x) => x.id === String(a.mods[0].ref_id));
    if (!mod) continue;
    const out = _kmSugestoes(o, mod, { n: a.placas, lista: o.inversores.filter((i) => i.fase !== 'tri') });
    if (out.length) return out.map(([l]) => ({ id: l.id, qtd: l.qtd, nome: `${l.qtd}× ${_kmNomeInv(o.inversores.find((i) => i.id === l.id))}` }));
  }
  return [];
}

// Coluna da direita: um cartão por proposta que vai sair.
function _avLado(s) {
  const { d, a, m, tot, carro } = s;
  const li = (ic, t) => `<li><i data-lucide="${ic}"></i><span>${t}</span></li>`;
  const cartao = (ic, titulo, nome, lista, total, extra) => `<div class="av-prop"><h3><i data-lucide="${ic}"></i>${titulo}</h3>${nome ? `<p class="av-prop-n">${escapeHTML(nome)}</p>` : ''}
    <ul>${lista}</ul>${extra || ''}<div class="av-tot"><span>Total</span><b>${total}</b></div></div>`;
  const linha = (t, v) => `<div class="pbp-linha"><span>${t}</span><b>${v}</b></div>`;
  let html = '';
  if (s.solar && (a.tipo === 'sistema' || !a.tipo)) {
    const c = s.calc ? m.escolhida : null;
    const kwp = c ? Number(c.preco.kwp) : s.calc ? tot.potenciaAuto : _pbPotenciaEfetiva(d, tot);
    const cat = c ? c.preco.categoria : _pbCategoriaPersonalizada(tot.itens);
    const ger = kwp > 0 ? Number(calcularGeracaoEstimada(kwp, cat, state.pbActiveClient?.hsp)) || 0 : 0;
    const consumo = typeof pbConsumoMedioProposta === 'function' ? pbConsumoMedioProposta() : null;
    const hib = d.sistema === 'hibrido', bat = _pbBateria(tot.itens);
    html += cartao('sun', 'Proposta de sistema solar', s.calc ? (c ? c.preco.titulo : '') : _pbNomeProposta(d, tot),
      (kwp > 0 ? li('check', `${_pbKwp(kwp)} kWp · cerca de ${Math.round(ger).toLocaleString('pt-BR')} kWh/mês${consumo ? ` (${Math.round(ger / consumo * 100)}% do consumo)` : ''}`) : li('circle-alert', 'Falta a potência do sistema'))
      + (hib ? li('check', bat.qtd ? `Híbrido com ${bat.nominal > 0 ? _pbKwh(bat.nominal) + ' kWh de' : ''} bateria` : 'Híbrido pronto para bateria') : '')
      + li('check', 'Com economia e tempo de retorno') + li('check', 'Na venda, segue para obra e engenharia'),
      s.calc ? (c ? _avBRL(c.preco.preco) : m.carregando && !m.semDist ? 'Calculando…' : '—') : tot.total > 0 ? _avBRL(tot.total) : '—',
      s.calc ? '' : (tot.desconto > 0 ? linha('Desconto', '− ' + _avBRL(tot.desconto)) : '') + (tot.frete > 0 ? linha('Frete', _avBRL(tot.frete)) : ''));
  } else if (s.solar) {
    html += cartao('package', 'Proposta de produto', _pbNomeProposta(d, tot),
      li('check', 'Só o produto e o valor total') + li('x', 'Sem kWp, economia ou retorno') + li('x', 'Na venda, não pede vistoria nem procuração'),
      tot.total > 0 ? _avBRL(tot.total) : '—', (tot.desconto > 0 ? linha('Desconto', '− ' + _avBRL(tot.desconto)) : '') + (tot.frete > 0 ? linha('Frete', _avBRL(tot.frete)) : ''));
  }
  if (carro) {
    html += cartao('plug-zap', 'Proposta do carregador', `${carro.qtd}× ${carro.nome}`,
      li('check', carro.inst ? 'Instalação inclusa' : 'Sem instalação') + li('check', 'Venda separada do sistema solar'), carro.total > 0 ? _avBRL(carro.total) : carro.calculando ? 'Calculando…' : '—');
  }
  _avTrocaHTML(document.getElementById('av-resumo'), html || '<div class="av-prop"><h3>Resumo</h3><p class="pbp-hint">O total e o tipo de proposta aparecem aqui conforme a lista.</p></div>');
  const gerando = typeof _orcamentoGerando !== 'undefined' && _orcamentoGerando;
  const aviso = s.qtd && s.falta ? s.falta : s.qtd === 2 ? 'O carregador é outra venda: saem dois links, um para cada proposta.' : '';
  _avTrocaHTML(document.getElementById('av-aviso'), aviso ? `<p class="av-aviso">${escapeHTML(aviso)}</p>` : '');
  const b = document.getElementById('av-gerar');
  if (b) {
    b.disabled = gerando || !s.qtd || Boolean(s.falta);
    if (!gerando) _avTrocaHTML(b, `<i data-lucide="file-text"></i> ${s.qtd === 2 ? 'Gerar 2 propostas' : 'Gerar proposta'}`);
  }
  const cons = document.getElementById('av-consumo-in');
  if (cons && document.activeElement !== cons) cons.value = (typeof pbConsumoMedioProposta === 'function' && pbConsumoMedioProposta()) || '';
}

// ---------- busca ----------
const _avLimpa = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/(\d+(?:[.,]\d+)?)\s*(kwh|kwp|kw|wp|w)\b/g, (m, n, u) => ` ${n.replace(',', '.')}${u === 'wp' ? 'w' : u} `);
function _avCasa(texto, busca) {
  const palavras = _avLimpa(texto).split(/[^a-z0-9.]+/).filter(Boolean);
  return _avLimpa(busca).split(/[^a-z0-9.]+/).filter(Boolean).every((t) => palavras.some((p) => (/^\d/.test(t) ? p.startsWith(t) : p.includes(t))));
}

async function avulsoBuscar() {
  const lista = document.getElementById('pb-catalogo-lista');
  if (!lista) return;
  const termo = String(document.getElementById('pb-catalogo-busca')?.value || '').trim();
  if (!_avCarregou) {
    lista.innerHTML = '<p class="pbp-cat-msg">Carregando o catálogo…</p>';
    _avCarregar();
    return; // o carregamento chama de novo
  }
  const equip = await _pbCarregarEquipamentos();
  const digita = _avPodeDigitar(), max = termo ? 25 : 6;
  const onde = (e) => _avDists().filter((d) => _km.opcoes[d.id]?.[e.tipo === 'modulo' ? 'modulos' : 'inversores']?.some((x) => x.id === String(e.id))).map((d) => d.nome);
  const peca = (tipo) => equip.filter((e) => e.tipo === tipo && e.rede !== 'tri_380').map((e) => ({ e, em: tipo === 'bateria' || !_avPodeKit() ? [] : onde(e) }))
    .filter((x) => (digita || x.em.length) && _avCasa(`${_pbTipo(tipo).label} ${tipo === 'modulo' ? 'placa painel' : ''} ${x.e.nome} ${x.e.marca} ${tipo === 'modulo' ? x.e.potencia_wp + ' w' : _pbNum(x.e.potencia_wp) / 1000 + (tipo === 'bateria' ? ' kwh' : ' kw')}`, termo))
    .sort((x, y) => (y.em.length > 0) - (x.em.length > 0))
    .map(({ e, em }) => {
      const preco = _pbNum(e.preco_unitario) || (e.sugestao ? e.sugestao.preco : 0);
      return { chave: 'eq:' + e.id, tipo, titulo: e.nome,
        sub: [e.marca, tipo === 'bateria' && _pbNum(e.potencia_wp) ? `${_pbKwh(e.potencia_wp / 1000)} kWh` : tipo === 'modulo' && _pbNum(e.potencia_wp) ? `${Math.round(e.potencia_wp)} W` : _pbNum(e.potencia_wp) ? `${_pbKwp(e.potencia_wp / 1000)} kW` : '', em.join(', ')].filter(Boolean).join(' · '),
        preco: digita && preco > 0 ? _avBRL(preco) : em.length ? '' : 'você põe o preço' };
    });
  const grupos = [];
  if (digita || _avPodeKit()) grupos.push(['Módulos', peca('modulo')], ['Inversores', peca('inversor')]);
  if (digita) grupos.push(['Baterias', peca('bateria')]);
  if (_avPodeCarro()) {
    grupos.push(['Carregador veicular', _avCarros.itens.filter((c) => _avCasa(`carregador veicular carro eletrico wallbox ${c.nome} ${c.marca} ${c.resumo}`, termo))
      .map((c) => ({ chave: 'car:' + c.id, tipo: 'carregador', titulo: c.nome, sub: c.resumo || c.marca || '', preco: '' }))]);
  }
  if (digita) {
    grupos.push(['Kits prontos', (state.data || []).filter((k) => k.ativo !== false && (typeof pbKitDentroDaTrava !== 'function' || pbKitDentroDaTrava(k)) && _avCasa(`kit pronto ${k.name} ${k.brand} ${k.power} kwp`, termo))
      .map((k) => ({ chave: 'kit:' + k.id, tipo: 'kit', titulo: k.name, preco: _pbNum(k.price) > 0 ? _avBRL(k.price) : 'sem preço',
        sub: [k.linha === 'promocional' ? 'Promocional' : (window.Campanhas ? Campanhas.rotuloLinha(k.linha) : ''), k.brand, `${_pbKwp(k.power)} kWp`].filter(Boolean).join(' · ') }))]);
  }
  const icone = (t) => (t === 'carregador' ? '<span class="pbp-ic"><i data-lucide="plug-zap"></i></span>' : _pbIcone(t));
  const botao = (l) => `<button type="button" data-pb-cat-add="${escapeHTML(l.chave)}" class="pbp-res">${icone(l.tipo)}
      <span class="pbp-res-txt"><span class="pbp-res-t block">${escapeHTML(l.titulo || '')}</span><span class="pbp-res-s block">${escapeHTML(l.sub)}</span></span>
      ${l.preco ? `<span class="pbp-res-p is-vazio">${escapeHTML(l.preco)}</span>` : ''}<i data-lucide="circle-plus"></i></button>`;
  const corte = (t) => (t === 'Kits prontos' ? Math.min(max, 8) : max); // peça primeiro: kit pronto tem as outras abas
  let html = grupos.filter(([, l]) => l.length).map(([t, l]) => `<p class="av-grupo">${t}${l.length > corte(t) ? ` <span>${corte(t)} de ${l.length} · escreva mais para filtrar</span>` : ''}</p>${l.slice(0, corte(t)).map(botao).join('')}`).join('');
  if (digita) {
    html += `<p class="av-grupo">Não está no catálogo?</p>${botao({ chave: 'livre:', tipo: 'outro', titulo: termo ? `Adicionar “${termo}”` : 'Adicionar outro item', sub: 'Serviço, cabo, estrutura ou qualquer produto', preco: '' })}`;
  }
  lista.innerHTML = html || '<p class="pbp-cat-msg">Nada encontrado com esse nome.</p>';
  if (window.lucide) lucide.createIcons();
}

// Clique num resultado da busca. Devolve true quando resolveu aqui.
function avulsoAdicionar(chave) {
  const i = String(chave).indexOf(':'), fonte = chave.slice(0, i), id = chave.slice(i + 1);
  const busca = document.getElementById('pb-catalogo-busca');
  const termo = String(busca?.value || '').trim();
  if (fonte === 'car') {
    if (busca) busca.value = '';
    fecharPBCatalogo();
    avulsoCarregador(id);
    return true;
  }
  if (busca) busca.value = '';
  fecharPBCatalogo();
  if (fonte === 'livre') {
    addPBItem({ descricao: termo, tipo: /instala|m[aã]o de obra|servi[cç]o|troca|manuten/i.test(termo) ? 'servico' : /bateria/i.test(termo) ? 'bateria' : /^m[oó]dulo|placa/i.test(termo) ? 'modulo' : /invers/i.test(termo) ? 'inversor' : 'outro' });
    const sel = termo ? '[data-pb-f="preco"]' : '[data-pb-f="descricao"]';
    [...document.querySelectorAll('#pb-itens-lista ' + sel)].pop()?.focus();
    return true;
  }
  if (fonte === 'eq') { // o mesmo equipamento de novo soma na linha que já existe
    const ja = _pbDraft().itens.find((x) => x.origem === 'componente' && String(x.ref_id) === id);
    if (ja) { ja.qtd = Math.round(_pbNum(ja.qtd)) + 1; renderPBItens(); updateEquipamentosPreview(); return true; }
  }
  return false;
}

// ---------- carregador ----------
function avulsoCarregador(compId) {
  const host = document.getElementById('av-carregador');
  if (!host || !_avPodeCarro()) return;
  const e = CarregadorVenda.avulsoEstado();
  if (e && e.comp === compId) { CarregadorVenda.qtd(1); return; }
  if (e) { CarregadorVenda.set('comp', compId); return; }
  CarregadorVenda.avulsoAbrir(state.pbActiveClient, host, compId, _avCarros.itens, avulsoAtualizar);
}
function avulsoTirarCarregador() {
  _avSemCarro();
  avulsoAtualizar();
}

// ---------- gerar ----------
async function avulsoGerar() {
  const s = _avSituacao();
  if (!s.qtd || s.falta) return;
  const dois = s.qtd === 2;
  if (!s.solar) { await CarregadorVenda.gerar(); return; } // termina na ficha, com o link do carregador
  const btn = document.createElement('button'); // o aviso de "gerando" fica no botão da aba (orcamentoGerar)
  let prop = null;
  if (s.calc) {
    const c = s.m.escolhida;
    const { data, error } = await supabaseClient.rpc('kit_montado_cotar', _avArgs(c, s.m, s.a, true));
    if (error || !data?.ok || !data.cotacao_id) { showToast(error?.message || data?.erros?.[0] || 'Não foi possível gravar o kit. Tente de novo.'); return; }
    if (Math.abs(Number(data.preco) - Number(c.preco.preco)) > 0.01) { // custo ou margem mudou com a tela aberta
      _avPrecos.clear();
      avulsoAtualizar();
      showToast(`O preço deste kit mudou para ${_avBRL(data.preco)}. Confira e gere de novo.`);
      return;
    }
    prop = await copyProposalLink({
      id: 'avulso', _cotacaoId: data.cotacao_id, name: data.titulo, brand: String(c.mod.marca || '').toUpperCase(),
      power: Number(data.kwp), price: Number(data.preco), list_price: Number(data.preco_de), categoria: data.categoria,
    }, { currentTarget: btn }, { semPainel: dois });
  } else {
    prop = await handleEquipamentosProposalSubmit({ preventDefault() {} }, { semPainel: dois });
  }
  if (!prop || !dois) return;
  // a do sistema já saiu: se a do carregador falhar, a lista fica só com ele (não gera a primeira de novo)
  let carro = null;
  try { carro = await CarregadorVenda.gerar({ silencioso: true }); _avSemCarro(); }
  catch (e) {
    _pbDraft().itens = [];
    renderPBItens();
    updateEquipamentosPreview();
    showToast(`A proposta do sistema foi gerada. A do carregador não: ${e?.message || 'tente de novo'}.`);
  }
  showProposalSharePanel(prop.id, linkProposta(prop), { produto: s.a.tipo === 'produto', carregador: carro });
}

// ---------- eventos ----------
function _avBind() {
  const p = document.getElementById('pb-equip-panel');
  if (!p || p.dataset.avBound) return;
  p.dataset.avBound = '1';
  p.addEventListener('change', (e) => {
    const k = e.target.getAttribute?.('data-av');
    if (!k) return;
    const d = _pbDraft(), av = _av(d);
    if (k === 'ampliacao') av.ampliacao = e.target.checked;
    else if (k === 'hibrido') { av.hibManual = true; d.sistema = e.target.checked ? 'hibrido' : 'ongrid'; }
    else if (k === 'tel') { av.tel = e.target.value; av.dist = ''; }
    else if (k === 'dist') av.dist = e.target.value;
    else return;
    updateEquipamentosPreview();
  });
  p.addEventListener('input', (e) => {
    if (e.target.getAttribute?.('data-av') === 'valorKit') {
      _av().valorKit = e.target.value;
      updateEquipamentosPreview();
    }
    if (e.target.id === 'av-consumo-in' && typeof _pbd !== 'undefined' && _pbd) {
      _pbd.modo = 'media'; _pbd.media = e.target.value;
      avulsoAtualizar();
    }
  });
  p.addEventListener('click', (e) => {
    const sug = e.target.closest('[data-av-sug]');
    if (sug) {
      const [id, q] = sug.getAttribute('data-av-sug').split(':');
      adicionarDoCatalogo('eq:' + id);
      const it = _pbDraft().itens.find((x) => x.origem === 'componente' && String(x.ref_id) === id);
      if (it) { it.qtd = Number(q); renderPBItens(); updateEquipamentosPreview(); }
      return;
    }
    const ini = e.target.closest('[data-av-busca]');
    if (ini) {
      const b = document.getElementById('pb-catalogo-busca');
      b.value = ini.getAttribute('data-av-busca');
      e.stopPropagation();
      abrirPBCatalogo();
      renderPBCatalogo();
      return;
    }
    const acao = e.target.closest('[data-av-acao]')?.getAttribute('data-av-acao');
    if (!acao) return;
    const d = _pbDraft(), av = _av(d);
    if (acao === 'digitar') {
      const s = _avSituacao();
      if (!s.digitado) av.valorKit = s.m?.escolhida ? String(s.m.escolhida.preco.preco) : (av.valorKit || '');
      av.digitado = !s.digitado;
      updateEquipamentosPreview();
      document.querySelector('[data-av="valorKit"]')?.focus();
    }
    if (acao === 'potencia') document.getElementById('pb-equip-potencia-editar')?.click();
    if (acao === 'recalcular') avulsoRecalcular();
    if (acao === 'tirar-carregador') avulsoTirarCarregador();
    if (acao === 'gerar') orcamentoGerar({ currentTarget: document.getElementById('av-gerar') });
  });
}
_avBind();

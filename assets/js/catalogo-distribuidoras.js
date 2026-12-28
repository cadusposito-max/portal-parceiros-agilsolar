// ==========================================
// CATÁLOGO — DISTRIBUIDORAS E OFERTAS DE EQUIPAMENTOS
// ==========================================
// A ficha técnica é única. Disponibilidade e preço pertencem à oferta da
// distribuidora; o valor do kit continua sendo o preço da unidade do vendedor.
let _catalogoDistrib = { carregado: false, erro: null, distribuidoras: [], ofertas: [], equipamentos: [] };
let _catalogoDistribPromise = null;
let _catalogoDistribUsuario = null;
// O módulo guarda marca e potência do painel; o inversor guarda só a marca.
let _pbFornecimento = { distribuidora: '', modulo: '', inversor: '' };

async function carregarCatalogoDistribuidoras(force = false) {
  const usuario = state.currentUser?.id || state.currentUser?.email;
  if (!usuario) return _catalogoDistrib;
  if (_catalogoDistribUsuario !== usuario) {
    _catalogoDistribUsuario = usuario;
    _catalogoDistrib = { carregado: false, erro: null, distribuidoras: [], ofertas: [], equipamentos: [] };
    _catalogoDistribPromise = null;
    _pbFornecimento = { distribuidora: '', modulo: '', inversor: '' };
  }
  if (_catalogoDistribPromise) return _catalogoDistribPromise;
  if (_catalogoDistrib.carregado && !force) return _catalogoDistrib;
  const promise = (async () => {
    try {
      const [dist, ofertas, equipamentos, trava] = await Promise.all([
        // regras_kit: distribuidora que monta kit por cálculo (modo avançado); sem a coluna, segue sem ela.
        supabaseClient.from('distribuidoras').select('id,nome,ativo,regras_kit').order('nome')
          .then((r) => (r.error ? supabaseClient.from('distribuidoras').select('id,nome,ativo').order('nome') : r)),
        supabaseClient.from('distribuidora_componentes').select('distribuidora_id,componente_id,preco_unitario,ativo'),
        supabaseClient.from('componentes').select('id,tipo,nome,marca,potencia_wp,unidade,preco_unitario,ativo,ficha').order('nome'),
        // Trava comercial: se a leitura falhar, segue sem trava (nunca derruba o orçamento).
        supabaseClient.from('configuracoes').select('chave,valor').in('chave', ['trava_placas_pct', 'trava_placas_ate_kw'])
          .then((r) => r, () => ({ data: null })),
      ]);
      const error = dist.error || ofertas.error || equipamentos.error;
      if (error) throw error;
      if (_catalogoDistribUsuario !== usuario) return _catalogoDistrib;
      _catalogoDistrib = { carregado: true, erro: null, distribuidoras: dist.data || [], ofertas: ofertas.data || [], equipamentos: equipamentos.data || [], trava: pbLerTrava(trava?.data) };
    } catch (error) {
      if (_catalogoDistribUsuario === usuario) _catalogoDistrib.erro = error;
      console.warn('[catálogo] Não foi possível carregar as distribuidoras.', error);
    }
    return _catalogoDistrib;
  })();
  _catalogoDistribPromise = promise;
  try { return await promise; }
  finally { if (_catalogoDistribPromise === promise) _catalogoDistribPromise = null; }
}

function catalogoDistribuidora(id) {
  return _catalogoDistrib.distribuidoras.find((d) => String(d.id) === String(id));
}

function catalogoEquipamentosDaDistribuidora(id = '') {
  const equipamentos = _catalogoDistrib.equipamentos.filter((e) => e.ativo !== false);
  if (!id) return equipamentos;
  const dist = catalogoDistribuidora(id);
  if (!dist || dist.ativo === false) return [];
  const ofertas = new Map(_catalogoDistrib.ofertas.filter((o) => String(o.distribuidora_id) === String(id) && o.ativo !== false)
    .map((o) => [String(o.componente_id), o]));
  return equipamentos.filter((e) => ofertas.has(String(e.id))).map((e) => ({
    ...e, distribuidora_id: id, preco_unitario: Number(ofertas.get(String(e.id)).preco_unitario),
  }));
}

function pbMarcaEquipamento(marca) {
  return String(marca || '').trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
}

function pbMarcasEquipamentos(equipamentos, tipo) {
  return [...new Set(equipamentos.filter((e) => e.tipo === tipo).map((e) => pbMarcaEquipamento(e.marca)).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function pbDescricaoModulo(equipamento) {
  const marca = pbMarcaEquipamento(equipamento?.marca);
  const potencia = Number(equipamento?.potencia_wp);
  if (!marca) return '';
  return Number.isFinite(potencia) && potencia > 0
    ? `${marca} · ${potencia.toLocaleString('pt-BR', { maximumFractionDigits: 20 })} W` : marca;
}

function pbModulosEquipamentos(equipamentos) {
  return [...new Set(equipamentos.filter((e) => e.tipo === 'modulo').map(pbDescricaoModulo).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

function pbMarcaDoComponente(id, tipo) {
  const equipamento = _catalogoDistrib.equipamentos.find((e) => String(e.id) === String(id) && e.tipo === tipo && e.ativo !== false);
  return pbMarcaEquipamento(equipamento?.marca);
}

// Inversor trifásico (ficha.rede 'tri_*') só serve pra ligação trifásica.
// Sem a rede na ficha, não bloqueia.
function pbKitServeLigacao(kit, ligacao) {
  if (ligacao === 'tri') return true;
  const inversor = _catalogoDistrib.equipamentos.find((e) => String(e.id) === String(kit?.inversor_id));
  return !String(inversor?.ficha?.rede || '').startsWith('tri');
}

// Quantas placas de um módulo UM inversor aceita, conferido na distribuidora
// (ficha.faixa_placas = { <id do módulo>: [mín, máx] }; [0, 0] = não aceita esse módulo).
// O limite é por placa e muda com o módulo (corrente/tensão), por isso não sai do kWp.
// null = sem faixa conferida pra esse par (vale a regra antiga).
function pbFaixaPlacas(inversorId, moduloId) {
  const inv = _catalogoDistrib.equipamentos.find((e) => String(e.id) === String(inversorId));
  const f = inv?.ficha?.faixa_placas?.[String(moduloId)];
  if (!Array.isArray(f) || f.length !== 2) return null;
  const [min, max] = f.map(Number);
  return Number.isFinite(min) && Number.isFinite(max) ? [min, max] : null;
}

// Kit pronto (lista/campanha): as placas por inversor cabem na faixa da distribuidora?
// Sem vínculo técnico ou sem faixa conferida, não bloqueia.
function pbKitDentroDaFaixa(kit) {
  const placas = Number(kit?.modulo_qtd), invs = Number(kit?.inversor_qtd);
  if (!(placas > 0) || !(invs > 0) || !kit.modulo_id || !kit.inversor_id) return true;
  const f = pbFaixaPlacas(kit.inversor_id, kit.modulo_id);
  if (!f) return true;
  return f[1] > 0 && Math.floor(placas / invs) >= f[0] && Math.ceil(placas / invs) <= f[1];
}

// ---------- trava comercial de placas (regra da empresa, NÃO é dado técnico) ----------
// Tabela configuracoes: trava_placas_pct (ex.: 160; vazio = DESLIGADA) e trava_placas_ate_kw
// (ex.: 4). Só esconde na hora de montar o orçamento: potência das placas ÷ potência do
// inversor. Não vale para microinversor nem para a calculadora da engenharia, que usa a ficha.
// A IA dos franqueados aplica a mesma conta no banco (public._ia_kits).
function pbLerTrava(linhas) {
  const ler = (chave) => {
    const v = String((linhas || []).find((l) => l.chave === chave)?.valor ?? '').trim().replace(',', '.');
    return /^\d+(\.\d+)?$/.test(v) ? Number(v) : 0;
  };
  const pct = ler('trava_placas_pct'), ateKw = ler('trava_placas_ate_kw');
  return pct > 0 && ateKw > 0 ? { pct, ateKw } : null;
}

// Máximo de placas de potência w que UM inversor de kw pode levar. null = sem trava pra ele.
function pbTravaMaxPlacas(kw, w) {
  const t = _catalogoDistrib.trava;
  if (!t || !(Number(kw) > 0) || !(Number(w) > 0) || Number(kw) > t.ateKw) return null;
  return Math.floor(Number(kw) * 10 * t.pct / Number(w) + 1e-6);
}

function pbKitDentroDaTrava(kit) {
  if (!_catalogoDistrib.trava || kit?.categoria === 'kitsMicro') return true;
  const placas = Number(kit?.modulo_qtd), invs = Number(kit?.inversor_qtd);
  if (!(placas > 0) || !(invs > 0)) return true;
  const eq = (id) => _catalogoDistrib.equipamentos.find((e) => String(e.id) === String(id));
  const inv = eq(kit.inversor_id), mod = eq(kit.modulo_id);
  if (!inv || !mod || String(inv.ficha?.micro) === 'true') return true;
  const max = pbTravaMaxPlacas(Number(inv.potencia_wp) / 1000, mod.potencia_wp);
  return max === null || Math.ceil(placas / invs) <= max;
}

// ---------- linha de kits: promocionais × catálogo completo ----------
// Os promocionais são kits próprios (produtos.linha), com preço próprio: o
// orçamento só mostra os da linha escolhida no seletor do topo.
const PB_LINHAS = {
  promocional: 'Kits RONMA 620 W com inversor e com microinversor, com preço promocional.',
  catalogo: 'Todas as marcas, até 150 módulos, nas distribuidoras Helte, AVT e Belenus.',
};

// Texto dos promocionais montado com os kits que estão ativos (o fixo acima ficou velho:
// dizia SOFAR e até 21 módulos). Sem os kits/equipamentos carregados, fica o texto fixo.
function pbPromocionaisFaixa(categoria) {
  const kits = (state.data || []).filter((k) => k.linha === 'promocional' && k.ativo !== false && k.categoria === categoria && Number(k.modulo_qtd) > 0);
  if (!kits.length) return null;
  const qtds = kits.map((k) => Number(k.modulo_qtd));
  const marcas = [...new Set(kits.map((k) => pbMarcaDoComponente(k.inversor_id, 'inversor')).filter(Boolean))];
  const modulos = [...new Set(kits.map((k) => pbDescricaoModulo(_catalogoDistrib.equipamentos.find((e) => String(e.id) === String(k.modulo_id)))).filter(Boolean))];
  return { min: Math.min(...qtds), max: Math.max(...qtds), marcas, modulos };
}

function pbTextoPromocionais() {
  const inv = pbPromocionaisFaixa('kitsInversor');
  const mic = pbPromocionaisFaixa('kitsMicro');
  if (!inv?.marcas.length && !mic?.marcas.length) return PB_LINHAS.promocional;
  const mod = [...new Set([...(inv?.modulos || []), ...(mic?.modulos || [])])].join(' / ');
  const partes = [
    inv?.marcas.length ? `${inv.marcas.join('/')} de ${inv.min} a ${inv.max} módulos` : '',
    mic?.marcas.length ? `microinversor ${mic.marcas.join('/')} de ${mic.min} a ${mic.max}` : '',
  ].filter(Boolean);
  return `${mod ? mod.replace(' · ', ' ') + ': ' : ''}${partes.join(' e ')}, com preço promocional.`;
}

// Campanha no ar (campanhas.js): a linha dela vale enquanto estiver no prazo.
function pbCampanhaNoAr() {
  return window.Campanhas ? Campanhas.noAr() : null;
}

function pbLinhaAtual() {
  const camp = pbCampanhaNoAr();
  if (camp && state.pbLinha === camp.linha) return camp.linha;
  // parceiro só cota com os promocionais (sem catálogo, híbrido, kit montado ou distribuidora)
  if (state.isParceiro) return 'promocional';
  return state.pbLinha === 'catalogo' ? 'catalogo' : 'promocional';
}

function pbKitDaLinha(kit) {
  return (kit?.linha || 'catalogo') === pbLinhaAtual();
}

// Campanha por desconto (09/12) aberta no orçamento: a aba dela mostra os kits do
// CATÁLOGO com o desconto (pbKitsOrcamento) e a cotação ao vivo entra com o desconto.
function pbCampanhaDesconto() {
  const camp = pbCampanhaNoAr();
  return camp && window.Campanhas && Campanhas.ehDesconto(camp) && pbLinhaAtual() === camp.linha ? camp : null;
}

// Linha que precisa estar carregada inteira: na campanha por desconto, o catálogo.
function pbLinhaDados() {
  return pbCampanhaDesconto() ? 'catalogo' : pbLinhaAtual();
}

// Distribuidoras com cotação ao vivo que entram na campanha por desconto (o parceiro não cota ao vivo).
function pbCampanhaDistVivo(camp) {
  if (!camp || state.isParceiro || typeof _integracoesAtivas === 'undefined' || !_integracoesAtivas) return [];
  return (_catalogoDistrib.distribuidoras || []).filter((d) => d.ativo !== false && _integracoesAtivas.get(String(d.id)) && !distribuidoraTemCatalogo(d.id) && Campanhas.distOk(camp, d.id));
}

// Kits pros filtros e avisos do painel: na campanha por desconto, os kits já com o desconto
// (os do catálogo viram da campanha); fora dela, state.data como sempre.
function pbKitsBase() {
  return pbCampanhaDesconto() ? pbKitsOrcamento() : (state.data || []);
}

// Aba Promocionais sem nenhum kit no ar (27/11: os promocionais saíram com o 620 W e estão
// sendo refeitos): a lista e o "Pelo consumo" mostram o aviso no lugar de "nenhum kit".
const PB_AVISO_PROMOCIONAIS = 'Estamos preparando novos kits promocionais. Em breve eles aparecem aqui.';
function pbSemPromocionais() {
  if (pbLinhaAtual() !== 'promocional') return false;
  if (typeof pbBuscandoKits === 'function' && pbBuscandoKits()) return false;
  return !(state.data || []).some((k) => k.linha === 'promocional' && k.ativo !== false && Number(k.price) > 0);
}

function pbLinhaRender() {
  const box = document.getElementById('pb-linha');
  if (!box) return;
  // parceiro não tem o texto da linha; a faixa da campanha aparece para ele também
  const campBox = pbCampanhaNoAr();
  box.classList.toggle('hidden', state.pbProposalMode !== 'PROMOCIONAL' || (Boolean(state.isParceiro) && !(campBox && pbLinhaAtual() === campBox.linha))
    || (typeof kitMontadoAtivo === 'function' && kitMontadoAtivo()));
  // (o seletor de linha mora no topo da tela: orcamento-tela.js)
  const hint = document.getElementById('pb-linha-hint');
  if (hint) {
    // campanha: faixa com a contagem no lugar do texto
    const camp = pbCampanhaNoAr();
    const naCampanha = Boolean(camp && pbLinhaAtual() === camp.linha);
    hint.classList.toggle('tem-camp', naCampanha);
    if (naCampanha) {
      if (hint.dataset.camp !== camp.id) { hint.innerHTML = Campanhas.faixaHTML(camp); hint.dataset.camp = camp.id; }
    } else if (typeof kitMontadoAtivo === 'function' && kitMontadoAtivo()) {
      hint.textContent = ''; // Montar kit: o "Como montar" do topo já explica
    } else {
      hint.textContent = pbLinhaAtual() === 'promocional' ? pbTextoPromocionais() : (PB_LINHAS[pbLinhaAtual()] || '');
      delete hint.dataset.camp;
    }
  }
  if (typeof hibridoRenderChave === 'function') hibridoRenderChave(); // chave On-grid / Híbrido (hibrido.js)
  pbEstruturaRender();
}

function pbLinhaEscolher(linha) {
  const camp = pbCampanhaNoAr();
  const ehCampanha = Boolean(camp && linha === camp.linha);
  if ((!PB_LINHAS[linha] && !ehCampanha) || linha === pbLinhaAtual()) return;
  // parceiro: só promocionais e a campanha (quando ela é liberada para parceiro)
  if (state.isParceiro && linha !== 'promocional' && !ehCampanha) return;
  if (typeof _orcamentoGerando !== 'undefined' && _orcamentoGerando) return;
  state.pbLinha = linha;
  // Filtros de marca/distribuidora só existem no catálogo: trocar de linha começa do zero.
  pbFornecimentoReset();
  if (typeof _pbListaTodos !== 'undefined') _pbListaTodos = false;
  if (typeof orcamentoLimparKit === 'function') orcamentoLimparKit();
  pbFornecimentoSync();
}

// ---------- estrutura (tipo de telhado): catálogo completo e campanha ----------
// Os kits do catálogo vêm com a estrutura padrão (cerâmico). Outro telhado troca o
// preço pelo calculado no banco (precos_kits_estrutura: custo com a estrutura e o
// frete da unidade). Na campanha (Mega Feirão) é igual, com o desconto dela por cima
// (precos_campanha_estrutura_lista). Promocionais são tabelados e nunca mudam. O preço
// trocado só vale no orçamento (pbKitsOrcamento); state.data continua com o preço da unidade.
const PB_ESTRUTURA_PADRAO = { telhado: 'ceramico', linha: 'standard' };
const PB_ESTRUTURA_LINHAS = { standard: 'Standard', flex: 'Flex', smart: 'Smart', pratyc: 'Pratyc' };
// erroChave: telhado/unidade que deu erro; não pede de novo sozinho (antes pedia a cada desenho da tela,
// sem parar, e o banco ficava ainda mais lento). Tenta de novo quando o vendedor toca em "Tentar de novo"
// ou troca o telhado.
let _pbEstrutura = { ...PB_ESTRUTURA_PADRAO, opcoes: null, precos: null, precosChave: '', carregandoChave: '', erro: '', erroChave: '' };
let _pbKitsOrcCache = { data: null, chave: '', lista: [] };

function pbEstruturaPadrao() {
  return _pbEstrutura.telhado === PB_ESTRUTURA_PADRAO.telhado && _pbEstrutura.linha === PB_ESTRUTURA_PADRAO.linha;
}

// Aba em que o vendedor escolhe o telhado: catálogo e campanha (o parceiro não escolhe).
function pbLinhaTemTelhado() {
  if (state.isParceiro) return false;
  const camp = pbCampanhaNoAr();
  return pbLinhaAtual() === 'catalogo' || Boolean(camp && pbLinhaAtual() === camp.linha);
}

// Campanha no modo cópias aberta: os kits dela têm preço de telhado próprio. Na campanha
// por desconto o telhado sai do catálogo e o desconto entra em cima.
function pbEstruturaCampanhaCopias() {
  const camp = pbCampanhaNoAr();
  return pbLinhaTemTelhado() && pbLinhaAtual() !== 'catalogo' && !pbCampanhaDesconto() ? camp : null;
}

function pbEstruturaAtiva() {
  return pbLinhaTemTelhado() && !pbEstruturaPadrao();
}

function pbEstruturaUnidade() {
  return state.isAdmin ? (state.adminKitsFranquia || state.franquiaId || '') : '';
}

function pbEstruturaChave() {
  const camp = pbEstruturaCampanhaCopias();
  return `${_pbEstrutura.telhado}|${_pbEstrutura.linha}|${pbEstruturaUnidade()}${camp ? `|${camp.linha}` : ''}`;
}

function pbEstruturaReset() {
  _pbEstrutura.telhado = PB_ESTRUTURA_PADRAO.telhado;
  _pbEstrutura.linha = PB_ESTRUTURA_PADRAO.linha;
}

function pbEstruturaNome(id) {
  const e = (_pbEstrutura.opcoes || []).find((o) => o.id === id);
  if (!e) return '';
  return e.telhado === 'solo' ? 'Solo' : `${e.telhado_nome} · ${PB_ESTRUTURA_LINHAS[e.linha] || e.linha}`;
}

async function pbEstruturaCarregarOpcoes() {
  if (_pbEstrutura.opcoes || _pbEstrutura.opcoesCarregando) return _pbEstrutura.opcoes;
  _pbEstrutura.opcoesCarregando = true;
  const { data, error } = await supabaseClient.rpc('estruturas_opcoes');
  _pbEstrutura.opcoesCarregando = false;
  // Sem a lista (erro), fica só o padrão cerâmico; não tenta de novo a cada desenho da tela.
  if (error) { console.warn('[estrutura] opções', error); _pbEstrutura.opcoes = []; pbFornecimentoSync(); return null; }
  _pbEstrutura.opcoes = Array.isArray(data) ? data : [];
  pbEstruturaAjustarDistribuidora();
  pbFornecimentoSync();
  return _pbEstrutura.opcoes;
}

async function pbEstruturaCarregarPrecos(forcar = false) {
  if (!pbEstruturaAtiva()) return;
  const chave = pbEstruturaChave();
  if (_pbEstrutura.precosChave === chave || _pbEstrutura.carregandoChave === chave) return;
  if (!forcar && _pbEstrutura.erroChave === chave) return;
  _pbEstrutura.carregandoChave = chave;
  _pbEstrutura.erro = '';
  _pbEstrutura.erroChave = '';
  const args = { p_telhado: _pbEstrutura.telhado, p_linha: _pbEstrutura.linha };
  if (pbEstruturaUnidade()) args.p_franquia_id = pbEstruturaUnidade();
  // Lista inteira numa resposta só ([produto, estrutura, preço, De]): o servidor corta em 1000 linhas.
  const camp = pbEstruturaCampanhaCopias();
  const r = camp ? await pbEstruturaPrecosCampanha(camp, args) : await supabaseClient.rpc('precos_kits_estrutura_lista', args);
  const error = r.error;
  const data = (Array.isArray(r.data) ? r.data : []).map(([produto_id, estrutura_id, price, list_price]) => ({ produto_id, estrutura_id, price, list_price }));
  if (_pbEstrutura.carregandoChave !== chave) return;
  _pbEstrutura.carregandoChave = '';
  if (error) {
    console.warn('[estrutura] preços', error);
    _pbEstrutura.erro = 'Não foi possível calcular os preços com essa estrutura.';
    _pbEstrutura.erroChave = chave;
  } else {
    _pbEstrutura.precos = new Map((data || []).map((r) => [String(r.produto_id),
      { price: Number(r.price), list_price: Number(r.list_price), estrutura_id: r.estrutura_id }]));
    _pbEstrutura.precosChave = chave;
  }
  pbFornecimentoSync();
}

// A campanha tem a plataforma inteira e o banco corta em 8 s: os kits vêm em partes, duas por vez.
const PB_ESTRUTURA_PARTES = 6;
async function pbEstruturaPrecosCampanha(camp, args) {
  const data = [];
  let error = null;
  let proxima = 0;
  const buscar = async () => {
    while (proxima < PB_ESTRUTURA_PARTES && !error) {
      const parte = proxima++;
      const r = await supabaseClient.rpc('precos_campanha_estrutura_lista', { ...args, p_campanha: camp.linha, p_parte: parte, p_partes: PB_ESTRUTURA_PARTES });
      if (r.error) error = r.error; // uma parte que falha derruba tudo: lista pela metade engana o vendedor
      else data.push(...(Array.isArray(r.data) ? r.data : []));
    }
  };
  await Promise.all([buscar(), buscar()]);
  return { data, error };
}

function pbEstruturaEscolher(campo, valor) {
  if (!['telhado', 'linha'].includes(campo)) return;
  if (typeof _orcamentoGerando !== 'undefined' && _orcamentoGerando) { pbFornecimentoRender(); return; }
  _pbEstrutura[campo] = String(valor || '');
  if (campo === 'telhado') {
    const linhas = pbEstruturaLinhas(_pbEstrutura.telhado);
    if (!linhas.includes(_pbEstrutura.linha)) _pbEstrutura.linha = linhas[0] || PB_ESTRUTURA_PADRAO.linha;
  }
  if (typeof _pbd !== 'undefined' && _pbd) _pbd.verMais = false;
  if (typeof orcamentoLimparKit === 'function') orcamentoLimparKit();
  pbEstruturaCarregarPrecos(true);
  pbFornecimentoSync();
}

function pbEstruturaTentarDeNovo() {
  pbEstruturaCarregarPrecos(true);
  pbFornecimentoSync();
}

// Estruturas da distribuidora escolhida (a AVT não tem as linhas Flex/Smart da Helte); sem distribuidora,
// ou integrada (Belenus, que não tem estrutura cadastrada aqui), todas.
function pbEstruturaOpcoesDaDistribuidora() {
  const ops = _pbEstrutura.opcoes || [];
  const dist = _pbFornecimento.distribuidora;
  const dela = dist ? ops.filter((o) => String(o.distribuidora_id) === dist) : [];
  return dela.length ? dela : ops;
}

// Trocou a distribuidora: se ela não monta o telhado/linha atual, fica a mesma telha na linha dela, senão o cerâmico.
function pbEstruturaAjustarDistribuidora() {
  if (!_pbEstrutura.opcoes || pbEstruturaPadrao()) return;
  if (pbEstruturaLinhas(_pbEstrutura.telhado).includes(_pbEstrutura.linha)) return;
  const linhas = pbEstruturaLinhas(_pbEstrutura.telhado);
  if (linhas.length) _pbEstrutura.linha = linhas[0];
  else pbEstruturaReset();
}

// Linhas da estrutura do telhado para módulo até 620 W (o 710 W usa a linha Smart da Helte).
function pbEstruturaLinhas(telhado) {
  const ops = pbEstruturaOpcoesDaDistribuidora().filter((o) => o.telhado === telhado);
  const t1 = ops.filter((o) => Number(o.tamanho) === 1).map((o) => o.linha);
  return [...new Set(t1.length ? t1 : ops.map((o) => o.linha))];
}

// Kits do orçamento: no catálogo ou na campanha com outro telhado, preço com a estrutura escolhida;
// kit sem estrutura compatível sai (_semEstrutura). Promocional nunca muda.
function pbKitsOrcamento() {
  const data = state.data || [];
  const camp = pbCampanhaDesconto();
  const copias = pbEstruturaCampanhaCopias();
  const ativa = !pbEstruturaPadrao() && (!camp || pbEstruturaAtiva());
  const linhaTelhado = copias ? copias.linha : 'catalogo';
  const pronta = ativa && _pbEstrutura.precos && _pbEstrutura.precosChave === pbEstruturaChave();
  const chaveTelhado = !ativa ? 'padrao' : `${pbEstruturaChave()}:${pronta ? 'ok' : 'carregando'}`;
  const chave = camp ? `camp:${camp.id}:${camp.updated_at || ''}:${chaveTelhado}` : chaveTelhado;
  if (_pbKitsOrcCache.data === data && _pbKitsOrcCache.chave === chave) return _pbKitsOrcCache.lista;
  let lista = data;
  if (camp) {
    // Kit do catálogo que entra na campanha vira "kit da campanha" só aqui (state.data não muda):
    // linha da campanha (aba, etiqueta), "Por" com o desconto e "De" = preço normal da unidade.
    // Cópias antigas da campanha (modo cópias) ficam de fora.
    lista = [];
    data.forEach((k) => {
      const l = k.linha || 'catalogo';
      if (l === camp.linha) return;
      if (l === 'catalogo' && k.ativo !== false && Number(k.price) > 0 && Campanhas.kitOk(camp, k)) {
        // outro telhado: o desconto entra em cima do preço da unidade com essa estrutura
        const tel = pronta ? _pbEstrutura.precos.get(String(k.id)) : null;
        if (ativa && !tel) { lista.push({ ...k, linha: camp.linha, _campanhaId: camp.id, _semEstrutura: true }); return; }
        const normal = tel ? Number(tel.price) : Number(k.price);
        lista.push({ ...k, ...(tel ? { _estrutura_id: tel.estrutura_id } : {}), linha: camp.linha, price: Campanhas.preco(camp, normal, k.id), list_price: Math.max(normal, Campanhas.preco(camp, normal, k.id)), _campanhaId: camp.id, _precoNormal: normal });
      } else lista.push(k);
    });
  } else if (ativa) {
    lista = data.map((k) => {
      if ((k.linha || 'catalogo') !== linhaTelhado) return k;
      const p = pronta ? _pbEstrutura.precos.get(String(k.id)) : null;
      if (!p) return { ...k, _semEstrutura: true };
      return { ...k, price: p.price, list_price: Math.max(p.list_price, p.price), _estrutura_id: p.estrutura_id, _precoPadrao: k.price };
    });
  }
  _pbKitsOrcCache = { data, chave, lista };
  return lista;
}

// Telhado + linha num seletor só (4º cartão do painel): "Cerâmico / colonial", "Cerâmico / colonial · Flex"...
function pbEstruturaEscolherValor(valor) {
  const [telhado, linha] = String(valor || '').split('|');
  if (!telhado || !linha) return;
  if (typeof _orcamentoGerando !== 'undefined' && _orcamentoGerando) { pbFornecimentoRender(); return; }
  _pbEstrutura.telhado = telhado;
  _pbEstrutura.linha = linha;
  if (typeof _pbd !== 'undefined' && _pbd) _pbd.verMais = false;
  if (typeof orcamentoLimparKit === 'function') orcamentoLimparKit();
  pbEstruturaCarregarPrecos(true);
  pbFornecimentoSync();
}

function pbEstruturaOpcoesTelhado() {
  const ops = pbEstruturaOpcoesDaDistribuidora();
  const vistos = new Set();
  const lista = [];
  ops.forEach((o) => {
    if (!pbEstruturaLinhas(o.telhado).includes(o.linha)) return;
    const v = `${o.telhado}|${o.linha}`;
    const nome = o.telhado === 'solo' ? 'Solo' : `${o.telhado_nome}${o.linha !== 'standard' ? ' · ' + (PB_ESTRUTURA_LINHAS[o.linha] || o.linha) : ''}`;
    // Mesmo nome em duas distribuidoras (Solo: Pratyc na Helte, standard na AVT) aparece uma vez só.
    if (vistos.has(v) || vistos.has(nome)) return;
    vistos.add(v);
    vistos.add(nome);
    lista.push({ valor: v, nome });
  });
  return lista.length ? lista : [{ valor: 'ceramico|standard', nome: 'Cerâmico / colonial' }];
}

function pbEstruturaRender() {
  const sel = document.getElementById('pb-filtro-telhado');
  if (!sel) return;
  if (state.pbProposalMode !== 'PROMOCIONAL' || !pbLinhaTemTelhado()) return;
  if (!_pbEstrutura.opcoes) pbEstruturaCarregarOpcoes();
  const integrada = typeof pbIntegracaoAtual === 'function' && pbIntegracaoAtual();
  const atual = `${_pbEstrutura.telhado}|${_pbEstrutura.linha}`;
  // Distribuidora integrada: um item por telhado que ela monta (a estrutura sai da cotação dela).
  if (integrada) sel.innerHTML = pbIntegracaoTelhadoOpcoesHTML(integrada);
  else {
    sel.innerHTML = pbEstruturaOpcoesTelhado().map((t) => `<option value="${escapeHTML(t.valor)}">${escapeHTML(t.nome)}</option>`).join('');
    sel.value = atual;
  }
  sel.disabled = !_pbEstrutura.opcoes;
  const hint = document.getElementById('pb-estrutura-hint');
  if (hint) {
    const nomeDist = integrada ? (INTEGRACOES_INFO[integrada]?.nome || integrada) : '';
    const comErro = !integrada && !!_pbEstrutura.erro && !pbEstruturaPadrao();
    hint.textContent = integrada
      ? (pbIntegracaoTelhadoOk(integrada, _pbEstrutura.telhado) ? `A cotação na ${nomeDist} sai com a estrutura dela pra esse telhado.` : `A ${nomeDist} não tem estrutura pra esse telhado. Escolha outro pra cotar.`)
      : comErro ? _pbEstrutura.erro
      : pbEstruturaPadrao() ? ''
      : _pbEstrutura.carregandoChave ? 'Calculando os preços com a estrutura escolhida...'
      : 'Preços com a estrutura desse telhado. Kits com módulo de 710 W usam a linha Smart.';
    if (comErro) hint.insertAdjacentHTML('beforeend', ' <button type="button" class="btn btn-ghost btn-sm" onclick="pbEstruturaTentarDeNovo()">Tentar de novo</button>');
    hint.classList.toggle('hidden', !hint.textContent);
  }
}

function pbKitCompativel(kit) {
  if (!kit || kit.ativo === false) return false;
  if (!pbKitDaLinha(kit)) return false;
  if (kit._semEstrutura && pbLinhaTemTelhado()) return false;
  if (!pbKitDentroDaFaixa(kit)) return false; // placas demais (ou de menos) pro inversor
  if (!pbKitDentroDaTrava(kit)) return false; // trava comercial (configuracoes; vazia = desligada)
  const f = _pbFornecimento;
  // Kit sem distribuidora marcada vale para a distribuidora escolhida quando
  // ela oferece o módulo e o inversor dele (conferido no fim).
  if (f.distribuidora && kit.distribuidora_id && String(kit.distribuidora_id) !== f.distribuidora) return false;
  const distribuidora = String(kit.distribuidora_id || f.distribuidora || '');
  if (f.modulo) {
    const modulo = _catalogoDistrib.equipamentos.find((e) => String(e.id) === String(kit.modulo_id) && e.tipo === 'modulo' && e.ativo !== false);
    if (pbDescricaoModulo(modulo) !== f.modulo) return false;
  }
  if (f.inversor && pbMarcaDoComponente(kit.inversor_id, 'inversor') !== f.inversor) return false;
  if (distribuidora) {
    if (!_catalogoDistrib.carregado) return false;
    const disponiveis = new Set(catalogoEquipamentosDaDistribuidora(distribuidora).map((e) => String(e.id)));
    if (!kit.modulo_id || !kit.inversor_id || !disponiveis.has(String(kit.modulo_id)) || !disponiveis.has(String(kit.inversor_id))) return false;
  }
  return true;
}

// Por que a seleção não tem kit: se sem o filtro de marca (ou de módulo) haveria
// kit, a culpa é do equipamento escolhido e o vendedor deve trocar a marca.
function pbMotivoSemKit(categoria, serve = () => true) {
  const f = _pbFornecimento;
  if (pbEstruturaAtiva()) {
    if (_pbEstrutura.carregandoChave) return 'Calculando os preços com a estrutura escolhida...';
    if (_pbEstrutura.erroChave === pbEstruturaChave()) return `${_pbEstrutura.erro} Toque em "Tentar de novo" no cartão Telhado do cliente.`;
    const comEstrutura = pbKitsOrcamento().some((k) => k.categoria === categoria && k.ativo !== false && Number(k.price) > 0 && pbKitCompativel(k) && serve(k));
    const semFiltroEstrutura = (state.data || []).some((k) => k.categoria === categoria && k.ativo !== false && Number(k.price) > 0 && pbKitCompativel(k) && serve(k));
    if (!comEstrutura && semFiltroEstrutura) return 'A distribuidora não tem estrutura desse telhado para os kits desta seleção. Troque o telhado ou o módulo.';
  }
  const base = pbKitsBase().filter((k) => k.categoria === categoria && k.ativo !== false && Number(k.price) > 0);
  const haveriaSem = (campo) => {
    const salvo = f[campo];
    f[campo] = '';
    try { return base.some((k) => pbKitCompativel(k) && serve(k)); } finally { f[campo] = salvo; }
  };
  if (f.inversor && haveriaSem('inversor')) return `A marca ${f.inversor} não tem inversor compatível com a configuração atual. Troque a marca do inversor.`;
  if (f.modulo && haveriaSem('modulo')) return `O módulo ${f.modulo} não tem kit compatível com a configuração atual. Troque o módulo.`;
  return '';
}

function pbKitDistribuidoraNome(kit) {
  const id = kit?.distribuidora_id || _pbFornecimento.distribuidora;
  return id ? catalogoDistribuidora(id)?.nome || '' : '';
}

function pbFornecimentoReset() {
  _pbFornecimento = { distribuidora: '', modulo: '', inversor: '' };
}

function pbFornecimentoMount() {
  if (!document.getElementById('pb-fornecimento-panel')) {
    const panel = document.createElement('div');
    panel.id = 'pb-fornecimento-panel';
    panel.className = 'pbd-fornecimento';
    // Modo simples: filtros da lista de kits. Avançado (kit-montado.js): o vendedor monta o kit.
    panel.innerHTML = `<div class="pbd-forn-topo"><div class="pbd-sec"><i data-lucide="boxes"></i> Equipamentos e distribuidora</div></div>
      <p id="pb-fornecimento-hint" class="pbd-hint"></p>
      <div id="pb-forn-simples" class="pbd-fornecimento-fields">
        <label id="pb-forn-telhado" class="pbd-forn-campo hidden"><i data-lucide="home" class="pbd-forn-ic"></i><span class="pbd-forn-cap" data-pb-cap="Telhado do cliente">1 · Telhado do cliente</span><select id="pb-filtro-telhado" class="pbd-input v2-select" data-titulo="Telhado do cliente" onchange="pbEstruturaEscolherValor(this.value)"></select></label>
        <label class="pbd-forn-campo"><i data-lucide="warehouse" class="pbd-forn-ic"></i><span class="pbd-forn-cap" data-pb-cap="Distribuidora">2 · Distribuidora</span><select id="pb-filtro-distribuidora" class="pbd-input v2-select" data-titulo="Distribuidora do kit" onchange="pbFornecimentoEscolher('distribuidora',this.value)"></select></label>
        <label class="pbd-forn-campo"><i data-lucide="solar-panel" class="pbd-forn-ic"></i><span class="pbd-forn-cap" data-pb-cap="Módulo / painel">3 · Módulo / painel</span><select id="pb-filtro-modulo" class="pbd-input v2-select" data-titulo="Módulo / painel" onchange="pbFornecimentoEscolher('modulo',this.value)"></select></label>
        <label class="pbd-forn-campo"><i data-lucide="zap" class="pbd-forn-ic"></i><span class="pbd-forn-cap" data-pb-cap="Inversor / micro">4 · Inversor / micro</span><select id="pb-filtro-inversor" class="pbd-input v2-select" data-titulo="Marca do inversor / microinversor" onchange="pbFornecimentoEscolher('inversor',this.value)"></select></label>
        <div id="pb-forn-ordem" class="pbd-forn-ordem hidden"></div>
      </div>
      <div id="pb-forn-avancado" class="pbd-fornecimento-fields is-avancado hidden"></div>
      <p id="pb-km-info" class="pbd-km-info hidden"></p>
      <p id="pb-estrutura-hint" class="pbd-hint hidden"></p>
      <div id="pb-fornecimento-aviso" class="pbd-hint" aria-live="polite"></div>`;
    document.getElementById('pb-kit-fornecimento-slot')?.appendChild(panel);
    if (window.lucide) lucide.createIcons();
  }
  pbFornecimentoRender();
  if (!_catalogoDistrib.carregado && !_catalogoDistrib.erro) carregarCatalogoDistribuidoras().then(() => {
    if (state.pbActiveClient) pbFornecimentoSync();
  });
  if (typeof carregarIntegracoesAtivas === 'function') carregarIntegracoesAtivas().then(() => {
    if (state.pbActiveClient && (_pbFornecimento.distribuidora || pbCampanhaDesconto())) pbFornecimentoSync();
  });
}

// A carga normal só traz os 1.000 primeiros kits: a aba aberta (promocionais,
// catálogo ou campanha) é buscada inteira na primeira vez e a lista se refaz.
function pbGarantirLinhaCompleta() {
  if (typeof linhaCompletaEstado !== 'function' || state.pbProposalMode !== 'PROMOCIONAL') return;
  const linha = pbLinhaDados();
  if (linhaCompletaEstado(linha) !== 'falta') return;
  carregarLinhaCompleta(linha).then(() => {
    if (state.pbProposalMode === 'PROMOCIONAL' && pbLinhaDados() === linha
      && (typeof orcamentoAberto !== 'function' || orcamentoAberto())) pbFornecimentoSync();
  });
}

// A aba ainda está buscando todos os kits: a lista e o "Pelo consumo" esperam
// (lista pela metade engana o vendedor e recomenda kit errado).
function pbBuscandoKits() {
  if (typeof linhaCompletaCarregando !== 'function' || state.pbProposalMode !== 'PROMOCIONAL') return false;
  pbGarantirLinhaCompleta();
  return linhaCompletaCarregando(pbLinhaDados());
}

// O "Ordenar por" da lista vai pro espaço livre da grade de filtros quando ela
// está na tela (fica alinhado com os cartões); sem filtros, volta pro cabeçalho da lista.
function pbOrdemPosicionar() {
  const slot = document.getElementById('pb-forn-ordem');
  const topo = document.querySelector('#pb-products-container .pbl-topo');
  const card = (slot && slot.querySelector('.pbl-ordem')) || (topo && topo.querySelector('.pbl-ordem'));
  if (!slot) return;
  const panel = document.getElementById('pb-fornecimento-panel');
  const simples = document.getElementById('pb-forn-simples');
  const noPainel = Boolean(card && panel && simples && !panel.classList.contains('hidden') && !simples.classList.contains('hidden'));
  if (card) {
    const destino = noPainel ? slot : topo;
    if (destino && card.parentElement !== destino) destino.appendChild(card);
  }
  slot.classList.toggle('hidden', !noPainel);
  if (simples) simples.classList.toggle('cinco', [...simples.children].filter((c) => !c.classList.contains('hidden')).length === 5);
}

function pbFornecimentoRender() {
  try { _pbFornecimentoRender(); } finally { pbOrdemPosicionar(); }
}

function _pbFornecimentoRender() {
  pbGarantirLinhaCompleta();
  const panel = document.getElementById('pb-fornecimento-panel');
  if (!panel) return;
  const slot = document.getElementById('pb-kit-fornecimento-slot');
  if (slot && panel.parentElement !== slot) slot.appendChild(panel);
  pbLinhaRender();
  // Promocionais são tabelados: sem filtro. A campanha também é tabelada, mas pode
  // ter a plataforma inteira: ganha telhado, distribuidora, módulo e marca do inversor.
  // Na campanha a distribuidora só filtra: a cotação ao vivo (Belenus/AVT)
  // fica desligada fora do catálogo (pbIntegracaoAtual).
  const campLinha = pbCampanhaNoAr();
  const ehCampanha = state.pbProposalMode === 'PROMOCIONAL' && Boolean(campLinha) && pbLinhaAtual() === campLinha.linha;
  panel.classList.toggle('hidden', state.pbProposalMode !== 'PROMOCIONAL' || !(pbLinhaAtual() === 'catalogo' || ehCampanha));
  const catalogo = state.pbProposalMode === 'PROMOCIONAL' && pbLinhaAtual() === 'catalogo';
  const campDesc = ehCampanha ? pbCampanhaDesconto() : null;
  document.getElementById('pb-forn-telhado')?.classList.toggle('hidden', !(catalogo || (ehCampanha && pbLinhaTemTelhado())));
  // Numeração dos cartões visíveis (telhado é o 1º quando aparece; o parceiro não tem telhado).
  let nCap = 0;
  document.querySelectorAll('#pb-forn-simples > .pbd-forn-campo').forEach((c) => {
    const cap = c.querySelector('[data-pb-cap]');
    if (!cap || c.classList.contains('hidden')) return;
    cap.textContent = `${++nCap} · ${cap.dataset.pbCap}`;
  });
  document.getElementById('pb-forn-simples')?.classList.toggle('quatro', catalogo || ehCampanha);
  if (typeof hibridoRenderPainel === 'function' && hibridoRenderPainel(panel)) return;
  if (typeof kitMontadoRenderPainel === 'function' && kitMontadoRenderPainel(panel)) return;
  document.getElementById('pb-fornecimento-hint').textContent = ehCampanha
    ? `Filtre os kits da ${campLinha.nome || 'campanha'} pela distribuidora, pelo módulo${pbLinhaTemTelhado() ? ', pela marca do inversor e pelo telhado' : ' e pela marca do inversor'}.${campDesc && pbCampanhaDistVivo(campDesc).length ? ` Na ${pbCampanhaDistVivo(campDesc).map((d) => d.nome).join(' e na ')}, cote ao vivo: o desconto da campanha entra em cima do valor cotado.` : ''}`
    : 'Filtre os kits pela distribuidora, pelo módulo, pela marca do inversor e pelo telhado.';
  const disponiveis = catalogoEquipamentosDaDistribuidora(_pbFornecimento.distribuidora);
  const integrada = typeof pbIntegracaoAtual === 'function' ? pbIntegracaoAtual() : null;
  // Só oferece módulo/marca que está em algum kit ativo do tipo escolhido
  // (inversor ou micro): escolher uma opção nunca deixa a lista vazia à toa.
  // Com distribuidora escolhida, só os kits dela contam: o mesmo inversor pode
  // estar em kit de outra distribuidora (HYXIPOWER é kit na AVT, não na Helte).
  const distEscolhida = _pbFornecimento.distribuidora;
  const kitsTipo = pbKitsBase().filter((k) => k.categoria === state.pbCategory && k.ativo !== false && Number(k.price) > 0 && pbKitDaLinha(k)
    && (!distEscolhida || !k.distribuidora_id || String(k.distribuidora_id) === distEscolhida));
  const emKits = new Set(kitsTipo.flatMap((k) => [String(k.modulo_id), String(k.inversor_id)]));
  const usados = kitsTipo.length ? disponiveis.filter((e) => emKits.has(String(e.id))) : disponiveis;
  // Distribuidora integrada: os dois campos mostram o que ELA tem (buscado no servidor).
  const avisoIntegrada = integrada && typeof pbIntegracaoPreencherFiltros === 'function'
    ? pbIntegracaoPreencherFiltros(document.getElementById('pb-filtro-modulo'), document.getElementById('pb-filtro-inversor')) : '';
  if (!integrada) ['modulo', 'inversor'].forEach((tipo) => {
    const select = document.getElementById(`pb-filtro-${tipo}`);
    const opcoes = tipo === 'modulo' ? pbModulosEquipamentos(usados) : pbMarcasEquipamentos(usados, tipo);
    if (_pbFornecimento[tipo] && !opcoes.includes(_pbFornecimento[tipo])) _pbFornecimento[tipo] = '';
    select.innerHTML = '<option value="">Sem preferência</option>' + opcoes.map((opcao) =>
      `<option value="${escapeHTML(opcao)}">${escapeHTML(opcao)}</option>`).join('');
    select.value = _pbFornecimento[tipo];
    select.disabled = !_catalogoDistrib.carregado;
  });
  const dist = document.getElementById('pb-filtro-distribuidora');
  // campanha: só as distribuidoras que têm kit nela (do tipo escolhido)
  const distDaCampanha = ehCampanha ? new Set(pbKitsBase().filter((k) => k.categoria === state.pbCategory && k.ativo !== false
    && Number(k.price) > 0 && pbKitDaLinha(k) && k.distribuidora_id).map((k) => String(k.distribuidora_id))) : null;
  if (distDaCampanha && _pbFornecimento.distribuidora) distDaCampanha.add(_pbFornecimento.distribuidora);
  // campanha por desconto: a distribuidora que cota ao vivo (Belenus) também aparece, mesmo sem kit pronto
  if (distDaCampanha && campDesc) pbCampanhaDistVivo(campDesc).forEach((d) => distDaCampanha.add(String(d.id)));
  dist.innerHTML = '<option value="">Todas as distribuidoras</option>' + _catalogoDistrib.distribuidoras.filter((d) => d.ativo !== false && (!distDaCampanha || distDaCampanha.has(String(d.id))))
    .map((d) => `<option value="${escapeHTML(d.id)}">${escapeHTML(d.nome)}</option>`).join('');
  dist.value = _pbFornecimento.distribuidora;
  dist.disabled = !_catalogoDistrib.carregado;
  const aviso = document.getElementById('pb-fornecimento-aviso');
  // Problema na distribuidora integrada vem como cartão de alerta ({ html }); o resto é dica em texto.
  const alertaHtml = _catalogoDistrib.carregado && !_catalogoDistrib.erro && integrada && avisoIntegrada?.html;
  aviso.classList.toggle('pbd-hint', !alertaHtml);
  if (alertaHtml) {
    aviso.innerHTML = alertaHtml;
    if (window.lucide) lucide.createIcons();
  } else {
    aviso.textContent = _catalogoDistrib.erro ? 'Não foi possível carregar as distribuidoras. Tente atualizar a página.'
      : !_catalogoDistrib.carregado ? 'Carregando catálogo...'
      : integrada ? avisoIntegrada
      : _pbFornecimento.distribuidora && !disponiveis.length ? 'Nenhum equipamento disponível nesta distribuidora.' : '';
  }
  aviso.classList.toggle('hidden', !aviso.textContent.trim());
  if (window.uiV2Select) window.uiV2Select.scan(panel);
}

function pbFornecimentoEscolher(campo, value) {
  if (!['distribuidora', 'modulo', 'inversor'].includes(campo)) return;
  if (typeof _orcamentoGerando !== 'undefined' && _orcamentoGerando) { pbFornecimentoRender(); return; }
  if (campo !== 'distribuidora' && typeof pbIntegracaoAtual === 'function' && pbIntegracaoAtual()) {
    pbIntegracaoEscolher(campo, value);
    return;
  }
  _pbFornecimento[campo] = campo === 'distribuidora' ? String(value || '') : pbMarcaEquipamento(value);
  if (campo === 'distribuidora') {
    // A mesma marca pode ter ofertas distintas nas duas fornecedoras; limpar
    // as preferências evita carregar o kit/preço da distribuidora anterior.
    _pbFornecimento.modulo = '';
    _pbFornecimento.inversor = '';
    pbEstruturaAjustarDistribuidora();
  }
  if (typeof orcamentoLimparKit === 'function') orcamentoLimparKit();
  pbFornecimentoSync();
}

function pbFornecimentoSync() {
  if (pbEstruturaAtiva()) pbEstruturaCarregarPrecos();
  pbFornecimentoRender();
  if (state.pbProposalMode === 'PROMOCIONAL' && typeof renderModalProducts === 'function') renderModalProducts();
  if (typeof orcamentoAtualizarResumo === 'function') orcamentoAtualizarResumo();
}

// ---------- catálogo administrativo: ofertas na edição do equipamento ----------
function catalogoOfertaRow(oferta = {}) {
  return `<div class="catalogo-oferta-row">
    <select class="pbd-input" data-oferta-dist aria-label="Distribuidora"><option value="">Escolha a distribuidora</option>${_catalogoDistrib.distribuidoras.map((d) => `<option value="${escapeHTML(d.id)}" ${String(d.id) === String(oferta.distribuidora_id) ? 'selected' : ''}>${escapeHTML(d.nome)}${d.ativo === false ? ' (inativa)' : ''}</option>`).join('')}</select>
    <input class="pbd-input" data-oferta-preco aria-label="Preço nesta distribuidora" type="number" min="0" step="0.01" placeholder="Preço (R$)" value="${oferta.preco_unitario ?? ''}">
    <label class="catalogo-oferta-ativo"><input type="checkbox" data-oferta-ativo ${oferta.ativo !== false ? 'checked' : ''}> Disponível</label>
    <button type="button" class="btn btn-ghost btn-icon" aria-label="Remover oferta" onclick="this.closest('.catalogo-oferta-row').remove()"><i data-lucide="x"></i></button>
  </div>`;
}

async function catalogoOfertasEquipamentoAbrir(id) {
  const host = document.getElementById('equip-ofertas-lista');
  if (!host) return;
  document.getElementById('equip-ofertas-section').dataset.pronto = '';
  host.innerHTML = '<p class="pbd-hint">Carregando ofertas...</p>';
  document.getElementById('equip-ofertas-add').disabled = true;
  await carregarCatalogoDistribuidoras(true);
  if (document.getElementById('equip-id')?.value !== String(id || '')) return;
  host.innerHTML = _catalogoDistrib.erro ? '<p class="pbd-hint">Não foi possível carregar as ofertas. Atualize a página antes de salvar.</p>'
    : _catalogoDistrib.ofertas.filter((o) => String(o.componente_id) === String(id)).map(catalogoOfertaRow).join('');
  document.getElementById('equip-ofertas-add').disabled = Boolean(_catalogoDistrib.erro);
  document.getElementById('equip-ofertas-section').dataset.pronto = _catalogoDistrib.erro ? '' : '1';
  if (window.lucide) lucide.createIcons();
}

function catalogoOfertaAdicionar() {
  const host = document.getElementById('equip-ofertas-lista');
  if (!host || !_catalogoDistrib.carregado) return;
  host.insertAdjacentHTML('beforeend', catalogoOfertaRow());
  if (window.lucide) lucide.createIcons();
}

function catalogoLerOfertasEquipamento() {
  if (document.getElementById('equip-ofertas-section')?.dataset.pronto !== '1') throw new Error('Aguarde carregar as ofertas antes de salvar.');
  const vistas = new Set();
  return Array.from(document.querySelectorAll('#equip-ofertas-lista .catalogo-oferta-row')).map((row) => {
    const distribuidora_id = row.querySelector('[data-oferta-dist]').value;
    const raw = row.querySelector('[data-oferta-preco]').value;
    const preco_unitario = Number(raw);
    if (!distribuidora_id || raw === '' || !Number.isFinite(preco_unitario) || preco_unitario < 0) throw new Error('Escolha a distribuidora e informe um preço válido em cada oferta.');
    if (vistas.has(distribuidora_id)) throw new Error('Cada distribuidora deve aparecer uma vez neste equipamento.');
    vistas.add(distribuidora_id);
    return { distribuidora_id, preco_unitario, ativo: row.querySelector('[data-oferta-ativo]').checked };
  });
}

async function catalogoCriarDistribuidora() {
  if (!state.isAdmin) return;
  const input = document.getElementById('equip-nova-distribuidora');
  const nome = input.value.trim();
  if (!nome) return showToast('Informe o nome da distribuidora.');
  const btn = document.getElementById('equip-distribuidora-add');
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    const { data, error } = await supabaseClient.from('distribuidoras').insert([{ nome }]).select('id,nome,ativo').single();
    if (error) throw error;
    _catalogoDistrib.distribuidoras.push(data);
    // Atualiza as listas sem descartar os preços ainda não salvos.
    document.querySelectorAll('#equip-ofertas-lista [data-oferta-dist]').forEach((s) => {
      const option = document.createElement('option'); option.value = data.id; option.textContent = data.nome; s.appendChild(option);
    });
    input.value = '';
    showToast('DISTRIBUIDORA CADASTRADA');
  } catch (error) { showToast(error.code === '23505' ? 'Esta distribuidora já está cadastrada.' : `Erro ao cadastrar distribuidora: ${error.message}`); }
  finally { btn.disabled = false; }
}

// ---------- vínculo do kit (mesmo catálogo de módulos/inversores) ----------
async function catalogoKitAbrir(item) {
  const id = item?.id || '';
  const section = document.getElementById('kit-fornecimento-section');
  if (!section) return;
  section.dataset.pronto = '';
  section.dataset.modulo = item?.modulo_id || '';
  section.dataset.inversor = item?.inversor_id || '';
  document.getElementById('form-modulo-qtd').value = item?.modulo_qtd || '';
  document.getElementById('form-inversor-qtd').value = item?.inversor_qtd || '';
  await carregarCatalogoDistribuidoras();
  if (document.getElementById('form-id')?.value !== String(id)) return;
  const dist = document.getElementById('form-distribuidora');
  dist.innerHTML = '<option value="">Sem distribuidora vinculada</option>' + _catalogoDistrib.distribuidoras.map((d) => `<option value="${escapeHTML(d.id)}">${escapeHTML(d.nome)}${d.ativo === false ? ' (inativa)' : ''}</option>`).join('');
  dist.value = item?.distribuidora_id || '';
  catalogoKitEquipamentosSync(false);
  section.dataset.pronto = _catalogoDistrib.erro ? '' : '1';
}

function catalogoKitEquipamentosSync(limpar = true) {
  const section = document.getElementById('kit-fornecimento-section');
  const dist = document.getElementById('form-distribuidora').value;
  const lista = dist ? catalogoEquipamentosDaDistribuidora(dist) : _catalogoDistrib.equipamentos;
  ['modulo', 'inversor'].forEach((tipo) => {
    const select = document.getElementById(`form-${tipo}`);
    const atual = limpar ? '' : section.dataset[tipo];
    select.innerHTML = `<option value="">Escolha o ${tipo === 'modulo' ? 'módulo' : 'inversor'}</option>` + lista.filter((e) => e.tipo === tipo)
      .map((e) => `<option value="${escapeHTML(e.id)}">${escapeHTML(e.nome)}</option>`).join('');
    select.value = atual || '';
    select.disabled = !state.isAdmin;
  });
  if (limpar) { document.getElementById('form-modulo-qtd').value = ''; document.getElementById('form-inversor-qtd').value = ''; }
  ['form-distribuidora', 'form-modulo-qtd', 'form-inversor-qtd'].forEach((id) => { document.getElementById(id).disabled = !state.isAdmin; });
}

function catalogoKitLer() {
  if (document.getElementById('kit-fornecimento-section')?.dataset.pronto !== '1') throw new Error('Aguarde carregar o catálogo antes de salvar.');
  const distribuidora_id = document.getElementById('form-distribuidora').value || null;
  const modulo_id = document.getElementById('form-modulo').value || null;
  const inversor_id = document.getElementById('form-inversor').value || null;
  const modulo_qtd = Number(document.getElementById('form-modulo-qtd').value) || null;
  const inversor_qtd = Number(document.getElementById('form-inversor-qtd').value) || null;
  if ((modulo_id && (!Number.isInteger(modulo_qtd) || modulo_qtd <= 0)) || (inversor_id && (!Number.isInteger(inversor_qtd) || inversor_qtd <= 0))) throw new Error('Informe a quantidade de cada equipamento do kit.');
  if (distribuidora_id && (!modulo_id || !inversor_id || !catalogoDistribuidora(distribuidora_id)?.ativo)) throw new Error('Vincule uma distribuidora ativa, um módulo e um inversor disponíveis nela.');
  if (distribuidora_id) {
    const disponiveis = catalogoEquipamentosDaDistribuidora(distribuidora_id);
    if (!disponiveis.some((e) => e.tipo === 'modulo' && String(e.id) === modulo_id)
      || !disponiveis.some((e) => e.tipo === 'inversor' && String(e.id) === inversor_id)) throw new Error('Escolha equipamentos disponíveis nesta distribuidora.');
  }
  return { distribuidora_id, modulo_id, modulo_qtd, inversor_id, inversor_qtd };
}

// ==========================================
// INTEGRAÇÃO COM DISTRIBUIDORAS (Admin → Distribuidoras + cotação no orçamento)
// ==========================================
// O servidor (edge function "distribuidoras") loga na distribuidora, cota o kit,
// aplica a precificação e grava a cotação. O navegador do vendedor recebe só
// preço e "De"; o admin também vê o custo. A proposta é criada com cotacao_id e
// o banco copia nome/preço da cotação (o navegador não define o preço).

// A função roda sempre em São Paulo: nos logs de 08/10 todas as recusas imediatas (403) da Belenus
// vieram da função rodando nos EUA, e as cotações que deram certo rodaram em São Paulo.
const DISTRIBUIDORAS_REGIAO = 'sa-east-1';
function invocarDistribuidoras(body) {
  return supabaseClient.functions.invoke('distribuidoras', { body, region: DISTRIBUIDORAS_REGIAO });
}

const INTEGRACOES_INFO = {
  belenus: { nome: 'Belenus', login: 'senha', descricao: 'Cota pela tabela de preços guardada na plataforma, sem entrar no portal da Belenus. Testar conexão mostra a data da tabela. O estoque se confirma na hora da compra.',
    // Telhados (tabela estruturas) que a edge function traduz pra estrutura da Belenus. Sem kalhetão.
    telhados: ['ceramico', 'fibro_madeira', 'fibro_metal', 'laje', 'mini_trilho', 'mini_trilho_alto', 'trapezoidal', 'shingle', 'solo'],
    // Nome na tela quando a estrutura da distribuidora é uma medida específica.
    telhadoNomes: { mini_trilho: 'Metálico · mini trilho 130 mm' } },
  helte:   { nome: 'Helte', login: 'oauth', descricao: 'A Helte conecta por autorização oficial (OAuth), como na Groner. Falta a Helte enviar o client_id e o client_secret da Ágil Solar.' },
};

let _integracoesAtivas = null;      // Map distribuidora_id -> provedor
let _integracoesAtivasPromise = null;
let _pbCot = { chave: '', placas: '', carregando: false, erro: '', kits: [] };
const _pbCotOpcoes = {};                    // distribuidora_id -> { carregando, erro, modulos, padrao, marcas_inversor, marcas_micro }
const _pbCotSel = { modulo: '', marca: '' }; // módulo (sku) e marca escolhidos pra cotar
// Número da cotação que vale: mudou módulo/marca/placas no meio, a resposta antiga é descartada.
let _pbCotSeq = 0;
// Mesma cotação (cliente + parâmetros) nos últimos 10 min volta daqui, sem consultar a distribuidora
// de novo: poupa a Belenus de quem clica duas vezes ou troca de marca e volta.
const _pbCotMemo = new Map();
const PB_COT_MEMO_MS = 10 * 60_000;
// Distribuidora pausada: quando a pausa acaba a tela cota de novo sozinha (uma vez só), se nada mudou.
let _pbCotRetomar = null; // { timer, em }

function pbCotCancelarRetomada() {
  if (_pbCotRetomar) clearTimeout(_pbCotRetomar.timer);
  _pbCotRetomar = null;
}

function pbCotAgendarRetomada(ate, seq, cot, auto) {
  pbCotCancelarRetomada();
  const falta = Number(ate) - Date.now();
  if (auto || !(falta > 0) || falta > 30 * 60_000) return;
  const em = Number(ate) + 3000;
  const timer = setTimeout(() => {
    _pbCotRetomar = null;
    // Mudou a escolha, o cliente ou saiu da tela: não cota por conta própria.
    if (seq !== _pbCotSeq || cot !== _pbCot || cot.carregando || !cot.erro || !document.querySelector('.pb-cot-campos')) return;
    pbIntegracaoCotar(true);
  }, em - Date.now());
  _pbCotRetomar = { timer, em };
}

async function carregarIntegracoesAtivas(force = false) {
  if (_integracoesAtivas && !force) return _integracoesAtivas;
  if (_integracoesAtivasPromise) return _integracoesAtivasPromise;
  _integracoesAtivasPromise = (async () => {
    try {
      const { data, error } = await supabaseClient.rpc('integracoes_ativas');
      if (error) throw error;
      _integracoesAtivas = new Map((data || []).map((i) => [String(i.distribuidora_id), i.provedor]));
    } catch (err) {
      console.warn('[integrações] não foi possível carregar', err);
      _integracoesAtivas = new Map();
    }
    return _integracoesAtivas;
  })();
  try { return await _integracoesAtivasPromise; } finally { _integracoesAtivasPromise = null; }
}

// Telhados que a distribuidora integrada monta, na ordem da lista de estruturas (um por telhado:
// a linha Standard/Flex/Smart é da Helte; a Belenus tem a estrutura dela pra cada telhado).
function pbIntegracaoTelhados(provedor) {
  const aceitos = INTEGRACOES_INFO[provedor]?.telhados || ['ceramico'];
  const ops = (typeof _pbEstrutura !== 'undefined' && _pbEstrutura.opcoes) || [];
  const vistos = new Set();
  const lista = [];
  ops.forEach((o) => {
    if (!aceitos.includes(o.telhado) || vistos.has(o.telhado)) return;
    vistos.add(o.telhado);
    const linha = (typeof pbEstruturaLinhas === 'function' && pbEstruturaLinhas(o.telhado)[0]) || o.linha;
    const nome = INTEGRACOES_INFO[provedor]?.telhadoNomes?.[o.telhado] || (o.telhado === 'solo' ? 'Solo' : o.telhado_nome);
    lista.push({ telhado: o.telhado, linha, valor: `${o.telhado}|${linha}`, nome });
  });
  return lista.length ? lista : [{ telhado: 'ceramico', linha: 'standard', valor: 'ceramico|standard', nome: 'Cerâmico / colonial' }];
}

function pbIntegracaoTelhadoOk(provedor, telhado) {
  return (INTEGRACOES_INFO[provedor]?.telhados || ['ceramico']).includes(telhado || 'ceramico');
}

// <option>s do telhado pra distribuidora integrada. Telhado que ela não monta (kalhetão) aparece
// marcado e desativado, pra o vendedor ver por que não dá pra cotar.
function pbIntegracaoTelhadoOpcoesHTML(provedor) {
  const tel = (typeof _pbEstrutura !== 'undefined' && _pbEstrutura.telhado) || 'ceramico';
  const lista = pbIntegracaoTelhados(provedor);
  const fora = !pbIntegracaoTelhadoOk(provedor, tel);
  const nomeFora = ((typeof _pbEstrutura !== 'undefined' && _pbEstrutura.opcoes) || []).find((o) => o.telhado === tel)?.telhado_nome || tel;
  return (fora ? `<option value="" selected disabled>${escapeHTML(nomeFora)} (a ${escapeHTML(INTEGRACOES_INFO[provedor]?.nome || provedor)} não tem)</option>` : '')
    + lista.map((t) => `<option value="${escapeHTML(t.valor)}"${!fora && t.telhado === tel ? ' selected' : ''}>${escapeHTML(t.nome)}</option>`).join('');
}

// Distribuidora com kits prontos e preço gravado (Helte, AVT e, desde 16/12, a Belenus): usa a lista
// de kits. A integração da Belenus segue ativa só pro híbrido (hibrido.js).
function distribuidoraTemCatalogo(id) {
  const d = typeof _catalogoDistrib !== 'undefined' ? (_catalogoDistrib.distribuidoras || []).find((x) => String(x.id) === String(id)) : null;
  return d?.regras_kit?.modo === 'calculo';
}

// Provedor da distribuidora escolhida no orçamento, quando ela cota na hora (ou null).
function pbIntegracaoAtual() {
  const id = typeof _pbFornecimento !== 'undefined' ? _pbFornecimento.distribuidora : '';
  if (!id || !_integracoesAtivas || distribuidoraTemCatalogo(id)) return null;
  // Cotação ao vivo no catálogo completo e na campanha por DESCONTO que inclui a
  // distribuidora (o desconto entra em cima do valor cotado: pbCotacaoKits). Na campanha
  // de cópias (preço tabelado) a distribuidora escolhida só filtra a lista de kits.
  if (typeof pbLinhaAtual === 'function' && pbLinhaAtual() !== 'catalogo') {
    const camp = typeof pbCampanhaDesconto === 'function' ? pbCampanhaDesconto() : null;
    if (!camp || state.isParceiro || !Campanhas.distOk(camp, id)) return null;
  }
  return _integracoesAtivas.get(String(id)) || null;
}

// ------------------------------------------------------------------ orçamento
// Aviso em cartão (ícone + título + explicação), legível no celular. Traduz as mensagens do
// servidor: bloqueio temporário (com o horário de volta), kit em falta e erro. Laranja = dá pra
// resolver esperando ou trocando a escolha; vermelho = erro. O detalhe técnico só o admin vê.
function pbIntegracaoAlertaHTML(msg, contexto = 'cotar') {
  const nome = INTEGRACOES_INFO[pbIntegracaoAtual()]?.nome || 'distribuidora';
  const txt = String(msg || '').replace(/^Não foi possível buscar os equipamentos da distribuidora:\s*/i, '').trim();
  // Pausa: 403 ("recusando as consultas") ou 429 ("pediu pra aguardar"), sempre com o horário.
  const bloqueio = txt.match(/(?:recusando as consultas|pediu pra aguardar)[\s\S]*?(\d{1,2}:\d{2})/i);
  let tipo = 'aviso', icone = 'alert-triangle', titulo, corpo, hora = '', chip = '';
  if (bloqueio) {
    icone = 'hourglass'; hora = bloqueio[1];
    titulo = `${nome} pausada por alguns minutos`;
    corpo = /pediu pra aguardar/i.test(txt)
      ? `A ${nome} pediu pra aguardar antes de novas consultas.`
      : `A ${nome} recusou uma consulta. Nosso sistema pausou novas tentativas por precaução; o horário abaixo não garante a liberação pela distribuidora.`;
    if (contexto === 'cotar' && _pbCotRetomar) {
      corpo += ' Pode deixar a tela aberta: a cotação roda de novo sozinha.';
      chip = `Cota de novo sozinho às ${new Date(_pbCotRetomar.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    }
  } else if (/^Esse kit não está disponível/i.test(txt)) {
    icone = 'package-x';
    titulo = `Kit indisponível na ${nome}`;
    const resto = txt.replace(/^Esse kit não está disponível no momento[:.]?\s*/i, '');
    corpo = resto ? resto.charAt(0).toUpperCase() + resto.slice(1) : 'Escolha outro módulo ou outro inversor e cote de novo.';
  } else if (/sendo atualizado/i.test(txt)) {
    icone = 'refresh-cw';
    titulo = 'Atualizando a lista de equipamentos';
    corpo = 'Tente de novo em um minuto.';
  } else {
    tipo = 'erro';
    titulo = contexto === 'equipamentos' ? 'Não foi possível buscar os equipamentos' : 'Não foi possível cotar agora';
    corpo = state.isAdmin && txt ? txt : `A ${nome} não respondeu. Tente de novo em instantes.`;
  }
  return pbAlertaHTML({ tipo, icone, titulo, corpo, hora, chip });
}

function pbAlertaHTML({ tipo = 'aviso', icone = 'alert-triangle', titulo, corpo = '', hora = '', chip = '' }) {
  if (hora && !chip) chip = `Nova tentativa após ${hora}`;
  return `<div class="pb-alerta pb-alerta-${tipo}" role="${tipo === 'erro' ? 'alert' : 'status'}">
      <i data-lucide="${icone}"></i>
      <div>
        <p class="pb-alerta-t">${escapeHTML(titulo)}</p>
        ${corpo ? `<p class="pb-alerta-b">${escapeHTML(corpo)}</p>` : ''}
        ${chip ? `<span class="pb-alerta-chip"><i data-lucide="clock"></i>${escapeHTML(chip)}</span>` : ''}
      </div>
    </div>`;
}

// Módulos e marcas que a distribuidora tem (buscados uma vez por distribuidora).
async function pbIntegracaoCarregarOpcoes(force = false) {
  const id = _pbFornecimento.distribuidora;
  const provedor = pbIntegracaoAtual();
  if (!id || !provedor || (_pbCotOpcoes[id] && !force)) return;
  _pbCotOpcoes[id] = { carregando: true };
  try {
    const { data, error } = await invocarDistribuidoras({ acao: 'opcoes', provedor, placas: (typeof pbPlacasValor === 'function' && pbPlacasValor(620, 'kitsInversor', 10)) || 10 });
    if (error) throw error;
    if (!data?.ok) throw new Error(data?.error || 'Não foi possível buscar os equipamentos.');
    _pbCotOpcoes[id] = { modulos: data.modulos || [], padrao: data.padrao, marcas_inversor: data.marcas_inversor || [], marcas_micro: data.marcas_micro || [] };
    if (!_pbCotSel.modulo || !_pbCotOpcoes[id].modulos.some((m) => m.sku === _pbCotSel.modulo)) _pbCotSel.modulo = data.padrao || '';
  } catch (err) {
    console.error('[integrações] opções', err);
    _pbCotOpcoes[id] = { erro: err?.message || 'Não foi possível buscar os equipamentos.' };
  }
  if (typeof pbFornecimentoRender === 'function') pbFornecimentoRender();
}

// Preenche "Módulo" e "Marca do inversor" com o que a distribuidora tem. Devolve o aviso do
// painel: texto simples, ou { html } com o cartão de alerta quando deu problema.
function pbIntegracaoPreencherFiltros(selMod, selInv) {
  const o = _pbCotOpcoes[_pbFornecimento.distribuidora];
  if (!o) pbIntegracaoCarregarOpcoes();
  if (!o || o.carregando || o.erro) {
    const txt = o?.erro ? 'Indisponível' : 'Carregando…';
    [selMod, selInv].forEach((sel) => { sel.innerHTML = `<option value="">${txt}</option>`; sel.disabled = true; });
    return o?.erro ? { html: pbIntegracaoAlertaHTML(o.erro, 'equipamentos') } : 'Buscando os módulos e as marcas da distribuidora…';
  }
  const micro = state.pbCategory === 'kitsMicro';
  selMod.innerHTML = o.modulos.map((m) => `<option value="${escapeHTML(m.sku)}">${escapeHTML(`${m.fabricante} ${m.potencia} W${m.tipo ? ' · ' + m.tipo : ''}`)}</option>`).join('');
  selMod.value = _pbCotSel.modulo || o.padrao || '';
  selMod.disabled = !o.modulos.length;
  const marcas = micro ? o.marcas_micro : o.marcas_inversor;
  if (_pbCotSel.marca && !marcas.includes(_pbCotSel.marca)) _pbCotSel.marca = '';
  selInv.innerHTML = '<option value="">Sem preferência</option>'
    + marcas.map((m) => `<option value="${escapeHTML(m)}">${escapeHTML(m)}</option>`).join('');
  selInv.value = _pbCotSel.marca;
  selInv.disabled = false;
  return 'Escolha o módulo e a marca, informe as placas e clique em Cotar kits.';
}

// Potência (W) do módulo escolhido pra cotar; sem a lista ainda, 620 W (o padrão das cotações).
function pbIntegracaoModuloW() {
  const o = _pbCotOpcoes[_pbFornecimento.distribuidora];
  const sku = _pbCotSel.modulo || o?.padrao;
  const w = Number(o?.modulos?.find((m) => m.sku === sku)?.potencia);
  return w > 0 ? w : 620;
}

function pbIntegracaoEscolher(campo, value) {
  if (campo === 'modulo') _pbCotSel.modulo = String(value || '');
  if (campo === 'inversor') _pbCotSel.marca = String(value || '');
  pbIntegracaoInvalidar();
}

// Parâmetro mudou: some com os kits e o kit escolhido, e descarta a cotação em andamento.
function pbIntegracaoInvalidar() {
  _pbCotSeq++;
  pbCotCancelarRetomada();
  _pbCot.kits = []; _pbCot.erro = ''; _pbCot.cotadoEm = 0;
  if (typeof orcamentoLimparKit === 'function') orcamentoLimparKit();
  pbFornecimentoSync();
}

function pbCotacaoKits() {
  // Campanha por desconto: "De" = valor cotado; "Por" = com o desconto geral (o banco confere igual).
  const camp = typeof pbCampanhaDesconto === 'function' ? pbCampanhaDesconto() : null;
  const naCamp = Boolean(camp && Campanhas.distOk(camp, _pbFornecimento.distribuidora));
  return (_pbCot.kits || []).filter((k) => !k.erro).map((k) => ({
    id: 'cot:' + k.cotacao_id,
    _cotacaoId: k.cotacao_id,
    ...(naCamp ? { linha: camp.linha, _campanhaId: camp.id, _precoNormal: Number(k.preco) } : {}),
    name: k.titulo,
    brand: k.marca,
    power: k.kwp,
    price: naCamp ? Campanhas.preco(camp, k.preco) : k.preco,
    list_price: naCamp ? Number(k.preco) : k.preco_de,
    categoria: k.categoria,
    ativo: true,
    distribuidora_id: _pbFornecimento.distribuidora,
    _custo: k.custo,
    _frete: k.detalhe_custo || null,
    _margem: k.margem_alvo,
    _modo: k.modo_precificacao || 'markup',
    _inversor: k.inversor,
  }));
}

function pbAcharKit(id) {
  const sid = String(id || '');
  if (sid.startsWith('cot:')) return pbCotacaoKits().find((k) => k.id === sid) || null;
  return (typeof pbKitsOrcamento === 'function' ? pbKitsOrcamento() : (state.data || [])).find((k) => String(k.id) === sid) || null;
}

// Kits da cotação do tipo escolhido (inversor ou micro), do menor preço pro maior.
function pbIntegracaoKitsDaVez() {
  return pbCotacaoKits().filter((k) => k.categoria === state.pbCategory);
}

// Estado da cotação pras duas colunas do orçamento: zera ao trocar distribuidora/cliente/telhado.
function _pbCotEstado() {
  const provedor = pbIntegracaoAtual();
  const info = INTEGRACOES_INFO[provedor] || { nome: provedor };
  const chave = `${_pbFornecimento.distribuidora}|${state.pbActiveClient?.id || ''}`;
  if (_pbCot.chave !== chave) _pbCot = { chave, placas: '', carregando: false, erro: '', kits: [] };
  // Os kits cotados valem pro telhado da cotação: trocou o telhado, cota de novo.
  const telhadoAtual = (typeof _pbEstrutura !== 'undefined' && _pbEstrutura.telhado) || 'ceramico';
  if (!_pbCot.carregando && _pbCot.telhado && _pbCot.telhado !== telhadoAtual) Object.assign(_pbCot, { kits: [], erro: '', cotadoEm: 0, telhado: '' });
  const telhadoFora = !pbIntegracaoTelhadoOk(provedor, telhadoAtual);
  const kits = pbIntegracaoKitsDaVez();
  const erros = (_pbCot.kits || []).filter((k) => k.erro);
  const outrosTipos = pbCotacaoKits().length - kits.length;
  const cotadoAs = _pbCot.cotadoEm ? new Date(_pbCot.cotadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';

  const status = telhadoFora && !_pbCot.carregando
    ? pbAlertaHTML({ icone: 'home', titulo: `A ${info.nome} não tem estrutura pra esse telhado`, corpo: 'Escolha outro no cartão "Telhado do cliente" pra cotar.' })
    : _pbCot.carregando ? ''
    : _pbCot.erro ? pbIntegracaoAlertaHTML(_pbCot.erro)
    : (_pbCot.kits.length && !kits.length)
      ? pbAlertaHTML({
        icone: 'package-x', titulo: `Nenhum kit ${state.pbCategory === 'kitsMicro' ? 'com microinversor' : 'com inversor'} nesta cotação`,
        corpo: outrosTipos ? 'Troque o tipo de kit pra ver os outros.' : '',
      }) : '';
  // Opções que não saíram quando outras saíram (ou, pro admin, sempre: ele vê o motivo).
  // "Indisponível" só quando a distribuidora recusou o equipamento; sem resposta, pede pra tentar de novo.
  const semResposta = erros.filter((e) => pbCotErroTipo(e) !== 'recusado');
  // Nada saiu e todas pararam na pausa: o cartão da pausa acima já diz tudo (não repete).
  const soPausa = !kits.length && _pbCot.erro && erros.every((e) => pbCotErroTipo(e) === 'bloqueio');
  const avisoOpcoes = erros.length && !_pbCot.carregando && !soPausa && (kits.length || state.isAdmin)
    ? pbAlertaHTML({
      icone: 'package-x', titulo: 'Algumas opções não saíram',
      corpo: `Não saíram agora: ${erros.map((e) => e.opcao + (state.isAdmin && e.erro ? ` (${e.erro})` : '')).join(', ')}. `
        + (semResposta.length === erros.length
          ? `A ${info.nome} não respondeu a tempo; cote de novo em alguns minutos.`
          : 'Pra esse equipamento, cote com outro módulo ou outro inversor.'),
    }) : '';
  return { info, telhadoFora, kits, cotadoAs, status, avisoOpcoes };
}

// Detalhe da opção cotada: o admin confere o custo e pra onde o frete foi calculado
// (a unidade; ou a conta Belenus, se ela não atende a cidade).
function _pbCotNotas(k, info) {
  const fr = k._frete;
  const freteAte = fr?.cidade ? ` · frete até ${fr.cidade}/${fr.estado || ''}${fr.frete_destino === 'conta_belenus' ? ' (a Belenus não atendeu a cidade da unidade)' : ''}` : '';
  return [
    state.isAdmin && Number(k._custo) > 0 ? `Só admin: custo ${info.nome} ${formatCurrency(k._custo)}${freteAte}${k._margem != null ? ` · margem-alvo ${String(k._margem).replace('.', ',')}%` : ''}` : '',
    state.isAdmin || state.isGestor ? `Preço: ${k._modo === 'custos' ? 'custos + margem alvo da unidade' : 'markup'}` : '',
  ].filter(Boolean);
}

// Coluna da direita do orçamento: botão de cotar e as opções (mesmo cartão do híbrido).
function pbIntegracaoLadoHTML(kit) {
  const { info, telhadoFora, kits, cotadoAs, status, avisoOpcoes } = _pbCotEstado();
  let html = '';
  if (kits.length && !_pbCot.carregando) {
    html += `<div class="orc-sec">Opções da ${escapeHTML(info.nome)}<button type="button" class="orc-link" onclick="pbIntegracaoCotar()" ${telhadoFora ? 'disabled' : ''}>cotar de novo</button></div>`;
    html += kits.map((k, i) => {
      const on = Boolean(kit && String(kit.id) === k.id);
      const temDe = Number(k.list_price) > Number(k.price);
      const det = `${String(k.power).replace('.', ',')} kWp · frete incluso${cotadoAs ? ` · cotado às ${cotadoAs}` : ''}`;
      return `<button type="button" class="hb-op${on ? ' is-on' : ''}" data-kit="${escapeHTML(k.id)}" onclick="orcamentoSelecionarKit(this.dataset.kit)" aria-pressed="${on}">
        <span class="hb-op-n">${escapeHTML(k.name)}${i === 0 ? '<i class="hb-tag">Menor preço</i>' : ''}${k._campanhaId && window.Campanhas && Campanhas.daLinha(k.linha) ? Campanhas.tagHTML(Campanhas.daLinha(k.linha)) : ''}</span>
        <span class="hb-op-d">${escapeHTML(det)}</span>
        ${_pbCotNotas(k, info).map((n) => `<span class="hb-op-d">${escapeHTML(n)}</span>`).join('')}
        <span class="hb-op-p">${temDe ? `<s>${formatCurrency(k.list_price)}</s>` : ''}<b>${formatCurrency(k.price)}</b></span>
      </button>`;
    }).join('');
  } else {
    html += `<div class="orc-sec"><i data-lucide="sparkles"></i> Kit</div>${status}`;
    html += `<button type="button" class="btn btn-secondary km-cotar hb-cotar" onclick="pbIntegracaoCotar()" ${_pbCot.carregando || telhadoFora ? 'disabled' : ''}>${_pbCot.carregando
      ? `<i data-lucide="loader-2" class="animate-spin"></i> Cotando na ${escapeHTML(info.nome)}… pode levar até 1 minuto`
      : `<i data-lucide="search"></i> Cotar kits na ${escapeHTML(info.nome)}`}</button>`;
  }
  return html + avisoOpcoes;
}

// Placas da cotação: o controle único do orçamento (sugerido pelo consumo, com o módulo escolhido).
function _pbCotPlacas() {
  const cat = state.pbCategory === 'kitsMicro' ? 'kitsMicro' : 'kitsInversor';
  return typeof pbPlacasValor === 'function' ? pbPlacasValor(pbIntegracaoModuloW(), cat, 10) : (Number(_pbCot.placas) || 10);
}

function pbIntegracaoPainelHTML() {
  const { info, telhadoFora, kits, cotadoAs, status, avisoOpcoes } = _pbCotEstado();
  const cat = state.pbCategory === 'kitsMicro' ? 'kitsMicro' : 'kitsInversor';
  const campoPlacas = `<div class="pbd-mes"><span>Quantidade de placas</span>${typeof pbPlacasControleHTML === 'function'
    ? pbPlacasControleHTML(pbIntegracaoModuloW(), cat, { min: 4 })
    : `<input id="pb-cot-placas" type="number" min="4" max="1000" class="pbd-input" value="${_pbCotPlacas()}">`}</div>`;
  // Na tela do orçamento o botão de cotar e as opções ficam na coluna da direita (pbIntegracaoLadoHTML).
  if (typeof orcamentoAberto === 'function' && orcamentoAberto()) {
    return `<div class="pbd-sec">Cotar na ${escapeHTML(info.nome)}</div>
      <div class="pbd-fornecimento-fields pb-cot-campos">${campoPlacas}</div>`;
  }

  const cards = kits.map((k, i) => {
    const id = escapeHTML(k.id);
    const temDe = Number(k.list_price) > Number(k.price);
    return `
      <div data-orcamento-kit="${id}" class="pbd-kit${i === 0 ? ' is-top' : ''}">
        ${i === 0 ? '<span class="pbd-kit-tag">Menor preço</span>' : ''}
        <div class="pbd-kit-n">${escapeHTML(k.name)}</div>
        <div class="pbd-kit-d">${escapeHTML(String(k.power).replace('.', ','))} kWp · Distribuidora: ${escapeHTML(info.nome)} · frete incluso${cotadoAs ? ` · cotado às ${escapeHTML(cotadoAs)}` : ''}</div>
        ${_pbCotNotas(k, info).map((n) => `<div class="pbd-kit-nota">${escapeHTML(n)}</div>`).join('')}
        <div class="pbd-kit-f">
          <div>
            ${temDe ? `<div class="pbd-kit-de">De: ${formatCurrency(k.list_price)}</div>` : ''}
            <div class="pbd-kit-p">${formatCurrency(k.price)}</div>
          </div>
          <button type="button" data-kit-id="${id}" onclick="copyProposalLinkById(this.dataset.kitId, event)" class="btn btn-primary" aria-label="Gerar proposta para ${escapeHTML(k.name)}">
            <i data-lucide="file-text"></i> GERAR PROPOSTA
          </button>
        </div>
      </div>`;
  }).join('');
  const carregando = _pbCot.carregando
    ? `<p class="pbd-hint"><i data-lucide="loader-2" class="w-3 h-3 inline animate-spin"></i> Cotando na ${escapeHTML(info.nome)}… pode levar até 1 minuto.</p>` : '';

  return `
    <div class="pbd-sec">Cotar na ${escapeHTML(info.nome)}</div>
    <div class="pbd-fornecimento-fields pb-cot-campos">
      ${campoPlacas}
      <!-- O telhado vem do cartão "Telhado do cliente" lá em cima (mesmo _pbEstrutura.telhado). -->
      <button type="button" class="btn btn-primary" onclick="pbIntegracaoCotar()" ${_pbCot.carregando || telhadoFora ? 'disabled' : ''}>
        <i data-lucide="search"></i> Cotar kits</button>
    </div>
    ${carregando}${status}
    ${cards ? `<div class="pbd-kits" style="margin-top:10px">${cards}</div>` : ''}
    ${avisoOpcoes}`;
}

// auto = tentativa que a própria tela faz quando a pausa da distribuidora acaba.
async function pbIntegracaoCotar(auto = false) {
  const provedor = pbIntegracaoAtual();
  if (!provedor || _pbCot.carregando) return;
  pbCotCancelarRetomada();
  const placas = Math.round(_pbCotPlacas());
  if (!Number.isFinite(placas) || placas < 4 || placas > 1000) { showToast('Informe de 4 a 1.000 placas.'); return; }
  _pbCot.placas = String(placas);
  const telhado = (typeof _pbEstrutura !== 'undefined' && _pbEstrutura.telhado) || 'ceramico';
  if (!pbIntegracaoTelhadoOk(provedor, telhado)) { showToast(`A ${INTEGRACOES_INFO[provedor]?.nome || provedor} não tem estrutura pra esse telhado.`); return; }
  const pedido = {
    acao: 'cotar', provedor, placas, telhado,
    tipo: state.pbCategory === 'kitsMicro' ? 'micro' : 'inversor', modulo: _pbCotSel.modulo || null, marca: _pbCotSel.marca || null,
  };
  const memoChave = JSON.stringify([_pbCot.chave, pedido]);
  const seq = ++_pbCotSeq;
  const cot = _pbCot;
  _pbCot.erro = ''; _pbCot.kits = []; _pbCot.cotadoEm = 0; _pbCot.telhado = telhado;
  if (typeof orcamentoLimparKit === 'function') orcamentoLimparKit();
  const memo = _pbCotMemo.get(memoChave);
  if (memo && Date.now() - memo.em < PB_COT_MEMO_MS) {
    Object.assign(_pbCot, { kits: memo.kits, erro: memo.erro, cotadoEm: memo.em });
    pbFornecimentoSync();
    return;
  }
  _pbCot.carregando = true;
  pbFornecimentoSync();
  try {
    const { data, error } = await invocarDistribuidoras(pedido);
    if (error) throw error;
    if (!data?.ok) throw Object.assign(new Error(data?.error || 'Não foi possível cotar agora.'), { ate: data?.tipo === 'bloqueio' ? data.ate : null });
    if (seq !== _pbCotSeq || cot !== _pbCot || cot.telhado !== telhado) return; // a escolha mudou no meio: resposta velha não entra
    const kits = data.kits || [];
    let erro = '';
    // Nenhuma opção saiu: bloqueio mostra a pausa (com o horário); sem resposta pede pra tentar de novo;
    // só a recusa da distribuidora vira "kit indisponível".
    if (!kits.some((k) => !k.erro)) {
      const bloq = kits.find((k) => pbCotErroTipo(k) === 'bloqueio');
      const instavel = kits.find((k) => pbCotErroTipo(k) === 'instavel');
      erro = bloq?.erro || (instavel && !kits.some((k) => pbCotErroTipo(k) === 'recusado') ? instavel.erro : '')
        || 'Esse kit não está disponível no momento. Escolha outro módulo ou outro inversor e cote de novo.';
      if (bloq) pbCotAgendarRetomada(bloq.ate, seq, cot, auto);
    }
    const em = Date.now();
    Object.assign(_pbCot, { kits, erro, cotadoEm: em });
    // Guarda só resultado firme: com pausa ou falta de resposta, a próxima tentativa consulta de novo.
    if (!kits.some((k) => k.erro && pbCotErroTipo(k) !== 'recusado')) _pbCotMemo.set(memoChave, { kits, erro, em });
  } catch (err) {
    console.error('[integrações] cotar', err);
    if (seq === _pbCotSeq && cot === _pbCot) {
      _pbCot.erro = err?.message || 'Não foi possível cotar agora. Tente de novo.';
      if (err?.ate) pbCotAgendarRetomada(err.ate, seq, cot, auto);
    }
  } finally {
    cot.carregando = false;
    if (cot === _pbCot) pbFornecimentoSync();
  }
}

// Tipo do erro de uma opção (o servidor manda; resposta sem tipo, de versão antiga, deduz pelo texto).
function pbCotErroTipo(k) {
  if (k?.tipo) return k.tipo;
  const t = String(k?.erro || '');
  if (/recusando as consultas|pediu pra aguardar/i.test(t)) return 'bloqueio';
  if (/não concluiu a consulta|não foi possível falar|respondeu 5\d\d/i.test(t)) return 'instavel';
  return 'recusado';
}

// ------------------------------------------------------------------ admin
async function renderAdminDistribuidoras(container) {
  if (!_requireAdmin({ silent: true })) {
    container.innerHTML = '<div class="border border-red-600/40 bg-red-950/20 p-4 text-red-300 text-sm font-bold">Acesso restrito ao administrador.</div>';
    return;
  }
  container.innerHTML = `<div class="flex items-center justify-center py-12 text-neutral-600">
    <i data-lucide="loader-2" class="w-6 h-6 animate-spin mr-2"></i><span class="font-bold uppercase text-[10px] tracking-widest">Carregando...</span></div>`;
  lucide.createIcons();

  const { data, error } = await supabaseClient.rpc('integracoes_listar');
  if (error) {
    container.innerHTML = `<p class="text-red-500 text-sm font-bold p-4 border border-red-800 bg-red-900/10">Erro ao carregar: ${escapeHTML(error.message)}</p>`;
    return;
  }
  const porProvedor = new Map((data || []).map((i) => [i.provedor, i]));
  container.innerHTML = `
    <p class="text-neutral-500 text-xs mb-3">Conexões com as distribuidoras. No orçamento, ao escolher uma distribuidora conectada, a plataforma cota o kit nela e mostra ao vendedor só o preço já calculado.</p>
    <div class="flex flex-col gap-3">${['belenus', 'helte'].map((p) => _integracaoCard(p, porProvedor.get(p))).join('')}</div>`;
  lucide.createIcons();
}

const _INT_SELO = {
  neutro: 'text-neutral-300 border-neutral-700 bg-neutral-900/30',
  ok: 'text-green-400 border-green-800 bg-green-900/20',
  erro: 'text-red-400 border-red-800 bg-red-900/10',
  aviso: 'text-yellow-400 border-yellow-800 bg-yellow-900/20',
};
const _intSelo = (tom, txt) => `<span class="px-2 py-0.5 text-[8px] font-black uppercase border shrink-0 ${_INT_SELO[tom]}">${escapeHTML(txt)}</span>`;

function _integracaoStatus(i) {
  if (!i || !i.tem_senha) return _intSelo('neutro', 'Não conectada');
  if (i.status === 'conectada') return _intSelo('ok', 'Conectada');
  if (i.status === 'erro') return _intSelo('erro', 'Erro na conexão');
  return _intSelo('aviso', 'Não testada');
}

function _integracaoCard(provedor, i) {
  const info = INTEGRACOES_INFO[provedor];
  if (info.login === 'oauth') {
    return `
      <div class="bg-neutral-900/60 border border-neutral-800 p-4 flex flex-col gap-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-white font-black text-sm uppercase">${escapeHTML(info.nome)}</span>
          ${_intSelo('neutro', `Aguardando a ${info.nome}`)}
        </div>
        <p class="text-neutral-500 text-xs">${escapeHTML(info.descricao)}</p>
      </div>`;
  }
  const testado = i?.testado_em ? new Date(i.testado_em).toLocaleString('pt-BR') : '';
  return `
    <form class="bg-neutral-900/60 border border-neutral-800 p-4 flex flex-col gap-3" onsubmit="integracaoSalvar(event,'${provedor}')">
      <div class="flex items-center justify-between gap-2">
        <span class="text-white font-black text-sm uppercase">${escapeHTML(info.nome)}</span>
        ${_integracaoStatus(i)}
      </div>
      <p class="text-neutral-500 text-xs">${escapeHTML(info.descricao)}</p>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div><label class="${_labelCls}">Usuário (e-mail)</label>
          <input id="int-${provedor}-usuario" class="${_inputCls}" autocomplete="off" value="${escapeHTML(i?.usuario || '')}" placeholder="email@empresa.com.br"></div>
        <div><label class="${_labelCls}">Senha</label>
          <input id="int-${provedor}-senha" type="password" class="${_inputCls}" autocomplete="new-password" placeholder="${i?.tem_senha ? 'Guardada · digite só pra trocar' : 'Senha do portal'}"></div>
      </div>
      <label class="flex items-center gap-3 cursor-pointer">
        <input type="checkbox" id="int-${provedor}-ativo" ${i?.ativo === false ? '' : 'checked'} class="w-4 h-4 accent-red-500">
        <span class="text-white font-bold text-sm">Usar no orçamento</span>
      </label>
      ${i?.ultimo_erro ? `<p class="text-red-400 text-xs font-bold">Último erro: ${escapeHTML(i.ultimo_erro)}</p>` : ''}
      <div class="flex flex-wrap items-center gap-2">
        <button type="submit" class="btn btn-primary"><i data-lucide="save"></i>Salvar</button>
        <button type="button" class="btn btn-secondary" onclick="integracaoTestar('${provedor}', this)" ${i?.tem_senha ? '' : 'disabled'}><i data-lucide="plug-zap"></i>Testar conexão</button>
        ${testado ? `<span class="text-neutral-600 text-[11px]">Testada em ${escapeHTML(testado)}</span>` : ''}
      </div>
    </form>`;
}

async function integracaoSalvar(e, provedor) {
  e.preventDefault();
  if (!_requireAdmin()) return;
  const v = (k) => document.getElementById(`int-${provedor}-${k}`)?.value;
  const usuario = String(v('usuario') || '').trim();
  if (!usuario) { showToast('Informe o usuário.'); return; }
  const btn = e.submitter;
  if (btn) btn.disabled = true;
  const { error } = await supabaseClient.rpc('integracao_salvar', {
    p_provedor: provedor, p_usuario: usuario, p_senha: v('senha') || null,
    p_precificacao: null, p_ativo: document.getElementById(`int-${provedor}-ativo`)?.checked !== false,
  });
  if (btn) btn.disabled = false;
  if (error) { showToast('ERRO AO SALVAR: ' + error.message); return; }
  showToast('INTEGRAÇÃO SALVA');
  await carregarIntegracoesAtivas(true);
  if (typeof carregarCatalogoDistribuidoras === 'function') carregarCatalogoDistribuidoras(true);
  const c = document.getElementById('admin-section-content');
  if (c) renderAdminDistribuidoras(c);
}

async function integracaoTestar(provedor, btn) {
  if (!_requireAdmin()) return;
  const original = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<i data-lucide="loader-2" class="animate-spin"></i>Testando...';
  lucide.createIcons();
  try {
    const { data, error } = await invocarDistribuidoras({ acao: 'testar', provedor });
    if (error) throw error;
    showToast(data?.ok ? `CONECTADA${data.conta ? ' · ' + data.conta : ''}` : `FALHOU: ${data?.error || 'sem resposta'}`);
  } catch (err) {
    showToast('FALHOU: ' + (err?.message || 'sem resposta'));
  }
  btn.disabled = false;
  btn.innerHTML = original;
  const c = document.getElementById('admin-section-content');
  if (c) renderAdminDistribuidoras(c);
}

Object.assign(window, {
  carregarIntegracoesAtivas, pbIntegracaoAtual, pbIntegracaoModuloW, pbIntegracaoTelhados, pbIntegracaoTelhadoOk, pbIntegracaoTelhadoOpcoesHTML, pbIntegracaoPainelHTML, pbIntegracaoLadoHTML, pbIntegracaoKitsDaVez, pbIntegracaoPreencherFiltros, pbIntegracaoAlertaHTML, pbAlertaHTML, pbIntegracaoEscolher, pbIntegracaoInvalidar, pbIntegracaoCarregarOpcoes, pbIntegracaoCotar, pbCotacaoKits, pbAcharKit,
  renderAdminDistribuidoras, integracaoSalvar, integracaoTestar,
});

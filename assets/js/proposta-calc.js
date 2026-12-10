// ==========================================
// CÁLCULO DA PROPOSTA (link do cliente + PDF)
// ==========================================
// Fonte única dos números que o cliente vê: preço, potência, geração,
// economia, payback, árvores, parcelas no cartão e validade.
// Usado por assets/js/proposta.js (proposta.html) e proposta-pdf.html.
// As propostas de O&M e corretiva têm cálculo próprio (outro produto, 12x).
// ES5 de propósito: o PDF roda com var/function.

var PROPOSTA_TARIFA_MEDIA   = 0.95; // R$/kWh (padrão; a unidade pode ter a sua em rede_taxas.tarifa_kwh)
var PROPOSTA_FATOR_ECONOMIA = 0.85; // parte da conta que o sistema economiza
var PROPOSTA_VALIDADE_HORAS = 72;
var PROPOSTA_MAX_PARCELAS   = 18;
// Resultado ecológico em 25 anos (fatores da proposta antiga da Groner):
// kg de CO₂ evitados por kWh, kg de CO₂ por árvore, t de CO₂ de um carro por ano.
var PROPOSTA_CO2_KG_KWH     = 0.047;
var PROPOSTA_CO2_KG_ARVORE  = 14.2;
var PROPOSTA_CO2_T_CARRO    = 1.8;
// Taxa da maquininha (%) por nº de parcelas. Repasse: total = valor / (1 − taxa%).
var PROPOSTA_TAXAS_CARTAO = {
  1: 2.99,  2: 4.09,  3: 4.78,  4: 5.47,  5: 6.14,  6: 6.81,
  7: 7.67,  8: 8.33,  9: 8.98, 10: 9.63, 11: 10.26, 12: 10.90,
  13: 12.32, 14: 12.94, 15: 13.56, 16: 14.17, 17: 14.77, 18: 15.37
};

function propostaEhPersonalizada(p) {
  return p.proposal_mode === 'PERSONALIZADA' || p.proposal_mode === 'EQUIPAMENTOS';
}

// Geração mensal (kWh) que vale para a proposta: ajustada > calculada > 0.
function propostaGeracao(p) {
  return Number(p && p.geracao_ajustada || 0) || Number(p && p.geracao_estimada || 0);
}

function propostaTextoPayback(meses) {
  var anos = Math.floor(meses / 12);
  var resto = meses % 12;
  var txt = '';
  if (anos > 0) txt += anos + (anos > 1 ? ' anos' : ' ano');
  if (anos > 0 && resto > 0) txt += ' e ';
  if (resto > 0) txt += resto + (resto > 1 ? ' meses' : ' mês');
  return txt || 'Menos de 1 mês';
}

// Tarifa (R$/kWh) da unidade da proposta (Rede → Taxas); sem ela, o padrão.
function propostaTarifa(p) {
  var t = Number(p && p.tarifa_kwh);
  return t > 0 && t < 10 ? t : PROPOSTA_TARIFA_MEDIA;
}

// "R$ 0,95/kWh" (até 3 casas: 0,925 aparece inteiro).
function propostaTarifaTexto(tarifa) {
  return 'R$ ' + Number(tarifa).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 3 }) + '/kWh';
}

// Todos os números da proposta a partir da linha de get_public_proposta.
function calcularNumerosProposta(p) {
  var custom   = propostaEhPersonalizada(p);
  var preco    = custom ? (p.custom_total_price || p.kit_price || 0) : (p.kit_price || 0);
  var potencia = custom ? (p.custom_system_power_kwp || p.kit_power || 0) : (p.kit_power || 0);
  // Geração ajustada pelo admin/franqueado tem prioridade; senão a salva na
  // criação (HSP do cliente). Propostas antigas sem ela: HSP padrão 5,4 e
  // eficiência 0,76 (mesma conta de sempre).
  var geracao  = propostaGeracao(p) || (potencia * 5.4 * 30 * 0.76);

  var tarifa         = propostaTarifa(p);
  var faturaIdeal    = geracao * tarifa;
  // Arredonda a mensal em centavos antes de multiplicar: anual = 12 × mensal exibida.
  var economiaMensal = Math.round(faturaIdeal * PROPOSTA_FATOR_ECONOMIA * 100) / 100;
  var mesesPayback   = economiaMensal > 0 ? Math.ceil(preco / economiaMensal) : 0;
  var co2Toneladas   = geracao * 12 * 25 * PROPOSTA_CO2_KG_KWH / 1000;

  return {
    personalizada:  custom,
    preco:          preco,          // sistema solar: payback, economia e retorno usam só ele
    // adicionais de mobilidade elétrica (carregador, scooter): somam no investimento, não no retorno
    adicionais:     Number(p.adicionais_total) || 0,
    precoTotal:     preco + (Number(p.adicionais_total) || 0),
    potencia:       potencia,
    nome:           custom ? (p.kit_nome || 'Proposta Personalizada') : (p.kit_nome || ''),
    marca:          custom ? '' : (p.kit_brand || ''),
    geracao:        geracao,
    tarifa:         tarifa,
    tarifaTexto:    propostaTarifaTexto(tarifa),
    faturaIdeal:    faturaIdeal,
    economiaMensal: economiaMensal,
    economiaAnual:  economiaMensal * 12,
    economia25Anos: economiaMensal * 12 * 25,
    arvores:        Math.round(co2Toneladas * 1000 / PROPOSTA_CO2_KG_ARVORE),
    co2Toneladas:   co2Toneladas,
    carroAnos:      co2Toneladas / PROPOSTA_CO2_T_CARRO,
    mesesPayback:   mesesPayback,
    payback:        propostaTextoPayback(mesesPayback)
  };
}

// Taxas específicas da unidade substituem só as parcelas configuradas.
function propostaTaxasCartao(taxasFranquia) {
  var taxas = {};
  for (var n = 1; n <= PROPOSTA_MAX_PARCELAS; n++) {
    var configurada = taxasFranquia && taxasFranquia[n];
    taxas[n] = typeof configurada === 'number' && isFinite(configurada) && configurada >= 0 && configurada < 100
      ? configurada : PROPOSTA_TAXAS_CARTAO[n];
  }
  return taxas;
}

// [{ n, parcela }] de 1× até PROPOSTA_MAX_PARCELAS×, já com o repasse da taxa.
function propostaParcelasCartao(valor, taxasFranquia) {
  var lista = [];
  var taxas = propostaTaxasCartao(taxasFranquia);
  for (var i = 1; i <= PROPOSTA_MAX_PARCELAS; i++) {
    var taxa = taxas[i];
    lista.push({ n: i, parcela: (valor / (1 - (taxa / 100))) / i });
  }
  return lista;
}

function propostaValidade(createdAt) {
  return new Date(new Date(createdAt).getTime() + PROPOSTA_VALIDADE_HORAS * 3600000);
}

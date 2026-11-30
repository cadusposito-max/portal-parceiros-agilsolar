// Faixa de placas por inversor (ficha.faixa_placas, conferida na distribuidora).
// Caso que motivou (30/11): 11 placas de 630 W num HYXI 3,6 kW passavam pelo kWp,
// mas a Helte só aceita de 4 a 10 placas por inversor com esse módulo.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');

function carregar(equipamentos) {
  const ctx = vm.createContext({ state: {}, console });
  for (const f of ['assets/js/catalogo-distribuidoras.js', 'assets/js/kit-montado.js']) {
    vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
  }
  ctx.__eq = equipamentos;
  vm.runInContext('_catalogoDistrib.equipamentos = __eq; _catalogoDistrib.carregado = true;', ctx);
  return (expr) => vm.runInContext(expr, ctx);
}

const MOD = 'mod-630', INV = 'inv-hyxi36', SEM = 'inv-sem-faixa';
const run = carregar([
  { id: MOD, tipo: 'modulo', potencia_wp: 630, ficha: {} },
  { id: INV, tipo: 'inversor', potencia_wp: 3600, ficha: { faixa_placas: { [MOD]: [4, 10], 'mod-x': [0, 0] } } },
  { id: SEM, tipo: 'inversor', potencia_wp: 5000, ficha: {} },
]);
const kit = (placas, invs, inv = INV, mod = MOD) =>
  run(`pbKitDentroDaFaixa(${JSON.stringify({ modulo_id: mod, inversor_id: inv, modulo_qtd: placas, inversor_qtd: invs })})`);

test('faixa conferida do par inversor × módulo', () => {
  assert.deepEqual([...run(`pbFaixaPlacas('${INV}', '${MOD}')`)], [4, 10]);
  assert.equal(run(`pbFaixaPlacas('${INV}', 'outro')`), null);
  assert.equal(run(`pbFaixaPlacas('${SEM}', '${MOD}')`), null);
});

test('kit pronto: 11 placas num inversor só sai, com 2 inversores entra', () => {
  assert.equal(kit(11, 1), false);
  assert.equal(kit(10, 1), true);
  assert.equal(kit(11, 2), true);   // 5 + 6
  assert.equal(kit(3, 1), false);   // abaixo do mínimo
  assert.equal(kit(21, 2), false);  // 10 + 11
});

test('módulo que o inversor não aceita ([0, 0]) sai', () => {
  assert.equal(kit(6, 1, INV, 'mod-x'), false);
});

test('sem faixa conferida ou sem vínculo técnico, não bloqueia', () => {
  assert.equal(kit(40, 1, SEM), true);
  assert.equal(run(`pbKitDentroDaFaixa({ modulo_qtd: 11, inversor_qtd: 1 })`), true);
});

test('kit montado usa a faixa por placa antes da faixa em kWp', () => {
  const inv = `{ id: '${INV}', faixa: [0, 8] }`, mod = `{ id: '${MOD}', w: 630 }`;
  assert.deepEqual([...run(`_kmFaixa(${inv}, ${mod})`)], [4, 10]);
  // sem faixa por placa: 8 kWp ÷ 630 W = até 12 placas (regra antiga)
  assert.deepEqual([...run(`_kmFaixa({ id: '${SEM}', faixa: [0, 8] }, ${mod})`)], [0, 12]);
  assert.equal(run(`_kmFaixaTxt([0, 0])`), 'não aceita esse módulo');
  assert.equal(run(`_kmFaixaTxt([4, 10])`), 'aguenta de 4 a 10');
});

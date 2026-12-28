// Trava comercial de placas (configuracoes.trava_placas_*): só esconde no orçamento.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');

const eq = [
  ...[620, 710, 720].map((w) => ({ id: 'm' + w, tipo: 'modulo', potencia_wp: w, ficha: {} })),
  ...[['i3', 3000], ['i36', 3600], ['i4', 4000], ['i5', 5000]].map(([id, p]) => ({ id, tipo: 'inversor', potencia_wp: p, ficha: { micro: false } })),
  { id: 'mic', tipo: 'inversor', potencia_wp: 2250, ficha: { micro: true } },
];
function abrir(linhas) {
  const ctx = vm.createContext({ state: {}, console });
  for (const f of ['assets/js/catalogo-distribuidoras.js', 'assets/js/kit-montado.js']) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
  ctx.__eq = eq; ctx.__l = linhas;
  vm.runInContext('_catalogoDistrib.equipamentos = __eq; _catalogoDistrib.carregado = true; _catalogoDistrib.trava = pbLerTrava(__l);', ctx);
  return (e) => vm.runInContext(e, ctx);
}
const cfg = (pct, kw = '4') => [{ chave: 'trava_placas_pct', valor: pct }, { chave: 'trava_placas_ate_kw', valor: kw }];
const kit = (run, n, inv, mod, q = 1, categoria = 'kitsInversor') =>
  run(`pbKitDentroDaTrava(${JSON.stringify({ categoria, modulo_id: mod, inversor_id: inv, modulo_qtd: n, inversor_qtd: q })})`);

test('desligada: vazia, sem linha, erro de leitura ou texto não bloqueia nada', () => {
  for (const l of [cfg(''), [], null, undefined, cfg('abc'), cfg('0'), cfg('160', '')]) {
    const run = abrir(l);
    assert.equal(run('_catalogoDistrib.trava'), null);
    assert.equal(kit(run, 10, 'i36', 'm710'), true);
    assert.deepEqual([...run(`_kmFaixa({ id: 'x', fase: 'mono', kw: 3.6, faixaPlacas: { m710: [4, 10] } }, { id: 'm710', w: 710 })`)], [4, 10]);
  }
});

test('160% até 4 kW: 3,6K fica em 9 de 620 e 8 de 710', () => {
  const run = abrir(cfg('160'));
  const max = (kw, w) => run(`pbTravaMaxPlacas(${kw}, ${w})`);
  assert.deepEqual([max(3, 620), max(3, 710), max(3, 720), max(3, 600)], [7, 6, 6, 8]);
  assert.deepEqual([max(3.6, 620), max(3.6, 710), max(3.6, 720)], [9, 8, 8]);
  assert.deepEqual([max(4, 620), max(4, 710), max(4, 720)], [10, 9, 8]);
  assert.equal(kit(run, 9, 'i36', 'm620'), true);
  assert.equal(kit(run, 10, 'i36', 'm620'), false);
  assert.equal(kit(run, 8, 'i36', 'm710'), true);
  assert.equal(kit(run, 9, 'i36', 'm710'), false);
});

test('não pega 5K, micro nem kit sem vínculo; com 2 inversores conta por inversor', () => {
  const run = abrir(cfg('160'));
  assert.equal(kit(run, 14, 'i5', 'm710'), true);
  assert.equal(kit(run, 60, 'mic', 'm620', 15, 'kitsMicro'), true);
  assert.equal(kit(run, 60, 'mic', 'm620', 15), true);
  assert.equal(kit(run, 30, 'nada', 'm620'), true);
  assert.equal(kit(run, 16, 'i36', 'm710', 2), true);
  assert.equal(kit(run, 17, 'i36', 'm710', 2), false);
});

test('Montar kit: corta o máximo, mantém o mínimo e ignora micro e 5K', () => {
  const run = abrir(cfg('160'));
  const f = (fase, kw, faixa) => { const r = run(`_kmFaixa({ id: 'x', fase: '${fase}', kw: ${kw}${faixa ? `, faixaPlacas: { m710: [${faixa}] }` : ''} }, { id: 'm710', w: 710 })`); return r && [...r]; };
  assert.deepEqual(f('mono', 3.6, '4, 10'), [4, 8]);
  assert.deepEqual(f('mono', 3.6, '4, 7'), [4, 7]);
  assert.deepEqual(f('mono', 3.6, '0, 0'), [0, 0]);
  assert.deepEqual(f('mono', 3.6), [0, 8]);
  assert.deepEqual(f('mono', 5, '5, 14'), [5, 14]);
  assert.equal(f('micro', 2.25), null);
});

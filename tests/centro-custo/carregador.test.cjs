const {test}=require('node:test'),assert=require('node:assert/strict');
const C=require('../../assets/js/centro-custo-calc.js');
// Venda do carregador: mesma conta do kit, com "módulo" = carregador. Os preços esperados
// são os devolvidos pelo banco (private.carregador_preco) para as mesmas linhas.
const linhas=inst=>({
 imposto:C.linha('pct',13.8,'vk'),comissao:C.linha('pct',8,'v'),
 extra_mkt:C.linha('pct',1.5,'v'),extra_seg:C.linha('pct',2,'kit'),
 ...(inst?{instalacao:C.linha('brl',500,'modulo',{ate:1,ate_valor:450}),material:C.linha('brl',350,'modulo'),projeto:C.linha('brl',110,'v'),extra_desl:C.linha('brl',77.5,'v')}:{}),
});
const preco=(q,inst)=>C.calcular({linhas:linhas(inst),kit:Math.round(3729.16*q*100)/100,modulos:q,margem:20}).vendaAlvo;
test('Preço do carregador na tela é igual ao do banco, com e sem instalação',()=>{
 assert.deepEqual([1,2,3].map(q=>preco(q,true)),[7542.54,14930.77,22230.79]);
 assert.deepEqual([1,2,3].map(q=>preco(q,false)),[5800.91,11601.85,17402.75]);
});

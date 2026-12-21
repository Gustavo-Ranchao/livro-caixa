// Executar na raiz com node --test scripts/testar-diferenca-caixa.cjs. Sem conexão externa.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const fonte = fs.readFileSync(path.resolve(__dirname, '..', 'renderer.js'), 'utf8');

function resumir(lista) {
  const inicio = fonte.indexOf('function resumoDiferencaPorColaborador(');
  const fim = fonte.indexOf('function renderDiferencaPorColaborador(');
  assert.ok(inicio > 0 && fim > inicio);
  const ctx = vm.createContext({});
  vm.runInContext(fonte.slice(inicio, fim), ctx);
  return JSON.parse(JSON.stringify(ctx.resumoDiferencaPorColaborador(lista)));
}

test('Separa faltas e sobras de cada colaborador', () => {
  assert.deepEqual(resumir([
    {funcionario_id:'2', nome_colaborador:'BRUNA', tipo:'sobra', valor:'0.10'},
    {funcionario_id:'1', nome_colaborador:'ANA', tipo:'falta', valor:'30.50'},
    {funcionario_id:'2', nome_colaborador:'BRUNA', tipo:'sobra', valor:'0.20'},
    {funcionario_id:'1', nome_colaborador:'ANA', tipo:'sobra', valor:10}
  ]), [
    {nome:'ANA', registros:2, falta:30.5, sobra:10, liquida:-20.5},
    {nome:'BRUNA', registros:2, falta:0, sobra:0.3, liquida:0.3}
  ]);
});

test('Não mistura pessoas de mesmo nome e aceita registro sem cadastro', () => {
  assert.equal(resumir([
    {funcionario_id:'1', nome_colaborador:'ANA', tipo:'falta', valor:1},
    {funcionario_id:'2', nome_colaborador:'ANA', tipo:'falta', valor:2}
  ]).length, 2);
  assert.equal(resumir([
    {funcionario_id:null, nome_colaborador:'ANTIGA', tipo:'falta', valor:1},
    {funcionario_id:null, nome_colaborador:'ANTIGA', tipo:'sobra', valor:2}
  ])[0].liquida, 1);
  assert.deepEqual(resumir([]), []);
});

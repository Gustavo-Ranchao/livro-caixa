// Executar na raiz com node --test scripts/testar-uniformes.cjs. Sem conexão externa.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const fonte = fs.readFileSync(path.resolve(__dirname, '..', 'assets/modulos/uniformes.js'), 'utf8');

const ctx = vm.createContext({
  fmtData: d => d.split('-').reverse().join('/'), dataPorExtensoRecibo: d => 'por extenso ' + d
});
vm.runInContext(fonte, ctx);
const executar = (nome, ...args) => {
  ctx.args = args;
  return JSON.parse(JSON.stringify(vm.runInContext(`${nome}(...args)`, ctx)));
};
const entrega = (id, funcionario_id, modelo, quantidade, valor_unitario, data_entrega = '2026-01-10') =>
  ({id, funcionario_id, modelo, quantidade, valor_unitario, data_entrega});

test('Preços combinados de cada modelo', () => {
  assert.equal(vm.runInContext('UN_MODELOS.manga_longa.valor', ctx), 65);
  assert.equal(vm.runInContext('UN_MODELOS.gola_redonda.valor', ctx), 55);
});

test('Soma o que falta devolver depois de baixas parciais', () => {
  const [ana, bia] = executar('unResumoPorColaborador', [{id: 'a'}, {id: 'b'}],
    [entrega('1', 'a', 'manga_longa', 2, '65.00'), entrega('2', 'a', 'gola_redonda', 3, '55.00'), entrega('3', 'b', 'gola_redonda', 1, 55)],
    [{entrega_id: '1', quantidade: 1}, {entrega_id: '2', quantidade: 1}, {entrega_id: '2', quantidade: 1}, {entrega_id: '3', quantidade: 1}]);
  assert.deepEqual([ana.manga_longa, ana.gola_redonda, ana.quantidade, ana.valor], [1, 1, 2, 120]);
  assert.deepEqual([bia.quantidade, bia.valor, bia.entregas], [0, 0, 1]);
});

test('Usa o valor do dia da entrega, sem erro de centavos', () => {
  const [r] = executar('unResumoPorColaborador', [{id: 'a'}], [entrega('1', 'a', 'manga_longa', 3, '0.10'), entrega('2', 'a', 'manga_longa', 1, 70)], []);
  assert.equal(r.valor, 70.3);
});

test('Termo sai com os dados do colaborador e das camisetas', () => {
  const t = executar('unMontarTermo', {
    funcionario: {nome: 'ANA', cpf: '1', cargo: 'Subgerente', data_admissao: '2025-02-03'}, data: '2026-12-22', responsavel: 'BIA',
    itens: [{modelo: 'manga_longa', tamanho: 'M', quantidade: 2}, {modelo: 'gola_redonda', tamanho: null, quantidade: 1}]
  }, null);
  assert.deepEqual(t.colaborador.map(x => x[1]), ['ANA', '1', 'Subgerente', '03/02/2025']);
  assert.deepEqual(t.uniformes.map(x => x[1]), ['22/12/2026', '3', '2 Blusa manga longa (M), 1 Gola redonda (manga curta)', 'BIA']);
  assert.equal(t.empresa.cnpj, '39.741.106/0001-81');
});

test('Outra loja usa a empresa do próprio cadastro', () => {
  const t = executar('unMontarTermo', {funcionario: null, data: '', itens: []},
    {empresa_cnpj: '00.000.000/0001-00', empresa_razao_social: 'OUTRA LTDA', cidade: 'INIMUTABA'});
  assert.equal(t.empresa.local, 'Inimutaba/MG');
  assert.match(t.paragrafos[0], /da OUTRA LTDA, ter/);
  assert.match(t.colaborador[0][1], /^_+$/);
});

test('Valida a entrega antes de salvar', () => {
  const base = {funcionario: {id: 'a'}, data: '2026-12-22', itens: [{quantidade: 1, valor_unitario: 65}]};
  assert.equal(executar('unValidarEntrega', base), '');
  assert.notEqual(executar('unValidarEntrega', {...base, funcionario: null}), '');
  assert.notEqual(executar('unValidarEntrega', {...base, itens: [{quantidade: 1.5, valor_unitario: 65}]}), '');
  assert.notEqual(executar('unValidarEntrega', {...base, itens: [{quantidade: 1, valor_unitario: -1}]}), '');
});

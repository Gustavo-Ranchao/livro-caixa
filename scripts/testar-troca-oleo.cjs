// Executar na raiz com node --test scripts/testar-troca-oleo.cjs. Sem conexão externa.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const abrir = arquivo => {
  const ctx = vm.createContext({console});
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '..', arquivo), 'utf8'), ctx);
  return (nome, ...args) => { ctx.args = args; const r = vm.runInContext(`${nome}(...args)`, ctx); return r === undefined ? r : JSON.parse(JSON.stringify(r)); };
};
const sistema = abrir('assets/modulos/troca-oleo.js'), celular = abrir('entregador.js');
const moto = (situacao, falta_km, extra = {}) => ({situacao, falta_km, km_atual: 11000 - falta_km, proxima_troca: 11000,
  loja: 'loja1', entregador: 'ANA', modelo: 'CG 160', placa: 'ABC1D23', ...extra});

test('Texto do que falta, no sistema e no celular', () => {
  assert.equal(sistema('olTextoFalta', moto('ok', 1000)), 'Faltam 1.000 km');
  assert.equal(sistema('olTextoFalta', moto('vencida', 0)), 'Trocar agora');
  assert.equal(sistema('olTextoFalta', moto('vencida', -50)), 'Venceu há 50 km');
  assert.equal(celular('textoSituacao', moto('proxima', 200)).titulo, 'Faltam 200 km para trocar o óleo');
  assert.equal(celular('textoSituacao', moto('vencida', -50)).titulo, 'O óleo venceu. Tem que trocar!');
  assert.match(celular('textoSituacao', moto('vencida', -50)).detalhe, /^Já passou 50 km\./);
});

test('Sininho avisa só as próximas e vencidas, das duas lojas', () => {
  const avisos = sistema('olAvisos', [moto('ok', 900), moto('proxima', 150, {loja: 'loja2'}), moto('vencida', -10), moto('sem_troca', null)],
    {loja1: 'Loja 01', loja2: 'Loja 02'});
  assert.deepEqual(avisos.map(a => [a.titulo, a.subtipo, a.dias]), [['Troca de óleo próxima: ANA', 'loja2', 0], ['Óleo vencido: ANA', 'loja1', -1]]);
  assert.equal(avisos[0].detalhe, 'Faltam 150 km • CG 160 · ABC1D23 • Loja 02');
});

test('Quilometragem aceita ponto de milhar e recusa o resto', () => {
  for (const ler of [t => sistema('olLerInteiro', t), t => celular('lerKm', t)]) {
    assert.equal(ler('15.300'), 15300);
    assert.equal(ler(' 15300 '), 15300);
    for (const ruim of ['', '15300,5', '-3', 'abc', '1234567']) assert.equal(ler(ruim), null);
  }
});

test('CPF é formatado enquanto digita', () => {
  assert.equal(celular('formatarCpf', '11122233344'), '111.222.333-44');
  assert.equal(celular('formatarCpf', '1112'), '111.2');
  assert.equal(celular('formatarCpf', '111.222.333-445'), '111.222.333-44');
});

test('Valida o cadastro antes de salvar', () => {
  const d = {funcionario_id: 'a', modelo: 'CG', intervalo_km: 1000, avisar_km: 200, km_troca: 9000, data_troca: '2026-12-01', km_atual: 9500};
  assert.equal(sistema('olValidarCadastro', d, true), '');
  assert.notEqual(sistema('olValidarCadastro', {...d, km_atual: 8000}, true), '');
  assert.notEqual(sistema('olValidarCadastro', {...d, avisar_km: 1000}, true), '');
  assert.notEqual(sistema('olValidarCadastro', {...d, data_troca: ''}, true), '');
  assert.equal(sistema('olValidarCadastro', {...d, km_troca: null, data_troca: '', km_atual: null}, false), '');
});

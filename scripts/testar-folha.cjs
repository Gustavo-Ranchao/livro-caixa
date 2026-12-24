// Executar na raiz com node --test scripts/testar-folha.cjs. Sem conexão externa.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const fonte = fs.readFileSync(path.resolve(__dirname, '..', 'renderer.js'), 'utf8');

const inicio = fonte.indexOf('const FP_CAMPOS=');
const fim = fonte.indexOf('function fpMesAnterior(');
assert.ok(inicio > 0 && fim > inicio);
const ctx = vm.createContext({});
vm.runInContext(fonte.slice(inicio, fim), ctx);
const usar = (expr, l) => { ctx.l = l; return JSON.parse(JSON.stringify(vm.runInContext(expr, ctx))); };
const salva = [2000,600,0,0,0,0,0,0,150,0,0,0,0,30,180,70,100,5.5];

test('Folha salva antes da P.L. mantém os valores e os descontos', () => {
  const l = usar('fpNormalizarLinha(l)', {nome:'ANA', valores:salva});
  assert.equal(l.valores[14], 0);
  assert.deepEqual(l.valores.slice(15), [180,70,100,5.5]);
  assert.equal(usar('fpBruto(l)', l), 2780);
  assert.equal(usar('fpTot(l)', l), 2424.5);
});

test('Folha do formato mais antigo (17 valores) continua abrindo', () => {
  const l = usar('fpNormalizarLinha(l)', {nome:'ANA', valores:salva.filter((_, i) => i !== 13)});
  assert.deepEqual(l.valores.slice(13), [0,0,180,70,100,5.5]);
});

test('P.L. soma no bruto e no líquido e volta igual do banco', () => {
  const l = usar('fpNormalizarLinha(l)', {nome:'ANA', valores:salva, pl:500});
  assert.equal(usar('fpBruto(l)', l), 3280);
  assert.equal(usar('fpTot(l)', l), 2924.5);
  const banco = usar('fpLinhaParaBanco(l)', l);
  assert.deepEqual(banco, {nome:'ANA', valores:salva, pl:500});
  assert.deepEqual(usar('fpNormalizarLinha(l)', banco), l);
});

test('Convênio: o bônus de até R$ 30 é contado uma única vez no líquido', () => {
  const a = fonte.indexOf('function fpAplicarConvenio('), b = fonte.indexOf('function fpTecla(');
  const c = vm.createContext({});
  vm.runInContext(fonte.slice(inicio, fim) + fonte.slice(a, b) + ';function fpPronto(){return true}function fpMudou(){}function fpRender(){}', c);
  const liquido = usado => vm.runInContext(`fp.linhas=[fpNormalizarLinha({valores:[1000]})];fpAplicarConvenio(0,${usado});fpTot(fp.linhas[0])`, c);
  assert.equal(liquido(100), 930);
  assert.equal(liquido(30), 1000);
  assert.equal(liquido(20), 1000);
  assert.equal(liquido(0), 1000);
  assert.equal(vm.runInContext('fp.linhas[0].valores[FP_IDX_BONIF_CONVENIO]', c), 0);
});

// Executar na raiz com node --test scripts/testar-ferias.cjs. Sem conexão externa.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const raiz = path.resolve(__dirname, '..');
const fonte = fs.readFileSync(path.join(raiz, 'renderer.js'), 'utf8');
const simples = valor => JSON.parse(JSON.stringify(valor));

function ambiente() {
  const inicio = fonte.indexOf('function paraMinutos(');
  const fim = fonte.indexOf('let relNoturnoDadosAtuais');
  assert.ok(inicio > 0 && fim > inicio);
  const ctx = vm.createContext({fmtData: d => d.split('-').reverse().join('/')});
  vm.runInContext(fonte.slice(inicio, fim), ctx);
  return ctx;
}

test('Férias são neutras e os outros tipos continuam como antes', () => {
  const m = ambiente();
  const dia = (tipo_dia, extra = {}) => simples(m.calcularDiaBancoHoras({tipo_dia, descontar_falta:true, ...extra}, 480));
  assert.deepEqual(dia('ferias'), {trabalhado:0, noturno:0, saldoDia:0});
  assert.deepEqual(dia('falta_justificada'), {trabalhado:480, noturno:0, saldoDia:0});
  assert.deepEqual(dia('falta_injustificada'), {trabalhado:0, noturno:0, saldoDia:-480});
  assert.deepEqual(dia('falta_injustificada', {descontar_falta:false}), {trabalhado:480, noturno:0, saldoDia:0});
  assert.deepEqual(dia('normal', {entrada1:'07:00', saida1:'12:00', entrada2:'13:00', saida2:'17:00'}), {trabalhado:540, noturno:0, saldoDia:60});
});

test('Período conta dias corridos, inclusive na virada do ano', () => {
  const m = ambiente();
  assert.equal(m.datasDoPeriodo('2026-12-21', '2027-01-19').length, 30);
  assert.equal(m.datasDoPeriodo('2026-12-21', '2026-12-21').length, 1);
});

test('Dias seguidos viram um período só nos relatórios', () => {
  const m = ambiente();
  const datas = [...m.datasDoPeriodo('2026-12-30', '2027-01-02'), '2027-02-10'].reverse();
  assert.deepEqual(simples(m.textoPeriodosFerias(datas)), ['30/12/2026 a 02/01/2027 (4 dias)', '10/02/2027 (1 dia)']);
  assert.deepEqual(simples(m.textoPeriodosFerias([])), []);
});

test('Site e aplicativo têm os mesmos arquivos', () => {
  for (const arquivo of ['renderer.js', 'index.html']) {
    assert.equal(fs.readFileSync(path.join(raiz, arquivo), 'utf8'), fs.readFileSync(path.join(raiz, 'ranchao-bebidas-desktop', arquivo), 'utf8'), arquivo);
  }
});

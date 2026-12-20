// Executar na raiz com node --test scripts/testar-mapa-delivery.cjs. Sem conexão externa.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const raiz = path.resolve(__dirname, '..');

function ambiente(arquivo = 'assets/modulos/mapa-delivery.js') {
  const ctx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(raiz, arquivo), 'utf8'), ctx, {filename: arquivo});
  return ctx;
}
const ibgeExemplo = [
  {bairro:'Bandeirante', enderecos:500, latitude:-18.73, longitude:-44.42},
  {bairro:'Bandeirante II', enderecos:500, latitude:-18.74, longitude:-44.43},
  {bairro:'Centro', enderecos:1000, latitude:-18.75, longitude:-44.43},
  {bairro:'Vila de Lourdes', enderecos:400, latitude:-18.77, longitude:-44.43},
  {bairro:'Angicos', enderecos:171, latitude:-18.87, longitude:-44.47},
  {bairro:'Sítio pequeno', enderecos:5, latitude:-18.9, longitude:-44.5}
];
const simples = valor => JSON.parse(JSON.stringify(valor));
const grupo = (bairro, pedidos, extra = {}) => ({bairro, pedidos, total:pedidos*50, clientesTotal:1, lat:null, lon:null, ...extra});

test('Partes e grafias do mesmo bairro ficam juntas', () => {
  const m = ambiente();
  assert.equal(m.chaveBairroBaseMapa('Bandeirante II'), 'BANDEIRANTE');
  assert.equal(m.chaveBairroBaseMapa('bandeirante i'), 'BANDEIRANTE');
  assert.equal(m.chaveBairroBaseMapa('Ponte Nova 2'), 'PONTE NOVA');
  assert.equal(m.chaveBairroBaseMapa('Maria Amalia'), m.chaveBairroBaseMapa('Maria Amália'));
  assert.equal(m.chaveBairroBaseMapa('Vila Lourdes'), 'VILA DE LOURDES');
  assert.equal(m.chaveBairroBaseMapa('CETNRO'), 'CENTRO');
  // Números que fazem parte do nome não são cortados quando há mais palavras antes.
  assert.equal(m.chaveBairroBaseMapa('JK'), 'JK');
  assert.equal(m.nomeBairroBaseMapa('VILA DE LOURDES II'), 'Vila de Lourdes');
  assert.equal(m.nomeBairroBaseMapa('jk'), 'JK');
  assert.equal(m.melhorNomeMapa('Maria Amalia', 'Maria Amália'), 'Maria Amália');
});

test('IBGE soma as partes e pondera a posição pelos endereços', () => {
  const m = ambiente();
  const ibge = m.agruparBairrosIbgeMapa(ibgeExemplo);
  const b = ibge.get('BANDEIRANTE');
  assert.equal(b.enderecos, 1000);
  assert.equal(b.nome, 'Bandeirante');
  assert.ok(Math.abs(b.lat - -18.735) < 1e-9);
  assert.equal(m.agruparBairrosIbgeMapa(null).size, 0);
});

test('Cores comparam cada bairro com a média do período', () => {
  const m = ambiente();
  const ibge = m.agruparBairrosIbgeMapa(ibgeExemplo);
  const grupos = [
    {...grupo('Bandeirante', 30), chave:'BANDEIRANTE'},
    {...grupo('Centro', 10), chave:'CENTRO'},
    {...grupo('Vila de Lourdes', 2), chave:'VILA DE LOURDES'},
    {...grupo('Progresso', 7), chave:'PROGRESSO', lat:-18.77, lon:-44.44}
  ];
  const r = m.classificarBairrosMapa(grupos, ibge);
  // Média: 42 pedidos / 2400 endereços = 1,75 por 100.
  assert.equal(r.mediaPorCem.toFixed(2), '1.75');
  const por = Object.fromEntries(r.bairros.map(b => [b.chave, b]));
  assert.equal(por.BANDEIRANTE.nivel, 'forte');      // 3,0 por 100
  assert.equal(por.CENTRO.nivel, 'medio');           // 1,0 por 100 (57% da média)
  assert.equal(por['VILA DE LOURDES'].nivel, 'fraco');// 0,5 por 100 (29% da média)
  assert.equal(por.PROGRESSO.nivel, 'sem_base');     // sem tamanho no IBGE
  assert.equal(por.ANGICOS.nivel, 'sem_pedidos');    // do IBGE, sem pedidos no período
  assert.equal(por.ANGICOS.pedidos, 0);
  assert.equal(por.CENTRO.lat, -18.75);              // sem coordenada própria, usa a do IBGE
  assert.equal(por.PROGRESSO.lat, -18.77);
  assert.equal(por['SITIO PEQUENO'], undefined);     // localidades muito pequenas ficam de fora
  assert.equal(por['VILA DE LOURDES'].potencial, 5);
});

test('Sem dados do IBGE o mapa continua funcionando sem cores', () => {
  const m = ambiente();
  const r = m.classificarBairrosMapa([{...grupo('Centro', 10), chave:'CENTRO'}], new Map());
  assert.equal(r.mediaPorCem, 0);
  assert.equal(r.bairros.length, 1);
  assert.equal(r.bairros[0].nivel, 'sem_base');
});

test('Oportunidades: crescer, pararam de pedir e nunca pediram', () => {
  const m = ambiente();
  const ibge = m.agruparBairrosIbgeMapa(ibgeExemplo);
  const grupos = [
    {...grupo('Bandeirante', 30), chave:'BANDEIRANTE'},
    {...grupo('Centro', 10), chave:'CENTRO'},
    {...grupo('Vila de Lourdes', 2), chave:'VILA DE LOURDES'}
  ];
  const r = m.classificarBairrosMapa(grupos, ibge);
  const historico = [
    {chave:'BANDEIRANTE', nome:'Bandeirante', data:'2026-11-30'},
    {chave:'CENTRO', nome:'Centro', data:'2026-11-20'},
    {chave:'VILA DE LOURDES', nome:'Vila de Lourdes', data:'2026-11-29'},
    {chave:'PALMEIRAS', nome:'Palmeiras', data:'2026-08-29'},
    {chave:'PALMEIRAS', nome:'Palmeiras', data:'2026-07-01'},
    {chave:'JK', nome:'JK', data:'2026-10-01'}
  ];
  const op = m.oportunidadesMapa(r.bairros, historico, ibge);
  assert.deepEqual(simples(op.crescer.map(b => b.chave)), ['VILA DE LOURDES']);
  assert.equal(op.dataReferencia, '2026-11-30');
  // JK: 60 dias antes de 30/11 é 01/10, então ainda não conta como parado.
  assert.deepEqual(simples(op.parados.map(b => [b.chave, b.data, b.pedidos])), [['PALMEIRAS','2026-08-29',2]]);
  assert.deepEqual(simples(op.nunca.map(b => b.chave)), ['ANGICOS']);
  const vazio = m.oportunidadesMapa([], [], new Map());
  assert.equal(vazio.parados.length + vazio.nunca.length + vazio.crescer.length, 0);
});

test('Cópias web e desktop do mapa são iguais e o módulo é carregado antes do renderer', () => {
  for (const arquivo of ['assets/modulos/mapa-delivery.js', 'assets/modulos/areas-bairros-mapa.js', 'renderer.js', 'index.html']) {
    assert.equal(fs.readFileSync(path.join(raiz, arquivo), 'utf8'),
      fs.readFileSync(path.join(raiz, 'ranchao-bebidas-desktop', arquivo), 'utf8'), arquivo);
  }
  const index = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  assert.ok(index.indexOf('assets/modulos/mapa-delivery.js') < index.indexOf('<script src="renderer.js">'));
  assert.ok(index.includes('id="deliveryOportunidades"'));
});

test('1.2.87: mapa em tela cheia, ícone da loja e textos de imóveis', () => {
  const index = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  const renderer = fs.readFileSync(path.join(raiz, 'renderer.js'), 'utf8');
  assert.ok(index.includes('id="deliveryMapaArea"'));
  assert.ok(index.includes('.delivery-mapa-loja'));
  assert.ok(renderer.includes('function telaCheiaMapaDelivery'));
  assert.ok(renderer.includes("lat:-18.771185,lon:-44.431452"));
  assert.ok(!renderer.includes('endereços no IBGE'));
  assert.ok(renderer.includes('imóveis no IBGE'));
});

test('1.2.88: visão Áreas liga o contorno de cada bairro aos números do mapa', () => {
  const m = ambiente();
  vm.runInContext(fs.readFileSync(path.join(raiz, 'assets/modulos/areas-bairros-mapa.js'), 'utf8'), m);
  const dados = m.AREAS_BAIRROS_MAPA.loja1;
  assert.ok(dados.bairros.length >= 35);
  const chaves = dados.bairros.map(b => m.chaveBairroBaseMapa(b.bairro));
  assert.equal(new Set(chaves).size, chaves.length, 'um contorno por bairro');
  for (const nome of ['CENTRO', 'BELA VISTA', 'SANTA FILOMENA', 'PONTE NOVA', 'SERRA VERDE']) assert.ok(chaves.includes(nome), nome);
  for (const b of dados.bairros) {
    assert.ok(b.aneis.length && b.aneis.every(a => a.length >= 3), b.bairro);
    // Tudo dentro da região de Curvelo.
    for (const [lon, lat] of [b.rotulo, ...b.aneis.flat()]) assert.ok(lon > -44.6 && lon < -44.3 && lat > -18.9 && lat < -18.65, b.bairro);
  }
  const pontos = [
    {chave:'CENTRO', bairro:'Centro', nivel:'medio', pedidos:12},
    {chave:'BELA VISTA', bairro:'Bela Vista', nivel:'forte', pedidos:30},
    {chave:'PROGRESSO', bairro:'Progresso', nivel:'sem_base', pedidos:4}
  ];
  const r = m.juntarAreasMapa(dados, pontos);
  assert.equal(r.areas.length, dados.bairros.length);
  const centro = r.areas.find(a => a.chave === 'CENTRO');
  assert.equal(centro.nivel, 'medio'); assert.equal(centro.pedidos, 12); assert.equal(centro.bairro, 'Centro');
  const semPedido = r.areas.find(a => a.chave === 'SERRA VERDE');
  assert.equal(semPedido.nivel, 'sem_pedidos'); assert.equal(semPedido.pedidos, 0); assert.equal(semPedido.ponto, null);
  assert.deepEqual(simples(r.semArea.map(p => p.chave)), ['PROGRESSO']);
  assert.equal(m.juntarAreasMapa(undefined, pontos).semArea.length, 3);
  const index = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
  assert.ok(index.indexOf('assets/modulos/areas-bairros-mapa.js') < index.indexOf('<script src="renderer.js">'));
  assert.ok(fs.readFileSync(path.join(raiz, 'renderer.js'), 'utf8').includes("function modoMapaDelivery"));
});

test('1.2.89: tela cheia não depende da permissão do sistema e só ela é liberada no Electron', () => {
  const renderer = fs.readFileSync(path.join(raiz, 'renderer.js'), 'utf8');
  const inicio = renderer.indexOf('function telaCheiaMapaDelivery');
  const corpo = renderer.slice(inicio, renderer.indexOf('\n}', inicio));
  // A classe que ocupa a janela entra antes do pedido de tela cheia, que pode ser recusado.
  assert.ok(corpo.indexOf("classList.add('delivery-mapa-cheia')") < corpo.indexOf('requestFullscreen'));
  assert.ok(renderer.includes("function fecharMapaDelivery(){sairTelaCheiaMapaDelivery();"));
  for (const arquivo of ['main.js', 'ranchao-bebidas-desktop/main.js']) {
    const main = fs.readFileSync(path.join(raiz, arquivo), 'utf8');
    assert.ok(main.includes("callback(permission === 'fullscreen')"), arquivo);
    assert.ok(main.includes("setPermissionCheckHandler((_webContents, permission) => permission === 'fullscreen')"), arquivo);
    assert.ok(!/callback\(true\)/.test(main), arquivo);
  }
});

// Executar na raiz com node --test scripts/testar-comercial.cjs. Sem conexão externa.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const raiz = path.resolve(__dirname, '..');
const ler = nome => fs.readFileSync(path.join(raiz,nome),'utf8');
const modulos = ['produtos-vendas','comercial','precos-vendas','gerenciar-vendas','clientes-vendas','documentos-vendas'];
function ambiente(sb = {}) {
  const ctx = vm.createContext({lojaAtual:'loja1', sb, DOMException});
  for(const nome of modulos)
    vm.runInContext(ler('assets/modulos/'+nome+'.js'), ctx, {filename:nome+'.js'});
  return ctx;
}
const nota = (status, valor = 27) => ({
  status, loja:'loja1', data_venda:'2026-10-10', vencimento:'2026-11-01', numero:42,
  total:valor, subtotal:25.50, desconto:1.50, taxa_entrega:3, cliente_id:'c', cliente_nome:'José',
  tabela_preco:'atacado', itens:[{quantidade:3,custo_unitario:6,preco_unitario:8.50}], pagamentos:[]
});

test('Líquido dos produtos exclui entrega e usa o custo da linha',()=>{
  const {gcCalcular} = ambiente();
  const venda = nota('pendente');
  const r = gcCalcular(venda.itens,1.50,3);
  assert.equal(r.total,27);
  assert.equal(r.liquido,24);
  assert.equal(r.lucro,6);
  assert.equal(r.margem,25);
  assert.equal(r.markup.toFixed(2),'33.33');
  assert.equal(gcCalcular(venda.itens,1.50,99).lucro,r.lucro);
  const fracao = {quantidade:0.5,preco_unitario:2.01,custo_unitario:1.0101};
  const f = gcCalcular([fracao,fracao]);
  assert.equal(f.subtotal,2.02);
  assert.equal(f.custo,1.0101);
  assert.equal(f.lucro,1.0099);
});

test('Prejuízo, custo zero, desconto integral e cores',()=>{
  const ctx = ambiente(), v = nota('cotacao');
  const desconto = ctx.gcCalcular(v.itens,v.subtotal);
  assert.equal(desconto.lucro,-18);
  assert.equal(desconto.markup,-100);
  assert.equal(desconto.margem,0);
  v.itens[0].custo_unitario = 0;
  assert.equal(ctx.gcCalcular(v.itens).markup,0);
  assert.equal(ctx.gcCalcular([]).margem,0);
  assert.deepEqual(vm.runInContext('[-1,0,1].map(gcCor).join(",")',ctx),'gc-neg,gc-zero,gc-pos');
});

test('Faturamento e lucro agregados consideram só vendas confirmadas',()=>{
  const {gcTotais,gcResumo} = ambiente();
  const lista=['cotacao','pendente','finalizada','cancelada','concluida'].map(s=>nota(s));
  lista[1].pagamentos=[{valor:9.99},{valor:0.01}];
  lista[2].pagamentos=[{valor:27}];
  lista[2].data_venda='2026-10-15';
  lista[3].data_venda='2026-12-31';
  const t=gcTotais(lista);
  assert.equal(t.total,54);
  assert.equal(t.quantidade,2);
  assert.equal(t.ticket,27);
  assert.equal(t.recebido,37);
  assert.equal(t.saldo,17);
  assert.equal(t.pendentes,1);
  assert.equal(t.ultima,'2026-10-15');
  assert.equal(t.cotacoes,1);
  assert.equal(t.valorCotacoes,27);
  assert.equal(t.legadas,1);
  assert.equal(gcResumo(lista[4]).saldo,null);
  assert.equal(t.lucro,12);
  assert.equal(t.margem,25);
  lista[1].itens[0].custo_unitario=2;
  assert.equal(gcTotais(lista).markup,100);
});

test('Filtros de nome, telefone, período, tabela, número e vencimento',()=>{
  const ctx=ambiente(), v=nota('pendente');
  const clientes=new Map([['c',{nome:'José',telefone:'(38) 99999-0000'}]]);
  const filtros={cliente:'jose',numero:'01-000042',tabela:'atacado',status:'pendente',inicio:v.data_venda,fim:v.data_venda,vencimento:'vencido'};
  const filtrar=alteracoes=>ctx.gvFiltrar([v],clientes,{...filtros,...alteracoes}).length;
  v.vencimento='2000-01-01';
  assert.equal(filtrar({}),1);
  assert.equal(filtrar({cliente:'38999',numero:'42'}),1);
  for(const alteracoes of [{numero:'02-000042'},{tabela:'padrao'},{status:'finalizada'},
    {inicio:'2026-10-11'},{fim:'2026-10-09'},{vencimento:'a_vencer'}])assert.equal(filtrar(alteracoes),0);
  v.vencimento=vm.runInContext('gcHoje()',ctx);
  assert.equal(filtrar({vencimento:'a_vencer'}),1);
  v.vencimento=null;
  assert.equal(filtrar({vencimento:'sem_data'}),1);
});

test('Parcelas repetidas exigem diferenciação e a correção não duplica',()=>{
  const {gvRepetido}=ambiente();
  const parcela={id:'p',valor:10,forma:'Pix',data:'2026-01-02',observacao:null};
  assert(gvRepetido([parcela],{...parcela,id:null,forma:' pix ',observacao:'  '}));
  assert(!gvRepetido([parcela],{...parcela}));
  assert(!gvRepetido([parcela],{...parcela,id:null,observacao:'Segunda parcela'}));
});

test('Seleção de preços, fallback, troca de filial e escape do cadastro vazio',()=>{
  const ctx=ambiente();
  const p={id:'a',loja:'loja1',preco_padrao:9,preco_atacado:7,preco_revenda:null};
  assert.equal(ctx.vpPrecoProduto(p,'atacado'),7);
  assert.equal(ctx.vpPrecoProduto(p,'revenda'),9);
  ctx.gcpDaLoja().precos.set('nova:a',5);
  assert.equal(ctx.vpPrecoProduto(p,'nova'),5);
  ctx.lojaAtual='loja2';
  assert.equal(ctx.vpPrecoProduto(p,'atacado'),0);
  assert.equal(ctx.vpPrecoProduto({...p,loja:'loja2'},'nova'),9);
  assert.equal(vm.runInContext("gcNome({id:'123456789',nome:''})",ctx),'Cliente 12345678');
  assert.equal(vm.runInContext("gcHtml('<img>')",ctx),'&lt;img&gt;');
});

test('Leitura rejeita a resposta anterior após mudar de loja',async()=>{
  const ctx=ambiente({rpc:async()=>({data:[{nota:nota('pendente')}]})});
  const resultado=ctx.gcVendas();
  ctx.lojaAtual='loja2';
  await assert.rejects(resultado,{name:'AbortError'});
  await assert.rejects(ctx.gcVendas(),/inconsistentes/);
});

test('Requisições de recebimentos usam somente a função comercial',async()=>{
  const chamadas=[];
  const ctx=ambiente({rpc:async(nome,params)=>{chamadas.push([nome,params]);return {data:[]}}});
  const registrar=vm.runInContext('gcPagamento',ctx);
  const v={...nota('pendente'),id:'v',atualizado_em:'2026-10-10T12:12:01Z'};
  await registrar(v,{valor:12});
  await registrar(v,{id:'parcela'},true);
  assert.deepEqual(chamadas.map(([nome])=>nome),['gc_pagamento','gc_pagamento']);
  assert.equal(chamadas[0][1].p_loja,v.loja);
  assert.equal(chamadas[0][1].p_atualizado_em,v.atualizado_em);
  assert.equal(chamadas[1][1].p_excluir,true);
  for(const nome of [...modulos,'venda-editor'])assert.doesNotMatch(ler('assets/modulos/'+nome+'.js'),
    /\.from\(['"](?:pagamentos|pagamentos_caixa|lancamentos|fluxo_caixa[^'"]*)['"]\)/);
});

test('Integração do ZIP com o renderer anterior preserva rascunhos e registra cada tela uma vez', async()=>{
  const arquivo='assets/modulos/integracao-comercial.js';
  const script=new vm.Script(ler(arquivo),{filename:arquivo});
  const campos={app:{classList:{contains:classe=>classe==='on'}},codigoLojaModulo:{},nomeLojaSelecionada:{}};
  const telas=['gerenciarVendas','clientesVendas','precosVendas'];
  const abertas=[], limpezas=[], sessoes=[];
  let rascunho='';
  // Simula o renderer anterior, que já abre novaVenda e limpa o editor ao trocar de loja.
  const ctx=vm.createContext({
    document:{getElementById:id=>campos[id]},gcEl:id=>campos[id],gcLoja:loja=>'Nome '+loja,
    lojaAtual:'loja1',viewAtual:null,EH_JANELA_MODULO:true,moduloInicialDaJanelaAberto:false,
    VIEWS:['novaVenda','tabelaPrecos'],gcViews:['novaVenda',...telas],
    VIEW_IDS:{novaVenda:'viewNovaVenda'},TITULOS_JANELAS:{novaVenda:'Cadastrar Venda'},CATEGORIA_POR_VIEW:{tabelaPrecos:'vendas'},
    BACKUP_TABELAS:['clientes_vendas','vendas_produtos','vendas_produtos_itens','vendas_produtos_sequencias','agenda_lembretes'],
    HISTORICO_TABELAS_NOMES:{},
    gcErro:erro=>{throw erro;},
    gcLimparContexto(){limpezas.push(ctx.lojaAtual);rascunho='';},
    async gcAbrirView(view){abertas.push([view,ctx.lojaAtual]);},
    async abrirModuloInicialDaJanela(){
      if(!ctx.VIEWS.includes('gerenciarVendas'))return;
      ctx.moduloInicialDaJanelaAberto=true;
      await ctx.mudarViewPrincipal('gerenciarVendas');
    },
    async mudarViewPrincipal(view){
      ctx.viewAtual=view;
      if(view==='novaVenda')await ctx.gcAbrirView(view);
    },
    trocarLoja(loja){
      ctx.lojaAtual=loja;
      if(ctx.viewAtual==='novaVenda'){rascunho='';ctx.gcAbrirView('novaVenda');}
    },
    async aplicarSessao(sessao){sessoes.push(sessao);}
  });
  script.runInContext(ctx);
  const mudar=ctx.mudarViewPrincipal;
  script.runInContext(ctx);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(ctx.mudarViewPrincipal,mudar);
  assert.deepEqual(abertas,[['gerenciarVendas','loja1']]);
  assert.equal(ctx.document.title,'Gerenciar Vendas — Ranchão Bebidas');
  for(const view of telas){
    assert.equal(ctx.VIEWS.filter(v=>v===view).length,1);
    assert.equal(ctx.VIEW_IDS[view],'view'+view[0].toUpperCase()+view.slice(1));
    assert.equal(ctx.CATEGORIA_POR_VIEW[view],'vendas');
    assert.ok(ctx.TITULOS_JANELAS[view]);
  }
  assert.equal(ctx.CATEGORIA_POR_VIEW.tabelaPrecos,'comprasEstoque');
  assert.deepEqual(ctx.BACKUP_TABELAS,['tabelas_vendas','precos_vendas','clientes_vendas','vendas_produtos',
    'vendas_produtos_itens','pagamentos_vendas','vendas_produtos_sequencias','agenda_lembretes']);
  for(const tabela of ['tabelas_vendas','precos_vendas','pagamentos_vendas'])
    assert.ok(ctx.HISTORICO_TABELAS_NOMES[tabela]);
  await ctx.mudarViewPrincipal('clientesVendas');
  await ctx.trocarLoja('loja2');
  await ctx.mudarViewPrincipal('novaVenda');
  assert.deepEqual(abertas.slice(1),[['clientesVendas','loja1'],['clientesVendas','loja2'],['novaVenda','loja2']]);
  rascunho='pedido em edição';
  await ctx.trocarLoja('loja2');
  assert.equal(rascunho,'pedido em edição');
  assert.equal(abertas.length,4);
  assert.equal(campos.codigoLojaModulo.value,'02');
  assert.equal(campos.nomeLojaSelecionada.textContent,'Nome loja2');
  const sessao={user:{id:'usuario'}};
  await ctx.aplicarSessao(sessao);
  assert.deepEqual(limpezas,['loja1']);
  await ctx.aplicarSessao(null);
  assert.deepEqual(sessoes,[sessao,null]);
  assert.deepEqual(limpezas,['loja1','loja2']);
  assert.equal(rascunho,'');
});

test('Menu, atalhos, comparação, IDs e arquivos sincronizados',()=>{
  const html=ler('index.html');
  const menu=[...html.matchAll(/class="top-module-btn" data-category="vendas" data-view="([^"]+)"/g)].map(x=>x[1]);
  assert.deepEqual(menu,['novaVenda','gerenciarVendas','clientesVendas','precosVendas','vendasComCusto','metasVendas','vendasDelivery']);
  assert.match(html,/data-category="comprasEstoque" data-view="tabelaPrecos"/);
  assert.match(html,/vpBuscaTecla\(event\)/);
  assert.doesNotMatch(html,/vpMarkdown|vpHistorico|vpClientesModal/);
  const arquivos=['index.html','renderer.js','main.js','preload.js',...Array.from(html.matchAll(/(?:src|href)="(assets\/modulos\/[^"]+)"/g),m=>m[1])];
  for(const arquivo of arquivos)assert.ok(ler(arquivo)===ler('ranchao-bebidas-desktop/'+arquivo),arquivo);
  for(const id of ['viewNovaVenda','viewClientesVendas','viewPrecosVendas','viewGerenciarVendas'])
    assert.equal(html.split('id="'+id+'"').length,2);
});

test('1.2.85: markup sobre o custo com duas casas e leitura do percentual',()=>{
  const {gcpPrecoMarkup,gcpLerMarkup,gcpMarkupTexto} = ambiente();
  assert.equal(gcpPrecoMarkup(7.333,25),9.17);
  assert.equal(gcpPrecoMarkup(7.333,14),8.36);
  assert.equal(gcpPrecoMarkup(7.333,8),7.92);
  assert.equal(gcpPrecoMarkup(1.005,0),1.01);
  assert.equal(gcpPrecoMarkup(0,25),null);
  assert.equal(gcpPrecoMarkup(10,null),null);
  assert.equal(gcpLerMarkup(''),null);
  assert.equal(gcpLerMarkup('12,5'),12.5);
  assert.equal(gcpLerMarkup('25%'),25);
  for (const invalido of ['-1','1001','abc','1,234']) assert.throws(()=>gcpLerMarkup(invalido),/markup/);
  assert.equal(gcpMarkupTexto(null),'Manual');
  assert.equal(gcpMarkupTexto(12.5),'12,5%');
});

test('1.2.85: recálculo usa a função do banco na loja indicada',async()=>{
  const chamadas=[];
  const {gcRecalcularPrecos} = ambiente({rpc:async(nome,args)=>{chamadas.push([nome,args]);return {data:7,error:null};}});
  assert.equal(await gcRecalcularPrecos('loja2'),7);
  assert.equal(JSON.stringify(chamadas),JSON.stringify([['gc_recalcular_precos',{p_loja:'loja2',p_chave:null}]]));
  const falha = ambiente({rpc:async()=>({data:null,error:new Error('negado')})});
  await assert.rejects(falha.gcRecalcularPrecos('loja1','atacado'),/negado/);
});

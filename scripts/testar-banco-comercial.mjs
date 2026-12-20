// Testes isolados. Instale @electric-sql/pglite@0.6.3 só no ambiente de testes.
// Não lê configurações do ERP, não aceita URL de conexão e não acessa a rede.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const ler = caminho => readFileSync(new URL('../' + caminho, import.meta.url), 'utf8');
const sql = ler('supabase/migrations/20261213230952_gestao_comercial.sql');
const sqlMarkup = ler('supabase/migrations/20261220171000_markup_tabelas.sql');
const db = new PGlite({ extensions: { pgcrypto } });
const consultar = async (texto, params = []) => (await db.query(texto, params)).rows;
const obter = async (...args) => (await consultar(...args))[0]?.resultado;
const json = JSON.stringify;
const salvar = (v,itens,loja='loja1') => obter('select to_jsonb(v) resultado from gc_salvar_venda($1,$2,$3) v',
  [loja,json(v),json(itens)]);
const versao = v => [v.loja,v.id,v.atualizado_em];
const situacao = (v,status) => obter('select to_jsonb(v) resultado from gc_status($1,$2,$3,$4) v',[...versao(v),status]);
const pagar = (v,p,excluir=false) => obter('select to_jsonb(v) resultado from gc_pagamento($1,$2,$3,$4,$5) v',
  [...versao(v),json(p),excluir]);
const excluir = v => consultar('select gc_excluir_venda($1,$2,$3)',versao(v));
const itensSalvos = id => obter('select jsonb_agg(i order by ordem) resultado from vendas_produtos_itens i where venda_id=$1',[id]);
const reler = id => obter('select to_jsonb(v) resultado from vendas_produtos v where id=$1',[id]);
const dono = '00000000-0000-4000-8000-000000000001';
const intruso = '00000000-0000-4000-8000-000000000002';
const login = uid => db.exec("set role authenticated; set app.uid = '" + uid + "';");
const produtos = ['loja1','loja2'];

async function preparar() {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$select current_setting('app.uid',true)::uuid$$;
    grant usage on schema auth to authenticated;
  `);
  await db.exec(ler('ATUALIZACAO_PRODUTOS_VENDAS_1.2.52.sql'));
  await db.exec(ler('ATUALIZACAO_VENDAS_1.2.66.sql'));
  // Sem o endurecimento implantado depois da 1.2.52, a migração deve falhar fechada.
  await assert.rejects(db.exec(sql), /erp_owner_only/);
  await db.exec('rollback');
  assert.equal(await obter("select to_regclass('public.tabelas_vendas') resultado"),null);
  for (const tabela of ['clientes_vendas','produtos_estoque','vendas_produtos',
    'vendas_produtos_sequencias','vendas_produtos_itens']) {
    await db.exec(`
      drop policy ${tabela}_auth on ${tabela};
      create policy erp_owner_only on ${tabela} for all to authenticated
        using(auth.uid()='${dono}'::uuid) with check(auth.uid()='${dono}'::uuid);
      grant truncate, trigger on ${tabela} to authenticated;
    `);
  }
  await db.exec(`
    alter table vendas_produtos_itens add column preco_padrao numeric(18,4);
    alter table vendas_produtos drop constraint vendas_produtos_status_check,
      add constraint vendas_produtos_status_check check(status in ('concluida','cancelada','cotacao','pendente'));
    insert into produtos_estoque(loja,codigo,descricao,custo_unitario,preco_padrao,preco_atacado)
      values ('loja1','1','Suco',7.125,15,12),('loja2','1','Suco',5,20,18);
    insert into clientes_vendas(loja,nome,tabela_preco) values ('loja1','Antigo','atacado');
    insert into vendas_produtos(loja,numero,cliente_id,cliente_nome,status,subtotal,total)
      select c.loja,t.n,c.id,c.nome,t.status,30,30 from clientes_vendas c
      cross join (values (1,'concluida'),(2,'cancelada'),(3,'cotacao'),(4,'pendente')) t(n,status);
    insert into vendas_produtos_itens(venda_id,produto_id,codigo,descricao,quantidade,custo_unitario,preco_unitario,total)
      select v.id,p.id,p.codigo,p.descricao,2,4,15,30 from vendas_produtos v join produtos_estoque p using(loja);
  `);
  await db.exec(sql);
  await db.exec(sql);
}

async function testar() {
  await preparar();
  await db.exec('set role anon');
  await assert.rejects(consultar('select * from pagamentos_vendas'),/permission denied/);
  await assert.rejects(salvar({},[]),/permission denied/);
  await login(intruso);
  assert.equal(await obter('select count(*)::int resultado from tabelas_vendas'),0);
  await assert.rejects(consultar("insert into tabelas_vendas(loja,nome) values ('loja1','externo')"),/row-level security/);
  await assert.rejects(consultar("insert into clientes_vendas(loja) values ('loja1')"),/row-level security/);
  await assert.rejects(consultar('truncate vendas_produtos_itens'),/permission denied/);
  await assert.rejects(consultar("select proxima_venda_produto_numero('loja1')"),/row-level security/);
  await login(dono);
  assert.deepEqual(await obter('select jsonb_agg(status order by numero) resultado from vendas_produtos'),
    ['concluida','cancelada','cotacao','pendente']);
  assert.equal(await obter("select nome resultado from clientes_vendas"),'Antigo');
  assert.equal(await obter("select count(*)::int resultado from pagamentos_vendas"),0);
  assert.equal(await obter("select count(*)::int resultado from tabelas_vendas"),8);
  const antiga = await obter("select to_jsonb(v) resultado from vendas_produtos v where numero=1");
  await assert.rejects(pagar(antiga,{}),/Confirme/);
  assert.equal((await situacao(antiga,'pendente')).status,'pendente');
  console.log('OK | Migração, RLS, permissões e quatro situações anteriores');

  const [p1,p2] = await Promise.all(produtos.map(loja=>obter(
    'select to_jsonb(p) resultado from produtos_estoque p where loja=$1',[loja])));
  assert.equal(p1.preco_atacado,12);
  assert.equal(p2.preco_atacado,18);
  const tabela = await obter("insert into tabelas_vendas(loja,nome) values ('loja1','Bar') returning chave resultado");
  await consultar("insert into tabelas_vendas(loja,nome) values ('loja2','Bar')");
  await consultar("update tabelas_vendas set nome='Bares' where loja='loja1' and chave=$1",[tabela]);
  await assert.rejects(consultar("update tabelas_vendas set chave='especial' where chave=$1",[tabela]),/chave/);
  const preco = "insert into precos_vendas(loja,tabela_preco,produto_id,preco) values ($1,$2,$3,12.3456)";
  await consultar(preco,['loja1',tabela,p1.id]);
  await assert.rejects(consultar(preco,['loja1',tabela,p2.id]),/foreign key/);
  await assert.rejects(consultar(preco,['loja2',tabela,p2.id]),/foreign key/);
  const cliente = await obter("insert into clientes_vendas(loja) values ('loja1') returning id resultado");
  const outro = await obter("insert into clientes_vendas(loja) values ('loja2') returning id resultado");
  await consultar("update clientes_vendas set tabela_preco=$1,rua='Rua A' where id=$2",[tabela,cliente]);
  await assert.rejects(consultar("update clientes_vendas set tabela_preco=$1 where id=$2",[tabela,outro]),/foreign key/);
  await assert.rejects(consultar("update clientes_vendas set loja='loja1' where id=$1",[outro]),/outra loja/);
  console.log('OK | Clientes sem preenchimento, tabelas originais e personalizadas por loja');

  const venda = {data_venda:'2025-01-02',vencimento:'2025-01-05',cliente_id:cliente,cliente_nome:'Cliente A',
    tabela_preco:tabela,status:'cotacao',modalidade:'entrega',endereco_entrega:{rua:'Rua B',numero:'103'},
    taxa_entrega:5,desconto:1,subtotal:999,total:999};
  const item = {produto_id:p1.id,codigo:'1',descricao:'Suco',quantidade:2,custo_unitario:7.125,
    preco_padrao:15,preco_unitario:10,total:999};
  const parcela = {valor:10,data:'2025-01-03',forma:'Pix'};
  await assert.rejects(salvar({...venda,cliente_id:outro},[item]),/cliente ativo/);
  await assert.rejects(salvar(venda,[{...item,produto_id:p2.id}]),/produto/);
  await assert.rejects(salvar(venda,[{...item,quantidade:0}]),/quantidade/);
  await assert.rejects(salvar({...venda,desconto:21},[item]),/desconto/);
  await assert.rejects(salvar({...venda,status:'concluida'},[item]),/Situação/);
  const cotacao = await salvar(venda,[item]);
  assert.equal(cotacao.numero,5);
  assert.equal(cotacao.total,24);
  assert.equal(cotacao.subtotal,20);
  assert.equal(cotacao.vencimento,venda.vencimento);
  await consultar("update clientes_vendas set rua='Rua C' where id=$1",[cliente]);
  assert.deepEqual((await reler(cotacao.id)).endereco_entrega,venda.endereco_entrega);
  await assert.rejects(pagar(cotacao,parcela),/Confirme/);
  await assert.rejects(situacao({...cotacao,loja:'loja2'},'pendente'),/não encontrada/);
  await assert.rejects(situacao(cotacao,'finalizada'),/quitação/);
  await assert.rejects(salvar({...cotacao,status:'finalizada'},[item]),/pagamento/);
  const confirmada = await situacao(cotacao,'pendente');
  assert.equal(confirmada.status,'pendente');
  assert.equal((await itensSalvos(cotacao.id))[0].total,20);
  await consultar("update produtos_estoque set custo_unitario=11 where id=$1",[p1.id]);
  const [linha] = await itensSalvos(confirmada.id);
  const editada = await salvar(confirmada,[{...linha,custo_unitario:11}]);
  assert.equal((await itensSalvos(editada.id))[0].custo_unitario,7.125);
  await assert.rejects(salvar({...editada,observacoes:'Inválida'},[{...linha,produto_id:p2.id}]),/produto/);
  assert.deepEqual(await reler(editada.id),editada);
  assert.equal((await itensSalvos(editada.id))[0].produto_id,p1.id);
  const meia = {...item,quantidade:1,preco_unitario:1.005};
  const copia = await salvar(venda,[meia,{...meia,descricao:'Outro'}]);
  assert.equal(copia.numero,6);
  assert.equal(copia.subtotal,2.02);
  assert.deepEqual((await itensSalvos(copia.id)).map(i=>i.ordem),[1,2]);
  assert.equal((await situacao(copia,'cancelada')).status,'cancelada');
  const zerada = await salvar({...venda,status:'pendente',desconto:20,taxa_entrega:0},[item]);
  assert.equal(zerada.status,'finalizada');
  console.log('OK | Notas, entrega, vencimento, conversão, edição atômica, duplicação, custos e arredondamento');

  await assert.rejects(pagar(confirmada,parcela),/alterada/);
  for (const valor of [-1,0,1.001,25]) await assert.rejects(pagar(editada,{...parcela,valor}),/valor/);
  await assert.rejects(pagar(editada,{...parcela,forma:' '}),/forma/);
  await assert.rejects(pagar(editada,{...parcela,data:'2999-01-01'}),/futura/);
  const parcial = await pagar(editada,parcela);
  assert.equal(parcial.status,'pendente');
  await assert.rejects(pagar(editada,parcela),/alterada/);
  await assert.rejects(pagar(parcial,{...parcela,forma:' pix '}),/já registrado/);
  await assert.rejects(pagar(parcial,{...parcela,venda_id:zerada.id}),/não corresponde/);
  await assert.rejects(pagar(parcial,{...parcela,loja:'loja2'}),/não corresponde/);
  await assert.rejects(situacao(parcial,'cancelada'),/pagamentos/);
  await assert.rejects(situacao(parcial,'cotacao'),/pagamentos/);
  await assert.rejects(salvar({...parcial,desconto:16},[linha]),/inferior/);
  await assert.rejects(excluir(editada),/alterada/);
  const quitada = await pagar(parcial,{...parcela,valor:14,forma:'Dinheiro'});
  assert.equal(quitada.status,'finalizada');
  await assert.rejects(situacao(quitada,'pendente'),/quitada/);
  const maior = await salvar({...quitada,taxa_entrega:6},[linha]);
  assert.equal(maior.status,'pendente');
  const ajustada = await salvar({...maior,taxa_entrega:5},[linha]);
  assert.equal(ajustada.status,'finalizada');
  const id = await obter("select id resultado from pagamentos_vendas where forma='Pix'");
  const corrigida = await pagar(ajustada,{...parcela,id,valor:7});
  assert.equal(corrigida.status,'pendente');
  const removida = await pagar(corrigida,{id},true);
  assert.equal(removida.status,'pendente');
  assert.equal(await obter('select sum(valor)::int resultado from pagamentos_vendas'),14);
  const paga = await pagar(removida,parcela);
  assert.equal(paga.status,'finalizada');
  await assert.rejects(consultar("update vendas_produtos set status='cancelada' where id=$1",[paga.id]),/pagamentos/);
  await assert.rejects(consultar("update pagamentos_vendas set valor=100 where venda_id=$1",[paga.id]),/inferior/);
  const lerNota = loja => obter('select nota resultado from gc_consultar_vendas($1,null,$2,null)',[loja,paga.id]);
  assert.equal((await lerNota('loja1')).pagamentos.length,2);
  assert.equal((await lerNota('loja1')).itens[0].id,linha.id);
  assert.equal(await lerNota('loja2'),undefined);
  assert.equal(await obter("select nota resultado from gc_consultar_vendas('loja1',gen_random_uuid(),null,null)"), undefined);
  await login(intruso);
  assert.equal(await lerNota('loja1'),undefined);
  assert.equal(await obter('select count(*)::int resultado from pagamentos_vendas'),0);
  await assert.rejects(excluir(paga),/não encontrada/);
  await login(dono);
  console.log('OK | Parcelas, concorrência por versão, duplicidade, saldo, quitação e correção');

  // A restauração envia primeiro a nota e depois as parcelas. O estado deve
  // refletir os registros efetivos mesmo que a importação seja interrompida.
  const itens = await itensSalvos(paga.id);
  const parcelas = await obter('select jsonb_agg(p) resultado from pagamentos_vendas p where venda_id=$1',[paga.id]);
  await excluir(paga);
  assert.equal(await itensSalvos(paga.id),null);
  assert.equal(await obter('select count(*)::int resultado from pagamentos_vendas'),0);
  const restaurar = tabela => linhas => consultar(`insert into ${tabela}
    select * from jsonb_populate_recordset(null::${tabela},$1)
    on conflict(id) do update set id=excluded.id`,[json(linhas)]);
  await restaurar('vendas_produtos')([paga]);
  assert.equal((await reler(paga.id)).status,'pendente');
  await restaurar('vendas_produtos_itens')(itens);
  await restaurar('pagamentos_vendas')(parcelas);
  await restaurar('pagamentos_vendas')(parcelas);
  assert.equal((await reler(paga.id)).status,'finalizada');
  assert.equal(await obter('select count(*)::int resultado from pagamentos_vendas'),2);
  await db.exec('reset role');
  await db.exec(sql);
  assert.equal((await reler(paga.id)).status,'finalizada');
  assert.equal(await obter('select count(*)::int resultado from tabelas_vendas'),10);
  console.log('OK | Exclusão, restauração de venda quitada e reaplicação sem perda de dados');
  await db.exec(`insert into vendas_produtos(loja,numero,status,subtotal,total)
    select 'loja2',n,'cotacao',10,10 from generate_series(201,405) n`);
  const pagina = antes => consultar("select nota from gc_consultar_vendas('loja2',null,null,$1)",[antes]);
  await login(dono);
  const primeira = await pagina(null);
  assert.equal(primeira.length,100);
  const segunda = await pagina(primeira.at(-1).nota.numero);
  assert.equal(segunda.length,100);
  const terceira = await pagina(segunda.at(-1).nota.numero);
  assert.equal(terceira.length,5);
  const numeros = [...primeira,...segunda,...terceira].map(r=>r.nota.numero);
  assert.deepEqual(numeros, Array.from({length:205},(_,i)=>405-i));
  console.log('OK | Leitura consistente e paginação por número de nota');

  // 1.2.85: markup por tabela, por loja, recalculado a partir do custo.
  await db.exec('reset role');
  await db.exec(`update clientes_vendas set tabela_preco='revenda' where nome='Antigo'`);
  const clientesAntes = await obter("select jsonb_agg(jsonb_build_array(id,tabela_preco) order by id) resultado from clientes_vendas");
  const produtoAntes = await obter("select to_jsonb(p) resultado from produtos_estoque p where loja='loja1'");
  await db.exec(sqlMarkup);
  await db.exec(sqlMarkup);
  await login(dono);
  const markups = await obter("select jsonb_object_agg(loja||':'||chave,markup) resultado from tabelas_vendas where chave in ('padrao','atacado','revenda','especial')");
  for (const loja of produtos) {
    assert.equal(markups[loja+':padrao'],null);
    assert.equal(Number(markups[loja+':especial']),8);
    assert.equal(Number(markups[loja+':atacado']),25);
    assert.equal(Number(markups[loja+':revenda']),14);
  }
  // A migração não altera preços: o recálculo é feito após importar o estoque.
  assert.deepEqual(await obter("select to_jsonb(p) resultado from produtos_estoque p where loja='loja1'"),produtoAntes);
  await assert.rejects(consultar("update tabelas_vendas set markup=10 where chave='padrao'"),/markup_padrao/);
  await assert.rejects(consultar("update tabelas_vendas set markup=-1 where chave='atacado'"),/markup_check/);
  await assert.rejects(consultar("select gc_recalcular_precos('loja1','padrao')"),/Padrão/);
  await consultar("update produtos_estoque set custo_unitario=7.333,preco_padrao=15.99 where loja='loja1'");
  const alterados = await obter("select gc_recalcular_precos('loja1') resultado");
  assert.ok(alterados >= 3);
  const recalculado = await obter("select to_jsonb(p) resultado from produtos_estoque p where loja='loja1'");
  assert.equal(recalculado.preco_atacado,9.17);   // 7,333 × 1,25 = 9,16625
  assert.equal(recalculado.preco_revenda,8.36);   // 7,333 × 1,14 = 8,35962
  assert.equal(recalculado.preco_especial,7.92);  // 7,333 × 1,08 = 7,91964
  assert.equal(recalculado.preco_padrao,15.99);
  assert.equal(await obter("select gc_recalcular_precos('loja1') resultado"),0);
  // A loja 2 mantém configuração e preços próprios.
  assert.equal((await obter("select to_jsonb(p) resultado from produtos_estoque p where loja='loja2'")).preco_atacado,18);
  await consultar("update tabelas_vendas set markup=30 where loja='loja2' and chave='atacado'");
  assert.equal((await obter("select to_jsonb(p) resultado from produtos_estoque p where loja='loja2'")).preco_atacado,6.5);
  assert.equal(Number(await obter("select markup resultado from tabelas_vendas where loja='loja1' and chave='atacado'")),25);
  assert.equal((await obter("select to_jsonb(p) resultado from produtos_estoque p where loja='loja1'")).preco_atacado,9.17);
  // Nova tabela com percentual próprio e alteração do percentual.
  const vip = await obter("insert into tabelas_vendas(loja,nome,markup) values ('loja1','VIP',10) returning chave resultado");
  assert.equal(await obter("select preco::float resultado from precos_vendas where tabela_preco=$1",[vip]),8.07);
  await consultar("update tabelas_vendas set markup=12.5 where chave=$1",[vip]);
  assert.equal(await obter("select preco::float resultado from precos_vendas where tabela_preco=$1",[vip]),8.25);
  // Tabela sem markup continua manual e não é tocada.
  assert.equal(await obter("select preco::float resultado from precos_vendas where tabela_preco=$1",[tabela]),12.3456);
  // Produto sem custo mantém o preço atual.
  await consultar("update produtos_estoque set custo_unitario=0 where loja='loja1'");
  await consultar("update tabelas_vendas set markup=26 where loja='loja1' and chave='atacado'");
  assert.equal((await obter("select to_jsonb(p) resultado from produtos_estoque p where loja='loja1'")).preco_atacado,9.17);
  assert.deepEqual(await obter("select jsonb_agg(jsonb_build_array(id,tabela_preco) order by id) resultado from clientes_vendas"),clientesAntes);
  // Uma venda negociada abaixo da tabela não altera o markup configurado.
  const negociada = await salvar({...venda,cliente_id:null,status:'cotacao',taxa_entrega:0,modalidade:'retirada',desconto:0,
    tabela_preco:'atacado'},[{...item,preco_unitario:8.5}]);
  assert.equal(negociada.total,17);
  assert.equal(Number(await obter("select markup resultado from tabelas_vendas where loja='loja1' and chave='atacado'")),26);
  await login(intruso);
  assert.equal(await obter("select gc_recalcular_precos('loja1') resultado"),0);
  await db.exec('set role anon');
  await assert.rejects(consultar("select gc_recalcular_precos('loja1')"),/permission denied/);
  console.log('OK | 1.2.85: markup por tabela e loja, recálculo, arredondamento e negociação');
}

try {
  await testar();
} finally {
  await db.close();
}

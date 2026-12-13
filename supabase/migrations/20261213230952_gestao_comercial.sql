-- Ranchão Bebidas | Gestão comercial. Aplicar como administrador após o backup.
-- Pré-requisitos: catálogo 1.2.52 e política erp_owner_only em clientes_vendas.
-- Uma única transação. Reexecutável, sem converter o status de vendas anteriores.
begin;
set local lock_timeout = '10s';
set local search_path = pg_catalog, public;

-- As quatro chaves existentes continuam lendo as colunas de produtos_estoque.
-- Os identificadores fixos permitem restaurar os cadastros em outra instalação.
create table if not exists public.tabelas_vendas (
  id uuid primary key default gen_random_uuid(),
  loja text not null check (loja in ('loja1','loja2')),
  chave text not null default ('t_' || replace(gen_random_uuid()::text, '-', '')),
  nome text not null check (length(btrim(nome)) between 1 and 100),
  unique (loja, chave),
  check (chave in ('padrao','atacado','revenda','especial') or chave ~ '^t_[0-9a-f]{32}$')
);
create unique index if not exists tabelas_vendas_nome_idx
  on public.tabelas_vendas (loja, lower(btrim(nome)));

insert into public.tabelas_vendas(id, loja, chave, nome)
select md5('ranchao/' || l.loja || '/' || t.chave)::uuid, l.loja, t.chave, t.nome
from (values ('loja1'),('loja2')) as l(loja)
cross join (values ('padrao','Padrão'),('atacado','Atacado'),
                   ('revenda','Revenda'),('especial','Especial')) as t(chave,nome)
on conflict (loja, chave) do nothing;

alter table public.clientes_vendas
  alter column nome drop not null,
  alter column nome set default '',
  add column if not exists nome_fantasia text,
  add column if not exists email text,
  add column if not exists rua text,
  add column if not exists numero text,
  add column if not exists bairro text,
  add column if not exists cidade text,
  add column if not exists cep text,
  add column if not exists complemento text,
  add column if not exists observacoes text,
  drop constraint if exists clientes_vendas_tabela_preco_check;

alter table public.vendas_produtos
  add column if not exists taxa_entrega numeric(14,2) not null default 0,
  add column if not exists vencimento date,
  add column if not exists modalidade text check (modalidade in ('retirada','entrega')),
  add column if not exists endereco_entrega jsonb check (jsonb_typeof(endereco_entrega) = 'object'),
  alter column status set default 'pendente',
  drop constraint if exists vendas_produtos_status_check,
  add constraint vendas_produtos_status_check
    check (status in ('cotacao','pendente','finalizada','cancelada','concluida')) not valid;
-- Modalidade nula indica nota antiga. Não deduzimos endereço, recebimento ou
-- situação de entrega de um campo que não existia na época.
alter table public.vendas_produtos alter column modalidade set default 'retirada';
alter table public.vendas_produtos_itens
  add column if not exists preco_padrao numeric(18,4),
  add column if not exists ordem integer;

create unique index if not exists clientes_vendas_loja_id_idx on public.clientes_vendas(loja,id);
create unique index if not exists produtos_estoque_loja_id_idx on public.produtos_estoque(loja,id);
create unique index if not exists vendas_produtos_loja_id_idx on public.vendas_produtos(loja,id);
create index if not exists clientes_vendas_tabela_idx on public.clientes_vendas(loja,tabela_preco);
create index if not exists vendas_produtos_tabela_idx on public.vendas_produtos(loja,tabela_preco);
create index if not exists vendas_produtos_cliente_idx on public.vendas_produtos(loja,cliente_id,data_venda);
create index if not exists vendas_produtos_vencimento_idx on public.vendas_produtos(loja,vencimento)
  where status = 'pendente';

-- O vínculo original com o cliente já define ON DELETE SET NULL. As novas
-- chaves compostas impedem cruzamentos entre filiais, inclusive via API direta.
-- NOT VALID conserva registros antigos, mesmo com referências incompletas.
do $$
begin
  if not exists (select from pg_constraint where conrelid='public.clientes_vendas'::regclass
                 and conname='clientes_vendas_tabela_loja_fk') then
    alter table public.clientes_vendas add constraint clientes_vendas_tabela_loja_fk
      foreign key (loja,tabela_preco) references public.tabelas_vendas(loja,chave) not valid;
  end if;
  if not exists (select from pg_constraint where conrelid='public.vendas_produtos'::regclass
                 and conname='vendas_produtos_tabela_loja_fk') then
    alter table public.vendas_produtos add constraint vendas_produtos_tabela_loja_fk
      foreign key (loja,tabela_preco) references public.tabelas_vendas(loja,chave) not valid;
  end if;
  if not exists (select from pg_constraint where conrelid='public.vendas_produtos'::regclass
                 and conname='vendas_produtos_cliente_loja_fk') then
    alter table public.vendas_produtos add constraint vendas_produtos_cliente_loja_fk
      foreign key (loja,cliente_id) references public.clientes_vendas(loja,id)
      deferrable initially deferred not valid;
  end if;
end $$;

create table if not exists public.precos_vendas (
  id uuid primary key default gen_random_uuid(),
  loja text not null,
  tabela_preco text not null check (tabela_preco not in ('padrao','atacado','revenda','especial')),
  produto_id uuid not null,
  preco numeric(18,4) not null check (preco >= 0 and preco < 'Infinity'::numeric),
  unique (loja,tabela_preco,produto_id),
  foreign key (loja,tabela_preco) references public.tabelas_vendas(loja,chave),
  foreign key (loja,produto_id) references public.produtos_estoque(loja,id) on delete cascade
);
create index if not exists precos_vendas_produto_idx on public.precos_vendas(loja,produto_id);

-- Registro exclusivamente comercial. Não dispara lançamentos de caixa.
create table if not exists public.pagamentos_vendas (
  id uuid primary key default gen_random_uuid(),
  loja text not null,
  venda_id uuid not null,
  data date not null check (isfinite(data)),
  valor numeric(18,2) not null check (valor > 0 and valor < 'Infinity'::numeric),
  forma text not null check (length(btrim(forma)) between 1 and 100),
  observacao text,
  criado_em timestamptz not null default now(),
  foreign key (loja,venda_id) references public.vendas_produtos(loja,id) on delete cascade
);
-- Pagamentos de valor e forma iguais no mesmo dia devem ser diferenciados
-- por uma observação. Um reenvio idêntico nunca gera uma segunda parcela.
create unique index if not exists pagamentos_vendas_unico_idx
  on public.pagamentos_vendas(loja,venda_id,data,valor,lower(btrim(forma)),
                             md5(lower(btrim(coalesce(observacao,'')))));

-- Reutiliza a regra real do proprietário sem gravar seu identificador no SQL.
-- Interrompe com rollback se a instalação não possuir a proteção esperada.
do $$
declare
  regra record;
  tabela text;
begin
  select qual, with_check into regra from pg_policies
  where schemaname='public' and tablename='clientes_vendas' and policyname='erp_owner_only'
    and cmd='ALL' and roles=array['authenticated']::name[];
  if not found or regra.qual is null or regra.with_check is null
     or regra.qual not like '%auth.uid()%' or regra.with_check not like '%auth.uid()%' then
    raise exception 'A política erp_owner_only de clientes_vendas não corresponde ao ERP. Revise a segurança antes de migrar.';
  end if;
  foreach tabela in array array['tabelas_vendas','precos_vendas','pagamentos_vendas'] loop
    execute format('alter table public.%I enable row level security', tabela);
    execute format('revoke all on public.%I from public, anon, authenticated', tabela);
    execute format('drop policy if exists erp_owner_only on public.%I', tabela);
    execute format('create policy erp_owner_only on public.%I for all to authenticated using (%s) with check (%s)',
                   tabela, regra.qual, regra.with_check);
  end loop;
end $$;
grant select,insert,update on public.tabelas_vendas to authenticated;
grant select,insert,update,delete on public.precos_vendas,public.pagamentos_vendas to authenticated;

-- Valida também gravações diretas e restaurações. O usuário proprietário tem
-- acesso a ambas as lojas, mas não pode transferir um cadastro entre elas.
create or replace function public.gc_fixar_loja() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.loja is distinct from old.loja then
    raise exception 'Não é permitido transferir este registro para outra loja.';
  end if;
  if tg_table_name = 'tabelas_vendas' then
    if new.chave is distinct from old.chave then
      raise exception 'Edite o nome da tabela sem alterar sua chave.';
    end if;
  end if;
  return new;
end $$;
do $$
declare tabela text;
begin
  foreach tabela in array array['clientes_vendas','produtos_estoque','tabelas_vendas','precos_vendas',
                               'vendas_produtos','pagamentos_vendas'] loop
    execute format('drop trigger if exists gc_fixar_loja on public.%I', tabela);
    execute format('create trigger gc_fixar_loja before update on public.%I
                    for each row execute function public.gc_fixar_loja()', tabela);
  end loop;
end $$;

create or replace function public.gc_validar_item() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.venda_id <> new.venda_id then
    raise exception 'Este item pertence a outra venda.';
  end if;
  if new.produto_id is not null and not exists (
    select from public.vendas_produtos v join public.produtos_estoque p on p.loja=v.loja
    where v.id=new.venda_id and p.id=new.produto_id
  ) then
    raise exception 'O produto não pertence à loja desta venda.';
  end if;
  if tg_op = 'UPDATE' and new.produto_id is not distinct from old.produto_id then
    new.custo_unitario := old.custo_unitario;
  end if;
  return new;
end $$;
drop trigger if exists gc_validar_item on public.vendas_produtos_itens;
create trigger gc_validar_item before insert or update on public.vendas_produtos_itens
  for each row execute function public.gc_validar_item();

-- Apenas o estado comercial confirmado é reconciliado automaticamente.
-- A situação antiga "concluida" não equivale a um recebimento comprovado.
create or replace function public.gc_reconciliar_venda() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare recebido numeric;
begin
  select coalesce(sum(valor),0) into recebido from public.pagamentos_vendas
    where loja=new.loja and venda_id=new.id;
  if new.total < recebido or new.total >= 'Infinity'::numeric then
    raise exception 'O total não pode ser inferior ao valor recebido.';
  end if;
  if new.status in ('pendente','finalizada') then
    new.status := case when new.total=recebido then 'finalizada' else 'pendente' end;
  elsif recebido>0 then
    raise exception 'Há pagamentos registrados. Corrija-os antes de alterar a situação.';
  end if;
  if tg_op='UPDATE' then
    new.atualizado_em := greatest(clock_timestamp(), old.atualizado_em + interval '1 microsecond');
  end if;
  return new;
end $$;
drop trigger if exists gc_reconciliar_venda on public.vendas_produtos;
create trigger gc_reconciliar_venda before insert or update on public.vendas_produtos
  for each row execute function public.gc_reconciliar_venda();

create or replace function public.gc_reconciliar_pagamento() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  filial text;
  venda uuid;
begin
  if tg_op='DELETE' then
    filial := old.loja;
    venda := old.venda_id;
  else
    if tg_op='UPDATE' and new.venda_id <> old.venda_id then
      raise exception 'O pagamento pertence a outra venda.';
    end if;
    if new.data > (clock_timestamp() at time zone 'America/Sao_Paulo')::date then
      raise exception 'A data do pagamento não pode ser futura.';
    end if;
    filial := new.loja;
    venda := new.venda_id;
  end if;
  -- O gatilho do cabeçalho recalcula o saldo já com a parcela inserida,
  -- corrigida ou removida e invalida edições iniciadas em outras janelas.
  update public.vendas_produtos set atualizado_em=clock_timestamp()
    where loja=filial and id=venda and status in ('pendente','finalizada');
  if not found and tg_op<>'DELETE' then
    raise exception 'Confirme a venda nesta loja antes de registrar pagamentos.';
  end if;
  return null;
end $$;
drop trigger if exists gc_reconciliar_pagamento on public.pagamentos_vendas;
create trigger gc_reconciliar_pagamento after insert or update or delete on public.pagamentos_vendas
  for each row execute function public.gc_reconciliar_pagamento();

-- RLS não se aplica a TRUNCATE. O cliente só precisa das operações por linha.
revoke truncate, trigger on public.clientes_vendas, public.produtos_estoque,
  public.vendas_produtos, public.vendas_produtos_itens, public.vendas_produtos_sequencias
  from public, anon, authenticated;

-- Clientes antigos ainda podem chamar o numerador da versão 1.2.52.
-- A função original era SECURITY DEFINER e contornava a RLS de sequências.
do $$
begin
  if to_regprocedure('public.proxima_venda_produto_numero(text)') is not null then
    alter function public.proxima_venda_produto_numero(text) security invoker;
    revoke execute on function public.proxima_venda_produto_numero(text) from public, anon;
  end if;
end $$;

-- Cabeçalho, parcelas e itens são lidos na mesma transação. A paginação por
-- número impede que novas vendas desloquem o histórico entre duas páginas.
-- O limite se aplica às notas, sem truncar os itens ou os pagamentos de cada uma.
create or replace function public.gc_consultar_vendas(
  p_loja text, p_cliente_id uuid, p_venda_id uuid, p_antes_de bigint
) returns table (nota jsonb) language sql stable security invoker set search_path = '' as $$
  select to_jsonb(v) || jsonb_build_object(
    'itens', coalesce((
      select jsonb_agg(i order by i.ordem, i.criado_em, i.id)
      from public.vendas_produtos_itens i where i.venda_id = v.id
    ), '[]'::jsonb),
    'pagamentos', coalesce((
      select jsonb_agg(p order by p.data, p.criado_em, p.id)
      from public.pagamentos_vendas p where p.loja = v.loja and p.venda_id = v.id
    ), '[]'::jsonb)
  ) as nota
  from public.vendas_produtos v
  where v.loja = p_loja
    and (p_cliente_id is null or v.cliente_id = p_cliente_id)
    and (p_venda_id is null or v.id = p_venda_id)
    and (p_antes_de is null or v.numero < p_antes_de)
  order by v.numero desc limit 100
$$;
revoke all on function public.gc_consultar_vendas(text,uuid,uuid,bigint) from public,anon;
grant execute on function public.gc_consultar_vendas(text,uuid,uuid,bigint) to authenticated;

-- As quatro operações de escrita abaixo usam a RLS do chamador e são atômicas.
-- O carimbo de versão impede que uma janela sobrescreva o trabalho de outra.
create or replace function public.gc_bloquear_venda(
  p_loja text, p_venda_id uuid, p_atualizado_em timestamptz
) returns public.vendas_produtos language plpgsql security invoker set search_path = '' as $$
declare v public.vendas_produtos;
begin
  select * into v from public.vendas_produtos where loja=p_loja and id=p_venda_id for update;
  if not found then
    raise exception 'Venda não encontrada nesta loja.';
  end if;
  if p_atualizado_em is null or v.atualizado_em is distinct from p_atualizado_em then
    raise exception 'Esta venda foi alterada. Reabra a nota antes de continuar.';
  end if;
  return v;
end $$;

create or replace function public.gc_salvar_venda(p_loja text, p_venda jsonb, p_itens jsonb)
returns public.vendas_produtos language plpgsql security invoker set search_path = '' as $$
declare
  v public.vendas_produtos;
  anterior public.vendas_produtos;
  i public.vendas_produtos_itens;
  linha jsonb;
  itens public.vendas_produtos_itens[] := '{}';
  soma numeric := 0;
  posicao integer := 0;
begin
  if p_loja is null or p_loja not in ('loja1','loja2')
     or (p_venda ? 'loja' and p_venda->>'loja' is distinct from p_loja) then
    raise exception 'Loja inválida.';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens)=0 then
    raise exception 'Adicione ao menos um produto.';
  end if;
  v := jsonb_populate_record(null::public.vendas_produtos, p_venda);
  if v.id is not null then
    anterior := public.gc_bloquear_venda(p_loja,v.id,v.atualizado_em);
  end if;
  if v.status is null or (v.status not in ('pendente','cotacao','cancelada','finalizada')
       and not (v.status='concluida' and anterior.status is not distinct from 'concluida')) then
    raise exception 'Situação da venda inválida.';
  end if;
  if v.data_venda is null or not isfinite(v.data_venda) or not coalesce(isfinite(v.vencimento),true) then
    raise exception 'Confira a data e o vencimento da venda.';
  end if;
  if v.cliente_id is not null and not exists (
    select from public.clientes_vendas where id=v.cliente_id and loja=p_loja
      and (ativo or id=anterior.cliente_id)
  ) then
    raise exception 'Selecione um cliente ativo da loja.';
  end if;
  v.tabela_preco := coalesce(v.tabela_preco,'padrao');
  if not exists (select from public.tabelas_vendas where loja=p_loja and chave=v.tabela_preco) then
    raise exception 'Tabela de preços não encontrada nesta loja.';
  end if;

  -- Valida e calcula a partir das linhas, sem confiar nos totais do navegador.
  for linha in select value from jsonb_array_elements(p_itens) loop
    posicao := posicao + 1;
    i := jsonb_populate_record(null::public.vendas_produtos_itens, linha);
    if i.id is not null and not exists (
      select from public.vendas_produtos_itens where id=i.id and venda_id=anterior.id
    ) then
      raise exception 'O item % não pertence a esta venda.', posicao;
    end if;
    if i.quantidade is null or i.quantidade <= 0 or i.quantidade >= 'Infinity'::numeric
       or i.preco_unitario is null or i.preco_unitario <= 0 or i.preco_unitario >= 'Infinity'::numeric
       or i.custo_unitario is null or i.custo_unitario < 0 or i.custo_unitario >= 'Infinity'::numeric
       or i.preco_padrao < 0 or i.preco_padrao >= 'Infinity'::numeric
       or (linha->>'quantidade')::numeric <> i.quantidade
       or (linha->>'preco_unitario')::numeric <> i.preco_unitario then
      raise exception 'Confira quantidade, preço e custo do item %.', posicao;
    end if;
    i.id := coalesce(i.id,gen_random_uuid());
    i.ordem := posicao;
    i.total := round(i.quantidade * i.preco_unitario, 2);
    soma := soma + i.total;
    itens := array_append(itens, i);
  end loop;
  v.desconto := coalesce(v.desconto,0);
  v.taxa_entrega := coalesce(v.taxa_entrega,0);
  v.modalidade := coalesce(v.modalidade, case when v.taxa_entrega>0 then 'entrega' else 'retirada' end);
  if v.desconto < 0 or v.desconto > soma or v.taxa_entrega < 0 or v.taxa_entrega >= 'Infinity'::numeric
     or (v.modalidade='retirada' and v.taxa_entrega<>0)
     or (p_venda->>'desconto')::numeric <> v.desconto
     or (p_venda->>'taxa_entrega')::numeric <> v.taxa_entrega then
    raise exception 'Confira o desconto e a taxa de entrega.';
  end if;
  if v.modalidade='retirada' then v.endereco_entrega := null; end if;
  v.subtotal := soma;
  v.total := soma - v.desconto + v.taxa_entrega;
  if v.status='finalizada' and v.total>0 and not exists (
    select from public.pagamentos_vendas where loja=p_loja and venda_id=anterior.id
  ) then
    raise exception 'Confirme a venda como pendente e registre o pagamento.';
  end if;

  if anterior.id is null then
    -- Sincroniza a numeração mesmo após importar uma cópia antiga do cadastro.
    insert into public.vendas_produtos_sequencias as seq (loja,ultimo_numero)
      select p_loja,coalesce(max(numero),0)+1 from public.vendas_produtos where loja=p_loja
      on conflict (loja) do update
        set ultimo_numero=greatest(seq.ultimo_numero+1,excluded.ultimo_numero)
      returning ultimo_numero into v.numero;
    insert into public.vendas_produtos (
      loja,numero,data_venda,cliente_id,cliente_nome,tabela_preco,subtotal,desconto,taxa_entrega,
      total,observacoes,status,vencimento,modalidade,endereco_entrega
    ) values (
      p_loja,v.numero,v.data_venda,v.cliente_id,v.cliente_nome,v.tabela_preco,v.subtotal,
      v.desconto,v.taxa_entrega,v.total,v.observacoes,v.status,v.vencimento,v.modalidade,v.endereco_entrega
    ) returning * into v;
  else
    update public.vendas_produtos set
      data_venda=v.data_venda,cliente_id=v.cliente_id,cliente_nome=v.cliente_nome,tabela_preco=v.tabela_preco,
      subtotal=v.subtotal,desconto=v.desconto,taxa_entrega=v.taxa_entrega,total=v.total,
      observacoes=v.observacoes,status=v.status,vencimento=v.vencimento,modalidade=v.modalidade,
      endereco_entrega=v.endereco_entrega
    where loja=p_loja and id=anterior.id returning * into v;
    delete from public.vendas_produtos_itens as salvo
      where salvo.venda_id=anterior.id and not exists (select from unnest(itens) x where x.id=salvo.id);
  end if;

  insert into public.vendas_produtos_itens (
    id,venda_id,produto_id,codigo,descricao,unidade_comercial,quantidade,custo_unitario,
    preco_padrao,preco_unitario,total,ordem
  )
  select x.id,v.id,x.produto_id,x.codigo,x.descricao,coalesce(x.unidade_comercial,'UN'),
         x.quantidade,x.custo_unitario,x.preco_padrao,x.preco_unitario,x.total,x.ordem
    from unnest(itens) x
  on conflict(id) do update set
    produto_id=excluded.produto_id,codigo=excluded.codigo,descricao=excluded.descricao,
    unidade_comercial=excluded.unidade_comercial,quantidade=excluded.quantidade,
    custo_unitario=excluded.custo_unitario,preco_padrao=excluded.preco_padrao,
    preco_unitario=excluded.preco_unitario,total=excluded.total,ordem=excluded.ordem;
  return v;
end $$;

create or replace function public.gc_pagamento(
  p_loja text, p_venda_id uuid, p_atualizado_em timestamptz, p_pagamento jsonb, p_excluir boolean
) returns public.vendas_produtos language plpgsql security invoker set search_path = '' as $$
declare
  v public.vendas_produtos;
  p public.pagamentos_vendas;
begin
  v := public.gc_bloquear_venda(p_loja,p_venda_id,p_atualizado_em);
  if v.status not in ('pendente','finalizada') then
    raise exception 'Confirme a venda antes de registrar pagamentos.';
  end if;
  p := jsonb_populate_record(null::public.pagamentos_vendas,p_pagamento);
  if (p.loja is not null and p.loja<>p_loja)
     or (p.venda_id is not null and p.venda_id<>p_venda_id) then
    raise exception 'O pagamento não corresponde à venda desta loja.';
  end if;
  if p_excluir then
    delete from public.pagamentos_vendas where loja=p_loja and venda_id=v.id and id=p.id;
    if not found then raise exception 'Pagamento não encontrado nesta venda.'; end if;
  else
    p.forma := btrim(p.forma);
    p.observacao := nullif(btrim(p.observacao),'');
    if p.data is null or p.valor is null or p.valor <= 0 or p.valor >= 'Infinity'::numeric
       or (p_pagamento->>'valor')::numeric <> p.valor or coalesce(p.forma,'')='' then
      raise exception 'Informe a data, uma forma de pagamento e um valor positivo com até duas casas decimais.';
    end if;
    if p.id is null then
      insert into public.pagamentos_vendas (loja,venda_id,data,valor,forma,observacao)
        values (p_loja,v.id,p.data,p.valor,p.forma,p.observacao);
    else
      update public.pagamentos_vendas set data=p.data,valor=p.valor,forma=p.forma,observacao=p.observacao
        where loja=p_loja and venda_id=v.id and id=p.id;
      if not found then raise exception 'Pagamento não encontrado nesta venda.'; end if;
    end if;
  end if;
  select * into v from public.vendas_produtos where loja=p_loja and id=p_venda_id;
  return v;
exception when unique_violation then
  raise exception 'Pagamento já registrado. Diferencie parcelas iguais pela observação.';
end $$;

create or replace function public.gc_status(
  p_loja text, p_venda_id uuid, p_atualizado_em timestamptz, p_status text
) returns public.vendas_produtos language plpgsql security invoker set search_path = '' as $$
declare v public.vendas_produtos;
begin
  v := public.gc_bloquear_venda(p_loja,p_venda_id,p_atualizado_em);
  if p_status is null or p_status not in ('cotacao','pendente','finalizada','cancelada') then
    raise exception 'Situação da venda inválida.';
  end if;
  update public.vendas_produtos set status=p_status
    where loja=p_loja and id=p_venda_id returning * into v;
  if p_status='finalizada' and v.status<>'finalizada' then
    raise exception 'Registre a quitação antes de finalizar a venda.';
  end if;
  if p_status='pendente' and v.status='finalizada' and v.total>0 then
    raise exception 'Venda já quitada. Corrija os pagamentos antes de reabrir.';
  end if;
  return v;
end $$;

create or replace function public.gc_excluir_venda(
  p_loja text, p_venda_id uuid, p_atualizado_em timestamptz
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform public.gc_bloquear_venda(p_loja,p_venda_id,p_atualizado_em);
  delete from public.vendas_produtos where loja=p_loja and id=p_venda_id;
  if not found then raise exception 'Não foi possível excluir esta venda.'; end if;
end $$;

revoke all on function public.gc_fixar_loja(), public.gc_validar_item(),
  public.gc_reconciliar_venda(), public.gc_reconciliar_pagamento()
  from public,anon,authenticated;
revoke all on function public.gc_bloquear_venda(text,uuid,timestamptz),
  public.gc_salvar_venda(text,jsonb,jsonb), public.gc_pagamento(text,uuid,timestamptz,jsonb,boolean),
  public.gc_status(text,uuid,timestamptz,text), public.gc_excluir_venda(text,uuid,timestamptz)
  from public,anon;
grant execute on function public.gc_bloquear_venda(text,uuid,timestamptz),
  public.gc_salvar_venda(text,jsonb,jsonb), public.gc_pagamento(text,uuid,timestamptz,jsonb,boolean),
  public.gc_status(text,uuid,timestamptz,text), public.gc_excluir_venda(text,uuid,timestamptz)
  to authenticated;
notify pgrst, 'reload schema';
commit;

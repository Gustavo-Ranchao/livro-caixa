-- Ranchão Bebidas 1.2.85 | Markup editável por tabela de preços.
-- Pré-requisito: 20261213230952_gestao_comercial.sql. Uma transação, reexecutável.
-- O markup incide sobre o custo unitário: preço = round(custo * (1 + markup/100), 2).
-- A migração só cria a configuração. Nenhum preço muda até a próxima importação
-- de estoque ou até um recálculo pedido na tela Tabelas de preços.
begin;
set local lock_timeout = '10s';
set local search_path = pg_catalog, public;

-- Sem markup (nulo) a tabela continua manual. A tabela Padrão nunca tem markup,
-- porque guarda o preço importado da planilha.
do $$
begin
  if not exists (select from information_schema.columns where table_schema='public'
                 and table_name='tabelas_vendas' and column_name='markup') then
    alter table public.tabelas_vendas
      add column markup numeric(7,2),
      add constraint tabelas_vendas_markup_check
        check (markup is null or (markup >= 0 and markup <= 1000)),
      add constraint tabelas_vendas_markup_padrao_check
        check (chave <> 'padrao' or markup is null);
    -- Valores iniciais aplicados só na criação da coluna. Cada loja guarda os seus.
    update public.tabelas_vendas set markup = case chave
        when 'especial' then 8 when 'atacado' then 25 when 'revenda' then 14 end
      where chave in ('especial','atacado','revenda');
  end if;
end $$;

-- Recalcula uma tabela (ou todas as que têm markup) de uma loja a partir do custo.
-- Produtos sem custo mantêm o preço atual. O preço padrão e os vínculos dos
-- clientes não são alterados. Usa a RLS do chamador.
create or replace function public.gc_recalcular_precos(p_loja text, p_chave text default null)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  t record;
  alterados integer := 0;
  n integer;
begin
  if p_loja is null or p_loja not in ('loja1','loja2') then
    raise exception 'Loja inválida.';
  end if;
  if p_chave = 'padrao' then
    raise exception 'A tabela Padrão usa o preço importado e não tem markup.';
  end if;
  for t in select chave, markup from public.tabelas_vendas
           where loja = p_loja and markup is not null and chave <> 'padrao'
             and (p_chave is null or chave = p_chave) loop
    if t.chave in ('atacado','revenda','especial') then
      execute format(
        'update public.produtos_estoque set %1$I = round(custo_unitario * (1 + $2 / 100), 2)
           where loja = $1 and custo_unitario > 0 and custo_unitario < ''Infinity''::numeric
             and %1$I is distinct from round(custo_unitario * (1 + $2 / 100), 2)',
        'preco_' || t.chave) using p_loja, t.markup;
      get diagnostics n = row_count;
    else
      insert into public.precos_vendas as pv (loja, tabela_preco, produto_id, preco)
        select p_loja, t.chave, p.id, round(p.custo_unitario * (1 + t.markup / 100), 2)
          from public.produtos_estoque p
         where p.loja = p_loja and p.custo_unitario > 0 and p.custo_unitario < 'Infinity'::numeric
      on conflict (loja, tabela_preco, produto_id) do update set preco = excluded.preco
        where pv.preco is distinct from excluded.preco;
      get diagnostics n = row_count;
    end if;
    alterados := alterados + n;
  end loop;
  return alterados;
end $$;
revoke all on function public.gc_recalcular_precos(text,text) from public, anon;
grant execute on function public.gc_recalcular_precos(text,text) to authenticated;

-- Ao criar uma tabela com markup ou alterar o percentual, os preços da tabela
-- são recalculados na mesma transação, inclusive por gravações diretas na API.
create or replace function public.gc_markup_alterado() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.markup is not null and (tg_op = 'INSERT' or new.markup is distinct from old.markup) then
    perform public.gc_recalcular_precos(new.loja, new.chave);
  end if;
  return null;
end $$;
revoke all on function public.gc_markup_alterado() from public, anon, authenticated;
drop trigger if exists gc_markup_alterado on public.tabelas_vendas;
create trigger gc_markup_alterado after insert or update of markup on public.tabelas_vendas
  for each row execute function public.gc_markup_alterado();

notify pgrst, 'reload schema';
commit;

-- Ranchão Bebidas 1.2.92 | Controle de camisetas entregues aos colaboradores.
-- Cria duas tabelas novas. Nenhum registro existente é alterado. Reexecutável.
begin;
set local lock_timeout = '10s';

create table if not exists public.uniformes_entregas (
  id uuid primary key default gen_random_uuid(),
  termo_id uuid not null,
  loja text not null check (loja in ('loja1','loja2')),
  -- "restrict": não deixa apagar um colaborador que tem camisetas registradas.
  funcionario_id uuid not null references public.bh_funcionarios(id) on delete restrict,
  modelo text not null check (modelo in ('manga_longa','gola_redonda')),
  tamanho text,
  quantidade integer not null check (quantidade > 0),
  valor_unitario numeric(10,2) not null check (valor_unitario >= 0),
  data_entrega date not null,
  responsavel text,
  observacao text,
  criado_em timestamptz not null default now()
);
create index if not exists uniformes_entregas_funcionario_idx on public.uniformes_entregas(funcionario_id);

-- Cada baixa tira peças de uma entrega: devolvida, sem cobrança ou descontada no acerto.
create table if not exists public.uniformes_baixas (
  id uuid primary key default gen_random_uuid(),
  entrega_id uuid not null references public.uniformes_entregas(id) on delete restrict,
  loja text,
  tipo text not null check (tipo in ('devolucao','sem_cobranca','desconto')),
  quantidade integer not null check (quantidade > 0),
  data_baixa date not null,
  observacao text,
  criado_em timestamptz not null default now()
);
create index if not exists uniformes_baixas_entrega_idx on public.uniformes_baixas(entrega_id);

create or replace function public.uniformes_validar_baixa() returns trigger
language plpgsql set search_path = '' as $$
declare
  entrega public.uniformes_entregas%rowtype;
  baixadas integer;
begin
  select * into entrega from public.uniformes_entregas where id = new.entrega_id for update;
  if not found then raise exception 'Entrega de uniforme não encontrada.'; end if;
  select coalesce(sum(quantidade), 0) into baixadas from public.uniformes_baixas
  where entrega_id = new.entrega_id and id <> new.id;
  if baixadas + new.quantidade > entrega.quantidade then
    raise exception 'A quantidade é maior que as camisetas pendentes desta entrega.';
  end if;
  if new.data_baixa < entrega.data_entrega then
    raise exception 'A data não pode ser anterior à entrega.';
  end if;
  new.loja := entrega.loja;
  return new;
end $$;
drop trigger if exists uniformes_validar_baixa on public.uniformes_baixas;
create trigger uniformes_validar_baixa before insert or update on public.uniformes_baixas
  for each row execute function public.uniformes_validar_baixa();

-- Reutiliza a regra do proprietário já usada em bh_funcionarios e o histórico de alterações.
do $$
declare
  regra record;
  tabela text;
begin
  select qual, with_check into regra from pg_policies
  where schemaname='public' and tablename='bh_funcionarios' and policyname='erp_owner_only'
    and cmd='ALL' and roles=array['authenticated']::name[];
  if not found or regra.qual is null or regra.with_check is null
     or regra.qual not like '%auth.%' or regra.with_check not like '%auth.%' then
    raise exception 'A política erp_owner_only de bh_funcionarios não corresponde ao ERP. Revise a segurança antes de migrar.';
  end if;
  foreach tabela in array array['uniformes_entregas','uniformes_baixas'] loop
    execute format('alter table public.%I enable row level security', tabela);
    execute format('revoke all on public.%I from public, anon, authenticated', tabela);
    execute format('grant select,insert,update,delete on public.%I to authenticated', tabela);
    execute format('drop policy if exists erp_owner_only on public.%I', tabela);
    execute format('create policy erp_owner_only on public.%I for all to authenticated using (%s) with check (%s)',
                   tabela, regra.qual, regra.with_check);
    execute format('drop trigger if exists trg_historico_alteracoes on public.%I', tabela);
    execute format('create trigger trg_historico_alteracoes after insert or delete or update on public.%I
                    for each row execute function public.registrar_historico_alteracao()', tabela);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';

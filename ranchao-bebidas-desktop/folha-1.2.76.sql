begin;
create table if not exists public.folhas_gerenciais (
 usuario_id uuid not null default auth.uid(),
 loja text not null check (loja in ('loja1','loja2')),
 mes text not null check (mes ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 linhas jsonb not null default '[]'::jsonb check (jsonb_typeof(linhas)='array'),
 fechada boolean not null default false,
 primary key(usuario_id,loja,mes)
);
alter table public.folhas_gerenciais enable row level security;
revoke all on public.folhas_gerenciais from anon;
grant select,insert,update,delete on public.folhas_gerenciais to authenticated;
drop policy if exists folha_propria on public.folhas_gerenciais;
create policy folha_propria on public.folhas_gerenciais for all to authenticated using (usuario_id=(select auth.uid())) with check (usuario_id=(select auth.uid()));
commit;

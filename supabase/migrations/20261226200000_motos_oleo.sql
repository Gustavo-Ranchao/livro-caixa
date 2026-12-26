-- Ranchão Bebidas 1.2.94 | Quilometragem e troca de óleo das motos.
-- Cria quatro tabelas, uma visão, funções e um local privado para as fotos.
-- Nenhum registro existente é alterado. Reexecutável.
begin;
set local lock_timeout = '10s';

create table if not exists public.motos (
  id uuid primary key default gen_random_uuid(),
  loja text not null check (loja in ('loja1','loja2')),
  modelo text not null check (btrim(modelo) <> ''),
  placa text,
  intervalo_km integer not null default 1000 check (intervalo_km between 100 and 20000),
  avisar_km integer not null default 200 check (avisar_km >= 0),
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  check (avisar_km < intervalo_km)
);

-- Quem roda em cada moto. Dois ou mais podem dividir a mesma (escala 12x36), mas cada
-- entregador fica em uma moto por vez. Moto sem ninguém aqui é só de freelancer.
create table if not exists public.motos_entregadores (
  id uuid primary key default gen_random_uuid(),
  moto_id uuid not null references public.motos(id) on delete cascade,
  funcionario_id uuid not null unique references public.bh_funcionarios(id) on delete restrict,
  loja text,
  criado_em timestamptz not null default now()
);
create index if not exists motos_entregadores_moto_idx on public.motos_entregadores(moto_id);

create table if not exists public.motos_leituras (
  id uuid primary key default gen_random_uuid(),
  moto_id uuid not null references public.motos(id) on delete restrict,
  loja text,
  funcionario_id uuid references public.bh_funcionarios(id) on delete restrict,
  freelancer text, -- nome de quem rodou, quando não é colaborador
  tipo text not null check (tipo in ('km','troca')),
  origem text not null default 'loja' check (origem in ('loja','entregador','cadastro')),
  data date not null,
  km integer not null check (km between 0 and 999999),
  foto_caminho text,
  criado_em timestamptz not null default now(),
  -- Toda troca exige foto do painel. Só a última troca antes do cadastro fica sem.
  constraint motos_quem_rodou check (funcionario_id is null or freelancer is null),
  constraint motos_troca_com_foto check (tipo <> 'troca' or origem = 'cadastro' or foto_caminho is not null)
);
create index if not exists motos_leituras_moto_idx on public.motos_leituras(moto_id, data desc, km desc);
-- Uma quilometragem por entregador e por dia: informar de novo corrige a própria anterior,
-- nunca a do colega que divide a moto.
create unique index if not exists motos_leituras_dia_idx on public.motos_leituras(moto_id, data, funcionario_id) where tipo = 'km' and origem = 'entregador';

-- Link e senha do entregador. Só o banco vê os resumos da senha e da sessão.
create table if not exists public.motos_acessos (
  funcionario_id uuid primary key references public.bh_funcionarios(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  senha_hash text,
  senha_criada_em timestamptz,
  sessao_hash text unique,
  sessao_expira timestamptz,
  tentativas integer not null default 0,
  bloqueado_ate timestamptz,
  criado_em timestamptz not null default now()
);

create or replace function public.motos_validar_leitura() returns trigger
language plpgsql set search_path = '' as $$
declare
  moto public.motos%rowtype;
  limite integer;
begin
  select * into moto from public.motos where id = new.moto_id for update;
  if not found then raise exception 'Moto não encontrada.'; end if;
  if new.data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data não pode ser no futuro.';
  end if;
  select max(km) into limite from public.motos_leituras
  where moto_id = new.moto_id and id <> new.id and data < new.data;
  if new.km < limite then
    raise exception 'A quilometragem não pode ser menor que a já registrada antes (% km).', limite;
  end if;
  select min(km) into limite from public.motos_leituras
  where moto_id = new.moto_id and id <> new.id and data > new.data;
  if new.km > limite then
    raise exception 'A quilometragem não pode ser maior que a registrada depois dessa data (% km).', limite;
  end if;
  new.loja := moto.loja;
  return new;
end $$;
drop trigger if exists motos_validar_leitura on public.motos_leituras;
create trigger motos_validar_leitura before insert or update on public.motos_leituras
  for each row execute function public.motos_validar_leitura();

-- Situação de cada moto. É a mesma conta para o sistema e para a tela do entregador.
create or replace view public.motos_situacao with (security_invoker = true) as
select c.*, case when c.falta_km is null then 'sem_troca' when c.falta_km <= 0 then 'vencida'
  when c.falta_km <= c.avisar_km then 'proxima' else 'ok' end as situacao
from (
  select m.id, m.loja, coalesce(e.nomes, 'Freelancer') as entregador, coalesce(e.lista, '[]'::jsonb) as entregadores,
    m.modelo, m.placa, m.intervalo_km, m.avisar_km, m.ativa,
    u.km as km_atual, u.data as data_km, u.quem as quem_km, t.km as km_troca, t.data as data_troca,
    t.km + m.intervalo_km as proxima_troca, t.km + m.intervalo_km - u.km as falta_km
  from public.motos m
  left join lateral (select string_agg(f.nome, ', ' order by f.nome) as nomes,
      jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'ativo', f.ativo is not false) order by f.nome) as lista
    from public.motos_entregadores me join public.bh_funcionarios f on f.id = me.funcionario_id
    where me.moto_id = m.id) e on true
  left join lateral (select l.km, l.data, coalesce(l.freelancer, f.nome) as quem
    from public.motos_leituras l left join public.bh_funcionarios f on f.id = l.funcionario_id
    where l.moto_id = m.id order by l.data desc, l.km desc, l.criado_em desc limit 1) u on true
  left join lateral (select km, data from public.motos_leituras where moto_id = m.id and tipo = 'troca'
    order by data desc, km desc limit 1) t on true
) c;

-- Grava a moto e quem roda nela, tudo ou nada. Na moto nova (p_id vazio), grava também a
-- última troca e a quilometragem de hoje. Moto fora de uso libera os entregadores.
create or replace function public.motos_salvar(
  p_id uuid, p_loja text, p_entregadores uuid[], p_modelo text, p_placa text, p_intervalo integer, p_avisar integer,
  p_ativa boolean default true, p_km_troca integer default null, p_data_troca date default null, p_km_atual integer default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  moto uuid := p_id;
  lista uuid[] := case when p_ativa then coalesce(p_entregadores, '{}') else '{}' end;
  ocupado record;
begin
  if p_id is null then
    if p_km_atual < p_km_troca then
      raise exception 'A quilometragem atual não pode ser menor que a da última troca.';
    end if;
    insert into public.motos (loja, modelo, placa, intervalo_km, avisar_km)
    values (p_loja, p_modelo, nullif(btrim(p_placa), ''), p_intervalo, p_avisar) returning id into moto;
    insert into public.motos_leituras (moto_id, tipo, origem, data, km) values
      (moto, 'troca', 'cadastro', p_data_troca, p_km_troca),
      (moto, 'km', 'cadastro', (now() at time zone 'America/Sao_Paulo')::date, p_km_atual);
  else
    update public.motos set modelo = p_modelo, placa = nullif(btrim(p_placa), ''), intervalo_km = p_intervalo,
      avisar_km = p_avisar, ativa = p_ativa where id = p_id;
    if not found then raise exception 'Moto não encontrada.'; end if;
  end if;
  select f.nome, m.modelo into ocupado from public.motos_entregadores me
    join public.motos m on m.id = me.moto_id join public.bh_funcionarios f on f.id = me.funcionario_id
  where me.funcionario_id = any(lista) and me.moto_id <> moto limit 1;
  if found then
    raise exception '% já está na moto %. Tire dessa moto antes de colocar em outra.', ocupado.nome, ocupado.modelo;
  end if;
  delete from public.motos_entregadores where moto_id = moto and funcionario_id <> all(lista);
  insert into public.motos_entregadores (moto_id, funcionario_id, loja)
  select moto, x, p_loja from unnest(lista) x on conflict (funcionario_id) do nothing;
  return moto;
end $$;

/* ---------- Acesso do entregador: só a função "entregador-moto" chama o que segue ---------- */

create or replace function public.motos_acesso_link(p_token uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('nome', f.nome, 'tem_senha', a.senha_hash is not null)
  from public.motos_acessos a join public.bh_funcionarios f on f.id = a.funcionario_id
  where a.token = p_token and f.ativo is not false
$$;

-- Abre uma sessão nova, que encerra a anterior.
create or replace function public.motos_acesso_abrir(p_funcionario uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare sessao text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  update public.motos_acessos set tentativas = 0, bloqueado_ate = null, sessao_expira = now() + interval '180 days',
    sessao_hash = encode(extensions.digest(sessao, 'sha256'), 'hex')
  where funcionario_id = p_funcionario;
  return jsonb_build_object('sessao', sessao);
end $$;

-- Primeiro acesso: só quem recebeu o link cria a senha, porque o CPF sozinho não é segredo.
create or replace function public.motos_acesso_criar(p_token uuid, p_cpf text, p_senha text) returns jsonb
language plpgsql set search_path = '' as $$
declare acesso record;
begin
  select a.funcionario_id, a.senha_hash, regexp_replace(f.cpf, '\D', '', 'g') as cpf into acesso
  from public.motos_acessos a join public.bh_funcionarios f on f.id = a.funcionario_id
  where a.token = p_token and f.ativo is not false for update of a;
  if not found then return jsonb_build_object('erro', 'Este link não vale mais. Peça um novo na loja.'); end if;
  if acesso.senha_hash is not null then
    return jsonb_build_object('erro', 'Este link já foi usado. Entre com o seu CPF e a sua senha.');
  end if;
  if acesso.cpf is distinct from p_cpf then
    return jsonb_build_object('erro', 'O CPF não é o mesmo do cadastro da loja. Confira ou fale com a loja.');
  end if;
  if length(coalesce(p_senha, '')) < 6 or octet_length(p_senha) > 72 then
    return jsonb_build_object('erro', 'A senha precisa ter pelo menos 6 letras ou números.');
  end if;
  update public.motos_acessos set senha_hash = extensions.crypt(p_senha, extensions.gen_salt('bf', 10)),
    senha_criada_em = now() where funcionario_id = acesso.funcionario_id;
  return public.motos_acesso_abrir(acesso.funcionario_id);
end $$;

-- A resposta de erro é sempre igual, para não revelar quais CPFs têm acesso.
create or replace function public.motos_acesso_entrar(p_cpf text, p_senha text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  acesso public.motos_acessos%rowtype;
  confere boolean;
begin
  select a.* into acesso from public.motos_acessos a join public.bh_funcionarios f on f.id = a.funcionario_id
  where regexp_replace(f.cpf, '\D', '', 'g') = p_cpf and f.ativo is not false and a.senha_hash is not null
  order by a.criado_em desc limit 1 for update of a;
  -- Sem cadastro, faz a mesma conta para a resposta levar o mesmo tempo.
  confere := extensions.crypt(coalesce(p_senha, ''), coalesce(acesso.senha_hash, extensions.gen_salt('bf', 10))) = acesso.senha_hash;
  if confere and coalesce(acesso.bloqueado_ate, '-infinity') <= now() then
    return public.motos_acesso_abrir(acesso.funcionario_id);
  end if;
  if not confere and coalesce(acesso.bloqueado_ate, '-infinity') <= now() then
    update public.motos_acessos set
      tentativas = case when tentativas >= 4 then 0 else tentativas + 1 end,
      bloqueado_ate = case when tentativas >= 4 then now() + interval '15 minutes' end
    where funcionario_id = acesso.funcionario_id;
  end if;
  return jsonb_build_object('erro', 'CPF ou senha incorretos. Depois de 5 erros, é preciso esperar 15 minutos.');
end $$;

create or replace function public.motos_acesso_entregador(p_sessao text) returns uuid
language sql stable set search_path = '' as $$
  select a.funcionario_id from public.motos_acessos a join public.bh_funcionarios f on f.id = a.funcionario_id
  where a.sessao_hash = encode(extensions.digest(p_sessao, 'sha256'), 'hex')
    and a.sessao_expira > now() and f.ativo is not false
$$;

create or replace function public.motos_acesso_painel(p_sessao text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('nome', f.nome, 'hoje', (now() at time zone 'America/Sao_Paulo')::date, 'moto', (
    select jsonb_build_object('id', s.id, 'modelo', s.modelo, 'placa', s.placa, 'km_atual', s.km_atual, 'data_km', s.data_km, 'quem_km', s.quem_km,
      'km_troca', s.km_troca, 'data_troca', s.data_troca, 'proxima_troca', s.proxima_troca, 'falta_km', s.falta_km,
      'situacao', s.situacao, 'km_hoje', (select l.km from public.motos_leituras l where l.moto_id = s.id and l.tipo = 'km'
        and l.origem = 'entregador' and l.funcionario_id = f.id and l.data = (now() at time zone 'America/Sao_Paulo')::date))
    from public.motos_situacao s join public.motos_entregadores me on me.moto_id = s.id
    where me.funcionario_id = f.id and s.ativa))
  from public.bh_funcionarios f where f.id = public.motos_acesso_entregador(p_sessao)
$$;

create or replace function public.motos_acesso_registrar(
  p_sessao text, p_tipo text, p_km integer, p_data date default null, p_foto text default null
) returns jsonb language plpgsql set search_path = '' as $$
declare
  entregador uuid := public.motos_acesso_entregador(p_sessao);
  moto uuid;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if entregador is null then raise exception 'Entre de novo com o seu CPF e a sua senha.'; end if;
  select m.id into moto from public.motos m join public.motos_entregadores me on me.moto_id = m.id
  where me.funcionario_id = entregador and m.ativa;
  if not found then raise exception 'Nenhuma moto está cadastrada para você. Fale com a loja.'; end if;
  if p_tipo = 'km' then
    insert into public.motos_leituras (moto_id, funcionario_id, tipo, origem, data, km)
    values (moto, entregador, 'km', 'entregador', hoje, p_km)
    on conflict (moto_id, data, funcionario_id) where tipo = 'km' and origem = 'entregador'
    do update set km = excluded.km, criado_em = now();
  elsif p_tipo = 'troca' then
    if p_foto is null then raise exception 'Tire a foto do painel da moto.'; end if;
    insert into public.motos_leituras (moto_id, funcionario_id, tipo, origem, data, km, foto_caminho)
    values (moto, entregador, 'troca', 'entregador', coalesce(p_data, hoje), p_km, p_foto);
  else
    raise exception 'Registro inválido.';
  end if;
  return public.motos_acesso_painel(p_sessao);
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('motos-painel', 'motos-painel', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Reutiliza a regra do proprietário já usada em bh_funcionarios e o histórico de alterações.
do $$
declare
  regra record;
  tabela text;
  funcao text;
begin
  select qual, with_check into regra from pg_policies
  where schemaname='public' and tablename='bh_funcionarios' and policyname='erp_owner_only'
    and cmd='ALL' and roles=array['authenticated']::name[];
  if not found or regra.qual is null or regra.with_check is null
     or regra.qual not like '%auth.%' or regra.with_check not like '%auth.%' then
    raise exception 'A política erp_owner_only de bh_funcionarios não corresponde ao ERP. Revise a segurança antes de migrar.';
  end if;
  foreach tabela in array array['motos','motos_entregadores','motos_leituras','motos_acessos'] loop
    execute format('alter table public.%I enable row level security', tabela);
    execute format('revoke all on public.%I from public, anon, authenticated', tabela);
    execute format('grant select,insert,update,delete on public.%I to service_role', tabela);
    execute format('drop policy if exists erp_owner_only on public.%I', tabela);
    execute format('create policy erp_owner_only on public.%I for all to authenticated using (%s) with check (%s)',
                   tabela, regra.qual, regra.with_check);
  end loop;
  foreach tabela in array array['motos','motos_entregadores','motos_leituras'] loop
    execute format('grant select,insert,update,delete on public.%I to authenticated', tabela);
    execute format('drop trigger if exists trg_historico_alteracoes on public.%I', tabela);
    execute format('create trigger trg_historico_alteracoes after insert or delete or update on public.%I
                    for each row execute function public.registrar_historico_alteracao()', tabela);
  end loop;
  -- O sistema enxerga o link e se a senha já existe, nunca os resumos guardados.
  grant select (funcionario_id, token, senha_criada_em), insert (funcionario_id), delete
    on public.motos_acessos to authenticated;
  revoke all on public.motos_situacao from public, anon, authenticated;
  grant select on public.motos_situacao to authenticated, service_role;

  foreach funcao in array array['motos_acesso_link(uuid)','motos_acesso_abrir(uuid)','motos_acesso_criar(uuid,text,text)',
    'motos_acesso_entrar(text,text)','motos_acesso_entregador(text)',
    'motos_acesso_painel(text)','motos_acesso_registrar(text,text,integer,date,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', funcao);
    execute format('grant execute on function public.%s to service_role', funcao);
  end loop;
  revoke all on function public.motos_salvar(uuid,text,uuid[],text,text,integer,integer,boolean,integer,date,integer) from public, anon;
  grant execute on function public.motos_salvar(uuid,text,uuid[],text,text,integer,integer,boolean,integer,date,integer) to authenticated;
end $$;

commit;
notify pgrst, 'reload schema';

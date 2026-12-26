// Testes isolados da migração 1.2.94. Instale @electric-sql/pglite@0.6.3 só no ambiente de testes.
// Não lê configurações do ERP, não aceita URL de conexão e não acessa a rede.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const sql = readFileSync(new URL('../supabase/migrations/20261226200000_motos_oleo.sql', import.meta.url), 'utf8');
const db = new PGlite({ extensions: { pgcrypto } });
const um = async (texto, valores) => (await db.query(texto, valores)).rows[0];
const papel = async (nome, email = '') => db.exec(`reset role; set app.email = '${email}'; set role ${nome};`);
const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b';
const dia = async n => (await um(`select ((now() at time zone 'America/Sao_Paulo')::date + ${n})::text d`)).d;

await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema extensions; create extension pgcrypto schema extensions;
  grant usage on schema extensions to service_role;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create schema auth;
  create function auth.jwt() returns jsonb language sql stable as
    $$select jsonb_build_object('email', current_setting('app.email', true))$$;
  grant usage on schema auth to authenticated;
  create table bh_funcionarios (id uuid primary key, loja text, nome text, cpf text, ativo boolean default true);
  insert into bh_funcionarios values ('${A}', 'loja1', 'ANA', '111.222.333-44'), ('${B}', 'loja1', 'BIA', null);
  grant select, update, delete on bh_funcionarios to authenticated, service_role;
  create table historico (tabela text, acao text);
  create function registrar_historico_alteracao() returns trigger language plpgsql security definer as
    $$begin insert into public.historico values (tg_table_name, tg_op); return coalesce(new, old); end$$;
`);
await assert.rejects(db.exec(sql), /erp_owner_only/); // sem proteção, falha fechada
await db.exec('rollback');
await db.exec(`
  alter table bh_funcionarios enable row level security;
  create policy erp_owner_only on bh_funcionarios for all to authenticated
    using ((auth.jwt() ->> 'email') = 'dono') with check ((auth.jwt() ->> 'email') = 'dono');
`);
await db.exec(sql);
await db.exec(sql); // reexecutável

// Cadastro pelo dono
await papel('authenticated', 'dono');
const cadastrar = (quem, troca, atual, data) => um('select motos_salvar(null,$1,$2,$3,$4,1000,200,true,$5,$6,$7) id',
  ['loja1', quem ? [quem] : [], 'CG 160', ' ', troca, data, atual]);
await assert.rejects(cadastrar(A, 9000, 8000, await dia(-10)), /menor que a da última troca/);
assert.equal((await um('select count(*)::int n from motos')).n, 0);
const moto = (await cadastrar(A, 9000, 9700, await dia(-10))).id;
await assert.rejects(cadastrar(A, 1, 2, await dia(-1)), /ANA já está na moto CG 160/);
assert.equal((await um('select count(*)::int n from motos')).n, 1);
const situacao = () => um('select situacao, falta_km, km_atual, placa from motos_situacao where id=$1', [moto]);
assert.deepEqual(await situacao(), { situacao: 'ok', falta_km: 300, km_atual: 9700, placa: null });

// O dono enxerga o link, nunca a senha
await db.query('insert into motos_acessos (funcionario_id) values ($1)', [A]);
const token = (await um('select token from motos_acessos')).token;
await assert.rejects(db.query('select senha_hash from motos_acessos'), /permission denied/);
await assert.rejects(db.query("update motos_acessos set senha_hash='x'"), /permission denied/);
await assert.rejects(um('select motos_acesso_entrar($1,$2)', ['1', 'segredo1']), /permission denied/);

// Primeiro acesso pelo link; depois, CPF e senha
await papel('service_role');
const CPF = '11122233344';
const criar = async (senha, cpf = CPF, t = token) => (await um('select motos_acesso_criar($1,$2,$3) r', [t, cpf, senha])).r;
const entrar = async (senha, cpf = CPF) => (await um('select motos_acesso_entrar($1,$2) r', [cpf, senha])).r;
const recusado = /CPF ou senha incorretos/;
assert.deepEqual((await um('select motos_acesso_link($1) r', [token])).r, { nome: 'ANA', tem_senha: false });
assert.match((await entrar('segredo1')).erro, recusado); // sem senha criada, o CPF não abre nada
assert.match((await criar('123')).erro, /pelo menos 6/);
assert.match((await criar('segredo1', '99999999999')).erro, /não é o mesmo/);
assert.match((await criar('segredo1', CPF, B)).erro, /não vale mais/);
const antiga = (await criar('segredo1')).sessao;
assert.match(antiga, /^[0-9a-f]{64}$/);
assert.match((await criar('invasor1')).erro, /já foi usado/);
const sessao = (await entrar('segredo1')).sessao;
const painel = async s => (await um('select motos_acesso_painel($1) r', [s])).r ?? null;
assert.equal(await painel(antiga), null);
assert.equal((await painel(sessao)).moto.falta_km, 300);
assert.match((await entrar('segredo1', '99999999999')).erro, recusado);
for (let i = 0; i < 5; i++) assert.match((await entrar('errada')).erro, recusado);
assert.match((await entrar('segredo1')).erro, recusado); // bloqueado por 15 minutos
await db.exec("update motos_acessos set bloqueado_ate = now() - interval '1 second'");
const s = (await entrar('segredo1')).sessao;
assert.ok(s);

// Quilometragem e troca
const registrar = async (...p) => (await um('select motos_acesso_registrar($1,$2,$3,$4,$5) r', [...p, null, null, null].slice(0, 5))).r.moto;
assert.equal((await registrar(s, 'km', 9850)).situacao, 'proxima');
assert.equal((await registrar(s, 'km', 9800)).falta_km, 200); // corrige no mesmo dia
assert.equal((await registrar(s, 'km', 10000)).situacao, 'vencida');
await assert.rejects(registrar(s, 'km', 8000), /menor que a já registrada antes/);
await assert.rejects(registrar(s, 'troca', 10010), /foto do painel/);
await assert.rejects(registrar(s, 'troca', 10010, await dia(1), 'f.jpg'), /futuro/);
await assert.rejects(registrar(s, 'troca', 10010, await dia(-1), 'f.jpg'), /maior que a registrada depois/);
await assert.rejects(registrar('falsa', 'km', 10010), /Entre de novo/);
const depois = await registrar(s, 'troca', 10010, await dia(0), 'f.jpg');
assert.deepEqual([depois.situacao, depois.falta_km, depois.proxima_troca], ['ok', 1000, 11010]);

// Freelancer: moto sem colaborador e dia dividido com o entregador
await papel('authenticated', 'dono');
const livre = (await cadastrar(null, 5000, 5900, await dia(-3))).id;
await cadastrar(null, 1, 2, await dia(-3)); // pode haver mais de uma
assert.deepEqual(await um('select entregador, situacao from motos_situacao where id=$1', [livre]), { entregador: 'Freelancer', situacao: 'proxima' });
const loja = (m, km, quem, id = null) => um('insert into motos_leituras (moto_id,tipo,data,km,freelancer,funcionario_id) values ($1,$2,$3,$4,$5,$6) returning funcionario_id', [m, 'km', hoje, km, quem, id]);
const hoje = await dia(0);
assert.equal((await loja(livre, 5950, 'ZÉ')).funcionario_id, null);
assert.equal((await loja(moto, 10060, 'ZÉ')).funcionario_id, null);
assert.equal((await loja(moto, 10070, null, A)).funcionario_id, A);
assert.equal((await situacao()).km_atual, 10070);
await assert.rejects(um("insert into motos_leituras (moto_id,tipo,data,km) values ($1,'troca',$2,10070)", [moto, hoje]), /motos_troca_com_foto/);
await papel('service_role');
assert.equal((await painel(s)).moto.km_hoje, 10000);
assert.equal((await registrar(s, 'km', 10080)).km_hoje, 10080);

// Dois entregadores na mesma moto (12x36): cada um com o próprio link e registro
await papel('authenticated', 'dono');
const salvar = (ids, ativa = true) => um('select motos_salvar($1,$2,$3,$4,$5,1000,200,$6)', [moto, 'loja1', ids, 'CG 160', '', ativa]);
await db.exec(`update bh_funcionarios set cpf='555.666.777-88' where id='${B}'`);
await salvar([A, B]);
await db.query('insert into motos_acessos (funcionario_id) values ($1)', [B]);
const tokenB = (await um('select token from motos_acessos where funcionario_id=$1', [B])).token;
assert.notEqual(tokenB, token);
await papel('service_role');
assert.match((await criar('segredo2', CPF, tokenB)).erro, /não é o mesmo/); // CPF de um não serve no link do outro
const sb = (await criar('segredo2', '55566677788', tokenB)).sessao;
assert.equal((await painel(sb)).moto.id, moto);
assert.equal((await painel(sb)).moto.km_hoje, null);
assert.equal((await registrar(sb, 'km', 10095)).quem_km, 'BIA');
assert.equal((await painel(s)).moto.km_hoje, 10080); // o registro da colega não troca o da ANA
assert.deepEqual((await db.query("select f.nome, l.km from motos_leituras l join bh_funcionarios f on f.id=l.funcionario_id where l.origem='entregador' and l.tipo='km' order by km")).rows,
  [{ nome: 'ANA', km: 10080 }, { nome: 'BIA', km: 10095 }]);
await papel('authenticated', 'dono');
assert.equal((await um('select entregador from motos_situacao where id=$1', [moto])).entregador, 'ANA, BIA');
await salvar([A]);
await papel('service_role');
assert.equal((await painel(sb)).moto, null); // saiu da moto: não vê nem registra
await assert.rejects(registrar(sb, 'km', 10099), /Nenhuma moto/);
await papel('authenticated', 'dono');
await salvar([A], false); // fora de uso libera os entregadores
assert.equal((await um('select count(*)::int n from motos_entregadores')).n, 0);
await salvar([A]);
await papel('service_role');

// Desligamento corta o acesso; link novo derruba o antigo
await db.exec(`update bh_funcionarios set ativo=false where id='${A}'`);
assert.equal(await painel(s), null);
assert.match((await entrar('segredo1')).erro, recusado);
await db.exec(`update bh_funcionarios set ativo=true where id='${A}'`);
await papel('authenticated', 'dono');
await db.exec(`delete from motos_acessos; insert into motos_acessos (funcionario_id) values ('${A}')`);
await assert.rejects(db.exec(`delete from bh_funcionarios where id='${A}'`), /foreign key/);
await papel('service_role');
assert.equal(await painel(s), null);
assert.match((await entrar('segredo1')).erro, recusado);

// Outros usuários e anônimos ficam de fora
await papel('authenticated', 'intruso');
for (const t of ['motos', 'motos_entregadores', 'motos_leituras', 'motos_situacao']) assert.equal((await um(`select count(*)::int n from ${t}`)).n, 0);
assert.equal((await um('select count(token)::int n from motos_acessos')).n, 0);
await assert.rejects(cadastrar(B, 1, 2, await dia(-1)), /row-level security/);
await papel('anon');
for (const t of ['motos', 'motos_entregadores', 'motos_leituras', 'motos_situacao', 'motos_acessos']) await assert.rejects(db.query(`select 1 from ${t}`), /permission denied/);
await assert.rejects(um('select motos_acesso_link($1)', [token]), /permission denied/);
await db.exec('reset role');
assert.equal((await um("select count(*)::int n from historico where tabela='motos_acessos'")).n, 0);
assert.ok((await um("select count(*)::int n from historico where tabela='motos_leituras'")).n >= 5);
console.log('Migração 1.2.94 verificada: contas, senha, bloqueio, foto, histórico e acesso.');

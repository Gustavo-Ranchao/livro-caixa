// Testes isolados da migração 1.2.86. Instale @electric-sql/pglite@0.6.3 só no ambiente de testes.
// Não lê configurações do ERP, não aceita URL de conexão e não acessa a rede.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

const sql = readFileSync(new URL('../supabase/migrations/20261220210000_delivery_bairros_ibge.sql', import.meta.url), 'utf8');
const db = new PGlite();
const um = async texto => (await db.query(texto)).rows[0];
const dono = 'dono@exemplo.test', intruso = 'outro@exemplo.test';
const login = email => db.exec(`set role authenticated; set app.email = '${email}';`);

await db.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create function auth.jwt() returns jsonb language sql stable as
    $$select jsonb_build_object('email', current_setting('app.email', true))$$;
  grant usage on schema auth to authenticated;
  create table delivery_localizacoes (id serial primary key, loja text, endereco_chave text);
`);

// Sem a proteção de delivery_localizacoes, a migração falha fechada e não cria a tabela.
await assert.rejects(db.exec(sql), /erp_owner_only/);
await db.exec('rollback');
assert.equal((await um("select to_regclass('public.delivery_bairros_ibge') t")).t, null);

await db.exec(`
  alter table delivery_localizacoes enable row level security;
  create policy erp_owner_only on delivery_localizacoes for all to authenticated
    using ((auth.jwt() ->> 'email') = '${dono}') with check ((auth.jwt() ->> 'email') = '${dono}');
`);
await db.exec(sql);
await db.exec(sql); // reexecutável
const total = await um(`select count(*)::int n, count(*) filter (where loja='loja1')::int c,
  count(*) filter (where loja='loja2')::int i, sum(enderecos)::int e from delivery_bairros_ibge`);
assert.equal(total.n, 143);
assert.equal(total.c, 96);
assert.equal(total.i, 47);
assert.ok(total.e > 30000);
const centro = await um(`select bairro, enderecos, latitude from delivery_bairros_ibge where loja='loja1' and bairro_chave='CENTRO'`);
assert.equal(centro.bairro, 'Centro');
assert.ok(centro.enderecos > 5000 && centro.latitude < -18.7 && centro.latitude > -18.8);

// O dono só lê; outro usuário não vê nada; anônimo não tem acesso.
await login(dono);
assert.equal((await um('select count(*)::int n from delivery_bairros_ibge')).n, 143);
await assert.rejects(db.exec(`update delivery_bairros_ibge set enderecos = 0`), /permission denied/);
await login(intruso);
assert.equal((await um('select count(*)::int n from delivery_bairros_ibge')).n, 0);
await db.exec('reset role; set role anon;');
await assert.rejects(db.exec('select 1 from delivery_bairros_ibge'), /permission denied/);
await db.exec('reset role;');
console.log('Migração 1.2.86 verificada: 143 localidades, reexecutável, somente leitura e protegida.');

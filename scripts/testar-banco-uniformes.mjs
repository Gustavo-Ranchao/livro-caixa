// Testes isolados da migração 1.2.92. Instale @electric-sql/pglite@0.6.3 só no ambiente de testes.
// Não lê configurações do ERP, não aceita URL de conexão e não acessa a rede.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

const sql = readFileSync(new URL('../supabase/migrations/20261222210000_uniformes.sql', import.meta.url), 'utf8');
const db = new PGlite();
const um = async texto => (await db.query(texto)).rows[0];
const login = email => db.exec(`set role authenticated; set app.email = '${email}';`);
const A = '00000000-0000-0000-0000-00000000000a', E1 = '00000000-0000-0000-0000-0000000000e1';

await db.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create function auth.jwt() returns jsonb language sql stable as
    $$select jsonb_build_object('email', current_setting('app.email', true))$$;
  grant usage on schema auth to authenticated;
  create table bh_funcionarios (id uuid primary key, loja text, nome text);
  insert into bh_funcionarios values ('${A}', 'loja1', 'ANA');
  grant select, delete on bh_funcionarios to authenticated;
  create table historico (tabela text, acao text);
  create function registrar_historico_alteracao() returns trigger language plpgsql security definer as
    $$begin insert into public.historico values (tg_table_name, tg_op); return coalesce(new, old); end$$;
`);
await assert.rejects(db.exec(sql), /erp_owner_only/); // sem proteção, falha fechada
await db.exec('rollback');
assert.equal((await um("select to_regclass('public.uniformes_entregas') t")).t, null);
await db.exec(`
  alter table bh_funcionarios enable row level security;
  create policy erp_owner_only on bh_funcionarios for all to authenticated
    using ((auth.jwt() ->> 'email') = 'dono') with check ((auth.jwt() ->> 'email') = 'dono');
`);
await db.exec(sql);
await db.exec(sql); // reexecutável

await login('dono');
await db.exec(`insert into uniformes_entregas (id, termo_id, loja, funcionario_id, modelo, quantidade, valor_unitario, data_entrega)
  values ('${E1}', gen_random_uuid(), 'loja1', '${A}', 'manga_longa', 3, 65, '2026-12-01')`);
const baixa = (qtd, tipo = 'devolucao', data = '2026-12-10') =>
  db.exec(`insert into uniformes_baixas (entrega_id, tipo, quantidade, data_baixa) values ('${E1}', '${tipo}', ${qtd}, '${data}')`);
await baixa(2);
await assert.rejects(baixa(2), /maior que as camisetas pendentes/);
await assert.rejects(baixa(1, 'devolucao', '2026-11-30'), /anterior à entrega/);
await assert.rejects(baixa(1, 'outro'), /check constraint/);
await baixa(1, 'desconto');
assert.equal((await um('select sum(quantidade)::int n from uniformes_baixas')).n, 3);
assert.equal((await um('select loja from uniformes_baixas limit 1')).loja, 'loja1');
await assert.rejects(db.exec(`delete from bh_funcionarios where id='${A}'`), /foreign key/);
await assert.rejects(db.exec(`delete from uniformes_entregas`), /foreign key/);

await login('intruso');
assert.equal((await um('select count(*)::int n from uniformes_entregas')).n, 0);
await assert.rejects(db.exec(`insert into uniformes_entregas (termo_id, loja, funcionario_id, modelo, quantidade, valor_unitario, data_entrega)
  values (gen_random_uuid(), 'loja1', '${A}', 'manga_longa', 1, 65, '2026-12-01')`), /row-level security/);
await db.exec('reset role; set role anon;');
await assert.rejects(db.exec('select 1 from uniformes_baixas'), /permission denied/);
await db.exec('reset role;');
assert.equal((await um('select count(*)::int n from historico')).n, 3);
console.log('Migração 1.2.92 verificada: limites, vínculo, histórico e acesso.');

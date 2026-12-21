-- Ranchão Bebidas 1.2.90 | Férias no banco de horas.
-- Passa a aceitar o tipo de dia 'ferias'. Nenhum registro existente é alterado. Reexecutável.
begin;
set local lock_timeout = '10s';

alter table public.bh_registros drop constraint if exists bh_registros_tipo_dia_check;
alter table public.bh_registros add constraint bh_registros_tipo_dia_check
  check (tipo_dia in ('normal','falta_justificada','falta_injustificada','ferias'));

commit;

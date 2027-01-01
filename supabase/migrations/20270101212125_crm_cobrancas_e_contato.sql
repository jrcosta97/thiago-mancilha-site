begin;

alter table public.alunos add column primeiro_contato_em timestamptz;

-- O cursor é privado. O primeiro mês conhecido é o da implantação ou da
-- ativação. Uma mudança de contrato fecha o período anterior sob os termos
-- originais, inclusive quando ninguém abriu o painel por vários meses.
create schema crm_financeiro;
revoke all on schema crm_financeiro from public, anon, authenticated;
create table crm_financeiro.emissao (
  aluno_id uuid primary key references public.alunos(id) on delete cascade,
  proximo_mes date not null
);

-- Chamadores serializam pelo registro do aluno (migração, gatilho ou FOR UPDATE).
create function crm_financeiro.emitir(a public.alunos, ate date, preservar_pagamento_legado boolean default false)
returns integer language plpgsql set search_path = pg_catalog as $$
declare
  inicio date;
  gravadas integer;
begin
  if a.status <> 'ATIVO' or a.permuta or a.tenant_id is null or coalesce(a.mensalidade, 0) <= 0
      or a.dia_vencimento is null or a.dia_vencimento not between 1 and 31 then
    delete from crm_financeiro.emissao where aluno_id = a.id;
    return 0;
  end if;
  select proximo_mes into inicio from crm_financeiro.emissao where aluno_id = a.id;
  inicio := coalesce(inicio, ate);
  if inicio > ate then return 0; end if;

  insert into public.faturas (tenant_id, aluno_id, mes_referencia, valor, data_vencimento, status, observacao)
  select a.tenant_id, a.id, to_char(mes, 'MM/YYYY'), a.mensalidade,
    least(mes::date + (a.dia_vencimento - 1), (mes + interval '1 month - 1 day')::date),
    case when pago then 'PAID' else 'PENDING' end::public.fatura_status,
    case when pago then 'Quitação indicada no cadastro anterior. Valor previsto, sem recebimento conciliado.' end
  from generate_series(inicio::timestamp, ate::timestamp, interval '1 month') m(mes)
  cross join lateral (select preservar_pagamento_legado
    and date_trunc('month', a.ultimo_pagamento_data::timestamp) = mes
    and not exists (select 1 from public.faturas anterior where anterior.aluno_id = a.id
      and anterior.status = 'PAID'
      and timezone('America/Sao_Paulo', anterior.data_pagamento)::date = a.ultimo_pagamento_data)
    as pago) legado
  where not exists (
    select 1 from public.faturas f where f.aluno_id = a.id and (
      f.mes_referencia in (to_char(mes, 'MM/YYYY'), to_char(mes, 'YYYY-MM'))
      or (nullif(btrim(f.mes_referencia), '') is null and f.data_vencimento >= mes::date
        and f.data_vencimento < (mes + interval '1 month')::date)
    )
  )
  on conflict (aluno_id, mes_referencia) where mes_referencia is not null do nothing;
  get diagnostics gravadas = row_count;
  insert into crm_financeiro.emissao (aluno_id, proximo_mes) values (a.id, (ate + interval '1 month')::date)
    on conflict (aluno_id) do update set proximo_mes = excluded.proximo_mes;
  return gravadas;
end;
$$;

create function crm_financeiro.plano_alterado() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  mes date := date_trunc('month', timezone('America/Sao_Paulo', now()))::date;
begin
  if tg_op = 'UPDATE' then perform crm_financeiro.emitir(old, mes); end if;
  perform crm_financeiro.emitir(new, mes);
  return new;
end;
$$;
create trigger alunos_emitir_cobrancas after insert or update of status, permuta, mensalidade, dia_vencimento, tenant_id
on public.alunos for each row execute function crm_financeiro.plano_alterado();

-- Escritas na tabela ficam bloqueadas até a instalação e o primeiro lote
-- terminarem. Só aqui a data legada pode representar a quitação do mês.
do $$
declare
  a public.alunos;
  mes date := date_trunc('month', timezone('America/Sao_Paulo', now()))::date;
begin
  for a in select * from public.alunos where status = 'ATIVO' and not permuta loop
    perform crm_financeiro.emitir(a, mes, true);
  end loop;
end;
$$;

create function public.sync_monthly_invoices() returns integer
language plpgsql security definer set search_path = pg_catalog as $$
declare
  a public.alunos;
  mes date := date_trunc('month', timezone('America/Sao_Paulo', now()))::date;
  gravadas integer := 0;
begin
  if not public.is_crm_admin() then raise insufficient_privilege using message = 'Acesso administrativo necessário.'; end if;
  for a in select s.* from public.alunos s
      join crm_financeiro.emissao e on e.aluno_id = s.id and e.proximo_mes <= mes
      where s.tenant_id = public.get_user_tenant_id() order by s.id for update of s loop
    gravadas := gravadas + crm_financeiro.emitir(a, mes);
  end loop;
  return gravadas;
end;
$$;

create function public.record_invoice_payment(p_fatura_id uuid, p_data_pagamento date) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare
  a public.alunos;
  f public.faturas;
  ja_paga boolean;
  tenant uuid := public.get_user_tenant_id();
begin
  if not public.is_crm_admin() then raise insufficient_privilege using message = 'Acesso administrativo necessário.'; end if;
  if p_data_pagamento is null or not isfinite(p_data_pagamento)
      or p_data_pagamento > timezone('America/Sao_Paulo', now())::date then
    raise invalid_parameter_value using message = 'Informe uma data de pagamento até hoje.';
  end if;
  select s.* into a from public.alunos s join public.faturas i on i.aluno_id = s.id
    where i.id = p_fatura_id and i.tenant_id = tenant and s.tenant_id = tenant for update of s;
  if not found then raise no_data_found using message = 'Fatura não encontrada.'; end if;
  select * into strict f from public.faturas where id = p_fatura_id and aluno_id = a.id and tenant_id = tenant for update;
  ja_paga := f.status = 'PAID';
  if not ja_paga then
    if f.status not in ('PENDING', 'OVERDUE') then
      raise invalid_parameter_value using message = 'Esta fatura não está em aberto.';
    end if;
    update public.faturas set status = 'PAID',
      data_pagamento = (p_data_pagamento + time '12:00') at time zone 'America/Sao_Paulo',
      registrado_em = now(), registrado_por = auth.uid()
      where id = f.id returning * into f;
    update public.alunos set ultimo_pagamento_data = greatest(ultimo_pagamento_data, p_data_pagamento)
      where id = a.id returning * into a;
  end if;
  return jsonb_build_object('ok', true, 'duplicate', ja_paga, 'aluno', to_jsonb(a), 'fatura', to_jsonb(f));
end;
$$;

-- Compatibilidade com clientes que ainda registram somente o mês corrente.
create or replace function public.record_current_month_payment(p_aluno_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare
  hoje date := timezone('America/Sao_Paulo', now())::date;
  mes date := date_trunc('month', hoje)::date;
  a public.alunos;
  f_id uuid;
begin
  if not public.is_crm_admin() then raise insufficient_privilege using message = 'Acesso administrativo necessário.'; end if;
  select * into a from public.alunos where id = p_aluno_id and tenant_id = public.get_user_tenant_id() for update;
  if not found or a.status <> 'ATIVO' or a.permuta or coalesce(a.mensalidade, 0) <= 0 or a.dia_vencimento is null then
    raise invalid_parameter_value using message = 'Aluno sem mensalidade ativa configurada.';
  end if;
  perform crm_financeiro.emitir(a, mes);
  select id into strict f_id from public.faturas where aluno_id = a.id and tenant_id = a.tenant_id and (
    mes_referencia in (to_char(mes, 'MM/YYYY'), to_char(mes, 'YYYY-MM'))
    or (nullif(btrim(mes_referencia), '') is null and data_vencimento >= mes and data_vencimento < mes + interval '1 month')
  );
  return public.record_invoice_payment(f_id, hoje);
end;
$$;
revoke all on all functions in schema crm_financeiro from public, anon, authenticated;
revoke all on all tables in schema crm_financeiro from public, anon, authenticated;
revoke all on function public.sync_monthly_invoices(), public.record_invoice_payment(uuid,date), public.record_current_month_payment(uuid) from public, anon;
grant execute on function public.sync_monthly_invoices(), public.record_invoice_payment(uuid,date), public.record_current_month_payment(uuid) to authenticated;

commit;

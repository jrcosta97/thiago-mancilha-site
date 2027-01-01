-- Execute apenas em um banco isolado, com as migrações do CRM aplicadas.
begin;
do $$
declare
  tenant uuid := gen_random_uuid();
  admin_id uuid := gen_random_uuid();
  student_id uuid := gen_random_uuid();
  today date := timezone('America/Sao_Paulo', now())::date;
  month_start date := date_trunc('month', today)::date;
  previous_month date := (month_start - interval '1 month')::date;
  receipt_date date := today - 1;
  current_id uuid;
  previous_id uuid;
  result jsonb;
  repeated jsonb;
begin
  insert into public.tenants (id, nome_personal, email) values (tenant, 'Teste CRM', admin_id || '@example.invalid');
  insert into auth.users (id) values (admin_id);
  insert into public.profiles (id, tenant_id, role) values (admin_id, tenant, 'admin');
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  insert into public.alunos (id, tenant_id, nome, whatsapp, status, mensalidade, dia_vencimento)
    values (student_id, tenant, 'Teste financeiro', '00000000000', 'ATIVO', 190, 31);
  select id into current_id from public.faturas where aluno_id = student_id;
  if current_id is null or (select count(*) from public.faturas where aluno_id = student_id) <> 1 then
    raise exception 'Ativação deve gerar exatamente a competência atual';
  end if;

  -- Simula ausência de acesso desde o mês anterior, com plano conhecido naquele mês.
  update crm_financeiro.emissao set proximo_mes = previous_month where aluno_id = student_id;
  update public.alunos set mensalidade = 250, dia_vencimento = 10 where id = student_id;
  select id into previous_id from public.faturas where aluno_id = student_id
    and mes_referencia = to_char(previous_month, 'MM/YYYY') and valor = 190
    and data_vencimento = month_start - 1 and status = 'PENDING';
  if previous_id is null then raise exception 'Mudança de plano perdeu as condições anteriores'; end if;
  perform public.sync_monthly_invoices();
  if (select count(*) from public.faturas where aluno_id = student_id) <> 2 then
    raise exception 'Sincronização duplicou ou suprimiu uma competência';
  end if;

  begin
    perform public.record_invoice_payment(previous_id, today + 1);
    raise exception 'Data futura foi aceita';
  exception when invalid_parameter_value then null;
  end;
  update public.alunos set ultimo_pagamento_data = today where id = student_id;
  result := public.record_invoice_payment(previous_id, receipt_date);
  repeated := public.record_invoice_payment(previous_id, today);
  if result->>'duplicate' <> 'false' or repeated->>'duplicate' <> 'true'
      or repeated->'fatura' <> result->'fatura'
      or result->'fatura'->>'registrado_por' <> admin_id::text
      or (result->'fatura'->>'valor')::numeric <> 190
      or timezone('America/Sao_Paulo', (result->'fatura'->>'data_pagamento')::timestamptz)::date <> receipt_date
      or (result->'aluno'->>'ultimo_pagamento_data')::date <> today
      or (select status from public.faturas where id = current_id) <> 'PENDING' then
    raise exception 'Baixa retroativa ou repetida alterou a competência errada, a data ou a auditoria';
  end if;
  result := public.record_current_month_payment(student_id);
  if (result->'fatura'->>'id')::uuid <> current_id or result->>'duplicate' <> 'false' then
    raise exception 'Contrato de baixa do mês atual não foi preservado';
  end if;
  update public.faturas set status = 'CANCELLED' where id = current_id;
  begin
    perform public.record_invoice_payment(current_id, today);
    raise exception 'Baixa de fatura cancelada foi aceita';
  exception when invalid_parameter_value then null;
  end;
  update public.alunos set permuta = true, mensalidade = null, dia_vencimento = null where id = student_id;
  if exists (select 1 from crm_financeiro.emissao where aluno_id = student_id) then
    raise exception 'Permuta manteve emissão de novas cobranças';
  end if;
  insert into public.tenants (nome_personal, email) values ('Outro tenant', gen_random_uuid() || '@example.invalid')
    returning id into tenant;
  update public.profiles set tenant_id = tenant where id = admin_id;
  begin
    perform public.record_invoice_payment(previous_id, today);
    raise exception 'Outro tenant conseguiu registrar baixa';
  exception when no_data_found then null;
  end;
  update public.profiles set role = 'student' where id = admin_id;
  begin
    perform public.record_invoice_payment(previous_id, today);
    raise exception 'Baixa por usuário sem permissão foi aceita';
  exception when insufficient_privilege then null;
  end;
  if has_function_privilege('anon', 'public.record_invoice_payment(uuid,date)', 'execute')
    or has_function_privilege('anon', 'public.sync_monthly_invoices()', 'execute') then
    raise exception 'RPC financeira acessível anonimamente';
  end if;
end;
$$;

-- Exercita a mesma emissão usada uma única vez na instalação para cadastros
-- legados. As faturas existentes têm precedência sobre a data do cadastro.
do $$
declare
  tenant uuid;
  a public.alunos;
  hoje date := timezone('America/Sao_Paulo', now())::date;
  mes date := date_trunc('month', hoje)::date;
  legado public.faturas;
begin
  insert into public.tenants (nome_personal, email) values ('Legado', gen_random_uuid() || '@example.invalid')
    returning id into tenant;
  insert into public.alunos (tenant_id, nome, whatsapp, status, mensalidade, dia_vencimento, ultimo_pagamento_data, created_at)
    values (tenant, 'Legado financeiro', '00000000000', 'ATIVO', 150, 10, hoje, mes - interval '1 year')
    returning * into a;
  delete from public.faturas where aluno_id = a.id;
  delete from crm_financeiro.emissao where aluno_id = a.id;
  perform crm_financeiro.emitir(a, mes, true);
  if (select count(*) from public.faturas where aluno_id = a.id) <> 1 or not exists
    (select 1 from public.faturas where aluno_id = a.id and status = 'PAID'
      and data_pagamento is null and registrado_por is null
      and mes_referencia = to_char(mes, 'MM/YYYY')) then
    raise exception 'Migração não deve inventar caixa ou dívida anterior para cadastro já quitado';
  end if;
  update public.faturas set mes_referencia = null, valor = 87.50, status = 'CANCELLED'
    where aluno_id = a.id returning * into legado;
  delete from crm_financeiro.emissao where aluno_id = a.id;
  perform crm_financeiro.emitir(a, mes, true);
  if (select count(*) from public.faturas where aluno_id = a.id) <> 1 or not exists
    (select 1 from public.faturas f where f.id = legado.id and to_jsonb(f) = to_jsonb(legado)) then
    raise exception 'Migração duplicou ou alterou uma fatura legada sem competência textual';
  end if;
end;
$$;
rollback;

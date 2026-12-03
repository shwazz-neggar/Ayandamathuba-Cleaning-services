\set QUIET on
-- Each block raises on failure (ON_ERROR_STOP makes the run fail).
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001','owner@example.com'),
  ('00000000-0000-4000-8000-000000000002','other@example.com');

-- 1. Signed-in users cannot call the admin claim directly; the service role claims once only.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002', false) \g /dev/null
do $$ begin
  perform public.claim_first_admin('00000000-0000-4000-8000-000000000002');
  raise exception 'authenticated user could call claim_first_admin';
exception when insufficient_privilege then null; end $$;
set role service_role;
do $$ begin if not public.claim_first_admin('00000000-0000-4000-8000-000000000001') then raise exception 'first admin claim failed'; end if; end $$;
do $$ begin if public.claim_first_admin('00000000-0000-4000-8000-000000000002') then raise exception 'second user became admin'; end if; end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002', false) \g /dev/null

-- 2. Non-admin sees nothing and cannot write.
do $$ begin
  if (select count(*) from public.outreach_settings) <> 0 then raise exception 'non-admin can read settings'; end if;
  begin
    insert into public.leads (business_name, dedupe_key) values ('X','x');
    raise exception 'non-admin could insert lead';
  exception when insufficient_privilege then null; end;
end $$;

-- 3. Admin can read/write.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001', false) \g /dev/null
do $$ begin
  if (select count(*) from public.outreach_settings) <> 1 then raise exception 'admin cannot read settings'; end if;
  insert into public.leads (business_name, dedupe_key, city) values ('Thabo Plumbing','thabo-plumbing|pretoria','Pretoria');
end $$;

-- 4. Anonymous visitors have no access at all.
reset role; set role anon;
do $$ begin
  begin perform 1 from public.leads; raise exception 'anon can read leads';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 5. Duplicate prevention on leads and messages.
set role service_role;
do $$ declare l uuid; c uuid; begin
  begin insert into public.leads (business_name, dedupe_key) values ('Thabo Plumbing 2','thabo-plumbing|pretoria');
    raise exception 'duplicate lead allowed'; exception when unique_violation then null; end;
  select id into l from public.leads limit 1;
  insert into public.conversations (lead_id, channel, contact_address) values (l,'email','a@b.co') returning id into c;
  insert into public.messages (conversation_id, lead_id, direction, channel, body, status, idempotency_key)
    values (c,l,'outbound','email','hi','draft','first_touch:'||l);
  begin insert into public.messages (conversation_id, lead_id, direction, channel, body, status, idempotency_key)
    values (c,l,'outbound','email','hi again','draft','first_touch:'||l);
    raise exception 'duplicate first touch allowed'; exception when unique_violation then null; end;
end $$;

-- 6. Job queue: dedupe of live jobs, claim, and stale reclaim.
do $$ declare n int; begin
  insert into public.jobs (type, dedupe_key) values ('tick','tick:1');
  begin insert into public.jobs (type, dedupe_key) values ('tick','tick:1');
    raise exception 'duplicate live job allowed'; exception when unique_violation then null; end;
  insert into public.jobs (type, run_at) values ('later', now() + interval '1 hour');
  select count(*) into n from public.claim_jobs(10);
  if n <> 1 then raise exception 'expected 1 claimed job, got %', n; end if;
  select count(*) into n from public.claim_jobs(10);
  if n <> 0 then raise exception 'running job re-claimed too early'; end if;
  update public.jobs set locked_at = now() - interval '11 minutes' where type = 'tick';
  select count(*) into n from public.claim_jobs(10);
  if n <> 1 then raise exception 'stale job not reclaimed'; end if;
  update public.jobs set status = 'done' where type = 'tick';
  insert into public.jobs (type, dedupe_key) values ('tick','tick:1'); -- allowed once finished
end $$;

-- 7. Payments drive invoice status; quote/invoice numbers are generated.
do $$ declare l uuid; i uuid; s text; num text; begin
  select id into l from public.leads limit 1;
  insert into public.invoices (lead_id, items, total, status) values (l,'[]',1000,'issued') returning id, number into i, num;
  if num !~ '^INV-\d{4}-\d{4}$' then raise exception 'bad invoice number %', num; end if;
  insert into public.payments (invoice_id, amount, method, verified_by) values (i, 400, 'eft', '00000000-0000-4000-8000-000000000001');
  select status into s from public.invoices where id = i;
  if s <> 'partially_paid' then raise exception 'expected partially_paid, got %', s; end if;
  insert into public.payments (invoice_id, amount, method, verified_by) values (i, 600, 'eft', '00000000-0000-4000-8000-000000000001');
  select status into s from public.invoices where id = i;
  if s <> 'paid' then raise exception 'expected paid, got %', s; end if;
end $$;

-- 8. Only one active strategy per agent; pricing invariants hold.
do $$ begin
  insert into public.agent_strategies (agent, title, guidance, status) values ('AXL','a','g','active');
  begin insert into public.agent_strategies (agent, title, guidance, status) values ('AXL','b','g','active');
    raise exception 'two active strategies'; exception when unique_violation then null; end;
  begin update public.pricing_rules set min_price = base_price + 1 where service_slug = 'landing-page';
    raise exception 'min above base allowed'; exception when check_violation then null; end;
end $$;
reset role;
\echo 'outreach assertions OK'

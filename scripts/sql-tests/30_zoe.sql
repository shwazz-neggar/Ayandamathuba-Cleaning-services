\set QUIET on
-- Z.O.E operations, execution history and memory. Runs after 20_team.sql
-- (...001 owner, ...011 sales, ...012 finance, ...013 viewer, ...002 a stranger).
reset role;
insert into public.zoe_operations (id, title, command, created_by) values
  ('00000000-0000-4000-8000-0000000000a1','Find leads','Find 30 construction companies','00000000-0000-4000-8000-000000000011'),
  ('00000000-0000-4000-8000-0000000000a2','Weekly report','Generate a weekly performance report','00000000-0000-4000-8000-000000000001');
insert into public.zoe_events (operation_id, kind, text) values
  ('00000000-0000-4000-8000-0000000000a1','created','Instruction received'),
  ('00000000-0000-4000-8000-0000000000a2','created','Instruction received');
insert into public.zoe_memory (category, content, status, decided_at) values
  ('outreach','Construction firms reply more to short emails','approved', now());

do $$ begin
  begin
    insert into public.zoe_operations (title, command, created_by, status)
      values ('x','x','00000000-0000-4000-8000-000000000001','completed');
    raise exception 'completed operation without a completion time';
  exception when check_violation then null; end;
  begin
    insert into public.zoe_operations (title, command, created_by, module)
      values ('x','x','00000000-0000-4000-8000-000000000001','gossip');
    raise exception 'unknown module accepted';
  exception when check_violation then null; end;
  begin
    insert into public.zoe_memory (category, content, status) values ('outreach','Unapproved','approved');
    raise exception 'memory approved without a decision time';
  exception when check_violation then null; end;
end $$;

set role authenticated;
-- Sales sees only their own operation and its history, and can't write.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011', false) \g /dev/null
do $$ begin
  if (select count(*) from public.zoe_operations) <> 1 then raise exception 'sales sees other people''s operations'; end if;
  if (select count(*) from public.zoe_events) <> 1 then raise exception 'sales sees other people''s history'; end if;
  if (select count(*) from public.zoe_memory) <> 1 then raise exception 'sales cannot read memory'; end if;
  begin
    insert into public.zoe_operations (title, command, created_by) values ('x','x','00000000-0000-4000-8000-000000000011');
    raise exception 'browser inserted an operation';
  exception when insufficient_privilege then null; end;
  begin
    update public.zoe_memory set status = 'approved';
    raise exception 'browser approved memory';
  exception when insufficient_privilege then null; end;
end $$;

-- The owner oversees every operation.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001', false) \g /dev/null
do $$ begin
  if (select count(*) from public.zoe_operations) <> 2 then raise exception 'owner cannot see all operations'; end if;
  if (select count(*) from public.zoe_events) <> 2 then raise exception 'owner cannot see all history'; end if;
end $$;

-- A viewer has no operations of their own; a stranger sees nothing.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013', false) \g /dev/null
do $$ begin
  if (select count(*) from public.zoe_operations) <> 0 then raise exception 'viewer sees operations'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002', false) \g /dev/null
do $$ begin
  if (select count(*) from public.zoe_operations) <> 0 then raise exception 'stranger sees operations'; end if;
  if (select count(*) from public.zoe_memory) <> 0 then raise exception 'stranger reads memory'; end if;
end $$;
reset role;
\echo 'zoe tests passed'

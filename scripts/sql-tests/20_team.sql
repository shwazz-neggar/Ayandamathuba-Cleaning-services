\set QUIET on
-- Team positions: what each co-worker can read and change. Runs after 10_outreach.sql
-- (user ...001 is the owner/admin there).
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000011','sales@example.com'),
  ('00000000-0000-4000-8000-000000000012','finance@example.com'),
  ('00000000-0000-4000-8000-000000000013','viewer@example.com'),
  ('00000000-0000-4000-8000-000000000014','gone@example.com');
insert into public.team_members (user_id, email, position, active) values
  ('00000000-0000-4000-8000-000000000011','sales@example.com','sales',true),
  ('00000000-0000-4000-8000-000000000012','finance@example.com','finance',true),
  ('00000000-0000-4000-8000-000000000013','viewer@example.com','viewer',true),
  ('00000000-0000-4000-8000-000000000014','gone@example.com','manager',false);

do $$ begin
  if public.team_position('00000000-0000-4000-8000-000000000001') <> 'owner' then raise exception 'owner position'; end if;
  if public.team_position('00000000-0000-4000-8000-000000000011') <> 'sales' then raise exception 'sales position'; end if;
  if public.team_position('00000000-0000-4000-8000-000000000014') is not null then raise exception 'inactive member has a position'; end if;
  if public.team_can('00000000-0000-4000-8000-000000000002','read') then raise exception 'stranger can read'; end if;
end $$;

-- Sales: reads everything shared, writes CRM, cannot touch finance, settings or approvals.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011', false) \g /dev/null
do $$ declare l uuid; begin
  if (select count(*) from public.outreach_settings) <> 1 then raise exception 'sales cannot read settings'; end if;
  insert into public.leads (business_name, dedupe_key, country, currency) values ('Dubai Dental','dubai-dental|dubai','AE','AED') returning id into l;
  update public.outreach_settings set daily_outreach_limit = 99;
  if (select daily_outreach_limit from public.outreach_settings) = 99 then raise exception 'sales changed settings'; end if;
  begin
    insert into public.quotes (lead_id, items, subtotal, total) values (l, '[]', 1, 1);
    raise exception 'sales created a quote';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.team_invites (email, position) values ('x@example.com','manager');
    raise exception 'sales invited a member';
  exception when insufficient_privilege then null; end;
  -- Tasks: may add tasks for themselves, not assign others.
  insert into public.tasks (title, assignee, created_by) values ('Call Dubai Dental',
    '00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000011');
  begin
    insert into public.tasks (title, assignee, created_by) values ('Do my work',
      '00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000011');
    raise exception 'sales assigned a task to someone else';
  exception when insufficient_privilege then null; end;
end $$;

-- Finance: writes quotes, cannot edit leads.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012', false) \g /dev/null
do $$ declare l uuid; begin
  select id into l from public.leads where dedupe_key = 'dubai-dental|dubai';
  insert into public.quotes (lead_id, items, subtotal, total, currency) values (l, '[]', 5500, 5500, 'AED');
  update public.leads set notes = 'finance was here' where id = l;
  if (select notes from public.leads where id = l) is not null then raise exception 'finance edited a lead'; end if;
end $$;

-- Viewer: read only. Inactive member: nothing.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013', false) \g /dev/null
do $$ begin
  if (select count(*) from public.leads) < 1 then raise exception 'viewer cannot read leads'; end if;
  begin insert into public.leads (business_name, dedupe_key) values ('V','v'); raise exception 'viewer inserted';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000014', false) \g /dev/null
do $$ begin
  if (select count(*) from public.leads) <> 0 then raise exception 'inactive member can read leads'; end if;
end $$;

-- Assistants and their chats are private to each person; OAuth secrets are never readable.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011', false) \g /dev/null
insert into public.assistants (user_id, name) values ('00000000-0000-4000-8000-000000000011','Nova');
do $$ begin
  begin
    insert into public.assistants (user_id, name) values ('00000000-0000-4000-8000-000000000012','Spy');
    raise exception 'named someone else''s assistant';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into public.assistant_messages (user_id, role, content) values ('00000000-0000-4000-8000-000000000012','user','private');
insert into public.channel_credentials (provider, account, secret) values ('gmail','me@example.com','{"refresh_token":"x"}');
set role authenticated;
do $$ begin
  if (select count(*) from public.assistant_messages) <> 0 then raise exception 'read another person''s assistant chat'; end if;
  begin perform 1 from public.channel_credentials; raise exception 'credentials readable';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001', false) \g /dev/null
do $$ begin
  begin perform 1 from public.channel_credentials; raise exception 'owner can read credentials from the browser';
  exception when insufficient_privilege then null; end;
  -- Owner manages the team.
  insert into public.team_invites (email, position) values ('new@example.com','sales');
end $$;

-- One active goal at a time.
reset role;
insert into public.goals (title, target_profit, currency, deadline) values ('Monday', 3000, 'USD', now() + interval '4 days');
do $$ begin
  begin insert into public.goals (title, target_profit, currency, deadline) values ('Second', 1, 'USD', now() + interval '1 day');
    raise exception 'two active goals'; exception when unique_violation then null; end;
end $$;
\echo 'team tests passed'

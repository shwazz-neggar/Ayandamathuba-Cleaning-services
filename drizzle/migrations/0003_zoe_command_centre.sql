-- Z.O.E (Zonal Operations & Execution): the command centre's operations log and approved memory.
--
-- Every instruction a team member gives Z.O.E becomes an operation with a status, a priority,
-- the person or agent it is assigned to, timestamps and an execution history (zoe_events).
-- Actions that spend money or contact clients are held on the operation (pending_actions) until
-- someone with the right position approves them. Lessons Z.O.E may use in later answers live in
-- zoe_memory and only count once a manager or the owner has approved them.
--
-- Writes happen on the server (service role) after the position checks in zoe.server.ts, so the
-- browser only gets read access, filtered by position.

create table public.zoe_operations (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 200),
  command text not null check (length(command) between 1 and 4000),
  module text not null default 'business'
    check (module in ('business','leads','communication','workflow','financial','strategic')),
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  status text not null default 'queued'
    check (status in ('queued','active','completed','failed','cancelled')),
  -- Who does the work: 'ZOE', one of the agents, or a team member's name (with assignee set).
  assigned_to text not null default 'ZOE' check (length(assigned_to) between 1 and 80),
  assignee uuid references auth.users(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete cascade,
  result text check (length(result) <= 20000),
  error text check (length(error) <= 2000),
  tools_used text[] not null default '{}',
  -- Actions held for approval: [{ "tool": "...", "args": {...}, "area": "...", "label": "..." }]
  pending_actions jsonb not null default '[]',
  needs_approval boolean not null default false,
  decided_by uuid,
  decided_at timestamptz,
  feedback text check (feedback in ('helpful','not_helpful')),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  check (status not in ('completed','failed','cancelled') or completed_at is not null)
);
create index zoe_operations_created_idx on public.zoe_operations (created_at desc);
create index zoe_operations_owner_idx on public.zoe_operations (created_by, created_at desc);
create index zoe_operations_status_idx on public.zoe_operations (status);

create table public.zoe_events (
  id bigint generated always as identity primary key,
  operation_id uuid not null references public.zoe_operations(id) on delete cascade,
  kind text not null
    check (kind in ('created','started','thinking','tool','tool_error','held','approved','rejected','note','completed','failed')),
  text text not null check (length(text) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index zoe_events_operation_idx on public.zoe_events (operation_id, id);

create table public.zoe_memory (
  id uuid primary key default gen_random_uuid(),
  category text not null
    check (category in ('lead_source','outreach','communication','conversion','team','business','preference')),
  content text not null check (length(content) between 3 and 600),
  status text not null default 'proposed' check (status in ('proposed','approved','rejected')),
  proposed_by text not null default 'person' check (proposed_by in ('ZOE','person')),
  created_by uuid references auth.users(id) on delete set null,
  operation_id uuid references public.zoe_operations(id) on delete set null,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (status = 'proposed' or decided_at is not null)
);
create index zoe_memory_status_idx on public.zoe_memory (status, created_at desc);

alter table public.zoe_operations enable row level security;
alter table public.zoe_events enable row level security;
alter table public.zoe_memory enable row level security;
revoke all on public.zoe_operations, public.zoe_events, public.zoe_memory from anon;
grant select on public.zoe_operations, public.zoe_events, public.zoe_memory to authenticated;
grant all on public.zoe_operations, public.zoe_events, public.zoe_memory to service_role;

-- People see their own operations and the ones assigned to them; owners and managers see all.
create policy "zoe operations visible" on public.zoe_operations for select to authenticated
  using (
    public.team_can(auth.uid(), 'read')
    and (created_by = auth.uid() or assignee = auth.uid() or public.team_can(auth.uid(), 'approve'))
  );
create policy "zoe events visible" on public.zoe_events for select to authenticated
  using (exists (select 1 from public.zoe_operations o where o.id = operation_id));
create policy "zoe memory visible" on public.zoe_memory for select to authenticated
  using (public.team_can(auth.uid(), 'read'));

-- Live updates in the browser where Supabase Realtime is available.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.zoe_operations, public.zoe_events;
  end if;
end $$;

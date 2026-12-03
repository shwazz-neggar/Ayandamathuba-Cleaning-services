-- WisdomCorp: markets (South Africa, UAE, USA), team positions, personal AI assistants,
-- tasks, profit goals and the in-app Gmail connection.

-- ───────────────────────── Markets ─────────────────────────
-- Exchange rates: how many units of the base currency (settings.currency) one unit of each
-- currency is worth. Owner-editable estimates used for totals and cost conversion only.
alter table public.outreach_settings
  add column fx_rates jsonb not null default '{"ZAR":1,"USD":18,"AED":4.9}';
alter table public.outreach_settings alter column target_countries set default '{ZA,AE,US}';
update public.outreach_settings set target_countries = '{ZA,AE,US}' where target_countries = '{ZA}';

alter table public.leads add column currency text not null default 'ZAR'
  check (currency in ('ZAR','USD','AED'));

-- Per-market price lists. South Africa uses pricing_rules (ZAR); other markets override here.
create table public.market_prices (
  country text not null check (country ~ '^[A-Z]{2}$'),
  service_slug text not null references public.pricing_rules(service_slug) on delete cascade,
  currency text not null check (currency in ('ZAR','USD','AED')),
  base_price numeric(12,2) not null check (base_price > 0),
  min_price numeric(12,2) not null check (min_price > 0),
  updated_at timestamptz not null default now(),
  primary key (country, service_slug),
  check (min_price <= base_price)
);
insert into public.market_prices (country, service_slug, currency, base_price, min_price) values
  ('US','small-business-website','USD',1500,1000),
  ('US','business-website','USD',3500,2400),
  ('US','website-redesign','USD',2800,1900),
  ('US','landing-page','USD',1000,700),
  ('US','portfolio-website','USD',1800,1200),
  ('US','maintenance','USD',150,100),
  ('AE','small-business-website','AED',5500,3800),
  ('AE','business-website','AED',12000,8500),
  ('AE','website-redesign','AED',9500,6500),
  ('AE','landing-page','AED',3500,2500),
  ('AE','portfolio-website','AED',6500,4500),
  ('AE','maintenance','AED',600,400);
create trigger market_prices_touch before update on public.market_prices
  for each row execute function public.touch_updated_at();

-- ───────────────────────── Team & positions ─────────────────────────
-- The owner is the admin in user_roles. Co-workers join through an invite and get a position.
create table public.team_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  position text not null check (position in ('manager','sales','finance','viewer')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.team_invites (
  email text primary key check (email = lower(email) and email like '%@%'),
  position text not null check (position in ('manager','sales','finance','viewer')),
  display_name text,
  invited_by uuid,
  accepted_by uuid,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

-- 'owner' for the admin, the member's position otherwise, null for strangers.
create or replace function public.team_position(_user_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when public.has_role(_user_id, 'admin') then 'owner'
    else (select position from public.team_members where user_id = _user_id and active)
  end $$;

-- What each position may change. Reading is open to every active team member.
--   crm      leads, conversations, messages, tasks      owner, manager, sales
--   finance  quotes, invoices, payments                 owner, manager, finance
--   approve  routine message approvals                  owner, manager
--   settings settings, prices, strategies, team         owner
create or replace function public.team_can(_user_id uuid, _area text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(case public.team_position(_user_id)
    when 'owner' then true
    when 'manager' then _area in ('read','crm','finance','approve')
    when 'sales' then _area in ('read','crm')
    when 'finance' then _area in ('read','finance')
    when 'viewer' then _area = 'read'
    else false
  end, false) $$;
grant execute on function public.team_position(uuid), public.team_can(uuid, text) to authenticated, service_role;

-- Replace the admin-only policies with position-based ones.
do $$
declare t text; area text;
begin
  for t, area in select * from (values
      ('outreach_settings','settings'), ('pricing_rules','settings'), ('market_prices','settings'),
      ('leads','crm'), ('suppression_list','crm'), ('conversations','crm'), ('messages','crm'),
      ('approvals','approve'), ('quotes','finance'), ('invoices','finance'), ('payments','finance'),
      ('agent_activity','settings'), ('notifications','crm'), ('jobs','settings'),
      ('api_usage','settings'), ('integration_status','settings'), ('agent_strategies','settings'),
      ('team_members','settings'), ('team_invites','settings')) v(t, a) loop
    execute format('drop policy if exists "admins manage %1$s" on public.%1$I', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "team reads %1$s" on public.%1$I for select to authenticated using (public.team_can(auth.uid(), ''read''))', t);
    execute format('create policy "team writes %1$s" on public.%1$I for insert to authenticated with check (public.team_can(auth.uid(), %2$L))', t, area);
    execute format('create policy "team updates %1$s" on public.%1$I for update to authenticated using (public.team_can(auth.uid(), %2$L)) with check (public.team_can(auth.uid(), %2$L))', t, area);
    execute format('create policy "team deletes %1$s" on public.%1$I for delete to authenticated using (public.team_can(auth.uid(), %2$L))', t, area);
  end loop;
end $$;

create policy "team reads enquiries" on public.enquiries for select to authenticated
  using (public.team_can(auth.uid(), 'read'));
create policy "team updates enquiries" on public.enquiries for update to authenticated
  using (public.team_can(auth.uid(), 'crm'));

-- ───────────────────────── Personal AI assistants ─────────────────────────
-- Each person names their own assistant. Conversations are private to that person.
create table public.assistants (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  personality text not null default 'direct' check (personality in ('direct','friendly','detailed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger assistants_touch before update on public.assistants
  for each row execute function public.touch_updated_at();

create table public.assistant_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (length(content) <= 20000),
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index assistant_messages_user_idx on public.assistant_messages (user_id, id desc);

-- ───────────────────────── Tasks ─────────────────────────
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 200),
  details text,
  status text not null default 'todo' check (status in ('todo','doing','done')),
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  assignee uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  source text not null default 'person' check (source in ('person','assistant','planner')),
  lead_id uuid references public.leads(id) on delete cascade,
  dedupe_key text unique,
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index tasks_assignee_idx on public.tasks (assignee, status);

-- ───────────────────────── Profit goals ─────────────────────────
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  target_profit numeric(12,2) not null check (target_profit > 0),
  currency text not null check (currency in ('ZAR','USD','AED')),
  starts_at timestamptz not null default now(),
  deadline timestamptz not null,
  status text not null default 'active' check (status in ('active','achieved','missed','archived')),
  created_by uuid,
  created_at timestamptz not null default now(),
  check (deadline > starts_at)
);
create unique index goals_one_active on public.goals ((true)) where status = 'active';

-- ───────────────────────── Connected accounts (server only) ─────────────────────────
-- OAuth refresh tokens for the sending mailbox. No policies: only the service role can read it.
create table public.channel_credentials (
  provider text primary key check (provider in ('gmail')),
  account text not null,
  secret jsonb not null,
  connected_by uuid,
  updated_at timestamptz not null default now()
);
create table public.oauth_states (
  state text primary key,
  user_id uuid not null,
  redirect_uri text not null,
  created_at timestamptz not null default now()
);
alter table public.channel_credentials enable row level security;
alter table public.oauth_states enable row level security;
revoke all on public.channel_credentials, public.oauth_states from anon, authenticated;
grant all on public.channel_credentials, public.oauth_states to service_role;

-- RLS for the personal and shared tables.
alter table public.assistants enable row level security;
alter table public.assistant_messages enable row level security;
alter table public.tasks enable row level security;
alter table public.goals enable row level security;
grant select, insert, update, delete on public.assistants, public.assistant_messages, public.tasks, public.goals to authenticated;
grant all on public.assistants, public.assistant_messages, public.tasks, public.goals to service_role;

create policy "own assistant" on public.assistants for all to authenticated
  using (user_id = auth.uid() and public.team_can(auth.uid(), 'read'))
  with check (user_id = auth.uid() and public.team_can(auth.uid(), 'read'));
create policy "own assistant messages" on public.assistant_messages for select to authenticated
  using (user_id = auth.uid());

create policy "team reads tasks" on public.tasks for select to authenticated
  using (public.team_can(auth.uid(), 'read'));
create policy "team adds tasks" on public.tasks for insert to authenticated
  with check (public.team_can(auth.uid(), 'read') and created_by = auth.uid()
    and (assignee = auth.uid() or public.team_can(auth.uid(), 'approve')));
create policy "team updates own tasks" on public.tasks for update to authenticated
  using (assignee = auth.uid() or created_by = auth.uid() or public.team_can(auth.uid(), 'approve'))
  with check (public.team_can(auth.uid(), 'read'));
create policy "team deletes own tasks" on public.tasks for delete to authenticated
  using (created_by = auth.uid() or public.team_can(auth.uid(), 'approve'));

create policy "team reads goals" on public.goals for select to authenticated
  using (public.team_can(auth.uid(), 'read'));
create policy "managers write goals" on public.goals for all to authenticated
  using (public.team_can(auth.uid(), 'approve')) with check (public.team_can(auth.uid(), 'approve'));

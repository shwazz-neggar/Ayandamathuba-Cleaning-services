-- WisdomCorp autonomous outreach system: CRM, conversations, agents, jobs, approvals, finance.
-- Every table is admin-only through RLS (has_role) and fully available to service_role,
-- which the server-side agent engine uses. Secrets never live in these tables.

-- ───────────────────────── Settings (single row) ─────────────────────────
create table public.outreach_settings (
  id smallint primary key default 1 check (id = 1),
  operating_mode text not null default 'manual' check (operating_mode in ('manual','supervised','autonomous')),
  agents_active boolean not null default false,
  target_countries text[] not null default '{ZA}',
  target_cities text[] not null default '{}',
  industries text[] not null default '{}',
  services_to_promote text[] not null default '{small-business-website,business-website}',
  daily_lead_target int not null default 20 check (daily_lead_target between 0 and 500),
  daily_outreach_limit int not null default 10 check (daily_outreach_limit between 0 and 200),
  preferred_channels text[] not null default '{email}',
  min_lead_score int not null default 55 check (min_lead_score between 1 and 100),
  followup_interval_days int not null default 4 check (followup_interval_days between 1 and 60),
  max_followups int not null default 2 check (max_followups between 0 and 5),
  max_discount_pct numeric(5,2) not null default 10 check (max_discount_pct between 0 and 50),
  high_value_threshold numeric(12,2) not null default 30000,
  min_margin_pct numeric(5,2) not null default 35 check (min_margin_pct between 0 and 90),
  hourly_cost numeric(10,2) not null default 250,
  currency text not null default 'ZAR',
  ai_model text not null default 'claude-opus-5-5',
  sender_name text not null default 'WisdomCorp',
  owner_email text,
  business_address text,
  payment_instructions text,
  website_url text,
  quiet_hours_start smallint not null default 18 check (quiet_hours_start between 0 and 23),
  quiet_hours_end smallint not null default 8 check (quiet_hours_end between 0 and 23),
  timezone text not null default 'Africa/Johannesburg',
  updated_at timestamptz not null default now()
);
insert into public.outreach_settings (id) values (1);

-- Approved pricing per service (JONES and JJ only quote from here).
create table public.pricing_rules (
  service_slug text primary key,
  label text not null,
  base_price numeric(12,2) not null check (base_price > 0),
  min_price numeric(12,2) not null check (min_price > 0),
  est_hours numeric(6,1) not null check (est_hours > 0),
  description text,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  check (min_price <= base_price)
);
-- Starting points only; the owner edits these in the Command Centre.
insert into public.pricing_rules (service_slug, label, base_price, min_price, est_hours, description) values
  ('small-business-website','Small Business Website',6500,4500,14,'Compact mobile-first site with WhatsApp, maps and enquiry form'),
  ('business-website','Business Website Development',14000,9500,32,'Multi-page professional website'),
  ('website-redesign','Website Redesign',12000,8000,28,'Modernise an existing website'),
  ('landing-page','Landing Page Development',4500,3000,8,'Single conversion-focused page'),
  ('portfolio-website','Portfolio Website',8000,5500,18,'Gallery-led portfolio site'),
  ('maintenance','Website Maintenance (monthly)',950,650,2,'Monthly updates and checks');

-- ───────────────────────── CRM ─────────────────────────
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  business_name text not null check (length(business_name) between 1 and 200),
  industry text,
  country text,
  city text,
  address text,
  phone text,
  email text,
  whatsapp text,
  contact_name text,
  website_url text,
  website_status text not null default 'unknown' check (website_status in ('none','outdated','basic','good','unknown')),
  instagram_url text,
  facebook_url text,
  google_rating numeric(2,1),
  google_reviews int,
  source text not null default 'manual' check (source in ('google_places','manual','enquiry','inbound','import')),
  source_ref text,
  dedupe_key text not null,
  lead_score int check (lead_score between 1 and 100),
  score_reasons jsonb not null default '[]',
  size_estimate text,
  research_notes text,
  researched_at timestamptz,
  recommended_service text,
  recommended_price numeric(12,2),
  min_price numeric(12,2),
  estimated_cost numeric(12,2),
  expected_profit numeric(12,2),
  price_confidence int check (price_confidence between 0 and 100),
  price_reason text,
  assigned_agent text not null default 'ZOE' check (assigned_agent in ('DOOM','ZOE','AXL','JJ','JONES','HUMAN')),
  stage text not null default 'new' check (stage in ('new','researched','qualified','contacted','replied','interested','negotiating','won','lost')),
  lost_reason text,
  estimated_value numeric(12,2),
  actual_value numeric(12,2),
  next_followup_at timestamptz,
  followup_count int not null default 0,
  last_contacted_at timestamptz,
  last_inbound_at timestamptz,
  contact_consent text not null default 'unknown' check (contact_consent in ('unknown','requested','granted','refused')),
  opted_out boolean not null default false,
  opted_out_at timestamptz,
  needs_human boolean not null default false,
  enquiry_id uuid references public.enquiries(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dedupe_key)
);
create unique index leads_source_ref_uniq on public.leads (source, source_ref) where source_ref is not null;
create index leads_stage_idx on public.leads (stage);
create index leads_followup_idx on public.leads (next_followup_at) where next_followup_at is not null;

-- Global do-not-contact list: survives lead deletion, checked before every send.
create table public.suppression_list (
  address text primary key,            -- normalised email or E.164-ish phone
  reason text not null,
  lead_id uuid references public.leads(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  channel text not null check (channel in ('email','whatsapp','messenger','instagram')),
  contact_address text not null,
  external_thread_id text,
  status text not null default 'open' check (status in ('open','needs_human','closed')),
  assigned_agent text not null default 'AXL',
  last_inbound_at timestamptz,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  unique (channel, contact_address)
);
create index conversations_lead_idx on public.conversations (lead_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  direction text not null check (direction in ('outbound','inbound')),
  channel text not null,
  subject text,
  body text not null,
  status text not null check (status in ('draft','pending_approval','approved','sending','sent','delivered','read','failed','received','rejected')),
  agent text,
  kind text not null default 'reply' check (kind in ('first_touch','followup','reply','manual','inbound')),
  intent text,
  sentiment text,
  external_id text,
  idempotency_key text,
  error text,
  approval_reason text,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create unique index messages_external_uniq on public.messages (channel, external_id) where external_id is not null;
create unique index messages_idem_uniq on public.messages (idempotency_key) where idempotency_key is not null;
create index messages_conv_idx on public.messages (conversation_id, created_at);
create index messages_status_idx on public.messages (status);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('send_message','discount','high_value','contract','refund','dispute','unusual','strategy_change','quote')),
  lead_id uuid references public.leads(id) on delete cascade,
  message_id uuid references public.messages(id) on delete cascade,
  title text not null,
  reason text not null,
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index approvals_pending_message_uniq on public.approvals (message_id) where status = 'pending' and message_id is not null;
create index approvals_status_idx on public.approvals (status, created_at);

-- ───────────────────────── Finance (JONES) ─────────────────────────
create sequence public.quote_seq;
create sequence public.invoice_seq;

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default ('Q-' || to_char(now(),'YYMM') || '-' || lpad(nextval('public.quote_seq')::text, 4, '0')),
  lead_id uuid not null references public.leads(id) on delete cascade,
  items jsonb not null,
  subtotal numeric(12,2) not null,
  discount numeric(12,2) not null default 0,
  total numeric(12,2) not null check (total >= 0),
  currency text not null default 'ZAR',
  status text not null default 'draft' check (status in ('draft','pending_approval','sent','accepted','declined','expired')),
  valid_until date,
  notes text,
  created_by text not null default 'JONES',
  created_at timestamptz not null default now()
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default ('INV-' || to_char(now(),'YYMM') || '-' || lpad(nextval('public.invoice_seq')::text, 4, '0')),
  lead_id uuid not null references public.leads(id) on delete cascade,
  quote_id uuid references public.quotes(id) on delete set null,
  items jsonb not null,
  total numeric(12,2) not null check (total >= 0),
  amount_paid numeric(12,2) not null default 0,
  currency text not null default 'ZAR',
  status text not null default 'draft' check (status in ('draft','issued','partially_paid','paid','overdue','void')),
  due_date date,
  issued_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  method text not null,
  reference text,
  verified_by uuid not null,
  paid_at date not null default current_date,
  created_at timestamptz not null default now()
);

-- Paid totals are derived from verified payments only.
create or replace function public.refresh_invoice_paid() returns trigger
language plpgsql security definer set search_path = public as $$
declare _inv uuid := coalesce(new.invoice_id, old.invoice_id); _paid numeric; _total numeric;
begin
  select coalesce(sum(amount),0) into _paid from public.payments where invoice_id = _inv;
  select total into _total from public.invoices where id = _inv;
  update public.invoices set amount_paid = _paid,
    status = case when _paid >= _total then 'paid' when _paid > 0 then 'partially_paid' else status end
  where id = _inv and status <> 'void';
  return null;
end $$;
create trigger payments_refresh after insert or update or delete on public.payments
  for each row execute function public.refresh_invoice_paid();

-- ───────────────────────── Agents, jobs, observability ─────────────────────────
create table public.agent_activity (
  id bigint generated always as identity primary key,
  agent text not null,
  action text not null,
  summary text not null,
  level text not null default 'info' check (level in ('info','warn','error')),
  lead_id uuid references public.leads(id) on delete set null,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index agent_activity_created_idx on public.agent_activity (created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  title text not null,
  body text,
  lead_id uuid references public.leads(id) on delete cascade,
  dedupe_key text unique,
  read_at timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_unread_idx on public.notifications (created_at desc) where read_at is null;

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  payload jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','running','done','failed','dead')),
  attempts int not null default 0,
  max_attempts int not null default 4,
  run_at timestamptz not null default now(),
  locked_at timestamptz,
  dedupe_key text,
  last_error text,
  result jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
-- Only one live job per dedupe key; finished jobs don't block re-queuing later.
create unique index jobs_dedupe_live_uniq on public.jobs (dedupe_key) where dedupe_key is not null and status in ('queued','running');
create index jobs_ready_idx on public.jobs (run_at) where status = 'queued';

-- Atomically claim ready jobs. Stale 'running' jobs (worker died) are reclaimed after 10 minutes.
create or replace function public.claim_jobs(_limit int) returns setof public.jobs
language plpgsql security definer set search_path = public as $$
begin
  return query
  update public.jobs j set status = 'running', locked_at = now(), attempts = j.attempts + 1
  where j.id in (
    select id from public.jobs
    where (status = 'queued' and run_at <= now())
       or (status = 'running' and locked_at < now() - interval '10 minutes')
    order by run_at
    limit greatest(1, least(_limit, 25))
    for update skip locked
  )
  returning j.*;
end $$;
revoke all on function public.claim_jobs(int) from public, anon, authenticated;
grant execute on function public.claim_jobs(int) to service_role;

create table public.api_usage (
  id bigint generated always as identity primary key,
  provider text not null,
  operation text not null,
  agent text,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd numeric(10,5) not null default 0,
  ok boolean not null default true,
  error text,
  created_at timestamptz not null default now()
);
create index api_usage_created_idx on public.api_usage (created_at desc);

create table public.integration_status (
  provider text primary key,
  status text not null check (status in ('not_configured','connected','error')),
  detail text,
  checked_at timestamptz not null default now()
);

-- Agent strategy proposals. Agents may PROPOSE; only the owner can activate.
-- Safety rules are enforced in server code and are not stored here, so no proposal can change them.
create table public.agent_strategies (
  id uuid primary key default gen_random_uuid(),
  agent text not null check (agent in ('DOOM','ZOE','AXL','JJ','JONES')),
  title text not null,
  guidance text not null check (length(guidance) <= 4000),
  rationale text,
  status text not null default 'proposed' check (status in ('proposed','active','rejected','retired')),
  proposed_by text not null default 'DOOM',
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index agent_strategies_one_active on public.agent_strategies (agent) where status = 'active';

-- ───────────────────────── updated_at + first admin ─────────────────────────
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger leads_touch before update on public.leads for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.outreach_settings for each row execute function public.touch_updated_at();
create trigger pricing_touch before update on public.pricing_rules for each row execute function public.touch_updated_at();

-- The first admin is claimed through a server function that checks the ADMIN_SETUP_CODE secret,
-- so a stranger who signs up first cannot take over. Service role only; a no-op once an admin exists.
create or replace function public.claim_first_admin(_user_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if _user_id is null then raise exception 'No user'; end if;
  perform pg_advisory_xact_lock(424242);
  if exists (select 1 from public.user_roles where role = 'admin') then
    return public.has_role(_user_id, 'admin');
  end if;
  insert into public.user_roles (user_id, role) values (_user_id, 'admin');
  return true;
end $$;
revoke all on function public.claim_first_admin(uuid) from public, anon, authenticated;
grant execute on function public.claim_first_admin(uuid) to service_role;

create or replace function public.admin_exists() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where role = 'admin') $$;
grant execute on function public.admin_exists() to anon, authenticated;

-- ───────────────────────── Grants + RLS (admin only) ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['outreach_settings','pricing_rules','leads','suppression_list','conversations','messages',
    'approvals','quotes','invoices','payments','agent_activity','notifications','jobs','api_usage',
    'integration_status','agent_strategies'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "admins manage %1$s" on public.%1$I for all to authenticated using (public.has_role(auth.uid(), ''admin'')) with check (public.has_role(auth.uid(), ''admin''))', t);
  end loop;
end $$;
grant usage on sequence public.quote_seq, public.invoice_seq to authenticated, service_role;
grant usage on all sequences in schema public to service_role;

-- Admins can also see their own enquiries list (existing policy) and link them to leads.

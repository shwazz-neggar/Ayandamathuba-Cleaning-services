create type public.app_role as enum ('admin','client');
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "own roles readable" on public.user_roles for select to authenticated using (user_id = auth.uid());

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;

create table public.enquiries (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  full_name text not null,
  business_name text,
  email text not null,
  whatsapp text not null,
  service text not null,
  package text,
  budget text,
  website_url text,
  desired_date date,
  description text not null,
  requirements text,
  privacy_consent boolean not null default false,
  status text not null default 'new',
  dedupe_key text not null,
  created_at timestamptz not null default now()
);
grant select, update, delete on public.enquiries to authenticated;
grant all on public.enquiries to service_role;
alter table public.enquiries enable row level security;
create policy "admins read enquiries" on public.enquiries for select to authenticated using (public.has_role(auth.uid(),'admin'));
create policy "admins update enquiries" on public.enquiries for update to authenticated using (public.has_role(auth.uid(),'admin'));
create policy "admins delete enquiries" on public.enquiries for delete to authenticated using (public.has_role(auth.uid(),'admin'));

create or replace function public.submit_enquiry(
  _full_name text, _business_name text, _email text, _whatsapp text, _service text,
  _package text, _budget text, _website_url text, _desired_date date,
  _description text, _requirements text, _consent boolean
) returns text language plpgsql security definer set search_path = public
as $$
declare _ref text; _key text; _existing text;
begin
  if not _consent then raise exception 'Consent is required'; end if;
  if length(trim(coalesce(_full_name,''))) < 2 or length(_full_name) > 120 then raise exception 'Invalid name'; end if;
  if _email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(_email) > 255 then raise exception 'Invalid email'; end if;
  if length(trim(coalesce(_whatsapp,''))) < 7 or length(_whatsapp) > 30 then raise exception 'Invalid WhatsApp number'; end if;
  if length(trim(coalesce(_service,''))) = 0 or length(_service) > 100 then raise exception 'Invalid service'; end if;
  if length(trim(coalesce(_description,''))) < 20 or length(_description) > 4000 then raise exception 'Invalid description'; end if;
  if length(coalesce(_requirements,'')) > 4000 or length(coalesce(_business_name,'')) > 160
     or length(coalesce(_website_url,'')) > 300 or length(coalesce(_package,'')) > 100 or length(coalesce(_budget,'')) > 100
  then raise exception 'Input too long'; end if;
  _key := md5(lower(trim(_email)) || '|' || trim(_description));
  select reference into _existing from public.enquiries where dedupe_key = _key and created_at > now() - interval '1 hour' limit 1;
  if _existing is not null then return _existing; end if;
  _ref := 'WC-' || to_char(now(),'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text),1,5));
  insert into public.enquiries(reference, full_name, business_name, email, whatsapp, service, package, budget, website_url, desired_date, description, requirements, privacy_consent, dedupe_key)
  values (_ref, trim(_full_name), nullif(trim(_business_name),''), lower(trim(_email)), trim(_whatsapp), _service, nullif(_package,''), nullif(_budget,''), nullif(trim(_website_url),''), _desired_date, trim(_description), nullif(trim(_requirements),''), _consent, _key);
  return _ref;
end $$;
revoke all on function public.submit_enquiry from public;
grant execute on function public.submit_enquiry to anon, authenticated;

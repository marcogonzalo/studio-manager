-- Pseudonymous per-user / per-lead funnel surfaces for activation agents.
-- Agents must never SELECT funnel_users, leads_users, leads, profiles, user_events,
-- or the mapping tables. Map pseudo_id → user only in Supabase, by Marco.

-- ---------------------------------------------------------------------------
-- 1. Mapping: funnel_user_pseudonyms
-- ---------------------------------------------------------------------------
create table public.funnel_user_pseudonyms (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  pseudo_id uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);

alter table public.funnel_user_pseudonyms enable row level security;

revoke all on table public.funnel_user_pseudonyms from public, anon, authenticated, service_role;
grant select on table public.funnel_user_pseudonyms to service_role;

comment on table public.funnel_user_pseudonyms is
  'Maps profiles.id to a random pseudo_id for activation agents. No agent role access. Marco only.';

insert into public.funnel_user_pseudonyms (user_id)
select p.id
from public.profiles p
on conflict (user_id) do nothing;

create or replace function public.funnel_user_pseudonyms_on_profile_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.funnel_user_pseudonyms (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists funnel_user_pseudonyms_on_profile_insert on public.profiles;
create trigger funnel_user_pseudonyms_on_profile_insert
  after insert on public.profiles
  for each row
  execute function public.funnel_user_pseudonyms_on_profile_insert();

revoke all on function public.funnel_user_pseudonyms_on_profile_insert() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Mapping: funnel_lead_pseudonyms
-- ---------------------------------------------------------------------------
create table public.funnel_lead_pseudonyms (
  lead_id uuid primary key references public.leads (id) on delete cascade,
  pseudo_id uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);

alter table public.funnel_lead_pseudonyms enable row level security;

revoke all on table public.funnel_lead_pseudonyms from public, anon, authenticated, service_role;
grant select on table public.funnel_lead_pseudonyms to service_role;

comment on table public.funnel_lead_pseudonyms is
  'Maps leads.id to a random pseudo_id for activation agents. No agent role access. Marco only.';

insert into public.funnel_lead_pseudonyms (lead_id)
select l.id
from public.leads l
on conflict (lead_id) do nothing;

create or replace function public.funnel_lead_pseudonyms_on_lead_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.funnel_lead_pseudonyms (lead_id)
  values (new.id)
  on conflict (lead_id) do nothing;
  return new;
end;
$$;

drop trigger if exists funnel_lead_pseudonyms_on_lead_insert on public.leads;
create trigger funnel_lead_pseudonyms_on_lead_insert
  after insert on public.leads
  for each row
  execute function public.funnel_lead_pseudonyms_on_lead_insert();

revoke all on function public.funnel_lead_pseudonyms_on_lead_insert() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. View: funnel_users_pseudo
-- ---------------------------------------------------------------------------
create or replace view public.funnel_users_pseudo
with (security_invoker = false)
as
select
  m.pseudo_id,
  f.plan,
  (f.signup_at at time zone 'Europe/Madrid')::date as signup_date,
  case
    when f.last_active_at is null then null
    else (f.last_active_at at time zone 'Europe/Madrid')::date
  end as last_active_date,
  f.days_since_active,
  (
    (timezone('Europe/Madrid', now()))::date
    - (f.signup_at at time zone 'Europe/Madrid')::date
  )::int as days_since_signup,
  f.has_project,
  f.has_budget_or_supplier,
  f.activated_7d,
  f.sessions_30d,
  f.project_updates_30d,
  f.activated,
  f.activation_route,
  f.stage,
  (now() <= f.signup_at + interval '7 days') as primary_window_open,
  (now() <= f.signup_at + interval '30 days') as fallback_window_open,
  case
    when f.activated then null
    when now() <= f.signup_at + interval '7 days'
      and not exists (
        select 1
        from public.user_events ue
        where ue.user_id = f.user_id
          and ue.event in ('project_created', 'sample_reopened')
          and ue.created_at >= f.signup_at
          and ue.created_at <= f.signup_at + interval '7 days'
      )
      then 'primary_no_project'
    when now() <= f.signup_at + interval '7 days'
      and exists (
        select 1
        from public.user_events ue
        where ue.user_id = f.user_id
          and ue.event in ('project_created', 'sample_reopened')
          and ue.created_at >= f.signup_at
          and ue.created_at <= f.signup_at + interval '7 days'
      )
      and not exists (
        select 1
        from public.user_events ue
        where ue.user_id = f.user_id
          and ue.event in ('budget_created', 'supplier_created')
          and ue.created_at >= f.signup_at
          and ue.created_at <= f.signup_at + interval '7 days'
      )
      then 'primary_no_budget_or_supplier'
    when now() > f.signup_at + interval '30 days'
      then 'expired'
    when now() > f.signup_at + interval '7 days'
      then 'fallback'
    else null
  end as stuck_on,
  exists (
    select 1
    from public.leads l
    where lower(trim(l.email)) = lower(trim(f.email))
      and l.source = 'demo_request'
  ) as requested_demo,
  exists (
    select 1
    from public.leads l
    where lower(trim(l.email)) = lower(trim(f.email))
      and l.source = 'demo_request'
      and l.demo_accessed_at is not null
  ) as opened_demo
from public.funnel_users f
join public.funnel_user_pseudonyms m on m.user_id = f.user_id;

comment on view public.funnel_users_pseudo is
  'Pseudonymous per-user funnel for activation agents. No identifiers. Map pseudo_id to a user only in Supabase, by Marco.';

revoke all on table public.funnel_users_pseudo from public, anon, authenticated, service_role;
grant select on table public.funnel_users_pseudo to service_role;

-- ---------------------------------------------------------------------------
-- 4. View: funnel_leads_pseudo
-- ---------------------------------------------------------------------------
create or replace view public.funnel_leads_pseudo
with (security_invoker = false)
as
select
  m.pseudo_id,
  l.source,
  l.locale as lead_locale,
  (l.created_at at time zone 'Europe/Madrid')::date as lead_created_date,
  case
    when l.demo_accessed_at is null then null
    else (l.demo_accessed_at at time zone 'Europe/Madrid')::date
  end as demo_accessed_date,
  (p.id is not null) as signed_up,
  case
    when p.id is null then null
    when extract(epoch from (u.created_at - l.created_at)) / 3600.0 < 0 then 'before_lead'
    when extract(epoch from (u.created_at - l.created_at)) / 3600.0 < 1 then '<1h'
    when extract(epoch from (u.created_at - l.created_at)) / 3600.0 < 24 then '<24h'
    when extract(epoch from (u.created_at - l.created_at)) / 3600.0 < 168 then '<7d'
    else '7d+'
  end as hours_to_signup,
  l.marketing_consent
from public.leads l
join public.funnel_lead_pseudonyms m on m.lead_id = l.id
left join public.profiles p on lower(trim(p.email)) = lower(trim(l.email))
left join auth.users u on u.id = p.id
where lower(trim(coalesce(l.email, ''))) <> 'demo@veta.pro';

comment on view public.funnel_leads_pseudo is
  'Pseudonymous demo/lead funnel for activation agents. No identifiers. Map pseudo_id to a lead only in Supabase, by Marco.';

revoke all on table public.funnel_leads_pseudo from public, anon, authenticated, service_role;
grant select on table public.funnel_leads_pseudo to service_role;

-- ---------------------------------------------------------------------------
-- 5. Role: analytics_readonly
-- ---------------------------------------------------------------------------
do $$
begin
  create role analytics_readonly nologin;
exception
  when duplicate_object then null;
end;
$$;

grant usage on schema public to analytics_readonly;
grant select on table public.funnel_users_pseudo to analytics_readonly;
grant select on table public.funnel_leads_pseudo to analytics_readonly;
grant execute on function public.get_funnel_activation_weekly() to analytics_readonly;

-- Login user + password + ALTER ROLE SET (read_only / statement_timeout) are
-- created by Marco outside this migration. See docs/funnel-users-pseudo.md.
-- ALTER ROLE settings on this NOLOGIN group do NOT inherit to members.

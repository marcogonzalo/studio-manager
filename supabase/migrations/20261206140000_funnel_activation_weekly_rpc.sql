-- Aggregates-only function for weekly activation cohorts.
-- AI agent entrypoint: returns signup_week, counts, and rates WITHOUT user identifiers.
-- Do NOT expose public.funnel_users (email/user_id) to agent credentials or model context.
-- Authorized for service_role (or future dedicated read-only role).

-- ---------------------------------------------------------------------------
-- Function: get_funnel_activation_weekly (AI agent entrypoint)
-- ---------------------------------------------------------------------------
create or replace function public.get_funnel_activation_weekly()
returns table (
  signup_week date,
  signups bigint,
  activated_7d bigint,
  activated_7d_rate numeric,
  fallback_30d bigint,
  fallback_30d_rate numeric,
  fallback_30d_only bigint,
  mature_7d boolean,
  mature_30d boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with base as (
    select
      (date_trunc('week', signup_at at time zone 'Europe/Madrid'))::date as signup_week,
      activated_7d,
      (sessions_30d >= 2 and project_updates_30d >= 1) as fallback_30d
    from public.funnel_users
  ),
  agg as (
    select
      signup_week,
      count(*)::bigint as signups,
      count(*) filter (where activated_7d)::bigint as activated_7d,
      count(*) filter (where fallback_30d)::bigint as fallback_30d,
      count(*) filter (where fallback_30d and not activated_7d)::bigint as fallback_30d_only,
      ((signup_week + interval '14 days') <= (timezone('Europe/Madrid', now()))::timestamp) as mature_7d,
      ((signup_week + interval '37 days') <= (timezone('Europe/Madrid', now()))::timestamp) as mature_30d
    from base
    group by signup_week
  )
  select
    signup_week,
    signups,
    activated_7d,
    case when signups = 0 then null else round(100.0 * activated_7d / signups, 1) end,
    fallback_30d,
    case when signups = 0 then null else round(100.0 * fallback_30d / signups, 1) end,
    fallback_30d_only,
    mature_7d,
    mature_30d
  from agg
  order by signup_week;
$$;

-- ---------------------------------------------------------------------------
-- Security: revoke public/anon/authenticated; grant service_role
-- ---------------------------------------------------------------------------
revoke all on function public.get_funnel_activation_weekly() from public, anon, authenticated;
grant execute on function public.get_funnel_activation_weekly() to service_role;

-- ---------------------------------------------------------------------------
-- Documentation
-- ---------------------------------------------------------------------------
comment on function public.get_funnel_activation_weekly() is
  'AI agent entrypoint: weekly signup cohorts (ISO week, Europe/Madrid) with primary 7d
   activation and fallback 30d counts. Safe for model context: aggregates only; no user_id,
   email, or other identifiers. Prefer this over funnel_users for any agent tooling.
   
   Columns:
   - signup_week: Monday of ISO week (Europe/Madrid timezone)
   - signups: total signups in that week
   - activated_7d: count meeting primary activation (project_created OR sample_reopened, AND budget_created OR supplier_created, within 7d)
   - activated_7d_rate: percentage with one decimal (null if signups=0)
   - fallback_30d: count meeting fallback criteria (sessions_30d>=2 AND project_updates_30d>=1)
   - fallback_30d_rate: percentage with one decimal (null if signups=0)
   - fallback_30d_only: count meeting fallback but NOT primary
   - mature_7d: true when cohort is at least 14 days old (primary window closed)
   - mature_30d: true when cohort is at least 37 days old (fallback window closed)
   
   Privacy: No PII. Excludes demo@veta.pro per funnel_users definition.
   Source: public.funnel_users (service_role only). Agents must NOT SELECT funnel_users.
   
   Caller considerations:
   - Small cohort sizes (< 10 signups/week) may reveal patterns about individual behavior;
     consider suppressing or aggregating further for external reporting.
   - Primary and fallback are NOT mutually exclusive; do not sum activated_7d + fallback_30d.
   - Report rates only for mature cohorts when applicable.
   
   Grant: service_role (default). For read-only analytics / agent role, Marco can:
   1. Create a dedicated role: CREATE ROLE analytics_readonly NOLOGIN;
   2. Grant execute: GRANT EXECUTE ON FUNCTION public.get_funnel_activation_weekly() TO analytics_readonly;
   3. Create user with that role: CREATE USER analytics_user WITH PASSWORD ''...''; GRANT analytics_readonly TO analytics_user;
   4. Use those credentials in a BI tool, agent runtime, or Supabase SQL Editor (read-only connection).';

# Manual Verification for `funnel_users_pseudo` / `funnel_leads_pseudo`

Pseudonymous per-user and per-lead funnel surfaces for activation agents. **No** `user_id`, email, name, or other identifiers in the result set. Map `pseudo_id` → person only in Supabase, by Marco.

## Prerequisites

- Supabase CLI installed; local database running (`pnpm run supabase:start:slim` or full)
- Migration applied: `pnpm run db:push`
- Related: `get_funnel_activation_weekly()` (see `docs/funnel-activation-weekly.md`)

## What agents may use

| Object                           | Privilege |
| -------------------------------- | --------- |
| `funnel_users_pseudo`            | `SELECT`  |
| `funnel_leads_pseudo`            | `SELECT`  |
| `get_funnel_activation_weekly()` | `EXECUTE` |

Agents must **not** receive credentials that can `SELECT` `funnel_users`, `leads_users`, `leads`, `profiles`, `user_events`, `funnel_user_pseudonyms`, or `funnel_lead_pseudonyms`.

## HTTPS gate (recommended for agents)

Many networks block outbound Postgres. Prefer the Veta App Router endpoint — agent uses HTTPS + a separate key; the DB URL never leaves the server.

```http
GET /api/analytics/funnel?resource=users|leads|weekly
Authorization: Bearer <ANALYTICS_AGENT_KEY>
```

Response: `{ "resource": "users", "rows": [ ... ] }`

| Env (Vercel)             | Purpose                                      |
| ------------------------ | -------------------------------------------- |
| `ANALYTICS_DATABASE_URL` | Postgres URI as `analytics_user` (pooler OK) |
| `ANALYTICS_AGENT_KEY`    | Long random secret for the agent only        |

**Pooler username:** on Supabase pooler hosts (`*.pooler.supabase.com`) the user must include the project ref:

`postgresql://analytics_user.<PROJECT_REF>:PASSWORD@aws-….pooler.supabase.com:5432/postgres`

Bare `analytics_user` → `FATAL: no tenant identifier provided` → API `500`.

Never put `service_role` or `ANALYTICS_DATABASE_URL` in the agent. Rotate the agent key if leaked.

## Marco: create the login user (outside migration)

`analytics_readonly` is a **NOLOGIN** group role. Session GUCs set on it do **not** apply to members. Create the login user yourself (used by Vercel via `ANALYTICS_DATABASE_URL`):

```sql
create user analytics_user with password '...'; -- store in a secret manager
grant analytics_readonly to analytics_user;
alter role analytics_user set default_transaction_read_only = on;
alter role analytics_user set statement_timeout = '5s';
```

Notes:

- `default_transaction_read_only` is a session guardrail; a client can still `SET default_transaction_read_only = off`. **Grants** are the real boundary.
- Prefer the HTTPS gate above. If connecting with `psql`/BI, use `analytics_user` — never `service_role`.

## Verification Steps

### 1. Objects exist

```sql
select relname, relkind
from pg_class
where relname in (
  'funnel_user_pseudonyms',
  'funnel_lead_pseudonyms',
  'funnel_users_pseudo',
  'funnel_leads_pseudo'
)
order by relname;

-- Expected: two 'r' (tables), two 'v' (views)
```

### 2. Row counts and unique pseudo_id (users)

```sql
select
  (select count(*) from public.funnel_users) as funnel_users_n,
  (select count(*) from public.funnel_users_pseudo) as pseudo_n,
  (select count(distinct pseudo_id) from public.funnel_users_pseudo) as distinct_pseudo;

-- Expected: funnel_users_n = pseudo_n = distinct_pseudo
-- Every pseudo_id non-null:
select count(*) from public.funnel_users_pseudo where pseudo_id is null;
-- Expected: 0
```

### 3. No identifier columns on either view

```sql
select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and table_name in ('funnel_users_pseudo', 'funnel_leads_pseudo')
  and column_name in (
    'user_id', 'email', 'name', 'studio', 'lead_id',
    'demo_access_token', 'full_name', 'referrer', 'landing_path'
  );

-- Expected: 0 rows
```

### 4. Weekly aggregates match `get_funnel_activation_weekly()`

Compare **row counts**, `activated_7d`, and fallback (`sessions_30d >= 2 AND project_updates_30d >= 1`) — **not** `stuck_on = 'fallback'`.

```sql
with from_pseudo as (
  select
    (date_trunc(
      'week',
      signup_date::timestamp at time zone 'Europe/Madrid'
    ) at time zone 'Europe/Madrid')::date as signup_week,
    count(*)::bigint as signups,
    count(*) filter (where activated_7d)::bigint as activated_7d,
    count(*) filter (
      where sessions_30d >= 2 and project_updates_30d >= 1
    )::bigint as fallback_30d
  from public.funnel_users_pseudo
  group by 1
),
from_rpc as (
  select signup_week, signups, activated_7d, fallback_30d
  from public.get_funnel_activation_weekly()
)
select
  coalesce(p.signup_week, r.signup_week) as signup_week,
  p.signups as pseudo_signups,
  r.signups as rpc_signups,
  p.activated_7d as pseudo_activated_7d,
  r.activated_7d as rpc_activated_7d,
  p.fallback_30d as pseudo_fallback_30d,
  r.fallback_30d as rpc_fallback_30d
from from_pseudo p
full outer join from_rpc r using (signup_week)
where p.signups is distinct from r.signups
   or p.activated_7d is distinct from r.activated_7d
   or p.fallback_30d is distinct from r.fallback_30d;

-- Expected: 0 rows
```

Note: `signup_date` is Europe/Madrid calendar date; weekly RPC truncates `signup_at` in Europe/Madrid. They should align for the same cohorts.

### 5. Stable pseudo_id + auto-create on signup

```sql
-- Capture one id, re-query, compare:
select pseudo_id from public.funnel_users_pseudo order by signup_date limit 1;
-- Re-run; same value expected.

-- After a new confirmed signup / profile insert:
-- select count(*) from public.funnel_user_pseudonyms where user_id = '<new profile id>';
-- Expected: 1
```

### 6. Grants: `analytics_readonly` vs denied tables

As a session that has only `analytics_readonly` (e.g. `SET ROLE analytics_readonly` from a privileged connection after `GRANT analytics_readonly TO <you>`):

```sql
-- Should succeed:
select count(*) from public.funnel_users_pseudo;
select count(*) from public.funnel_leads_pseudo;
select * from public.get_funnel_activation_weekly() limit 1;

-- Should fail (permission denied):
select count(*) from public.funnel_users;
select count(*) from public.leads_users;
select count(*) from public.leads;
select count(*) from public.profiles;
select count(*) from public.user_events;
select count(*) from public.funnel_user_pseudonyms;
select count(*) from public.funnel_lead_pseudonyms;
```

### 7. `anon` / `authenticated` cannot select

```sql
set role anon;
select count(*) from public.funnel_users_pseudo; -- fail
reset role;

set role authenticated;
select count(*) from public.funnel_users_pseudo; -- fail
reset role;
```

### 8. Demo exclusion on leads view

```sql
-- Via mapping + raw leads (service_role): demo email must not appear as a lead row in the pseudo view.
-- There is no email column on the view; check counts instead if you know demo lead exists:
select count(*) from public.leads where lower(trim(email)) = 'demo@veta.pro';
-- If > 0, funnel_leads_pseudo count should be (select count(*) from leads) - that count
-- (minus any other filtered rows; currently only demo email is filtered).
```

### 9. `stuck_on` / window sanity

```sql
select stuck_on, count(*)
from public.funnel_users_pseudo
group by 1
order by 1;

-- activated rows must have stuck_on is null:
select count(*)
from public.funnel_users_pseudo
where activated and stuck_on is not null;
-- Expected: 0

-- expired only when both windows closed:
select count(*)
from public.funnel_users_pseudo
where stuck_on = 'expired'
  and (primary_window_open or fallback_window_open);
-- Expected: 0
```

### 10. Sample project does not inflate `has_project` / `has_budget_or_supplier`

Fresh signups get one `projects.is_sample = true` row (plus seed budgets/suppliers). Those must not flip the structural flags. `activated_7d` stays false until real events fire.

```sql
-- service_role: users who only have sample project(s)
select
  f.user_id,
  f.has_project,
  f.has_budget_or_supplier,
  f.activated_7d,
  (
    select count(*) from public.projects pr
    where pr.user_id = f.user_id and pr.is_sample = false
  ) as real_projects
from public.funnel_users f
where exists (
  select 1 from public.projects pr
  where pr.user_id = f.user_id and pr.is_sample = true
)
and not exists (
  select 1 from public.projects pr
  where pr.user_id = f.user_id and pr.is_sample = false
);
-- Expected: has_project = false, has_budget_or_supplier = false, activated_7d = false
```

## Column reference

### `funnel_users_pseudo`

- `pseudo_id`, `plan`, `signup_date`, `last_active_date`, `days_since_active`, `days_since_signup`
- `has_project`, `has_budget_or_supplier`, `activated_7d`, `sessions_30d`, `project_updates_30d`
- `activated`, `activation_route`, `stage`
- `primary_window_open`, `fallback_window_open` (from exact `signup_at`, inclusive `<=`)
- `stuck_on`: `null` | `primary_no_project` | `primary_no_budget_or_supplier` | `fallback` | `expired`
- `requested_demo`, `opened_demo` (lead match by email; email never leaves the view)

**Note:** Signup sample projects (`projects.is_sample = true`) do **not** set `has_project` / `has_budget_or_supplier`. Those flags only count non-sample projects (and budgets / suppliers used on them). `activated_7d` / `stuck_on` stay event-based (`project_created` / `sample_reopened` / `budget_created` / `supplier_created`); seed still emits no events.

### `funnel_leads_pseudo`

- `pseudo_id`, `source`, `lead_locale`, `lead_created_date`, `demo_accessed_date`
- `signed_up`, `hours_to_signup` (`before_lead` | `<1h` | `<24h` | `<7d` | `7d+` | null)
- `marketing_consent`
- Excludes `demo@veta.pro`

## Privacy

A `pseudo_id` is still personal data under GDPR (Marco can link via the mapping table). Dates reduce re-identification vs exact timestamps but small cohorts can still single out a person. Internal use only; do not share rows outside.

## Security checklist

- [ ] Mapping tables: RLS on, no anon/authenticated policies, revoked from public/anon/authenticated
- [ ] Views: `security_invoker = false`, revoked from public/anon/authenticated
- [ ] `service_role` + `analytics_readonly` have `SELECT` on both pseudo views
- [ ] `analytics_readonly` has `EXECUTE` on `get_funnel_activation_weekly()`
- [ ] `analytics_readonly` has **no** select on PII tables or mapping tables
- [ ] Login user uses `analytics_readonly` only (not `service_role`)
- [ ] Agent tooling never logs or pastes rows into public channels

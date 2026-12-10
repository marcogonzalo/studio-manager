# Manual Verification for `get_funnel_activation_weekly()`

AI agent entrypoint for funnel activation. Returns **aggregates only** so agents never see `funnel_users` email/`user_id`.

## Prerequisites

- Supabase CLI installed and linked to local instance
- Local database running (`pnpm run supabase:start:slim` or full)
- Migration applied: `pnpm run db:push`

## Verification Steps

### 1. Function exists and is executable

```sql
-- As service_role (SQL Editor with service role connection):
SELECT proname, proowner::regrole, prosecdef, provolatile
FROM pg_proc
WHERE proname = 'get_funnel_activation_weekly';

-- Expected: 1 row, prosecdef = true (security definer), provolatile = 's' (stable)
```

### 2. Grants are correct

```sql
-- Check function grants:
SELECT grantee, privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name = 'get_funnel_activation_weekly';

-- Expected: service_role with EXECUTE
-- Should NOT show: public, anon, authenticated
```

### 3. Function returns aggregates only (no PII)

```sql
-- Call the function:
SELECT * FROM public.get_funnel_activation_weekly();

-- Verify columns returned:
-- - signup_week (date, ISO week Monday)
-- - signups (bigint, count)
-- - activated_7d (bigint, count)
-- - activated_7d_rate (numeric, percentage with 1 decimal or null)
-- - fallback_30d (bigint, count)
-- - fallback_30d_rate (numeric, percentage with 1 decimal or null)
-- - fallback_30d_only (bigint, count)
-- - mature_7d (boolean)
-- - mature_30d (boolean)

-- Verify NO columns: user_id, email, name, phone, address, or any identifier
```

### 4. Verify logic against funnel_users

```sql
-- Compare one week's results manually:
-- Pick a week from the function output, e.g., '2026-11-24'

-- Count signups for that week:
SELECT count(*)
FROM public.funnel_users
WHERE (date_trunc('week', signup_at at time zone 'Europe/Madrid'))::date = '2026-11-24';

-- Count activated_7d for that week:
SELECT count(*)
FROM public.funnel_users
WHERE (date_trunc('week', signup_at at time zone 'Europe/Madrid'))::date = '2026-11-24'
  AND activated_7d = true;

-- Count fallback_30d for that week:
SELECT count(*)
FROM public.funnel_users
WHERE (date_trunc('week', signup_at at time zone 'Europe/Madrid'))::date = '2026-11-24'
  AND (sessions_30d >= 2 AND project_updates_30d >= 1);

-- Compare these counts with the function output row for '2026-11-24'
```

### 5. Verify maturity flags

```sql
-- Check mature_7d is true for weeks >= 14 days old:
SELECT
  signup_week,
  mature_7d,
  (signup_week + interval '14 days') <= (timezone('Europe/Madrid', now()))::timestamp as expected_mature_7d
FROM public.get_funnel_activation_weekly()
WHERE signup_week >= current_date - 30;

-- mature_7d should equal expected_mature_7d for all rows

-- Check mature_30d is true for weeks >= 37 days old:
SELECT
  signup_week,
  mature_30d,
  (signup_week + interval '37 days') <= (timezone('Europe/Madrid', now()))::timestamp as expected_mature_30d
FROM public.get_funnel_activation_weekly()
WHERE signup_week >= current_date - 45;

-- mature_30d should equal expected_mature_30d for all rows
```

### 6. Verify demo account exclusion

```sql
-- Verify demo@veta.pro is excluded (should return 0):
SELECT count(*)
FROM public.funnel_users
WHERE lower(email) = 'demo@veta.pro';

-- Expected: 0 (already excluded by funnel_users view)
```

### 7. Verify rates calculation

```sql
-- Check rates are rounded to 1 decimal and null-safe:
SELECT
  signup_week,
  signups,
  activated_7d,
  activated_7d_rate,
  round(100.0 * activated_7d / NULLIF(signups, 0), 1) as expected_rate
FROM public.get_funnel_activation_weekly()
WHERE signup_week >= current_date - 30;

-- activated_7d_rate should equal expected_rate for all rows
```

## Edge Cases to Check

1. **Week with zero signups** (unlikely but possible): rate columns should be null
2. **Week with 100% activation**: rate should be 100.0
3. **Week with users meeting both primary and fallback**:
   - activated_7d should count them once
   - fallback_30d should count them once
   - fallback_30d_only should NOT count them
   - **Never sum activated_7d + fallback_30d**

## Production Verification (Marco only)

After migration is applied to production:

1. Run the function in Supabase SQL Editor (service role connection)
2. Verify results match expected cohorts from internal analytics
3. Share aggregate results with Growth / agents (never raw funnel_users)
4. Consider creating a dedicated read-only role per the function's comment
5. Agent tooling must call this RPC only — never `SELECT` from `funnel_users`

## Security Checklist

- [ ] Function is SECURITY DEFINER with fixed search_path
- [ ] Public, anon, authenticated roles have NO execute privilege
- [ ] Service_role has execute privilege
- [ ] Function returns NO user_id, email, or other identifiers
- [ ] Agents do not receive SELECT on `funnel_users`
- [ ] Small cohort size consideration documented in comment
- [ ] Demo account (demo@veta.pro) is excluded

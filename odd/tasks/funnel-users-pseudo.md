# Pseudonymous funnel views for activation agents

Objective: Give activation agents per-user / per-lead rows without identifiers.
Branch: `feat/funnel-users-pseudo`
Delivery: ask-on-risk · single work-unit commit
Test runner: SQL acceptance in local Supabase (`pnpm run db:push`)

## Specs

- S1: Mapping tables `funnel_user_pseudonyms` and `funnel_lead_pseudonyms` with random `pseudo_id`, RLS on, no anon/authenticated policies, revoke public/anon/authenticated, backfill, SECURITY DEFINER insert triggers, `created_at` on both, grant select on mapping tables to `service_role` only (Marco remap).
- S2: View `funnel_users_pseudo` — dates not timestamps; windows from exact timestamps with `<=`; `stuck_on` in {null, primary_no_project, primary_no_budget_or_supplier, fallback, expired}; `requested_demo` / `opened_demo` via EXISTS on leads by email; no identifiers; `security_invoker=false`; grant select to `service_role` + `analytics_readonly`.
- S3: View `funnel_leads_pseudo` — dates; bucketed `hours_to_signup`; exclude `demo@veta.pro`; no `user_pseudo_id` / identifiers; same grants as user view.
- S4: Role `analytics_readonly` NOLOGIN (idempotent); grant select on both pseudo views + execute on `get_funnel_activation_weekly()`; USAGE on schema public; nothing on PII tables / mapping tables. Login-user `ALTER ROLE SET` documented for Marco (not on NOLOGIN group).
- S5: `docs/funnel-users-pseudo.md` with verification steps; do not change `funnel_users`, `leads_users`, or weekly RPC body.

## Tasks

- T1 [S1-S4] inline · done · migration `20261211115422_funnel_users_pseudo.sql`
- T2 [S5] inline · done · `docs/funnel-users-pseudo.md`
- T3 [S1-S4] inline · done · local supabase start applied migration; acceptance SQL green (counts, no PII cols, weekly match, role deny, seed stuck_on/demo flags)

## Log

- L1: Original funnel_users_pseudo spec + negotiated deltas: date truncation, window bools from exact ts, hours buckets, requested_demo/opened_demo on users view, stuck_on expired, demo filter on leads, <= boundaries, SECURITY DEFINER triggers, grant wording, acceptance fallback wording, created_at on lead map, analytics_user SET in docs not NOLOGIN group.
- L2: Implemented on `feat/funnel-users-pseudo`. Tightened grants: revoke ALL from service_role then GRANT SELECT only (Supabase defaults otherwise give ALL). Seeded local user/lead: stuck_on=`primary_no_budget_or_supplier`, requested_demo/opened_demo true, weekly mismatch 0.
- L3: Work-unit commit `6c03fef`. Independent verify pass (no blockers). Not pushed.

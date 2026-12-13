-- funnel_users_pseudo is security_invoker=false but selects from funnel_users.
-- With funnel_users security_invoker=on, nested access still checks the session
-- user (analytics_user) against profiles/user_events → permission denied.
-- Restore owner-privilege evaluation on funnel_users (service_role analytics view).

alter view public.funnel_users set (security_invoker = false);

comment on view public.funnel_users is
  'Funnel analytics. PRIMARY: project_created (or sample_reopened) + budget_created/supplier_created within 7d of signup. SECONDARY: 2+ logins + 1+ project_updated within 30d. Excludes demo@veta.pro. Service role only. security_invoker=false so nested funnel_users_pseudo can run as view owner.';

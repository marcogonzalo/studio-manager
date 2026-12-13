-- funnel_users / leads_users join auth.users (and profiles). With
-- security_invoker=false (needed so funnel_users_pseudo can nest them),
-- SELECT for anon/authenticated would expose auth.users → advisor
-- auth_users_exposed. These views were always meant for service_role only.

revoke all on table public.funnel_users from public, anon, authenticated;
revoke all on table public.leads_users from public, anon, authenticated;

grant select on table public.funnel_users to service_role;
grant select on table public.leads_users to service_role;

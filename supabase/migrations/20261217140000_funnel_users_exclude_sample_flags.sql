-- Exclude signup sample projects (projects.is_sample) from funnel structural
-- flags has_project / has_budget_or_supplier. activated_7d already ignores the
-- sample because seed emits no user_events; these flags were still true for
-- every fresh signup that only has the seeded sample + its budgets/suppliers.
--
-- stage / stuck_on / activated_* stay event-based (unchanged). Response shape
-- unchanged. funnel_users_pseudo keeps selecting the same column names.

create or replace view public.funnel_users
with (security_invoker = false)
as
select
  p.id as user_id,
  p.email,
  coalesce(pa_recent.plan_code, 'BASE') as plan,
  u.created_at as signup_at,
  latest_event.last_active_at,
  case
    when latest_event.last_active_at is null then null
    else date_part('day', now() - latest_event.last_active_at)::int
  end as days_since_active,

  exists(
    select 1
    from projects pr
    where pr.user_id = p.id
      and pr.is_sample = false
    limit 1
  ) as has_project,

  (
    exists(
      select 1
      from project_budget_lines pbl
      join projects pr on pr.id = pbl.project_id
      where pr.user_id = p.id
        and pr.is_sample = false
      limit 1
    )
    -- Suppliers are account-scoped. Exclude those only used on sample projects
    -- (signup seed). Keep catalog-only suppliers and any used on a real project.
    or exists(
      select 1
      from suppliers s
      where s.user_id = p.id
        and (
          exists (
            select 1
            from products prod
            join project_items pi on pi.product_id = prod.id
            join projects pr on pr.id = pi.project_id
            where prod.supplier_id = s.id
              and pr.user_id = p.id
              and pr.is_sample = false
          )
          or exists (
            select 1
            from purchase_orders po
            join projects pr on pr.id = po.project_id
            where po.supplier_id = s.id
              and pr.user_id = p.id
              and pr.is_sample = false
          )
          or exists (
            select 1
            from project_budget_lines pbl
            join projects pr on pr.id = pbl.project_id
            where pbl.supplier_id = s.id
              and pr.user_id = p.id
              and pr.is_sample = false
          )
          or (
            not exists (
              select 1
              from products prod
              join project_items pi on pi.product_id = prod.id
              join projects pr on pr.id = pi.project_id
              where prod.supplier_id = s.id
                and pr.user_id = p.id
                and pr.is_sample = true
            )
            and not exists (
              select 1
              from purchase_orders po
              join projects pr on pr.id = po.project_id
              where po.supplier_id = s.id
                and pr.user_id = p.id
                and pr.is_sample = true
            )
            and not exists (
              select 1
              from project_budget_lines pbl
              join projects pr on pr.id = pbl.project_id
              where pbl.supplier_id = s.id
                and pr.user_id = p.id
                and pr.is_sample = true
            )
          )
        )
      limit 1
    )
  ) as has_budget_or_supplier,

  primary_act.primary_7d as activated_7d,

  (
    select count(*)
    from user_events ue
    where ue.user_id = p.id
      and ue.event = 'login'
      and ue.created_at >= u.created_at
      and ue.created_at <= u.created_at + interval '30 days'
  ) as sessions_30d,

  (
    select count(*)
    from user_events ue
    where ue.user_id = p.id
      and ue.event = 'project_updated'
      and ue.created_at >= u.created_at
      and ue.created_at <= u.created_at + interval '30 days'
  ) as project_updates_30d,

  (
    primary_act.primary_7d
    or secondary_act.secondary_30d
  ) as activated,

  case
    when primary_act.primary_7d then 'primary'
    when secondary_act.secondary_30d then 'secondary'
    else null
  end as activation_route,

  case
    when primary_act.primary_7d or secondary_act.secondary_30d then 'activated'
    when latest_event.last_active_at is not null
      and date_part('day', now() - latest_event.last_active_at)::int <= 30 then 'habitual'
    when coalesce(pa_recent.plan_code, 'BASE') in ('PRO', 'STUDIO') then 'paid'
    else 'signup'
  end as stage
from profiles p
join auth.users u on u.id = p.id
left join lateral (
  select max(created_at) as last_active_at
  from user_events ue
  where ue.user_id = p.id
) latest_event on true
left join lateral (
  select pl.code as plan_code
  from plan_assignments pa
  join plans pl on pl.id = pa.plan_id
  where pa.user_id = p.id
    and pa.assigned_at <= now()
  order by pa.assigned_at desc
  limit 1
) pa_recent on true
left join lateral (
  select
    (
      (
        exists(
          select 1 from user_events ue
          where ue.user_id = p.id
            and ue.event = 'project_created'
            and ue.created_at >= u.created_at
            and ue.created_at <= u.created_at + interval '7 days'
        )
        and exists(
          select 1 from user_events ue
          where ue.user_id = p.id
            and ue.event in ('budget_created', 'supplier_created')
            and ue.created_at >= u.created_at
            and ue.created_at <= u.created_at + interval '7 days'
        )
      )
      or
      (
        exists(
          select 1 from user_events ue
          where ue.user_id = p.id
            and ue.event = 'sample_reopened'
            and ue.created_at >= u.created_at
            and ue.created_at <= u.created_at + interval '7 days'
        )
        and exists(
          select 1 from user_events ue
          where ue.user_id = p.id
            and ue.event in ('budget_created', 'supplier_created')
            and ue.created_at >= u.created_at
            and ue.created_at <= u.created_at + interval '7 days'
        )
      )
    ) as primary_7d
) primary_act on true
left join lateral (
  select
    (
      (
        select count(*)
        from user_events ue
        where ue.user_id = p.id
          and ue.event = 'login'
          and ue.created_at >= u.created_at
          and ue.created_at <= u.created_at + interval '30 days'
      ) >= 2
      and
      (
        select count(*)
        from user_events ue
        where ue.user_id = p.id
          and ue.event = 'project_updated'
          and ue.created_at >= u.created_at
          and ue.created_at <= u.created_at + interval '30 days'
      ) >= 1
    ) as secondary_30d
) secondary_act on true
where lower(coalesce(p.email, '')) <> 'demo@veta.pro';

comment on view public.funnel_users is
  'Funnel analytics. PRIMARY: project_created (or sample_reopened) + budget_created/supplier_created within 7d of signup. SECONDARY: 2+ logins + 1+ project_updated within 30d. has_project / has_budget_or_supplier ignore projects.is_sample (and sample-only supplier usage). Excludes demo@veta.pro. Service role only. security_invoker=false so nested funnel_users_pseudo can run as view owner.';

revoke all on table public.funnel_users from public, anon, authenticated;
grant select on table public.funnel_users to service_role;

-- Payroll has its own permission. Other staff permissions are preserved.
alter table public.admin_permissions add column can_access_payroll boolean not null default false;
do $$
begin
  if (select count(*) from auth.users u join public.admin_permissions ap on ap.user_id=u.id
      where lower(u.email) in ('carlosjmr12@gmail.com','enmanuel2050@gmail.com')) <> 2 then
    raise exception 'Verify the two authorized Payroll administrator accounts before applying.';
  end if;
end $$;
update public.admin_permissions ap set can_access_payroll=exists(
  select 1 from auth.users u where u.id=ap.user_id and lower(u.email) in ('carlosjmr12@gmail.com','enmanuel2050@gmail.com')
);

-- Invoker is sufficient: users can read only their own admin_permissions row.
create function public.can_access_payroll() returns boolean language sql stable security invoker set search_path = '' as $$
  select exists(select 1 from public.admin_permissions ap where ap.user_id=(select auth.uid()) and ap.can_access_payroll=true);
$$;
revoke all on function public.can_access_payroll() from public,anon;
grant execute on function public.can_access_payroll() to authenticated,service_role;

-- Keep worker self-service policies and all non-Payroll policies unchanged.
do $$
declare policy_row record; sql text; proc_row record;
begin
  for policy_row in select * from pg_policies where schemaname='public'
    and (tablename like 'payroll\_%' escape '\' or tablename like 'contractor_paystub%')
    and (coalesce(qual,'') like '%can_delete_workers%' or coalesce(with_check,'') like '%can_delete_workers%')
  loop
    sql:=format('alter policy %I on public.%I',policy_row.policyname,policy_row.tablename);
    if policy_row.qual is not null then sql:=sql||' using ('||replace(policy_row.qual,'can_delete_workers()','can_access_payroll()')||')'; end if;
    if policy_row.with_check is not null then sql:=sql||' with check ('||replace(policy_row.with_check,'can_delete_workers()','can_access_payroll()')||')'; end if;
    execute sql;
  end loop;
  for proc_row in select proc.oid from pg_proc proc join pg_namespace n on n.oid=proc.pronamespace
    where n.nspname='public' and proc.proname in (
      'next_contractor_paystub_number','import_payroll_gusto_directory','get_payroll_cts_week','link_payroll_cts_source',
      'prepare_contractor_paystub','check_payroll_weekly_preparation','save_payroll_weekly_preparation','confirm_owned_hourly_per_diem'
    ) and proc.prosrc like '%can_delete_workers()%'
  loop
    execute replace(pg_get_functiondef(proc_row.oid),'can_delete_workers()','can_access_payroll()');
  end loop;
end $$;
notify pgrst,'reload schema';

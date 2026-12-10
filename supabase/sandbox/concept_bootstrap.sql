-- Test branch only. This file is deliberately outside migrations/.
-- Never run against the existing UTS database. Refuse existing application tables.
do $$ begin
  if to_regclass('public.workers') is not null or to_regclass('public.admin_permissions') is not null then
    raise exception 'Sandbox bootstrap requires an empty application database';
  end if;
end $$;

create table public.admin_permissions (
  user_id uuid primary key references auth.users(id),
  can_edit_workers boolean not null default false,
  can_delete_workers boolean not null default false,
  can_access_payroll boolean not null default false
);
create table public.workers (
  id uuid primary key,
  name text not null,
  email text,
  auth_user_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create table public.client_users (
  user_id uuid primary key references auth.users(id),
  client_name text,
  recruiter_name text,
  is_active boolean not null default false,
  can_view_cts_jobs boolean not null default false
);
create table public.cts_job_candidates (
  id uuid primary key,
  worker_id uuid not null references public.workers(id),
  cts_job_id uuid,
  payment_type text check (payment_type in ('W2','1099')),
  rate_snapshot numeric,
  per_diem_snapshot text,
  hiring_mode text not null default 'owned',
  candidate_status text not null default 'placed'
);
alter table public.admin_permissions enable row level security;
alter table public.workers enable row level security;
alter table public.client_users enable row level security;
alter table public.cts_job_candidates enable row level security;
revoke all on public.admin_permissions,public.workers,public.client_users,public.cts_job_candidates from anon,authenticated;
grant select on public.admin_permissions,public.workers,public.client_users,public.cts_job_candidates to authenticated;
create policy sandbox_own_permissions on public.admin_permissions for select to authenticated using(user_id=(select auth.uid()));
create policy sandbox_own_client on public.client_users for select to authenticated using(user_id=(select auth.uid()));
create policy sandbox_payroll_workers on public.workers for select to authenticated using(exists(select 1 from public.admin_permissions p where p.user_id=(select auth.uid()) and p.can_access_payroll));
create policy sandbox_payroll_assignments on public.cts_job_candidates for select to authenticated using(exists(select 1 from public.admin_permissions p where p.user_id=(select auth.uid()) and p.can_access_payroll));

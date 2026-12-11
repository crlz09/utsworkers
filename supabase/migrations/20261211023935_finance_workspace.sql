begin;
create schema finance_private;
revoke all on schema finance_private from public,anon,authenticated;
-- Membership is provisioned separately for the two verified account IDs.
-- It cannot be read or changed through the public Data API.
create table finance_private.allowed_users(user_id uuid primary key references auth.users(id));
revoke all on finance_private.allowed_users from public,anon,authenticated;
create function finance_private.can_access() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from finance_private.allowed_users a where a.user_id=(select auth.uid()));
$$;
create function public.finance_can_access() returns boolean language sql stable security invoker set search_path='' as $$
 select finance_private.can_access();
$$;
revoke all on function public.finance_can_access() from public,anon;
grant execute on function public.finance_can_access() to authenticated;
create table public.finance_entries(
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('invoice','referral')),
 reference_date date not null,
 description text not null check(length(btrim(description)) between 1 and 300),
 amount numeric(14,2) not null check(amount>=0),
 payroll_cost numeric(14,2) not null default 0 check(payroll_cost>=0),
 issued_at date,paid_at date,
 notes text not null default '' check(length(notes)<=2000),
 source_ref text unique,source_url text,
 voided boolean not null default false,
 version integer not null default 1,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 created_by uuid references auth.users,updated_by uuid references auth.users,
 check(paid_at is null or issued_at is null or paid_at>=issued_at)
);
create table public.finance_expenses(
 id uuid primary key default gen_random_uuid(),
 reference_date date not null,
 description text not null check(length(btrim(description)) between 1 and 300),
 category text not null default 'other' check(category in ('equipment','training','insurance','fees','other')),
 amount numeric(14,2) check(amount>=0),
 notes text not null default '' check(length(notes)<=2000),
 source_ref text unique,source_url text,
 voided boolean not null default false,
 version integer not null default 1,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 created_by uuid references auth.users,updated_by uuid references auth.users
);
create table public.finance_annotations(
 id uuid primary key default gen_random_uuid(),reference_date date not null,
 description text not null check(length(btrim(description)) between 1 and 2000),
 kind text not null check(kind in ('obligation','included_adjustment')),
 amount numeric(14,2) check(amount>=0),source_ref text unique,source_url text
);
create table public.finance_changes(
 id bigint generated always as identity primary key,
 record_table text not null,record_id uuid not null,
 actor uuid references auth.users,changed_at timestamptz not null default now(),
 old_value jsonb,new_value jsonb not null
);
create index finance_entries_reference_date on public.finance_entries(reference_date desc);
create index finance_expenses_reference_date on public.finance_expenses(reference_date desc);
create index finance_changes_record on public.finance_changes(record_id,changed_at desc);
alter table public.finance_entries enable row level security;
alter table public.finance_expenses enable row level security;
alter table public.finance_annotations enable row level security;
alter table public.finance_changes enable row level security;
revoke all on public.finance_entries,public.finance_expenses,public.finance_annotations,public.finance_changes from anon,authenticated;
grant select,insert,update on public.finance_entries,public.finance_expenses to authenticated;
grant select on public.finance_annotations,public.finance_changes to authenticated;
grant all on public.finance_entries,public.finance_expenses,public.finance_annotations,public.finance_changes to service_role;
create policy finance_entries_admin on public.finance_entries for all to authenticated
 using((select public.finance_can_access())) with check((select public.finance_can_access()));
create policy finance_expenses_admin on public.finance_expenses for all to authenticated
 using((select public.finance_can_access())) with check((select public.finance_can_access()));
create policy finance_annotations_admin on public.finance_annotations for select to authenticated using((select public.finance_can_access()));
create policy finance_changes_admin on public.finance_changes for select to authenticated using((select public.finance_can_access()));
create function finance_private.guard_record() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.created_by:=auth.uid();new.created_at:=now();new.version:=1;
 else
  new.id:=old.id;new.created_by:=old.created_by;new.created_at:=old.created_at;
  new.source_ref:=old.source_ref;new.source_url:=old.source_url;new.version:=old.version+1;
 end if;
 new.updated_by:=auth.uid();new.updated_at:=now();return new;
end;$$;
-- Restricted trigger-only definer appends history. Clients have no audit write grant.
create function finance_private.audit_record() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.finance_changes(record_table,record_id,actor,old_value,new_value)
 values(tg_table_name,new.id,auth.uid(),case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));
 return new;
end;$$;
create trigger finance_entries_guard before insert or update on public.finance_entries for each row execute function finance_private.guard_record();
create trigger finance_expenses_guard before insert or update on public.finance_expenses for each row execute function finance_private.guard_record();
create trigger finance_entries_audit after insert or update on public.finance_entries for each row execute function finance_private.audit_record();
create trigger finance_expenses_audit after insert or update on public.finance_expenses for each row execute function finance_private.audit_record();
grant usage on schema finance_private to authenticated;
revoke all on all functions in schema finance_private from public,anon,authenticated;
grant execute on function finance_private.guard_record(),finance_private.can_access() to authenticated;
-- One MVCC snapshot keeps totals consistent across both sets of records and
-- avoids the Data API's default row limit silently truncating the ledger.
create function public.finance_snapshot() returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if not public.finance_can_access() then raise insufficient_privilege using message='Acceso a Finanzas no autorizado';end if;
 return jsonb_build_object(
  'entries',coalesce((select jsonb_agg(to_jsonb(e) order by e.reference_date desc,e.id) from public.finance_entries e),'[]'::jsonb),
  'expenses',coalesce((select jsonb_agg(to_jsonb(e) order by e.reference_date desc,e.id) from public.finance_expenses e),'[]'::jsonb),
  'annotations',coalesce((select jsonb_agg(to_jsonb(e) order by e.reference_date desc,e.id) from public.finance_annotations e),'[]'::jsonb)
 );
end;$$;
revoke all on function public.finance_snapshot() from public,anon;
grant execute on function public.finance_snapshot() to authenticated;
notify pgrst,'reload schema';
commit;

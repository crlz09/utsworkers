-- Independent experimental module. Does not alter payroll, workers or invoices.
begin;
create schema if not exists concept_private;
revoke all on schema concept_private from public, anon, authenticated;

create function public.concept_can_access() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists(select 1 from public.admin_permissions ap
    where ap.user_id = (select auth.uid())
      and coalesce((to_jsonb(ap)->>'can_access_payroll')::boolean, ap.can_delete_workers, false));
$$;
revoke all on function public.concept_can_access() from public, anon;
grant execute on function public.concept_can_access() to authenticated;

create table public.concept_payrolls (
  id uuid primary key,
  week_ending date not null unique check (extract(isodow from week_ending) = 7),
  status text not null default 'Draft' check (status in ('Draft','Reviewed','Approved','Exported','Paid')),
  payload jsonb not null,
  version integer not null default 1,
  created_by uuid not null default auth.uid() references auth.users,
  updated_by uuid not null default auth.uid() references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz,
  change_reason text not null default ''
);
create table public.concept_aliases (
  source_key text primary key check(length(source_key) between 1 and 300),
  worker_id uuid not null references public.workers(id),
  updated_at timestamptz not null default now()
);
create table public.concept_defaults (
  scope text not null check (scope in ('project','worker')),
  scope_key text not null check(length(scope_key) between 1 and 300),
  terms jsonb not null,
  updated_at timestamptz not null default now(),
  primary key(scope,scope_key)
);
create table public.concept_audit (
  id uuid primary key default gen_random_uuid(),
  payroll_id uuid references public.concept_payrolls(id),
  actor uuid not null references auth.users,
  created_at timestamptz not null default now(),
  action text not null,
  old_value jsonb,
  new_value jsonb,
  reason text not null default ''
);
create index concept_audit_payroll_date on public.concept_audit(payroll_id,created_at desc);

alter table public.concept_payrolls enable row level security;
alter table public.concept_aliases enable row level security;
alter table public.concept_defaults enable row level security;
alter table public.concept_audit enable row level security;
revoke all on public.concept_payrolls,public.concept_aliases,public.concept_defaults,public.concept_audit from anon,authenticated;
grant select,insert,update on public.concept_payrolls,public.concept_aliases,public.concept_defaults to authenticated;
grant select on public.concept_audit to authenticated;
create policy concept_payroll_admin on public.concept_payrolls for all to authenticated
using ((select public.concept_can_access())) with check ((select public.concept_can_access()));
create policy concept_alias_admin on public.concept_aliases for all to authenticated
using ((select public.concept_can_access())) with check ((select public.concept_can_access()));
create policy concept_defaults_admin on public.concept_defaults for all to authenticated
using ((select public.concept_can_access())) with check ((select public.concept_can_access()));
create policy concept_audit_read on public.concept_audit for select to authenticated
using ((select public.concept_can_access()));

-- Database independently recalculates all monetary components before review or
-- approval. API clients cannot bypass validation by changing a UI status flag.
create function concept_private.validate_payroll(p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare r jsonb; a jsonb; k text; n numeric; pd numeric; pay numeric; bill numeric;
  billing numeric := 0; seen text[] := '{}'; key text; included boolean;
begin
  if jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') = 0 then
    raise exception 'Import CTS hours first';
  end if;
  for r in select value from jsonb_array_elements(p->'rows') loop
    included:=coalesce((r->>'paymentIncluded')::boolean,true);
    if (included and (coalesce(r->>'workerId','') = '' or not exists(select 1 from public.workers where id=(r->>'workerId')::uuid)
       or coalesce(r->>'employmentType','') not in ('1099','W2'))) or coalesce(btrim(r->>'project'),'') = '' then
      raise exception 'Resolve worker, project and employment type';
    end if;
    if not included and (coalesce(btrim(r->>'sourceName'),'')='' or length(coalesce(btrim(r->>'paymentExclusionReason'),''))<5) then raise exception 'Explain payroll exclusion'; end if;
    key := coalesce(nullif(r->>'workerId',''),r->>'sourceName') || ':' || (r->>'project');
    if key=any(seen) then raise exception 'Duplicate worker/project'; end if;
    seen := array_append(seen,key);
    foreach k in array array['regular','overtime','doubleTime','billRate','extras','deductions','serviceFee','billPerDiem','billAdjustment'] loop
      if coalesce(r->>k,'') !~ '^\d+(\.\d{1,6})?$' then raise exception 'Invalid or missing numeric input: %',k; end if;
    end loop;
    if included and (coalesce(r->>'payRate','') !~ '^\d+(\.\d{1,6})?$' or coalesce(nullif(r->>'payRate',''),'0')::numeric <= 0) then raise exception 'Missing pay rate'; end if;
    if (r->>'billRate')::numeric <= 0 or
       (r->>'regular')::numeric+(r->>'overtime')::numeric+(r->>'doubleTime')::numeric > 168 then
      raise exception 'Invalid hours or rates';
    end if;
    foreach k in array array['otMultiplier','otBillRate'] loop
      if (included or k='otBillRate') and (r->>'overtime')::numeric > 0 and
        (coalesce(r->>k,'') !~ '^\d+(\.\d{1,6})?$' or coalesce(nullif(r->>k,''),'0')::numeric <= 0) then raise exception 'Missing overtime rate'; end if;
    end loop;
    foreach k in array array['dtMultiplier','dtBillRate'] loop
      if (included or k='dtBillRate') and (r->>'doubleTime')::numeric > 0 and
        (coalesce(r->>k,'') !~ '^\d+(\.\d{1,6})?$' or coalesce(nullif(r->>k,''),'0')::numeric <= 0) then raise exception 'Missing double time rate'; end if;
    end loop;
    if coalesce((r->>'billingConfirmed')::boolean,false) is not true or coalesce((r->>'paymentConfirmed')::boolean,false) is not true then
      raise exception 'Confirm payment and billing rules';
    end if;
    if included and r->>'employmentType'='W2' and coalesce((r->>'w2Reviewed')::boolean,false) is not true then raise exception 'Review W2 separately'; end if;
    if included and r->>'employmentType'='1099' and coalesce(r->>'gustoCode','')='' then raise exception 'Missing Gusto identifier'; end if;
    if included and (r->>'deductions')::numeric > 0 then raise exception 'Deduction treatment is unresolved'; end if;
    foreach k in array array['regular','overtime','doubleTime'] loop
      if r->'sourceHours'->>k is null then raise exception 'Missing source hours'; end if;
      if (r->>k)::numeric is distinct from (r->'sourceHours'->>k)::numeric and coalesce(btrim(r->>'hoursReason'),'')='' then raise exception 'Explain CTS hours override'; end if;
    end loop;
    if included and coalesce(r->>'perDiemType','') not in ('none','hourly','daily','fixed') then raise exception 'Missing per diem type'; end if;
    if not included then pd:=0;
    elsif coalesce(r->>'perDiemOverride','')<>'' then
      if r->>'perDiemOverride' !~ '^\d+(\.\d{1,6})?$' then raise exception 'Invalid per diem override'; end if;
      pd:=round((r->>'perDiemOverride')::numeric*100);
    elsif r->>'perDiemType'='none' then pd:=0;
    elsif r->>'perDiemType'='fixed' then
      if coalesce(r->>'fixedPerDiem','') !~ '^\d+(\.\d{1,6})?$' then raise exception 'Missing fixed per diem'; end if;
      pd:=round((r->>'fixedPerDiem')::numeric*100);
    else
      k:=case when r->>'perDiemType'='hourly' then 'eligibleHours' else 'eligibleDays' end;
      if coalesce(r->>k,'') !~ '^\d+(\.\d{1,6})?$' or coalesce(r->>'perDiemRate','') !~ '^\d+(\.\d{1,6})?$' then raise exception 'Missing per diem inputs'; end if;
      pd:=round((r->>k)::numeric*(r->>'perDiemRate')::numeric*100);
    end if;
    pay:=case when included then round((r->>'regular')::numeric*(r->>'payRate')::numeric*100)+pd+round((r->>'extras')::numeric*100) else 0 end;
    bill:=round((r->>'regular')::numeric*(r->>'billRate')::numeric*100)+round((r->>'serviceFee')::numeric*100)+round((r->>'billPerDiem')::numeric*100)+round((r->>'billAdjustment')::numeric*100);
    if (r->>'overtime')::numeric>0 then
      if included then pay:=pay+round((r->>'overtime')::numeric*(r->>'payRate')::numeric*(r->>'otMultiplier')::numeric*100); end if;
      bill:=bill+round((r->>'overtime')::numeric*(r->>'otBillRate')::numeric*100);
    end if;
    if (r->>'doubleTime')::numeric>0 then
      if included then pay:=pay+round((r->>'doubleTime')::numeric*(r->>'payRate')::numeric*(r->>'dtMultiplier')::numeric*100); end if;
      bill:=bill+round((r->>'doubleTime')::numeric*(r->>'dtBillRate')::numeric*100);
    end if;
    if pay<0 or bill<0 then raise exception 'Unexpected negative amount'; end if;
    if r->>'sourceBilling' is not null and bill<>round((r->>'sourceBilling')::numeric*100) and coalesce(btrim(r->>'billingReason'),'')='' then raise exception 'Explain inconsistent billing'; end if;
    billing:=billing+bill;
  end loop;
  for a in select value from jsonb_array_elements(p->'adjustments') loop
    if coalesce((a->>'confirmed')::boolean,false) is not true or coalesce(a->>'amount','') !~ '^\d+(\.\d{1,6})?$' then raise exception 'Confirm invoice adjustments'; end if;
    billing:=billing+round((a->>'amount')::numeric*100);
  end loop;
  if p->>'sourceTotal' is not null and billing<>round((p->>'sourceTotal')::numeric*100) and coalesce(btrim(p->>'reconciliationReason'),'')='' then raise exception 'Reconcile CTS total'; end if;
  if exists(select 1 from jsonb_array_elements(p->'rows') as entries(value) group by entries.value->>'workerId'
    having sum((entries.value->>'regular')::numeric+(entries.value->>'overtime')::numeric+(entries.value->>'doubleTime')::numeric)>168) then raise exception 'Combined worker hours exceed 168'; end if;
end;
$$;

create function concept_private.guard_payroll() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare r jsonb; k text;
begin
  if not public.concept_can_access() then raise exception 'Payroll administrator access required'; end if;
  if pg_column_size(new.payload)>2000000 or jsonb_typeof(new.payload->'rows') is distinct from 'array'
     or jsonb_typeof(new.payload->'adjustments') is distinct from 'array' then raise exception 'Invalid payroll document'; end if;
  -- Strict allowlists prevent importing entire template rows or tax columns.
  for k in select jsonb_object_keys(new.payload) loop
    if k<>all(array['rows','adjustments','sourceTotal','reconciliationReason']) then raise exception 'Unknown payroll field'; end if;
  end loop;
  for r in select value from jsonb_array_elements(new.payload->'rows') loop
    for k in select jsonb_object_keys(r) loop
      if k<>all(array['id','workerId','paymentIncluded','paymentExclusionReason','sourceName','sourceRow','project','employmentType','regular','overtime','doubleTime','payRate','billRate','otBillRate','dtBillRate','otMultiplier','dtMultiplier','perDiemType','perDiemRate','eligibleHours','eligibleDays','fixedPerDiem','perDiemOverride','extras','deductions','serviceFee','billPerDiem','billAdjustment','payFrom','notes','hoursReason','billingReason','gustoCode','paymentConfirmed','billingConfirmed','w2Reviewed','sourceHours','sourceBilling','sourceNotes']) then raise exception 'Unknown payroll row field'; end if;
      if jsonb_typeof(r->k) in ('object','array') and k<>'sourceHours' then raise exception 'Nested payroll field is not allowed'; end if;
    end loop;
    if r->'sourceHours' is not null then
      for k in select jsonb_object_keys(r->'sourceHours') loop
        if k<>all(array['regular','overtime','doubleTime']) or jsonb_typeof(r->'sourceHours'->k) not in ('number','string') then raise exception 'Invalid source hours'; end if;
      end loop;
    end if;
  end loop;
  for r in select value from jsonb_array_elements(new.payload->'adjustments') loop
    for k in select jsonb_object_keys(r) loop
      if k<>all(array['description','amount','confirmed']) or jsonb_typeof(r->k) in ('object','array') then raise exception 'Unknown adjustment field'; end if;
    end loop;
  end loop;
  if tg_op='INSERT' then
    if new.status<>'Draft' then raise exception 'New payroll must be Draft'; end if;
    new.version:=1; new.created_by:=auth.uid(); new.created_at:=now(); new.approved_at:=null;
  else
    if new.id<>old.id or new.week_ending<>old.week_ending then raise exception 'Payroll identity is immutable'; end if;
    if old.status<>'Draft' and new.payload is distinct from old.payload then raise exception 'Reopen before editing'; end if;
    if new.status<>old.status and not (
      (old.status='Draft' and new.status='Reviewed') or (old.status='Reviewed' and new.status='Approved') or
      (old.status='Approved' and new.status='Exported') or (old.status='Exported' and new.status in ('Exported','Paid')) or
      (old.status in ('Reviewed','Approved','Exported','Paid') and new.status='Draft' and length(btrim(new.change_reason))>=5)
    ) then raise exception 'Invalid payroll state transition'; end if;
    if new.status='Paid' and old.status<>'Paid' and new.change_reason<>'Explicitly confirmed paid' then raise exception 'Confirm Paid explicitly'; end if;
    new.version:=old.version+1; new.created_by:=old.created_by; new.created_at:=old.created_at;
    new.approved_at:=case when new.status='Draft' then null when new.status='Approved' and old.status='Reviewed' then now() else old.approved_at end;
  end if;
  if new.status<>'Draft' then perform concept_private.validate_payroll(new.payload); end if;
  new.updated_by:=auth.uid(); new.updated_at:=now();
  return new;
end;
$$;

-- Definer is limited to append-only audit writes. No public callable RPC.
create function concept_private.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.concept_can_access() then raise exception 'Payroll administrator required'; end if;
  insert into public.concept_audit(payroll_id,actor,action,old_value,new_value,reason)
  values(case when tg_table_name='concept_payrolls' then (to_jsonb(new)->>'id')::uuid else null end,
    auth.uid(),tg_table_name||':'||tg_op||':'||coalesce(to_jsonb(new)->>'status','settings'),
    case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new),coalesce(to_jsonb(new)->>'change_reason',''));
  return new;
end;
$$;
create function concept_private.guard_defaults() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare k text;
begin
  if jsonb_typeof(new.terms) is distinct from 'object' then raise exception 'Invalid defaults'; end if;
  for k in select jsonb_object_keys(new.terms) loop
    if k<>all(array['payRate','otMultiplier','dtMultiplier','perDiemType','perDiemRate','fixedPerDiem','employmentType','billRate','otBillRate','dtBillRate'])
      or jsonb_typeof(new.terms->k) not in ('string','number') then raise exception 'Unknown defaults field'; end if;
  end loop;
  new.updated_at:=now(); return new;
end;
$$;
create trigger concept_payroll_guard before insert or update on public.concept_payrolls for each row execute function concept_private.guard_payroll();
create trigger concept_defaults_guard before insert or update on public.concept_defaults for each row execute function concept_private.guard_defaults();
create trigger concept_payroll_audit after insert or update on public.concept_payrolls for each row execute function concept_private.audit_change();
create trigger concept_alias_audit after insert or update on public.concept_aliases for each row execute function concept_private.audit_change();
create trigger concept_defaults_audit after insert or update on public.concept_defaults for each row execute function concept_private.audit_change();
-- Invoker triggers need private function execution, but PostgREST does not expose this schema.
grant usage on schema concept_private to authenticated;
revoke all on all functions in schema concept_private from public,anon,authenticated;
grant execute on function concept_private.guard_payroll(),concept_private.validate_payroll(jsonb),concept_private.guard_defaults() to authenticated;
commit;

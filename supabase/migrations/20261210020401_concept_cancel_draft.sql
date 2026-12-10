-- Discard active Drafts without deleting immutable payroll audit records.
-- Cancelled snapshots cannot be edited or exported and do not occupy the week.
begin;
alter table public.concept_payrolls drop constraint concept_payrolls_status_check;
alter table public.concept_payrolls add constraint concept_payrolls_status_check
  check (status in ('Draft','Reviewed','Approved','Exported','Paid','Cancelled'));
alter table public.concept_payrolls drop constraint concept_payrolls_week_ending_key;
create unique index concept_payrolls_active_week_key on public.concept_payrolls(week_ending)
  where status <> 'Cancelled';

create or replace function concept_private.guard_payroll() returns trigger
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
    if old.status='Cancelled' then raise exception 'Discarded payroll is immutable'; end if;
    if new.status='Cancelled' and new.payload is distinct from old.payload then raise exception 'Cancellation must preserve the audit snapshot'; end if;
    if new.id<>old.id or new.week_ending<>old.week_ending then raise exception 'Payroll identity is immutable'; end if;
    if old.status<>'Draft' and new.payload is distinct from old.payload then raise exception 'Reopen before editing'; end if;
    if new.status<>old.status and not (
      (old.status='Draft' and new.status in ('Reviewed','Cancelled')) or (old.status='Reviewed' and new.status='Approved') or
      (old.status='Approved' and new.status='Exported') or (old.status='Exported' and new.status in ('Exported','Paid')) or
      (old.status in ('Reviewed','Approved','Exported','Paid') and new.status='Draft' and length(btrim(new.change_reason))>=5)
    ) then raise exception 'Invalid payroll state transition'; end if;
    if new.status='Paid' and old.status<>'Paid' and new.change_reason<>'Explicitly confirmed paid' then raise exception 'Confirm Paid explicitly'; end if;
    new.version:=old.version+1; new.created_by:=old.created_by; new.created_at:=old.created_at;
    new.approved_at:=case when new.status='Draft' then null when new.status='Approved' and old.status='Reviewed' then now() else old.approved_at end;
  end if;
  if new.status not in ('Draft','Cancelled') then perform concept_private.validate_payroll(new.payload); end if;
  new.updated_by:=auth.uid(); new.updated_at:=now();
  return new;
end;
$$;
commit;

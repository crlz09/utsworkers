-- Keep the original sanitized CTS billing source separate from editable pay rows.
create function concept_private.validate_invoice_source(p jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare r jsonb; k text;
begin
 if jsonb_typeof(p) is distinct from 'object' then raise exception 'Invalid CTS invoice source'; end if;
 for k in select jsonb_object_keys(p) loop
  if k<>all(array['weekEnding','fee','sourceFee','entries','adjustments','deductions','sourceTotal','sourceFilename','sourceHash','notes','warnings']) then raise exception 'Unknown CTS source field'; end if;
  if k<>all(array['entries','adjustments','deductions','warnings']) and jsonb_typeof(p->k) in ('object','array') then raise exception 'Invalid CTS source value'; end if;
 end loop;
 perform public.cts_weekly_invoice_lines(p);
 for r in select value from jsonb_array_elements(p->'entries') loop
  for k in select jsonb_object_keys(r) loop
   if k<>all(array['name','contractor','regular','overtime','doubleTime','rate','perDiemDays','perDiemRate','notes']) or jsonb_typeof(r->k) in ('object','array') then raise exception 'Unknown CTS employee field'; end if;
  end loop;
 end loop;
 for r in select value from jsonb_array_elements((p->'adjustments')||coalesce(p->'deductions','[]'::jsonb)) loop
  for k in select jsonb_object_keys(r) loop
   if k<>all(array['description','amount']) or jsonb_typeof(r->k) in ('object','array') then raise exception 'Unknown CTS adjustment field'; end if;
  end loop;
 end loop;
 if p ? 'warnings' then
  if jsonb_typeof(p->'warnings') is distinct from 'array' then raise exception 'Invalid CTS warnings'; end if;
  if exists(select 1 from jsonb_array_elements(p->'warnings') e where jsonb_typeof(e)<>'string') then raise exception 'Invalid CTS warning'; end if;
 end if;
end;$$;
revoke all on function concept_private.validate_invoice_source(jsonb) from public,anon;
grant execute on function concept_private.validate_invoice_source(jsonb) to authenticated;

create or replace function concept_private.guard_payroll() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare r jsonb; k text;
begin
  if not public.concept_can_access() then raise exception 'Payroll administrator access required'; end if;
  if pg_column_size(new.payload)>2000000 or jsonb_typeof(new.payload->'rows') is distinct from 'array'
     or jsonb_typeof(new.payload->'adjustments') is distinct from 'array' then raise exception 'Invalid payroll document'; end if;
  if new.payload ? 'ctsInvoiceSource' then
    perform concept_private.validate_invoice_source(new.payload->'ctsInvoiceSource');
    if (new.payload->'ctsInvoiceSource'->>'weekEnding')::date is distinct from new.week_ending then raise exception 'CTS invoice source week mismatch'; end if;
  end if;
  -- Strict allowlists prevent importing entire template rows or tax columns.
  for k in select jsonb_object_keys(new.payload) loop
    if k<>all(array['rows','removedRows','adjustments','sourceTotal','reconciliationReason','ctsInvoiceSource']) then raise exception 'Unknown payroll field'; end if;
  end loop;
  if new.payload ? 'removedRows' and jsonb_typeof(new.payload->'removedRows') is distinct from 'array' then raise exception 'Invalid removed rows'; end if;
  for r in select value from jsonb_array_elements(coalesce(new.payload->'removedRows','[]'::jsonb)) loop
    if length(coalesce(btrim(r->>'removalReason'),''))<5 then raise exception 'Explain row removal'; end if;
  end loop;
  if exists(select 1 from jsonb_array_elements((new.payload->'rows') || coalesce(new.payload->'removedRows','[]'::jsonb)) e group by e->>'id' having count(*)>1) then raise exception 'Duplicate row identity'; end if;
  for r in select value from jsonb_array_elements((new.payload->'rows') || coalesce(new.payload->'removedRows','[]'::jsonb)) loop
    for k in select jsonb_object_keys(r) loop
      if k<>all(array['duplicateOverrideReason','removalReason','removedAt','id','workerId','paymentIncluded','paymentExclusionReason','sourceName','sourceRow','project','employmentType','regular','overtime','doubleTime','payRate','billRate','otBillRate','dtBillRate','otMultiplier','dtMultiplier','perDiemType','perDiemRate','eligibleHours','eligibleDays','fixedPerDiem','perDiemOverride','extras','deductions','serviceFee','billPerDiem','billAdjustment','payFrom','notes','hoursReason','billingReason','gustoCode','paymentConfirmed','billingConfirmed','w2Reviewed','sourceHours','sourceBilling','sourceNotes']) then raise exception 'Unknown payroll row field'; end if;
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
    if old.status<>'Draft' and new.payload is distinct from old.payload and not (old.status in ('Reviewed','Approved') and new.status in ('Reviewed','Approved','Exported') and concept_private.without_gusto(new.payload)=concept_private.without_gusto(old.payload)) then raise exception 'Reopen before editing'; end if;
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
  if new.status in ('Exported','Paid') then perform concept_private.validate_gusto(new.payload); end if;
  new.updated_by:=auth.uid(); new.updated_at:=now();
  return new;
end;
$$;



notify pgrst,'reload schema';

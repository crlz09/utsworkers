-- Retain excluded CTS billing, allow scoped duplicate review, and preserve reversible removals.
create or replace function concept_private.validate_payroll(p jsonb) returns void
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
    if included and length(coalesce(btrim(r->>'duplicateOverrideReason'),''))<5 and exists(
      select 1 from jsonb_array_elements(p->'rows') other
      where other->>'id' is distinct from r->>'id' and coalesce((other->>'paymentIncluded')::boolean,true)
      and other->>'project'=r->>'project'
      and ((coalesce(r->>'workerId','')<>'' and other->>'workerId'=r->>'workerId') or other->>'sourceName'=r->>'sourceName')
    ) then raise exception 'Duplicate worker/project: omit the extra payment row or explain the override'; end if;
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
      if (k='eligibleDays' and (r->>k)::numeric>7) or (k='eligibleHours' and (r->>k)::numeric>(r->>'regular')::numeric+(r->>'overtime')::numeric+(r->>'doubleTime')::numeric) then raise exception 'Per diem eligibility exceeds worked hours or days in week'; end if;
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
    if coalesce((a->>'confirmed')::boolean,false) is not true or coalesce(a->>'amount','') !~ '^-?\d+(\.\d{1,6})?$' then raise exception 'Confirm invoice adjustments'; end if;
    billing:=billing+round((a->>'amount')::numeric*100);
  end loop;
  if p->>'sourceTotal' is not null and billing<>round((p->>'sourceTotal')::numeric*100) and coalesce(btrim(p->>'reconciliationReason'),'')='' then raise exception 'Reconcile CTS total'; end if;
  if exists(select 1 from jsonb_array_elements(p->'rows') as entries(value) where coalesce((entries.value->>'paymentIncluded')::boolean,true) group by entries.value->>'workerId'
    having sum((entries.value->>'regular')::numeric+(entries.value->>'overtime')::numeric+(entries.value->>'doubleTime')::numeric)>168) then raise exception 'Combined worker hours exceed 168'; end if;
end;
$$;

create or replace function concept_private.guard_payroll() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare r jsonb; k text;
begin
  if not public.concept_can_access() then raise exception 'Payroll administrator access required'; end if;
  if pg_column_size(new.payload)>2000000 or jsonb_typeof(new.payload->'rows') is distinct from 'array'
     or jsonb_typeof(new.payload->'adjustments') is distinct from 'array' then raise exception 'Invalid payroll document'; end if;
  -- Strict allowlists prevent importing entire template rows or tax columns.
  for k in select jsonb_object_keys(new.payload) loop
    if k<>all(array['rows','removedRows','adjustments','sourceTotal','reconciliationReason']) then raise exception 'Unknown payroll field'; end if;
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

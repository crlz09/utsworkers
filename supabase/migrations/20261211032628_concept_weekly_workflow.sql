-- Sequential payroll workflow; approved payment snapshots stay immutable.
begin;
alter table public.concept_defaults add column version integer not null default 1;
create or replace function concept_private.without_gusto(p jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_set(p,'{rows}',coalesce((select jsonb_agg(value-'gustoCode' order by ord) from jsonb_array_elements(p->'rows') with ordinality a(value,ord)),'[]'::jsonb));
$$;
create or replace function concept_private.validate_gusto(p jsonb) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from jsonb_array_elements(p->'rows') a(r) where coalesce((r->>'paymentIncluded')::boolean,true) and r->>'employmentType'='1099' and coalesce(btrim(r->>'gustoCode'),'')='') then raise exception 'Missing Gusto identifier'; end if;
 if exists(select 1 from jsonb_array_elements(p->'rows') a(r) where coalesce((r->>'paymentIncluded')::boolean,true) and r->>'employmentType'='1099' group by r->>'workerId' having count(distinct r->>'gustoCode')>1)
 or exists(select 1 from jsonb_array_elements(p->'rows') a(r) where coalesce((r->>'paymentIncluded')::boolean,true) and r->>'employmentType'='1099' group by r->>'gustoCode' having count(distinct r->>'workerId')>1) then raise exception 'Gusto identifiers must match exactly one worker'; end if;
end; $$;
create or replace function concept_private.guard_defaults() returns trigger
language plpgsql security invoker set search_path='' as $$
declare k text;
begin
 if not public.concept_can_access() then raise exception 'Payroll administrator access required'; end if;
 if jsonb_typeof(new.terms) is distinct from 'object' then raise exception 'Invalid defaults'; end if;
 if tg_op='UPDATE' and (new.scope,new.scope_key) is distinct from (old.scope,old.scope_key) then raise exception 'Defaults identity is immutable'; end if;
 if new.scope='worker' and not exists(select 1 from public.workers where id=new.scope_key::uuid) then raise exception 'Unknown worker'; end if;
 for k in select jsonb_object_keys(new.terms) loop
  if k<>all(array['payRate','otMultiplier','dtMultiplier','perDiemType','perDiemRate','fixedPerDiem','employmentType','billRate','otBillRate','dtBillRate']) or jsonb_typeof(new.terms->k) not in ('string','number') then raise exception 'Unknown defaults field'; end if;
  if k='perDiemType' then
   if new.terms->>k not in ('none','hourly','daily','fixed') then raise exception 'Invalid per diem rule'; end if;
  elsif k='employmentType' then
   if new.terms->>k not in ('1099','W2') then raise exception 'Invalid employment type'; end if;
  elsif new.terms->>k !~ '^\d+(\.\d{1,6})?$' or (new.terms->>k)::numeric>999999.99 or (k in ('payRate','otMultiplier','dtMultiplier','billRate') and (new.terms->>k)::numeric<=0) then raise exception 'Invalid payment terms'; end if;
 end loop;
 new.version:=case when tg_op='INSERT' then 1 else old.version+1 end;
 new.updated_at:=now(); return new;
end; $$;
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
  if exists(select 1 from jsonb_array_elements(p->'rows') as entries(value) group by entries.value->>'workerId'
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

-- The client supplies only date, assignment and display project. All amounts
-- are recalculated here from the locked, exported Concept snapshot.
create function concept_private.finalize_paystubs(p_payroll_id uuid,p_version integer,p_payment_date date,p_method text,p_review jsonb,p_correction_reason text default '')
returns setof public.contractor_paystubs
language plpgsql security definer set search_path='' as $$
declare doc public.concept_payrolls%rowtype; g record; r jsonb; item jsonb;
 previous public.contractor_paystubs%rowtype; final public.contractor_paystubs%rowtype;
 reg numeric; ot numeric; rate numeric; pd numeric; extras numeric; deductions numeric; total numeric; rowpd numeric;
 assignment uuid; project text; memo text; finals jsonb:='[]';
begin
 if auth.uid() is null or not coalesce(public.concept_can_access(),false) or not coalesce(public.can_access_payroll(),false) then raise exception 'Payroll administrator access required'; end if;
 select * into doc from public.concept_payrolls where id=p_payroll_id for update;
 if doc.id is null or doc.version is distinct from p_version then raise exception 'Payroll changed. Reload the saved payroll.'; end if;
 if doc.status not in ('Exported','Paid') then raise exception 'Export Gusto before generating paystubs'; end if;
 perform concept_private.validate_payroll(doc.payload); perform concept_private.validate_gusto(doc.payload);
 if p_payment_date is null or p_method not in ('Direct Deposit','Check','Cash','Other') or p_method is null then raise exception 'Review payment date and method'; end if;
 if p_correction_reason is null or length(p_correction_reason)>500 then raise exception 'Invalid correction reason'; end if;
 if jsonb_typeof(p_review) is distinct from 'array' or jsonb_array_length(p_review)=0 then raise exception 'Review every contractor'; end if;
 if exists(select 1 from jsonb_array_elements(p_review) a(v) group by v->>'workerId' having count(*)<>1)
 or jsonb_array_length(p_review)<>(select count(distinct value->>'workerId') from jsonb_array_elements(doc.payload->'rows') where coalesce((value->>'paymentIncluded')::boolean,true) and value->>'employmentType'='1099') then raise exception 'Review every contractor exactly once'; end if;
 -- Lock every worker before the shared allocator, matching existing Payroll.
 for g in select distinct (value->>'workerId')::uuid worker_id from jsonb_array_elements(doc.payload->'rows') where coalesce((value->>'paymentIncluded')::boolean,true) and value->>'employmentType'='1099' order by (value->>'workerId')::uuid loop
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(g.worker_id::text||':'||(doc.week_ending-6)::text,0));
 end loop;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('contractor-paystub-number',0));
 for g in select (value->>'workerId')::uuid worker_id,jsonb_agg(value) rows from jsonb_array_elements(doc.payload->'rows') where coalesce((value->>'paymentIncluded')::boolean,true) and value->>'employmentType'='1099' group by (value->>'workerId')::uuid order by (value->>'workerId')::uuid loop
  select v into item from jsonb_array_elements(p_review) a(v) where v->>'workerId'=g.worker_id::text;
  if item is null then raise exception 'Missing contractor review'; end if;
  assignment:=(item->>'assignmentId')::uuid; project:=btrim(item->>'projectName');
  if project is null or length(project) not between 1 and 200 then raise exception 'Review UTS project and placed 1099 assignment'; end if;
  perform 1 from public.cts_job_candidates c where c.id=assignment and c.worker_id=g.worker_id and c.hiring_mode='owned' and c.payment_type='1099' and c.candidate_status='placed' for share;
  if not found then raise exception 'Review UTS project and placed 1099 assignment'; end if;
  reg:=0;ot:=0;pd:=0;extras:=0;deductions:=0;total:=0;rate:=null;memo:='';
  for r in select value from jsonb_array_elements(g.rows) loop
   if (r->>'doubleTime')::numeric<>0 or ((r->>'overtime')::numeric>0 and (r->>'otMultiplier')::numeric<>1.5) then raise exception 'Paystub template requires zero DT and OT at 1.5'; end if;
   if (r->>'payRate')::numeric<>round((r->>'payRate')::numeric,2) or (rate is not null and rate<>(r->>'payRate')::numeric) then raise exception 'Paystub requires one rate with at most two decimals'; end if;
   rate:=(r->>'payRate')::numeric;
   reg:=reg+(r->>'regular')::numeric;ot:=ot+(r->>'overtime')::numeric;
   if coalesce(r->>'perDiemOverride','')<>'' then rowpd:=round((r->>'perDiemOverride')::numeric,2);
   elsif r->>'perDiemType'='none' then rowpd:=0;
   elsif r->>'perDiemType'='fixed' then rowpd:=round((r->>'fixedPerDiem')::numeric,2);
   else rowpd:=round((r->>'perDiemRate')::numeric*(r->>case when r->>'perDiemType'='hourly' then 'eligibleHours' else 'eligibleDays' end)::numeric,2); end if;
   pd:=pd+rowpd;extras:=extras+round((r->>'extras')::numeric,2);deductions:=deductions+round((r->>'deductions')::numeric,2);
   total:=total+round((r->>'regular')::numeric*rate,2)+round((r->>'overtime')::numeric*rate*1.5,2)+rowpd+round((r->>'extras')::numeric,2)-round((r->>'deductions')::numeric,2);
   if coalesce(btrim(r->>'notes'),'')<>'' then memo:=concat_ws(E'\n',nullif(memo,''),btrim(r->>'notes')); end if;
  end loop;
  if reg<>round(reg,2) or ot<>round(ot,2) or round(reg*rate,2)+round(ot*rate*1.5,2)+pd+extras-deductions<>total then raise exception 'Grouped paystub does not match approved payroll'; end if;
  if length(memo)>500 then raise exception 'Paystub notes exceed 500 characters'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(g.worker_id::text||':'||(doc.week_ending-6)::text,0));
  select * into previous from public.contractor_paystubs where worker_id=g.worker_id and period_start=doc.week_ending-6 order by revision desc limit 1;
  if previous.id is not null and previous.regular_hours=reg and previous.overtime_hours=ot and previous.hourly_rate=rate and previous.per_diem=pd and previous.extras=extras and previous.deductions=deductions and previous.net_payment=total and previous.payment_date=p_payment_date and previous.payment_method=p_method and previous.project_name=project then final:=previous;
  else
   if previous.id is not null and length(btrim(p_correction_reason))<5 then raise exception 'Existing final differs. Explicit correction and reason required.'; end if;
   insert into public.contractor_paystubs(assignment_id,project_name,period_start,period_end,payment_date,regular_hours,overtime_hours,hourly_rate,per_diem,extras,deductions,payment_method,notes,supersedes_id,correction_reason)
   values(assignment,project,doc.week_ending-6,doc.week_ending,p_payment_date,reg,ot,rate,pd,extras,deductions,p_method,memo,previous.id,case when previous.id is null then '' else p_correction_reason end) returning * into final;
   if final.net_payment<>total then raise exception 'Final paystub differs from approved payroll'; end if;
  end if;
  finals:=finals||jsonb_build_array(final.id); return next final;
 end loop;
 insert into public.concept_audit(payroll_id,actor,action,new_value,reason) values(doc.id,auth.uid(),'concept:paystubs',jsonb_build_object('paystubIds',finals,'payrollVersion',doc.version,'paymentDate',p_payment_date),p_correction_reason);
end; $$;
create function public.concept_finalize_paystubs(p_payroll_id uuid,p_version integer,p_payment_date date,p_method text,p_review jsonb,p_correction_reason text default '')
returns setof public.contractor_paystubs language sql security invoker set search_path='' as $$
 select * from concept_private.finalize_paystubs(p_payroll_id,p_version,p_payment_date,p_method,p_review,p_correction_reason);
$$;
revoke all on function concept_private.without_gusto(jsonb),concept_private.validate_gusto(jsonb),concept_private.finalize_paystubs(uuid,integer,date,text,jsonb,text),public.concept_finalize_paystubs(uuid,integer,date,text,jsonb,text) from public,anon,authenticated;
grant execute on function concept_private.without_gusto(jsonb),concept_private.validate_gusto(jsonb),concept_private.finalize_paystubs(uuid,integer,date,text,jsonb,text),public.concept_finalize_paystubs(uuid,integer,date,text,jsonb,text) to authenticated;
notify pgrst,'reload schema';
commit;

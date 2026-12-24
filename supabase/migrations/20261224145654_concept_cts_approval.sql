alter table public.concept_payroll_adjustments
 add column cts_approval_reference text check (length(trim(cts_approval_reference)) between 3 and 250),
 add column expected_invoice_week date,
 add column cts_approved_at timestamptz,
 add column cts_approved_by uuid references auth.users(id);
grant update(cts_approval_reference,expected_invoice_week) on public.concept_payroll_adjustments to authenticated;
create index concept_open_invoice_week on public.concept_payroll_adjustments(expected_invoice_week)
 where recognized_at is null;
create or replace function concept_private.check_paid_adjustment() returns trigger
language plpgsql security definer set search_path='' as $$
declare p public.concept_payrolls; s public.contractor_paystubs;
begin
 if tg_op='UPDATE' then
   if new.cts_approval_reference is distinct from old.cts_approval_reference
      or new.expected_invoice_week is distinct from old.expected_invoice_week then
     select * into p from public.concept_payrolls where id=new.payroll_id;
     if old.recognized_at is not null or old.cts_approved_at is not null
        or new.cts_reference is not null or new.cts_approval_reference is null
        or new.expected_invoice_week is null or new.expected_invoice_week <= p.week_ending
        or extract(dow from new.expected_invoice_week) <> 0 then
       raise exception 'Select a later Sunday and an open adjustment'; end if;
     new.cts_approved_at:=now();
     new.cts_approved_by:=auth.uid();
     return new;
   end if;
   if old.recognized_at is not null or new.cts_reference is null or auth.uid() is null then
     raise exception 'CTS reference already recorded or missing'; end if;
   new.recognized_at:=now(); new.recognized_by:=auth.uid();
   return new;
 end if;
 select * into p from public.concept_payrolls where id=new.payroll_id for update;
 if p.status is distinct from 'Paid' then raise exception 'Select a paid week'; end if;
 select * into s from public.contractor_paystubs where id=new.paystub_id;
 if s.period_end is distinct from p.week_ending or s.net_payment<=0 or exists(
   select from public.contractor_paystubs t where t.worker_id=s.worker_id and t.period_end=s.period_end and t.revision>s.revision
 ) then raise exception 'Select the latest matching paystub'; end if;
 if exists(select from jsonb_array_elements(p.payload->'rows') r where r->>'workerId'=s.worker_id::text
    and coalesce((r->>'paymentIncluded')::boolean,true)) then raise exception 'Worker already included in payroll'; end if;
 new.worker_id:=s.worker_id;
 new.recorded_by:=auth.uid();
 new.recorded_via:=case when auth.uid() is null then 'administrative import' else 'Concept' end;
 new.cts_reference:=null; new.recognized_at:=null; new.recognized_by:=null;
 return new;
end $$;

-- Paid supplements are links to issued statements, never payment instructions.
create table public.concept_payroll_adjustments (
 id uuid primary key default gen_random_uuid(),
 payroll_id uuid not null references public.concept_payrolls(id),
 paystub_id uuid not null unique references public.contractor_paystubs(id),
 worker_id uuid not null references public.workers(id),
 reason text not null check(length(trim(reason)) between 5 and 500),
 recorded_at timestamptz not null default now(),
 recorded_by uuid references auth.users(id),
 recorded_via text not null,
 cts_reference text check(length(trim(cts_reference)) between 3 and 250),
 recognized_at timestamptz,
 recognized_by uuid references auth.users(id),
 unique(payroll_id,worker_id)
);
alter table public.concept_payroll_adjustments enable row level security;
revoke all on public.concept_payroll_adjustments from public,anon,authenticated;
grant select,insert(payroll_id,paystub_id,reason),update(cts_reference) on public.concept_payroll_adjustments to authenticated;
create policy payroll_admin_adjustments on public.concept_payroll_adjustments for all to authenticated
 using ((select public.concept_can_access())) with check ((select public.concept_can_access()));

create function concept_private.check_paid_adjustment() returns trigger
language plpgsql security definer set search_path='' as $$
declare p public.concept_payrolls; s public.contractor_paystubs;
begin
 if tg_op='UPDATE' then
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
revoke all on function concept_private.check_paid_adjustment() from public,anon,authenticated;
create trigger check_paid_adjustment before insert or update on public.concept_payroll_adjustments
 for each row execute function concept_private.check_paid_adjustment();

-- Reopening a week cannot put an already paid supplement into the export.
create function concept_private.prevent_duplicate_supplement() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.concept_payroll_adjustments a
   join jsonb_array_elements(new.payload->'rows') r on r->>'workerId'=a.worker_id::text
   where a.payroll_id=new.id and coalesce((r->>'paymentIncluded')::boolean,true))
 then raise exception 'El trabajador ya tiene un ajuste pagado en esta semana'; end if;
 return new;
end $$;
revoke all on function concept_private.prevent_duplicate_supplement() from public,anon,authenticated;
create trigger prevent_duplicate_supplement before update of payload on public.concept_payrolls
 for each row execute function concept_private.prevent_duplicate_supplement();
do $$ begin
 if (select md5(prosrc) from pg_proc where oid='finance_private.sync_concept_payroll(uuid)'::regprocedure)
   <> 'a4732da61ffd09b2ce95823e0972152b' then raise exception 'Review changes to Finance sync'; end if;
end $$;
create or replace function finance_private.sync_concept_payroll(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare d public.concept_payrolls%rowtype; e public.finance_entries%rowtype; base numeric; manual boolean;
begin
 select * into d from public.concept_payrolls where id=p_id and status in ('Approved','Exported','Paid');
 if not found then return;end if;
 base:=finance_private.concept_payroll_amount(d.payload) + (
   select coalesce(sum(s.net_payment),0) from public.concept_payroll_adjustments a
   join public.contractor_paystubs s on s.id=a.paystub_id where a.payroll_id=d.id
 );
 for e in select f.* from public.finance_entries f join public.invoices i on i.id=f.invoice_id
  where i.invoice_number='UTS-CTS-'||to_char(d.week_ending,'YYYYMMDD') and i.date_to=d.week_ending and not f.voided for update of f loop
  manual:=e.payroll_override or (e.concept_payroll_id is null and e.payroll_cost is not null and e.payroll_cost<>base);
  if e.concept_payroll_id is distinct from d.id or e.concept_payroll_cost is distinct from base or e.concept_payroll_version is distinct from d.version then
   update public.finance_entries set concept_payroll_id=d.id,concept_payroll_cost=base,concept_payroll_version=d.version,
    payroll_cost=case when manual then e.payroll_cost else base end,payroll_override=manual,
    payroll_override_reason=case when manual then coalesce(nullif(e.payroll_override_reason,''),'Importe financiero previo conservado al vincular Concept.') else '' end
    where id=e.id;
  end if;
 end loop;
end;$$;
revoke all on function finance_private.sync_concept_payroll(uuid) from public,anon,authenticated;

create function finance_private.paid_adjustment_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform finance_private.sync_concept_payroll(new.payroll_id);
 return new;
end $$;
revoke all on function finance_private.paid_adjustment_changed() from public,anon,authenticated;
create trigger paid_adjustment_changed after insert on public.concept_payroll_adjustments
 for each row execute function finance_private.paid_adjustment_changed();
notify pgrst,'reload schema';

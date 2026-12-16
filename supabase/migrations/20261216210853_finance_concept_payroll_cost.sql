-- Keep the approved Concept base separate from an explicitly adjusted Finance cost.
alter table public.finance_entries
 add column concept_payroll_id uuid references public.concept_payrolls(id) on delete restrict,
 add column concept_payroll_version integer,
 add column concept_payroll_cost numeric(14,2) check(concept_payroll_cost>=0),
 add column payroll_override boolean not null default false,
 add column payroll_override_reason text not null default '' check(length(payroll_override_reason)<=500);
create index finance_entries_concept_payroll on public.finance_entries(concept_payroll_id);

create function finance_private.concept_payroll_amount(p jsonb) returns numeric
language plpgsql immutable security invoker set search_path='' as $$
declare r jsonb; total numeric:=0; pd numeric; pay numeric;
begin
 for r in select value from jsonb_array_elements(p->'rows') loop
  if not coalesce((r->>'paymentIncluded')::boolean,true) then continue; end if;
  if nullif(r->>'perDiemOverride','') is not null then pd:=round((r->>'perDiemOverride')::numeric,2);
  elsif r->>'perDiemType'='none' then pd:=0;
  elsif r->>'perDiemType'='fixed' then pd:=round((r->>'fixedPerDiem')::numeric,2);
  elsif r->>'perDiemType'='hourly' then pd:=round((r->>'eligibleHours')::numeric*(r->>'perDiemRate')::numeric,2);
  elsif r->>'perDiemType'='daily' then pd:=round((r->>'eligibleDays')::numeric*(r->>'perDiemRate')::numeric,2);
  else raise exception 'Missing payroll per diem'; end if;
  pay:=round((r->>'regular')::numeric*(r->>'payRate')::numeric,2)+pd+round((r->>'extras')::numeric,2)-round((r->>'deductions')::numeric,2);
  if (r->>'overtime')::numeric>0 then pay:=pay+round((r->>'overtime')::numeric*(r->>'payRate')::numeric*(r->>'otMultiplier')::numeric,2);end if;
  if (r->>'doubleTime')::numeric>0 then pay:=pay+round((r->>'doubleTime')::numeric*(r->>'payRate')::numeric*(r->>'dtMultiplier')::numeric,2);end if;
  if pay is null or pay<0 then raise exception 'Invalid Concept payroll cost';end if;
  total:=total+pay;
 end loop;
 return total;
end;$$;
revoke all on function finance_private.concept_payroll_amount(jsonb) from public,anon,authenticated;

create function finance_private.guard_payroll_cost() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if current_user in ('authenticated','anon') then
  if tg_op='INSERT' then
   if new.concept_payroll_id is not null or new.concept_payroll_cost is not null or new.concept_payroll_version is not null then raise exception 'Concept payroll source is managed automatically';end if;
  elsif new.concept_payroll_id is distinct from old.concept_payroll_id or new.concept_payroll_cost is distinct from old.concept_payroll_cost or new.concept_payroll_version is distinct from old.concept_payroll_version then
   raise exception 'Concept payroll source is managed automatically';
  end if;
  if new.concept_payroll_id is not null then
   if new.payroll_cost is null then raise exception 'Use the Concept cost or enter an adjusted payroll cost';end if;
   new.payroll_override:=new.payroll_cost is distinct from new.concept_payroll_cost;
   if new.payroll_override and length(btrim(new.payroll_override_reason))<5 then raise exception 'Explain the manual payroll cost adjustment';end if;
   if not new.payroll_override then new.payroll_override_reason:='';end if;
  end if;
 end if;
 return new;
end;$$;
revoke all on function finance_private.guard_payroll_cost() from public,anon;
grant execute on function finance_private.guard_payroll_cost() to authenticated;
create trigger finance_entries_payroll_guard before insert or update on public.finance_entries
 for each row execute function finance_private.guard_payroll_cost();

create function finance_private.sync_concept_payroll(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare d public.concept_payrolls%rowtype; e public.finance_entries%rowtype; base numeric; manual boolean;
begin
 select * into d from public.concept_payrolls where id=p_id and status in ('Approved','Exported','Paid');
 if not found then return;end if;
 base:=finance_private.concept_payroll_amount(d.payload);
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

create function finance_private.concept_payroll_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform finance_private.sync_concept_payroll(new.id);return new;
end;$$;
revoke all on function finance_private.concept_payroll_changed() from public,anon,authenticated;
create trigger finance_concept_payroll_sync after insert or update of status,payload on public.concept_payrolls
 for each row execute function finance_private.concept_payroll_changed();

create function finance_private.invoice_payroll_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare r record;
begin
 if new.invoice_id is not null then
  for r in select p.id from public.concept_payrolls p join public.invoices i on i.id=new.invoice_id
   where i.invoice_number='UTS-CTS-'||to_char(p.week_ending,'YYYYMMDD') and i.date_to=p.week_ending and p.status in ('Approved','Exported','Paid') loop
   perform finance_private.sync_concept_payroll(r.id);
  end loop;
 end if;
 return new;
end;$$;
revoke all on function finance_private.invoice_payroll_changed() from public,anon,authenticated;
create trigger finance_invoice_payroll_sync after insert or update of invoice_id on public.finance_entries
 for each row execute function finance_private.invoice_payroll_changed();

-- Populate approved historical weeks, preserving previously entered Finance costs.
do $$declare r record;begin
 for r in select id from public.concept_payrolls where status in ('Approved','Exported','Paid') loop
  perform finance_private.sync_concept_payroll(r.id);
 end loop;
end;$$;
notify pgrst,'reload schema';

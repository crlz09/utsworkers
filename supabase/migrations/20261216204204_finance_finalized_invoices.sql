-- Issued invoices enter the private ledger once. Unknown payroll is not zero.
alter table public.finance_entries
 add column invoice_id uuid references public.invoices(id) on delete set null,
 alter column payroll_cost drop not null;
create unique index finance_entries_invoice_id on public.finance_entries(invoice_id) where invoice_id is not null;

-- Preserve the existing lifecycle/audit behavior and lock Billing-owned fields.
create or replace function finance_private.guard_record() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.created_by:=auth.uid();new.created_at:=now();new.version:=1;
 else
  if tg_table_name='finance_entries' and pg_trigger_depth()=1 then
   if (to_jsonb(old)->>'invoice_id') is not null and
    (to_jsonb(new)->>'invoice_id' is distinct from to_jsonb(old)->>'invoice_id'
     or new.reference_date is distinct from old.reference_date or (new.amount is distinct from old.amount and new.amount is distinct from (select total from public.invoices where id=old.invoice_id))
     or to_jsonb(new)->>'issued_at' is distinct from to_jsonb(old)->>'issued_at'
     or to_jsonb(new)->>'kind' is distinct from to_jsonb(old)->>'kind'
     or new.voided is distinct from old.voided) then raise exception 'Edit invoice amount and status in Billing'; end if;
  end if;
  new.id:=old.id;new.created_by:=old.created_by;new.created_at:=old.created_at;
  new.source_ref:=old.source_ref;new.source_url:=old.source_url;new.version:=old.version+1;
 end if;
 new.updated_by:=auth.uid();new.updated_at:=now();return new;
end;$$;

create function finance_private.sync_invoice(p_id uuid,p_backfill boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; e public.finance_entries%rowtype; candidates uuid[]; ref date;
begin
 select * into i from public.invoices where id=p_id;
 if not found then return; end if;
 select * into e from public.finance_entries where invoice_id=i.id for update;
 if i.status not in ('finalized','sent','paid') then
  if e.id is not null and not e.voided then update public.finance_entries set voided=true where id=e.id; end if;
  return;
 end if;
 ref:=coalesce(i.date_to,i.invoice_date,i.created_at::date);
 if e.id is null then
  -- Link the uniquely identified imported CTS week, preserving its historical
  -- cost, paid date, source reference and amount (including review differences).
  select array_agg(f.id) into candidates from public.finance_entries f
  where f.invoice_id is null and not f.voided and f.source_ref like 'cts-invoices:income:%'
   and ((f.kind='invoice' and (exists(select 1 from public.cts_weekly_reports r where r.invoice_id=i.id and r.week_ending=f.reference_date) or (i.invoice_number='UTS-CTS-'||to_char(f.reference_date,'YYYYMMDD') and i.date_to=f.reference_date)))
    or (f.amount=i.total and f.reference_date=i.invoice_date));
  if cardinality(candidates)=1 then
   update public.finance_entries set invoice_id=i.id,issued_at=coalesce(issued_at,i.invoice_date)
    where id=candidates[1] and invoice_id is null returning * into e;
  end if;
 end if;
 if e.id is not null and e.source_ref like 'cts-invoices:income:%' then ref:=e.reference_date; end if;
 if e.id is null then
  insert into public.finance_entries(kind,reference_date,description,amount,payroll_cost,issued_at,paid_at,source_ref,source_url,invoice_id)
   values('invoice',ref,left(coalesce(i.invoice_number,'Factura')||' · '||coalesce(i.client_name,''),300),i.total,null,i.invoice_date,
    case when i.status='paid' then (i.paid_at at time zone 'America/Indiana/Indianapolis')::date end,'invoice:'||i.id,'/invoice',i.id)
   on conflict do nothing;
 elsif not p_backfill then
  update public.finance_entries set amount=i.total,reference_date=ref,issued_at=i.invoice_date,voided=false,
   paid_at=case when i.status='paid' and i.paid_at is not null then (i.paid_at at time zone 'America/Indiana/Indianapolis')::date else paid_at end
   where id=e.id and (amount is distinct from i.total or reference_date is distinct from ref or issued_at is distinct from i.invoice_date or voided
    or (i.status='paid' and i.paid_at is not null and paid_at is distinct from (i.paid_at at time zone 'America/Indiana/Indianapolis')::date));
 end if;
end;$$;
revoke all on function finance_private.sync_invoice(uuid,boolean) from public,anon,authenticated;

create function finance_private.invoice_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  update public.finance_entries set voided=true,invoice_id=null where invoice_id=old.id;
  return old;
 end if;
 perform finance_private.sync_invoice(new.id,false);
 return new;
end;$$;
revoke all on function finance_private.invoice_changed() from public,anon,authenticated;
create trigger finance_invoice_sync after insert or update of status,total,date_to,invoice_date,paid_at on public.invoices
 for each row execute function finance_private.invoice_changed();
create trigger finance_invoice_delete before delete on public.invoices
 for each row execute function finance_private.invoice_changed();

-- Link existing weeks, import only missing issued invoices, never rewrite
-- historical costs/collections or silently replace a discrepant manual total.
do $$declare r record;begin
 for r in select id from public.invoices where status in ('finalized','sent','paid') order by invoice_date,id loop
  perform finance_private.sync_invoice(r.id,true);
 end loop;
end;$$;

-- Reconcile the confirmed historical 11/22 amount to its finalized invoice.
-- Preserve its payroll cost and collection date; the audit trigger records it.
update public.finance_entries e set amount=i.total from public.invoices i
 where e.invoice_id=i.id and i.invoice_number='UTS-CTS-20261122'
 and i.date_to='2026-11-22' and i.total=96186 and e.amount=99857;

create or replace function public.finance_snapshot() returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if not public.finance_can_access() then raise insufficient_privilege using message='Acceso a Finanzas no autorizado';end if;
 return jsonb_build_object(
  'entries',coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('invoice_number',i.invoice_number,'invoice_status',i.status,'invoice_total',i.total) order by e.reference_date desc,e.id)
   from public.finance_entries e left join public.invoices i on i.id=e.invoice_id),'[]'::jsonb),
  'expenses',coalesce((select jsonb_agg(to_jsonb(e) order by e.reference_date desc,e.id) from public.finance_expenses e),'[]'::jsonb),
  'annotations',coalesce((select jsonb_agg(to_jsonb(e) order by e.reference_date desc,e.id) from public.finance_annotations e),'[]'::jsonb)
 );
end;$$;
notify pgrst,'reload schema';

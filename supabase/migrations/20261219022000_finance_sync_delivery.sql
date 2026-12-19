create table finance_private.bridge(
 id uuid primary key, secret text not null, approved boolean not null default false,
 endpoint text, last_ok timestamptz, last_error timestamptz, created_at timestamptz default now()
);
create unique index bridge_active on finance_private.bridge(approved) where approved;
create table finance_private.delivery(
 id uuid primary key references public.finance_expenses(id), synced int not null default 0,
 queued timestamptz not null default now(), failed boolean not null default false
);
revoke all on finance_private.bridge,finance_private.delivery from public,anon,authenticated;
alter table finance_private.bridge enable row level security;
alter table finance_private.delivery enable row level security;
insert into finance_private.delivery(id) select id from public.finance_expenses
 where source_ref is null and created_by is not null and not voided;

create function finance_private.enqueue_expense() returns trigger language plpgsql security definer set search_path='' as $$
declare b finance_private.bridge; t text;
begin
 if new.source_ref is not null or new.created_by is null or new.voided then return new; end if;
 insert into finance_private.delivery(id) values(new.id) on conflict(id) do update set queued=now(),failed=false;
 select * into b from finance_private.bridge where approved;
 if b.endpoint is not null then
  t:=floor(extract(epoch from clock_timestamp())*1000)::bigint::text||':'||gen_random_uuid()::text;
  begin
   perform net.http_post(url:=b.endpoint,body:=jsonb_build_object('t',t,'sig',encode(extensions.hmac(t,b.secret,'sha256'),'hex')),timeout_milliseconds:=25000);
  exception when others then update finance_private.delivery set failed=true where id=new.id;
  end;
 end if;
 return new;
end;$$;
revoke all on function finance_private.enqueue_expense() from public,anon,authenticated;
create trigger finance_delivery after insert or update on public.finance_expenses for each row execute function finance_private.enqueue_expense();

create function public.finance_edit_expense(p_id uuid,p_version int,p_date date,p_description text,p_category text,p_amount numeric,p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 if not finance_private.can_access() or p_amount is null or p_amount<>round(p_amount,2) then raise exception 'Operación no autorizada o importe inválido'; end if;
 update public.finance_expenses e set reference_date=p_date,description=btrim(p_description),category=p_category,amount=p_amount,notes=coalesce(p_notes,'')
 where e.id=p_id and e.version=p_version and e.source_ref is null and e.created_by is not null and not e.voided
 and exists(select 1 from finance_private.delivery d where d.id=e.id);
 if not found then raise exception 'Gasto de Sheets o versión desactualizada. Actualiza Finance.'; end if;
 return p_id;
end;$$;
revoke all on function public.finance_edit_expense(uuid,int,date,text,text,numeric,text) from public,anon;
grant execute on function public.finance_edit_expense(uuid,int,date,text,text,numeric,text) to authenticated;

create function public.uts_bridge(token text, data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare b finance_private.bridge; op text:=data->>'op'; k uuid;
begin
 if token is null or token !~ '^[0-9a-f]{64}$' then raise exception 'denied'; end if;
 if op='pair' and not exists(select from finance_private.bridge where approved) then
  if (select count(*) from finance_private.bridge)>12 then raise exception 'pairing locked'; end if;
  k:=(data->>'id')::uuid;
  insert into finance_private.bridge(id,secret) values(k,token) on conflict do nothing;
  return jsonb_build_object('id',k);
 end if;
 select * into b from finance_private.bridge where approved and secret=token;
 if not found then raise exception 'denied'; end if;
 if op='pull' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'day',e.reference_date-date '1899-12-30','description',e.description,'category',e.category,'amount',e.amount,'version',e.version))
   from finance_private.delivery d join public.finance_expenses e using(id) where not e.voided),'[]'::jsonb);
 elsif op='fail' then
  update finance_private.bridge set last_error=now() where id=b.id;
  update finance_private.delivery d set failed=true from public.finance_expenses e where d.id=e.id and e.version>d.synced;
 elsif op='push' then
  perform finance_private.refresh_uts(clock_timestamp(),data->'invoices',data->'expenses');
  update finance_private.delivery d set synced=e.version,failed=false from public.finance_expenses e
    where e.id=d.id and not e.voided and exists(select from finance_private.cts_sheet s,jsonb_array_elements(s.expenses) v
    where v->>'id'=e.id::text and (v->>'reference_date')::date=e.reference_date and v->>'description'=e.description
    and v->>'category'=e.category and (v->>'amount')::numeric=e.amount);
  update finance_private.bridge set last_ok=now() where id=b.id;
 else raise exception 'invalid'; end if;
 return jsonb_build_object('ok',true);
end;$$;
revoke all on function public.uts_bridge(text,jsonb) from public,anon,authenticated;
grant execute on function public.uts_bridge(text,jsonb) to service_role;

create or replace function public.finance_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s finance_private.cts_sheet; b finance_private.bridge;
begin
 if not finance_private.can_access() then raise insufficient_privilege using message='Acceso a Finanzas no autorizado';end if;
 select * into s from finance_private.cts_sheet;
 select * into b from finance_private.bridge where approved;
 return jsonb_build_object('entries',s.entries,'sheet_modified_at',s.modified_at,'sync_ok',b.last_ok,'sync_failed',coalesce(b.last_error>b.last_ok,false),
 'expenses',(select coalesce(jsonb_agg(v order by v->>'reference_date' desc,v->>'id'),'[]'::jsonb) from (
 select x||jsonb_build_object('origin','Sheets','status','synced') v from jsonb_array_elements(s.expenses) x
 where not exists(select from finance_private.delivery d where d.id::text=x->>'id')
 union all select to_jsonb(e)||jsonb_build_object('origin','Finance','status',case when d.synced=e.version then 'synced' when d.failed or d.queued<now()-interval '2 minutes' then 'error' else 'pending' end)
 from public.finance_expenses e join finance_private.delivery d using(id) where not e.voided) q),
 'annotations',coalesce((select jsonb_agg(to_jsonb(e) order by e.reference_date desc) from public.finance_annotations e),'[]'::jsonb));
end;$$;
revoke all on function public.finance_snapshot() from public,anon;
grant execute on function public.finance_snapshot() to authenticated;
notify pgrst,'reload schema';

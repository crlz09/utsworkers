create or replace function finance_private.enqueue_expense() returns trigger language plpgsql security definer set search_path='' as $$
declare b finance_private.bridge; t text;
begin
 if new.source_ref is not null or new.created_by is null or (new.voided and auth.uid() is null) then return new; end if;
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
create function public.finance_delete_expense(p_id uuid,p_version integer)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 if not finance_private.can_access() then raise insufficient_privilege using message='Acceso a Finanzas no autorizado'; end if;
 update public.finance_expenses e set voided=true
 where e.id=p_id and e.version=p_version and not e.voided and e.created_by is not null
 and e.source_ref is null and exists(select from finance_private.delivery d where d.id=e.id);
 if not found then raise exception 'Gasto de Sheets o versión desactualizada. Actualiza Finance.'; end if;
 return p_id;
end;$$;
revoke all on function public.finance_delete_expense(uuid,integer) from public,anon;
grant execute on function public.finance_delete_expense(uuid,integer) to authenticated;
create or replace function public.uts_bridge(token text, data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
  return coalesce((select jsonb_agg(jsonb_build_object('remove',e.voided,'id',e.id,'day',e.reference_date-date '1899-12-30','description',e.description,'category',e.category,'amount',e.amount,'version',e.version))
   from finance_private.delivery d join public.finance_expenses e using(id) where (not e.voided and (d.synced<e.version or (data->'present') ? e.id::text))
   or (e.voided and data->>'supportsRemoval'='true' and (data->'present') ? e.id::text)),'[]'::jsonb);
 elsif op='fail' then
  update finance_private.bridge set last_error=now() where id=b.id;
  update finance_private.delivery d set failed=true from public.finance_expenses e where d.id=e.id and e.version>d.synced;
 elsif op='push' then
  -- Only a complete, shorter register can retire a previously acknowledged row.
  -- A missing ID on a still populated row is ambiguous. Fail closed.
  if jsonb_typeof(data->'expenses') is distinct from 'array' or jsonb_typeof(data->'invoices') is distinct from 'array'
    or exists(select from jsonb_array_elements(data->'expenses') r where jsonb_typeof(r)<>'array' or jsonb_array_length(r)<>6
       or (lower(r->>4)='finance' and nullif(r->>5,'') is null))
  then raise exception 'Incomplete register or missing Finance ID'; end if;
  perform 1 from finance_private.cts_sheet for update;
  if exists(select from finance_private.delivery d join public.finance_expenses e using(id)
    where not e.voided and e.version=d.synced and not exists(select from jsonb_array_elements(data->'expenses') r where r->>5=e.id::text)
    and (not exists(select from finance_private.cts_sheet s,jsonb_array_elements(s.expenses) v
          where v->>'id'=e.id::text and jsonb_array_length(s.expenses)>jsonb_array_length(data->'expenses'))
      or exists(select from jsonb_array_elements(data->'expenses') r where nullif(r->>5,'') is null and r->>1=e.description
          and (r->>3)::numeric=e.amount and (r->>0)::int=e.reference_date-date '1899-12-30')))
  then raise exception 'Ambiguous Finance deletion'; end if;
  update public.finance_expenses e set voided=true from finance_private.delivery d
    where d.id=e.id and not e.voided and d.synced=e.version and e.source_ref is null
      and not exists(select from jsonb_array_elements(data->'expenses') r where r->>5=e.id::text);
  perform finance_private.refresh_uts(clock_timestamp(),data->'invoices',data->'expenses');
  update finance_private.delivery d set synced=e.version,failed=false from public.finance_expenses e
    where e.id=d.id and not e.voided and exists(select from finance_private.cts_sheet s,jsonb_array_elements(s.expenses) v
    where v->>'id'=e.id::text and (v->>'reference_date')::date=e.reference_date and v->>'description'=e.description
    and v->>'category'=e.category and (v->>'amount')::numeric=e.amount);
  -- A removal is delivered only after the register confirms absence of its UUID.
  update finance_private.delivery d set synced=e.version,failed=false from public.finance_expenses e
   where e.id=d.id and e.voided and d.synced<e.version
   and not exists(select from jsonb_array_elements(data->'expenses') r where r->>5=e.id::text);
  update finance_private.bridge set last_ok=now() where id=b.id;
 else raise exception 'invalid'; end if;
 return jsonb_build_object('ok',true);
end;$$;
revoke all on function public.uts_bridge(text,jsonb) from public,anon,authenticated;
grant execute on function public.uts_bridge(text,jsonb) to service_role;

notify pgrst,'reload schema';

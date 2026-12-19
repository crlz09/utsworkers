alter table finance_private.cts_sheet add column expenses jsonb, add column linked_ids text[] default '{}';

create function finance_private.refresh_uts(stamp timestamptz, invoices jsonb, costs jsonb)
returns boolean language plpgsql set search_path='' as $$
declare inc jsonb; exp jsonb; ids text[];
begin
 if jsonb_array_length(invoices)=0 or jsonb_array_length(costs)=0 or
 exists(select from jsonb_array_elements(invoices) a where (a->>0)::int is null or (a->>1)::numeric is null or (a->>1)::numeric<0 or (a->>4)::numeric<0 or (a->>6)::numeric<0 or (a->>3 is not null and a->>6 is null)) or
 exists(select from jsonb_array_elements(costs) a where (a->>0)::int is null or nullif(trim(a->>1),'') is null or (a->>3)::numeric is null or (a->>3)::numeric<0) then raise exception 'Incomplete UTS rows'; end if;
 select jsonb_agg(jsonb_build_object(
 'id','uts-'||n,'source_ref','uts-invoices:income:'||n,
 'source_url','https://docs.google.com/spreadsheets/d/1xSaw9qNa04qsVMrm6gVrVtpkD9a-NICm-9myHRdWonM/edit#gid=1573378151&range=A'||n||':L'||n,
 'reference_date',date '1899-12-30'+(a->>0)::int,'billed',round((a->>1)::numeric,2),
 'issued_at',date '1899-12-30'+(a->>2)::int,'paid_at',date '1899-12-30'+(a->>3)::int,
 'payroll_cost',round((a->>4)::numeric,2),'description',coalesce(nullif(a->>8,''),'UTS'),
 'notes',a->>5,'amount',round(coalesce((a->>6)::numeric,0),2),'payment_id',a->>7,
 'kind',case when a->>5 ilike 'referrals' then 'referral' else 'invoice' end,'voided',false
 ) order by (a->>0)::int desc,n desc) into inc from jsonb_array_elements(invoices) with ordinality as t(a,ord)
 cross join lateral (select coalesce((a->>9)::int,ord+1) n) x;
 select jsonb_agg(jsonb_build_object('id',coalesce(nullif(a->>5,''),'sheet-'||ord),
 'reference_date',date '1899-12-30'+(a->>0)::int,'description',a->>1,
 'category',case a->>2 when 'Equipos' then 'equipment' when 'Seguros' then 'insurance' when 'Cursos' then 'training' when 'Comisiones' then 'fees' else 'other' end,
 'amount',round((a->>3)::numeric,2),'notes',e.notes,'voided',false) order by (a->>0)::int desc,ord desc),
 array_agg(a->>5) filter(where nullif(a->>5,'') is not null) into exp,ids
 from jsonb_array_elements(costs) with ordinality as t(a,ord) left join public.finance_expenses e on e.id::text=a->>5;
 if cardinality(ids)<>(select count(distinct id) from unnest(ids) id) then raise exception 'Duplicate Finance ID';end if;
 update finance_private.cts_sheet set entries=inc,expenses=exp,modified_at=stamp,
 linked_ids=array(select distinct id from unnest(linked_ids||coalesce(ids,'{}')) id)
 where modified_at<=stamp and (entries is distinct from inc or expenses is distinct from exp or modified_at<stamp);
 return found;
end;$$;
revoke all on function finance_private.refresh_uts(timestamptz,jsonb,jsonb) from public,anon,authenticated;

create or replace function public.finance_snapshot() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare sheet jsonb;
begin
 if not public.finance_can_access() then raise insufficient_privilege using message='Acceso a Finanzas no autorizado'; end if;
 sheet:=finance_private.read_cts_sheet();
 if sheet is null then raise exception 'Pendiente de lectura de UTS INVOICES'; end if;
 return jsonb_build_object(
 'entries',sheet->'entries','sheet_modified_at',sheet->'modified_at',
 'expenses',coalesce(nullif(sheet->'expenses','null'::jsonb),'[]'::jsonb) ||
 coalesce((select jsonb_agg(to_jsonb(e) order by e.reference_date desc,e.id) from public.finance_expenses e where not ((sheet->'linked_ids') ? e.id::text)),'[]'::jsonb),
 'annotations',coalesce((select jsonb_agg(to_jsonb(e) order by e.reference_date desc,e.id) from public.finance_annotations e),'[]'::jsonb));
end;$$;

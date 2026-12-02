// Runs the actual access migration on isolated PostgreSQL; never writes production.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.env.UTS_PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
    create table public.admin_permissions(user_id uuid primary key,can_delete_workers boolean,can_edit_workers boolean);
    alter table public.admin_permissions enable row level security;grant select on admin_permissions to authenticated;
    create policy self on admin_permissions for select to authenticated using(user_id=auth.uid());
    create function public.can_delete_workers() returns boolean language sql stable as $$select exists(select 1 from admin_permissions where user_id=auth.uid() and can_delete_workers)$$;
    create table payroll_gusto_people(id integer);insert into payroll_gusto_people values(1);
    alter table payroll_gusto_people enable row level security;grant select,insert,update on payroll_gusto_people to authenticated;
    create policy staff on payroll_gusto_people for all to authenticated using((select can_delete_workers())) with check((select can_delete_workers()));
    create table contractor_paystubs(worker_id uuid);insert into contractor_paystubs values('${id(4)}');
    alter table contractor_paystubs enable row level security;grant select,insert on contractor_paystubs to authenticated;
    create policy staff_read on contractor_paystubs for select to authenticated using((select can_delete_workers()));
    create policy staff_insert on contractor_paystubs for insert to authenticated with check((select can_delete_workers()));
    create policy worker_self on contractor_paystubs for select to authenticated using(worker_id=auth.uid());
    create function public.get_payroll_cts_week(p_week_start date) returns jsonb language plpgsql as $$begin if not public.can_delete_workers() then raise exception 'Access denied';end if;return '{}'::jsonb;end$$;
    insert into auth.users values('${id(1)}','carlosjmr12@gmail.com'),('${id(2)}','enmanuel2050@gmail.com'),('${id(3)}','andrearamirez@universaltalentsource.com'),('${id(4)}','worker@example.test');
    insert into admin_permissions values('${id(1)}',true,true),('${id(2)}',true,true),('${id(3)}',true,true);
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261202041814_payroll_admin_access.sql',import.meta.url),'utf8'));
  for(const n of [1,2,3,4]){
    await db.exec(`set role authenticated;set request.jwt.claim.sub='${id(n)}';`);
    assert.equal((await db.query('select public.can_access_payroll() as allowed')).rows[0].allowed,n<=2);
    assert.equal((await db.query('select * from payroll_gusto_people')).rows.length,n<=2?1:0);
    assert.equal((await db.query('select * from contractor_paystubs')).rows.length,n<=2||n===4?1:0);
    if(n<=2)await db.query("select get_payroll_cts_week('2026-11-16')");
    else await assert.rejects(db.query("select get_payroll_cts_week('2026-11-16')"),/Access denied/);
    if(n===3){assert.equal((await db.query('select can_delete_workers() as allowed')).rows[0].allowed,true,'Other supervisor privileges remain unchanged');await assert.rejects(db.query(`insert into contractor_paystubs values('${id(3)}')`),/row-level security/);}
  }
  await db.exec('set role anon;');await assert.rejects(db.query('select can_access_payroll()'),/permission denied/);
  console.log('Verified Carlos/Enmanuel access, Andrea denial despite supervisor privileges, direct API/RPC protection, anonymous denial and worker own-paystub access.');
}finally{await db.close();}

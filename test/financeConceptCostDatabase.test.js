import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {newLine,summary} from '../src/lib/conceptEngine.js';
const sql=n=>readFileSync(new URL(`../supabase/migrations/${n}.sql`,import.meta.url),'utf8');
const line=patch=>({...newLine({sourceName:'QA Worker',project:'QA',regular:40,overtime:12.75,doubleTime:0,billRate:45,otBillRate:60,serviceFee:0,billPerDiem:0}),payRate:30,otMultiplier:1.5,dtMultiplier:2,perDiemType:'hourly',perDiemRate:10,eligibleHours:52.75,...patch});
test('Concept payroll seeds Finance, tracks approved revisions, preserves manual W2 corrections and restores automatic cost',async()=>{
 const db=new PGlite(),admin='00000000-0000-4000-8000-000000000001',doc='00000000-0000-4000-8000-000000000002';
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);insert into auth.users values('${admin}');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create table invoices(id uuid primary key default gen_random_uuid(),invoice_number text,status text,client_name text,total numeric,date_to date,invoice_date date,created_at timestamptz default now(),paid_at timestamptz);
   create table cts_weekly_reports(invoice_id uuid,week_ending date);
   create table concept_payrolls(id uuid primary key,week_ending date,status text,payload jsonb,version integer);
   grant select on invoices,concept_payrolls to authenticated;`);
  await db.exec(sql('20261211023935_finance_workspace'));
  await db.exec(sql('20261216204204_finance_finalized_invoices'));
  await db.exec(`insert into finance_private.allowed_users values('${admin}');insert into invoices(invoice_number,status,total,date_to,invoice_date) values('UTS-CTS-20261213','finalized',3000,'2026-12-13','2026-12-16');`);
  await db.exec(sql('20261216210853_finance_concept_payroll_cost'));
  let payload={rows:[line({})]};
  await db.query("insert into concept_payrolls values($1,'2026-12-13','Draft',$2,1)",[doc,JSON.stringify(payload)]);
  const entry=async()=> (await db.query('select * from finance_entries')).rows[0];
  assert.equal((await entry()).payroll_cost,null);
  await db.query("update concept_payrolls set status='Approved',version=2 where id=$1",[doc]);
  let e=await entry();assert.equal(Number(e.payroll_cost),summary(payload.rows).totalPay/100);assert.equal(e.payroll_override,false);assert.equal(e.concept_payroll_version,2);
  await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${admin}',false)`);
  await assert.rejects(db.query('update finance_entries set payroll_cost=2400'),/Explain the manual/);
  await db.query("update finance_entries set payroll_cost=2400,payroll_override_reason='Impuestos patronales W2 confirmados'");
  e=await entry();assert.equal(e.payroll_override,true);assert.equal(Number(e.payroll_cost),2400);
  await assert.rejects(db.query('update finance_entries set concept_payroll_cost=1'),/managed automatically/);
  await assert.rejects(db.query('select finance_private.sync_concept_payroll($1)',[doc]),/permission denied/);
  await db.exec('reset role');
  payload.rows[0].extras=20;
  await db.query('update concept_payrolls set payload=$1,version=3',[JSON.stringify(payload)]);
  e=await entry();assert.equal(Number(e.payroll_cost),2400);assert.equal(Number(e.concept_payroll_cost),summary(payload.rows).totalPay/100);assert.equal(e.concept_payroll_version,3);
  await db.exec(`set role authenticated`);
  await db.query('update finance_entries set payroll_cost=concept_payroll_cost');
  assert.equal((await entry()).payroll_override,false);
  await db.exec('reset role');payload.rows[0].extras=30;
  await db.query('update concept_payrolls set payload=$1,version=4',[JSON.stringify(payload)]);
  assert.equal(Number((await entry()).payroll_cost),summary(payload.rows).totalPay/100);
  // Invoice arriving after approval also receives the correct cost once.
  await db.exec('delete from finance_entries');
  await db.query("insert into invoices(invoice_number,status,total,date_to,invoice_date) values('UTS-CTS-20261213','finalized',3000,'2026-12-13','2026-12-16')");
  assert.equal(Number((await entry()).payroll_cost),summary(payload.rows).totalPay/100);
  // Every supported per diem mode, fractional rates, DT and excluded rows match JS cents.
  const examples=[line({perDiemType:'none',payRate:'35.25',doubleTime:2.25}),line({perDiemType:'daily',perDiemRate:125,eligibleDays:5}),line({perDiemType:'fixed',fixedPerDiem:500}),line({perDiemOverride:'0'}),line({paymentIncluded:false,payRate:''})];
  const amount=(await db.query('select finance_private.concept_payroll_amount($1) amount',[JSON.stringify({rows:examples})])).rows[0].amount;
  assert.equal(Number(amount),summary(examples).totalPay/100);
  await db.exec("insert into invoices(invoice_number,status,total,date_to,invoice_date) values('UTS-CTS-20261206','finalized',3000,'2026-12-06','2026-12-10');update finance_entries set payroll_cost=2500 where reference_date='2026-12-06';");
  await db.query("insert into concept_payrolls values(gen_random_uuid(),'2026-12-06','Exported',$1,5)",[JSON.stringify({rows:[line({})]})]);
  const historical=(await db.query("select * from finance_entries where reference_date='2026-12-06'")).rows[0];
  assert.equal(Number(historical.payroll_cost),2500);assert.equal(historical.payroll_override,true);assert.ok(historical.payroll_override_reason);

 }finally{await db.close();}
});

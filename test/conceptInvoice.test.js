import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {billingSourceForDraft,conceptInvoiceSource,conceptOpeningStep} from '../src/lib/conceptInvoice.js';
import {weeklyInvoiceLines,weeklyReportTotals} from '../src/lib/ctsWeeklyReport.js';
import {createWeeklyInvoice} from '../src/lib/ctsWeeklyInvoice.js';
const rows=()=>[['EMPLOYEE NAME','CONTRACTOR'],['UTS 12/13/2026',null,'HOURS','OT HOURS',null,'RATE'],
 ['QA Worker','QA project',28,0,0,44.5,59.25,0,1246,0,0,0],
 ['QA Worker','QA project',0,8,0,44.5,79,0,0,632,0,40,'DOUBLETIME'],
 [null,null,null,null,null,null,null,null,'Reimbursement',100],
 [null,null,null,null,null,null,null,null,'Credit',-50],
 [null,null,null,null,null,null,null,null,'TOTAL DUE 12/13/2026',1968]];
const sql=name=>readFileSync(new URL(`../supabase/migrations/${name}.sql`,import.meta.url),'utf8');
test('Concept retains the original CTS invoice model across payroll overrides and resume stages',()=>{
 const source=conceptInvoiceSource(rows(),'QA.xlsx','2026-12-13');
 assert.equal(source.entries[1].doubleTime,8);assert.equal(source.entries[1].overtime,0);
 assert.equal(weeklyReportTotals(source).total,1968);
 const doc={status:'Draft',rows:[{regular:28,extras:580,paymentIncluded:true},{overtime:8,paymentIncluded:false}],ctsInvoiceSource:source};
 const before=JSON.stringify(weeklyInvoiceLines(source));doc.rows[0].regular=10;doc.rows.pop();
 assert.equal(JSON.stringify(weeklyInvoiceLines(doc.ctsInvoiceSource)),before);
 assert.throws(()=>conceptInvoiceSource(rows(),'QA.xlsx','2026-12-20'),/Week Ending/);
 assert.equal(conceptOpeningStep({...doc,rows:[]}),1);assert.equal(conceptOpeningStep(doc),2);
 for(const [status,step] of [['Reviewed',3],['Approved',4],['Exported',5],['Paid',5]])assert.equal(conceptOpeningStep({...doc,status}),step);
});
test('shared CTS RPC finalizes the same invoice once and registers Finance once, independently of UTS pay',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql as $$select null::uuid$$;
   create function public.can_manage_cts_jobs() returns boolean language sql as $$select true$$;
   create table public.invoices(id uuid primary key default gen_random_uuid(),invoice_number text unique,status text,client_name text,total numeric,date_to date,invoice_date date,created_at timestamptz default now(),paid_at timestamptz,meta jsonb,lines jsonb);
   create function public.create_invoice_snapshot(p_invoice jsonb,p_line_items jsonb) returns uuid language plpgsql as $$declare result uuid;begin
    insert into public.invoices(invoice_number,status,client_name,total,date_to,invoice_date,meta,lines) values(p_invoice->>'invoice_number',p_invoice->>'status',p_invoice->>'client_name',(p_invoice->>'total')::numeric,(p_invoice->>'date_to')::date,(p_invoice->>'invoice_date')::date,p_invoice,p_line_items) returning id into result;return result;end$$;`);
  await db.exec(sql('20261022014613_cts_weekly_reports'));
  const dt=sql('20261216163439_cts_weekly_double_time');await db.exec(dt.slice(0,dt.indexOf('create or replace function public.get_payroll_cts_week')));
  await db.exec(sql('20261022023050_cts_weekly_invoice_defaults'));
  await db.exec(sql('20261211023935_finance_workspace'));
  await db.exec(sql('20261216204204_finance_finalized_invoices'));
  const source=conceptInvoiceSource(rows(),'QA.xlsx','2026-12-13');
  const id=(await db.query('select public.save_cts_weekly_report(null,null,$1::jsonb) id',[JSON.stringify(source)])).rows[0].id;
  const revision=(await db.query('select revision from cts_weekly_reports where id=$1',[id])).rows[0].revision;
  const meta=createWeeklyInvoice('2026-12-13','2026-12-16');
  const invoice=async()=> (await db.query('select public.invoice_cts_weekly_report($1,$2,$3::jsonb) id',[id,revision,JSON.stringify(meta)])).rows[0].id;
  const first=await invoice();assert.equal(await invoice(),first);
  const record=(await db.query('select * from invoices')).rows[0];
  assert.equal(Number(record.total),1968);assert.equal(record.invoice_number,'UTS-CTS-20261213');
  assert.deepEqual(record.lines.map(l=>[l.product_service_name,l.qty,l.rate,l.amount]),weeklyInvoiceLines(source).map(l=>[l.product_service_name,l.qty,l.rate,l.amount]));
  assert.equal((await db.query('select count(*) n from finance_entries')).rows[0].n,1);
  await assert.rejects(db.query('select public.save_cts_weekly_report($1,$2,$3::jsonb)',[id,revision,JSON.stringify(source)]),/invoiced|locked|changed/i);
  await db.exec('create schema concept_private');await db.exec(sql('20261216205036_concept_cts_invoice_stage'));
  await db.exec(sql('20261230120000_cts_invoice_source_rates'));
  await db.query('select concept_private.validate_invoice_source($1::jsonb)',[JSON.stringify(source)]);
  await db.exec(`create function public.concept_can_access() returns boolean language sql as $$select true$$;
   create table public.concept_payrolls(id uuid,week_ending date,status text,payload jsonb,version integer,created_by uuid,created_at timestamptz,approved_at timestamptz,updated_by uuid,updated_at timestamptz,change_reason text);
   create trigger concept_guard before insert on public.concept_payrolls for each row execute function concept_private.guard_payroll();`);
  const payload={rows:[],adjustments:[],ctsInvoiceSource:source};
  const saved=(await db.query("insert into concept_payrolls(id,week_ending,status,payload) values(gen_random_uuid(),'2026-12-13','Draft',$1) returning payload",[JSON.stringify(payload)])).rows[0].payload;
  assert.deepEqual(saved.ctsInvoiceSource,source);
  await assert.rejects(db.query("insert into concept_payrolls(id,week_ending,status,payload) values(gen_random_uuid(),'2026-12-20','Draft',$1)",[JSON.stringify(payload)]),/week mismatch/);
  const invalid=structuredClone(source);invalid.entries[0].tax_id='DO-NOT-STORE';
  await assert.rejects(db.query('select concept_private.validate_invoice_source($1::jsonb)',[JSON.stringify(invalid)]),/Unknown CTS employee/);
  invalid.entries[0]=source.entries[0];invalid.warnings=[{privateData:'DO-NOT-STORE'}];
  await assert.rejects(db.query('select concept_private.validate_invoice_source($1::jsonb)',[JSON.stringify(invalid)]),/Invalid CTS warning/);
  // G and L are independent of the general fee. Two half-cent REG
  // amounts must add to exactly 81.25, not 81.26.
  const data = rows();
  data.splice(2, data.length-2,
    ['A','Site',1.25,0,0,32.5,42,0,40.625,0,0,0],
    ['B','Site',1.25,0,0,32.5,42,0,40.625,0,0,0],
    ['C','Site',40,11.5,0,44.5,60,0,1780,690,0,57.5],
    [null,null,null,null,null,null,null,null,'TOTAL DUE 12/13/2026',2608.75]);
  const imported = conceptInvoiceSource(data,'QA.xlsx','2026-12-13');
  assert.equal(weeklyReportTotals(imported).difference,0);
  const old = structuredClone(imported);
  delete old.billingVersion;
  const e = old.entries[2];
  delete e.otRate; delete e.otFeeAmount; delete e.otFeeHours;
  const payroll = [{sourceName:'C',project:'Site',sourceHours:{regular:40,overtime:11.5},
    serviceFee:57.5,otBillRate:60,sourceBilling:2527.5,payRate:12,regular:1}];
  const original = structuredClone({old,payroll});
  const restored = billingSourceForDraft(old,payroll);
  assert.deepEqual({old,payroll},original);
  assert.deepEqual(weeklyInvoiceLines(restored),weeklyInvoiceLines(imported));
  assert.equal(billingSourceForDraft(old,[]).billingVersion,undefined);
  await db.query('select concept_private.validate_invoice_source($1::jsonb)',[JSON.stringify(restored)]);
  const lines = (await db.query('select public.cts_weekly_invoice_lines($1) as lines',[JSON.stringify(restored)])).rows[0].lines;
  assert.deepEqual(lines.map(x=>x.amount),[40.63,40.62,1780,747.5]);
  assert.equal(lines.at(-1).rate,65);
  restored.entries[2].otFeeHours=0;
  await assert.rejects(db.query('select public.cts_weekly_invoice_lines($1)',[JSON.stringify(restored)]),/Invalid OT fee/);
 } finally {await db.close();}
});

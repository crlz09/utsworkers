import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { blankWeeklyReport, weeklyInvoiceLines } from '../src/lib/ctsWeeklyReport.js';

test('Postgres matches JS for mixed REG/OT/DT, rejects invalid DT and keeps old payloads compatible',async()=>{
  const db=new PGlite();
  try {
    const migration=readFileSync(new URL('../supabase/migrations/20261216163439_cts_weekly_double_time.sql',import.meta.url),'utf8');
    await db.exec(migration.slice(0,migration.indexOf('create or replace function public.get_payroll_cts_week')));
    const report={...blankWeeklyReport(),weekEnding:'2026-12-13',entries:[{name:'Worker',contractor:'Project',regular:28,overtime:2.25,doubleTime:8,rate:44.5,perDiemDays:2,perDiemRate:100}],adjustments:[{description:'Extra',amount:25}],deductions:[{description:'Credit',amount:10}]};
    const lines=async()=> (await db.query('select public.cts_weekly_invoice_lines($1::jsonb) lines',[JSON.stringify(report)])).rows[0].lines;
    const comparable=l=>l.map(line=>Object.fromEntries(Object.entries(line).filter(([key])=>key!=='details')));
    assert.deepEqual(await lines(),comparable(weeklyInvoiceLines(report)));
    for(const invalid of [-1,null,'8',1000001]){
      report.entries[0].doubleTime=invalid;
      await assert.rejects(lines(),/doubleTime/);
    }
    delete report.entries[0].doubleTime;
    assert.deepEqual(await lines(),comparable(weeklyInvoiceLines(report)));
  } finally {await db.close();}
});

test('CTS payroll source retains DT and preserves historical signatures and access checks',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create table public.cts_weekly_reports(id uuid,week_ending date,revision integer,invoice_id uuid,payload jsonb);
      create table public.cts_job_candidates(id uuid,worker_id uuid,name_snapshot text,hiring_mode text);
      create table public.workers(id uuid,name text);
      create table public.payroll_cts_source_links(report_id uuid,source_name text,source_contractor text,assignment_id uuid);
      create function public.can_access_payroll() returns boolean language sql as $$select current_setting('test.authorized',true)='yes'$$;
      create function public.payroll_cts_name_matches(a text,b text) returns boolean language sql as $$select a=b$$;
      set test.authorized='yes';
      insert into public.cts_job_candidates values('00000000-0000-4000-8000-000000000001',null,'Worker','owned');`);
    const old=readFileSync(new URL('../supabase/migrations/20261030204525_payroll_cts_weekly_source.sql',import.meta.url),'utf8');
    await db.exec(old.slice(old.indexOf('create function public.get_payroll_cts_week'),old.indexOf('create function public.link_payroll_cts_source')).replaceAll('can_delete_workers()','can_access_payroll()'));
    const report={fee:5,entries:[{name:'Worker',contractor:'Project',regular:28,overtime:0,rate:44.5,perDiemDays:0,perDiemRate:0}]};
    await db.query("insert into public.cts_weekly_reports values('00000000-0000-4000-8000-000000000002','2026-12-13',1,null,$1)",[JSON.stringify(report)]);
    const source=async()=> (await db.query("select public.get_payroll_cts_week('2026-12-07') data")).rows[0].data;
    const before=await source();
    const migration=readFileSync(new URL('../supabase/migrations/20261216163439_cts_weekly_double_time.sql',import.meta.url),'utf8');
    await db.exec(migration);
    assert.deepEqual(await source(),before);
    report.entries[0].doubleTime=8;
    await db.query('update public.cts_weekly_reports set payload=$1',[JSON.stringify(report)]);
    const after=await source();
    assert.equal(after.entries[0].doubleTime,8);
    assert.equal(after.lines[0].double_time_hours,8);
    assert.equal(after.lines[0].overtime_hours,0);
    assert.notEqual(after.lines[0].source_signature,before.lines[0].source_signature);
    await db.exec("set test.authorized='no'");
    await assert.rejects(source(),/Supervisor access/);
  } finally {await db.close();}
});

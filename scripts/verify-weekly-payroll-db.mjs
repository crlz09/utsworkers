// Isolated PostgreSQL verification. Does not connect to Supabase or modify real data.
// UTS_PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node scripts/verify-weekly-payroll-db.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { PGlite } = await import(process.env.UTS_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$select '00000000-0000-4000-8000-000000000001'::uuid$$;
    create function public.can_access_payroll() returns boolean language sql stable as $$select current_setting('test.supervisor',true)='yes'$$;
    grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
    create table public.cts_weekly_reports(id uuid primary key,revision integer not null,payload jsonb not null);
    create table public.cts_job_candidates(id uuid primary key,hiring_mode text,per_diem_snapshot text,updated_at timestamptz);
    grant select,update on public.cts_weekly_reports,public.cts_job_candidates to authenticated;
    insert into auth.users values('00000000-0000-4000-8000-000000000001');
    insert into cts_weekly_reports values('00000000-0000-4000-8000-000000000002',1,'{"entries":[{"name":"CENTENO, MANUEL","contractor":"Gaylor"}],"adjustments":[]}');
    insert into cts_job_candidates values('00000000-0000-4000-8000-000000000003','owned','100/day','2026-12-01T12:00:00Z');
    insert into cts_job_candidates values('00000000-0000-4000-8000-000000000004','referred','100/day','2026-12-01T12:00:00Z');
  `);
  const migration = await readFile(new URL('../supabase/migrations/20261202042548_cts_payroll_weekly_preparation.sql', import.meta.url),'utf8');
  await db.exec(migration);
  await db.exec(`set role authenticated; set test.supervisor='yes';`);
  const reportId='00000000-0000-4000-8000-000000000002',assignmentId='00000000-0000-4000-8000-000000000003';
  const inputs={lines:[{key:JSON.stringify(['CENTENO, MANUEL','Gaylor']),assignmentId,assignmentUpdatedAt:'2026-12-01T12:00:00Z',payType:'1099',baseRate:32,perDiemMode:'review',perDiemRate:10,perDiemDays:'',perDiemWeekly:'',extras:0,recoveries:0,w2Cost:'',notes:''}],adjustmentLinks:{}};
  const save=async(revision,value=inputs,source=1)=>db.query('select * from public.save_payroll_weekly_preparation($1,$2,$3,$4)',[reportId,source,revision,value]);
  let result=await save(null);assert.equal(result.rows[0].revision,1);
  result=await save(1);assert.equal(result.rows[0].revision,2);
  await assert.rejects(save(1),/Preparation changed/);
  await assert.rejects(save(2,{...inputs,lines:[]}),/every CTS/);
  await assert.rejects(save(2,{...inputs,lines:[{...inputs.lines[0],key:'["OTHER","Gaylor"]'}]}),/Unknown CTS/);
  await assert.rejects(save(2,{...inputs,lines:[{...inputs.lines[0],assignmentId:'00000000-0000-4000-8000-000000000004'}]}),/OWNED/);
  await assert.rejects(save(2,{...inputs,lines:[{...inputs.lines[0],baseRate:'1e2'}]}),/Invalid amount/);
  await assert.rejects(save(2,{...inputs,lines:[{...inputs.lines[0],baseRate:-1}]}),/Invalid amount/);
  await assert.rejects(save(2,{...inputs,lines:[{...inputs.lines[0],notes:{instruction:'not data'}}]}),/Invalid preparation row/);
  await assert.rejects(save(2,{...inputs,adjustmentLinks:{0:inputs.lines[0].key}}),/Unknown CTS adjustment/);
  await assert.rejects(db.query('select public.confirm_owned_hourly_per_diem($1,$2)',[assignmentId,'100']),/Assignment changed/);
  await db.query('select public.confirm_owned_hourly_per_diem($1,$2)',[assignmentId,'100/day']);
  assert.equal((await db.query('select per_diem_snapshot from cts_job_candidates where id=$1',[assignmentId])).rows[0].per_diem_snapshot,'$10/hr');
  assert.equal((await db.query('select inputs from payroll_weekly_preparations')).rows[0].inputs.lines[0].perDiemMode,'review','Conversion does not rewrite saved preparation');
  await assert.rejects(db.query('select public.confirm_owned_hourly_per_diem($1,$2)',['00000000-0000-4000-8000-000000000004','100/day']),/OWNED/);
  await db.exec(`update cts_job_candidates set updated_at='2026-12-01T13:00:00Z' where id='${assignmentId}';`);
  await assert.rejects(save(2),/Assignment changed/);
  await db.exec(`update cts_weekly_reports set revision=2;`);
  await assert.rejects(save(2),/CTS report changed/);
  await db.exec(`set test.supervisor='no';`);
  assert.equal((await db.query('select * from payroll_weekly_preparations')).rows.length,0,'RLS hides preparations from non-supervisors');
  await assert.rejects(save(2),/Supervisor access/);
  await db.exec('set role anon;');
  await assert.rejects(db.query('select * from payroll_weekly_preparations'),/permission denied/);
  await assert.rejects(db.query('select public.confirm_owned_hourly_per_diem($1,$2)',[assignmentId,'100/day']),/permission denied/);
  console.log('PostgreSQL verified: atomic preparation, source/assignment versions, stale saves, input validation, explicit conversion, preserved drafts, supervisor RLS and anonymous denial.');
} finally { await db.close(); }

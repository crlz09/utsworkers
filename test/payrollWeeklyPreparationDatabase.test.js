import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
test('reviewed payment hours require valid amounts, explanation and a current source revision',async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;insert into auth.users values(auth.uid());create function public.can_access_payroll() returns boolean language sql as $$select true$$;
 create table public.cts_weekly_reports(id uuid primary key,revision integer,payload jsonb);create table public.cts_job_candidates(id uuid primary key,hiring_mode text,updated_at timestamptz,per_diem_snapshot text);`);
 for(const f of ['20261202042548_cts_payroll_weekly_preparation.sql','20261211114924_weekly_payroll_reviewed_hours.sql'])await db.exec(await fs.readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8'));
 const id='00000000-0000-0000-0000-000000000002',source={entries:[{name:'Example Worker',contractor:'Example Project',regular:43.75,overtime:34}],adjustments:[]};
 await db.query('insert into cts_weekly_reports values($1,1,$2)',[id,source]);
 const line={key:JSON.stringify(['Example Worker','Example Project']),assignmentId:'',baseRate:30,payType:'1099',perDiemMode:'weekly',perDiemWeekly:740,extras:150,notes:'Prior-week billing is separate from current payroll.',regularOverride:40,overtimeOverride:34};
 const save=(r,l)=>db.query('select * from save_payroll_weekly_preparation($1,1,$2,$3)',[id,r,{lines:[l],adjustmentLinks:{}}]);
 await assert.rejects(save(null,{...line,notes:''}),/Explain reviewed/);
 await assert.rejects(save(null,{...line,regularOverride:-1}),/Invalid amount/);
 await assert.rejects(save(null,{...line,regularOverride:140}),/exceed 168/);
 await assert.rejects(save(null,{...line,regularOverride:'1.001'}),/Invalid amount/);
 const saved=(await save(null,line)).rows[0];assert.equal(saved.inputs.lines[0].regularOverride,40);assert.equal(saved.inputs.lines[0].extras,150);
 assert.deepEqual((await db.query('select payload from cts_weekly_reports')).rows[0].payload,source);
 await db.query('update cts_weekly_reports set revision=2');await assert.rejects(save(saved.revision,line),/CTS report changed/);
 }finally{await db.close();}
});

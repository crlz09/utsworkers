import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('resends are private, unique per attempt, and preserve original acceptance',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create table public.contractor_paystubs(id uuid primary key);
      create function public.can_delete_workers() returns boolean language sql as $$select false$$;`);
    for(const file of ['20261105013057_paystub_email_delivery','20261229172500_paystub_resends']){
      await db.exec(await readFile('supabase/migrations/'+file+'.sql','utf8'));
    }
    const worker='00000000-0000-4000-8000-000000000001';
    const stub='00000000-0000-4000-8000-000000000002';
    const fields='paystub_id,email_to,email_from,subject,request_payload,review_key,sent_by';
    const values=`'${stub}','test@example.org','from@example.org','test','{}','key','${worker}'`;
    await db.exec(`insert into auth.users values ('${worker}');
      insert into contractor_paystubs values ('${stub}');
      insert into contractor_paystub_deliveries (${fields},state,sent_at,provider_id) values (${values},'sent',now(),'original');
      set role service_role;`);
    const insert=`insert into contractor_paystub_resends (${fields},attempt) values (${values},1) returning *`;
    await db.exec(insert);
    await assert.rejects(db.exec(insert),/duplicate key/);
    await db.exec("update contractor_paystub_resends set state='sent',sent_at=now(),provider_id='copy'");
    await assert.rejects(db.exec("update contractor_paystub_resends set last_error='changed'"),/cannot be changed/);
    assert.equal((await db.query('select provider_id from contractor_paystub_deliveries')).rows[0].provider_id,'original');
    await db.exec("reset role; set role authenticated;");
    await assert.rejects(db.exec("select * from contractor_paystub_resends"),/permission denied/);
  } finally {await db.close();}
});

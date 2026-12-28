import {test} from 'node:test';
import assert from 'node:assert/strict';
import {candidate,privateFields,message,gmailUrl,columns,sourcingDefaults,projectRows} from '../src/lib/sourcing.js';

test("candidate defaults and project pricing are editable without profile writes",()=>{
  const worker={id:1,name:"Test",email:"test@example.org",phone:"+13175550100",date_of_birth:"1999-03-07",ssn_last4:"0042",rate:"29"};
  const row={...candidate(worker,{rate_snapshot:32,class_snapshot:"E4",english_snapshot:"80%"},"Site"),...privateFields(worker)};
  assert.deepEqual([row.name,row.email,row.phone,row.dob,row.last,row.exp,row.rate,row.english],["Test","test@example.org","(317) 555-0100","03/07/1999","0042","E4","$32/hr","80%"]);
  row.name="Edited";
  row.last="0001";
  assert.equal(worker.name,"Test");
  assert.equal(worker.ssn_last4,"0042");
  assert.equal(privateFields({ssn_last4:"123456789"}).last,"");
});
test("copy includes visible fields only and escapes untrusted text",()=>{
  const row={name:"A & B",email:"<img>",last:"0042",dob:"03/07/1999"};
  const mail=message([row],["name","email"],"<script>","Regards");
  assert.doesNotMatch(mail.html+mail.text,/0042|1999/);
  assert.doesNotMatch(mail.html,/<script>|<img>/);
  assert.match(mail.table,/A &amp; B/);
  assert.match(message([row],Object.keys(columns),"","").table,/0042/);
});
test("Gmail receives only envelope and subject",()=>{
  const url=new URL(gmailUrl({to:"a@example.org",cc:"A@example.org; b@example.org",bcc:"c@example.org",subject:"A & B",body:"private"}));
  assert.equal(url.searchParams.get("cc"),"b@example.org");
  assert.equal(url.searchParams.get("su"),"A & B");
  assert.ok(!url.href.includes("private"));
  assert.throws(()=>gmailUrl({to:"invalid",cc:"",bcc:"",subject:""}));
});

test("manual sourcing uses a draft project without a job or old assignment",()=>{
  const defaults=sourcingDefaults(null,"  Walmart - Avon  ");
  assert.equal(defaults.subject,"Candidates for Walmart - Avon");
  assert.match(defaults.before,/Walmart - Avon project/);
  const entries=[{name:"Alex",project:null},{name:"Sam",project:"Custom"}];
  assert.deepEqual(projectRows(entries,defaults.project).map(r=>r.project),["Walmart - Avon","Custom"]);
  assert.deepEqual(projectRows(entries,"Site B").map(r=>r.project),["Site B","Custom"]);
  assert.equal(entries[0].project,null);
  assert.equal(sourcingDefaults(null,"  ").project,"");
});
test("existing projects keep their location and original template",()=>{
  const d=sourcingDefaults({level_type:"Walmart",city:"Avon",state:"IN"});
  assert.equal(d.project,"Walmart - Avon");
  assert.match(d.before,/Walmart project in Avon, IN:/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { assignmentPerDiem, assignmentWeeklyInput, calculateWeeklyModel, createWeeklyInputs, weeklySourceGroups, weeklyModelCsv, weeklyPaystubValues } from '../src/lib/payrollWeeklyModel.js';

const assignment={id:'a',worker_id:'worker',candidate_status:'placed',hiring_mode:'owned',name_snapshot:'Manuel Centeno',worker:{name:'Manuel Centeno'},job:{level_type:'Gaylor'},payment_type:'1099',rate_snapshot:32,per_diem_snapshot:'$10/hr',updated_at:'2026-12-01T12:00:00Z'};
const report=()=>({weekEnding:'2026-11-22',fee:5,entries:[{name:'CENTENO, MANUEL',contractor:'Gaylor',regular:40,overtime:36.5,rate:47,perDiemDays:0,perDiemRate:0}],adjustments:[],deductions:[],sourceTotal:4362});
const inputs=r=>createWeeklyInputs(r,[assignment]);

test('CTS starts the UTS model; pay uses assignment base salary and hourly per diem, never invoice rate',()=>{
  const r=report(), lines=inputs(r), model=calculateWeeklyModel(r,lines,[assignment]);
  const row=model.rows[0];
  assert.equal(row.wages,3032);assert.equal(row.perDiem,765);assert.equal(row.net,3797);
  assert.equal(row.income,4362);assert.equal(row.fee,382.5);assert.equal(row.margin,565);
  assert.equal(model.summary.contractors,3797);assert.equal(model.summary.w2Gross,0);assert.equal(model.complete,true);
  assert.equal(model.summary.payroll,3797);
});
test('recoveries reduce payment and carry forward balances without increasing operating profit',()=>{
  const r=report(), lines=inputs(r);lines[0].recoveries=4000;
  const model=calculateWeeklyModel(r,lines,[assignment]);
  assert.equal(model.rows[0].net,0);assert.equal(model.rows[0].carryForward,203);
  assert.equal(model.summary.recoveries,4000);assert.equal(model.summary.margin,565);
  assert.equal(model.summary.payroll,0);
});
test('Owned $100 daily terms require review; explicit hourly terms are already hourly',()=>{
  assert.equal(assignmentPerDiem(null).mode,'review');
  for(const value of ['100','$100/day','100 diario','100/día','100.00 daily'])assert.equal(assignmentPerDiem(value).legacy100,true,value);
  for(const value of ['100/hr','10/hr','125/day','NO','0'])assert.equal(assignmentPerDiem(value).legacy100,false,value);
  const a={...assignment,per_diem_snapshot:'100'},r=report();
  const model=calculateWeeklyModel(r,createWeeklyInputs(r,[a]),[a]);
  assert.equal(model.summary.margin,null);assert.equal(model.rows[0].perDiem,null);assert.ok(model.rows[0].issues.some(s=>s.includes('$100')));
});
test('missing salary, duplicate identities and changed assignment snapshots remain pending',()=>{
  const r=report(),a={...assignment,rate_snapshot:null};
  let model=calculateWeeklyModel(r,createWeeklyInputs(r,[a]),[a]);
  assert.equal(model.rows[0].wages,null);assert.equal(model.summary.margin,null);
  const duplicates=[assignment,{...assignment,id:'b'}];
  assert.equal(createWeeklyInputs(r,duplicates)[0].assignmentId,'');
  model=calculateWeeklyModel(r,inputs(r),[{...assignment,updated_at:'2026-12-01T13:00:00Z'}]);
  assert.equal(model.summary.margin,null);assert.ok(model.rows[0].issues.some(s=>s.includes('cambió')));
});
test('W2 cost is explicit, classifications remain separate and incomplete costs do not look like profit',()=>{
  const r=report(),a={...assignment,payment_type:'W2',per_diem_snapshot:'NO'},lines=createWeeklyInputs(r,[a]);
  let model=calculateWeeklyModel(r,lines,[a]);
  assert.equal(model.summary.w2Gross,3032);assert.equal(model.summary.w2Cost,null);assert.equal(model.summary.margin,null);
  lines[0].w2Cost=3300;model=calculateWeeklyModel(r,lines,[a]);
  assert.equal(model.summary.w2Cost,3300);assert.equal(model.summary.contractors,0);assert.equal(model.summary.margin,1062);
  lines[0].w2Cost=100;assert.equal(calculateWeeklyModel(r,lines,[a]).summary.margin,null);
});
test('daily and weekly amounts need explicit eligible days or approved totals; extras are separate costs',()=>{
  const r=report(),lines=inputs(r);lines[0].perDiemMode='daily';lines[0].perDiemRate=125;
  assert.equal(calculateWeeklyModel(r,lines,[assignment]).rows[0].perDiem,null);
  lines[0].perDiemDays=7;assert.equal(calculateWeeklyModel(r,lines,[assignment]).rows[0].perDiem,875);
  lines[0].perDiemMode='weekly';lines[0].perDiemWeekly=600;lines[0].extras=100;
  const row=calculateWeeklyModel(r,lines,[assignment]).rows[0];assert.equal(row.net,3732);assert.equal(row.margin,630);
  lines[0].perDiemWeekly=0;assert.equal(calculateWeeklyModel(r,lines,[assignment]).rows[0].perDiem,0);
});
test('duplicate CTS correction rows sum once; notes remain data; general charges reconcile the invoice',()=>{
  const r=report();r.entries.push({...r.entries[0],regular:0,overtime:10,notes:'OWED FOR PRIOR WEEK'});
  r.adjustments=[{description:'MANUEL CENTENO - Gaylor $100/DAY',amount:600},{description:'Other reimbursement',amount:50}];r.deductions=[{description:'Drug screens',amount:100}];
  const model=calculateWeeklyModel(r,inputs(r),[assignment]);
  assert.equal(weeklySourceGroups(r).length,1);assert.equal(model.rows[0].overtime,46.5);
  assert.equal(model.rows[0].income,5642);assert.equal(model.general,-50);
  assert.equal(model.summary.invoice,5592);assert.equal(model.rows[0].notes[0],'OWED FOR PRIOR WEEK');
  assert.equal(model.summary.margin,model.rows[0].margin-50);
  const general=calculateWeeklyModel(r,inputs(r),[assignment],{0:''});assert.equal(general.general,550);
});
test('CSV protects formulas, carries source revision and leaves missing margins empty',()=>{
  const r=report(),lines=inputs(r);lines[0].baseRate='';lines[0].notes='=HYPERLINK("bad")';
  const csv=weeklyModelCsv(r,calculateWeeklyModel(r,lines,[assignment]),{id:'report-id',revision:4});
  assert.ok(csv.includes("'=HYPERLINK"));assert.ok(csv.includes('report-id'));assert.ok(csv.includes(',4'));
  assert.ok(csv.includes('Incomplete'));assert.ok(!csv.includes('NaN'));
});
test('financial inputs reject exponent notation, negatives and excess precision; inactive zero rows do not block totals',()=>{
  const r=report();
  for(const value of ['1e2',-1,'1.001',Infinity,' ']){const lines=inputs(r);lines[0].baseRate=value;assert.equal(calculateWeeklyModel(r,lines,[assignment]).summary.margin,null);}
  r.entries.push({...r.entries[0],name:'NO HOURS',regular:0,overtime:0});
  assert.equal(calculateWeeklyModel(r,inputs(r),[assignment]).complete,true);
});
test('assignment refresh resets compensation but source income and hours remain CTS-owned',()=>{
  const r=report(),g=weeklySourceGroups(r)[0];
  const next=assignmentWeeklyInput(g,{...assignment,rate_snapshot:35,per_diem_snapshot:'NO'});
  assert.equal(next.baseRate,35);assert.equal(next.perDiemMode,'none');
  const row=calculateWeeklyModel(r,[next],[{...assignment,rate_snapshot:35,per_diem_snapshot:'NO'}]).rows[0];
  assert.equal(row.regular,40);assert.equal(row.income,4362);assert.equal(row.perDiem,0);
});

test('zero CTS hours do not hide an explicit W2 cost or daily allowance loss',()=>{
  const r=report();r.entries[0]={...r.entries[0],regular:0,overtime:0};r.sourceTotal=0;
  const a={...assignment,payment_type:'W2',per_diem_snapshot:'NO'},lines=createWeeklyInputs(r,[a]);lines[0].w2Cost=200;
  let model=calculateWeeklyModel(r,lines,[a]);assert.equal(model.rows[0].active,true);assert.equal(model.summary.margin,-200);
  const allowance=inputs(r);allowance[0].perDiemMode='daily';allowance[0].perDiemRate=100;allowance[0].perDiemDays=1;
  model=calculateWeeklyModel(r,allowance,[assignment]);assert.equal(model.summary.margin,-100);
});

test('paystub handoff preserves reviewed compensation and caps applied recoveries while disclosing carry forward',()=>{
  const r=report(),lines=inputs(r);lines[0].recoveries=4000;lines[0].extras=25;
  const row=calculateWeeklyModel(r,lines,[assignment]).rows[0];
  const values=weeklyPaystubValues(row,'2026-11-16');
  assert.equal(values.hourly_rate,32);assert.equal(values.per_diem,765);assert.equal(values.overtime_hours,36.5);
  assert.equal(values.extras,25);assert.equal(values.deductions,3822);assert.ok(values.notes.includes('$178.00'));
  assert.throws(()=>weeklyPaystubValues({...row,issues:['Review']},'2026-11-16'),/Revisa/);
  assert.throws(()=>weeklyPaystubValues({...row,assignment:{...assignment,candidate_status:'sourced'}},'2026-11-16'),/Revisa/);
});

test('explicit UTS hours preserve prior-week CTS billing and approved extras',()=>{
 const r=report();r.entries.push({...r.entries[0],regular:3.75,overtime:0,notes:'OWED FOR PRIOR WEEK'});
 const lines=inputs(r);Object.assign(lines[0],{regularOverride:40,overtimeOverride:36.5,extras:150,notes:'Prior-week hours remain CTS billing only; reviewed payment is in extras.'});
 const before=JSON.stringify(r),model=calculateWeeklyModel(r,lines,[assignment]),row=model.rows[0];
 assert.equal(row.regular,40);assert.equal(row.sourceRegular,43.75);assert.equal(row.perDiem,765);assert.equal(row.net,3947);assert.equal(row.input.extras,150);assert.equal(row.income,4538.25);assert.equal(row.fee,401.25);assert.equal(JSON.stringify(r),before);assert.equal(model.complete,true);
 lines[0].notes='';assert.equal(calculateWeeklyModel(r,lines,[assignment]).complete,false);
 lines[0].regularOverride=-1;assert.equal(calculateWeeklyModel(r,lines,[assignment]).complete,false);
 lines[0].regularOverride=169;assert.equal(calculateWeeklyModel(r,lines,[assignment]).complete,false);
});

test('DT contributes once to income, 2x wages, hourly per diem and fees, and cannot be lost in paystub handoff',()=>{
  const r=report(); Object.assign(r.entries[0],{regular:28,overtime:0,doubleTime:8,rate:44.5});
  const model=calculateWeeklyModel(r,inputs(r),[assignment]),row=model.rows[0];
  assert.equal(row.doubleTime,8); assert.equal(row.overtime,0);
  assert.equal(row.income,1918); assert.equal(row.wages,1408);
  assert.equal(row.perDiem,360); assert.equal(row.fee,180);
  assert.equal(row.margin,150); assert.equal(model.summary.margin,150);
  assert.throws(()=>weeklyPaystubValues(row,'2026-12-07'),/Double Time/);
  assert.ok(weeklyModelCsv(r,model,{id:'report',revision:1}).split('\r\n')[0].endsWith('"DT"'));
});

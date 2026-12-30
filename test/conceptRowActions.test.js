import test from 'node:test';
import assert from 'node:assert/strict';
import {newLine,calculateLine,validateLine,validatePayroll,summary} from '../src/lib/conceptEngine.js';
import {gustoCsv} from '../src/lib/conceptExport.js';
import {conceptPaystubGroups} from '../src/lib/conceptWorkflow.js';
import {resolveConceptRow} from '../src/lib/conceptRowActions.js';
const row=(patch={})=>({...newLine({sourceName:'Example Worker',project:'Project',regular:28,overtime:0,doubleTime:0,billRate:44.5,otBillRate:79,dtBillRate:79,serviceFee:0,billPerDiem:0}),workerId:'00000000-0000-4000-8000-000000000001',employmentType:'1099',payRate:30,perDiemType:'hourly',perDiemRate:10,eligibleHours:28,otMultiplier:1.5,dtMultiplier:2,extras:580,gustoCode:'QA',billingConfirmed:true,paymentConfirmed:true,...patch});
const draft=()=>({status:'Draft',rows:[row(),row({regular:0,overtime:8,eligibleHours:8,extras:0,serviceFee:40})],adjustments:[]});
test('excluded correction row does not create duplicate payroll or lose CTS billing',()=>{
  let doc=draft();const id=doc.rows[1].id; doc.rows[1].sourceHours={regular:0,overtime:8,doubleTime:0};
  assert.equal(validatePayroll(doc).filter(e=>e.message.includes('Duplicate')).length,2);
  const billed=summary(doc.rows).totalBilling;
  doc=resolveConceptRow(doc,id,'omit','DT incluido en Extras de la otra fila');
  doc.rows[1].paymentConfirmed=true;
  assert.deepEqual(validatePayroll(doc),[]);
  assert.equal(summary(doc.rows).totalBilling,billed);
  assert.equal(summary(doc.rows).totalPay,170000);
  const exported=gustoCsv({...doc,status:"Approved"},[{worker_code:"QA",first_name:"Example",last_name:"Worker"}]);
  assert.equal(exported.total,170000);assert.equal(exported.contractors,1);
  const groups=conceptPaystubGroups(doc);assert.equal(groups.length,1);assert.equal(groups[0].rows.length,1);assert.equal(groups[0].total,170000);
  assert.equal(calculateLine(doc.rows[1]).totalPay,0);
  doc=resolveConceptRow(doc,id,'include','Revisar pago separado');
  assert.equal(validatePayroll(doc).filter(e=>e.message.includes('Duplicate')).length,2);
});
test('override is per included row and cannot hide missing rates, identity, or reconciliation',()=>{
  let doc=draft();
  doc=resolveConceptRow(doc,doc.rows[0].id,'override','Conceptos de pago separados');
  assert.equal(validatePayroll(doc).filter(e=>e.message.includes('Duplicate')).length,1);
  doc=resolveConceptRow(doc,doc.rows[1].id,'override','Revisado sin doble pago');
  assert.equal(validatePayroll(doc).filter(e=>e.message.includes('Duplicate')).length,0);
  doc.rows[0].payRate='';doc.rows[1].workerId='';
  const messages=validatePayroll(doc).map(e=>e.message);
  assert.ok(messages.includes('Missing or invalid payRate'));assert.ok(messages.includes('Unmatched or ambiguous worker'));
});
test('removal is reversible, retained in archive, changes calculations and requires CTS reconciliation',()=>{
  let doc=draft();const original=structuredClone(doc.rows[1]);
  doc.sourceTotal=summary(doc.rows).totalBilling/100;
  doc=resolveConceptRow(doc,original.id,'remove','Registro importado por error');
  assert.equal(doc.rows.length,1); assert.equal(doc.removedRows[0].sourceName,original.sourceName);
  assert.ok(validatePayroll(doc).some(e=>e.message.includes('Invoice total differs')));
  doc=resolveConceptRow(doc,original.id,'restore');
  assert.equal(doc.rows.length,2);assert.equal(doc.removedRows.length,0);
  assert.equal(doc.rows[1].overtime,original.overtime);assert.equal(doc.rows[1].paymentConfirmed,false);
  assert.equal(summary(doc.rows).totalBilling,doc.sourceTotal*100);
  assert.throws(()=>resolveConceptRow({...doc,status:'Exported'},original.id,'remove','Reason'),/Reabre/);
  assert.throws(()=>resolveConceptRow(doc,original.id,'override','x'),/cinco/);
  assert.throws(()=>resolveConceptRow(doc,'missing','remove','Reason'),/registro/);
});
test('legacy excluded duplicate is resolved without requiring an override',()=>{
  const doc=draft();doc.rows[1].sourceHours={regular:0,overtime:8,doubleTime:0};doc.rows[1].paymentIncluded=false;doc.rows[1].paymentExclusionReason='Incluido en extras';
  assert.deepEqual(validateLine(doc.rows[0],doc.rows),[]);
  assert.deepEqual(validateLine(doc.rows[1],doc.rows),[]);
});
export {row,draft};

test('Total Horas counts included REG, OT and DT once, regardless of pay multipliers',()=>{
  const rows=[row({regular:36}),row({regular:34.5,paymentIncluded:false}),
    row({regular:10.25,overtime:2.75,doubleTime:3})];
  assert.equal(summary(rows).physicalHours,52);
});

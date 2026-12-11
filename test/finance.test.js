import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cents,financePayload,financeSummary} from '../src/lib/finance.js';
test('balances include unpaid invoice profit, separate receivables, and do not treat missing expenses as zero certainty',()=>{
 const income=[{reference_date:'2026-12-06',amount:'1000.00',payroll_cost:'700.00',paid_at:null},{reference_date:'2026-11-29',amount:'600.00',payroll_cost:'500.00',paid_at:'2026-12-03'}];
 const expense=[{reference_date:'2026-12-04',amount:'80.25'},{reference_date:'2026-12-04',amount:null},{reference_date:'2026-12-05',amount:'30.00',voided:true}];
 const all=financeSummary(income,expense);assert.equal(all.balance,31975);assert.equal(all.receivables,100000);assert.equal(all.pending.length,1);
 const week=financeSummary(income,expense,'2026-12-06');assert.equal(week.balance,21975);assert.equal(week.income.length,1);assert.equal(week.weeks[0].profit,30000);
 assert.equal(financeSummary([],[]).balance,0);
});
test('cent arithmetic and validation preserve explicit zero and pending expense',()=>{
 assert.equal(cents('100.05'),10005);assert.throws(()=>cents('740.625'));assert.throws(()=>cents('-1'));assert.throws(()=>cents('NaN'));
 const base={reference_date:'2026-12-04',description:'Equipment',category:'equipment',amount:'0',notes:''};
 assert.equal(financePayload('expense',base).amount,'0.00');assert.equal(financePayload('expense',{...base,amount:''}).amount,null);
 assert.throws(()=>financePayload('expense',{...base,reference_date:'2026-02-30'}));
 assert.throws(()=>financePayload('income',{...base,kind:'invoice',amount:'100',payroll_cost:'40',issued_at:'2026-12-04',paid_at:'2026-12-03'}));
});

test('informational note payloads accept no amount, retain zero, and reject invalid content',async()=>{
 const {financeNotePayload}=await import('../src/lib/finance.js');
 const values={reference_date:'2026-12-06',description:'  Synthetic reminder  ',kind:'note',amount:''};
 assert.deepEqual(financeNotePayload(values),{reference_date:'2026-12-06',description:'Synthetic reminder',kind:'note',amount:null});
 assert.equal(financeNotePayload({...values,amount:'0'}).amount,'0.00');
 assert.throws(()=>financeNotePayload({...values,amount:'-1'}));assert.throws(()=>financeNotePayload({...values,description:' '}));assert.throws(()=>financeNotePayload({...values,kind:'expense'}));assert.throws(()=>financeNotePayload({...values,reference_date:'2026-02-30'}));
});

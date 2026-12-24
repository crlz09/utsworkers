import test from "node:test";
import assert from "node:assert/strict";
import read from "concept-excel-reader/node";
import {newLine} from "../src/lib/conceptEngine.js";
import {breakdown} from "../src/lib/conceptBreakdown.js";
import {conceptWorkbook} from "../src/lib/conceptWorkbook.js";

test("XLSX keeps billing-only hours separate and never repays recognized adjustments",async()=>{
  const r = newLine({sourceName:"=A&B",project:"Site",regular:4,overtime:0,doubleTime:0,
    billRate:50,serviceFee:0,billPerDiem:0,sourceBilling:200,payRate:30,perDiemType:"none"});
  const doc={rows:[r,{...r,paymentIncluded:false}],status:"Paid",weekEnding:"2026-12-20",
    adjustments:[{description:"Credit",amount:-15}],sourceTotal:385};
  const link={stub:{worker_name:"Test",regular_hours:34.5,overtime_hours:0,hourly_rate:30,per_diem:345,net_payment:1380}};
  const report=breakdown(doc,[link]);
  assert.equal(report.total,1500);
  assert.equal(report.pending,34.5);
  const recognized=breakdown(doc,[{...link,recognized_at:"2026-12-26"}]);
  assert.equal(recognized.pending,0);
  assert.equal(recognized.total,1500);
  const sheets=await read(Buffer.from(await conceptWorkbook(report)));
  assert.equal(sheets.length,5);
  assert.equal(sheets[2].data[1][0],"=A&B");
  assert.equal(sheets[2].data[3][10],-15);
  assert.equal(sheets[3].data.length,2);
  assert.equal(sheets[4].data[1][6],1380);
});

test("CTS approval preserves pending hours and payment until invoicing",async()=>{
  const doc={rows:[],adjustments:[],weekEnding:"2026-12-20",status:"Paid"};
  const link={stub:{worker_name:"Test",regular_hours:34.5,overtime_hours:0,hourly_rate:30,per_diem:345,net_payment:1380},
    cts_approved_at:"2026-12-24",cts_approval_reference:"Correo CTS",expected_invoice_week:"2026-12-27"};
  const report=breakdown(doc,[link]);
  assert.equal(report.pending,34.5);
  assert.equal(report.total,1380);
  const sheets=await read(Buffer.from(await conceptWorkbook(report)));
  assert.equal(sheets[4].data[1][7],"Aprobado por CTS, pendiente de facturación");
  assert.equal(sheets[4].data[1][12],"2026-12-27");
  assert.equal(breakdown(doc,[{...link,recognized_at:"2026-12-28"}]).pending,0);
});

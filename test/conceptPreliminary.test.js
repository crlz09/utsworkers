import test from "node:test";
import assert from "node:assert/strict";
import {mergeCts,preliminaryCsv} from "../src/lib/conceptPreliminary.js";
import {newLine,calculateLine} from "../src/lib/conceptEngine.js";
const row=(regular,pending=false)=>newLine({sourceName:"Sample",project:"Project",regular,overtime:0,doubleTime:0,billRate:35,ctsPending:pending});
test("partial pay hours never inflate billing and conflicting time requires review",()=>{
 const previous={...row(0,true),regular:40,utsEntered:true,notes:"timecard",extras:100};
 assert.equal(calculateLine(previous).regularBilling,0);
 const [next]=mergeCts([previous],[row(38)]).rows;
 assert.equal(next.regular,40);
 assert.equal(next.ctsConflict,true);
 assert.equal(next.sourceHours.regular,38);
 assert.equal(calculateLine(next).regularBilling,133000);
 assert.equal(next.extras,100);
 assert.equal(next.notes,"timecard");
 assert.equal(mergeCts([previous],[row(40)]).rows[0].ctsConflict,false);
 assert.match(preliminaryCsv({rows:[previous]}),/PRELIMINAR/);
});
test("reorder preserves identity and missing workers are listed",()=>{
 const a=row(10),b=row(20);
 assert.deepEqual(mergeCts([a,b],[row(20),row(10)]).rows.map(r=>r.id),[b.id,a.id]);
 assert.equal(mergeCts([a,b],[row(20)]).removed[0].id,a.id);
});

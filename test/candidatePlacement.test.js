import test from "node:test";
import assert from "node:assert/strict";
import {candidateTerms,ownedPlacement,placementTerms} from "../src/lib/candidatePlacement.js";

const worker = {rate:"24",per_diem:"100/day"};
const placement = {candidate_status:"placed",hiring_mode:"owned",rate_snapshot:"32.50",per_diem_snapshot:"$4.50/hr"};

test("only placed and owned on the same assignment qualifies",()=>{
  const rows=[{...placement,candidate_status:"sourced"},{...placement,hiring_mode:"sourcing"}];
  assert.equal(rows.some(ownedPlacement),false);
  assert.equal(ownedPlacement(placement),true);
  assert.deepEqual(candidateTerms(worker,rows),{rate:"24",perDiem:"100/day"});
});

test("CTS Jobs terms supersede profile values, including explicitly absent per diem",()=>{
  assert.deepEqual(candidateTerms(worker,[placement]),{rate:"$32.50/hr",perDiem:"$4.50/hr"});
  for(const per_diem_snapshot of ["NO","0",null,"$0.00"]){
    const row={...placement,per_diem_snapshot,rate_snapshot:null};
    assert.equal(placementTerms(row).perDiem,"No");
    assert.deepEqual(candidateTerms(worker,[row]),{rate:"—",perDiem:"No"});
  }
});

test("multiple active jobs retain distinct rates and per diem units",()=>{
  const second={...placement,rate_snapshot:30,per_diem_snapshot:"$100/day"};
  assert.deepEqual(candidateTerms(worker,[second,placement]),{rate:"See placements",perDiem:"See placements"});
  assert.deepEqual(placementTerms(second),{rate:"$30.00/hr",perDiem:"$100/day"});
});

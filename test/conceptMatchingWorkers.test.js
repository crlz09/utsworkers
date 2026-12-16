import test from 'node:test';
import assert from 'node:assert/strict';
import { conceptMatchingWorkers, matchWorker } from '../src/lib/conceptImport.js';

test('CTS employee choices require Placed, Sourced or On Hold assignments, regardless of hiring mode', () => {
  const workers = ['placed','sourced','hold','rejected','unassigned','inactive','mixed'].map(id => ({id,name:id}));
  const assignments = [
    {worker_id:'placed',candidate_status:'placed',hiring_mode:'owned'},
    {worker_id:'sourced',candidate_status:'sourced',hiring_mode:'referral'},
    {worker_id:'hold',candidate_status:'on_hold'},
    {worker_id:'rejected',candidate_status:'rejected'},
    {worker_id:'inactive',candidate_status:null},
    {worker_id:'mixed',candidate_status:'rejected'},
    {worker_id:'mixed',candidate_status:'placed'},
    {worker_id:'placed',candidate_status:'sourced'},
  ];
  const eligible = conceptMatchingWorkers(workers, assignments);
  assert.deepEqual(eligible.map(w=>w.id), ['placed','sourced','hold','mixed']);
  assert.equal(workers.length,7); // Full historical directory is retained.
  assert.equal(matchWorker('rejected',eligible,[{source_key:'rejected',worker_id:'rejected'}]).worker,null);
  assert.equal(matchWorker('hold',eligible).worker.id,'hold');
});

test('No eligible assignments leaves no selectable or automatic matches', () => {
  assert.deepEqual(conceptMatchingWorkers([{id:'one',name:'One'}],[]),[]);
});

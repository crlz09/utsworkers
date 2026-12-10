import test from 'node:test';
import assert from 'node:assert/strict';
import { keiProgressKey, readKeiProgress, saveKeiProgress, progressLabel } from '../src/lib/keiProgress.js';
const storage = () => { const data = new Map(); return { getItem: key => data.get(key) ?? null, setItem: (key,value) => data.set(key,value), removeItem: key => data.delete(key) }; };
test('progress survives signed URL renewal and keeps movies separate', () => {
 const a = {title:'Obsession',year:2026,url:'old'};
 const key = keiProgressKey(a); const local = storage();
 saveKeiProgress(local,key,2912,6500);
 assert.equal(key,keiProgressKey({...a,url:'renewed'}));
 assert.equal(readKeiProgress(local,key),2912);
 assert.equal(readKeiProgress(local,keiProgressKey({title:'Other'})),0);
});
test('restart and completion clear progress, corrupt and blocked storage remain harmless', () => {
 const local = storage(); saveKeiProgress(local,'film',900,6500);
 saveKeiProgress(local,'film',0,6500); assert.equal(readKeiProgress(local,'film'),0);
 saveKeiProgress(local,'film',6495,6500); assert.equal(readKeiProgress(local,'film'),0);
 local.setItem('film','invalid'); assert.equal(readKeiProgress(local,'film'),0);
 assert.equal(saveKeiProgress({setItem(){throw Error();}},'film',900,6500),false);
 assert.equal(readKeiProgress({getItem(){throw Error();}},'film'),0);
 assert.equal(saveKeiProgress(local,'film',NaN,6500),false);
});
test('resume button shows minutes or hours clearly', () => {
 assert.equal(progressLabel(2912.9),'48:32'); assert.equal(progressLabel(3892),'1:04:52');
});

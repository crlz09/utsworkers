import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=readFileSync(new URL('../scripts/uts-finance-sync.gs',import.meta.url),'utf8');
function fixture(extra=false){
  const rows=['a','b','c','d'].map(id=>[46000,id,'Otros',10,id==='b'?'Sheets':'Finance',id]);
  const exp={
    getSheetId:()=>179300201,getLastRow:()=>rows.length+1,getLastColumn:()=>extra?7:6,
    getRange(r,c,n){
      if(r==='F1')return {getValue:()=> 'ID de Finance'};
      return {getValues:()=>structuredClone(rows.slice(r-2,r-2+n)),isBlank:()=>!extra};
    },
    deleteRow(r){rows.splice(r-2,1);}
  };
  const inv={getSheetId:()=>1573378151,getLastRow:()=>2,getRange:r=>r==='G1'?{getValue:()=> 'Recibido'}:{getValues:()=>[[46001,10,null,null,3,null,null,null,null]]}};
  const book={getSheetByName:n=>n.endsWith('INVOICES')?inv:exp,getSpreadsheetTimeZone:()=>'UTC'};
  const api={PropertiesService:{getScriptProperties:()=>({})},LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},SpreadsheetApp:{openById:()=>book,flush(){}}};
  runInNewContext(script,api);
  return {rows,remove(...ids){
    api.request_=b=>b.op==='pull'?ids.map(id=>({id,remove:true})):null;
    api.reconcile();
  }};
}
test('multiple full-row removals shift the remaining rows and retries are harmless',()=>{
  const {rows,remove}=fixture();
  const expected=structuredClone([rows[1],rows[3]]);
  remove('a','c');
  remove('a','c');
  assert.deepEqual(rows,expected);
});
test('refuse to delete Sheets rows, duplicate IDs or unrelated cells',()=>{
  for(const mode of ['origin','duplicate','extra']){
    const {rows,remove}=fixture(mode==='extra');
    if(mode==='duplicate')rows[2][5]='a';
    const original=structuredClone(rows);
    assert.throws(()=>remove(mode==='origin'?'b':'a'),/identity changed|Duplicate|Unexpected data/);
    assert.deepEqual(rows,original);
  }
});

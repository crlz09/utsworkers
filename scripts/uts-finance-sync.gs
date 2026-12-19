const BOOK='1xSaw9qNa04qsVMrm6gVrVtpkD9a-NICm-9myHRdWonM';
const URL_SYNC='https://jncbcgprquxsoqqyccqd.supabase.co/functions/v1/uts-finance-sync';
const props=PropertiesService.getScriptProperties();

function setup(){
  if(!props.getProperty('key')){
    props.setProperties({key:(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,''),id:Utilities.getUuid()});
  }
  if(!props.getProperty('installed')){
    const id=props.getProperty('id');
    try{request_({op:'pull'});}catch(e){
      request_({op:'pair',id:id});
      console.log('Pairing ID: '+id);
      return;
    }
    ScriptApp.getProjectTriggers().forEach(t=>ScriptApp.deleteTrigger(t));
    ScriptApp.newTrigger('edited').forSpreadsheet(BOOK).onEdit().create();
    ScriptApp.newTrigger('changed').forSpreadsheet(BOOK).onChange().create();
    ScriptApp.newTrigger('reconcile').timeBased().everyMinutes(5).create();
    props.setProperty('installed','yes');
  }
  reconcile();
  console.log('UTS sync ready');
}
function request_(body){
  const res=UrlFetchApp.fetch(URL_SYNC,{method:'post',contentType:'application/json',headers:{'x-uts-sync':props.getProperty('key')},payload:JSON.stringify(body),muteHttpExceptions:true});
  if(res.getResponseCode()!==200)throw Error('UTS sync HTTP '+res.getResponseCode());
  return JSON.parse(res.getContentText());
}
function edited(e){
  if(e&&[1573378151,179300201].includes(e.range.getSheet().getSheetId()))reconcile();
}
function changed(e){
  if(e&&['INSERT_ROW','REMOVE_ROW','OTHER'].includes(e.changeType))reconcile();
}
function doPost(e){
  const m=JSON.parse(e.postData.contents);
  if(typeof m.t!=='string'||Math.abs(Date.now()-Number(m.t.split(':')[0]))>90000||!/^\d{13}:[a-f0-9-]{36}$/.test(m.t))throw Error('Invalid');
  const sig=Utilities.computeHmacSha256Signature(m.t,props.getProperty('key')).map(n=>('0'+(n&255).toString(16)).slice(-2)).join('');
  if(sig!==m.sig)throw Error('Invalid');
  const cache=CacheService.getScriptCache();
  if(!cache.get(m.t)){cache.put(m.t,'1',180);reconcile();}
  return ContentService.createTextOutput('OK');
}
function reconcile(){
  const lock=LockService.getScriptLock();
  lock.waitLock(28000);
  try{
    const book=SpreadsheetApp.openById(BOOK),inv=book.getSheetByName('UTS INVOICES'),exp=book.getSheetByName('UTS EXPENSES');
    if(inv.getSheetId()!==1573378151||exp.getSheetId()!==179300201||exp.getRange('F1').getValue()!=='ID de Finance'||inv.getRange('G1').getValue()!=='Recibido')throw Error('Unexpected columns');
    const tz=book.getSpreadsheetTimeZone();
    function read(sheet,n){
      return sheet.getRange(2,1,sheet.getLastRow()-1,n).getValues().map(row=>row.map(v=>v instanceof Date?Date.parse(Utilities.formatDate(v,tz,'yyyy-MM-dd'))/86400000+25569:v===''?null:v));
    }
    const rows=read(exp,6);
    // Clearing the five visible cells leaves a hidden UUID. Remove only that orphan.
    for(let i=0;i<rows.length;i++){
      const r=rows[i];
      if(r[5] && r.slice(0,5).every(v=>v===null)){
        const check=exp.getRange(i+2,1,1,6).getValues()[0];
        if(check[5]!==r[5]||check.slice(0,5).some(v=>v!==''))throw Error('Concurrent change');
        exp.getRange(i+2,6).clearContent();
        r[5]=null;
      }
    }
    SpreadsheetApp.flush();
    const native=request_({op:'pull',supportsRemoval:true,present:rows.map(r=>r[5]).filter(Boolean)});
    const categories={other:'Otros',fees:'Comisiones',training:'Cursos',insurance:'Seguros',equipment:'Equipos'};
    for(const item of native){
      const matches=[];
      rows.forEach((r,i)=>{if(r[5]===item.id)matches.push(i+2);});
      if(matches.length>1)throw Error('Duplicate Finance ID');
      if(item.remove){
        if(matches.length){
          const range=exp.getRange(matches[0],1,1,6);
          const current=range.getValues()[0];
          if(current[5]!==item.id||current[4]!=='Finance')throw Error('Expense identity changed');
          const sheetRow=matches[0];
          const extra=exp.getLastColumn()-6;
          if(extra>0&&!exp.getRange(sheetRow,7,1,extra).isBlank())throw Error('Unexpected data beyond expense columns');
          exp.deleteRow(sheetRow);
          // Later matches in this batch must use the shifted sheet positions.
          rows.splice(sheetRow-2,1);
          SpreadsheetApp.flush();
        }
        continue;
      }
      const values=[item.day,item.description,categories[item.category],Number(item.amount),'Finance',item.id];
      if(matches.length&&values.every((v,j)=>v===rows[matches[0]-2][j]))continue;
      const row=matches[0]||exp.getLastRow()+1;
      if(row>exp.getMaxRows())exp.insertRowAfter(exp.getMaxRows());
      const target=exp.getRange(row,1,1,6),current=target.getValues()[0];
      if(matches.length?current[5]!==item.id:current.some(v=>v!==''))throw Error('Concurrent change');
      if(/^[=+@'-]/.test(values[1]))values[1]="'"+values[1];
      target.setValues([values]);
      exp.getRange(row,1).setNumberFormat('mm/dd/yyyy');
      exp.getRange(row,4).setNumberFormat('"$"#,##0.00');
      SpreadsheetApp.flush();
    }
    const expenses=read(exp,6).filter(r=>r.some(v=>v!==null));
    const invoices=read(inv,9).map((r,i)=>r.concat(i+2)).filter(r=>r.slice(0,9).some(v=>v!==null));
    if(expenses.some(r=>!Number.isInteger(r[0])||!r[1]||typeof r[3]!=='number')||invoices.some(r=>!Number.isInteger(r[0])||typeof r[1]!=='number'))throw Error('Incomplete row');
    request_({op:'push',invoices,expenses});
  }catch(err){request_({op:'fail'});throw err;}
  finally{lock.releaseLock();}
}

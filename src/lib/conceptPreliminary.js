import Papa from "papaparse";
import {calculateLine} from "./conceptEngine.js";

const key = r => JSON.stringify([r.sourceName,r.project]);
const hours = r => [r.regular,r.overtime,r.doubleTime].map(Number).join("/");
const terms = r => JSON.stringify([r.billRate,r.otBillRate,r.dtBillRate,r.billPerDiem,r.sourceNotes]);
const same = (a,b) => terms(a)===terms(b) && hours(a.sourceHours)===hours(b.sourceHours)
  && a.sourceBilling===b.sourceBilling && a.serviceFee===b.serviceFee && !!a.ctsPending===!!b.ctsPending;

export function mergeCts(previous,incoming) {
  const pool = [...previous], changes=[];
  // Match unchanged duplicate lines first, independently of spreadsheet order.
  const matches=incoming.map(r=>{
    const i=pool.findIndex(p=>key(p)===key(r)&&same(p,r));
    return i<0 ? null : pool.splice(i,1)[0];
  });
  const rows=incoming.map((fresh,i)=>{
    const label=fresh.sourceName+" · "+fresh.project;
    if(matches[i]) return {...matches[i],sourceRow:fresh.sourceRow};
    const candidates=pool.filter(p=>key(p)===key(fresh));
    if(!candidates.length){changes.push("Nuevo · "+label);return fresh;}
    if(candidates.length!==1 || incoming.some((r,j)=>j!==i&&!matches[j]&&key(r)===key(fresh)))
      throw new Error("Varias filas cambiaron para "+label+". Revisa la distribución con CTS antes de sustituir la versión.");
    const old=candidates[0];
    pool.splice(pool.indexOf(old),1);
    const manual=old.utsEntered || hours(old)!==hours(old.sourceHours);
    const conflict=manual && !fresh.ctsPending && hours(old)!==hours(fresh);
    const row={...old,paymentConfirmed:false,billingConfirmed:false,w2Reviewed:false,
      ctsConflict:!!conflict,utsEntered:!!manual};
    for(const k of ["sourceRow","sourceHours","billRate","otBillRate","dtBillRate","serviceFee",
      "billPerDiem","sourceBilling","sourceNotes","ctsPending"]) row[k]=fresh[k];
    if(!manual) {
      for(const k of ["regular","overtime","doubleTime"]) row[k]=fresh[k];
      if(row.perDiemType==="hourly") row.eligibleHours=Number(row.regular)+Number(row.overtime)+Number(row.doubleTime);
    }
    changes.push(label+" · UTS "+hours(old)+" → CTS "+hours(fresh)+(conflict?" · discrepancia":manual?" · coincide":" · revisar"));
    return row;
  });
  for(const r of pool) changes.push("Retirado · "+r.sourceName+" · "+r.project);
  return {rows,changes,removed:pool.map(r=>({...r,removalReason:"Retirado en actualización CTS confirmada"}))};
}
export function preliminaryCsv(doc) {
  return Papa.unparse([["Estado","Empleado","Proyecto","CTS REG","CTS OT","UTS REG","UTS OT","UTS DT","Pago estimado USD","Revisión"],
    ...doc.rows.map(r=>{
      const pending=r.ctsPending&&!r.utsEntered;
      const net=calculateLine(r).totalPay;
      return ["PRELIMINAR",r.sourceName,r.project,r.ctsPending?"":r.sourceHours.regular,r.ctsPending?"":r.sourceHours.overtime,
        pending?"":r.regular,pending?"":r.overtime,pending?"":r.doubleTime,pending||net==null?"":net/100,
        r.ctsConflict?"Discrepancia":pending?"Esperando CTS":r.ctsPending?"Por validar":"CTS"];
    })],{escapeFormulae:true});
}
export async function highlightedRows(file) {
  if (!/\.xlsx$/i.test(file.name)) return new Set();
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(file);
  if(!zip.file("xl/styles.xml") || !zip.file("xl/worksheets/sheet1.xml")) return new Set();
  const xml = async path => new DOMParser().parseFromString(await zip.file(path).async('string'), 'application/xml');
  const styles = await xml('xl/styles.xml'), sheet = await xml('xl/worksheets/sheet1.xml');
  const fills = Array.from(styles.getElementsByTagName('fill'), fill => {
    const color = fill.getElementsByTagName('fgColor')[0];
    return /FFFF00$/i.test(color?.getAttribute('rgb')) || color?.getAttribute('indexed') === '5';
  });
  const formats = Array.from(styles.getElementsByTagName('cellXfs')[0].getElementsByTagName('xf'), x => fills[Number(x.getAttribute('fillId'))]);
  return new Set(Array.from(sheet.getElementsByTagName('c')).filter(c => formats[c.getAttribute('s')]).map(c => Number(c.getAttribute('r').replace(/^\D+/,''))));
}

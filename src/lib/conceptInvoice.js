import {parseWeeklyReport} from './ctsWeeklyReport.js';
// Preserve CTS billing independently of editable UTS pay, excluded rows and extras.
export function conceptInvoiceSource(rows,filename,weekEnding) {
  const report=parseWeeklyReport(rows,filename);
  if(report.weekEnding!==weekEnding) throw new Error('CTS Week Ending does not match the selected payroll.');
  return report;
}
export function conceptOpeningStep(doc) {
  if(['Exported','Paid'].includes(doc.status)) return 5;
  if(doc.status==='Approved') return 4;
  if(doc.status==='Reviewed') return 3;
  if(doc.ctsStage==='parcial'||doc.rows.some(r=>r.ctsConflict)) return 1;
  return doc.rows.length?2:1;
}

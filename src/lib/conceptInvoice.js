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

// Older Concept drafts kept G and L on the imported rows only. Restore them
// on a separate billing copy, never using the employee's pay rate or pay hours.
export function billingSourceForDraft(source, rows) {
  if (!source || source.billingVersion || !source.entries?.length) return source;
  const report = structuredClone(source);
  for (const e of report.entries) {
    if (!e.overtime) continue;
    const matches = rows.filter(r => r.sourceName === e.name && r.project === e.contractor &&
      r.sourceHours?.overtime === e.overtime && r.sourceHours.regular === e.regular);
    const row = matches[0];
    const expected = e.regular * e.rate + e.perDiemDays * e.perDiemRate +
      e.overtime * row?.otBillRate + row?.serviceFee;
    if (matches.length !== 1 || !Number.isFinite(row.otBillRate) || !Number.isFinite(row.serviceFee) ||
        !Number.isFinite(row.sourceBilling) || Math.abs(expected - row.sourceBilling) > 0.01) {
      return { ...source, warnings: [...(source.warnings || []),
        `${e.name}: verifica G y L. Vuelve a importar el Excel solo en Facturación.`] };
    }
    e.otRate = row.otBillRate;
    e.otFeeAmount = row.serviceFee;
    e.otFeeHours = e.overtime;
  }
  report.billingVersion = 2;
  report.warnings = (source.warnings || []).filter(w => !w.includes('OT RATE del Excel difiere') &&
    !report.entries.some(e => e.overtime && w.startsWith(e.name + ': un importe de la fila ')));
  return report;
}

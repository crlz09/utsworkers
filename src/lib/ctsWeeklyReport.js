import { weekPeriodLabel } from './ctsWeeklyInvoice.js';
// UTS WEEK ENDING: RATE includes the flat fee; G contains OT wages, L the OT fee.
export const cents = (value) => Math.round((Number(value) + Number.EPSILON) * 100);
export const moneyValue = (value) => cents(value) / 100;
const text = (v) => String(v ?? '').trim();
const norm = (v) => text(v).toUpperCase().replace(/\s+/g, ' ');
const validNumber = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
export function blankWeeklyReport() {
  return { weekEnding: '', fee: 5, entries: [], adjustments: [], deductions: [], sourceTotal: null, sourceFilename: '', sourceHash: '', notes: '', warnings: [] };
}
export function billingFee(e, fee) {
  return (Number(e.regular) + Number(e.doubleTime || 0)) * fee +
    Number(e.overtime) * (e.otFeeHours ? e.otFeeAmount / e.otFeeHours : fee);
}
export function overtimeRate(e, fee) {
  const wage = e.otRate ?? (e.rate - fee) * 1.5;
  return wage + (e.otFeeHours ? e.otFeeAmount / e.otFeeHours : Number(fee));
}

// Allocate fractional cents as the invoice accumulates, so displayed lines
// sum to the rounded total without adding a synthetic adjustment.
export function weeklyInvoiceLines(report, entryTotals = []) {
  let carry = 0;
  function amount(raw) {
    if (report.billingVersion !== 2) return moneyValue(raw);
    const precise = Math.round(raw * 1e8) + carry;
    const rounded = Math.round(precise / 1e6);
    carry = precise - rounded * 1e6;
    return rounded / 100;
  }
  const lines = [];
  for (const e of report.entries) {
    const first = lines.length;
    if (e.regular > 0) lines.push({ line_type: 'hours', product_service_name: 'Regular hours', worker_name: e.name, project_name: e.contractor, details: `Week Period: ${weekPeriodLabel(report.weekEnding)}`, qty: e.regular, rate: e.rate, amount: amount(e.regular * e.rate) });
    if (e.overtime > 0) {
      // Preserve fractional cents in hourly rates; round only the line amount.
      const rate = overtimeRate(e, report.fee);
      lines.push({ line_type: 'hours', product_service_name: 'Overtime hours', worker_name: e.name, project_name: e.contractor, details: `Week Period: ${weekPeriodLabel(report.weekEnding)}`, qty: e.overtime, rate, amount: amount(e.overtime * rate) });
    }
    if (e.doubleTime > 0) {
      const rate = (e.rate - report.fee) * 2 + report.fee;
      lines.push({ line_type: 'hours', product_service_name: 'Double time hours', worker_name: e.name, project_name: e.contractor, details: `Week Period: ${weekPeriodLabel(report.weekEnding)}`, qty: e.doubleTime, rate, amount: amount(e.doubleTime * rate) });
    }
    if (e.perDiemDays > 0 && e.perDiemRate > 0) lines.push({ line_type: 'hours', product_service_name: 'Per diem', worker_name: e.name, project_name: e.contractor, details: `Week Period: ${weekPeriodLabel(report.weekEnding)}`, qty: e.perDiemDays, rate: e.perDiemRate, amount: amount(e.perDiemDays * e.perDiemRate) });
    entryTotals.push(lines.slice(first).reduce((n, line) => n + cents(line.amount), 0) / 100);
  }
  for (const a of report.adjustments) if (a.amount > 0) lines.push({ line_type: 'hours', product_service_name: 'Reimbursement / additional charge', worker_name: '', project_name: a.description, details: `Week Period: ${weekPeriodLabel(report.weekEnding)}`, qty: 1, rate: a.amount, amount: moneyValue(a.amount) });
  for (const d of report.deductions || []) if (d.amount > 0) lines.push({ line_type: 'manual', product_service_name: 'Deduction / credit to CTS', worker_name: '', project_name: d.description, details: `${d.description} · Week Period: ${weekPeriodLabel(report.weekEnding)}`, qty: 1, rate: -d.amount, amount: -moneyValue(d.amount) });
  return lines;
}
export function weeklyReportTotals(report) {
  const lines = weeklyInvoiceLines(report);
  const total = lines.reduce((s, l) => s + cents(l.amount), 0) / 100;
  const deductions = lines.reduce((sum, line) => sum + (line.amount < 0 ? -cents(line.amount) : 0), 0) / 100;
  const subtotal = moneyValue(total + deductions);
  const regular = report.entries.reduce((s, e) => s + Number(e.regular || 0), 0);
  const overtime = report.entries.reduce((s, e) => s + Number(e.overtime || 0), 0);
  const doubleTime = report.entries.reduce((s, e) => s + Number(e.doubleTime || 0), 0);
  return { total, subtotal, deductions, regular, overtime, doubleTime, hours: regular + overtime + doubleTime, fee: moneyValue(report.entries.reduce((sum, e) => sum + billingFee(e, report.fee), 0)), difference: report.sourceTotal == null ? 0 : moneyValue(total - report.sourceTotal) };
}
export function validateWeeklyReport(report) {
  const errors = [];
  const date = new Date(`${report.weekEnding}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(report.weekEnding) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== report.weekEnding) errors.push('Indica una fecha válida de cierre semanal.');
  if (!validNumber(report.fee)) errors.push('El fee debe ser un número mayor o igual a cero.');
  if (validNumber(report.sourceFee) && report.fee !== report.sourceFee && !text(report.notes)) errors.push(`El fee del Excel es $${report.sourceFee}/h. Restáuralo o explica el cambio en las notas.`);
  if (!report.entries.length) errors.push('Agrega al menos un empleado.');
  for (const [i, e] of report.entries.entries()) {
    if (!text(e.name) || !text(e.contractor)) errors.push(`Fila ${i + 1}: indica empleado y contratista/proyecto.`);
    if (['regular', 'overtime', 'rate', 'perDiemDays', 'perDiemRate'].some((k) => !validNumber(e[k]))) errors.push(`Fila ${i + 1}: revisa los valores numéricos.`);
    if (Object.hasOwn(e, 'doubleTime') && !validNumber(e.doubleTime)) errors.push(`Fila ${i + 1}: revisa las horas Double Time.`);
    if ((e.otRate != null && !validNumber(e.otRate)) ||
        ((e.otFeeAmount != null || e.otFeeHours != null) && (!validNumber(e.otFeeAmount) || !validNumber(e.otFeeHours) || !e.otFeeHours)))
      errors.push(`Fila ${i + 1}: verifica OT RATE y el fee de CTS.`);
    if (e.regular > 40) errors.push(`Fila ${i + 1}: separa las horas sobre 40 como overtime.`);
    if (e.rate < report.fee) errors.push(`Fila ${i + 1}: CTS RATE no puede ser menor que el fee.`);
  }
  for (const a of report.adjustments) if (!text(a.description) || !validNumber(a.amount)) errors.push('Cada cargo adicional necesita descripción e importe no negativo.');
  for (const d of report.deductions || []) if (!text(d.description) || !validNumber(d.amount)) errors.push('Cada deducción necesita descripción e importe positivo o cero.');
  if (!errors.length && weeklyReportTotals(report).total <= 0) errors.push('El total neto debe ser mayor que cero; revisa las deducciones.');
  if (report.sourceTotal != null && !validNumber(report.sourceTotal)) errors.push('El total del archivo no es válido.');
  if (!errors.length && Math.abs(weeklyReportTotals(report).difference) > 0.01 && Math.abs(weeklyReportTotals(report).difference + weeklyReportTotals(report).deductions) > 0.01 && !text(report.notes)) errors.push('El total difiere del Excel. Explica el ajuste en las notas antes de guardar.');
  return errors;
}
function parseDate(value) {
  const m = text(value).match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : '';
}
function numeric(v, label, optional = false, signed = false) {
  if (optional && (v == null || v === '')) return 0;
  const n = typeof v === 'string' ? Number(v.replace(/[$,]/g, '').replace(/^\((.*)\)$/, '-$1')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || (!signed && n < 0)) throw new Error(`${label}: valor numérico inválido.`);
  return n;
}
export function parseWeeklyReport(rows, filename = '', fee = 5) {
  if (!validNumber(fee)) throw new Error('Fee inválido.');
  const header = rows.findIndex((r) => norm(r[0]) === 'EMPLOYEE NAME' && norm(r[1]) === 'CONTRACTOR');
  if (header < 0 || norm(rows[header + 1]?.[5]) !== 'RATE' || norm(rows[header + 1]?.[3]) !== 'OT HOURS') throw new Error('Se esperaba el formato UTS WEEK ENDING (EMPLOYEE NAME, CONTRACTOR, HOURS, OT HOURS y RATE).');
  const report = { ...blankWeeklyReport(), billingVersion: 2, fee, sourceFilename: filename };
  report.weekEnding = parseDate(rows[header + 1]?.[0]) || parseDate(filename);
  const totalRow = rows.findIndex((r) => norm(r[8]).startsWith('TOTAL DUE'));
  if (totalRow < 0) throw new Error('No se encontró TOTAL DUE en el reporte.');
  // Column L explicitly bills one flat fee per premium hour (OT or DT).
  // Infer only a consistent fee supported by the source amounts; otherwise keep
  // the entered fee and require review rather than guessing a blended value.
  const sourceFees = [];
  for (let i = header + 2; i < totalRow; i++) {
    const row = rows[i];
    if (!text(row[0]) || !text(row[1]) || row[3] == null || row[11] == null) continue;
    const hours = numeric(row[3], `D${i + 1}`, true);
    if (hours > 0) sourceFees.push({ hours, amount: numeric(row[11], `L${i + 1}`) });
  }
  if (sourceFees.length) {
    const candidate = moneyValue(sourceFees[0].amount / sourceFees[0].hours);
    if (sourceFees.every(({ hours, amount }) => Math.abs(amount - hours * candidate) < 0.0100001)) {
      fee = candidate;
      report.fee = candidate;
      report.sourceFee = candidate;
    } else report.warnings.push('Los importes de fee del Excel no corresponden a un único fee por hora. Revisa el fee y las filas indicadas antes de guardar.');
  }
  const footerDate = parseDate(rows[totalRow][8]);
  if (footerDate && report.weekEnding && footerDate !== report.weekEnding) throw new Error('Las fechas de cierre del encabezado y del total no coinciden.');
  report.weekEnding ||= footerDate;
  report.sourceTotal = numeric(rows[totalRow][9], 'TOTAL DUE');
  for (let i = header + 2; i < totalRow; i++) {
    const r = rows[i];
    if (text(r[0]) && text(r[1])) {
      const e = { name: text(r[0]), contractor: text(r[1]), regular: numeric(r[2], `C${i + 1}`, true), overtime: numeric(r[3], `D${i + 1}`, true), rate: numeric(r[5], `F${i + 1}`), perDiemDays: numeric(r[4], `E${i + 1}`, true), perDiemRate: numeric(r[7], `H${i + 1}`, true) };
      const isDoubleTime = /\b(?:DOUBLE\s*TIME|D\/?T)\b/.test(norm(r[12]));
      if (isDoubleTime) { e.doubleTime = e.overtime; e.overtime = 0; }
      if (text(r[12])) e.notes = text(r[12]);
      report.entries.push(e);
      const multiplier = isDoubleTime ? 2 : 1.5;
      const premiumHours = isDoubleTime ? e.doubleTime : e.overtime;
      const fallback = (e.rate - fee) * multiplier;
      if (e.overtime > 0 && r[6] != null) {
        e.otRate = numeric(r[6], `G${i + 1}`);
      }
      if (e.overtime > 0 && r[11] != null) {
        e.otFeeAmount = numeric(r[11], `L${i + 1}`);
        e.otFeeHours = e.overtime;
      }
      if (e.otRate != null && Math.abs(e.otRate - fallback) > 0.01 &&
          (r[9] == null || Math.abs(numeric(r[9], `J${i + 1}`) - e.otRate * e.overtime) > 0.01 ||
           Math.abs(e.otRate - (e.rate - fee) * 2) < 0.001))
        report.warnings.push(`${e.name} (fila ${i + 1}): verifica OT RATE, total OT y clasificación DT.`);
      const otWage = e.otRate ?? fallback;
      if (isDoubleTime && r[6] != null && Math.abs(numeric(r[6], `G${i + 1}`) - fallback) > 0.01)
        report.warnings.push(`${e.name}: DT RATE del Excel difiere del cálculo. Revisa la tarifa.`);
      for (const [col, expected] of [[8, e.regular * e.rate], [9, premiumHours * otWage], [10, e.perDiemDays * e.perDiemRate], [11, premiumHours * fee]]) {
        if (r[col] != null && Math.abs(numeric(r[col], `Fila ${i + 1}`) - moneyValue(expected)) > 0.01) report.warnings.push(`${e.name}: un importe de la fila ${i + 1} no coincide con las horas y tarifas.`);
      }
    } else if (typeof r[8] === 'string' && text(r[8]) && r[9] != null && !norm(r[8]).startsWith('TOTAL')) {
      const amount = numeric(r[9], `Cargo fila ${i + 1}`, false, true);
      (amount < 0 ? report.deductions : report.adjustments).push({ description: text(r[8]), amount: Math.abs(amount) });
    }
  }
  if (!report.entries.length) throw new Error('No se encontraron empleados en el reporte.');
  return report;
}
export function invoiceCsv(lines) {
  // Prefix potential spreadsheet formulas in user-controlled text.
  const escape = (v) => `"${String(typeof v === 'string' && /^[=+@\-\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
  return [['Service', 'Employee', 'Contractor / description', 'Qty', 'Rate', 'Amount'], ...lines.map((l) => [l.product_service_name, l.worker_name, l.project_name, l.qty, l.rate, l.amount])].map((r) => r.map(escape).join(',')).join('\r\n');
}

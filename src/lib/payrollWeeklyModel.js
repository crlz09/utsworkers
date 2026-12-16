import { moneyValue, weeklyReportTotals } from './ctsWeeklyReport.js';
import { normalizePayrollName } from './paystubImport.js';
import { assignmentPerDiem } from './candidateCompensation.js';
export { assignmentPerDiem } from './candidateCompensation.js';

export const weeklySourceKey = entry => JSON.stringify([entry.name, entry.contractor]);
const present = value => (typeof value === 'string' || typeof value === 'number') && /^\d+(?:\.\d{1,2})?$/.test(String(value)) && Number.isFinite(Number(value)) && Number(value) <= 999999.99;
const positive = value => present(value) && Number(value) > 0;
const sum = (rows, key) => moneyValue(rows.reduce((n, row) => n + (row[key] ?? 0), 0));

function nameMatches(source, name) {
  const a = normalizePayrollName(source).split(' ').filter(Boolean), b = normalizePayrollName(name).split(' ').filter(Boolean);
  const covers = (left, right) => left.length >= 2 && left.every(token => right.includes(token) || (token.length === 1 && right.some(word => word.startsWith(token))));
  return a.join(' ') === b.join(' ') || covers(a, b) || covers(b, a);
}

export function weeklySourceGroups(report) {
  const result = new Map();
  for (const [index, entry] of report.entries.entries()) {
    const key = weeklySourceKey(entry);
    if (!result.has(key)) result.set(key, { key, name: entry.name, contractor: entry.contractor, entries: [], indices: [] });
    result.get(key).entries.push(entry); result.get(key).indices.push(index);
  }
  return [...result.values()].map(group => ({ ...group,
    regular: sum(group.entries, 'regular'), overtime: sum(group.entries, 'overtime'), doubleTime: sum(group.entries, 'doubleTime'),
    income: moneyValue(group.entries.reduce((n, e) => n + moneyValue(e.regular * e.rate) + moneyValue(e.overtime * ((e.rate - report.fee) * 1.5 + report.fee)) + moneyValue((e.doubleTime || 0) * ((e.rate - report.fee) * 2 + report.fee)) + moneyValue(e.perDiemDays * e.perDiemRate), 0)),
  }));
}

export function assignmentWeeklyInput(group, assignment) {
  const policy = assignmentPerDiem(assignment?.per_diem_snapshot);
  return {
    key: group.key, assignmentId: assignment?.id || '', assignmentUpdatedAt: assignment?.updated_at || null,
    baseRate: assignment?.rate_snapshot ?? '', payType: assignment?.payment_type || '',
    perDiemMode: assignment ? policy.mode : 'review', perDiemRate: policy.rate,
    perDiemDays: '', perDiemWeekly: '', extras: 0, recoveries: 0, w2Cost: '', notes: '',
  };
}

export function createWeeklyInputs(report, assignments, sourceMatches = []) {
  return weeklySourceGroups(report).map(group => {
    const matches = sourceMatches.filter(entry => group.indices.includes(entry.row_index));
    const ids = [...new Set(matches.map(entry => entry.assignment_id).filter(Boolean))];
    let assignment = ids.length === 1 ? assignments.find(a => a.id === ids[0]) : null;
    if (!assignment && !matches.length) {
      const choices = assignments.filter(a => a.hiring_mode === 'owned' && [a.worker?.name, a.name_snapshot].some(name => name && nameMatches(group.name, name)));
      const project = choices.filter(a => normalizePayrollName(a.job?.contractor || a.job?.level_type) === normalizePayrollName(group.contractor));
      if (project.length === 1) assignment = project[0];
      else if (choices.length === 1) assignment = choices[0];
    }
    return assignmentWeeklyInput(group, assignment);
  });
}

export function calculateWeeklyModel(report, inputs, assignments, adjustmentLinks = {}) {
  const groups = weeklySourceGroups(report), keys = new Set(groups.map(group => group.key));
  const inputMap = new Map(inputs.map(input => [input.key, input]));
  const adjustments = (report.adjustments || []).map((item, index) => {
    const prefix = item.description.split(/\s+-\s*|\s*\$/)[0];
    const matches = /\/\s*DAY|PER\s*DIEM/i.test(item.description) ? groups.filter(group => nameMatches(prefix, group.name)) : [];
    const target = Object.hasOwn(adjustmentLinks, index) ? adjustmentLinks[index] : matches.length === 1 ? matches[0].key : '';
    return { ...item, index, target: keys.has(target) ? target : '' };
  });
  const rows = groups.map(sourceGroup => {
    const input = inputMap.get(sourceGroup.key) || assignmentWeeklyInput(sourceGroup);
    const overrides = ['regularOverride','overtimeOverride'].filter(k => input[k] != null && input[k] !== '');
    const validOverrides = overrides.every(k => present(input[k]) && Number(input[k]) <= 168);
    const group = {...sourceGroup, sourceRegular:sourceGroup.regular, sourceOvertime:sourceGroup.overtime,
      regular:overrides.includes('regularOverride') && validOverrides ? Number(input.regularOverride) : sourceGroup.regular,
      overtime:overrides.includes('overtimeOverride') && validOverrides ? Number(input.overtimeOverride) : sourceGroup.overtime};
    const assignment = assignments.find(a => a.id === input.assignmentId && a.hiring_mode === 'owned');
    const income = moneyValue(group.income + sum(adjustments.filter(item => item.target === group.key), 'amount'));
    const active = group.regular + group.overtime + group.doubleTime > 0 || income !== 0 || Number(input.extras) !== 0 || Number(input.recoveries) !== 0
      || (input.perDiemMode === 'weekly' && Number(input.perDiemWeekly) > 0)
      || (input.perDiemMode === 'daily' && Number(input.perDiemDays) * Number(input.perDiemRate) > 0)
      || (input.payType === 'W2' && Number(input.w2Cost) > 0);
    const issues = [];
    if (overrides.length && (!validOverrides || group.regular+group.overtime+group.doubleTime>168)) issues.push('Revisa las horas UTS: valores no negativos con hasta dos decimales, máximo 168 por semana.');
    if ((group.regular!==sourceGroup.regular || group.overtime!==sourceGroup.overtime) && input.notes.trim().length<5) issues.push('Explica la diferencia entre las horas CTS y las horas de pago UTS.');
    if (active && !assignment) issues.push('Selecciona la asignación Owned.');
    if (active && !positive(input.baseRate)) issues.push('Revisa el sueldo base.');
    if (active && !['W2', '1099'].includes(input.payType)) issues.push('Revisa la clasificación W2/1099.');
    if (active && assignment && input.assignmentUpdatedAt !== assignment.updated_at) issues.push('La asignación cambió; vuelve a cargar sus condiciones.');
    if (active && new Set(group.entries.map(entry => entry.rate)).size > 1 && !input.notes.trim()) issues.push('Hay varias tarifas CTS; explica la revisión del sueldo base en las notas.');
    if (active && assignment && positive(assignment.rate_snapshot) && Number(input.baseRate) !== Number(assignment.rate_snapshot) && !input.notes.trim()) issues.push('Explica el cambio de sueldo respecto a CTS Jobs en las notas.');
    if (active && assignment?.payment_type && input.payType !== assignment.payment_type && !input.notes.trim()) issues.push('Explica el cambio de clasificación respecto a CTS Jobs en las notas.');
    let perDiem = null;
    if (input.perDiemMode === 'none') perDiem = 0;
    else if (input.perDiemMode === 'hourly' && present(input.perDiemRate)) perDiem = moneyValue((group.regular + group.overtime + group.doubleTime) * Number(input.perDiemRate));
    else if (input.perDiemMode === 'daily' && present(input.perDiemRate) && present(input.perDiemDays)) perDiem = moneyValue(Number(input.perDiemRate) * Number(input.perDiemDays));
    else if (input.perDiemMode === 'weekly' && present(input.perDiemWeekly)) perDiem = moneyValue(Number(input.perDiemWeekly));
    if (active && perDiem == null) issues.push(assignmentPerDiem(assignment?.per_diem_snapshot).legacy100 ? 'Per diem diario $100: confirmar cambio a $10/hr en la asignación.' : 'Revisa la modalidad y el importe de per diem.');
    const wages = positive(input.baseRate) ? moneyValue(group.regular * Number(input.baseRate) + group.overtime * Number(input.baseRate) * 1.5 + group.doubleTime * Number(input.baseRate) * 2) : null;
    const extras = present(input.extras) ? Number(input.extras) : null, recoveries = present(input.recoveries) ? Number(input.recoveries) : null;
    if (active && (extras == null || recoveries == null)) issues.push('Revisa extras y recuperaciones.');
    const earned = wages != null && perDiem != null && extras != null ? moneyValue(wages + perDiem + extras) : null;
    const net = earned != null && recoveries != null ? moneyValue(Math.max(0, earned - recoveries)) : null;
    const cost = input.payType === '1099' ? earned : input.payType === 'W2' && present(input.w2Cost) ? Number(input.w2Cost) : null;
    if (active && input.payType === 'W2' && cost == null) issues.push('Indica el costo total W2 para calcular el margen.');
    if (active && input.payType === 'W2' && cost != null && earned != null && cost < earned) issues.push('El costo W2 es menor que el devengado; revisa el total.');
    const valid = !issues.length;
    return { ...group, input, assignment, active, issues, income, wages, perDiem, earned, net,
      carryForward: net != null ? moneyValue(Math.max(0, recoveries - earned)) : null,
      cost, fee: moneyValue((sourceGroup.regular + sourceGroup.overtime + sourceGroup.doubleTime) * report.fee),
      margin: active ? valid && cost != null ? moneyValue(income - cost) : null : 0,
      notes: group.entries.map(entry => entry.notes).filter(Boolean),
    };
  });
  const active = rows.filter(row => row.active), totals = weeklyReportTotals(report);
  const allHave = (filter, field) => active.filter(filter).every(row => row[field] != null && !!row.assignment && ['W2', '1099'].includes(row.input.payType));
  const general = moneyValue(sum(adjustments.filter(item => !item.target), 'amount') - sum(report.deductions || [], 'amount'));
  const classified = active.every(row => row.assignment && ['W2', '1099'].includes(row.input.payType));
  const complete = active.length > 0 && active.every(row => !row.issues.length);
  const w2Gross = classified && allHave(row => row.input.payType === 'W2', 'earned') ? sum(active.filter(row => row.input.payType === 'W2'), 'earned') : null;
  const w2Cost = classified && allHave(row => row.input.payType === 'W2', 'cost') ? sum(active.filter(row => row.input.payType === 'W2'), 'cost') : null;
  const contractors = classified && allHave(row => row.input.payType === '1099', 'net') ? sum(active.filter(row => row.input.payType === '1099'), 'net') : null;
  return { rows, adjustments, general, complete, warnings: report.warnings || [], sourceDifference: totals.difference,
    summary: { invoice: totals.total, fee: totals.fee, w2Gross, w2Cost, contractors,
      payroll: w2Cost != null && contractors != null ? moneyValue(w2Cost + contractors) : null,
      recoveries: active.every(row => present(row.input.recoveries)) ? moneyValue(active.reduce((n, row) => n + Number(row.input.recoveries), 0)) : null,
      margin: complete ? moneyValue(sum(active, 'margin') + general) : null,
      pending: active.filter(row => row.issues.length).length,
    } };
}

export function weeklyModelCsv(report, model, source) {
  const escape = value => typeof value === 'number' ? String(value) : `"${String(value ?? '').replace(/^(\s*[=+@-]|[\t\r\n])/, "'$1").replaceAll('"', '""')}"`;
  const rows = [['Week Ending', 'CTS employee', 'CTS project', 'UTS employee', 'Type', 'REG', 'OT', 'Base pay/hr', 'Wages', 'Per diem mode', 'Per diem', 'Extras', 'Earned', 'Recoveries', 'Payment before W2 withholding', 'Carry forward', 'Cost', 'CTS income', 'CTS fee', 'Margin before recoveries', 'Review', 'Notes', 'CTS report', 'CTS revision', 'DT']];
  for (const row of model.rows) rows.push([report.weekEnding, row.name, row.contractor, row.assignment?.worker?.name || row.assignment?.name_snapshot || '', row.input.payType, row.regular, row.overtime, row.input.baseRate, row.wages, row.input.perDiemMode, row.perDiem, row.input.extras, row.earned, row.input.recoveries, row.net, row.carryForward, row.cost, row.income, row.fee, row.margin, row.issues.join(' '), [row.input.notes, ...row.notes].filter(Boolean).join(' | '), source.id, source.revision, row.doubleTime]);
  rows.push([report.weekEnding, 'GENERAL CTS', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', model.general, '', model.general]);
  rows.push([report.weekEnding, 'TOTAL', '', '', '', '', '', '', '', '', '', '', '', model.summary.recoveries, '', '', '', model.summary.invoice, model.summary.fee, model.summary.margin, model.complete ? 'Draft; review before closing' : 'Incomplete']);
  return '\uFEFF' + rows.map(row => row.map(escape).join(',')).join('\r\n');
}

export function weeklyPaystubValues(row, periodStart) {
  if (row.doubleTime > 0) throw new Error('Este paystub no admite Double Time; revisa el desglose DT antes de prepararlo.');
  if (!row.active || row.issues.length || row.input.payType !== '1099' || row.assignment?.payment_type !== '1099'
      || row.assignment?.candidate_status !== 'placed' || !row.assignment.worker_id || row.earned == null) {
    throw new Error('Revisa la fila y selecciona un empleado 1099 colocado antes de preparar el paystub.');
  }
  const notes = [row.input.notes, ...row.notes, ...(row.carryForward > 0 ? [`Recuperación pendiente para otra semana: $${row.carryForward.toFixed(2)}.`] : [])].filter(Boolean).join('\n');
  if (notes.length > 500) throw new Error('Resume las notas a 500 caracteres antes de preparar el paystub.');
  return {
    period_start: periodStart, project_name: row.assignment.job?.level_type || row.contractor,
    hourly_rate: Number(row.input.baseRate), regular_hours: row.regular, overtime_hours: row.overtime,
    per_diem: row.perDiem, extras: Number(row.input.extras), deductions: Math.min(Number(row.input.recoveries), row.earned), notes,
  };
}

import {
  calculateLine,
  productCents,
  resolveTerms,
  validatePayroll,
} from "./conceptEngine.js";
import { nameKey } from "./conceptImport.js";
import { paystubTotals } from "./contractorPaystub.js";
import { shiftPayrollWeek } from "./payroll.js";

export const PAYMENT_TERMS = [
  "payRate",
  "employmentType",
  "otMultiplier",
  "dtMultiplier",
  "perDiemType",
  "perDiemRate",
  "fixedPerDiem",
];
export function currentWeekEnding() {
  const d = new Date();
  d.setDate(d.getDate() - d.getDay());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function employeeTerms(workerId, directory, project = "") {
  const list = directory.assignments.filter((a) => a.worker_id === workerId),
    assignment = list.length === 1 ? list[0] : null;
  const base = {
    otMultiplier: "1.5",
    dtMultiplier: "2",
    ...(assignment
      ? {
          payRate: assignment.rate_snapshot ?? "",
          employmentType: assignment.payment_type ?? "",
        }
      : {}),
  };
  const pd = String(assignment?.per_diem_snapshot ?? "").trim(),
    match = pd.match(/^\$?(\d+(?:\.\d+)?)\s*\/\s*(h|hr|hour|day)$/i);
  if (/^(NO|0)$/i.test(pd)) base.perDiemType = "none";
  if (match) {
    base.perDiemType = match[2].toLowerCase() === "day" ? "daily" : "hourly";
    base.perDiemRate = match[1];
  }
  return resolveTerms(
    directory.defaults.find(
      (d) => d.scope === "project" && d.scope_key === nameKey(project),
    )?.terms,
    {
      ...base,
      ...directory.defaults.find(
        (d) => d.scope === "worker" && d.scope_key === workerId,
      )?.terms,
    },
  );
}
export function employeeTermsPayload(values) {
  const number = (key, positive = false) => {
    const raw = String(values[key] ?? "");
    if (
      !/^\d+(\.\d{1,2})?$/.test(raw) ||
      Number(raw) > 999999.99 ||
      (positive && Number(raw) <= 0)
    )
      throw new Error(
        `Revisa ${key}: usa un importe válido con hasta dos decimales.`,
      );
    return raw;
  };
  if (!["1099", "W2"].includes(values.employmentType))
    throw new Error("Selecciona 1099 o W2.");
  if (!["none", "hourly", "daily", "fixed"].includes(values.perDiemType))
    throw new Error("Selecciona una regla de per diem.");
  return {
    payRate: number("payRate", true),
    employmentType: values.employmentType,
    otMultiplier: number("otMultiplier", true),
    dtMultiplier: number("dtMultiplier", true),
    perDiemType: values.perDiemType,
    perDiemRate: ["hourly", "daily"].includes(values.perDiemType)
      ? number("perDiemRate")
      : "0",
    fixedPerDiem: values.perDiemType === "fixed" ? number("fixedPerDiem") : "0",
  };
}
export function applyEmployeeTerms(row, terms) {
  const next = {
    ...row,
    ...Object.fromEntries(
      PAYMENT_TERMS.filter((k) => terms[k] != null && terms[k] !== "").map(
        (k) => [k, terms[k]],
      ),
    ),
    paymentConfirmed: false,
    w2Reviewed: false,
  };
  next.eligibleHours =
    next.perDiemType === "hourly"
      ? Number(next.regular) + Number(next.overtime) + Number(next.doubleTime)
      : "";
  next.eligibleDays =
    next.perDiemType === "daily"
      ? row.perDiemType === "daily"
        ? row.eligibleDays
        : ""
      : "";
  next.perDiemOverride = "";
  return next;
}
export function paymentIssues(doc) {
  return validatePayroll(doc, { requireGusto: false });
}
export function conceptPaystubGroups(doc) {
  const groups = new Map();
  for (const row of doc.rows.filter(
    (r) => r.paymentIncluded !== false && r.employmentType === "1099",
  )) {
    const group = groups.get(row.workerId) || {
      workerId: row.workerId,
      name: row.sourceName,
      rows: [],
      projects: [],
      regular: 0,
      overtime: 0,
      perDiem: 0,
      extras: 0,
      deductions: 0,
      total: 0,
      errors: [],
    };
    const a = calculateLine(row);
    group.rows.push(row);
    if (!group.projects.includes(row.project)) group.projects.push(row.project);
    group.regular += Number(row.regular);
    group.overtime += Number(row.overtime);
    for (const [k, source] of [
      ["perDiem", "perDiem"],
      ["extras", "extras"],
      ["deductions", "deductions"],
      ["total", "totalPay"],
    ]) {
      if (a[source] == null) group.errors.push("Cálculo incompleto");
      else group[k] += a[source];
    }
    if (Number(row.doubleTime) > 0)
      group.errors.push(
        "El formato 1099 actual no admite DT. Requiere revisión del formato.",
      );
    if (Number(row.overtime) > 0 && Number(row.otMultiplier) !== 1.5)
      group.errors.push("El formato 1099 actual requiere OT a 1.5×.");
    if (!/^\d+(\.\d{1,2})?$/.test(String(row.payRate)))
      group.errors.push(
        "El paystub requiere una tarifa con hasta dos decimales.",
      );
    groups.set(row.workerId, group);
  }
  for (const g of groups.values()) {
    if (new Set(g.rows.map((r) => String(Number(r.payRate)))).size !== 1)
      g.errors.push("Hay distintas tarifas para el mismo empleado.");
    g.rate = g.rows[0].payRate;
    const calculated = paystubTotals({
      regular_hours: g.regular,
      overtime_hours: g.overtime,
      hourly_rate: g.rate,
      per_diem: g.perDiem / 100,
      extras: g.extras / 100,
      deductions: g.deductions / 100,
    });
    if (Math.round(calculated.net * 100) !== g.total)
      g.errors.push("El total agrupado del paystub no coincide con la nómina.");
    g.errors = [...new Set(g.errors)];
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export function matchingConceptPaystub(
  stub,
  group,
  paymentDate,
  method,
  project,
) {
  if (!stub) return false;
  return (
    Number(stub.regular_hours) === group.regular &&
    Number(stub.overtime_hours) === group.overtime &&
    Number(stub.hourly_rate) === Number(group.rate) &&
    productCents(stub.per_diem) === group.perDiem &&
    productCents(stub.extras) === group.extras &&
    productCents(stub.deductions) === group.deductions &&
    productCents(stub.net_payment) === group.total &&
    stub.payment_date === paymentDate &&
    stub.payment_method === method &&
    stub.project_name === project
  );
}
export const conceptPeriodStart = (ending) => shiftPayrollWeek(ending, -6);
export const conceptPaymentDate = (ending) => shiftPayrollWeek(ending, 5);

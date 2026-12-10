// Read-only reconciliation. Supply private files explicitly; outputs belong
// outside the repository. No original documents or personal IDs are logged.
import fs from "node:fs/promises";
import path from "node:path";
import read from "read-excel-file/node";
import Papa from "papaparse";
import {
  calculateLine,
  newLine,
  productCents,
} from "../src/lib/conceptEngine.js";
import {
  matchWorker,
  nameKey,
  parseCtsRows,
  parseGustoTemplate,
} from "../src/lib/conceptImport.js";

const [ctsPath, utsPath, gustoPath, outputDir, sheetName] =
  process.argv.slice(2);
if (!outputDir)
  throw new Error(
    "Usage: node scripts/reconcile-concept-payroll.mjs CTS.xlsx UTS.xlsx Gusto.csv /private/output [sheet]",
  );
const root = path.resolve(new URL("..", import.meta.url).pathname);
if (path.resolve(outputDir).startsWith(root + path.sep))
  throw new Error(
    "Private reconciliation outputs must be outside the repository.",
  );
const [ctsSheets, utsSheets, gustoText] = await Promise.all([
  read(ctsPath),
  read(utsPath),
  fs.readFile(gustoPath, "utf8"),
]);
const cts = parseCtsRows(ctsSheets[0].data);
const selected = sheetName
  ? utsSheets.find((s) => s.sheet === sheetName)
  : utsSheets.length === 1
    ? utsSheets[0]
    : null;
if (!selected)
  throw new Error(
    "Select an explicit UTS sheet when the workbook has multiple weeks.",
  );
const header = selected.data[0].map((v) => String(v ?? "").toUpperCase());
const col = (key) => header.indexOf(key);
const payrollRows = selected.data
  .map((r, i) => ({ r, sheetRow: i + 1 }))
  .filter(
    ({ r }) =>
      typeof r[col("RATE")] === "number" &&
      ["1099", "W2"].includes(String(r[col("TYPE")])),
  );
const historical = payrollRows.map(({ r, sheetRow }, i) => ({
  id: String(i + 1),
  name: r[col("NAME")],
  r,
  sheetRow,
}));
const template = parseGustoTemplate(gustoText);
const report = [],
  sourceUsed = new Set();
let totalPay = 0,
  totalCost = 0,
  totalReg = 0,
  totalOt = 0,
  perDiem = 0,
  extras = 0,
  deductions = 0;
for (const target of historical) {
  const r = target.r,
    regular = r[col("REG")] || 0,
    overtime = r[col("OT")] || 0;
  const line = {
    ...newLine({ regular, overtime, doubleTime: 0 }),
    payRate: r[col("RATE")],
    otMultiplier: 1.5,
    perDiemType: "fixed",
    fixedPerDiem: r[col("PER DIEM")] || 0,
    extras: r[col("EXTRAS")] || 0,
    deductions: r[col("DEDUCTIONS")] || 0,
  };
  const calculated = calculateLine(line),
    historicalPay = productCents(r[col("ELLOS COBRAN")] || 0),
    cost = productCents(r[col("TOTAL COSTO")] || 0);
  const match = matchWorker(
    target.name,
    cts.entries.map((s, i) => ({ ...s, id: String(i), name: s.sourceName })),
  );
  const suggested =
    match.worker ||
    (match.suggestions.length === 1 ? match.suggestions[0] : null);
  if (suggested) sourceUsed.add(suggested.id);
  const people = matchWorker(
    target.name,
    template.map((p, i) => ({
      id: String(i),
      name: `${p.first_name} ${p.last_name}`,
    })),
  );
  report.push({
    uts_sheet: selected.sheet,
    uts_row: target.sheetRow,
    worker: target.name,
    type: String(r[col("TYPE")]),
    project: r[col("PROJECT")],
    cts_name: suggested?.sourceName || "",
    cts_match: match.worker
      ? "Exact normalized"
      : suggested
        ? "Suggested - administrator confirmation required"
        : "Unresolved",
    regular,
    cts_regular: suggested?.regular ?? "",
    regular_difference: suggested ? regular - suggested.regular : "",
    overtime,
    cts_overtime: suggested?.overtime ?? "",
    overtime_difference: suggested ? overtime - suggested.overtime : "",
    double_time: 0,
    pay_rate: line.payRate,
    cts_bill_rate: suggested?.billRate ?? "",
    per_diem: line.fixedPerDiem,
    extras: line.extras,
    deductions: line.deductions,
    calculated_regular_pay: calculated.regularPay / 100,
    historical_regular_pay: r[col("TOTAL REG")],
    calculated_ot_pay: calculated.overtimePay / 100,
    historical_ot_pay: r[col("TOTAL OT")],
    calculated_total: calculated.totalPay / 100,
    historical_pay: historicalPay / 100,
    payment_difference: (calculated.totalPay - historicalPay) / 100,
    historical_cost: cost / 100,
    cost_difference: (cost - calculated.totalPay) / 100,
    gusto_match: people.worker
      ? "Exact normalized"
      : people.suggestions.length === 1
        ? "Suggested - administrator confirmation required"
        : "Unresolved",
  });
  totalPay += calculated.totalPay;
  totalCost += cost;
  totalReg += regular;
  totalOt += overtime;
  perDiem += calculated.perDiem;
  extras += calculated.extras;
  deductions += calculated.deductions;
}
const sourceOnly = cts.entries
  .filter((s, i) => !sourceUsed.has(String(i)))
  .map((s) => ({
    cts_row: s.sourceRow,
    worker: s.sourceName,
    project: s.project,
    regular: s.regular,
    overtime: s.overtime,
    billing: s.sourceBilling,
    notes: s.sourceNotes,
  }));
const billingCents =
  cts.entries.reduce((s, r) => s + productCents(r.sourceBilling), 0) +
  cts.adjustments.reduce((s, a) => s + productCents(a.amount), 0);
const totals = {
  weekEnding: cts.weekEnding,
  sheet: selected.sheet,
  utsWorkers: historical.length,
  ctsRows: cts.entries.length,
  regularHours: totalReg,
  overtimeHours: totalOt,
  physicalHours: totalReg + totalOt,
  ctsRegularHours: cts.entries.reduce((s, r) => s + r.regular, 0),
  ctsOvertimeHours: cts.entries.reduce((s, r) => s + r.overtime, 0),
  calculatedPay: totalPay / 100,
  historicalCost: totalCost / 100,
  costDifference: (totalCost - totalPay) / 100,
  perDiem: perDiem / 100,
  extras: extras / 100,
  deductions: deductions / 100,
  ctsBilling: billingCents / 100,
  ctsStatedTotal: cts.sourceTotal,
  ctsDifference: (billingCents - productCents(cts.sourceTotal)) / 100,
  paymentDiscrepancies: report.filter((r) => r.payment_difference !== 0).length,
  sourceOnlyRows: sourceOnly.length,
  unconfirmedMatches: report.filter((r) => r.cts_match !== "Exact normalized")
    .length,
  gustoUnconfirmed: report.filter(
    (r) => r.type === "1099" && r.gusto_match !== "Exact normalized",
  ).length,
};
await fs.mkdir(outputDir, { recursive: true });
await Promise.all([
  fs.writeFile(
    path.join(outputDir, "worker-reconciliation.csv"),
    Papa.unparse(report, { escapeFormulae: true }),
  ),
  fs.writeFile(
    path.join(outputDir, "cts-only-rows.csv"),
    Papa.unparse(sourceOnly, { escapeFormulae: true }),
  ),
  fs.writeFile(
    path.join(outputDir, "totals.json"),
    JSON.stringify(totals, null, 2),
  ),
]);
console.log(JSON.stringify(totals, null, 2));

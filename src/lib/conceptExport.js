import Papa from "papaparse";
import { GUSTO_HEADERS } from "./conceptImport.js";
import {
  calculateLine,
  productCents,
  validatePayroll,
} from "./conceptEngine.js";
import { weekPeriodLabel } from "./ctsWeeklyInvoice.js";

const approved = (payroll) => {
  if (!["Approved", "Exported", "Paid"].includes(payroll.status))
    throw new Error("Approve this payroll before exporting.");
  if (validatePayroll(payroll).length)
    throw new Error("Resolve critical payroll exceptions before exporting.");
};
export function gustoCsv(payroll, template, originalTemplateText) {
  approved(payroll);
  // Read tax identifiers only while generating the download, never into state.
  const original = originalTemplateText
    ? Papa.parse(originalTemplateText, {
        header: true,
        skipEmptyLines: "greedy",
      })
    : null;
  if (original?.errors.length)
    throw new Error("Invalid original Gusto template.");
  const selected = payroll.rows.filter(
    (r) => r.paymentIncluded !== false && r.employmentType === "1099",
  );
  if (!selected.length)
    throw new Error(
      "This payroll has no 1099 contractors. W2 requires the employee payroll workflow.",
    );
  const grouped = new Map();
  for (const row of selected) {
    const matches = template.filter((t) => t.worker_code === row.gustoCode);
    if (matches.length !== 1 || !row.gustoCode)
      throw new Error(
        "Import a Gusto template and resolve every contractor identifier.",
      );
    const existing = grouped.get(row.gustoCode) || {
      person: matches[0],
      rows: [],
    };
    existing.rows.push(row);
    grouped.set(row.gustoCode, existing);
  }
  let exported = 0,
    expected = 0;
  const records = [];
  for (const { person, rows } of grouped.values()) {
    // Gusto supports one hourly rate per row; conflicting assignments cannot
    // silently collapse into one rate or duplicate the contractor payment.
    if (new Set(rows.map((r) => String(Number(r.payRate)))).size !== 1)
      throw new Error(
        "Multiple pay rates for one contractor: review the Gusto payment workflow.",
      );
    let hours = 0,
      flat = 0,
      bonus = 0,
      reimbursement = 0,
      regular = 0;
    for (const r of rows) {
      const a = calculateLine(r);
      hours += Number(r.regular);
      regular += a.regularPay;
      flat += a.overtimePay + a.doubleTimePay;
      bonus += a.extras;
      reimbursement += a.perDiem;
      expected += a.totalPay;
    }
    const gustoRegular = productCents(hours, rows[0].payRate);
    if (gustoRegular !== regular)
      throw new Error(
        "Grouped Gusto rounding differs from payroll. Review assignments.",
      );
    exported += gustoRegular + flat + bonus + reimbursement;
    const originals =
      original?.data.filter((p) => p.worker_code === person.worker_code) || [];
    if (original && originals.length !== 1)
      throw new Error("Original Gusto identifier is missing or ambiguous.");
    const record = {
      ...person,
      "ssn/ein": originals[0]?.["ssn/ein"] || "",
      hourly_rate: rows[0].payRate,
      hours,
      flat_amount: (flat / 100).toFixed(2),
      bonus: (bonus / 100).toFixed(2),
      reimbursement: (reimbursement / 100).toFixed(2),
      tips: "",
      cash_tips: "",
      invoice_number: `CONCEPT-${payroll.weekEnding}`,
      note: rows
        .map((r) => `${r.project}: OT ${r.overtime}h; DT ${r.doubleTime}h`)
        .join("; "),
    };
    records.push(GUSTO_HEADERS.map((key) => record[key] ?? ""));
  }
  if (exported !== expected)
    throw new Error("Export total does not match contractor payroll.");
  return {
    csv: Papa.unparse([GUSTO_HEADERS, ...records], {
      newline: "\r\n",
      escapeFormulae: true,
    }),
    total: exported,
    contractors: records.length,
  };
}
export function conceptInvoiceCsv(payroll) {
  approved(payroll);
  const records = payroll.rows.map((r) => {
    const a = calculateLine(r);
    return [
      r.sourceName,
      r.project,
      payroll.weekEnding,
      r.regular,
      r.overtime,
      r.doubleTime,
      r.billRate,
      r.otBillRate,
      r.dtBillRate,
      a.serviceFee / 100,
      a.billPerDiem / 100,
      a.billAdjustment / 100,
      a.totalBilling / 100,
    ];
  });
  for (const a of payroll.adjustments)
    records.push([
      "",
      a.description,
      payroll.weekEnding,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      a.amount,
      a.amount,
    ]);
  return Papa.unparse(
    [
      [
        "Worker",
        "Project",
        "Week Ending",
        "Regular Hours",
        "Overtime Hours",
        "Double Time Hours",
        "Bill Rate",
        "OT Bill Rate",
        "DT Bill Rate",
        "Service Fee",
        "Per Diem",
        "Adjustments",
        "Total Invoice Amount",
      ],
      ...records,
    ],
    { newline: "\r\n", escapeFormulae: true },
  );
}
export const invoiceDescription = (weekEnding) =>
  `Concept CTS invoice · ${weekPeriodLabel(weekEnding)}`;
export function downloadFile(
  content,
  filename,
  type = "text/csv;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

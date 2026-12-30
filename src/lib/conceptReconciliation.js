import {
  calculateLine,
  productCents,
  summary,
  validateLine,
} from "./conceptEngine.js";

const money = (cents) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const hours = [
  ["regular", "REG"],
  ["overtime", "OT"],
  ["doubleTime", "DT"],
];

export function reviewLine(row, amounts = calculateLine(row), rule = {}) {
  const reasons = [];
  if (row.ctsPending) reasons.push("Horas pendientes de CTS");
  if (row.ctsConflict) reasons.push("Conflicto con el reporte final");
  if (row.paymentIncluded !== false) {
    for (const [field, label] of hours) {
      const source = row.sourceHours?.[field];
      if (
        source != null &&
        Number(source) !== Number(row[field]) &&
        !row.hoursReason?.trim()
      )
        reasons.push(
          label + " · CTS " + source + " h / UTS " + (row[field] || 0) + " h",
        );
    }
    if (
      Number(rule.payRate) > 0 &&
      Number(row.payRate) !== Number(rule.payRate)
    )
      reasons.push(
        "Tarifa UTS " + (row.payRate || "—") + " / regla " + rule.payRate,
      );
    const type = rule.perDiemType;
    const key = type === "fixed" ? "fixedPerDiem" : "perDiemRate";
    if (
      type &&
      (type !== row.perDiemType ||
        (type !== "none" &&
          rule[key] !== "" &&
          rule[key] != null &&
          Number(rule[key]) !== Number(row[key])))
    )
      reasons.push(
        "Per diem UTS distinto de la regla " +
          type +
          " " +
          (type === "none" ? "" : (rule[key] ?? "")),
      );
  }
  if (
    row.sourceBilling != null &&
    amounts.totalBilling != null &&
    !row.billingReason?.trim()
  ) {
    const delta = amounts.totalBilling - productCents(row.sourceBilling);
    if (delta) reasons.push("Facturación vs. CTS " + money(delta));
  }
  return reasons;
}

export function reconcile(doc, termsFor = () => ({})) {
  const lines = doc.rows.map((row) => {
    const amounts = calculateLine(row);
    const flags = reviewLine(row, amounts, termsFor(row));
    const errors = validateLine(row, doc.rows, { requireGusto: false }).filter(
      (error) =>
        !(
          error.startsWith("Billing differs") &&
          flags.some((f) => f.startsWith("Facturación"))
        ) &&
        !(
          error.startsWith("CTS hours differ") &&
          flags.some((f) => f.includes(" h / UTS "))
        ),
    );
    return {
      row,
      amounts,
      flags,
      errors,
      review: !!(errors.length || flags.length),
    };
  });
  const totals = summary(doc.rows, doc.adjustments);
  const complete =
    lines.every((l) => l.amounts.totalBilling != null) &&
    doc.adjustments.every((a) => /^-?\d+(\.\d{1,6})?$/.test(String(a.amount)));
  const delta =
    complete && doc.sourceTotal != null
      ? totals.totalBilling - productCents(doc.sourceTotal)
      : null;
  return {
    lines,
    totals,
    delta,
    complete,
    reviewCount: lines.filter((l) => l.review).length,
  };
}

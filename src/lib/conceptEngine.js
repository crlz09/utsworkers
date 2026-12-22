// Decimal products are rational BigInts. Round half away from zero once per
// monetary component, retaining fractional cents in rates (e.g. 55.875).
function decimal(value) {
  if (
    value == null ||
    value === "" ||
    !/^-?\d+(?:\.\d{1,6})?$/.test(String(value))
  )
    throw new Error("Enter a decimal with at most six decimal places.");
  const [whole, fraction = ""] = String(value).split(".");
  return [BigInt(whole + fraction), 10n ** BigInt(fraction.length)];
}
export function productCents(...values) {
  let numerator = 100n,
    denominator = 1n;
  for (const value of values) {
    const [n, d] = decimal(value);
    numerator *= n;
    denominator *= d;
  }
  const sign = numerator < 0n ? -1n : 1n;
  const result =
    sign * ((sign * numerator * 2n + denominator) / (2n * denominator));
  if (
    result > BigInt(Number.MAX_SAFE_INTEGER) ||
    result < BigInt(Number.MIN_SAFE_INTEGER)
  )
    throw new Error("Amount exceeds supported precision.");
  return Number(result);
}
export const resolveTerms = (project = {}, worker = {}, weekly = {}) =>
  Object.assign(
    {},
    ...[project, worker, weekly].map((o) =>
      Object.fromEntries(
        Object.entries(o).filter(
          ([, v]) => v !== null && v !== undefined && v !== "",
        ),
      ),
    ),
  );
const valid = (v) =>
  v !== null &&
  v !== "" &&
  v !== undefined &&
  Number.isFinite(Number(v)) &&
  Number(v) >= 0;
const safe = (...values) => {
  try {
    return productCents(...values);
  } catch {
    return null;
  }
};
const sum = (values) =>
  values.some((v) => v === null) ? null : values.reduce((a, b) => a + b, 0);
export function calculateLine(row) {
  const included = row.paymentIncluded !== false;
  const regularPay = included ? safe(row.regular, row.payRate) : 0;
  const overtimePay =
    !included || Number(row.overtime) === 0
      ? 0
      : safe(row.overtime, row.payRate, row.otMultiplier);
  const doubleTimePay =
    !included || Number(row.doubleTime) === 0
      ? 0
      : safe(row.doubleTime, row.payRate, row.dtMultiplier);
  const perDiem = !included
    ? 0
    : row.perDiemOverride !== "" && row.perDiemOverride != null
      ? safe(row.perDiemOverride)
      : row.perDiemType === "none"
        ? 0
        : row.perDiemType === "hourly"
          ? safe(row.eligibleHours, row.perDiemRate)
          : row.perDiemType === "daily"
            ? safe(row.eligibleDays, row.perDiemRate)
            : row.perDiemType === "fixed"
              ? safe(row.fixedPerDiem)
              : null;
  const extras = included ? safe(row.extras) : 0,
    deductions = included ? safe(row.deductions) : 0;
  const totalPay = sum([
    regularPay,
    overtimePay,
    doubleTimePay,
    perDiem,
    extras,
    deductions === null ? null : -deductions,
  ]);
  const billed = row.ctsPending || row.ctsConflict ? row.sourceHours : row;
  const regularBilling = safe(billed.regular, row.billRate);
  const overtimeBilling =
    Number(billed.overtime) === 0 ? 0 : safe(billed.overtime, row.otBillRate);
  const doubleTimeBilling =
    Number(billed.doubleTime) === 0 ? 0 : safe(billed.doubleTime, row.dtBillRate);
  const serviceFee = safe(row.serviceFee),
    billPerDiem = safe(row.billPerDiem),
    billAdjustment = safe(row.billAdjustment);
  const totalBilling = sum([
    regularBilling,
    overtimeBilling,
    doubleTimeBilling,
    serviceFee,
    billPerDiem,
    billAdjustment,
  ]);
  return {
    regularPay,
    overtimePay,
    doubleTimePay,
    perDiem,
    extras,
    deductions,
    totalPay,
    regularBilling,
    overtimeBilling,
    doubleTimeBilling,
    serviceFee,
    billPerDiem,
    billAdjustment,
    totalBilling,
    physicalHours: included
      ? Number(row.regular) + Number(row.overtime) + Number(row.doubleTime)
      : 0,
    grossProfit:
      totalBilling === null || totalPay === null
        ? null
        : totalBilling - totalPay,
  };
}
export function validateLine(row, rows = [], { requireGusto = true } = {}) {
  const errors = [];
  const included = row.paymentIncluded !== false;
  if (included && !row.workerId) errors.push("Unmatched or ambiguous worker");
  if (
    !included &&
    (!row.sourceName?.trim() ||
      row.paymentExclusionReason?.trim().length < 5 ||
      !row.paymentExclusionReason)
  )
    errors.push("Explain why CTS worker is excluded from UTS payroll");
  if (!row.project?.trim()) errors.push("Missing project");
  if (included && !["W2", "1099"].includes(row.employmentType))
    errors.push("Missing employment type");
  for (const k of ["regular", "overtime", "doubleTime"])
    if (!valid(row[k]) || Number(row[k]) > 168)
      errors.push(`Invalid ${k} hours`);
  if (Number(row.regular) + Number(row.overtime) + Number(row.doubleTime) > 168)
    errors.push("Weekly hours exceed 168");
  for (const k of included ? ["payRate", "billRate"] : ["billRate"])
    if (!valid(row[k]) || Number(row[k]) <= 0)
      errors.push(`Missing or invalid ${k}`);
  for (const [hours, rate] of [
    ["overtime", "otMultiplier"],
    ["doubleTime", "dtMultiplier"],
    ["overtime", "otBillRate"],
    ["doubleTime", "dtBillRate"],
  ]) {
    if (
      (included || !rate.includes("Multiplier")) &&
      Number(row[hours]) > 0 &&
      (!valid(row[rate]) || Number(row[rate]) <= 0)
    )
      errors.push(`Missing or invalid ${rate}`);
  }
  if (
    included &&
    !["none", "hourly", "daily", "fixed"].includes(row.perDiemType)
  )
    errors.push("Missing per diem information");
  for (const k of included
    ? [
        "perDiemRate",
        "eligibleHours",
        "eligibleDays",
        "fixedPerDiem",
        "perDiemOverride",
      ]
    : [])
    if (row[k] !== "" && row[k] != null && !valid(row[k]))
      errors.push(`Invalid ${k}`);
  if (included && (row.perDiemOverride === "" || row.perDiemOverride == null)) {
    if (row.perDiemType === "daily" && Number(row.eligibleDays) > 7)
      errors.push("Per diem days cannot exceed seven");
    if (
      row.perDiemType === "hourly" &&
      Number(row.eligibleHours) >
        Number(row.regular) + Number(row.overtime) + Number(row.doubleTime)
    )
      errors.push("Per diem hours exceed worked hours");
  }
  for (const k of [
    "extras",
    "deductions",
    "serviceFee",
    "billPerDiem",
    "billAdjustment",
  ])
    if (!valid(row[k])) errors.push(`Invalid ${k}`);
  if (!row.billingConfirmed) errors.push("Confirm billing and service fee");
  if (!row.paymentConfirmed)
    errors.push("Confirm payment rules and adjustments");
  if (
    included &&
    (row.duplicateOverrideReason?.trim().length || 0) < 5 &&
    rows.some(
      (r) =>
        r.paymentIncluded !== false &&
        r.id !== row.id &&
        ((row.workerId && r.workerId === row.workerId) ||
          r.sourceName === row.sourceName) &&
        r.project === row.project,
    )
  )
    errors.push("Duplicate worker/project entry");
  if (
    row.sourceHours &&
    ["regular", "overtime", "doubleTime"].some(
      (k) => Number(row[k]) !== Number(row.sourceHours[k]),
    ) &&
    !row.hoursReason?.trim()
  )
    errors.push("CTS hours differ: explain override");
  const amounts = calculateLine(row);
  if (Object.values(amounts).some((v) => v === null || !Number.isFinite(v)))
    errors.push("Incomplete calculation");
  if (amounts.totalPay < 0) errors.push("Unexpected negative payment");
  if (amounts.totalBilling < 0) errors.push("Unexpected negative billing");
  if (
    row.sourceBilling != null &&
    amounts.totalBilling !== productCents(row.sourceBilling) &&
    !row.billingReason?.trim()
  )
    errors.push("Billing differs from CTS: explain adjustment");
  if (
    included &&
    requireGusto &&
    row.employmentType === "1099" &&
    !row.gustoCode
  )
    errors.push("Missing Gusto worker_code");
  if (included && Number(row.deductions) > 0)
    errors.push("Deduction requires confirmed external treatment");
  if (included && row.employmentType === "W2" && !row.w2Reviewed)
    errors.push(
      "W2 gross pay requires separate payroll review; no tax or net pay calculation",
    );
  return errors;
}
export function validatePayroll(payroll, options = {}) {
  const errors = payroll.rows.flatMap((row) =>
    validateLine(row, payroll.rows, options).map((message) => ({
      id: row.id,
      message,
    })),
  );
  if (!payroll.rows.length)
    errors.push({ message: "Import CTS hours before review" });
  if (options.requireGusto !== false) {
    const contractors = payroll.rows.filter(
      (r) => r.paymentIncluded !== false && r.employmentType === "1099",
    );
    for (const id of new Set(
      contractors.map((r) => r.workerId).filter(Boolean),
    ))
      if (
        new Set(
          contractors
            .filter((r) => r.workerId === id)
            .map((r) => r.gustoCode)
            .filter(Boolean),
        ).size > 1
      )
        errors.push({
          message:
            "One worker has multiple Gusto identifiers. Reconcile the contractor match.",
        });
    for (const code of new Set(
      contractors.map((r) => r.gustoCode).filter(Boolean),
    ))
      if (
        new Set(
          contractors
            .filter((r) => r.gustoCode === code)
            .map((r) => r.workerId),
        ).size > 1
      )
        errors.push({
          message:
            "A Gusto identifier is assigned to different workers. Resolve the duplicate.",
        });
  }
  for (const id of new Set(
    payroll.rows.map((r) => r.workerId).filter(Boolean),
  )) {
    if (
      payroll.rows
        .filter((r) => r.workerId === id)
        .reduce((s, r) => s + calculateLine(r).physicalHours, 0) > 168
    )
      errors.push({
        message: "Combined worker hours across projects exceed 168",
      });
  }
  if (
    payroll.adjustments.some(
      (a) => !a.confirmed || !/^-?\d+(\.\d{1,6})?$/.test(String(a.amount)),
    )
  )
    errors.push({ message: "Confirm all CTS invoice adjustments" });
  const total = summary(payroll.rows, payroll.adjustments).totalBilling;
  if (
    payroll.sourceTotal != null &&
    total !== productCents(payroll.sourceTotal) &&
    !payroll.reconciliationReason?.trim()
  )
    errors.push({
      message: "Invoice total differs from CTS: explain reconciliation",
    });
  return errors;
}
export function summary(rows, adjustments = []) {
  const totals = {
    workers: new Set(
      rows
        .filter((r) => r.paymentIncluded !== false)
        .map((r) => r.workerId || r.id),
    ).size,
    regular: 0,
    overtime: 0,
    doubleTime: 0,
    physicalHours: 0,
    regularPay: 0,
    overtimePay: 0,
    doubleTimePay: 0,
    perDiem: 0,
    extras: 0,
    deductions: 0,
    totalPay: 0,
    totalBilling: 0,
    serviceFee: 0,
    incomplete: false,
  };
  for (const row of rows) {
    const a = calculateLine(row);
    for (const key of Object.keys(totals)) {
      if (["workers", "incomplete"].includes(key)) continue;
      const v =
        key in a
          ? a[key]
          : row.paymentIncluded === false
            ? 0
            : Number(row[key]);
      if (v == null || !Number.isFinite(v)) totals.incomplete = true;
      else totals[key] += v;
    }
  }
  for (const a of adjustments) {
    const n = safe(a.amount);
    if (n === null) totals.incomplete = true;
    else totals.totalBilling += n;
  }
  totals.grossProfit = totals.totalBilling - totals.totalPay;
  totals.grossMargin = totals.totalBilling
    ? totals.grossProfit / totals.totalBilling
    : null;
  totals.profitPerHour = totals.physicalHours
    ? totals.grossProfit / totals.physicalHours / 100
    : null;
  return totals;
}
export function newPayroll(weekEnding) {
  return {
    id: crypto.randomUUID(),
    weekEnding,
    status: "Draft",
    rows: [],
    adjustments: [],
    sourceTotal: null,
    reconciliationReason: "",
  };
}
export function newLine(source, terms = {}) {
  return {
    id: crypto.randomUUID(),
    workerId: "",
    paymentIncluded: true,
    paymentExclusionReason: "",
    employmentType: "",
    payRate: "",
    otMultiplier: "",
    dtMultiplier: "",
    perDiemType: "",
    perDiemRate: "",
    eligibleHours: "",
    eligibleDays: "",
    fixedPerDiem: "",
    perDiemOverride: "",
    extras: 0,
    deductions: 0,
    billAdjustment: 0,
    payFrom: "",
    notes: "",
    hoursReason: "",
    billingReason: "",
    gustoCode: "",
    paymentConfirmed: false,
    w2Reviewed: false,
    ...terms,
    ...source,
    sourceHours: {
      regular: source.regular,
      overtime: source.overtime,
      doubleTime: source.doubleTime,
    },
  };
}

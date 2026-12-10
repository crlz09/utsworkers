import test from "node:test";
import assert from "node:assert/strict";
import Papa from "papaparse";
import {
  calculateLine,
  newLine,
  newPayroll,
  productCents,
  resolveTerms,
  summary,
  validateLine,
  validatePayroll,
} from "../src/lib/conceptEngine.js";
import {
  GUSTO_HEADERS,
  matchWorker,
  nameKey,
  parseCtsRows,
  parseGustoTemplate,
} from "../src/lib/conceptImport.js";
import { conceptInvoiceCsv, gustoCsv } from "../src/lib/conceptExport.js";

export const sampleLine = (patch = {}) => ({
  ...newLine({
    sourceName: "Example Worker",
    project: "Example Project",
    regular: 40,
    overtime: 18,
    doubleTime: 0,
    billRate: 45,
    otBillRate: 60,
    dtBillRate: "",
    serviceFee: 90,
    billPerDiem: 0,
    sourceBilling: 2970,
    billingConfirmed: true,
  }),
  workerId: "00000000-0000-0000-0000-000000000002",
  employmentType: "1099",
  payRate: 30,
  otMultiplier: 1.5,
  perDiemType: "hourly",
  perDiemRate: 10,
  eligibleHours: 58,
  extras: 0,
  deductions: 0,
  paymentConfirmed: true,
  gustoCode: "EXAMPLE-01",
  ...patch,
});
const payroll = (rows = [sampleLine()]) => ({
  ...newPayroll("2026-11-29"),
  rows,
  status: "Approved",
});
const csvTemplate = () =>
  Papa.unparse([
    GUSTO_HEADERS,
    [
      "Worker",
      "Example",
      "",
      "EXAMPLE-01",
      "SYNTHETIC-TAX-ONLY",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
  ]);
test("decimal engine retains fractional rates and rounds half cents consistently", () => {
  assert.equal(productCents(2, 55.875), 11175);
  assert.equal(productCents("0.1", "0.05"), 1);
  assert.equal(productCents("-0.005"), -1);
  assert.equal(productCents(29.75, 30), 89250);
  assert.throws(() => productCents("1e10"));
  assert.throws(() => productCents("999999999999999999999"));
});
test("hourly per diem uses explicit eligibility and gross payroll reconciles", () => {
  const a = calculateLine(sampleLine());
  assert.equal(a.regularPay, 120000);
  assert.equal(a.overtimePay, 81000);
  assert.equal(a.perDiem, 58000);
  assert.equal(a.totalPay, 259000);
  assert.equal(a.totalBilling, 297000);
  assert.equal(a.grossProfit, 38000);
  assert.deepEqual(validatePayroll(payroll()), []);
});
test("daily per diem never infers days from hours", () => {
  assert.equal(
    calculateLine(
      sampleLine({ perDiemType: "daily", eligibleDays: "", perDiemRate: 120 }),
    ).perDiem,
    null,
  );
  assert.equal(
    calculateLine(
      sampleLine({ perDiemType: "daily", eligibleDays: 5, perDiemRate: 120 }),
    ).perDiem,
    60000,
  );
});
test("fixed, none and explicit zero override are distinct", () => {
  assert.equal(
    calculateLine(sampleLine({ perDiemType: "fixed", fixedPerDiem: 300 }))
      .perDiem,
    30000,
  );
  assert.equal(calculateLine(sampleLine({ perDiemType: "none" })).perDiem, 0);
  assert.equal(calculateLine(sampleLine({ perDiemOverride: 0 })).perDiem, 0);
  assert.ok(
    validateLine(sampleLine({ perDiemOverride: -20 })).some((e) =>
      e.includes("Invalid"),
    ),
  );
});
test("double time uses configured multiplier and billing rate", () => {
  const a = calculateLine(
    sampleLine({ doubleTime: 2, dtMultiplier: 2.25, dtBillRate: 80 }),
  );
  assert.equal(a.doubleTimePay, 13500);
  assert.equal(a.doubleTimeBilling, 16000);
});
test("missing values stay pending and cannot become zero implicitly", () => {
  const row = sampleLine({ payRate: "", perDiemType: "", employmentType: "" });
  assert.equal(calculateLine(row).totalPay, null);
  assert.ok(validateLine(row).length >= 3);
  assert.equal(summary([row]).incomplete, true);
});
test("precedence preserves zero weekly overrides without modifying defaults", () => {
  const project = { payRate: 20, perDiemRate: 10 },
    worker = { payRate: 25 };
  assert.deepEqual(
    resolveTerms(project, worker, { payRate: 30, perDiemRate: 0 }),
    { payRate: 30, perDiemRate: 0 },
  );
  assert.equal(project.payRate, 20);
  assert.equal(resolveTerms(project, worker, { payRate: "" }).payRate, 25);
});
test("name matching normalizes accents, punctuation and surname order", () => {
  assert.equal(nameKey("Pérez, María Anne"), nameKey(" MARIA   Anne Perez "));
  assert.equal(
    matchWorker("Perez Maria Anne", [{ id: "1", name: "María Anne Pérez" }])
      .worker.id,
    "1",
  );
});
test("partial names suggest without accepting; ambiguous exact names block", () => {
  const workers = [
    { id: "1", name: "Example Middle Worker" },
    { id: "2", name: "Example Other Worker" },
  ];
  assert.equal(matchWorker("Worker Example", workers).worker, null);
  assert.equal(matchWorker("Worker Example", workers).suggestions.length, 2);
  assert.equal(
    matchWorker("Same Name", [
      { id: "1", name: "Name Same" },
      { id: "2", name: "Same Name" },
    ]).status,
    "Ambiguous match",
  );
  assert.equal(
    matchWorker("Worker Example", workers, [
      { source_key: nameKey("Worker Example"), worker_id: "2" },
    ]).worker.id,
    "2",
  );
});
test("duplicates block same project but support multiple projects", () => {
  const a = sampleLine(),
    b = sampleLine();
  assert.ok(validateLine(a, [a, b]).includes("Duplicate worker/project entry"));
  b.project = "Second Project";
  assert.ok(
    !validateLine(a, [a, b]).includes("Duplicate worker/project entry"),
  );
  const p = payroll([
    sampleLine({
      regular: 80,
      overtime: 0,
      sourceBilling: null,
      hoursReason: "Confirmed source correction",
    }),
    sampleLine({
      project: "Second",
      regular: 80,
      overtime: 10,
      sourceBilling: null,
      hoursReason: "Confirmed source correction",
    }),
  ]);
  assert.ok(
    validatePayroll(p).some((e) => e.message.includes("Combined worker hours")),
  );
});
test("hours overrides, billing changes, negative payments, and deductions block review", () => {
  assert.ok(
    validateLine(sampleLine({ regular: 39 })).some((e) =>
      e.includes("CTS hours differ"),
    ),
  );
  assert.ok(
    validateLine(sampleLine({ billRate: 46 })).some((e) =>
      e.includes("Billing differs"),
    ),
  );
  assert.ok(
    validateLine(sampleLine({ deductions: 99999 })).includes(
      "Unexpected negative payment",
    ),
  );
  assert.ok(
    validateLine(sampleLine({ deductions: 1 })).some((e) =>
      e.includes("Deduction requires"),
    ),
  );
  assert.ok(
    validateLine(sampleLine({ regular: -1 })).some((e) =>
      e.includes("Invalid regular"),
    ),
  );
});
test("W2 requires separate gross-pay review and is excluded from contractor export", () => {
  const w2 = sampleLine({ employmentType: "W2", gustoCode: "" });
  assert.ok(validateLine(w2).some((e) => e.includes("W2 gross")));
  assert.equal(validateLine({ ...w2, w2Reviewed: true }).length, 0);
  assert.throws(
    () => gustoCsv(payroll([{ ...w2, w2Reviewed: true }]), []),
    /no 1099/,
  );
});
test("Gusto parser verifies exact headers and removes tax identifiers and amounts", () => {
  const people = parseGustoTemplate(csvTemplate());
  assert.equal(people.length, 1);
  assert.deepEqual(Object.keys(people[0]), [
    "last_name",
    "first_name",
    "business_name",
    "worker_code",
  ]);
  assert.ok(!JSON.stringify(people).includes("SYNTHETIC-TAX"));
  assert.throws(
    () => parseGustoTemplate(csvTemplate().replace("hourly_rate", "rate")),
    /headers/,
  );
  assert.throws(
    () =>
      parseGustoTemplate(
        csvTemplate() + "\r\n" + csvTemplate().split("\r\n")[1],
      ),
    /Duplicate/,
  );
});
test("Gusto export preserves identifiers and headers and reconciles to the cent", () => {
  const raw = csvTemplate(),
    people = parseGustoTemplate(raw),
    p = payroll();
  const result = gustoCsv(p, people, raw),
    parsed = Papa.parse(result.csv, { header: true });
  assert.deepEqual(parsed.meta.fields, GUSTO_HEADERS);
  assert.equal(parsed.data[0]["ssn/ein"], "SYNTHETIC-TAX-ONLY");
  assert.equal(parsed.data[0].hours, "40");
  assert.equal(parsed.data[0].flat_amount, "810.00");
  assert.equal(parsed.data[0].reimbursement, "580.00");
  assert.equal(result.total, 259000);
  assert.throws(() => gustoCsv({ ...p, status: "Draft" }, people), /Approve/);
  assert.throws(() => gustoCsv(p, []), /resolve every/);
});
test("Gusto groups projects only when rates and rounding reconcile", () => {
  const a = sampleLine(),
    b = sampleLine({ project: "Other Project" }),
    people = parseGustoTemplate(csvTemplate());
  assert.equal(gustoCsv(payroll([a, b]), people).contractors, 1);
  assert.throws(
    () => gustoCsv(payroll([a, { ...b, payRate: 31 }]), people),
    /Multiple pay rates/,
  );
});
test("invoice exports separate rates, fees and adjustments with formula escaping", () => {
  const p = payroll([sampleLine({ sourceName: "=Example Worker" })]);
  const csv = conceptInvoiceCsv(p);
  assert.ok(csv.includes("'=Example Worker"));
  assert.ok(csv.includes("Service Fee"));
});
test("CTS parser preserves explicit OT wage rate and source service fee", () => {
  const rows = [
    ["EMPLOYEE NAME", "CONTRACTOR"],
    ["UTS 11/29/2026", null, "HOURS", "OT HOURS", null, "RATE"],
    [
      "Example Worker",
      "Project",
      40,
      2,
      null,
      42.25,
      55.875,
      null,
      1690,
      111.75,
      0,
      10,
    ],
    [null, null, null, null, null, null, null, null, "Manual per diem", 750],
    [
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      "TOTAL DUE WK ENDING 11/29/2026",
      2561.75,
    ],
  ];
  const r = parseCtsRows(rows);
  assert.equal(r.entries[0].otBillRate, 55.875);
  assert.equal(r.entries[0].serviceFee, 10);
  assert.equal(r.weekEnding, "2026-11-29");
  assert.equal(r.adjustments[0].confirmed, false);
  assert.throws(
    () => parseCtsRows([["NAME", "PROJECT", "RATE", "REG", "OT"]]),
    /original CTS/,
  );
});
test("explicit payroll exclusion retains CTS billing and never exports a payment", () => {
  const external = sampleLine({
    paymentIncluded: false,
    paymentExclusionReason: "Paid by a separate employer",
    workerId: "",
    payRate: "",
    employmentType: "",
    perDiemType: "",
    gustoCode: "",
  });
  assert.equal(validateLine(external).length, 0);
  assert.equal(calculateLine(external).totalPay, 0);
  assert.equal(calculateLine(external).totalBilling, 297000);
  const p = payroll([
    sampleLine(),
    { ...external, project: "External Project" },
  ]);
  assert.equal(summary(p.rows).workers, 1);
  assert.equal(summary(p.rows).regular, 40);
  assert.equal(gustoCsv(p, parseGustoTemplate(csvTemplate())).total, 259000);
  assert.ok(
    validateLine({ ...external, paymentExclusionReason: "" }).some((e) =>
      e.includes("excluded"),
    ),
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import { newLine } from "../src/lib/conceptEngine.js";
import { reconcile } from "../src/lib/conceptReconciliation.js";
import { candidateHistory } from "../src/lib/candidateHistory.js";
import {
  searchTerm,
  lookupDate,
  operationsSearch,
} from "../src/lib/operationsSearch.js";

function entry(overrides = {}) {
  return newLine({
    workerId: "1",
    sourceName: "A",
    project: "East",
    regular: 36,
    overtime: 0,
    doubleTime: 0,
    payRate: 30,
    billRate: 45,
    employmentType: "1099",
    billingConfirmed: true,
    paymentConfirmed: true,
    serviceFee: 0,
    billPerDiem: 0,
    perDiemType: "hourly",
    eligibleHours: 36,
    perDiemRate: 10,
    sourceBilling: 1620,
    ...overrides,
  });
}
test("Normal margin and a previously paid CTS-only line do not need review", () => {
  const doc = {
    rows: [
      entry(),
      entry({
        paymentIncluded: false,
        regular: 34.5,
        sourceBilling: 1552.5,
        paymentExclusionReason: "Already paid",
      }),
    ],
    sourceTotal: 3172.5,
    adjustments: [],
  };
  const snapshot = structuredClone(doc);
  const r = reconcile(doc);
  assert.equal(r.reviewCount, 0);
  assert.equal(r.totals.totalPay, 144000);
  assert.equal(r.totals.physicalHours, 36);
  assert.equal(r.delta, 0);
  assert.deepEqual(doc, snapshot);
});
test("Locate the $50 mismatch after invoice adjustments and distinguish rules", () => {
  const r = reconcile(
    {
      rows: [entry({ sourceBilling: 1670 })],
      adjustments: [{ amount: 200, confirmed: true }],
      sourceTotal: 1870,
    },
    () => ({ payRate: 31, perDiemType: "none" }),
  );
  assert.equal(r.delta, -5000);
  assert.equal(r.reviewCount, 1);
  assert.equal(r.lines[0].flags.length, 3);
  assert.match(r.lines[0].flags.join(" "), /-\$50/);
});
test("A change from REG to OT requires review even with identical total hours", () => {
  const row = entry();
  row.regular = 35;
  row.overtime = 1;
  const r = reconcile({ rows: [row], adjustments: [] });
  assert.equal(r.delta, null);
  assert.match(r.lines[0].flags.join(" "), /REG.*OT/);
});
test("Timeline distinguishes notes, contacts and assignment rate changes", () => {
  const stub = {
    period_end: "2026-12-27",
    payment_date: "2026-12-30",
    assignment_id: "a",
    net_payment: 1080,
    hourly_rate: 30,
  };
  const events = candidateHistory({
    notes: [{ note: "[Call] Available", created_at: "2026-12-10" }],
    payments: [
      stub,
      { ...stub, period_end: "2026-12-20", hourly_rate: 28 },
      { ...stub, assignment_id: "b", hourly_rate: 44 },
    ],
    audit: [
      {
        entity_type: "document_reminder",
        action: "insert",
        created_at: "2026-12-22",
      },
    ],
    w2: [{ week: "2026-12-13", line: entry({ employmentType: "W2" }) }],
  });
  assert.equal(events.at(-1).text, "Available");
  assert.equal(events.filter((e) => e.group === "Rates").length, 1);
  assert.equal(events.filter((e) => e.group === "Contacts").length, 2);
  assert.equal(events.filter((e) => e.group === "Payments").length, 4);
});
test("Search never requests payroll without access and accepts US dates", async () => {
  const tables = [];
  const db = {
    from(t) {
      tables.push(t);
      return this;
    },
    select() {
      return this;
    },
    or() {
      return this;
    },
    eq() {
      return this;
    },
    order() {
      return this;
    },
    limit() {
      return this;
    },
    abortSignal() {
      return { data: [] };
    },
  };
  await operationsSearch(db, "A.", false);
  assert.deepEqual(tables, ["workers", "cts_jobs", "invoices"]);
  await operationsSearch(db, "12/27/2026", true);
  assert.equal(tables.at(-1), "contractor_paystub_history");
  assert.equal(lookupDate("12/27/2026"), "2026-12-27");
  assert.equal(lookupDate("02/31/2026"), null);
  assert.equal(searchTerm('",%()*_'), "");
});

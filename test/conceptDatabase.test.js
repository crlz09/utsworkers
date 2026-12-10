import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { calculateLine, newLine } from "../src/lib/conceptEngine.js";

test("Concept migration: RLS, server validation, concurrency, lifecycle and append-only audit", async () => {
  const db = new PGlite();
  const admin = "00000000-0000-0000-0000-000000000001",
    worker = "00000000-0000-0000-0000-000000000002",
    outsider = "00000000-0000-0000-0000-000000000003",
    id = "00000000-0000-0000-0000-000000000004";
  try {
    await db.exec(`create role anon;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table public.admin_permissions(user_id uuid,can_delete_workers boolean,can_access_payroll boolean);
      create table public.workers(id uuid primary key);
      grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
      grant select on public.admin_permissions,public.workers to authenticated;
      insert into auth.users values ('${admin}'),('${outsider}');insert into workers values ('${worker}');
      insert into public.admin_permissions values ('${admin}',false,true),('${outsider}',true,false);`);
    await db.exec(
      await fs.readFile(
        new URL(
          "../supabase/migrations/20261210010148_concept_payroll_workspace.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await db.exec(
      await fs.readFile(
        new URL(
          "../supabase/migrations/20261210020401_concept_cancel_draft.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await db.exec(
      `set role authenticated;select set_config('request.jwt.claim.sub','${admin}',false);`,
    );
    assert.equal(
      (await db.query("select public.concept_can_access() ok")).rows[0].ok,
      true,
    );
    const row = {
      ...newLine({
        sourceName: "Example Worker",
        project: "Example Project",
        regular: 40,
        overtime: 2,
        doubleTime: 0,
        billRate: 42.25,
        otBillRate: 55.875,
        dtBillRate: "",
        serviceFee: 10,
        billPerDiem: 0,
        sourceBilling: 1811.75,
        billingConfirmed: true,
      }),
      workerId: worker,
      employmentType: "1099",
      payRate: 37.25,
      otMultiplier: 1.5,
      perDiemType: "none",
      paymentConfirmed: true,
      gustoCode: "SYNTHETIC-01",
    };
    const payload = {
      rows: [row],
      adjustments: [],
      sourceTotal: 1811.75,
      reconciliationReason: "",
    };
    await db.query(
      "insert into concept_payrolls(id,week_ending,payload) values ($1,$2,$3)",
      [id, "2026-11-29", payload],
    );
    assert.equal(
      (await db.query("select count(*)::int n from concept_audit")).rows[0].n,
      1,
    );
    const changed = structuredClone(payload);
    changed.rows[0].payRate = 38;
    await db.query(
      "update concept_payrolls set payload=$1,version=999 where id=$2 and version=1",
      [changed, id],
    );
    assert.equal(
      (await db.query("select version from concept_payrolls")).rows[0].version,
      2,
    );
    assert.equal(
      (
        await db.query(
          "update concept_payrolls set payload=$1 where id=$2 and version=1 returning id",
          [payload, id],
        )
      ).rows.length,
      0,
    );
    const invalid = structuredClone(payload);
    invalid.rows[0].paymentConfirmed = false;
    await db.query("update concept_payrolls set payload=$1 where id=$2", [
      invalid,
      id,
    ]);
    await assert.rejects(
      db.query("update concept_payrolls set status='Reviewed' where id=$1", [
        id,
      ]),
      /Confirm payment/,
    );
    await db.query("update concept_payrolls set payload=$1 where id=$2", [
      payload,
      id,
    ]);
    await assert.rejects(
      db.query("update concept_payrolls set status='Approved' where id=$1", [
        id,
      ]),
      /Invalid payroll state/,
    );
    await db.query(
      "update concept_payrolls set status='Reviewed' where id=$1",
      [id],
    );
    await db.query(
      "update concept_payrolls set status='Approved' where id=$1",
      [id],
    );
    await assert.rejects(
      db.query("update concept_payrolls set status='Cancelled' where id=$1", [
        id,
      ]),
      /Invalid payroll state/,
    );
    assert.ok(
      (await db.query("select approved_at from concept_payrolls")).rows[0]
        .approved_at,
    );
    await assert.rejects(
      db.query("update concept_payrolls set payload=$1 where id=$2", [
        changed,
        id,
      ]),
      /Reopen before editing/,
    );
    await assert.rejects(
      db.query("update concept_payrolls set status='Draft' where id=$1", [id]),
      /Invalid payroll state/,
    );
    await db.query(
      "update concept_payrolls set status='Exported',change_reason='CSV generated' where id=$1",
      [id],
    );
    await assert.rejects(
      db.query("update concept_payrolls set status='Paid' where id=$1", [id]),
      /Confirm Paid explicitly/,
    );
    await db.query(
      "update concept_payrolls set status='Paid',change_reason='Explicitly confirmed paid' where id=$1",
      [id],
    );
    await db.query(
      "update concept_payrolls set status='Draft',change_reason='Correction requested by administrator' where id=$1",
      [id],
    );
    assert.equal(
      (await db.query("select approved_at from concept_payrolls")).rows[0]
        .approved_at,
      null,
    );
    const badTax = structuredClone(payload);
    badTax.rows[0]["ssn/ein"] = "SYNTHETIC";
    await assert.rejects(
      db.query("update concept_payrolls set payload=$1 where id=$2", [
        badTax,
        id,
      ]),
      /Unknown payroll row/,
    );
    await assert.rejects(
      db.query("insert into concept_defaults values ($1,$2,$3,now())", [
        "worker",
        worker,
        { "ssn/ein": "SYNTHETIC" },
      ]),
      /Unknown defaults/,
    );
    await db.query(
      "insert into concept_defaults(scope,scope_key,terms) values ($1,$2,$3)",
      ["worker", worker, { payRate: 30 }],
    );
    await assert.rejects(
      db.query("delete from concept_audit"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("update concept_audit set reason=$1", ["tampered"]),
      /permission denied/,
    );
    await assert.rejects(
      db.query("delete from concept_payrolls"),
      /permission denied/,
    );
    // Property checks: Postgres numeric and the JS rational engine agree on
    // fractional bill rates over a range of independently rounded components.
    for (let i = 1; i <= 25; i++) {
      const r = {
        ...row,
        regular: i / 4,
        overtime: i / 8,
        payRate: 20 + i / 10,
        billRate: 30 + i / 10,
        otBillRate: 45 + i / 8,
        sourceBilling: null,
        sourceHours: { regular: i / 4, overtime: i / 8, doubleTime: 0 },
      };
      const a = calculateLine(r);
      r.sourceBilling = a.totalBilling / 100;
      await db.query("select concept_private.validate_payroll($1)", [
        {
          rows: [r],
          adjustments: [],
          sourceTotal: a.totalBilling / 100,
          reconciliationReason: "",
        },
      ]);
    }
    const negative = structuredClone(payload);
    negative.rows[0].perDiemOverride = -1;
    await assert.rejects(
      db.query("select concept_private.validate_payroll($1)", [negative]),
      /Invalid per diem/,
    );
    const external = structuredClone(payload);
    Object.assign(external.rows[0], {
      paymentIncluded: false,
      paymentExclusionReason: "Separate employer pays this worker",
      workerId: "",
      payRate: "",
      otMultiplier: "",
      employmentType: "",
      gustoCode: "",
      perDiemType: "",
    });
    await db.query("select concept_private.validate_payroll($1)", [external]);
    external.rows[0].paymentExclusionReason = "";
    await assert.rejects(
      db.query("select concept_private.validate_payroll($1)", [external]),
      /Explain payroll exclusion/,
    );
    const version = (
      await db.query("select version from concept_payrolls where id=$1", [id])
    ).rows[0].version;
    assert.equal(
      (
        await db.query(
          "update concept_payrolls set status='Cancelled' where id=$1 and version=$2 returning id",
          [id, version - 1],
        )
      ).rows.length,
      0,
    );
    await db.query(
      "update concept_payrolls set status='Cancelled',change_reason='Draft discarded by administrator' where id=$1 and version=$2",
      [id, version],
    );
    assert.deepEqual(
      (await db.query("select payload from concept_payrolls where id=$1", [id]))
        .rows[0].payload,
      payload,
    );
    assert.ok(
      (
        await db.query(
          "select * from concept_audit where payroll_id=$1 and new_value->>'status'='Cancelled'",
          [id],
        )
      ).rows.length === 1,
    );
    await assert.rejects(
      db.query(
        "update concept_payrolls set status='Draft',change_reason='Attempted restore' where id=$1",
        [id],
      ),
      /Discarded payroll is immutable/,
    );
    const replacement = crypto.randomUUID();
    await db.query(
      "insert into concept_payrolls(id,week_ending,payload) values ($1,$2,$3)",
      [
        replacement,
        "2026-11-29",
        {
          rows: [],
          adjustments: [],
          sourceTotal: null,
          reconciliationReason: "",
        },
      ],
    );
    await db.query(
      "update concept_payrolls set status='Cancelled' where id=$1",
      [replacement],
    );
    assert.equal(
      (
        await db.query(
          "select * from concept_payrolls where status<>'Cancelled'",
        )
      ).rows.length,
      0,
    );
    await db.exec(
      `select set_config('request.jwt.claim.sub','${outsider}',false);`,
    );
    assert.equal(
      (await db.query("select public.concept_can_access() ok")).rows[0].ok,
      false,
    );
    assert.equal(
      (await db.query("select * from concept_payrolls")).rows.length,
      0,
    );
    assert.equal(
      (await db.query("select * from concept_audit")).rows.length,
      0,
    );
    await assert.rejects(
      db.query(
        "insert into concept_payrolls(id,week_ending,payload) values ($1,$2,$3)",
        [crypto.randomUUID(), "2026-12-06", payload],
      ),
      /administrator|row-level security/,
    );
    await db.exec("reset role;set role anon;");
    await assert.rejects(
      db.query("select * from concept_payrolls"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("select public.concept_can_access()"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

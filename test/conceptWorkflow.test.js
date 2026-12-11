import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  newLine,
  validatePayroll,
  calculateLine,
} from "../src/lib/conceptEngine.js";
import {
  employeeTermsPayload,
  applyEmployeeTerms,
  paymentIssues,
  conceptPaystubGroups,
  matchingConceptPaystub,
} from "../src/lib/conceptWorkflow.js";
const admin = "00000000-0000-0000-0000-000000000001",
  worker = "00000000-0000-0000-0000-000000000002",
  assignment = "00000000-0000-0000-0000-000000000003",
  id = "00000000-0000-0000-0000-000000000004";
function payload() {
  return {
    rows: [
      {
        ...newLine({
          sourceName: "Synthetic Employee",
          project: "QA project",
          regular: 40,
          overtime: 2,
          doubleTime: 0,
          billRate: 45,
          otBillRate: 67.5,
          dtBillRate: "",
          serviceFee: 0,
          billPerDiem: 0,
          sourceBilling: 1935,
        }),
        workerId: worker,
        payRate: 30,
        employmentType: "1099",
        otMultiplier: 1.5,
        perDiemType: "hourly",
        perDiemRate: 10,
        eligibleHours: 42,
        billingConfirmed: true,
        paymentConfirmed: true,
        gustoCode: "",
      },
    ],
    adjustments: [
      { description: "Invoice credit only", amount: -100, confirmed: true },
    ],
    sourceTotal: 1835,
    reconciliationReason: "",
  };
}
test("sequential stages, signed invoice credit and per diem rules", () => {
  const p = payload();
  assert.deepEqual(paymentIssues(p), []);
  assert.ok(validatePayroll(p).some((e) => e.message.includes("Gusto")));
  assert.equal(calculateLine(p.rows[0]).totalPay, 171000);
  const terms = employeeTermsPayload({
    payRate: "32",
    employmentType: "1099",
    otMultiplier: "1.5",
    dtMultiplier: "2",
    perDiemType: "daily",
    perDiemRate: "80",
  });
  const next = applyEmployeeTerms(p.rows[0], terms);
  assert.equal(next.eligibleDays, "");
  assert.equal(next.paymentConfirmed, false);
  assert.equal(p.rows[0].payRate, 30);
  next.eligibleDays = 8;
  assert.ok(
    paymentIssues({ ...p, rows: [next] }).some((e) =>
      e.message.includes("seven"),
    ),
  );
  const bad = structuredClone(p);
  bad.rows[0].eligibleHours = 63;
  assert.ok(paymentIssues(bad).some((e) => e.message.includes("worked")));
  assert.throws(() => employeeTermsPayload({ ...terms, payRate: "0" }));
  const groups = conceptPaystubGroups(p);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].errors, []);
  assert.equal(groups[0].total, 171000);
  const stub = {
    regular_hours: 40,
    overtime_hours: 2,
    hourly_rate: 30,
    per_diem: 420,
    extras: 0,
    deductions: 0,
    net_payment: 1710,
    payment_date: "2099-01-09",
    payment_method: "Direct Deposit",
    project_name: "QA project",
  };
  assert.equal(
    matchingConceptPaystub(
      stub,
      groups[0],
      stub.payment_date,
      stub.payment_method,
      stub.project_name,
    ),
    true,
  );
  assert.equal(
    matchingConceptPaystub(
      { ...stub, per_diem: 0 },
      groups[0],
      stub.payment_date,
      stub.payment_method,
      stub.project_name,
    ),
    false,
  );
  const dt = structuredClone(p);
  dt.rows[0].doubleTime = 1;
  assert.ok(conceptPaystubGroups(dt)[0].errors.some((e) => e.includes("DT")));
});
test("server workflow: rules versioning, approval without Gusto, immutable pay and atomic paystubs", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table admin_permissions(user_id uuid,can_delete_workers boolean,can_access_payroll boolean);create table workers(id uuid primary key,name text);create table cts_jobs(id uuid primary key,level_type text);create table cts_job_candidates(id uuid primary key,worker_id uuid,cts_job_id uuid,payment_type text,candidate_status text,hiring_mode text);
 create function public.can_delete_workers() returns boolean language sql stable as $$select exists(select 1 from public.admin_permissions where user_id=auth.uid() and can_access_payroll)$$;
 create function public.can_access_payroll() returns boolean language sql stable as $$select public.can_delete_workers()$$;
 create function public.current_worker_id() returns uuid language sql stable as $$select null::uuid$$;
 insert into auth.users values('${admin}');insert into workers values('${worker}','Synthetic Employee');insert into admin_permissions values('${admin}',true,true);insert into cts_job_candidates values('${assignment}','${worker}',null,'1099','placed','owned');
 grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;grant select on admin_permissions,workers,cts_job_candidates,cts_jobs to authenticated;`);
    for (const name of [
      "20261105010721_contractor_weekly_paystubs.sql",
      "20261113010606_paystub_manual_project_control_number.sql",
      "20261210010148_concept_payroll_workspace.sql",
      "20261210020401_concept_cancel_draft.sql",
      "20261211032628_concept_weekly_workflow.sql",
    ])
      await db.exec(
        await fs.readFile(
          new URL("../supabase/migrations/" + name, import.meta.url),
          "utf8",
        ),
      );
    await db.exec(
      `set role authenticated;select set_config('request.jwt.claim.sub','${admin}',false)`,
    );
    await db.query(
      "insert into concept_defaults(scope,scope_key,terms) values ($1,$2,$3)",
      ["worker", worker, { payRate: 30, perDiemType: "none" }],
    );
    assert.equal(
      (
        await db.query(
          "update concept_defaults set terms=$1 where scope_key=$2 and version=1 returning version",
          [{ payRate: 32 }, worker],
        )
      ).rows[0].version,
      2,
    );
    assert.equal(
      (
        await db.query(
          "update concept_defaults set terms=$1 where scope_key=$2 and version=1 returning version",
          [{ payRate: 33 }, worker],
        )
      ).rows.length,
      0,
    );
    await assert.rejects(
      db.query("update concept_defaults set terms=$1", [
        { perDiemType: "guess" },
      ]),
      /Invalid per diem/,
    );
    const p = payload();
    await db.query(
      "insert into concept_payrolls(id,week_ending,payload) values ($1,$2,$3)",
      [id, "2099-01-04", p],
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
      db.query("update concept_payrolls set status='Exported' where id=$1", [
        id,
      ]),
      /Missing Gusto/,
    );
    const changed = structuredClone(p);
    changed.rows[0].payRate = 31;
    await assert.rejects(
      db.query("update concept_payrolls set payload=$1 where id=$2", [
        changed,
        id,
      ]),
      /Reopen/,
    );
    p.rows[0].gustoCode = "QA-ONLY";
    await db.query("update concept_payrolls set payload=$1 where id=$2", [
      p,
      id,
    ]);
    await db.query(
      "update concept_payrolls set status='Exported' where id=$1",
      [id],
    );
    const version = (
      await db.query("select version from concept_payrolls where id=$1", [id])
    ).rows[0].version;
    const review = [
      { workerId: worker, assignmentId: assignment, projectName: "QA project" },
    ];
    const call = (
      v = version,
      date = "2099-01-09",
      reason = "",
      items = review,
    ) =>
      db.query("select * from concept_finalize_paystubs($1,$2,$3,$4,$5,$6)", [
        id,
        v,
        date,
        "Direct Deposit",
        items,
        reason,
      ]);
    await assert.rejects(call(version - 1), /changed/);
    await assert.rejects(call(version, "2099-01-09", "", []), /Review every/);
    const first = (await call()).rows[0];
    assert.equal(Number(first.net_payment), 1710);
    assert.equal(first.project_name, "QA project");
    assert.equal(first.revision, 1);
    const again = (await call()).rows[0];
    assert.equal(again.id, first.id);
    assert.equal(
      (await db.query("select count(*)::int n from contractor_paystubs"))
        .rows[0].n,
      1,
    );
    await assert.rejects(call(version, "2099-01-10"), /Explicit correction/);
    const correction = (
      await call(version, "2099-01-10", "QA corrected payment date")
    ).rows[0];
    assert.equal(correction.revision, 2);
    assert.equal(correction.supersedes_id, first.id);
    await db.exec(
      "select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000099',false)",
    );
    await assert.rejects(call(), /administrator/);
  } finally {
    await db.close();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
test("finance notes preserve ledger, audit changes, restore deletes, and keep two-person access", async () => {
  const db = new PGlite(),
    one = "00000000-0000-0000-0000-000000000001",
    two = "00000000-0000-0000-0000-000000000002",
    outsider = "00000000-0000-0000-0000-000000000003";
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;insert into auth.users values('${one}'),('${two}'),('${outsider}');`,
    );
    await db.exec(
      await fs.readFile(
        new URL(
          "../supabase/migrations/20261211023935_finance_workspace.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await db.exec(
      `insert into finance_private.allowed_users values('${one}'),('${two}');insert into finance_entries(kind,reference_date,description,amount,payroll_cost) values('invoice','2026-12-06','Synthetic invoice',1000,700);insert into finance_expenses(reference_date,description,amount) values('2026-12-04','Synthetic expense',50);insert into finance_annotations(reference_date,description,kind,amount,source_ref) values('2026-12-06','Original imported observation','included_adjustment',123,'synthetic-original');`,
    );
    await db.exec(
      await fs.readFile(
        new URL(
          "../supabase/migrations/20261211115951_finance_manage_notes.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await db.exec(
      `set role authenticated;select set_config('request.jwt.claim.sub','${one}',false);`,
    );
    const snapshot = () => db.query("select finance_snapshot() snapshot");
    const before = (await snapshot()).rows[0].snapshot;
    const saved = (
      await db.query(
        "insert into finance_annotations(reference_date,description,kind,amount) values('2026-12-06','Synthetic informational note','note',456) returning *",
      )
    ).rows[0];
    assert.equal(saved.version, 1);
    assert.equal(saved.created_by, one);
    const changed = await db.query(
      "update finance_annotations set voided=true where id=$1 and version=1 returning *",
      [saved.id],
    );
    assert.equal(changed.rows[0].version, 2);
    assert.equal(
      (
        await db.query(
          "update finance_annotations set description=$1 where id=$2 and version=1 returning id",
          ["Stale change", saved.id],
        )
      ).rows.length,
      0,
    );
    await db.exec(`select set_config('request.jwt.claim.sub','${two}',false)`);
    const restored = (
      await db.query(
        "update finance_annotations set voided=false where id=$1 and version=2 returning *",
        [saved.id],
      )
    ).rows[0];
    assert.equal(restored.updated_by, two);
    assert.equal(restored.version, 3);
    const after = (await snapshot()).rows[0].snapshot;
    assert.deepEqual(after.entries, before.entries);
    assert.deepEqual(after.expenses, before.expenses);
    assert.equal(
      after.annotations.find((n) => n.source_ref === "synthetic-original")
        .description,
      "Original imported observation",
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from finance_changes where record_table=$1",
          ["finance_annotations"],
        )
      ).rows[0].n,
      3,
    );
    await assert.rejects(
      db.query("delete from finance_annotations where id=$1", [saved.id]),
      /permission denied/,
    );
    await db.exec(
      `select set_config('request.jwt.claim.sub','${outsider}',false)`,
    );
    assert.equal(
      (await db.query("select * from finance_annotations")).rows.length,
      0,
    );
    await assert.rejects(
      db.query(
        "insert into finance_annotations(reference_date,description,kind) values('2026-12-06','Forbidden','note')",
      ),
      /row-level security/,
    );
    await assert.rejects(snapshot(), /no autorizado/);
    await db.exec("reset role;set role anon");
    await assert.rejects(
      db.query("select * from finance_annotations"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

// Loopback QA only. Synthetic identities and payroll; no connection to live Auth.
import http from "node:http";
import crypto from "node:crypto";
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const admin = {
  id: uuid(1),
  email: "concept@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
};
const workers = [{ id: uuid(2), name: "Example Worker" }],
  assignments = [
    {
      id: uuid(3),
      worker_id: uuid(2),
      cts_job_id: uuid(5),
      payment_type: "1099",
      rate_snapshot: 30,
      per_diem_snapshot: "NO",
      candidate_status: "placed",
      job: { level_type: "QA project" },
    },
  ];
const drafts = [],
  defaults = [],
  aliases = [],
  audit = [],
  stubs = [];
const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "http://127.0.0.1:4190");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS");
  const send = (value, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  let raw = "";
  for await (const part of req) raw += part;
  const body = raw ? JSON.parse(raw) : {};
  const url = new URL(req.url, "http://127.0.0.1:4191"),
    name = url.pathname.split("/").at(-1),
    eq = (k) => url.searchParams.get(k)?.replace("eq.", ""),
    single = () => String(req.headers.accept).includes("object");
  if (name === "token") {
    const now = Math.floor(Date.now() / 1000);
    return send({
      access_token:
        "e30." +
        Buffer.from(
          JSON.stringify({
            sub: admin.id,
            email: admin.email,
            aud: "authenticated",
            role: "authenticated",
            iat: now,
            exp: now + 3600,
          }),
        ).toString("base64url") +
        ".synthetic",
      refresh_token: "synthetic",
      token_type: "bearer",
      expires_in: 3600,
      user: admin,
    });
  }
  if (name === "user") return send(admin);
  if (name === "logout") return send({});
  if (name === "admin_permissions")
    return send({
      user_id: admin.id,
      can_edit_workers: true,
      can_delete_workers: true,
      can_access_payroll: true,
    });
  if (name === "client_users") return send(null);
  if (["concept_can_access", "finance_can_access"].includes(name))
    return send(true);
  if (name === "workers") return send(workers);
  if (name === "cts_job_candidates") return send(assignments);
  if (name === "concept_audit") return send(audit);
  if (name === "contractor_paystubs") return send(stubs);
  if (name === "concept_finalize_paystubs") {
    const doc = drafts.find((d) => d.id === body.p_payroll_id);
    if (!doc || doc.version !== body.p_version)
      return send({ message: "Reload payroll" }, 409);
    for (const item of body.p_review) {
      const rows = doc.payload.rows.filter((r) => r.workerId === item.workerId),
        r = rows[0];
      const pd =
        r.perDiemType === "hourly"
          ? Number(r.eligibleHours) * Number(r.perDiemRate)
          : r.perDiemType === "daily"
            ? Number(r.eligibleDays) * Number(r.perDiemRate)
            : 0;
      if (!stubs.some((s) => s.worker_id === r.workerId))
        stubs.push({
          id: crypto.randomUUID(),
          assignment_id: item.assignmentId,
          worker_id: r.workerId,
          worker_name: "Example Worker",
          project_name: item.projectName,
          period_start: new Date(
            new Date(doc.week_ending + "T12:00:00Z").getTime() - 6 * 86400000,
          )
            .toISOString()
            .slice(0, 10),
          period_end: doc.week_ending,
          payment_date: body.p_payment_date,
          statement_number: "QA-ONLY-01",
          regular_hours: Number(r.regular),
          overtime_hours: Number(r.overtime),
          hourly_rate: Number(r.payRate),
          per_diem: pd,
          extras: Number(r.extras),
          deductions: 0,
          net_payment:
            Number(r.regular) * Number(r.payRate) +
            Number(r.overtime) * Number(r.payRate) * 1.5 +
            pd +
            Number(r.extras),
          payment_method: body.p_method,
          notes: "Synthetic QA only",
          revision: 1,
          finalized_at: new Date().toISOString(),
          template_version: 1,
        });
    }
    return send(stubs);
  }
  const list =
    name === "concept_payrolls"
      ? drafts
      : name === "concept_defaults"
        ? defaults
        : name === "concept_aliases"
          ? aliases
          : null;
  if (list) {
    if (name === "concept_aliases" && req.method === "POST") {
      for (const r of Array.isArray(body) ? body : [body]) {
        const old = list.find((a) => a.source_key === r.source_key);
        if (old) Object.assign(old, r);
        else list.push(r);
      }
      return send(null);
    }
    const found = list.find((r) =>
      name === "concept_defaults"
        ? r.scope === eq("scope") && r.scope_key === eq("scope_key")
        : r.id === eq("id"),
    );
    if (req.method === "POST") {
      const row = { ...body, version: 1 };
      list.push(row);
      return send(row, 201);
    }
    if (req.method === "PATCH") {
      if (!found || found.version !== Number(eq("version"))) return send(null);
      Object.assign(found, body, { version: found.version + 1 });
      return send(found);
    }
    return send(
      single()
        ? found || null
        : name === "concept_payrolls"
          ? list.filter((r) => r.status !== "Cancelled")
          : list,
    );
  }
  return send([]);
});
server.listen(4191, "127.0.0.1", () =>
  console.log("Concept synthetic QA API http://127.0.0.1:4191"),
);

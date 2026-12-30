// Keep PostgREST filter syntax out of user-entered text.
export function searchTerm(text) {
  return text
    .replace(/[^\p{L}\p{N} @.'+/-]/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 90);
}
export function lookupDate(term) {
  const us = term.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const iso = us
    ? us[3] + "-" + us[1].padStart(2, "0") + "-" + us[2].padStart(2, "0")
    : term;
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) &&
    !isNaN(Date.parse(iso)) &&
    new Date(iso).toISOString().startsWith(iso)
    ? iso
    : null;
}
export async function operationsSearch(db, text, payroll, signal) {
  const q = searchTerm(text);
  if (q.length < 2) return [];
  const date = lookupDate(q);
  const specs = [
    [
      "Candidates",
      "workers",
      "id,name,email,phone",
      ["name", "email", "phone"],
      (r) => [
        r.name,
        r.email || r.phone,
        "/admin/workers/" + r.id + "/details",
      ],
    ],
    [
      "Projects",
      "cts_jobs",
      "id,level_type,city,state,job_code",
      ["level_type", "city", "state", "job_code"],
      (r) => [
        r.level_type,
        [r.job_code, r.city, r.state].filter(Boolean).join(" · "),
        "/cts-jobs/" + r.id,
      ],
    ],
    [
      "Invoices",
      "invoices",
      "id,invoice_number,client_name,invoice_date,status,cts_weekly_reports(id)",
      ["invoice_number", "client_name"],
      (r) => {
        const ref = r.cts_weekly_reports;
        const report = Array.isArray(ref) ? ref[0] : ref;
        return [
          r.invoice_number,
          [r.client_name, r.invoice_date, r.status].filter(Boolean).join(" · "),
          report?.id
            ? "/invoice/cts-weekly?report=" + report.id
            : "/invoice?invoice=" + r.id,
        ];
      },
      "invoice_date",
    ],
  ];
  if (payroll)
    specs.push([
      "Paystubs",
      "contractor_paystub_history",
      "id,worker_name,statement_number,period_end,project_name",
      ["worker_name", "statement_number", "project_name"],
      (r) => [
        r.worker_name,
        [r.statement_number, r.period_end, r.project_name].join(" · "),
      ],
      "period_end",
    ]);
  return Promise.all(
    specs.map(async ([label, table, select, fields, map, order]) => {
      const filters = fields.map((f) => f + '.ilike."%' + q + '%"');
      if (date && order) filters.push(order + ".eq." + date);
      let req = db.from(table).select(select).or(filters.join(","));
      if (label === "Paystubs") req = req.eq("is_current", true);
      const { data, error } = await req
        .order(order || fields[0], { ascending: !order })
        .limit(8)
        .abortSignal(signal);
      return {
        label,
        error: !!error,
        rows: (data || []).map((r) => {
          const [title, detail, path] = map(r);
          return { id: r.id, title, detail, path };
        }),
      };
    }),
  );
}

import { calculateLine } from "./conceptEngine.js";
export function candidateHistory({
  notes = [],
  projects = [],
  documents = [],
  payments = [],
  audit = [],
  w2 = [],
}) {
  const items = [];
  const add = (group, date, title, text, stub) => {
    if (date) items.push({ group, date, title, text, stub });
  };
  for (const n of notes) {
    const channel = n.note?.match(
      /^\[(Call|Email|SMS|WhatsApp|Meeting)\] /,
    )?.[1];
    add(
      "Contacts",
      n.created_at,
      channel || "Recruiter note",
      channel ? n.note.slice(channel.length + 3) : n.note,
    );
  }

  for (const p of projects) {
    const title = p.job?.level_type || "CTS project";
    add(
      "Projects",
      p.created_at,
      title,
      "Added to project · Current status " + p.candidate_status,
    );
    if (p.placed_at)
      add("Projects", p.placed_at, title, "Placed · " + (p.hiring_mode || ""));
  }
  for (const d of documents)
    add(
      "Documents",
      d.uploaded_at,
      "Uploaded",
      d.document_name || d.document_type?.replaceAll("_", " "),
    );
  for (const a of audit) {
    if (a.entity_type === "document_reminder" && a.action === "insert")
      add(
        "Contacts",
        a.created_at,
        "Document reminder sent",
        a.after_data?.reminder_kind,
      );
    const before = a.before_data || {},
      after = a.after_data || {};
    for (const field of [
      "rate",
      "rate_snapshot",
      "per_diem",
      "per_diem_snapshot",
    ]) {
      if (a.action === "update" && a.changed_fields?.includes(field)) {
        const title = field.startsWith("rate") ? "Rate" : "Per diem";
        const values =
          field in before || field in after
            ? (before[field] ?? "—") + " → " + (after[field] ?? "—")
            : "Values unavailable";
        add("Rates", a.created_at, title + " updated", values);
      }
    }
    if (a.entity_type === "candidate_document" && a.action === "delete")
      add("Documents", a.created_at, "Removed", before.document_type);
    if (
      a.entity_type === "job_placement" &&
      a.action === "update" &&
      a.changed_fields?.includes("candidate_status") &&
      after.candidate_status !== "placed"
    )
      add(
        "Projects",
        a.created_at,
        "Placement status",
        (before.candidate_status || "—") +
          " → " +
          (after.candidate_status || "—"),
      );
  }
  const priorRates = new Map();
  for (const { week, line } of [...w2].sort((a, b) =>
    a.week.localeCompare(b.week),
  )) {
    const { totalPay } = calculateLine(line);
    const rate = Number(line.payRate),
      prior = priorRates.get(line.project);
    if (prior != null && prior !== rate)
      add(
        "Rates",
        week,
        "W2 rate · " + line.project,
        "$" + prior + " → $" + rate + "/hr",
      );
    priorRates.set(line.project, rate);
    add(
      "Payments",
      week,
      "W2 gross · Week ending " + week,
      [
        line.project,
        totalPay == null
          ? "Pending"
          : (totalPay / 100).toLocaleString("en-US", {
              style: "currency",
              currency: "USD",
            }),
        "$" + rate + "/hr",
      ].join(" · "),
    );
  }
  const last = new Map();
  for (const p of [...payments].sort((a, b) =>
    a.period_end.localeCompare(b.period_end),
  )) {
    const rate = Number(p.hourly_rate),
      prior = last.get(p.assignment_id);
    if (p.assignment_id && prior != null && rate !== prior)
      add(
        "Rates",
        p.period_end,
        "1099 rate · " + p.project_name,
        "$" + prior + " → $" + rate + "/hr",
      );
    last.set(p.assignment_id, rate);
    add(
      "Payments",
      p.payment_date || p.finalized_at,
      "1099 · Week ending " + p.period_end,
      [
        p.project_name,
        Number(p.net_payment).toLocaleString("en-US", {
          style: "currency",
          currency: "USD",
        }),
        "$" + rate + "/hr",
        p.payment_method,
      ]
        .filter(Boolean)
        .join(" · "),
      p.id,
    );
  }
  return items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

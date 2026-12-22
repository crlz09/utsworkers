import { supabase } from "./supabase";
import { nameKey, conceptMatchingWorkers, CONCEPT_MATCH_STATUSES } from "./conceptImport.js";

const unwrap = (result) => {
  if (result.error) throw result.error;
  return result.data;
};
export async function conceptAccess() {
  return unwrap(await supabase.rpc("concept_can_access"));
}
export async function loadConceptDirectory() {
  const results = await Promise.all([
    supabase.from("workers").select("id,name").order("name"),
    supabase
      .from("cts_job_candidates")
      .select(
        "id,worker_id,cts_job_id,payment_type,rate_snapshot,per_diem_snapshot,candidate_status,job:cts_jobs!cts_job_id(level_type)",
      )
      .eq("hiring_mode", "owned")
      .eq("candidate_status", "placed"),
    supabase.from("cts_job_candidates")
      .select("worker_id,candidate_status")
      .in("candidate_status", CONCEPT_MATCH_STATUSES),
    supabase.from("concept_aliases").select("source_key,worker_id"),
    supabase.from("concept_defaults").select("scope,scope_key,terms,version"),
    supabase
      .from("concept_payrolls")
      .select("id,week_ending,status,version,updated_at")
      .neq("status", "Cancelled")
      .order("week_ending", { ascending: false }),
  ]);
  const [workers, assignments, matchingAssignments, aliases, defaults, history] =
    results.map(unwrap);
  return { workers, matchingWorkers: conceptMatchingWorkers(workers, matchingAssignments), assignments, aliases, defaults, history };
}
export function fromRecord(record) {
  return {
    ...record.payload,
    id: record.id,
    weekEnding: record.week_ending,
    status: record.status,
    version: record.version,
  };
}
export async function loadConceptPayroll(id) {
  return fromRecord(
    unwrap(
      await supabase
        .from("concept_payrolls")
        .select("*")
        .eq("id", id)
        .neq("status", "Cancelled")
        .single(),
    ),
  );
}
export async function saveConceptPayroll(doc, version, reason = "") {
  const payload = {
    rows: doc.rows,
    ...(doc.ctsStage ? {ctsStage:doc.ctsStage,ctsVersion:doc.ctsVersion} : {}),
    ...(doc.ctsInvoiceSource ? { ctsInvoiceSource: doc.ctsInvoiceSource } : {}),
    removedRows: doc.removedRows || [],
    adjustments: doc.adjustments,
    sourceTotal: doc.sourceTotal,
    reconciliationReason: doc.reconciliationReason || "",
  };
  const values = {
    id: doc.id,
    week_ending: doc.weekEnding,
    status: doc.status,
    payload,
    change_reason: reason,
  };
  if (version == null)
    return fromRecord(
      unwrap(
        await supabase
          .from("concept_payrolls")
          .insert(values)
          .select()
          .single(),
      ),
    );
  const result = await supabase
    .from("concept_payrolls")
    .update(values)
    .eq("id", doc.id)
    .eq("version", version)
    .select()
    .maybeSingle();
  const data = unwrap(result);
  if (!data)
    throw new Error(
      "This payroll changed in another session. Reload the saved payroll before continuing.",
    );
  return fromRecord(data);
}
export async function rememberAlias(name, workerId) {
  unwrap(
    await supabase
      .from("concept_aliases")
      .upsert(
        { source_key: nameKey(name), worker_id: workerId },
        { onConflict: "source_key" },
      ),
  );
}
export async function rememberConfirmedAliases(records) {
  const unique = [...new Map(records.map((r) => [r.source_key, r])).values()];
  if (unique.length)
    unwrap(
      await supabase
        .from("concept_aliases")
        .upsert(unique, { onConflict: "source_key" }),
    );
}
export async function discardConceptPayroll(id, version) {
  const data = unwrap(
    await supabase
      .from("concept_payrolls")
      .update({
        status: "Cancelled",
        change_reason: "Draft discarded by administrator",
      })
      .eq("id", id)
      .eq("version", version)
      .eq("status", "Draft")
      .select("id")
      .maybeSingle(),
  );
  if (!data)
    throw new Error(
      "This draft changed in another session. Reload the saved payroll before discarding it.",
    );
}
export async function rememberGustoLink(code, workerId) {
  unwrap(
    await supabase
      .from("concept_aliases")
      .upsert(
        { source_key: `gusto:${code}`, worker_id: workerId },
        { onConflict: "source_key" },
      ),
  );
}
export async function rememberGustoLinks(rows) {
  const records = [
    ...new Map(
      rows
        .filter(
          (r) =>
            r.paymentIncluded !== false &&
            r.employmentType === "1099" &&
            r.gustoCode &&
            r.workerId,
        )
        .map((r) => [
          r.gustoCode,
          { source_key: `gusto:${r.gustoCode}`, worker_id: r.workerId },
        ]),
    ).values(),
  ];
  if (records.length)
    unwrap(
      await supabase
        .from("concept_aliases")
        .upsert(records, { onConflict: "source_key" }),
    );
}
export async function saveDefaults(scope, key, terms, version = null) {
  const query =
    version == null
      ? supabase
          .from("concept_defaults")
          .insert({ scope, scope_key: key, terms })
      : supabase
          .from("concept_defaults")
          .update({ terms })
          .eq("scope", scope)
          .eq("scope_key", key)
          .eq("version", version);
  const data = unwrap(await query.select().maybeSingle());
  if (!data)
    throw new Error(
      "Estas reglas cambiaron en otra sesión. Actualiza los empleados antes de guardar.",
    );
  return data;
}
export async function payrollAudit(id) {
  return unwrap(
    await supabase
      .from("concept_audit")
      .select("id,actor,created_at,action,old_value,new_value,reason")
      .eq("payroll_id", id)
      .order("created_at", { ascending: false }),
  );
}

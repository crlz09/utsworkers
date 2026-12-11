import { supabase } from "./supabase";
import { PAYSTUB_FIELDS } from "./contractorPaystub.js";
import { conceptPeriodStart } from "./conceptWorkflow.js";
export async function conceptExistingPaystubs(doc) {
  const ids = [
    ...new Set(
      doc.rows
        .filter(
          (r) =>
            r.paymentIncluded !== false &&
            r.employmentType === "1099" &&
            r.workerId,
        )
        .map((r) => r.workerId),
    ),
  ];
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from("contractor_paystubs")
    .select(PAYSTUB_FIELDS)
    .in("worker_id", ids)
    .eq("period_start", conceptPeriodStart(doc.weekEnding))
    .order("revision", { ascending: false })
    .limit(1000);
  if (error) throw error;
  if (data.length === 1000)
    throw new Error(
      "El historial de esta semana excede el límite de revisión. Filtra las revisiones antes de continuar.",
    );
  const latest = new Map();
  for (const r of data)
    if (!latest.has(r.worker_id)) latest.set(r.worker_id, r);
  return [...latest.values()];
}
export async function finalizeConceptPaystubs(
  doc,
  paymentDate,
  method,
  review,
  reason,
) {
  const { data, error } = await supabase.rpc("concept_finalize_paystubs", {
    p_payroll_id: doc.id,
    p_version: doc.version,
    p_payment_date: paymentDate,
    p_method: method,
    p_review: review,
    p_correction_reason: reason || "",
  });
  if (error) throw error;
  return data;
}

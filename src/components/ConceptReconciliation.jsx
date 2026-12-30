import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { productCents } from "../lib/conceptEngine";

function SavedInvoice({ doc, usd }) {
  const [record, setRecord] = useState(null);
  useEffect(() => {
    let active = true;
    supabase
      .from("cts_weekly_reports")
      .select("id,invoice:invoices(invoice_number,total)")
      .eq("week_ending", doc.weekEnding)
      .maybeSingle()
      .then((result) => {
        if (active) setRecord(result);
      });
    return () => {
      active = false;
    };
  }, [doc.weekEnding]);
  if (!record) return <p>Consultando factura semanal…</p>;
  if (record.error) return <p>No se pudo verificar la factura guardada.</p>;
  const invoice = record.data?.invoice;
  if (invoice?.total == null) return <p>Sin factura semanal emitida.</p>;
  const amount = productCents(invoice.total);
  return (
    <p>
      <a
        href={"/invoice/cts-weekly?report=" + record.data.id}
        target="_blank"
        rel="noreferrer"
      >
        Factura guardada {invoice.invoice_number}
      </a>{" "}
      · {usd(amount)} · Diferencia con CTS{" "}
      {usd(
        doc.sourceTotal == null ? null : amount - productCents(doc.sourceTotal),
      )}
    </p>
  );
}

export default function ConceptReconciliation({ doc, report, usd, onEdit }) {
  const { lines, totals, delta, complete, reviewCount } = report;
  const pending = doc.adjustments.filter((a) => !a.confirmed);
  const rowDelta =
    delta !== null && lines.every((l) => l.row.sourceBilling != null)
      ? lines.reduce(
          (sum, l) =>
            sum + l.amounts.totalBilling - productCents(l.row.sourceBilling),
          0,
        )
      : null;
  return (
    <details className="reconcile-panel">
      <summary>
        Conciliación CTS vs. UTS · {reviewCount}{" "}
        {reviewCount === 1 ? "fila" : "filas"} por revisar · Diferencia
        calculada vs. CTS {usd(delta)}
      </summary>
      <p>
        CTS original{" "}
        {usd(doc.sourceTotal == null ? null : productCents(doc.sourceTotal))} ·
        Facturación calculada en Concept{" "}
        {usd(complete ? totals.totalBilling : null)} · Nómina base UTS{" "}
        {usd(totals.incomplete ? null : totals.totalPay)}
      </p>
      <SavedInvoice key={doc.weekEnding} doc={doc} usd={usd} />
      <p>
        La diferencia compara la facturación calculada con el reporte original.
        El pago UTS usa tarifas propias y excluye las filas de solo facturación.
        Las alertas de reglas son informativas.
      </p>
      {doc.ctsStage === "parcial" && (
        <p>Reporte parcial. Falta conciliar el CTS final.</p>
      )}
      {pending.map((a, i) => (
        <p key={i}>
          Ajuste CTS sin confirmar · {a.description} · ${a.amount}
        </p>
      ))}
      {delta !== null && delta !== 0 && (
        <p>
          {rowDelta != null && (
            <>
              Diferencia en filas {usd(rowDelta)} · Fuera de las filas{" "}
              {usd(delta - rowDelta)}.{" "}
            </>
          )}
          Revisa los ajustes y el total del archivo en la etapa CTS.{" "}
          {doc.reconciliationReason}
        </p>
      )}
      <div className="concept-table-scroll">
        <table>
          <thead>
            <tr>
              {[
                "Empleado / proyecto",
                "Horas CTS → UTS (REG / OT / DT)",
                "CTS original",
                "Facturación",
                "Δ factura",
                "Tarifa UTS",
                "Per diem UTS",
                "Extras − descuentos",
                "Pago UTS",
                "Detalle",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(({ row: r, amounts: a, flags, errors, review }) => {
              const source =
                r.sourceBilling == null ? null : productCents(r.sourceBilling);
              const hours = (v) =>
                ["regular", "overtime", "doubleTime"]
                  .map((k) => v[k] || 0)
                  .join(" / ");
              return (
                <tr key={r.id} data-review={review}>
                  <td data-label="Empleado / proyecto">
                    <button onClick={() => onEdit(r.id)}>{r.sourceName}</button>
                    <small>{r.project}</small>
                  </td>
                  <td data-label="REG / OT / DT">
                    {r.ctsPending ? "Pendiente" : hours(r.sourceHours || r)} →{" "}
                    {r.paymentIncluded === false ? "Solo factura" : hours(r)}
                  </td>
                  <td data-label="CTS original">{usd(source)}</td>
                  <td data-label="Facturación">
                    <details className="reconcile-formula">
                      <summary>{usd(a.totalBilling)}</summary>
                      <div>
                        REG {usd(a.regularBilling)} · OT{" "}
                        {usd(a.overtimeBilling)} · DT {usd(a.doubleTimeBilling)}
                        <br />
                        Fee {usd(a.serviceFee)} · Per diem {usd(a.billPerDiem)}{" "}
                        · Ajuste {usd(a.billAdjustment)}
                      </div>
                    </details>
                  </td>
                  <td data-label="Δ factura">
                    {usd(
                      source == null || a.totalBilling == null
                        ? null
                        : a.totalBilling - source,
                    )}
                  </td>
                  <td data-label="Tarifa UTS">
                    {r.paymentIncluded === false || !r.payRate
                      ? "—"
                      : "$" + r.payRate + "/h"}
                  </td>
                  <td data-label="Per diem UTS">{usd(a.perDiem)}</td>
                  <td data-label="Extras − descuentos">
                    {usd(
                      a.extras == null || a.deductions == null
                        ? null
                        : a.extras - a.deductions,
                    )}
                  </td>
                  <td data-label="Pago UTS">{usd(a.totalPay)}</td>
                  <td data-label="Detalle" className="reconcile-detail">
                    {[
                      ...flags,
                      ...errors,
                      r.paymentExclusionReason,
                      r.hoursReason,
                      r.billingReason,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Sin alertas"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}

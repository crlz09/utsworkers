import { reviewLine } from "../lib/conceptReconciliation";
import { useState } from "react";
import { CheckCircle2, Upload } from "lucide-react";
import { productCents, summary } from "../lib/conceptEngine";
const usd = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n / 100,
  );
export default function ConceptCtsStage({
  doc,
  directory,
  busy,
  onImport, importStage, onStage,
  onChange,
  onEdit,
  onReason,
  onConfirm,
}) {
  const [confirmed, setConfirmed] = useState(false),
    totals = summary(doc.rows, doc.adjustments),
    locked = doc.status !== "Draft";
  const blocked=doc.ctsStage==="parcial" || doc.rows.some(r=>r.ctsConflict);
  const unresolved = doc.rows.filter(
    (r) => r.paymentIncluded !== false && !r.workerId,
  ).length;
  const mismatch =
    doc.sourceTotal != null &&
    totals.totalBilling !== productCents(doc.sourceTotal);
  return (
    <section className="concept-card">
      <div className="concept-section-title">
        <div>
          <p className="concept-kicker">ETAPA 1</p>
          <h2>Reporte CTS · Week Ending {doc.weekEnding}</h2>
          <p className="concept-muted">
            Carga el reporte original de horas de CTS. Confirma las horas y las
            coincidencias con los empleados de UTS.
          </p>
        </div>
        {!locked && <label>Archivo a importar
          <select value={importStage} disabled={busy} onChange={e=>onStage(e.target.value)}>
            <option value="parcial">Parcial</option><option value="final">Final</option><option value="revisado">Revisado</option>
          </select>
        </label>}
        <button
          disabled={busy || locked}
          onClick={onImport}
        >
          <Upload size={17} />
          {doc.rows.length?"Actualizar CTS":"Cargar reporte CTS"}
        </button>
      </div>
      {!doc.rows.length ? (
        <div className="concept-upload-empty">
          <Upload size={34} />
          <h3>Comienza con el reporte de horas</h3>
          <p>
            Excel o CSV original de CTS, con el mismo Week Ending de esta
            nómina.
          </p>
          <button
            className="concept-primary"
            disabled={busy || locked}
            onClick={onImport}
          >
            Seleccionar archivo CTS
          </button>
        </div>
      ) : (
        <>
          <div className="concept-metrics concept-compact-metrics">
            <div>
              <small>Registros CTS</small>
              <strong>{doc.rows.length}</strong>
            </div>
            <div>
              <small>Horas REG</small>
              <strong>
                {doc.rows.reduce(
                  (n, r) => n + Number(r.sourceHours.regular),
                  0,
                )}
              </strong>
            </div>
            <div>
              <small>Horas OT</small>
              <strong>
                {doc.rows.reduce(
                  (n, r) => n + Number(r.sourceHours.overtime),
                  0,
                )}
              </strong>
            </div>
            <div>
              <small>Factura CTS</small>
              <strong>{usd(productCents(doc.sourceTotal ?? 0))}</strong>
            </div>
          </div>
          {!!unresolved && (
            <p className="concept-alert">
              {unresolved} empleados requieren una coincidencia confirmada.
            </p>
          )}
          <div className="concept-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Nombre en CTS</th>
                  <th>Proyecto</th>
                  <th>REG</th>
                  <th>OT</th>
                  <th>Empleado UTS</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {doc.rows.map((r) => (
                  <tr key={r.id} data-review={reviewLine(r).length > 0 || (r.paymentIncluded !== false && !r.workerId)}>
                    <td>
                      <strong>{r.sourceName}</strong>
                      {reviewLine(r).map(reason=><small className="review-label" key={reason}>{reason}</small>)}
                      {r.paymentIncluded === false && (
                        <small>Solo facturación · excluido del pago</small>
                      )}
                    </td>
                    <td>{r.project}</td>
                    {["regular","overtime"].map(k=><td key={k}>
                      {r.ctsPending?"Pendiente":r.sourceHours[k]}
                      {(r.ctsPending||r.ctsConflict) && <label>UTS {k==="regular"?"REG":"OT"}
                        <input type="number" min="0" step="0.01" style={{width:90}} disabled={locked||busy||r.ctsConflict}
                          value={r.utsEntered?r[k]:""} onChange={e=>onChange(r.id,k,e.target.value)}/>
                      </label>}
                      {k==="regular"&&r.ctsConflict&&<button disabled={locked||busy} onClick={()=>onChange(r.id,"acceptCts",true)}>Aceptar CTS</button>}
                    </td>)}
                    <td>
                      <select
                        aria-label={`Empleado UTS para ${r.sourceName}`}
                        value={r.workerId}
                        disabled={busy || locked}
                        onChange={(e) => {
                          onChange(r.id, "workerId", e.target.value);
                          setConfirmed(false);
                        }}
                      >
                        <option value="">Confirmar empleado…</option>
                        {r.workerId && !directory.matchingWorkers?.some((w) => w.id === r.workerId) && (
                          <option value={r.workerId} disabled hidden>{directory.workers.find((w) => w.id === r.workerId)?.name || r.sourceName} · coincidencia guardada</option>
                        )}
                        {(directory.matchingWorkers || []).map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <button onClick={() => onEdit(r.id)}>Revisar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="concept-source-detail">
            <summary>Facturación y ajustes del reporte CTS</summary>
            <p className="concept-muted">
              Estos cargos pertenecen a la factura. No se convierten
              automáticamente en pagos, per diem ni deducciones del trabajador.
            </p>
            {doc.adjustments.map((a, i) => (
              <div className="concept-adjustment" key={i}>
                <span>{a.description}</span>
                <strong>{usd(productCents(a.amount))}</strong>
                <span
                  className={
                    a.confirmed ? "concept-status-ok" : "concept-muted"
                  }
                >
                  {a.confirmed ? "Revisado" : "Pendiente de confirmar"}
                </span>
              </div>
            ))}
            <p>
              Total calculado de la factura:{" "}
              <strong>{usd(totals.totalBilling)}</strong>
            </p>
            {mismatch && (
              <p className="concept-alert">
                El total no coincide con CTS. Explica la conciliación antes de
                continuar.
              </p>
            )}
            <label>
              Motivo de conciliación de la factura
              <textarea
                value={doc.reconciliationReason || ""}
                disabled={busy || locked}
                onChange={(e) => {
                  onReason(e.target.value);
                  setConfirmed(false);
                }}
              />
            </label>
          </details>
          {!locked && (
            <label className="concept-check concept-review-check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              Revisé el Week Ending, las horas, las coincidencias de empleados y
              los cargos de facturación CTS, incluidos los ajustes anteriores.
            </label>
          )}
          <div className="concept-actions concept-stage-actions">
            <button
              className="concept-primary"
              disabled={
                busy ||
                (!blocked && !locked &&
                  (!confirmed ||
                    unresolved > 0 ||
                    (mismatch && !doc.reconciliationReason?.trim())))
              }
              onClick={() => onConfirm(locked)}
            >
              <CheckCircle2 size={17} />
              {blocked ? "Preparar nómina preliminar" : locked
                ? "Continuar a factura CTS"
                : "Confirmar reporte y continuar"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

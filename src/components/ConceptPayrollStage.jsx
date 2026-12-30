import ConceptRowResolution from "./ConceptRowResolution";
import { useMemo, useState } from "react";
import { CheckCircle2, Settings2, ChevronDown, ChevronUp } from "lucide-react";
import { reconcile } from "../lib/conceptReconciliation";
import { employeeTerms } from "../lib/conceptWorkflow";
import ConceptReconciliation from "./ConceptReconciliation";
const usd = (n) =>
  n == null
    ? "Pendiente"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(n / 100);
export default function ConceptPayrollStage({
  doc,
  directory,
  busy,
  issues,
  onChange,
  onEdit,
  onApply,
  onConfirmRows,
  onTransition,
  onEmployees,
  onReopen,
  onResolve,
}) {
  const [query, setQuery] = useState(""),
    [exceptions, setExceptions] = useState(false),
    [reviewed, setReviewed] = useState(false),
    [expanded, setExpanded] = useState(new Set());
  const locked = doc.status !== "Draft",
    report = useMemo(() => reconcile(doc, r => r.workerId ? employeeTerms(r.workerId, directory, r.project) : {}), [doc, directory]),
    totals = report.totals;
  const rows = report.lines.filter(
    ({row:r, review}) =>
      (!query ||
        `${r.sourceName} ${directory.workers.find((w) => w.id === r.workerId)?.name || ""}`
          .toLowerCase()
          .includes(query.toLowerCase())) &&
      (!exceptions || review),
  );
  return (
    <>
      <section className="concept-card concept-payroll-section">
        <div className="concept-section-title">
          <div>
            <p className="concept-kicker">ETAPA 3</p>
            <h2>Cálculo de nómina UTS</h2>
            <p className="concept-muted">
              Revisa tarifas, per diem, extras y el pago de cada empleado. Las
              tarifas CTS se usan para facturación, no para pagar al trabajador.
            </p>
          </div>
          <div className="concept-actions">
            <button disabled={busy} onClick={onEmployees}>
              <Settings2 size={16} />
              Reglas de empleados
            </button>
            <button
              disabled={busy || locked || !doc.rows.length}
              onClick={onApply}
            >
              Aplicar reglas guardadas al borrador
            </button>
          </div>
        </div>
        <div className="concept-metrics concept-payroll-metrics">
          <div>
            <small>Empleados incluidos</small>
            <strong>{totals.workers}</strong>
          </div>
          <div>
            <small>Horas REG</small>
            <strong>{totals.regular}</strong>
          </div>
          <div>
            <small>Horas OT</small>
            <strong>{totals.overtime}</strong>
          </div>
          {totals.doubleTime > 0 && <div>
            <small>Horas DT</small>
            <strong>{totals.doubleTime}</strong>
          </div>}
          <div className="concept-total-hours">
            <small>Total Horas</small>
            <strong>{totals.physicalHours.toLocaleString("en-US", { maximumFractionDigits: 4 })}</strong>
          </div>
          <div>
            <small>Per diem</small>
            <strong>{usd(totals.perDiem)}</strong>
          </div>
          <div>
            <small>Total nómina UTS</small>
            <strong>
              {totals.incomplete ? "Pendiente" : usd(totals.totalPay)}
            </strong>
          </div>
          <div>
            <small>Validaciones pendientes</small>
            <strong>{issues.length}</strong>
          </div>
        </div>
        <ConceptReconciliation doc={doc} report={report} usd={usd} onEdit={onEdit} />
        {issues.some(i=>!i.id) && <p role="status">Pendientes generales · {issues.filter(i=>!i.id).map(i=>i.message).join(" · ")}</p>}
        <div className="concept-filters">
          <input
            aria-label="Buscar en nómina"
            placeholder="Empleado o nombre CTS…"
            value={query}
            onChange={(e) => { setReviewed(false); setQuery(e.target.value); }}
          />
          <label className="concept-check">
            <input
              type="checkbox"
              checked={exceptions}
              onChange={(e) => { setReviewed(false); setExceptions(e.target.checked); }}
            />
            Solo pendientes ({report.reviewCount})
          </label>
          <span className="concept-muted">{rows.length} {rows.length===1?"fila visible":"filas visibles"}</span>
        </div>
        <div
          className="concept-table-scroll concept-payroll-table"
          tabIndex={0}
          aria-label="Cálculo editable de nómina UTS"
        >
          <table>
            <thead>
              <tr>
                <th>Empleado / proyecto</th>
                <th>Tipo</th>
                <th>REG</th>
                <th>OT</th>
                <th>Tarifa UTS</th>
                <th>Per diem</th>
                <th>Horas / días PD</th>
                <th>Monto PD</th>
                <th>Extras</th>
                <th>Total pago</th>
                <th>Revisión</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({row:r, amounts:a, flags, errors:validation, review}) => {
                const errors = [...flags,...validation];
                return (
                  <tr data-review={review} key={r.id} className={expanded.has(r.id) ? "is-expanded" : ""}>
                    <td className="concept-payroll-person">
                      <div className="concept-payroll-card-heading">
                        <div>
                          <button className="concept-worker" onClick={() => onEdit(r.id)}>
                            {directory.workers.find((w) => w.id === r.workerId)?.name || r.sourceName}
                          </button>
                          <small>{r.project}</small>
                          {review && <small className="review-label">Revisar · {errors.join(" · ")}</small>}
                        </div>
                        <strong className="concept-tablet-only">{usd(a.totalPay)}</strong>
                      </div>
                      <div className="concept-payroll-card-summary concept-tablet-only">
                        <span>{r.paymentIncluded === false ? "Solo factura" : r.employmentType || "Revisar"} · {r.regular || 0} REG / {r.overtime || 0} OT
                          {Number(r.doubleTime) > 0 && ` / ${r.doubleTime} DT`}
                          <br />Per diem {usd(a.perDiem)} · Extras {usd(a.extras)}
                        </span>
                        <button
                          aria-label={`${expanded.has(r.id) ? "Cerrar" : "Ver"} detalle de ${r.sourceName}`}
                          aria-expanded={expanded.has(r.id)}
                          onClick={() => setExpanded((old) => {
                            const next = new Set(old);
                            if (next.has(r.id)) next.delete(r.id); else next.add(r.id);
                            return next;
                          })}
                        >
                          {expanded.has(r.id) ? "Cerrar" : locked ? "Ver detalle" : "Editar"}
                          {expanded.has(r.id) ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                        </button>
                      </div>
                      <span className={`concept-tablet-only concept-payroll-card-status ${errors.length ? "concept-status-error" : "concept-status-ok"}`}>
                        {errors.length ? `${errors.length} ${errors.length===1?"pendiente":"pendientes"}` : "Revisado"}
                      </span>
                      <ConceptRowResolution row={r} busy={busy} locked={locked} onResolve={(...args)=>{onResolve(...args);setReviewed(false);}} />
                    </td>
                    <td data-label="Tipo">
                      {r.paymentIncluded === false ? "Solo factura" : r.employmentType || "Revisar"}
                    </td>
                    {["regular", "overtime", "payRate"].map((k) => (
                      <td key={k} data-label={{ regular: "Horas REG", overtime: "Horas OT", payRate: "Tarifa UTS / hora" }[k]}>
                        <input
                          aria-label={`${r.sourceName} ${k}`}
                          inputMode="decimal"
                          type="number"
                          min="0"
                          step="any"
                          value={r[k] ?? ""}
                          disabled={busy || locked}
                          onChange={(e) => {
                            onChange(r.id, k, e.target.value);
                            setReviewed(false);
                          }}
                        />
                      </td>
                    ))}
                    <td data-label="Regla per diem">
                      <select
                        aria-label={`Regla semanal per diem ${r.sourceName}`}
                        value={r.perDiemType}
                        disabled={busy || locked}
                        onChange={(e) => {
                          onChange(r.id, "perDiemType", e.target.value);
                          setReviewed(false);
                        }}
                      >
                        <option value="">Revisar…</option>
                        <option value="none">Sin per diem</option>
                        <option value="hourly">Por hora</option>
                        <option value="daily">Diario</option>
                        <option value="fixed">Monto fijo semanal</option>
                      </select>
                    </td>
                    <td data-label="Horas / días elegibles PD">
                      {["hourly", "daily"].includes(r.perDiemType) ? (
                        <input
                          aria-label={`Cantidad per diem ${r.sourceName}`}
                          inputMode="decimal"
                          type="number"
                          min="0"
                          max={r.perDiemType === "daily" ? 7 : 168}
                          step="any"
                          placeholder={
                            r.perDiemType === "daily" ? "Días" : "Horas"
                          }
                          value={
                            (r.perDiemType === "daily"
                              ? r.eligibleDays
                              : r.eligibleHours) ?? ""
                          }
                          disabled={busy || locked}
                          onChange={(e) => {
                            onChange(
                              r.id,
                              r.perDiemType === "daily"
                                ? "eligibleDays"
                                : "eligibleHours",
                              e.target.value,
                            );
                            setReviewed(false);
                          }}
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                    <td data-label="Monto por hora / día o fijo">
                      {r.perDiemType !== "none" ? (
                        <input
                          aria-label={`Monto per diem ${r.sourceName}`}
                          inputMode="decimal"
                          type="number"
                          min="0"
                          step="0.01"
                          value={
                            (r.perDiemType === "fixed"
                              ? r.fixedPerDiem
                              : r.perDiemRate) ?? ""
                          }
                          disabled={busy || locked}
                          onChange={(e) => {
                            onChange(
                              r.id,
                              r.perDiemType === "fixed"
                                ? "fixedPerDiem"
                                : "perDiemRate",
                              e.target.value,
                            );
                            setReviewed(false);
                          }}
                        />
                      ) : (
                        "—"
                      )}
                      <small>Total {usd(a.perDiem)}</small>
                    </td>
                    <td data-label="Extras">
                      <input
                        aria-label={`Extras ${r.sourceName}`}
                        inputMode="decimal"
                        type="number"
                        min="0"
                        step="0.01"
                        value={r.extras}
                        disabled={busy || locked}
                        onChange={(e) => {
                          onChange(r.id, "extras", e.target.value);
                          setReviewed(false);
                        }}
                      />
                    </td>
                    <td data-label="Total pago">
                      <strong>{usd(a.totalPay)}</strong>
                    </td>
                    <td data-label="Revisión">
                      <button
                        className={
                          errors.length
                            ? "concept-status-error"
                            : "concept-status-ok"
                        }
                        onClick={() => onEdit(r.id)}
                      >
                        {errors.length
                          ? `${errors.length} ${errors.length===1?"pendiente":"pendientes"}`
                          : "Revisado"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!!doc.removedRows?.length && <details className="concept-removed-rows"><summary>Registros eliminados del borrador ({doc.removedRows.length}) · Restaurar</summary><p>Estos registros no se incluyen en los cálculos actuales. El reporte CTS original se conserva.</p>{doc.removedRows.map(row=><div key={row.id}><b>{row.sourceName} · {row.project}</b><p>{row.removalReason}</p><button disabled={busy||locked} onClick={()=>{onResolve(row.id,'restore');setReviewed(false);}}>Restaurar registro de {row.sourceName}</button></div>)}</details>}
        {!rows.length && (
          <p className="concept-empty">No hay empleados con ese filtro.</p>
        )}
        {!locked && !!rows.length && (
          <div className="concept-payment-review">
            <label className="concept-check">
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(e) => setReviewed(e.target.checked)}
              />
              Revisé las identidades, tarifas, per diem y extras de las filas
              visibles.
            </label>
            <button
              disabled={busy || !reviewed}
              onClick={() => {
                onConfirmRows(rows.map(({row}) => row.id));
                setReviewed(false);
              }}
            >
              Confirmar pagos visibles
            </button>
            <small>
              Los W2 requieren además su revisión individual de pago bruto.
            </small>
          </div>
        )}
        {!!issues.length && (
          <details open>
            <summary>{issues.length} validaciones pendientes</summary>
            <ul className="concept-exceptions">
              {issues.map((i, n) => (
                <li key={n}>
                  {i.id ? (
                    <button onClick={() => onEdit(i.id)}>
                      {doc.rows.find((r) => r.id === i.id)?.sourceName}:{" "}
                      {i.message}
                    </button>
                  ) : (
                    i.message
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
        {locked && (
          <p className="concept-muted">
            La nómina está bloqueada para conservar los importes revisados.
            Reábrela con un motivo para cambiarla.
          </p>
        )}
        <div className="concept-actions concept-stage-actions">
          <button
            disabled={busy || locked || issues.length > 0}
            onClick={() => onTransition("Reviewed")}
          >
            <CheckCircle2 size={16} />
            Marcar como revisada
          </button>
          <button
            className="concept-primary"
            disabled={busy || doc.status !== "Reviewed" || issues.length > 0}
            onClick={() => onTransition("Approved")}
          >
            Aprobar nómina y continuar
          </button>
          {locked && (
            <button disabled={busy} onClick={onReopen}>
              Reabrir para corregir
            </button>
          )}
        </div>
      </section>
      <section className="concept-card">
        <details>
          <summary>Resumen de facturación y margen directo</summary>
          <div className="concept-metrics">
            <div>
              <small>Factura CTS</small>
              <strong>{usd(totals.totalBilling)}</strong>
            </div>
            <div>
              <small>Pago UTS</small>
              <strong>
                {totals.incomplete ? "Pendiente" : usd(totals.totalPay)}
              </strong>
            </div>
            <div>
              <small>Margen antes de otros gastos</small>
              <strong>
                {totals.incomplete ? "Pendiente" : usd(totals.grossProfit)}
              </strong>
            </div>
          </div>
          <p className="concept-muted">
            No incluye cargas patronales, seguros ni gastos generales. El
            balance general se consulta en Finance.
          </p>
        </details>
      </section>
    </>
  );
}

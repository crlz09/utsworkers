import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileCheck2, RefreshCw, Search, ChevronDown, ChevronUp } from "lucide-react";
import {
  conceptPaystubGroups,
  conceptPaymentDate,
  conceptPeriodStart,
  matchingConceptPaystub,
} from "../lib/conceptWorkflow";
import { validatePayroll } from "../lib/conceptEngine";
import {
  conceptExistingPaystubs,
  finalizeConceptPaystubs,
} from "../lib/conceptPaystubRepository";
import { downloadPaystub, downloadPaystubZip } from "../lib/contractorPaystub";
import PaystubPreviewDialog from "./PaystubPreviewDialog";
const usd = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n / 100,
  );
export default function ConceptPaystubStage({
  doc,
  directory,
  onWorking,
  onGenerated,
}) {
  const groups = useMemo(() => conceptPaystubGroups(doc), [doc]);
  const [date, setDate] = useState(() => conceptPaymentDate(doc.weekEnding)),
    [method, setMethod] = useState("Direct Deposit");
  const [review, setReview] = useState(() =>
    Object.fromEntries(
      groups.map((g) => {
        const list = directory.assignments.filter(
          (a) => a.worker_id === g.workerId && a.payment_type === "1099",
        );
        return [
          g.workerId,
          {
            workerId: g.workerId,
            assignmentId: list.length === 1 ? list[0].id : "",
            projectName: g.projects.join(" / "),
          },
        ];
      }),
    ),
  );
  const [existing, setExisting] = useState([]),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [confirmed, setConfirmed] = useState(false),
    [corrections, setCorrections] = useState(false),
    [reason, setReason] = useState("");
  const [preview, setPreview] = useState(null);
  const [query, setQuery] = useState(""),
    [pendingOnly, setPendingOnly] = useState(false),
    [expanded, setExpanded] = useState(new Set());
  const working = useRef(false);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setExisting(await conceptExistingPaystubs(doc));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [doc]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    conceptExistingPaystubs(doc)
      .then((rows) => {
        if (active) setExisting(rows);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [doc]);
  const allowed = ["Exported", "Paid"].includes(doc.status),
    issues = validatePayroll(doc);
  const rows = groups.map((g) => {
    const selected = review[g.workerId] || {},
      stub = existing.find((s) => s.worker_id === g.workerId),
      matches = matchingConceptPaystub(
        stub,
        g,
        date,
        method,
        selected.projectName,
      );
    return { ...g, selected, stub, matches };
  });
  const missing = rows.filter(
    (g) =>
      g.errors.length ||
      !g.selected.assignmentId ||
      !g.selected.projectName?.trim() ||
      g.selected.projectName.length > 200,
  );
  const finals = rows.filter((g) => g.matches).map((g) => g.stub);
  const visibleRows = rows.filter((g) =>
    (!pendingOnly || !g.matches) &&
    `${g.name} ${directory.workers.find((w) => w.id === g.workerId)?.name || ""} ${g.selected.projectName || ""}`
      .toLowerCase().includes(query.trim().toLowerCase()),
  );
  const changeReview = (id, k, v) => {
    setReview((old) => ({ ...old, [id]: { ...old[id], [k]: v } }));
    setConfirmed(false);
    setNotice("");
  };
  const run = async (action) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    onWorking(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e.message);
    } finally {
      working.current = false;
      setBusy(false);
      onWorking(false);
    }
  };
  const generate = () =>
    run(async () => {
      if (!confirmed || missing.length || issues.length || !allowed)
        throw new Error("Completa la revisión antes de generar los paystubs.");
      const when = new Date(`${date}T12:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(when.getTime()) ||
        when.toISOString().slice(0, 10) !== date
      )
        throw new Error("Confirma una fecha de pago válida.");
      if (corrections && reason.trim().length < 5)
        throw new Error("Explica el motivo de la corrección.");
      const saved = await finalizeConceptPaystubs(
        doc,
        date,
        method,
        Object.values(review),
        corrections ? reason.trim() : "",
      );
      setExisting(saved);
      setNotice(
        `${saved.length} paystubs finales disponibles. Los existentes que coinciden se reutilizaron; no se duplicaron pagos ni documentos.`,
      );
      await onGenerated();
    });
  const zip = () =>
    run(async () => {
      if (finals.length !== groups.length || !finals.length)
        throw new Error(
          "Genera o recupera todos los paystubs de esta nómina antes de descargar el ZIP.",
        );
      await downloadPaystubZip(finals, `UTS-1099-week-ending-${doc.weekEnding}.zip`);
    });
  return (
    <section className="concept-card">
      <div className="concept-section-title">
        <div>
          <p className="concept-kicker">ETAPA 5</p>
          <h2>Paystubs 1099</h2>
          <p className="concept-muted">
            Del {conceptPeriodStart(doc.weekEnding)} al {doc.weekEnding}. Se
            generan directamente con los importes aprobados de Concept.
          </p>
        </div>
        <button disabled={busy || loading} onClick={() => void load()}>
          <RefreshCw size={16} />
          Actualizar finales
        </button>
      </div>
      {!allowed && (
        <div className="concept-alert">
          Primero genera el CSV de Gusto en la etapa 3.
        </div>
      )}
      {error && (
        <div className="concept-alert" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="concept-notice" role="status">
          {notice}
        </div>
      )}
      <div className="concept-metrics concept-compact-metrics">
        <div>
          <small>Contratistas</small>
          <strong>{groups.length}</strong>
        </div>
        <div>
          <small>Total de paystubs</small>
          <strong>{usd(groups.reduce((n, g) => n + g.total, 0))}</strong>
        </div>
        <div>
          <small>Finales coincidentes</small>
          <strong>
            {loading ? "Cargando…" : `${finals.length} / ${groups.length}`}
          </strong>
        </div>
      </div>
      <fieldset
        disabled={busy || !allowed}
        className="concept-paystub-settings"
      >
        <label>
          Fecha de pago
          <input
            aria-label="Fecha de pago de los paystubs"
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setConfirmed(false);
            }}
          />
        </label>
        <label>
          Método de pago
          <select
            value={method}
            onChange={(e) => {
              setMethod(e.target.value);
              setConfirmed(false);
            }}
          >
            <option>Direct Deposit</option>
            <option>Check</option>
            <option>Cash</option>
            <option>Other</option>
          </select>
        </label>
      </fieldset>
      <p className="concept-muted">
        Los finales se guardan en el historial de Payroll y quedan disponibles
        en el portal del trabajador. Generarlos no envía correos ni ejecuta
        pagos. Los W2 se procesan por separado.
      </p>
      <div className="concept-paystub-download-bar">
        <div><strong>Descarga de documentos finales</strong><p className="concept-muted">El ZIP incluye toda la nómina, aunque filtres la lista. Descargar no genera nuevos paystubs.</p></div>
        <button
          disabled={busy || loading || !allowed || !groups.length || finals.length !== groups.length}
          onClick={zip}
        ><Download size={17} />{busy ? "Procesando…" : `Descargar todos los PDF (.zip) · ${finals.length}`}</button>
      </div>
      <div className="concept-filters concept-paystub-filters">
        <label className="concept-search"><Search size={18} /><input aria-label="Buscar paystub en Concept" placeholder="Buscar empleado o proyecto…" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <label className="concept-check"><input type="checkbox" checked={pendingOnly} onChange={(e) => setPendingOnly(e.target.checked)} />Solo sin final coincidente</label>
        <span className="concept-muted" role="status">{visibleRows.length} de {rows.length} trabajadores</span>
      </div>
      <div className="concept-table-scroll concept-paystub-table">
        <table>
          <thead>
            <tr>
              <th>Empleado</th>
              <th>REG / OT</th>
              <th>Per diem</th>
              <th>Extras</th>
              <th>Total</th>
              <th>Proyecto UTS</th>
              <th>Asignación 1099</th>
              <th>Final</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((g) => {
              const assignments = directory.assignments.filter(
                (a) => a.worker_id === g.workerId && a.payment_type === "1099",
              );
              return (
                <tr data-review={missing.includes(g)} key={g.workerId} className={expanded.has(g.workerId) ? "is-expanded" : ""}>
                  <td className="concept-paystub-person">
                    <strong>
                      {directory.workers.find((w) => w.id === g.workerId)
                        ?.name || g.name}
                    </strong>
                    <small>{g.selected.projectName || "Proyecto pendiente"}</small>
                    <button className="concept-paystub-expand" aria-expanded={expanded.has(g.workerId)} aria-label={`Proyecto y asignación de ${g.name}`} onClick={() => setExpanded((old) => {
                      const next = new Set(old);
                      if (next.has(g.workerId)) next.delete(g.workerId); else next.add(g.workerId);
                      return next;
                    })}>Proyecto y asignación {expanded.has(g.workerId) ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>
                    {g.errors.map((e) => (
                      <small className="concept-status-error" key={e}>
                        {e}
                      </small>
                    ))}
                  </td>
                  <td data-label="Horas REG / OT">
                    {g.regular} / {g.overtime}
                  </td>
                  <td data-label="Per diem">{usd(g.perDiem)}</td>
                  <td data-label="Extras">{usd(g.extras)}</td>
                  <td data-label="Total" className="concept-paystub-total">
                    <strong>{usd(g.total)}</strong>
                  </td>
                  <td data-label="Proyecto UTS" className="concept-paystub-config">
                    <input
                      aria-label={`Proyecto del paystub ${g.name}`}
                      value={g.selected.projectName || ""}
                      maxLength={200}
                      disabled={busy || !allowed}
                      onChange={(e) =>
                        changeReview(g.workerId, "projectName", e.target.value)
                      }
                    />
                  </td>
                  <td data-label="Asignación 1099" className="concept-paystub-config">
                    <select
                      aria-label={`Asignación del paystub ${g.name}`}
                      value={g.selected.assignmentId || ""}
                      disabled={busy || !allowed}
                      onChange={(e) =>
                        changeReview(g.workerId, "assignmentId", e.target.value)
                      }
                    >
                      <option value="">Seleccionar asignación…</option>
                      {assignments.map((a, i) => (
                        <option key={a.id} value={a.id}>
                          {a.job?.level_type || `Asignación activa ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td data-label="Documento final" className="concept-paystub-final">
                    {g.matches ? (
                      <div className="concept-paystub-document-actions">
                      <button disabled={busy || loading} aria-label={`Ver paystub de ${g.name}`} onClick={() => setPreview(g.stub)}>Ver paystub</button>
                      <button
                        disabled={busy || loading}
                        aria-label={`Descargar PDF de ${g.name} versión ${g.stub?.revision}`}
                        onClick={() => run(() => downloadPaystub(g.stub))}
                      >
                        <Download size={15} />
                        PDF · v{g.stub.revision}
                      </button>
                      </div>
                    ) : g.stub ? (
                      <span className="concept-status-error">
                        Final existente diferente · v{g.stub.revision}
                      </span>
                    ) : (
                      <span className="concept-muted">
                        Pendiente de generar
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!!groups.length && !visibleRows.length && <p className="concept-empty">No hay paystubs con ese filtro.</p>}
      {!groups.length && (
        <p className="concept-empty">
          Esta nómina no contiene contratistas 1099 incluidos.
        </p>
      )}
      <fieldset disabled={busy || !allowed} className="concept-paystub-review">
        <label className="concept-check">
          <input
            type="checkbox"
            checked={corrections}
            onChange={(e) => {
              setCorrections(e.target.checked);
              setConfirmed(false);
            }}
          />
          Crear una versión corregida si un final existente tiene diferencias.
          Se conserva el documento anterior.
        </label>
        {corrections && (
          <label>
            Motivo de la corrección
            <textarea
              aria-label="Motivo de corrección de paystubs"
              minLength={5}
              maxLength={500}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setConfirmed(false);
              }}
            />
          </label>
        )}
        <label className="concept-check">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          Revisé los empleados, importes, proyectos, asignaciones y fecha de
          pago. Confirmo publicar estos paystubs en el historial y portal de los
          trabajadores.
        </label>
      </fieldset>
      <div className="concept-actions concept-stage-actions">
        <button
          className="concept-primary"
          disabled={
            busy ||
            loading ||
            !allowed ||
            !confirmed ||
            !groups.length ||
            missing.length > 0 ||
            issues.length > 0 ||
            (corrections && reason.trim().length < 5)
          }
          onClick={generate}
        >
          <FileCheck2 size={17} />
          {busy ? "Procesando…" : "Generar paystubs"}
        </button>

      </div>
      {preview && <PaystubPreviewDialog stub={preview} downloading={busy} onDownload={() => run(() => downloadPaystub(preview))} onClose={() => setPreview(null)} />}
    </section>
  );
}

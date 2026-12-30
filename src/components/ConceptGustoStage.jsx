import { Download, Upload } from "lucide-react";
import { calculateLine, validatePayroll } from "../lib/conceptEngine";
const usd = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n / 100,
  );
export default function ConceptGustoStage({
  doc,
  template,
  directory,
  busy,
  onImport,
  onMatch,
  onExport,
  onRemember,
  onBack,
}) {
  const rows = doc.rows.filter(
      (r) => r.paymentIncluded !== false && r.employmentType === "1099",
    ),
    groups = new Map();
  for (const r of rows) {
    const g = groups.get(r.workerId) || {
      workerId: r.workerId,
      name:
        directory.workers.find((w) => w.id === r.workerId)?.name ||
        r.sourceName,
      total: 0,
      regular: 0,
      overtime: 0,
      codes: new Set(),
    };
    g.total += calculateLine(r).totalPay ?? 0;
    g.regular += Number(r.regular);
    g.overtime += Number(r.overtime);
    g.codes.add(r.gustoCode);
    groups.set(r.workerId, g);
  }
  const people = [...groups.values()],
    ready = ["Approved", "Exported", "Paid"].includes(doc.status),
    locked = ["Exported", "Paid"].includes(doc.status),
    issues = validatePayroll(doc);
  const missing = people.filter(
    (g) =>
      g.codes.size !== 1 ||
      !g.codes.values().next().value ||
      template.filter((t) => t.worker_code === g.codes.values().next().value)
        .length !== 1,
  ).length;
  return (
    <section className="concept-card">
      <div className="concept-section-title">
        <div>
          <p className="concept-kicker">ETAPA 4</p>
          <h2>CSV para Gusto</h2>
          <p className="concept-muted">
            Exporta la nómina 1099 aprobada y confirma a quién corresponde cada
            identificador de Gusto.
          </p>
        </div>
        <button disabled={busy} onClick={onImport}>
          <Upload size={16} />
          {template.length
            ? "Cambiar plantilla de Gusto"
            : "Cargar plantilla de Gusto"}
        </button>
      </div>
      {!ready && (
        <div className="concept-alert">
          Primero revisa y aprueba la nómina UTS en la etapa 2.{" "}
          <button onClick={onBack}>Revisar nómina</button>
        </div>
      )}
      <div className="concept-metrics concept-compact-metrics">
        <div>
          <small>Contratistas 1099</small>
          <strong>{people.length}</strong>
        </div>
        <div>
          <small>Total para Gusto</small>
          <strong>{usd(people.reduce((n, g) => n + g.total, 0))}</strong>
        </div>
        <div>
          <small>Coincidencias pendientes</small>
          <strong>{template.length ? missing : "Cargar plantilla"}</strong>
        </div>
      </div>
      <p className="concept-muted">
        Los trabajadores W2 quedan fuera de este archivo. REG va en Hours; OT y
        DT en Flat amount; per diem en Reimbursement; extras en Bonus.
      </p>
      <div className="concept-table-scroll">
        <table>
          <thead>
            <tr>
              <th>Empleado UTS</th>
              <th>REG</th>
              <th>OT</th>
              <th>Pago total</th>
              <th>Contratista en Gusto</th>
            </tr>
          </thead>
          <tbody>
            {people.map((g) => {
              const code =
                g.codes.size === 1 ? g.codes.values().next().value : "";
              return (
                <tr data-review={!!template.length && (!code || template.filter(t=>t.worker_code===code).length!==1)} key={g.workerId}>
                  <td>{g.name}</td>
                  <td>{g.regular}</td>
                  <td>{g.overtime}</td>
                  <td>
                    <strong>{usd(g.total)}</strong>
                  </td>
                  <td>
                    <select
                      aria-label={`Gusto para ${g.name}`}
                      value={code}
                      disabled={busy || locked || !template.length}
                      onChange={(e) => onMatch(g.workerId, e.target.value)}
                    >
                      <option value="">Seleccionar contratista…</option>
                      {template
                        .filter((t) => t.worker_code)
                        .map((t) => (
                          <option
                            key={t.worker_code}
                            value={t.worker_code}
                            disabled={people.some(
                              (other) =>
                                other.workerId !== g.workerId &&
                                other.codes.has(t.worker_code),
                            )}
                          >
                            {t.first_name} {t.last_name} {t.business_name}
                          </option>
                        ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!!issues.length && (
        <p className="concept-muted">
          {issues.length} validaciones pendientes antes de exportar. Las
          coincidencias deben ser únicas por empleado.
        </p>
      )}
      {locked && (
        <p className="concept-muted">
          Las coincidencias del archivo exportado están bloqueadas. Reabre la
          nómina con un motivo si necesitas corregirlas.
        </p>
      )}
      <div className="concept-actions concept-stage-actions">
        <button
          disabled={
            busy || !template.length || missing > 0 || issues.length > 0
          }
          onClick={onRemember}
        >
          Guardar coincidencias
        </button>
        <button
          className="concept-primary"
          disabled={
            busy ||
            !ready ||
            !template.length ||
            missing > 0 ||
            issues.length > 0 ||
            !people.length
          }
          onClick={onExport}
        >
          <Download size={17} />
          Generar CSV de Gusto
        </button>
      </div>
    </section>
  );
}

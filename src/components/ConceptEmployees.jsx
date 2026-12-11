import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Search, UsersRound, X } from "lucide-react";
import { employeeTerms, employeeTermsPayload } from "../lib/conceptWorkflow";
import { saveDefaults } from "../lib/conceptRepository";

const types = {
  none: "Sin per diem",
  hourly: "Por hora",
  daily: "Diario",
  fixed: "Monto fijo",
};
const money = (v) =>
  v == null || v === ""
    ? "Por definir"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(Number(v));
export default function ConceptEmployees({ directory, onRefresh, onNotice }) {
  const [search, setSearch] = useState(""),
    [activeOnly, setActiveOnly] = useState(true),
    [editing, setEditing] = useState(null),
    [error, setError] = useState("");
  const active = useMemo(
    () => new Set(directory.assignments.map((a) => a.worker_id)),
    [directory.assignments],
  );
  const people = directory.workers.filter(
    (w) =>
      (!activeOnly || active.has(w.id)) &&
      w.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  return (
    <section className="concept-card concept-employees">
      <div className="concept-section-title">
        <div>
          <p className="concept-kicker">CONFIGURACIÓN PERMANENTE</p>
          <h2>Empleados</h2>
          <p className="concept-muted">
            Tarifas y reglas de pago UTS para nuevas nóminas. Los cambios no
            modifican nóminas guardadas.
          </p>
        </div>
        <UsersRound size={30} />
      </div>
      <div className="concept-filters">
        <label className="concept-search">
          <Search size={17} />
          <input
            aria-label="Buscar empleado"
            placeholder="Buscar empleado…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label className="concept-check">
          <input
            type="checkbox"
            checked={activeOnly}
            onChange={(e) => setActiveOnly(e.target.checked)}
          />
          Solo empleados con asignación activa
        </label>
        <span className="concept-muted">{people.length} empleados</span>
        <button
          onClick={async () => {
            setError("");
            try {
              await onRefresh();
            } catch (e) {
              setError(e.message);
            }
          }}
        >
          Actualizar
        </button>
      </div>
      {error && (
        <p role="alert" className="concept-alert">
          {error}
        </p>
      )}
      <div className="concept-table-scroll">
        <table>
          <thead>
            <tr>
              <th>Empleado</th>
              <th>Tipo</th>
              <th>Tarifa / hora</th>
              <th>Per diem</th>
              <th>Monto</th>
              <th>Reglas</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {people.map((w) => {
              const t = employeeTerms(w.id, directory),
                saved = directory.defaults.find(
                  (d) => d.scope === "worker" && d.scope_key === w.id,
                );
              return (
                <tr key={w.id}>
                  <td>
                    <strong>{w.name}</strong>
                    <small>
                      {active.has(w.id)
                        ? "Asignación activa"
                        : "Sin asignación activa"}
                    </small>
                  </td>
                  <td>{t.employmentType || "Por definir"}</td>
                  <td>{money(t.payRate)}</td>
                  <td>{types[t.perDiemType] || "Por definir"}</td>
                  <td>
                    {t.perDiemType === "none"
                      ? "—"
                      : money(
                          t.perDiemType === "fixed"
                            ? t.fixedPerDiem
                            : t.perDiemRate,
                        )}
                  </td>
                  <td>
                    <span
                      className={saved ? "concept-status-ok" : "concept-muted"}
                    >
                      {saved ? "Guardadas en Concept" : "Revisar asignación"}
                    </span>
                  </td>
                  <td>
                    <button
                      aria-label={`Editar reglas de ${w.name}`}
                      onClick={() => setEditing(w)}
                    >
                      <Pencil size={15} />
                      Configurar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!people.length && (
          <p className="concept-empty">No hay empleados con ese filtro.</p>
        )}
      </div>
      {editing && (
        <EmployeeEditor
          key={editing.id}
          worker={editing}
          directory={directory}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await onRefresh();
            setEditing(null);
            onNotice(
              "Reglas del empleado guardadas. Se usarán en nuevas nóminas; puedes aplicarlas explícitamente al borrador actual.",
            );
          }}
        />
      )}
    </section>
  );
}
function EmployeeEditor({ worker, directory, onClose, onSaved }) {
  const ref = useRef(null),
    working = useRef(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const record = directory.defaults.find(
      (d) => d.scope === "worker" && d.scope_key === worker.id,
    ),
    terms = employeeTerms(worker.id, directory);
  const [values, setValues] = useState(() => ({
    payRate: terms.payRate ?? "",
    employmentType: terms.employmentType ?? "1099",
    otMultiplier: terms.otMultiplier ?? "1.5",
    dtMultiplier: terms.dtMultiplier ?? "2",
    perDiemType: terms.perDiemType ?? "",
    perDiemRate: terms.perDiemRate ?? "",
    fixedPerDiem: terms.fixedPerDiem ?? "",
  }));
  const set = (k, v) => setValues((old) => ({ ...old, [k]: v }));
  useEffect(() => {
    ref.current.showModal();
  }, []);
  const save = async (e) => {
    e.preventDefault();
    if (working.current) return;
    setError("");
    try {
      const payload = employeeTermsPayload(values);
      working.current = true;
      setBusy(true);
      await saveDefaults(
        "worker",
        worker.id,
        { ...record?.terms, ...payload },
        record?.version,
      );
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={ref}
      className="concept-editor"
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else onClose();
      }}
      aria-labelledby="employee-rules-title"
    >
      <header>
        <div>
          <small>REGLAS DE PAGO UTS</small>
          <h2 id="employee-rules-title">{worker.name}</h2>
        </div>
        <button
          disabled={busy}
          aria-label="Cerrar reglas del empleado"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </header>
      <p>
        Esta configuración se guarda por empleado. El reporte CTS conserva sus
        propias tarifas y cargos de facturación.
      </p>
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <label>
            Tipo de trabajador
            <select
              value={values.employmentType}
              onChange={(e) => set("employmentType", e.target.value)}
            >
              <option value="1099">1099</option>
              <option value="W2">W2</option>
            </select>
          </label>
          <label>
            Tarifa de pago por hora (USD)
            <input
              aria-label="Tarifa de pago del empleado"
              required
              type="number"
              min="0.01"
              max="999999.99"
              step="0.01"
              value={values.payRate}
              onChange={(e) => set("payRate", e.target.value)}
            />
          </label>
          <label>
            Regla de per diem
            <select
              required
              value={values.perDiemType}
              onChange={(e) => set("perDiemType", e.target.value)}
            >
              <option value="">Seleccionar regla…</option>
              <option value="none">Sin per diem</option>
              <option value="daily">Per diem diario</option>
              <option value="hourly">Per diem por hora</option>
              {values.perDiemType === "fixed" && (
                <option value="fixed">Monto fijo guardado</option>
              )}
            </select>
          </label>
          {["daily", "hourly"].includes(values.perDiemType) && (
            <label>
              {values.perDiemType === "daily"
                ? "Monto por día (USD)"
                : "Monto por hora (USD)"}
              <input
                aria-label="Monto de per diem del empleado"
                required
                type="number"
                min="0"
                max="999999.99"
                step="0.01"
                value={values.perDiemRate}
                onChange={(e) => set("perDiemRate", e.target.value)}
              />
            </label>
          )}
          {values.perDiemType === "fixed" && (
            <label>
              Monto fijo (USD)
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={values.fixedPerDiem}
                onChange={(e) => set("fixedPerDiem", e.target.value)}
              />
            </label>
          )}
          {values.perDiemType === "daily" && (
            <p>
              Los días elegibles se revisan cada semana. No se deducen de las
              horas ni del overtime.
            </p>
          )}
          {values.perDiemType === "hourly" && (
            <p>
              Se calcula sobre las horas trabajadas REG + OT + DT, sin
              multiplicar las horas extra por 1.5. Puedes revisar las horas
              elegibles en la nómina semanal.
            </p>
          )}
          <div className="concept-fields">
            <label>
              Multiplicador de OT
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={values.otMultiplier}
                onChange={(e) => set("otMultiplier", e.target.value)}
              />
            </label>
            <label>
              Multiplicador de DT
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={values.dtMultiplier}
                onChange={(e) => set("dtMultiplier", e.target.value)}
              />
            </label>
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="concept-alert">
            {error}
          </p>
        )}
        <div className="concept-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" disabled={busy}>
            {busy ? "Guardando…" : "Guardar reglas"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

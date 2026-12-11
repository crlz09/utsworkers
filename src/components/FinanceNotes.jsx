import { useEffect, useRef, useState } from "react";
import {
  ArchiveRestore,
  MessageSquareText,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  cents,
  financeDate,
  financeNotePayload,
  financeUsd,
} from "../lib/finance";
import { saveFinance } from "../lib/financeRepository";
const labels = {
  note: "Observación",
  obligation: "Obligación por revisar",
  included_adjustment: "Ajuste ya incluido",
};
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export default function FinanceNotes({ annotations, onChanged }) {
  const [editor, setEditor] = useState(null),
    [archived, setArchived] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const working = useRef(false),
    notes = annotations.filter((n) => !!n.voided === archived);
  const toggle = async (note) => {
    if (working.current) return;
    if (
      !note.voided &&
      !window.confirm(
        "¿Eliminar esta nota? Podrás restaurarla desde «Ver eliminadas». El balance no cambiará.",
      )
    )
      return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      await saveFinance("note", { voided: !note.voided }, note);
      await onChanged();
    } catch (e) {
      setError(e.message || "No se pudo actualizar la nota.");
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  return (
    <section
      className="fin-panel fin-notes-panel"
      aria-labelledby="finance-notes-title"
    >
      <header className="fin-notes-heading">
        <div>
          <h2 id="finance-notes-title">
            <MessageSquareText size={20} />
            Notas
          </h2>
          <p>
            Observaciones y recordatorios. Sus importes son informativos y no
            modifican el balance.
          </p>
        </div>
        <button
          className="fin-btn fin-small"
          disabled={busy}
          onClick={() => setEditor({ record: null })}
        >
          <Plus size={16} />
          Agregar nota
        </button>
      </header>
      <div className="fin-notes-toolbar">
        <span>
          {notes.length} nota{notes.length === 1 ? "" : "s"}
          {archived ? " eliminadas" : ""} · Todo el historial
        </span>
        <label>
          <input
            type="checkbox"
            checked={archived}
            disabled={busy}
            onChange={(e) => setArchived(e.target.checked)}
          />
          Ver eliminadas
        </label>
      </div>
      {error && (
        <p className="fin-editor-error" role="alert">
          {error}
        </p>
      )}
      <div className="fin-note-list">
        {notes.map((n) => (
          <article key={n.id} className="fin-note-card">
            <div className="fin-note-meta">
              <span
                className={`fin-badge ${n.kind === "obligation" ? "pending" : "paid"}`}
              >
                {labels[n.kind] || "Observación"}
              </span>
              <time dateTime={n.reference_date}>
                {financeDate(n.reference_date)}
              </time>
              {n.amount != null && (
                <strong>{financeUsd(cents(n.amount))}</strong>
              )}
            </div>
            <p>{n.description}</p>
            <footer>
              <small>
                Sin efecto en el balance{n.voided ? " · Eliminada" : ""}
              </small>
              <div>
                {!n.voided && (
                  <button
                    className="fin-icon-btn"
                    disabled={busy}
                    aria-label={`Editar nota: ${n.description}`}
                    onClick={() => setEditor({ record: n })}
                  >
                    <Pencil size={16} />
                  </button>
                )}
                <button
                  className="fin-icon-btn"
                  disabled={busy}
                  aria-label={`${n.voided ? "Restaurar" : "Eliminar"} nota: ${n.description}`}
                  onClick={() => void toggle(n)}
                >
                  {n.voided ? (
                    <ArchiveRestore size={17} />
                  ) : (
                    <Trash2 size={17} />
                  )}
                </button>
              </div>
            </footer>
          </article>
        ))}
      </div>
      {!notes.length && (
        <div className="fin-empty">
          <MessageSquareText size={25} />
          <p>
            {archived
              ? "No hay notas eliminadas."
              : "Agrega observaciones sin registrar un ingreso o gasto."}
          </p>
        </div>
      )}
      {editor && (
        <NoteEditor
          record={editor.record}
          onClose={() => setEditor(null)}
          onSaved={async () => {
            setEditor(null);
            await onChanged();
          }}
        />
      )}
    </section>
  );
}
function NoteEditor({ record, onClose, onSaved }) {
  const dialog = useRef(null),
    working = useRef(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [id] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState(() => ({
    description: record?.description || "",
    reference_date: record?.reference_date || today(),
    kind: record?.kind || "note",
    amount: record?.amount == null ? "" : String(record.amount),
  }));
  const set = (k, v) => setValues((old) => ({ ...old, [k]: v }));
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current.showModal();
    return () => previous?.focus?.();
  }, []);
  const save = async (e) => {
    e.preventDefault();
    if (working.current) return;
    setError("");
    try {
      const payload = financeNotePayload(values);
      if (!record) payload.id = id;
      working.current = true;
      setBusy(true);
      await saveFinance("note", payload, record);
      await onSaved();
    } catch (e) {
      setError(e.message || "No se pudo guardar la nota.");
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className="fin-dialog fin-note-dialog"
      aria-labelledby="finance-note-editor-title"
      onCancel={(e) => {
        if (working.current) e.preventDefault();
        else onClose();
      }}
    >
      <header>
        <div className="fin-editor-icon">
          <MessageSquareText size={22} />
        </div>
        <div>
          <p>Solo informativa</p>
          <h2 id="finance-note-editor-title">
            {record ? "Editar nota" : "Agregar nota"}
          </h2>
        </div>
        <button
          type="button"
          className="fin-icon-btn"
          aria-label="Cerrar nota"
          disabled={busy}
          onClick={onClose}
        >
          <X size={21} />
        </button>
      </header>
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <label>
            Nota
            <textarea
              aria-label="Texto de la nota"
              autoFocus
              required
              maxLength={2000}
              rows={5}
              value={values.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="Escribe una observación o recordatorio…"
            />
          </label>
          <div className="fin-form-grid">
            <label>
              Fecha de referencia
              <input
                required
                type="date"
                value={values.reference_date}
                onChange={(e) => set("reference_date", e.target.value)}
              />
            </label>
            <label>
              Importe de referencia (opcional)
              <input
                aria-label="Importe informativo de la nota"
                type="number"
                min="0"
                step="0.01"
                max="999999999999.99"
                value={values.amount}
                onChange={(e) => set("amount", e.target.value)}
                placeholder="Sin importe"
              />
            </label>
          </div>
          <label>
            Tipo de nota
            <select
              value={values.kind}
              onChange={(e) => set("kind", e.target.value)}
            >
              {Object.entries(labels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <p className="fin-form-hint">
            Guardar, editar o eliminar esta nota no suma ni resta dinero al
            balance.
          </p>
        </fieldset>
        {error && (
          <p className="fin-editor-error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <div>
            <button
              type="button"
              className="fin-btn"
              disabled={busy}
              onClick={onClose}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="fin-btn fin-primary"
              disabled={busy}
            >
              {busy ? "Guardando…" : "Guardar nota"}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}

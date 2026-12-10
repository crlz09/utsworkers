import { useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Upload,
  Download,
  ShieldCheck,
  X,
  RefreshCw,
} from "lucide-react";
import { useAccess } from "../lib/accessContext";
import {
  calculateLine,
  newLine,
  newPayroll,
  resolveTerms,
  summary,
  validateLine,
  validatePayroll,
} from "../lib/conceptEngine";
import {
  matchWorker,
  nameKey,
  parseCtsRows,
  parseGustoTemplate,
  readImportFile,
} from "../lib/conceptImport";
import {
  conceptInvoiceCsv,
  downloadFile,
  gustoCsv,
} from "../lib/conceptExport";
import {
  conceptAccess,
  discardConceptPayroll,
  loadConceptDirectory,
  loadConceptPayroll,
  payrollAudit,
  rememberAlias,
  rememberGustoLink,
  saveConceptPayroll,
  saveDefaults,
} from "../lib/conceptRepository";
import "./ConceptPage.css";

const dollars = (cents) =>
  cents == null
    ? "Pending"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(cents / 100);
const fingerprint = (doc) =>
  JSON.stringify({
    id: doc.id,
    weekEnding: doc.weekEnding,
    status: doc.status,
    rows: doc.rows,
    adjustments: doc.adjustments,
    sourceTotal: doc.sourceTotal,
    reconciliationReason: doc.reconciliationReason,
  });
const termKeys = [
  "payRate",
  "otMultiplier",
  "dtMultiplier",
  "perDiemType",
  "perDiemRate",
  "fixedPerDiem",
  "employmentType",
  "billRate",
  "otBillRate",
  "dtBillRate",
];
const emptyDirectory = {
  workers: [],
  assignments: [],
  aliases: [],
  defaults: [],
  history: [],
};
const labels = {
  regular: "Regular Hours",
  overtime: "Overtime Hours",
  doubleTime: "Double Time Hours",
  payRate: "Pay Rate",
  billRate: "Bill Rate (REG)",
  otMultiplier: "Pay OT Multiplier",
  dtMultiplier: "Pay DT Multiplier",
  otBillRate: "OT Bill Rate",
  dtBillRate: "DT Bill Rate",
  perDiemRate: "Per Diem Rate",
  eligibleHours: "Eligible Hours",
  eligibleDays: "Eligible Days",
  fixedPerDiem: "Fixed Per Diem",
  perDiemOverride: "Final Per Diem Override",
  extras: "Extras / Bonus",
  deductions: "Deductions",
  serviceFee: "Additional Service Fee Amount",
  billPerDiem: "Billed Per Diem",
  billAdjustment: "Billing Adjustment",
  payFrom: "Pay From",
  notes: "Notes",
  hoursReason: "CTS Hours Override Reason",
  billingReason: "CTS Billing Adjustment Reason",
  regularPay: "Regular Pay",
  overtimePay: "Overtime Pay",
  doubleTimePay: "Double Time Pay",
  perDiem: "Per Diem",
  totalPay: "Total Payroll",
  totalBilling: "Total Billing",
  workers: "Workers",
  physicalHours: "Physical Hours",
  grossProfit: "Gross Profit · Payroll Only",
};
function assignmentTerms(workerId, directory, project) {
  const assignments = directory.assignments.filter(
    (a) => a.worker_id === workerId,
  );
  const assignment = assignments.length === 1 ? assignments[0] : null;
  const base = assignment
    ? {
        payRate: assignment.rate_snapshot ?? "",
        employmentType: assignment.payment_type ?? "",
      }
    : {};
  const pd = String(assignment?.per_diem_snapshot ?? "").trim();
  if (/^(NO|0)$/i.test(pd)) base.perDiemType = "none";
  const match = pd.match(/^\$?(\d+(?:\.\d+)?)\s*\/\s*(h|hr|hour|day)$/i);
  if (match) {
    base.perDiemType = match[2].toLowerCase() === "day" ? "daily" : "hourly";
    base.perDiemRate = match[1];
  }
  return resolveTerms(
    directory.defaults.find(
      (d) => d.scope === "project" && d.scope_key === nameKey(project),
    )?.terms,
    {
      ...base,
      ...directory.defaults.find(
        (d) => d.scope === "worker" && d.scope_key === workerId,
      )?.terms,
    },
  );
}
function EditPanel({
  row,
  workers,
  template,
  disabled,
  onChange,
  onClose,
  onRemember,
  onDefault,
}) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.showModal();
  }, []);
  const amount = calculateLine(row),
    suggestions = matchWorker(row.sourceName, workers).suggestions;
  const fields = [
    "regular",
    "overtime",
    "doubleTime",
    "payRate",
    "billRate",
    "otMultiplier",
    "dtMultiplier",
    "otBillRate",
    "dtBillRate",
    "perDiemRate",
    "eligibleHours",
    "eligibleDays",
    "fixedPerDiem",
    "perDiemOverride",
    "extras",
    "deductions",
    "serviceFee",
    "billPerDiem",
    "billAdjustment",
  ];
  return (
    <dialog
      className="concept-editor"
      ref={ref}
      onCancel={onClose}
      aria-labelledby="concept-editor-title"
    >
      <header>
        <div>
          <small>WEEKLY OVERRIDE</small>
          <h2 id="concept-editor-title">{row.sourceName}</h2>
        </div>
        <button aria-label="Close worker editor" onClick={onClose}>
          <X size={20} />
        </button>
      </header>
      <p>
        Changes apply to this week. Permanent defaults require an explicit save.
      </p>
      <fieldset disabled={disabled}>
        <label className="concept-check">
          <input
            type="checkbox"
            checked={row.paymentIncluded !== false}
            onChange={(e) => onChange("paymentIncluded", e.target.checked)}
          />
          Include in UTS payroll
        </label>
        {row.paymentIncluded === false && (
          <label>
            Payroll Exclusion Reason
            <textarea
              value={row.paymentExclusionReason || ""}
              onChange={(e) =>
                onChange("paymentExclusionReason", e.target.value)
              }
            />
            <small>
              Hours and billing remain on the CTS invoice. This worker receives
              no payment in this payroll.
            </small>
          </label>
        )}
        <label>
          Worker
          <select
            value={row.workerId}
            onChange={(e) => onChange("workerId", e.target.value)}
          >
            <option value="">Select worker</option>
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
                {suggestions.some((s) => s.id === w.id) ? " · suggested" : ""}
              </option>
            ))}
          </select>
        </label>
        <button disabled={!row.workerId} onClick={onRemember}>
          Remember confirmed name equivalence
        </button>
        <label>
          Project
          <input
            value={row.project}
            onChange={(e) => onChange("project", e.target.value)}
          />
        </label>
        <label>
          Employment Type
          <select
            value={row.employmentType}
            onChange={(e) => onChange("employmentType", e.target.value)}
          >
            <option value="">Review</option>
            <option>1099</option>
            <option>W2</option>
          </select>
        </label>
        <label>
          Per Diem Type
          <select
            value={row.perDiemType}
            onChange={(e) => onChange("perDiemType", e.target.value)}
          >
            <option value="">Review</option>
            {["none", "hourly", "daily", "fixed"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <div className="concept-fields">
          {fields.map((key) => (
            <label key={key}>
              {labels[key]}
              <input
                inputMode="decimal"
                type="number"
                min="0"
                step="any"
                value={row[key] ?? ""}
                onChange={(e) => onChange(key, e.target.value)}
              />
            </label>
          ))}
        </div>
        <label>
          Gusto Contractor
          <select
            value={row.gustoCode}
            onChange={(e) => onChange("gustoCode", e.target.value)}
          >
            <option value="">Import template / select contractor</option>
            {template.map((t, i) => (
              <option key={i} value={t.worker_code} disabled={!t.worker_code}>
                {t.first_name} {t.last_name} {t.business_name}
                {!t.worker_code ? " · missing worker_code" : ""}
              </option>
            ))}
          </select>
        </label>
        {row.gustoCode && !template.length && (
          <p>
            Saved identifier retained. Reimport the template before exporting.
          </p>
        )}
        {["payFrom", "notes", "hoursReason", "billingReason"].map((key) => (
          <label key={key}>
            {labels[key]}
            <textarea
              rows={2}
              value={row[key] || ""}
              onChange={(e) => onChange(key, e.target.value)}
            />
          </label>
        ))}
        <label className="concept-check">
          <input
            type="checkbox"
            checked={!!row.billingConfirmed}
            onChange={(e) => onChange("billingConfirmed", e.target.checked)}
          />
          I verified bill rates, additional service fee and billed per diem.
        </label>
        <label className="concept-check">
          <input
            type="checkbox"
            checked={!!row.paymentConfirmed}
            onChange={(e) => onChange("paymentConfirmed", e.target.checked)}
          />
          I verified payment rules, per diem and extras for this week.
        </label>
        {row.employmentType === "W2" && (
          <label className="concept-check">
            <input
              type="checkbox"
              checked={!!row.w2Reviewed}
              onChange={(e) => onChange("w2Reviewed", e.target.checked)}
            />
            W2 gross pay reviewed separately. Taxes, employer costs and net pay
            are outside Concept.
          </label>
        )}
        <div className="concept-actions">
          <button onClick={() => onDefault("worker")} disabled={!row.workerId}>
            Save Worker Defaults
          </button>
          <button onClick={() => onDefault("project")} disabled={!row.project}>
            Save Project Defaults
          </button>
        </div>
      </fieldset>
      <dl className="concept-line-totals">
        {[
          "regularPay",
          "overtimePay",
          "doubleTimePay",
          "perDiem",
          "totalPay",
          "totalBilling",
        ].map((k) => (
          <div key={k}>
            <dt>{labels[k]}</dt>
            <dd>{dollars(amount[k])}</dd>
          </div>
        ))}
      </dl>
    </dialog>
  );
}
export default function ConceptPage() {
  const { access } = useAccess();
  const [allowed, setAllowed] = useState(null),
    [directory, setDirectory] = useState(emptyDirectory);
  const [doc, setDoc] = useState(null),
    [week, setWeek] = useState("2026-11-29"),
    [template, setTemplate] = useState([]);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [saveState, setSaveState] = useState("No draft selected");
  const [query, setQuery] = useState(""),
    [project, setProject] = useState(""),
    [type, setType] = useState(""),
    [exceptionsOnly, setExceptionsOnly] = useState(false),
    [group, setGroup] = useState(true);
  const [selected, setSelected] = useState(null),
    [audit, setAudit] = useState([]),
    [busy, setBusy] = useState(false);
  const queue = useRef(Promise.resolve()),
    versions = useRef(new Map()),
    saved = useRef(new Map()),
    blocked = useRef(false),
    generation = useRef(0),
    current = useRef(doc);
  const ctsInput = useRef(null),
    gustoInput = useRef(null),
    gustoFile = useRef(null);
  useEffect(() => {
    current.current = doc;
  }, [doc]);
  useEffect(() => {
    let active = true;
    conceptAccess()
      .then(async (ok) => {
        if (!active) return;
        setAllowed(ok);
        if (ok) {
          const d = await loadConceptDirectory();
          if (active) setDirectory(d);
        }
      })
      .catch(() => {
        if (active) {
          setAllowed(false);
          setError(
            "Concept is unavailable. Apply its isolated migration to a test database and verify administrator access.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [access?.user?.id]);
  function persist(snapshot, reason = "") {
    const startedGeneration = generation.current;
    const job = queue.current.then(async () => {
      if (startedGeneration !== generation.current) return snapshot;
      if (blocked.current)
        throw new Error(
          "Saving stopped after a conflict or error. Reload the saved payroll before continuing.",
        );
      const signature = fingerprint(snapshot);
      if (saved.current.get(snapshot.id) === signature && !reason)
        return snapshot;
      setSaveState("Saving…");
      const record = await saveConceptPayroll(
        snapshot,
        versions.current.get(snapshot.id),
        reason,
      );
      versions.current.set(snapshot.id, record.version);
      saved.current.set(snapshot.id, signature);
      if (
        current.current?.id === snapshot.id &&
        fingerprint(current.current) === signature
      )
        setSaveState("Saved");
      setDirectory((d) => ({
        ...d,
        history: [
          {
            id: record.id,
            week_ending: record.weekEnding,
            status: record.status,
            version: record.version,
          },
          ...d.history.filter((h) => h.id !== record.id),
        ].sort((a, b) => b.week_ending.localeCompare(a.week_ending)),
      }));
      return record;
    });
    queue.current = job.catch((e) => {
      if (startedGeneration !== generation.current) return;
      blocked.current = true;
      setSaveState("Save failed");
      setError(e.message);
    });
    return job;
  }
  useEffect(() => {
    if (
      busy ||
      blocked.current ||
      !doc ||
      doc.status !== "Draft" ||
      saved.current.get(doc.id) === fingerprint(doc)
    )
      return;
    const timer = setTimeout(() => {
      if (current.current?.id === doc.id) void persist(doc).catch(() => {});
    }, 700);
    return () => clearTimeout(timer);
    // persist serializes writes and reads versions from refs.
  }, [doc, busy]);
  useEffect(() => {
    const handler = (e) => {
      if (
        current.current &&
        saved.current.get(current.current.id) !== fingerprint(current.current)
      ) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);
  useEffect(
    () => () => {
      const latest = current.current;
      // Finish the latest draft write when navigating within the app. A browser
      // close still uses beforeunload while an unsaved version is outstanding.
      if (
        latest?.status === "Draft" &&
        !blocked.current &&
        saved.current.get(latest.id) !== fingerprint(latest)
      )
        void persist(latest).catch(() => {});
    },
    [],
  );
  const issues = useMemo(() => (doc ? validatePayroll(doc) : []), [doc]);
  const totals = useMemo(
    () => summary(doc?.rows || [], doc?.adjustments || []),
    [doc],
  );
  const locked = doc?.status !== "Draft",
    activeRow = doc?.rows.find((r) => r.id === selected);
  const projects = [...new Set(doc?.rows.map((r) => r.project) || [])].sort();
  const filtered = (doc?.rows || []).filter(
    (r) =>
      (!query ||
        `${r.sourceName} ${directory.workers.find((w) => w.id === r.workerId)?.name || ""}`
          .toLowerCase()
          .includes(query.toLowerCase())) &&
      (!project || r.project === project) &&
      (!type || r.employmentType === type) &&
      (!exceptionsOnly || validateLine(r, doc.rows).length),
  );
  if (group)
    filtered.sort(
      (a, b) =>
        a.project.localeCompare(b.project) ||
        a.sourceName.localeCompare(b.sourceName),
    );
  function changeRow(id, key, value) {
    setDoc((d) => ({
      ...d,
      rows: d.rows.map((r) => {
        if (r.id !== id) return r;
        let patch = { [key]: value };
        if (
          !["paymentConfirmed", "billingConfirmed", "w2Reviewed"].includes(key)
        )
          patch = {
            ...patch,
            paymentConfirmed: false,
            billingConfirmed: false,
            w2Reviewed: false,
          };
        if (key === "workerId")
          patch = {
            ...Object.fromEntries(
              termKeys
                .filter(
                  (k) => !["billRate", "otBillRate", "dtBillRate"].includes(k),
                )
                .map((k) => [k, ""]),
            ),
            ...assignmentTerms(value, directory, r.project),
            billRate: r.billRate,
            otBillRate: r.otBillRate,
            dtBillRate: r.dtBillRate,
            ...patch,
            gustoCode: "",
          };
        return { ...r, ...patch };
      }),
    }));
    setSaveState("Unsaved changes");
  }
  async function run(action) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function openPayroll(id) {
    if (doc && !blocked.current) await persist(doc);
    await queue.current;
    const next = await loadConceptPayroll(id);
    blocked.current = false;
    versions.current.set(id, next.version);
    saved.current.set(id, fingerprint(next));
    setDoc(next);
    setWeek(next.weekEnding);
    setSelected(null);
    setSaveState("Saved");
    setAudit(await payrollAudit(id));
  }
  async function cancelWorkspace() {
    const active = current.current;
    const discard = active?.status === "Draft";
    if (
      discard &&
      !window.confirm(
        "Discard this draft and clear the workspace? It will be removed from Payroll History. Its audit trail is retained.",
      )
    )
      return;
    generation.current += 1;
    current.current = null;
    await queue.current;
    try {
      if (discard && versions.current.has(active.id)) {
        await discardConceptPayroll(active.id, versions.current.get(active.id));
        versions.current.delete(active.id);
        saved.current.delete(active.id);
        setDirectory((d) => ({
          ...d,
          history: d.history.filter((h) => h.id !== active.id),
        }));
      }
    } catch (e) {
      current.current = active;
      blocked.current = true;
      setSaveState("Discard failed");
      throw e;
    }
    setDoc(null);
    setTemplate([]);
    gustoFile.current = null;
    setSelected(null);
    setAudit([]);
    setQuery("");
    setProject("");
    setType("");
    setExceptionsOnly(false);
    setGroup(true);
    blocked.current = false;
    setSaveState("No draft selected");
    setNotice(
      discard
        ? "Draft discarded. Workspace cleared."
        : "Workspace cleared. Saved payrolls remain in Payroll History.",
    );
  }
  async function createPayroll() {
    if (doc && !blocked.current) await persist(doc);
    if (blocked.current)
      throw new Error(
        "Reload the saved payroll before creating another draft.",
      );
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(week) ||
      new Date(`${week}T12:00:00Z`).getUTCDay() !== 0
    )
      throw new Error("Select a Sunday Week Ending.");
    const existing = directory.history.find((h) => h.week_ending === week);
    if (existing) return openPayroll(existing.id);
    const next = newPayroll(week);
    const record = await persist(next);
    setDoc(record);
    setSaveState("Saved");
    setAudit([]);
  }
  async function importCts(file) {
    if (!file || !doc || locked) return;
    if (doc.rows.length)
      throw new Error(
        "This draft already contains CTS hours. Reimport is blocked to prevent overwriting edits.",
      );
    const sheets = await readImportFile(file),
      candidates = sheets.filter((s) =>
        s.data.some(
          (r) => String(r[0]).trim().toUpperCase() === "EMPLOYEE NAME",
        ),
      );
    if (candidates.length !== 1)
      throw new Error(
        "Select a report containing exactly one CTS hours sheet.",
      );
    const report = parseCtsRows(candidates[0].data);
    if (report.weekEnding !== doc.weekEnding)
      throw new Error("CTS Week Ending does not match the selected payroll.");
    const rows = report.entries.map((source) => {
      const match = matchWorker(
          source.sourceName,
          directory.workers,
          directory.aliases,
        ),
        terms = assignmentTerms(match.worker?.id, directory, source.project);
      const line = newLine(source, terms);
      line.workerId = match.worker?.id || "";
      const people = template.filter(
        (t) =>
          directory.aliases.some(
            (a) =>
              a.source_key === `gusto:${t.worker_code}` &&
              a.worker_id === line.workerId,
          ) ||
          nameKey(`${t.first_name} ${t.last_name}`) ===
            nameKey(match.worker?.name || source.sourceName),
      );
      if (people.length === 1) line.gustoCode = people[0].worker_code;
      return line;
    });
    setDoc((d) => ({
      ...d,
      rows,
      adjustments: report.adjustments,
      sourceTotal: report.sourceTotal,
    }));
    setSaveState("Unsaved changes");
    setNotice(
      "CTS hours imported. Review worker matches, assignment terms and invoice adjustments.",
    );
  }
  async function importGusto(file) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024)
      throw new Error("Select a Gusto template smaller than 10 MB.");
    const people = parseGustoTemplate(await file.text());
    gustoFile.current = file;
    setTemplate(people);
    if (doc && !locked)
      setDoc((d) => ({
        ...d,
        rows: d.rows.map((r) => {
          const matches = people.filter(
            (t) =>
              directory.aliases.some(
                (a) =>
                  a.source_key === `gusto:${t.worker_code}` &&
                  a.worker_id === r.workerId,
              ) ||
              nameKey(`${t.first_name} ${t.last_name}`) ===
                nameKey(
                  directory.workers.find((w) => w.id === r.workerId)?.name ||
                    r.sourceName,
                ),
          );
          return {
            ...r,
            gustoCode: people.some((t) => t.worker_code === r.gustoCode)
              ? r.gustoCode
              : matches.length === 1
                ? matches[0].worker_code
                : "",
          };
        }),
      }));
    setNotice("Gusto template loaded in memory. Tax identifiers discarded.");
  }
  async function transition(status, reason = "") {
    if (["Reviewed", "Approved"].includes(status) && issues.length)
      throw new Error("Resolve all critical exceptions first.");
    await persist(doc);
    const next = await persist({ ...doc, status }, reason);
    setDoc(next);
    setSaveState("Saved");
    setAudit(await payrollAudit(doc.id));
  }
  async function exportGusto() {
    if (!gustoFile.current)
      throw new Error("Import the original Gusto template before exporting.");
    const result = gustoCsv(doc, template, await gustoFile.current.text()),
      next = { ...doc, status: doc.status === "Paid" ? "Paid" : "Exported" };
    await persist(
      next,
      `Gusto CSV generated: ${result.contractors} contractors; ${result.total} cents. Download requested.`,
    );
    setDoc(next);
    downloadFile(result.csv, `concept-gusto-${doc.weekEnding}.csv`);
    setAudit(await payrollAudit(doc.id));
  }
  async function invoice() {
    const csv = conceptInvoiceCsv(doc);
    await persist(doc, "CTS invoice CSV generated. Download requested.");
    downloadFile(csv, `concept-cts-invoice-${doc.weekEnding}.csv`);
    setAudit(await payrollAudit(doc.id));
  }
  async function permanentDefault(scope) {
    const terms = Object.fromEntries(
      termKeys
        .filter((k) => activeRow[k] !== "" && activeRow[k] != null)
        .map((k) => [k, activeRow[k]]),
    );
    await saveDefaults(
      scope,
      scope === "worker" ? activeRow.workerId : nameKey(activeRow.project),
      terms,
    );
    setDirectory(await loadConceptDirectory());
    setNotice(
      `${scope === "worker" ? "Worker" : "Project"} defaults saved for future drafts. Historical payrolls are unchanged.`,
    );
  }
  const metrics = [
    "workers",
    "regular",
    "overtime",
    "doubleTime",
    "physicalHours",
    "regularPay",
    "overtimePay",
    "doubleTimePay",
    "perDiem",
    "extras",
    "deductions",
    "totalPay",
    "totalBilling",
    "grossProfit",
  ].map((k) => [
    labels[k],
    ["workers", "regular", "overtime", "doubleTime", "physicalHours"].includes(
      k,
    )
      ? totals[k]
      : dollars(totals[k]),
  ]);
  metrics.push(
    [
      "Gross Margin · Payroll Only",
      totals.grossMargin == null
        ? "—"
        : `${(totals.grossMargin * 100).toFixed(2)}%`,
    ],
    [
      "Profit / Physical Hour",
      totals.profitPerHour == null
        ? "—"
        : dollars(Math.round(totals.profitPerHour * 100)),
    ],
    ["Pending Exceptions", issues.length],
  );
  if (!allowed)
    return (
      <main className="concept-page">
        <section className="concept-card">
          <ShieldCheck />
          <h1>Concept</h1>
          <p>
            {allowed === null
              ? "Checking payroll administrator access…"
              : "Payroll administrator access and the Concept database migration are required."}
          </p>
          {error && <p role="alert">{error}</p>}
        </section>
      </main>
    );
  return (
    <main className="concept-page">
      <header className="concept-header">
        <div>
          <p className="concept-kicker">UTS OPERATIONS / EXPERIMENTAL</p>
          <h1>
            Concept <span>Payroll Management Center</span>
          </h1>
          <p>Import hours. Resolve exceptions. Review every payment.</p>
        </div>
        <span className="concept-pill">{doc?.status || "Workspace"}</span>
      </header>
      {error && (
        <div role="alert" className="concept-alert">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="concept-notice">
          {notice}
        </div>
      )}
      <section
        className="concept-card concept-toolbar"
        aria-label="Payroll actions"
      >
        <label>
          Week Ending
          <input
            type="date"
            value={week}
            onChange={(e) => setWeek(e.target.value)}
            disabled={busy}
          />
        </label>
        <button disabled={busy} onClick={() => run(createPayroll)}>
          <Plus size={16} />
          Create New Payroll
        </button>
        <button
          disabled={busy || !doc || locked}
          onClick={() => ctsInput.current.click()}
        >
          <Upload size={16} />
          Import CTS Hours
        </button>
        <button disabled={busy} onClick={() => gustoInput.current.click()}>
          <Upload size={16} />
          Import Gusto Template
        </button>
        <button disabled={busy} onClick={() => run(cancelWorkspace)}>
          <X size={16} />
          Cancel
        </button>
        <input
          hidden
          ref={ctsInput}
          type="file"
          accept=".xlsx,.csv"
          onChange={(e) => {
            const f = e.target.files[0];
            e.target.value = "";
            void run(() => importCts(f));
          }}
        />
        <input
          hidden
          ref={gustoInput}
          type="file"
          accept=".csv"
          onChange={(e) => {
            const f = e.target.files[0];
            e.target.value = "";
            void run(() => importGusto(f));
          }}
        />
        <span role="status" className="concept-save">
          {saveState}
        </span>
      </section>
      {doc ? (
        <>
          <section className="concept-card">
            <div className="concept-section-title">
              <h2>
                Payroll Summary <small>{doc.weekEnding}</small>
              </h2>
              {totals.incomplete && (
                <span className="concept-pill warning">
                  Incomplete · partial totals
                </span>
              )}
            </div>
            <div className="concept-metrics">
              {metrics.map(([label, value]) => (
                <div key={label}>
                  <small>{label}</small>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
            <p className="concept-muted">
              Worker and hour totals include UTS payroll participants. Billing
              retains explicitly excluded CTS workers. Gross profit and margin
              compare billing with gross payroll only. Employer taxes, insurance
              and other expenses are excluded. These figures are not net profit.
            </p>
            <details>
              <summary>Breakdown by project and employment type</summary>
              <div className="concept-breakdowns">
                {[
                  ["Project", projects],
                  ["Employment Type", ["1099", "W2", "Billing only"]],
                ].map(([label, values]) => (
                  <div key={label}>
                    <h3>{label}</h3>
                    {values.map((v) => {
                      const s = summary(
                        doc.rows.filter(
                          (r) =>
                            (label === "Project"
                              ? r.project
                              : r.paymentIncluded === false
                                ? "Billing only"
                                : r.employmentType) === v,
                        ),
                      );
                      return (
                        <p key={v}>
                          <span>{v}</span>
                          <b>
                            {s.workers} workers · {dollars(s.totalPay)} payroll
                            · {dollars(s.totalBilling)} billing
                          </b>
                        </p>
                      );
                    })}
                  </div>
                ))}
              </div>
            </details>
          </section>
          <section className="concept-card">
            <div className="concept-section-title">
              <h2>Draft Payroll</h2>
              <span>{doc.rows.length} assignments</span>
            </div>
            <div className="concept-filters">
              <input
                aria-label="Search workers"
                placeholder="Search workers…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                aria-label="Filter project"
                value={project}
                onChange={(e) => setProject(e.target.value)}
              >
                <option value="">All projects</option>
                {projects.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              <select
                aria-label="Filter employment type"
                value={type}
                onChange={(e) => setType(e.target.value)}
              >
                <option value="">All types</option>
                <option>1099</option>
                <option>W2</option>
              </select>
              <label className="concept-check">
                <input
                  type="checkbox"
                  checked={group}
                  onChange={(e) => setGroup(e.target.checked)}
                />
                Group by project
              </label>
              <label className="concept-check">
                <input
                  type="checkbox"
                  checked={exceptionsOnly}
                  onChange={(e) => setExceptionsOnly(e.target.checked)}
                />
                Exceptions only
              </label>
            </div>
            {!doc.rows.length ? (
              <p className="concept-empty">
                Import the original CTS report for {doc.weekEnding} to prepare
                this draft.
              </p>
            ) : (
              <div
                className="concept-table-scroll"
                tabIndex={0}
                aria-label="Editable payroll table"
              >
                <table>
                  <thead>
                    <tr>
                      {[
                        "Worker / Project",
                        "Type",
                        "REG",
                        "OT",
                        "DT",
                        "Pay Rate",
                        "Bill Rate",
                        "Per Diem",
                        "Total Pay",
                        "Service Fee",
                        "Total Billing",
                        "Validation",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r) => {
                      const a = calculateLine(r),
                        errors = validateLine(r, doc.rows);
                      return (
                        <tr key={r.id}>
                          <td>
                            <button
                              className="concept-worker"
                              onClick={() => setSelected(r.id)}
                            >
                              {directory.workers.find(
                                (w) => w.id === r.workerId,
                              )?.name || r.sourceName}
                            </button>
                            <small>{r.project}</small>
                          </td>
                          <td>
                            {r.paymentIncluded === false
                              ? "Billing only"
                              : r.employmentType || "Review"}
                          </td>
                          {[
                            "regular",
                            "overtime",
                            "doubleTime",
                            "payRate",
                            "billRate",
                          ].map((k) => (
                            <td key={k}>
                              <input
                                aria-label={`${r.sourceName} ${k}`}
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                value={r[k] ?? ""}
                                disabled={locked || busy}
                                onChange={(e) =>
                                  changeRow(r.id, k, e.target.value)
                                }
                              />
                            </td>
                          ))}
                          <td>{dollars(a.perDiem)}</td>
                          <td>
                            <strong>{dollars(a.totalPay)}</strong>
                          </td>
                          <td>{dollars(a.serviceFee)}</td>
                          <td>{dollars(a.totalBilling)}</td>
                          <td>
                            <button
                              className={
                                errors.length
                                  ? "concept-status-error"
                                  : "concept-status-ok"
                              }
                              onClick={() => setSelected(r.id)}
                            >
                              {errors.length
                                ? `${errors.length} exceptions`
                                : "Ready"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <details open={issues.length > 0}>
              <summary>
                Validation · {issues.length} critical exceptions
              </summary>
              <ul className="concept-exceptions">
                {issues.map((issue, i) => (
                  <li key={i}>
                    {issue.id ? (
                      <button onClick={() => setSelected(issue.id)}>
                        {doc.rows.find((r) => r.id === issue.id)?.sourceName}:{" "}
                        {issue.message}
                      </button>
                    ) : (
                      issue.message
                    )}
                  </li>
                ))}
              </ul>
            </details>
          </section>
          <section className="concept-card">
            <h2>CTS Invoice Adjustments</h2>
            <p className="concept-muted">
              Footer per diem charges from CTS are billed separately from worker
              per diem. Verify each charge.
            </p>
            {doc.adjustments.map((a, i) => (
              <div className="concept-adjustment" key={i}>
                <span>{a.description}</span>
                <strong>{dollars(Math.round(Number(a.amount) * 100))}</strong>
                <label className="concept-check">
                  <input
                    type="checkbox"
                    checked={a.confirmed}
                    disabled={locked || busy}
                    onChange={(e) =>
                      setDoc((d) => ({
                        ...d,
                        adjustments: d.adjustments.map((v, j) =>
                          j === i ? { ...v, confirmed: e.target.checked } : v,
                        ),
                      }))
                    }
                  />
                  Verified
                </label>
              </div>
            ))}
            <label>
              Invoice Reconciliation Reason
              <textarea
                value={doc.reconciliationReason || ""}
                disabled={locked || busy}
                onChange={(e) =>
                  setDoc((d) => ({
                    ...d,
                    reconciliationReason: e.target.value,
                  }))
                }
              />
            </label>
          </section>
          <section className="concept-card concept-actions">
            <button
              disabled={busy || locked || issues.length > 0}
              onClick={() => run(() => transition("Reviewed"))}
            >
              Mark Reviewed
            </button>
            <button
              disabled={busy || doc.status !== "Reviewed" || issues.length > 0}
              onClick={() => run(() => transition("Approved"))}
            >
              Approve Payroll
            </button>
            <button
              disabled={
                busy ||
                !["Approved", "Exported", "Paid"].includes(doc.status) ||
                issues.length > 0
              }
              onClick={() => run(exportGusto)}
            >
              <Download size={16} />
              Export to Gusto
            </button>
            <button
              disabled={
                busy ||
                !["Approved", "Exported", "Paid"].includes(doc.status) ||
                issues.length > 0
              }
              onClick={() => run(invoice)}
            >
              Generate CTS Invoice
            </button>
            {doc.status === "Exported" && (
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Confirm that payment was completed outside Concept. This action does not execute payments.",
                    )
                  )
                    void run(() =>
                      transition("Paid", "Explicitly confirmed paid"),
                    );
                }}
              >
                Confirm Paid
              </button>
            )}
            {locked && (
              <button
                disabled={busy}
                onClick={() => {
                  const reason = window.prompt(
                    "Reason for reopening this payroll (at least 5 characters):",
                  );
                  if (reason?.trim().length >= 5)
                    void run(() => transition("Draft", reason.trim()));
                }}
              >
                Reopen for Revision
              </button>
            )}
            <button disabled={busy} onClick={() => run(() => persist(doc))}>
              Save Now
            </button>
            <button
              disabled={busy || !versions.current.has(doc.id)}
              onClick={() => run(() => openPayroll(doc.id))}
            >
              <RefreshCw size={16} />
              Reload Saved
            </button>
          </section>
        </>
      ) : (
        <section className="concept-card concept-empty">
          <h2>Prepare a new payroll</h2>
          <p>
            Select a Sunday Week Ending and create a draft, or open a saved
            payroll below.
          </p>
        </section>
      )}
      <section className="concept-card">
        <h2>Payroll History</h2>
        <div className="concept-history">
          {directory.history.map((h) => (
            <button
              disabled={busy}
              key={h.id}
              onClick={() => run(() => openPayroll(h.id))}
            >
              {h.week_ending}
              <span>
                {h.status} · v{h.version}
              </span>
            </button>
          ))}
          {!directory.history.length && <p>No Concept payrolls saved.</p>}
        </div>
        {doc && (
          <details>
            <summary>
              Audit trail · {audit.length} events{" "}
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => setAudit(await payrollAudit(doc.id)))
                }
              >
                Refresh
              </button>
            </summary>
            {audit.map((a) => (
              <details key={a.id}>
                <summary>
                  {new Date(a.created_at).toLocaleString()} · {a.action}
                </summary>
                <p>Responsible user: {a.actor}</p>
                <p>{a.reason}</p>
                <pre>
                  {JSON.stringify(
                    { before: a.old_value, after: a.new_value },
                    null,
                    2,
                  )}
                </pre>
              </details>
            ))}
          </details>
        )}
      </section>
      {activeRow && (
        <EditPanel
          key={activeRow.id}
          row={activeRow}
          workers={directory.workers}
          template={template}
          disabled={locked || busy}
          onClose={() => setSelected(null)}
          onChange={(k, v) => changeRow(activeRow.id, k, v)}
          onRemember={() =>
            run(async () => {
              await rememberAlias(activeRow.sourceName, activeRow.workerId);
              if (activeRow.gustoCode)
                await rememberGustoLink(
                  activeRow.gustoCode,
                  activeRow.workerId,
                );
              setDirectory(await loadConceptDirectory());
              setNotice(
                "Confirmed CTS equivalence and selected Gusto match saved.",
              );
            })
          }
          onDefault={(scope) => run(() => permanentDefault(scope))}
        />
      )}
    </main>
  );
}

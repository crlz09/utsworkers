import ConceptBreakdown from "../components/ConceptBreakdown";
import ConceptPaidAdjustments, {ExpectedAdjustments} from "../components/ConceptPaidAdjustments";
import {mergeCts,highlightedRows,preliminaryCsv} from "../lib/conceptPreliminary";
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
  rememberConfirmedAliases,
  rememberGustoLink,
  rememberGustoLinks,
  saveConceptPayroll,
  saveDefaults,
} from "../lib/conceptRepository";
import {
  applyEmployeeTerms,
  currentWeekEnding,
  employeeTerms,
  paymentIssues,
} from "../lib/conceptWorkflow";
import { resolveConceptRow } from "../lib/conceptRowActions";
import { billingSourceForDraft, conceptInvoiceSource, conceptOpeningStep } from "../lib/conceptInvoice";
import CtsWeeklyPage from "./CtsWeeklyPage";
import ConceptEmployees from "../components/ConceptEmployees";
import ConceptCtsStage from "../components/ConceptCtsStage";
import ConceptPayrollStage from "../components/ConceptPayrollStage";
import ConceptGustoStage from "../components/ConceptGustoStage";
import ConceptPaystubStage from "../components/ConceptPaystubStage";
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
    ...(doc.ctsStage ? {ctsStage:doc.ctsStage,ctsVersion:doc.ctsVersion} : {}),
    ...(doc.ctsInvoiceSource ? { ctsInvoiceSource: doc.ctsInvoiceSource } : {}),
    removedRows: doc.removedRows || [],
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
  matchingWorkers: [],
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
const assignmentTerms = employeeTerms;
function EditPanel({
  row,
  workers,
  matchingWorkers,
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
    suggestions = matchWorker(row.sourceName, matchingWorkers).suggestions;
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
            {row.workerId && !matchingWorkers.some((w) => w.id === row.workerId) && <option value={row.workerId} disabled hidden>{workers.find((w) => w.id === row.workerId)?.name || row.sourceName} · saved match</option>}
            {matchingWorkers.map((w) => (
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
    [week, setWeek] = useState(currentWeekEnding),
    [template, setTemplate] = useState([]);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [saveState, setSaveState] = useState("No draft selected");
  const [view, setView] = useState("payroll"),
    [step, setStep] = useState(1);
  const [selected, setSelected] = useState(null),
    [audit, setAudit] = useState([]),
    [busy, setBusy] = useState(false);
  const queue = useRef(Promise.resolve()),
    versions = useRef(new Map()),
    saved = useRef(new Map()),
    blocked = useRef(false),
    generation = useRef(0),
    current = useRef(doc);
  const [importStage,setImportStage]=useState("parcial");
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
        return {
          ...snapshot,
          version: versions.current.get(snapshot.id) ?? snapshot.version,
        };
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
      ) {
        setSaveState("Saved");
        setDoc((d) =>
          d?.id === snapshot.id && fingerprint(d) === signature
            ? { ...d, version: record.version }
            : d,
        );
      }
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
  const issues = useMemo(() => (doc ? paymentIssues(doc) : []), [doc]);
  const preliminary=doc?.ctsStage==="parcial";
  const ctsBlocked=preliminary || doc?.rows.some(r=>r.ctsConflict || r.ctsPending);
  const locked = doc?.status !== "Draft",
    activeRow = doc?.rows.find((r) => r.id === selected);
  function changeRow(id, key, value) {
    setDoc((d) => ({
      ...d,
      rows: d.rows.map((r) => {
        if (r.id !== id) return r;
        let patch = { [key]: value };
        if (
          ![
            "paymentConfirmed",
            "billingConfirmed",
            "w2Reviewed",
            "gustoCode",
          ].includes(key)
        )
          patch = {
            ...patch,
            paymentConfirmed: false,
            billingConfirmed: [
              "workerId",
              "project",
              "regular",
              "overtime",
              "doubleTime",
              "billRate",
              "otBillRate",
              "dtBillRate",
              "serviceFee",
              "billPerDiem",
              "billAdjustment",
              "billingReason",
              "paymentIncluded",
            ].includes(key)
              ? false
              : r.billingConfirmed,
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
        if (["workerId", "project"].includes(key)) patch.duplicateOverrideReason = "";
        if(key==="acceptCts") patch={...r.sourceHours,ctsConflict:false,utsEntered:false,paymentConfirmed:false,w2Reviewed:false,billingConfirmed:false,hoursReason:""};
        if(["regular","overtime","doubleTime"].includes(key) && r.ctsPending) patch.utsEntered=true;
        const next = { ...r, ...patch };
        if (
          [
            "regular",
            "overtime",
            "doubleTime",
            "workerId",
            "perDiemType","acceptCts",
          ].includes(key) &&
          next.perDiemType === "hourly"
        )
          next.eligibleHours =
            Number(next.regular) +
            Number(next.overtime) +
            Number(next.doubleTime);
        if (["workerId", "perDiemType"].includes(key)) {
          next.perDiemOverride = "";
          next.eligibleDays = "";
        }
        return next;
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
    setView("payroll");
    setStep(conceptOpeningStep(next));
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
    setStep(1);
    setTemplate([]);
    gustoFile.current = null;
    setSelected(null);
    setAudit([]);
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
    setStep(1);
    setSaveState("Saved");
    setAudit([]);
  }
  async function importCts(file) {
    if (!file || !doc || locked) return;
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
    const invoiceSource = conceptInvoiceSource(candidates[0].data, file.name, doc.weekEnding);
    if (report.weekEnding !== doc.weekEnding)
      throw new Error("CTS Week Ending does not match the selected payroll.");
    const yellow = await highlightedRows(file);
    const stage = importStage;
    const premium = report.entries.filter(r=>r.overtime>0 && r.otBillRate === (r.billRate-invoiceSource.fee)*2 && r.otBillRate>0);
    if(premium.length && window.confirm("El Excel indica tarifa doble en "+premium.map(r=>r.sourceName+" ("+r.overtime+" h)").join(", ")+". ¿Aplicar doble tiempo solo a la factura CTS? El pago UTS no cambia.")){
      for(const source of premium){
        const entry=invoiceSource.entries[report.entries.indexOf(source)];
        if(entry.overtime){entry.doubleTime=entry.overtime;entry.overtime=0;}
      }
      invoiceSource.notes="Tarifa doble del Excel confirmada para facturación CTS. Verificar redondeos antes de facturar.";
    }
    const incoming = report.entries.map((source) => {
      const match = matchWorker(
          source.sourceName,
          directory.matchingWorkers,
          directory.aliases,
        ),
        terms = assignmentTerms(match.worker?.id, directory, source.project);
      const line = applyEmployeeTerms(newLine(source, terms), terms);
      const raw=candidates[0].data[source.sourceRow-1];
      line.ctsPending=yellow.has(source.sourceRow) || [raw[2],raw[3]].every(v=>v==null||v==="");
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
    if(stage!=="parcial" && incoming.some(r=>r.ctsPending))
      throw new Error("Hay filas amarillas o sin horas. Importa como parcial o solicita la versión final con ceros explícitos.");
    const {rows,changes,removed}=mergeCts(doc.rows,incoming);
    const adjustments=report.adjustments.map(a=>({...a,confirmed:doc.adjustments.some(old=>old.confirmed&&old.description===a.description&&old.amount===a.amount)}));
    if(doc.rows.length && !window.confirm("Actualizar CTS · "+stage+" · "+changes.length+" cambios (REG/OT/DT)\n"+
        changes.join("\n")+"\nTotal CTS: "+doc.sourceTotal+" → "+report.sourceTotal+"\nRevisa cargos y bajas. ¿Aplicar esta versión?")) return;
    setDoc((d)=>({...d,rows,adjustments,ctsStage:stage,ctsVersion:(d.ctsVersion||0)+1,
      removedRows:[...(d.removedRows||[]),...removed],sourceTotal:report.sourceTotal,
      reconciliationReason:"",ctsInvoiceSource:invoiceSource}));
    setSaveState("Unsaved changes");
    setImportStage("parcial");
    setNotice("CTS "+stage+" · "+rows.filter(r=>r.ctsPending).length+" pendientes. Revisa los cambios antes de continuar.");
  }
  async function importGusto(file) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024)
      throw new Error("Select a Gusto template smaller than 10 MB.");
    const people = parseGustoTemplate(await file.text());
    gustoFile.current = file;
    setTemplate(people);
    if (doc && ["Draft", "Reviewed", "Approved"].includes(doc.status))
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
    if(ctsBlocked && status!=="Draft") throw new Error("Primero importa el CTS final y resuelve las discrepancias.");
    if (["Reviewed", "Approved"].includes(status) && issues.length)
      throw new Error("Resolve all critical exceptions first.");
    await persist(doc);
    const next = await persist({ ...doc, status }, reason);
    setDoc(next);
    if (status === "Approved") setStep(4);
    setSaveState("Saved");
    setAudit(await payrollAudit(doc.id));
  }
  async function exportGusto() {
    if (!gustoFile.current)
      throw new Error("Import the original Gusto template before exporting.");
    const result = gustoCsv(doc, template, await gustoFile.current.text()),
      next = { ...doc, status: doc.status === "Paid" ? "Paid" : "Exported" };
    const record = await persist(
      next,
      `Gusto CSV generated: ${result.contractors} contractors; ${result.total} cents. Download requested.`,
    );
    setDoc(record);
    setSaveState("Saved");
    setNotice(
      "CSV de Gusto generado. Continúa a la etapa 4 para preparar los paystubs.",
    );
    downloadFile(result.csv, `concept-gusto-${doc.weekEnding}.csv`);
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
      directory.defaults.find(
        (d) =>
          d.scope === scope &&
          d.scope_key ===
            (scope === "worker"
              ? activeRow.workerId
              : nameKey(activeRow.project)),
      )?.version,
    );
    setDirectory(await loadConceptDirectory());
    setNotice(
      `${scope === "worker" ? "Worker" : "Project"} defaults saved for future drafts. Historical payrolls are unchanged.`,
    );
  }
  async function newWorkspace() {
    if (blocked.current)
      throw new Error("Recarga la nómina guardada antes de cambiar de semana.");
    if (doc) await persist(doc);
    await queue.current;
    current.current = null;
    setDoc(null);
    setSelected(null);
    setAudit([]);
    setStep(1);
    setView("payroll");
    setWeek(currentWeekEnding());
    setSaveState("No draft selected");
  }
  async function confirmCts(readOnly) {
    if (!readOnly) {
      const aliases = doc.rows
        .filter((r) => r.workerId)
        .map((r) => ({
          source_key: nameKey(r.sourceName),
          worker_id: r.workerId,
        }));
      await rememberConfirmedAliases(aliases);
      setDoc((d) => ({
        ...d,
        rows: d.rows.map((r) => ({ ...r, billingConfirmed: true })),
        adjustments: d.adjustments.map((a) => ({ ...a, confirmed: true })),
      }));
      setDirectory(await loadConceptDirectory());
    }
    setStep(2);
  }
  function applyRules() {
    setDoc((d) => ({
      ...d,
      rows: d.rows.map((r) =>
        r.workerId
          ? applyEmployeeTerms(
              r,
              assignmentTerms(r.workerId, directory, r.project),
            )
          : r,
      ),
    }));
    setNotice(
      "Reglas aplicadas al borrador. Revisa los días de per diem y confirma de nuevo los pagos.",
    );
  }
  function setGustoMatch(workerId, code) {
    if (!["Draft", "Reviewed", "Approved"].includes(doc.status)) return;
    setDoc((d) => ({
      ...d,
      rows: d.rows.map((r) =>
        r.workerId === workerId ? { ...r, gustoCode: code } : r,
      ),
    }));
  }
  function reopen() {
    const reason = window.prompt(
      "Motivo para reabrir esta nómina (mínimo 5 caracteres):",
    );
    if (reason?.trim().length >= 5)
      void run(() => transition("Draft", reason.trim()));
  }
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
    <main className="concept-page concept-workflow">
      <header className="concept-header">
        <div>
          <p className="concept-kicker">UTS OPERATIONS</p>
          <h1>
            Concept <span>Weekly Payroll Center</span>
          </h1>
          <p className="concept-muted">
            De las horas CTS a los paystubs, paso a paso.
          </p>
        </div>
        <span className="concept-pill">{doc?.status || "Workspace"}</span>
      </header>
      <nav className="concept-workspace-tabs" aria-label="Secciones de Concept">
        {[
          ["payroll", "Nómina semanal"],
          ["employees", "Empleados"],
          ["history", "Historial"],
        ].map(([key, label]) => (
          <button
            key={key}
            aria-current={view === key ? "page" : undefined}
            disabled={busy}
            onClick={() => {
              setView(key);
              setSelected(null);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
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
      {view === "employees" && (
        <ConceptEmployees
          directory={directory}
          onRefresh={async () => setDirectory(await loadConceptDirectory())}
          onNotice={setNotice}
        />
      )}
      {view === "payroll" && (
        <>
          <section
            className="concept-card concept-toolbar"
            aria-label="Acciones de nómina semanal"
          >
            {doc ? (
              <>
                <div className="concept-selected-week">
                  <small>WEEK ENDING</small>
                  <strong>{doc.weekEnding}</strong>
                </div>
                <button disabled={busy} onClick={() => run(newWorkspace)}>
                  <Plus size={16} />
                  Nueva nómina
                </button>
              </>
            ) : (
              <>
                <label>
                  CTS Week Ending
                  <input
                    aria-label="Week Ending"
                    type="date"
                    value={week}
                    disabled={busy}
                    onChange={(e) => setWeek(e.target.value)}
                  />
                </label>
                <button
                  className="concept-primary"
                  disabled={busy}
                  onClick={() => run(createPayroll)}
                >
                  <Plus size={16} />
                  Crear nómina
                </button>
              </>
            )}
            {doc && (
              <button disabled={busy} onClick={() => run(() => persist(doc))}>
                Guardar ahora
              </button>
            )}
            {doc && (
              <button
                disabled={busy || !versions.current.has(doc.id)}
                onClick={() => run(() => openPayroll(doc.id))}
              >
                <RefreshCw size={16} />
                Recargar guardado
              </button>
            )}
            <button
              disabled={busy || !doc}
              onClick={() => run(cancelWorkspace)}
            >
              <X size={16} />
              Cancel
            </button>
            <span role="status" className="concept-save">
              {saveState}
            </span>
          </section>
          {doc && <ExpectedAdjustments key={doc.weekEnding} doc={doc}/>}
          {doc?.status === "Paid" && <ConceptPaidAdjustments workers={directory.workers} key={doc.id} doc={doc} busy={busy}/>}
          {doc?.rows.length > 0 && doc.status !== "Paid" && <ConceptBreakdown key={doc.id} doc={doc} workers={directory.workers} busy={busy}/>}
          <nav className="concept-steps" aria-label="Proceso de nómina semanal">
            {[
              [1, "Cargar CTS", "Horas y empleados"],
              [2, "Generar factura", "Factura semanal CTS"],
              [3, "Nómina UTS", "Tarifas y per diem"],
              [4, "CSV de Gusto", "Revisar y exportar"],
              [5, "Paystubs", "Generar y descargar"],
            ].map(([n, title, hint]) => {
              const disabled =
                busy ||
                (ctsBlocked && [2,4,5].includes(n)) ||
                (n > 1 && !doc?.rows.length) ||
                (n === 4 &&
                  !["Approved", "Exported", "Paid"].includes(doc?.status)) ||
                (n === 5 && !["Exported", "Paid"].includes(doc?.status));
              return (
                <button
                  key={n}
                  className={step === n ? "active" : ""}
                  aria-current={step === n ? "step" : undefined}
                  disabled={disabled}
                  onClick={() => {
                    setStep(n);
                    setSelected(null);
                  }}
                >
                  <span className="concept-step-number">{n}</span>
                  <span>
                    <strong>{title}</strong>
                    <small>{hint}</small>
                  </span>
                </button>
              );
            })}
          </nav>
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
          {!doc ? (
            <section className="concept-card concept-empty">
              <Upload size={36} />
              <h2>Prepara la nómina de la semana</h2>
              <p>
                Selecciona un domingo Week Ending y crea la nómina. También
                puedes continuar una nómina guardada desde Historial.
              </p>
              <button disabled={busy} onClick={() => setView("history")}>
                Ver historial
              </button>
            </section>
          ) : (
            <>
              {doc.ctsStage && <div className="concept-alert">
                <strong>CTS {doc.ctsStage} · v{doc.ctsVersion}</strong> · {doc.rows.filter(r=>r.ctsPending&&!r.utsEntered).length} esperando CTS · {doc.rows.filter(r=>r.ctsPending&&r.utsEntered).length} con horas UTS · {doc.rows.filter(r=>r.ctsConflict).length} discrepancias
                {ctsBlocked && <p>Solo preparación. Factura, aprobación, Gusto y paystubs bloqueados.</p>}
                {preliminary && <button onClick={()=>downloadFile(preliminaryCsv(doc),"PRELIMINAR-"+doc.weekEnding+".csv")}>CSV preliminar</button>}
              </div>}
              {step === 1 && (
                <ConceptCtsStage
                  key={doc.id+":"+doc.ctsVersion}
                  doc={doc}
                  directory={directory}
                  busy={busy}
                  importStage={importStage} onStage={setImportStage}
                  onImport={() => ctsInput.current.click()}
                  onChange={changeRow}
                  onEdit={setSelected}
                  onReason={(value) =>
                    setDoc((d) => ({ ...d, reconciliationReason: value }))
                  }
                  onConfirm={(readOnly) => ctsBlocked ? setStep(3) : run(() => confirmCts(readOnly))}
                />
              )}
              {step === 2 && !ctsBlocked && <CtsWeeklyPage key={doc.id} embedded weekEnding={doc.weekEnding} sourceReport={billingSourceForDraft(doc.ctsInvoiceSource, doc.rows)} onContinue={() => setStep(3)} />}
              {step === 3 && (
                <ConceptPayrollStage
                  key={doc.id}
                  doc={doc}
                  directory={directory}
                  busy={busy}
                  issues={ctsBlocked?[{message:"CTS final y conciliación requeridos."},...issues]:issues}
                  onChange={changeRow}
                  onEdit={setSelected}
                  onResolve={(id, action, reason) => setDoc(d => resolveConceptRow(d, id, action, reason))}
                  onApply={applyRules}
                  onConfirmRows={(ids) =>
                    setDoc((d) => ({
                      ...d,
                      rows: d.rows.map((r) =>
                        ids.includes(r.id)
                          ? { ...r, paymentConfirmed: true }
                          : r,
                      ),
                    }))
                  }
                  onTransition={(status) => run(() => transition(status))}
                  onEmployees={() => setView("employees")}
                  onReopen={reopen}
                />
              )}
              {step === 4 && (
                <>
                  <ConceptGustoStage
                    doc={doc}
                    template={template}
                    directory={directory}
                    busy={busy}
                    onImport={() => gustoInput.current.click()}
                    onMatch={setGustoMatch}
                    onExport={() => run(exportGusto)}
                    onRemember={() =>
                      run(async () => {
                        if (validatePayroll(doc).length)
                          throw new Error(
                            "Revisa las coincidencias antes de guardarlas.",
                          );
                        await persist(doc);
                        await rememberGustoLinks(doc.rows);
                        setDirectory(await loadConceptDirectory());
                        setNotice(
                          "Coincidencias de Gusto guardadas para próximas semanas.",
                        );
                      })
                    }
                    onBack={() => setStep(3)}
                  />
                  {["Exported", "Paid"].includes(doc.status) && (
                    <div className="concept-actions concept-stage-actions">
                      <button
                        className="concept-primary"
                        disabled={busy}
                        onClick={() => setStep(5)}
                      >
                        Continuar a paystubs
                      </button>
                    </div>
                  )}

                </>
              )}
              {step === 5 && (
                <ConceptPaystubStage
                  key={`${doc.id}:${doc.version}`}
                  doc={doc}
                  directory={directory}
                  onWorking={setBusy}
                  onGenerated={async () => setAudit(await payrollAudit(doc.id))}
                />
              )}
              {step === 5 && doc.status === "Exported" && (
                <section className="concept-card">
                  <details>
                    <summary>Estado del pago fuera de Concept</summary>
                    <p className="concept-muted">
                      Exportar un CSV o generar un paystub no ejecuta pagos.
                      Marca el pago solo cuando se haya completado en Gusto.
                    </p>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            "¿Confirmas que el pago se completó fuera de Concept?",
                          )
                        )
                          void run(() =>
                            transition("Paid", "Explicitly confirmed paid"),
                          );
                      }}
                    >
                      Confirmar pago completado
                    </button>
                  </details>
                </section>
              )}
            </>
          )}
        </>
      )}
      {view === "history" && (
        <section className="concept-card">
          <div className="concept-section-title">
            <div>
              <p className="concept-kicker">NÓMINAS GUARDADAS</p>
              <h2>Historial</h2>
            </div>
            <button disabled={busy} onClick={() => run(newWorkspace)}>
              <Plus size={16} />
              Nueva nómina
            </button>
          </div>
          <div className="concept-history">
            {directory.history.map((h) => (
              <button
                disabled={busy}
                key={h.id}
                onClick={() => run(() => openPayroll(h.id))}
              >
                <strong>{h.week_ending}</strong>
                <span>
                  {h.status} · v{h.version}
                </span>
              </button>
            ))}
            {!directory.history.length && (
              <p className="concept-empty">
                Todavía no hay nóminas de Concept guardadas.
              </p>
            )}
          </div>
          {doc && (
            <details>
              <summary>
                Auditoría de {doc.weekEnding} · {audit.length} eventos
              </summary>
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => setAudit(await payrollAudit(doc.id)))
                }
              >
                Actualizar auditoría
              </button>
              {audit.map((a) => (
                <details key={a.id}>
                  <summary>
                    {new Date(a.created_at).toLocaleString()} · {a.action}
                  </summary>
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
      )}
      {activeRow && view === "payroll" && (
        <EditPanel
          key={activeRow.id}
          row={activeRow}
          workers={directory.workers}
          matchingWorkers={directory.matchingWorkers}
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
              setNotice("Coincidencia confirmada y guardada.");
            })
          }
          onDefault={(scope) => run(() => permanentDefault(scope))}
        />
      )}
    </main>
  );
}

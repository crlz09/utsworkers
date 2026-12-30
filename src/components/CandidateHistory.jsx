import { lazy, Suspense, useState, useEffect } from "react";
import { History } from "lucide-react";
import { supabase } from "../lib/supabase";
import { candidateHistory } from "../lib/candidateHistory";
import "./CandidateHistory.css";
const Preview = lazy(() => import("./StatementPreview"));

export default function CandidateHistory({
  workerId,
  notes,
  payroll,
  supervisor,
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="details-section candidate-history"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <History size={18} /> Candidate history
      </summary>
      {open && (
        <Events
          key={workerId + ":" + payroll + ":" + supervisor}
          workerId={workerId}
          notes={notes}
          payroll={payroll}
          supervisor={supervisor}
        />
      )}
    </details>
  );
}

function Events({ workerId, notes, payroll, supervisor }) {
  const [data, setData] = useState(null),
    [group, setGroup] = useState("All"),
    [count, setCount] = useState(12),
    [statement, setStatement] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const sources = [
      [
        "projects",
        "cts_job_candidates",
        "id,created_at,placed_at,candidate_status,hiring_mode,job:cts_jobs!cts_job_candidates_cts_job_id_fkey(level_type)",
      ],
      [
        "documents",
        "worker_documents",
        "id,uploaded_at,document_type,document_name",
      ],
    ];
    if (supervisor)
      sources.push([
        "audit",
        "audit_events",
        "id,created_at,action,entity_type,changed_fields,before_data,after_data",
      ]);
    if (payroll)
      sources.push([
        "payments",
        "contractor_paystub_history",
        "id,assignment_id,project_name,period_end,payment_date,finalized_at,hourly_rate,net_payment,payment_method",
      ]);
    if (payroll)
      sources.push([
        "w2",
        "concept_payrolls",
        "week_ending,lines:payload->rows",
      ]);
    const payload = { failed: [] };
    Promise.all(
      sources.map(async ([key, table, fields]) => {
        const rows = [];
        for (let start = 0; ; start += 250) {
          const source = supabase.from(table).select(fields);
          let request =
            key === "w2"
              ? source
                  .eq("status", "Paid")
                  .contains("payload", {
                    rows: [{ workerId, employmentType: "W2" }],
                  })
              : source.eq("worker_id", workerId);
          if (key === "payments") request = request.eq("is_current", true);
          const { data, error } = await request
            .order("id")
            .range(start, start + 249)
            .abortSignal(controller.signal);
          if (error) {
            payload.failed.push(key);
            break;
          }
          if (key === "w2") {
            for (const record of data) {
              for (const line of record.lines || []) {
                if (
                  line.workerId === workerId &&
                  line.employmentType === "W2" &&
                  line.paymentIncluded !== false
                )
                  rows.push({ week: record.week_ending, line });
              }
            }
          } else rows.push(...data);
          if (data.length < 250 || controller.signal.aborted) break;
        }
        payload[key] = rows;
      }),
    ).then(() => {
      if (!controller.signal.aborted) setData(payload);
    });
    return () => controller.abort();
  }, [workerId, payroll, supervisor]);
  if (!data) return <p role="status">Loading history…</p>;
  const events = candidateHistory({ ...data, notes }).filter(
    (e) => group === "All" || e.group === group,
  );
  return (
    <>
      <div className="history-tools">
        <select
          aria-label="Filter history"
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            setCount(12);
          }}
        >
          {[
            "All",
            "Contacts",
            "Projects",
            "Rates",
            "Documents",
            ...(payroll ? ["Payments"] : []),
          ].map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <span>{events.length} events</span>
      </div>
      {data.failed.length > 0 && (
        <p role="alert">History unavailable for {data.failed.join(", ")}.</p>
      )}
      <small>
        Contacts include logged notes.{" "}
        {supervisor
          ? "Reminders and rate changes use available audit records. "
          : ""}
        {payroll
          ? "Payments show current 1099 statements and gross W2 amounts marked paid in Concept."
          : ""}
      </small>
      <ol>
        {events.slice(0, count).map((e, i) => (
          <li key={i}>
            <time dateTime={e.date}>
              {new Date(
                e.date.length === 10 ? e.date + "T12:00:00" : e.date,
              ).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </time>
            <div>
              <small>{e.group}</small>
              <strong>{e.title}</strong>
              <div>{e.text}</div>
              {e.stub && (
                <button onClick={() => setStatement(e.stub)}>
                  View paystub
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>
      {!events.length && <p>No recorded events for this filter.</p>}
      {events.length > count && (
        <button onClick={() => setCount(count + 12)}>Show more</button>
      )}
      {statement && (
        <Suspense fallback="Opening…">
          <Preview
            key={statement}
            id={statement}
            onClose={() => setStatement("")}
          />
        </Suspense>
      )}
    </>
  );
}

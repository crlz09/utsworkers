import { useState, useRef, useEffect, lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { Search, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { operationsSearch, searchTerm } from "../lib/operationsSearch";
import "./OperationsSearch.css";
const Preview = lazy(() => import("./StatementPreview"));
export default function OperationsSearch({ payroll, onClose }) {
  const dialog = useRef(null);
  const [query, setQuery] = useState(""),
    [groups, setGroups] = useState(null),
    [statement, setStatement] = useState("");
  const term = searchTerm(query);
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const next = await operationsSearch(
          supabase,
          term,
          payroll,
          controller.signal,
        );
        if (!controller.signal.aborted) setGroups(next);
      } catch {
        if (!controller.signal.aborted)
          setGroups([{ label: "Search", error: true, rows: [] }]);
      }
    }, 260);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, payroll]);
  return (
    <dialog
      className="ops-lookup"
      aria-label="Search UTS"
      ref={dialog}
      onCancel={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header>
        <Search size={20} />
        <input
          autoFocus
          aria-label="Search UTS"
          maxLength={90}
          value={query}
          placeholder="Search UTS…"
          onChange={(e) => {
            if (searchTerm(e.target.value) !== term) setGroups(null);
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing)
              dialog.current
                .querySelector(".ops-results :is(a,button)")
                ?.click();
          }}
        />
        <button aria-label="Close search" onClick={onClose}>
          <X />
        </button>
      </header>
      <div className="ops-results" aria-live="polite">
        {term.length < 2 ? (
          <p>
            Candidates, projects, invoices{payroll ? " and paystubs" : ""} ·
            Type at least two characters. Dates use MM/DD/YYYY.
          </p>
        ) : !groups ? (
          <p>Searching…</p>
        ) : (
          <>
            {!groups.some((g) => g.rows.length || g.error) && (
              <p>No matches found.</p>
            )}
            {groups.map(
              (g) =>
                (g.error || g.rows.length > 0) && (
                  <section key={g.label}>
                    <h3>{g.label}</h3>
                    {g.error && <p>Unable to search this section.</p>}
                    {g.rows.map((r) => {
                      const content = (
                        <>
                          <strong>{r.title || "Untitled"}</strong>
                          <small>{r.detail}</small>
                        </>
                      );
                      return r.path ? (
                        <Link key={r.id} to={r.path} onClick={onClose}>
                          {content}
                        </Link>
                      ) : (
                        <button key={r.id} onClick={() => setStatement(r.id)}>
                          {content}
                        </button>
                      );
                    })}
                  </section>
                ),
            )}
          </>
        )}
      </div>
      {payroll && statement && (
        <Suspense fallback="Loading…">
          <Preview
            key={statement}
            id={statement}
            onClose={() => setStatement("")}
          />
        </Suspense>
      )}
    </dialog>
  );
}

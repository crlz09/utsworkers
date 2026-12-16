import Papa from "papaparse";

export const GUSTO_HEADERS = [
  "last_name",
  "first_name",
  "business_name",
  "worker_code",
  "ssn/ein",
  "hourly_rate",
  "hours",
  "flat_amount",
  "bonus",
  "reimbursement",
  "tips",
  "cash_tips",
  "invoice_number",
  "note",
];
export const normalizeName = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
export const nameKey = (value) =>
  normalizeName(value).split(" ").sort().join(" ");
export function matchWorker(name, workers, aliases = []) {
  const alias = aliases.find((a) => a.source_key === nameKey(name));
  const exact = workers.filter((w) =>
    alias ? w.id === alias.worker_id : nameKey(w.name) === nameKey(name),
  );
  const tokens = normalizeName(name).split(" ");
  const suggestions = exact.length
    ? exact
    : workers.filter((w) => {
        const other = normalizeName(w.name).split(" ");
        return tokens.filter((t) => other.includes(t)).length >= 2;
      });
  return {
    worker: exact.length === 1 ? exact[0] : null,
    suggestions,
    status:
      exact.length > 1
        ? "Ambiguous match"
        : exact.length === 1
          ? "Matched"
          : "Unmatched worker",
  };
}
export function parseGustoTemplate(text) {
  const parsed = Papa.parse(text, { skipEmptyLines: "greedy" });
  if (parsed.errors.length)
    throw new Error("Invalid Gusto CSV. Check quoting and column counts.");
  const [headers, ...records] = parsed.data;
  if (JSON.stringify(headers) !== JSON.stringify(GUSTO_HEADERS))
    throw new Error(
      "Gusto headers or column order do not match the original contractor template.",
    );
  const codes = new Set();
  return records.map((values) => {
    if (values.length !== headers.length)
      throw new Error("Invalid Gusto row length.");
    // Allowlist: tax identifiers and payment amounts never enter application state.
    const row = Object.fromEntries(
      ["last_name", "first_name", "business_name", "worker_code"].map((k) => [
        k,
        String(values[headers.indexOf(k)] ?? ""),
      ]),
    );
    if (row.worker_code && codes.has(row.worker_code))
      throw new Error("Duplicate worker_code in Gusto template.");
    if (row.worker_code) codes.add(row.worker_code);
    return row;
  });
}
const value = (v, required = false, signed = false) => {
  if (v == null || v === "") return required ? null : 0;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,]/g, ""));
  if (!Number.isFinite(n) || (!signed && n < 0))
    throw new Error("CTS contains invalid or negative numeric values.");
  return n;
};
export function parseCtsRows(rows) {
  const h = rows.findIndex(
    (r) =>
      normalizeName(r[0]) === "employee name" &&
      normalizeName(r[1]) === "contractor",
  );
  if (h < 0 || normalizeName(rows[h + 1]?.[3]) !== "ot hours")
    throw new Error(
      "Select the original CTS EMPLOYEE NAME / CONTRACTOR report, not the UTS payroll breakdown.",
    );
  const date = String(rows[h + 1]?.[0]).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!date) throw new Error("CTS Week Ending date is missing.");
  const weekEnding = `${date[3]}-${date[1].padStart(2, "0")}-${date[2].padStart(2, "0")}`;
  const calendarDate = new Date(`${weekEnding}T12:00:00Z`);
  if (
    !Number.isFinite(calendarDate.getTime()) ||
    calendarDate.toISOString().slice(0, 10) !== weekEnding ||
    calendarDate.getUTCDay() !== 0
  )
    throw new Error("CTS Week Ending must be a valid Sunday.");
  const totalRow = rows.find((r) =>
    String(r[8] ?? "")
      .toUpperCase()
      .startsWith("TOTAL DUE"),
  );
  if (!totalRow) throw new Error("CTS TOTAL DUE row is missing.");
  const footerDate = String(totalRow[8]).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (
    footerDate &&
    `${footerDate[3]}-${footerDate[1].padStart(2, "0")}-${footerDate[2].padStart(2, "0")}` !==
      weekEnding
  )
    throw new Error("CTS header and total have different Week Ending dates.");
  const entries = [],
    adjustments = [];
  for (let i = h + 2; i < rows.indexOf(totalRow); i++) {
    const r = rows[i];
    if (r[0] && r[1]) {
      entries.push({
        sourceRow: i + 1,
        sourceName: String(r[0]).trim(),
        project: String(r[1]).trim(),
        regular: value(r[2]),
        overtime: value(r[3]),
        doubleTime: 0,
        billRate: value(r[5], true),
        otBillRate: value(r[6], true),
        dtBillRate: null,
        serviceFee: value(r[11]),
        billPerDiem: value(r[4]) * value(r[7]),
        sourceBilling: value(r[8]) + value(r[9]) + value(r[10]) + value(r[11]),
        sourceNotes: String(r[12] ?? ""),
        billingConfirmed: false,
      });
    } else if (
      typeof r[8] === "string" &&
      r[9] != null &&
      !r[8].toUpperCase().startsWith("TOTAL")
    ) {
      adjustments.push({
        description: r[8],
        amount: value(r[9], false, true),
        confirmed: false,
      });
    }
  }
  if (!entries.length) throw new Error("CTS report has no workers.");
  return {
    weekEnding,
    entries,
    adjustments,
    sourceTotal: value(totalRow[9], true),
  };
}
export async function readImportFile(file) {
  if (file.size > 10 * 1024 * 1024)
    throw new Error("Select a file smaller than 10 MB.");
  if (/\.csv$/i.test(file.name)) {
    const parsed = Papa.parse(await file.text(), { skipEmptyLines: "greedy" });
    if (parsed.errors.length) throw new Error("Invalid CSV.");
    return [{ sheet: file.name, data: parsed.data }];
  }
  if (!/\.xlsx$/i.test(file.name))
    throw new Error("Use an .xlsx or .csv file.");
  // Scoped patched reader: 9.3.5 fails on workbooks without shared strings.
  // Keep the existing Weekly Payroll dependency and behavior unchanged.
  const { default: read } = await import("concept-excel-reader/universal");
  return read(await file.arrayBuffer());
}

export const CONCEPT_MATCH_STATUSES = ["placed", "sourced", "on_hold"];
// A worker may have multiple project assignments; any eligible assignment qualifies.
export function conceptMatchingWorkers(workers, assignments) {
  const ids = new Set(assignments
    .filter((a) => CONCEPT_MATCH_STATUSES.includes(String(a.candidate_status || "").trim().toLowerCase()))
    .map((a) => a.worker_id));
  return workers.filter((worker) => ids.has(worker.id));
}

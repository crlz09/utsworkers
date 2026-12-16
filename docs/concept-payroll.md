# Concept payroll

Experimental, independent `/concept` route. Weekly Payroll, paystub preparation,
CTS source RPCs, and existing invoice records remain unchanged.

## Architecture

The application uses React 19, Vite 8, React Router, Supabase Auth/Postgres,
Papa Parse, read-excel-file and pdf-lib. OperationsLayout supplies the existing
responsive navigation. AdminRoute requires an administrative session. Existing
payroll uses assignment compensation snapshots, CTS report RPCs and payroll
draft lines; invoices use separate snapshot records and PDF generation.

Concept reads worker names and placed CTS assignment compensation but writes only
`concept_*` tables. It uses `concept_can_access()`: an existing dedicated payroll
permission takes precedence; older installations without that column retain the
existing supervisor permission. Navigation and page access use the same RPC.
Weekly values are immutable snapshots after review; reopening requires a reason.
Draft versions use optimistic concurrency and serialized autosave. Rates resolve
project → worker/assignment → weekly override. Original files are never uploaded.
Gusto tax identifiers are omitted from parsed state and all persisted payloads.
The selected original CSV File exists only in memory and is reread during export
to preserve its original identifiers in the administrator's downloaded CSV.
Reloading requires importing the Gusto template again. No payment API is called.

## Implementation phases

1. Foundation: independent route, navigation, model and architecture.
2. Import: CTS parsing, name normalization and explicit aliases.
3. Engine: decimal arithmetic, editable draft, exceptions and summaries.
4. Export: original Gusto headers and independent CTS invoice download.
5. Persistence: isolated migration, audited state transitions and tests.
6. Verification: historical reconciliation, build and preview readiness.

## Database installation

Migration: `supabase/migrations/20261210010148_concept_payroll_workspace.sql`.
It is installed on the isolated `payroll-concept` Supabase branch
(`dmuwrobwtntucutfdvvh`) and, after explicit authorization to integrate Concept
into uts.services, on the existing UTS production Supabase project.
It adds four RLS-protected
tables (`concept_payrolls`, `concept_aliases`, `concept_defaults`, `concept_audit`)
and private validation/audit triggers. It does not update existing rows or tables.
Anonymous users have no access. Authenticated administrators cannot edit or
delete audit entries. Server triggers independently validate approval inputs,
state transitions, source reconciliation, deductions, exclusions and totals.
The only security-definer function appends audit records in an unexposed schema.
This migration was executed and exercised in isolated embedded Postgres (PGlite).
Hosted Supabase security advisors and authenticated PostgREST lifecycle checks
have also run against the isolated branch.

### Web test environment

The Vercel Preview overrides for `feature/payroll-concept` point only to this
test database. `VITE_CONCEPT_SANDBOX=true` enables dedicated Concept routes and a
test login. Other previews and Production environment variables are unchanged.
The sandbox displays a persistent test banner and has no navigation into
production modules. Its account is separate from production accounts; the
generated credentials are provided privately outside the repository.

Supabase's automatic branch initialization could not replay the existing
migration history because original application tables are missing from that
history. The manually installed `supabase/sandbox/concept_bootstrap.sql` supplies
only the minimum read-only directory and access tables required by Concept. It
refuses a database that already contains UTS application tables. This file is
deliberately outside `migrations/` and must never be applied to production.
The branch can retain a `MIGRATIONS_FAILED` provisioning label from that initial
replay; its database, Auth and REST services are separately verified operational.

The test directory contains a one-time snapshot of 36 placed owned workers:
names and assignment compensation only. No tax identifiers, bank details,
production credentials or historical payroll records were copied. Test changes
do not sync back. The test account is a payroll administrator only in this
isolated database. Existing production administrative permissions are unchanged.

## Supported workflows and limits

- Import the original CTS two-header XLSX/CSV format. Multi-sheet files must
  contain exactly one CTS report, and its Week Ending must match the draft.
- Exact normalized names and confirmed aliases may match automatically. Partial
  names are suggestions only. Multiple current assignments leave pay terms
  unresolved instead of selecting one arbitrarily.
- Every payment-affecting edit clears payment, billing and W2 confirmations.
  Weekly hours remain in the source categories; changes need an explanation.
- Per diem supports none, explicit hourly eligibility, explicit daily eligibility,
  fixed amounts and an override including zero. No days are inferred from hours.
- Explicitly exclude a CTS worker from UTS payroll with a reason to preserve their
  invoice billing without exporting a payment. Such exclusions require review.
- Service fees are explicit additional monetary amounts per assignment/week.
  CTS REG bill rates already include their regular fee; source OT fee amounts are
  preserved separately. No fee, multiplier or per diem policy is applied globally.
- Project and worker defaults are explicit saves for future drafts. Existing
  historical snapshots do not change when defaults or assignment rates change.
- Gusto exports only participating 1099 contractors, with exact original headers
  and identifier matching. It groups multiple projects only when rates agree and
  rounding reconciles. W2 employee submission, tax withholding and employer cost
  calculation remain in the established external employee payroll workflow.
- Positive deductions block approval/export until their external treatment is
  confirmed and implemented. They are never encoded as negative reimbursements.
- CSV invoice downloads are independent from existing UTS invoice records and
  never send an invoice. No payment or automatic Paid transition occurs.
- Reimport into a populated draft is blocked to prevent silent edit loss. Correct
  rows explicitly; file replacement/version comparison is a future enhancement.
- One Concept payroll per Sunday Week Ending. Reopen the saved version to revise.
- Cancel clears the workspace, imported Gusto template and filters. For a Draft,
  it confirms discard, stops pending autosaves, waits for an in-flight save and
  atomically marks that saved draft Cancelled using its current version. Cancelled
  drafts are hidden from Payroll History, cannot be edited/exported/reopened and
  do not occupy the week; a new draft can be started for that same week. Original
  snapshots and the cancellation event remain in the immutable audit trail.
  For Reviewed, Approved, Exported or Paid payrolls, Cancel only closes the screen
  and preserves the saved payroll. A failed/conflicting discard leaves the draft
  visible and requires reloading instead of silently dropping work.

## Historical validation: Week Ending 2026-11-29

`weekly breakdown 1129.xlsx` is final UTS payroll; the original
`UTS WK END 11-29-2026 (1).xlsx` is the confirmed CTS hours/billing source.
The third reference is the original Gusto contractor-payment CSV template.
The mistakenly attached multi-week workbook is excluded from the reference set;
its contents are not used to establish payroll rules or validation results.
Reconciliation uses only the confirmed CTS file, the standalone final UTS payroll
and the Gusto template.

| Control                                 |                        Result |
| --------------------------------------- | ----------------------------: |
| UTS workers                             |                            36 |
| UTS REG / OT / physical hours           |      1,141.75 / 80 / 1,221.75 |
| CTS REG / OT hours                      |                 1,169.75 / 80 |
| Calculated gross payable                |                    $48,032.75 |
| Historical total cost                   |                    $48,133.25 |
| Unexplained W2 cost difference          |                       $100.50 |
| Per diem / extras / deductions          | $7,677.50 / $1,544.00 / $0.00 |
| CTS invoice, including footer charges   |                    $53,742.00 |
| CTS invoice reconciliation difference   |                         $0.00 |
| Worker payment arithmetic discrepancies |                             0 |

The W2 payable is $1,319.50 while its cost cell is a hardcoded $1,420.00; its
meaning is unconfirmed. The engine keeps gross pay separate from employer cost
and does not force a match. CTS includes two workers absent from UTS payroll:
one 28-hour/$952 billing row and one zero-hour row. The UTS invoice summary is
$52,790, exactly $952 below CTS. This exclusion needs administrator confirmation;
Concept does not silently omit a source worker.

The source has $400 of additional OT service fees and $2,100 of separate footer
per diem charges. Gaylor per diem formulas apply $10 × (REG + OT) only to workers
explicitly flagged eligible, including the Lafayette assignments in this sample.
Other manual amounts are retained as historical values without inferring days.
Extras of $1,444 and $100 coexist with prior-week pending-payment notes; their
categorization needs confirmation before a new payment, even though arithmetic
matches. Ten CTS/name associations and ten 1099/Gusto name associations need
manual confirmation when using exact normalization alone. Suggestions in the
reconciliation report are explicitly unconfirmed.

Validation reproduces supplied pay arithmetic using historical rates, 1.5 OT,
per diem amounts and adjustments. It does not establish eligibility, bank
payment status, W2 net pay or the correctness of prior-week adjustments.
The detailed worker-level reports are generated outside Git with:

```sh
node scripts/reconcile-concept-payroll.mjs CTS.xlsx UTS.xlsx Gusto.csv /private/output [sheet]
```

## Checks

`node --test` includes synthetic engine/export/import coverage and a real isolated
Postgres migration test. The latter checks RLS denial, dedicated permission
precedence, optimistic conflicts, server validation, immutable reviewed/approved
snapshots, explicit Paid, reasoned reopening, payload allowlists and audit access.

`scripts/verify-concept-ui.mjs` uses synthetic auth/API responses against a local
Vite instance configured with `VITE_SUPABASE_URL=https://concept-preview.invalid`
and a synthetic anon key. It exercises import → edit → review → approve → Gusto
download → CTS invoice download → reopen → autosave → reload, and checks layouts
at 1194×834, 834×1194 and 390×844. It does not submit real payroll or write to a
hosted database. Supply `UTS_PLAYWRIGHT_MODULE` and `UTS_CHROME_PATH` as needed.

`scripts/verify-deployed-concept.mjs` additionally exercises the protected hosted
preview against real sandbox Auth and PostgREST. Verified: password login,
directory loading, import/edit/review/approval, Gusto and invoice downloads,
immutable approved fields, persistence after browser reload, seven audit events,
and anonymous API denial. Its production-request guard recorded zero requests
to the production Supabase project. It requires an external private access file
via `CONCEPT_TEST_ACCESS`; optional temporary Vercel share access stays outside
Git. Synthetic verification payrolls are removed after the check so the test
workspace starts empty.

The production build passes, with existing large-chunk/docx browser warnings.
Only App routing and the new navigation item touch shared application code;
Weekly Payroll and existing invoice implementations are unchanged.

## UTS integration

Concept is located immediately below Activity in the existing sidebar and uses
`/concept`. Its navigation item uses the existing dedicated payroll permission;
server RLS independently requires that permission. Production uses the existing
UTS login and worker directory. The separate protected preview retains its own
test database and test account.

The release incorporates the live production commit `4553506` into the feature
branch before deployment. Relative to that live baseline, changes to existing
application source are limited to the Concept route, lazy imports and sidebar
item. Weekly Payroll, paystubs, billing, authentication and the video module are
preserved. No merge into main is required for the authorized Vercel deployment.
The production migration only adds Concept tables/functions/policies. Its
authenticated draft-save, versioning, audit and invalid-review smoke test ran
inside a transaction that was rolled back; no test payrolls remained. Supabase
security advisors reported no findings for the new Concept objects.

`20261210020401_concept_cancel_draft.sql` adds the terminal Cancelled state and
replaces week uniqueness with a partial index over active payrolls. Its guard
permits discard only from Draft and keeps the cancelled audit snapshot immutable.
No existing payroll records are deleted by this migration. Browser regression
checks cover confirmation dismissal, pending-edit cancellation, an in-flight
autosave, history filtering after reload, restarting the same week and safely
closing an approved/exported payroll without discarding it.

The original XLSX reader (9.3.5) has a known failure for files without shared
strings. Concept uses the separately pinned `concept-excel-reader` npm alias
(9.3.18), which contains the upstream fix. Existing imports keep their original
reader version. The UI regression fixture deliberately uses inline strings to
exercise that case. See the [upstream issue](https://github.com/catamphetamine/read-excel-file/issues/124).

## Tablet payroll review

At viewport widths up to 1366px, stage 2 presents the existing payroll rows as
expandable worker cards. Each summary shows hours (including DT when present),
per diem, extras, total and validation status. Expand a card for the same weekly
inputs used by the desktop table; tap the worker name for the full override
editor. Search, pending filters, confirmation and approval keep their existing
validation and locking rules. The input state is shared across layouts, so
rotating or resizing does not discard edits or duplicate controls.

The sidebar's New candidate action scrolls with workspace links, above the fixed
footer. Finance uses its available content width to stack panels when the
expanded sidebar narrows a tablet. Wide finance tables scroll inside their own
positioned container, including their screen-reader labels.

Verification: synthetic local browser review at 834x1194, 1194x834 and 768x1024;
Finance page width equals viewport width with an expanded rail; menu scroll
reveals Concept and New candidate separately; a weekly extras edit changes its
card total and survives saving and reopening from History. Desktop at 1512px
retains the table. Physical iPad Safari and its on-screen keyboard still require
a device check. No production payrolls or paystubs are changed by this QA.

### Tablet paystub downloads

Concept stage 4 uses worker cards up to 1366px. Amounts and individual final PDF
downloads stay visible; expand Project and assignment to check its settings.
Ver paystub opens the same saved-final preview used by 1099 history.
Search and the unmatched-final filter affect only the visible list. The ZIP
action above the list always downloads all matching finals in the payroll and
remains blocked until every contractor has a matching final.

Payroll's 1099 Final history also uses cards on tablets. View opens a modal
statement preview with a sticky download/close header. Download page ZIP includes
only current finals on the visible history page (up to 20 records), excluding
replaced revisions; it is not a download of all search pages. Individual
historical PDFs remain available. Email actions retain their existing controls.

Synthetic browser QA verifies individual PDF downloads from Concept and the
history preview, and ZIP downloads from both screens. Each downloaded archive
contains three PDFs and excludes the replaced test revision; Concept's archive
still includes all three workers after filtering the list to one. Layouts were
checked at 834x1194, 1194x834 and 768x1024; desktop retains the table. Physical
iPad Safari file handling remains a device check. No new statements, payments
or emails are generated by these download checks.

## CTS employee matching eligibility

New CTS name matches and both employee selection controls use only workers with
at least one project assignment marked `placed`, `sourced` or `on_hold`.
Rejected-only workers and workers without those assignments are excluded.
The full worker directory remains available for historical labels and saved
payrolls. A previously selected worker who is no longer eligible is retained as
a hidden, disabled selected option, rather than silently changing the saved
payroll. Compensation defaults and paystub assignment eligibility still use the
existing placed/owned assignment query.

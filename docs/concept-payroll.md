# Concept payroll

Experimental, independent `/concept` route. Weekly Payroll, paystub preparation,
CTS source RPCs, and existing invoice records remain unchanged.

## Architecture

The application uses React 19, Vite 8, React Router, Supabase Auth/Postgres,
Papa Parse, read-excel-file and pdf-lib. OperationsLayout supplies the existing
responsive navigation. AdminRoute requires an administrative session. Existing
payroll uses assignment compensation snapshots, CTS report RPCs and payroll
draft lines; invoices use separate snapshot records and PDF generation.

Concept reads workers and placed CTS assignments but writes only `concept_*`
tables. Weekly values are immutable snapshots after approval. Draft versions
use optimistic concurrency. Rates resolve project → worker → weekly override.
No original files or tax identifiers are retained. Gusto templates exist only
in component memory; their tax identifier column is discarded at import.

## Implementation phases

1. Foundation: independent route, navigation, model and architecture.
2. Import: CTS parsing, name normalization and explicit aliases.
3. Engine: decimal arithmetic, editable draft, exceptions and summaries.
4. Export: original Gusto headers and independent CTS invoice download.
5. Persistence: isolated migration, audited state transitions and tests.
6. Verification: historical reconciliation, build and preview readiness.

# Finanzas

`/finance` shows weekly invoice margins, receivables, general expenses and an accumulated operating result. It is independent of Concept and does not make payments.

The result is invoice income minus payroll cost minus general expenses. Unpaid invoices count in the operating result and are shown separately as receivables. This is not a bank balance. General expenses are deducted once; adjustments already included in an invoice must not be added again. Notes about obligations remain outside the calculation until reviewed and entered appropriately.

The initial history is imported once from the authorized source. New records and edits are stored in Supabase; the source spreadsheet is not automatically synchronized or modified. Source links identify each imported row. Unknown expense amounts remain `null`, visibly mark the result provisional and do not silently become confirmed zeros.

Finance has its own membership list in the non-exposed `finance_private.allowed_users` table. It is provisioned for the two owner-approved Auth IDs outside source control. Payroll permissions, supervisor rights and editable user metadata do not grant Finance access. `finance_can_access` checks that membership. All tables enforce the same membership through RLS; `finance_snapshot` uses invoker permissions and reads one consistent snapshot. Anonymous access and non-member writes are denied.

Expense and invoice changes are versioned and audit logged. An expense can be canceled and restored without deleting its history. Stable insert IDs avoid duplicate records after uncertain network responses. Updates require the version last read. Changes to membership require a privileged database operator; there is no UI or public API to grant access.

Validation: `node --test test/finance.test.js test/payrollAccess.test.js`; production build; browser QA through `scripts/finance-preview-api.mjs` (loopback only, synthetic credentials); database access and rollback tests in `supabase/tests/finance_access.sql`. The preview API is not included in the application bundle and is never deployed as a service.

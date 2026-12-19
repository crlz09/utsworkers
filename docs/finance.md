# UTS Finance

UTS INVOICES is authoritative for billing, payroll and actual receipts. Allocate mixed receipts across G, repeat the Payment ID in H and set D on settlement. UTS SUMMARY uses actual receipts less payroll and expenses.

UTS EXPENSES rows created in Sheets stay editable only there. A Finance member may create an expense and edit a Finance-origin expense through finance_edit_expense with optimistic concurrency. The server derives ownership from provenance and finance_private.delivery, never the visible origin label. Finance is authoritative for these rows. Hidden column F stores the UUID. Do not remove IDs or sort partial rows. Notes entered in Finance remain private.

The database sends signed wake-ups via pg_net after commit. The standalone UTS Finance Sync Apps Script handles those, user edits and structural changes under a script lock. A five-minute Google trigger retries missed events and picks up API edits. The script reads Finance records from the uts-finance-sync Edge Function and posts both registers back after writing. Acknowledgement requires a matching ID, date, description, category and amount. Failed or overdue writes remain visible. Check finance_private.bridge last_ok and last_error, delivery.synced and Apps Script executions for diagnosis.

For a fresh installation deploy supabase/functions/uts-finance-sync with its custom authentication, then copy scripts/uts-finance-sync.gs into a private standalone project under the UTS account. Run setup, verify the logged pairing ID against the pending bridge record before approving just that ID, publish as a web app executing as the owner with a signed POST handler, set the approved endpoint, then rerun setup. Never disclose Script Properties or bridge secrets. Do not enable the former local task alongside the cloud sync. Refresh deployments after changing the script.

### Deleting a synchronized expense

Delete its row in UTS EXPENSES or clear A:E together. The script only requests pending versions and Finance rows whose IDs are still present. A shorter, validated register retires an acknowledged missing expense with an audited soft delete. Pending writes are retried. Missing identifiers on populated Finance rows or ambiguous replacements stop the import for review. Run supabase/tests/finance_sheet_deletion.sql in a provisioned database to check deletion and retry in a rolled-back transaction.

From Finance, tap a Finance-origin amount and confirm Eliminar gasto. The finance_delete_expense RPC checks membership, source and version. It archives the record and queues a signed notification. Removal-capable clients delete the entire matching row after checking the Finance UUID, origin and absence of unrelated values beyond F. Rows below move up. The next snapshot confirms absence. The deletion remains in the audit log. Run supabase/tests/finance_delete_expense.sql to verify permissions and compatibility.

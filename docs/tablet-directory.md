# Projects and Candidates on tablets

At viewport widths up to 1366px, Projects replaces its long project sidebar with
one native selector: All candidates, All projects, or an individual project with
location and assignment count. It changes only the existing view state. The full
sidebar remains on desktop and does not scroll the page when hidden on tablets.

Worker tables become labeled cards with the same contact information,
compensation editors, status controls and existing administrative permissions.
Tablet sorting controls use the existing sort state and direction toggle. The
all-projects table also becomes cards. Print layouts keep their original tables.

Candidates uses wrapping cards with full name, email, phone, state, status and
registration date. Its tablet sorting selector retains all original sort fields
and directions. Search and sorting continue to use the URL, preserving each
other's parameters. When the available content width reaches 900px, cards use
two columns; narrower tablet layouts use one. Desktop retains column headings.

Verification: local synthetic API with 23 projects, four workers, three
assignments, and long names/email addresses. Checked 834x1194, 1194x834 and
768x1024. Project selector stays around 100px tall, only the selected project's
workers are shown, compensation editing can be canceled, sort order changes,
and Candidates search survives sorting. No page width overflow at the checked
sizes. At 1512px the desktop sidebar, tables and directory column headings
return. Existing search, compensation and hiring-mode tests also pass.
No production records need to be edited for this verification. Physical iPad
Safari and its native selection/keyboard handling remain a device check.

## Hours and Billing

Hours uses its existing worker cards through 1366px, including iPad landscape.
Daily entries show their date and use 48px controls. CTS-source rows show REG,
OT and DT totals rather than disabled daily boxes; their existing review and
lock rules are unchanged. Import matching tables use labeled cards on tablets.

Billing offers a compact saved-invoice selector plus an expandable, bounded
history grid for the existing invoice actions. Saved invoices remain read only.
Its line items use cards, preserving section subtotals, signed credits, totals
and input handlers. A tablet review bar keeps the invoice number, total, CSV and
print/PDF actions available while reviewing. Desktop and print tables remain.

The UTS Week Ending screens also use a compact weekly-history selector and cards
for editable rows and invoice preview lines. Finalized reports retain their
locks. PDF generation and invoice calculations are unchanged.

Synthetic QA: edit/save/reopen a daily hours entry, display a locked CTS row,
load a saved invoice with a negative credit, export its CSV, and open a locked
weekly report. Checked 834x1194, 1194x834 and 768x1024, including expanded main
navigation; desktop tables return at 1512px. Existing hours import, weekly
report, invoice and PDF tests pass. Native iPad Safari and the print dialog
still require a physical device check. No real hours or invoices are edited,
approved, finalized or marked paid for this verification.

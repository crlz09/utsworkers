# Finance

UTS INVOICES in WEEKLY BREAKDOWN is the source for payment amounts, issue and payment dates, and payroll costs. For a mixed payment, allocate the deposit across column G and repeat the Payment ID in H. B is the invoice face value. Avoid counting its individual invoices again. Leave D blank until paid. Leave E blank for unknown costs. Finance includes receipts only. Unsettled differences appear as receivables.

The private singleton finance_private.cts_sheet holds the last successful read. Seed it with a verified Drive revision after a fresh migration. The local Codex task checks the Drive modification time every 15 minutes while available. Finance reloads on focus and every minute while visible. The displayed timestamp belongs to the source file. Billing and Concept retain their own history independently.

Finance members can add expenses with a confirmed amount. Existing expenses remain in finance_expenses. The task appends new expenses to UTS EXPENSES using the Finance UUID in hidden F. UTS SUMMARY calculates weekly and monthly net results. The private refresh_uts function accepts A:I plus physical row number and expense A:F, using numeric Sheets date serials and nulls for empty cells. Membership remains managed in finance_private.allowed_users. Run supabase/tests/finance_sheet.sql with a provisioned member to verify permissions in a rolled-back transaction.

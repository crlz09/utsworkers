# Payroll access

Payroll administration uses the server-owned `admin_permissions.can_access_payroll` permission, independent of other staff/supervisor privileges. It is granted to Carlos Molina (`carlosjmr12@gmail.com`) and Enmanuel Alana (`enmanuel2050@gmail.com`). All other accounts default to no Payroll access.

`public.can_access_payroll()` is an invoker function that reads only the signed-in user's permission row under RLS. Payroll tables/policies and RPC entry points use this permission. The navigation and `/payroll` page use the same flag. Paystub email authorization checks the permission server-side before reading finals, delivery logs or rendering PDFs. User metadata never authorizes access.

Worker self-service remains separate: employees can read their own paystubs through the existing ownership policy. This does not grant Payroll administration or access to other employees' records.

Migration: `20261202041500_payroll_admin_access.sql`. Deploy the updated paystub-email authorization and frontend after applying it. Other supervisor permissions remain unchanged.

Verification: `node --test test/payrollAccess.test.js test/paystubEmail.test.js`; `scripts/verify-payroll-access-db.mjs` checks the actual migration in isolated PGlite; `scripts/verify-payroll-access-ui.mjs` checks the four staff role combinations against mocked APIs, including direct route access and untrusted user metadata.

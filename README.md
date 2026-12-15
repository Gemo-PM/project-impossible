# Project Impossible

Personal finance app: debt payoff planner, payday budget, spending log and tracker.
One codebase runs on the web, as an Android app and as a Windows app. Data lives in Supabase.

## Run

```
npm install
npm run dev        # web, http://localhost:5173
npm test           # planner tests
npm run build      # web build in dist/
npm run desktop    # Windows/desktop window (Electron)
```

## Release

Bump `version` in `package.json`, `index.html` (application-version) and `src/config.js`, commit, then push a
`publish-vX.Y.Z` branch. The Release workflow builds the web ZIP, the Android APK and the Windows Setup exe,
and attaches them to a GitHub release `vX.Y.Z`.

## Database

Supabase project `gmjquwrywfwwwkpdmjjz`, schema `impossible` (migrations in `supabase/migrations/`).
The schema must be listed under Project Settings → Data API → Exposed schemas.

Tables: settings, wallets, payees, debts, debt_payments, bills, transactions, paydays, payday_allocations,
monthly_snapshots, goals, notifications, audit_log, payslips. Every table is private to its owner (row level security).
Triggers keep debt balances, wallet balances and the audit log up to date. A nightly job (23:50 PH time)
saves the month's snapshot.

Loans taken from salary (1.1.0): a debt with `salary_deducted` is paid by payroll. `apply_salary_deductions()`
records one payment per payday since `deducted_through`; the app calls it on load and a nightly job (23:45 PH time)
runs it for everyone. Take-home = gross pay − tax/government (first or second payday) − salary loans.
Payslips store numbers only, never files.

## Code

- `src/plan.js`: all the money logic (paydays, real interest, payoff orders, payday plan, cutoff suggestions).
- `src/views.js`: screens. `src/forms.js`: add and edit forms. `src/main.js`: shell, routing, actions.
- `desktop/main.cjs`: Windows app. `capacitor.config.json`: Android app.

# FinSight AI — Verification Report

**Version:** 2.0.0  
**Date of latest run:** 22 December 2026  
**Environment:** Windows 11 · Node.js 20+ · npm 10 · PostgreSQL 18 (private cluster `%USERPROFILE%\PocketwiseDB2`, port 5545, database `pocketwise`) · Chromium (OpenCode in-app browser)

This document records how the requirements were verified, the exact commands used, the results, and the manual browser test log.

---

## 1. Automated checks

### 1.1 Full check

```bash
npm run check
```

Runs:

1. `node --check` on every server and script source file (`npm run syntax`).
2. `vite build` for the React frontend.
3. `node --test` for the unit suite.

**Latest result:** ✅ PASS

```text
syntax:  all checked server/script files parsed (includes server/services/aiKeyService.js)
build:   Vite production build succeeded (lazy page chunks + react-vendor, charts, icons, vendor chunks)
tests:   64 passed, 0 failed, 0 skipped
```

The Vite build emits only the standard chunk-size warning. It is informational and does not fail the build.

### 1.2 Unit tests — 64 tests

Command: `npm test` (`node --test`). No database is required: `tests/validation-auth.test.js` injects dummy `DATABASE_URL`/`JWT_SECRET` before importing `server/auth.js`.

| Test file | Focus | Result |
| --- | --- | --- |
| `tests/email-parser.test.js` | Currency/amount normalisation, Indian amount formats, no invented amounts, status classification (`success`, `received`, `pending`, `failed`, `initiated`, `request`, `invoice`), income/expense direction, category rules per mode, merchant extraction (including payer names), payment methods, references, financial-email filter, personal (20) and business (14) sample-mailbox fixtures | ✅ |
| `tests/personal-finance.test.js` | Empty account has zero totals and no phantom money, daily allowance and savings allocation rules, daily-limit flags, upcoming bills (overdue/due soon), month projection blending, budget statuses, category breakdown, goal decoration | ✅ |
| `tests/business-finance.test.js` | Empty business workspace zeros, cash-basis P&L/growth/projections/budget tracking, receivables/payables and ageing buckets, cash-flow forecast, decorated invoice/bill rows, client/vendor rollups and top lists, advances/payment history/upcoming obligations, cash-flow risk | ✅ |
| `tests/analysis-ai.test.js` | Empty workspaces get welcome insight and zero predictions, personal/business insight coverage (budgets, daily limit, goals, bills, large transactions, receivables, overdue clients, cash risk, losses, growth), deterministic provider when Gemini is absent, assistant answers for personal/business/empty workspaces and affordability/category/history follow-ups, Gemini request shape (trimmed key, system instruction with snapshot, history turns), identical built-in fallback answers on network error / API 400 / empty reply, per-user key validation (`cleanGeminiKey`) and per-call key override (blank key never touches the server key; insights and categorisation honour the passed key) | ✅ |
| `tests/validation-auth.test.js` | Error helpers, amount/date/email/UUID/text/int/enum/mode/boolean validators, password policy, AES-256-GCM encrypt/decrypt round-trip and fresh IVs, SHA-256/random tokens, date helpers (month boundaries, leap years, labels) | ✅ |

### 1.3 API integration smoke test — 619 checkpoints

Command (with PostgreSQL + server running):

```bash
npm run test:api        # node scripts/api-smoke.mjs
```

**Latest result:** ✅ PASS

```text
• Health & public routes
• Register & empty workspaces
• Personal Mode — income, budgets, goals, transactions, bills
• Business Mode — clients, invoices, bills, advances, P&L, cash flow
• Gmail Sync — configuration status and Business sample mailbox
• Gmail Sync — Personal sample mailbox, duplicate and needs-review cases
• AI insights and assistant (deterministic fallback)
• Gemini API key management (per account, encrypted, safe fallback)
• Notifications — read, read-all, clear-read, no resurrection
• Clear workspace data without deleting the account
• Profile, preferences, password and account lifecycle
• Public callbacks, webhooks and unknown API routes
• Account deletion removes all user data
✔ API smoke test passed — 619 checkpoints.
```

What the checkpoints cover:

- `GET /api/health` shape and configuration flags.
- Registration (201), login, logout, `GET /api/auth/me`, unauthenticated 401s, validation failures.
- New Personal and Business workspaces are empty (no seeded income, budgets, transactions, goals, bills, clients, invoices, vendors, advances, notifications).
- Personal: income sources (create/update/delete), transactions (create/update/delete, validation), budgets (upsert/delete), goals (create, add funds, update, delete), bills (create, pay → transaction + next due date, delete), allowance/budget/projection figures.
- Business: clients and vendors (CRUD, 409 while referenced), invoices (create/update, full/partial payments, over-payment rejection, delete with payments → 409), vendor bills (same), advances (create with/without immediate application, apply full/partial), decorated rows, P&L cash basis, receivables/payables, ageing, cash-flow projection and risk.
- Gmail status without credentials, sample mailbox runs (personal and business), summary counts, auto-imported transactions, needs-review rows, confirm/ignore decisions, duplicate detection on re-run, already-processed handling, disconnect.
- AI insights shape and assistant answers from the deterministic rules engine (no Gemini key).
- Gemini key management: `GET /api/ai/key` status; malformed/short/space-containing/missing keys rejected (400); saving a well-formed test key stores it per account (`source: 'user'`, `maskedKey: '****cdef'`), never returns the raw key, flips workspace `meta.aiConfigured` to true; with a key Google rejects, `/api/ai/ask` and `/api/ai/insights` still succeed with `provider: 'rules'` (exact fallback); `DELETE /api/ai/key` removes it and restores the original source.
- Notifications: unread count, per-item read/unread, read-all, clear-read, no resurrection after workspace reload, delete.
- Clear workspace data without deleting the account: validation (wrong password, wrong confirmation, invalid target), clearing Personal (empty Personal, Gmail disconnected, Business untouched, login alive), clearing Business (all business tables empty), clearing `all` (both empty, `/api/auth/me` still valid).
- Profile update, preference toggles, password change (old password rejected, new password accepted), reset-token flow in development.
- OAuth callback error handling, Pub/Sub webhook disabled/wrong-token responses, unknown `/api` route JSON 404.
- Account deletion removes all user data and invalidates the session.

### 1.4 Syntax

`npm run syntax` runs `node --check` on: server entry, app, auth, DB pool, utils, all finance modules, all services, all active route modules and `scripts/api-smoke.mjs`. ✅ PASS.

---

## 2. Manual browser verification

Performed against the running dev server at `http://localhost:3000` in Chromium. A disposable account was registered, exercised, and deleted at the end (the account deletion flow was itself part of the test). The console was inspected throughout: no JavaScript runtime errors occurred. The only console entries were expected 401 responses from `GET /api/auth/me` on unauthenticated boot.

### 2.1 Authentication & empty state
| Check | Result |
| --- | --- |
| Loading screen then branded Auth page (Sign in / Create account) | ✅ |
| Create account with name, email, password, confirm password | ✅ 201, user signed in |
| Mode selection screen explains both workspaces | ✅ |
| "Open Personal workspace" → `/personal/overview` | ✅ |
| Personal dashboard is empty (₹0 income/expenses/balance/allowance, empty charts, getting-started checklist, no budgets/goals/bills/transactions) | ✅ |
| Switch to Business → `/business/overview` | ✅ |
| Business dashboard is empty (₹0 revenue/expenses/profit/receivables, empty P&L, getting-started checklist) | ✅ |

### 2.2 Personal flows
| Check | Result |
| --- | --- |
| Navigate all Personal pages: Overview, Daily Tracker, Income, Income & Expenses, Budget Planner, Goals & Bills, AI Insights, Gmail Sync, Reports, Notifications, Settings | ✅ all rendered, headings correct, no runtime errors |
| Load personal sample mailbox | ✅ 20 fetched, 14 auto-imported, 1 needs review, 4 ignored, 1 duplicate skipped; toast shown; imported list, review card and mailbox activity rendered |
| Review card for missing amount offers only **Ignore** | ✅ Ignore removed it from the queue, toast "Email ignored — no transaction was created." |
| Dashboard updates after imports (income ₹86,200, expenses ₹7,978, daily allowance ₹7,822.20, charts and category breakdown populated) | ✅ |
| Income page shows other income, total income, projections | ✅ |
| Income & Expenses ledger shows all 14 entries and totals | ✅ |
| Budget Planner renders zero budgets with correct spend and remaining | ✅ |
| Goals & Bills empty states render | ✅ |
| AI Insights (rules engine) shows summary, predictions, 3 ranked insights, recommendations and "how this works" | ✅ |
| Ask FinSight AI suggestion returns a plain-language answer from the figures | ✅ |
| Reports page renders the December statement and month picker | ✅ |
| Download CSV triggers `CSV exported for December 2026.` with no error | ✅ |
| Notifications page shows 17 alerts (imports, review warning, monthly summary, shopping insight) | ✅ |
| Mark all read → 17 read, unread 0, toast; Clear read → 0 notifications, toast | ✅ |
| Reload page → cleared notifications do **not** resurrect (badge disappears, empty state) | ✅ |

### 2.3 Business flows
| Check | Result |
| --- | --- |
| Navigate all Business pages: Overview, Revenue & Expenses, Clients, Invoices & Receivables, Vendor Bills & Payables, Advances, Cash Flow, Business Budgets, AI Insights, Gmail Sync, Reports, Notifications, Settings | ✅ all rendered, headings correct, no runtime errors |
| Load business sample mailbox | ✅ 14 fetched, 7 auto-imported, 2 needs review, 5 ignored; toast shown |
| Review queue shows suggested category, confidence, amount, merchant, reference and match explanation | ✅ |
| **Confirm & import** on a review card → toast "Payment confirmed and recorded in your ledger.", queue drops to 1, Confirmed count 1 | ✅ |
| **Ignore** on the remaining card → queue empty ("Nothing needs review"), toast | ✅ |
| Business dashboard after imports: revenue ₹43,000, operating expenses ₹19,650, net profit ₹23,350 (54.3% margin), P&L chart, spend by category | ✅ |
| Add transaction modal (amount 5,000, description) → "Transaction added.", modal closes, revenue updates to ₹48,000 | ✅ |

### 2.4 Settings, theme and account
| Check | Result |
| --- | --- |
| Settings page renders profile, password, preferences, workspace, appearance, about and danger zone | ✅ |
| Update profile name → toast "Profile updated." and sidebar/user chip update immediately | ✅ |
| Toggle notification preference (Budget alerts off) → toast and switch state persisted | ✅ |
| Theme toggle from top bar → `data-theme="dark"`, dark background, `localStorage` updated | ✅ |
| Mobile navigation drawer button toggles the sidebar `open` class | ✅ |
| Delete account (password + `DELETE`) → toast, session cleared, Auth page shown, subsequent data inaccessible | ✅ |

### 2.5 Network / console
- All API calls returned the expected 2xx codes for successful actions and expected 4xx codes for validation/review/delete conflicts.
- No uncaught exceptions, React errors or failed module imports were logged.
- 401 responses on the Auth page are expected (the SPA probes `/api/auth/me` before login).

---

## 3. Requirement traceability

| Requirement | Where implemented | Verified by |
| --- | --- | --- |
| React (JavaScript) + Vite + Recharts + Lucide | `src/`, `vite.config.js` | build, browser |
| Node.js + Express backend | `server/` | API smoke, browser |
| JWT + bcrypt auth, secure cookies | `server/auth.js`, `server/routes/authRoutes.js` | unit tests, API smoke, browser |
| Rate limiting | auth/reset/AI route modules | API smoke (limiters mounted), code review |
| Input validation | `server/utils/http.js`, route handlers | unit tests, API smoke |
| Encryption of Gmail tokens | `server/utils/crypto.js`, `gmailService.js` | unit tests, code review |
| Personal + Business workspaces, separate data | `fs_*` schema, all routes, SPA mode routing | API smoke, browser |
| Empty initial dashboards | workspace serializers, no seed code | API smoke, browser |
| Personal income/budgets/daily allowance/goals/alerts/reports/settings | `finance/personal.js`, personal pages | unit tests, API smoke, browser |
| Business revenue/expenses/P&L/clients/vendors/invoices/receivables/payables/advances/cash flow/payment alerts | `finance/business.js`, business routes/pages | unit tests, API smoke, browser |
| Gmail OAuth 2.0 + Gmail API + optional Pub/Sub, read-only, encrypted tokens, review queue, dedupe, disconnect/deletion | `gmailService.js`, `emailParser.js`, `gmailRoutes.js`, `app.js` | unit tests, API smoke (offline paths), browser (sample mailbox); live Google calls require credentials |
| Email statuses and duplicate avoidance | `emailParser.js`, `gmailService.js` | unit tests (fixtures), API smoke, browser |
| Optional Gemini with offline fallback | `aiService.js`, `analysis.js` | unit tests, API smoke, browser (rules engine) |
| Notification centre read/unread, preferences, history, no resurrection | `notificationService.js`, `notificationRoutes.js`, Notifications page | API smoke, browser |
| Responsive professional UI, separate dashboards, sidebar, charts, dark mode | `src/index.css`, `AppShell`, pages | build, browser |
| Reports and CSV | `ReportsPage.jsx` | browser, code review |
| Account lifecycle & data deletion | `authRoutes.js`, Settings page | API smoke, browser |
| Documentation & run instructions | `README.md`, `docs/` | this report |

---

## 4. Running the verification yourself

1. Start PostgreSQL and the app (Windows):
   - double-click `Start AI Finance Tracker.bat`, **or**
   - start the private cluster manually and run `npm run dev`.
2. Confirm the API is alive:
   ```bash
   curl http://localhost:3000/api/health
   ```
3. Run the checks:
   ```bash
   npm run check
   npm run test:api
   ```
4. Open `http://localhost:3000`, register a new account, choose a mode and use real records (income, transactions, budgets, goals, bills, clients, invoices, vendor bills, advances) — or connect a real Gmail account after configuring Google OAuth (see README section 5A).

### Notes and known limits
- Real Gmail OAuth and live Gemini calls cannot be verified without the user's Google Cloud / Gemini credentials. The code paths are implemented and the offline equivalents are fully verified; once keys are placed in `.env` and the server restarts, `/api/health` reports `gmailConfigured` / `aiConfigured` as true and the UI enables **Connect Gmail** and labels AI responses as Gemini.
- The sample mailbox exists only as an explicit, clearly labelled demo action on the Gmail Sync page. It is never loaded automatically, and new workspaces contain no demo records. After browser verification, all `@finsight.test` test accounts were deleted from the database (verified: 0 users, 0 transactions, 0 demo emails, 0 notifications) and `.env` now sets `DEMO_MAILBOX_ENABLED=false` so the UI is real-data-only; the API smoke test still exercises `/api/gmail/demo-sync` with the endpoint intact.
- **Latest feature verification (22 Dec 2026):** 64 unit tests pass (including flexible-category daily allowances, fixed budgets being excluded, whole-month budget totals, affordability answers, category explanations, follow-up history, business affordability, Gemini request shape with system instruction + history, identical built-in fallback answers when Gemini fails with a network error, API error or empty reply, `cleanGeminiKey` validation and per-call user-key override). `npm run check` (syntax + production build + tests) passes. The production build splits the app into lazy page chunks plus `react-vendor`, `charts`, `icons` and `vendor` chunks, and Google Fonts load non-blocking. The **619-checkpoint** API smoke test passed, including the new **Gemini API key management** section (in-app per-account key: validation, masked-only status, workspace `aiConfigured`, fallback to rules when the saved key is rejected, removal) and **clear workspace data without deleting the account** section (wrong password / confirmation / target rejected; Personal clear leaves Business intact and login alive; Business clear removes all business tables; `all` clears both and `/api/auth/me` still works). A temporary API check earlier also confirmed `categoryAllowances` / `monthlyBudget` payload fields and conversational `/api/ai/ask` (including `history` follow-ups) end-to-end, then deleted its throwaway account. `scripts/ensure-db.mjs` places the PostgreSQL startup log outside `PGDATA` so crash recovery cannot hit a Windows sharing violation, and auto-start from a stopped cluster was re-verified. Note: live Gemini replies and live Gmail OAuth cannot be exercised in automated tests without real credentials; both code paths are covered via mocked unit tests and fallback assertions.
- The build chunk-size warning is no longer expected for the initial bundle: page code and charts are lazy-loaded; the large `charts`/`react-vendor` chunks load on demand and are cached separately.

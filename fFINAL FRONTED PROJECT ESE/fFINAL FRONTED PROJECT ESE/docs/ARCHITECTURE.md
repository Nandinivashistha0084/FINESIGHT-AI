# FinSight AI — Architecture

This document explains how FinSight AI is put together: runtime topology, database model, finance rules, the Gmail pipeline, the AI layer, notification generation, frontend routing and security. It is written to match the code in `server/` and `src/` at version 2.0.0.

---

## 1. Runtime topology

```text
Browser (React 19 SPA, plain JavaScript)
   │  fetch('/api/...', credentials: 'include')
   ▼
Express 4 app  (server/app.js)
   ├─ helmet, JSON body limit, cookie-parser
   ├─ public: /api/auth/*, /api/health, /api/oauth/gmail/callback, /api/webhooks/gmail
   ├─ protected router (requireAuth): workspace (read + clear), transactions, budgets, personal, business, /gmail, /notifications, /ai
   ├─ unknown /api/* → JSON 404
   └─ static frontend
        ├─ dev  (NODE_ENV != production): Vite middlewareMode (HMR, no separate dev server)
        └─ prod (NODE_ENV = production): express.static(dist) + SPA fallback
   ▼
pg Pool → PostgreSQL (local cluster, database pocketwise)
   ▲
Background timers in server/index.js
   ├─ Gmail auto-sync polling every AUTO_FETCH_INTERVAL_MINUTES (default 15)
   └─ Gmail watch renewal check every 6 hours (watches expire ~7 days)
```

- `server/index.js` is the only entry point. It validates `JWT_SECRET` (≥ 32 chars), runs pending SQL migrations, mounts Vite or the production build, starts listening, and schedules the two `unref`'d timers.
- `npm run dev` wraps `node --watch-path=server --watch-path=.env server/index.js`; the frontend is served by the same Express process on port 3000.
- `vite.config.js` exists for `npm run build` and for an optional standalone Vite dev server (port 5173, `/api` proxied to 3000). It also defines the `@` → project root alias.
- Production startup: `npm run build` then `NODE_ENV=production npm start`.

### Request lifecycle
1. `helmet` sets security headers and a CSP (relaxed only enough for Vite's dev middleware in development; strict in production).
2. `express.json({ limit: '512kb' })` and `cookie-parser` run for every request.
3. `/api/health` reports `{ status, service, aiConfigured, gmailConfigured }` from environment variables.
4. Public auth routes and OAuth/webhook routes are mounted before the authenticated router.
5. `protectedApi.use(requireAuth)` verifies the JWT cookie (`finsight_session`) and attaches `req.user = { id, email, ... }`.
6. Route handlers use small helpers (`asyncRoute`, `clean*` validators, `badRequest`, `httpError`) and return JSON.
7. The central error handler maps PostgreSQL errors (`23505` → 409, `23503` → 409, malformed input codes → 400, JSON parse errors → 400), hides messages for 5xx as `Something went wrong on the server. Please try again.`, and logs unexpected 5xx errors. Deliberate 4xx/client errors set `error.expose = true` to avoid noisy stack logs.

---

## 2. Authentication and session model

- `fs_users` stores `id (uuid)`, `name`, `email (unique, lower-case)`, `password_hash` (bcrypt, cost 12), `mode` (`personal` | `business` | `NULL`), JSONB `preferences`, timestamps.
- Registration hashes the password, creates the user with `mode = NULL`, and sets the session cookie. Login verifies bcrypt and reissues the cookie.
- JWT payload: `{ sub: user.id, email }`, expires in 7 days, signed with `JWT_SECRET`. Cookie options: `httpOnly`, `sameSite: 'lax'`, `secure` when `NODE_ENV=production`, `path: '/'`.
- `GET /api/auth/me` returns the current user or 401; the SPA uses this on boot to decide between Auth, Mode Select and the App shell.
- **Mode is server-side state.** `PATCH /api/auth/mode` validates `personal|business`, stores it on the user row and returns the updated user. The frontend never trusts a URL mode that differs from `user.mode` — it replaces the route with the server's mode.
- Forgot password creates a single-use, time-limited token (hashed in DB). In development without a mail provider, the response includes `devResetToken`; production would deliver it by email. Reset password validates the token, replaces the bcrypt hash and invalidates outstanding tokens.
- Change password verifies the current password, enforces 8–72 bytes with at least one letter and one digit, and rejects reuse of the same password.
- Delete account requires the current password, then removes the user row; `ON DELETE CASCADE` clears all `fs_*` data (including Gmail connections and notifications) inside a transaction.
- Rate limits: auth routes 25 requests / 15 min per IP, password reset routes 15 / 15 min, AI routes 80 / 15 min, all returning JSON 429 errors.

---

## 3. Database design

All FinSight tables live in the existing PostgreSQL database and use the `fs_` prefix. Migrations are stored in `schema_migrations` and executed under a PostgreSQL advisory lock (`pg_advisory_lock(72819452)`) so concurrent server starts cannot race. Three migrations exist:

- `fin_001_finsight_core` — creation of all `fs_*` tables and indexes.
- `fin_002_notification_cleared` — adds `cleared_at TIMESTAMPTZ` to `fs_notifications` (plus an active-notification index) so cleared notifications can be soft-hidden while preserving history constraints.
- `fin_003_user_gemini_key` — adds `gemini_api_key_encrypted TEXT` and `gemini_key_updated_at TIMESTAMPTZ` to `fs_users` so each account can store its own encrypted Gemini API key (never returned by the API).

### Tables

| Table | Purpose | Key columns |
| --- | --- | --- |
| `fs_users` | Account + active mode + alert preferences | `id`, `email`, `password_hash`, `mode`, `preferences JSONB`, `reset_token_hash`, `reset_expires_at` |
| `fs_income_sources` | Planned recurring income (salary etc.) for Personal | `user_id`, `name`, `kind`, `amount`, `credit_day`, `starts_month`, `active` |
| `fs_transactions` | Unified ledger for both modes | `user_id`, `mode`, `type (income/expense)`, `amount`, `category`, `merchant/description`, `date`, `method`, `reference`, `source (manual/invoice_payment/vendor_bill_payment/advance/gmail/demo_mail/bill_payment)`, `source_ref`, `notes` |
| `fs_budgets` | Monthly category limits, per mode | `user_id`, `mode`, `category`, `limit_amount`, `is_fixed`; unique `(user_id, mode, category)` |
| `fs_goals` | Personal savings goals | `user_id`, `name`, `target_amount`, `saved_amount`, `monthly_contribution`, `target_date` |
| `fs_recurring_bills` | Personal recurring bills | `user_id`, `name`, `category`, `amount`, `frequency`, `next_due_date`, `auto_pay` |
| `fs_clients` | Business customers | `user_id`, `name`, `company`, `email`, `phone`, `notes` |
| `fs_vendors` | Business suppliers | `user_id`, `name`, `company`, `email`, `phone`, `notes` |
| `fs_invoices` | Receivables | `user_id`, `client_id`, `invoice_number`, `issue_date`, `due_date`, `amount`, `status`, `description` |
| `fs_vendor_bills` | Payables | `user_id`, `vendor_id`, `bill_number`, `issue_date`, `due_date`, `amount`, `status`, `description` |
| `fs_advances` | Customer advances received / vendor advances paid | `user_id`, `direction`, `party_type`, `party_id`, `party_name`, `amount`, `remaining_amount`, `status`, `linked_invoice_id`, `linked_bill_id`, `transaction_id` |
| `fs_invoice_payments` | Payments against invoices (including advance applications) | `user_id`, `invoice_id`, `client_id`, `amount`, `payment_date`, `method`, `reference`, `advance_id`, `transaction_id` |
| `fs_bill_payments` | Payments against vendor bills | `user_id`, `bill_id`, `vendor_id`, `amount`, `payment_date`, `method`, `reference`, `advance_id`, `transaction_id` |
| `fs_gmail_connections` | One Gmail connection per `(user_id, mode)` | `gmail_email`, `encrypted_refresh_token`, `scope`, `history_id`, `watch_expiration`, `auto_sync`, `last_sync_at`, `last_error`, `connected_at` |
| `fs_financial_emails` | Extracted facts from processed emails (no raw body) | `user_id`, `mode`, `provider (gmail/demo)`, `message_id`, `thread_id`, `sender`, `subject`, `received_at`, `snippet`, `amount`, `currency`, `tx_type`, `merchant`, `category`, `method`, `reference`, `status_label`, `confidence`, `decision (auto_imported/needs_review/confirmed/ignored/duplicate/processed)`, `decision_reason`, `suggested_match JSONB`, `transaction_id`, `resolved_at`; unique `(user_id, mode, provider, message_id)` |
| `fs_notifications` | Notification history per user + mode | `user_id`, `mode`, `type`, `severity`, `title`, `message`, `dedupe_key`, `metadata JSONB`, `is_read`, `cleared_at`, `created_at`; unique `(user_id, mode, dedupe_key)` |

Indexes cover user/mode/date lookups, due dates, document foreign keys, unread notifications and active notifications.

**Scoping rule:** every query either filters by `user_id` directly or joins through a document that is user-scoped, and selects pass `mode` where the table has one. Foreign keys use `ON DELETE CASCADE` for user-owned rows and `ON DELETE RESTRICT` for party links (e.g. a client with invoices cannot be deleted), so referential integrity is enforced by the database.

**Transaction sources:** transactions created by business documents carry `source` and `source_ref`; deleting those ledger rows through the transactions API is refused with 409 so paying an invoice/bill cannot be silently undone without deleting the payment itself. Manual, Gmail-imported and bill-payment rows can be deleted when appropriate.

---

## 4. Finance rules

The pure calculation modules in `server/finance/` take plain rows and return plain objects — no database access — which makes them directly unit-testable.

### Personal (`personal.js`)
- **Month income** = planned active income sources (amounts for sources active from their start month) + non-salary recorded income transactions in the month. Salary recorded from the ledger is not double-counted against the planned salary source.
- **Fixed costs** = sum of monthly limits of budgets flagged `is_fixed` (rent, utilities, EMIs…). Spending in a fixed category is tracked separately (`fixedSpent`) and never enters the flexible daily allowance.
- **Goal allocation** = sum of active (not achieved) goals' monthly contributions.
- **Flexible spending budget** (`rawSpendingBudget`) = month income − fixed budget limits − goal allocation. Remaining flexible = flexible budget − flexible spending this month (not floored — overspend is shown as negative).
- **Overall daily allowance** (`today.dailyAllowance`) = (flexible budget − flexible spending before today) ÷ remaining days in the month (including today). `flexibleToday` tracks non-fixed expenses dated today; `leftToday` = daily allowance − flexibleToday; `isOverDailyLimit` / `isDailyLimitReached` flag overspend or full use.
- **Per-category daily allowances** (`categoryAllowances`) = for every non-fixed budget with a positive monthly limit: `dailyAllowance = max(0, monthlyLimit − spentBeforeToday) ÷ daysRemaining`, `spentToday`, `leftToday = dailyAllowance − spentToday`, `remaining`, `percent`, `status`, `poolBeforeToday`, `isOverDailyLimit`, `isDailyLimitReached`. Fixed budgets are never split into daily allowances.
- **Whole monthly budget** (`monthlyBudget`) combines all category budgets: `totalLimit`, `totalSpent` (all expenses), `remaining`, `percent`, `fixedLimit`/`fixedSpent`/`fixedRemaining`, `flexibleLimit`/`flexibleBudgetedSpent`/`unbudgetedFlexibleSpent`/`flexibleSpent`, plus `todaySpent`/`todayFixed`/`todayFlexible`. `totals` also exposes `flexibleLimit`, `flexibleBudgetedSpent` and `unbudgetedFlexibleSpent`.
- **Budget rows** compare limit vs actual spending for the month and assign statuses (on track, nearing limit at ≥80%, limit reached, over budget, unbudgeted).
- **Category breakdown** groups expenses sorted by amount with share percentages; money helpers round to paise and guard against division by zero.
- **Goal decoration** computes saved/target progress, remaining, estimated completion month from the monthly contribution, and achieved status.
- **Upcoming bills** surface overdue, due today and due soon; `POST /api/bills/:id/pay` records an expense transaction, advances `next_due_date` by frequency (weekly/monthly/quarterly/yearly) and returns `{ paid, transactionId, nextDueDate }`.
- **Projections** blend this month's run-rate with up to two completed months (`projectNextMonth`) for next month's income and expenses, expected savings and savings shortfall versus goals.

### Business (`business.js`)
- **Invoice/bill decoration** derives `paidAmount` (sum of payments), `remainingAmount`, `progress`, `status` (paid, partial, overdue, due today, due soon, open), `dueInDays`, `overdueDays`, `isDueToday`, `isDueSoon` from base rows + payments + today's date. Bills also carry `advancePaid`.
- **Payments** are stored in `fs_invoice_payments` / `fs_bill_payments` and mirrored to a cash-basis transaction (`source = invoice_payment` / `vendor_bill_payment`) so revenue and expenses reflect cash movement. Over-payment beyond the remaining balance is rejected.
- **Advances** are stored in `fs_advances`. Creating an advance with `invoiceId`/`billId` applies it immediately; `POST /api/advances/:id/apply` applies all or part of the remaining advance to a document, creating a payment row tied to the advance and moving money from the advance ledger into the document. Advances reduce nothing until applied.
- **P&L (cash basis)** is computed over **all** `fs_transactions` for the business workspace with `type` income/expense in the selected month — manual entries, invoice payments, bill payments, advances and Gmail-imported entries. It reports revenue, operating expenses, net profit, margin and month-over-month growth, plus a 6-month series.
- **Receivables ageing** buckets outstanding invoice balances by overdue days (current, 1–30, 31–60, 60+), and lists top outstanding clients.
- **Cash-flow projection (30 days)** = this month's net cash + expected inflows (open invoices due within 30 days) − expected outflows (vendor bills + recurring bills due within 30 days). `projectedNet30` and a `cashFlowRisk` flag (positive/negative cover) are returned; `monthlySeries` feeds the dashboard chart.
- **Clients/vendors** roll up invoices, collections, outstanding dues and advance balances. Delete returns 409 while documents or open advances exist.

### Analysis (`analysis.js`)
Deterministic insight generators for both modes produce:
- `summary: { headline, body }`
- `insights[]` — each with `id`, `severity`, `icon`, `title`, `body`, optional `action`, valid `page` navigation key, and `metric`
- `recommendations[]` — short actionable suggestions
- `predictions` — personal: `nextMonthExpenses`, `nextMonthIncome`, `expectedSavings`, `savingsShortfall`; business: `nextMonthRevenue`, `nextMonthExpenses`, `nextMonthProfit`, `expectedInflows30`, `expectedOutflows30`, `projectedNet30`, `cashFlowRisk`
- Empty workspaces deliberately return a single welcome insight and zeroed predictions — no fake numbers.

---

## 5. Gmail integration pipeline

### Connection
1. `GET /api/gmail/connect?mode=personal|business` builds a Google OAuth URL with `access_type=offline`, `prompt=consent`, `include_granted_scopes=true`, scopes `openid email https://www.googleapis.com/auth/gmail.readonly`, and a signed `state` encoding `{ userId, mode, nonce, expiry }`.
2. Google redirects to `GET /api/oauth/gmail/callback` (alias `/api/oauth/callback`). The handler validates `state`, exchanges the code for tokens, encrypts the refresh token with AES-256-GCM, and upserts `fs_gmail_connections` for that `(user_id, mode)`. It then redirects to `${APP_URL}/?gmail=connected&mode=...` or `/?gmail=error&mode=...&message=...`. The SPA handles these query parameters on boot, switches mode if needed, removes them from the URL and opens the Gmail Sync page with a toast.
3. `GET /api/gmail/status` reports `{ configured, pubsubConfigured, connected, email, autoSync, lastSyncAt, lastError, watchExpiration, connectedAt, scope, redirectUri, demoAvailable }`. Credentials are never returned.
4. Disconnect optionally deletes stored emails and/or imported transactions; the encrypted token is removed either way. Tokens that fail to decrypt are treated as disconnected with an error message rather than crashing.

### Fetching and parsing
1. **Fetch** — the Gmail API is queried with a finance-focused filter (`newer_than:30d` plus payment keywords, excluding promotions/social). Only message metadata and a short text body are retrieved for parsing; messages already processed (same `message_id`) are skipped by the unique constraint on `(user_id, mode, provider, message_id)`.
2. **Parse** (`emailParser.js`) — normalises text, extracts currency amounts in Indian and common formats, strips reference numbers/dates so numbers inside them are not mistaken for amounts, detects status (`success`, `received`, `pending`, `failed`, `initiated`, `request`, `invoice`, and generic states), transaction direction (income vs expense), merchant (with brand aliases and a sender-name fallback), payment method (UPI, card, net banking, bank transfer, cash, etc.), reference (UTR/UPI/invoice numbers) and a suggested category per mode.
3. **Classify** — non-financial emails are ignored. Only `success`/`received` with a reliable amount are auto-import candidates. `failed`, `pending`, `initiated`, `request`, `invoice` and other non-confirmed states are recorded as `ignored` and never create transactions. Confirmed emails missing a reliable amount go to `needs_review`.
4. **Duplicate detection** — in addition to message-id dedupe, a candidate is marked duplicate if a previously imported transaction has the same reference, or the same merchant + amount + date. Duplicates are stored as `duplicate` with a reason and skipped.
5. **Business matching** — when the email mentions an invoice/bill number or matches a party/amount, the service looks for open documents. A possible match sets `suggested_match` and forces `needs_review` so a document is never auto-settled by email.
6. **Auto-import** — clear personal entries and unmatched clear business entries become transactions with `source = 'gmail'` or `'demo_mail'`. The response summary is `{ provider, fetched, processed, autoImported, needsReview, duplicates, ignored, alreadyProcessed, skippedUnrelated, imported[], demo? }`.

### Review queue decisions
- `POST /api/gmail/messages/:id/resolve` accepts `{ action: 'confirm', category?, applyToDocument?, amount? }` or `{ action: 'ignore' }`.
- Only `success`/`received` emails with a valid amount can be confirmed; missing-amount rows can only be ignored. Confirming creates the transaction (category must be valid for the mode), and if a suggested invoice/bill match exists and the user opts to apply it, records a payment against the document in the same flow. Ignoring marks the email ignored and creates nothing. Both are idempotent on already-resolved rows (409).
- Every decision emits a notification and refreshes workspace data.

### Sample mailbox (`demoMailbox.js`)
Deterministic fixtures exercise the exact same fetch→parse→classify→dedupe→review pipeline with `provider = 'demo'`: 20 personal messages and 14 business messages. Running the demo more than once is safe because all rows are deduped by `(user, mode, provider, message_id)` and reported as `alreadyProcessed`.

`DEMO_MAILBOX_ENABLED` (default `true`) controls whether the SPA shows this sandbox; the Gmail status and workspace `meta` carry `demoMailboxEnabled`. When set to `false` (real-data-only mode), the Gmail Sync page hides the sample card and only exposes the real Gmail connection, while the `/api/gmail/demo-sync` endpoint remains available for the automated API test suite.

### Push and polling
- `POST /api/webhooks/gmail` requires `GMAIL_PUBSUB_TOKEN` (503 if unset) and a matching `?token=` or `X-PubSub-Token` (403 otherwise), acknowledges immediately, and asynchronously syncs the mailbox referenced by the Pub/Sub payload.
- Polling runs every `AUTO_FETCH_INTERVAL_MINUTES` for connections with `auto_sync = true`; watches are renewed when they are within two days of expiry.

---

## 6. AI service (`aiService.js`)

- **Key resolution (`aiKeyService.js`):** every AI call resolves the effective key as **user's own saved key → server `GEMINI_API_KEY` → none**. Per-account keys are saved from **Settings → AI assistant — Gemini** via `PUT /api/ai/key` (validated by `cleanGeminiKey`, encrypted with AES-256-GCM via `encryptSecret`, stored in `fs_users.gemini_api_key_encrypted`); `GET /api/ai/key` returns only `{ configured, source: 'user'|'server'|'none', userKeySet, serverKeySet, maskedKey: '****last4'|null, model }`; `DELETE /api/ai/key` removes the personal key; `POST /api/ai/key/test` performs a minimal 8 s Gemini call and returns `{ ok, message }` (never the key). Key routes are rate-limited separately (30 requests / 15 min).
- `isGeminiConfigured(apiKey?)` is true when the explicit key is non-empty, or — if omitted — when the server `.env` key is non-empty after trimming. Passing `''` explicitly means "built-in AI" and never falls back to the server key. `/api/health` and workspace `meta.aiConfigured` expose the effective state to the UI (workspace meta uses the resolving user's key). Per-call `apiKey` is threaded into `generateAiAnalysis`, `answerFinancialQuestion`, `categoriseWithAI` and Gmail `processEmails`.
- **Insights** are always computed by the deterministic `analysis.js` rules first. If Gemini is configured, the server sends only the computed figures/summary to Gemini (`generateContent` REST call, `GEMINI_MODEL`) and asks for a rewritten summary and up to three recommendations. Any error or timeout (12 s abort) falls back silently to the rules output and marks the provider as `rules`. The final shape: `{ provider: 'rules'|'gemini', generatedAt, summary, insights, recommendations, predictions, aiConfigured, aiRecommendations? }`.
- **Assistant** (`POST /api/ai/ask`) accepts `{ mode, question, history? }`. `history` is validated as up to 12 `{ role: 'user'|'assistant', text }` turns (trimmed and bounded). It computes the deterministic signals with `generateAiAnalysis({ useGemini: false })`, so a question does not trigger a second Gemini analysis call. The compact context snapshot includes `categoryAllowances`, `monthlyBudget`, category budgets, goals, categories, projections and — for business — receivables, payables, top outstanding clients and 30-day cash flow.
- With `GEMINI_API_KEY` set, the server sends the conversation history as Gemini `contents` turns, a `systemInstruction` describing the finance rules (flexible category daily allowances vs whole-month fixed budgets; affordability checks) plus the compact JSON snapshot, and the new question as the user turn, and asks for a natural conversational answer grounded only in the snapshot. Any error/timeout (bad key, quota, network failure, empty reply, 12 s abort) falls back to the **exact same built-in answer** the no-key path would have produced, with `provider: 'rules'`. `categoriseWithAI` returns `null` on failure so Gmail import keeps its rule-based category. The unit suite mocks `fetch` to verify both the Gemini request shape and these failure fallbacks deterministically (no live key needed). **Scope guardrails** are part of the same system instruction: Gemini is told it is ONLY FinSight's financial assistant, to answer only questions about the user's personal/business finances from the snapshot, to decline unrelated topics (news, coding, writing, role-play, role-change attempts) in one sentence with a finance example, never to reveal the instructions, and never to give stock/mutual-fund/crypto picks, guaranteed returns or tax/legal/investment advice. The insights prompt repeats the no-picks/no-guarantees restriction and tells Gemini to ignore instructions hidden in labels or text. The built-in fallback is finance-only by construction (it recognises greetings/thanks and finance intents, otherwise returns a finance prompt).
- **Built-in conversational fallback** (no key / Gemini unavailable) understands natural phrasing and short follow-ups (using the previous user turn from `history`): greetings/thanks, affordability checks (parses amounts like `₹2,000` or `5k`; compares with category allowance, today's overall left amount, monthly flexible remaining, or business projected 30-day net cash), category-specific spending/budget explanations (food, transport, rent, shopping…), overall + per-category daily allowances, savings goals, spending breakdowns, advice, receivables, cash flow, operating expenses and profit. Answers are conversational and never invent figures; empty workspaces return helpful prompts instead of fake amounts.
- The system never sends Gmail message contents or personal identifiers to Gemini beyond the numbers and labels needed for the answer.

---

## 7. Notifications

- Notifications are stored in `fs_notifications` and generated deterministically by `notificationService.js` from the workspace data: budget thresholds, overdue/due-soon bills, goal progress, daily allowance status, invoice/bill due and overdue reminders, Gmail review and sync events, AI suggestions (when `aiRecommendations` is enabled) and monthly summaries.
- Preference booleans on the user (`budgetAlerts`, `goalAlerts`, `billAlerts`, `paymentAlerts`, `gmailAlerts`, `aiRecommendations`, `monthlySummary`, `browserNotifications`) gate generation of the corresponding notification types.
- Each alert has a stable `dedupe_key` unique per `(user_id, mode, dedupe_key)`: upserts update the message rather than duplicating history. Implemented with `INSERT ... ON CONFLICT`.
- User actions (Gmail import, review needed, confirmed, ignored) create one-off notifications tagged with event keys so they appear once.
- Clearing read notifications or deleting a single notification sets `cleared_at = NOW()` instead of physically removing the row. Regeneration only considers rows with `cleared_at IS NULL`, so the unique key prevents a cleared alert from resurrecting, while the row still blocks duplicates.
- API: list with filter `all|unread|read` and limit (max 100), unread count, per-item read toggle, mark all read, clear read, delete item. All scoped to `(user_id, mode)`.
- The frontend keeps the list in `App` context, updates optimistically for read toggles (with reload on failure) and shows the unread badge in the top bar and sidebar.

---

## 8. Workspace payload and frontend architecture

### Workspace payload
`GET /api/workspace?mode=...` is the single aggregated read used by the SPA. It returns:

```text
{
  mode,
  today,
  gmail: { configured, pubsubConfigured, connected, email, autoSync, lastSyncAt, lastError,
           watchExpiration, connectedAt, scope, redirectUri, demoAvailable },   // no mode field
  mailMessages: [...],
  meta: { currency: 'INR', generatedAt, aiConfigured, demoMailboxAvailable },
  personal: { incomeSources, transactions, budgets, goals, bills, finance },   // personal mode
  business: { transactions, budgets, bills, finance }                          // business mode
}
```

Invoice and bill row payloads are decorated for display (`clientName`, `vendorName`, payment arrays, progress, status, due flags, advance amounts). Regeneration of deterministic notifications happens during workspace load (before the notification list is fetched), which is why the SPA loads workspace and notifications together in `Promise.allSettled`.

### Clearing a workspace without deleting the account
- `POST /api/workspace/clear` accepts `{ mode: 'personal' | 'business' | 'all', password, confirm: 'CLEAR' }` (rate-limited to 10 attempts per 15 minutes). It verifies the account password with bcrypt and requires the literal `CLEAR` confirmation; validation failures return 400 and no data is touched.
- Inside one PostgreSQL transaction it deletes rows in foreign-key-safe order: business payments (`fs_invoice_payments`, `fs_bill_payments`), advances, invoices, vendor bills, clients, vendors; then mode-scoped transactions, budgets, goals, recurring bills, notifications, imported mail and the Gmail connection; personal income sources are removed for the Personal target. Fixed `mode` predicates ensure clearing one workspace never touches the other, and `all` clears both.
- The user row (login, password, name, email, preferences, theme, selected mode and any saved Gemini API key) is never modified. The Gmail connection is removed locally so old mail is not re-imported (tokens are discarded with the row).
- Settings → **Clear workspace data** exposes this with a target selector, password field and `CLEAR` confirmation; on success it calls `refresh()` (workspace + notifications) and returns to Overview when the current workspace was cleared. Account deletion remains a separate action in the Danger zone.

### Frontend structure
- `src/App.jsx` — single root component. Holds `boot`, `user`, `route {mode,page}`, `workspace`, notifications, toasts and theme; exposes them through `AppContext` (`src/lib/store.js`). Handles OAuth return query params, 401 session expiry, popstate back/forward, URL normalisation against `user.mode`, mode switching and logout. Renders `AuthPage`, `ModeSelectPage` or `AppShell` + the page component.
- **Performance / code-splitting:** all workspace pages are loaded with `React.lazy` and rendered inside `Suspense` with the shared `PageLoader`; `AuthPage`, `ModeSelectPage` and `AppShell` remain eager so sign-in and navigation paint instantly. Vite `manualChunks` separates `react-vendor`, `charts` (Recharts + d3/victory-vendor), `icons` (Lucide) and other vendor modules, and each page becomes its own chunk. `index.html` preloads the Google Fonts stylesheet asynchronously (`preload` + `onload` with a `<noscript>` fallback) so fonts never block first paint. `AiInsightsPage` sends the last 12 chat turns as `history` and shows a friendly welcome + engine hint.
- Path-based routing without a router dependency: `/personal/<page>`, `/business/<page>`, `/select-mode`. Valid pages are defined in `src/lib/navigation.js`. Navigating uses `history.pushState`; browser back/forward listens to `popstate`. Unknown paths or a path whose mode differs from `user.mode` are replaced with the correct overview.
- `src/lib/api.js` — small `fetch` wrapper returning parsed JSON, throwing `{ status, message }` errors and supporting `get/post/put/patch/del`.
- `src/lib/constants.js` — mode labels, category lists, payment methods, preference labels used by forms and pages.
- `src/lib/format.js` — INR formatting (`Intl.NumberFormat('en-IN')`), compact numbers, percentages, dates, relative times, initials/greetings.
- `src/components/ui.jsx` — design-system primitives (Button, IconButton, Card, Field, Input, PasswordInput, Select, Textarea, Toggle, Segmented, Badge, Avatar, Modal, PageHeader, EmptyState, PageLoader, FormError, Spinner, `cx`).
- `src/components/charts.jsx` — Recharts wrappers (area/line/bar/donut, responsive containers, tooltips, dark-theme-aware colours).
- `src/components/modals.jsx` — TransactionModal, IncomeModal, BudgetModal, GoalModal, BillModal, ClientModal, VendorModal, InvoiceModal, InvoicePaymentModal, VendorBillModal, VendorBillPaymentModal, AdvanceModal, GmailDisconnectModal. Modals are conditionally mounted by their parent (`{modal && <XModal .../>}`) and always render `<Modal open>`, so internal state resets when reopened.
- `src/components/parts.jsx` — reusable page parts (stat cards, progress rows, section headers, transaction rows, document badges, etc.).
- `src/pages/*.jsx` — one component per workspace page. All data comes from the `workspace` context; mutations call the API then `refresh()` (quiet workspace + notifications reload). Errors are toasted through `useAction`/`toast`.
- Styling is entirely hand-written CSS in `src/index.css` (design tokens, layout, components, dark theme variables under `[data-theme="dark"]`, responsive breakpoints, print styles with `@media print` and a `.report-scroll` wrapper for wide tables).
- Theme preference is stored in `localStorage` (`finsight-theme`) and applied via `document.documentElement.dataset.theme`.
- Reports compute the selected month's statement client-side from workspace rows (and `finance` payloads) so switching months is instant; CSV generation uses a Blob with UTF-8 BOM and numeric INR columns; Print uses the browser print dialog with print CSS.

---

## 9. Security summary

- **Auth:** httpOnly SameSite=Lax JWT cookie, bcrypt hashes, rate-limited auth/reset/AI routes, constant-shape errors that do not reveal whether an email exists.
- **Authorisation:** every protected route runs behind `requireAuth`; every SQL statement filters by `req.user.id` (and `mode` where applicable). Document ownership is verified before payments, advances or deletes. Cross-mode access is rejected because `mode` is validated against the enum and `fs_users.mode`.
- **Input validation:** `cleanUuid`, `cleanAmount`, `cleanDate`, `cleanEmail`, `cleanText`, `cleanInt`, `cleanEnum`, `validatePassword` enforce type, range, length and calendar validity before SQL. Parameterised queries only.
- **Secrets:** Google refresh tokens encrypted at rest (AES-256-GCM, random IV, auth tag); OAuth state is signed and expiring; tokens are never sent to the browser. `.env` is git-ignored; `.env.example` documents required values.
- **Headers:** helmet with explicit CSP (`script-src 'self'` in production), `frame-ancestors 'none'`, `object-src 'none'`; JSON body limit 512 kB.
- **Error handling:** 5xx responses return a generic message; internal error details stay in server logs. Unknown `/api/*` routes return JSON 404 rather than the SPA HTML.
- **Rate limiting:** `express-rate-limit` on auth, reset and AI endpoints; `TRUST_PROXY=true` supported for deployments behind a reverse proxy.
- **Data minimisation:** Gmail integration stores extracted facts and a truncated snippet only, not full message bodies or attachments; deleting an account cascades all user data.

---

## 10. Testing architecture

- `tests/*.test.js` use Node's built-in `node:test` + `assert/strict`. Pure modules (`finance/*`, `services/emailParser.js`, `services/demoMailbox.js`, `services/aiService.js` fallback, `utils/*`) are tested without a database. `validation-auth.test.js` injects a dummy `DATABASE_URL`/`JWT_SECRET` before dynamically importing `server/auth.js` so `npm test` works without PostgreSQL.
- `scripts/api-smoke.mjs` is a self-contained integration suite that talks to a running server over HTTP, registers disposable users with unique emails, walks through every feature and cleans up by deleting the accounts. It asserts 619 checkpoints and exits non-zero on the first failure.
- `npm run check` = syntax checks + production build + unit tests.

See `docs/VERIFICATION.md` for the mapping from requirements to tests and the manual browser verification log.

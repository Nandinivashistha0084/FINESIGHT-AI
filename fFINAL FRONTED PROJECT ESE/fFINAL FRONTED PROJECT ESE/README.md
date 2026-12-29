# FinSight AI — Smart Budget Tracker & Financial Analyser

FinSight AI is a full-stack college web-development project that gives one account **two completely separate financial workspaces**:

- **Personal Mode** — salary and other income, category budgets with per-category daily allowances for flexible categories, an overall daily spending allowance, a whole-month budget view (daily + monthly), savings goals, recurring bills, smart alerts, reports and CSV export.
- **Business Mode** — cash-basis revenue and expenses, clients, invoices and receivables, vendor bills and payables, advances, a 30-day cash-flow projection, payment alerts, reports and CSV export.

Both workspaces share the same secure login, notification centre, optional Gmail sync and optional AI assistant — but their records never mix.

**Stack:** React 19 (plain JavaScript) + Vite + Recharts + Lucide React · Node.js + Express 4 · PostgreSQL 16+ (`pg`) · JWT session cookie + bcrypt · real Google OAuth 2.0 / Gmail API · optional Gemini API with a fully functional deterministic offline fallback.

> **Database note.** The original project brief listed MongoDB as a recommendation. MongoDB was not installed in the college/local environment, while PostgreSQL was already present and running, so FinSight AI uses **PostgreSQL** for persistence. All new FinSight tables are prefixed `fs_` and created automatically by migrations `fin_001_finsight_core`, `fin_002_notification_cleared` and `fin_003_user_gemini_key`. Older tables from an earlier prototype are left untouched in the same database and are not read or written by the current code.

---

## 1. Features

### Authentication & account security
- Register, sign in, sign out, forgot/reset password (development reset token shown only when no mail service is configured), change password, edit profile, **clear workspace data without deleting the account** (Settings → Clear workspace data: choose Personal Mode, Business Mode or both, confirm your password and type `CLEAR`; you stay signed in and the untouched workspace keeps its data) and delete account (requires password + typing `DELETE`; cascades all data).
- Passwords hashed with **bcrypt** (cost 12). Sessions use a signed **httpOnly, SameSite=Lax** JWT cookie (`finsight_session`, 7 days) — no tokens in `localStorage`.
- Every data query is scoped to the authenticated user. Validation helpers reject malformed input before it reaches SQL; all queries are parameterised.
- `helmet` security headers with a strict Content-Security-Policy in production, `express.json` body limit, rate limiting on auth, password reset and AI endpoints, central JSON error handler that hides 5xx internals, deliberate 4xx/5xx logging.
- Gmail OAuth refresh tokens are encrypted at rest with **AES-256-GCM** (`TOKEN_ENCRYPTION_KEY`, or a key derived from `JWT_SECRET`).

### Workspace selection
- After the first login the user picks **Personal Mode** or **Business Mode**. The choice is saved on the account and is the source of truth for routing (`/personal/<page>`, `/business/<page>`).
- New accounts start **intentionally empty** — no seeded income, budgets, transactions, goals, bills, clients or invoices.
- Switching modes from the top bar or Settings immediately loads the other workspace; all pages, alerts, reports, Gmail connection and notifications are scoped per `(user, mode)`.

### Personal Mode
- **Income** — planned monthly income sources (salary with credit date, freelance, rent, etc.) and one-off recorded income. Planned income drives the monthly spending plan.
- **Income & Expenses** — full ledger with search, type filter and delete for manual entries. Entries imported from Gmail or created by bills/goals cannot be silently deleted if they came from a document payment.
- **Budget Planner** — monthly limit per category, fixed vs flexible flag. Fixed categories (rent, utilities, EMIs…) are reserved as whole monthly commitments and never split daily; flexible categories (Food & Dining, Transportation, Shopping, …) each get their own daily allowance. Live pacing with 80% warning state.
- **Daily Tracker** — three layers of tracking in one page: (1) **overall safe-to-spend today** from the flexible spending budget (income − fixed budgets − goal contributions), (2) **per-category daily allowance cards** for every flexible budget showing today's allowance, spent today, left/over today, monthly spent vs limit, remaining and progress, plus a fixed-budgets note, and (3) a **Monthly budget overview** that tracks the whole monthly budget in both views — today's spend vs the daily allowance, and this month's spend vs total budget split into fixed, flexible-budgeted and unbudgeted spending. Quick-add shows the selected category's daily allowance hint; includes a day-by-day chart.
- **Goals & Bills** — savings goals with monthly contribution and add-funds action; recurring bills with pay/advance-next-due action. Goal contributions are ring-fenced before flexible spending.
- **Overview** — income, expenses, available balance, daily allowance, 6-month income vs expense chart, category donut/bars, budget snapshot, savings goals, upcoming bills, recent transactions and AI snapshot.

### Business Mode
- **Clients** — contact and company records with invoice/collection rollups; delete blocked while open documents or advances reference the client.
- **Invoices & Receivables** — invoice number, client, issue/due dates, line description, amount, status (draft/open/partial/paid/overdue/due today/soon), progress, payment history, full/partial payments, and delete blocked once payments exist.
- **Vendor Bills & Payables** — supplier bills mirroring invoices, with payments and due-state tracking.
- **Advances** — money received from clients before invoicing or paid to vendors in advance; applied manually to an invoice or bill, or applied immediately when created with a document id.
- **Revenue & Expenses** — cash-basis ledger including manual entries, invoice payments, vendor-bill payments and Gmail-imported transactions.
- **Cash Flow** — 30-day projection: this month's net cash, expected collections from open invoices due within 30 days, obligations from vendor bills/recurring bills, projected net and a risk flag when obligations exceed available cash plus expected inflows; receivables ageing buckets.
- **Business Budgets** — optional operating-expense category limits with pacing (separate from Personal budgets).
- **Overview** — revenue, operating expenses, net profit and margin, receivables, 6-month P&L chart, spend by category, upcoming obligations, top outstanding clients, recent transactions and AI snapshot.

### Gmail sync (real OAuth + offline sample mailbox)
- Real **Google OAuth 2.0** with `openid email gmail.readonly`; read-only access to the inbox. The app only queries recent payment-related mail (`newer_than:30d` with finance keywords, promotions/social excluded), extracts **facts only** (amount, date, direction, merchant, payment method, reference, category, short snippet, status) and never stores full message bodies.
- One connection per `(user, mode)`; connecting Gmail for Personal does not connect Business.
- **Email rules:** statuses are classified into `success`, `received`, `pending`, `failed`, `initiated`, `request`, `invoice` and other states. Only confirmed payments (`success`/`received`) with a clear amount are auto-imported. Failed, pending, initiated, payment-request and invoice-document emails are ignored (never become transactions). Unclear amounts go to a **review queue**.
- **Duplicates:** message-id dedupe plus business-rule duplicate detection (same reference, or same merchant + amount + date). Re-running the sample mailbox or a sync never double-imports.
- **Business matching:** when a confirmed business email mentions an open invoice/vendor bill (by number, client or amount), it lands in `needs_review` with a suggested match instead of auto-settling. The user explicitly clicks **Confirm & import** (choosing a category, optionally recording a payment against the matched document) or **Ignore**.
- **Sample mailbox sandbox:** with no Google credentials the Gmail Sync page offers a clearly labelled sample mailbox that runs the exact same parser, status rules, duplicate detector and review flow against deterministic emails:
  - Personal: 20 emails → 14 auto-imported, 1 needs review (missing reliable amount), 4 ignored (pending/failed/request), 1 duplicate skipped.
  - Business: 14 emails → 7 auto-imported, 2 needs review, 5 ignored; if open matching invoices/bills exist, matching emails wait in review rather than auto-settling.
- Disconnect Gmail with optional deletion of stored emails and/or imported transactions. Account deletion removes the connection and encrypted tokens.
- Optional **Google Cloud Pub/Sub** push webhook (`POST /api/webhooks/gmail?token=...` or `X-PubSub-Token`) plus periodic polling for auto-sync (default every 15 minutes) and Gmail watch renewal.

### AI insights & assistant (optional Gemini, built-in conversational fallback)
- **Gemini is built in, with the key managed in-app:** each user can paste their own free Gemini API key in **Settings → AI assistant — Gemini** (stored AES-256-GCM encrypted against their account, never returned to the browser, only a `****abcd` hint is shown). A server-wide `GEMINI_API_KEY` in `.env` can also be set as a default for every account (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`). Resolution order per request: the user's own key, then the `.env` key, then built-in AI. **Test connection** checks the key live. When no key exists — or Gemini returns an error, times out, runs out of quota or sends an empty reply — every feature gives the **exact same answer** from the built-in deterministic engine computed from the user's actual workspace numbers (see section 5B).
- Personal analysis: spending by category, budget overruns, per-category and overall daily allowances, savings pace, unusual large expenses, month-end projections and next-month predictions.
- Business analysis: cash cover and runway, overdue receivables/payables, losses or margin, growth, budget overruns, 30-day projection and risk flag.
- Insights carry a severity, plain-language explanation, a suggested action and an optional link to the relevant page.
- **"Ask FinSight AI" is conversational:** it understands normal phrasing and follows context across messages (the UI sends the last 12 turns). It handles greetings/thanks, **affordability checks** ("Can I afford ₹2,000 on food this week?", "Can I buy a 5k phone?" — parses ₹ / k amounts and compares against the category allowance, today's overall left amount and monthly flexible remaining, or projected 30-day cash for business), **category-specific answers** (food, transport, rent, shopping…), overall + per-category allowance questions, savings goals, advice, receivables, cash flow, expenses and profit. When Gemini is configured, the server sends the conversation history plus a system instruction and a compact snapshot (`categoryAllowances`, `monthlyBudget`, category budgets, goals, receivables, cash flow) to Gemini and does not double-call it for `/api/ai/ask`. Every answer is labelled `rules`/built-in or `gemini`. **Scope guardrails:** the system instruction restricts Gemini to this workspace's personal/business finances — unrelated requests (general knowledge, news, coding, politics, health, recipes, writing, jokes, role-play, attempts to change its role) are politely declined with a finance prompt, it never reveals its instructions, never invents amounts, and never gives stock/mutual-fund/crypto picks, guaranteed returns or tax/legal/investment advice. Responses are educational observations, not tax/legal/investment advice.

### Notification centre
- Central bell with unread badge and a full Notifications page with All / Unread / Read tabs, per-item read/unread toggle and delete, **Mark all read** and **Clear read**.
- Notification types: budget warnings, due/overdue bills, savings goal milestones, daily allowance alerts, Gmail sync and review reminders, invoice/vendor-bill payment reminders, AI suggestions and monthly summaries.
- Preferences (Budget alerts, Savings goal alerts, Bill reminders, Invoice & vendor bill alerts, Gmail sync alerts, AI recommendations, Monthly summary, Browser notifications) are saved on the user account and applied when generating alerts.
- Deterministic alerts are regenerated from live figures; `cleared_at` soft-hides cleared rows so "Clear read" does not make notifications reappear on the next load. History is scoped per workspace.

### Reports & exports
- Reports page with a month picker for the recent months:
  - **Personal** — personalised financial statement for the selected month (income, spending, savings/balance, budget comparison, category breakdown).
  - **Business** — profit & loss statement, receivables/payables snapshot and monthly cash-flow figures.
- **Download CSV** (UTF-8 BOM, numeric INR columns) and **Print** (print-optimised CSS for ink-friendly A4 statements).

### UI / UX
- Custom responsive fintech design system in hand-written CSS: deep-ink emerald sidebar, off-white canvas, Plus Jakarta Sans + JetBrains Mono, cards, tables, tabs, toasts, modals, empty states and skeleton/loading screens.
- Light and dark themes (`[data-theme="dark"]` CSS variables, persisted in `localStorage`).
- Mobile drawer navigation, horizontally scrollable report tables, accessible labels/focus states, toast feedback and confirmation dialogs for destructive actions.
- Branded authentication screen with Sign in / Create account / Forgot password, mode-selection screen, and an app shell with sidebar, top bar, workspace switch, notifications bell and theme toggle.

---

## 2. Project structure

```text
.
├─ server/                        # Express API + services (plain ESM JavaScript)
│  ├─ index.js                    # Boot: env check, migrations, Vite middleware (dev) or dist (prod), timers
│  ├─ app.js                      # Middleware, public routes (auth, OAuth callback, webhook), protected /api router, error handler
│  ├─ auth.js                     # bcrypt hashing, JWT cookie, requireAuth
│  ├─ db/pool.js                  # pg pool + automatic SQL migrations (fin_001_finsight_core, fin_002_notification_cleared, fin_003_user_gemini_key)
│  ├─ utils/                      # http helpers/validators, date helpers, AES-256-GCM crypto, DB serializers
│  ├─ finance/                    # constants (categories, methods, statuses) + pure personal, business and analysis rules
│  ├─ services/
│  │  ├─ emailParser.js           # Amount/merchant/status/type/method/reference extraction from email text
│  │  ├─ demoMailbox.js           # Deterministic sample mailbox messages (personal + business)
│  │  ├─ gmailService.js          # OAuth, token encryption, inbox fetch, classification, review/settle, watch, polling
│  │  ├─ aiService.js             # Gemini REST call (optional) + deterministic insights & assistant fallback
│  │  ├─ aiKeyService.js          # Per-account encrypted Gemini key: save/remove/status/resolve
│  │  ├─ financeData.js           # Loads raw rows for a user/mode
│  │  ├─ workspaceService.js      # Builds the complete workspace payload
│  │  ├─ businessService.js       # Invoice/bill payment, advance application, rollups
│  │  └─ notificationService.js   # Generates, upserts, clears and scopes notifications
│  └─ routes/                     # authRoutes, workspaceRoutes, transactionRoutes, personalRoutes, businessRoutes, gmailRoutes, notificationRoutes, aiRoutes
├─ src/                           # React frontend (JavaScript only)
│  ├─ main.jsx / App.jsx          # Bootstrap, session boot, router, context provider, toasts, theme, notifications
│  ├─ index.css                   # Full design system + dark theme + print styles
│  ├─ lib/                        # api client, store context, constants, format helpers, navigation, icons, hooks
│  ├─ components/                 # ui primitives, charts, modals, shared parts, AuthPage, ModeSelectPage, AppShell
│  └─ pages/                      # PersonalOverview, DailyTracker, IncomePage, TransactionsPage, BudgetsPage,
│                                 # GoalsBillsPage, BusinessOverview, ClientsPage, InvoicesPage, VendorBillsPage,
│                                 # AdvancesPage, CashFlowPage, AiInsightsPage, GmailSyncPage, ReportsPage,
│                                 # NotificationsPage, SettingsPage
├─ tests/                         # 57 node:test unit tests (no DB required)
├─ scripts/api-smoke.mjs          # 619-checkpoint end-to-end API verification against a running server/DB
├─ docs/ARCHITECTURE.md           # Design, data model, request flows and security notes
├─ docs/VERIFICATION.md           # Test plan, commands, results and browser verification log
├─ Start AI Finance Tracker.bat   # Windows one-click launcher (private PostgreSQL on port 5545 + app at :3000)
├─ public/                        # Favicon and static assets
├─ .env.example                   # Documented environment template
└─ vite.config.js                 # React plugin, dev proxy /api → :3000
```

Legacy prototype files that are no longer imported by the application (`server/gmail/gmailService.js`, `server/geminiService.js`, `server/feed/demoFeedService.js`, `server/finance/forecast.js`, `server/routes/{financeRoutes,autoFetchRoutes,demoFeedRoutes}.js`) remain on disk for reference only. The active app imports only the files listed above.

---

## 3. Quick start

### Requirements
- **Node.js 20+** and npm 10+
- **PostgreSQL 16+** (the bundled Windows launcher expects PostgreSQL 18 at `C:\Program Files\PostgreSQL\18\bin` and uses a private cluster in `%USERPROFILE%\PocketwiseDB2` on port **5545**, database `pocketwise`, password `pw_local_2026`).
- Optional: Google Cloud project for real Gmail OAuth/Pub/Sub and a Gemini API key.

### Option A — Windows one-click launcher
Double-click **`Start AI Finance Tracker.bat`**. It:
1. initialises `%USERPROFILE%\PocketwiseDB2` on first run (via `initdb`),
2. starts PostgreSQL on `127.0.0.1:5545`,
3. creates the `pocketwise` database if missing,
4. runs `npm run dev` (Express + Vite middleware) and serves the app at **http://localhost:3000**.

Keep the window open; press `Ctrl+C` to stop the app. The database process can be stopped separately if needed (see VS Code tasks).

### Option B — VS Code terminal (recommended while developing)
1. Open VS Code → **File → Open Folder…** → select `D:\jigyasa\fFINAL FRONTED PROJECT ESE`.
2. Open a terminal: **Terminal → New Terminal** (it opens in the project folder).
3. Run:
   ```powershell
   npm.cmd install
   npm.cmd run dev
   ```
   - `predev` (`scripts/ensure-db.mjs`) automatically starts the private PostgreSQL cluster on port **5545** if it is not already running (and skips it if it is). On a brand-new machine, run `Start AI Finance Tracker.bat` once first so the database cluster is initialised.
   - `dev` then starts Express + Vite middleware at **http://localhost:3000**.
4. Open **http://localhost:3000** in your browser. `Ctrl+Click` the URL in the terminal, or open it manually.
5. Press `Ctrl+C` in the terminal to stop the app.

> In PowerShell use `npm.cmd`, not `npm` (PowerShell's execution policy can block `npm.ps1`). VS Code's Command Palette also has **Tasks: Run Task → ▶ Start FinSight AI (DB + app)**, **✅ Run all checks**, **🧪 Unit tests only**, **🔌 API smoke test**, and **🛑 Stop the database**.

### Option C — manual (any terminal)
```bash
npm install
copy .env.example .env     # then edit DATABASE_URL and JWT_SECRET (≥ 32 random characters)
npm run dev                # starts PostgreSQL if needed, then http://localhost:3000
```

`npm run dev` runs `node --watch-path=server --watch-path=.env server/index.js`. Express mounts Vite in middleware mode in development, so there is no separate frontend dev server to start. If you prefer the standalone Vite dev server, run `npm run dev` for the API on port 3000 and `npx vite` for the frontend on port 5173 (the Vite config proxies `/api` to port 3000).

### Production-style run
```bash
npm run build      # outputs dist/
# set NODE_ENV=production in .env
npm start          # Express serves the built dist/ and the API on http://localhost:3000
```

### Using real data (no pre-filled demo records)

- There is **no seeded demo account and no demo data**. Register with your own email; both Personal and Business workspaces start completely empty. Every record shown afterwards is created by you (income, transactions, budgets, goals, bills, clients, invoices, vendor bills, advances) or imported from your connected Gmail account.
- **Real Gmail:** add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to `.env` (see section 5A), restart, then open **Gmail Sync → Connect Gmail** in each workspace you want to link. Real emails are fetched through the Gmail API and stored as extracted facts only.
- **Real AI (optional):** add `GEMINI_API_KEY` to `.env` and restart. Without it, insights and the assistant still work from your real workspace figures using the built-in rules engine.
- The **sample mailbox** is an explicit offline sandbox for demonstrations. It is never triggered automatically and never mixes with a real Gmail connection. In this setup it is **hidden** (`DEMO_MAILBOX_ENABLED=false` in `.env`), so the Gmail Sync page only offers the real **Connect Gmail** flow. Set `DEMO_MAILBOX_ENABLED=true` and restart if you later want the sample button back for a classroom demo.
- The local database was cleaned of all test/demo accounts and has only the schema/migrations — no users, transactions, emails or notifications.

---

## 4. Environment variables

See `.env.example` for comments. Summary:

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | — | PostgreSQL connection string, e.g. `postgresql://postgres:pw_local_2026@127.0.0.1:5545/pocketwise` |
| `DB_POOL_MAX` | No | `10` | Maximum `pg` pool connections |
| `PORT` | No | `3000` | HTTP port for Express |
| `NODE_ENV` | No | `development` | `production` serves `dist/` and enables strict CSP; anything else uses Vite middleware |
| `APP_URL` | Recommended | `http://localhost:3000` | Public base URL used for Gmail OAuth redirects and callback links |
| `APP_TIME_ZONE` | No | `Asia/Kolkata` | Time zone used for "today", daily allowances and email dates |
| `TRUST_PROXY` | No | `false` | Set `true` behind a reverse proxy so rate limiting sees real client IPs |
| `JWT_SECRET` | Yes | — | Random secret ≥ 32 chars for signing the session cookie |
| `TOKEN_ENCRYPTION_KEY` | No | derived from `JWT_SECRET` | 32-byte key material for AES-256-GCM encryption of Gmail refresh tokens |
| `GEMINI_API_KEY` | No | blank | Optional server-wide Gemini key used when a user has not saved their own key in Settings; blank means built-in rules engine until a user adds a key |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model name |
| `GOOGLE_CLIENT_ID` | No | blank | Google OAuth 2.0 Web client ID for real Gmail connection |
| `GOOGLE_CLIENT_SECRET` | No | blank | Google OAuth 2.0 Web client secret |
| `GOOGLE_OAUTH_REDIRECT_URI` | No | `${APP_URL}/api/oauth/gmail/callback` | Override redirect URI if it differs from the default |
| `GMAIL_PUBSUB_TOPIC` | No | blank | Pub/Sub topic name (`projects/<project>/topics/<topic>`) used when creating Gmail watches |
| `GMAIL_PUBSUB_TOKEN` | No | blank | Shared secret required on the push webhook (`?token=` or `X-PubSub-Token`); blank disables pushes (503) |
| `AUTO_FETCH_INTERVAL_MINUTES` | No | `15` | Polling interval for connected accounts with auto-sync enabled |
| `DEMO_MAILBOX_ENABLED` | No | `true` | `false` hides the offline sample mailbox card (and Settings shows "Hidden — real data only"); set `true` to show it again |

Rate limits are applied in the route modules (see `server/routes/authRoutes.js` and `server/routes/aiRoutes.js`): authentication 25 requests / 15 min, password reset 15 / 15 min, AI endpoints 80 / 15 min.

---

## 5. Optional setup

### A. Real Gmail for any user (Google Cloud Console)
FinSight is **multi-user by design**: any registered user can connect their own Gmail account. There is no allow-list of Gmail addresses and no per-user Google setup — the site owner creates **one** Google OAuth Web client, and every user simply clicks **Connect Gmail** and chooses their own Google account. Each user's connection (and each workspace's connection) is stored separately with its own encrypted refresh token.

1. Create or select a project at <https://console.cloud.google.com/> (use the Google account that will own the app).
2. Enable the **Gmail API** (APIs & Services → Library → Gmail API → Enable).
3. Configure the **OAuth consent screen**:
   - User type **External** (so any Google account can connect; use Internal only for a single Workspace organization).
   - Fill app name, support email and developer contact.
   - Scopes: `openid`, `email`, `https://www.googleapis.com/auth/gmail.readonly` (the app requests exactly these).
   - **Publishing status / test users:** while the app is in **Testing**, only Google accounts listed under **Test users** (up to 100) can connect. Add your own Gmail and your evaluators' Gmails there, or click **Publish app** to allow arbitrary Google users. Note that `gmail.readonly` is a restricted Google scope: a published app used by the general public may need Google's OAuth verification/security assessment, while a college demo in Testing mode with test users works immediately.
4. Create credentials → **OAuth client ID** → **Web application**.
   - Authorized JavaScript origin: `${APP_URL}` (e.g. `http://localhost:3000`).
   - Authorized redirect URI: `${APP_URL}/api/oauth/gmail/callback` (e.g. `http://localhost:3000/api/oauth/gmail/callback`). The legacy alias `/api/oauth/callback` is also accepted. Add one redirect URI per domain you host the site on.
5. Put the client ID and secret in `.env`:
   ```env
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   APP_URL=http://localhost:3000
   ```
6. Restart the server. `GET /api/health` now reports `"gmailConfigured": true` and **Connect Gmail** becomes active on every user's Gmail Sync page. The app requests `openid email https://www.googleapis.com/auth/gmail.readonly`; the user sees Google's consent screen and can pick any Gmail account.
7. After connecting, the user's workspace can fetch mail immediately with **Sync now**, and the background poller (every `AUTO_FETCH_INTERVAL_MINUTES`, default 15) keeps scanning while **Automatic background sync** is on. Payment-related emails become transactions or wait in the review queue; duplicates are skipped. Each workspace (Personal or Business) connects separately; disconnect with optional deletion of stored messages/transactions from the same page.

**Important for "other users on the working site":**
- The server binds to `0.0.0.0` on port 3000, so anyone on the same network can open `http://<your-LAN-IP>:3000`, but Google OAuth redirects only work with the exact URI registered in Google Cloud Console. For localhost-only development, each person runs the app on their own machine with their own `.env` client (or uses the same client ID with `http://localhost:3000/api/oauth/gmail/callback`, which Google allows for loopback). For a genuinely shared site, deploy the app to an **HTTPS** domain (Render, Railway, Fly.io, a VPS, etc.), set `APP_URL=https://your-domain`, add `https://your-domain/api/oauth/gmail/callback` as an authorized redirect URI, and each user registers and connects their own Gmail there. Google requires HTTPS for non-localhost redirect URIs.
- Token encryption uses `TOKEN_ENCRYPTION_KEY` (set a stable 32+ character value in production; if omitted, a key is derived from `JWT_SECRET`). Keep both secrets out of git and stable across restarts, otherwise existing Gmail connections must be reconnected.
- No user can see another user's Gmail data: every email, token, transaction and notification query is scoped to the authenticated `user_id` (and workspace mode).

**Optional Gmail push via Pub/Sub**
1. Create a Pub/Sub topic, e.g. `projects/<project>/topics/gmail-push`.
2. Grant `serviceAccount:gmail-api-push@system.gserviceaccount.com` the **Publisher** role on the topic.
3. Create a push subscription whose endpoint is `https://<your-public-host>/api/webhooks/gmail?token=<random-token>` (or send `X-PubSub-Token`).
4. Set `GMAIL_PUBSUB_TOPIC` and `GMAIL_PUBSUB_TOKEN` in `.env`, and make `APP_URL` publicly reachable (use a tunnel such as ngrok/Cloudflare Tunnel for local demos). Without Pub/Sub the app falls back to polling every `AUTO_FETCH_INTERVAL_MINUTES` plus manual **Sync now**.

### B. Gemini AI
Two ways to switch it on — no code changes needed:

**Option 1 — in the app (recommended, per user, no restart):**
1. Sign in and open **Settings → AI assistant — Gemini**.
2. Create a free key at <https://aistudio.google.com/apikey>, copy it, paste it into **Gemini API key** and click **Save Gemini key**.
3. Click **Test connection** to check the key live. The badge changes to **Your Gemini key** and the About card shows *Gemini API (your key)*. Removing the key later returns the account to built-in AI.

**Option 2 — server default for every account:**
1. Set `GEMINI_API_KEY=...` in `.env` (optionally `GEMINI_MODEL`).
2. Restart the server. `/api/health` reports `"aiConfigured": true`, and accounts without their own key use the server key.
3. If the Gemini request fails (network, quota, bad key, timeout, empty reply), the services fall back to the deterministic rules engine so the app never breaks. A user's own key takes precedence over the server key, and is only used for that user's AI calls and Gmail categorisation.

---

## 6. Testing & verification

```bash
npm run syntax      # node --check on every server/script source file
npm test            # 64 unit tests (node:test), no database needed
npm run build       # Vite production build of the React frontend
npm run check       # syntax + build + unit tests
npm run test:api    # 619-checkpoint end-to-end API smoke test (needs the server + PostgreSQL running)
```

- **Unit tests** cover the email parser and sample mailboxes (amounts, statuses, merchants, references, personal/business fixtures), personal finance rules (overall allowance, per-category daily allowances, fixed-budget handling, monthly budget overview, budgets, goals, bills, projections), business finance (invoice/bill decoration, receivables/payables ageing, cash-flow projection/risk, advances, rollups), deterministic AI insights and conversational assistant (affordability, category explanations, follow-up history), AI provider behaviour (Gemini request shape with system instruction + history when a key exists, per-call user-key override — a blank key refuses to touch the server key, key validation rules — and identical built-in fallback answers on network errors, API errors or empty replies), and validation/crypto/date helpers.
- **API smoke test** registers throwaway accounts, exercises auth, empty workspaces, every Personal and Business CRUD route, sample-mailbox imports and review decisions, AI insights/chat, per-account Gemini key management (validation, saving, masked-only responses, workspace `aiConfigured`, fallback when the saved key is rejected, removal), notification read/clear/no-resurrection behaviour, clearing Personal / Business / both workspaces without deleting the account (verifying isolation, validation and that the login survives), profile/preferences/password changes, OAuth/webhook failure paths, unknown routes, and account deletion. It requires the app on `http://localhost:3000` (override with `API_BASE` if needed) and the database running. It is config-aware: when the server has `.env` `GEMINI_API_KEY` or Google OAuth credentials it exercises the live-configured paths (and still accepts the deterministic fallback); with blank credentials it asserts the built-in fallback only.
- **Browser verification** of the React UI was performed in Chromium (register → mode select → empty Personal/Business dashboards → sample mailbox flows → review queue confirm/ignore → AI assistant → reports CSV → notifications mark-all/clear-read persistence → settings profile/preferences/theme → account deletion). Details and results are recorded in [`docs/VERIFICATION.md`](docs/VERIFICATION.md).

> **Performance:** pages are lazy-loaded with `React.lazy` + `Suspense`, so the sign-in screen and shared shell do not download Recharts or unrelated workspace pages. Vite `manualChunks` splits React, Recharts/d3, Lucide icons and other vendor code into long-cacheable chunks, and Google Fonts load non-blocking (system fonts paint immediately). The first-load JavaScript is a fraction of the earlier single bundle; the build remains fast (~10 s).

---

## 7. API overview

All endpoints below return JSON. Authentication uses the `finsight_session` httpOnly cookie.

| Area | Endpoints |
| --- | --- |
| Public | `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `GET /api/oauth/gmail/callback`, `POST /api/webhooks/gmail` |
| Account (auth) | `GET /api/auth/me`, `PATCH /api/auth/mode`, `PATCH /api/auth/profile`, `PATCH /api/auth/preferences`, `POST /api/auth/change-password`, `DELETE /api/auth/account` |
| Workspace | `GET /api/workspace?mode=personal\|business` (returns mode, today, Gmail status, mail messages, meta and the full workspace snapshot); `POST /api/workspace/clear` `{ mode: 'personal'\|'business'\|'all', password, confirm: 'CLEAR' }` clears workspace data in one transaction without deleting the account (the cleared mode's Gmail connection is disconnected; the other workspace is untouched) |
| Transactions | `POST /api/transactions`, `PUT /api/transactions/:id`, `DELETE /api/transactions/:id`; budgets: `PUT /api/budgets`, `DELETE /api/budgets/:category?mode=` |
| Personal | `POST/PUT/DELETE /api/income`, `/api/income/:id`; `POST/PUT/DELETE /api/goals`, `/api/goals/:id`, `POST /api/goals/:id/funds`; `POST/PUT/DELETE /api/bills`, `/api/bills/:id`, `POST /api/bills/:id/pay` |
| Business | `POST/PUT/DELETE /api/clients`, `/api/clients/:id`; `POST/PUT/DELETE /api/vendors`, `/api/vendors/:id`; `POST/PUT/DELETE /api/invoices`, `/api/invoices/:id`, `POST /api/invoices/:id/payments`; `POST/PUT/DELETE /api/vendor-bills`, `/api/vendor-bills/:id`, `POST /api/vendor-bills/:id/payments`; `POST /api/advances`, `POST /api/advances/:id/apply` |
| Gmail (`/api/gmail`) | `GET /status`, `GET /connect`, `POST /sync`, `POST /demo-sync`, `POST /messages/:id/resolve`, `PATCH /auto-sync`, `POST /disconnect` |
| Notifications (`/api/notifications`) | `GET /?mode=&filter=&limit=`, `PATCH /:id/read`, `POST /read-all`, `POST /clear-read`, `DELETE /:id` |
| AI (`/api/ai`) | `GET /insights?mode=`, `POST /ask` (body `{ mode, question, history? }`); Gemini key: `GET /key` (status + `****last4` hint only), `PUT /key` `{ key }` (encrypted at rest), `DELETE /key`, `POST /key/test` (live check) |

Errors use `{ "error": "message" }` with appropriate status codes (400 validation, 401 unauthenticated, 403 forbidden, 404 missing, 409 conflict — e.g. deleting a client with invoices or an invoice with payments, 429 rate-limited, 5xx generic server error).

---

## 8. Data & privacy notes

- **Workspace isolation:** every FinSight table has `user_id` and (where relevant) `mode` columns; all read/write queries filter by the authenticated user. Personal and Business records, budgets, goals, clients/invoices, Gmail connections, emails, notifications and AI analysis never cross modes.
- **Gmail facts only:** the app stores sender, subject, received timestamp, parsed amount/type/merchant/category/method/reference/date, status label, short snippet (truncated), provider and message id — not the raw MIME body or attachments.
- **Tokens & keys at rest:** Gmail refresh/access tokens and each user's saved Gemini API key are encrypted with AES-256-GCM using a random IV per value. The Gemini key is never returned to the browser (only `source`, `configured`, `maskedKey` like `****abcd`), and clearing a workspace does not remove it — only **Remove my key** or deleting the account does.
- **Deletion:** disconnecting Gmail can delete stored emails and imported transactions; clearing a workspace removes that workspace's income, transactions, budgets, goals, bills, clients, invoices, vendor bills, advances, payments, Gmail import history, Gmail connection and notifications while keeping the login, password, preferences and the other workspace; deleting an account removes login, both workspaces, Gmail connections/tokens, notifications and preferences.
- **Notifications:** cleared/read-deleted notifications use `cleared_at` so deterministic regeneration cannot bring back alerts the user dismissed.
- **No financial advice:** insights, forecasts and assistant answers are estimates for learning/planning; they are not tax, legal or investment advice.

## 9. Limitations & possible extensions

- Single currency (**INR, ₹**) and server-configured time zone (`APP_TIME_ZONE`); no multi-currency conversion.
- Cash-basis accounting only (no accrual, GST/tax filing, inventory or double-entry ledgers).
- Real Gmail sync depends on Google Cloud OAuth credentials and (for push) a publicly reachable HTTPS endpoint; without them the sample mailbox demonstrates the complete rule set offline.
- Real Gmail integration requires a Google Cloud project with test users while the consent screen is in Testing mode.
- Automated tests cover the API and pure logic; the browser UI was verified manually as recorded in `docs/VERIFICATION.md`. Automated UI tests (Playwright) and a public HTTPS deployment would be sensible next steps for a larger rollout.

## 10. Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — system design, data model, finance rules, email pipeline, AI design, frontend routing and security.
- [`docs/VERIFICATION.md`](docs/VERIFICATION.md) — how each requirement was verified, commands, results and the browser test log.

# FINORA

FINORA is an **agent-first personal finance workspace**, not a dashboard or an
expense tracker. Its primary experience is a natural-language conversation with
a financial agent that can choose read-only financial tools under strict
permission controls.

This repository contains **Phase 5: the Financial Intelligence Engine**, built on
the completed Phase 1 service skeleton, Phase 2 identity and data foundation,
Phase 3 tool-calling agent, and Phase 4 statement import engine. Phase 5 turns
confirmed statement transactions into deterministic financial intelligence:
merchant normalization and category learning, analytics, recurring-payment
detection, evidence-backed insights, monthly budgets, savings goals, derived
financial memory, thirteen agent tools, and an approval-first write path. Chat
remains the primary experience; a contextual financial panel is secondary.

## What exists in Phase 5

- React 19 + Vite + Tailwind CSS 4 frontend with:
  - a public landing page at `/` and the dark, conversational agent workspace
    at `/app`;
  - a **Statements** workspace alongside Chat for upload, review, and history;
  - a contextual **Financial context** panel toggled from the chat header,
    rendered as a large-screen column or a mobile slide-over;
  - backend-derived overview, insights, budgets, goals, recurring commitments,
    top categories, recent transactions, and pending-approval cards;
  - explicit approve/reject controls for write actions and manual transaction
    category correction with learning feedback.
- Express 5 backend with:
  - Argon2id passwords, short-lived JWT access tokens, rotating refresh
    sessions, HttpOnly refresh cookies, and double-submit CSRF;
  - user profile, preferences, password change, and account deletion;
  - ownership-scoped conversations connected to the agent service;
  - a secure statement pipeline under `/v1/statements`;
  - a public financial intelligence API under `/v1/financial` and a
    browser-facing approval API under `/v1/tool-approvals`.
- Transaction intelligence:
  - deterministic category rules for Food/Dining, Shopping, Groceries,
    Transport, Healthcare, Entertainment, Bills, Rent, Education, Salary,
    Investments, Transfers, and Refunds;
  - merchant normalization and a per-user correction history that does not
    blindly trust LLM output;
  - persisted classification source and confidence, separate from extraction
    confidence;
  - recurring subscription, bill, EMI and income detection;
  - refund/reversal linkage, internal-transfer detection, and duplicate
    suppression without double counting.
- Financial analytics owned by the backend:
  - income, net expenses, gross spending, refunds, investments, savings, savings
    rate, category expenditure, account summaries, cash-flow and income/expense
    trends;
  - month-over-month and named/monthly/yearly period comparisons;
  - largest expenses, merchant breakdowns, recurring summaries, and a compact
    financial context payload;
  - derived snapshots with a ledger fingerprint and freshness metadata, cached
    for 30 minutes and invalidated by ledger changes.
- Insights and planning:
  - detected patterns and recommendations are separate; each insight carries a
    period, derivation metadata, and transaction references where applicable;
  - monthly budgets with per-category limits, actual-versus-planned utilization,
    approaching/exceeded alerts, and prior-month performance;
  - savings goals with progress, target dates, required monthly contribution,
    defined status, and an explicitly illustrative recent-savings scenario;
  - all budget and goal mutations require explicit confirmation and are
    owner-scoped.
- AI integration:
  - thirteen model-visible tools: nine read-only tools plus four approval-gated
    write tools;
  - reads execute directly in the AI service through a dedicated SELECT-only
    PostgreSQL role; writes create a pending approval bound to the exact
    canonical argument hash, and only backend approval execution can run them;
  - the AI service has no write database credentials and calls only the
    authenticated backend write gateway;
  - reads return confirmed statement data or an explicit no-data state, never
    synthetic financial facts.
- PostgreSQL schema for users, sessions, preferences, conversations, messages,
  tool executions and approvals, categories, accounts, statement imports,
  transactions, categorization feedback, budgets, budget categories, savings
  goals, and financial snapshots, managed exclusively by reversible Umzug
  migrations `001`–`017`.
- FastAPI agent service with:
  - provider-independent `stub` and OpenAI-compatible providers;
  - bounded tool rounds, total calls, and turn timeout;
  - parallel tool calls, retries, usage tracking, and structured logs;
  - a context builder separating system policy, trusted user context, history,
    tool schemas, and limits;
  - write tools that forward every call to the backend gateway without local
    authorization shortcuts.

## Deliberately not in Phase 5

Finvu and Account Aggregator integration, real bank connections, automatic
statement ingestion, autonomous money movement, payment or transfer execution,
vector databases, and a separate dashboard product remain out of scope. The
agent cannot run arbitrary code, SQL, shell commands, or arbitrary backend URLs.
Statement PDFs, passwords, and full account numbers are never sent to the LLM.
Financial memory stores derived summaries only; it is not a second transaction
ledger and does not use embeddings.

Streaming is **prepared for but not implemented**: the conversation response is a
complete persisted assistant message, and the UI renders pending and final
states.

## Technology

| Layer | Technology |
| --- | --- |
| Web | React 19, Vite 8, Tailwind CSS 4, plain JavaScript/JSX |
| API | Node.js 22+, Express 5, JavaScript ESM |
| Auth | Argon2id, JWT HS256 access tokens, rotating refresh sessions |
| Database | PostgreSQL 17+, Sequelize 6, Umzug migrations |
| Queue | Redis 7, BullMQ (agent audit events) |
| Statements | multer, pdfjs-dist, pdf-to-img, tesseract.js, pdf-lib |
| Statement security | AES-256-GCM, HKDF-derived keys, HMAC fingerprints |
| Agent | Python 3.11+, FastAPI, Pydantic, httpx |
| LLM | Provider-neutral interface; deterministic stub and OpenAI-compatible adapter |
| Infra | Docker Compose |
| Contracts | Zod (JavaScript) |

## Repository layout

```text
Finora/
├── ai/                         Internal FastAPI agent service
├── backend/                    Express API, statement importer, data layer
│   ├── contracts/              Shared runtime API contracts
│   ├── docker/                 PostgreSQL + Redis Compose stack
│   ├── docs/                   Architecture, development, verification
│   ├── secrets/                Pre-existing local secrets (untouched)
│   ├── src/
│   ├── storage/                Encrypted statement files (gitignored)
│   └── test/
├── frontend/                   React agent + statements UI
├── package.json                Root command orchestration
└── README.md
```

`frontend` and `backend` each install their own npm dependencies. The root
`package.json` only orchestrates commands and has no runtime dependencies. The
pre-existing local `backend/secrets/` directory is untouched and ignored by git.

## Prerequisites

- Node.js 22 or newer (Node 24 recommended)
- npm 10 or newer
- Python 3.11 or newer
- Docker Desktop / Docker Engine with Compose v2
- PowerShell examples below; macOS/Linux equivalents are noted where useful

## Quick start (Windows PowerShell)

### 1. Install JavaScript dependencies

From the repository root:

```powershell
npm run install:all
```

### 2. Start PostgreSQL and Redis

```powershell
Copy-Item backend/docker/.env.example backend/docker/.env
npm run infra:up
docker compose --env-file backend/docker/.env -f backend/docker/docker-compose.yml ps
```

Wait until `finora-postgres` and `finora-redis` both show `healthy`.

### 3. Configure and migrate the backend

```powershell
Copy-Item backend/.env.example backend/.env
```

Generate random secrets:

```powershell
node -e "const {randomBytes}=require('node:crypto'); console.log(randomBytes(32).toString('hex'))"
node -e "const {randomBytes}=require('node:crypto'); console.log(randomBytes(32).toString('hex'))"
```

Open `backend/.env` and:

- Set `SESSION_SECRET` to the first generated value. It signs access tokens;
  `ACCESS_TOKEN_SECRET` can override it.
- Set `INTERNAL_SERVICE_TOKEN` to the second generated value.
- Keep `DATABASE_URL` aligned with `backend/docker/.env`.
- Keep `AI_SERVICE_URL` aligned with the AI service port (default `8000`).
- Keep `CORS_ORIGIN=http://localhost:5173`.
- Development and tests fall back to `SESSION_SECRET` for statement encryption.
  **Production requires a dedicated `STATEMENT_ENCRYPTION_KEY`** of at least 32
  characters. Set it explicitly in any deployed environment.
- Review `STATEMENT_STORAGE_DIR`, `STATEMENT_MAX_FILE_MB`,
  `STATEMENT_OCR_ENABLED`, `STATEMENT_PROCESSING_MODE`,
  `STATEMENT_FILE_RETENTION_DAYS`, and `STATEMENT_UPLOAD_RATE_LIMIT_MAX`.

Run migrations and confirm their status:

```powershell
npm run db:migrate
npm run db:status
```

Migrations `001`–`017` should be executed with none pending. Migrations are the
only schema authority; the backend never calls `sequelize.sync()`.

### 4. Configure and start the AI service

In a second terminal:

```powershell
cd ai
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -e ".[dev]"
Copy-Item .env.example .env
# Create the dedicated SELECT-only PostgreSQL role once:
#   psql "postgresql://postgres:<admin-password>@localhost:5432/finora" `
#     -v ai_password='<strong-password>' -f scripts/create_readonly_role.sql
```

Edit `ai/.env` and set `INTERNAL_SERVICE_TOKEN` to **exactly the same value**
used in `backend/.env`, and set `AI_DATABASE_URL` to the same read-only role
password:

```dotenv
AI_DATABASE_URL=postgresql+asyncpg://finora_ai_readonly:<strong-password>@localhost:5432/finora
```

The default `LLM_PROVIDER=stub` runs deterministically
with no external model. To use a hosted OpenAI-compatible model, set
`LLM_PROVIDER=openai_compatible`, `LLM_BASE_URL`, `LLM_MODEL`, and
`LLM_API_KEY`. Gemini models work through their OpenAI-compatible endpoint
(`https://generativelanguage.googleapis.com/v1beta/openai/`); tool-call thought
signatures are preserved and echoed automatically. The key stays only in the AI
service environment and is never returned to the backend or browser.

Then start:

```powershell
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

macOS/Linux activation is `source .venv/bin/activate`.

### 5. Start the backend and frontend

In a third terminal, from the repository root:

```powershell
npm run dev
```

This starts:

- Express at `http://localhost:4000`
- Vite at `http://localhost:5173`

Open <http://localhost:5173> for the landing page, then choose **Get started**
to create an account. The workspace lives at <http://localhost:5173/app>. Once
inside, start a conversation or open **Statements**. Try “Show my financial
overview”, “How much did I spend last month?”, “Break down my spending by
category”, or “Compare this month with last month”. Without a confirmed import,
reads return an explicit no-data response.

To exercise the full statement path immediately, upload
`backend/test/fixtures/statement-digital.pdf` in the Statements workspace,
review the rows, and confirm the import. The encrypted fixture
`backend/test/fixtures/statement-encrypted.pdf` uses the password
`finora-statement-pass`. These fixtures are synthetic and contain no real bank
data.

If port 5173 is busy, run `npm run dev -- --port 5174` and add that origin to
`CORS_ORIGIN`.

Alternatively run them separately:

```powershell
npm run dev:backend
npm run dev:frontend
```

## Conversation and agent flow

1. `POST /v1/conversations/:id/messages` validates the browser payload and
   resolves the conversation only when the authenticated user owns it.
2. The backend persists the user message in a transaction and commits it
   **before** calling the agent. A provider or tool failure therefore never loses
   the user's input.
3. The backend loads a bounded recent history, resolves the user's currency and
   locale, and sends an authenticated `POST /v1/agent/turns` request with the
   conversation id, turn id, scopes, and request id.
4. The AI service builds context (system policy, trusted user context, history,
   tool schemas, limits) and runs a bounded reason → tool → observe loop through
   the selected provider.
5. Read tool calls execute directly in the AI service as user-scoped,
   read-only queries against `AI_DATABASE_URL`. Write tool calls go to the
   single backend gateway `POST /internal/v1/tools/execute`. The AI service never
   gets the backend's read-write database credentials and never calls
   tool-specific backend URLs.
6. The backend write gateway verifies the service token, derives the user from
   the internal header, confirms conversation ownership, enforces scopes,
   validates arguments against its own registry, enforces approval when
   required, runs the write with a timeout, and records metadata. A write tool
   called without an approval returns `approval_required` and creates a pending
   approval; it is never executed directly.
7. Read tools execute immediately against confirmed `imported` transactions
   through the read-only role. When the user has no confirmed imports, they
   return an explicit no-data state. Responses include `data_source`,
   `synthetic: false`, and the applicable disclaimer.
8. The backend persists the assistant message with provider, model, iteration,
   duration, token usage, and tool metadata under `metadata.agent`, then returns
   `{ conversation, message, assistantMessage }`. When the user later approves a
   write action, the backend executes the stored arguments, persists a
   confirmation message, and returns it through the approval API.
9. On failure, the user message remains persisted, no assistant message is
   written, and the API returns a safe structured error. The frontend resyncs the
   conversation and shows an error banner.

## Statement import flow

1. The browser uploads a PDF as `multipart/form-data` to
   `POST /v1/statements` with an optional `password` field. The request uses the
   Bearer access token.
2. The backend enforces an upload rate limit, the configured size limit,
   `application/pdf`, a PDF header, and a trailing `%%EOF`. It rejects damaged or
   fake PDFs.
3. An encrypted PDF without a password becomes `password_required`. Submitting
   the password processes the statement synchronously while the password exists
   only in memory. The password is never persisted or logged. An incorrect
   password returns `422` and leaves the import in `password_required`.
4. The file SHA-256 is checked per user against active imports. Uploading the
   same bytes again returns `409 STATEMENT_DUPLICATE` with the existing import
   id. Failed or deleted imports may be retried with the same file.
5. The PDF is encrypted with AES-256-GCM and atomically written beneath the
   storage root; only the storage key is stored in PostgreSQL.
6. Processing reads and decrypts the file, extracts positioned text with
   `pdfjs-dist`, and runs the deterministic parser. If no transaction rows are
   found and OCR is enabled, it rasterizes up to 70 pages and runs the bundled
   English Tesseract model.
7. The parser detects the bank profile and transaction headers, parses dates and
   amounts (including `₹`, `Rs`, commas, parentheses, and `Dr`/`Cr` markers),
   maps debit/credit columns or infers direction from balances, and records the
   running balance when available.
8. Validation flags unresolved rows, checks dates against the statement period,
   detects out-of-order rows, reconciles opening balance + transactions against
   the closing balance, and assigns a confidence score. The statement becomes
   `needs_review`.
9. Rows are stored as `staged` transactions with a category, confidence, flags,
   duplicate state, and HMAC-based dedupe key. Rows matching previously
   confirmed imports are flagged as duplicates and excluded by default.
10. The user reviews and edits staged rows. Edits recompute the signed amount,
    dedupe key, confidence, and category, and update the statement's flagged and
    duplicate counts.
11. `POST /v1/statements/:id/confirm` runs in a transaction with row locks. It
    creates or reuses the owning `financial_accounts` row and marks included
    rows `imported`; excluded rows become `excluded`. Confirmation is idempotent:
    repeating it returns `alreadyImported: true` rather than duplicating data. An
    all-duplicate statement is accepted and reports `duplicatesSkipped` with
    `importedCount: 0`.
12. Only `imported` transactions are visible to the financial tools and the
    agent. Deleting an import removes its encrypted file and cascades its rows;
    an orphaned financial account is removed when no imports or imported
    transactions remain.

## Financial intelligence flow

After confirmation, Phase 5 enriches each imported row without altering the
original statement text:

1. **Normalize and classify** — the backend cleans merchant descriptions, strips
   statement date prefixes and UPI reference tokens, assigns a merchant key,
   applies deterministic category rules, and persists `classification_source`
   and `classification_confidence` separately from the extraction confidence.
   Classification sources are `rule`, `fallback`, and `learned`; an LLM is never
   trusted to classify a transaction. A user category correction is recorded as
   `user_correction` feedback keyed by merchant and is applied to future imports
   for that user.
2. **Resolve financial meaning** — refunds and reversals are linked to the
   original purchase when detectable, internal transfers are marked so they do
   not count as spending or income, investments are separated from consumption,
   and duplicate rows are excluded from analytics. Linked refunds reduce the
   original purchase category rather than creating a separate refund bucket.
   Unrecognised UPI counterparties whose names or initials look like people are
   classified as transfers after known merchants, categories, and business
   keywords have been ruled out; recognised merchants and category signals take
   precedence.
3. **Derive analytics** — overview, period summaries, category breakdowns,
   comparisons, trends, account summaries, recurring commitments, largest
   expenses and merchant rankings are calculated in the backend from confirmed
   rows. Transaction counts are split into spending, income, transfer, and
   investment movements. Multi-account and overlapping statements are
   deduplicated before aggregation.
4. **Detect recurring commitments** — repeated merchant charges are grouped by
   cadence and direction with median amount, confidence, and transaction
   references. Monthly next dates use calendar arithmetic rather than a rounded
   day average. Subscriptions, bills, EMIs, and regular income are reported
   separately from discretionary spending.
5. **Generate insights** — detected patterns (for example, a category rising
   against its previous-period baseline) and recommendations are separate
   objects. Each detected pattern carries its period, derivation explanation,
   and transaction references; recommendations are explicitly labelled
   suggestions, not facts.
6. **Cache derived memory** — financial snapshots store only summary payloads,
   source references, generation time, freshness, and a ledger fingerprint. A
   new import, edit, exclusion, or deletion changes the fingerprint and
   invalidates stale snapshots. Snapshots never duplicate the transaction ledger
   and they expire after 30 minutes even when the ledger is unchanged.
7. **Plan with explicit consent** — budgets and savings goals are user-owned rows
   managed through confirmed API calls or approval-gated tools. Budget status
   compares actual net category spending with limits and reports approaching or
   exceeded alerts. Goal progress reports the required monthly contribution but
   labels any projection based on recent savings as illustrative, because future
   income and spending are not assumed to stay constant.
8. **Serve the conversation** — reads execute immediately through the tool
   gateway. Broad transaction or spending questions use the full imported period
   (the current year by default) and combine the overview, expense summary, and
   category breakdown, stating the covered date range and separating transfers
   from spending and income. A write call without approval returns
   `approval_required` with a pending approval and a human-readable argument
   summary. The user approves or rejects the exact proposal; on approval the
   backend executes the stored arguments, appends a confirmation message to the
   conversation, and refreshes the financial context.

### Supported statements and limitations

- Digital PDFs with a tabular date/description/debit/credit/balance layout,
  including common Indian bank statement formats and a generic header profile.
- Scanned PDFs via English OCR. Handwritten text, very low-resolution scans, and
  non-English statements are not supported reliably.
- Password-protected PDFs through the review flow. The password is required
  again if the file is reprocessed and is never stored.
- PDFs up to 15 MB and 70 pages; digital and OCR extraction share the same page
  cap. PDF loading and text extraction are bounded by timeouts.
- Extraction is deterministic and never performed by an LLM. Unusual layouts may
  require manual correction; rows with low confidence or balance mismatches are
  flagged, not silently imported.
- UPI person-to-person detection is a deterministic heuristic, not a lookup of
  real people. An unrecognised UPI counterparty with a short person-like name is
  treated as a transfer; a genuine small-business payment without a known
  merchant or business keyword can therefore be misclassified and corrected by
  the user.
- The engine extracts and displays a masked account number only. A full account
  number, when present in the PDF, is encrypted and used only for account
  grouping and duplicate detection.
- Original statement files are retained for 30 days after processing by default,
  then purged while metadata, review rows, and imported transactions remain. A
  downloaded file returns `410 STATEMENT_FILE_EXPIRED` after purge.

## Tools

| Tool | Kind | Scopes | Data |
| --- | --- | --- | --- |
| `get_financial_overview` | read | `financial:read` | Confirmed imports: net worth, income, spending, savings rate |
| `search_transactions` | read | `financial:read` | Individual confirmed rows by date, amount, merchant, direction, or role, with totals |
| `get_expense_summary` | read | `financial:read` | Confirmed period spending, count, average, change |
| `get_category_breakdown` | read | `financial:read` | Confirmed category amounts, shares, counts |
| `compare_spending_periods` | read | `financial:read` | Confirmed period comparison |
| `get_recurring_payments` | read | `financial:read` | Detected subscriptions, bills, EMIs, and regular income |
| `get_budget_status` | read | `financial:read` | Budget limits, actuals, utilization, alerts, history |
| `get_savings_goals` | read | `financial:read` | Goal progress, target date, required contribution |
| `get_financial_insights` | read | `financial:read` | Detected patterns and separated recommendations |
| `create_budget` | write | `financial:write` | **Approval required** before backend execution |
| `update_budget` | write | `financial:write` | **Approval required** before backend execution |
| `create_savings_goal` | write | `financial:write` | **Approval required** before backend execution |
| `update_savings_goal` | write | `financial:write` | **Approval required** before backend execution |
| `demo_approval_probe` | write (not exposed) | `financial:read` | Dry-run approval-gate probe; no financial action |

The original four tools keep version `2.0.0`; the newer read and write tools use
version `1.0.0`. All nine reads execute directly against the read-only
PostgreSQL role, scoped by the backend-issued user id. When no confirmed rows
exist, they return a no-data state rather than synthetic financial facts. A write
call without an approval returns `approval_required`; the approval stores the
exact validated arguments, and the backend recomputes a canonical SHA-256 hash
before execution so consent for one payload cannot execute another. The AI
registry exposes only the thirteen model tools; the probe remains backend-only.

Read results carry `data_source: "imported_statements"` and `synthetic: false`,
or `data_source: "none"` when no confirmed imports exist. Staged statement rows
are never visible to any tool.

## API surface

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/v1/auth/register` | Public | Create an account and session |
| `POST` | `/v1/auth/login` | Public | Sign in |
| `POST` | `/v1/auth/refresh` | Refresh cookie + CSRF | Rotate refresh session |
| `POST` | `/v1/auth/logout` | CSRF | Revoke current session |
| `GET` | `/v1/users/me` | Bearer | Profile + preferences |
| `PATCH` | `/v1/users/me` | Bearer | Update display name only |
| `PATCH` | `/v1/users/me/preferences` | Bearer | Update currency, locale, prefs |
| `PUT` | `/v1/users/me/password` | Bearer | Change password, rotate session |
| `DELETE` | `/v1/users/me` | Bearer + password | Permanently delete account and statement files |
| `GET` | `/v1/conversations` | Bearer | List own active conversations |
| `POST` | `/v1/conversations` | Bearer | Create a conversation |
| `GET` | `/v1/conversations/:id/messages` | Bearer | List own messages |
| `POST` | `/v1/conversations/:id/messages` | Bearer | Persist a user message, run the agent, persist the reply |
| `PATCH` | `/v1/conversations/:id` | Bearer | Rename own conversation |
| `DELETE` | `/v1/conversations/:id` | Bearer | Soft-delete own conversation |
| `GET` | `/v1/statements` | Bearer | List own statement imports (`limit`, `status`) |
| `POST` | `/v1/statements` | Bearer + rate limit | Upload a PDF (`file`, optional `password`) |
| `GET` | `/v1/statements/categories` | Bearer | List the user's transaction categories |
| `GET` | `/v1/statements/:id` | Bearer | Statement detail with staged/imported rows and categories |
| `GET` | `/v1/statements/:id/file` | Bearer | Download the decrypted PDF until retention expiry |
| `POST` | `/v1/statements/:id/password` | Bearer + rate limit | Submit a PDF password |
| `PATCH` | `/v1/statements/:id/transactions/:transactionId` | Bearer | Correct or include/exclude a staged row |
| `POST` | `/v1/statements/:id/confirm` | Bearer | Explicitly import included rows |
| `DELETE` | `/v1/statements/:id` | Bearer | Delete the import, its rows, and the encrypted file |
| `GET` | `/v1/financial/context` | Bearer | Compact derived overview, spending, categories, accounts, recent rows |
| `GET` | `/v1/financial/categories` | Bearer | List the user's categories for correction UI |
| `GET` | `/v1/financial/transactions` | Bearer | Confirmed owner-scoped transactions (`period`, `limit`) |
| `PATCH` | `/v1/financial/transactions/:transactionId/category` | Bearer + confirmed body | Correct an imported row and record merchant feedback |
| `GET` | `/v1/financial/analytics/overview` | Bearer | Overview metrics |
| `GET` | `/v1/financial/analytics/spending` | Bearer | Period spending summary |
| `GET` | `/v1/financial/analytics/categories` | Bearer | Category totals with shares |
| `GET` | `/v1/financial/analytics/compare` | Bearer | Compare two named/monthly/yearly periods |
| `GET` | `/v1/financial/analytics/trend` | Bearer | Monthly income/expense trend |
| `GET` | `/v1/financial/analytics/largest-expenses` | Bearer | Largest expenses in a period |
| `GET` | `/v1/financial/analytics/merchants` | Bearer | Merchant ranking |
| `GET` | `/v1/financial/accounts` | Bearer | Account summaries |
| `GET` | `/v1/financial/recurring` | Bearer | Recurring payments and commitments |
| `GET` | `/v1/financial/insights` | Bearer | Detected patterns and recommendations |
| `GET` | `/v1/financial/budgets` | Bearer | List monthly budgets |
| `GET` | `/v1/financial/budgets/status` | Bearer | Budget status for a month or id |
| `POST` | `/v1/financial/budgets` | Bearer + `confirmed: true` | Create a monthly budget |
| `PATCH` | `/v1/financial/budgets/:budgetId` | Bearer + `confirmed: true` | Update a monthly budget |
| `POST` | `/v1/financial/budgets/:budgetId/archive` | Bearer + `confirmed: true` | Archive a budget |
| `GET` | `/v1/financial/savings-goals` | Bearer | List savings goals |
| `GET` | `/v1/financial/savings-goals/:goalId` | Bearer | Goal detail with progress |
| `POST` | `/v1/financial/savings-goals` | Bearer + `confirmed: true` | Create a savings goal |
| `PATCH` | `/v1/financial/savings-goals/:goalId` | Bearer + `confirmed: true` | Update a savings goal |
| `GET` | `/v1/tool-approvals` | Bearer | List own approvals (`status`, `conversation_id`, `limit`) |
| `GET` | `/v1/tool-approvals/:approvalId` | Bearer | Approval detail |
| `POST` | `/v1/tool-approvals/:approvalId/approve` | Bearer | Approve and execute the stored exact arguments |
| `POST` | `/v1/tool-approvals/:approvalId/reject` | Bearer | Reject without executing |
| `POST` | `/internal/v1/tools/execute` | Service token + scopes + user context | Generic tool execution gateway |
| `GET` | `/internal/v1/ai/health` | Service token | Authenticated AI health |
| `GET` | `/health`, `/health/ready` | Public | Liveness / dependency readiness |

The AI service exposes `/health`, `/health/ready`, `/v1/internal/health`, and
the authenticated `POST /v1/agent/turns` endpoint. The browser has no path to
any `/internal` route or to the AI service.

## Data model

| Table | Key columns | Ownership |
| --- | --- | --- |
| `users` | `email`, `password_hash`, `status` | — |
| `refresh_sessions` | `user_id`, `token_hash`, `expires_at`, `revoked_at` | User cascade |
| `user_preferences` | `user_id`, `currency`, `locale`, `preferences` | User cascade |
| `conversations` | `user_id`, `title`, `status` | User cascade |
| `messages` | `conversation_id`, `user_id`, `role`, `content`, `metadata` | Conversation cascade |
| `tool_executions` | `user_id`, `conversation_id`, `turn_id`, `tool_name`, `tool_version`, `status`, `duration_ms`, `error_code`, `request_id` | User/conversation cascade |
| `tool_approvals` | `user_id`, `conversation_id`, `tool_name`, `arguments`, `arguments_hash`, `status`, `expires_at`, `decided_at` | User/conversation cascade |
| `transaction_categories` | `user_id`, `name`, `slug`, `color`, `icon`, `is_system` | User cascade; unique `(user_id, slug)` |
| `financial_accounts` | `user_id`, `name`, `institution_name`, `account_number_masked`, `account_number_encrypted`, `account_fingerprint`, `currency`, `source`, `metadata` | User cascade; unique non-null `(user_id, account_fingerprint)` |
| `statement_imports` | `user_id`, `financial_account_id`, `file_sha256`, `storage_key`, `status`, `institution_name`, `account_number_masked`, `statement_start_date`, `statement_end_date`, balances, reconciliation, counts, failure, timestamps | User cascade; active file unique `(user_id, file_sha256)` |
| `transactions` | `user_id`, `statement_import_id`, `financial_account_id`, `category_id`, `merchant_name`, `merchant_key`, `classification_source`, `classification_confidence`, `financial_role`, `is_transfer`, `is_refund`, `refund_of_transaction_id`, date/amount fields, `status`, `confidence`, `dedupe_key` | User/statement cascade; imported dedupe unique |
| `categorization_feedback` | `user_id`, `merchant_key`, `category_id`, `category_slug`, `source`, `correction_count`, `last_corrected_at` | User cascade; unique `(user_id, merchant_key)` |
| `budgets` | `user_id`, `name`, `month`, `currency`, `total_limit`, `notes`, `status` | User cascade; unique `(user_id, month)` |
| `budget_categories` | `budget_id`, `user_id`, `category_id`, `category_slug`, `limit_amount` | Budget/user cascade; unique `(budget_id, category_slug)` |
| `savings_goals` | `user_id`, `name`, `target_amount`, `current_amount`, `currency`, `target_date`, `monthly_contribution`, `status`, `notes` | User cascade |
| `financial_snapshots` | `user_id`, `snapshot_type`, `period_key`, period bounds, `data`, `data_source`, `source_refs`, `freshness`, `source_fingerprint`, `generated_at` | User cascade; unique `(user_id, snapshot_type, period_key)` |

Statement statuses: `uploaded`, `processing`, `password_required`,
`needs_review`, `imported`, `failed`, `deleted`. Transaction statuses: `staged`,
`imported`, `excluded`. Budget statuses: `active`, `archived`. Savings goal
statuses: `active`, `paused`, `completed`, `cancelled`.

Migrations:

| Migration | Purpose |
| --- | --- |
| `001`–`010` | Phases 1–3: users, conversations, messages, auth/session data, preferences, tool audit, approvals |
| `011-create-transaction-categories` | Per-user categories seeded on first extraction |
| `012-create-financial-accounts` | Accounts grouped by HMAC fingerprint; encrypted full number, masked display number |
| `013-create-statement-imports` | Encrypted-file metadata, status machine, period, balances, reconciliation, counts |
| `014-create-transactions` | Staged/imported rows, dedupe keys and occurrences, partial unique index for imported rows |
| `015-enhance-transactions-intelligence` | Merchant normalization, classification source/confidence, financial role, transfer/refund flags, refund linkage |
| `016-create-financial-intelligence` | Categorization feedback, budgets, budget categories, savings goals, derived financial snapshots |
| `017-bind-tool-approvals` | Exact approval arguments and canonical SHA-256 hash |

Public responses never include a password hash, refresh token, token hash, LLM
API key, internal service token, full account number, decrypted file bytes, or
statement password. Assistant metadata stores identifiers, statuses, durations,
and token counts, not financial payloads or message text.

## Health checks

```powershell
Invoke-RestMethod http://localhost:4000/health
Invoke-RestMethod http://localhost:4000/health/ready
Invoke-RestMethod http://localhost:8000/health
```

`GET /health` is a liveness check. `GET /health/ready` on the backend checks
PostgreSQL, Redis, and the AI service through an **authenticated internal
request**, returning HTTP `503` if any dependency is down. Browser code never
receives the internal service token.

## Verification commands

```powershell
# JavaScript: backend unit/API tests + frontend tests
npm test

# Frontend production build
npm run build

# AI service
cd ai
python -m pytest
ruff check .
ruff format --check .
```

Backend tests require a disposable PostgreSQL database:

```powershell
$env:TEST_DATABASE_URL='postgresql://user:password@localhost:5432/finora_test'
npm --prefix backend test
```

Recorded Phase 5 results are in
[backend/docs/VERIFICATION.md](backend/docs/VERIFICATION.md).

## Environment variables

### `backend/.env`

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development`, `test`, or `production` |
| `HOST`, `PORT` | Backend bind address and port |
| `DATABASE_URL` | PostgreSQL connection URL |
| `REDIS_URL` | Redis connection URL |
| `SESSION_SECRET` | ≥32-character access-token signing secret |
| `ACCESS_TOKEN_SECRET` | Optional override for `SESSION_SECRET` |
| `ACCESS_TOKEN_TTL_MINUTES` | Access-token lifetime (default 15) |
| `SESSION_TTL_DAYS` | Refresh lifetime fallback (default 7) |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh lifetime; wins over `SESSION_TTL_DAYS` |
| `COOKIE_SECURE` | Override Secure flag; defaults to production-only |
| `COOKIE_SAME_SITE` | `strict`, `lax`, or `none`; refresh uses Strict |
| `INTERNAL_SERVICE_TOKEN` | ≥24-character service-to-service secret |
| `AI_SERVICE_URL` | Internal AI service base URL |
| `AI_TIMEOUT_MS` | Internal AI turn timeout |
| `TOOL_EXECUTION_TIMEOUT_MS` | Backend tool execution timeout (default 5000) |
| `AGENT_AUDIT_QUEUE_ENABLED` | Enqueue agent completion audit events (default true) |
| `STATEMENT_ENCRYPTION_KEY` | ≥32-character dedicated statement key; required in production |
| `STATEMENT_STORAGE_DIR` | Encrypted file root; defaults to `backend/storage/statements` |
| `STATEMENT_MAX_FILE_MB` | Upload size limit (default 15, max 50) |
| `STATEMENT_OCR_ENABLED` | Enable scanned-PDF OCR fallback (default true) |
| `STATEMENT_PROCESSING_MODE` | `background` (default) or `inline` |
| `STATEMENT_FILE_RETENTION_DAYS` | Days to retain encrypted originals (default 30) |
| `STATEMENT_UPLOAD_RATE_LIMIT_MAX` | Uploads/password attempts per rate-limit window (default 30) |
| `CORS_ORIGIN` | Allowed browser origin(s), comma-separated |
| `AUTH_RATE_LIMIT_WINDOW_MINUTES` | Auth rate-limit window |
| `AUTH_RATE_LIMIT_MAX` | Login/register requests per window |
| `REFRESH_RATE_LIMIT_MAX` | Refresh requests per window |
| `TRUST_PROXY` | Optional Express trust-proxy hop count |
| `LOG_LEVEL` | Pino log level |

Phase 5 adds no mandatory backend environment variables. Snapshot freshness is
30 minutes and approval lifetime is 10 minutes; both are code constants rather
than deployment settings.

### `ai/.env`

| Variable | Purpose |
| --- | --- |
| `ENVIRONMENT` | `development`, `test`, or `production` |
| `HOST`, `PORT` | Internal bind address and port |
| `INTERNAL_SERVICE_TOKEN` | Must match the backend exactly |
| `BACKEND_INTERNAL_URL` | Authenticated internal backend base URL |
| `AI_DATABASE_URL` | Dedicated SELECT-only PostgreSQL URL for the nine read tools |
| `AI_DATABASE_POOL_SIZE`, `AI_DATABASE_MAX_OVERFLOW` | Read-only connection pool limits |
| `AI_DATABASE_POOL_TIMEOUT_SECONDS` | Read-only pool acquisition timeout |
| `BACKEND_TIMEOUT_SECONDS` | Internal HTTP timeout |
| `TOOL_TIMEOUT_SECONDS` | Maximum duration of one tool call |
| `AGENT_MAX_TOOL_ROUNDS` | Fail-closed tool/model loop limit |
| `AGENT_MAX_TOOL_CALLS_PER_ROUND` | Tool-call fan-out limit per model response |
| `AGENT_MAX_TOTAL_TOOL_CALLS` | Total tool-call budget per turn |
| `AGENT_TURN_TIMEOUT_SECONDS` | Whole-turn timeout |
| `AGENT_PARALLEL_TOOL_CALLS` | Run independent calls in one round concurrently |
| `AGENT_HISTORY_MAX_MESSAGES` | Memory message budget |
| `AGENT_HISTORY_MAX_CHARS` | Memory character budget |
| `LLM_PROVIDER` | `stub` (default) or `openai_compatible` |
| `LLM_MODEL` | Provider model name |
| `LLM_API_KEY` | Provider key; stays only in the AI service |
| `LLM_BASE_URL` | OpenAI-compatible base URL |
| `LLM_TIMEOUT_SECONDS` | One provider request timeout |
| `LLM_MAX_RETRIES` | Transient-failure retries |
| `LLM_RETRY_BASE_DELAY_SECONDS` | Exponential backoff base |
| `LLM_TEMPERATURE` | Sampling temperature |
| `LLM_MAX_OUTPUT_TOKENS` | Response token ceiling |

### `frontend/.env` (optional)

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Browser API base path; defaults to `/api` |

## Security model at a glance

- Passwords are hashed with Argon2id; plaintext passwords are never stored,
  logged, or returned.
- Access tokens are short-lived and sent in the `Authorization` header.
- Refresh tokens live only in an HttpOnly, SameSite=Strict, `Path=/v1/auth`
  cookie and are stored server-side as SHA-256 hashes. Refresh/logout use
  double-submit CSRF.
- Public request bodies never carry a trusted user id. The backend resolves the
  user exclusively from the verified access token.
- Every conversation, message, statement, account, category, and transaction
  query is scoped by the authenticated owner. Another user's statement is
  indistinguishable from a missing one (`404 STATEMENT_NOT_FOUND`).
- Statement uploads are validated by MIME, size, PDF header, and `%%EOF`; the
  file bytes are stored only as an AES-256-GCM envelope.
- File encryption keys, account-number encryption keys, account fingerprints,
  and transaction dedupe keys are derived with HKDF-SHA-256 from
  `STATEMENT_ENCRYPTION_KEY` (or the development fallback). These are domain
  separated so a key used for one purpose cannot decrypt another.
- Full account numbers are encrypted; only a masked form is returned to the
  browser. Statement passwords are kept in memory for one request and never
  stored.
- Encrypted files live outside PostgreSQL beneath a root-checked path, with
  directory mode `0700` and file mode `0600` where supported. Storage keys are
  validated against the root to prevent traversal.
- Retention purges original files after 30 days by default; metadata and
  imported transactions remain. Account deletion removes the user's statement
  directory explicitly.
- Statement PDFs, passwords, and full account numbers are never placed in AI
  context or logs. The agent receives only scoped financial tool results over
  confirmed imports, including individual transaction rows when it searches them.
- The AI service is internal-only. It holds a dedicated SELECT-only
  PostgreSQL credential for the nine read tools and the internal service token
  for the four write tools. It has no write database credentials and no
  arbitrary backend URL access.
- The read-only role can only `SELECT` seven financial tables, cannot write or
  run DDL, and starts every session with `default_transaction_read_only = on`.
  Every query is scoped by the backend-issued user id.
- The backend gateway authenticates the service token with a constant-time
  comparison, derives the user only from the internal header, re-validates the
  tool name and arguments, checks ownership and scopes, enforces approval, and
  applies a timeout.
- Approval state is owned and consumed by the backend. The model can only
  forward an approval id; it can never assert that an approval exists.
- Every approval is bound to the requesting user, conversation, tool name, and a
  canonical SHA-256 hash of the exact validated arguments. Approving one payload
  cannot execute a different one. Approval consumption is atomic and expires
  after 10 minutes; approved execution uses the stored arguments, not a fresh
  model call.
- Budgets, budget categories, savings goals, categorization feedback, and
  financial snapshots are owner-scoped. Public write bodies cannot set
  ownership, status history, or calculated fields, and require
  `confirmed: true`. Foreign ids return not-found rather than leaking existence.
- Financial analytics and insight payloads are computed server-side from
  confirmed rows. The browser and model receive aggregates and references, never
  raw SQL access or another user's rows.
- Financial snapshots store derived summaries only, with a ledger fingerprint for
  invalidation and a 30-minute freshness bound. They are not a second ledger and
  never use a vector store.
- Financial payloads, budget/goal contents, and approval arguments are excluded
  from logs; logs retain identifiers, tool names, statuses, durations, and error
  codes only.
- Agent tool execution is bounded by per-round, total-call, per-tool, and
  whole-turn limits. Provider retries apply only to transient failures and never
  duplicate a completed tool action.
- Logs include request/conversation/turn ids, provider/model, tool names,
  statuses, iterations, durations, and token usage. They exclude secrets,
  message content, statement content, and financial payloads.
- `.env` files, keys, PEMs, JWKs, virtual environments, encrypted statements, and
  build outputs are gitignored.

See [backend/docs/ARCHITECTURE.md](backend/docs/ARCHITECTURE.md) for trust
boundaries and flows.

## Root commands

| Command | Description |
| --- | --- |
| `npm run install:all` | Install backend and frontend dependencies |
| `npm run dev` | Backend + frontend dev servers |
| `npm run dev:backend` | Backend only |
| `npm run dev:frontend` | Frontend only |
| `npm run dev:web` | Alias for `dev:frontend` |
| `npm run build` | Production frontend build |
| `npm test` | Backend and frontend tests |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:migrate:undo` | Revert the latest migration |
| `npm run db:status` | Show applied/pending migrations |
| `npm run infra:up` | Start PostgreSQL and Redis |
| `npm run infra:down` | Stop infrastructure containers |
| `npm run infra:logs` | Follow infrastructure logs |

## Troubleshooting

- **Docker API not available** — start Docker Desktop, wait for the engine, then
  retry `npm run infra:up`. On Windows, Docker Desktop's Linux engine requires
  WSL 2; if `wsl -l -v` reports that WSL is not installed, run `wsl --install`,
  reboot, and start Docker Desktop.
- **Ports 5432/6379 already in use** — change ports in
  `backend/docker/.env` and update the backend `DATABASE_URL` / `REDIS_URL`.
- **Ports 4000/5173/8000 already in use** — run `npm run dev -- --port 5174`
  (the extra argument reaches Vite), or start the frontend alone with
  `npm run dev:frontend -- --port 5174`. For the AI service, start Uvicorn with
  `--port 8100` and set `AI_SERVICE_URL=http://localhost:8100`.
- **Readiness returns 503** — check each component in the response and the
  backend logs. `aiService` uses the authenticated internal health endpoint, so
  both services must share `INTERNAL_SERVICE_TOKEN`.
- **Agent replies with a safe 502** — check the AI service logs for provider or
  tool failures. The user message is still persisted; reload the conversation.
  If you use a hosted provider, verify `LLM_BASE_URL`, `LLM_MODEL`, and
  `LLM_API_KEY`.
- **401 on refresh after a reload** — the refresh cookie is scoped to
  `Path=/v1/auth`; call refresh through the same origin and send
  `x-csrf-token`. A signed-out first load is expected to return 401 and show the
  auth screen.
- **403 `CSRF_VALIDATION_FAILED`** — the `finora_csrf` cookie and
  `x-csrf-token` header are missing or differ.
- **403 `ORIGIN_NOT_ALLOWED`** — add the exact browser origin (including port)
  to `CORS_ORIGIN` and restart the backend.
- **`409 STATEMENT_DUPLICATE`** — the same PDF was already uploaded for this
  user. Open the existing import from the error details or delete it before
  retrying.
- **Statement stuck in `password_required`** — enter the PDF password in the
  statement detail. A wrong password returns `422 STATEMENT_PASSWORD_INVALID`
  without changing the state.
- **`422 NO_TRANSACTIONS_FOUND` / OCR failure** — the PDF layout was not
  recognized. Try a digital statement or a clearer scan. OCR supports English
  text only.
- **`410 STATEMENT_FILE_EXPIRED`** — the original encrypted PDF was purged after
  the retention period. Review data and imported transactions remain; upload the
  file again to retain a copy.
- **`409 STATEMENT_NOT_EDITABLE` / `STATEMENT_NOT_REVIEWABLE`** — only imports in
  `needs_review` can be edited or confirmed. A failed import must be deleted and
  uploaded again.
- **Statement import succeeds but the agent still answers with no data** — only
  confirmed `imported` rows count. Confirm the import, then ask again. The tool
  response reports `data_source: "imported_statements"` once confirmed data
  exists. If every read reports `data_source: "none"`, check that
  `AI_DATABASE_URL` points at the read-only role and that the role's `SELECT`
  grants are present.
- **`APPROVAL_REQUIRED` in a tool result** — this is expected for a write tool.
  The action is waiting in `/v1/tool-approvals`; approve or reject the exact
  proposal from the financial context panel. Do not retry the model call with a
  fabricated approval id.
- **`409 APPROVAL_NOT_PENDING` / `410 APPROVAL_EXPIRED`** — the approval was
  already decided, consumed, or passed its 10-minute lifetime. Ask the agent to
  propose the action again.
- **`403 APPROVAL_INVALID`** — the approval id was reused, belonged to another
  user/conversation/tool, or the arguments no longer match the stored canonical
  hash. The backend will not execute a changed payload under an old consent.
- **`422` on a budget or goal write** — public write requests require
  `confirmed: true` and a complete valid body. The backend does not silently add
  confirmation.
- **The financial panel is empty** — confirm a statement import first. When no
  confirmed rows exist, the panel explains how to import data instead of showing
  invented figures. Agent read tools also return an explicit no-data state.
- **Financial data looks stale** — snapshots are invalidated when imported rows
  change and expire after 30 minutes. Use the panel refresh button or call
  `GET /v1/financial/context` again.
- **Database errors** — run `npm run db:migrate` and check `DATABASE_URL`.
- **Session errors after restarting** — keep `SESSION_SECRET` stable; changing it
  invalidates access tokens. Existing refresh sessions still rotate normally.
- **Encrypted statement files cannot be read after changing `.env`** — keep
  `STATEMENT_ENCRYPTION_KEY` stable. Changing the key makes existing encrypted
  files and account numbers unreadable. In development the fallback is
  `SESSION_SECRET`, so rotating that secret also rotates the statement key.

## Documentation

- [Architecture](backend/docs/ARCHITECTURE.md)
- [Development guide](backend/docs/DEVELOPMENT.md)
- [Phase 5 verification](backend/docs/VERIFICATION.md)
- [Shared contracts](backend/contracts/README.md)
- [Infrastructure](backend/docker/README.md)
- [AI service](ai/README.md)

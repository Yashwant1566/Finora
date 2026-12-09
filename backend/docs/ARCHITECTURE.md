# FINORA architecture — Phase 5

## Product principle

FINORA is agent-first. The primary interface is a conversation, not a dashboard.
Phase 1 established the agent, tool, and persistence boundaries. Phase 2 added
real user identity, secure sessions, user-owned data, and an authenticated
backend ↔ AI health boundary. Phase 3 connected the conversation API to a
provider-independent agent loop and an authenticated backend tool gateway.
Phase 4 added a **bank statement PDF import engine** that turns user-uploaded
statements into confirmed, owner-scoped transactions. Phase 5 adds a
**financial intelligence engine**: deterministic transaction classification,
analytics, recurring detection, insights, budgets, savings goals, derived
financial memory, and approval-first write tools.

The agent cannot write SQL or move money. Its nine financial read tools execute
owner-scoped SELECT queries through a dedicated read-only PostgreSQL role; the
four write tools return through the authenticated backend gateway. Statement
files, passwords, full account numbers, and staged review rows are never exposed
to the model. Financial writes execute only after an explicit backend-owned
approval.

## System context

```mermaid
flowchart LR
  Browser["Browser<br/>React + Vite"]
  Backend["Express backend<br/>auth, ownership, persistence,<br/>tool execution authority"]
  Importer["Statement importer<br/>validate, decrypt, parse,<br/>OCR, stage, confirm"]
  Engine["Financial intelligence<br/>classification, analytics,<br/>recurring, budgets, goals,<br/>derived memory"]
  Storage[("Encrypted statement<br/>files on disk")]
  DB[("PostgreSQL")]
  Redis[("Redis")]
  Queue["BullMQ audit worker"]
  AI["FastAPI agent service<br/>internal only"]
  Provider["LLM provider<br/>stub or OpenAI-compatible"]

  Browser -->|"Bearer token<br/>multipart upload"| Backend
  Backend --> Importer
  Backend --> Engine
  Importer --> Storage
  Importer --> DB
  Engine --> DB
  Backend --> DB
  Backend --> Redis
  Backend --> Queue
  Queue --> Redis
  Backend -->|"service token<br/>POST /v1/agent/turns"| AI
  AI -->|"SELECT-only role<br/>scoped financial reads"| DB
  AI -->|"service token + trusted user header<br/>write tools only"| Backend
  AI -->|"provider-neutral interface"| Provider
```

The browser never calls the AI service. The AI service reads financial data
only through a dedicated SELECT-only PostgreSQL role and never accesses the
statement store, staged review rows, approvals, or audit tables. It reaches the
Express backend only for agent turns, the four approval-gated write tools, and
internal health. The backend remains the write execution and authorization
authority. The internal service token and any LLM API key are never exposed to
the browser.

## Services

| Service | Responsibility | Trust zone |
| --- | --- | --- |
| `frontend` | Auth, conversation UI, history, composer, statements upload/review/history, contextual financial panel, approvals | Untrusted browser |
| `backend` | Auth, token rotation, ownership, persistence, statement import, financial intelligence, agent invocation, tool gateway, approvals, audit queue | Public edge + private server |
| `ai` | Agent orchestration, provider abstraction, bounded tool execution, context assembly, structured logs | Private internal |
| PostgreSQL | Users, sessions, conversations, messages, tool audit/approvals, accounts, imports, categories, transactions, classification feedback, budgets, goals, snapshots | Private |
| Statement store | AES-256-GCM encrypted statement PDFs beneath the storage root | Private filesystem |
| Redis / BullMQ | Queue transport and optional agent audit events | Private |
| LLM provider | Optional hosted model behind the provider interface | External, reachable only from the AI service |

## Authentication and session architecture

The Phase 2 session model is unchanged.

- Passwords are hashed with Argon2id (`memoryCost: 19456`, `timeCost: 2`,
  `parallelism: 1`, `hashLength: 32`) and verified with `argon2.verify`.
- Access tokens are JWT HS256 tokens with `sub`, `sid`, `typ: "access"`, issuer,
  audience, and expiry. The secret is `ACCESS_TOKEN_SECRET`, falling back to
  `SESSION_SECRET`.
- Refresh tokens are 32 random bytes in the HttpOnly, SameSite=Strict,
  `Path=/v1/auth` `finora_refresh` cookie. Only their SHA-256 digest is stored.
- Refresh rotation is mandatory. Reuse revokes all active sessions for the user.
- Every protected request verifies the access JWT and reloads its `sid`; a
  revoked session invalidates outstanding access tokens immediately.
- `finora_csrf` and the `x-csrf-token` header provide double-submit CSRF for
  refresh/logout. `requireRefreshCookie` runs before CSRF so a signed-out first
  load returns `401` (auth screen), not `403`.
- User identity for ownership is always `req.auth.userId`. Public bodies, query
  parameters, and uploads never supply a trusted user id.
- Account deletion is a hard delete after password confirmation. Database
  cascades remove owned rows, and statement files are removed explicitly because
  they live outside PostgreSQL.

## Conversation and agent sequence

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant N as Express backend
  participant P as PostgreSQL
  participant A as AI service
  participant L as LLM provider

  B->>N: POST /v1/conversations/:id/messages<br/>Bearer access token
  N->>N: Verify JWT, load session + active user
  N->>P: Load conversation WHERE id AND user_id AND status != 'deleted'
  N->>P: Transaction: insert user message, update title/timestamp
  N->>P: Load bounded recent history + preferences
  N->>A: POST /v1/agent/turns<br/>service token, user id, scopes, context
  A->>A: Build system policy + trusted context + history + tool schemas
  A->>L: complete(messages, tools)
  L-->>A: final answer or tool calls
  loop bounded rounds
    alt read tool
      A->>P: SELECT confirmed rows<br/>WHERE user_id (read-only role)
      A->>A: Compute scoped financial result
    else write tool
      A->>N: POST /internal/v1/tools/execute<br/>service token, user header, scopes
      N->>P: Verify conversation owner; validate tool, args, approval
      N-->>A: structured approval-required or execution result
    end
    A->>L: complete(messages + tool results, tools)
  end
  A-->>N: answer + provider/model/iterations/usage/tool records
  N->>P: Insert assistant message with metadata.agent
  N-->>B: 201 { conversation, message, assistantMessage }
```

Failure semantics:

- The user message commits before the AI call. A provider, tool, timeout, or
  gateway failure never loses the user's input.
- On failure, no assistant message is persisted. The API returns a safe
  structured error; the frontend resyncs persisted history and shows a banner.
- Provider retries are limited to transient failures and never duplicate a
  completed tool action.
- The orchestrator fails closed on iteration, total-call, or turn-time limits.

## Statement import architecture

The importer is a backend module. It is deliberately separate from the agent
orchestrator and never sends statement content to an LLM.

### Upload and validation

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant N as Express backend
  participant S as Encrypted store
  participant P as PostgreSQL
  participant W as Statement processor

  B->>N: POST /v1/statements<br/>multipart file + optional password
  N->>N: Rate limit; MIME, size, %PDF- header, %%EOF checks
  N->>N: SHA-256; active-import duplicate check
  N->>N: Detect encryption with pdfjs
  alt encrypted and no password
    N->>P: Insert statement_import (password_required)
    N-->>B: 201 detail; prompt for password
  else readable or password supplied
    N->>P: Insert statement_import (processing)
    N->>S: AES-256-GCM encrypt + atomic write
    N->>W: Schedule background processing<br/>(password flow runs inline)
    N-->>B: 201 detail (or needs_review when inline)
  end
```

Validation order:

1. `requireAuth` and `requireActiveUser`.
2. Statement upload rate limiter.
3. Multipart file presence, configured size limit, `application/pdf` MIME.
4. A `%PDF-` header within the first 1024 bytes and a `%%EOF` marker in the last
   2048 bytes. Truncated or fake PDFs return `422 INVALID_PDF`.
5. Per-user SHA-256 duplicate check among imports whose status is not `failed`
   or `deleted`. The partial unique index
   `(user_id, file_sha256) WHERE status NOT IN ('failed','deleted')` is the
   race-safe authority.
6. PDF encryption detection. An encrypted file without a password is stored as
   `password_required`; the password is requested separately.
7. File storage. The row is inserted before the file is written; a failed write
   removes the row and returns `500 STATEMENT_STORAGE_FAILED`.

### Status machine

```mermaid
stateDiagram-v2
  [*] --> processing: Upload readable PDF
  [*] --> password_required: Encrypted, no password
  password_required --> processing: Correct password submitted
  password_required --> password_required: Wrong password / retry
  processing --> needs_review: Rows extracted and staged
  processing --> failed: Invalid, unreadable, OCR failure, no rows
  needs_review --> imported: Explicit confirmation
  needs_review --> [*]: Delete
  imported --> [*]: Delete (removes rows)
  failed --> [*]: Delete
```

`uploaded` is a compatibility state for a row created before processing is
scheduled. Startup resumes `uploaded` and `processing` imports left behind by a
crash.

### Extraction pipeline

```mermaid
flowchart TD
  A["Decrypt PDF in memory"] --> B["pdfjs positioned text layout<br/>max 70 pages, bounded timeout"]
  B --> C["Deterministic parser<br/>bank profile + table headers"]
  C --> D{"Rows found?"}
  D -->|yes| E["Validation, reconciliation,<br/>categories, dedupe"]
  D -->|no, OCR enabled| F["Rasterize up to 70 pages<br/>tesseract.js English model"]
  F --> G["Layout from OCR text"]
  G --> E
  E --> H["Stage transactions<br/>status = staged"]
  H --> I["statement_imports.status = needs_review"]
```

Design decisions:

1. **Deterministic first.** The parser uses positioned text and header detection.
   OCR is only a fallback when no digital rows are found. No LLM extracts
   transactions.
2. **Bank profiles are vocabulary only.** HDFC, ICICI, SBI, Axis, Kotak, and YES
   profiles add header aliases; parsing, validation, and security do not depend
   on a bank-specific code path. A generic profile covers other tabular layouts.
3. **Amount handling** accepts `₹`, `Rs`, commas, decimals, parentheses, and
   trailing `Dr`/`Cr`. Direction is mapped from debit/credit columns where
   available, then from markers, then inferred from running-balance movement.
   Ambiguity becomes a flag, not a guess.
4. **Dates** support common Indian statement formats. Ambiguous dates are
   flagged. Rows outside the detected statement period and out-of-order rows are
   flagged.
5. **Reconciliation** compares opening balance plus signed transaction values
   against the closing balance. The import stores `balanced`, `mismatch`, or
   `unavailable` and the difference. The final row can carry
   `closing_balance_mismatch`.
6. **Confidence** starts from layout facts (description, date, balance, column
   mapping) and is penalized by validation flags. Rows below `0.7` receive
   `low_confidence`. OCR confidence is capped.
7. **Categories** are seeded per user from a fixed system list and assigned by
   deterministic description rules. Users can change a staged row's category.
8. **Staged rows are isolated.** Only `imported` rows are read by financial
   tools, so pre-confirmation data is invisible to the agent.

### Duplicate prevention

- **File level:** identical bytes for the same user cannot be active twice. The
  error is `409 STATEMENT_DUPLICATE` with the existing import id and status.
  Failed and deleted imports can be retried.
- **Row level:** an HMAC-SHA-256 dedupe key covers account fingerprint, date,
  direction, exact amount in paise, and normalized description. Noise tokens
  such as UPI/NEFT/IMPS/reference markers are removed. Repeated identical rows
  within one statement receive occurrence numbers, so a genuine repeated
  transaction is not lost.
- Rows whose key and occurrence already exist in a confirmed import are marked
  `is_duplicate`, flagged `duplicate`, and excluded by default.
- The confirmation transaction re-checks existing imported occurrences with row
  locks. A partial unique index on `(user_id, dedupe_key, dedupe_occurrence)
  WHERE status = 'imported'` is the final database guard.
- Confirmation is idempotent: a repeat returns `alreadyImported: true`. An
  all-duplicate statement can be finished with zero imported rows and a
  `duplicatesSkipped` count; `422` is returned only when there is nothing
  selected and nothing duplicate-candidate.

### Review, confirmation, and deletion

- Only `needs_review` imports are editable and confirmable.
- Editable fields: transaction date, description, amount, direction, category,
  and `included`. Substantive edits set `edited_by_user`, raise confidence to
  `0.99`, add `user_corrected`, and recompute the dedupe key.
- Confirmation runs in a database transaction with `FOR UPDATE` locks on the
  import and staged rows. It creates or reuses a `financial_accounts` row by HMAC
  fingerprint, marks included rows `imported`, non-included rows `excluded`, and
  updates counts/status/timestamps atomically.
- Deleting an import hard-deletes its row, cascading transactions. The encrypted
  file is removed after the database transaction. An orphaned financial account
  is deleted when no imports or imported transactions remain.

### File encryption and storage

- Statement files use AES-256-GCM with a random 12-byte IV and 16-byte tag. The
  envelope is `[version][iv][tag][ciphertext]`.
- Account-number secrets use a text envelope
  `v1.iv.tag.ciphertext` (base64url) under a separate derived key.
- Keys are derived with HKDF-SHA-256 from `STATEMENT_ENCRYPTION_KEY` (or
  `SESSION_SECRET` in development/test), with domain-separated `info` values:
  - `statement-file/v1`
  - `account-number/v1`
  - `account-fingerprint/v1`
- Storage keys are `<userId>/<importId>.pdf.enc` beneath the configured root.
  Every read/write/delete resolves and checks the path against the root to
  prevent traversal. Directories use mode `0700`, files `0600` where the
  platform supports it.
- Full account numbers are stored only encrypted. The API and UI receive a
  masked `XXXX XXXX 1234` value. Account grouping and duplicate detection use a
  keyed HMAC fingerprint, never the plaintext number.

### Retention

- Default retention is **30 days after processing** for the original encrypted
  PDF. A startup pass and a six-hour interval purge up to 500 expired files per
  pass and set `file_deleted_at`; the import row, review data, and imported
  transactions remain.
- The download endpoint checks retention and returns
  `410 STATEMENT_FILE_EXPIRED` after purge.
- Deleting a user removes the entire encrypted statement directory after the
  database cascade succeeds. A cleanup failure is logged without leaking file
  content or secrets.

## Tool gateway

`POST /internal/v1/tools/execute` is the agent's write execution path. The AI
service's nine read tools execute directly against the read-only role and no
longer use this gateway.

Order of enforcement for a gateway call:

1. Constant-time service-token verification.
2. `financial:read` scope check from the internal scopes header.
3. User resolution from the backend-issued `x-finora-user-id` header. The user
   must exist; the request body cannot carry identity.
4. Tool lookup in the backend registry. Unknown tools return `400`.
5. Conversation ownership check. A foreign or deleted conversation returns
   `404`, indistinguishable from a missing one.
6. Tool enablement and required-scope check.
7. Server-side argument validation with the tool's Zod schema.
8. Approval enforcement when the tool requires it.
9. Bounded execution with `TOOL_EXECUTION_TIMEOUT_MS`.
10. Structured response plus a `tool_executions` audit row.

The AI service validates write arguments before calling the gateway, but the
backend re-validates them independently. A compromised or hallucinating model
cannot skip the backend checks.

### Approval-first writes

The Phase 4 approval foundation is now a complete write path. `tool_approvals`
stores `pending`, `approved`, `rejected`, `consumed`, and `expired` states with
an expiry (10 minutes) and decision timestamp. Phase 5 adds the validated
`arguments` JSONB payload and a canonical SHA-256 `arguments_hash`.

1. A write tool called without an approval id is **never executed**. The gateway
   creates a pending approval bound to the user, conversation, tool name,
   validated arguments, argument hash, and expiry, records a
   `tool_executions.status = 'approval_required'` row, and returns an
   `approval_required` result containing the approval id and a human-readable
   argument summary.
2. Approval listing, detail, approve, and reject endpoints live under
   `/v1/tool-approvals`. Every query is owner-scoped; a foreign approval returns
   `404`.
3. On approve, the backend recomputes the canonical hash from the stored
   arguments and compares it to `arguments_hash`. It verifies owner,
   conversation, tool, state, and expiry, then atomically consumes the approval
   **before** execution. Execution uses the stored arguments, not a new model
   call, so the model cannot substitute a different payload after consent.
4. A reused, mismatched, foreign, expired, or non-pending approval fails closed
   with `403`/`409`/`410` and is never executed. Rejection stores the decision
   and executes nothing.
5. Successful execution records a tool execution, appends a confirmation message
   to the conversation, and returns the result through the approval API so the
   browser can refresh financial context.

The backend-only `demo_approval_probe` remains an internal test of the gate and
performs no financial action.

## Financial intelligence architecture

The Phase 5 engine lives in `backend/src/modules/financial` and
`backend/src/modules/intelligence`. It remains backend-owned for writes,
approvals, snapshots, audit, and every public financial API. The AI service
contains a read-only port of the confirmed-ledger calculations for the agent's
nine read tools; both implementations are deterministic and parity-tested.

### Transaction enrichment

```mermaid
flowchart TD
  A["Imported transaction rows"] --> B["Normalize description<br/>merchant name + merchant key"]
  B --> C["Load user categorization feedback"]
  C --> D["Classify: learned correction,<br/>deterministic rules, fallback"]
  D --> E["Persist classification_source,<br/>classification_confidence, financial_role"]
  E --> F["Link refunds to the original purchase"]
  E --> G["Mark internal transfers"]
  F --> H["Derived ledger view<br/>deduplicated, refunds netted"]
  G --> H
```

- Classification sources are `rule`, `fallback`, and `learned`. A deterministic
  ruleset covers Food/Dining, Shopping, Groceries, Transport, Healthcare,
  Entertainment, Bills, Rent, Education, Salary, Investments, Transfers,
  Refunds, Fees, and Other. No LLM classification path exists; the model is
  never trusted to assign financial meaning.
- A user category correction is authoritative for that user's merchant key. It
  is stored as `categorization_feedback` (`source = user_correction`, correction
  count, last corrected time) and applied to future imports. Feedback is
  per-user and never shared.
- Refunds and reversals are linked to the original purchase when a matching
  earlier debit exists. A linked refund is attributed to the original purchase
  category, so category expenditure is net rather than double-counted. Unlinked
  refunds remain visible but are not treated as income.
- Transfers are flagged with `is_transfer` and excluded from spending and income
  totals. Investments are separated from consumption. Duplicate imported rows
  are excluded from all aggregates.
- Extraction confidence (how well the row was read) and classification
  confidence (how sure the financial meaning is) are separate persisted fields.

### Analytics and derived memory

All analytics read the confirmed ledger (`status = 'imported'`, not excluded)
and are owner-scoped:

| Capability | Module | Output |
| --- | --- | --- |
| Overview, spending, categories, comparisons, trends, account summaries, largest expenses, merchants, cash-flow, compact context | `analytics.service.js` | Backend-calculated aggregates with period, source, and disclaimer |
| Period windows and previous-period baselines | `periods.js` | Calendar month/year or named windows (`last_month`, `last_30_days`, …) |
| Recurring detection | `recurring.service.js` | Subscriptions, bills, EMIs, and regular income with cadence, median amount, confidence, references, next date |
| Insights | `insight.service.js` | Detected patterns and recommendations as separate objects |
| Budgets | `budget.service.js` | Monthly limits, actual-vs-planned, utilization, approaching/exceeded alerts, history |
| Savings goals | `savings-goal.service.js` | Progress, target date, required monthly contribution, illustrative scenario |

- `last_month` means the full calendar month before the current month. Previous
  period comparisons use the true preceding window of the same length.
- Recurring next dates use calendar arithmetic per cadence (a monthly charge on
  the 31st rolls to the last valid day), not a rounded average interval.
- Insights never present a recommendation as a detected fact. Each detected
  pattern carries its period, derivation explanation, and transaction
  references. Recommendations are labelled suggestions.
- Budget and goal progress do not assume future income or spending stay
  constant. Any projection based on recent savings is explicitly illustrative.
- Savings rate is derived, not stored as truth, and protects against a zero or
  missing income denominator.

### Financial memory and freshness

`financial_snapshots` stores **derived summaries only** — never a second copy of
the transaction ledger and never embeddings. A snapshot row records
`snapshot_type`, `period_key`, period bounds, the derived `data`, `data_source`,
`source_refs`, `freshness`, a ledger `source_fingerprint`, and `generated_at`.
The unique key is `(user_id, snapshot_type, period_key)`.

- The ledger fingerprint is composed from owner-scoped imported transaction
  count and the latest transaction id, so a new import, edit, exclusion, or
  deletion changes it without hashing the whole ledger.
- A cached snapshot is used only when the fingerprint matches and it is younger
  than 30 minutes. Otherwise it is recomputed and upserted.
- Upserts are race-safe: a unique conflict updates the winning row rather than
  failing the request.
- Read responses expose `freshness` (`generated_at`, `age_minutes`, `cached`,
  `data_source`) so the AI and UI can say when data is stale.
- When the user has no confirmed rows, analytics return an explicit no-data
  state rather than inventing values. The backend tool gateway retains the
  legacy labelled synthetic fallback for the original four read tools if they
  are invoked directly; the agent no longer calls that path.

### Tool surface

The registry holds thirteen model-visible tools plus the hidden probe:

| Kind | Tools | Scope | Execution |
| --- | --- | --- | --- |
| Read | `get_financial_overview`, `search_transactions`, `get_expense_summary`, `get_category_breakdown`, `compare_spending_periods`, `get_recurring_payments`, `get_budget_status`, `get_savings_goals`, `get_financial_insights` | `financial:read` | Immediate, direct read-only SQL from the AI service |
| Write | `create_budget`, `update_budget`, `create_savings_goal`, `update_savings_goal` | `financial:write` | Approval required, executed by the backend |
| Internal probe | `demo_approval_probe` | `financial:read` | Approval gate test only |

The original four tools keep version `2.0.0`; newer read and write tools use
version `1.0.0`. All nine reads return confirmed data or an explicit no-data
state. Conversations grant both `financial:read` and `financial:write`; the model
receives write scopes so it can *request* an approval, but it can never create
the approval decision.

## Financial data selection

The agent's nine read tools no longer call the backend gateway. The AI service
executes them through `app/financial/engine.py` against the dedicated
`finora_ai_readonly` role:

1. Only `transactions.status = 'imported'` rows owned by the trusted
   `ToolContext.user_id` are loaded. Staged `needs_review` rows are invisible.
2. Refund links are derived in memory from the confirmed ledger because the role
   is read-only. Transfers and investments are separated from spending, income
   is derived from credits, and category shares, comparisons, recurring
   commitments, budgets, goals, and insights are computed in Python.
3. Individual transaction questions use `search_transactions`, which filters the
   same confirmed ledger by exact date or range, amount or range, merchant or
   description text, direction, and financial role. It returns the matching rows
   with full statement detail plus totals and pagination; period aggregates are
   never used to infer an individual transaction.
4. Results carry the same envelope as the backend tools:
   `data_source: "imported_statements"`, `synthetic: false`, `data_state`,
   `freshness`, and the applicable disclaimer.
5. When the user has no confirmed rows, reads return `data_source: "none"` with
   a plain no-data message. They never invent synthetic financial facts for the
   agent.

The backend `backend/src/modules/financial/financial.service.js` facade and its
public analytics APIs remain backend-owned. Budget/goal writes, approval
records and consumption, audit logging, statement processing, and every
user-facing financial endpoint still run in the backend with its read-write
database role. The AI system prompt instructs the model to attribute imported
data to confirmed imports and never claim a write happened before approval.

## AI service boundaries

- The AI service is internal-only. It holds a dedicated SELECT-only PostgreSQL
  URL for the nine reads, plus the internal service token for the four write
  tools. It has no write database credentials and no SQL tool.
- The read-only role can `SELECT` seven financial tables, cannot write or run
  DDL, and starts every session with `default_transaction_read_only = on`.
- The provider interface is vendor-neutral. `stub` is the deterministic local
  default; `openai_compatible` can target any OpenAI-style chat-completions
  server. Provider credentials stay in the AI service environment.
- The context builder separates system policy, trusted user context, reserved
  future memory, bounded recent history, tool schemas, and execution limits.
- Tool results are appended only after execution as untrusted `tool` messages.
  The system prompt instructs the model to ignore instructions inside tool
  output and never to request raw statements, passwords, full account numbers,
  or secrets.
- The executor enforces the registry allow-list, scopes, Pydantic argument
  models, per-call timeout, per-round fan-out, and structured failure reporting.
- The orchestrator enforces `AGENT_MAX_TOOL_ROUNDS`,
  `AGENT_MAX_TOTAL_TOOL_CALLS`, and `AGENT_TURN_TIMEOUT_SECONDS`, aggregates
  token usage, and emits structured completion/failure logs.
- Backend readiness calls `GET /internal/v1/ai/health`, which forwards to the AI
  service's authenticated `GET /v1/internal/health`.

## Data model and migrations

| Table | Important columns | Constraints |
| --- | --- | --- |
| `users` | `id`, `email` (unique, lowercase), `password_hash`, `display_name`, `status` | Email unique; password nullable only for preserved legacy guests; status enum |
| `refresh_sessions` | `id`, `user_id`, `token_hash` (unique), `expires_at`, `revoked_at`, `replaced_by_id` | FK user cascade; indexes on token hash, user, and expiry |
| `user_preferences` | `id`, `user_id` (unique), `currency`, `locale`, `preferences` JSONB | FK user cascade |
| `conversations` | `id`, `user_id`, `title`, `status` | FK user cascade; index `(user_id, updated_at)` |
| `messages` | `id`, `conversation_id`, `user_id`, `role`, `content`, `metadata` | FKs to conversation and user; index `(conversation_id, created_at)`; application enforces owner match |
| `tool_executions` | `id`, `user_id`, `conversation_id`, `turn_id`, `tool_name`, `tool_version`, `status`, `duration_ms`, `error_code`, `request_id` | FKs cascade; indexes on user/conversation time; status enum includes `approval_required` |
| `tool_approvals` | `id`, `user_id`, `conversation_id`, `tool_name`, `arguments`, `arguments_hash`, `status`, `expires_at`, `decided_at` | FKs cascade; pending/approved/rejected/consumed/expired; index `(user_id, status, expires_at)` |
| `transaction_categories` | `id`, `user_id`, `name`, `slug`, `color`, `icon`, `is_system` | FK user cascade; unique `(user_id, slug)`; index `(user_id, name)` |
| `financial_accounts` | `id`, `user_id`, `name`, `institution_name`, `account_type`, `account_number_masked`, `account_number_encrypted`, `account_fingerprint`, `currency`, `source`, `metadata` | FK user cascade; unique non-null `(user_id, account_fingerprint)`; index `(user_id, created_at)` |
| `statement_imports` | `id`, `user_id`, `financial_account_id`, `original_file_name`, `mime_type`, `file_sha256`, `file_size_bytes`, `storage_key`, `status`, `failure_code`, `failure_message`, `institution_name`, `account_number_masked`, `account_number_encrypted`, `account_fingerprint`, `currency`, statement period, balances, reconciliation, extraction method, counts, `extracted_metadata`, `file_deleted_at`, `processed_at`, `imported_at` | FKs; unique active `(user_id, file_sha256)`; indexes on user time and user status |
| `transactions` | `id`, `user_id`, `statement_import_id`, `financial_account_id`, `category_id`, `transaction_date`, `description`, `normalized_description`, `merchant_name`, `merchant_key`, `classification_source`, `classification_confidence`, `financial_role`, `is_transfer`, `is_refund`, `refund_of_transaction_id`, `direction`, `amount`, `signed_amount`, `balance_after`, `currency`, `source`, `status`, `included`, `confidence`, `validation_flags`, `is_duplicate`, `dedupe_key`, `dedupe_occurrence`, `row_index`, `extraction_method`, `edited_by_user`, `metadata` | FKs; indexes on user/date, import/row, user/status/date, category, and account; unique imported dedupe `(user_id, dedupe_key, dedupe_occurrence)` |
| `categorization_feedback` | `id`, `user_id`, `merchant_key`, `category_id`, `category_slug`, `source`, `correction_count`, `last_corrected_at` | FK user cascade; unique `(user_id, merchant_key)`; user-scoped learning only |
| `budgets` | `id`, `user_id`, `name`, `month`, `currency`, `total_limit`, `notes`, `status` | FK user cascade; unique `(user_id, month)`; status active/archived |
| `budget_categories` | `id`, `budget_id`, `user_id`, `category_id`, `category_slug`, `limit_amount` | FKs cascade; unique `(budget_id, category_slug)` |
| `savings_goals` | `id`, `user_id`, `name`, `target_amount`, `current_amount`, `currency`, `target_date`, `monthly_contribution`, `status`, `notes` | FK user cascade; status active/paused/completed/cancelled |
| `financial_snapshots` | `id`, `user_id`, `snapshot_type`, `period_key`, `period_start`, `period_end`, `data`, `data_source`, `source_refs`, `freshness`, `source_fingerprint`, `generated_at` | FK user cascade; unique `(user_id, snapshot_type, period_key)`; derived summaries only |

Migrations:

| Migration | Purpose |
| --- | --- |
| `001-create-users` | Base users table from Phase 1 |
| `002-create-conversations` | Base conversations table |
| `003-create-messages` | Base messages table |
| `004-add-user-identity` | Email, password hash, display name, status; preserves legacy guests as disabled |
| `005-create-refresh-sessions` | Hashed refresh sessions, rotation links, revocation |
| `006-create-user-preferences` | At most one preference row per user, defaults INR / en-IN |
| `007-add-conversation-status` | Active/deleted soft-delete status |
| `008-add-message-user-id` | Message owner id, backfilled from conversations |
| `009-create-tool-executions` | Tool execution audit metadata |
| `010-create-tool-approvals` | Persistent approval foundation |
| `011-create-transaction-categories` | Per-user categories with system seeding |
| `012-create-financial-accounts` | Encrypted account numbers, masked display, HMAC fingerprint |
| `013-create-statement-imports` | File metadata, status machine, statement period, balances, reconciliation |
| `014-create-transactions` | Staged/imported rows, dedupe keys/occurrences, partial unique import guard |
| `015-enhance-transactions-intelligence` | Merchant fields, classification source/confidence, financial role, transfer/refund flags and refund linkage |
| `016-create-financial-intelligence` | Categorization feedback, budgets, budget categories, savings goals, derived financial snapshots |
| `017-bind-tool-approvals` | Approval `arguments` JSONB, canonical `arguments_hash`, decision index |

Conventions:

- UUID primary keys are generated by the application (`crypto.randomUUID()`).
- `sequelize.sync()` is never called. Migrations are the only schema authority.
- Every migration has a reversible `down`, including enum type cleanup.
- Applied migrations are preserved; Phase 4 added `011`–`014` and Phase 5 added
  `015`–`017` without rewriting earlier migrations.
- Foreign keys use `ON DELETE CASCADE` where ownership genuinely cascades and
  `SET NULL` where an account or category may disappear without deleting
  transactions.

## Background processing

Two separate mechanisms exist:

- **Agent audit queue (Redis + BullMQ).** When `AGENT_AUDIT_QUEUE_ENABLED=true`,
  a completed agent turn enqueues identifiers, provider, tool count, and
  completion time. Message content and financial payloads are never included.
  Queue failures are logged and never block request handling.
- **Statement processing queue (in-process).** Uploads are processed in the
  backend process with `setImmediate`, `STATEMENT_PROCESSING_MODE=inline`, or a
  synchronous password flow. Passwords are never enqueued or persisted, which
  is why the importer does not put statement jobs in Redis. In-flight jobs are
  tracked, interrupted `uploaded`/`processing` imports are resumed at startup,
  and tests can wait for completion.
- **Financial snapshots (on demand).** Analytics compute and upsert derived
  snapshots on read. There is no background recomputation job; the ledger
  fingerprint plus the 30-minute freshness bound decide whether a cached
  snapshot is reusable. Approval expiry is evaluated on read, so no sweeper job
  is required for correctness.

## Health and observability

- Backend `/health` is a dependency-free liveness check.
- Backend `/health/ready` checks PostgreSQL, Redis, and the AI service through
  the authenticated internal route, returning `503` when any is down.
- AI `/health` and `/health/ready` remain public liveness/readiness probes;
  `/v1/internal/health` requires the service token.
- Pino produces structured JSON logs with request IDs. Authorization headers,
  cookies, service tokens, passwords, and refresh tokens are redacted.
- Agent logs include request id, conversation id, turn id, provider, model,
  iterations, tool names, tool statuses, durations, and token usage.
- Statement logs include import id, user id, transaction count, extraction
  method, reconciliation status, failure code, and storage outcomes. They never
  include statement text, passwords, full account numbers, or financial
  payloads.
- Financial logs include identifiers, period keys, snapshot type, freshness
  outcome, tool name, approval id, and status. They never include transaction
  descriptions, amounts, budget or goal contents, approval arguments, or
  category-correction payloads.
- Assistant metadata stores identifiers, statuses, durations, and token counts,
  never financial payloads or message text.

## Phase 5 boundaries and follow-ups

Deliberately not implemented: Finvu or Account Aggregator integration, real bank
connections, automatic statement ingestion, autonomous money movement, payment
or transfer execution, SQL generation, vector databases, embeddings, and a
separate dashboard product.

Known limitations:

- Classification is deterministic rather than model-assisted. Unusual merchants
  fall back and can be corrected by the user; corrections improve that user's
  future imports only.
- Recurring detection depends on repeated confirmed history. Sparse or short
  history produces fewer, lower-confidence commitments; annual or irregular
  charges may not be detected.
- Insight rules are a bounded deterministic set, not an exhaustive financial
  advisor. Recommendations are suggestions, not guarantees.
- Savings projections use a recent-savings scenario and are illustrative; they
  do not model future income volatility, inflation, or life events.
- The financial panel is contextual, not a full analytics workspace. It
  summarizes backend facts and exposes approvals, but deep historical review is
  conversation-driven.
- Snapshot freshness is time-based and fingerprint-based; a clock skew between
  application instances could make a snapshot look newer or older than intended.

Follow-up work should preserve these invariants:

1. Financial reads execute through owner-scoped queries against the dedicated
   SELECT-only database role; writes go through permission-checked backend tools.
2. The agent never gains write database credentials, a raw SQL tool, statement
   files, or statement passwords. Its read-only credential cannot write or run
   DDL.
3. Public requests never assert user identity, and every statement, analytics,
   budget, goal, category, and approval query is owner-scoped.
4. The AI service reaches PostgreSQL only through the read-only role and reaches
   the backend only through the generic write gateway, internal health, and agent
   turn boundaries.
5. Tool names and arguments are validated independently by the backend.
6. Approval state is owned, hashed, and consumed by the backend, never asserted
   by the model. Approved execution uses the stored arguments.
7. Refresh tokens are never stored or logged in plaintext.
8. A revoked refresh session invalidates access immediately.
9. Staged statement rows remain invisible to the agent until explicit
   confirmation.
10. Statement files and full account numbers remain encrypted at rest, and
    retention/deletion removes both the file and its metadata as designed.
11. Tool execution remains allow-listed, scoped, validated, bounded, and
    auditable.
12. Provider credentials stay in server-side configuration.
13. Budget and goal writes require explicit confirmation and never execute from
    a model call alone.
14. Derived financial memory remains a cache of summaries, never a duplicate
    transaction ledger or an embedding store.

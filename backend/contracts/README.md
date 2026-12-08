# @finora/contracts

Shared, executable API contracts for FINORA. This package is plain JavaScript
(ES modules) so it is consumed directly by the Node backend without a build step.

## Contents

- `src/index.js` — Zod schemas for:
  - Browser ↔ backend auth payloads: registration, login, auth responses
  - User profile, preferences, password change, and account deletion
  - Conversations and messages (create, rename, list, send, assistant reply)
  - Backend ↔ AI service endpoints (snake_case JSON), including user context,
    approval id, token usage, model, duration, and tool execution records
  - The generic internal tool execution gateway request/response
  - Legacy internal financial-tool payloads, retained from Phase 1
  - **Bank statement imports (Phase 4)**: status/transaction enums, import and
    detail DTOs, list query, password request, staged-transaction update,
    confirmation request, and route params
  - **Financial intelligence (Phase 5)**: period grammar, analytics/insight
    responses, budget and savings-goal request bodies, category correction,
    approval DTOs, and `financial:read` / `financial:write` scope constants
  - Health, readiness, authenticated AI health, and error envelopes

## Why this package exists

The backend validates every inbound request and every internal service response
against these schemas. The schemas are runtime-validated, so a malformed or
version-mismatched payload fails at the boundary rather than inside business
logic.

The backend also validates that serialized auth responses contain no password
hash or refresh-token material outside the HttpOnly cookie path, and that
statement responses contain no storage key, file hash, full account number, or
statement password.

The Python service validates its own inbound requests with Pydantic models in
`ai/app/agent/schemas.py`, which mirror the internal agent contracts here. Keep
both sides in sync when the internal protocol changes.

## Statement contracts (Phase 4)

Statement DTOs are **camelCase** on the browser boundary. The transaction update
request is the deliberate exception: it uses **snake_case** field names because
it maps directly to the editable transaction columns.

### Enums

| Schema | Values |
| --- | --- |
| `statementImportStatusSchema` | `uploaded`, `processing`, `password_required`, `needs_review`, `imported`, `failed`, `deleted` |
| `statementTransactionStatusSchema` | `staged`, `imported`, `excluded` |
| `statementDirectionSchema` | `debit`, `credit` |
| `statementReconciliationStatusSchema` | `balanced`, `mismatch`, `unavailable` |

### DTOs

`statementImportSchema` is the list and summary shape:

- Identity/file: `id`, `fileName`, `mimeType`, `fileSizeBytes`, `fileRetained`
- State: `status`, `alreadyImported`
- Account: `account.id`, `account.institutionName`, `account.maskedNumber`,
  `account.currency`
- Period: `statementPeriod.startDate`, `statementPeriod.endDate`
- Balances: `balances.opening`, `balances.closing`
- Validation: `reconciliation.status`, `reconciliation.difference`
- Counts: `transactionCount`, `importedCount`, `flaggedCount`,
  `duplicateCount`
- Extraction/timestamps: `extractionMethod`, `createdAt`, `processedAt`,
  `importedAt`
- Failure: `failure.code`, `failure.message` or `null`

`statementDetailSchema` extends the summary with:

- `transactions`: an array of `statementTransactionSchema`
- `categories`: the user's `statementCategorySchema` rows

Each transaction exposes the statement id, ISO date, description, direction,
non-negative `amount`, signed `signedAmount`, nullable `balanceAfter`, currency,
status, `included`, confidence `0..1`, string `flags`, `isDuplicate`,
`editedByUser`, nullable category, and `extractionMethod`.

Responses are wrapped:

- List: `{ statements: [...] }`
- Detail/upload/password: `{ statement: { ... } }` with transactions and
  categories
- Transaction update: `{ transaction: { ... } }`
- Confirm: `{ statement: { ... }, alreadyImported, duplicatesSkipped }`
  (`duplicatesSkipped` is omitted on an already-imported repeat)

### Request schemas

| Schema | Used by | Rules |
| --- | --- | --- |
| `statementListQuerySchema` | `GET /v1/statements` | `limit` 1–100 (default 50), optional `status` |
| `statementPasswordRequestSchema` | `POST /v1/statements/:id/password` | Strict `{ password: string 1–256 }` |
| `statementTransactionUpdateSchema` | `PATCH /v1/statements/:id/transactions/:transactionId` | Strict, at least one of `transaction_date`, `description`, `amount`, `direction`, `category_id`, `included` |
| `statementConfirmRequestSchema` | `POST /v1/statements/:id/confirm` | Strict empty object |
| `statementFileParamsSchema` | File/delete routes | UUID `statementId` |
| `statementTransactionParamsSchema` | Transaction edit route | UUID `statementId` and `transactionId` |

The upload route is `multipart/form-data` and is validated by the upload
middleware, not a Zod body schema. The file field is `file`; the optional
password field is `password`.

### Statement API surface

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/v1/statements` | `{ statements }` scoped to the authenticated owner |
| `POST` | `/v1/statements` | Uploaded/processing/password-required detail |
| `GET` | `/v1/statements/categories` | `{ categories }` |
| `GET` | `/v1/statements/:id` | Detail with transactions and categories |
| `GET` | `/v1/statements/:id/file` | Decrypted PDF bytes until retention expiry |
| `POST` | `/v1/statements/:id/password` | Detail after synchronous processing |
| `PATCH` | `/v1/statements/:id/transactions/:transactionId` | Updated detail |
| `POST` | `/v1/statements/:id/confirm` | Detail with `importedCount` and `alreadyImported` |
| `DELETE` | `/v1/statements/:id` | `204` after removing rows and the encrypted file |

Expected statement errors use the standard error envelope with codes such as
`STATEMENT_NOT_FOUND`, `STATEMENT_DUPLICATE`, `STATEMENT_PASSWORD_INVALID`,
`STATEMENT_NOT_EDITABLE`, `STATEMENT_NOT_REVIEWABLE`, `STATEMENT_FILE_EXPIRED`,
`INVALID_PDF`, and `NO_TRANSACTIONS_FOUND`.

### Financial tool data source

The legacy backend gateway responses for the four original financial read tools
remain part of the Phase 4 boundary:

- Confirmed imports: `data_source: "imported_statements"`, `synthetic: false`,
  plus a confirmation-based disclaimer.
- No imports: `data_source: "synthetic_demo"`, `synthetic: true`, plus a
  synthetic-data disclaimer.

Consumers must never treat synthetic fallback as real bank data. The agent's
eight read tools no longer use this gateway path: they execute directly against
a SELECT-only role and return confirmed-only results or `data_source: "none"`
with a no-data message.

## Financial intelligence contracts (Phase 5)

Phase 5 adds browser-facing financial and approval contracts. Financial
responses are computed server-side; clients must render the supplied values
rather than recalculate them.

### Period grammar

`financialPeriodSchema` accepts:

- named windows: `current_month`, `last_month`, `last_30_days`,
  `last_3_months`, `last_6_months`, `last_12_months`, `current_year`,
  `last_year`
- a calendar month: `YYYY-MM`
- a calendar year: `YYYY`

`last_month` means the full calendar month before the current month. Unknown
period strings fail validation.

### Read payloads

| Schema | Purpose |
| --- | --- |
| `financialAccountsResponseSchema` | Account summaries and connection status |
| `financialTransactionsResponseSchema` | Owner-scoped confirmed transactions with connection status |
| `financialSpendingResponseSchema` | Legacy spending summary |
| `financialInsightSchema` | One insight with `title`, `detail`, `severity`, `period`, `evidence`, optional `recommendation` |
| `financialInsightsResponseSchema` | `generated_at`, period, insights, detected patterns, recommendations, `data_state`, `message` |

Analytics payloads carry a period, currency, `data_source`, freshness/state, and
calculation metadata. The browser must not invent missing fields. When no
confirmed rows exist, the response includes an explicit no-data message rather
than synthetic values.

### Budget and goal writes

All public writes are strict and require `confirmed: true`:

| Schema | Rules |
| --- | --- |
| `createBudgetRequestSchema` | `month` `YYYY-MM` (or day form), 1–40 category limits, optional total/name/notes |
| `updateBudgetRequestSchema` | At least one mutable field; optional category replacement and status |
| `budgetStatusQuerySchema` | Optional `month` or `budget_id` |
| `createSavingsGoalRequestSchema` | Positive target, optional current amount, target date, contribution, notes |
| `updateSavingsGoalRequestSchema` | At least one mutable field, including status |
| `transactionCategoryCorrectionSchema` | `{ confirmed: true, category_id }` for an owned imported row |

Budget and goal responses expose server-calculated totals, utilization, alerts,
progress, and required contribution. Foreign ids return `404`.

### Approvals

| Schema | Purpose |
| --- | --- |
| `toolApprovalStatusSchema` | `pending`, `approved`, `rejected`, `consumed`, `expired` |
| `toolApprovalSchema` | Compact approval reference embedded in tool results |
| `toolApprovalDetailSchema` | Full browser detail including exact `arguments`, `arguments_summary`, expiry, and `is_executable` |
| `toolApprovalDecisionResponseSchema` | Decision plus optional execution and confirmation message |
| `toolApprovalParamsSchema` | UUID approval id |

A write tool called without approval returns `toolExecutionResponseSchema` with
`status: "approval_required"` and an embedded `approval`. The AI service must
treat this as data and never fabricate an approval id. Approval decision routes
are owner-scoped. The backend binds the approval to the canonical argument hash
and executes only the stored, validated arguments.

## Ownership rules encoded in the contract

- There is no `user_id` field in public request bodies. The backend derives the
  user exclusively from the verified Bearer access token.
- `agentTurnRequest.user_id` exists only on the internal backend → AI boundary
  and is populated by the backend after authentication.
- `granted_scopes` is issued by the backend; the AI service must not accept tool
  permissions from browser input.
- `toolExecutionRequestSchema` has no user id. The backend derives it from the
  authenticated internal header, and the schema is strict so injected identity
  fields are rejected.
- `approval_id` is only a reference. The backend independently verifies that the
  approval belongs to the same user, conversation, and tool, is unexpired, and
  is still pending, then recomputes the canonical argument hash before consuming
  and executing it. The model cannot assert, reuse, or redirect an approval.
- Conversation and message responses never accept an owner id from the client.
  Ownership is enforced by the backend's `loadOwnedConversation` middleware.
- Statement ids, transaction ids, category ids, budget ids, goal ids, and
  approval ids are references only. Every query is scoped by the authenticated
  user; a foreign id and a missing id both return `404`.
- Statement update and confirm bodies cannot change ownership, `user_id`,
  `statement_import_id`, `financial_account_id`, status, dedupe keys, or
  duplicate flags. Those are server-owned.
- Financial write bodies cannot change ownership, timestamps, derived totals,
  utilization, progress, or status history. `confirmed: true` is mandatory at
  the public service layer and is not implied by the schema.
- Public transaction correction can only change an owned imported row's
  category. It records user feedback keyed by the authenticated user and cannot
  mutate another user's categorization history.
- Auth response schemas expose only the access token and user/preferences DTOs.
  Refresh tokens and CSRF secrets travel only through cookies/response headers
  defined by the server.
- `deleteAccountRequestSchema` and `changePasswordRequestSchema` require the
  current password; the backend never trusts a user id from the body.

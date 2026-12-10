# Phase 5 verification

Recorded: 2026-12-05; read-only database follow-up: 2026-12-08; transaction-search follow-up: 2026-12-08

This document records what was actually executed for Phase 5: the financial
intelligence engine, deterministic classification and user corrections,
analytics, recurring detection, insights, budgets, savings goals, derived
financial memory, the thirteen-tool agent surface, approval-first writes, the
public financial API, and the contextual frontend panel.

The 2026-12-08 follow-up moves the agent's financial read tools from backend
HTTP calls to direct SQLAlchemy/asyncpg queries through a dedicated SELECT-only
PostgreSQL role. Budget/goal writes, approvals, audit logging, and all public
financial APIs remain backend-owned.

All data used for verification is bundled synthetic fixture data. No real bank
statement, account number, credential, or money movement was involved.

## Result summary

| Area | Result |
| --- | --- |
| Backend unit/API tests | **100 passed** (10 files), including **13 Phase 5 tests** and **3 financial-period tests** |
| Frontend tests | **41 passed** (8 files) |
| Frontend production build | **Passed** (285 modules; 479.82 kB JS / 139.72 kB gzip; 38.18 kB CSS / 7.89 kB gzip) |
| AI service tests | **72 passed**, 1 upstream Starlette/httpx deprecation warning |
| Python lint and formatting | **Passed** (`ruff check`, `format --check`; 53 files formatted) |
| Database migrations | **001–017 applied on primary and test DB; 0 pending** |
| Backend liveness/readiness | **200 OK** (database, Redis, authenticated AI all up) |
| AI health | **200 OK**; startup registry lists all 13 tools; readiness pings the read-only DB |
| AI read-only database role | **SELECT succeeds on 7 permitted tables; writes, DDL, and unpermitted tables fail** |
| Read-tool parity | **All 8 original read payloads match the backend values**, except the internal `source_fingerprint` algorithm |
| Live transaction-search read check | **29 Apr returns the exact ₹52,000 credit and ₹45,000 transfer; `45000` returns one row; Swiggy returns 10; largest credit is ₹52,000** |
| Live Gemini direct-read agent check | **200 OK direct turn + 201 backend chat; 3 direct reads; exact 849-row totals** (model availability note below) |
| Live Phase 5 end-to-end and security probe | **75/75 checks passed** |
| Live statement page-limit check | **7/7 checks passed** (54 pages accepted and processed; 71 pages rejected) |
| Response hygiene scan | **0 forbidden ownership/secret keys** in financial payloads |
| Backend/AI log scan | **0 matches** for 11 financial, credential, token, and cookie markers |
| Source scan | **No AI write SQL, DDL, or backend-database credentials**; read-only DB URL only |
| Dependency audit | Backend **2 moderate** (Sequelize-transitive `uuid`); frontend **0** |
| Runtime | Node **v24.18.0**, Python **3.14.6**, local PostgreSQL 17 and Redis |

## Environment

- Host: Windows, PowerShell 5.1. Docker/WSL was unavailable; verification used
  the local PostgreSQL and Redis instances, matching the Phase 4 setup.
- Backend: `http://localhost:4000` (Express binds IPv6 `::1`; use `localhost`).
- AI service: `http://127.0.0.1:8100`, with
  `AI_SERVICE_URL=http://localhost:8100` in the backend environment.
- Both services were restarted on the current code before the final probe. The AI
  startup log lists all thirteen tools:
  `compare_spending_periods`, `create_budget`, `create_savings_goal`,
  `get_budget_status`, `get_category_breakdown`, `get_expense_summary`,
  `get_financial_insights`, `get_financial_overview`,
  `get_recurring_payments`, `get_savings_goals`, `search_transactions`,
  `update_budget`, and `update_savings_goal`.
- The AI service connects to PostgreSQL only as `finora_ai_readonly`
  (`AI_DATABASE_URL`), a login role with no superuser/create privileges,
  `default_transaction_read_only = on`, and `SELECT` on exactly
  `financial_accounts`, `statement_imports`, `transaction_categories`,
  `transactions`, `budgets`, `budget_categories`, and `savings_goals`. Setup is
  committed at `ai/scripts/create_readonly_role.sql`. Write attempts fail with
  PostgreSQL's read-only transaction error. The backend keeps the read-write
  role.
- Primary database `finora` and disposable test database `finora_test` both
  report migrations `001`–`017` applied with none pending. Credentials are not
  recorded in this document.
- Verification used synthetic fixture statements dated January 2026. The live
  probe therefore uses `2026-01` for period-scoped reads; “current month”
  relative to the verification date (December 2026) is legitimately empty. This
  is a fixture-date property, not a calculation failure.
- No manual browser click-through was performed in this pass. Frontend behavior
  is covered by the 38 Testing Library/Vitest tests and the production build;
  the live probe exercises the browser-facing HTTP contracts end to end.
- `npm audit --omit=dev` exits non-zero because it reports the two moderate
  advisories described below. That exit code is expected for an audit with
  findings.

## Test suites

Commands and fresh results:

```powershell
# backend
$env:TEST_DATABASE_URL='postgresql://.../finora_test'
npm test
# Test Files  10 passed (10)
# Tests       100 passed (100)
# Duration    112.93s

# frontend
npm test
# Test Files  8 passed (8)
# Tests       41 passed (41)

npm run build
# 285 modules transformed
# dist/assets/index-Buud47HV.js   479.82 kB | gzip: 139.72 kB
# dist/assets/index-CHRmu-qq.css   38.18 kB | gzip:  7.89 kB
# built in 330ms

# AI
python -m pytest -q
# 72 passed, 1 warning in 2.21s
python -m ruff check app tests
# All checks passed!
python -m ruff format --check app tests
# 53 files already formatted
```

The pytest warning is the upstream Starlette `TestClient` deprecation notice
for `httpx`; it does not affect results.

### Phase 5 backend coverage

`backend/test/financial-intelligence.test.js` adds 13 tests:

- **Deterministic classification and corrections** — merchant normalization and
  category/role rules; statement date prefixes and UPI reference tokens are
  stripped from merchant names, unrecognised UPI person names/initials become
  transfers, known merchants and category keywords take precedence, and a user
  correction is stored as per-user feedback and applied to a later import
  without leaking to another user.
- **Analytics correctness** — refunds net against the original category,
  internal transfers and investments are separated, duplicate/excluded rows are
  ignored, multi-account overlap does not double count, category totals and
  savings rate are backend-calculated, and the summary reports spending,
  income, transfer, investment, and refund counts separately.
- **Complete-month trend** — the partial current month is not presented as a
  complete month.
- **Recurring detection** — subscriptions, bills, EMIs, and regular income with
  cadence, typical amount, next expected date, and transaction references.
- **Insights** — detected patterns carry period and derivation metadata, and
  recommendations are separate objects rather than asserted facts.
- **Budgets** — confirmed create, category limits, actual-vs-planned,
  utilization, approaching/exceeded alerts, update, archive, and history.
- **Savings goals** — progress, remaining amount, target date, required monthly
  contribution, status, and an explicitly illustrative recent-savings scenario.
- **Tool registry** — exactly thirteen model-visible financial tools plus the
  hidden `demo_approval_probe`; read/write kinds, versions, scopes, and
  approval flags match the contract.
- **Approvals** — exact-argument binding, canonical hash mismatch rejection,
  atomic consumption before execution, backend-side execution from stored
  arguments, ownership enforcement, replay rejection, and rejection with no
  write.
- **Freshness** — derived snapshots are cached by period, invalidated by a
  ledger change, and refreshed by fingerprint.
- **Isolation** — every financial read, correction, budget, goal, snapshot, and
  approval is owner-scoped; foreign ids return `404`.

`backend/test/periods.test.js` adds 3 tests for the year windows that previously
failed. `current_year` must compare against the previous calendar year, and
`last_year` must compare against the year before that; the earlier generic
`last_` branch parsed `"year"` as `NaN` and raised `RangeError: Invalid time
value` for every `current_year` expense and category request.

The existing Phase 1–4 suites (auth, users, conversations, tools, statements,
contracts, API) continue to pass. `statements.parser.test.js` includes a
page-limit regression test: 54- and 70-page PDFs are accepted and 71 pages are
rejected with `PDF_TOO_MANY_PAGES`.

### Phase 5 frontend coverage

The 41 frontend tests across 8 files include `FinancialPanel.test.jsx`, which
covers the contextual panel's loading, populated, no-data, and error states,
backend-supplied totals/utilization/progress, and approval approve/reject
actions. `useFinora.test.jsx` and `api.statements.test.js` cover the financial
context load/refresh, category correction, budget/goal actions, and existing
statement flows. `Messages.test.jsx` verifies that assistant Markdown renders as
headings, bold text, lists, tables, and links while user text stays literal and
raw HTML is not rendered. `ChatView` keeps the conversation primary and opens
the panel through an explicit header toggle.

The production build passes with the values recorded above.

### AI service coverage

The AI suite passes 72 tests, including coverage that:

- tool-call provider metadata such as Gemini thought signatures is parsed and
  echoed back unchanged on the next OpenAI-compatible request;

- the nine read tools execute against a `FinancialReads` service in-process and
  never call the backend gateway, while the four write tools still use the
  gateway and return `approval_required`;

- every read query is scoped by the trusted `ToolContext.user_id`; the engine
  ignores model-supplied user ids and a second user's transactions never appear
  in another user's results;

- the read engine preserves backend-compatible envelopes (`data_source`,
  `data_state`, `freshness`, period labels, categories, accounts, budgets,
  goals, insights, and transaction references) and returns
  `data_source: "none"` with a plain message when no confirmed imports exist;

- `tests/test_financial_engine.py` exercises period windows, rounding, Indian
  number formatting, refund netting, transfer/investment separation, budget
  alerts, goal progress, recurring detection, and insights against a real
  SQLAlchemy engine with SQLite, including user isolation;

- a live parity script called the backend internal gateway and the new engine
  for the same user and compared all eight original payloads. Every field
  matched; only the internal `source_fingerprint` hash algorithm differs;

- `search_transactions` is covered for exact dates, text and numeric queries,
  direction, financial role, amount ranges, sorting, pagination, invalid filters,
  and a second user's isolation; the stub selects it for dated, amount, and
  largest-credit questions and narrates each matching row with balances;

- the dedicated PostgreSQL role can `SELECT` the seven permitted tables but
  rejects writes, DDL, and unpermitted tables with
  `ReadOnlySQLTransactionError` / permission errors;

- the stub provider selects the Phase 5 read tools for recurring, budget, goal,
  and insight requests;
- broad transaction-summary questions select the overview, expense summary, and
  category breakdown for `current_year`, rather than a single current-month
  expense query;
- the combined narration states the imported transaction count and date range,
  separates spending, income, and transfers by count and amount, lists top
  categories with shares, and reports the largest non-transfer expense;
- imported results are narrated as **confirmed statement imports**, and no
  synthetic fallback is claimed;
- approval-required write results are surfaced as consent requests, never as a
  completed write;
- all thirteen tool schemas, scopes, versions, execution modes, and backend tool
  mappings match the registry;
- the executor still enforces allow-listing, scopes, argument validation,
  timeouts, and bounded tool rounds.

### Read-only database follow-up (2026-12-08)

The financial read tools now execute inside the AI service. The backend
still owns budget/goal writes, approvals, audit rows, statement processing, and
all public financial APIs. Verification performed:

- Created `finora_ai_readonly` from `ai/scripts/create_readonly_role.sql` with
  `default_transaction_read_only = on` and `SELECT` on the seven permitted
  tables. `SELECT count(*)` from `transactions` succeeds; `INSERT`, `UPDATE`,
  and `DELETE` fail with PostgreSQL's read-only transaction error; selecting
  from `conversations`, `messages`, `users`, `tool_approvals`, or
  `tool_executions` fails with a permission error.
- Ran a live parity script as the development user with 849 imported
  transactions. It called the backend `/internal/v1/tools/execute` gateway and
  the new Python `FinancialReadService` with identical arguments for all eight
  tools. Every financial field matched; only the internal
  `source_fingerprint` hash algorithm differs.
- Added SQLite-backed integration tests for user isolation, refund netting,
  transfer/investment separation, budget alerts, goal progress, recurring
  detection, insights, period windows, rounding, and Indian number formatting.
- Re-ran the full suites after the change: backend **100/100**, AI **63/63**,
  frontend **41/41**, frontend production build passed, Ruff check and format
  passed.
- Restarted the AI service and confirmed both readiness surfaces:
  `/health/ready` reports provider up, twelve tools registered at that point, and
  `financialDatabase` up via the read-only role; backend `/health/ready` reports
  database, Redis, and AI service up.
- Ran a live agent turn through `/v1/agent/turns` against the real read-only
  database. The turn executed `get_expense_summary`, `get_category_breakdown`,
  and `get_financial_overview` directly, then returned a complete 1,291-character
  answer with exact backend totals: 849 transactions, ₹17,919.96 spending
  (65 transactions), ₹56,790.00 income (5), ₹549,071.77 transfers (779), 68.45%
  savings rate, and matching top categories and largest expenses.
- Ran the same question through the full backend chat path
  (`POST /v1/conversations/:id/messages`) against the real conversation and
  authenticated user. The backend called the AI service, which executed
  `get_financial_overview`, `get_expense_summary`, and
  `get_category_breakdown` against the read-only role, persisted the assistant
  message and tool metadata, and returned HTTP `201` in 4.4 seconds. The
  1,334-character answer reported the same 849 transactions, ₹17,919.96 spending,
  ₹56,790.00 income, ₹549,071.77 transfers, 68.45% savings rate, top categories,
  and largest expenses.
- The configured `gemini-4-hydrogen` model was initially quota-exhausted:
  Gemini returned `429 RESOURCE_EXHAUSTED`
  (`generate_content_free_tier_requests` limit 20/day). After the reset window,
  the model still failed upstream with `503 UNAVAILABLE` ("This model is
  currently experiencing high demand") on every direct probe and agent turn.
  `gemini-2.5-flash` continued to return `200` with the same thought-signature
  metadata, so the live turns above first used temporary instances with
  `gemini-2.5-flash` and the same code, database role, and tool loop.
- After confirming the path, the user chose to switch the configured model.
  `ai/.env` now sets `LLM_MODEL=gemini-2.5-flash`; the AI service was restarted
  and both readiness surfaces returned green. The backend chat turn was then
  re-run with the configured model and no override: HTTP `201` in 3.8 seconds,
  three direct reads (`get_financial_overview`, `get_expense_summary`,
  `get_category_breakdown`), and a 1,425-character answer with the same 849
  transactions, ₹17,919.96 spending, ₹56,790.00 income, ₹549,071.77 transfers,
  68.45% savings rate, top categories, and largest expenses. The earlier Gemini
  verification (four tools, thought signatures) remains recorded below.
  `gemini-4-hydrogen` can be restored later if its upstream availability
  returns.
- Read tool execution records are still persisted by the backend: the AI returns
  them in the turn response and the backend stores them in assistant message
  metadata under `metadata.agent.tools`. Write execution and approval audit rows
  remain in the backend `tool_executions` ledger; the AI role cannot write them.

### Transaction-search follow-up (2026-12-08)

The agent previously had only period-level reads. For April 2026,
`get_expense_summary("2026-04")` returned the period `start_date`/`end_date`,
spending aggregates, and spending-only `transaction_refs`; it did not return
income or transfer rows. Follow-ups about 29 April, ₹45,000, or Swiggy were then
answered from the aggregate payload, reused the period start date as if it were
a transaction date, claimed a missing row, or persisted `tools: []`. The
underlying database was correct throughout: the 29 April rows, 10 Swiggy rows,
and 147 credit rows were present.

The fix adds the ninth read tool, `search_transactions`:

- Filters: `query` (merchant, description, category, date text, or amount),
  `start_date`, `end_date`, `direction`, `financial_role`, `min_amount`,
  `max_amount`, `sort`, `limit`, and `offset`.
- Returns full transaction rows with date, description, merchant, category,
  amount, signed amount, direction, effective financial role, and balance after,
  plus matched/returned counts, credit/debit/net totals, and `has_more`.
- Every query is scoped by the trusted `ToolContext.user_id`, reads only
  `status = 'imported'` rows through the SELECT-only role, and never writes.
- A numeric query such as `45000` or `₹45,000` matches the amount directly, so
  amount follow-ups do not depend on the amount appearing in narration text.
- The system prompt now requires `search_transactions` for individual dates,
  amounts, merchants, and largest/smallest credits or debits, and forbids
  inferring individual rows from period summaries or period bounds.

Live checks against the read-only role for the development user:

- **2026-04-29:** 4 rows — ₹52,000 credit `CEMTEX DEP BY SALARY` (income,
  balance ₹52,651.26), ₹45,000 debit `ANNASAH` (transfer, balance ₹7,651.26),
  ₹130 Balaji, and ₹15 Mr. Credit total ₹52,000, debit total ₹45,145, net ₹6,855.
- **Query `45000`:** one row — ₹45,000 debit transfer `ANNASAH`, balance
  ₹7,651.26.
- **Query `Swiggy`:** 10 rows totalling ₹1,471.00.
- **Largest credits (`direction=credit`, `sort=amount_desc`):** 147 credit rows;
  the largest is ₹52,000 on 2026-04-29.
- **Unmatched query:** `matched_count: 0` with
  `"No transactions matched the supplied filters."`
- **Live agent reproduction:** created a fresh conversation and sent the five
  failing questions through the real backend chat path with
  `gemini-2.5-flash`. Every turn persisted `search_transactions` in
  `metadata.agent.tools` and returned HTTP `201` in 2.6–4.1 seconds:
  - “check transactions on 29/04/2026” listed the ₹52,000 salary credit,
    ₹45,000 Annasah transfer, ₹130 Balaji, and ₹15 Mr rows with balances.
  - “what about outgoing money on that day?” reported three debits totalling
    ₹45,145.
  - “what about 45000” returned the ₹45,000 Annasah transfer and ₹7,651.26
    balance.
  - “show me my Swiggy transactions” returned all 10 rows totalling ₹1,471.00.
  - “what is my largest credit?” returned ₹52,000 on 29/04/2026.
- **Answer formatting:** the system prompt forbids LaTeX/TeX math markup, and a
  final-answer normalizer (`ai/app/agent/formatting.py`) converts any LaTeX the
  model still emits (`$$...$$`, `\(...\)`, `\text{}`, `\mathbf{}`,
  `\frac{}{}`, and stray braces) into plain text before the backend persists the
  message. Unit and orchestrator tests cover the reconciliation-style answer
  that previously reached the UI as raw LaTeX.
- **Live formatting check:** asked the real backend chat path to “validate my
  2026 transactions: opening balance, total credits, total debits, net change,
  and closing balance”. The 931-character answer used plain text only — no
  `$`, backslash commands, or braces — and reconciled ₹2,273.90 + ₹2,891.27 =
  ₹5,165.17 against credits ₹3,13,336.50 and debits ₹3,10,445.23. It called
  `search_transactions` twice and returned HTTP `201` in 48.7 seconds.
- **Suites after the change:** AI **72/72**, Ruff check and format passed; the
  restarted AI service reports **13 registered tools** and a ready read-only DB.

## Migrations

Both databases report all 17 migrations applied and none pending:

```text
Executed migrations:
  ✓ 001-create-users
  ...
  ✓ 014-create-transactions
  ✓ 015-enhance-transactions-intelligence
  ✓ 016-create-financial-intelligence
  ✓ 017-bind-tool-approvals
Pending migrations:
  (none)
```

| Migration | Change | Verified |
| --- | --- | --- |
| `015-enhance-transactions-intelligence` | Merchant name/key, `classification_source`, `classification_confidence`, `financial_role`, transfer/refund flags, `refund_of_transaction_id` | Columns present; classification and refund/transfer behavior exercised by API tests and the live probe |
| `016-create-financial-intelligence` | `categorization_feedback`, `budgets`, `budget_categories`, `savings_goals`, `financial_snapshots` | Tables present; per-user uniqueness and owner-scoped operations exercised |
| `017-bind-tool-approvals` | Approval `arguments` JSONB, canonical `arguments_hash`, decision index | Exact-argument binding, approval decision, hash verification, and replay rejection exercised live |

The migrations are additive. Migrations `001`–`017` were not rewritten. Rollback
of `015`–`017` was not exercised in this pass; the Phase 4 pass exercised
rollback/re-apply for `011`–`014`. The backend never calls `sequelize.sync()`;
migrations remain the only schema authority.

## Live end-to-end verification

Script: `C:\Users\Yashwant\AppData\Local\Temp\opencode\phase5-live-e2e.mjs`,
run against the real backend, PostgreSQL, encrypted file store, and AI service.

Result: **75/75 checks passed** on the final run. This probe was recorded before
the 2026-12-08 direct-read change; the read-only database follow-up above records
the new-path verification.

Covered sequence:

1. **Authentication and gateway boundary** — register two users; financial
   context and approval endpoints return `401` unauthenticated; the internal
   tool gateway rejects an invalid service token with `401`.
2. **Statement import baseline** — upload the digital PDF fixture, poll to
   `needs_review`, verify a balanced reconciliation, confirm, and verify
   **7 imported rows**.
3. **Financial reads** — context, transactions, overview, spending, category
   breakdown, period comparison, trend, largest expenses, merchants, accounts,
   recurring payments, insights, and budgets all return `200` with owner-scoped
   data. Overview reports `data_source: "imported_statements"`; insights expose
   separate `detected_patterns` and `recommendations`; responses set
   `Cache-Control: no-store`.
4. **Budget lifecycle** — a write without `confirmed: true` returns `422`; a
   body containing `userId` is rejected with `422`; the confirmed budget is
   created, evaluated, updated, and returned without forbidden keys. Live
   metrics: **131.99% utilization**, **3 alerts**.
5. **Savings goal lifecycle** — a confirmed goal is created with backend-calculated
   progress, then updated. Live metrics: progress **20% → 30%**; the scenario is
   explicitly marked non-guaranteed/illustrative.
6. **User isolation** — a second user sees `data_source: "none"` with no recent
   transactions, receives `404` for the owner's budget update, goal read, goal
   update, and category correction, and sees no owner approvals.
7. **Snapshot freshness** — the first spending read reports `cached: false`, the
   second reports `cached: true`; a category correction invalidates the snapshot
   and the next read recomputes it.
8. **Category correction** — correction without confirmation returns `422`; the
   owner correction succeeds and persists the selected category; the foreign
   correction returns `404`.
9. **Approval-first write** — a write tool called without an approval returns
   `status: "approval_required"` with an approval id; the pending approval is
   listed and its exact arguments are visible; a call without
   `financial:write` returns `403 TOOL_PERMISSION_DENIED`; a changed payload
   under the same approval id returns `403 APPROVAL_INVALID`; a foreign user
   approving it gets `404`.
10. **Approved execution** — the owner approves; the backend consumes the
    approval, executes the stored arguments, returns a successful execution,
    appends an assistant confirmation message, and the created goal is present.
    Replaying the consumed approval returns `403 APPROVAL_INVALID`.
11. **Rejection** — rejecting a pending goal proposal records `rejected` with
    no execution and the goal is not created.
12. **Agent conversation** — a chat turn succeeds and uses
    `get_financial_overview` successfully; a Phase 5 question selects a Phase 5
    read tool (`get_financial_insights`) successfully. The reply is
    source-aware: “Here is your financial overview from your confirmed statement
    imports: net worth ₹165,402, monthly income ₹0, monthly spending ₹0, and a
    savings rate of 0%.”
13. **Payload hygiene** — financial responses contain no `user_id`, `userId`,
    password hash, refresh token, storage key, file hash, or encrypted account
    number.

Live metrics from the final run: 7 imported rows, 16 system categories,
131.99% budget utilization with 3 alerts, goal progress 20% → 30%, 1 detected
insight, and one cached-then-invalidated snapshot cycle.

**Fixture-date note:** the overview's current-month income and spending are
zero because the bundled fixture is dated January 2026 and the run date is
December 2026. The net worth and all-time imported counts are correct. All
period-scoped assertions use the fixture month `2026-01`.

## Statement page-limit follow-up

A 54-page statement exposed the previous 50-page extraction cap. The cap was
raised to 70 pages for both the digital and OCR paths.

- `src/modules/statements/extraction/pdf.service.js` — `MAX_PDF_PAGES = 70`,
  used for upload validation and processing.
- `src/modules/statements/extraction/ocr.service.js` — OCR cap raised to 70.
- `src/modules/statements/statement.processor.js` — failure message now states
  the 70-page limit.
- `test/statements.parser.test.js` — regression test accepts 54- and 70-page
  PDFs and rejects 71 pages with `PDF_TOO_MANY_PAGES`.
- `README.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, and this document
  were updated.

Live check with a 54-page synthetic statement: the upload was accepted,
processing reached `needs_review` with all 4 fixture rows, and the import was
deleted afterwards. A 71-page upload returned `422 INVALID_PDF` with the
70-page message. The full 75-check Phase 5 probe still passed after the change.

## Full-period analysis follow-up

Broad questions such as “give me summary about my transactions” initially
returned a one-line current-month reply even when the account held a full year of
imported transactions. Three separate defects caused this:

1. **Year period bug.** `previousWindow("current_year")` called
   `periodWindow("last_year")`, which fell through the generic `last_` branch.
   `Number("year")` produced `NaN` and every `current_year` expense or category
   request failed with `RangeError: Invalid time value`. The year branches now
   run before the generic multi-month branch.
2. **Shallow tool selection.** The stub provider chose only
   `get_expense_summary` with `current_month`. Broad transaction questions now
   select `get_financial_overview`, `get_expense_summary`, and
   `get_category_breakdown` with `current_year`, and the agent guidance states
   that broad summaries should cover the full imported period.
3. **Misleading merchant and role classification.** Statement date prefixes
   leaked into merchant names, and unrecognised UPI person-to-person payments
   were counted as spending. Date prefixes and UPI reference tokens are now
   stripped before matching. After known merchants, category keywords,
   investments, fees, and refunds are ruled out, a short person-like UPI
   counterparty is classified as a transfer. `largest_expenses` also excludes
   transfers, investments, and refunds.

The existing 849-row development import was reclassified in place with the new
rules and its cached financial snapshots were invalidated. Result: 779 transfers
(₹549,071.77), 65 spending transactions (₹17,919.96), and 5 income transactions
(₹56,790), with dining (₹5,944.96), utilities (₹4,511), groceries (₹2,652), and
shopping (₹2,344) as the leading categories. The largest true expense was
₹996.55 to Yogabar on 2026-10-05.

Live verification after restarting both services:

- “give me summary about my transactions” and “How many transactions i have
  made ??” both selected the three read tools and returned the full-year
  analysis: 849 imported transactions from 2026-01-01 to 2026-12-05, split into
  65 spending, 5 income, and 779 transfers; ₹56,790 income, ₹17,920 spending,
  ₹38,870 net savings (68.45%), ₹549,072 transfer volume excluded, top
  categories with shares, and the largest expense.
- After switching the AI provider to Gemini through the OpenAI-compatible
  endpoint, both questions completed with Gemini thought signatures echoed
  unchanged. The summary turn ran four read tools and returned a complete
  1,948-character answer with the full-year overview, category shares, top
  merchants, largest expenses, and current-month comparison.
- The backend suite passed **100/100**, the AI suite **58/58**, Ruff check and
  format passed, and the live Phase 5 probe passed **75/75**.

## Security and privacy checks

### Access control and isolation

- Financial context and approval endpoints require authentication (`401`).
- The internal tool gateway rejects an invalid service token (`401`).
- Every financial read, budget, goal, correction, snapshot, and approval query
  is scoped by the authenticated user; foreign ids return `404`, not data.
- A request body cannot inject `userId`; strict schemas reject it (`422`).
- Anonymous or foreign callers cannot read owner budgets, goals,
  transactions, insights, or approvals.

### Approval-first writes

- A write tool without an approval is never executed; it returns
  `approval_required` and a pending approval.
- Approval scope is enforced independently: a call with only `financial:read`
  returns `403 TOOL_PERMISSION_DENIED`.
- The approval is bound to the canonical SHA-256 hash of the validated
  arguments. Changing the payload under an existing approval id returns
  `403 APPROVAL_INVALID`.
- Approval state is owner-scoped; a foreign approval returns `404`.
- Approval consumption is atomic before execution. Reuse returns
  `403 APPROVAL_INVALID`; rejection records the decision and executes nothing.
- Approved execution uses the stored arguments, not a fresh model call, and
  appends a factual confirmation message.

### Response and log hygiene

The live probe scanned financial payloads and found **0** occurrences of
forbidden ownership/secret keys: `user_id`, `userId`, password hashes, refresh
tokens, storage keys, file SHA-256, and encrypted account numbers.

Both backend and AI logs were scanned after the final probe for 11 markers:

- budget and goal names (`Phase5 January budget`, `Phase5 emergency fund`,
  `Phase5 agent goal`, `Phase5 rejected goal`);
- transaction descriptions and amounts (`Swiggy Order`, `85000`, `35000`);
- the probe password (`Finora-Phase5-Pass-1`);
- `Bearer ` authorization values;
- `finora_refresh` cookie values;
- `INTERNAL_SERVICE_TOKEN=` values.

Result: **0 matches for every marker**. Logs contain identifiers, statuses,
period keys, tool names, approval ids, and timings, not financial contents.

### Source and dependency audit

- The AI application source contains SQLAlchemy/asyncpg mappings for seven
  financial tables, but no write SQL, no DDL execution, no `metadata.create_all`
  call, and no embedding/vector dependency. Every database session is opened by
  `FinancialDatabase` with `default_transaction_read_only` enforced by the
  dedicated role. The only credential URL in the AI service is
  `AI_DATABASE_URL`, which points at `finora_ai_readonly`. The backend retains
  its own read-write credentials; the only backend match for a credential-shaped
  URL is the pre-existing development-only default in
  `backend/src/config/env.js`.
- No hardcoded provider keys or `sequelize.sync()` calls were found.
- Backend `npm audit --omit=dev`: **2 moderate** advisories, both in the
  Sequelize-transitive `uuid` dependency; no direct application dependency is
  implicated.
- Frontend `npm audit --omit=dev`: **0 vulnerabilities**.

## API contracts verified

| Method | Path | Verified behavior |
| --- | --- | --- |
| `GET` | `/v1/financial/context` | Owner-scoped compact context; imported source; no forbidden keys; `no-store` |
| `GET` | `/v1/financial/transactions` | Period-filtered, owner-scoped confirmed rows |
| `GET` | `/v1/financial/analytics/overview` | Backend-calculated net worth, income, spending, savings rate |
| `GET` | `/v1/financial/analytics/spending` | Period totals, count, average, change; freshness |
| `GET` | `/v1/financial/analytics/categories` | Category amounts, shares, counts |
| `GET` | `/v1/financial/analytics/compare` | Two periods with percentage change |
| `GET` | `/v1/financial/analytics/trend` | Complete-month trend points |
| `GET` | `/v1/financial/analytics/largest-expenses` | Ranked expenses with references |
| `GET` | `/v1/financial/analytics/merchants` | Ranked merchants |
| `GET` | `/v1/financial/accounts` | Account summaries and balances |
| `GET` | `/v1/financial/recurring` | Subscriptions, bills, EMIs, income; calculation metadata |
| `GET` | `/v1/financial/insights` | Detected patterns and separate recommendations |
| `GET` | `/v1/financial/budgets` | Owner budget list |
| `POST` | `/v1/financial/budgets` | Confirmed create; rejects missing confirmation and body owner ids |
| `GET` | `/v1/financial/budgets/status` | Actuals, utilization, alerts, history |
| `PATCH` | `/v1/financial/budgets/:id` | Confirmed update; foreign id `404` |
| `GET` | `/v1/financial/savings-goals` | Owner goals with backend-calculated progress |
| `POST` | `/v1/financial/savings-goals` | Confirmed create; illustrative scenario |
| `GET` | `/v1/financial/savings-goals/:id` | Owner goal; foreign id `404` |
| `PATCH` | `/v1/financial/savings-goals/:id` | Confirmed update; foreign id `404` |
| `PATCH` | `/v1/financial/transactions/:id/category` | Confirmed correction; owner learning; foreign id `404` |
| `GET` | `/v1/tool-approvals` | Owner-scoped approval list |
| `GET` | `/v1/tool-approvals/:id` | Exact arguments and executability |
| `POST` | `/v1/tool-approvals/:id/approve` | Owner-only; consume, execute stored arguments, confirmation message |
| `POST` | `/v1/tool-approvals/:id/reject` | Owner-only; rejects with no execution |
| `POST` | `/internal/v1/tools/execute` | Service-token boundary, scope checks, read execution, approval-required writes |

Tool surface verified: nine direct-database reads
(`get_financial_overview`, `search_transactions`, `get_expense_summary`,
`get_category_breakdown`, `compare_spending_periods`,
`get_recurring_payments`, `get_budget_status`, `get_savings_goals`,
`get_financial_insights`) and four backend writes
(`create_budget`, `update_budget`, `create_savings_goal`,
`update_savings_goal`) that always require approval. The original four read
tools keep version `2.0.0` and the newer reads use version `1.0.0`; all reads
return confirmed-only data or an explicit no-data state. Tool metadata reports
`execution: "database"` for reads and `execution: "backend"` for writes.

## Changed files

### Backend

- `src/db/migrations/015-enhance-transactions-intelligence.js`,
  `016-create-financial-intelligence.js`, `017-bind-tool-approvals.js`,
  `src/db/migrations/index.js`.
- `src/db/models/` — transaction intelligence fields,
  `categorization-feedback.js`, `budget.js`, `budget-category.js`,
  `savings-goal.js`, `financial-snapshot.js`, `tool-approval.js`, and index
  wiring.
- `src/modules/intelligence/` — `merchant-rules.js`,
  `classification.service.js`.
- `src/modules/financial/` — `transaction-intelligence.service.js`,
  `periods.js`, `analytics.service.js`, `recurring.service.js`,
  `insight.service.js`, `budget.service.js`, `savings-goal.service.js`,
  `financial-memory.service.js`, `financial.public.routes.js`, and updated
  read-facade wiring.
- `src/modules/tools/` — expanded `tool.registry.js`,
  `tool-approval.service.js`, `tool-approval.execution.service.js`,
  `tool-approval.routes.js`, and gateway approval enforcement.
- `src/app.js` — financial and approval route wiring.
- `contracts/src/index.js` — Phase 5 period, analytics, budget, goal,
  correction, approval, and scope contracts.
- `test/financial-intelligence.test.js` and supporting test updates.
- `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `docs/VERIFICATION.md`,
  `contracts/README.md`, `.env.example`.

### Frontend

- `src/components/Messages.jsx` — assistant Markdown rendering with
  `react-markdown`/`remark-gfm`; removed the obsolete “Synthetic demo data”
  tool chip now that every agent read is confirmed-only.
- `src/components/financial/FinancialPanel.jsx` and
  `src/test/FinancialPanel.test.jsx`.
- `src/App.jsx` — panel open state, financial data loading, and responsive
  close behavior.
- `src/components/ChatView.jsx` — header toggle, large-screen column, and
  mobile slide-over with backdrop.
- `src/hooks/useFinora.js`, `src/lib/api.js` — financial context, correction,
  budget, goal, and approval calls.
- Panel styling uses the existing Tailwind design tokens and utilities; no
  separate stylesheet was added.

### AI service and root

- `ai/app/agent/tools/demo/tools.py` — thirteen tool schemas; nine reads bound to
  `FinancialReads`, four `financial:write` writes with `requires_approval`.
- `ai/app/agent/tools/database.py`, `ai/app/agent/tools/base.py` — direct
  database-read base class and `execution` metadata.
- `ai/app/financial/` — read-only SQLAlchemy models, async engine/session,
  period helpers, merchant rules, and the full nine-tool read engine, including
  transaction-level search.
- `ai/app/container.py`, `ai/app/core/config.py`, `ai/app/api/routes/health.py`
  — database service wiring, `AI_DATABASE_URL`/pool settings, readiness ping,
  and cleanup.
- `ai/app/agent/context.py` — confirmed-only read attribution and approval-first
  write wording.
- `ai/app/llm/stub.py` — source-aware narration and Phase 5 read-tool selection.
- `ai/tests/test_financial_engine.py`, `test_llm.py`, `test_registry.py`,
  `test_agent_api.py`, `helpers.py` — direct-read parity, isolation, period,
  formatting, recurring, budget, goal, insight, and execution-mode coverage.
- `ai/scripts/create_readonly_role.sql`, `ai/pyproject.toml`, `ai/.env.example`
  — read-only role setup and runtime dependencies.
- `ai/README.md`, root `README.md` — read-vs-write architecture and security
  boundaries.

No applied migration `001`–`014` was modified.

## Limitations and follow-ups

- Classification is deterministic. Unusual merchants fall back and can be
  corrected by the user; corrections improve that user's future imports only.
  No LLM classification path exists.
- UPI person-to-person detection is a heuristic: an unrecognised short UPI
  counterparty name is treated as a transfer once known merchants, category
  keywords, investments, fees, and refunds have been ruled out. A genuine
  small-business payment without a merchant or business keyword can be
  misclassified and corrected by the user.
- Classification rules apply at import time and do not automatically rewrite
  existing rows. The 849-row development import was reclassified with a one-off
  script after the rules changed; future imports use the new rules directly.
- Recurring detection depends on repeated confirmed history. Sparse, short, or
  irregular histories produce fewer or lower-confidence commitments; annual
  charges may not be detected.
- Insights are a bounded deterministic rule set, not an exhaustive advisor.
  Recommendations are suggestions, not guarantees.
- Savings projections use a recent-savings scenario and are explicitly
  illustrative; they do not model income volatility, inflation, or life events.
- The financial panel is contextual, not a full analytics workspace. Deep
  historical review remains conversation-driven.
- Snapshot freshness is fingerprint- and time-based (30 minutes). Clock skew
  between application instances could misjudge freshness.
- The AI read-only role is created manually with
  `ai/scripts/create_readonly_role.sql`; password rotation requires updating
  `AI_DATABASE_URL` and restarting the AI service. The script must be re-run if
  a future migration adds a financial table the reads need.
- The AI service's internal `source_fingerprint` differs from the backend hash
  algorithm because refund links are derived in memory under the read-only
  role. It is not exposed as a user-facing financial value; all displayed
  amounts, counts, categories, budgets, goals, and insights match the backend.
- Direct reads require the AI service to reach PostgreSQL; it is no longer
  isolated from the database network. The dedicated role, SELECT-only grants,
  read-only transactions, and trusted user-id filtering bound that access.
- Approval lifetime is 10 minutes. Expiry is evaluated on read; no background
  sweeper is required for correctness.
- Rollback of migrations `015`–`017` was not exercised in this pass. They are
  additive and were applied successfully to both databases.
- The live probe leaves synthetic verification users, imports, budgets, and
  goals in the development database; it does not clean them up. They are
  isolated to generated test accounts and contain no real data.
- The bundled fixture covers January 2026, so live current-month reads are
  empty relative to the December 2026 run date. Period math is covered with
  `2026-01` in the probe and with dynamic fixtures in tests.
- Statement extraction supports up to 70 pages for both digital and OCR paths.
  Larger PDFs are rejected. Long scanned statements can take materially longer
  to process than short digital statements.
- The repository has no JavaScript linter and is not a git repository, so no
  lint or commit-status checks were possible beyond the commands above.
- Backend `npm audit` reports 2 moderate Sequelize-transitive `uuid`
  advisories; frontend reports 0. No direct application dependency is
  implicated.
- This was a local development verification, not a production deployment.
  Production secrets, TLS termination, and multi-instance behavior were not
  exercised.

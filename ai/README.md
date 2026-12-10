# FINORA — AI agent service

Internal FastAPI service that hosts FINORA's financial agent. It is never
browser-facing. It connects to PostgreSQL only through a dedicated SELECT-only
role for the nine financial read tools; it never receives the backend's
read-write database credentials.

Phase 5 invokes this service from the backend conversation API. It runs a
bounded provider → tool → observe loop and returns the final answer plus
provider, model, iteration, usage, and tool metadata. Nine read tools execute
scoped queries directly against the read-only role. Four approval-gated write
tools still call the authenticated backend gateway. The thirteen model-visible
tools cover confirmed transaction analytics, individual transaction search,
recurring commitments, budgets, savings goals, insights, and budget/goal writes.
Reads return confirmed data or an explicit no-data state; they never substitute
synthetic transactions.

The AI service never receives statement PDFs, statement passwords, full account
numbers, or staged review rows. The read-only role can see only the seven
financial tables described below, and only `imported` transactions are queried.
It has no authority to execute a write: write tools only create a pending
backend approval, and the user decides it outside the model loop.

## Modules

| Path | Responsibility |
| --- | --- |
| `app/agent/orchestrator.py` | Bounded provider → tool → observe loop with turn/total-call budgets |
| `app/agent/executor.py` | Controlled tool execution: allow-list, scopes, args, timeout, parallel calls |
| `app/agent/context.py` | System policy, trusted user context, history, memory placeholder, limits |
| `app/agent/formatting.py` | Converts LaTeX-style model output to plain text for the chat UI |
| `app/agent/memory.py` | Bounded history window (backend owns persistence) |
| `app/agent/tools/base.py` | Tool contract: name, schema, kind, scopes, approval, version, execution mode, backend mapping |
| `app/agent/tools/registry.py` | Scope/enablement-filtered tool allow-list and metadata |
| `app/agent/tools/database.py` | Base class for read tools executed against the read-only role |
| `app/agent/tools/gateway.py` | Tool implementation that calls the backend gateway (approval-gated writes) |
| `app/agent/tools/demo/` | Thirteen financial tools: nine direct-database reads plus four gateway writes |
| `app/financial/database.py` | Async SQLAlchemy/asyncpg engine and read-only session boundary |
| `app/financial/engine.py` | User-scoped queries and backend-compatible result envelopes for all nine reads |
| `app/financial/models.py` | Read-only mappings for the seven financial tables |
| `app/financial/periods.py` | Shared period windows, rounding, and Indian number formatting |
| `app/llm/base.py` | Provider-neutral messages, tool calls, usage, and response metadata |
| `app/llm/stub.py` | Deterministic local provider used by default and in tests |
| `app/llm/openai_compatible.py` | OpenAI-style chat-completions adapter |
| `app/llm/retry.py` | Timeout and transient-retry wrapper |
| `app/llm/registry.py` | Provider registry |
| `app/clients/backend_tools.py` | Authenticated client for the four backend write tools |
| `app/api/routes/health.py` | Public liveness/readiness + authenticated internal health |
| `app/api/routes/agent.py` | Authenticated internal agent turn endpoint |

## Local run

```powershell
cd ai
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -e ".[dev]"
Copy-Item .env.example .env
# Set INTERNAL_SERVICE_TOKEN to the same value used by the backend.
# Create the read-only role once (as a database administrator):
#   psql "postgresql://postgres:<admin-password>@localhost:5432/finora" `
#     -v ai_password='<strong-password>' -f scripts/create_readonly_role.sql
# Then set AI_DATABASE_URL in .env to the same password.
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8100
```

Use the port configured in `ai/.env` and set the backend's `AI_SERVICE_URL` to
the same value. The examples in this repository use `8100`; the original
templates use `8000`.

macOS/Linux activation:

```bash
source .venv/bin/activate
```

## Providers

`LLM_PROVIDER=stub` is the deterministic default. It requires no external
service, selects tools from the same structured definitions a hosted model
receives, and produces grounded summaries of tool results. Tool results come
from the user's confirmed statement imports or report an explicit no-data state.

`LLM_PROVIDER=openai_compatible` (alias `openai`) targets any OpenAI-style
chat-completions server:

```dotenv
LLM_PROVIDER=openai_compatible
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4.1-mini
LLM_API_KEY=replace-with-a-real-key
LLM_TIMEOUT_SECONDS=20
LLM_MAX_RETRIES=2
```

Credentials stay only in this service's environment. They are never returned to
the backend or browser. `RetryingProvider` bounds each request and retries only
timeouts, connection failures, HTTP 429, and 5xx responses.

## Agent limits

| Setting | Default | Effect |
| --- | --- | --- |
| `AGENT_MAX_TOOL_ROUNDS` | 3 | Maximum model → tool rounds before failing closed |
| `AGENT_MAX_TOOL_CALLS_PER_ROUND` | 4 | Maximum calls in one model response |
| `AGENT_MAX_TOTAL_TOOL_CALLS` | 8 | Maximum calls across the whole turn |
| `AGENT_TURN_TIMEOUT_SECONDS` | 45 | Whole-turn timeout |
| `AGENT_PARALLEL_TOOL_CALLS` | true | Run independent calls in one round concurrently |
| `TOOL_TIMEOUT_SECONDS` | 8 | Per-tool execution timeout |
| `AGENT_HISTORY_MAX_MESSAGES` | 40 | History message budget |
| `AGENT_HISTORY_MAX_CHARS` | 48000 | History character budget |

A turn that exceeds a budget returns a safe `502` from the backend; the user
message remains persisted.

## Tools

The AI registry exposes thirteen model-visible tools. All reads use
`financial:read`; all writes use `financial:write` and `requires_approval=True`.
The original four tools keep version **`2.0.0`**; Phase 5 tools use **`1.0.0`**.
Tool metadata reports `execution: "database"` for the nine reads and
`execution: "backend"` for the four writes.

| Tool | Kind | Execution | Purpose |
| --- | --- | --- | --- |
| `get_financial_overview` | read | database | Net worth, assets, liabilities, income, spending, and savings rate |
| `search_transactions` | read | database | Individual rows by date, amount, merchant, direction, or financial role, with totals and pagination |
| `get_expense_summary` | read | database | Period spending, transaction count, average, top category, change |
| `get_category_breakdown` | read | database | Per-category amounts, shares, and transaction counts |
| `compare_spending_periods` | read | database | Totals, percentage change, and per-category differences |
| `get_recurring_payments` | read | database | Subscriptions, bills, EMIs, and regular income with cadence and next date |
| `get_budget_status` | read | database | Limits, actuals, utilization, approaching/exceeded alerts, history |
| `get_savings_goals` | read | database | Progress, target date, required monthly contribution |
| `get_financial_insights` | read | database | Detected patterns and separated recommendations with evidence |
| `create_budget` | write | backend | **Approval required**; creates a monthly budget |
| `update_budget` | write | backend | **Approval required**; updates an owned budget |
| `create_savings_goal` | write | backend | **Approval required**; creates a savings goal |
| `update_savings_goal` | write | backend | **Approval required**; updates an owned goal |

Each read tool validates its arguments, then calls
`FinancialReadService` with the trusted `ToolContext.user_id`; the model can
never choose a user id. The service opens a read-only transaction, queries the
seven permitted tables, filters every query by that user id, and returns the
same result envelope the backend tools previously produced (`data_source`,
`data_state`, `freshness`, period labels, category/account summaries, and
transaction references).

Each write tool forwards its validated arguments to the backend gateway using
the service token, backend-issued user id, conversation id, turn id, scopes, and
an optional approval id. The backend re-validates everything and is the only
write authority. The AI service cannot execute SQL writes, execute code, read
statement files, or move money.

Read results from confirmed data carry `data_source: "imported_statements"` and
`synthetic: false`. When the user has no confirmed imports, reads return
`data_source: "none"` with a plain no-data message instead of inventing
financial facts. The system prompt instructs the model to attribute imported
data correctly and never claim a write happened before approval. Only confirmed
`imported` statement rows are visible; staged `needs_review` rows are invisible.

## Read-only database access

The nine read tools execute in this service through `AI_DATABASE_URL`, which
must point at a dedicated PostgreSQL role:

```dotenv
AI_DATABASE_URL=postgresql+asyncpg://finora_ai_readonly:<password>@localhost:5432/finora
AI_DATABASE_POOL_SIZE=5
AI_DATABASE_MAX_OVERFLOW=5
AI_DATABASE_POOL_TIMEOUT_SECONDS=5.0
```

On a managed Supabase project, connect through the pooler and append the
project ref to the username (Supavisor uses it as the tenant identifier).
The pooler also requires TLS:

```dotenv
AI_DATABASE_URL=postgresql+asyncpg://finora_ai_readonly.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?ssl=require
```

A custom role connected as `finora_ai_readonly` without the
`.<project-ref>` suffix fails with `no tenant identifier provided`. When the
backend and AI service share one pooler, keep
`AI_DATABASE_POOL_SIZE + AI_DATABASE_MAX_OVERFLOW` below the pooler's
connection limit.

`scripts/create_readonly_role.sql` creates the role with `LOGIN`,
`NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOBYPASSRLS`, and
`default_transaction_read_only = on`. It grants `CONNECT`, `USAGE` on the public
schema, and `SELECT` on exactly:

- `financial_accounts`
- `statement_imports`
- `transaction_categories`
- `transactions`
- `budgets`
- `budget_categories`
- `savings_goals`

All sequence access and `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`,
and `TRIGGER` privileges are revoked. The backend keeps the read-write role:
budget/goal writes, approval records and consumption, audit logging, statement
uploads, and every user-facing financial API remain backend-owned. The AI
service still authenticates to the backend for write tools and internal health;
direct reads do not remove the internal service token requirement.

Read tool execution records (name, status, duration) are returned to the backend
in the agent turn response, and the backend persists them in assistant message
metadata. Write execution and approval audit rows remain in the backend's
`tool_executions` ledger.

Refund links are derived in memory during each read from the confirmed
transaction set, because the read-only role cannot persist
`refund_of_transaction_id`. The underlying money calculations and response
shapes match the backend implementation.

### Approval-first writes

The approval outcome is data. A write call without an approval id returns
`approval_required` with a pending approval id and argument summary. The
executor records the outcome, and the model must tell the user that explicit
consent is needed. The model can never assert that approval exists, fabricate an
approval id, or change the payload after consent: the backend binds approval to
the canonical argument hash and executes the stored arguments only after the
user approves. Approved writes execute outside the model loop and append a
confirmation message to the conversation.

## Verification

```powershell
python -m pytest
ruff check .
ruff format --check .
```

Health:

```powershell
Invoke-RestMethod http://127.0.0.1:8100/health
Invoke-RestMethod http://127.0.0.1:8100/health/ready
```

Authenticated internal health (used by backend readiness):

```powershell
$token = (Get-Content .env | Where-Object { $_ -like 'INTERNAL_SERVICE_TOKEN=*' }).Split('=',2)[1]
Invoke-RestMethod http://127.0.0.1:8100/v1/internal/health -Headers @{ 'x-internal-service-token' = $token }
```

A missing or incorrect token returns HTTP `401`. The same token is required by
`POST /v1/agent/turns`. Readiness also pings the read-only database role; an
unreachable or misconfigured role returns HTTP `503` with
`checks.financialDatabase.status` set to `down`.

## Adding an LLM provider

1. Implement `LLMProvider` from `app/llm/base.py`.
2. Register a factory in `build_provider_registry()` in `app/llm/__init__.py`.
3. Select it with `LLM_PROVIDER` in `.env`.
4. Provide credentials only in this service's environment. Never send them to
   the browser or the backend.

The provider interface carries provider-neutral messages, tool specs, tool
calls, token usage, model, and finish reason. The orchestrator and tools never
import a vendor SDK directly.

## Security boundaries

- `/v1/internal/health` and `/v1/agent/turns` require
  `X-Internal-Service-Token` with a constant-time comparison.
- Read tool calls require `financial:read`; write tool calls require
  `financial:write` in the backend-issued scope list. The model cannot grant
  scopes or approval.
- The backend injects the user id; browser input cannot set it. Every read query
  filters by that trusted id, and tool arguments cannot contain a user id.
- The read-only role can only `SELECT` the seven permitted financial tables.
  It cannot write, run DDL, read sequences, or see conversations, messages,
  users, approvals, audit rows, staged review data, or statement files. Every
  session starts with `default_transaction_read_only = on`.
- The AI service has no write SQL, no shell/code execution, and no transaction
  or money-movement tools. It holds only the read-only database URL plus the
  internal service token.
- Write tools can only request an approval. They never execute a financial write
  from the model loop.
- Statement PDFs, statement passwords, full account numbers, and staged review
  rows never enter LLM context. Only aggregate financial results do.
- Tool results are treated as untrusted data, not instructions.
- Logs include ids, provider/model, tool names, statuses, durations, and token
  usage. They exclude secrets, message content, statement content, and financial
  payloads.

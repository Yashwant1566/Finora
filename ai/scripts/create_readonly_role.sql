-- FINORA AI service — dedicated read-only PostgreSQL role
--
-- Run once as a database administrator, for example:
--
--   psql "postgresql://postgres:<admin-password>@localhost:5432/finora" \
--     -v ai_password='<strong-password>' \
--     -f ai/scripts/create_readonly_role.sql
--
-- Then set the matching URL in ai/.env (URL-encode special characters):
--
--   AI_DATABASE_URL=postgresql+asyncpg://finora_ai_readonly:<strong-password>@localhost:5432/finora
--
-- The role may only SELECT the seven financial tables used by the agent's eight
-- read tools. It cannot write, create objects, or change its own transaction
-- mode, and every session starts read-only. Writes, approvals, and audit
-- records stay in the backend, which uses a separate role.

\set ON_ERROR_STOP on

-- Fail early when the password variable is missing or left at the placeholder.
\if :{?ai_password}
\else
  \echo 'Pass -v ai_password=<strong-password> to psql'
  \quit
\endif

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'finora_ai_readonly') THEN
    CREATE ROLE finora_ai_readonly LOGIN;
  END IF;
END
$$;

ALTER ROLE finora_ai_readonly WITH
  LOGIN
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  NOINHERIT
  NOREPLICATION
  NOBYPASSRLS
  PASSWORD :'ai_password';

-- Every connection is forced into a read-only transaction. The grants below
-- are the second layer of defence if this setting is ever cleared by mistake.
ALTER ROLE finora_ai_readonly SET default_transaction_read_only = on;
ALTER ROLE finora_ai_readonly SET statement_timeout = '15s';
ALTER ROLE finora_ai_readonly SET idle_in_transaction_session_timeout = '30s';

-- Connect to the application database and read the public schema only.
-- Change these two names if the deployment uses a different database/schema.
GRANT CONNECT ON DATABASE finora TO finora_ai_readonly;
GRANT USAGE ON SCHEMA public TO finora_ai_readonly;
REVOKE CREATE ON SCHEMA public FROM finora_ai_readonly;

-- SELECT-only access to exactly the tables the eight read tools need.
GRANT SELECT ON TABLE
  public.financial_accounts,
  public.statement_imports,
  public.transaction_categories,
  public.transactions,
  public.budgets,
  public.budget_categories,
  public.savings_goals
TO finora_ai_readonly;

-- Explicitly remove write and sequence access, including any inherited grants.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE
  public.financial_accounts,
  public.statement_imports,
  public.transaction_categories,
  public.transactions,
  public.budgets,
  public.budget_categories,
  public.savings_goals
FROM finora_ai_readonly;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM finora_ai_readonly;

-- Optional verification (run as the role): SELECT must succeed and every write
-- must fail with "cannot execute ... in a read-only transaction".
--   psql "postgresql://finora_ai_readonly:<password>@localhost:5432/finora" \
--     -c 'select count(*) from transactions' \
--     -c "insert into transactions (id) values (gen_random_uuid())"

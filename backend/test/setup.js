import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? "silent";
process.env.SESSION_SECRET =
  "test-session-secret-that-is-long-enough-for-validation";
process.env.INTERNAL_SERVICE_TOKEN = "test-internal-token-that-is-long-enough";
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://finora:finora_dev_only@localhost:5432/finora_test";
process.env.REDIS_URL = "redis://localhost:6379/15";
process.env.AI_SERVICE_URL = "http://127.0.0.1:8000";
process.env.AGENT_AUDIT_QUEUE_ENABLED = "false";
const statementStorageDir = mkdtempSync(join(tmpdir(), "finora-statements-"));
process.env.STATEMENT_STORAGE_DIR = statementStorageDir;
process.env.STATEMENT_PROCESSING_MODE = "inline";
process.env.STATEMENT_OCR_ENABLED = "true";
process.env.STATEMENT_ENCRYPTION_KEY =
  "test-statement-encryption-key-that-is-long-enough";
process.env.STATEMENT_UPLOAD_RATE_LIMIT_MAX = "10000";

afterAll(() => {
  rmSync(statementStorageDir, { recursive: true, force: true });
});
process.env.CORS_ORIGIN = "http://localhost:5173";
process.env.COOKIE_SECURE = "false";
process.env.COOKIE_SAME_SITE = "strict";

// Database-backed tests exercise the real rate-limit middleware; keep the
// ceiling high so one suite cannot trip another suite's credential budget.
process.env.AUTH_RATE_LIMIT_MAX = "10000";
process.env.REFRESH_RATE_LIMIT_MAX = "10000";

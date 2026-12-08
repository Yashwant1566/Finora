import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const backendEnvPath = fileURLToPath(new URL("../../.env", import.meta.url));
const cwdEnvPath = resolve(process.cwd(), ".env");
dotenv.config({
  path:
    cwdEnvPath === backendEnvPath
      ? backendEnvPath
      : [cwdEnvPath, backendEnvPath],
  quiet: true,
});

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  APP_VERSION: z.string().default("0.1.0"),
  HOST: z.string().default("localhost"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .default("postgresql://finora:finora_dev_only@localhost:5432/finora"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),

  // Access-token signing secret. SESSION_SECRET remains the canonical name so
  // existing Phase 1 deployments keep working; ACCESS_TOKEN_SECRET can override.
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_SECRET: z
    .string()
    .min(32, "ACCESS_TOKEN_SECRET must be at least 32 characters")
    .optional(),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(1440)
    .default(15),

  // Refresh lifetime. REFRESH_TOKEN_TTL_DAYS wins when both are present;
  // SESSION_TTL_DAYS is retained for backwards-compatible .env files.
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).optional(),

  COOKIE_SECURE: z.enum(["true", "false"]).optional(),
  COOKIE_SAME_SITE: z.enum(["strict", "lax", "none"]).default("strict"),

  INTERNAL_SERVICE_TOKEN: z
    .string()
    .min(24, "INTERNAL_SERVICE_TOKEN must be at least 24 characters"),
  AI_SERVICE_URL: z.url().default("http://localhost:8000"),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(45000),
  TOOL_EXECUTION_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(100)
    .max(60000)
    .default(5000),
  AGENT_AUDIT_QUEUE_ENABLED: z.enum(["true", "false"]).default("true"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),

  // Bank statement import engine. Statement files are encrypted at rest with a
  // key derived from STATEMENT_ENCRYPTION_KEY. In production that variable is
  // mandatory; development/test fall back to SESSION_SECRET.
  STATEMENT_ENCRYPTION_KEY: z.string().min(32).optional(),
  STATEMENT_STORAGE_DIR: z.string().min(1).optional(),
  STATEMENT_MAX_FILE_MB: z.coerce.number().int().min(1).max(50).default(15),
  STATEMENT_OCR_ENABLED: z.enum(["true", "false"]).default("true"),
  STATEMENT_PROCESSING_MODE: z
    .enum(["background", "inline"])
    .default("background"),
  STATEMENT_FILE_RETENTION_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(3650)
    .default(30),
  STATEMENT_UPLOAD_RATE_LIMIT_MAX: z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .default(30),

  AUTH_RATE_LIMIT_WINDOW_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(1440)
    .default(15),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100000).default(20),
  REFRESH_RATE_LIMIT_MAX: z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .default(120),

  // Express "trust proxy" setting. Leave unset for direct local connections;
  // set to a hop count (for example "1") behind a reverse proxy so rate
  // limiting sees the real client address.
  TRUST_PROXY: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("\n");
  throw new Error(`Invalid backend environment:\n${details}`);
}

const env = parsed.data;
const isProduction = env.NODE_ENV === "production";
const accessTokenSecret = env.ACCESS_TOKEN_SECRET ?? env.SESSION_SECRET;
const cookieSecure = env.COOKIE_SECURE
  ? env.COOKIE_SECURE === "true"
  : isProduction;

if (env.COOKIE_SAME_SITE === "none" && !cookieSecure) {
  throw new Error(
    "COOKIE_SAME_SITE=none requires COOKIE_SECURE=true and HTTPS.",
  );
}

if (
  isProduction &&
  (env.SESSION_SECRET.includes("replace-") ||
    env.INTERNAL_SERVICE_TOKEN.includes("replace-") ||
    (env.ACCESS_TOKEN_SECRET?.includes("replace-") ?? false))
) {
  throw new Error(
    "Refusing to start in production with placeholder secrets. Set SESSION_SECRET (or ACCESS_TOKEN_SECRET) and INTERNAL_SERVICE_TOKEN.",
  );
}

if (isProduction && !env.STATEMENT_ENCRYPTION_KEY) {
  throw new Error(
    "STATEMENT_ENCRYPTION_KEY is required in production so statement files and account numbers are encrypted with a dedicated key.",
  );
}

function parseTrustProxy(value) {
  if (value === undefined) return false;
  if (value === "true") return true;
  if (value === "false") return false;
  const hops = Number(value);
  return Number.isInteger(hops) && hops >= 0 ? hops : value;
}

export const config = Object.freeze({
  nodeEnv: env.NODE_ENV,
  isProduction,
  version: env.APP_VERSION,
  host: env.HOST,
  port: env.PORT,
  logLevel: env.LOG_LEVEL,
  databaseUrl: env.DATABASE_URL,
  redisUrl: env.REDIS_URL,
  accessTokenSecret,
  accessTokenTtlMinutes: env.ACCESS_TOKEN_TTL_MINUTES,
  refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS ?? env.SESSION_TTL_DAYS,
  cookieSecure,
  cookieSameSite: env.COOKIE_SAME_SITE,
  internalServiceToken: env.INTERNAL_SERVICE_TOKEN,
  aiServiceUrl: env.AI_SERVICE_URL.replace(/\/$/, ""),
  aiTimeoutMs: env.AI_TIMEOUT_MS,
  toolExecutionTimeoutMs: env.TOOL_EXECUTION_TIMEOUT_MS,
  agentAuditQueueEnabled: env.AGENT_AUDIT_QUEUE_ENABLED === "true",
  statement: {
    encryptionSecret: env.STATEMENT_ENCRYPTION_KEY ?? env.SESSION_SECRET,
    storageDir: resolve(
      env.STATEMENT_STORAGE_DIR ??
        fileURLToPath(new URL("../../storage/statements", import.meta.url)),
    ),
    maxFileBytes: env.STATEMENT_MAX_FILE_MB * 1024 * 1024,
    maxFileMb: env.STATEMENT_MAX_FILE_MB,
    ocrEnabled: env.STATEMENT_OCR_ENABLED === "true",
    processingMode: env.STATEMENT_PROCESSING_MODE,
    fileRetentionDays: env.STATEMENT_FILE_RETENTION_DAYS,
    uploadRateLimitMax: env.STATEMENT_UPLOAD_RATE_LIMIT_MAX,
  },
  corsOrigins: env.CORS_ORIGIN.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  authRateLimit: {
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
    max: env.AUTH_RATE_LIMIT_MAX,
  },
  refreshRateLimit: {
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
    max: env.REFRESH_RATE_LIMIT_MAX,
  },
  trustProxy: parseTrustProxy(env.TRUST_PROXY),
});

export const serviceName = "finora-backend";

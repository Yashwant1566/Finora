import rateLimit from "express-rate-limit";
import { config } from "../config/env.js";

function limitHandler(req, res) {
  res.status(429).json({
    error: {
      code: "RATE_LIMITED",
      message: "Too many requests. Please try again later.",
      requestId: req.id,
    },
  });
}

function buildLimiter({ windowMs, max }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: limitHandler,
  });
}

/**
 * Per-IP limits for credential endpoints. Memory storage is appropriate for a
 * single-process development deployment; production should supply a shared
 * store (Redis) if the API runs as more than one instance.
 */
export const authRateLimiter = buildLimiter(config.authRateLimit);
export const refreshRateLimiter = buildLimiter(config.refreshRateLimit);
export const statementUploadRateLimiter = buildLimiter({
  windowMs: config.authRateLimit.windowMs,
  max: config.statement.uploadRateLimitMax,
});

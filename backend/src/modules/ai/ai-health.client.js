import { healthResponseSchema } from "@finora/contracts";
import { config } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { internalHeaders } from "../../internal/headers.js";
import { ApiError } from "../../middleware/error.js";

/**
 * Backend -> AI service authenticated health check. This is the only AI
 * integration enabled in Phase 2: connectivity and contract validation, no
 * agent turns and no tool execution.
 */
export async function checkAiHealth() {
  const startedAt = Date.now();
  let response;

  try {
    response = await fetch(`${config.aiServiceUrl}/v1/internal/health`, {
      method: "GET",
      headers: {
        accept: "application/json",
        [internalHeaders.serviceToken]: config.internalServiceToken,
      },
      signal: AbortSignal.timeout(Math.min(config.aiTimeoutMs, 5000)),
    });
  } catch (error) {
    logger.debug(
      { err: { name: error?.name, message: error?.message } },
      "AI internal health request failed",
    );
    throw new ApiError(
      503,
      "AI_SERVICE_UNAVAILABLE",
      "The AI service is unavailable.",
    );
  }

  if (!response.ok) {
    throw new ApiError(
      503,
      "AI_SERVICE_UNAVAILABLE",
      "The AI service is unavailable.",
    );
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw new ApiError(
      502,
      "AI_CONTRACT_MISMATCH",
      "The AI service returned an invalid health response.",
    );
  }

  const parsed = healthResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      502,
      "AI_CONTRACT_MISMATCH",
      "The AI service returned an invalid health response.",
    );
  }

  return {
    health: parsed.data,
    latencyMs: Date.now() - startedAt,
  };
}

import {
  agentTurnRequestSchema,
  agentTurnResponseSchema,
} from "@finora/contracts";
import { config } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { ApiError } from "../../middleware/error.js";
import { internalHeaders } from "../../internal/headers.js";

/**
 * Calls the internal Python agent service.
 *
 * The payload is validated on the way out with the shared contract. The reply
 * is validated on the way in. A turn is never retried automatically because
 * tool execution must remain a deliberate, auditable action.
 */
export async function requestAgentTurn({
  turnId,
  userId,
  conversationId,
  messages,
  grantedScopes,
  userContext,
  approvalId,
  requestId,
}) {
  const payload = agentTurnRequestSchema.parse({
    turn_id: turnId,
    user_id: userId,
    conversation_id: conversationId,
    messages,
    granted_scopes: grantedScopes,
    user_context: userContext,
    approval_id: approvalId,
    request_id: requestId,
    issued_at: new Date().toISOString(),
  });

  const startedAt = Date.now();
  let response;

  try {
    response = await fetch(`${config.aiServiceUrl}/v1/agent/turns`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [internalHeaders.serviceToken]: config.internalServiceToken,
        ...(requestId ? { "x-request-id": requestId } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(config.aiTimeoutMs),
    });
    console.log("Agent service response status:", response);
  } catch (error) {
    const timedOut =
      error?.name === "TimeoutError" || error?.name === "AbortError";
    logger.error(
      {
        err: { name: error?.name, message: error?.message },
        turnId,
        conversationId,
        timedOut,
      },
      "AI service request failed",
    );
    if (timedOut) {
      throw new ApiError(
        504,
        "AGENT_TIMEOUT",
        "The financial agent took too long to respond. Please try again.",
      );
    }
    throw new ApiError(
      502,
      "AGENT_UNAVAILABLE",
      "The financial agent is temporarily unavailable. Please try again.",
    );
  }

  if (!response.ok) {
    const bodyPreview = await response
      .text()
      .then((text) => text.slice(0, 500))
      .catch(() => "");
    logger.error(
      {
        status: response.status,
        bodyPreview,
        turnId,
        conversationId,
        durationMs: Date.now() - startedAt,
      },
      "AI service returned an error",
    );
    throw new ApiError(
      502,
      "AGENT_UNAVAILABLE",
      "The financial agent is temporarily unavailable. Please try again.",
    );
  }

  let json;
  try {
    json = await response.json();
  } catch (error) {
    logger.error(
      { err: { message: error?.message }, turnId },
      "AI service returned invalid JSON",
    );
    throw new ApiError(
      502,
      "AGENT_INVALID_RESPONSE",
      "The financial agent returned an unreadable response. Please try again.",
    );
  }

  const parsed = agentTurnResponseSchema.safeParse(json);
  if (!parsed.success) {
    logger.error(
      {
        issues: parsed.error.issues,
        turnId,
      },
      "AI service response failed contract validation",
    );
    throw new ApiError(
      502,
      "AGENT_INVALID_RESPONSE",
      "The financial agent returned an invalid response. Please try again.",
    );
  }

  logger.info(
    {
      turnId,
      conversationId,
      provider: parsed.data.provider,
      model: parsed.data.model,
      iterations: parsed.data.iterations,
      toolNames: parsed.data.tool_executions.map((item) => item.tool_name),
      toolStatuses: parsed.data.tool_executions.map((item) => item.status),
      toolCount: parsed.data.tool_executions.length,
      totalTokens: parsed.data.usage.total_tokens,
      agentDurationMs: parsed.data.duration_ms,
      durationMs: Date.now() - startedAt,
    },
    "Agent turn completed",
  );

  return parsed.data;
}

import { randomUUID } from "node:crypto";
import { Op } from "sequelize";
import { config } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { Conversation, ToolExecution } from "../../db/models/index.js";
import { ApiError } from "../../middleware/error.js";
import { getToolDefinition } from "./tool.registry.js";
import {
  consumeToolApproval,
  presentToolApproval,
  requestToolApproval,
} from "./tool-approval.service.js";

class ToolTimeoutError extends Error {}

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new ToolTimeoutError()), timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function metadataFor(tool, startedAt, result) {
  return {
    duration_ms: Date.now() - startedAt,
    executed_at: new Date().toISOString(),
    tool_version: tool.version,
    ...(result?.data_source ? { data_source: result.data_source } : {}),
  };
}

async function recordExecution({
  userId,
  conversationId,
  turnId,
  toolName,
  toolVersion,
  status,
  durationMs,
  errorCode = null,
  requestId = null,
}) {
  try {
    await ToolExecution.create({
      id: randomUUID(),
      userId,
      conversationId,
      turnId,
      toolName,
      toolVersion,
      status,
      durationMs,
      errorCode,
      requestId,
    });
  } catch (error) {
    logger.error(
      {
        err: { name: error?.name, message: error?.message },
        toolName,
        conversationId,
        turnId,
      },
      "Failed to record tool execution metadata",
    );
  }
}

/**
 * The backend is the execution and authorization authority for every tool call.
 *
 * Order matters: verify the tool, verify conversation ownership, enforce scopes,
 * validate arguments, enforce approval, then execute. The AI service can never
 * bypass these checks by naming a different tool or supplying its own user id.
 */
export async function executeTool({
  userId,
  conversationId,
  turnId,
  toolName,
  args,
  scopes,
  approvalId = null,
  requestId = null,
}) {
  const startedAt = Date.now();
  const tool = getToolDefinition(toolName);

  if (!tool) {
    logger.warn(
      { toolName, conversationId, turnId, requestId },
      "Unknown internal tool requested",
    );
    throw new ApiError(400, "TOOL_NOT_FOUND", "Unknown tool.");
  }

  const conversation = await Conversation.findOne({
    where: {
      id: conversationId,
      userId,
      status: { [Op.ne]: "deleted" },
    },
  });

  if (!conversation) {
    logger.warn(
      { toolName, conversationId, turnId, requestId },
      "Tool conversation context was not owned by the authenticated user",
    );
    throw new ApiError(
      404,
      "TOOL_CONTEXT_NOT_FOUND",
      "The tool execution context was not found.",
    );
  }

  if (!tool.enabled) {
    await recordExecution({
      userId,
      conversationId,
      turnId,
      toolName,
      toolVersion: tool.version,
      status: "denied",
      durationMs: Date.now() - startedAt,
      errorCode: "TOOL_DISABLED",
      requestId,
    });
    throw new ApiError(409, "TOOL_DISABLED", "This tool is not enabled.");
  }

  const grantedScopes = new Set(scopes);
  if (!tool.requiredScopes.every((scope) => grantedScopes.has(scope))) {
    await recordExecution({
      userId,
      conversationId,
      turnId,
      toolName,
      toolVersion: tool.version,
      status: "denied",
      durationMs: Date.now() - startedAt,
      errorCode: "TOOL_PERMISSION_DENIED",
      requestId,
    });
    throw new ApiError(
      403,
      "TOOL_PERMISSION_DENIED",
      "The caller is not permitted to execute this tool.",
    );
  }

  const parsedArgs = tool.argsSchema.safeParse(args ?? {});
  if (!parsedArgs.success) {
    await recordExecution({
      userId,
      conversationId,
      turnId,
      toolName,
      toolVersion: tool.version,
      status: "error",
      durationMs: Date.now() - startedAt,
      errorCode: "TOOL_ARGUMENT_INVALID",
      requestId,
    });
    throw new ApiError(422, "TOOL_ARGUMENT_INVALID", "Tool arguments are invalid.", {
      issues: parsedArgs.error.issues.map((issue) => ({
        path: issue.path.join(".") || "(root)",
        code: issue.code,
        message: issue.message,
      })),
    });
  }

  if (tool.requiresApproval) {
    if (!approvalId) {
      const approval = await requestToolApproval({
        userId,
        conversationId,
        toolName,
        args: parsedArgs.data,
      });
      await recordExecution({
        userId,
        conversationId,
        turnId,
        toolName,
        toolVersion: tool.version,
        status: "approval_required",
        durationMs: Date.now() - startedAt,
        errorCode: "APPROVAL_REQUIRED",
        requestId,
      });
      return {
        status: "approval_required",
        tool_name: toolName,
        result: null,
        error: {
          code: "APPROVAL_REQUIRED",
          message:
            "This tool requires explicit user approval before it can execute.",
        },
        metadata: metadataFor(tool, startedAt, null),
        approval: presentToolApproval(approval),
      };
    }

    const approvalResult = await consumeToolApproval({
      approvalId,
      userId,
      conversationId,
      toolName,
      args: parsedArgs.data,
    });
    if (!approvalResult.ok) {
      await recordExecution({
        userId,
        conversationId,
        turnId,
        toolName,
        toolVersion: tool.version,
        status: "denied",
        durationMs: Date.now() - startedAt,
        errorCode: "APPROVAL_INVALID",
        requestId,
      });
      throw new ApiError(
        403,
        "APPROVAL_INVALID",
        "A valid, unused approval is required for this tool.",
        { reason: approvalResult.reason },
      );
    }
  }

  try {
    const result = await withTimeout(
      Promise.resolve(
        tool.execute({
          userId,
          conversationId,
          turnId,
          args: parsedArgs.data,
          requestId,
        }),
      ),
      config.toolExecutionTimeoutMs,
    );

    if (result === null || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("Tool returned a non-object result.");
    }

    const metadata = metadataFor(tool, startedAt, result);
    await recordExecution({
      userId,
      conversationId,
      turnId,
      toolName,
      toolVersion: tool.version,
      status: "success",
      durationMs: metadata.duration_ms,
      requestId,
    });
    logger.info(
      {
        requestId,
        conversationId,
        turnId,
        toolName,
        toolVersion: tool.version,
        status: "success",
        durationMs: metadata.duration_ms,
      },
      "Internal tool executed",
    );

    return {
      status: "success",
      tool_name: toolName,
      result,
      error: null,
      metadata,
    };
  } catch (error) {
    const timedOut = error instanceof ToolTimeoutError;
    const metadata = metadataFor(tool, startedAt, null);
    await recordExecution({
      userId,
      conversationId,
      turnId,
      toolName,
      toolVersion: tool.version,
      status: "error",
      durationMs: metadata.duration_ms,
      errorCode: timedOut ? "TOOL_TIMEOUT" : "TOOL_EXECUTION_FAILED",
      requestId,
    });
    logger.error(
      {
        err: { name: error?.name, message: error?.message },
        requestId,
        conversationId,
        turnId,
        toolName,
        timedOut,
        durationMs: metadata.duration_ms,
      },
      "Internal tool execution failed",
    );

    return {
      status: "error",
      tool_name: toolName,
      result: null,
      error: {
        code: timedOut ? "TOOL_TIMEOUT" : "TOOL_EXECUTION_FAILED",
        message: timedOut
          ? "The tool execution timed out."
          : "The tool execution failed.",
      },
      metadata,
    };
  }
}

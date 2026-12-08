import { randomUUID } from "node:crypto";
import { Message, ToolApproval } from "../../db/models/index.js";
import { sequelize } from "../../db/sequelize.js";
import { ApiError } from "../../middleware/error.js";
import { toMessageDto } from "../../utils/serializers.js";
import { executeTool } from "./tool.gateway.service.js";
import {
  decideToolApproval,
  getToolApproval,
  presentToolApproval,
  rejectToolApproval,
  summarizeToolArguments,
  toolLabel,
} from "./tool-approval.service.js";

function resultSummary(toolName, result) {
  if (!result) return "";
  if (toolName === "create_budget" || toolName === "update_budget") {
    const budget = result.budget;
    if (budget) {
      return ` Budget “${budget.name}” for ${budget.month} now has a total limit of ₹${Number(budget.total_limit ?? 0).toLocaleString("en-IN")}.`;
    }
  }
  if (toolName === "create_savings_goal" || toolName === "update_savings_goal") {
    const goal = result.goal;
    if (goal) {
      return ` Savings goal “${goal.name}” is ${goal.progress_percent}% complete with ₹${Number(goal.current_amount ?? 0).toLocaleString("en-IN")} saved of ₹${Number(goal.target_amount ?? 0).toLocaleString("en-IN")}.`;
    }
  }
  if (toolName === "demo_approval_probe") {
    return " The approval dry run completed. No financial action was performed.";
  }
  return "";
}

function messageMetadata({ turnId, toolName, toolVersion, status, durationMs, approvalId }) {
  return {
    agent: {
      turnId,
      provider: "backend_approval",
      model: null,
      iterations: 0,
      durationMs,
      usage: {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
      },
      tools: [
        {
          callId: randomUUID(),
          toolName,
          status,
          durationMs,
          ...(status === "success" ? {} : { error: "Approved action failed." }),
          approvalId,
          toolVersion,
        },
      ],
    },
  };
}

async function persistAssistantMessage({
  conversationId,
  content,
  metadata,
  transaction,
}) {
  const message = await Message.create(
    {
      id: randomUUID(),
      conversationId,
      userId: metadata.userId,
      role: "assistant",
      content,
      metadata,
    },
    { transaction },
  );
  await sequelize.query(
    "UPDATE conversations SET updated_at = NOW() WHERE id = :conversationId",
    {
      replacements: { conversationId },
      transaction,
    },
  );
  return message;
}

export async function approveAndExecute({
  approvalId,
  userId,
  requestId = null,
}) {
  const approval = await getToolApproval({ approvalId, userId });
  if (!approval) {
    throw new ApiError(404, "APPROVAL_NOT_FOUND", "Approval request not found.");
  }
  if (approval.status !== "pending") {
    throw new ApiError(
      409,
      "APPROVAL_NOT_PENDING",
      "This approval request is no longer pending.",
      { status: approval.status },
    );
  }
  if (approval.expiresAt.getTime() <= Date.now()) {
    approval.status = "expired";
    approval.decidedAt = new Date();
    await approval.save();
    throw new ApiError(410, "APPROVAL_EXPIRED", "This approval request has expired.");
  }

  const granted = await decideToolApproval({
    approvalId,
    userId,
    decision: "approved",
  });
  if (!granted) {
    throw new ApiError(
      410,
      "APPROVAL_EXPIRED",
      "This approval request can no longer be approved.",
    );
  }

  const turnId = randomUUID();
  const startedAt = Date.now();
  let execution;
  try {
    execution = await executeTool({
      userId,
      conversationId: approval.conversationId,
      turnId,
      toolName: approval.toolName,
      args: approval.arguments ?? {},
      scopes: ["financial:read", "financial:write"],
      approvalId,
      requestId,
    });
  } catch (error) {
    // The approval has already been granted. Record a safe failure message so
    // the conversation never implies that the action silently succeeded.
    const message = await sequelize.transaction(async (transaction) => {
      const saved = await persistAssistantMessage({
        conversationId: approval.conversationId,
        content:
          "The approved action could not be completed. No change should be assumed; please review the budget or goal state.",
        metadata: {
          ...messageMetadata({
            turnId,
            toolName: approval.toolName,
            toolVersion: "1.0.0",
            status: "error",
            durationMs: Date.now() - startedAt,
            approvalId,
          }),
          userId,
        },
        transaction,
      });
      return saved;
    });
    const refreshed = await ToolApproval.findByPk(approvalId);
    if (
      error instanceof ApiError &&
      ["APPROVAL_INVALID", "TOOL_PERMISSION_DENIED"].includes(error.code)
    ) {
      throw error;
    }
    return {
      approval: refreshed ? presentToolApproval(refreshed) : presentToolApproval(approval),
      execution: null,
      message: toMessageDto(message),
    };
  }

  const succeeded = execution.status === "success";
  const content = succeeded
    ? `Approved action completed: ${toolLabel(approval.toolName)}.${resultSummary(approval.toolName, execution.result)}`
    : `The approved action “${toolLabel(approval.toolName)}” could not be completed. No change should be assumed.`;
  const message = await sequelize.transaction(async (transaction) => {
    return persistAssistantMessage({
      conversationId: approval.conversationId,
      content,
      metadata: {
        ...messageMetadata({
          turnId,
          toolName: approval.toolName,
          toolVersion: execution.metadata?.tool_version ?? "1.0.0",
          status: execution.status,
          durationMs: execution.metadata?.duration_ms ?? Date.now() - startedAt,
          approvalId,
        }),
        userId,
      },
      transaction,
    });
  });

  const refreshed = await ToolApproval.findByPk(approvalId);
  return {
    approval: refreshed ? presentToolApproval(refreshed) : presentToolApproval(granted),
    execution,
    message: toMessageDto(message),
  };
}

export async function rejectAndRecord({ approvalId, userId }) {
  const approval = await getToolApproval({ approvalId, userId });
  if (!approval) {
    throw new ApiError(404, "APPROVAL_NOT_FOUND", "Approval request not found.");
  }
  const rejected = await rejectToolApproval({ approvalId, userId });
  if (!rejected) {
    throw new ApiError(
      409,
      "APPROVAL_NOT_PENDING",
      "This approval request is no longer pending.",
      { status: approval.status },
    );
  }
  const message = await sequelize.transaction(async (transaction) => {
    return persistAssistantMessage({
      conversationId: approval.conversationId,
      content: `Action rejected: ${toolLabel(approval.toolName)}. No changes were made.`,
      metadata: {
        userId,
        agent: {
          turnId: randomUUID(),
          provider: "backend_approval",
          model: null,
          iterations: 0,
          durationMs: 0,
          usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          tools: [
            {
              callId: randomUUID(),
              toolName: approval.toolName,
              status: "denied",
              durationMs: 0,
              error: "User rejected the action.",
              approvalId,
              argumentsSummary: summarizeToolArguments(
                approval.toolName,
                approval.arguments ?? {},
              ),
            },
          ],
        },
      },
      transaction,
    });
  });
  const refreshed = await ToolApproval.findByPk(approvalId);
  return {
    approval: refreshed ? presentToolApproval(refreshed) : presentToolApproval(rejected),
    execution: null,
    message: toMessageDto(message),
  };
}

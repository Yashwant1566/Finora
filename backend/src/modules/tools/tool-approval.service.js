import { createHash, randomUUID } from "node:crypto";
import { Op } from "sequelize";
import { sequelize } from "../../db/sequelize.js";
import { ToolApproval } from "../../db/models/index.js";
import { getToolDefinition } from "./tool.registry.js";

const DEFAULT_TTL_MINUTES = 10;

const TOOL_LABELS = Object.freeze({
  create_budget: "Create monthly budget",
  update_budget: "Update monthly budget",
  create_savings_goal: "Create savings goal",
  update_savings_goal: "Update savings goal",
  demo_approval_probe: "Approval demo (no financial action)",
});

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((key) => value[key] !== undefined)
        .map((key) => [key, canonicalize(value[key])]),
    );
  }
  return value;
}

export function hashToolArguments(args) {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(args ?? {})))
    .digest("hex");
}

function money(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `₹${number.toLocaleString("en-IN")}` : null;
}

export function summarizeToolArguments(toolName, args = {}) {
  if (toolName === "create_budget" || toolName === "update_budget") {
    const parts = [];
    if (args.month) parts.push(`Month ${String(args.month).slice(0, 7)}`);
    if (args.name) parts.push(`“${args.name}”`);
    if (args.total_limit !== undefined && args.total_limit !== null) {
      parts.push(`Total ${money(args.total_limit)}`);
    }
    if (Array.isArray(args.categories) && args.categories.length > 0) {
      const categoryTotal = args.categories.reduce(
        (sum, category) => sum + Number(category.limit_amount ?? 0),
        0,
      );
      parts.push(
        `${args.categories.length} categor${args.categories.length === 1 ? "y" : "ies"} (${money(categoryTotal)} in limits)`,
      );
    }
    if (args.status) parts.push(`Status ${args.status}`);
    return parts.join(" · ") || "No budget details supplied.";
  }
  if (toolName === "create_savings_goal" || toolName === "update_savings_goal") {
    const parts = [];
    if (args.name) parts.push(`“${args.name}”`);
    if (args.target_amount !== undefined) parts.push(`Target ${money(args.target_amount)}`);
    if (args.current_amount !== undefined) parts.push(`Saved ${money(args.current_amount)}`);
    if (args.target_date) parts.push(`By ${args.target_date}`);
    if (args.monthly_contribution !== undefined && args.monthly_contribution !== null) {
      parts.push(`Monthly ${money(args.monthly_contribution)}`);
    }
    if (args.status) parts.push(`Status ${args.status}`);
    return parts.join(" · ") || "No savings goal details supplied.";
  }
  if (toolName === "demo_approval_probe") {
    return args.note ? `Dry run note: ${args.note}` : "Dry run only.";
  }
  const keys = Object.keys(args ?? {});
  return keys.length > 0 ? `Arguments: ${keys.join(", ")}` : "No extra arguments.";
}

export function toolLabel(toolName) {
  return TOOL_LABELS[toolName] ?? getToolDefinition(toolName)?.description ?? toolName;
}

export function presentToolApproval(approval) {
  return {
    id: approval.id,
    conversation_id: approval.conversationId,
    tool_name: approval.toolName,
    tool_label: toolLabel(approval.toolName),
    status: approval.status,
    arguments: approval.arguments ?? {},
    arguments_summary: summarizeToolArguments(
      approval.toolName,
      approval.arguments ?? {},
    ),
    expires_at: approval.expiresAt.toISOString(),
    created_at: approval.createdAt.toISOString(),
    decided_at: approval.decidedAt?.toISOString?.() ?? null,
    is_executable:
      approval.status === "approved" && approval.expiresAt.getTime() > Date.now(),
  };
}

export async function requestToolApproval({
  userId,
  conversationId,
  toolName,
  args = {},
  ttlMinutes = DEFAULT_TTL_MINUTES,
}) {
  const now = new Date();
  const argumentsHash = hashToolArguments(args);
  const existing = await ToolApproval.findOne({
    where: {
      userId,
      conversationId,
      toolName,
      argumentsHash,
      status: "pending",
      expiresAt: { [Op.gt]: now },
    },
    order: [["createdAt", "DESC"]],
  });
  if (existing) return existing;

  return ToolApproval.create({
    id: randomUUID(),
    userId,
    conversationId,
    toolName,
    arguments: canonicalize(args ?? {}),
    argumentsHash,
    status: "pending",
    expiresAt: new Date(now.getTime() + ttlMinutes * 60 * 1000),
    decidedAt: null,
  });
}

export async function decideToolApproval({ approvalId, userId, decision }) {
  if (!["approved", "rejected"].includes(decision)) {
    throw new Error(`Unsupported approval decision: ${decision}`);
  }

  return sequelize.transaction(async (transaction) => {
    const approval = await ToolApproval.findOne({
      where: { id: approvalId, userId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!approval || approval.status !== "pending") {
      return null;
    }

    if (approval.expiresAt.getTime() <= Date.now()) {
      approval.status = "expired";
      approval.decidedAt = new Date();
      await approval.save({ transaction });
      return null;
    }

    approval.status = decision;
    approval.decidedAt = new Date();
    await approval.save({ transaction });
    return approval;
  });
}

export async function grantToolApproval({ approvalId, userId }) {
  return decideToolApproval({ approvalId, userId, decision: "approved" });
}

export async function rejectToolApproval({ approvalId, userId }) {
  return decideToolApproval({ approvalId, userId, decision: "rejected" });
}

export async function getToolApproval({ approvalId, userId }) {
  const approval = await ToolApproval.findOne({
    where: { id: approvalId, userId },
  });
  if (approval && approval.status === "pending" && approval.expiresAt.getTime() <= Date.now()) {
    approval.status = "expired";
    approval.decidedAt = new Date();
    await approval.save();
  }
  return approval;
}

export async function listToolApprovals({
  userId,
  status = "pending",
  conversationId = null,
  limit = 20,
}) {
  const where = { userId };
  if (status !== "all") where.status = status;
  if (conversationId) where.conversationId = conversationId;
  const approvals = await ToolApproval.findAll({
    where,
    order: [["createdAt", "DESC"]],
    limit,
  });
  const now = Date.now();
  for (const approval of approvals) {
    if (approval.status === "pending" && approval.expiresAt.getTime() <= now) {
      approval.status = "expired";
      approval.decidedAt = new Date();
      await approval.save();
    }
  }
  return approvals;
}

/**
 * Atomically consumes a granted approval. The arguments hash must match the
 * exact payload the user approved; identity, conversation and tool must also
 * match. The backend owns this check; neither the LLM nor the AI service can
 * assert approval.
 */
export async function consumeToolApproval({
  approvalId,
  userId,
  conversationId,
  toolName,
  args = {},
}) {
  return sequelize.transaction(async (transaction) => {
    const approval = await ToolApproval.findOne({
      where: { id: approvalId, userId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!approval) {
      return { ok: false, reason: "not_found", approval: null };
    }

    if (
      approval.conversationId !== conversationId ||
      approval.toolName !== toolName
    ) {
      return { ok: false, reason: "mismatch", approval };
    }

    const expectedHash =
      approval.argumentsHash ?? hashToolArguments(approval.arguments ?? {});
    if (expectedHash !== hashToolArguments(args ?? {})) {
      return { ok: false, reason: "argument_mismatch", approval };
    }

    if (approval.expiresAt.getTime() <= Date.now()) {
      if (approval.status === "pending" || approval.status === "approved") {
        approval.status = "expired";
        approval.decidedAt = new Date();
        await approval.save({ transaction });
      }
      return { ok: false, reason: "expired", approval };
    }

    if (approval.status !== "approved") {
      return { ok: false, reason: approval.status, approval };
    }

    approval.status = "consumed";
    await approval.save({ transaction });
    return { ok: true, reason: null, approval };
  });
}

export { TOOL_LABELS, DEFAULT_TTL_MINUTES };

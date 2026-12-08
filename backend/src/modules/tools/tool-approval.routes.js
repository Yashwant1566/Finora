import { Router } from "express";
import {
  toolApprovalListResponseSchema,
  toolApprovalParamsSchema,
} from "@finora/contracts";
import { z } from "zod";
import { requireActiveUser, requireAuth } from "../auth/auth.middleware.js";
import { ApiError, parse } from "../../middleware/error.js";
import {
  getToolApproval,
  listToolApprovals,
  presentToolApproval,
} from "./tool-approval.service.js";
import {
  approveAndExecute,
  rejectAndRecord,
} from "./tool-approval.execution.service.js";

export const toolApprovalRouter = Router();

const listQuerySchema = z.object({
  status: z
    .enum(["pending", "approved", "rejected", "consumed", "expired", "all"])
    .default("pending"),
  conversation_id: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

toolApprovalRouter.use(requireAuth);
toolApprovalRouter.use(requireActiveUser);
toolApprovalRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

toolApprovalRouter.get("/", async (req, res) => {
  const { status, conversation_id, limit } = parse(listQuerySchema, req.query);
  const approvals = await listToolApprovals({
    userId: req.auth.userId,
    status,
    conversationId: conversation_id ?? null,
    limit,
  });
  res.json(
    toolApprovalListResponseSchema.parse({
      approvals: approvals.map(presentToolApproval),
    }),
  );
});

toolApprovalRouter.get("/:approvalId", async (req, res) => {
  const { approvalId } = parse(toolApprovalParamsSchema, req.params);
  const approval = await getToolApproval({
    approvalId,
    userId: req.auth.userId,
  });
  if (!approval) {
    throw new ApiError(404, "APPROVAL_NOT_FOUND", "Approval request not found.");
  }
  res.json({ approval: presentToolApproval(approval) });
});

toolApprovalRouter.post("/:approvalId/approve", async (req, res) => {
  const { approvalId } = parse(toolApprovalParamsSchema, req.params);
  const result = await approveAndExecute({
    approvalId,
    userId: req.auth.userId,
    requestId: req.get("x-request-id") ?? null,
  });
  res.json(result);
});

toolApprovalRouter.post("/:approvalId/reject", async (req, res) => {
  const { approvalId } = parse(toolApprovalParamsSchema, req.params);
  const result = await rejectAndRecord({
    approvalId,
    userId: req.auth.userId,
  });
  res.json(result);
});

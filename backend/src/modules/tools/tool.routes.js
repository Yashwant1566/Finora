import { Router } from "express";
import {
  scopeFinancialRead,
  toolExecutionRequestSchema,
  toolExecutionResponseSchema,
} from "@finora/contracts";
import { parse } from "../../middleware/error.js";
import {
  readInternalScopes,
  requireInternalScope,
  requireInternalService,
  resolveInternalUser,
} from "../../middleware/internal-auth.js";
import { executeTool } from "./tool.gateway.service.js";

export const internalToolRouter = Router();

internalToolRouter.use(requireInternalService);
internalToolRouter.use(requireInternalScope(scopeFinancialRead));
internalToolRouter.use(resolveInternalUser);
internalToolRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

internalToolRouter.post("/execute", async (req, res) => {
  const body = parse(toolExecutionRequestSchema, req.body ?? {});

  const result = await executeTool({
    userId: req.internal.userId,
    conversationId: body.conversation_id,
    turnId: body.turn_id,
    toolName: body.tool_name,
    args: body.arguments,
    scopes: readInternalScopes(req),
    approvalId: body.approval_id,
    requestId: req.id ?? body.request_id,
  });

  res.json(toolExecutionResponseSchema.parse(result));
});

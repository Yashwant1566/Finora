import { Router } from "express";
import {
  createConversationRequestSchema,
  renameConversationRequestSchema,
  sendMessageRequestSchema,
} from "@finora/contracts";
import { requireActiveUser, requireAuth } from "../auth/auth.middleware.js";
import { parse, validateBody } from "../../middleware/error.js";
import { loadOwnedConversation } from "./conversation.middleware.js";
import {
  addMessage,
  createConversation,
  deleteConversation,
  listConversations,
  listMessages,
  listQuerySchema,
  renameConversation,
} from "./conversation.service.js";

export const conversationRouter = Router();

conversationRouter.use(requireAuth);
conversationRouter.use(requireActiveUser);
conversationRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

conversationRouter.get("/", async (req, res) => {
  const { limit } = parse(listQuerySchema, req.query);
  const conversations = await listConversations(req.auth.userId, limit);
  res.json({ conversations });
});

conversationRouter.post("/", async (req, res) => {
  const body = parse(createConversationRequestSchema, req.body ?? {});
  const conversation = await createConversation(req.auth.userId, body.title);
  res.status(201).json({ conversation });
});

conversationRouter.param("conversationId", loadOwnedConversation);

conversationRouter.get("/:conversationId/messages", async (req, res) => {
  const messages = await listMessages(req.conversation.id);
  res.json({ messages });
});

conversationRouter.post(
  "/:conversationId/messages",
  validateBody(sendMessageRequestSchema),
  async (req, res) => {
    const result = await addMessage({
      conversation: req.conversation,
      userId: req.auth.userId,
      content: req.body.content,
      requestId: req.id,
    });
    res.status(201).json(result);
  },
);

conversationRouter.patch(
  "/:conversationId",
  validateBody(renameConversationRequestSchema),
  async (req, res) => {
    const conversation = await renameConversation(
      req.conversation,
      req.body.title,
    );
    res.json({ conversation });
  },
);

conversationRouter.delete("/:conversationId", async (req, res) => {
  await deleteConversation(req.conversation);
  res.status(204).end();
});

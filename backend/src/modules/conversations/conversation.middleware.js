import { Op } from "sequelize";
import { z } from "zod";
import { Conversation } from "../../db/models/index.js";
import { ApiError, parse } from "../../middleware/error.js";

const conversationIdSchema = z.uuid();

export function parseConversationId(value) {
  return parse(conversationIdSchema, value);
}

/**
 * Authorization middleware: resolves the conversation only when it belongs to
 * the authenticated user and is not deleted. Cross-user access is intentionally
 * indistinguishable from a missing conversation (404).
 */
export async function loadOwnedConversation(req, _res, next, rawConversationId) {
  try {
    const conversationId = parseConversationId(rawConversationId);
    const conversation = await Conversation.findOne({
      where: {
        id: conversationId,
        userId: req.auth.userId,
        status: { [Op.ne]: "deleted" },
      },
    });

    if (!conversation) {
      throw new ApiError(
        404,
        "CONVERSATION_NOT_FOUND",
        "Conversation not found.",
      );
    }

    req.conversation = conversation;
    next();
  } catch (error) {
    next(error);
  }
}

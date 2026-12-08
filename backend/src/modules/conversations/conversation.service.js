import { randomUUID } from "node:crypto";
import { Op } from "sequelize";
import { z } from "zod";
import { scopeFinancialRead, scopeFinancialWrite } from "@finora/contracts";
import { config } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { sequelize } from "../../db/sequelize.js";
import {
  Conversation,
  Message,
  UserPreference,
} from "../../db/models/index.js";
import { enqueueAgentTurnCompleted } from "../../queues/agent.queue.js";
import { toConversationDto, toMessageDto } from "../../utils/serializers.js";
import { requestAgentTurn } from "../agent/agent.client.js";

export const DEFAULT_CONVERSATION_TITLE = "New conversation";
const MAX_TITLE_CHARS = 64;
const AGENT_HISTORY_LIMIT = 60;

export const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export async function listConversations(userId, limit) {
  const conversations = await Conversation.findAll({
    where: {
      userId,
      status: { [Op.ne]: "deleted" },
    },
    order: [
      ["updatedAt", "DESC"],
      ["id", "DESC"],
    ],
    limit,
  });
  return conversations.map(toConversationDto);
}

export async function createConversation(userId, title) {
  const conversation = await Conversation.create({
    id: randomUUID(),
    userId,
    title: title ?? DEFAULT_CONVERSATION_TITLE,
    status: "active",
  });
  return toConversationDto(conversation);
}

export async function listMessages(conversationId) {
  const messages = await Message.findAll({
    where: { conversationId },
    order: [
      ["createdAt", "ASC"],
      ["id", "ASC"],
    ],
    limit: 500,
  });

  return messages.map(toMessageDto);
}

/**
 * Persists the user message, runs the agent, then persists the assistant reply
 * and its tool metadata. The user message is committed before the AI call so a
 * provider or tool failure never loses the user's input or corrupts history.
 */
export async function addMessage({
  conversation,
  userId,
  content,
  requestId,
}) {
  const messageId = randomUUID();
  const nextTitle = deriveTitle(conversation.title, content);

  let message;
  await sequelize.transaction(async (transaction) => {
    message = await Message.create(
      {
        id: messageId,
        conversationId: conversation.id,
        userId,
        role: "user",
        content,
        metadata: null,
      },
      { transaction },
    );

    if (nextTitle !== conversation.title) {
      conversation.title = nextTitle;
    }
    conversation.setDataValue("updatedAt", new Date());
    conversation.changed("updatedAt", true);
    await conversation.save({ transaction });
  });

  const history = await loadAgentHistory(conversation.id);
  const preferences = await UserPreference.findOne({ where: { userId } });
  const turnId = randomUUID();

  let agentResult;
  try {
    agentResult = await requestAgentTurn({
      turnId,
      userId,
      conversationId: conversation.id,
      messages: history,
      grantedScopes: [scopeFinancialRead, scopeFinancialWrite],
      userContext: {
        currency: preferences?.currency ?? "INR",
        locale: preferences?.locale ?? "en-IN",
      },
      requestId,
    });
  } catch (error) {
    logger.error(
      {
        err: { name: error?.name, message: error?.message },
        turnId,
        conversationId: conversation.id,
        requestId,
      },
      "Agent turn failed after the user message was persisted",
    );
    throw error;
  }

  const assistantMessage = await sequelize.transaction(async (transaction) => {
    const assistant = await Message.create(
      {
        id: randomUUID(),
        conversationId: conversation.id,
        userId,
        role: "assistant",
        content: agentResult.message,
        metadata: buildAssistantMetadata(agentResult, turnId),
      },
      { transaction },
    );

    conversation.setDataValue("updatedAt", new Date());
    conversation.changed("updatedAt", true);
    await conversation.save({ transaction });
    return assistant;
  });

  if (config.agentAuditQueueEnabled) {
    void enqueueAgentTurnCompleted({
      turnId,
      conversationId: conversation.id,
      provider: agentResult.provider,
      toolExecutionCount: agentResult.tool_executions.length,
      completedAt: new Date().toISOString(),
    }).catch((error) => {
      logger.warn(
        {
          err: { name: error?.name, message: error?.message },
          turnId,
          conversationId: conversation.id,
        },
        "Agent audit event could not be enqueued",
      );
    });
  }

  return {
    conversation: toConversationDto(conversation),
    message: toMessageDto(message),
    assistantMessage: toMessageDto(assistantMessage),
  };
}

export async function renameConversation(conversation, title) {
  conversation.title = title;
  await conversation.save();
  return toConversationDto(conversation);
}

export async function deleteConversation(conversation) {
  conversation.status = "deleted";
  await conversation.save();
}

async function loadAgentHistory(conversationId) {
  const recent = await Message.findAll({
    where: { conversationId },
    order: [
      ["createdAt", "DESC"],
      ["id", "DESC"],
    ],
    limit: AGENT_HISTORY_LIMIT,
  });

  return recent.reverse().map((item) => ({
    role: item.role,
    content: item.content,
  }));
}

function buildAssistantMetadata(result, turnId) {
  return {
    agent: {
      turnId,
      provider: result.provider,
      model: result.model ?? null,
      iterations: result.iterations,
      durationMs: result.duration_ms,
      usage: {
        promptTokens: result.usage.prompt_tokens,
        completionTokens: result.usage.completion_tokens,
        totalTokens: result.usage.total_tokens,
      },
      tools: result.tool_executions.map((execution) => ({
        callId: execution.call_id,
        toolName: execution.tool_name,
        status: execution.status,
        durationMs: execution.duration_ms,
        ...(execution.error ? { error: execution.error } : {}),
        ...(execution.approval_id
          ? { approvalId: execution.approval_id }
          : {}),
      })),
    },
  };
}

function deriveTitle(currentTitle, firstUserContent) {
  if (currentTitle !== DEFAULT_CONVERSATION_TITLE) {
    return currentTitle;
  }

  const compact = firstUserContent.replace(/\s+/g, " ").trim();
  if (compact.length <= MAX_TITLE_CHARS) {
    return compact;
  }
  return `${compact.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
}

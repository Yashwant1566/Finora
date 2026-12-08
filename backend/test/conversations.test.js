import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { Message } from "../src/db/models/index.js";
import { useTestDatabase } from "./helpers/db.js";
import { bearer, registerTestUser } from "./helpers/auth.js";

const agent = vi.hoisted(() => ({
  requestAgentTurn: vi.fn(),
}));

vi.mock("../src/modules/agent/agent.client.js", () => ({
  requestAgentTurn: agent.requestAgentTurn,
}));

const app = createApp();
useTestDatabase();

function agentReply(overrides = {}) {
  return {
    message: "Here is a synthetic demonstration of your finances.",
    provider: "stub",
    model: "stub-deterministic-v1",
    iterations: 2,
    tool_executions: [
      {
        call_id: "call-1",
        tool_name: "get_financial_overview",
        status: "success",
        duration_ms: 3,
      },
    ],
    usage: {
      prompt_tokens: 10,
      completion_tokens: 5,
      total_tokens: 15,
    },
    duration_ms: 12,
    ...overrides,
  };
}

function createConversation(token, body = {}) {
  return request(app)
    .post("/v1/conversations")
    .set("Authorization", bearer(token))
    .send(body);
}

function addMessage(token, conversationId, body) {
  return request(app)
    .post(`/v1/conversations/${conversationId}/messages`)
    .set("Authorization", bearer(token))
    .send(body);
}

beforeEach(() => {
  agent.requestAgentTurn.mockReset();
  agent.requestAgentTurn.mockResolvedValue(agentReply());
});

describe("conversation CRUD", () => {
  it("creates, lists, reads, renames and deletes an owned conversation", async () => {
    const user = await registerTestUser(app);
    const token = user.accessToken;

    const created = await createConversation(token, { title: "Planning" });
    expect(created.status).toBe(201);
    expect(created.body.conversation.title).toBe("Planning");
    expect(created.body.conversation.status).toBe("active");

    const defaultTitle = await createConversation(token);
    expect(defaultTitle.status).toBe(201);
    expect(defaultTitle.body.conversation.title).toBe("New conversation");

    const list = await request(app)
      .get("/v1/conversations")
      .set("Authorization", bearer(token));
    expect(list.status).toBe(200);
    expect(list.body.conversations).toHaveLength(2);

    const conversationId = created.body.conversation.id;
    const message = await addMessage(token, conversationId, {
      content: "  Hello Finora  ",
    });
    expect(message.status).toBe(201);
    expect(message.body.message.content).toBe("Hello Finora");
    expect(message.body.message.role).toBe("user");
    expect(message.body.message.metadata).toBeNull();
    expect(message.body.conversation.id).toBe(conversationId);
    expect(message.body.assistantMessage.role).toBe("assistant");
    expect(message.body.assistantMessage.content).toBe(
      "Here is a synthetic demonstration of your finances.",
    );
    expect(message.body.assistantMessage.metadata.agent.tools[0]).toMatchObject({
      toolName: "get_financial_overview",
      status: "success",
    });

    const messages = await request(app)
      .get(`/v1/conversations/${conversationId}/messages`)
      .set("Authorization", bearer(token));
    expect(messages.status).toBe(200);
    expect(messages.body.messages).toHaveLength(2);
    expect(messages.body.messages[0].content).toBe("Hello Finora");
    expect(messages.body.messages[1].role).toBe("assistant");

    const renamed = await request(app)
      .patch(`/v1/conversations/${conversationId}`)
      .set("Authorization", bearer(token))
      .send({ title: "Renamed conversation" });
    expect(renamed.status).toBe(200);
    expect(renamed.body.conversation.title).toBe("Renamed conversation");

    const deleted = await request(app)
      .delete(`/v1/conversations/${conversationId}`)
      .set("Authorization", bearer(token));
    expect(deleted.status).toBe(204);

    const afterDelete = await request(app)
      .get(`/v1/conversations/${conversationId}/messages`)
      .set("Authorization", bearer(token));
    expect(afterDelete.status).toBe(404);
    expect(afterDelete.body.error.code).toBe("CONVERSATION_NOT_FOUND");

    const listAfterDelete = await request(app)
      .get("/v1/conversations")
      .set("Authorization", bearer(token));
    expect(
      listAfterDelete.body.conversations.some(
        (conversation) => conversation.id === conversationId,
      ),
    ).toBe(false);
  });

  it("derives the title from the first message of a default conversation", async () => {
    const user = await registerTestUser(app);
    const created = await createConversation(user.accessToken);
    const conversationId = created.body.conversation.id;

    const message = await addMessage(user.accessToken, conversationId, {
      content: "How are my accounts looking?",
    });

    expect(message.status).toBe(201);
    expect(message.body.conversation.title).toBe(
      "How are my accounts looking?",
    );
  });

  it("persists only user messages and ignores client-supplied ownership and role", async () => {
    const owner = await registerTestUser(app);
    const other = await registerTestUser(app);
    const created = await createConversation(owner.accessToken);

    const response = await addMessage(
      owner.accessToken,
      created.body.conversation.id,
      {
        content: "Persist me",
        role: "assistant",
        userId: other.user.id,
        metadata: { injected: true },
      },
    );

    expect(response.status).toBe(201);
    expect(response.body.message.role).toBe("user");

    const stored = await Message.findOne({
      where: { id: response.body.message.id },
    });
    expect(stored.userId).toBe(owner.user.id);
    expect(stored.role).toBe("user");
    expect(stored.metadata).toBeNull();

    const otherList = await request(app)
      .get("/v1/conversations")
      .set("Authorization", bearer(other.accessToken));
    expect(otherList.body.conversations).toHaveLength(0);
  });

  it("returns 401 for anonymous conversation requests", async () => {
    const response = await request(app).get("/v1/conversations");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTH_REQUIRED");
  });
});

describe("conversation agent integration", () => {
  it("sends owned history and trusted user context to the agent", async () => {
    const user = await registerTestUser(app);
    const created = await createConversation(user.accessToken);
    const conversationId = created.body.conversation.id;

    await addMessage(user.accessToken, conversationId, {
      content: "Show my overview",
    });

    expect(agent.requestAgentTurn).toHaveBeenCalledTimes(1);
    const call = agent.requestAgentTurn.mock.calls[0][0];
    expect(call.userId).toBe(user.user.id);
    expect(call.conversationId).toBe(conversationId);
    expect(call.messages).toEqual([
      { role: "user", content: "Show my overview" },
    ]);
    expect(call.grantedScopes).toEqual(["financial:read", "financial:write"]);
    expect(call.userContext).toMatchObject({
      currency: "INR",
      locale: "en-IN",
    });
  });

  it("persists tool metadata on the assistant message without financial payloads", async () => {
    agent.requestAgentTurn.mockResolvedValue(
      agentReply({
        tool_executions: [
          {
            call_id: "call-1",
            tool_name: "get_expense_summary",
            status: "success",
            duration_ms: 4,
          },
          {
            call_id: "call-2",
            tool_name: "get_category_breakdown",
            status: "error",
            duration_ms: 2,
            error: "Tool execution failed.",
          },
        ],
      }),
    );

    const user = await registerTestUser(app);
    const created = await createConversation(user.accessToken);
    const response = await addMessage(
      user.accessToken,
      created.body.conversation.id,
      { content: "Break down my spending" },
    );

    expect(response.status).toBe(201);
    const metadata = response.body.assistantMessage.metadata.agent;
    expect(metadata.provider).toBe("stub");
    expect(metadata.usage).toEqual({
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
    });
    expect(metadata.tools).toEqual([
      {
        callId: "call-1",
        toolName: "get_expense_summary",
        status: "success",
        durationMs: 4,
      },
      {
        callId: "call-2",
        toolName: "get_category_breakdown",
        status: "error",
        durationMs: 2,
        error: "Tool execution failed.",
      },
    ]);
    expect(JSON.stringify(metadata)).not.toContain("total_spending");
  });

  it("keeps the user message when the agent fails and does not create a reply", async () => {
    agent.requestAgentTurn.mockRejectedValue(
      new Error("agent unavailable for test"),
    );

    const user = await registerTestUser(app);
    const created = await createConversation(user.accessToken);
    const conversationId = created.body.conversation.id;

    const response = await addMessage(user.accessToken, conversationId, {
      content: "This should still be saved",
    });

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe("INTERNAL_ERROR");

    const stored = await Message.findAll({
      where: { conversationId },
      order: [["createdAt", "ASC"]],
    });
    expect(stored).toHaveLength(1);
    expect(stored[0].role).toBe("user");
    expect(stored[0].content).toBe("This should still be saved");
  });

  it("keeps the conversation title and ownership when the agent fails", async () => {
    agent.requestAgentTurn.mockRejectedValue(new Error("provider down"));

    const owner = await registerTestUser(app);
    const other = await registerTestUser(app);
    const created = await createConversation(owner.accessToken);
    const conversationId = created.body.conversation.id;

    await addMessage(owner.accessToken, conversationId, {
      content: "Private question",
    });

    const ownerList = await request(app)
      .get("/v1/conversations")
      .set("Authorization", bearer(owner.accessToken));
    expect(ownerList.body.conversations).toHaveLength(1);
    expect(ownerList.body.conversations[0].title).toBe("Private question");

    const otherRead = await request(app)
      .get(`/v1/conversations/${conversationId}/messages`)
      .set("Authorization", bearer(other.accessToken));
    expect(otherRead.status).toBe(404);
  });
});

describe("conversation ownership", () => {
  it("denies cross-user reads and writes without revealing existence", async () => {
    const owner = await registerTestUser(app);
    const intruder = await registerTestUser(app);

    const created = await createConversation(owner.accessToken);
    const conversationId = created.body.conversation.id;

    const endpoints = [
      request(app)
        .get(`/v1/conversations/${conversationId}/messages`)
        .set("Authorization", bearer(intruder.accessToken)),
      addMessage(intruder.accessToken, conversationId, { content: "hello" }),
      request(app)
        .patch(`/v1/conversations/${conversationId}`)
        .set("Authorization", bearer(intruder.accessToken))
        .send({ title: "stolen" }),
      request(app)
        .delete(`/v1/conversations/${conversationId}`)
        .set("Authorization", bearer(intruder.accessToken)),
    ];

    const responses = await Promise.all(endpoints);
    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("CONVERSATION_NOT_FOUND");
    }

    expect(agent.requestAgentTurn).not.toHaveBeenCalled();

    const ownerRead = await request(app)
      .get(`/v1/conversations/${conversationId}/messages`)
      .set("Authorization", bearer(owner.accessToken));
    expect(ownerRead.status).toBe(200);
  });

  it("does not accept a user id supplied in a conversation body", async () => {
    const owner = await registerTestUser(app);
    const other = await registerTestUser(app);

    const created = await createConversation(owner.accessToken, {
      title: "Mine",
      userId: other.user.id,
      user_id: other.user.id,
    });
    expect(created.status).toBe(201);

    const otherList = await request(app)
      .get("/v1/conversations")
      .set("Authorization", bearer(other.accessToken));
    expect(otherList.body.conversations).toHaveLength(0);

    const ownerList = await request(app)
      .get("/v1/conversations")
      .set("Authorization", bearer(owner.accessToken));
    expect(ownerList.body.conversations).toHaveLength(1);
  });
});

describe("conversation validation", () => {
  it("rejects invalid identifiers and payloads", async () => {
    const user = await registerTestUser(app);

    const invalidId = await request(app)
      .get("/v1/conversations/not-a-uuid/messages")
      .set("Authorization", bearer(user.accessToken));
    expect(invalidId.status).toBe(422);

    const unknownId = await request(app)
      .get("/v1/conversations/00000000-0000-4000-8000-000000000000/messages")
      .set("Authorization", bearer(user.accessToken));
    expect(unknownId.status).toBe(404);

    const emptyMessage = await createConversation(user.accessToken);
    const invalidMessage = await addMessage(
      user.accessToken,
      emptyMessage.body.conversation.id,
      { content: "   " },
    );
    expect(invalidMessage.status).toBe(422);

    const invalidTitle = await createConversation(user.accessToken, {
      title: "",
    });
    expect(invalidTitle.status).toBe(422);
  });
});

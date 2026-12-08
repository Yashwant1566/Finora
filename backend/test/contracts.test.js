import { describe, expect, it } from "vitest";
import {
  agentTurnResponseSchema,
  createConversationRequestSchema,
  registerRequestSchema,
  sendMessageRequestSchema,
  sendMessageResponseSchema,
  toolExecutionRequestSchema,
  toolExecutionResponseSchema,
  updatePreferencesRequestSchema,
} from "@finora/contracts";
import {
  toConversationDto,
  toMessageDto,
  toUserDto,
} from "../src/utils/serializers.js";

describe("shared contracts", () => {
  it("trims and rejects empty chat messages", () => {
    expect(sendMessageRequestSchema.parse({ content: "  hi  " })).toEqual({
      content: "hi",
    });
    expect(
      sendMessageRequestSchema.safeParse({ content: "   " }).success,
    ).toBe(false);
  });

  it("strips identity fields from public conversation bodies", () => {
    expect(
      createConversationRequestSchema.parse({
        title: "Hello",
        user_id: "00000000-0000-4000-8000-000000000001",
        userId: "00000000-0000-4000-8000-000000000002",
      }),
    ).toEqual({ title: "Hello" });
  });

  it("normalizes registration emails and enforces password length", () => {
    expect(
      registerRequestSchema.parse({
        email: "  Alice@Example.COM ",
        password: "A-long-enough-password",
      }),
    ).toEqual({
      email: "alice@example.com",
      password: "A-long-enough-password",
    });

    expect(
      registerRequestSchema.safeParse({
        email: "alice@example.com",
        password: "too-short",
      }).success,
    ).toBe(false);
  });

  it("normalizes preference values and strips ownership fields", () => {
    expect(
      updatePreferencesRequestSchema.parse({
        currency: "usd",
        locale: "en-US",
        userId: "00000000-0000-4000-8000-000000000002",
      }),
    ).toEqual({ currency: "USD", locale: "en-US" });
  });

  it("rejects an AI response missing required fields", () => {
    expect(
      agentTurnResponseSchema.safeParse({ message: "hello" }).success,
    ).toBe(false);
  });

  it("accepts an agent response with usage and tool metadata", () => {
    const parsed = agentTurnResponseSchema.safeParse({
      message: "Your synthetic net worth is available.",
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
      usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
      duration_ms: 10,
    });

    expect(parsed.success).toBe(true);
  });

  it("requires an assistant message in the send-message response", () => {
    const base = {
      id: "00000000-0000-4000-8000-000000000001",
      conversationId: "00000000-0000-4000-8000-000000000002",
      role: "user",
      content: "Hello",
      metadata: null,
      createdAt: "2026-01-02T03:04:05.000Z",
    };
    const conversation = {
      id: "00000000-0000-4000-8000-000000000002",
      title: "Hello",
      status: "active",
      createdAt: "2026-01-02T03:04:05.000Z",
      updatedAt: "2026-01-02T03:04:05.000Z",
    };

    expect(
      sendMessageResponseSchema.safeParse({
        conversation,
        message: base,
        assistantMessage: { ...base, role: "assistant" },
      }).success,
    ).toBe(true);
    expect(
      sendMessageResponseSchema.safeParse({ conversation, message: base })
        .success,
    ).toBe(false);
  });

  it("validates tool execution requests and rejects injected identity", () => {
    const request = {
      tool_name: "get_financial_overview",
      arguments: {},
      conversation_id: "00000000-0000-4000-8000-000000000002",
      turn_id: "00000000-0000-4000-8000-000000000003",
    };

    expect(toolExecutionRequestSchema.safeParse(request).success).toBe(true);
    expect(
      toolExecutionRequestSchema.safeParse({
        ...request,
        user_id: "00000000-0000-4000-8000-000000000009",
      }).success,
    ).toBe(false);
    expect(
      toolExecutionRequestSchema.safeParse({
        ...request,
        arguments: { note: "x".repeat(9000) },
      }).success,
    ).toBe(false);
  });

  it("validates structured tool execution responses", () => {
    const response = {
      status: "success",
      tool_name: "get_expense_summary",
      result: { total_spending: 1000, data_source: "synthetic_demo" },
      error: null,
      metadata: {
        duration_ms: 4,
        executed_at: "2026-01-02T03:04:05.000Z",
        tool_version: "1.0.0",
        data_source: "synthetic_demo",
      },
    };

    expect(toolExecutionResponseSchema.safeParse(response).success).toBe(true);
    expect(
      toolExecutionResponseSchema.safeParse({
        ...response,
        status: "not_a_status",
      }).success,
    ).toBe(false);
  });
});

describe("serializers", () => {
  it("normalizes timestamps to ISO strings", () => {
    const conversation = toConversationDto({
      id: "00000000-0000-4000-8000-000000000001",
      title: "Hello",
      status: "active",
      createdAt: new Date("2026-01-02T03:04:05.000Z"),
      updatedAt: new Date("2026-01-02T03:04:05.000Z"),
    });
    expect(conversation.createdAt).toBe("2026-01-02T03:04:05.000Z");
    expect(conversation.status).toBe("active");

    const message = toMessageDto({
      id: "00000000-0000-4000-8000-000000000002",
      conversationId: "00000000-0000-4000-8000-000000000001",
      role: "assistant",
      content: "Hello",
      metadata: null,
      createdAt: new Date("2026-01-02T03:04:05.000Z"),
    });
    expect(message.role).toBe("assistant");
  });

  it("never serializes password hashes", () => {
    const user = toUserDto({
      id: "00000000-0000-4000-8000-000000000001",
      email: "alice@example.com",
      displayName: "Alice",
      status: "active",
      passwordHash: "$argon2id$secret",
      createdAt: new Date("2026-01-02T03:04:05.000Z"),
      updatedAt: new Date("2026-01-02T03:04:05.000Z"),
    });

    expect(user).toMatchObject({
      email: "alice@example.com",
      status: "active",
    });
    expect(user).not.toHaveProperty("passwordHash");
  });
});

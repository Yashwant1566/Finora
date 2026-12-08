import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  ToolApproval,
  ToolExecution,
} from "../src/db/models/index.js";
import {
  registerToolDefinition,
  unregisterToolDefinition,
} from "../src/modules/tools/tool.registry.js";
import { grantToolApproval } from "../src/modules/tools/tool-approval.service.js";
import { useTestDatabase } from "./helpers/db.js";
import { bearer, registerTestUser } from "./helpers/auth.js";

const app = createApp();
useTestDatabase();

const SERVICE_TOKEN = "test-internal-token-that-is-long-enough";
const temporaryTools = [];

function internalHeaders(user, { scopes = "financial:read", token = SERVICE_TOKEN } = {}) {
  return {
    "x-internal-service-token": token,
    "x-finora-user-id": user.user.id,
    "x-finora-scopes": scopes,
  };
}

function executeTool(headers, body) {
  return request(app)
    .post("/internal/v1/tools/execute")
    .set(headers)
    .send(body);
}

async function createOwnedConversation(user) {
  const response = await request(app)
    .post("/v1/conversations")
    .set("Authorization", bearer(user.accessToken))
    .send({ title: "Tool gateway test" });
  expect(response.status).toBe(201);
  return response.body.conversation.id;
}

function executionBody(conversationId, overrides = {}) {
  return {
    tool_name: "get_financial_overview",
    arguments: {},
    conversation_id: conversationId,
    turn_id: randomUUID(),
    ...overrides,
  };
}

afterEach(() => {
  while (temporaryTools.length > 0) {
    unregisterToolDefinition(temporaryTools.pop());
  }
});

describe("internal tool gateway authentication", () => {
  it("rejects a missing or incorrect service token", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);
    const body = executionBody(conversationId);

    const missing = await request(app)
      .post("/internal/v1/tools/execute")
      .send(body);
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe("INTERNAL_AUTH_FAILED");

    const wrong = await executeTool(
      internalHeaders(user, { token: "wrong-token-that-is-long-enough-xx" }),
      body,
    );
    expect(wrong.status).toBe(401);
  });

  it("rejects a caller without the financial read scope", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);

    const response = await executeTool(
      internalHeaders(user, { scopes: "" }),
      executionBody(conversationId),
    );

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("INTERNAL_SCOPE_DENIED");
  });

  it("rejects an unknown internal user", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);

    const response = await request(app)
      .post("/internal/v1/tools/execute")
      .set({
        "x-internal-service-token": SERVICE_TOKEN,
        "x-finora-user-id": randomUUID(),
        "x-finora-scopes": "financial:read",
      })
      .send(executionBody(conversationId));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("INTERNAL_USER_NOT_FOUND");
  });
});

describe("internal tool gateway authorization", () => {
  it("rejects an unknown tool name", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);

    const response = await executeTool(
      internalHeaders(user),
      executionBody(conversationId, { tool_name: "delete_everything" }),
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("TOOL_NOT_FOUND");
  });

  it("rejects a conversation owned by another user", async () => {
    const owner = await registerTestUser(app);
    const intruder = await registerTestUser(app);
    const conversationId = await createOwnedConversation(owner);

    const response = await executeTool(
      internalHeaders(intruder),
      executionBody(conversationId),
    );

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("TOOL_CONTEXT_NOT_FOUND");

    const stored = await ToolExecution.count();
    expect(stored).toBe(0);
  });

  it("ignores a user id supplied in the request body", async () => {
    const owner = await registerTestUser(app);
    const intruder = await registerTestUser(app);
    const conversationId = await createOwnedConversation(owner);

    const response = await executeTool(
      internalHeaders(intruder),
      {
        ...executionBody(conversationId),
        user_id: owner.user.id,
      },
    );

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("rejects invalid tool arguments", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);

    const response = await executeTool(
      internalHeaders(user),
      executionBody(conversationId, {
        tool_name: "get_expense_summary",
        arguments: { period: "not_a_period" },
      }),
    );

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe("TOOL_ARGUMENT_INVALID");

    const stored = await ToolExecution.findOne();
    expect(stored.status).toBe("error");
    expect(stored.errorCode).toBe("TOOL_ARGUMENT_INVALID");
  });
});

describe("internal tool gateway demo and imported tools", () => {
  it("executes the financial overview tool with synthetic data when nothing is imported", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);

    const response = await executeTool(
      internalHeaders(user),
      executionBody(conversationId),
    );

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("success");
    expect(response.body.result.data_source).toBe("synthetic_demo");
    expect(response.body.result.synthetic).toBe(true);
    expect(response.body.result.overview.net_worth).toBeGreaterThan(0);
    expect(response.body.metadata.tool_version).toBe("2.0.0");
    expect(response.body.metadata.data_source).toBe("synthetic_demo");

    const stored = await ToolExecution.findOne();
    expect(stored.userId).toBe(user.user.id);
    expect(stored.conversationId).toBe(conversationId);
    expect(stored.toolName).toBe("get_financial_overview");
    expect(stored.status).toBe("success");
  });

  it("executes the expense summary, category breakdown, and comparison tools", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);

    const expense = await executeTool(
      internalHeaders(user),
      executionBody(conversationId, {
        tool_name: "get_expense_summary",
        arguments: { period: "last_month" },
      }),
    );
    expect(expense.status).toBe(200);
    expect(expense.body.result.period).toBe("last_month");
    expect(expense.body.result.total_spending).toBeGreaterThan(0);

    const categories = await executeTool(
      internalHeaders(user),
      executionBody(conversationId, {
        tool_name: "get_category_breakdown",
        arguments: { period: "current_month", limit: 3 },
      }),
    );
    expect(categories.status).toBe(200);
    expect(categories.body.result.categories).toHaveLength(3);
    expect(categories.body.result.categories[0].share_percent).toBeGreaterThan(0);

    const comparison = await executeTool(
      internalHeaders(user),
      executionBody(conversationId, {
        tool_name: "compare_spending_periods",
        arguments: { period_a: "current_month", period_b: "last_month" },
      }),
    );
    expect(comparison.status).toBe(200);
    expect(comparison.body.result.period_a.period).toBe("current_month");
    expect(comparison.body.result.period_b.period).toBe("last_month");
    expect(comparison.body.result.by_category.length).toBeGreaterThan(0);

    expect(await ToolExecution.count()).toBe(3);
  });

  it("returns deterministic data for the same user and period", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);

    const first = await executeTool(
      internalHeaders(user),
      executionBody(conversationId, { tool_name: "get_expense_summary" }),
    );
    const second = await executeTool(
      internalHeaders(user),
      executionBody(conversationId, { tool_name: "get_expense_summary" }),
    );

    expect(first.body.result.total_spending).toBe(second.body.result.total_spending);
  });
});

describe("internal tool gateway approvals", () => {
  it("requires approval, executes after a grant, and consumes the approval", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);
    const body = executionBody(conversationId, {
      tool_name: "demo_approval_probe",
      arguments: { note: "dry run" },
    });

    const pending = await executeTool(internalHeaders(user), body);
    expect(pending.status).toBe(200);
    expect(pending.body.status).toBe("approval_required");
    expect(pending.body.approval.status).toBe("pending");

    const approvalId = pending.body.approval.id;
    const grant = await grantToolApproval({
      approvalId,
      userId: user.user.id,
    });
    expect(grant.status).toBe("approved");

    const executed = await executeTool(internalHeaders(user), {
      ...body,
      approval_id: approvalId,
    });
    expect(executed.status).toBe(200);
    expect(executed.body.status).toBe("success");
    expect(executed.body.result.dry_run).toBe(true);

    const reused = await executeTool(internalHeaders(user), {
      ...body,
      approval_id: approvalId,
    });
    expect(reused.status).toBe(403);
    expect(reused.body.error.code).toBe("APPROVAL_INVALID");

    const storedApproval = await ToolApproval.findByPk(approvalId);
    expect(storedApproval.status).toBe("consumed");
  });

  it("does not accept another user's approval", async () => {
    const owner = await registerTestUser(app);
    const intruder = await registerTestUser(app);
    const ownerConversation = await createOwnedConversation(owner);
    const intruderConversation = await createOwnedConversation(intruder);

    const pending = await executeTool(
      internalHeaders(owner),
      executionBody(ownerConversation, { tool_name: "demo_approval_probe" }),
    );
    const approvalId = pending.body.approval.id;
    await grantToolApproval({ approvalId, userId: owner.user.id });

    const response = await executeTool(
      internalHeaders(intruder),
      executionBody(intruderConversation, {
        tool_name: "demo_approval_probe",
        approval_id: approvalId,
      }),
    );

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("APPROVAL_INVALID");
  });

  it("does not execute an approval-required tool without approval", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);

    const response = await executeTool(
      internalHeaders(user),
      executionBody(conversationId, { tool_name: "demo_approval_probe" }),
    );

    expect(response.body.status).toBe("approval_required");
    expect(response.body.result).toBeNull();

    const stored = await ToolExecution.findOne();
    expect(stored.status).toBe("approval_required");
  });
});

describe("internal tool gateway failures and audit", () => {
  it("returns a structured error when a tool throws", async () => {
    const name = `test_failing_${randomUUID().slice(0, 8)}`;
    registerToolDefinition({
      name,
      description: "Test-only failing tool.",
      version: "1.0.0",
      kind: "read",
      requiredScopes: ["financial:read"],
      argsSchema: { safeParse: () => ({ success: true, data: {} }) },
      async execute() {
        throw new Error("synthetic failure");
      },
    });
    temporaryTools.push(name);

    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);

    const response = await executeTool(
      internalHeaders(user),
      executionBody(conversationId, { tool_name: name }),
    );

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("error");
    expect(response.body.error.code).toBe("TOOL_EXECUTION_FAILED");
    expect(JSON.stringify(response.body)).not.toContain("synthetic failure");

    const stored = await ToolExecution.findOne();
    expect(stored.status).toBe("error");
    expect(stored.errorCode).toBe("TOOL_EXECUTION_FAILED");
  });

  it("records request metadata without message content", async () => {
    const user = await registerTestUser(app);
    const conversationId = await createOwnedConversation(user);

    const response = await executeTool(
      {
        ...internalHeaders(user),
        "x-request-id": "req-tool-audit-1",
      },
      executionBody(conversationId),
    );

    expect(response.status).toBe(200);
    const stored = await ToolExecution.findOne();
    expect(stored.requestId).toBe("req-tool-audit-1");
    expect(stored.turnId).toBeTruthy();
    expect(JSON.stringify(stored.get())).not.toContain("synthetic checking");
  });
});

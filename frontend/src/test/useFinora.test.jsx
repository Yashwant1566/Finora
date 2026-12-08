import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useFinora } from "../hooks/useFinora.js";
import { ApiError, refreshSession } from "../lib/api.js";

const api = vi.hoisted(() => ({
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  getConversations: vi.fn(),
  createConversation: vi.fn(),
  getMessages: vi.fn(),
  addMessage: vi.fn(),
  deleteConversation: vi.fn(),
  getFinancialContext: vi.fn(),
  getFinancialInsights: vi.fn(),
  getRecurringPayments: vi.fn(),
  getBudgets: vi.fn(),
  getSavingsGoals: vi.fn(),
  getFinancialCategories: vi.fn(),
  getFinancialTransactions: vi.fn(),
  getToolApprovals: vi.fn(),
  correctTransactionCategory: vi.fn(),
  approveToolApproval: vi.fn(),
  rejectToolApproval: vi.fn(),
}));

vi.mock("../lib/api.js", () => ({
  ApiError: class ApiError extends Error {
    constructor(message, { status = 0, code = "REQUEST_FAILED" } = {}) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.code = code;
    }
  },
  api,
  refreshSession: vi.fn(),
}));

function conversation(overrides = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000002",
    title: "New conversation",
    status: "active",
    createdAt: "2026-12-04T00:00:00.000Z",
    updatedAt: "2026-12-04T00:00:00.000Z",
    ...overrides,
  };
}

function message(role, content, metadata = null) {
  return {
    id: `message-${role}-${content.length}`,
    conversationId: conversation().id,
    role,
    content,
    metadata,
    createdAt: "2026-12-04T00:00:00.000Z",
  };
}

function Harness() {
  const finora = useFinora();

  return (
    <div>
      <div data-testid="status">{finora.status}</div>
      <div data-testid="messages">
        {finora.messages
          .map((item) => `${item.role}:${item.content}`)
          .join("|")}
      </div>
      <div data-testid="error">{finora.chatError ?? ""}</div>
      <div data-testid="financial-error">{finora.financialError ?? ""}</div>
      <div data-testid="financial-notice">{finora.financialNotice ?? ""}</div>
      <div data-testid="financial-loading">
        {finora.financialLoading ? "loading" : "idle"}
      </div>
      <div data-testid="financial-context">
        {finora.financialContext?.period_label ?? ""}
      </div>
      <div data-testid="financial-goals">
        {finora.financialGoals.map((goal) => goal.name).join("|")}
      </div>
      <div data-testid="financial-budgets">
        {finora.financialBudgets.map((budget) => budget.id).join("|")}
      </div>
      <div data-testid="financial-transactions">
        {finora.financialTransactions.map((item) => item.id).join("|")}
      </div>
      <div data-testid="pending">
        {finora.pendingApprovals.map((approval) => approval.id).join("|")}
      </div>
      <button type="button" onClick={() => finora.sendMessage("Hello")}>
        send
      </button>
      <button type="button" onClick={() => finora.loadFinancialContext()}>
        load financial
      </button>
      <button
        type="button"
        onClick={() => finora.correctFinancialTransaction("tx-1", "cat-food")}
      >
        correct category
      </button>
      <button
        type="button"
        onClick={() => finora.decideFinancialApproval("approval-1", "approve")}
      >
        approve action
      </button>
      <button
        type="button"
        onClick={() => finora.decideFinancialApproval("approval-1", "reject")}
      >
        reject action
      </button>
    </div>
  );
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  refreshSession.mockReset();
  refreshSession.mockResolvedValue({ user: { id: "user-1" } });
  api.getConversations.mockResolvedValue({ conversations: [] });
  api.getFinancialContext.mockResolvedValue({
    period_label: "December 2026",
    data_source: "imported_statements",
    overview: { monthly_income: 50000 },
    categories: [],
  });
  api.getFinancialInsights.mockResolvedValue({ insights: [] });
  api.getRecurringPayments.mockResolvedValue({
    recurring_payments: [],
    summary: null,
  });
  api.getBudgets.mockResolvedValue({ budgets: [] });
  api.getSavingsGoals.mockResolvedValue({ goals: [] });
  api.getFinancialCategories.mockResolvedValue({ categories: [] });
  api.getFinancialTransactions.mockResolvedValue({ transactions: [] });
  api.getToolApprovals.mockResolvedValue({ approvals: [] });
});

describe("useFinora sendMessage", () => {
  it("appends the persisted user message and the agent reply", async () => {
    const activeConversation = conversation();
    const userMessage = message("user", "Hello");
    const assistantMessage = message("assistant", "Hi there", {
      agent: {
        provider: "stub",
        iterations: 2,
        tools: [
          {
            callId: "call-1",
            toolName: "get_financial_overview",
            status: "success",
            durationMs: 3,
          },
        ],
      },
    });

    api.createConversation.mockResolvedValue({
      conversation: activeConversation,
    });
    api.addMessage.mockResolvedValue({
      conversation: { ...activeConversation, title: "Hello" },
      message: userMessage,
      assistantMessage,
    });

    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("ready"));

    fireEvent.click(screen.getByRole("button", { name: "send" }));

    await waitFor(() =>
      expect(screen.getByTestId("messages")).toHaveTextContent(
        "user:Hello|assistant:Hi there",
      ),
    );
    expect(api.addMessage).toHaveBeenCalledWith(
      activeConversation.id,
      "Hello",
    );
  });

  it("resyncs persisted history when the agent turn fails", async () => {
    const activeConversation = conversation({ title: "Existing" });
    api.getConversations.mockResolvedValue({
      conversations: [activeConversation],
    });
    api.getMessages
      .mockResolvedValueOnce({ messages: [] })
      .mockResolvedValueOnce({ messages: [message("user", "Hello")] });
    api.addMessage.mockRejectedValue(
      new ApiError("The financial agent is temporarily unavailable.", {
        status: 502,
        code: "AGENT_UNAVAILABLE",
      }),
    );

    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("ready"));

    fireEvent.click(screen.getByRole("button", { name: "send" }));

    await waitFor(() =>
      expect(screen.getByTestId("error")).toHaveTextContent(
        "temporarily unavailable",
      ),
    );
    expect(screen.getByTestId("messages")).toHaveTextContent("user:Hello");
    expect(api.getMessages).toHaveBeenCalledTimes(2);
  });
});

describe("useFinora financial context", () => {
  it("loads the financial picture and approval queue in one refresh", async () => {
    api.getFinancialContext.mockResolvedValue({
      period_label: "December 2026",
      data_source: "imported_statements",
      overview: { monthly_income: 50000 },
      categories: [{ slug: "dining", amount: 850 }],
    });
    api.getFinancialInsights.mockResolvedValue({
      insights: [{ id: "insight-1", title: "Dining is up" }],
    });
    api.getRecurringPayments.mockResolvedValue({
      recurring_payments: [{ merchant_key: "netflix" }],
      summary: { active_count: 1 },
    });
    api.getBudgets.mockResolvedValue({
      budgets: [{ id: "budget-1", name: "Monthly plan" }],
    });
    api.getSavingsGoals.mockResolvedValue({
      goals: [{ id: "goal-1", name: "Emergency fund" }],
    });
    api.getFinancialCategories.mockResolvedValue({
      categories: [{ id: "cat-1", name: "Food" }],
    });
    api.getFinancialTransactions.mockResolvedValue({
      transactions: [{ id: "tx-1" }],
    });
    api.getToolApprovals.mockResolvedValue({
      approvals: [{ id: "approval-1" }],
    });

    render(<Harness />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("ready"),
    );

    fireEvent.click(screen.getByRole("button", { name: "load financial" }));

    await waitFor(() =>
      expect(screen.getByTestId("financial-context")).toHaveTextContent(
        "December 2026",
      ),
    );
    expect(screen.getByTestId("financial-goals")).toHaveTextContent(
      "Emergency fund",
    );
    expect(screen.getByTestId("financial-budgets")).toHaveTextContent(
      "budget-1",
    );
    expect(screen.getByTestId("financial-transactions")).toHaveTextContent(
      "tx-1",
    );
    expect(screen.getByTestId("pending")).toHaveTextContent("approval-1");
    expect(api.getFinancialTransactions).toHaveBeenCalledWith({
      period: "last_30_days",
      limit: 8,
    });
    expect(screen.getByTestId("financial-loading")).toHaveTextContent("idle");
  });

  it("saves a category correction against the transaction and refreshes", async () => {
    api.correctTransactionCategory.mockResolvedValue({
      category: { name: "Groceries" },
    });

    render(<Harness />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("ready"),
    );
    fireEvent.click(screen.getByRole("button", { name: "load financial" }));
    await waitFor(() =>
      expect(api.getFinancialContext).toHaveBeenCalledTimes(1),
    );

    fireEvent.click(screen.getByRole("button", { name: "correct category" }));

    await waitFor(() =>
      expect(screen.getByTestId("financial-notice")).toHaveTextContent(
        "Category updated to Groceries",
      ),
    );
    expect(api.correctTransactionCategory).toHaveBeenCalledWith("tx-1", {
      categoryId: "cat-food",
      confirmed: true,
    });
    expect(api.getFinancialContext).toHaveBeenCalledTimes(2);
  });

  it("executes an approved action and appends its confirmation to the active conversation", async () => {
    const activeConversation = conversation();
    const approvalMessage = {
      ...message("assistant", "Your December budget is ready."),
      conversationId: activeConversation.id,
    };

    api.getConversations.mockResolvedValue({
      conversations: [activeConversation],
    });
    api.getMessages.mockResolvedValue({ messages: [] });
    api.getToolApprovals
      .mockResolvedValueOnce({
        approvals: [
          { id: "approval-1", conversationId: activeConversation.id },
        ],
      })
      .mockResolvedValue({ approvals: [] });
    api.approveToolApproval.mockResolvedValue({
      approval: { id: "approval-1", status: "consumed" },
      message: approvalMessage,
    });

    render(<Harness />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("ready"),
    );
    fireEvent.click(screen.getByRole("button", { name: "load financial" }));
    await waitFor(() =>
      expect(screen.getByTestId("pending")).toHaveTextContent("approval-1"),
    );

    fireEvent.click(screen.getByRole("button", { name: "approve action" }));

    await waitFor(() =>
      expect(api.approveToolApproval).toHaveBeenCalledWith("approval-1"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("pending")).toBeEmptyDOMElement(),
    );
    expect(screen.getByTestId("messages")).toHaveTextContent(
      "assistant:Your December budget is ready.",
    );
    expect(screen.getByTestId("financial-notice")).toHaveTextContent(
      "Approved action completed",
    );
    expect(api.rejectToolApproval).not.toHaveBeenCalled();
  });

  it("rejects without refreshing the financial picture", async () => {
    api.rejectToolApproval.mockResolvedValue({
      approval: { id: "approval-1", status: "rejected" },
    });
    api.getToolApprovals.mockResolvedValue({
      approvals: [{ id: "approval-1" }],
    });

    render(<Harness />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("ready"),
    );
    fireEvent.click(screen.getByRole("button", { name: "load financial" }));
    await waitFor(() =>
      expect(screen.getByTestId("pending")).toHaveTextContent("approval-1"),
    );

    fireEvent.click(screen.getByRole("button", { name: "reject action" }));

    await waitFor(() =>
      expect(api.rejectToolApproval).toHaveBeenCalledWith("approval-1"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("pending")).toBeEmptyDOMElement(),
    );
    expect(screen.getByTestId("financial-notice")).toHaveTextContent(
      "Action rejected",
    );
    expect(api.approveToolApproval).not.toHaveBeenCalled();
    expect(api.getFinancialContext).toHaveBeenCalledTimes(1);
  });

  it("drops an approval that is no longer pending and explains why", async () => {
    api.getToolApprovals.mockResolvedValue({
      approvals: [{ id: "approval-1" }],
    });
    api.approveToolApproval.mockRejectedValue(
      new ApiError("This approval expired before it was confirmed.", {
        status: 409,
        code: "APPROVAL_EXPIRED",
      }),
    );

    render(<Harness />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("ready"),
    );
    fireEvent.click(screen.getByRole("button", { name: "load financial" }));
    await waitFor(() =>
      expect(screen.getByTestId("pending")).toHaveTextContent("approval-1"),
    );

    fireEvent.click(screen.getByRole("button", { name: "approve action" }));

    await waitFor(() =>
      expect(screen.getByTestId("pending")).toBeEmptyDOMElement(),
    );
    expect(screen.getByTestId("financial-notice")).toHaveTextContent(
      "expired before it was confirmed",
    );
    expect(screen.getByTestId("financial-error")).toBeEmptyDOMElement();
  });

  it("signs out when the financial API rejects the session", async () => {
    api.getFinancialContext.mockRejectedValue(
      new ApiError("Your session has expired.", {
        status: 401,
        code: "UNAUTHENTICATED",
      }),
    );

    render(<Harness />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("ready"),
    );
    fireEvent.click(screen.getByRole("button", { name: "load financial" }));

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent(
        "unauthenticated",
      ),
    );
  });

  it("shows a financial error for a non-auth failure", async () => {
    api.getFinancialInsights.mockRejectedValue(
      new ApiError("Financial insights are unavailable.", {
        status: 503,
        code: "INSIGHTS_UNAVAILABLE",
      }),
    );

    render(<Harness />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("ready"),
    );
    fireEvent.click(screen.getByRole("button", { name: "load financial" }));

    await waitFor(() =>
      expect(screen.getByTestId("financial-error")).toHaveTextContent(
        "Financial insights are unavailable.",
      ),
    );
  });
});

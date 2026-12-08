import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import FinancialPanel from "../components/financial/FinancialPanel.jsx";

const context = {
  period_label: "December 2026",
  data_source: "imported_statements",
  data_state: { transaction_count: 18 },
  overview: {
    monthly_income: 120000,
    monthly_spending: 48000,
    savings_rate_percent: 60,
    monthly_savings: 72000,
    investments: 10000,
    refunds: 1500,
  },
  categories: [
    { slug: "housing", name: "Housing & Rent", amount: 30000 },
    { slug: "groceries", name: "Groceries", amount: 12000 },
  ],
};

const insights = {
  insights: [
    {
      id: "insight-1",
      type: "pattern",
      severity: "warning",
      title: "Dining is up 32%",
      detail: "You spent more on dining than last month.",
    },
    {
      id: "insight-2",
      type: "recommendation",
      severity: "info",
      title: "Trim subscriptions",
      detail: "Review recurring subscriptions you no longer use.",
    },
  ],
};

const recurring = {
  summary: {
    active_count: 5,
    committed_monthly_total: 1299,
    subscription_monthly_total: 1299,
    emi_monthly_total: 0,
    bill_monthly_total: 0,
  },
  recurring_payments: [
    {
      direction: "debit",
      merchant_key: "netflix",
      merchant_name: "Netflix",
      cadence: "monthly",
      typical_amount: 649,
    },
  ],
};

const budgets = [
  {
    id: "budget-1",
    name: "December plan",
    month: "2026-12-01",
    total_limit: 60000,
    actual_spending: 48000,
    utilization_percent: 80,
    remaining: 12000,
    status: "approaching",
    alerts: [
      {
        category_slug: "dining",
        severity: "approaching",
        message: "Dining is at 85% of its limit.",
      },
    ],
  },
];

const goals = [
  {
    id: "goal-1",
    name: "Emergency fund",
    progress_percent: 40,
    current_amount: 40000,
    target_amount: 100000,
    target_date: "2026-12-31",
    pace_status: "behind",
    required_monthly_to_meet_target: 60000,
  },
];

const categories = [
  { id: "cat-food", name: "Food" },
  { id: "cat-groceries", name: "Groceries" },
];

const transactions = [
  {
    id: "tx-1",
    description: "Swiggy Order",
    direction: "debit",
    amount: 450,
    transaction_date: "2026-12-02",
    category: { id: "cat-food", name: "Food" },
  },
];

const approvals = [
  {
    id: "approval-1",
    tool_label: "Create monthly budget",
    arguments_summary: "December 2026 · total ₹60,000",
    expires_at: "2026-12-05T10:00:00.000Z",
  },
];

function renderPanel(overrides = {}) {
  return render(
    <FinancialPanel
      context={context}
      insights={insights}
      recurring={recurring}
      budgets={budgets}
      goals={goals}
      categories={categories}
      transactions={transactions}
      approvals={approvals}
      onRefresh={vi.fn()}
      onClose={vi.fn()}
      onApprove={vi.fn()}
      onReject={vi.fn()}
      onCorrectCategory={vi.fn()}
      onDismissError={vi.fn()}
      onDismissNotice={vi.fn()}
      {...overrides}
    />,
  );
}

describe("FinancialPanel", () => {
  it("renders the backend-derived financial picture", () => {
    renderPanel();

    expect(
      screen.getByRole("complementary", { name: "Financial context" }),
    ).toBeInTheDocument();
    expect(screen.getByText("December 2026")).toBeInTheDocument();
    expect(screen.getByText("Income")).toBeInTheDocument();
    expect(screen.getByText("Net spending")).toBeInTheDocument();
    expect(screen.getByText("Savings rate")).toBeInTheDocument();
    expect(screen.getByText("Investments")).toBeInTheDocument();
    expect(screen.getByText("Dining is up 32%")).toBeInTheDocument();
    expect(screen.getByText("Detected pattern")).toBeInTheDocument();
    expect(screen.getByText("Trim subscriptions")).toBeInTheDocument();
    expect(screen.getByText("Suggestion")).toBeInTheDocument();
    expect(screen.getByText("December plan")).toBeInTheDocument();
    expect(
      screen.getByText("Dining is at 85% of its limit."),
    ).toBeInTheDocument();
    expect(screen.getByText("Emergency fund")).toBeInTheDocument();
    expect(screen.getByText(/Needs about/)).toBeInTheDocument();
    expect(screen.getByText("Recurring commitments")).toBeInTheDocument();
    expect(screen.getByText(/Netflix/)).toBeInTheDocument();
    expect(screen.getByText("Top categories")).toBeInTheDocument();
    expect(screen.getByText("Housing & Rent")).toBeInTheDocument();
    expect(screen.getByText("Recent transactions")).toBeInTheDocument();
    expect(screen.getByText("Swiggy Order")).toBeInTheDocument();
  });

  it("approves and rejects only the selected approval", () => {
    const onApprove = vi.fn();
    const onReject = vi.fn();
    renderPanel({ onApprove, onReject });

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(onApprove).toHaveBeenCalledWith("approval-1");

    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onReject).toHaveBeenCalledWith("approval-1");
  });

  it("sends a manual category correction", () => {
    const onCorrectCategory = vi.fn();
    renderPanel({ onCorrectCategory });

    fireEvent.change(
      screen.getByRole("combobox", { name: "Category for Swiggy Order" }),
      { target: { value: "cat-groceries" } },
    );

    expect(onCorrectCategory).toHaveBeenCalledWith("tx-1", "cat-groceries");
  });

  it("shows and dismisses errors and notices", () => {
    const onRefresh = vi.fn();
    const onDismissError = vi.fn();
    const onDismissNotice = vi.fn();
    renderPanel({
      error: "Financial insights are unavailable.",
      notice: "Approved action completed.",
      onRefresh,
      onDismissError,
      onDismissNotice,
    });

    const alert = screen.getByRole("alert");
    expect(
      within(alert).getByText("Financial insights are unavailable."),
    ).toBeInTheDocument();

    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(onRefresh).toHaveBeenCalled();

    fireEvent.click(within(alert).getByRole("button", { name: "Dismiss" }));
    expect(onDismissError).toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss financial notice" }),
    );
    expect(onDismissNotice).toHaveBeenCalled();
  });

  it("explains when there is no confirmed statement data", () => {
    renderPanel({
      context: { data_source: "none" },
      insights: null,
      recurring: null,
      budgets: [],
      goals: [],
      categories: [],
      transactions: [],
      approvals: [],
    });

    expect(
      screen.getByText("No confirmed statement data yet"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Financial context will appear here"),
    ).not.toBeInTheDocument();
  });

  it("shows an empty state before any financial activity exists", () => {
    renderPanel({
      context: null,
      insights: null,
      recurring: null,
      budgets: [],
      goals: [],
      categories: [],
      transactions: [],
      approvals: [],
    });

    expect(
      screen.getByText("Financial context will appear here"),
    ).toBeInTheDocument();
  });

  it("shows a loading state while the snapshot is being fetched", () => {
    renderPanel({
      context: null,
      insights: null,
      recurring: null,
      budgets: [],
      goals: [],
      categories: [],
      transactions: [],
      approvals: [],
      loading: true,
    });

    expect(
      screen.getByText("Loading your financial context…"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Financial context will appear here"),
    ).not.toBeInTheDocument();
  });

  it("closes and refreshes from the panel header", () => {
    const onClose = vi.fn();
    const onRefresh = vi.fn();
    renderPanel({ onClose, onRefresh });

    fireEvent.click(
      screen.getByRole("button", { name: "Close financial context" }),
    );
    expect(onClose).toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "Refresh financial context" }),
    );
    expect(onRefresh).toHaveBeenCalled();
  });

  it("disables approval buttons while a decision is in flight", () => {
    renderPanel({ approvalBusyId: "approval-1" });

    expect(screen.getByRole("button", { name: "Working…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
  });
});

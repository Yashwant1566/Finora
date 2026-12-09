from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from ....clients.backend_tools import ToolGateway
from ....financial.engine import FinancialReads
from ..base import Tool, ToolContext
from ..database import DatabaseReadTool
from ..gateway import GatewayTool

SpendingPeriod = Annotated[
    str,
    StringConstraints(
        pattern=(
            r"^(?:current_month|last_month|last_30_days|last_3_months|last_6_months|"
            r"last_12_months|current_year|last_year|\d{4}-(?:0[1-9]|1[0-2])|\d{4})$"
        )
    ),
]

BudgetMonth = Annotated[
    str,
    StringConstraints(pattern=r"^\d{4}-(?:0[1-9]|1[0-2])(?:-\d{2})?$"),
]

IsoDate = Annotated[
    str,
    StringConstraints(pattern=r"^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$"),
]

Identifier = Annotated[str, Field(min_length=36, max_length=36)]
MONEY_LIMIT = 1_000_000_000_000


class EmptyArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PeriodArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    period: SpendingPeriod = "current_month"


class CategoryBreakdownArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    period: SpendingPeriod = "current_month"
    limit: int = Field(default=5, ge=1, le=10)


class ComparePeriodsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    period_a: SpendingPeriod = "current_month"
    period_b: SpendingPeriod = "last_month"

    @model_validator(mode="after")
    def require_distinct_periods(self) -> "ComparePeriodsArgs":
        if self.period_a == self.period_b:
            raise ValueError("period_a and period_b must be different")
        return self


class RecurringPaymentsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lookback_months: int = Field(default=6, ge=2, le=12)
    include_income: bool = True


class BudgetStatusArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    month: BudgetMonth | None = None
    budget_id: Identifier | None = None


class SearchTransactionsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str | None = Field(default=None, min_length=1, max_length=120)
    start_date: IsoDate | None = None
    end_date: IsoDate | None = None
    direction: Literal["credit", "debit"] | None = None
    financial_role: Literal["income", "expense", "transfer", "investment", "refund"] | None = None
    min_amount: float | None = Field(default=None, ge=0, le=MONEY_LIMIT)
    max_amount: float | None = Field(default=None, ge=0, le=MONEY_LIMIT)
    sort: Literal["date_desc", "date_asc", "amount_desc", "amount_asc"] = "date_desc"
    limit: int = Field(default=20, ge=1, le=50)
    offset: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def require_consistent_ranges(self) -> "SearchTransactionsArgs":
        if (
            self.start_date is not None
            and self.end_date is not None
            and self.start_date > self.end_date
        ):
            raise ValueError("start_date must be on or before end_date")
        if (
            self.min_amount is not None
            and self.max_amount is not None
            and self.min_amount > self.max_amount
        ):
            raise ValueError("min_amount must be less than or equal to max_amount")
        return self


class BudgetCategoryInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category_slug: str = Field(min_length=1, max_length=60)
    limit_amount: float = Field(ge=0, le=MONEY_LIMIT)


class CreateBudgetArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    month: BudgetMonth
    name: str | None = Field(default=None, min_length=1, max_length=120)
    total_limit: float | None = Field(default=None, ge=0, le=MONEY_LIMIT)
    notes: str | None = Field(default=None, max_length=2000)
    categories: list[BudgetCategoryInput] = Field(min_length=1, max_length=40)


class UpdateBudgetArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    budget_id: Identifier
    name: str | None = Field(default=None, min_length=1, max_length=120)
    total_limit: float | None = Field(default=None, ge=0, le=MONEY_LIMIT)
    notes: str | None = Field(default=None, max_length=2000)
    status: Literal["active", "archived"] | None = None
    categories: list[BudgetCategoryInput] | None = Field(default=None, min_length=1, max_length=40)

    @model_validator(mode="after")
    def require_a_change(self) -> "UpdateBudgetArgs":
        fields = (self.name, self.total_limit, self.notes, self.status, self.categories)
        if all(value is None for value in fields):
            raise ValueError("At least one budget field must be supplied")
        return self


class CreateSavingsGoalArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    target_amount: float = Field(gt=0, le=MONEY_LIMIT)
    current_amount: float | None = Field(default=None, ge=0, le=MONEY_LIMIT)
    target_date: IsoDate | None = None
    monthly_contribution: float | None = Field(default=None, ge=0, le=MONEY_LIMIT)
    notes: str | None = Field(default=None, max_length=2000)


class UpdateSavingsGoalArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goal_id: Identifier
    name: str | None = Field(default=None, min_length=1, max_length=120)
    target_amount: float | None = Field(default=None, gt=0, le=MONEY_LIMIT)
    current_amount: float | None = Field(default=None, ge=0, le=MONEY_LIMIT)
    target_date: IsoDate | None = None
    monthly_contribution: float | None = Field(default=None, ge=0, le=MONEY_LIMIT)
    status: Literal["active", "paused", "cancelled"] | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def require_a_change(self) -> "UpdateSavingsGoalArgs":
        fields = (
            self.name,
            self.target_amount,
            self.current_amount,
            self.target_date,
            self.monthly_contribution,
            self.status,
            self.notes,
        )
        if all(value is None for value in fields):
            raise ValueError("At least one savings goal field must be supplied")
        return self


class GetFinancialOverviewTool(DatabaseReadTool[EmptyArgs]):
    name = "get_financial_overview"
    description = (
        "Read the user's financial overview from confirmed imported bank-statement "
        "transactions: net worth, assets, liabilities, monthly income, spending, "
        "refunds, investments, and savings rate. Returns an explicit no-data response "
        "when the user has not confirmed any imports. Read-only."
    )
    args_model = EmptyArgs
    required_scopes = ("financial:read",)
    kind = "read"
    version = "2.0.0"

    async def fetch(self, args: EmptyArgs, context: ToolContext) -> dict[str, Any]:
        return await self.reads.get_financial_overview(context.user_id)


class SearchTransactionsTool(DatabaseReadTool[SearchTransactionsArgs]):
    name = "search_transactions"
    description = (
        "Search individual confirmed imported bank-statement transactions by exact date "
        "or date range, amount range, merchant or description text, direction (credit or "
        "debit), or financial role (income, expense, transfer, investment, refund). Use "
        "this for any question about a specific date, a specific amount, a merchant, or "
        "the largest or smallest credit or debit. Returns full transaction rows with "
        "date, description, merchant, amount, signed amount, direction, role, category, "
        "and balance, plus matched totals and pagination. Read-only."
    )
    args_model = SearchTransactionsArgs
    required_scopes = ("financial:read",)
    kind = "read"
    version = "1.0.0"

    async def fetch(self, args: SearchTransactionsArgs, context: ToolContext) -> dict[str, Any]:
        return await self.reads.search_transactions(
            context.user_id,
            query=args.query,
            start_date=args.start_date,
            end_date=args.end_date,
            direction=args.direction,
            financial_role=args.financial_role,
            min_amount=args.min_amount,
            max_amount=args.max_amount,
            sort=args.sort,
            limit=args.limit,
            offset=args.offset,
        )


class GetExpenseSummaryTool(DatabaseReadTool[PeriodArgs]):
    name = "get_expense_summary"
    description = (
        "Read a spending summary for a named, monthly or yearly period from confirmed "
        "imported bank-statement transactions, including net spending after refunds, "
        "transaction count, average transaction, top category, largest expenses, and "
        "change from the previous period. Read-only."
    )
    args_model = PeriodArgs
    required_scopes = ("financial:read",)
    kind = "read"
    version = "2.0.0"

    async def fetch(self, args: PeriodArgs, context: ToolContext) -> dict[str, Any]:
        return await self.reads.get_expense_summary(context.user_id, args.period)


class GetCategoryBreakdownTool(DatabaseReadTool[CategoryBreakdownArgs]):
    name = "get_category_breakdown"
    description = (
        "Read a category breakdown for a period from confirmed imported bank-statement "
        "transactions, with net amounts after refunds, shares, transaction counts, and "
        "comparison with the previous period. Read-only."
    )
    args_model = CategoryBreakdownArgs
    required_scopes = ("financial:read",)
    kind = "read"
    version = "2.0.0"

    async def fetch(self, args: CategoryBreakdownArgs, context: ToolContext) -> dict[str, Any]:
        return await self.reads.get_category_breakdown(context.user_id, args.period, args.limit)


class CompareSpendingPeriodsTool(DatabaseReadTool[ComparePeriodsArgs]):
    name = "compare_spending_periods"
    description = (
        "Compare spending between two named, monthly or yearly periods from confirmed "
        "imported bank-statement transactions, including totals, percentage change, "
        "and per-category differences. Read-only."
    )
    args_model = ComparePeriodsArgs
    required_scopes = ("financial:read",)
    kind = "read"
    version = "2.0.0"

    async def fetch(self, args: ComparePeriodsArgs, context: ToolContext) -> dict[str, Any]:
        return await self.reads.compare_spending_periods(
            context.user_id, args.period_a, args.period_b
        )


class GetRecurringPaymentsTool(DatabaseReadTool[RecurringPaymentsArgs]):
    name = "get_recurring_payments"
    description = (
        "Read detected recurring subscriptions, bills, EMIs, and regular income from "
        "confirmed imported bank-statement transactions, with cadence, typical amount, "
        "next expected date, and transaction references. Read-only."
    )
    args_model = RecurringPaymentsArgs
    required_scopes = ("financial:read",)
    kind = "read"
    version = "1.0.0"

    async def fetch(self, args: RecurringPaymentsArgs, context: ToolContext) -> dict[str, Any]:
        return await self.reads.get_recurring_payments(
            context.user_id, args.lookback_months, args.include_income
        )


class GetBudgetStatusTool(DatabaseReadTool[BudgetStatusArgs]):
    name = "get_budget_status"
    description = (
        "Read a monthly budget with category limits, actual spending from confirmed "
        "imported transactions, utilization, approaching or exceeded alerts, and "
        "prior-month performance. Omit the month for the current month. Read-only."
    )
    args_model = BudgetStatusArgs
    required_scopes = ("financial:read",)
    kind = "read"
    version = "1.0.0"

    async def fetch(self, args: BudgetStatusArgs, context: ToolContext) -> dict[str, Any]:
        return await self.reads.get_budget_status(context.user_id, args.month, args.budget_id)


class GetSavingsGoalsTool(DatabaseReadTool[EmptyArgs]):
    name = "get_savings_goals"
    description = (
        "Read savings goals with progress, target dates, required monthly "
        "contribution, and an explicitly illustrative recent-savings scenario. "
        "Read-only."
    )
    args_model = EmptyArgs
    required_scopes = ("financial:read",)
    kind = "read"
    version = "1.0.0"

    async def fetch(self, args: EmptyArgs, context: ToolContext) -> dict[str, Any]:
        return await self.reads.get_savings_goals(context.user_id)


class GetFinancialInsightsTool(DatabaseReadTool[EmptyArgs]):
    name = "get_financial_insights"
    description = (
        "Read deterministically derived financial insights and detected patterns from "
        "confirmed imported transactions, with periods, calculation metadata, "
        "transaction references, and recommendations clearly separated from detected "
        "facts. Read-only."
    )
    args_model = EmptyArgs
    required_scopes = ("financial:read",)
    kind = "read"
    version = "1.0.0"

    async def fetch(self, args: EmptyArgs, context: ToolContext) -> dict[str, Any]:
        return await self.reads.get_financial_insights(context.user_id)


class CreateBudgetTool(GatewayTool[CreateBudgetArgs]):
    name = "create_budget"
    backend_tool = "create_budget"
    description = (
        "Propose creating a monthly category budget. This is a write action: the "
        "backend creates a pending approval and performs no change until the user "
        "explicitly approves the exact proposal. Never claim the budget exists before "
        "an approved execution succeeds."
    )
    args_model = CreateBudgetArgs
    required_scopes = ("financial:write",)
    kind = "write"
    requires_approval = True
    version = "1.0.0"


class UpdateBudgetTool(GatewayTool[UpdateBudgetArgs]):
    name = "update_budget"
    backend_tool = "update_budget"
    description = (
        "Propose updating a monthly budget by id. This is a write action: the backend "
        "creates a pending approval and performs no change until the user explicitly "
        "approves the exact proposal."
    )
    args_model = UpdateBudgetArgs
    required_scopes = ("financial:write",)
    kind = "write"
    requires_approval = True
    version = "1.0.0"


class CreateSavingsGoalTool(GatewayTool[CreateSavingsGoalArgs]):
    name = "create_savings_goal"
    backend_tool = "create_savings_goal"
    description = (
        "Propose creating a savings goal with a target amount and optional target "
        "date. This is a write action: the backend creates a pending approval and "
        "performs no change until the user explicitly approves the exact proposal."
    )
    args_model = CreateSavingsGoalArgs
    required_scopes = ("financial:write",)
    kind = "write"
    requires_approval = True
    version = "1.0.0"


class UpdateSavingsGoalTool(GatewayTool[UpdateSavingsGoalArgs]):
    name = "update_savings_goal"
    backend_tool = "update_savings_goal"
    description = (
        "Propose updating a savings goal by id, including the current saved amount or "
        "monthly contribution. This is a write action: the backend creates a pending "
        "approval and performs no change until the user explicitly approves the exact "
        "proposal."
    )
    args_model = UpdateSavingsGoalArgs
    required_scopes = ("financial:write",)
    kind = "write"
    requires_approval = True
    version = "1.0.0"


def build_demo_tools(gateway: ToolGateway, reads: FinancialReads) -> list[Tool]:
    """Nine direct-database reads plus four approval-gated backend writes."""

    return [
        GetFinancialOverviewTool(reads),
        SearchTransactionsTool(reads),
        GetExpenseSummaryTool(reads),
        GetCategoryBreakdownTool(reads),
        CompareSpendingPeriodsTool(reads),
        GetRecurringPaymentsTool(reads),
        GetBudgetStatusTool(reads),
        GetSavingsGoalsTool(reads),
        GetFinancialInsightsTool(reads),
        CreateBudgetTool(gateway),
        UpdateBudgetTool(gateway),
        CreateSavingsGoalTool(gateway),
        UpdateSavingsGoalTool(gateway),
    ]

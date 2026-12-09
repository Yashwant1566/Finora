from collections.abc import Sequence
from typing import Any
from uuid import uuid4

from app.llm.base import (
    LLMMessage,
    LLMProvider,
    LLMProviderError,
    LLMResponse,
    ToolSpec,
)


def success(result: dict[str, Any]) -> dict[str, Any]:
    return {
        "status": "success",
        "tool_name": "test",
        "result": result,
        "error": None,
        "metadata": {
            "duration_ms": 1,
            "executed_at": "2026-12-04T00:00:00Z",
            "tool_version": "2.0.0",
            "data_source": "imported_statements",
        },
    }


class FakeFinancialReads:
    """In-memory stand-in for the read-only financial database service."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.failures: dict[str, Exception] = {}

    def _record(self, tool_name: str, user_id: str, **arguments: Any) -> None:
        self.calls.append({"tool_name": tool_name, "user_id": user_id, **arguments})
        failure = self.failures.get(tool_name)
        if failure is not None:
            raise failure

    async def get_financial_overview(self, user_id: str) -> dict[str, Any]:
        self._record("get_financial_overview", user_id)
        return {
            "data_source": "imported_statements",
            "synthetic": False,
            "currency": "INR",
            "overview": {
                "net_worth": 500000,
                "monthly_income": 150000,
                "monthly_spending": 90000,
                "savings_rate_percent": 40.0,
            },
            "accounts": [],
            "data_state": {"transaction_count": 891},
        }

    async def get_expense_summary(self, user_id: str, period: str) -> dict[str, Any]:
        self._record("get_expense_summary", user_id, period=period)
        return {
            "data_source": "imported_statements",
            "synthetic": False,
            "period": period,
            "period_label": "December 2026",
            "total_spending": 90000,
            "transaction_count": 42,
            "top_category": "Housing",
            "data_state": {"transaction_count": 891},
        }

    async def get_category_breakdown(self, user_id: str, period: str, limit: int) -> dict[str, Any]:
        self._record("get_category_breakdown", user_id, period=period, limit=limit)
        return {
            "data_source": "imported_statements",
            "synthetic": False,
            "period": period,
            "period_label": "December 2026",
            "total_spending": 90000,
            "categories": [
                {"slug": "housing", "category": "Housing", "amount": 30000},
                {"slug": "groceries", "category": "Groceries", "amount": 12000},
            ],
            "data_state": {"transaction_count": 891},
        }

    async def compare_spending_periods(
        self, user_id: str, period_a: str, period_b: str
    ) -> dict[str, Any]:
        self._record("compare_spending_periods", user_id, period_a=period_a, period_b=period_b)
        return {
            "data_source": "imported_statements",
            "synthetic": False,
            "period_a": {
                "period": period_a,
                "label": "December 2026",
                "total_spending": 90000,
            },
            "period_b": {
                "period": period_b,
                "label": "November 2026",
                "total_spending": 80000,
            },
            "percent_change": 12.5,
            "data_state": {"transaction_count": 891},
        }

    async def get_recurring_payments(
        self, user_id: str, lookback_months: int, include_income: bool
    ) -> dict[str, Any]:
        self._record(
            "get_recurring_payments",
            user_id,
            lookback_months=lookback_months,
            include_income=include_income,
        )
        return {
            "data_source": "imported_statements",
            "synthetic": False,
            "recurring_payments": [],
            "summary": {"detected_count": 0, "active_count": 0},
            "data_state": {"transaction_count": 891},
        }

    async def get_budget_status(
        self, user_id: str, month: str | None, budget_id: str | None
    ) -> dict[str, Any]:
        self._record("get_budget_status", user_id, month=month, budget_id=budget_id)
        return {
            "data_source": "imported_statements",
            "synthetic": False,
            "budget": None,
            "message": "No budget exists for that month.",
            "alerts": [],
            "history": [],
            "data_state": {"transaction_count": 891},
        }

    async def get_savings_goals(self, user_id: str) -> dict[str, Any]:
        self._record("get_savings_goals", user_id)
        return {
            "data_source": "imported_statements",
            "synthetic": False,
            "goals": [],
            "summary": {"total_goals": 0},
            "data_state": {"transaction_count": 891},
        }

    async def get_financial_insights(self, user_id: str) -> dict[str, Any]:
        self._record("get_financial_insights", user_id)
        return {
            "data_source": "imported_statements",
            "synthetic": False,
            "insights": [],
            "detected_patterns": [],
            "recommendations": [],
            "data_state": {"transaction_count": 891},
        }

    async def search_transactions(
        self,
        user_id: str,
        *,
        query: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        direction: str | None = None,
        financial_role: str | None = None,
        min_amount: float | None = None,
        max_amount: float | None = None,
        sort: str = "date_desc",
        limit: int = 20,
        offset: int = 0,
    ) -> dict[str, Any]:
        self._record(
            "search_transactions",
            user_id,
            query=query,
            start_date=start_date,
            end_date=end_date,
            direction=direction,
            financial_role=financial_role,
            min_amount=min_amount,
            max_amount=max_amount,
            sort=sort,
            limit=limit,
            offset=offset,
        )
        rows = [
            {
                "transaction_id": "11111111-1111-1111-1111-111111111111",
                "transaction_date": "2026-04-29",
                "description": "CEMTEX DEP BY SALARY",
                "merchant": "CEMTEX",
                "category": "Salary",
                "amount": 52000.0,
                "signed_amount": 52000.0,
                "direction": "credit",
                "financial_role": "income",
                "balance_after": 52651.26,
            },
            {
                "transaction_id": "22222222-2222-2222-2222-222222222222",
                "transaction_date": "2026-04-29",
                "description": "WDL TFR UPI/DR/746554993588/ANNASAH",
                "merchant": "ANNASAH",
                "category": "Transfers",
                "amount": 45000.0,
                "signed_amount": -45000.0,
                "direction": "debit",
                "financial_role": "transfer",
                "balance_after": 7651.26,
            },
        ]
        if start_date:
            rows = [row for row in rows if row["transaction_date"] >= start_date]
        if end_date:
            rows = [row for row in rows if row["transaction_date"] <= end_date]
        if direction:
            rows = [row for row in rows if row["direction"] == direction]
        if financial_role:
            rows = [row for row in rows if row["financial_role"] == financial_role]
        if min_amount is not None:
            rows = [row for row in rows if row["amount"] >= min_amount]
        if max_amount is not None:
            rows = [row for row in rows if row["amount"] <= max_amount]
        if query:
            needle = query.lower()
            rows = [
                row
                for row in rows
                if needle in row["description"].lower()
                or needle in (row["merchant"] or "").lower()
                or needle.replace(",", "") == f"{row['amount']:.0f}"
            ]
        matched_count = len(rows)
        page = rows[offset : offset + limit]
        credit_total = sum(row["amount"] for row in page if row["direction"] == "credit")
        debit_total = sum(row["amount"] for row in page if row["direction"] == "debit")
        return {
            "data_source": "imported_statements",
            "synthetic": False,
            "currency": "INR",
            "filters": {
                "query": query,
                "start_date": start_date,
                "end_date": end_date,
                "direction": direction,
                "financial_role": financial_role,
                "min_amount": min_amount,
                "max_amount": max_amount,
                "sort": sort,
            },
            "matched_count": matched_count,
            "returned_count": len(page),
            "limit": limit,
            "offset": offset,
            "has_more": offset + len(page) < matched_count,
            "credit_total": credit_total,
            "debit_total": debit_total,
            "net_total": credit_total - debit_total,
            "transactions": page,
            "data_state": {"transaction_count": 891},
        }


class FakeToolGateway:
    """In-memory stand-in for the authenticated backend write gateway."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.closed = False
        self.failures: dict[str, dict[str, Any]] = {}

    async def execute_tool(
        self,
        *,
        tool_name: str,
        arguments: dict[str, Any],
        user_id: str,
        conversation_id: str,
        turn_id: str,
        granted_scopes: frozenset[str],
        request_id: str | None = None,
        approval_id: str | None = None,
    ) -> dict[str, Any]:
        self.calls.append(
            {
                "tool_name": tool_name,
                "arguments": arguments,
                "user_id": user_id,
                "conversation_id": conversation_id,
                "turn_id": turn_id,
                "granted_scopes": granted_scopes,
                "request_id": request_id,
                "approval_id": approval_id,
            }
        )
        if tool_name in self.failures:
            return self.failures[tool_name]
        return self._default_response(tool_name, approval_id=approval_id)

    def _default_response(
        self, tool_name: str, *, approval_id: str | None = None
    ) -> dict[str, Any]:
        if tool_name in {
            "create_budget",
            "update_budget",
            "create_savings_goal",
            "update_savings_goal",
        }:
            if not approval_id:
                return {
                    "status": "approval_required",
                    "tool_name": tool_name,
                    "result": None,
                    "error": {
                        "code": "APPROVAL_REQUIRED",
                        "message": "This tool requires explicit user approval.",
                    },
                    "metadata": {
                        "duration_ms": 1,
                        "executed_at": "2026-12-04T00:00:00Z",
                        "tool_version": "1.0.0",
                    },
                    "approval": {"id": str(uuid4()), "status": "pending"},
                }
            return success(
                {
                    "data_source": "imported_statements",
                    "synthetic": False,
                    "action": "approved_write_completed",
                    "approved": True,
                }
            )
        if tool_name == "test_approval":
            return {
                "status": "approval_required",
                "tool_name": tool_name,
                "result": None,
                "error": {
                    "code": "APPROVAL_REQUIRED",
                    "message": "This tool requires explicit user approval.",
                },
                "metadata": {
                    "duration_ms": 1,
                    "executed_at": "2026-12-04T00:00:00Z",
                    "tool_version": "2.0.0",
                },
                "approval": {"id": str(uuid4()), "status": "pending"},
            }
        return {
            "status": "error",
            "tool_name": tool_name,
            "result": None,
            "error": {"code": "TOOL_EXECUTION_FAILED", "message": "The tool failed."},
            "metadata": {
                "duration_ms": 1,
                "executed_at": "2026-12-04T00:00:00Z",
                "tool_version": "2.0.0",
            },
        }

    async def aclose(self) -> None:
        self.closed = True


class ScriptedProvider(LLMProvider):
    """Deterministic provider that returns pre-scripted responses in order."""

    name = "scripted"
    model = "scripted-model-v1"

    def __init__(self, responses: Sequence[LLMResponse | Exception]) -> None:
        self._responses = list(responses)
        self.calls: list[tuple[list[LLMMessage], list[ToolSpec]]] = []

    async def complete(
        self,
        messages: Sequence[LLMMessage],
        tools: Sequence[ToolSpec],
    ) -> LLMResponse:
        self.calls.append((list(messages), list(tools)))
        if not self._responses:
            raise LLMProviderError("No scripted response remaining")
        response = self._responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response

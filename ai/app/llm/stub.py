import json
import re
from collections.abc import Sequence
from datetime import date
from uuid import uuid4

from .base import LLMMessage, LLMProvider, LLMResponse, ToolCall, ToolSpec


class StubProvider(LLMProvider):
    """Deterministic local provider for development and tests.

    It demonstrates the same tool-selection protocol a hosted LLM uses:

    1. Receive provider-neutral conversation messages and tool definitions.
    2. Return either a final answer or one or more tool calls.
    3. Receive tool results and produce a grounded final answer.

    It is not a production model and does not call any external service. It can
    select the confirmed-import read tools, including budget, goal, recurring,
    and insight reads. It never executes a write; write tools are exercised with
    scripted providers in tests.
    """

    name = "stub"
    model = "stub-deterministic-v1"

    async def complete(
        self,
        messages: Sequence[LLMMessage],
        tools: Sequence[ToolSpec],
    ) -> LLMResponse:
        if messages and messages[-1].role == "tool":
            return LLMResponse(content=self._after_tools(messages))

        last_user = next(
            (message for message in reversed(messages) if message.role == "user"),
            None,
        )
        if last_user is None:
            return LLMResponse(
                content="I don't have a question to work on yet. Ask me about your finances."
            )

        available = {tool.name for tool in tools}
        selected = self._select_tools(last_user.content.lower(), available)

        if not selected:
            return LLMResponse(content=self._conversation_reply(last_user.content.lower()))

        return LLMResponse(
            content=None,
            tool_calls=[
                ToolCall(
                    id=f"call_{uuid4().hex}",
                    name=name,
                    arguments=arguments,
                )
                for name, arguments in selected
            ],
        )

    @staticmethod
    def _select_tools(text: str, available: set[str]) -> list[tuple[str, dict[str, object]]]:
        compare_terms = ("compare", "versus", " vs ", "difference between")
        insight_terms = ("insight", "insights", "pattern", "patterns", "unusual")
        recurring_terms = (
            "recurring",
            "subscription",
            "subscriptions",
            "bill",
            "bills",
            "emi",
            "emis",
            "committed",
        )
        goal_terms = (
            "savings goal",
            "savings goals",
            "financial goal",
            "financial goals",
            "goal",
            "goals",
        )
        budget_terms = ("budget", "budgets", "over budget", "budget status")
        transaction_terms = (
            "find transaction",
            "find a transaction",
            "find transactions",
            "search transaction",
            "search transactions",
            "search for transaction",
            "show transaction",
            "show transactions",
            "show me the transaction",
            "show me transactions",
            "list transaction",
            "list transactions",
            "transaction on",
            "transactions on",
            "transaction dated",
            "transactions dated",
            "specific transaction",
        )
        largest_credit_terms = (
            "largest credit",
            "biggest credit",
            "highest credit",
            "largest income",
            "biggest income",
            "highest income",
        )
        largest_debit_terms = (
            "largest debit",
            "biggest debit",
            "highest debit",
            "largest expense",
            "biggest expense",
            "highest expense",
            "largest transaction",
            "biggest transaction",
        )
        category_terms = ("category", "categories", "breakdown", "where did my money go")
        summary_terms = (
            "summary",
            "summarise",
            "summarize",
            "analysis",
            "analyse",
            "analyze",
            "my transactions",
            "transaction history",
            "all my transactions",
            "how many transactions",
            "overall",
        )
        expense_terms = (
            "spend",
            "spending",
            "expense",
            "expenses",
            "budget",
            "transaction",
            "transactions",
        )
        overview_terms = (
            "overview",
            "net worth",
            "account",
            "accounts",
            "balance",
            "savings",
            "income",
            "financial",
        )

        wants_compare = any(term in text for term in compare_terms)
        wants_insights = any(term in text for term in insight_terms)
        wants_recurring = any(term in text for term in recurring_terms)
        wants_goals = any(term in text for term in goal_terms)
        wants_budget = any(term in text for term in budget_terms)
        wants_categories = any(term in text for term in category_terms)
        wants_summary = any(term in text for term in summary_terms)
        wants_expenses = any(term in text for term in expense_terms)
        wants_overview = any(term in text for term in overview_terms)
        wants_largest_credit = any(term in text for term in largest_credit_terms)
        wants_largest_debit = any(term in text for term in largest_debit_terms)
        search_date = StubProvider._extract_search_date(text)
        search_amount = StubProvider._extract_search_amount(text)
        wants_search = (
            any(term in text for term in transaction_terms)
            or search_date is not None
            or wants_largest_credit
            or wants_largest_debit
            or (search_amount is not None and search_amount >= 1000)
        )

        period_a = StubProvider._infer_period(text, wants_summary=wants_summary)
        period_b = "last_month" if period_a != "last_month" else "last_30_days"
        period_args: dict[str, object] = {"period": period_a}

        if wants_compare and "compare_spending_periods" in available:
            calls: list[tuple[str, dict[str, object]]] = [
                (
                    "compare_spending_periods",
                    {"period_a": period_a, "period_b": period_b},
                )
            ]
            if wants_categories and "get_category_breakdown" in available:
                calls.append(("get_category_breakdown", period_args))
            return calls

        if wants_insights and "get_financial_insights" in available:
            return [("get_financial_insights", {})]

        if wants_recurring and "get_recurring_payments" in available:
            return [("get_recurring_payments", {})]

        if wants_goals and "get_savings_goals" in available:
            return [("get_savings_goals", {})]

        if wants_budget and "get_budget_status" in available:
            return [("get_budget_status", {})]

        if wants_search and "search_transactions" in available:
            search_args: dict[str, object] = {"limit": 20}
            if search_date is not None:
                search_args["start_date"] = search_date
                search_args["end_date"] = search_date
            if wants_largest_credit:
                search_args.update({"direction": "credit", "sort": "amount_desc", "limit": 1})
            elif wants_largest_debit:
                search_args.update({"direction": "debit", "sort": "amount_desc", "limit": 1})
            if search_amount is not None and search_amount >= 1000:
                search_args["min_amount"] = search_amount
                search_args["max_amount"] = search_amount
            merchant = StubProvider._extract_search_merchant(text)
            if merchant:
                search_args["query"] = merchant
            return [("search_transactions", search_args)]

        if wants_summary:
            calls = []
            if "get_financial_overview" in available:
                calls.append(("get_financial_overview", {}))
            if "get_expense_summary" in available:
                calls.append(("get_expense_summary", period_args))
            if "get_category_breakdown" in available:
                calls.append(
                    (
                        "get_category_breakdown",
                        {"period": period_a, "limit": 8},
                    )
                )
            if calls:
                return calls

        if wants_categories and "get_category_breakdown" in available:
            return [("get_category_breakdown", period_args)]

        if wants_expenses and "get_expense_summary" in available:
            return [("get_expense_summary", period_args)]

        if wants_overview and "get_financial_overview" in available:
            return [("get_financial_overview", {})]

        return []

    @staticmethod
    def _infer_period(text: str, *, wants_summary: bool = False) -> str:
        if "last month" in text or "previous month" in text:
            return "last_month"
        if "this month" in text or "current month" in text:
            return "current_month"
        if "30 days" in text or "last 30" in text:
            return "last_30_days"
        for months in (12, 6, 3):
            if f"last {months}" in text or f"{months} months" in text:
                return f"last_{months}_months"
        if "last year" in text or "previous year" in text:
            return "last_year"
        if any(
            term in text
            for term in ("this year", "current year", "year to date", "ytd", "annual", "yearly")
        ):
            return "current_year"
        if wants_summary:
            return "current_year"
        return "current_month"

    @staticmethod
    def _extract_search_date(text: str) -> str | None:
        iso = re.search(r"\b(\d{4})-(\d{2})-(\d{2})\b", text)
        if iso:
            value = iso.group(0)
        else:
            dmy = re.search(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b", text)
            if dmy is None:
                return None
            value = f"{int(dmy.group(3)):04d}-{int(dmy.group(2)):02d}-{int(dmy.group(1)):02d}"
        try:
            date.fromisoformat(value)
        except ValueError:
            return None
        return value

    @staticmethod
    def _extract_search_amount(text: str) -> float | None:
        cleaned = re.sub(r"\b\d{4}-\d{2}-\d{2}\b", " ", text)
        cleaned = re.sub(r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b", " ", cleaned)
        for match in re.finditer(
            r"(?:₹|rs\.?|inr)?\s*([0-9][0-9,]{2,})(?:\.\d+)?",
            cleaned,
            re.IGNORECASE,
        ):
            raw = match.group(1).replace(",", "")
            try:
                value = float(raw)
            except ValueError:
                continue
            if value >= 100 and not (1900 <= value <= 2100):
                return value
        return None

    @staticmethod
    def _extract_search_merchant(text: str) -> str | None:
        match = re.search(
            r"\b(?:at|to|from|merchant|with)\s+([a-z][a-z0-9&.'-]{2,})(?=\s|$|[,.?!])",
            text,
        )
        if match is None:
            return None
        candidate = match.group(1)
        if candidate in {"my", "the", "this", "that", "all", "any", "please"}:
            return None
        return candidate

    @staticmethod
    def _after_tools(messages: Sequence[LLMMessage]) -> str:
        tool_messages: list[LLMMessage] = []
        for message in reversed(messages):
            if message.role != "tool":
                break
            tool_messages.append(message)
        tool_messages.reverse()

        payloads: list[dict] = []
        for message in tool_messages:
            try:
                payload = json.loads(message.content)
            except (TypeError, json.JSONDecodeError):
                continue
            if isinstance(payload, dict):
                payloads.append(payload)

        if not payloads:
            return "I received an unreadable tool response. Please try again."

        for payload in payloads:
            approval = payload.get("approval")
            if payload.get("approval_id") or (isinstance(approval, dict) and approval.get("id")):
                return (
                    "That action needs your explicit approval before I can continue. "
                    "No financial action was performed."
                )

        usable = [payload for payload in payloads if not payload.get("error")]
        if not usable:
            return "I couldn't retrieve that financial information right now. Please try again."

        search = next(
            (
                payload
                for payload in usable
                if "matched_count" in payload and isinstance(payload.get("transactions"), list)
            ),
            None,
        )
        if search is not None:
            return StubProvider._search_analysis(search)

        expense = next(
            (
                payload
                for payload in usable
                if "categories" not in payload and payload.get("total_spending") is not None
            ),
            None,
        )
        categories = next(
            (payload for payload in usable if isinstance(payload.get("categories"), list)),
            None,
        )
        overview = next(
            (payload for payload in usable if isinstance(payload.get("overview"), dict)),
            None,
        )
        recurring = next(
            (payload for payload in usable if isinstance(payload.get("recurring_payments"), list)),
            None,
        )
        if expense is not None and categories is not None:
            return StubProvider._summary_analysis(overview, expense, categories, recurring)

        summaries = [
            summary
            for summary in (StubProvider._summarize(payload) for payload in usable)
            if summary
        ]
        if not summaries:
            return (
                "I retrieved the requested financial data, but I could not "
                "summarize it further with the local development provider."
            )
        return " ".join(summaries)

    @staticmethod
    def _source_label(payload: dict) -> str:
        if payload.get("data_source") == "imported_statements":
            return "your confirmed statement imports"
        return "the financial read tools"

    @staticmethod
    def _period_phrase(payload: dict) -> str:
        label = payload.get("period_label") or payload.get("period") or "the requested period"
        start = payload.get("start_date")
        end = payload.get("end_date")
        if start and end:
            try:
                start_date = date.fromisoformat(str(start))
                end_date = date.fromisoformat(str(end))
            except ValueError:
                return str(label)
            if payload.get("period") == "current_year" and start_date.year == end_date.year:
                return f"{start_date.strftime('%B')}–{end_date.strftime('%B')} {end_date.year}"
        return str(label)

    @staticmethod
    def _search_analysis(payload: dict) -> str:
        rows = payload.get("transactions") or []
        if not rows:
            message = payload.get("message")
            if payload.get("data_source") == "none":
                return str(message or "No confirmed transactions were found.")
            return str(message or "No transactions matched the supplied filters.")

        matched = payload.get("matched_count", len(rows))
        filters = payload.get("filters")
        filters = filters if isinstance(filters, dict) else {}
        scope_parts: list[str] = []
        start = filters.get("start_date")
        end = filters.get("end_date")
        if start and end and start == end:
            scope_parts.append(f"on {start}")
        elif start and end:
            scope_parts.append(f"between {start} and {end}")
        elif start:
            scope_parts.append(f"on or after {start}")
        elif end:
            scope_parts.append(f"on or before {end}")
        if filters.get("financial_role"):
            scope_parts.append(f"for {filters['financial_role']}")
        if filters.get("direction"):
            scope_parts.append(f"{filters['direction']} only")
        if filters.get("query"):
            scope_parts.append(f"matching “{filters['query']}”")
        scope = f" {' '.join(scope_parts)}" if scope_parts else ""

        parts = [
            f"I found {int(matched):,} matching transaction(s){scope} in your confirmed "
            "statement imports."
        ]
        for row in rows[:10]:
            amount = StubProvider._money(row.get("amount"))
            description = row.get("description") or row.get("merchant") or "a transaction"
            detail = (
                f"{amount} {row.get('direction')} ({row.get('financial_role')}) on "
                f"{row.get('transaction_date')} — {description}"
            )
            merchant = row.get("merchant")
            if merchant and str(merchant).lower() not in str(description).lower():
                detail += f" ({merchant})"
            balance = row.get("balance_after")
            if isinstance(balance, (int, float)):
                detail += f"; balance after {StubProvider._money(balance)}"
            parts.append(detail + ".")

        if len(rows) > 10:
            parts.append(f"Showing the first 10 of {len(rows)} returned rows.")
        credit_total = payload.get("credit_total")
        debit_total = payload.get("debit_total")
        if isinstance(credit_total, (int, float)) and isinstance(debit_total, (int, float)):
            totals = (
                f"Totals across all {int(matched):,} matches: credits "
                f"{StubProvider._money(credit_total)}, debits "
                f"{StubProvider._money(debit_total)}"
            )
            net_total = payload.get("net_total")
            if isinstance(net_total, (int, float)):
                totals += f", net {StubProvider._money(net_total)}"
            parts.append(totals + ".")
        if payload.get("has_more"):
            parts.append("More matches are available; increase offset to see them.")
        return " ".join(parts)

    @staticmethod
    def _summary_analysis(
        overview: dict | None,
        expense: dict,
        categories: dict,
        recurring: dict | None = None,
    ) -> str:
        data_state = expense.get("data_state")
        if not isinstance(data_state, dict) and isinstance(overview, dict):
            data_state = overview.get("data_state")
        data_state = data_state if isinstance(data_state, dict) else {}

        total = data_state.get("transaction_count")
        start = data_state.get("earliest_transaction_date")
        end = data_state.get("latest_transaction_date")
        summary = expense.get("summary")
        summary = summary if isinstance(summary, dict) else {}
        income = expense.get("income", summary.get("income"))
        spending = expense.get("total_spending")
        spending_count = expense.get("transaction_count")
        income_count = summary.get("income_transaction_count")
        transfer_count = summary.get("transfer_transaction_count")
        investment_count = summary.get("investment_transaction_count")
        refund_count = summary.get("refund_count")
        savings = expense.get("net_savings", summary.get("net_savings"))
        rate = expense.get("savings_rate_percent", summary.get("savings_rate_percent"))
        transfers = summary.get("transfers")

        parts: list[str] = []
        if isinstance(total, (int, float)) and total > 0:
            header = f"I analysed {int(total):,} imported transactions"
        else:
            header = "I analysed your imported transactions"
        if start and end:
            header += f" from {start} to {end}"
        parts.append(f"{header} in your confirmed statement imports.")

        count_parts: list[str] = []
        if isinstance(spending_count, (int, float)) and spending_count > 0:
            count_parts.append(f"{int(spending_count):,} spending")
        if isinstance(income_count, (int, float)) and income_count > 0:
            count_parts.append(f"{int(income_count):,} income")
        if isinstance(transfer_count, (int, float)) and transfer_count > 0:
            count_parts.append(f"{int(transfer_count):,} transfers")
        if isinstance(investment_count, (int, float)) and investment_count > 0:
            count_parts.append(f"{int(investment_count):,} investments")
        if isinstance(refund_count, (int, float)) and refund_count > 0:
            count_parts.append(f"{int(refund_count):,} refunds")
        if len(count_parts) > 1:
            parts.append(f"By type: {StubProvider._join_phrases(count_parts)}.")

        if spending is not None:
            movement = (
                f"Income was {StubProvider._money(income)} and spending was "
                f"{StubProvider._money(spending)}"
            )
            if isinstance(spending_count, (int, float)):
                movement += f" across {int(spending_count):,} spending transactions"
            movement += f", leaving {StubProvider._money(savings)} in net savings"
            if isinstance(rate, (int, float)):
                movement += f" ({rate}% savings rate)"
            parts.append(f"{movement}.")

        if isinstance(transfers, (int, float)) and transfers > 0:
            parts.append(
                f"A further {StubProvider._money(transfers)} moved through transfers and is "
                "excluded from spending and income."
            )

        category_rows = categories.get("categories") or []
        if category_rows:
            top = category_rows[:4]
            listed = ", ".join(
                f"{item.get('category')} {StubProvider._money(item.get('amount'))} "
                f"({item.get('share_percent', 0)}%)"
                for item in top
            )
            parts.append(f"Top spending categories: {listed}.")
            lead = top[0]
            if (
                isinstance(lead.get("share_percent"), (int, float))
                and lead.get("share_percent") >= 50
                and lead.get("category") != "Other"
            ):
                parts.append(f"Spending is concentrated in {lead.get('category')}.")

        largest = (expense.get("largest_expenses") or [None])[0]
        if isinstance(largest, dict):
            parts.append(
                f"The largest single expense was {StubProvider._money(largest.get('amount'))} "
                f"to {largest.get('merchant')} on {largest.get('transaction_date')}."
            )

        if recurring is not None and recurring.get("recurring_payments"):
            items = recurring["recurring_payments"]
            names = ", ".join(
                (
                    f"{item.get('merchant_name')} "
                    f"{StubProvider._money(item.get('monthly_equivalent'))}/month"
                )
                for item in items[:3]
            )
            parts.append(f"Recurring payments detected: {names}.")

        return " ".join(parts)

    @staticmethod
    def _summarize(payload: dict) -> str | None:
        source = StubProvider._source_label(payload)
        no_data_message = payload.get("message")

        if "overview" in payload:
            overview = payload.get("overview")
            if not isinstance(overview, dict):
                return str(no_data_message) if no_data_message else None
            count = (payload.get("data_state") or {}).get("transaction_count")
            count_suffix = (
                f" This is based on {int(count):,} imported transactions."
                if isinstance(count, (int, float)) and count > 0
                else ""
            )
            return (
                f"Here is your financial overview from {source}: net worth "
                f"{StubProvider._money(overview.get('net_worth'))}, monthly income "
                f"{StubProvider._money(overview.get('monthly_income'))}, monthly spending "
                f"{StubProvider._money(overview.get('monthly_spending'))}, and a savings "
                f"rate of {overview.get('savings_rate_percent', 0)}%.{count_suffix}"
            )

        if "recurring_payments" in payload:
            payments = payload.get("recurring_payments") or []
            summary = payload.get("summary") or {}
            if not payments:
                return (
                    str(no_data_message)
                    if no_data_message
                    else (f"No recurring payments were detected from {source}.")
                )
            names = ", ".join(
                str(
                    item.get("merchant_name")
                    or item.get("merchant")
                    or item.get("name")
                    or "a merchant"
                )
                for item in payments[:3]
            )
            return (
                f"From {source}, I detected {len(payments)} recurring payments, "
                f"including {names}. The committed monthly total is "
                f"{StubProvider._money(summary.get('committed_monthly_total'))}."
            )

        if "budget" in payload:
            budget = payload.get("budget")
            if not isinstance(budget, dict):
                return str(no_data_message) if no_data_message else None
            alerts = budget.get("alerts") or []
            return (
                f"Your budget “{budget.get('name', 'Budget')}” for "
                f"{budget.get('month', 'the requested month')} has "
                f"{StubProvider._money(budget.get('actual_spending'))} spent against "
                f"{StubProvider._money(budget.get('total_limit'))}, or "
                f"{budget.get('utilization_percent', 0)}% utilization. "
                f"Status: {budget.get('status', 'unknown')}"
                f"{f' with {len(alerts)} alert(s)' if alerts else ''}."
            )

        if "goals" in payload:
            goals = payload.get("goals") or []
            if not goals:
                return (
                    str(no_data_message)
                    if no_data_message
                    else (f"No savings goals were found in {source}.")
                )
            listed = "; ".join(
                f"{goal.get('name')} at {goal.get('progress_percent', 0)}%" for goal in goals[:3]
            )
            return f"From {source}, you have {len(goals)} savings goal(s): {listed}."

        if "insights" in payload or "detected_patterns" in payload:
            patterns = payload.get("detected_patterns") or payload.get("insights") or []
            recommendations = payload.get("recommendations") or []
            if not patterns:
                return (
                    str(no_data_message)
                    if no_data_message
                    else (f"No notable financial patterns were detected in {source}.")
                )
            titles = "; ".join(
                str(item.get("title") or item.get("detail") or "a detected pattern")
                for item in patterns[:3]
            )
            return (
                f"Detected patterns from {source}: {titles}. "
                f"There are {len(recommendations)} separate recommendation(s), "
                "which are suggestions rather than guarantees."
            )

        if payload.get("categories"):
            top = payload["categories"][:3]
            parts = [
                f"{item.get('category')} {StubProvider._money(item.get('amount'))} "
                f"({item.get('share_percent', 0)}%)"
                for item in top
            ]
            return (
                f"For {payload.get('period_label', payload.get('period'))}, total spending from "
                f"{source} was {StubProvider._money(payload.get('total_spending'))}. "
                f"Top categories: {', '.join(parts)}."
            )
        if payload.get("period_a") and payload.get("period_b"):
            return (
                f"Spending from {source} was "
                f"{StubProvider._money(payload['period_a'].get('total_spending'))} in "
                f"{payload['period_a'].get('label')} versus "
                f"{StubProvider._money(payload['period_b'].get('total_spending'))} in "
                f"{payload['period_b'].get('label')}, a change of "
                f"{payload.get('percent_change', 0)}%."
            )
        if payload.get("total_spending") is not None:
            summary = payload.get("summary")
            summary = summary if isinstance(summary, dict) else {}
            income = payload.get("income", summary.get("income"))
            savings = payload.get("net_savings", summary.get("net_savings"))
            rate = payload.get("savings_rate_percent", summary.get("savings_rate_percent"))
            transfers = summary.get("transfers")
            parts = [
                f"Spending from {source} for "
                f"{StubProvider._period_phrase(payload)} was "
                f"{StubProvider._money(payload.get('total_spending'))} across "
                f"{payload.get('transaction_count', 0)} transactions."
            ]
            if isinstance(income, (int, float)):
                movement = (
                    f"Income was {StubProvider._money(income)} and net savings were "
                    f"{StubProvider._money(savings)}"
                )
                if isinstance(rate, (int, float)):
                    movement += f" ({rate}% savings rate)"
                parts.append(f"{movement}.")
            if isinstance(transfers, (int, float)) and transfers > 0:
                parts.append(
                    f"{StubProvider._money(transfers)} moved as transfers and is excluded "
                    "from spending."
                )
            if payload.get("top_category"):
                parts.append(f"The top category was {payload.get('top_category')}.")
            largest = (payload.get("largest_expenses") or [None])[0]
            if isinstance(largest, dict):
                parts.append(
                    f"The largest expense was {StubProvider._money(largest.get('amount'))} "
                    f"to {largest.get('merchant')}."
                )
            return " ".join(parts)
        return None

    @staticmethod
    def _money(value: object) -> str:
        if isinstance(value, (int, float)):
            return f"₹{value:,.0f}"
        return "unavailable"

    @staticmethod
    def _join_phrases(items: list[str]) -> str:
        if len(items) <= 1:
            return "".join(items)
        if len(items) == 2:
            return f"{items[0]} and {items[1]}"
        return f"{', '.join(items[:-1])}, and {items[-1]}"

    @staticmethod
    def _conversation_reply(text: str) -> str:
        if re.search(r"\b(hi|hello|hey)\b", text):
            return (
                "Hi, I'm Finora. I can help you explore your financial overview, "
                "spending, categories, recurring payments, budgets, goals, and period "
                "comparisons from your confirmed statement imports. What would you "
                "like to look at?"
            )
        if any(term in text for term in ("connect", "link", "finvu", "bank account")):
            return (
                "FINORA works from bank statements you upload and confirm. Direct bank "
                "account linking is not enabled, and I never move money."
            )
        if any(term in text for term in ("invest", "tax", "loan", "insurance")):
            return (
                "I'm currently set up for read-only overview, spending, category, and "
                "comparison questions. I can't give investment, tax, lending, or "
                "insurance advice."
            )
        return (
            "I can use read-only tools over your confirmed statement imports. Ask me "
            "about your overview, spending, category breakdown, or how two periods "
            "compare; upload and confirm a statement first if you have no data yet."
        )

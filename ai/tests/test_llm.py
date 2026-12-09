import asyncio
import json

import httpx
import pytest

from app.llm.base import (
    LLMMessage,
    LLMProvider,
    LLMProviderError,
    LLMResponse,
    LLMTransientError,
    ToolCall,
    ToolSpec,
)
from app.llm.openai_compatible import OpenAICompatibleProvider
from app.llm.retry import RetryingProvider
from app.llm.stub import StubProvider


def tool_spec(name: str) -> ToolSpec:
    return ToolSpec(
        name=name,
        description=f"Test tool {name}.",
        parameters={"type": "object", "properties": {}},
    )


async def test_stub_selects_phase5_read_tools() -> None:
    provider = StubProvider()
    tools = [
        tool_spec("get_recurring_payments"),
        tool_spec("get_budget_status"),
        tool_spec("get_savings_goals"),
        tool_spec("get_financial_insights"),
        tool_spec("get_expense_summary"),
    ]

    recurring = await provider.complete(
        [LLMMessage(role="user", content="Show my recurring subscriptions")],
        tools,
    )
    assert recurring.tool_calls[0].name == "get_recurring_payments"

    budget = await provider.complete(
        [LLMMessage(role="user", content="How is my budget this month?")],
        tools,
    )
    assert budget.tool_calls[0].name == "get_budget_status"

    goals = await provider.complete(
        [LLMMessage(role="user", content="What are my savings goals?")],
        tools,
    )
    assert goals.tool_calls[0].name == "get_savings_goals"

    insights = await provider.complete(
        [LLMMessage(role="user", content="Any unusual spending patterns?")],
        tools,
    )
    assert insights.tool_calls[0].name == "get_financial_insights"


async def test_stub_selects_multi_tool_year_summary_for_general_transaction_questions() -> None:
    provider = StubProvider()
    tools = [
        tool_spec("get_financial_overview"),
        tool_spec("get_expense_summary"),
        tool_spec("get_category_breakdown"),
    ]

    for question in (
        "give me summary about my transactions",
        "How many transactions i have made ??",
    ):
        response = await provider.complete(
            [LLMMessage(role="user", content=question)],
            tools,
        )
        assert [call.name for call in response.tool_calls] == [
            "get_financial_overview",
            "get_expense_summary",
            "get_category_breakdown",
        ]
        assert response.tool_calls[1].arguments == {"period": "current_year"}
        assert response.tool_calls[2].arguments == {
            "period": "current_year",
            "limit": 8,
        }


async def test_stub_selects_transaction_search_for_specific_rows() -> None:
    provider = StubProvider()
    tools = [
        tool_spec("search_transactions"),
        tool_spec("get_expense_summary"),
    ]

    dated = await provider.complete(
        [LLMMessage(role="user", content="show transactions on 29/04/2026")],
        tools,
    )
    assert [call.name for call in dated.tool_calls] == ["search_transactions"]
    assert dated.tool_calls[0].arguments["start_date"] == "2026-04-29"
    assert dated.tool_calls[0].arguments["end_date"] == "2026-04-29"

    amount = await provider.complete(
        [LLMMessage(role="user", content="what about 45000")],
        tools,
    )
    assert amount.tool_calls[0].name == "search_transactions"
    assert amount.tool_calls[0].arguments["min_amount"] == 45000
    assert amount.tool_calls[0].arguments["max_amount"] == 45000

    largest = await provider.complete(
        [LLMMessage(role="user", content="what is my largest credit?")],
        tools,
    )
    assert largest.tool_calls[0].name == "search_transactions"
    assert largest.tool_calls[0].arguments["direction"] == "credit"
    assert largest.tool_calls[0].arguments["sort"] == "amount_desc"
    assert largest.tool_calls[0].arguments["limit"] == 1


async def test_stub_narrates_transaction_search_rows_with_totals() -> None:
    provider = StubProvider()
    payload = {
        "data_source": "imported_statements",
        "synthetic": False,
        "filters": {
            "start_date": "2026-04-29",
            "end_date": "2026-04-29",
            "direction": None,
            "financial_role": None,
            "query": None,
        },
        "matched_count": 2,
        "returned_count": 2,
        "has_more": False,
        "credit_total": 52000.0,
        "debit_total": 45000.0,
        "net_total": 7000.0,
        "transactions": [
            {
                "transaction_date": "2026-04-29",
                "description": "CEMTEX DEP BY SALARY",
                "merchant": "CEMTEX",
                "amount": 52000,
                "direction": "credit",
                "financial_role": "income",
                "balance_after": 52651.26,
            },
            {
                "transaction_date": "2026-04-29",
                "description": "WDL TFR UPI/DR/746554993588/ANNASAH",
                "merchant": "ANNASAH",
                "amount": 45000,
                "direction": "debit",
                "financial_role": "transfer",
                "balance_after": 7651.26,
            },
        ],
    }
    response = await provider.complete(
        [
            LLMMessage(role="user", content="what about 45000"),
            LLMMessage(
                role="tool",
                content=json.dumps(payload),
                tool_call_id="call-1",
                name="search_transactions",
            ),
        ],
        [],
    )

    content = response.content or ""
    assert "2 matching transaction(s) on 2026-04-29" in content
    assert "₹52,000 credit (income) on 2026-04-29" in content
    assert "CEMTEX DEP BY SALARY" in content
    assert "₹45,000 debit (transfer) on 2026-04-29" in content
    assert "ANNASAH" in content
    assert "balance after ₹7,651" in content
    assert "credits ₹52,000, debits ₹45,000, net ₹7,000" in content


async def test_stub_combines_overview_expense_and_categories_into_analysis() -> None:
    provider = StubProvider()
    overview = {
        "data_source": "imported_statements",
        "synthetic": False,
        "overview": {
            "net_worth": 5165.17,
            "monthly_income": 7101,
            "monthly_spending": 4071.94,
            "savings_rate_percent": 42.66,
        },
        "data_state": {"transaction_count": 849},
    }
    expense = {
        "data_source": "imported_statements",
        "synthetic": False,
        "period": "current_year",
        "period_label": "This year",
        "start_date": "2026-01-01",
        "end_date": "2026-12-05",
        "total_spending": 17919.96,
        "transaction_count": 65,
        "income": 56790.0,
        "net_savings": 38870.04,
        "savings_rate_percent": 68.45,
        "top_category": "Dining & Food",
        "largest_expenses": [
            {
                "amount": 996.55,
                "merchant": "Yogabar",
                "transaction_date": "2026-10-05",
            }
        ],
        "summary": {
            "transfers": 549071.77,
            "income_transaction_count": 5,
            "transfer_transaction_count": 779,
            "investment_transaction_count": 0,
        },
        "data_state": {
            "transaction_count": 849,
            "earliest_transaction_date": "2026-01-01",
            "latest_transaction_date": "2026-12-05",
        },
    }
    categories = {
        "data_source": "imported_statements",
        "synthetic": False,
        "categories": [
            {"category": "Dining & Food", "amount": 5944.96, "share_percent": 33.18},
            {"category": "Utilities & Bills", "amount": 4511, "share_percent": 25.17},
            {"category": "Groceries", "amount": 2652, "share_percent": 14.8},
        ],
    }
    response = await provider.complete(
        [
            LLMMessage(role="user", content="give me summary about my transactions"),
            LLMMessage(
                role="tool",
                content=json.dumps(overview),
                tool_call_id="call-1",
                name="get_financial_overview",
            ),
            LLMMessage(
                role="tool",
                content=json.dumps(expense),
                tool_call_id="call-2",
                name="get_expense_summary",
            ),
            LLMMessage(
                role="tool",
                content=json.dumps(categories),
                tool_call_id="call-3",
                name="get_category_breakdown",
            ),
        ],
        [],
    )

    content = response.content or ""
    assert "849 imported transactions" in content
    assert "2026-01-01 to 2026-12-05" in content
    assert "By type: 65 spending, 5 income, and 779 transfers" in content
    assert "₹17,920" in content
    assert "65 spending transactions" in content
    assert "₹38,870" in content
    assert "net savings" in content
    assert "₹549,072" in content
    assert "moved through transfers" in content
    assert "Top spending categories" in content
    assert "Dining & Food ₹5,945 (33.18%)" in content
    assert "largest single expense" in content
    assert "₹997 to Yogabar on 2026-10-05" in content
    assert "synthetic" not in content.lower()


async def test_stub_attributes_imported_data_without_synthetic_label() -> None:
    provider = StubProvider()
    payload = {
        "data_source": "imported_statements",
        "synthetic": False,
        "overview": {
            "net_worth": 250000,
            "monthly_income": 100000,
            "monthly_spending": 60000,
            "savings_rate_percent": 40,
        },
    }
    response = await provider.complete(
        [
            LLMMessage(role="user", content="Show my overview"),
            LLMMessage(
                role="tool",
                content=json.dumps(payload),
                tool_call_id="call-1",
                name="get_financial_overview",
            ),
        ],
        [],
    )

    assert response.content is not None
    assert "confirmed statement imports" in response.content
    assert "synthetic" not in response.content.lower()


def provider_with(handler) -> OpenAICompatibleProvider:
    return OpenAICompatibleProvider(
        base_url="http://llm.internal/v1",
        api_key="test-key",
        model="test-model",
        timeout_seconds=1,
        temperature=0.2,
        max_output_tokens=256,
        transport=httpx.MockTransport(handler),
    )


async def test_openai_compatible_parses_tool_calls_and_usage() -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        import json

        captured["headers"] = dict(request.headers)
        captured["body"] = json.loads(request.content)
        return httpx.Response(
            200,
            json={
                "model": "test-model-2026",
                "choices": [
                    {
                        "message": {
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call-1",
                                    "type": "function",
                                    "function": {
                                        "name": "get_financial_overview",
                                        "arguments": "{}",
                                    },
                                }
                            ],
                        },
                        "finish_reason": "tool_calls",
                    }
                ],
                "usage": {
                    "prompt_tokens": 12,
                    "completion_tokens": 3,
                    "total_tokens": 15,
                },
            },
        )

    provider = provider_with(handler)
    try:
        response = await provider.complete(
            [LLMMessage(role="user", content="Show my overview")],
            [
                ToolSpec(
                    name="get_financial_overview",
                    description="Read the overview.",
                    parameters={"type": "object", "properties": {}},
                )
            ],
        )
    finally:
        await provider.aclose()

    assert response.model == "test-model-2026"
    assert response.usage is not None
    assert response.usage.total_tokens == 15
    assert response.tool_calls[0].name == "get_financial_overview"
    assert captured["headers"]["authorization"] == "Bearer test-key"
    assert captured["body"]["tools"][0]["function"]["name"] == "get_financial_overview"
    assert captured["body"]["messages"][0]["role"] == "user"


async def test_openai_compatible_preserves_malformed_arguments() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call-1",
                                    "function": {
                                        "name": "get_expense_summary",
                                        "arguments": "{not-json",
                                    },
                                }
                            ],
                        }
                    }
                ]
            },
        )

    provider = provider_with(handler)
    try:
        response = await provider.complete([LLMMessage(role="user", content="Hi")], [])
    finally:
        await provider.aclose()

    assert response.tool_calls[0].arguments == {"__raw_arguments__": "{not-json"}


async def test_openai_compatible_maps_tool_messages() -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        import json

        captured["body"] = json.loads(request.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": "Done"}}]})

    provider = provider_with(handler)
    try:
        await provider.complete(
            [
                LLMMessage(role="user", content="Hi"),
                LLMMessage(
                    role="assistant",
                    content="",
                    tool_calls=[ToolCall(id="call-1", name="get_financial_overview", arguments={})],
                ),
                LLMMessage(
                    role="tool",
                    content='{"ok": true}',
                    tool_call_id="call-1",
                    name="get_financial_overview",
                ),
            ],
            [],
        )
    finally:
        await provider.aclose()

    assert captured["body"]["messages"][1]["tool_calls"][0]["id"] == "call-1"
    assert "extra_content" not in captured["body"]["messages"][1]["tool_calls"][0]
    assert captured["body"]["messages"][2] == {
        "role": "tool",
        "tool_call_id": "call-1",
        "content": '{"ok": true}',
    }


async def test_openai_compatible_round_trips_tool_call_extra_content() -> None:
    captured: dict = {}
    requests = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal requests
        requests += 1
        if requests == 1:
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": "call-1",
                                        "type": "function",
                                        "function": {
                                            "name": "get_financial_overview",
                                            "arguments": "{}",
                                        },
                                        "extra_content": {
                                            "google": {"thought_signature": "sig-abc"}
                                        },
                                    }
                                ],
                            },
                            "finish_reason": "tool_calls",
                        }
                    ]
                },
            )
        captured["body"] = json.loads(request.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": "Done"}}]})

    provider = provider_with(handler)
    try:
        response = await provider.complete(
            [LLMMessage(role="user", content="Show my overview")],
            [tool_spec("get_financial_overview")],
        )
        assert response.tool_calls[0].extra_content == {"google": {"thought_signature": "sig-abc"}}

        await provider.complete(
            [
                LLMMessage(role="user", content="Show my overview"),
                LLMMessage(role="assistant", tool_calls=list(response.tool_calls)),
                LLMMessage(
                    role="tool",
                    content='{"ok": true}',
                    tool_call_id="call-1",
                    name="get_financial_overview",
                ),
            ],
            [],
        )
    finally:
        await provider.aclose()

    call = captured["body"]["messages"][1]["tool_calls"][0]
    assert call["extra_content"] == {"google": {"thought_signature": "sig-abc"}}


async def test_retrying_provider_retries_transient_failures() -> None:
    attempts = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            return httpx.Response(503, json={"error": "temporary"})
        return httpx.Response(200, json={"choices": [{"message": {"content": "Recovered"}}]})

    provider = RetryingProvider(
        provider_with(handler),
        max_retries=1,
        base_delay_seconds=0,
        timeout_seconds=1,
    )

    try:
        response = await provider.complete([LLMMessage(role="user", content="Hi")], [])
    finally:
        await provider.aclose()

    assert response.content == "Recovered"
    assert attempts == 2


async def test_retrying_provider_does_not_retry_permanent_failures() -> None:
    attempts = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        return httpx.Response(400, json={"error": "bad request"})

    provider = RetryingProvider(
        provider_with(handler),
        max_retries=2,
        base_delay_seconds=0,
        timeout_seconds=1,
    )

    try:
        with pytest.raises(LLMProviderError):
            await provider.complete([LLMMessage(role="user", content="Hi")], [])
    finally:
        await provider.aclose()

    assert attempts == 1


async def test_provider_timeout_is_transient() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    provider = provider_with(handler)
    try:
        with pytest.raises(LLMTransientError):
            await provider.complete([LLMMessage(role="user", content="Hi")], [])
    finally:
        await provider.aclose()


async def test_retrying_provider_bounds_slow_providers() -> None:
    class SlowProvider(LLMProvider):
        name = "slow"
        model = "slow"

        async def complete(self, messages, tools):
            await asyncio.sleep(0.05)
            return LLMResponse(content="Too late")

    provider = RetryingProvider(
        SlowProvider(),
        max_retries=0,
        base_delay_seconds=0,
        timeout_seconds=0.01,
    )

    with pytest.raises(LLMTransientError):
        await provider.complete([LLMMessage(role="user", content="Hi")], [])

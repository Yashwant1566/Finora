import asyncio
from typing import Any
from uuid import uuid4

import pytest
from helpers import FakeFinancialReads, FakeToolGateway, ScriptedProvider

from app.agent.context import ContextBuilder
from app.agent.errors import AgentExecutionError
from app.agent.executor import ToolExecutor
from app.agent.memory import ConversationMemory
from app.agent.orchestrator import AgentOrchestrator
from app.agent.schemas import AgentTurnRequest
from app.agent.tools import ToolRegistry, build_demo_tools
from app.llm.base import (
    LLMMessage,
    LLMProvider,
    LLMProviderError,
    LLMResponse,
    TokenUsage,
    ToolCall,
    ToolSpec,
)


class SlowProvider(LLMProvider):
    name = "slow"
    model = "slow-model"

    async def complete(
        self,
        messages: list[LLMMessage],
        tools: list[ToolSpec],
    ) -> LLMResponse:
        await asyncio.sleep(0.05)
        return LLMResponse(content="Too late.")


def build_orchestrator(
    provider: LLMProvider,
    gateway: FakeToolGateway,
    *,
    reads: FakeFinancialReads | None = None,
    max_tool_rounds: int = 3,
    max_total_tool_calls: int = 8,
    turn_timeout_seconds: float = 5.0,
) -> AgentOrchestrator:
    registry = ToolRegistry()
    for tool in build_demo_tools(gateway, reads or FakeFinancialReads()):
        registry.register(tool)
    executor = ToolExecutor(registry, timeout_seconds=1.0, max_calls_per_round=4)
    return AgentOrchestrator(
        provider=provider,
        tools=registry,
        executor=executor,
        context_builder=ContextBuilder(ConversationMemory(max_messages=20, max_chars=20000)),
        max_tool_rounds=max_tool_rounds,
        max_total_tool_calls=max_total_tool_calls,
        turn_timeout_seconds=turn_timeout_seconds,
        parallel_tool_calls=True,
    )


def turn_request(message: str = "Show my overview") -> AgentTurnRequest:
    return AgentTurnRequest(
        turn_id=uuid4(),
        user_id=uuid4(),
        conversation_id=uuid4(),
        messages=[{"role": "user", "content": message}],
        granted_scopes=["financial:read"],
        user_context={"currency": "INR", "locale": "en-IN"},
        issued_at="2026-12-04T00:00:00Z",
    )


def tool_call(name: str, arguments: dict[str, Any] | None = None) -> ToolCall:
    return ToolCall(id=f"call_{uuid4().hex}", name=name, arguments=arguments or {})


async def test_context_separates_system_trusted_context_and_history() -> None:
    provider = ScriptedProvider([LLMResponse(content="Hello.")])
    gateway = FakeToolGateway()
    orchestrator = build_orchestrator(provider, gateway)

    await orchestrator.run(turn_request("Hello"))

    messages, tools = provider.calls[0]
    assert messages[0].role == "system"
    assert "FINORA" in messages[0].content
    assert messages[1].role == "system"
    assert "currency=INR" in messages[1].content
    assert messages[2].role == "user"
    assert messages[2].content == "Hello"
    assert {tool.name for tool in tools} == {
        "get_financial_overview",
        "search_transactions",
        "get_expense_summary",
        "get_category_breakdown",
        "compare_spending_periods",
        "get_recurring_payments",
        "get_budget_status",
        "get_savings_goals",
        "get_financial_insights",
    }
    assert "test-internal-token" not in messages[0].content


async def test_final_answer_strips_latex_math_markup() -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(
                content=("$$\\text{Opening Balance} = 2,211.90 + 62.00 = \\mathbf{₹2,273.90}$$")
            )
        ]
    )
    orchestrator = build_orchestrator(provider, FakeToolGateway())

    response = await orchestrator.run(turn_request("Reconcile my opening balance"))

    assert response.message == "Opening Balance = 2,211.90 + 62.00 = ₹2,273.90"


async def test_usage_is_aggregated_across_rounds() -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(
                content=None,
                tool_calls=[tool_call("get_financial_overview")],
                usage=TokenUsage(prompt_tokens=10, completion_tokens=2, total_tokens=12),
            ),
            LLMResponse(
                content="Done.",
                usage=TokenUsage(prompt_tokens=20, completion_tokens=3, total_tokens=23),
            ),
        ]
    )
    orchestrator = build_orchestrator(provider, FakeToolGateway())

    result = await orchestrator.run(turn_request())

    assert result.iterations == 2
    assert result.usage.total_tokens == 35
    assert result.usage.prompt_tokens == 30
    assert result.usage.completion_tokens == 5
    assert result.model == "scripted-model-v1"
    assert result.duration_ms >= 0


async def test_tool_result_is_appended_to_the_next_provider_call() -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(content=None, tool_calls=[tool_call("get_financial_overview")]),
            LLMResponse(content="Done."),
        ]
    )
    orchestrator = build_orchestrator(provider, FakeToolGateway())

    await orchestrator.run(turn_request())

    second_messages = provider.calls[1][0]
    assert second_messages[-1].role == "tool"
    assert second_messages[-1].name == "get_financial_overview"
    assert "imported_statements" in second_messages[-1].content


async def test_total_tool_call_budget_is_enforced() -> None:
    provider = ScriptedProvider(
        [
            LLMResponse(
                content=None,
                tool_calls=[
                    tool_call("get_financial_overview"),
                    tool_call("get_expense_summary"),
                ],
            ),
            LLMResponse(content=None, tool_calls=[tool_call("get_category_breakdown")]),
        ]
    )
    orchestrator = build_orchestrator(provider, FakeToolGateway(), max_total_tool_calls=2)

    with pytest.raises(AgentExecutionError):
        await orchestrator.run(turn_request())


async def test_provider_failure_is_wrapped() -> None:
    provider = ScriptedProvider([LLMProviderError("upstream failure")])
    orchestrator = build_orchestrator(provider, FakeToolGateway())

    with pytest.raises(AgentExecutionError):
        await orchestrator.run(turn_request())


async def test_turn_timeout_is_enforced() -> None:
    provider = SlowProvider()
    orchestrator = build_orchestrator(provider, FakeToolGateway(), turn_timeout_seconds=0.01)

    with pytest.raises(AgentExecutionError):
        await orchestrator.run(turn_request())

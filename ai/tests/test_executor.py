import asyncio
from time import perf_counter

import pytest
from pydantic import BaseModel, ConfigDict

from app.agent.errors import AgentExecutionError
from app.agent.executor import ToolExecutor
from app.agent.tools.base import (
    Tool,
    ToolApprovalRequiredError,
    ToolContext,
)
from app.agent.tools.registry import ToolRegistry
from app.llm.base import ToolCall


class NoArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RecordingTool(Tool[NoArgs]):
    name = "test_recording"
    description = "Record a call."
    args_model = NoArgs
    required_scopes = ("financial:read",)

    def __init__(self) -> None:
        self.calls = 0

    async def run(self, args: NoArgs, context: ToolContext) -> dict:
        self.calls += 1
        return {"ok": True, "user_id": context.user_id}


class SlowTool(Tool[NoArgs]):
    name = "test_slow"
    description = "Sleep."
    args_model = NoArgs
    required_scopes = ("financial:read",)

    async def run(self, args: NoArgs, context: ToolContext) -> dict:
        await asyncio.sleep(0.2)
        return {"ok": True}


class SlowToolTwo(Tool[NoArgs]):
    name = "test_slow_two"
    description = "Sleep."
    args_model = NoArgs
    required_scopes = ("financial:read",)

    async def run(self, args: NoArgs, context: ToolContext) -> dict:
        await asyncio.sleep(0.2)
        return {"ok": True}


class ApprovalTool(Tool[NoArgs]):
    name = "test_approval"
    description = "Needs approval."
    args_model = NoArgs
    required_scopes = ("financial:read",)
    kind = "write"
    requires_approval = True

    async def run(self, args: NoArgs, context: ToolContext) -> dict:
        raise ToolApprovalRequiredError("Approval required", approval_id="approval-1")


def context(scopes: tuple[str, ...] = ("financial:read",)) -> ToolContext:
    return ToolContext(
        user_id="user-1",
        conversation_id="conversation-1",
        turn_id="turn-1",
        granted_scopes=frozenset(scopes),
    )


def executor_with(*tools: Tool, timeout_seconds: float = 1.0) -> ToolExecutor:
    registry = ToolRegistry()
    for tool in tools:
        registry.register(tool)
    return ToolExecutor(registry, timeout_seconds=timeout_seconds, max_calls_per_round=3)


async def test_executor_runs_registered_tool() -> None:
    tool = RecordingTool()
    executor = executor_with(tool)

    outcomes = await executor.execute_many(
        [ToolCall(id="call-1", name="test_recording", arguments={})],
        context(),
    )

    assert outcomes[0].call_id == "call-1"
    assert outcomes[0].status == "success"
    assert outcomes[0].content["user_id"] == "user-1"
    assert tool.calls == 1


async def test_executor_denies_tool_without_scope() -> None:
    tool = RecordingTool()
    executor = executor_with(tool)

    outcomes = await executor.execute_many(
        [ToolCall(id="call-1", name="test_recording", arguments={})],
        context(scopes=()),
    )

    assert outcomes[0].status == "denied"
    assert tool.calls == 0


async def test_executor_rejects_unknown_tool() -> None:
    executor = executor_with()

    outcomes = await executor.execute_many(
        [ToolCall(id="call-1", name="not_registered", arguments={})],
        context(),
    )

    assert outcomes[0].status == "error"
    assert outcomes[0].error == "Unknown tool requested."


async def test_executor_reports_approval_requirement() -> None:
    executor = executor_with(ApprovalTool())

    outcomes = await executor.execute_many(
        [ToolCall(id="call-1", name="test_approval", arguments={})],
        context(),
    )

    assert outcomes[0].status == "approval_required"
    assert outcomes[0].approval_id == "approval-1"


async def test_executor_times_out_slow_tool() -> None:
    executor = executor_with(SlowTool(), timeout_seconds=0.05)

    outcomes = await executor.execute_many(
        [ToolCall(id="call-1", name="test_slow", arguments={})],
        context(),
    )

    assert outcomes[0].status == "error"
    assert "timed out" in outcomes[0].content["error"].lower()


async def test_executor_rejects_call_flood() -> None:
    executor = executor_with(RecordingTool())

    calls = [
        ToolCall(id=f"call-{index}", name="test_recording", arguments={}) for index in range(4)
    ]

    with pytest.raises(AgentExecutionError):
        await executor.execute_many(calls, context())


async def test_executor_runs_multiple_calls_in_parallel() -> None:
    executor = executor_with(SlowTool(), SlowToolTwo())
    started = perf_counter()

    outcomes = await executor.execute_many(
        [
            ToolCall(id="call-1", name="test_slow", arguments={}),
            ToolCall(id="call-2", name="test_slow_two", arguments={}),
        ],
        context(),
        parallel=True,
    )

    elapsed = perf_counter() - started
    assert [outcome.status for outcome in outcomes] == ["success", "success"]
    assert elapsed < 0.35


async def test_executor_can_run_sequentially() -> None:
    executor = executor_with(SlowTool(), SlowToolTwo())
    started = perf_counter()

    outcomes = await executor.execute_many(
        [
            ToolCall(id="call-1", name="test_slow", arguments={}),
            ToolCall(id="call-2", name="test_slow_two", arguments={}),
        ],
        context(),
        parallel=False,
    )

    elapsed = perf_counter() - started
    assert [outcome.status for outcome in outcomes] == ["success", "success"]
    assert elapsed >= 0.35

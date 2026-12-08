import asyncio
import logging
from dataclasses import dataclass
from time import perf_counter
from typing import Any, Literal

from pydantic import ValidationError

from ..llm.base import ToolCall
from .errors import AgentExecutionError
from .tools.base import (
    ToolApprovalRequiredError,
    ToolContext,
    ToolExecutionError,
    ToolPermissionError,
)
from .tools.registry import ToolRegistry

logger = logging.getLogger("finora.ai.tools")

ExecutionStatus = Literal["success", "denied", "error", "approval_required"]


@dataclass(frozen=True)
class ToolExecutionOutcome:
    call_id: str
    tool_name: str
    status: ExecutionStatus
    duration_ms: int
    content: dict[str, Any]
    error: str | None = None
    approval_id: str | None = None


class ToolExecutor:
    """Controls every tool call requested by the model.

    Guarantees:
    - Only registered, enabled tools can run.
    - Required scopes are checked before execution.
    - Arguments are validated by the tool's Pydantic model.
    - A timeout bounds each call.
    - The number of calls per model round is capped.
    - Multiple calls in one model response may run in parallel, but each call is
      independently validated and bounded.
    - Failures are reported to the model as data, never as internal stack traces.
    """

    def __init__(
        self,
        registry: ToolRegistry,
        *,
        timeout_seconds: float,
        max_calls_per_round: int,
    ) -> None:
        self._registry = registry
        self._timeout_seconds = timeout_seconds
        self._max_calls_per_round = max_calls_per_round

    async def execute_many(
        self,
        calls: list[ToolCall],
        context: ToolContext,
        *,
        parallel: bool = True,
    ) -> list[ToolExecutionOutcome]:
        if len(calls) > self._max_calls_per_round:
            raise AgentExecutionError("The model requested too many tools in one round")

        if parallel and len(calls) > 1:
            return list(await asyncio.gather(*(self._execute(call, context) for call in calls)))

        outcomes: list[ToolExecutionOutcome] = []
        for call in calls:
            outcomes.append(await self._execute(call, context))
        return outcomes

    async def _execute(self, call: ToolCall, context: ToolContext) -> ToolExecutionOutcome:
        started = perf_counter()
        tool_name = call.name
        tool = self._registry.get(tool_name)

        if tool is None or not tool.enabled:
            return self._finish(
                started,
                call,
                "error",
                {"error": "Unknown tool."},
                "Unknown tool requested.",
            )

        if not set(tool.required_scopes).issubset(context.granted_scopes):
            return self._finish(
                started,
                call,
                "denied",
                {"error": "The user has not granted permission for this tool."},
                "Tool permission denied.",
            )

        try:
            async with asyncio.timeout(self._timeout_seconds):
                content = await tool.execute(call.arguments, context)
        except ToolApprovalRequiredError as error:
            return self._finish(
                started,
                call,
                "approval_required",
                {
                    "error": "This tool requires explicit user approval before it can run.",
                    "approval_id": error.approval_id,
                },
                "Tool requires user approval.",
                approval_id=error.approval_id,
            )
        except ToolPermissionError:
            return self._finish(
                started,
                call,
                "denied",
                {"error": "The user has not granted permission for this tool."},
                "Tool permission denied.",
            )
        except ValidationError:
            return self._finish(
                started,
                call,
                "error",
                {"error": "The tool arguments were invalid."},
                "Tool arguments failed validation.",
            )
        except TimeoutError:
            return self._finish(
                started,
                call,
                "error",
                {"error": "The request to the financial data service timed out."},
                "Tool execution timed out.",
            )
        except ToolExecutionError as error:
            logger.warning(
                "Tool failed",
                extra={
                    "turn_id": context.turn_id,
                    "tool_name": tool_name,
                    "error": str(error),
                },
            )
            return self._finish(
                started,
                call,
                "error",
                {"error": "The financial data service could not complete the request."},
                "Tool execution failed.",
            )
        except Exception:
            logger.exception(
                "Unexpected tool failure",
                extra={"turn_id": context.turn_id, "tool_name": tool_name},
            )
            return self._finish(
                started,
                call,
                "error",
                {"error": "The financial data service could not complete the request."},
                "Unexpected tool failure.",
            )

        return self._finish(started, call, "success", content, None)

    def _finish(
        self,
        started: float,
        call: ToolCall,
        status: ExecutionStatus,
        content: dict[str, Any],
        error: str | None,
        *,
        approval_id: str | None = None,
    ) -> ToolExecutionOutcome:
        duration_ms = int((perf_counter() - started) * 1000)
        if status != "success":
            logger.info(
                "Tool call did not succeed",
                extra={
                    "tool_name": call.name,
                    "status": status,
                    "duration_ms": duration_ms,
                },
            )
        return ToolExecutionOutcome(
            call_id=call.id,
            tool_name=call.name,
            status=status,
            duration_ms=duration_ms,
            content=content,
            error=error,
            approval_id=approval_id,
        )

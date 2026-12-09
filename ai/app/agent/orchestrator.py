import asyncio
import json
import logging
from collections.abc import Sequence
from time import perf_counter

from ..llm.base import (
    LLMMessage,
    LLMProvider,
    LLMProviderError,
    LLMResponse,
    TokenUsage,
    ToolSpec,
)
from .context import ContextBuilder
from .errors import AgentExecutionError
from .executor import ToolExecutionOutcome, ToolExecutor
from .formatting import plain_text_answer
from .schemas import AgentTurnRequest, AgentTurnResponse, ToolExecutionRecord
from .tools.base import ToolContext
from .tools.registry import ToolRegistry

logger = logging.getLogger("finora.ai.orchestrator")


class AgentOrchestrator:
    """Runs a bounded reason -> tool -> observe loop through a provider interface."""

    def __init__(
        self,
        *,
        provider: LLMProvider,
        tools: ToolRegistry,
        executor: ToolExecutor,
        context_builder: ContextBuilder,
        max_tool_rounds: int,
        max_total_tool_calls: int,
        turn_timeout_seconds: float,
        parallel_tool_calls: bool = True,
    ) -> None:
        self._provider = provider
        self._tools = tools
        self._executor = executor
        self._context_builder = context_builder
        self._max_tool_rounds = max_tool_rounds
        self._max_total_tool_calls = max_total_tool_calls
        self._turn_timeout_seconds = turn_timeout_seconds
        self._parallel_tool_calls = parallel_tool_calls

    async def run(
        self,
        turn: AgentTurnRequest,
        *,
        request_id: str | None = None,
    ) -> AgentTurnResponse:
        started = perf_counter()
        context = ToolContext(
            user_id=str(turn.user_id),
            conversation_id=str(turn.conversation_id),
            turn_id=str(turn.turn_id),
            granted_scopes=frozenset(turn.granted_scopes),
            request_id=request_id,
            approval_id=str(turn.approval_id) if turn.approval_id else None,
        )

        tool_specs = list(self._tools.specs(turn.granted_scopes))
        messages = self._context_builder.build(
            turn.messages,
            turn.user_context,
            max_tool_rounds=self._max_tool_rounds,
            max_total_tool_calls=self._max_total_tool_calls,
        )
        executions: list[ToolExecutionRecord] = []
        iterations = 0
        total_tool_calls = 0
        usage = TokenUsage()
        model = self._provider.model

        try:
            async with asyncio.timeout(self._turn_timeout_seconds):
                for round_index in range(self._max_tool_rounds + 1):
                    iterations += 1
                    response = await self._complete(messages, tool_specs, context)
                    model = response.model or model
                    if response.usage is not None:
                        usage = usage + response.usage

                    if not response.tool_calls:
                        content = (response.content or "").strip()
                        if not content:
                            raise AgentExecutionError("The provider returned an empty response")
                        content = plain_text_answer(content) or content
                        if response.finish_reason == "length":
                            logger.warning(
                                "Language model response was truncated",
                                extra={
                                    "request_id": context.request_id,
                                    "turn_id": context.turn_id,
                                    "conversation_id": context.conversation_id,
                                    "model": response.model or model,
                                },
                            )
                        return self._finish(
                            started=started,
                            content=content,
                            model=model,
                            iterations=iterations,
                            executions=executions,
                            usage=usage,
                            context=context,
                        )

                    if round_index >= self._max_tool_rounds:
                        logger.warning(
                            "Agent exceeded tool round budget",
                            extra={
                                "request_id": context.request_id,
                                "turn_id": context.turn_id,
                                "conversation_id": context.conversation_id,
                                "max_tool_rounds": self._max_tool_rounds,
                            },
                        )
                        raise AgentExecutionError("The agent exceeded its tool execution budget")

                    total_tool_calls += len(response.tool_calls)
                    if total_tool_calls > self._max_total_tool_calls:
                        logger.warning(
                            "Agent exceeded total tool call budget",
                            extra={
                                "request_id": context.request_id,
                                "turn_id": context.turn_id,
                                "conversation_id": context.conversation_id,
                                "max_total_tool_calls": self._max_total_tool_calls,
                            },
                        )
                        raise AgentExecutionError("The agent exceeded its tool execution budget")

                    messages.append(
                        LLMMessage(
                            role="assistant",
                            content=response.content or "",
                            tool_calls=list(response.tool_calls),
                        )
                    )

                    outcomes = await self._executor.execute_many(
                        list(response.tool_calls),
                        context,
                        parallel=self._parallel_tool_calls,
                    )

                    for call, outcome in zip(response.tool_calls, outcomes, strict=True):
                        executions.append(self._record(outcome))
                        messages.append(
                            LLMMessage(
                                role="tool",
                                content=json.dumps(
                                    outcome.content, ensure_ascii=False, default=str
                                ),
                                tool_call_id=call.id,
                                name=call.name,
                            )
                        )
        except TimeoutError as error:
            logger.error(
                "Agent turn timed out",
                extra={
                    "request_id": context.request_id,
                    "turn_id": context.turn_id,
                    "conversation_id": context.conversation_id,
                    "duration_ms": int((perf_counter() - started) * 1000),
                },
            )
            raise AgentExecutionError("The agent turn timed out") from error

        # The loop always returns or raises; this is a defensive fail-closed guard.
        raise AgentExecutionError("The agent could not produce a response")

    async def _complete(
        self,
        messages: Sequence[LLMMessage],
        tool_specs: Sequence[ToolSpec],
        context: ToolContext,
    ) -> LLMResponse:
        try:
            return await self._provider.complete(messages, tool_specs)
        except LLMProviderError as error:
            logger.error(
                "LLM provider failure",
                extra={
                    "request_id": context.request_id,
                    "turn_id": context.turn_id,
                    "conversation_id": context.conversation_id,
                    "provider": self._provider.name,
                    "model": self._provider.model,
                    "error": str(error),
                },
            )
            raise AgentExecutionError("The language model provider failed") from error
        except Exception as error:
            logger.exception(
                "Unexpected LLM provider failure",
                extra={
                    "request_id": context.request_id,
                    "turn_id": context.turn_id,
                    "conversation_id": context.conversation_id,
                    "provider": self._provider.name,
                },
            )
            raise AgentExecutionError("The language model provider failed") from error

    def _finish(
        self,
        *,
        started: float,
        content: str,
        model: str | None,
        iterations: int,
        executions: list[ToolExecutionRecord],
        usage: TokenUsage,
        context: ToolContext,
    ) -> AgentTurnResponse:
        duration_ms = int((perf_counter() - started) * 1000)
        logger.info(
            "Agent turn completed",
            extra={
                "request_id": context.request_id,
                "turn_id": context.turn_id,
                "conversation_id": context.conversation_id,
                "provider": self._provider.name,
                "model": model,
                "iterations": iterations,
                "tool_names": [record.tool_name for record in executions],
                "tool_statuses": [record.status for record in executions],
                "tool_executions": len(executions),
                "duration_ms": duration_ms,
                "prompt_tokens": usage.prompt_tokens,
                "completion_tokens": usage.completion_tokens,
                "total_tokens": usage.total_tokens,
            },
        )
        return AgentTurnResponse(
            message=content,
            provider=self._provider.name,
            model=model,
            iterations=iterations,
            tool_executions=executions,
            usage={
                "prompt_tokens": usage.prompt_tokens,
                "completion_tokens": usage.completion_tokens,
                "total_tokens": usage.total_tokens,
            },
            duration_ms=duration_ms,
        )

    @staticmethod
    def _record(outcome: ToolExecutionOutcome) -> ToolExecutionRecord:
        return ToolExecutionRecord(
            call_id=outcome.call_id,
            tool_name=outcome.tool_name,
            status=outcome.status,
            duration_ms=outcome.duration_ms,
            error=outcome.error,
            approval_id=outcome.approval_id,
        )

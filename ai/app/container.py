from dataclasses import dataclass
from typing import Any

from .agent.context import ContextBuilder
from .agent.executor import ToolExecutor
from .agent.memory import ConversationMemory
from .agent.orchestrator import AgentOrchestrator
from .agent.tools import ToolRegistry, build_demo_tools
from .clients.backend_tools import BackendToolClient, ToolGateway
from .core.config import Settings
from .financial import FinancialDatabase, FinancialReads, FinancialReadService
from .llm import LLMProvider, RetryingProvider, build_provider_registry


@dataclass
class AppContainer:
    settings: Settings
    provider: LLMProvider
    tools: ToolRegistry
    backend_client: Any
    orchestrator: AgentOrchestrator
    financial_database: FinancialDatabase | None = None
    financial_reads: FinancialReads | None = None

    async def aclose(self) -> None:
        close = getattr(self.backend_client, "aclose", None)
        if close is not None:
            await close()
        if self.financial_database is not None:
            await self.financial_database.aclose()
        provider_close = getattr(self.provider, "aclose", None)
        if provider_close is not None:
            await provider_close()


def build_container(
    settings: Settings,
    *,
    provider: LLMProvider | None = None,
    backend_client: ToolGateway | None = None,
    financial_reads: FinancialReads | None = None,
    financial_database: FinancialDatabase | None = None,
) -> AppContainer:
    if provider is None:
        base_provider = build_provider_registry().create(settings.llm_provider, settings)
        resolved_provider: LLMProvider = RetryingProvider(
            base_provider,
            max_retries=settings.llm_max_retries,
            base_delay_seconds=settings.llm_retry_base_delay_seconds,
            timeout_seconds=settings.llm_timeout_seconds,
        )
    else:
        resolved_provider = provider

    resolved_backend = backend_client or BackendToolClient(
        base_url=settings.backend_internal_url,
        service_token=settings.internal_token,
        timeout_seconds=settings.backend_timeout_seconds,
    )

    resolved_database: FinancialDatabase | None = None
    if financial_reads is None:
        resolved_database = financial_database or FinancialDatabase(
            url=settings.ai_database_url,
            pool_size=settings.ai_database_pool_size,
            max_overflow=settings.ai_database_max_overflow,
            pool_timeout_seconds=settings.ai_database_pool_timeout_seconds,
        )
        resolved_reads: FinancialReads = FinancialReadService(resolved_database)
    else:
        resolved_reads = financial_reads
        resolved_database = financial_database

    tools = ToolRegistry()
    for tool in build_demo_tools(resolved_backend, resolved_reads):
        tools.register(tool)

    executor = ToolExecutor(
        tools,
        timeout_seconds=settings.tool_timeout_seconds,
        max_calls_per_round=settings.agent_max_tool_calls_per_round,
    )
    memory = ConversationMemory(
        max_messages=settings.agent_history_max_messages,
        max_chars=settings.agent_history_max_chars,
    )
    context_builder = ContextBuilder(memory)
    orchestrator = AgentOrchestrator(
        provider=resolved_provider,
        tools=tools,
        executor=executor,
        context_builder=context_builder,
        max_tool_rounds=settings.agent_max_tool_rounds,
        max_total_tool_calls=settings.agent_max_total_tool_calls,
        turn_timeout_seconds=settings.agent_turn_timeout_seconds,
        parallel_tool_calls=settings.agent_parallel_tool_calls,
    )

    return AppContainer(
        settings=settings,
        provider=resolved_provider,
        tools=tools,
        backend_client=resolved_backend,
        orchestrator=orchestrator,
        financial_database=resolved_database,
        financial_reads=resolved_reads,
    )

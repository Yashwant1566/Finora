import asyncio
from collections.abc import Sequence

from .base import (
    LLMMessage,
    LLMProvider,
    LLMProviderError,
    LLMResponse,
    LLMTransientError,
    ToolSpec,
)


class RetryingProvider(LLMProvider):
    """Bounds every provider call and retries only transient failures.

    Permanent failures (bad request, authentication, malformed response) are
    surfaced immediately. Retries use exponential backoff and never retry a
    completed response, so tool execution is not duplicated.
    """

    def __init__(
        self,
        provider: LLMProvider,
        *,
        max_retries: int,
        base_delay_seconds: float,
        timeout_seconds: float,
    ) -> None:
        if max_retries < 0:
            raise ValueError("max_retries cannot be negative")
        if base_delay_seconds < 0:
            raise ValueError("base_delay_seconds cannot be negative")
        if timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be positive")
        self._provider = provider
        self._max_retries = max_retries
        self._base_delay_seconds = base_delay_seconds
        self._timeout_seconds = timeout_seconds
        self.name = provider.name
        self.model = provider.model

    async def aclose(self) -> None:
        close = getattr(self._provider, "aclose", None)
        if close is not None:
            await close()

    async def complete(
        self,
        messages: Sequence[LLMMessage],
        tools: Sequence[ToolSpec],
    ) -> LLMResponse:
        last_error: LLMProviderError | None = None

        for attempt in range(self._max_retries + 1):
            try:
                async with asyncio.timeout(self._timeout_seconds):
                    return await self._provider.complete(messages, tools)
            except TimeoutError:
                last_error = LLMTransientError("The provider request timed out")
            except LLMTransientError as error:
                last_error = error
            except LLMProviderError:
                raise

            if attempt >= self._max_retries:
                break

            await asyncio.sleep(self._base_delay_seconds * (2**attempt))

        raise last_error or LLMTransientError("The provider request failed")

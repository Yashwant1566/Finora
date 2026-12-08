from abc import ABC, abstractmethod
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

LLMRole = Literal["system", "user", "assistant", "tool"]


@dataclass(frozen=True)
class ToolSpec:
    """Provider-neutral function/tool definition."""

    name: str
    description: str
    parameters: dict[str, Any]


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any]
    # Provider-specific extras that must be echoed back unchanged, such as
    # Gemini thought signatures returned in OpenAI-compatible `extra_content`.
    extra_content: dict[str, Any] | None = None


@dataclass
class LLMMessage:
    role: LLMRole
    content: str = ""
    tool_calls: list[ToolCall] = field(default_factory=list)
    tool_call_id: str | None = None
    name: str | None = None


@dataclass(frozen=True)
class TokenUsage:
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0

    def __add__(self, other: "TokenUsage") -> "TokenUsage":
        return TokenUsage(
            prompt_tokens=self.prompt_tokens + other.prompt_tokens,
            completion_tokens=self.completion_tokens + other.completion_tokens,
            total_tokens=self.total_tokens + other.total_tokens,
        )


@dataclass
class LLMResponse:
    content: str | None
    tool_calls: list[ToolCall] = field(default_factory=list)
    usage: TokenUsage | None = None
    model: str | None = None
    finish_reason: str | None = None


class LLMProviderError(RuntimeError):
    """Provider-side failure that should not leak details to the client."""


class LLMTransientError(LLMProviderError):
    """A retryable provider failure such as a timeout or 5xx response."""


class LLMProvider(ABC):
    """Minimal provider interface that supports tool/function calling.

    A hosted or local model adapter implements this interface and is selected by
    name through the provider registry. The orchestrator and tools never import a
    vendor SDK directly.
    """

    name: str
    model: str | None = None

    @abstractmethod
    async def complete(
        self,
        messages: Sequence[LLMMessage],
        tools: Sequence[ToolSpec],
    ) -> LLMResponse:
        raise NotImplementedError

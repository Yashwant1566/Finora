from .base import (
    LLMMessage,
    LLMProvider,
    LLMProviderError,
    LLMResponse,
    LLMTransientError,
    TokenUsage,
    ToolCall,
    ToolSpec,
)
from .openai_compatible import OpenAICompatibleProvider
from .registry import ProviderRegistry
from .retry import RetryingProvider
from .stub import StubProvider


def build_provider_registry() -> ProviderRegistry:
    """Register the providers available in this deployment."""

    registry = ProviderRegistry()
    registry.register("stub", lambda _settings: StubProvider())

    def openai_compatible(settings):
        return OpenAICompatibleProvider(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key_value,
            model=settings.llm_model,
            timeout_seconds=settings.llm_timeout_seconds,
            temperature=settings.llm_temperature,
            max_output_tokens=settings.llm_max_output_tokens,
        )

    registry.register("openai_compatible", openai_compatible)
    registry.register("openai", openai_compatible)
    return registry


__all__ = [
    "LLMMessage",
    "LLMProvider",
    "LLMProviderError",
    "LLMResponse",
    "LLMTransientError",
    "OpenAICompatibleProvider",
    "ProviderRegistry",
    "RetryingProvider",
    "StubProvider",
    "TokenUsage",
    "ToolCall",
    "ToolSpec",
    "build_provider_registry",
]

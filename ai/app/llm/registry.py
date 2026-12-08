from collections.abc import Callable

from ..core.config import Settings
from .base import LLMProvider

ProviderFactory = Callable[[Settings], LLMProvider]


class ProviderRegistry:
    """Name-based LLM provider registry.

    Provider implementations are not referenced by the orchestrator. Add a new
    adapter by registering its factory here and setting LLM_PROVIDER.
    """

    def __init__(self) -> None:
        self._factories: dict[str, ProviderFactory] = {}

    def register(self, name: str, factory: ProviderFactory) -> None:
        normalized = name.strip().lower()
        if not normalized:
            raise ValueError("Provider name cannot be empty")
        if normalized in self._factories:
            raise ValueError(f"Provider '{normalized}' is already registered")
        self._factories[normalized] = factory

    def create(self, name: str, settings: Settings) -> LLMProvider:
        normalized = name.strip().lower()
        factory = self._factories.get(normalized)
        if factory is None:
            available = ", ".join(sorted(self._factories)) or "(none)"
            raise ValueError(f"Unknown LLM provider '{name}'. Registered providers: {available}")
        return factory(settings)

    def names(self) -> list[str]:
        return sorted(self._factories)

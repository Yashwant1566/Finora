from collections.abc import Iterable
from typing import Any

from ...llm.base import ToolSpec
from .base import Tool


class ToolRegistry:
    """Explicit allow-list of tools the agent may request.

    The registry is the only source of tool definitions. A tool is exposed to the
    model only when it is enabled and every required scope is granted for the
    current request.
    """

    def __init__(self) -> None:
        self._tools: dict[str, Tool] = {}

    def register(self, tool: Tool) -> None:
        name = getattr(tool, "name", "")
        if not name or not isinstance(name, str):
            raise ValueError("Tool must define a non-empty name")
        if name in self._tools:
            raise ValueError(f"Tool '{name}' is already registered")
        if getattr(tool, "kind", None) not in ("read", "write"):
            raise ValueError(f"Tool '{name}' must declare kind 'read' or 'write'")
        if not getattr(tool, "version", None):
            raise ValueError(f"Tool '{name}' must declare a version")
        self._tools[name] = tool

    def get(self, name: str) -> Tool | None:
        return self._tools.get(name)

    def specs(self, granted_scopes: Iterable[str] | None = None) -> tuple[ToolSpec, ...]:
        scopes = set(granted_scopes) if granted_scopes is not None else None
        return tuple(
            tool.spec()
            for tool in self._tools.values()
            if tool.enabled and (scopes is None or set(tool.required_scopes).issubset(scopes))
        )

    def available_names(self, granted_scopes: Iterable[str] | None = None) -> list[str]:
        return sorted(spec.name for spec in self.specs(granted_scopes))

    def names(self) -> list[str]:
        return sorted(self._tools)

    def metadata(self) -> list[dict[str, Any]]:
        return [self._tools[name].metadata() for name in sorted(self._tools)]

    def __len__(self) -> int:
        return len(self._tools)

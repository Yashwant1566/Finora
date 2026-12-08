from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, ClassVar, Generic, Literal, TypeVar

from pydantic import BaseModel

from ...llm.base import ToolSpec

ArgsT = TypeVar("ArgsT", bound=BaseModel)
ToolKind = Literal["read", "write"]
ToolExecution = Literal["database", "backend"]


class ToolExecutionError(RuntimeError):
    """A controlled tool failure whose details stay in server logs."""


class ToolPermissionError(ToolExecutionError):
    """Raised when the caller lacks a required tool scope."""


class ToolApprovalRequiredError(ToolExecutionError):
    """Raised when a tool needs explicit user approval before execution."""

    def __init__(self, message: str, *, approval_id: str | None = None) -> None:
        super().__init__(message)
        self.approval_id = approval_id


@dataclass(frozen=True)
class ToolContext:
    user_id: str
    conversation_id: str
    turn_id: str
    granted_scopes: frozenset[str]
    request_id: str | None = None
    approval_id: str | None = None


class Tool(ABC, Generic[ArgsT]):
    name: ClassVar[str]
    description: ClassVar[str]
    args_model: ClassVar[type[ArgsT]]
    required_scopes: ClassVar[tuple[str, ...]] = ()
    kind: ClassVar[ToolKind] = "read"
    requires_approval: ClassVar[bool] = False
    version: ClassVar[str] = "1.0.0"
    execution: ClassVar[ToolExecution] = "backend"
    backend_tool: ClassVar[str | None] = None
    enabled: ClassVar[bool] = True

    @classmethod
    def spec(cls) -> ToolSpec:
        return ToolSpec(
            name=cls.name,
            description=cls.description,
            parameters=cls.args_model.model_json_schema(),
        )

    @classmethod
    def metadata(cls) -> dict[str, Any]:
        return {
            "name": cls.name,
            "description": cls.description,
            "kind": cls.kind,
            "required_scopes": list(cls.required_scopes),
            "requires_approval": cls.requires_approval,
            "version": cls.version,
            "execution": cls.execution,
            "backend_tool": cls.backend_tool,
            "enabled": cls.enabled,
        }

    async def execute(self, raw_arguments: dict[str, Any], context: ToolContext) -> dict[str, Any]:
        if not self.enabled:
            raise ToolExecutionError(f"Tool {self.name} is disabled")

        if not set(self.required_scopes).issubset(context.granted_scopes):
            raise ToolPermissionError(f"Missing scope for tool {self.name}")

        arguments = self.args_model.model_validate(raw_arguments)
        result = await self.run(arguments, context)
        if not isinstance(result, dict):
            raise ToolExecutionError(f"Tool {self.name} returned a non-object result")
        return result

    @abstractmethod
    async def run(self, args: ArgsT, context: ToolContext) -> dict[str, Any]:
        raise NotImplementedError

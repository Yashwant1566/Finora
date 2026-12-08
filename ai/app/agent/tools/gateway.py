from typing import Any

from ...clients.backend_tools import BackendToolError, ToolGateway
from .base import (
    ArgsT,
    Tool,
    ToolApprovalRequiredError,
    ToolContext,
    ToolExecutionError,
    ToolPermissionError,
)


class GatewayTool(Tool[ArgsT]):
    """A tool whose execution is delegated to the authenticated backend gateway.

    The AI service only declares the tool and forwards validated arguments. The
    backend re-validates the tool name and arguments and performs authorization
    and execution against its own registry.
    """

    def __init__(self, gateway: ToolGateway) -> None:
        self._gateway = gateway

    async def run(self, args: ArgsT, context: ToolContext) -> dict[str, Any]:
        try:
            response = await self._gateway.execute_tool(
                tool_name=self.backend_tool or self.name,
                arguments=args.model_dump(exclude_none=True),
                user_id=context.user_id,
                conversation_id=context.conversation_id,
                turn_id=context.turn_id,
                granted_scopes=context.granted_scopes,
                request_id=context.request_id,
                approval_id=context.approval_id,
            )
        except BackendToolError as error:
            raise ToolExecutionError("The backend tool gateway failed") from error

        status = response.get("status")
        if status == "success":
            result = response.get("result")
            if not isinstance(result, dict):
                raise ToolExecutionError("The backend returned an invalid tool result")
            return result

        if status == "approval_required":
            approval = response.get("approval") or {}
            raise ToolApprovalRequiredError(
                "This tool requires explicit user approval before execution.",
                approval_id=approval.get("id"),
            )

        if status == "denied":
            raise ToolPermissionError("The backend denied this tool execution")

        error = response.get("error") or {}
        message = error.get("message") if isinstance(error, dict) else None
        raise ToolExecutionError(message or "The backend tool execution failed")

import logging
from typing import Any, Literal, Protocol

import httpx
from pydantic import BaseModel, ConfigDict, ValidationError

from ..core.security import (
    INTERNAL_SCOPES_HEADER,
    INTERNAL_TOKEN_HEADER,
    INTERNAL_USER_HEADER,
)

logger = logging.getLogger("finora.ai.backend_tools")


class ToolGateway(Protocol):
    """Authenticated backend execution boundary for write tool calls."""

    async def execute_tool(
        self,
        *,
        tool_name: str,
        arguments: dict[str, Any],
        user_id: str,
        conversation_id: str,
        turn_id: str,
        granted_scopes: frozenset[str],
        request_id: str | None = None,
        approval_id: str | None = None,
    ) -> dict[str, Any]: ...


class BackendToolError(RuntimeError):
    """Internal backend tool failure; details are logged, not sent to the LLM."""


class _ToolExecutionResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    status: Literal["success", "denied", "error", "approval_required"]
    tool_name: str
    result: dict[str, Any] | None = None
    error: dict[str, str] | None = None
    metadata: dict[str, Any]
    approval: dict[str, Any] | None = None


class BackendToolClient:
    """Client for the authenticated backend tool gateway.

    The eight financial read tools execute in this service against the dedicated
    read-only database role. This client is used only for the four
    approval-gated write tools. Every write call goes through one backend
    endpoint with the service token, the backend-issued user context, the
    granted scopes, and an optional approval id. The backend remains the write
    execution and authorization authority.
    """

    def __init__(
        self,
        *,
        base_url: str,
        service_token: str,
        timeout_seconds: float,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._service_token = service_token
        self._client = httpx.AsyncClient(
            base_url=base_url,
            timeout=httpx.Timeout(timeout_seconds),
            transport=transport,
            headers={"accept": "application/json"},
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    async def execute_tool(
        self,
        *,
        tool_name: str,
        arguments: dict[str, Any],
        user_id: str,
        conversation_id: str,
        turn_id: str,
        granted_scopes: frozenset[str],
        request_id: str | None = None,
        approval_id: str | None = None,
    ) -> dict[str, Any]:
        headers = {
            INTERNAL_TOKEN_HEADER: self._service_token,
            INTERNAL_USER_HEADER: user_id,
            INTERNAL_SCOPES_HEADER: ",".join(sorted(granted_scopes)),
        }
        if request_id:
            headers["x-request-id"] = request_id

        payload: dict[str, Any] = {
            "tool_name": tool_name,
            "arguments": arguments,
            "conversation_id": conversation_id,
            "turn_id": turn_id,
        }
        if request_id:
            payload["request_id"] = request_id
        if approval_id:
            payload["approval_id"] = approval_id

        try:
            response = await self._client.post(
                "/internal/v1/tools/execute",
                json=payload,
                headers=headers,
            )
        except httpx.TimeoutException as error:
            raise BackendToolError("Backend tool request timed out") from error
        except httpx.HTTPError as error:
            raise BackendToolError("Backend tool request failed") from error

        if response.status_code != 200:
            logger.warning(
                "Backend tool returned an error status",
                extra={
                    "tool_name": tool_name,
                    "status_code": response.status_code,
                    "request_id": request_id,
                },
            )
            raise BackendToolError("Backend tool returned a non-success status")

        try:
            payload = response.json()
        except ValueError as error:
            raise BackendToolError("Backend tool returned invalid JSON") from error

        if not isinstance(payload, dict):
            raise BackendToolError("Backend tool returned an unexpected payload")

        try:
            validated = _ToolExecutionResponse.model_validate(payload)
        except ValidationError as error:
            raise BackendToolError("Backend tool response failed validation") from error

        return validated.model_dump()

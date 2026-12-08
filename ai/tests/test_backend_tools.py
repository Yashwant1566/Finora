import json

import httpx
import pytest

from app.clients.backend_tools import BackendToolClient, BackendToolError

SERVICE_TOKEN = "test-internal-token-that-is-long-enough"
USER_ID = "00000000-0000-4000-8000-000000000001"
CONVERSATION_ID = "00000000-0000-4000-8000-000000000002"
TURN_ID = "00000000-0000-4000-8000-000000000003"


def response_payload(status: str = "success") -> dict:
    return {
        "status": status,
        "tool_name": "get_financial_overview",
        "result": {"synthetic": True, "overview": {"net_worth": 1}},
        "error": None,
        "metadata": {
            "duration_ms": 3,
            "executed_at": "2026-12-04T00:00:00Z",
            "tool_version": "2.0.0",
            "data_source": "synthetic_demo",
        },
    }


async def test_backend_client_sends_scoped_user_context_and_tool_payload() -> None:
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["headers"] = {key.lower(): value for key, value in request.headers.items()}
        captured["json"] = json.loads(request.content)
        return httpx.Response(200, json=response_payload())

    client = BackendToolClient(
        base_url="http://backend.internal",
        service_token=SERVICE_TOKEN,
        timeout_seconds=2,
        transport=httpx.MockTransport(handler),
    )

    try:
        result = await client.execute_tool(
            tool_name="get_financial_overview",
            arguments={},
            user_id=USER_ID,
            conversation_id=CONVERSATION_ID,
            turn_id=TURN_ID,
            granted_scopes=frozenset({"financial:read"}),
            request_id="req-123",
        )
    finally:
        await client.aclose()

    assert result["status"] == "success"
    headers = captured["headers"]
    assert headers["x-internal-service-token"] == SERVICE_TOKEN
    assert headers["x-finora-user-id"] == USER_ID
    assert headers["x-finora-scopes"] == "financial:read"
    assert headers["x-request-id"] == "req-123"
    assert captured["json"] == {
        "tool_name": "get_financial_overview",
        "arguments": {},
        "conversation_id": CONVERSATION_ID,
        "turn_id": TURN_ID,
        "request_id": "req-123",
    }


async def test_backend_client_forwards_approval_id() -> None:
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["json"] = json.loads(request.content)
        return httpx.Response(200, json=response_payload("approval_required"))

    client = BackendToolClient(
        base_url="http://backend.internal",
        service_token=SERVICE_TOKEN,
        timeout_seconds=2,
        transport=httpx.MockTransport(handler),
    )

    try:
        result = await client.execute_tool(
            tool_name="get_financial_overview",
            arguments={},
            user_id=USER_ID,
            conversation_id=CONVERSATION_ID,
            turn_id=TURN_ID,
            granted_scopes=frozenset({"financial:read"}),
            approval_id="00000000-0000-4000-8000-000000000004",
        )
    finally:
        await client.aclose()

    assert result["status"] == "approval_required"
    assert captured["json"]["approval_id"] == "00000000-0000-4000-8000-000000000004"


async def test_backend_client_rejects_non_success_status() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"error": "nope"})

    client = BackendToolClient(
        base_url="http://backend.internal",
        service_token=SERVICE_TOKEN,
        timeout_seconds=2,
        transport=httpx.MockTransport(handler),
    )

    try:
        with pytest.raises(BackendToolError):
            await client.execute_tool(
                tool_name="get_financial_overview",
                arguments={},
                user_id=USER_ID,
                conversation_id=CONVERSATION_ID,
                turn_id=TURN_ID,
                granted_scopes=frozenset({"financial:read"}),
            )
    finally:
        await client.aclose()


async def test_backend_client_rejects_invalid_payload() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"unexpected": True})

    client = BackendToolClient(
        base_url="http://backend.internal",
        service_token=SERVICE_TOKEN,
        timeout_seconds=2,
        transport=httpx.MockTransport(handler),
    )

    try:
        with pytest.raises(BackendToolError):
            await client.execute_tool(
                tool_name="get_financial_overview",
                arguments={},
                user_id=USER_ID,
                conversation_id=CONVERSATION_ID,
                turn_id=TURN_ID,
                granted_scopes=frozenset({"financial:read"}),
            )
    finally:
        await client.aclose()
